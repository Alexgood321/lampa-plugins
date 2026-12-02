#!/usr/bin/env python3
"""Verify independent premiere candidates and build isolated, additive catalog previews."""
import argparse
import copy
import datetime as dt
import importlib.util
import json
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
def load_module(name,file):
    spec=importlib.util.spec_from_file_location(name,ROOT/"scripts"/file)
    module=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module
sd=load_module("streaming_discovery","streaming-discovery.py")
shadow=load_module("premiere_shadow","premiere-discovery-shadow.py")
PLATFORMS={k for k,v in sd.SERVICES.items() if v[4]=="vod"}
READY="candidate_needs_identity_and_release_verification"
MAX_TM_REQUESTS=150

def ref(c):
    return c["media_type"]+":"+str(c["id"])

class BoundedTM:
    def __init__(self,now):
        self.api=sd.API({},now)
        self.cache={}
        self.blocked=False
    def tm(self,path,params=()):
        key=(path,tuple(params))
        if key in self.cache: return self.cache[key]
        if self.blocked or self.api.tm_calls>=MAX_TM_REQUESTS: return None
        value=self.api.tm(path,params)
        if any(self.api.errors.get("tm:"+str(code),0) for code in (401,403,429)):
            self.blocked=True
        self.cache[key]=value
        return value

def matches_title(row,details):
    return shadow.norm(row["title"]) in {shadow.norm(details.get(k)) for k in ("name","title","original_name","original_title")}

def trusted_evidence(row,today):
    slug=row.get("platform")
    date=shadow.exact_date(row.get("date"))
    if slug not in PLATFORMS or not date or row.get("status")!=READY or row.get("media") not in ("tv","movie"): return False
    season=row.get("season")
    if season is not None and (type(season)!=int or season<1 or row["media"]!="tv"): return False
    days=45 if season and season>=2 else 120
    if not 0<=(today-date).days<=days: return False
    def same(e):
        return e.get("date")==row["date"] and e.get("media")==row["media"] and e.get("season")==season and shadow.norm(e.get("title"))==shadow.norm(row["title"])
    evidence=[e for e in row.get("evidence",[]) if same(e)]
    t=[e for e in evidence if e.get("source")=="telegram" and e.get("platform")==slug and shadow.platform(e.get("platform_url",""))==slug]
    k=[e for e in evidence if e.get("source")=="kinovoice"]
    official=[e for e in evidence if e.get("source")=="official_platform" and e.get("platform")==slug and e.get("verification")=="explicit_platform_premiere" and any(e.get("evidence_url")==x.get("platform_url") for x in t)]
    return bool(t and (k or official))

def details_check(api,row,details,today):
    media=row["media"]; date=shadow.exact_date(row["date"]); season=row.get("season")
    if not details or not details.get("id") or not matches_title(row,details): return None,"title_or_metadata"
    if sd.russian_origin(details)!="tmdb_production_country": return None,"unverified_russian_origin"
    if not isinstance(details.get("genres"),list) or not details["genres"]: return None,"unverified_genres"
    if sd.is_animation(details): return None,"animation"
    original=sd.day(details.get("first_air_date" if media=="tv" else "release_date"))
    if not original or original>today or original>date: return None,"invalid_first_release"
    if media=="tv":
        if season and season>=2:
            listed=[s for s in details.get("seasons",[]) if s.get("season_number")==season]
            if len(listed)!=1 or sd.day(listed[0].get("air_date"))!=date: return None,"season_date_unconfirmed"
            # Exact season endpoint verifies that at least one episode has aired.
            se=api.tm(f"/tv/{details['id']}/season/{season}")
            if not se or not any((d:=sd.day(e.get("air_date"))) and date<=d<=today for e in se.get("episodes",[])): return None,"season_episode_unconfirmed"
        else:
            if original!=date: return None,"first_air_date_conflict"
            se=api.tm(f"/tv/{details['id']}/season/1")
            if not se or not any((d:=sd.day(e.get("air_date"))) and date<=d<=today for e in se.get("episodes",[])): return None,"first_episode_unconfirmed"
    else:
        if sd.number(details.get("runtime"))<40: return None,"short_or_unknown_runtime"
        # Require an actual Russian digital-release date, not just a cinema date.
        digital=sd.ru_digital(details,today)
        if digital!=date: return None,"digital_date_unconfirmed"
    card=sd.normalize(details,media,source="independent_calendar")
    if not card: return None,"invalid_lampa_card"
    card.update(stream_country_ru=True,stream_country_evidence="tmdb_production_country",
                stream_platform=row["platform"],stream_platform_evidence=["telegram_platform_link"]+(["kinovoice_calendar_date"] if any(e.get("source")=="kinovoice" for e in row["evidence"]) else [])+(["official_platform_premiere"] if any(e.get("source")=="official_platform" for e in row["evidence"]) else []),
                stream_calendar_evidence=copy.deepcopy(row["evidence"]),stream_calendar_date=row["date"],
                stream_calendar_verification="calendar_and_tmdb_release_metadata",
                stream_platform_availability_verified=False)
    if season and season>=2:
        card.update(stream_season=season,stream_season_date=row["date"])
        card.pop("stream_new_evidence",None)
    else:
        card.update(stream_date=row["date"],stream_date_kind="calendar_announced_platform_release",
                    stream_new_evidence="independent_calendar_release")
    return card,"verified_shadow"

