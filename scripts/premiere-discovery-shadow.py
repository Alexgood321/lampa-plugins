#!/usr/bin/env python3
"""Read-only release discovery. Never writes production feeds or calls paid APIs."""
import argparse
import datetime as dt
import html
import json
import re
import time
import unicodedata
import urllib.request
from pathlib import Path
from urllib.parse import urlparse, urljoin

ROOT = Path(__file__).resolve().parents[1]
URLS = {
    "telegram": "https://t.me/s/textortexel?q=%23%D0%9F%D1%80%D0%B8%D0%B2%D0%B5%D1%82%D0%A1%D1%82%D1%80%D0%B8%D0%BC%D0%B8%D0%BD%D0%B3%D0%B8",
    "kinovoice": "https://kinovoice.com/streaming/",
}
HOSTS = {"kinopoisk.ru":"kinopoisk","premier.one":"premier","start.ru":"start","ivi.ru":"ivi","okko.tv":"okko","kion.ru":"kion","wink.ru":"wink"}
MONTHS = "января февраля марта апреля мая июня июля августа сентября октября ноября декабря".split()
ORDINALS = "первый второй третий четвертый пятый шестой седьмой восьмой девятый десятый".split()

def plain(s):
    return html.unescape(re.sub(r"<[^>]+>", "", s)).strip()

def norm(s):
    return "".join(c for c in unicodedata.normalize("NFKC", str(s or "")).casefold().replace("ё","е") if c.isalnum())

def season(s):
    s=s.casefold().replace("ё","е")
    m=re.search(r"(?:сезон\s*(\d{1,2})|(\d{1,2})(?:-й|-ый)?\s*сезон)",s)
    if m:
        return int(m.group(1) or m.group(2))
    for n,w in enumerate(ORDINALS,1):
        if re.search(r"\b"+w+r"\s+сезон\b",s): return n
    return -1 if re.search(r"\bсезон\w*\b",s) else None

def exact_date(s):
    try: return dt.date.fromisoformat(s)
    except (TypeError,ValueError): return None

def platform(link):
    u=urlparse(html.unescape(link))
    if u.scheme!="https" or not u.path or u.path=="/": return None
    h=u.hostname or ""
    return next((v for k,v in HOSTS.items() if h==k or h.endswith("."+k)),None)

def fetch(url):
    started=time.monotonic()
    with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":"SURS-Premiere-Audit/1.0","Accept":"text/html"}),timeout=15) as f:
        raw=f.read(2500001)
        if f.status!=200 or len(raw)>2500000 or urlparse(f.url).hostname!=urlparse(url).hostname:
            raise ValueError("unexpected status, redirect or size")
        body=raw.decode("utf-8","replace")
        if re.search(r'<title[^>]*>[^<]*(?:captcha|just a moment|access denied|проверка браузера|геоблокировка)|id=["\x27](?:captcha|challenge-form)|smartcaptcha-container|cf-chl-',body,re.I):
            raise ValueError("challenge or block page")
        return body,round(time.monotonic()-started,2)

def telegram(body,today):
    rows=[]; stamps=[]
    for msg in re.split(r'<div class="tgme_widget_message_wrap\b',body)[1:]:
        block=re.search(r'<div class="tgme_widget_message_text[^"]*"[^>]*>(.*?)</div>',msg,re.S)
        stamp=re.search(r'<time datetime="([^"]+)"',msg)
        post=re.search(r'data-post="textortexel/(\d+)"',msg)
        if not block or not stamp or not post: continue
        block=block.group(1)
        if "#ПриветСтриминги" not in block or "цифровые релизы" not in plain(block).casefold(): continue
        published=exact_date(stamp.group(1)[:10])
        if not published or published>today: continue
        stamps.append(published)
        date=None
        for piece in re.split(r'<br\s*/?>',block,flags=re.I):
            txt=plain(piece)
            heading=re.search(r'✦\s*(\d{1,2})\s+('+"|".join(MONTHS)+r')',txt,re.I)
            if heading:
                dates=[]
                for y in (published.year-1,published.year,published.year+1):
                    try: dates.append(dt.date(y,MONTHS.index(heading.group(2).lower())+1,int(heading.group(1))))
                    except ValueError: pass
                date=min(dates,key=lambda d:abs((d-published).days)) if dates else None
            title=re.search(r'«([^»]+)»',txt)
            if not date or not title or abs((date-published).days)>14: continue
            prefix=txt[:title.start()].casefold()
            if "мульт" in prefix or "аниме" in prefix or "короткометраж" in prefix: continue
            media="tv" if re.search(r'\bсериал\b',prefix) else "movie" if re.search(r'\bфильм\b',prefix) else None
            if not media: continue
            n=season(txt[title.end():]) if media=="tv" else None
            if n==-1: continue
            for link in re.findall(r'href="([^"]+)"',piece):
                slug=platform(link)
                if not slug: continue
                rows.append(dict(source="telegram",title=title.group(1),media=media,season=n,date=str(date),date_kind="announced_platform_release",platform=slug,platform_url=html.unescape(link),evidence_url="https://t.me/textortexel/"+post.group(1),observed_post=str(published)))
    latest=max(stamps,default=None)
    if not rows or not latest or not 0<=(today-latest).days<=10: raise ValueError("empty or stale Telegram calendar")
    return rows,str(latest)

