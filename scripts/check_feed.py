"""Check the data contract shared by the collector, website, and database."""

import json
from datetime import date, datetime
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]


def check_feed(feed):
    datetime.fromisoformat(feed["updated_at"].replace("Z", "+00:00"))
    if not isinstance(feed["sources"], list) or not feed["sources"]:
        raise ValueError("Missing source health records")
    if not isinstance(feed["jobs"], list):
        raise ValueError("Invalid jobs collection")
    ids = set()
    for job in feed["jobs"]:
        for key in ("id", "institution", "title", "source", "url", "first_seen", "last_verified"):
            if not isinstance(job.get(key), str) or not job[key].strip():
                raise ValueError(f"Missing {key} on {job.get('id')}")
        if job["id"] in ids:
            raise ValueError(f"Duplicate job ID {job['id']}")
        ids.add(job["id"])
        if job["country"] != "NL" or job["kind"] not in ("phd", "postdoc"):
            raise ValueError(f"Out-of-scope job {job['id']}")
        link = urlsplit(job["url"])
        if link.scheme != "https" or not link.hostname:
            raise ValueError(f"Invalid official link on {job['id']}")
        if job["deadline"]:
            date.fromisoformat(job["deadline"])
        for key in ("first_seen", "last_verified"):
            datetime.fromisoformat(job[key].replace("Z", "+00:00"))
    print(f"Validated {len(ids)} unique jobs from {len(feed['sources'])} sources")


if __name__ == "__main__":
    check_feed(json.loads((ROOT / "public/data/jobs.json").read_text(encoding="utf-8")))
