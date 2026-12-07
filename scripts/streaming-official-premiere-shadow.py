#!/usr/bin/env python3
"""Read-only official collection coverage audit. Never writes a serving catalog."""
import datetime as dt
import email.utils
import html
import json
import re
import urllib.error
import urllib.request
import urllib.robotparser
from pathlib import Path
from urllib.parse import urlsplit, urljoin
from html.parser import HTMLParser

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/"data"/"streaming-discovery"
STATE=OUT/"official-premiere-shadow-state.json"
REPORT=OUT/"official-premiere-shadow-report.json"
UA="SURS-Premiere-Audit/1.0"
INTERVAL=12*3600
TTL=7*86400
DAILY_LIMIT=6  # includes robots.txt and failed/conditional requests
BODY_LIMIT=2500000
SOURCES={
    "wink":[("https://wink.ru/collections/novinki-filmov","новинки"),("https://wink.ru/collections/novinki-serialov","новинки")],
    "start":[("https://start.ru/collection/novinki","новинки")],
    "kion":[("https://kion.ru/podborka/mainNewOnKION","новинки"),("https://kion.ru/podborka/mainNewRussianSeries","новые русские сериалы")],
    "okko":[("https://okko.tv/collection/movie-new","новинки")],
    "premier":[("https://premier.one/collections/novoe-rossijskoe-kino","новое российское кино"),("https://premier.one/collections/teper-v-podpiske","теперь в подписке")],
    "ivi":[], "kinopoisk":[],
}
def norm(s):
    return "".join(c for c in str(s or "").casefold().replace("ё","е") if c.isalnum())
def read(path,default):
    try: return json.loads(path.read_text(encoding="utf-8"))
    except (OSError,ValueError): return default
