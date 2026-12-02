import datetime as dt
import importlib.util
import pathlib
import unittest
from unittest.mock import patch

p=pathlib.Path(__file__).resolve().parents[1]/"scripts"/"premiere-identity-shadow.py"
spec=importlib.util.spec_from_file_location("identity",p)
s=importlib.util.module_from_spec(spec)
spec.loader.exec_module(s)
TODAY=dt.date(2026,12,2)

def candidate(title="Айда!",date="2026-11-06",season=None,media="tv"):
    a=dict(title=title,date=date,media=media,season=season,source="telegram",platform="start",platform_url="https://start.ru/watch/ayda")
    b=dict(title=title,date=date,media=media,season=season,source="kinovoice",platform=None,tmdb_hint=123)
    return dict(title=title,date=date,media=media,season=season,platform="start",shelf="seasons" if season and season>=2 else "new",status=s.READY,evidence=[a,b])

def details(**changes):
    return dict(dict(id=123,name="Айда!",first_air_date="2026-11-06",origin_country=["RU"],genres=[{"id":18,"name":"Драма"}],poster_path="/test.jpg",vote_count=50),**changes)

class Fake:
    def __init__(self,d=None):
        self.d=d or details()
    def tm(self,path,params=()):
        if path.startswith("/search/"): return {"results":[self.d]}
        if "/season/" in path: return {"episodes":[{"air_date":"2026-11-25" if path.endswith("/2") else "2026-11-06"}]}
        if path=="/tv/123" or path=="/movie/123": return self.d
        return None

def catalog(items=(),new=(),seasons=()):
    return dict(service="start",schema=1,kind="vod",items=list(items),sections={m:{"new":[x for x in new if m=="all" or x.startswith(m+":")],"seasons":[x for x in seasons if m=="all" or x.startswith(m+":")],"popular":[],"rating":[],"votes":[]} for m in ("all","tv","movie")})

class IdentityTests(unittest.TestCase):
    def test_exact_identity(self):
        card,status=s.resolve(Fake(),candidate(),TODAY)
        self.assertEqual(status,"verified_shadow")
        self.assertEqual(card["id"],123)
        self.assertFalse(card["stream_platform_availability_verified"])
        self.assertEqual(card["stream_platform"],"start")

    def test_country_animation_future_and_conflict(self):
        for d in (details(origin_country=["US"]),details(genres=[{"id":16}]),details(first_air_date="2026-11-07"),details(name="Другой")):
            self.assertIsNone(s.resolve(Fake(d),candidate(),TODAY)[0])
        self.assertFalse(s.trusted_evidence(candidate(date="2026-12-03"),TODAY))
        row=candidate(); row["status"]="date_conflict"
        self.assertFalse(s.trusted_evidence(row,TODAY))

    def test_platform_and_evidence(self):
        row=candidate(); row["evidence"][0]["platform_url"]="https://start.ru.evil.org/watch/a"
        self.assertFalse(s.trusted_evidence(row,TODAY))
        row=candidate(); row["evidence"].pop()
        self.assertFalse(s.trusted_evidence(row,TODAY))

    def test_season(self):
        row=candidate(date="2026-11-25",season=2)
        d=details(first_air_date="2025-01-01",seasons=[{"season_number":2,"air_date":"2026-11-25"}])
        card,status=s.resolve(Fake(d),row,TODAY)
        self.assertEqual(status,"verified_shadow")
        self.assertEqual(card["stream_season"],2)
        self.assertNotIn("stream_new_evidence",card)

    def test_movie_runtime_and_digital(self):
        row=candidate(media="movie")
        d=details(release_date="2026-11-01",runtime=90,release_dates={"results":[{"iso_3166_1":"RU","release_dates":[{"type":4,"release_date":"2026-11-06"}]}]})
        self.assertIsNotNone(s.resolve(Fake(d),row,TODAY)[0])
        d["runtime"]=20
        self.assertIsNone(s.resolve(Fake(d),row,TODAY)[0])

    def test_additive_union_and_existing_conflict(self):
        card,_=s.resolve(Fake(),candidate(),TODAY)
        base=catalog()
        out,results=s.union_preview(base,[(candidate(),card)],TODAY)
        self.assertEqual(out["sections"]["all"]["new"],["tv:123"])
        self.assertEqual(base["items"],[])
        self.assertEqual(results[0]["status"],"added")
        existing=dict(card,stream_date="2026-11-01")
        base=catalog([existing],["tv:123"])
        out,results=s.union_preview(base,[(candidate(),card)],TODAY)
        self.assertEqual(results[0]["status"],"existing_date_conflict")
        self.assertEqual(out["items"],base["items"])

    def test_unhealthy_sources_preserve_baseline(self):
        report={"sources":{"telegram":{"status":"fail"},"kinovoice":{"status":"ok"}},"candidates":[candidate()]}
        base=catalog()
        previews,summary=s.run(report,{"start":base},Fake(),TODAY)
        self.assertFalse(summary["healthy"])
        self.assertEqual(previews["start"]["sections"],base["sections"])
        self.assertEqual(summary["results"][0]["status"],"source_unhealthy")

    def test_national_union_dedup(self):
        row=candidate();card,_=s.resolve(Fake(),row,TODAY)
        p,changes=s.union_preview(catalog(),[(row,card)],TODAY)
        out,summary=s.national_preview(catalog(),{"start":p},{"services":{"start":{"changes":changes}}},TODAY)
        self.assertEqual(summary["after"],1)
        self.assertEqual(out["items"][0]["stream_calendar_platforms"],["start"])

    def test_capacity_never_drops_baseline(self):
        card,_=s.resolve(Fake(),candidate(),TODAY)
        items=[dict(card,id=i) for i in range(1,121)]
        base=catalog(items,[s.ref(c) for c in items])
        out,results=s.union_preview(base,[(candidate(),card)],TODAY)
        self.assertEqual(results[0]["status"],"shelf_capacity")
        self.assertEqual(out["sections"],base["sections"])

if __name__=="__main__":
    unittest.main()
