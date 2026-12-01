#!/usr/bin/env python3
"""Build bounded, source-attributed Russian streaming catalogs. Server-side only."""
import argparse
import concurrent.futures as cf
import datetime as dt
import json
import os
import re
import sys
import threading
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "streaming-discovery"
STATE = OUT / "state.json"
KP_BASE = "https://eu-api.poiskkino.dev/v1.5"
TM_BASE = "https://api.themoviedb.org/3"
SERVICES = {
    "kinopoisk": ("Кинопоиск HD", 3827, "Kinopoisk HD", ("Kinopoisk", "Kinopoisk HD", "Кинопоиск"), "vod"),
    "premier": ("Premier", 2859, "PREMIER", ("Premier", "TNT Premier"), "vod"),
    "start": ("Start", 2493, "START", ("START",), "vod"),
    "ivi": ("ИВИ", 3923, "Иви", ("Ivi", "Иви"), "vod"),
    "okko": ("Okko", 3871, "Okko", ("Okko",), "vod"),
    "kion": ("KION", 4085, "КИОН", ("KION", "КИОН"), "vod"),
    "wink": ("Wink", 5806, "Wink", ("Wink",), "vod"),
    "more": ("More.TV", 3882, None, ("More.TV", "More TV"), "archive"),
    "tnt": ("ТНТ", 1191, None, ("ТНТ", "TNT"), "network"),
    "sts": ("СТС", 806, None, ("СТС", "STS"), "network"),
}
FIELDS = ("id","name","alternativeName","enName","year","type","isSeries",
          "externalId","rating","votes","premiere","watchability","movieLength",
          "genres","poster","description","shortDescription")
CAP = 60
KP_DAILY = 168
TM_RUN = 480
UTC = dt.timezone.utc

def read(path, fallback):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return fallback

def write(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(value, ensure_ascii=False, separators=(",",":"))+"\n", encoding="utf-8")
    tmp.replace(path)

def norm(value):
    return "".join(c for c in unicodedata.normalize("NFKC", str(value or "")).casefold().replace("ё","е") if c.isalnum())

def number(value):
    try:
        return max(0, float(value or 0))
    except (ValueError,TypeError):
        return 0

def day(value):
    try:
        return dt.date.fromisoformat(str(value)[:10])
    except ValueError:
        return None

def kind(row):
    if row.get("isSeries") is True or row.get("type") in ("tv-series","animated-series"):
        return "tv"
    if row.get("isSeries") is False or row.get("type") in ("movie","cartoon","anime"):
        return "movie"
    return None

def names(row):
    return {norm(row.get(k)) for k in ("name","alternativeName","enName") if norm(row.get(k))}

def short(row):
    if kind(row) != "movie":
        return False
    runtime = number(row.get("movieLength"))
    genres = {norm(x.get("name")) for x in row.get("genres",[]) if isinstance(x,dict)}
    return (0 < runtime < 40) or bool(genres & {"короткометражка","short","shortfilm"})

def exact_watch(row, name):
    return any(x.get("name")==name for x in (row.get("watchability") or {}).get("items",[]) if isinstance(x,dict))

def valid_candidate(row, card, media):
    if not isinstance(card,dict) or not card.get("id"):
        return False
    if card.get("media_type") not in (None, media):
        return False
    y = day(card.get("release_date") or card.get("first_air_date"))
    year = number(row.get("year"))
    titles = {norm(card.get(k)) for k in ("title","name","original_title","original_name") if norm(card.get(k))}
    return bool(titles & names(row)) and (not year or not y or abs(y.year-year)<=1)

