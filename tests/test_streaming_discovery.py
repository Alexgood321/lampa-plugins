import datetime as dt
import importlib.util
import pathlib
import unittest
import io
import json
from unittest.mock import patch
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

    def make_api(self, probe=False):
        api=sd.API({},dt.datetime(2026,12,1,tzinfo=dt.timezone.utc),probe)
        api.kp_key="test-key"
        return api

    def quota(self,api,limit,used,remaining):
        payload={"requestsLimit":limit,"requestsUsed":used,"requestsRemaining":remaining,
                 "resetAt":"2026-12-02T00:00:00Z","ttl":3600}
        with patch.object(sd.urllib.request,"urlopen",return_value=io.BytesIO(json.dumps(payload).encode())) as call:
            ok=api.refresh_quota()
            self.assertTrue(call.call_args.args[0].full_url.endswith("/v1.5/token"))
        return ok

    def test_daily_budget(self):
        api=self.make_api()
        self.assertTrue(self.quota(api,200,189,11))
        self.assertEqual(api.quota["reserve"],10)
        self.assertEqual(api.kp_calls,0)
        with patch.object(sd.urllib.request,"urlopen",return_value=io.BytesIO(b'{}')) as call:
            self.assertEqual(api.kp(None,[]),{})
            self.assertIsNone(api.kp(None,[]))
            self.assertEqual(call.call_count,1)
        self.assertEqual(api.kp_calls,1)
        self.assertEqual(api.state["budget"]["calls"],190)

    def test_quota_uses_actual_usage_and_tariff(self):
        api=self.make_api()
        self.assertTrue(self.quota(api,1000,400,600))
        self.assertEqual(api.quota["available"],550)
        self.assertTrue(self.quota(api,200,200,0))
        self.assertEqual(api.quota["available"],0)
        self.assertTrue(self.quota(api,200,0,200))
        self.assertEqual(api.quota["available"],190)
        self.assertEqual(api.quota_start["limit"],1000)

    def test_quota_failure_closes_only_poiskkino(self):
        api=self.make_api()
        self.assertTrue(self.quota(api,200,1,199))
        self.assertFalse(self.quota(api,200,100,200))
        self.assertIsNone(api.quota)
        with patch.object(sd.urllib.request,"urlopen",return_value=io.BytesIO(b'{}')) as call:
            self.assertIsNone(api.kp(None,[]))
            self.assertEqual(api.request("https://example.invalid","/",[],{},"tm"),{})
            self.assertEqual(call.call_count,1)
        self.assertEqual(api.kp_calls,0)

    def test_quota_error_preserves_reserve_and_blocks_on_403(self):
        api=self.make_api()
        self.assertTrue(self.quota(api,200,150,50))
        error=sd.urllib.error.HTTPError("https://example.invalid",403,"Forbidden",{},io.BytesIO(b"quota"))
        with patch.object(sd.urllib.request,"urlopen",side_effect=error) as call:
            self.assertIsNone(api.kp(None,[]))
            self.assertIsNone(api.kp(None,[]))
            self.assertEqual(call.call_count,1)
        self.assertTrue(api.kp_blocked)
        self.assertEqual(api.errors["kp_reason:quota_or_pagination"],1)
        self.assertTrue(self.quota(api,200,200,0))
        self.assertEqual(api.quota_diagnostics()["current"]["remaining"],0)

    def test_probe_cap_and_rounding(self):
        api=self.make_api(True)
        self.assertTrue(self.quota(api,201,0,201))
        self.assertEqual(api.quota["reserve"],11)
        api.kp_calls=sd.KP_PROBE_CAP
        with patch.object(sd.urllib.request,"urlopen") as call:
            self.assertIsNone(api.kp(None,[]))
            call.assert_not_called()

    def test_national_country_dates_runtime_and_dedupe(self):
        today=dt.date(2026,12,1)
        row={"countries":[{"name":"Россия"}],"premiere":{"russia":"2026-10-01","digital":"2026-12-20"}}
        self.assertTrue(sd.russian_country(row))
        self.assertFalse(sd.russian_country({"countries":[{"name":"США"}]}))
        self.assertEqual(sd.recent_premiere(row,today),(None,None))
        base={"id":1,"title":"Кино","release_date":"2026-11-01","poster_path":"/p.jpg"}
        self.assertIsNone(sd.national_tm_card(dict(base,runtime=20),"movie",today))
        self.assertIsNone(sd.national_tm_card(dict(base,origin_country=["US"]),"movie",today))
        card=sd.national_tm_card(base,"movie",today)
        self.assertIsNone(card["stream_runtime"])
        self.assertEqual(card["stream_runtime_evidence"],"tmdb_discover_filter")
        kp=dict(card,stream_sources=["poiskkino"],stream_runtime=80,stream_date="2026-10-01",stream_date_kind="russian_digital",stream_new_evidence="poiskkino_digital")
        merged=sd.national_merge([card,kp],today)
        self.assertEqual(len(merged),1)
        self.assertEqual(merged[0]["stream_date"],"2026-10-01")
        self.assertEqual(set(merged[0]["stream_sources"]),{"poiskkino","tmdb_country"})
        self.assertEqual(sd.national_merge([dict(card,stream_date="2026-12-02")],today),[])

    def test_digital_only_and_platform_evidence(self):
        today=dt.date(2026,12,1)
        base={"id":1,"title":"Кино","release_date":"2026-11-01","poster_path":"/p.jpg","runtime":80}
        card=sd.normalize(base,"movie",source="tmdb_provider")
        v=sd.verify_vod(card,sd.SERVICES["wink"],today)
        self.assertFalse(sd.evidence_for_new(v,"vod",today))
        v.update(stream_new_evidence="tmdb_ru_digital",stream_digital_date="2026-11-01")
        self.assertTrue(sd.evidence_for_new(v,"vod",today))
        bad=sd.normalize(base,"movie",{"id":2,"watchability":{"items":[{"name":"Okko"}]}},"poiskkino")
        self.assertIsNone(sd.verify_vod(bad,sd.SERVICES["wink"],today))
        detail={"release_dates":{"results":[{"iso_3166_1":"RU","release_dates":[{"type":3,"release_date":"2026-11-01"},{"type":4,"release_date":"2026-12-20"}]}]}}
        self.assertIsNone(sd.national_tm_card(base,"movie",today,detail))
        tv={"id":9,"name":"Сериал","first_air_date":"2026-11-15","poster_path":"/p"}
        self.assertIsNone(sd.national_tm_card(tv,"tv",today))
        info={"watch/providers":{"results":{"RU":{"flatrate":[{"provider_id":12}]}}}}
        self.assertTrue(sd.national_tm_card(tv,"tv",today,info)["stream_country_ru"])

    def test_russian_origin_excludes_licensed_imports_and_allows_coproduction(self):
        kp={"countries":[{"name":"Россия"},{"name":"Казахстан"}]}
        self.assertEqual(sd.russian_origin({},kp=kp),"poiskkino_production_country")
        self.assertIsNone(sd.russian_origin({"origin_country":["US"]},filtered=True))
        self.assertIsNone(sd.russian_origin({},kp={"countries":[{"name":"США"}]}))
        self.assertIsNone(sd.russian_origin({}))
        self.assertEqual(sd.russian_origin({"origin_country":["RU","KZ"]}),"tmdb_production_country")
        self.assertEqual(sd.russian_origin({},filtered=True),"tmdb_origin_filter")
        self.assertIsNone(sd.russian_origin({"origin_country":["US"]},kp=kp))

    def test_all_ten_service_queries_use_production_country(self):
        class Fake:
            now=dt.datetime(2026,12,1,tzinfo=dt.timezone.utc)
            def __init__(self):self.calls=[]
            def tm(self,path,params=()):
                self.calls.append((path,params))
                if not path.startswith("/discover/"):
                    return {"id":2,"name":"Русский сериал","first_air_date":"2026-11-01","poster_path":"/p","origin_country":["RU"]}
                base={"title":"Проект","name":"Проект","first_air_date":"2026-11-01","release_date":"2026-11-01","poster_path":"/p"}
                return {"results":[dict(base,id=1,origin_country=["US"]),dict(base,id=2,origin_country=["RU","KZ"]),dict(base,id=3,origin_country=["RU"],genre_ids=[16])]}
        for slug,service in sd.SERVICES.items():
            api=Fake()
            providers={media:[{"provider_id":1,"provider_name":service[3][0]}] for media in ("movie","tv")}
            lanes,health=sd.collect_tm(api,service,providers,True)
            self.assertTrue(lanes,slug)
            self.assertTrue(all(("with_origin_country","RU") in args and ("without_genres","16") in args for path,args in api.calls if path.startswith("/discover/")),slug)
            for cards in lanes.values():
                self.assertTrue(all(c["id"]==2 and sd.origin_verified(c) and sd.streaming_live_action(c) for c in cards),slug)

    def test_quality_v3_rejects_unproven_origins(self):
        card=sd.normalize({"id":8,"name":"Сериал","first_air_date":"2026-10-01","poster_path":"/p"},"tv")
        card.update(stream_platform="wink",stream_platform_evidence=["tmdb_ru_provider"])
        payload={"schema":1,"quality_version":sd.QUALITY_VERSION,"service":"wink","kind":"vod","items":[card],"sections":sd.sections([card],dt.date(2026,12,1))}
        with self.assertRaises(ValueError):sd.validate_payload(payload)
        card.update(stream_country_ru=True,stream_country_evidence="tmdb_origin_filter")
        self.assertTrue(sd.validate_payload(payload))

    def test_animation_types_genres_and_validation(self):
        for row in ({"type":"cartoon"},{"type":"animated-series"},{"type":"anime"},
                    {"genre_ids":[16]},{"genres":[{"name":"мультфильм"}]},
                    {"genres":[{"name":"аниме"}]},{"genres":[{"id":16}]}):
            self.assertTrue(sd.is_animation(row))
        self.assertFalse(sd.is_animation({"type":"movie","genre_ids":[18]}))
        movie={"id":5,"title":"Кино","release_date":"2026-10-12","poster_path":"/a.jpg","genre_ids":[16]}
        c=sd.normalize(movie,"movie")
        c.update(stream_platform="wink",stream_platform_evidence=["tmdb_ru_provider"],stream_country_ru=True,stream_country_evidence="tmdb_origin_filter")
        self.assertFalse(sd.streaming_live_action(c))
        payload={"schema":1,"quality_version":sd.QUALITY_VERSION,"service":"wink","kind":"vod","items":[c],"sections":sd.sections([c],dt.date(2026,12,1))}
        with self.assertRaises(ValueError):sd.validate_payload(payload)
        # Normalization retains classification, but national admission rejects it.
        self.assertIsNotNone(c)
        self.assertTrue(c["stream_is_animation"])

    def test_national_excludes_animation_and_mislabeled_hybrid(self):
        today=dt.date(2026,12,1)
        base={"id":42,"title":"Семейный фильм","release_date":"2026-11-06","poster_path":"/p","runtime":85,"genre_ids":[10751]}
        good=sd.national_tm_card(base,"movie",today)
        self.assertIsNotNone(good)
        hybrid=dict(base,id=1427128,title="Смешарики: Сквозь вселенные",genre_ids=[878,12,35,10751])
        self.assertTrue(sd.is_animation(hybrid))
        self.assertIsNone(sd.national_tm_card(hybrid,"movie",today))
        self.assertIsNone(sd.national_tm_card(dict(base,genre_ids=[16]),"movie",today))
        self.assertIsNone(sd.national_tm_card(base,"movie",today,{"genres":[{"id":16}]}))
        cached=dict(good,id=1427128,title=hybrid["title"],stream_is_animation=False)
        self.assertEqual(sd.national_merge([cached,good],today),[good])
        payload={"schema":1,"quality_version":sd.QUALITY_VERSION,"service":"russian","kind":"premieres","items":[cached],"sections":sd.sections([cached],today)}
        with self.assertRaises(ValueError):sd.validate_payload(payload)
        class Fake:
            now=dt.datetime(2026,12,1,tzinfo=dt.timezone.utc)
        self.assertIsNone(sd.national_kp_card(Fake(),{"name":hybrid["title"],"countries":[{"name":"Россия"}]},{}))

    def test_verified_imdb_identity_with_localized_title(self):
        class Fake:
            now=dt.datetime(2026,12,2,tzinfo=dt.timezone.utc)
            known_by_imdb={}
            tm_calls=0
            errors={}
            def tm(self,path,params=()):
                if path.startswith("/find/"):
                    return {"tv_results":[{"id":21,"name":"Другое локализованное название","first_air_date":"2026-11-06","poster_path":"/p","origin_country":["RU"]}]}
                if path=="/tv/21":
                    return {"id":21,"name":"Другое локализованное название","first_air_date":"2026-11-06","poster_path":"/p","origin_country":["RU"],"seasons":[]}
                return {}
        row={"id":123,"name":"Айда!","type":"tv-series","isSeries":True,"year":2026,"countries":[{"name":"Россия"}],"externalId":{"imdb":"tt1234567"}}
        card=sd.resolve(Fake(),row,{})
        self.assertIsNotNone(card)
        self.assertEqual(card["id"],21)
        self.assertTrue(sd.origin_verified(card))
        self.assertFalse(sd.compatible_identity(row,{"id":21,"name":"Другое название","first_air_date":"2026-11-06","origin_country":["US"]},"tv"))
        self.assertFalse(sd.compatible_identity(row,{"id":21,"first_air_date":"2020-11-06"},"tv"))
        self.assertFalse(sd.compatible_identity(row,{"id":21,"first_air_date":"2026-11-06","genre_ids":[16]},"tv"))

    def test_national_payload_includes_verified_platform_premiere(self):
        today=dt.date(2026,12,2)
        card=sd.normalize({"id":8,"name":"Новая премьера","first_air_date":"2026-11-23","poster_path":"/p","origin_country":["RU"]},"tv",{"id":42,"countries":[{"name":"Россия"}],"premiere":{"digital":"2026-11-23"}},"poiskkino")
        self.assertTrue(sd.origin_verified(card))
        card["stream_new_evidence"]="poiskkino_digital"
        p,summary=sd.national_payload([card,card],today,"2026-12-02T05:40:00+00:00",{}, {})
        self.assertEqual(summary["series"],1)
        self.assertEqual(p["sections"]["all"]["new"],["tv:8"])
        self.assertEqual(summary["poiskkino"],1)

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


