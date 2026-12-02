#!/usr/bin/env python3
"""Best-effort server-side project role enrichment, never a catalog dependency.
Credits establish production, not commissioning/exclusivity. Official Originals
lists require exact title, media and first-release year. Never infer from watchability.
"""
import argparse
import concurrent.futures as cf
import datetime as dt
import html
import importlib.util
import json
import re
import urllib.request
from urllib.parse import urlparse
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location("streaming_discovery",ROOT/"scripts/streaming-discovery.py")
sd=importlib.util.module_from_spec(spec)
spec.loader.exec_module(sd)
OUT=sd.OUT
STATE=OUT/"project-roles-state.json"
VOD={p for p,v in sd.SERVICES.items() if v[4]=="vod"}
BUDGET=64
CREDIT_TTL=14*86400
LIST_TTL=7*86400
# Exact branded studio names only. No parent conglomerates, TV channels or
# distribution subsidiaries. A matching credit means production participation.
COMPANIES={
    "kinopoisk":("Кинопоиск","Kinopoisk","Плюс Студия","Plus Studio"),
    "premier":("PREMIER","Premier Studios","PREMIER Studios"),
    "start":("START","START Studio","START Studios","Студия START"),
    "ivi":("Иви","IVI","Иви Originals","IVI Originals","Иви Продакшн","IVI Production"),
    "okko":("Okko","Okko Studios","Okko Studio","Окко"),
    "kion":("KION","КИОН","KION Film","KION Studio","КИОН Фильм"),
    "wink":("Wink","Wink Originals","Wink Studio","Винк"),
}
OFFICIAL={
    "start":("https://start.ru/collection/originalnye-serialy-start",("оригинальные сериалы start",)),
    "premier":("https://premier.one/premier-originals",("сделано premier","premier originals")),
    "kion":("https://kion.ru/podborka/mainKIONOriginals",("kion originals","кион originals","оригинальные проекты")),
    "okko":("https://okko.tv/collection/okko_originals_rail",("оригинальные проекты okko",)),
    "wink":("https://wink.ru/collections/wink-originals",("wink originals",)),
}
def key(card): return card["media_type"]+":"+str(card["id"])
def year(card):
    d=sd.day(card.get("first_air_date" if card.get("media_type")=="tv" else "release_date"))
    return d.year if d else None
def titles(card):
    return {sd.norm(card.get(k)) for k in ("title","name","original_title","original_name") if sd.norm(card.get(k))}
def identity(card,details):
    return str(card.get("id"))==str(details.get("id")) and bool(titles(card)&titles(details)) and year(card)==year(dict(details,media_type=card["media_type"])) and year(card) is not None
def credits(details):
    names={sd.norm(x.get("name")) for x in details.get("production_companies",[]) if isinstance(x,dict)}
    return {p:sorted(names & {sd.norm(x) for x in aliases}) for p,aliases in COMPANIES.items() if names & {sd.norm(x) for x in aliases}}
def networks(details):
    # Retain this evidence for diagnostics, not classification.
    ids={x.get("id") for x in details.get("networks",[]) if isinstance(x,dict)}
    return sorted(p for p in VOD if sd.SERVICES[p][1] in ids)
def fetch_list(url):
    with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":"SURS-Project-Role-Audit/1.0","Accept":"text/html"}),timeout=10) as f:
        raw=f.read(2500001)
        if f.status!=200 or len(raw)>2500000 or urlparse(f.url).hostname!=urlparse(url).hostname:
            raise ValueError("unexpected status, redirect or size")
        body=raw.decode("utf-8","replace")
        if re.search(r'<title[^>]*>[^<]*(?:captcha|just a moment|access denied|проверка браузера|геоблокировка)|id=["\x27](?:captcha|challenge-form)|smartcaptcha-container|cf-chl-',body,re.I):
            raise ValueError("challenge or block")
        return body