def kinovoice(body,today):
    rows=[]
    for m in re.finditer(r'<article\b([^>]*)>(.*?)</article>',body,re.S):
        attrs=dict(re.findall(r'([\w-]+)="([^"]*)"',m.group(1)))
        if attrs.get("data-market")!="ru" or attrs.get("data-kind") not in ("tv","movie"): continue
        date=exact_date(attrs.get("data-release"))
        t=re.search(r'<p class="poster-title">(.*?)</p>',m.group(2),re.S)
        link=re.search(r'<a href="(/coming-soon/[^"]+)"',m.group(2))
        if not date or not t or not link: continue
        title=plain(re.sub(r'<span class="poster-season">.*?</span>',"",t.group(1),flags=re.S))
        sn=re.search(r'<span class="poster-season">(.*?)</span>',t.group(1),re.S)
        n=season(plain(sn.group(1))) if sn else None
        if n==-1 or not title: continue
        # Asset filename is only a hint, never a verified TMDB identifier.
        hint=re.search(r'/_astro/(tv|movie)-(\d+)-',m.group(2))
        rows.append(dict(source="kinovoice",title=title,media=attrs["data-kind"],season=n,date=str(date),date_kind="calendar_release",platform=None,evidence_url=urljoin(URLS["kinovoice"],link.group(1)),tmdb_hint=int(hint.group(2)) if hint and hint.group(1)==attrs["data-kind"] else None))
    stamp=re.search(r'<meta property="article:modified_time" content="([^"]+)"',body)
    modified=exact_date(stamp.group(1)[:10]) if stamp else None
    if not rows or not modified or not 0<=(today-modified).days<=7: raise ValueError("empty or stale Kinovoice calendar")
    if not any(0<=(today-exact_date(r["date"])).days<=45 for r in rows): raise ValueError("no recent Russian releases")
    return rows,str(modified)

def classify(rows,today,catalogs):
    """Candidates are not publishable cards. Only exact title/type/season/date joins."""
    groups={}
    for r in rows:
        key=(norm(r["title"]),r["media"],r["season"])
        if not key[0]: continue
        groups.setdefault(key,[]).append(r)
    result=[]
    for key,rs in groups.items():
        dates=sorted({r["date"] for r in rs})
        for date in dates:
            day=exact_date(date)
            age=(today-day).days
            if age>120 or age< -120: continue
            same=[r for r in rs if r["date"]==date]
            for slug in sorted({r["platform"] for r in same if r.get("platform")}):
                platform_rows=[r for r in same if r.get("platform")==slug]
                other=[r for r in same if r["source"]=="kinovoice"]
                evidence=platform_rows+other
                sources=sorted({r["source"] for r in evidence})
                # Different dates on other platforms are not a conflict by themselves.
                conflicting=any(r["date"]!=date and (r.get("platform")==slug or r["source"]=="kinovoice") for r in rs)
                shelf="seasons" if key[2] and key[2]>=2 else "new"
                if age<0: status="future"
                elif shelf=="seasons" and age>45: status="outside_season_window"
                elif conflicting: status="date_conflict"
                elif len(sources)<2: status="single_source"
                else: status="candidate_needs_identity_and_release_verification"
                catalog=catalogs.get(slug)
                hits=[]
                if catalog is not None:
                    hits=[c for c in catalog.get("items",[]) if norm(c.get("title"))==key[0] and c.get("media_type")==key[1]]
                refs=set(catalog.get("sections",{}).get("all",{}).get(shelf,[])) if catalog else set()
                matches=[{"id":c["id"],"on_shelf":c["media_type"]+":"+str(c["id"]) in refs,"date":c.get("stream_season_date" if shelf=="seasons" else "stream_date"),"season":c.get("stream_season")} for c in hits]
                exact=[c for c in matches if c["on_shelf"] and c["date"]==date and (shelf!="seasons" or c["season"]==key[2])]
                comparison="unknown" if catalog is None else "exact_shelf_match" if len(exact)==1 else "possible_match" if hits else "missing_title"
                result.append(dict(title=same[0]["title"],media=key[1],season=key[2],date=date,platform=slug,shelf=shelf,status=status,comparison=comparison,catalog_matches=matches,evidence=evidence))
    return sorted(result,key=lambda r:(r["date"],r["platform"],norm(r["title"])),reverse=True)

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--out",type=Path,default=Path("premiere-shadow.json"))
    args=parser.parse_args()
    now=dt.datetime.now(dt.timezone.utc)
    today=now.date()
    catalogs={}
    for slug in HOSTS.values():
        try: catalogs[slug]=json.loads((ROOT/"data"/"streaming-discovery"/(slug+".json")).read_text(encoding="utf-8"))
        except (OSError,ValueError): pass
    report={"checked_at":now.isoformat(),"production_changes":False,"sources":{}}
    rows=[]
    for name,url in URLS.items():
        try:
            body,seconds=fetch(url)
            data,latest=globals()[name](body,today)
            rows.extend(data)
            report["sources"][name]=dict(status="ok",http=200,seconds=seconds,records=len(data),latest=latest,platforms={p:sum(r["platform"]==p for r in data) for p in HOSTS.values()})
        except Exception as exc:
            report["sources"][name]=dict(status="fail",error=str(exc)[:250])
        print("SOURCE",name,json.dumps(report["sources"][name],ensure_ascii=False),flush=True)
    candidates=classify(rows,today,catalogs)
    report["candidates"]=candidates
    report["summary"]={p:{s:sum(r["platform"]==p and r["status"]==s for r in candidates) for s in sorted({r["status"] for r in candidates})} for p in HOSTS.values()}
    report["missing_title_candidates"]=[{k:r[k] for k in ("title","media","season","date","platform","status")} for r in candidates if r["comparison"]=="missing_title" and r["status"]=="candidate_needs_identity_and_release_verification"]
    print("SHADOW",json.dumps({"summary":report["summary"],"missing":report["missing_title_candidates"]},ensure_ascii=False),flush=True)
    args.out.write_text(json.dumps(report,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    if any(v["status"]!="ok" for v in report["sources"].values()): raise SystemExit(1)

if __name__=="__main__":
    main()