class LegacyRecovery(unittest.TestCase):
    def setUp(self):
        self.now=dt.datetime(2026,12,2,18,tzinfo=dt.timezone.utc)
        self.card={"id":123,"media_type":"tv","type":"tv","source":"tmdb","title":"Тестовый сериал","name":"Тестовый сериал","poster_path":"/test.jpg","first_air_date":"2026-11-13","stream_date":"2026-11-13","stream_digital_date":"2026-11-13","stream_sources":["poiskkino"],"stream_platform":"wink","stream_platform_evidence":["poiskkino_watchability"],"stream_new_evidence":"poiskkino_digital","stream_observed_at":"2026-12-01T10:00:00+00:00"}
        self.details={"id":123,"name":"Тестовый сериал","first_air_date":"2026-11-13","origin_country":["RU"],"genres":[{"id":18}]}
    def test_missing_country_revalidated_and_added_to_new(self):
        c=sd.revalidate_legacy_card(self.card,self.details,"wink",self.now.date())
        self.assertIsNotNone(c)
        self.assertTrue(sd.origin_verified(c))
        self.assertTrue(sd.streaming_live_action(c))
        self.assertIn("tv:123",sd.sections([c],self.now.date(),"vod")["tv"]["new"])
        self.assertEqual(self.card.get("stream_country_ru"),None)
    def test_reject_foreign_animation_unknown_country_wrong_identity(self):
        for d in (dict(self.details,origin_country=["US"]),dict(self.details,origin_country=[]),dict(self.details,genres=[{"id":16}]),dict(self.details,id=124)):
            self.assertIsNone(sd.revalidate_legacy_card(self.card,d,"wink",self.now.date()))
        self.assertIsNone(sd.revalidate_legacy_card(self.card,self.details,"start",self.now.date()))
    def test_short_movie_rejected(self):
        c=dict(self.card,media_type="movie",type="movie",release_date="2026-11-13")
        d=dict(self.details,title=self.card["title"],release_date="2026-11-13",runtime=20)
        self.assertIsNone(sd.revalidate_legacy_card(c,d,"wink",self.now.date()))
    def test_recovery_preserves_original_observation_and_deduplicates(self):
        class Fake:
            errors={}
            def tm(fake,path,params): return self.details
        state={}
        with patch.object(sd,"read",return_value={"services":{"wink":[self.card,self.card]}}):
            report=sd.recover_legacy_premieres(Fake(),state,self.now)
            sd.recover_legacy_premieres(Fake(),state,self.now)
        self.assertEqual(report["restored"],1)
        lane=next(iter(state["lanes"]["wink"].values()))
        self.assertEqual(lane["at"],self.card["stream_observed_at"])
        self.assertEqual(len(lane["cards"]),1)
    def test_expired_history_does_not_restore(self):
        state={}
        with patch.object(sd,"read",return_value={"services":{"wink":[self.card]}}):
            report=sd.recover_legacy_premieres(None,state,self.now+dt.timedelta(days=3))
        self.assertEqual(report["expired"],1)
        self.assertEqual(report["restored"],0)


