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
    "sts": ("СТС", 806, "СТС", ("СТС", "STS"), "network"),
}
FIELDS = ("id","name","alternativeName","enName","year","type","isSeries",
          "externalId","rating","votes","premiere","watchability","movieLength",
          "genres","poster","description","shortDescription","countries")
CAP = 60
KP_RESERVE_PERCENT = 5
KP_PROBE_CAP = 60
QUALITY_VERSION = 5
TM_RUN = 1600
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

def is_animation(row):
    """Recognize TMDB Animation and PoiskKino cartoon/anime types and genres."""
    if row.get("stream_is_animation") is True:
        return True
    # Explicit, narrowly scoped corrections for verified hybrid films whose
    # TMDB genre list omits Animation. Never reject the Family genre itself.
    titles={norm(row.get(k)) for k in ("title","name","original_title","original_name","alternativeName","enName")}
    if titles & {"смешарикисквозьвселенные","smesharikiskvozvselennye","kikorikithroughuniverses"}:
        return True
    if row.get("source")=="tmdb" and row.get("media_type",row.get("type"))=="movie" and str(row.get("id"))=="1427128":
        return True
    if norm(row.get("type")) in {"cartoon","animatedseries","anime","animation","мультфильм","мультсериал","аниме"}:
        return True
    if any(str(g)=="16" for g in (row.get("genre_ids") or [])):
        return True
    genres={"мультфильм","мультсериал","мультфильмы","анимация","аниме","animation","animated","cartoon","anime"}
    return any(str(g.get("id"))=="16" or norm(g.get("name")) in genres
               for g in (row.get("genres") or []) if isinstance(g,dict))

def streaming_live_action(card):
    return card.get("stream_is_animation") is False and not is_animation(card)

def short(row):
    if kind(row) != "movie":
        return False
    runtime = number(row.get("movieLength"))
    genres = {norm(x.get("name")) for x in (row.get("genres") or []) if isinstance(x,dict)}
    return (0 < runtime < 40) or bool(genres & {"короткометражка","short","shortfilm"})

def exact_watch(row, name):
    return any(x.get("name")==name for x in (row.get("watchability") or {}).get("items",[]) if isinstance(x,dict))

def compatible_identity(row, card, media):
    if not isinstance(card,dict) or not card.get("id") or card.get("media_type") not in (None,media):
        return False
    if is_animation(card) or is_animation(row):
        return False
    codes=tm_country_codes(card)
    if codes and "RU" not in codes:
        return False
    date=day(card.get("release_date") or card.get("first_air_date"))
    year=number(row.get("year"))
    return not year or not date or abs(date.year-year)<=1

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
        self.resolve_diagnostics={}
        self.kp_blocked=False
        self.known_by_imdb={}
        self.kp_ratings={}
        for item in read(ROOT/"data/hot-discovery.json",{}).get("items",[]):
            imdb=item.get("surs_hot_imdb_id")
            if imdb and item.get("id") and item.get("type") in ("movie","tv"):
                self.known_by_imdb[imdb]=item
        for imdb,entry in read(ROOT/"data/hot-discovery-kp-cache.json",{}).get("entries",{}).items():
            if isinstance(entry,dict):
                self.kp_ratings[imdb]=entry
        self.quota = None
        self.quota_start = None
        self.quota_status = "unchecked"
        state["budget"] = {"date":str(now.date()),"calls":0,"status":"unchecked"}

    def refresh_quota(self):
        """Read the actual token quota without charging a movie request.
        If unavailable or malformed, fail closed for PoiskKino only."""
        self.quota = None
        self.quota_status = "unavailable"
        if not self.kp_key:
            return False
        try:
            req=urllib.request.Request(KP_BASE+"/token",headers={
                "Accept":"application/json","User-Agent":"SURS-Streaming-Discovery/1.0",
                "X-API-KEY":self.kp_key})
            with urllib.request.urlopen(req,timeout=12) as res:
                data=json.load(res)
            limit,used,remaining=(data[k] for k in ("requestsLimit","requestsUsed","requestsRemaining"))
            if any(type(n) is not int or n<0 for n in (limit,used,remaining)):
                raise ValueError("invalid quota counters")
            if used>limit or remaining>limit-used:
                raise ValueError("inconsistent quota counters")
            reserve=(limit*KP_RESERVE_PERCENT+99)//100
            self.quota={"limit":limit,"used":used,"remaining":remaining,
                        "reserve":reserve,"available":max(0,remaining-reserve),
                        "reset_at":data.get("resetAt"),"ttl":data.get("ttl")}
            if self.quota_start is None:
                self.quota_start=dict(self.quota)
            self.quota_status="ok"
            self.state["budget"]={"date":str(self.now.date()),"calls":used,
                                  "status":"ok",**self.quota}
            return True
        except (urllib.error.HTTPError,OSError,ValueError,TypeError,KeyError) as e:
            self.quota_status="error:"+str(getattr(e,"code","invalid_or_network"))
            self.errors["kp_quota:"+self.quota_status]=1
            self.state["budget"]["status"]=self.quota_status
            return False

    def quota_diagnostics(self):
        return {"status":self.quota_status,"start":self.quota_start,
                "current":self.quota,"movie_requests_attempted":self.kp_calls,
                "blocked":self.kp_blocked}

    def request(self, base, path, params, headers, source):
        with self.lock:
            if source=="kp":
                if (self.kp_blocked or self.quota is None or self.quota["available"]<=0
                        or (self.probe and self.kp_calls>=KP_PROBE_CAP)):
                    return None
                self.kp_calls+=1
                self.quota["available"]-=1
                self.quota["remaining"]-=1
                self.quota["used"]+=1
                self.state["budget"].update(self.quota,calls=self.quota["used"])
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
                if source=="kp" and code in (401,403,429):
                    self.kp_blocked=True
                    reason="unknown"
                    try:
                        message=e.read(8192).decode("utf-8",errors="replace").lower()
                        if any(x in message for x in ("лимит","quota","limit","too many")): reason="quota_or_pagination"
                        elif any(x in message for x in ("подпис","subscription","membership","telegram")): reason="subscription_or_membership"
                        elif any(x in message for x in ("token","ключ","api key","unauthorized")): reason="authentication"
                    except (AttributeError,OSError,ValueError):
                        pass
                    self.errors["kp_reason:"+reason]=1
            return None

    def kp(self,name,params,limit=CAP):
        if not self.kp_key:
            return None
        filters=[("watchability.items.name",name)] if name else []
        return self.request(KP_BASE,"/movie",[*filters,("limit",min(60,limit)),
            *[("selectFields",x) for x in FIELDS],*params],{"X-API-KEY":self.kp_key},"kp")

    def tm(self,path,params=()):
        if not (self.tm_token or self.tm_key):
            return None
        headers={"Authorization":"Bearer "+self.tm_token} if self.tm_token else {}
        args=list(params)+[("language","ru-RU")]
        if not self.tm_token:
            args.append(("api_key",self.tm_key))
        return self.request(TM_BASE,path,args,headers,"tm")