def resolve(api,row,today):
    if not trusted_evidence(row,today): return None,"insufficient_evidence"
    media=row["media"]; ids=set()
    for e in row["evidence"]:
        if e.get("source")=="kinovoice" and type(e.get("tmdb_hint"))==int and e["tmdb_hint"]>0: ids.add(e["tmdb_hint"])
    for c in row.get("catalog_matches",[]):
        if type(c.get("id"))==int: ids.add(c["id"])
    found=api.tm("/search/"+media,[("query",row["title"]),("include_adult","false")])
    if found is not None:
        ids.update(c["id"] for c in found.get("results",[]) if type(c.get("id"))==int and matches_title(row,c))
    if not ids: return None,"no_identity"
    if len(ids)>8: return None,"ambiguous_identity"
    passed=[]; reasons=[]
    for i in sorted(ids):
        detail=api.tm(f"/{media}/{i}",[("append_to_response","release_dates,external_ids" if media=="movie" else "external_ids")])
        if not detail or detail.get("id")!=i: reasons.append("details_unavailable");continue
        card,reason=details_check(api,row,detail,today)
        if card:
            imdb=(detail.get("external_ids") or {}).get("imdb_id")
            if imdb: card["stream_imdb_id"]=imdb
            passed.append(card)
        else: reasons.append(reason)
    if len(passed)==1: return passed[0],"verified_shadow"
    if len(passed)>1: return None,"ambiguous_identity"
    return None,",".join(sorted(set(reasons))) or "no_identity"

def union_preview(base,additions,today):
    """Preserve every existing card and shelf. Add verified candidates only to intended shelves."""
    out=copy.deepcopy(base)
    by={ref(c):c for c in out["items"]}
    result=[]
    for row,card in additions:
        k=ref(card); existing=by.get(k)
        alias=next((x for x in by.values() if ref(x)!=k and x["media_type"]==card["media_type"] and
                    card.get("stream_imdb_id") and card["stream_imdb_id"]==x.get("stream_imdb_id")),None)
        if alias:
            result.append({"title":row["title"],"status":"existing_identity_alias"});continue
        shelf=row["shelf"]
        if existing:
            field="stream_season_date" if shelf=="seasons" else "stream_date"
            if existing.get(field)!=row["date"] or (shelf=="seasons" and existing.get("stream_season")!=row["season"]):
                result.append({"title":row["title"],"status":"existing_date_conflict"});continue
            existing.setdefault("stream_calendar_evidence",copy.deepcopy(row["evidence"]))
        target=[out["sections"][m][shelf] for m in ("all",card["media_type"])]
        if all(k in lane for lane in target):
            result.append({"title":row["title"],"status":"already_present"});continue
        if any(len(lane)>=120 and k not in lane for lane in target):
            result.append({"title":row["title"],"status":"shelf_capacity"});continue
        if existing is None:
            out["items"].append(copy.deepcopy(card)); by[k]=out["items"][-1]
        field="stream_season_date" if shelf=="seasons" else "stream_date"
        for lane in target:
            if k not in lane: lane.append(k)
            lane.sort(key=lambda x:(by[x].get(field) or "",sd.votes(by[x])),reverse=True)
        result.append({"title":row["title"],"status":"added","id":card["id"],"media":card["media_type"],"shelf":shelf})
    assert set(ref(c) for c in base["items"])<=set(by)
    for m,lanes in base["sections"].items():
        for lane,keys in lanes.items():
            assert set(keys)<=set(out["sections"][m][lane])
    out["shadow_only"]=True
    out["shadow_results"]=result
    return out,result