class PremiereReliability(unittest.TestCase):
    def setUp(self):
        self.now=dt.datetime(2026,12,7,3,tzinfo=dt.timezone.utc)
        self.row={"id":123,"name":"Тест","year":2026,"type":"tv-series","isSeries":True,"countries":[{"name":"Россия"}],"watchability":{"items":[{"name":"Wink"}]},"premiere":{"digital":"2026-12-01"}}
        self.details={"id":42,"name":"Тест","first_air_date":"2026-12-01","poster_path":"/p.jpg","origin_country":["RU"],"seasons":[]}
        self.card=sd.verify_vod(sd.normalize(self.details,"tv",self.row,"poiskkino"),sd.SERVICES["wink"],self.now.date())
    def fake(self,responses):
        class Fake:
            now=self.now
            known_by_imdb={}
            tm_calls=0
            errors={"tm:404":1}
            resolve_diagnostics={}
            def tm(fake,path,params=()):
                fake.tm_calls+=1
                return responses(path)
        return Fake()
    def test_candidate_negative_cache_isolated_from_other_errors(self):
        api=self.fake(lambda path:{"results":[]})
        cache={}
        self.assertIsNone(sd.resolve(api,self.row,cache))
        self.assertEqual(cache["123:tv"]["reason"],"no_identity")
        self.assertEqual(api.resolve_diagnostics["123:tv"],"no_identity")
        self.assertIsNone(sd.resolve(api,self.row,cache))
        self.assertEqual(api.tm_calls,1)
        self.assertEqual(api.resolve_diagnostics["123:tv"],"cached_no_identity")
        sd.resolve(api,dict(self.row,name="Новое название"),cache)
        self.assertEqual(api.tm_calls,2)
    def test_failed_or_malformed_search_not_negative_cached(self):
        for response in (None,{},{"results":None}):
            api=self.fake(lambda path:response)
            cache={}
            self.assertIsNone(sd.resolve(api,self.row,cache))
            self.assertFalse(cache)
            self.assertEqual(api.resolve_diagnostics["123:tv"],"api_incomplete")
    def test_ambiguous_and_filtered_reasons(self):
        for rows,reason in (([self.details,dict(self.details,id=43)],"ambiguous_identity"),([dict(self.details,origin_country=["US"])],"identity_filtered")):
            api=self.fake(lambda path:{"results":rows})
            cache={}
            self.assertIsNone(sd.resolve(api,self.row,cache))
            self.assertEqual(cache["123:tv"]["reason"],reason)
    def test_successful_match(self):
        api=self.fake(lambda path:{"results":[self.details]})
        cache={}
        self.assertEqual(sd.resolve(api,self.row,cache)["id"],42)
        self.assertEqual(api.resolve_diagnostics["123:tv"],"matched")
    def test_due_based_on_age_not_wall_clock(self):
        at=self.now-dt.timedelta(hours=4)
        self.assertTrue(sd.lane_due({"at":at.isoformat()},self.now,14400))
        self.assertFalse(sd.lane_due({"at":(at+dt.timedelta(seconds=1)).isoformat()},self.now,14400))
        self.assertTrue(sd.lane_due({},self.now,14400))
        self.assertTrue(sd.lane_due({"at":"invalid"},self.now,14400))
    def test_partial_refresh_retains_original_observation(self):
        old=(self.now-dt.timedelta(hours=10)).isoformat()
        prev={"at":old,"cards":[self.card]}
        fresh=dict(self.card,id=43,stream_kp_id=124)
        result=sd.retain_premiere_lane(prev,[fresh],[],self.now,"wink")
        self.assertEqual({c["id"] for c in result["cards"]},{42,43})
        prior=next(c for c in result["cards"] if c["id"]==42)
        self.assertEqual(prior["stream_observed_at"],old)
        self.assertEqual(result["at"],self.now.isoformat())
        later=self.now+dt.timedelta(hours=39)
        self.assertEqual([c["id"] for c in sd.lane_cards(result,later)],[43])
        again=sd.retain_premiere_lane(result,[],[],later,"wink")
        self.assertNotIn(42,[c["id"] for c in again["cards"]])
    def test_current_contradiction_or_expired_premiere_excluded(self):
        prev={"at":self.now.isoformat(),"cards":[self.card]}
        for row in (dict(self.row,countries=[{"name":"США"}]),dict(self.row,watchability={"items":[{"name":"Okko"}]}),dict(self.row,premiere={"digital":"2026-12-08"}),dict(self.row,premiere={"digital":"2026-12-02"})):
            self.assertFalse(sd.retain_premiere_lane(prev,[],[row],self.now,"wink")["cards"])
        prev={"at":self.now.isoformat(),"cards":[dict(self.card,stream_date="2026-07-01",stream_digital_date="2026-07-01")]}
        self.assertFalse(sd.retain_premiere_lane(prev,[],[],self.now,"wink")["cards"])
    def test_empty_response_does_not_refresh_retained_card(self):
        at=(self.now-dt.timedelta(hours=47)).isoformat()
        prev={"at":at,"cards":[self.card]}
        current=sd.retain_premiere_lane(prev,[],[],self.now,"wink")
        self.assertEqual(current["cards"][0]["stream_observed_at"],at)
        self.assertFalse(sd.lane_cards(current,self.now+dt.timedelta(hours=2)))

if __name__=="__main__":
    unittest.main()