def tm_country_codes(card):
    return {str(x).upper() for x in (card.get("origin_country") or []) if isinstance(x,str)} | {
        str(x["iso_3166_1"]).upper() for x in (card.get("production_countries") or [])
        if isinstance(x,dict) and x.get("iso_3166_1")}

def russian_origin(card,filtered=False,kp=None):
    """Country of production, not licensing territory or original language."""
    codes=tm_country_codes(card)
    if codes and "RU" not in codes:
        return None
    if kp is not None:
        if not russian_country(kp):
            return None
        return "poiskkino_production_country"
    if "RU" in codes:
        return "tmdb_production_country"
    return "tmdb_origin_filter" if filtered else None

def origin_verified(card):
    return card.get("stream_country_ru") is True and card.get("stream_country_evidence") in (
        "poiskkino_production_country","tmdb_production_country","tmdb_origin_filter")

def normalize(card,media,kp=None,source="tmdb_provider"):
    date=card.get("release_date" if media=="movie" else "first_air_date") or ""
    if not card.get("id") or not str(card.get("poster_path") or "").startswith("/") or not day(date):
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
        out["genre_ids"]=[x["id"] for x in (card.get("genres") or []) if isinstance(x,dict) and x.get("id")]
    out.update({"source":"tmdb","type":media,"media_type":media,"title":title,"name":title,
                "stream_sources":[source],"stream_date":date,"stream_date_kind":"first_release",
                "stream_runtime":runtime or None,"stream_is_animation":is_animation(card) or is_animation(kp)})
    if kp:
        evidence=russian_origin(card,kp=kp)
        if evidence:
            out.update(stream_country_ru=True,stream_country_evidence=evidence)
        rating=kp.get("rating") or {}
        votes=kp.get("votes") or {}
        digital=day((kp.get("premiere") or {}).get("digital"))
        out.update({"stream_kp_id":kp.get("id"),"stream_kp_rating":number(rating.get("kp")),
                    "stream_kp_votes":number(votes.get("kp")),"stream_imdb_rating":number(rating.get("imdb")),
                    "stream_imdb_id":(kp.get("externalId") or {}).get("imdb")})
        out["stream_watch_names"]=[x.get("name") for x in (kp.get("watchability") or {}).get("items",[]) if isinstance(x,dict) and x.get("name")]
        if digital:
            out["stream_digital_date"]=str(digital)
            out["stream_date"]=str(digital)
            out["stream_date_kind"]="digital_premiere"
            out["stream_new_evidence"]="poiskkino_digital"
    seasons=[s for s in (card.get("seasons") or []) if isinstance(s,dict) and number(s.get("season_number"))>=2 and day(s.get("air_date"))]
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
    ext=row.get("externalId") or {}
    signature=[row.get("name"),row.get("alternativeName"),row.get("enName"),row.get("year"),ext.get("tmdb"),ext.get("imdb")]
    age=api.now.timestamp()-entry.get("at",0)
    diagnostics=getattr(api,"resolve_diagnostics",None)
    def finish(card,reason):
        if diagnostics is not None: diagnostics[key]=reason
        return card
    if cached and compatible_identity(row,cached,media) and 0<=age<(24*3600 if media=="tv" else 7*86400):
        result=normalize(cached,media,row,"poiskkino")
        return finish(result,"cache_hit" if result else "invalid_card_metadata")
    if entry.get("miss") and entry.get("resolver_version")==3 and entry.get("signature")==signature and 0<=age<12*3600:
        return finish(None,"cached_"+entry.get("reason","no_identity"))
    incomplete=False
    ambiguous=False
    searched=False
    filtered=False
    def tm_request(path,params=()):
        nonlocal incomplete
        result=api.tm(path,params)
        if result is None: incomplete=True
        return result
    card=None
    imdb=ext.get("imdb")
    known=api.known_by_imdb.get(imdb,{})
    tm=ext.get("tmdb") or (known.get("id") if known.get("type")==media else None)
    if str(tm).isdigit() and int(tm)>0:
        item=tm_request(f"/{media}/{tm}")
        if item and str(item.get("id"))==str(tm) and compatible_identity(row,item,media):
            if valid_candidate(row,item,media):
                card=item
            elif isinstance(imdb,str) and re.fullmatch(r"tt\d+",imdb):
                # An exact independent IMDb identifier may corroborate a
                # renamed/localized title; never relax country or year checks.
                ids=tm_request(f"/{media}/{tm}/external_ids") or {}
                if ids.get("imdb_id")==imdb:
                    card=item
    if not card and isinstance(imdb,str) and re.fullmatch(r"tt\d+",imdb):
        found=tm_request("/find/"+imdb,[("external_source","imdb_id")]) or {}
        hits=found.get("movie_results" if media=="movie" else "tv_results",[])
        hits=[x for x in hits if compatible_identity(row,x,media)]
        if len(hits)==1:
            card=hits[0]
    verified_external=bool(card)
    if not card:
        for title in dict.fromkeys(str(row.get(k) or "").strip() for k in ("name","alternativeName","enName")):
            if not title:
                continue
            args=[("query",title),("include_adult","false")]
            found=tm_request("/search/"+media,args)
            if found is None or not isinstance(found.get("results"),list):
                incomplete=True
                break
            searched=True
            exact=[x for x in found["results"] if valid_candidate(row,x,media)]
            hits=[x for x in exact if compatible_identity(row,x,media)]
            ambiguous=ambiguous or len(hits)>1
            filtered=filtered or bool(exact and not hits)
            if len(hits)==1:
                card=hits[0]
                break
            # A different title alias may disambiguate multiple exact hits.
            # Do not select by popularity or vote count.
    if not card:
        reason="api_incomplete" if incomplete or not searched else "ambiguous_identity" if ambiguous else "identity_filtered" if filtered else "no_identity"
        if reason!="api_incomplete":
            cache[key]={"at":api.now.timestamp(),"miss":True,"resolver_version":3,"signature":signature,"reason":reason}
        return finish(None,reason)
    # Avoid a redundant details call when KP supplied a verified movie runtime.
    if media=="movie" and not number(row.get("movieLength")) and "runtime" not in card:
        card=tm_request(f"/{media}/{card['id']}")
    elif media=="tv" and "seasons" not in card and number(row.get("year"))>=api.now.year-2:
        card=tm_request(f"/tv/{card['id']}") or card
    if not card or not compatible_identity(row,card,media) or (not verified_external and not valid_candidate(row,card,media)):
        return finish(None,"api_incomplete" if incomplete else "identity_filtered")
    keep={k:card[k] for k in ("id","title","name","original_title","original_name","release_date","first_air_date","poster_path","backdrop_path","overview","popularity","vote_average","vote_count","genres","genre_ids","runtime","seasons","origin_country","production_countries","production_companies","networks") if k in card}
    if "seasons" in keep:
        keep["seasons"]=[{k:s.get(k) for k in ("season_number","air_date")} for s in keep["seasons"] if isinstance(s,dict)]
    result=normalize(keep,media,row,"poiskkino")
    if result and not incomplete:
        cache[key]={"at":api.now.timestamp(),"card":keep}
    return finish(result,"matched" if result else "invalid_card_metadata")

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
            if old.get("stream_new_evidence")=="tmdb_ru_digital":
                old["stream_date_kind"]="tmdb_ru_digital"
            else:
                old["stream_date_kind"]="digital_premiere"
        by[key]=old
    return list(by.values())

