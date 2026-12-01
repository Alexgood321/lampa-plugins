#!/usr/bin/env python3
"""Read-only, bounded diagnostic. Never writes or prints the API token."""
import json
import os
import sys
import urllib.parse
import urllib.request
import urllib.error
from datetime import datetime, timezone

BASE = "https://eu-api.poiskkino.dev"
KEY = os.environ.get("POISKKINO_API_KEY", "").strip()
SERVICES = {
    "Wink": ("partners-titles-11", ("Wink", "wink")),
    "Okko": ("partners-titles-6", ("Okko", "okko")),
    "START": ("partners-titles-1", ("START", "Start")),
    "PREMIER": ("partners-titles-7", ("PREMIER", "Premier")),
    "Иви": ("partners-titles-2", ("Иви", "IVI", "ivi")),
    "KION": ("partners-titles-4", ("KION", "КИОН")),
    "Кинопоиск": (None, ("Кинопоиск", "Кинопоиск HD", "Kinopoisk")),
}
FIELDS = ("id","name","year","type","isSeries","externalId","rating","votes",
          "premiere","watchability","lists","movieLength","poster","updatedAt")
calls = 0

def query(path, params=()):
    global calls
    if calls >= 40:
        raise RuntimeError("request budget reached")
    calls += 1
    url = BASE + path
    if params:
        url += "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={
        "X-API-KEY": KEY, "Accept": "application/json",
        "User-Agent": "SURS-PoiskKino-Audit/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=15) as response:
            status = response.status
            data = json.load(response)
            return status, data
    except urllib.error.HTTPError as error:
        return error.code, {}
    except (OSError, ValueError):
        return 0, {}

def summarize(status, data):
    if not isinstance(data, dict):
        return {"http": status, "unexpected_schema": True}
    docs = data.get("docs")
    if not isinstance(docs,list):
        docs = data.get("movies")
    if not isinstance(docs,list):
        docs = data.get("results")
    result = {"http":status, "response_fields":sorted(data.keys()),
              "total":data.get("total"),"has_next":data.get("hasNext"),
              "sample_count":len(docs) if isinstance(docs,list) else None}
    if not isinstance(docs,list):
        # A collection detail may be metadata only.
        result.update({"slug":data.get("slug"),"name":data.get("name"),
                       "movies_count":data.get("moviesCount")})
        return result
    records = [d for d in docs if isinstance(d,dict)]
    def has(d,field):
        return bool(d.get(field))
    result["sample_metadata"] = {
        "tmdb_ids":sum(bool((d.get("externalId") or {}).get("tmdb")) for d in records),
        "digital_dates":sum(bool((d.get("premiere") or {}).get("digital")) for d in records),
        "watchability":sum(bool((d.get("watchability") or {}).get("items")) for d in records),
        "films":sum(d.get("isSeries") is False or d.get("type") in ("movie","cartoon") for d in records),
        "series":sum(d.get("isSeries") is True or d.get("type") in ("tv-series","animated-series") for d in records),
    }
    result["examples"] = [{"id":d.get("id"),"name":d.get("name"),"year":d.get("year"),
        "type":d.get("type"),"tmdb":(d.get("externalId") or {}).get("tmdb"),
        "digital":(d.get("premiere") or {}).get("digital"),
        "watchability_names":[x.get("name") for x in (d.get("watchability") or {}).get("items",[]) if isinstance(x,dict)],
        "lists":d.get("lists")} for d in records[:5]]
    return result

def main():
    if not KEY:
        print("BLOCKED: configure repository secret POISKKINO_API_KEY.")
        return 2
    status, _ = query("/v1.5/token")
    print("AUTH HTTP", status, flush=True)
    if status != 200:
        return 3
    report = {"checked_at":datetime.now(timezone.utc).isoformat(),"api":BASE,"services":{}}
    common = [("limit","20")] + [("selectFields",f) for f in FIELDS]
    # One unfiltered request distinguishes a functioning search route from
    # a filter that silently returns no records.
    report["control"] = summarize(*query("/v1.5/movie",common))
    for name,(slug,aliases) in SERVICES.items():
        row = {}
        if slug:
            row["list_detail"] = summarize(*query("/v1.5/list/"+slug))
            row["list_movies"] = summarize(*query("/v1.5/movie",common+[("lists",slug)]))
            row["list_recent"] = summarize(*query("/v1.5/movie",common+[("lists",slug),
                ("year",str(datetime.now(timezone.utc).year-1)+"-"+str(datetime.now(timezone.utc).year)),
                ("sortField","year"),("sortType","-1")]))
        row["watchability"] = {}
        for alias in aliases:
            row["watchability"][alias] = summarize(*query("/v1.5/movie",common+[("watchability.items.name",alias)]))
        report["services"][name] = row
        print(name, json.dumps(row,ensure_ascii=False),flush=True)
    report["requests"] = calls
    with open("poiskkino-streaming-audit.json","w",encoding="utf-8") as file:
        json.dump(report,file,ensure_ascii=False,indent=2)
    print("REQUESTS",calls)
    return 0

if __name__ == "__main__":
    sys.exit(main())