class API:
    def __init__(self,state,now,probe=False):
        self.state=state
        self.now=now
        self.probe=probe
        self.kp_key=os.environ.get("POISKKINO_API_KEY","")
        self.tm_token=os.environ.get("TMDB_READ_ACCESS_TOKEN","")
        self.tm_key=os.environ.get("TMDB_API_KEY","")
        self.lock=threading.Lock()
        self.kp_calls=0
        self.tm_calls=0
        self.errors={}
        if state.get("budget",{}).get("date") != str(now.date()):
            state["budget"]={"date":str(now.date()),"calls":0}

    def request(self, base, path, params, headers, source):
        with self.lock:
            if source=="kp":
                cap=60 if self.probe else KP_DAILY
                if self.kp_calls>=cap or self.state["budget"]["calls"]>=KP_DAILY:
                    return None
                self.kp_calls+=1
                self.state["budget"]["calls"]+=1
            else:
                if self.tm_calls>=TM_RUN:
                    return None
                self.tm_calls+=1
        url=base+path+("?" + urllib.parse.urlencode(params,doseq=True) if params else "")
        try:
            req=urllib.request.Request(url,headers={"Accept":"application/json","User-Agent":"SURS-Streaming-Discovery/1.0",**headers})
            with urllib.request.urlopen(req,timeout=12) as res:
                data=json.load(res)
                return data if isinstance(data,dict) else None
        except (urllib.error.HTTPError, OSError, ValueError) as e:
            code=getattr(e,"code","network")
            with self.lock:
                label=f"{source}:{code}"
                self.errors[label]=self.errors.get(label,0)+1
            return None

    def kp(self,name,params):
        if not self.kp_key:
            return None
        return self.request(KP_BASE,"/movie",[("watchability.items.name",name),("limit",CAP),
            *[("selectFields",x) for x in FIELDS],*params],{"X-API-KEY":self.kp_key},"kp")

    def tm(self,path,params=()):
        if not (self.tm_token or self.tm_key):
            return None
        headers={"Authorization":"Bearer "+self.tm_token} if self.tm_token else {}
        args=list(params)+[("language","ru-RU")]
        if not self.tm_token:
            args.append(("api_key",self.tm_key))
        return self.request(TM_BASE,path,args,headers,"tm")

def normalize(card,media,kp=None,source="tmdb_provider"):
    date=card.get("release_date" if media=="movie" else "first_air_date") or ""
    if not card.get("id") or not card.get("poster_path") or not date:
        return None
    kp=kp or {}
    title=card.get("title") or card.get("name") or kp.get("name") or ""
    if not title:
        return None
    runtime=number(card.get("runtime") or kp.get("movieLength"))
    if media=="movie" and (0<runtime<40 or short(kp)):
        return None
    out={k:card[k] for k in ("id","poster_path","backdrop_path","overview","original_title","original_name","popularity","vote_average","vote_count","genre_ids","release_date","first_air_date") if k in card}
    if not out.get("genre_ids"):
        out["genre_ids"]=[x["id"] for x in card.get("genres",[]) if isinstance(x,dict) and x.get("id")]
    out.update({"source":"tmdb","type":media,"media_type":media,"title":title,"name":title,
                "stream_sources":[source],"stream_date":date,"stream_date_kind":"first_release",
                "stream_runtime":runtime or None})
    if kp:
        rating=kp.get("rating") or {}
        votes=kp.get("votes") or {}
        digital=day((kp.get("premiere") or {}).get("digital"))
        out.update({"stream_kp_id":kp.get("id"),"stream_kp_rating":number(rating.get("kp")),
                    "stream_kp_votes":number(votes.get("kp")),"stream_imdb_rating":number(rating.get("imdb")),
                    "stream_imdb_id":(kp.get("externalId") or {}).get("imdb")})
        if digital:
            out["stream_digital_date"]=str(digital)
            out["stream_date"]=str(digital)
            out["stream_date_kind"]="digital_premiere"
    seasons=[s for s in card.get("seasons",[]) if isinstance(s,dict) and number(s.get("season_number"))>=2 and day(s.get("air_date"))]
    if seasons:
        latest=max(seasons,key=lambda s:s["air_date"])
        out["stream_season_date"]=latest["air_date"]
        out["stream_season"]=latest["season_number"]
    return out