def run(report,catalogs,api,today):
    results=[]; accepted={p:[] for p in PLATFORMS}
    healthy=all(report.get("sources",{}).get(n,{}).get("status")=="ok" for n in ("telegram","kinovoice"))
    rows=report.get("candidates",[])
    for row in rows:
        if row.get("status")!=READY or row.get("comparison")=="exact_shelf_match": continue
        if not healthy: card,reason=None,"source_unhealthy"
        else: card,reason=resolve(api,row,today)
        results.append({k:row.get(k) for k in ("title","platform","date","media","season","shelf")} | {"status":reason,"id":card["id"] if card else None})
        if card and row["platform"] in catalogs: accepted[row["platform"]].append((row,card))
    previews={}; summary={}
    for p,base in catalogs.items():
        preview,changes=union_preview(base,accepted.get(p,[]),today)
        previews[p]=preview
        summary[p]={"before":len(base["sections"]["all"]["new"]),"after":len(preview["sections"]["all"]["new"]),"seasons_before":len(base["sections"]["all"]["seasons"]),"seasons_after":len(preview["sections"]["all"]["seasons"]),"changes":changes}
    return previews,{"healthy":healthy,"production_changes":False,"results":results,"services":summary}

def national_preview(base,previews,results,today):
    """Union verified first releases only; preserve baseline on any conflict."""
    if not base or not base.get("sections"):
        return None,{"status":"baseline_unavailable"}
    out=copy.deepcopy(base)
    by={ref(c):c for c in out["items"]}
    added=[]
    for p,preview in sorted(previews.items()):
        accepted={(x["media"],x["id"]) for x in results["services"][p]["changes"] if x.get("status")=="added" and x.get("shelf")=="new"}
        for c in preview["items"]:
            if (c["media_type"],c["id"]) not in accepted or c.get("stream_new_evidence")!="independent_calendar_release":
                continue
            k=ref(c)
            if k in by:
                continue
            if c.get("stream_imdb_id") and any(x.get("stream_imdb_id")==c["stream_imdb_id"] and x["media_type"]==c["media_type"] for x in by.values()):
                continue
            lanes=[out["sections"][m]["new"] for m in ("all",c["media_type"])]
            if any(len(lane)>=120 for lane in lanes):
                continue
            card=copy.deepcopy(c)
            card["stream_calendar_platforms"]=[p]
            card.pop("stream_platform",None)
            by[k]=card
            out["items"].append(card)
            for lane in lanes:
                lane.append(k)
                lane.sort(key=lambda x:(by[x]["stream_date"],sd.votes(by[x])),reverse=True)
            added.append(k)
    for c in out["items"]:
        if ref(c) not in added: continue
        c["stream_calendar_platforms"]=sorted(p for p,preview in previews.items()
             if ref(c) in preview["sections"]["all"]["new"] and any(ref(x)==ref(c) and x.get("stream_calendar_date")==c["stream_calendar_date"] for x in preview["items"]))
    out["shadow_only"]=True
    return out,{"before":len(base["sections"]["all"]["new"]),"after":len(out["sections"]["all"]["new"]),"added":added}

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--input",type=Path,default=Path("premiere-shadow.json"))
    parser.add_argument("--out",type=Path,default=Path("premiere-identity-preview"))
    args=parser.parse_args()
    out=args.out.resolve()
    live=(ROOT/"data").resolve()
    if out==live or live in out.parents: raise SystemExit("Refusing production output path")
    report=json.loads(args.input.read_text(encoding="utf-8"))
    now=dt.datetime.now(dt.timezone.utc)
    checked=dt.datetime.fromisoformat(report["checked_at"])
    if not 0<=(now-checked).total_seconds()<=3600: raise SystemExit("Shadow report stale")
    api=BoundedTM(now)
    if not (api.api.tm_key or api.api.tm_token): raise SystemExit("TMDB credentials unavailable")
    catalogs={p:sd.read(sd.OUT/(p+".json"),{}) for p in sorted(PLATFORMS)}
    catalogs={p:d for p,d in catalogs.items() if d.get("sections") and d.get("items") is not None}
    previews,summary=run(report,catalogs,api,now.date())
    summary.update(checked_at=now.isoformat(),tmdb_calls=api.api.tm_calls,poiskkino_calls=api.api.kp_calls,api_errors=api.api.errors)
    national,summary["russian"]=national_preview(sd.read(sd.OUT/"russian.json",{}),previews,summary,now.date())
    if national is not None: previews["russian"]=national
    out.mkdir(parents=True,exist_ok=True)
    for slug,payload in previews.items(): sd.write(out/(slug+".json"),payload)
    sd.write(out/"summary.json",summary)
    print("IDENTITY_SHADOW",json.dumps(summary,ensure_ascii=False),flush=True)
    if not summary["healthy"] or api.blocked: raise SystemExit(1)

if __name__=="__main__":
    main()
