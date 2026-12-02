import datetime as dt
import importlib.util
import json
import pathlib
import unittest
from unittest.mock import patch

p=pathlib.Path(__file__).resolve().parents[1]/"scripts"/"streaming-project-roles.py"
spec=importlib.util.spec_from_file_location("roles",p)
m=importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
NOW=dt.datetime(2026,12,2,tzinfo=dt.timezone.utc).timestamp()

def card(slug="start",id=123):
    return {"id":id,"media_type":"tv","title":"Тест","first_air_date":"2026-10-29","stream_platform":slug,"stream_country_ru":True,"stream_country_evidence":"tmdb_production_country","stream_is_animation":False}

def detail(**kw):
    d={"id":123,"name":"Тест","first_air_date":"2026-10-29","origin_country":["RU"],"genres":[{"id":18}],"production_companies":[{"id":5,"name":"START Studio"}],"networks":[{"id":2493}]}
    d.update(kw)
    return d

def feed(slug,items):
    return {"items":items,"sections":{"all":{"new":[m.key(c) for c in items],"seasons":[]}}}

class API:
    def __init__(self,result=None):
        self.errors={};self.calls=0;self.result=result
    def tm(self,path):
        self.calls+=1
        return self.result

class Roles(unittest.TestCase):
    def test_exact_identity_country_and_media_year(self):
        c=card()
        self.assertIsNotNone(m.entry_for(c,detail(),NOW))
        for d in (detail(id=124),detail(name="Другое"),detail(first_air_date="2025-10-29"),detail(origin_country=["US"]),detail(genres=[{"id":16}])):
            self.assertIsNone(m.entry_for(c,d,NOW))

    def test_credits_are_not_original_or_exclusive(self):
        c=card();e=m.entry_for(c,detail(),NOW)
        self.assertEqual(m.role_for(c,"start",e,{},NOW)["kind"],"production")
        self.assertIsNone(m.role_for(card("wink"),"wink",e,{},NOW))
        self.assertIsNone(m.role_for(c,"start",e,{},NOW+m.CREDIT_TTL+1))

    def test_network_and_availability_are_not_production(self):
        c=card()
        c["stream_watch_names"]=["START"]
        c["stream_sources"]=["poiskkino"]
        e=m.entry_for(c,detail(production_companies=[{"name":"Газпром-Медиа"}]),NOW)
        self.assertIn("start",e["networks"])
        self.assertIsNone(m.role_for(c,"start",e,{},NOW))

    def test_shared_production_requires_distinct_platform_credits(self):
        d=detail(production_companies=[{"name":"START Studio"},{"name":"Wink"}])
        e=m.entry_for(card(),d,NOW)
        for slug in ("start","wink"):
            self.assertEqual(m.role_for(card(slug),slug,e,{},NOW)["kind"],"joint")
        self.assertIsNone(m.role_for(card("kion"),"kion",e,{},NOW))

    def test_official_list_typed_year_and_freshness(self):
        data={"@type":"CollectionPage","mainEntity":{"@type":"ItemList","itemListElement":[{"item":{"@type":"TVSeries","name":"Тест","datePublished":"2026-10-29"}},{"item":{"@type":"Movie","name":"Другое","datePublished":"2026-11-01"}}]}}
        body='<title>Оригинальные сериалы START</title><script type="application/ld+json">'+json.dumps(data,ensure_ascii=False)+'</script>'
        records=m.list_records(body,("оригинальные сериалы start",))
        lists={"start":{"at":NOW,"records":records}}
        self.assertEqual(m.role_for(card(),"start",None,lists,NOW)["kind"],"original")
        self.assertIsNone(m.role_for(dict(card(),first_air_date="2025-10-29"),"start",None,lists,NOW))
        self.assertIsNone(m.role_for(card(),"start",None,lists,NOW+m.LIST_TTL+1))
        with self.assertRaises(ValueError): m.list_records(body.replace("Оригинальные сериалы START","Обычные сериалы"),("оригинальные сериалы start",))

    def test_source_error_preserves_valid_cached_evidence_and_backoff(self):
        state={"lists":{"start":{"at":NOW-1000,"records":[{"title":"тест","media":"tv","year":2026}]}}}
        with patch.object(m,"OFFICIAL",{"start":m.OFFICIAL["start"]}),patch.object(m,"fetch_list",side_effect=OSError("blocked")) as fetch:
            m.update_lists(state,NOW);m.update_lists(state,NOW+3600)
            self.assertEqual(fetch.call_count,1)
        self.assertEqual(m.role_for(card(),"start",None,state["lists"],NOW)["kind"],"original")
        self.assertIn("unavailable",state["lists"]["start"]["status"])

    def test_enrichment_preserves_membership_and_bounds_requests(self):
        cards=[card(id=100+i) for i in range(90)]
        catalogs={"start":feed("start",cards),"wink":feed("wink",[card("wink",123)])}
        old=list(catalogs["start"]["sections"]["all"]["new"])
        api=API(None)
        with patch.object(m.sd,"read",return_value={}):
            report=m.enrich(catalogs,{},api,NOW,fetch_official=False)
        self.assertEqual(api.calls,m.BUDGET)
        self.assertEqual(report["poiskkino_requests"],0)
        self.assertEqual(catalogs["start"]["sections"]["all"]["new"],old)
        self.assertEqual(len(cards),90)

    def test_tmdb_failure_uses_cache_and_does_not_infer(self):
        c=card()
        catalogs={"start":feed("start",[c])}
        state={"entries":{"tv:123":m.entry_for(c,detail(),NOW-1000)}}
        api=API(None)
        with patch.object(m.sd,"read",return_value={}):
            m.enrich(catalogs,state,api,NOW,fetch_official=False)
        self.assertEqual(api.calls,0)
        self.assertEqual(c["stream_project_role"]["kind"],"production")
        self.assertEqual(c["stream_project_role"]["platform"],"start")

    def test_rate_limit_stops_following_calls(self):
        class Limited(API):
            def tm(self,path):
                self.calls+=1;self.errors["tm:429"]=1
                return None
        api=Limited()
        with patch.object(m.sd,"read",return_value={}):
            m.enrich({"start":feed("start",[card(id=i) for i in range(3)])},{},api,NOW,fetch_official=False)
        self.assertEqual(api.calls,1)

if __name__=="__main__":
    unittest.main()