def resolve(api,row,cache):
    media=kind(row)
    if not media or short(row) or not row.get("id"):
        return None
    key=str(row["id"])+":"+media
    entry=cache.get(key,{})
    cached=entry.get("card")
    if cached and api.now.timestamp()-entry.get("at",0)<7*86400:
        return normalize(cached,media,row,"poiskkino")
    ext=row.get("externalId") or {}
    card=None
    tm=ext.get("tmdb")
    if str(tm).isdigit() and int(tm)>0:
        item=api.tm(f"/{media}/{tm}")
        if item and valid_candidate(row,item,media):
            card=item
    imdb=ext.get("imdb")
    if not card and isinstance(imdb,str) and re.fullmatch(r"tt\d+",imdb):
        found=api.tm("/find/"+imdb,[("external_source","imdb_id")]) or {}
        hits=found.get("movie_results" if media=="movie" else "tv_results",[])
        hits=[x for x in hits if valid_candidate(row,x,media)]
        if len(hits)==1:
            card=hits[0]
    if not card:
        for title in dict.fromkeys(str(row.get(k) or "").strip() for k in ("name","alternativeName","enName")):
            if not title:
                continue
            args=[("query",title),("include_adult","false")]
            found=api.tm("/search/"+media,args)
            if found is None:
                break
            hits=[x for x in found.get("results",[]) if valid_candidate(row,x,media)]
            if len(hits)==1:
                card=hits[0]
                break
            if len(hits)>1:
                break
    if not card:
        return None
    # Search hits lack runtime and season details. Verify movie runtime and
    # season metadata through details before adding a new candidate.
    if ("runtime" if media=="movie" else "seasons") not in card:
        card=api.tm(f"/{media}/{card['id']}")
    if not card or not valid_candidate(row,card,media):
        return None
    keep={k:card[k] for k in ("id","title","name","original_title","original_name","release_date","first_air_date","poster_path","backdrop_path","overview","popularity","vote_average","vote_count","genres","genre_ids","runtime","seasons") if k in card}
    if "seasons" in keep:
        keep["seasons"]=[{k:s.get(k) for k in ("season_number","air_date")} for s in keep["seasons"] if isinstance(s,dict)]
    cache[key]={"at":api.now.timestamp(),"card":keep}
    return normalize(keep,media,row,"poiskkino")

def merge_cards(rows):
    by={}
    for card in rows:
        if not card:
            continue
        key=(card["media_type"],card["id"])
        old=by.get(key)
        if not old:
            by[key]=dict(card)
            continue
        sources=sorted(set(old["stream_sources"]+card["stream_sources"]))
        # Prefer explicit PoiskKino membership and digital date, but retain
        # any verified season date and additional source provenance.
        if "poiskkino" in card["stream_sources"] and "poiskkino" not in old["stream_sources"]:
            old,card=dict(card),old
        for k,v in card.items():
            if k.startswith("stream_") and v and not old.get(k):
                old[k]=v
        old["stream_sources"]=sources
        if old.get("stream_digital_date"):
            old["stream_date"]=old["stream_digital_date"]
            old["stream_date_kind"]="digital_premiere"
        by[key]=old
    return list(by.values())

def rating(card):
    return number(card.get("stream_kp_rating")) or number(card.get("vote_average"))

def votes(card):
    return number(card.get("stream_kp_votes")) or number(card.get("vote_count"))

def sections(cards,today):
    out={}
    for media in ("all","movie","tv"):
        group=[x for x in cards if media=="all" or x["media_type"]==media]
        recent=[x for x in group if (d:=day(x.get("stream_date"))) and today-dt.timedelta(days=120)<=d<=today]
        seasons=[x for x in group if x["media_type"]=="tv" and (d:=day(x.get("stream_season_date"))) and today-dt.timedelta(days=45)<=d<=today]
        ranked=[x for x in group if votes(x)>=30 and rating(x)>0]
        # Popularity is external demand, NOT platform views. No cross-scale addition.
        out[media]={"new":[x["media_type"]+":"+str(x["id"]) for x in sorted(recent,key=lambda x:(x["stream_date"],votes(x)),reverse=True)[:120]],
          "popular":[x["media_type"]+":"+str(x["id"]) for x in sorted(group,key=lambda x:(votes(x),number(x.get("popularity"))),reverse=True)[:120]],
          "rating":[x["media_type"]+":"+str(x["id"]) for x in sorted(ranked,key=lambda x:(rating(x),votes(x)),reverse=True)[:120]],
          "votes":[x["media_type"]+":"+str(x["id"]) for x in sorted(group,key=votes,reverse=True)[:120]],
          "seasons":[x["media_type"]+":"+str(x["id"]) for x in sorted(seasons,key=lambda x:x["stream_season_date"],reverse=True)[:120]]}
    return out

def tm_sources(api):
    providers={}
    for media in ("movie","tv"):
        data=api.tm("/watch/providers/"+media,[("watch_region","RU")]) or {}
        providers[media]=data.get("results",[])
    return providers

