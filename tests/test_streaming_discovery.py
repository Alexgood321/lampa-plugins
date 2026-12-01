import datetime as dt
import importlib.util
import pathlib
import unittest
p=pathlib.Path(__file__).resolve().parents[1]/"scripts"/"streaming-discovery.py"
spec=importlib.util.spec_from_file_location("sd",p)
sd=importlib.util.module_from_spec(spec)
spec.loader.exec_module(sd)

class Streaming(unittest.TestCase):
    def test_services(self):
        self.assertEqual(len(sd.SERVICES),10)
        self.assertEqual(len([s for s in sd.SERVICES.values() if s[2]]),8)
        self.assertEqual(sd.SERVICES["more"][4],"archive")

    def test_payload_validation(self):
        item=sd.normalize({"id":8,"name":"Сериал","first_air_date":"2026-10-01","poster_path":"/p.jpg"},"tv")
        payload={"schema":1,"service":"wink","kind":"vod","items":[item],"sections":sd.sections([item],dt.date(2026,12,1))}
        self.assertTrue(sd.validate_payload(payload))
        payload["items"][0]["stream_sources"]=["tmdb_network"]
        with self.assertRaises(ValueError):
            sd.validate_payload(payload)

    def test_daily_budget(self):
        state={}
        api=sd.API(state,dt.datetime(2026,12,1,tzinfo=dt.timezone.utc))
        self.assertEqual(state["budget"]["calls"],128)
        state["budget"]["calls"]=180
        self.assertIsNone(api.request("https://example.invalid","/",[],{},"kp"))
        self.assertEqual(api.kp_calls,0)

    def test_match(self):
        row={"name":"Тест","year":2026,"isSeries":False}
        self.assertTrue(sd.valid_candidate(row,{"id":1,"title":"Тест","release_date":"2026-03-01"},"movie"))
        self.assertFalse(sd.valid_candidate(row,{"id":1,"title":"Тест","release_date":"2000-03-01"},"movie"))
        self.assertFalse(sd.valid_candidate(row,{"id":1,"title":"Другой","release_date":"2026-03-01"},"movie"))

    def test_shorts_and_concerts(self):
        self.assertTrue(sd.short({"isSeries":False,"movieLength":25}))
        self.assertFalse(sd.short({"isSeries":False,"movieLength":60,"genres":[{"name":"концерт"}]}))
        self.assertFalse(sd.short({"isSeries":True,"movieLength":20}))

    def test_exact_provider(self):
        row={"watchability":{"items":[{"name":"КИОН"}]}}
        self.assertTrue(sd.exact_watch(row,"КИОН"))
        self.assertFalse(sd.exact_watch(row,"KION"))

    def test_sections_and_provenance(self):
        movie={"id":5,"title":"Кино","release_date":"2026-10-12","poster_path":"/a.jpg","runtime":100}
        a=sd.normalize(movie,"movie",{"id":1,"rating":{"kp":8},"votes":{"kp":100},"premiere":{"digital":"2026-11-02"}},"poiskkino")
        b=sd.normalize(movie,"movie",source="tmdb_provider")
        cards=sd.merge_cards([b,a])
        self.assertEqual(len(cards),1)
        self.assertEqual(cards[0]["stream_sources"],["poiskkino","tmdb_provider"])
        self.assertEqual(cards[0]["stream_date"],"2026-11-02")
        groups=sd.sections(cards,dt.date(2026,12,1))
        self.assertEqual(groups["all"]["new"],["movie:5"])
        self.assertEqual(groups["tv"]["new"],[])
        self.assertEqual(groups["movie"]["rating"],["movie:5"])

    def test_old_series_new_season(self):
        card=sd.normalize({"id":8,"name":"Сериал","first_air_date":"2020-01-01","poster_path":"/p","seasons":[{"season_number":2,"air_date":"2026-11-01"}]},"tv")
        groups=sd.sections([card],dt.date(2026,12,1))
        self.assertEqual(groups["tv"]["new"],[])
        self.assertEqual(groups["tv"]["seasons"],["tv:8"])

if __name__=="__main__":
    unittest.main()
