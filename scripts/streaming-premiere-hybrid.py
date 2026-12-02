#!/usr/bin/env python3
"""Publish additive independent premieres; never modify baseline feeds."""
import copy
import datetime as dt
import importlib.util
import json
import re
import html
import urllib.request
from urllib.parse import urlparse
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
def load(name,file):
    spec=importlib.util.spec_from_file_location(name,ROOT/"scripts"/file)
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
identity=load("premiere_identity","premiere-identity-shadow.py")
sd=identity.sd
shadow=identity.shadow
OUT=sd.OUT/"hybrid"
CACHE=OUT/"verified-cache.json"
TTL=7*86400
INTERVAL=12*3600
PLATFORMS=identity.PLATFORMS

def valid_record(entry,now):
    try:
        row=entry["row"]; card=entry["card"]
        if not 0<=now.timestamp()-float(entry["verified_at"])<=TTL: return False
        if not identity.trusted_evidence(row,now.date()): return False
        if card["stream_platform"]!=row["platform"] or card["media_type"]!=row["media"]: return False
        if not identity.matches_title(row,card) or not sd.origin_verified(card) or not sd.streaming_live_action(card): return False
        if card.get("stream_calendar_date")!=row["date"] or card.get("stream_calendar_verification")!="calendar_and_tmdb_release_metadata": return False
        if card.get("stream_sources")!=["independent_calendar"] or card.get("stream_calendar_evidence")!=row["evidence"]: return False
        if not card.get("id") or not str(card.get("poster_path","")).startswith("/"): return False
        if card["media_type"]=="movie" and sd.number(card.get("stream_runtime"))<40: return False
        if row["shelf"]=="seasons":
            return card.get("stream_season")==row["season"] and card.get("stream_season_date")==row["date"] and not card.get("stream_new_evidence")
        return row["shelf"]=="new" and card.get("stream_date")==row["date"] and card.get("stream_new_evidence")=="independent_calendar_release"
    except (ValueError,TypeError,KeyError,AttributeError): return False

def record_key(row):
    return "|".join((row["platform"],row["media"],shadow.norm(row["title"]),str(row.get("season") or 1)))

def official_page(row,url):
    """Read only a directly linked official title page. No challenge bypass."""
    if row.get("season") not in (None,1) or shadow.platform(url)!=row["platform"]:
        return None
    with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":"SURS-Premiere-Audit/1.0","Accept":"text/html"}),timeout=6) as res:
        raw=res.read(2500001)
        if res.status!=200 or len(raw)>2500000 or shadow.platform(res.url)!=row["platform"]:
            raise ValueError("invalid official response")
    body=raw.decode("utf-8","replace")
    if re.search(r'<title[^>]*>[^<]*(?:captcha|just a moment|access denied|проверка браузера|геоблокировка)|id=["\x27](?:captcha|challenge-form)|smartcaptcha-container|cf-chl-',body,re.I):
        raise ValueError("official challenge")
    return official_record(row,url,body)

def official_record(row,url,body):
    """Require title/type/year and explicit dated platform-premiere text."""
    if shadow.platform(url)!=row["platform"] or row.get("season") not in (None,1): return None
    heading=re.search(r"<h1\b[^>]*>(.*?)</h1>",body,re.I|re.S)
    if not heading: return None
    h=shadow.plain(heading.group(1))
    date=shadow.exact_date(row["date"])
    if not date: return None
    # The exact title must precede the first parenthesis (not appear in a recommendation).
    title=re.split(r"\s*\(",h,maxsplit=1)[0].strip()
    if shadow.norm(title)!=shadow.norm(row["title"]): return None
    typeword="сериал" if row["media"]=="tv" else "фильм"
    if not re.search(r"\b"+typeword+r"\b",h,re.I) or not re.search(r"\b"+str(date.year)+r"\b",h): return None
    clean=re.sub(r"<(?:script|style|noscript)\b[^>]*>.*?</(?:script|style|noscript)>"," ",body,flags=re.I|re.S)
    text=html.unescape(re.sub(r"<[^>]+>"," ",clean))
    text=re.sub(r"\s+"," ",text).casefold().replace("ё","е")
    # Explicit release date, not just a broadcast date in a schedule.
    phrase=r"дата\s+(?:выхода\s+)?премьеры\s*[:—–\-]?\s*"+str(date.day)+r"\s+"+shadow.MONTHS[date.month-1]+r"\b"
    if not re.search(phrase,text): return None
    return {"source":"official_platform","platform":row["platform"],"title":row["title"],"media":row["media"],"season":row.get("season"),"date":row["date"],"date_kind":"official_platform_release","verification":"explicit_platform_premiere","evidence_url":url}