def write(path,value):
    temp=path.with_suffix(".tmp")
    temp.write_text(json.dumps(value,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    temp.replace(path)
def host(url): return urlsplit(url).hostname
def origin(url):
    p=urlsplit(url)
    return p.scheme+"://"+p.netloc
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs): return None
def fetch(url,headers):
    request=urllib.request.Request(url,headers={"User-Agent":UA,**headers})
    try:
        with urllib.request.build_opener(NoRedirect()).open(request,timeout=10) as r:
            raw=r.read(BODY_LIMIT+1)
            if r.status!=200 or len(raw)>BODY_LIMIT: raise ValueError("unexpected status or response size")
            return r.status,dict(r.headers.items()),raw.decode("utf-8","replace")
    except urllib.error.HTTPError as e:
        return e.code,dict(e.headers.items()),""
def header(headers,key):
    return next((v for k,v in headers.items() if k.lower()==key.lower()),None)
def retry_until(headers,now):
    val=header(headers,"Retry-After")
    try:
        seconds=int(val)
    except (TypeError,ValueError):
        try: seconds=email.utils.parsedate_to_datetime(val).timestamp()-now
        except (TypeError,ValueError,AttributeError,OverflowError): seconds=0
    return now+max(86400,seconds)
def consume(slot,now):
    # Rolling 24-hour window, not a calendar-day reset.
    calls=[x for x in slot.get("calls",[]) if 0<=now-x<86400]
    slot["calls"]=calls
    if len(calls)>=DAILY_LIMIT: return False
    calls.append(now)
    return True
def request(slot,url,headers,now,transport):
    if now<slot.get("blocked_until",0): return 0,{},""
    if not consume(slot,now): return 0,{},""
    status,h,b=transport(url,headers)
    if status in (403,429):
        slot["blocked_until"]=retry_until(h,now)
    return status,h,b
def allowed(slot,url,now,transport):
    robot=slot.setdefault("robots",{})
    if not robot.get("checked") or not 0<=now-robot["checked"]<86400:
        status,h,body=request(slot,origin(url)+"/robots.txt",{"Accept":"text/plain"},now,transport)
        robot.update(checked=now,status=status)
        # Fail closed on all errors, including 404. No assumptions about permission.
        robot["body"]=body if status==200 and re.search(r"(?im)^\s*user-agent\s*:",body) else ""
    if not robot.get("body"): return False
    p=urllib.robotparser.RobotFileParser()
    p.parse(robot["body"].splitlines())
    return p.can_fetch(UA,url)

class Listing(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.scripts=[]; self.capture=False; self.part=[]
        self.heading=False; self.headings=[]; self.anchors=[]; self.anchor=None
    def handle_starttag(self,tag,attrs):
        a=dict(attrs)
        if tag=="script" and str(a.get("type","")).lower()=="application/ld+json":
            self.capture=True; self.part=[]
        if tag in ("title","h1"): self.heading=True
        if tag=="a" and a.get("href"):
            self.anchor={"url":a["href"],"title":a.get("title") or a.get("aria-label") or ""}
    def handle_data(self,data):
        if self.capture: self.part.append(data)
        if self.heading: self.headings.append(data)
    def handle_endtag(self,tag):
        if tag=="script" and self.capture:
            self.scripts.append("".join(self.part)); self.capture=False
        if tag in ("title","h1"): self.heading=False
        if tag=="a" and self.anchor:
            self.anchors.append(self.anchor); self.anchor=None
def parse(body,url,marker):
    if re.search(r'captcha|cf-chl-|challenge-form|access denied|проверка браузера',body[:12000],re.I):
        raise ValueError("challenge")
    p=Listing();p.feed(body)
    if norm(marker) not in norm(" ".join(p.headings)): raise ValueError("unexpected collection heading")
    rows={}
    def add(title,media,date,link,kind):
        if not isinstance(title,str) or not title.strip() or len(title)>200: return
        if not isinstance(link,str): return
        link=urljoin(url,link)
        if urlsplit(link).scheme!="https" or host(link)!=host(url) or urlsplit(link).path in ("","/",urlsplit(url).path): return
        if media not in ("movie","tv"): return
        try: date=dt.date.fromisoformat(str(date)[:10]).isoformat()
        except (ValueError,TypeError): date=None
        key=(norm(title),media,link)
        if key not in rows or (date and not rows[key]["metadata_date"]):
            rows[key]={"title":title.strip(),"media":media,"url":link,"metadata_date":date,"evidence":kind}
    def visit(node):
        if isinstance(node,list):
            for x in node: visit(x)
        elif isinstance(node,dict):
            typ=node.get("@type")
            if typ in ("CollectionPage","WebPage"): visit(node.get("mainEntity"))
            if typ=="ItemList":
                for e in node.get("itemListElement",[]):
                    x=e.get("item",e) if isinstance(e,dict) else {}
                    if not isinstance(x,dict): continue
                    media={"Movie":"movie","TVSeries":"tv"}.get(x.get("@type"))
                    add(x.get("name"),media,x.get("datePublished") or x.get("dateCreated"),x.get("url") or x.get("@id"),"structured_collection_item")
            if "@graph" in node: visit(node["@graph"])
    for script in p.scripts:
        try: visit(json.loads(script))
        except (ValueError,TypeError): pass
    # Explicit titled content links are only discovery leads, never premiere evidence.
    for a in p.anchors:
        link=urljoin(url,a["url"])
        path=urlsplit(link).path
        media="tv" if re.match(r"^/(series|serial|serials)/[^/]+",path) else "movie" if re.match(r"^/(movie|movies|film|films)/[^/]+",path) else None
        if media: add(a["title"],media,None,link,"typed_title_link")
    if not rows: raise ValueError("no parseable typed content")
    return sorted(rows.values(),key=lambda x:(x["media"],norm(x["title"]),x["url"]))[:300]
def compare(rows,catalog,today):
    refs=set(catalog.get("sections",{}).get("all",{}).get("new",[]))
    result=[]
    for row in rows:
        names=norm(row["title"])
        matches=[c for c in catalog.get("items",[]) if c.get("media_type")==row["media"] and names in {norm(c.get(k)) for k in ("title","name","original_title","original_name")}]
        # No date of listing, country, or new-season status is inferred.
        on=[c for c in matches if c["media_type"]+":"+str(c["id"]) in refs]
        status="on_new_shelf" if len(on)==1 else "ambiguous_title" if len(matches)>1 else "catalog_not_new" if matches else "unverified_title"
        result.append(dict(row,comparison=status,matching_ids=[c["id"] for c in matches]))
    return result
def run(state,catalogs,now,transport=fetch):
    report={"checked_at":dt.datetime.fromtimestamp(now,dt.timezone.utc).isoformat(),"production_changes":False,"paid_api_calls":0,"services":{}}
    for slug,sources in SOURCES.items():
        slot=state.setdefault(slug,{})
        pages=slot.setdefault("pages",{})
        rs=[]
        for url,marker in sources:
            page=pages.setdefault(url,{})
            if now<slot.get("blocked_until",0):
                status="backoff"
            elif 0<=now-page.get("attempt",-INTERVAL)<INTERVAL:
                status="cached"
            else:
                page["attempt"]=now
                try:
                    if not allowed(slot,url,now,transport): status="robots_unconfirmed_or_disallowed"
                    else:
                        headers={"Accept":"text/html"}
                        if page.get("etag"): headers["If-None-Match"]=page["etag"]
                        if page.get("modified"): headers["If-Modified-Since"]=page["modified"]
                        code,h,body=request(slot,url,headers,now,transport)
                        if code==304 and page.get("rows"):
                            page["verified_at"]=now;status="not_modified"
                        elif code==200:
                            rows=parse(body,url,marker)
                            page.update(rows=rows,verified_at=now,etag=header(h,"ETag"),modified=header(h,"Last-Modified"))
                            status="ok"
                        else: status="http_"+str(code) if code else "budget_or_backoff"
                except Exception as e:
                    status="unavailable:"+type(e).__name__
                page["status"]=status
            fresh=0<=now-page.get("verified_at",-TTL-1)<=TTL
            rows=page.get("rows",[]) if fresh else []
            rs.append({"url":url,"status":status,"last_attempt_status":page.get("status"),"verified_at":page.get("verified_at"),"records":len(rows),"candidates":compare(rows,catalogs.get(slug,{}),dt.datetime.fromtimestamp(now,dt.timezone.utc).date())})
        report["services"][slug]={"status":"not_configured" if not sources else "shadow_only","requests_24h":len([x for x in slot.get("calls",[]) if 0<=now-x<86400]),"blocked_until":slot.get("blocked_until"),"pages":rs}
    return report
def main():
    now=dt.datetime.now(dt.timezone.utc).timestamp()
    state=read(STATE,{})
    catalogs={p:read(OUT/"hybrid"/(p+".json"),{}) for p in SOURCES}
    report=run(state,catalogs,now)
    write(STATE,state);write(REPORT,report)
    for p,r in report["services"].items():
        print("OFFICIAL_SHADOW",p,r["requests_24h"],[(x["status"],x["records"]) for x in r["pages"]],flush=True)
if __name__=="__main__": main()