def list_records(body,markers):
    heading=re.search(r'<title[^>]*>(.*?)</title>',body,re.S|re.I)
    title=html.unescape(re.sub(r"<[^>]+>","",heading.group(1))).casefold() if heading else ""
    if not any(x in title for x in markers): raise ValueError("not an explicit Originals page")
    records=[]
    def visit(node):
        if not isinstance(node,dict): return
        if node.get("@type") in ("CollectionPage","WebPage"):
            for k in ("mainEntity",):
                x=node.get(k)
                if isinstance(x,list):
                    for v in x: visit(v)
                else: visit(x)
        if node.get("@type")=="ItemList":
            for entry in node.get("itemListElement",[]):
                x=entry.get("item",entry) if isinstance(entry,dict) else {}
                if not isinstance(x,dict): continue
                media={"TVSeries":"tv","Movie":"movie"}.get(x.get("@type"))
                d=sd.day(x.get("datePublished") or x.get("dateCreated"))
                n=sd.norm(x.get("name"))
                if media and d and n:
                    records.append({"title":n,"media":media,"year":d.year})
    for s in re.findall(r'<script\b[^>]*type=["\x27]application/ld\+json["\x27][^>]*>(.*?)</script>',body,re.S|re.I):
        try: d=json.loads(s)
        except ValueError: continue
        nodes=d if isinstance(d,list) else d.get("@graph",[d]) if isinstance(d,dict) else []
        for n in nodes: visit(n)
    records=list({(x["title"],x["media"],x["year"]):x for x in records}.values())
    if not records: raise ValueError("no typed, dated structured Originals entries")
    return records
def update_lists(state,now):
    slots=state.setdefault("lists",{})
    for p,(url,markers) in OFFICIAL.items():
        old=slots.setdefault(p,{})
        if now-old.get("attempt",0)<86400: continue
        old["attempt"]=now
        try:
            rows=list_records(fetch_list(url),markers)
            old.update(records=rows,at=now,status="ok")
        except Exception as e:
            old["status"]="unavailable:"+str(getattr(e,"code",str(e)))[:110]
        print("PROJECT_LIST",p,old["status"],len(old.get("records",[])),flush=True)
def role_for(card,slug,entry,lists,now):
    if slug not in VOD or card.get("stream_platform")!=slug: return None
    if not sd.origin_verified(card) or not sd.streaming_live_action(card): return None
    listing=lists.get(slug,{})
    # Explicit official Originals grouping, not a claim of exclusive rights.
    if 0<=now-listing.get("at",0)<=LIST_TTL:
        if any(x["media"]==card["media_type"] and x["year"]==year(card) and x["title"] in titles(card) for x in listing.get("records",[])):
            return {"kind":"original","source":OFFICIAL[slug][0],"evidence":"official_originals_collection","checked_at":listing["at"]}
    if not entry or not 0<=now-entry.get("at",0)<=CREDIT_TTL or entry.get("year")!=year(card) or not set(entry.get("titles",[]))&titles(card): return None
    found=entry.get("credits",{})
    if not found.get(slug): return None
    # More than one branded platform credited as producer is shared production.
    kind="joint" if len(found)>1 else "production"
    return {"kind":kind,"source":"https://www.themoviedb.org/"+card["media_type"]+"/"+str(card["id"]),
            "evidence":"tmdb_production_credits","companies":found,"checked_at":entry["at"]}
def entry_for(card,details,now):
    if not isinstance(details,dict) or not identity(card,details) or not sd.russian_origin(details) or sd.is_animation(details): return None
    if not isinstance(details.get("production_companies"),list): return None
    return {"at":now,"year":year(card),"titles":sorted(titles(card)&titles(details)),"credits":credits(details),"networks":networks(details)}