def refresh(state,catalogs,api,now):
    entries={k:v for k,v in state.get("entries",{}).items() if valid_record(v,now)}
    if 0<=now.timestamp()-state.get("attempt",0)<INTERVAL:
        return entries,{"status":"cached","sources":state.get("sources",{})}
    state["attempt"]=now.timestamp()
    rows=[]; sources={}
    for name,url in shadow.URLS.items():
        try:
            body,seconds=shadow.fetch(url)
            data,latest=getattr(shadow,name)(body,now.date())
            rows.extend(data)
            sources[name]={"status":"ok","records":len(data),"latest":latest,"seconds":seconds}
        except Exception as e:
            sources[name]={"status":"fail","error":str(e)[:200]}
    state["sources"]=sources
    if sources.get("telegram",{}).get("status")!="ok":
        return entries,{"status":"source_fallback","sources":sources}
    candidates=shadow.classify(rows,now.date(),catalogs)
    # Explicit contradictory dates invalidate cached evidence; disappearance
    # from a rolling calendar alone is not proof of withdrawal.
    for row in candidates:
        if row["status"]=="date_conflict" and all(v["status"]=="ok" for v in sources.values()):
            entries.pop(record_key(row),None)
    # Official pages are optional, at most eight requests per cycle; back off
    # for a day on each failed platform. Never make official availability a
    # prerequisite for candidates confirmed by both independent calendars.
    official_status={};attempts=state.setdefault("official_attempts",{})
    budget=8
    for row in sorted(candidates,key=lambda x:(x["status"]!=identity.READY,x["comparison"]!="missing_title")):
        if row["status"] not in (identity.READY,"single_source") or row["comparison"]=="exact_shelf_match" or row.get("season") not in (None,1): continue
        p=row["platform"]
        if budget<=0 or 0<=now.timestamp()-attempts.get(p,0)<86400: continue
        t=next((x for x in row["evidence"] if x.get("source")=="telegram" and x.get("platform_url")),None)
        if not t: continue
        budget-=1
        try:
            e=official_page(row,t["platform_url"])
            if e:
                row["evidence"].append(e)
                row["status"]=identity.READY
                official_status[p]="verified"
            else:
                official_status.setdefault(p,"no_explicit_premiere")
        except Exception as exc:
            attempts[p]=now.timestamp()
            official_status[p]="unavailable:"+str(getattr(exc,"code",type(exc).__name__))
    results=[]
    for row in candidates:
        if row["status"]!=identity.READY: continue
        k=record_key(row)
        cached=entries.get(k)
        if cached and cached["row"]["date"]==row["date"] and now.timestamp()-cached["verified_at"]<INTERVAL:
            continue
        # Even existing baseline matches are recorded if already cached;
        # new lookups are reserved for missing or incomplete shelf entries.
        if row["comparison"]=="exact_shelf_match" and not cached:
            base=catalogs.get(row["platform"],{})
            hits=[c for c in base.get("items",[]) if identity.ref(c) in {row["media"]+":"+str(x["id"]) for x in row.get("catalog_matches",[])}]
            # A recovered historical card needs independent current evidence before its historical TTL expires.
            if not any(c.get("stream_legacy_revalidated") for c in hits): continue
        card,reason=identity.resolve(api,row,now.date())
        results.append({"title":row["title"],"platform":row["platform"],"status":reason,"id":card["id"] if card else None})
        if card:
            item={"row":row,"card":card,"verified_at":now.timestamp()}
            if valid_record(item,now): entries[k]=item
        elif cached and (cached["row"]["date"]!=row["date"] or reason in ("ambiguous_identity","first_air_date_conflict","season_date_unconfirmed","invalid_first_release","animation","unverified_russian_origin")):
            entries.pop(k,None)
    counts={}
    for row in candidates:
        stage=row["status"]; counts[stage]=counts.get(stage,0)+1
    return entries,{"status":"ok" if all(v["status"]=="ok" for v in sources.values()) else "partial_source_fallback","sources":sources,"candidate_stages":counts,"official_sources":official_status,"official_requests":8-budget,"results":results}