def collect_tm(api,service,providers,wide):
    name,network,kp,aliases,category=service
    result=[]
    health={}
    now=api.now.date()
    for media in ("movie","tv"):
        allowed={norm(s) for s in aliases}
        provider=next((x for x in providers.get(media,[]) if norm(x.get("provider_name")) in allowed),None) if category=="vod" else None
        if category=="vod" and not provider:
            health[media]="provider_not_listed"
            continue
        if category!="vod" and media=="movie":
            continue
        base=[("watch_region","RU"),("with_watch_providers",str(provider["provider_id"])),("with_watch_monetization_types","flatrate|free|ads")] if provider else [("with_networks",str(network))]
        field="primary_release_date" if media=="movie" else "first_air_date"
        opts=[("new",[(field+".gte",str(now-dt.timedelta(days=120))),(field+".lte",str(now)),("sort_by",field+".desc")])]
        if media=="tv":
            opts.append(("seasons",[("air_date.gte",str(now-dt.timedelta(days=45))),("air_date.lte",str(now)),("sort_by","popularity.desc")]))
        if wide:
            opts += [("popular",[("sort_by","popularity.desc")]),("rating",[("sort_by","vote_average.desc"),("vote_count.gte","30")]),("votes",[("sort_by","vote_count.desc")])]
        for lane,query in opts:
            extra=[("with_runtime.gte","40")] if media=="movie" else []
            data=api.tm("/discover/"+media,base+query+extra+[("include_adult","false")])
            health[media+":"+lane]="ok" if data and isinstance(data.get("results"),list) else "error"
            if not data:
                continue
            for hit in data.get("results",[])[:20]:
                card=hit
                if lane=="seasons":
                    card=api.tm("/tv/"+str(hit["id"])) or {}
                entry=normalize(card,media,source="tmdb_provider" if provider else ("tmdb_archive" if category=="archive" else "tmdb_network"))
                if entry:
                    result.append(entry)
    return result,health

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--audit",action="store_true")
    args=parser.parse_args()
    now=dt.datetime.now(UTC)
    state={} if args.audit else read(STATE,{})
    api=API(state,now,args.audit)
    if not api.kp_key or not (api.tm_key or api.tm_token):
        raise SystemExit("Required API credentials missing")
    slot=str(now.date())+":"+str(now.hour//2)
    if not args.audit and state.get("slot")==slot:
        print("Already processed current two-hour slot")
        return
    cache=state.setdefault("matches",{})
    old=state.setdefault("lanes",{})
    wide=args.audit or state.get("wide_slot")!=str(now.date())+":"+str(now.hour//12)
    start=(now.date()-dt.timedelta(days=120)).strftime("%d.%m.%Y")
    end=now.date().strftime("%d.%m.%Y")
    providers=tm_sources(api)
    if args.audit:
        for name in ("ТНТ","СТС","More.TV","more.tv","More TV"):
            data=api.kp(name,[("withCount","true")])
            print("EXTRA_PROVIDER",name,"total",data.get("total") if data else None,"sample",len(data.get("docs",[])) if data else None)
    all_kp={}
    # Retrieve every provider's fresh lane before spending TMDB matching budget.
    for slug,service in SERVICES.items():
        name=service[2]
        if not name:
            continue
        query=[("premiere.digital",start+"-"+end),("sortField","premiere.digital"),("sortType","-1")]
        lanes=[("digital",query)]
        if wide:
            for is_series in ("false","true"):
                tag="tv" if is_series=="true" else "movie"
                common=[("isSeries",is_series)]
                lanes += [(tag+"_recent",common+[("year",str(now.year-1)+"-"+str(now.year)),("sortField","year"),("sortType","-1")]),
                          (tag+"_popular",common+[("sortField","votes.kp"),("sortType","-1")]),
                          (tag+"_rating",common+[("votes.kp","30-100000000"),("sortField","rating.kp"),("sortType","-1")])]
        for lane,query in lanes:
            raw=api.kp(name,query)
            if not raw or not isinstance(raw.get("docs"),list):
                print("KP_LANE",slug,lane,"error")
                continue
            candidates=[r for r in raw["docs"] if exact_watch(r,name) and kind(r) and not short(r)]
            all_kp[(slug,lane)]=candidates
            print("KP_LANE",slug,lane,"returned",len(raw["docs"]),"eligible",len(candidates))
    # TMDB provider/network lanes first, with a bounded request budget.
    tm_data={}
    for slug,service in SERVICES.items():
        cards,health=collect_tm(api,service,providers,wide)
        tm_data[slug]=(cards,health)
    # Round-robin across providers. Deduplicate matching tasks by KP ID.
    tasks={}
    lane_priority=("digital","tv_recent","movie_recent","tv_popular","movie_popular","tv_rating","movie_rating")
    for lane in lane_priority:
        for index in range(CAP):
            for slug in SERVICES:
                rows=all_kp.get((slug,lane),[])
                if index<len(rows):
                    r=rows[index]
                    tasks.setdefault(str(r["id"])+":"+kind(r),r)
    resolved={}
    def work(pair):
        key,row=pair
        try:
            return key,resolve(api,row,cache)
        except (TypeError,ValueError,KeyError):
            return key,None
    with cf.ThreadPoolExecutor(max_workers=6) as pool:
        for key,card in pool.map(work,tasks.items()):
            if card:
                resolved[key]=card
    for (slug,lane),rows in all_kp.items():
        cards=[resolved[k] for r in rows if (k:=str(r["id"])+":"+kind(r)) in resolved]
        # Never erase a valid prior lane because of exhaustion/matching failure.
        if cards or not rows:
            previous=old.get(slug,{}).get(lane,{})
            if not cards and previous.get("cards"):
                continue
            if previous.get("cards") and len(cards)<max(1,len(previous["cards"])//3):
                continue
            old.setdefault(slug,{})[lane]={"at":now.isoformat(),"cards":cards}
        print("MATCH",slug,lane,len(cards),"/",len(rows))
    manifest={"schema":1,"generated_at":now.isoformat(),"services":{}}
    for slug,service in SERVICES.items():
        cards,health=tm_data[slug]
        prior=old.setdefault(slug,{})
        if cards:
            if wide:
                prior["tm_wide"]={"at":now.isoformat(),"cards":cards}
            prior["tm_fresh"]={"at":now.isoformat(),"cards":cards}
        usable=[x for lane in prior.values() if now.timestamp()-dt.datetime.fromisoformat(lane["at"]).timestamp()<=48*3600 for x in lane.get("cards",[])]
        merged=merge_cards(usable)
        if service[4]=="vod":
            merged=[x for x in merged if any(s in ("poiskkino","tmdb_provider") for s in x["stream_sources"])]
        groups=sections(merged,now.date())
        referenced={k for group in groups.values() for lane in group.values() for k in lane}
        items=[x for x in merged if x["media_type"]+":"+str(x["id"]) in referenced]
        payload={"schema":1,"service":slug,"kind":service[4],"generated_at":now.isoformat(),
                 "source_updates":{k:v["at"] for k,v in prior.items()},"items":items,"sections":groups,
                 "diagnostics":{"tmdb":health,"count":len(items)}}
        manifest["services"][slug]={"count":len(items),"kind":service[4],"new":len(groups["all"]["new"]),"seasons":len(groups["tv"]["seasons"]),"source_updates":payload["source_updates"]}
        print("SERVICE",slug,json.dumps(manifest["services"][slug],ensure_ascii=False))
        if not args.audit and items:
            write(OUT/(slug+".json"),payload)
    state["matches"]={k:v for k,v in sorted(cache.items(),key=lambda x:x[1]["at"],reverse=True)[:3500]}
    state["slot"]=slot
    if wide:
        state["wide_slot"]=str(now.date())+":"+str(now.hour//12)
    manifest["diagnostics"]={"kp_calls":api.kp_calls,"tmdb_calls":api.tm_calls,"errors":api.errors,"matched":len(resolved),"candidates":len(tasks)}
    print("DIAGNOSTICS",json.dumps(manifest["diagnostics"]))
    if args.audit:
        write(ROOT/"streaming-discovery-audit.json",manifest)
        if not any(s["count"] for s in manifest["services"].values()):
            raise SystemExit("No usable catalog")
    else:
        write(STATE,state)
        write(OUT/"manifest.json",manifest)

if __name__=="__main__":
    main()
