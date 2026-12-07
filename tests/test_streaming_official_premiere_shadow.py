import datetime as dt
import importlib.util
import json
import pathlib
import unittest
from unittest.mock import patch
P=pathlib.Path(__file__).resolve().parents[1]/"scripts"/"streaming-official-premiere-shadow.py"
spec=importlib.util.spec_from_file_location("official",P)
s=importlib.util.module_from_spec(spec);spec.loader.exec_module(s)
NOW=dt.datetime(2026,12,7,6,tzinfo=dt.timezone.utc).timestamp()
URL="https://wink.ru/collections/novinki-serialov"
ROBOT="User-agent: *\nDisallow: /auth/\n"
BODY='<title>Новинки сериалов</title><script type="application/ld+json">'+json.dumps({"@type":"ItemList","itemListElement":[{"item":{"@type":"TVSeries","name":"Тест","url":"/series/test","datePublished":"2026-12-01"}},{"item":{"@type":"Movie","name":"Чужой","url":"https://other.invalid/movie/1"}},{"item":{"@type":"TVSeries","name":"Тест","url":"/series/test"}}]})+'</script>'
class OfficialShadow(unittest.TestCase):
    def setUp(self):
        self.p=patch.object(s,"SOURCES",{"wink":[(URL,"новинки")]})
        self.p.start()
        self.addCleanup(self.p.stop)
    def test_collection_only_typed_same_host_deduplicated(self):
        rows=s.parse(BODY,URL,"новинки")
        self.assertEqual(len(rows),1)
        self.assertEqual(rows[0]["metadata_date"],"2026-12-01")
        self.assertNotIn("platform_premiere_date",rows[0])
        with self.assertRaises(ValueError): s.parse(BODY,URL,"other")
    def test_never_infer_country_or_platform_release(self):
        rows=s.parse(BODY,URL,"новинки")
        report=s.compare(rows,{},dt.date(2026,12,7))
        self.assertEqual(report[0]["comparison"],"unverified_title")
        self.assertNotIn("stream_country_ru",report[0])
    def test_cache_conditional_request_and_failure_preservation(self):
        state={};requests=[]
        def fetch(url,h):
            requests.append((url,h))
            if url.endswith("/robots.txt"): return 200,{},ROBOT
            if len(requests)==2: return 200,{"ETag":"test"},BODY
            if len(requests)==3: return 304,{},""
            return 429,{"Retry-After":"172800"},""
        a=s.run(state,{},NOW,fetch)
        self.assertEqual(a["services"]["wink"]["pages"][0]["records"],1)
        self.assertFalse(a["production_changes"])
        self.assertEqual(a["paid_api_calls"],0)
        s.run(state,{},NOW+3600,fetch)
        self.assertEqual(len(requests),2)
        b=s.run(state,{},NOW+s.INTERVAL,fetch)
        self.assertEqual(requests[-1][1]["If-None-Match"],"test")
        self.assertEqual(b["services"]["wink"]["pages"][0]["status"],"not_modified")
        c=s.run(state,{},NOW+86400,fetch)
        self.assertGreater(state["wink"]["blocked_until"],NOW+86400)
        self.assertEqual(c["services"]["wink"]["pages"][0]["records"],1)
        n=len(requests)
        s.run(state,{},NOW+86400+3600,fetch)
        self.assertEqual(len(requests),n)
    def test_robots_denied_or_unavailable(self):
        for response in [(200,{},"User-agent: *\nDisallow: /\n"),(404,{},""),(403,{},"")]:
            calls=[]
            def fetch(url,h):
                calls.append(url)
                return response
            report=s.run({}, {}, NOW,fetch)
            self.assertEqual(calls,["https://wink.ru/robots.txt"])
            self.assertEqual(report["services"]["wink"]["pages"][0]["records"],0)
    def test_rolling_budget(self):
        slot={}
        for i in range(s.DAILY_LIMIT): self.assertTrue(s.consume(slot,NOW+i))
        self.assertFalse(s.consume(slot,NOW+3600))
        self.assertTrue(s.consume(slot,NOW+86400))
    def test_cache_expiry_without_network(self):
        state={}
        def fetch(url,h): return (200,{},ROBOT) if url.endswith("/robots.txt") else (200,{},BODY)
        s.run(state,{},NOW,fetch)
        state["wink"]["blocked_until"]=NOW+s.TTL+86400
        a=s.run(state,{},NOW+s.TTL+1,fetch)
        self.assertEqual(a["services"]["wink"]["pages"][0]["records"],0)
    def test_comparison_uses_exact_typed_title_and_preserves_input(self):
        cat={"items":[{"id":42,"media_type":"tv","title":"Тест"}],"sections":{"all":{"new":["tv:42"]}}}
        before=json.dumps(cat)
        rows=s.parse(BODY,URL,"новинки")
        a=s.compare(rows,cat,dt.date(2026,12,7))
        self.assertEqual(a[0]["comparison"],"on_new_shelf")
        self.assertEqual(json.dumps(cat),before)
if __name__=="__main__": unittest.main()
