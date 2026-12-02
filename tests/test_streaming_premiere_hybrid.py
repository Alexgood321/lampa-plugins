import datetime as dt
import importlib.util
import pathlib
import unittest
from unittest.mock import patch
p=pathlib.Path(__file__).resolve().parents[1]/"scripts"/"streaming-premiere-hybrid.py"
spec=importlib.util.spec_from_file_location("hybrid",p)
h=importlib.util.module_from_spec(spec);spec.loader.exec_module(h)
NOW=dt.datetime(2026,12,2,18,tzinfo=dt.timezone.utc)

def entry(platform="wink",title="Тяжёлый люкс",id=337738,season=None,date="2026-11-13"):
    row=dict(title=title,media="tv",season=season,date=date,platform=platform,shelf="seasons" if season else "new",status=h.identity.READY,evidence=[
        dict(title=title,media="tv",season=season,date=date,platform=platform,platform_url="https://wink.ru/watch/test",source="telegram"),
        dict(title=title,media="tv",season=season,date=date,source="kinovoice")])
    host=next(k for k,v in h.shadow.HOSTS.items() if v==platform)
    row["evidence"][0]["platform_url"]="https://"+host+"/watch/test"
    card=dict(id=id,media_type="tv",type="tv",source="tmdb",title=title,name=title,poster_path="/test.jpg",first_air_date="2025-01-01" if season else date,
              stream_sources=["independent_calendar"],stream_is_animation=False,stream_country_ru=True,stream_country_evidence="tmdb_production_country",stream_platform=platform,
              stream_platform_evidence=["telegram_platform_link","kinovoice_calendar_date"],stream_calendar_date=date,stream_calendar_evidence=row["evidence"],
              stream_calendar_verification="calendar_and_tmdb_release_metadata",stream_date="2025-01-01" if season else date)
    if season: card.update(stream_season=season,stream_season_date=date)
    else: card["stream_new_evidence"]="independent_calendar_release"
    return dict(row=row,card=card,verified_at=NOW.timestamp())

def base(slug="wink"):
    c=dict(entry(platform="wink",title="Existing",id=42)["card"])
    c.update(stream_sources=["poiskkino"],stream_new_evidence="poiskkino_digital",stream_platform=slug)
    for k in list(c):
        if k.startswith("stream_calendar"): c.pop(k)
    if slug=="russian": c.pop("stream_platform")
    return dict(schema=1,quality_version=5,service=slug,kind="premieres" if slug=="russian" else "vod",generated_at=NOW.isoformat(),items=[c],
                sections={m:{lane:(["tv:42"] if m!="movie" and lane in ("new","popular") else []) for lane in ("new","popular","rating","votes","seasons")} for m in ("all","tv","movie")})

class Hybrid(unittest.TestCase):
    def test_real_union_preserves_baseline_and_adds_national(self):
        e=entry(); b=base(); n=base("russian")
        self.assertTrue(h.valid_record(e,NOW))
        out,report=h.build({"wink":b},n,{"one":e},NOW)
        self.assertEqual(set(out["wink"]["sections"]["all"]["new"]),{"tv:337738","tv:42"})
        self.assertIn("tv:337738",out["russian"]["sections"]["tv"]["new"])
        self.assertEqual(out["wink"]["sections"]["all"]["popular"],["tv:42"])
        self.assertEqual(b["items"],[out["wink"]["items"][0]])
        self.assertEqual(len(b["items"]),1)
        self.assertEqual(report["services"]["wink"]["after"],2)
    def test_season_does_not_enter_national_new(self):
        e=entry(id=287677,title="Нейровася",season=2)
        out,_=h.build({"wink":base()},base("russian"),{"one":e},NOW)
        self.assertIn("tv:287677",out["wink"]["sections"]["tv"]["seasons"])
        self.assertNotIn("tv:287677",out["russian"]["sections"]["all"]["new"])
    def test_cache_survives_failed_sources_but_expires(self):
        e=entry()
        with patch.object(h.shadow,"fetch",side_effect=OSError("blocked")):
            entries,status=h.refresh({"entries":{"one":e}},{"wink":base()},None,NOW)
        self.assertEqual(status["status"],"source_fallback")
        self.assertEqual(entries,{"one":e})
        self.assertFalse(h.valid_record(e,NOW+dt.timedelta(days=8)))
    def test_future_wrong_platform_and_animation(self):
        for e in (entry(date="2026-12-03"),entry()):
            if e["row"]["date"]!="2026-12-03": e["card"]["stream_is_animation"]=True
            self.assertFalse(h.valid_record(e,NOW))
        e=entry();e["card"]["stream_platform"]="start"
        self.assertFalse(h.valid_record(e,NOW))
    def test_broken_evidence_is_not_added(self):
        e=entry();e["row"]["evidence"].pop()
        out,_=h.build({"wink":base()},base("russian"),{"one":e},NOW)
        self.assertEqual(out["wink"]["sections"]["all"]["new"],["tv:42"])
    def test_same_id_existing_is_not_overwritten(self):
        e=entry(title="Existing",id=42)
        out,_=h.build({"wink":base()},base("russian"),{"one":e},NOW)
        self.assertEqual(out["wink"]["items"],base()["items"])

    def test_explicit_official_page_requires_title_type_and_exact_date(self):
        e=entry(title="Тестовый сериал")
        row=e["row"];url=row["evidence"][0]["platform_url"]
        body="<h1>Тестовый сериал (сериал, 2026) смотреть онлайн</h1><p>Дата выхода премьеры — 13 ноября.</p>"
        official=h.official_record(row,url,body)
        self.assertIsNotNone(official)
        row["evidence"]=[row["evidence"][0],official]
        e["card"]["stream_calendar_evidence"]=row["evidence"]
        self.assertTrue(h.valid_record(e,NOW))
        self.assertIsNone(h.official_record(row,url,body.replace("13 ноября","14 ноября")))
        self.assertIsNone(h.official_record(row,url,body.replace("Тестовый сериал (","Другой (")))
        official["evidence_url"]="https://wink.ru/series/different"
        self.assertFalse(h.valid_record(e,NOW))

if __name__=="__main__": unittest.main()