def enrich(catalogs,state,api,now,fetch_official=True):
    entries=state.setdefault("entries",{})
    if fetch_official: update_lists(state,now)
    # Use existing TMDB cache before any new request, and prioritize all new
    # and season cards across platforms. All items are considered over time.
    prior=sd.read(sd.STATE,{}).get("matches",{})
    cached={}
    for v in prior.values():
        d=v.get("card")
        if not d or not isinstance(d.get("production_companies"),list): continue
        media="tv" if d.get("first_air_date") else "movie"
        cached[media+":"+str(d.get("id"))]=v
    targets={}
    for p,feed in catalogs.items():
        group=feed["sections"]["all"]
        priority=set(group.get("new",[])+group.get("seasons",[]))
        for c in feed["items"]:
            k=key(c)
            if k not in targets or k in priority: targets[k]=(c,k in priority)
    queue=[]
    for k,(c,priority) in sorted(targets.items(),key=lambda x:(not x[1][1],x[0])):
        old=entries.get(k,{})
        if 0<=now-old.get("at",0)<=CREDIT_TTL and old.get("year")==year(c) and set(old.get("titles",[]))&titles(c): continue
        if 0<=now-old.get("attempt",0)<86400: continue
        v=cached.get(k,{})
        if 0<=now-v.get("at",0)<=CREDIT_TTL:
            entry=entry_for(c,v.get("card"),v["at"])
            if entry is not None:
                entries[k]=entry;continue
        queue.append((k,c))
    # No extra PoiskKino calls; bounded TMDB requests with immediate stop on 429.
    calls=0
    for k,c in queue[:BUDGET]:
        if any(api.errors.get("tm:"+str(n),0) for n in (401,403,429)): break
        calls+=1
        old=entries.setdefault(k,{})
        old["attempt"]=now
        d=api.tm("/"+c["media_type"]+"/"+str(c["id"]))
        e=entry_for(c,d,now)
        if e is not None: entries[k]=e
    summary={}
    for p,feed in catalogs.items():
        count={}; new_count={}; new=set(feed["sections"]["all"].get("new",[]))
        for c in feed["items"]:
            c.pop("stream_project_role",None)
            role=role_for(c,p,entries.get(key(c)),state.get("lists",{}),now)
            if not role: continue
            c["stream_project_role"]=dict(role,platform=p,identity=key(c),title=c["title"])
            kind=role["kind"];count[kind]=count.get(kind,0)+1
            if key(c) in new: new_count[kind]=new_count.get(kind,0)+1
        summary[p]={"roles":count,"new_roles":new_count}
    state["entries"]={k:v for k,v in sorted(entries.items(),key=lambda x:max(x[1].get("at",0),x[1].get("attempt",0)),reverse=True)[:3500]}
    return {"tmdb_requests":calls,"poiskkino_requests":0,"metadata_cache":len(state["entries"]),"lists":{p:v.get("status") for p,v in state.get("lists",{}).items()},"services":summary,"errors":api.errors}
def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--out",type=Path,default=OUT)
    args=parser.parse_args()
    now=dt.datetime.now(dt.timezone.utc)
    state=sd.read(STATE,{})
    api=sd.API({},now)
    if not (api.tm_key or api.tm_token): raise SystemExit("TMDB credentials unavailable")
    catalogs={}
    for p in sorted(VOD):
        feed=sd.read(OUT/(p+".json"),{})
        if feed.get("kind")=="vod" and feed.get("sections"):
            sd.validate_payload(feed);catalogs[p]=feed
    before={p:(f["sections"],[key(c) for c in f["items"]]) for p,f in catalogs.items()}
    summary=enrich(catalogs,state,api,now.timestamp())
    for p,f in catalogs.items():
        assert before[p]==(f["sections"],[key(c) for c in f["items"]])
        sd.validate_payload(f)
        sd.write(args.out/(p+".json"),f)
    sd.write(args.out/STATE.name,state)
    sd.write(args.out/"project-roles-report.json",dict(summary,checked_at=now.isoformat()))
    print("PROJECT_ROLES",json.dumps(summary,ensure_ascii=False),flush=True)
if __name__=="__main__":
    main()