def rating(card):
    return number(card.get("stream_kp_rating")) or number(card.get("vote_average"))

def votes(card):
    return number(card.get("stream_kp_votes")) or number(card.get("vote_count"))

def observation_age(value,now):
    try:
        age=(now-dt.datetime.fromisoformat(value)).total_seconds()
        return age if age>=0 else float("inf")
    except (ValueError,TypeError):
        return float("inf")

def lane_due(lane,now,seconds):
    return observation_age(lane.get("at"),now)>=seconds

def retain_premiere_lane(previous,cards,rows,now,slug=None):
    """Retain missing/unresolved premiere evidence for at most its original 48h.
    Explicitly contradictory KP metadata wins. Do not refresh retained timestamps.
    Called only for premiere lanes; other shelf ranking is untouched.
    """
    by={(c["media_type"],c["id"]):dict(c,stream_observed_at=now.isoformat()) for c in cards}
    current={str(r["id"]):r for r in rows if r.get("id")}
    for prior in previous.get("cards",[]):
        k=(prior["media_type"],prior["id"])
        at=prior.get("stream_observed_at",previous.get("at"))
        if k in by or observation_age(at,now)>48*3600: continue
        if not origin_verified(prior) or not streaming_live_action(prior): continue
        row=current.get(str(prior.get("stream_kp_id")))
        if row is not None:
            if not russian_country(row) or is_animation(row) or short(row) or kind(row)!=prior["media_type"]: continue
            if slug and not exact_watch(row,SERVICES[slug][2]): continue
            digital=(row.get("premiere") or {}).get("digital")
            if digital and not in_window(digital,now.date()): continue
            if digital and day(digital)!=day(prior.get("stream_date")): continue
        c=verify_vod(prior,SERVICES[slug],now.date()) if slug else prior
        if not c or not in_window(c.get("stream_date"),now.date()): continue
        if slug and not evidence_for_new(c,"vod",now.date()): continue
        by[k]=dict(prior,stream_observed_at=at)
    return {"at":now.isoformat(),"cards":list(by.values())}

def lane_cards(lane,now):
    return [dict(c,stream_observed_at=c.get("stream_observed_at",lane.get("at"))) for c in lane.get("cards",[])
            if observation_age(c.get("stream_observed_at",lane.get("at")),now)<=48*3600]

def in_window(value,today,days=120):
    date=day(value)
    return bool(date and today-dt.timedelta(days=days)<=date<=today)

def ru_digital(details,today):
    dates=[]
    for region in (details.get("release_dates") or {}).get("results",[]):
        if region.get("iso_3166_1")!="RU":
            continue
        for r in region.get("release_dates",[]):
            if r.get("type")==4 and day(r.get("release_date")):
                dates.append(day(r["release_date"]))
    date=min(dates,default=None)
    return date if date and in_window(date,today) else None

def ru_providers(details):
    data=(details.get("watch/providers") or {}).get("results",{}).get("RU",{})
    return {int(p["provider_id"]) for key in ("flatrate","free","ads")
            for p in (data.get(key) or []) if isinstance(p,dict) and str(p.get("provider_id","")).isdigit()}

def evidence_for_new(card,category,today):
    if not in_window(card.get("stream_date"),today) or category=="archive":
        return False
    if category=="network":
        return card["media_type"]=="tv" and bool(card.get("stream_platform_evidence"))
    if card["media_type"]=="tv" and day(card.get("first_air_date")) and day(card["first_air_date"])>today:
        return False
    if not card.get("stream_platform_evidence"):
        return False
    if card["media_type"]=="movie":
        return card.get("stream_new_evidence") in ("poiskkino_digital","tmdb_ru_digital") and not (0<number(card.get("stream_runtime"))<40)
    return card.get("stream_new_evidence") in ("poiskkino_digital","tmdb_ru_digital","verified_tv_first_air")

def verify_vod(card,service,today):
    c=dict(card)
    name=service[2]
    evidence=[]
    if "poiskkino" in c.get("stream_sources",[]) and name:
        # Legacy per-service lanes were already filtered by exact_watch.
        known=c.get("stream_watch_names")
        if known is None or name in known:
            evidence.append("poiskkino_watchability")
    if "tmdb_provider" in c.get("stream_sources",[]):
        evidence.append("tmdb_ru_provider")
    if not evidence:
        return None
    c["stream_platform_evidence"]=evidence
    c["stream_platform"]=next(k for k,v in SERVICES.items() if v==service)
    if c["media_type"]=="tv" and day(c.get("first_air_date")) and day(c["first_air_date"])>today:
        c.pop("stream_new_evidence",None)
        return c
    if c.get("stream_digital_date") and in_window(c["stream_digital_date"],today):
        c["stream_date"]=c["stream_digital_date"]
        c["stream_new_evidence"]=c.get("stream_new_evidence") or "poiskkino_digital"
    elif c.get("stream_digital_date"):
        c.pop("stream_new_evidence",None)
    elif c["media_type"]=="tv" and in_window(c.get("first_air_date"),today):
        c["stream_date"]=c["first_air_date"]
        c["stream_date_kind"]="first_release"
        c["stream_new_evidence"]="verified_tv_first_air"
    return c

