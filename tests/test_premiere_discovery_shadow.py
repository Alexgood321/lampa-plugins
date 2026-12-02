import datetime as dt
import importlib.util
import pathlib
import unittest

p=pathlib.Path(__file__).resolve().parents[1]/"scripts"/"premiere-discovery-shadow.py"
spec=importlib.util.spec_from_file_location("shadow",p)
s=importlib.util.module_from_spec(spec)
spec.loader.exec_module(s)
TODAY=dt.date(2026,12,2)

def row(source="telegram",title="Айда",media="tv",date="2026-11-06",platform="start",season=None):
    return dict(source=source,title=title,media=media,date=date,platform=platform,season=season)

class ShadowTests(unittest.TestCase):
    def test_calendar_join_and_missing_title(self):
        rows=[row(),row("kinovoice","Айда!",platform=None)]
        result=s.classify(rows,TODAY,{"start":{"items":[]}})
        self.assertEqual(len(result),1)
        self.assertEqual(result[0]["status"],"candidate_needs_identity_and_release_verification")
        self.assertEqual(result[0]["comparison"],"missing_title")

    def test_no_platform_inference(self):
        self.assertEqual(s.classify([row("kinovoice",platform=None)],TODAY,{}),[])
        result=s.classify([row(),row("kinovoice",platform=None)],TODAY,{})
        self.assertEqual([x["platform"] for x in result],["start"])

    def test_future_and_conflict(self):
        rows=[row(date="2026-12-10"),row("kinovoice",date="2026-12-10",platform=None)]
        self.assertEqual(s.classify(rows,TODAY,{})[0]["status"],"future")
        rows=[row(),row("kinovoice",date="2026-11-07",platform=None)]
        self.assertEqual(s.classify(rows,TODAY,{})[0]["status"],"date_conflict")

    def test_season_does_not_merge_with_first_release(self):
        result=s.classify([row(season=2),row("kinovoice",platform=None)],TODAY,{})
        self.assertEqual(result[0]["status"],"single_source")
        self.assertEqual(result[0]["shelf"],"seasons")
        self.assertEqual(s.season("второй сезон"),2)
        self.assertEqual(s.season(" · 3 сезон"),3)

    def test_unknown_catalog_not_reported_missing(self):
        result=s.classify([row(),row("kinovoice",platform=None)],TODAY,{})
        self.assertEqual(result[0]["comparison"],"unknown")

    def test_telegram_markup_and_year_boundary(self):
        body='<div class="tgme_widget_message_wrap x"><div data-post="textortexel/123"><div class="tgme_widget_message_text js-message_text">Цифровые релизы #ПриветСтриминги<br/>✦ 2 января<br/>— сериал «Тест», второй сезон | <a href="https://start.ru/watch/test">Start</a><br/>— мультфильм «Мульт» | <a href="https://start.ru/watch/mult">Start</a></div><time datetime="2026-12-30T12:00:00+00:00"></time></div>'
        rows,stamp=s.telegram(body,dt.date(2026,12,31))
        self.assertEqual(len(rows),1)
        self.assertEqual(rows[0]["date"],"2027-01-02")
        self.assertEqual(rows[0]["season"],2)
        self.assertEqual(rows[0]["evidence_url"],"https://t.me/textortexel/123")

    def test_kinovoice_markup(self):
        body='<meta property="article:modified_time" content="2026-11-30T18:17:13Z"><article data-kind="tv" data-market="ru" data-release="2026-11-25"><a href="/coming-soon/test/"><img src="/_astro/tv-123-abcd.webp"><p class="poster-title">Хутор<span class="poster-season"> · 2 сезон</span></p></a></article>'
        rows,_=s.kinovoice(body,TODAY)
        self.assertEqual(rows[0]["title"],"Хутор")
        self.assertEqual(rows[0]["season"],2)
        self.assertEqual(rows[0]["tmdb_hint"],123)
        self.assertIsNone(rows[0]["platform"])
        with self.assertRaises(ValueError): s.kinovoice(body,dt.date(2027,1,1))

    def test_platform_host(self):
        self.assertEqual(s.platform("https://hd.kinopoisk.ru/film/test"),"kinopoisk")
        self.assertIsNone(s.platform("https://start.ru.evil.example/watch/test"))
        self.assertIsNone(s.platform("https://start.ru/"))

if __name__=="__main__":
    unittest.main()
