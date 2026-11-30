"""Refresh the public Dutch doctoral and postdoctoral vacancy catalogue."""

import json
import re
from datetime import date, datetime, timedelta, timezone
from html.parser import HTMLParser
from pathlib import Path
from urllib.error import URLError
from urllib.request import Request, urlopen
from xml.etree import ElementTree
from zoneinfo import ZoneInfo

from other_sources import GOV, INSPIRE, government_jobs, physics_jobs

PORTAL = "https://tue.varbi.com/en/"
RSS = "https://tue.varbi.com/what:rssfeed/"
FEED = Path(__file__).resolve().parents[1] / "public/data/jobs.json"


def fetch(url):
    request = Request(url, headers={"User-Agent": "LowlandsResearch/1.0 (+https://github.com/Cuibo121381/lowlands-research)"})
    with urlopen(request, timeout=35) as response:
        return response.read().decode("utf-8-sig")


class Vacancies(HTMLParser):
    def __init__(self):
        super().__init__()
        self.by_id = {}
        self.row = {}
        self.field = None

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "tr":
            self.row = {}
        if tag == "td":
            self.field = next((v for v in attrs.get("class", "").split() if v.startswith("pos-")), None)
        if tag == "a" and self.field == "pos-title":
            match = re.fullmatch(r"https://tue\.varbi\.com/en/what:job/jobID:(\d+)/?", attrs.get("href", ""))
            if match:
                self.row["id"] = match[1]

    def handle_data(self, data):
        if self.field:
            self.row[self.field] = self.row.get(self.field, "") + data

    def handle_endtag(self, tag):
        if tag == "td":
            self.field = None
        if tag == "tr" and "id" in self.row:
            self.by_id[self.row["id"]] = {k: v.strip() for k, v in self.row.items()}


def tue_jobs(fetch, today):
    table = Vacancies()
    table.feed(fetch(PORTAL))
    items = ElementTree.fromstring(fetch(RSS)).findall("./channel/item")
    if not table.by_id or not items:
        raise ValueError("TU/e returned an unrecognized catalogue")
    new = {}
    rss_ids = set(re.findall(r"jobID:(\d+)", "\n".join(item.findtext("link", "") for item in items)))
    if rss_ids.isdisjoint(table.by_id):
        raise ValueError("TU/e RSS and vacancy listing no longer share any identifiers")
    for item in items:
        title = item.findtext("title", "").strip()
        url = item.findtext("link", "").strip()
        match = re.fullmatch(r"https://tue\.varbi\.com/en/what:job/jobID:(\d+)/?", url)
        if re.search(r"\bpost[ -]?doc", title, re.I):
            kind = "postdoc"
        elif re.search(r"\bPh\.?D\b|doctoral candidate", title, re.I):
            kind = "phd"
        else:
            continue
        if not match or match[1] not in table.by_id:
            continue
        row = table.by_id[match[1]]
        deadline = row["pos-ends"]
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", deadline):
            raise ValueError("TU/e date format changed")
        if deadline < today:
            continue
        key = "tue:" + match[1]
        new[key] = dict(id=key, title=title, city=row["pos-town"], country="NL", kind=kind, url=url,
                        institution="Eindhoven University of Technology", source="TU/e", deadline=deadline)
    return list(new.values())


SOURCES = (("TU/e", PORTAL, tue_jobs),
           ("Werken voor Nederland", GOV + "/vacatures", government_jobs),
           ("INSPIRE Jobs", INSPIRE + "/jobs", physics_jobs))


def sync(previous, now, get=fetch, sources=SOURCES):
    today = now.astimezone(ZoneInfo("Europe/Amsterdam")).date().isoformat()
    stamp = now.isoformat(timespec="seconds")
    old = {job["id"]: job for job in previous["jobs"]}
    old_by_url = {job["url"].rstrip("/"): job for job in old.values()}
    jobs_by_url = {}
    reports = []
    success_count = 0
    for name, url, collect in sources:
        try:
            fresh = collect(get, today)
            rows = []
            for job in fresh:
                prior = old.get(job["id"]) or old_by_url.get(job["url"].rstrip("/")) or {}
                rows.append({**job, "id": prior.get("id", job["id"]),
                             "first_seen": prior.get("first_seen", stamp), "last_verified": stamp})
            status = "ok"
            success_count += 1
        except (URLError, TimeoutError, OSError, ValueError, KeyError, TypeError, ElementTree.ParseError) as error:
            print(f"::warning::{name} refresh failed ({type(error).__name__})")
            cutoff = (date.fromisoformat(today) - timedelta(days=7)).isoformat()
            rows = [job for job in old.values() if job["source"] == name and
                    job["last_verified"][:10] >= cutoff and (not job["deadline"] or job["deadline"] >= today)]
            status = "error"
        for job in rows:
            key = job["url"].rstrip("/")
            if key not in jobs_by_url or jobs_by_url[key]["last_verified"] < job["last_verified"]:
                jobs_by_url[key] = job
        reports.append({"name": name, "url": url, "status": status, "checked_at": stamp})
        print(f"{name}: {len(rows)} listings ({status})")
    if not success_count:
        raise RuntimeError("All sources failed. The previous catalogue is retained.")
    return {"updated_at": stamp, "sources": reports, "jobs": sorted(jobs_by_url.values(), key=lambda job: job["id"])}


def main():
    previous = json.loads(FEED.read_text(encoding="utf-8")) if FEED.exists() else {"jobs": []}
    catalogue = sync(previous, datetime.now(timezone.utc))
    FEED.parent.mkdir(parents=True, exist_ok=True)
    temp = FEED.with_suffix(".tmp")
    temp.write_text(json.dumps(catalogue, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    temp.replace(FEED)
    print(f"Published {len(catalogue['jobs'])} Dutch listings")


if __name__ == "__main__":
    main()