def sections(cards,today,category=None):
    out={}
    for media in ("all","movie","tv"):
        group=[x for x in cards if media=="all" or x["media_type"]==media]
        recent=[x for x in group if (evidence_for_new(x,category,today) if category else in_window(x.get("stream_date"),today))]
        seasons=[x for x in group if x["media_type"]=="tv" and (d:=day(x.get("stream_season_date"))) and today-dt.timedelta(days=45)<=d<=today]
        ranked=[x for x in group if votes(x)>=30 and rating(x)>0]
        # External demand, NOT platform views. Lifetime votes are a separate sort.
        def popularity(x):
            return number(x.get("popularity")) + min(30,number(x.get("stream_vote_growth"))*2)
        out[media]={"new":[x["media_type"]+":"+str(x["id"]) for x in sorted(recent,key=lambda x:(x["stream_date"],votes(x)),reverse=True)[:120]],
          "popular":[x["media_type"]+":"+str(x["id"]) for x in sorted(group,key=lambda x:(popularity(x),votes(x)),reverse=True)[:120]],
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
    result={}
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
        base.extend([("with_origin_country","RU"),("without_genres","16")])
        field="release_date" if media=="movie" else "first_air_date"
        date_filters=[(field+".gte",str(now-dt.timedelta(days=120))),(field+".lte",str(now)),("sort_by",field+".desc")]
        if media=="movie":
            date_filters += [("region","RU"),("with_release_type","4")]
        opts=[("new",date_filters)]
        if media=="tv":
            opts.append(("seasons",[("air_date.gte",str(now-dt.timedelta(days=45))),("air_date.lte",str(now)),("sort_by","popularity.desc")]))
        if category=="archive":
            opts=[]
        if wide:
            opts += [("popular",[("sort_by","popularity.desc")]),("rating",[("sort_by","vote_average.desc"),("vote_count.gte","30")]),("votes",[("sort_by","vote_count.desc")])]
        for lane,query in opts:
            extra=[("with_runtime.gte","40")] if media=="movie" else []
            data=api.tm("/discover/"+media,base+query+extra+[("include_adult","false")])
            label="tm_"+media+"_"+lane
            health[media+":"+lane]="ok" if data and isinstance(data.get("results"),list) else "error"
            if not data or not isinstance(data.get("results"),list):
                continue
            result[label]=[]
            for hit in data.get("results",[])[:20]:
                if not russian_origin(hit,filtered=True) or is_animation(hit):
                    continue
                card=hit
                if lane=="seasons":
                    card=api.tm("/tv/"+str(hit["id"])) or {}
                evidence=russian_origin(card,filtered=True)
                if not evidence or is_animation(card):
                    continue
                entry=normalize(card,media,source="tmdb_provider" if provider else ("tmdb_archive" if category=="archive" else "tmdb_network"))
                if entry:
                    entry.update(stream_country_ru=True,stream_country_evidence=evidence)
                    if lane=="new" and media=="movie":
                        entry["stream_digital_date"]=entry["stream_date"]
                        entry["stream_date_kind"]="tmdb_ru_digital"
                        entry["stream_new_evidence"]="tmdb_ru_digital"
                    result[label].append(entry)
    return result,health

def validate_payload(payload):
    slug=payload.get("service")
    if slug not in (*SERVICES,"russian") or payload.get("schema")!=1:
        raise ValueError("Invalid service payload")
    keys=set()
    for c in payload["items"]:
        key=c["media_type"]+":"+str(c["id"])
        if key in keys or c["media_type"] not in ("movie","tv") or c.get("source")!="tmdb" or not str(c.get("poster_path","")).startswith("/"):
            raise ValueError("Invalid or duplicate card")
        if payload["kind"]=="vod" and not set(c["stream_sources"]) & {"poiskkino","tmdb_provider"}:
            raise ValueError("Network-only content in VOD catalog")
        if payload.get("quality_version")==QUALITY_VERSION:
            if slug in SERVICES and not origin_verified(c):
                raise ValueError("Unverified Russian production country")
            if not streaming_live_action(c):
                raise ValueError("Animation or unverified animation metadata in Russian catalog")
        if payload.get("quality_version")==QUALITY_VERSION and payload["kind"]=="vod":
            if c.get("stream_platform")!=slug or not c.get("stream_platform_evidence"):
                raise ValueError("Missing platform provenance")
        if payload["kind"]=="premieres":
            if c.get("stream_country_ru") is not True or not day(c.get("stream_date")):
                raise ValueError("Unverified Russian premiere")
            if c["media_type"]=="movie" and number(c.get("stream_runtime"))<40 and c.get("stream_runtime_evidence")!="tmdb_discover_filter":
                raise ValueError("Unverified movie runtime")
        if c["media_type"]=="movie" and 0<number(c.get("stream_runtime"))<40:
            raise ValueError("Short film in catalog")
        keys.add(key)
    for media,group in payload["sections"].items():
        for lane,refs in group.items():
            if len(refs)>120 or len(set(refs))!=len(refs) or not set(refs)<=keys:
                raise ValueError("Invalid section index")
            if media!="all" and any(not ref.startswith(media+":") for ref in refs):
                raise ValueError("Incorrect media type")
    return True

def russian_country(row):
    return any(norm(x.get("name")) in ("россия","russia","russianfederation") for x in (row.get("countries") or []) if isinstance(x,dict))

def recent_premiere(row,today):
    digital=(row.get("premiere") or {}).get("digital")
    if digital:
        return (day(digital),"digital") if in_window(digital,today) else (None,None)
    if kind(row)=="tv" and (row.get("watchability") or {}).get("items"):
        value=(row.get("premiere") or {}).get("russia")
        if in_window(value,today):
            return day(value),"tv_online"
    return None,None

def national_kp_card(api,row,cache):
    if not russian_country(row) or short(row) or is_animation(row):
        return None
    date,field=recent_premiere(row,api.now.date())
    if not date:
        return None
    card=resolve(api,row,cache)
    if not card or not streaming_live_action(card) or (card["media_type"]=="movie" and number(card.get("stream_runtime"))<40):
        return None
    if card["media_type"]=="tv" and day(card.get("first_air_date")) and day(card["first_air_date"])>api.now.date():
        return None
    card.update(stream_country_ru=True,stream_date=str(date),stream_date_kind="russian_"+field,
                stream_new_evidence="poiskkino_digital" if field=="digital" else "verified_tv_first_air",
                stream_sources=["poiskkino"])
    return card

def national_tm_card(row,media,today,details=None):
    details=details or {}
    if is_animation(row) or is_animation(details):
        return None
    countries=[x.get("iso_3166_1") for x in (details.get("production_countries") or row.get("production_countries") or []) if isinstance(x,dict)]
    countries+=details.get("origin_country") or row.get("origin_country") or []
    if countries and "RU" not in countries:
        return None
    if media=="movie":
        runtime=number(details.get("runtime") or row.get("runtime"))
        if runtime and runtime<40:
            return None
        # The discovery query was region=RU and with_release_type=4.
        date=ru_digital(details,today) if details.get("release_dates") is not None else day(row.get("release_date"))
        if not date or not in_window(date,today):
            return None
        card=normalize(dict(row,runtime=runtime or None),media,source="tmdb_country")
        if not card:return None
        card.update(stream_date=str(date),stream_digital_date=str(date),stream_date_kind="tmdb_ru_digital",
                    stream_new_evidence="tmdb_ru_digital",stream_country_ru=True)
        if not runtime:
            card["stream_runtime_evidence"]="tmdb_discover_filter"
        return card
    if not ru_providers(details):
        return None
    date=day(row.get("first_air_date"))
    if not date or not in_window(date,today):
        return None
    card=normalize(row,media,source="tmdb_country")
    if card:
        card.update(stream_country_ru=True,stream_date_kind="verified_tv_first_air",
                    stream_new_evidence="verified_tv_first_air",stream_platform_evidence=["tmdb_ru_provider"])
    return card

def national_merge(rows,today):
    groups={}
    for card in rows:
        date=day(card.get("stream_date"))
        if not streaming_live_action(card) or not card.get("stream_country_ru") or not date or not today-dt.timedelta(days=120)<=date<=today:
            continue
        if card.get("stream_new_evidence") not in ("poiskkino_digital","tmdb_ru_digital","verified_tv_first_air"):
            continue
        if card["media_type"]=="movie" and number(card.get("stream_runtime"))<40 and card.get("stream_runtime_evidence")!="tmdb_discover_filter":
            continue
        key=(card["media_type"],card["id"])
        old=groups.get(key)
        if not old:
            groups[key]=dict(card)
            continue
        sources=sorted(set(old["stream_sources"]+card["stream_sources"]))
        # An explicit regional/digital date outranks a global first release.
        score=lambda x:(x.get("stream_date_kind","").startswith("russian_"),x["stream_date"])
        winner,other=(dict(card),old) if score(card)>score(old) else (dict(old),card)
        for k,v in other.items():
            if k.startswith("stream_") and v and not winner.get(k):
                winner[k]=v
        winner["stream_sources"]=sources
        groups[key]=winner
    return sorted(groups.values(),key=lambda x:(x["stream_date"],votes(x)),reverse=True)

def build_russian_premieres(api,state,slot,audit=False):
    if state.get("national_slot")==slot and (audit or (OUT/"russian.json").exists()):
        return None
    today=api.now.date()
    start=today-dt.timedelta(days=120)
    span=start.strftime("%d.%m.%Y")+"-"+today.strftime("%d.%m.%Y")
    stored=state.setdefault("national_lanes",{})
    cache=state.setdefault("matches",{})
    diagnostics={}
    # Two requests per two-hour run: alternate release fields; each field is
    # refreshed every four hours. First run loads both if quota permits.
    tv_fields=sorted(("digital","russia"),key=lambda field: observation_age(stored.get("kp_"+field+"_tv",{}).get("at"),api.now),reverse=True)
    fields=[("digital","movie"),(tv_fields[0],"tv")]
    candidates={}
    raw_candidates={}
    for field,media in fields:
        lane="kp_"+field+"_"+media
        filters=[("countries.name","Россия"),("isSeries","true" if media=="tv" else "false"),
                 ("premiere."+field,span),("sortField","premiere."+field),("sortType","-1")]
        raw=api.kp(None,filters,limit=60)
        if not raw or not isinstance(raw.get("docs"),list):
            diagnostics[lane]={"status":"unavailable"}
            continue
        rows=[r for r in raw["docs"] if r.get("id") and russian_country(r) and kind(r)==media and not short(r) and not is_animation(r)
              and recent_premiere(r,today)[0]]
        candidates[lane]=rows
        raw_candidates[lane]=raw["docs"]
        diagnostics[lane]={"status":"ok","returned":len(raw["docs"]),"eligible":len(rows),"has_next":bool(raw.get("hasNext"))}
    tasks={}
    for lane,rows in candidates.items():
        for r in rows:
            tasks.setdefault(str(r["id"])+":"+kind(r),r)
    resolved={}
    # Share the main resolver/cache; bound extra national matching to keep
    # a minimum of 900 TMDB requests available for the streaming catalogs.
    before=api.tm_calls
    def work(pair):
        key,row=pair
        if api.tm_calls-before>=600:
            return key,None
        try:
            return key,national_kp_card(api,row,cache)
        except (TypeError,ValueError,KeyError):
            return key,None
    with cf.ThreadPoolExecutor(max_workers=6) as pool:
        for key,card in pool.map(work,tasks.items()):
            if card:
                resolved[key]=card
    for lane,rows in candidates.items():
        cards=[resolved[key] for r in rows if (key:=str(r["id"])+":"+kind(r)) in resolved]
        diagnostics[lane]["matched"]=len(cards)
        previous=stored.get(lane,{})
        stored[lane]=retain_premiere_lane(previous,cards,raw_candidates[lane],api.now)
        fresh_keys={(c["media_type"],c["id"]) for c in cards}
        diagnostics[lane]["retained"]=sum((c["media_type"],c["id"]) not in fresh_keys for c in stored[lane]["cards"])
        reasons={}
        for r in rows:
            key=str(r["id"])+":"+kind(r)
            if key not in resolved:
                reason=api.resolve_diagnostics.get(key,"premiere_metadata_or_budget")
                reasons[reason]=reasons.get(reason,0)+1
        diagnostics[lane]["unmatched_reasons"]=reasons
    for media in ("movie","tv"):
        field="release_date" if media=="movie" else "first_air_date"
        lane="tm_"+media
        cards=[]
        complete=True
        for page in (1,2,3):
            params=[("with_origin_country","RU"),("without_genres","16"),(field+".gte",str(start)),(field+".lte",str(today)),
                    ("sort_by",field+".desc"),("include_adult","false"),("page",str(page))]
            if media=="movie":
                params += [("with_runtime.gte","40"),("region","RU"),("with_release_type","4")]
            raw=api.tm("/discover/"+media,params)
            if not raw or not isinstance(raw.get("results"),list):
                complete=False
                break
            def check(r):
                if is_animation(r):return None
                details=api.tm("/"+media+"/"+str(r.get("id")),[("append_to_response","release_dates,watch/providers" if media=="movie" else "watch/providers")])
                if not details and media=="tv":return None
                return national_tm_card(r,media,today,details)
            with cf.ThreadPoolExecutor(max_workers=6) as pool:
                cards.extend(c for c in pool.map(check,raw["results"]) if c)
            if page>=number(raw.get("total_pages")):
                break
        if complete:
            stored[lane]={"at":api.now.isoformat(),"cards":cards}
        elif cards and not stored.get(lane):
            stored[lane]={"at":api.now.isoformat(),"cards":cards}
        diagnostics[lane]={"status":"ok" if complete else "partial","matched":len(cards)}
    usable=[c for value in stored.values() for c in lane_cards(value,api.now)]
    # Reuse recently observed platform lanes without another PoiskKino call.
    # This recovers Russian online premieres even if the country endpoint
    # fails. Origin is independently checked via TMDB details.
    platform_cards={}
    for slug,lanes in state.get("lanes",{}).items():
        service=SERVICES.get(slug)
        if not service or service[4]!="vod":
            continue
        for lane in lanes.values():
            if api.now.timestamp()-dt.datetime.fromisoformat(lane["at"]).timestamp()>48*3600:
                continue
            for raw in lane_cards(lane,api.now):
                c=verify_vod(raw,service,today)
                if not c or not streaming_live_action(c) or not evidence_for_new(c,"vod",today):
                    continue
                key=c["media_type"]+":"+str(c["id"])
                c["stream_observed_at"]=raw["stream_observed_at"]
                if key not in platform_cards or c["stream_observed_at"]>platform_cards[key]["stream_observed_at"]:
                    platform_cards[key]=c
    ordered=sorted(platform_cards.values(),key=lambda c:c["stream_date"],reverse=True)
    # Keep both media types covered; don't spend the whole budget on movies.
    selected_platform=[c for media in ("movie","tv") for c in [x for x in ordered if x["media_type"]==media][:60]]
    def verify_origin(c):
        details=api.tm("/"+c["media_type"]+"/"+str(c["id"]))
        if not details or is_animation(details):return None
        countries={x.get("iso_3166_1") for x in (details.get("production_countries") or []) if isinstance(x,dict)}
        countries.update(details.get("origin_country") or [])
        if "RU" not in countries:return None
        result=dict(c,stream_country_ru=True)
        if "tmdb_country" not in result["stream_sources"]:
            result["stream_sources"]=result["stream_sources"]+["tmdb_country"]
        if c["media_type"]=="movie":
            runtime=number(details.get("runtime") or c.get("stream_runtime"))
            if runtime<40:return None
            result["stream_runtime"]=runtime
        return result
    with cf.ThreadPoolExecutor(max_workers=6) as pool:
        platform_verified=[c for c in pool.map(verify_origin,selected_platform) if c]
    diagnostics["platform_cache"]={"status":"ok","checked":len(selected_platform),"matched":len(platform_verified)}
    usable+=platform_verified
    payload,summary=national_payload(usable,today,api.now.isoformat(),{k:v["at"] for k,v in stored.items()},diagnostics)
    print("RUSSIAN_PREMIERES",json.dumps(summary,ensure_ascii=False),flush=True)
    if not audit:
        write(OUT/"russian.json",payload)
        state["national_slot"]=slot
    return summary

def national_payload(usable,today,generated,source_updates,diagnostics):
    cards=national_merge(usable,today)
    # National feeds use a separate new-only section; cap each media type
    # independently rather than sacrificing TV to a large movie catalogue.
    groups={}
    selected={}
    for media in ("movie","tv","all"):
        rows=[c for c in cards if media=="all" or c["media_type"]==media][:120]
        keys=[c["media_type"]+":"+str(c["id"]) for c in rows]
        groups[media]={"new":keys,"popular":[],"rating":[],"votes":[],"seasons":[]}
        for c,key in zip(rows,keys):
            selected[key]=c
    payload={"schema":1,"quality_version":QUALITY_VERSION,"service":"russian","kind":"premieres","generated_at":generated,
             "source_updates":source_updates,
             "items":list(selected.values()),"sections":groups,"diagnostics":diagnostics}
    validate_payload(payload)
    summary={"films":len(groups["movie"]["new"]),"series":len(groups["tv"]["new"]),
             "poiskkino":sum("poiskkino" in c["stream_sources"] for c in selected.values()),
             "tmdb":sum("tmdb_country" in c["stream_sources"] for c in selected.values()),
             "lanes":diagnostics}
    return payload,summary

def revalidate_legacy_card(card,details,slug,today):
    """Recheck a previously observed platform premiere, not a new rights claim."""
    if not isinstance(details,dict) or card.get("media_type") not in ("tv","movie"): return None
    media=card["media_type"]
    if str(card.get("id"))!=str(details.get("id")) or not card.get("id"): return None
    old_titles={norm(card.get(k)) for k in ("title","name","original_title","original_name")} - {""}
    new_titles={norm(details.get(k)) for k in ("title","name","original_title","original_name")} - {""}
    field="first_air_date" if media=="tv" else "release_date"
    if not old_titles & new_titles or not day(card.get(field)) or day(card[field])!=day(details.get(field)): return None
    if russian_origin(details)!="tmdb_production_country" or not details.get("genres") or is_animation(details) or is_animation(card): return None
    if media=="movie" and (number(details.get("runtime"))<40 or short(card)): return None
    if slug not in SERVICES or SERVICES[slug][4]!="vod" or card.get("stream_platform")!=slug: return None
    if "poiskkino" not in card.get("stream_sources",[]) or "poiskkino_watchability" not in card.get("stream_platform_evidence",[]): return None
    if card.get("stream_new_evidence")!="poiskkino_digital" or card.get("stream_date")!=card.get("stream_digital_date") or not in_window(card.get("stream_date"),today): return None
    if media=="movie" and ru_digital(details,today)!=day(card["stream_date"]): return None
    if media=="tv" and day(details[field])>day(card["stream_date"]): return None
    result=dict(card,stream_country_ru=True,stream_country_evidence="tmdb_production_country",stream_is_animation=False,stream_legacy_revalidated=True)
    if media=="movie": result["stream_runtime"]=number(details["runtime"])
    return result

def recover_legacy_premieres(api,state,now):
    """Bounded migration recovery; never extend historical availability TTL."""
    report={"checked":0,"restored":0,"rejected":0,"expired":0,"pending":0,"by_service":{}}
    pending=state.setdefault("legacy_premiere_pending",{})
    seed=read(ROOT/"data"/"streaming-legacy-premieres.json",{})
    if not state.get("legacy_seed_loaded"):
        for slug,rows in seed.get("services",{}).items():
            for c in rows:
                if isinstance(c,dict) and c.get("id") and c.get("media_type"):
                    pending.setdefault(slug+"|"+c["media_type"]+":"+str(c["id"]),{"slug":slug,"card":c})
        state["legacy_seed_loaded"]=True
    # Recover across services fairly and deduplicate TMDB detail requests.
    checked={}
    for k,item in sorted(list(pending.items()),key=lambda x:(x[1]["card"].get("stream_date",""),x[0]),reverse=True):
        c=item["card"]; slug=item["slug"]
        try: age=(now-dt.datetime.fromisoformat(c["stream_observed_at"])).total_seconds()
        except (ValueError,TypeError,KeyError): age=10**9
        if not 0<=age<=48*3600:
            pending.pop(k,None);report["expired"]+=1;continue
        if slug not in SERVICES or SERVICES[slug][4]!="vod":
            pending.pop(k,None);report["rejected"]+=1;continue
        identity=(c["media_type"],c["id"])
        if identity not in checked:
            if len(checked)>=64 or any(api.errors.get("tm:"+str(n),0) for n in (401,403,429)): continue
            checked[identity]=api.tm("/"+identity[0]+"/"+str(identity[1]),[("append_to_response","release_dates")] if identity[0]=="movie" else [])
        details=checked[identity]
        if details is None: continue
        report["checked"]+=1
        restored=revalidate_legacy_card(c,details,slug,now.date())
        pending.pop(k,None)
        if not restored:
            report["rejected"]+=1;continue
        lanes=state.setdefault("lanes",{}).setdefault(slug,{})
        # Separate lane per observation preserves each historical TTL.
        at=c["stream_observed_at"]; label="legacy_revalidated:"+at
        lane=lanes.setdefault(label,{"at":at,"cards":[]})
        if not any(x["media_type"]==restored["media_type"] and x["id"]==restored["id"] for x in lane["cards"]):
            lane["cards"].append(restored)
        report["restored"]+=1
        report["by_service"][slug]=report["by_service"].get(slug,0)+1
    report["pending"]=len(pending)
    return report

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--audit",action="store_true")
    args=parser.parse_args()
    now=dt.datetime.now(UTC)
    state={} if args.audit else read(STATE,{})
    api=API(state,now,args.audit)
    if not api.kp_key or not (api.tm_key or api.tm_token):
        raise SystemExit("Required API credentials missing")
    api.refresh_quota()
    print("KP_QUOTA_START",json.dumps(api.quota_diagnostics(),ensure_ascii=False))
    slot=str(now.date())+":"+str(now.hour//2)
    if state.get("quality_version")!=QUALITY_VERSION:
        state.pop("national_slot",None)
        state.pop("slot",None)
        state.pop("national_lanes",None)
        state.pop("wide_slot",None)
        state.pop("sts_date",None)
        # Do not re-publish licensed imports from the previous unfiltered lanes.
        pending=state.setdefault("legacy_premiere_pending",{})
        for slug,lanes in state.get("lanes",{}).items():
            for lane in lanes.values():
                for c in lane.get("cards",[]):
                    if not origin_verified(c) and c.get("id") and c.get("media_type"):
                        old=dict(c,stream_observed_at=lane.get("at"))
                        pending.setdefault(slug+"|"+c["media_type"]+":"+str(c["id"]),{"slug":slug,"card":old})
                lane["cards"]=[c for c in lane.get("cards",[]) if origin_verified(c) and streaming_live_action(c)]
        state["quality_version"]=QUALITY_VERSION
    if state.get("coverage_revision")!=2:
        state.pop("slot",None)
        state["coverage_revision"]=2
    recovery=recover_legacy_premieres(api,state,now) if not args.audit else {}
    print("LEGACY_RECOVERY",json.dumps(recovery,ensure_ascii=False))
    if recovery.get("restored"): state.pop("slot",None)
    national=build_russian_premieres(api,state,slot,args.audit)
    if not args.audit and state.get("slot")==slot:
        # A new national feed can be introduced without refetching streaming
        # lanes or double-spending the existing slot's API budget.
        state["matches"]={k:v for k,v in sorted(state.get("matches",{}).items(),key=lambda x:x[1]["at"],reverse=True)[:3500]}
        api.refresh_quota()
        write(STATE,state)
        manifest=read(OUT/"manifest.json",{})
        if national:
            manifest["russian_premieres"]=national
        manifest.setdefault("diagnostics",{})["kp_quota"]=api.quota_diagnostics()
        write(OUT/"manifest.json",manifest)
        print("KP_QUOTA_END",json.dumps(api.quota_diagnostics(),ensure_ascii=False))
        print("Streaming slot already processed; national feed checked")
        return
    cache=state.setdefault("matches",{})
    old=state.setdefault("lanes",{})
    wide=args.audit or state.get("wide_slot")!=str(now.date())+":"+str(now.hour//12)
    # VOD digital every four hours: 42 + 56 wide + 7 STS + 24 national
    # = 129 daily requests plus 42 targeted TV premieres (171 nominal);
    # the actual token quota governs the cap.
    rank_lane="popular" if now.hour<12 else "rating"
    start=(now.date()-dt.timedelta(days=120)).strftime("%d.%m.%Y")
    end=now.date().strftime("%d.%m.%Y")
    providers=tm_sources(api)
    if args.audit:
        for name in ("ТНТ","СТС","More.TV","more.tv","More TV"):
            data=api.kp(name,[("withCount","true")])
            print("EXTRA_PROVIDER",name,"total",data.get("total") if data else None,"sample",len(data.get("docs",[])) if data else None)
    all_kp={}
    raw_kp={}
    # Fetch digital premieres for EVERY service before any wide query. The
    # remaining quota is spread across provider/section lanes fairly.
    queries=[]
    for slug,service in SERVICES.items():
        name=service[2]
        if not name or (slug=="sts" and not args.audit and state.get("sts_date")==str(now.date())):
            continue
        if args.audit or lane_due(old.get(slug,{}).get("digital",{}),now,4*3600):
            queries.append((slug,"digital",[("premiere.digital",start+"-"+end),("sortField","premiere.digital"),("sortType","-1")]))
    # Catch recently premiered series even when digital date is not populated.
    # This is not a platform addition date; membership remains mandatory.
    for slug,service in SERVICES.items():
        if service[4]!="vod" or not service[2]:
            continue
        if args.audit or lane_due(old.get(slug,{}).get("tv_premiere",{}),now,4*3600):
            queries.append((slug,"tv_premiere",[("isSeries","true"),("premiere.russia",start+"-"+end),("sortField","premiere.russia"),("sortType","-1")]))
    for tag,is_series in (("movie","false"),("tv","true")):
        for lane,filters in (
            ("recent",[("year",str(now.year-1)+"-"+str(now.year)),("sortField","year"),("sortType","-1")]),
            ("popular",[("sortField","votes.kp"),("sortType","-1")]),
            ("rating",[("votes.kp","30-100000000"),("sortField","rating.kp"),("sortType","-1")])):
            for slug,service in SERVICES.items():
                if not service[2] or (slug!="sts" and not wide) or (slug=="sts" and not args.audit and state.get("sts_date")==str(now.date())):
                    continue
                if slug!="sts" and not args.audit and lane not in ("recent",rank_lane):
                    continue
                queries.append((slug,tag+"_"+lane,[("isSeries",is_series)]+filters))
    for slug,lane,query in queries:
        name=SERVICES[slug][2]
        raw=api.kp(name,[("countries.name","Россия")]+query)
        if not raw or not isinstance(raw.get("docs"),list):
            print("KP_LANE",slug,lane,"error")
            continue
        candidates=[r for r in raw["docs"] if r.get("id") and exact_watch(r,name) and russian_country(r) and kind(r) and not short(r) and not is_animation(r)]
        all_kp[(slug,lane)]=candidates
        raw_kp[(slug,lane)]=raw["docs"]
        print("KP_LANE",slug,lane,"returned",len(raw["docs"]),"eligible",len(candidates))
    # TMDB provider/network lanes first, with a bounded request budget.
    tm_data={}
    for slug,service in SERVICES.items():
        cards,health=collect_tm(api,service,providers,wide)
        tm_data[slug]=(cards,health)
    # Round-robin across providers. Deduplicate matching tasks by KP ID.
    tasks={}
    lane_priority=("tv_recent","movie_recent","tv_popular","movie_popular","tv_rating","movie_rating")
    for index in range(CAP):
        for lane in ("digital","tv_premiere"):
            for slug in SERVICES:
                rows=all_kp.get((slug,lane),[])
                if index<len(rows):
                    r=rows[index]
                    tasks.setdefault(str(r["id"])+":"+kind(r),r)
    for index in range(CAP):
        for lane in lane_priority:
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
    with cf.ThreadPoolExecutor(max_workers=8) as pool:
        for key,card in pool.map(work,tasks.items()):
            if card and origin_verified(card) and streaming_live_action(card):
                resolved[key]=card
            elif card:
                api.resolve_diagnostics[key]="unverified_origin_or_animation"
            elif key not in api.resolve_diagnostics:
                api.resolve_diagnostics[key]="invalid_candidate_or_metadata"
    matching_lanes={}
    for (slug,lane),rows in all_kp.items():
        cards=[resolved[k] for r in rows if (k:=str(r["id"])+":"+kind(r)) in resolved]
        reasons={}
        for r in rows:
            k=str(r["id"])+":"+kind(r)
            if k not in resolved:
                reason=api.resolve_diagnostics.get(k,"unclassified")
                reasons[reason]=reasons.get(reason,0)+1
        matching_lanes[slug+":"+lane]={"eligible":len(rows),"matched":len(cards),"unmatched_reasons":reasons}
        if lane in ("digital","tv_premiere") and SERVICES[slug][4]=="vod":
            previous=old.get(slug,{}).get(lane,{})
            old.setdefault(slug,{})[lane]=retain_premiere_lane(previous,cards,raw_kp[(slug,lane)],now,slug)
            fresh_keys={(c["media_type"],c["id"]) for c in cards}
            matching_lanes[slug+":"+lane]["retained"]=sum((c["media_type"],c["id"]) not in fresh_keys for c in old[slug][lane]["cards"])
            continue
        # Never erase a valid prior lane because of exhaustion/matching failure.
        if cards or not rows:
            previous=old.get(slug,{}).get(lane,{})
            if not cards and previous.get("cards"):
                continue
            if previous.get("cards") and len(cards)<max(1,len(previous["cards"])//3):
                continue
            old.setdefault(slug,{})[lane]={"at":now.isoformat(),"cards":cards}
        print("MATCH",slug,lane,len(cards),"/",len(rows))
    if all(("sts",lane) in all_kp for lane in ("digital",*lane_priority)):
        state["sts_date"]=str(now.date())
    manifest={"schema":1,"generated_at":now.isoformat(),"services":{}}
    if national:
        manifest["russian_premieres"]=national
    else:
        previous_national=read(OUT/"manifest.json",{}).get("russian_premieres")
        if previous_national:
            manifest["russian_premieres"]=previous_national
    national_platform_cards=[]
    for slug,service in SERVICES.items():
        tm_lanes,health=tm_data[slug]
        prior=old.setdefault(slug,{})
        for label,cards in tm_lanes.items():
            previous=prior.get(label,{}).get("cards",[])
            if cards or not previous:
                prior[label]={"at":now.isoformat(),"cards":cards}
        usable=[x for lane in prior.values() for x in lane_cards(lane,now)]
        merged=merge_cards([c for c in usable if origin_verified(c) and streaming_live_action(c)])
        previous_file=read(OUT/(slug+".json"),{})
        previous_items={(x.get("media_type"),x.get("id")):x for x in previous_file.get("items",[])}
        for card in merged:
            prev=previous_items.get((card["media_type"],card["id"]),{})
            ext=api.kp_ratings.get(card.get("stream_imdb_id"),{})
            kp=ext.get("kp") or {}
            imdb=ext.get("imdb") or {}
            if not card.get("stream_kp_rating") and number(kp.get("value")):
                card["stream_kp_rating"]=number(kp["value"])
                card["stream_kp_votes"]=number(kp.get("votes"))
                card["stream_rating_source"]="kinopoisk_unofficial_cache"
            if not card.get("stream_imdb_rating") and number(imdb.get("value")):
                card["stream_imdb_rating"]=number(imdb["value"])
            hot=api.known_by_imdb.get(card.get("stream_imdb_id"),{})
            ratings=hot.get("surs_hot_ratings") or {}
            if ratings:
                card["stream_external_ratings"]=ratings
            if prev.get("stream_kp_votes") and card.get("stream_kp_votes"):
                card["stream_vote_growth"]=max(0,number(card["stream_kp_votes"])-number(prev["stream_kp_votes"]))
        if service[4]=="vod":
            merged=[c for x in merged if (c:=verify_vod(x,service,now.date()))]
        elif service[4]=="network":
            merged=[dict(x,stream_platform=slug,stream_platform_evidence=["tmdb_network"]) for x in merged if "tmdb_network" in x["stream_sources"]]
        groups=sections(merged,now.date(),service[4])
        referenced={k for group in groups.values() for lane in group.values() for k in lane}
        items=[x for x in merged if x["media_type"]+":"+str(x["id"]) in referenced]
        payload={"schema":1,"quality_version":QUALITY_VERSION,"service":slug,"kind":service[4],"generated_at":now.isoformat(),
                 "source_updates":{k:v["at"] for k,v in prior.items()},"items":items,"sections":groups,
                 "diagnostics":{"tmdb":health,"count":len(items)}}
        new_keys=set(groups["all"]["new"])
        new_cards=[c for c in items if c["media_type"]+":"+str(c["id"]) in new_keys]
        if service[4]=="vod":
            national_platform_cards.extend(c for c in new_cards if "poiskkino" in c["stream_sources"] and origin_verified(c))
        evidence_counts={}
        for c in new_cards:
            key=c.get("stream_new_evidence","network_air_date")
            evidence_counts[key]=evidence_counts.get(key,0)+1
        manifest["services"][slug]={"count":len(items),"kind":service[4],"new":len(new_cards),"seasons":len(groups["tv"]["seasons"]),"source_updates":payload["source_updates"],
            "new_evidence":evidence_counts,"latest_new_date":max((c["stream_date"] for c in new_cards),default=None),
            "platform_addition_dates_available":False}
        print("SERVICE",slug,json.dumps(manifest["services"][slug],ensure_ascii=False))
        validate_payload(payload)
        # Keep a last known good nonempty snapshot on a total or new-lane failure.
        if not args.audit and previous_file.get("quality_version")==QUALITY_VERSION:
            try:
                age=(now-dt.datetime.fromisoformat(previous_file["generated_at"])).total_seconds()
                validate_payload(previous_file)
                if 0<=age<=48*3600 and (not items and previous_file["items"] or not groups["all"]["new"] and previous_file["sections"]["all"]["new"]):
                    print("BASELINE_FALLBACK",slug,flush=True)
                    payload=previous_file
                    manifest["services"][slug]=dict(manifest["services"][slug],count=len(payload["items"]),new=len(payload["sections"]["all"]["new"]),seasons=len(payload["sections"]["tv"]["seasons"]),source_updates=payload["source_updates"],baseline_fallback=True)
            except (ValueError,TypeError,KeyError): pass
        if not args.audit:
            write(OUT/(slug+".json"),payload)
    # Newly validated platform premieres must appear in the general feed
    # during this run, not after another two-hour refresh.
    if not args.audit and national_platform_cards:
        prior_national=read(OUT/"russian.json",{})
        if prior_national.get("quality_version")==QUALITY_VERSION:
            recent=[c for c in prior_national.get("items",[]) if (at:=c.get("stream_observed_at",prior_national.get("generated_at"))) and 0<=now.timestamp()-dt.datetime.fromisoformat(at).timestamp()<=48*3600]
            updates=dict(prior_national.get("source_updates",{}))
            updates["platform_current"]=now.isoformat()
            diagnostics=dict(prior_national.get("diagnostics",{}))
            diagnostics["platform_current"]={"status":"ok","matched":len({(c["media_type"],c["id"]) for c in national_platform_cards})}
            combined,summary=national_payload(recent+national_platform_cards,now.date(),now.isoformat(),updates,diagnostics)
            write(OUT/"russian.json",combined)
            manifest["russian_premieres"]=summary
    state["matches"]={k:v for k,v in sorted(cache.items(),key=lambda x:x[1]["at"],reverse=True)[:3500]}
    state["slot"]=slot
    if wide:
        state["wide_slot"]=str(now.date())+":"+str(now.hour//12)
    api.refresh_quota()
    print("KP_QUOTA_END",json.dumps(api.quota_diagnostics(),ensure_ascii=False))
    manifest["diagnostics"]={"legacy_recovery":recovery,"kp_calls":api.kp_calls,"kp_daily_used":api.quota["used"] if api.quota else None,"kp_quota":api.quota_diagnostics(),"tmdb_calls":api.tm_calls,"errors":api.errors,"matched":len(resolved),"candidates":len(tasks),"matching_lanes":matching_lanes,"unmatched_samples":[{"kp_id":r["id"],"title":r.get("name"),"media":kind(r),"year":r.get("year"),"has_tmdb_id":bool((r.get("externalId") or {}).get("tmdb")),"has_imdb_id":bool((r.get("externalId") or {}).get("imdb")),"reason":api.resolve_diagnostics.get(k,"unclassified")} for k,r in tasks.items() if k not in resolved][:40]}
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