def validate_overlay(base,out,now):
    # Reuse strict baseline validation, then validate each additional card
    # independently, and all section references including the new cards.
    sd.validate_payload(base)
    assert out["generated_at"]==base["generated_at"]
    assert out["service"]==base["service"] and out["kind"]==base["kind"]
    original={identity.ref(c):c for c in base["items"]}
    added={}
    for c in out["items"]:
        k=identity.ref(c)
        if k in added: raise ValueError("duplicate identity")
        added[k]=c
        if k in original:
            if c!=original[k]: raise ValueError("baseline card modified")
            continue
        if c.get("stream_sources")!=["independent_calendar"] or not sd.origin_verified(c) or not sd.streaming_live_action(c): raise ValueError("unverified overlay")
        if not str(c.get("poster_path","")).startswith("/") or c.get("source")!="tmdb" or c.get("type")!=c.get("media_type"): raise ValueError("invalid card")
        if c.get("stream_calendar_verification")!="calendar_and_tmdb_release_metadata": raise ValueError("missing verification")
        if c["media_type"]=="movie" and sd.number(c.get("stream_runtime"))<40: raise ValueError("short movie")
        if out["kind"]=="vod" and c.get("stream_platform")!=out["service"]: raise ValueError("wrong platform")
        if out["kind"]=="premieres" and c.get("stream_new_evidence")!="independent_calendar_release": raise ValueError("invalid national addition")
        age=now.timestamp()-float(c.get("stream_calendar_verified_at",0))
        if not 0<=age<=TTL: raise ValueError("stale evidence")
    if not set(original)<=set(added): raise ValueError("baseline items removed")
    for media,lanes in out["sections"].items():
        for lane,refs in lanes.items():
            prior=base["sections"][media][lane]
            if not set(prior)<=set(refs) or len(refs)>120 or len(refs)!=len(set(refs)) or not set(refs)<=set(added): raise ValueError("invalid shelf union")
            if lane not in ("new","seasons") and refs!=prior: raise ValueError("ranking changed")
            if media!="all" and any(not k.startswith(media+":") for k in refs): raise ValueError("incorrect media")
            for k in set(refs)-set(prior):
                c=added[k]
                date=sd.day(c.get("stream_season_date" if lane=="seasons" else "stream_date"))
                if not date or not 0<=(now.date()-date).days<=(45 if lane=="seasons" else 120): raise ValueError("invalid premiere window")
    return True

def build(catalogs,national,entries,now):
    previews={}; summary={}
    for p,base in catalogs.items():
        additions=[]
        for entry in entries.values():
            if not valid_record(entry,now) or entry["row"]["platform"]!=p: continue
            card=copy.deepcopy(entry["card"])
            card["stream_calendar_verified_at"]=entry["verified_at"]
            card["stream_observed_at"]=base["generated_at"]
            additions.append((entry["row"],card))
        # Existing cards must be byte-for-byte unchanged, including ratings.
        preview,changes=identity.union_preview(base,additions,now.date())
        original={identity.ref(c):c for c in base["items"]}
        preview["items"]=[copy.deepcopy(original.get(identity.ref(c),c)) for c in preview["items"]]
        preview.pop("shadow_only",None);preview.pop("shadow_results",None)
        preview["hybrid_version"]=1
        validate_overlay(base,preview,now)
        previews[p]=preview
        summary[p]={"before":len(base["sections"]["all"]["new"]),"after":len(preview["sections"]["all"]["new"]),"seasons_before":len(base["sections"]["all"]["seasons"]),"seasons_after":len(preview["sections"]["all"]["seasons"]),"changes":changes}
    combined,nsummary=identity.national_preview(national,previews,{"services":summary},now.date())
    if combined is not None:
        combined.pop("shadow_only",None)
        combined["hybrid_version"]=1
        # National generation time may differ from platform snapshots.
        for c in combined["items"]:
            if c.get("stream_sources")==["independent_calendar"]:
                c["stream_observed_at"]=national["generated_at"]
        validate_overlay(national,combined,now)
        previews["russian"]=combined
    return previews,{"services":summary,"russian":nsummary}

def main():
    now=dt.datetime.now(dt.timezone.utc)
    state=sd.read(CACHE,{})
    catalogs={p:sd.read(sd.OUT/(p+".json"),{}) for p in sorted(PLATFORMS)}
    for f in catalogs.values(): sd.validate_payload(f)
    national=sd.read(sd.OUT/"russian.json",{})
    sd.validate_payload(national)
    api=identity.BoundedTM(now)
    entries,health=refresh(state,catalogs,api,now)
    state["entries"]=entries
    previews,report=build(catalogs,national,entries,now)
    report.update(health=health,verified_entries=len(entries),checked_at=now.isoformat(),tmdb_calls=api.api.tm_calls,poiskkino_calls=api.api.kp_calls,api_errors=api.api.errors)
    # All feeds validated before any write. Git publication is one commit.
    for p,f in previews.items(): sd.write(OUT/(p+".json"),f)
    sd.write(CACHE,state)
    sd.write(OUT/"manifest.json",report)
    print("HYBRID",json.dumps(report,ensure_ascii=False),flush=True)

if __name__=="__main__": main()
