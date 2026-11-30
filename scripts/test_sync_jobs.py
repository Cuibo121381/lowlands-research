import json
import unittest
from datetime import datetime, timezone

from other_sources import GOV, government_jobs
from sync_jobs import sync


class CatalogueTests(unittest.TestCase):
    now = datetime(2026, 11, 30, 7, tzinfo=timezone.utc)
    prior = dict(id="a:1", title="PhD", source="A", url="https://example.org/1", deadline=None,
                 first_seen="2026-11-10", last_verified="2026-11-29")

    def test_partial_outage_and_cross_source_duplicate(self):
        def unavailable(fetch, today):
            raise TimeoutError()

        def healthy(fetch, today):
            return [{**self.prior, "id": "b:5", "title": "PhD updated", "source": "B"}]

        sources = [("A", "https://example.org", unavailable), ("B", "https://example.com", healthy)]
        result = sync({"jobs": [self.prior]}, self.now, sources=sources)
        self.assertEqual([source["status"] for source in result["sources"]], ["error", "ok"])
        self.assertEqual(len(result["jobs"]), 1)
        record = result["jobs"][0]
        self.assertEqual((record["id"], record["first_seen"], record["title"]),
                         ("a:1", "2026-11-10", "PhD updated"))
        with self.assertRaises(RuntimeError):
            sync({"jobs": [self.prior]}, self.now, sources=sources[:1])

    def test_government_exclusive_deadline(self):
        url = GOV + "/vacatures/post-doc-science-RIVM-2026-123"
        posting = {"@type": "JobPosting", "title": "Post-doc science", "identifier": {"value": "123"},
                   "hiringOrganization": {"name": "RIVM"}, "validThrough": "2026-12-09",
                   "jobLocation": {"address": {"addressCountry": "NL", "addressLocality": "Bilthoven"}}}
        page = '<span>Solliciteer voor 9 december 2026</span><script type="application/ld+json">' + json.dumps(posting) + '</script>'
        def fetch(path):
            return page if path == url else f"<urlset><url><loc>{url}</loc></url></urlset>"
        self.assertEqual(government_jobs(fetch, "2026-12-08")[0]["deadline"], "2026-12-08")
        self.assertEqual(government_jobs(fetch, "2026-12-09"), [])


if __name__ == "__main__":
    unittest.main()
