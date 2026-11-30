"""Refresh TU/e doctoral and postdoctoral vacancies from its employer portal."""

import json
import re
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path
from urllib.request import Request, urlopen
from xml.etree import ElementTree
from zoneinfo import ZoneInfo

PORTAL = "https://tue.varbi.com/en/"
RSS = "https://tue.varbi.com/what:rssfeed/"
FEED = Path("public/data/jobs.json")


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


def main():
    now = datetime.now(timezone.utc)
    today = now.astimezone(ZoneInfo("Europe/Amsterdam")).date().isoformat()
    stamp = now.isoformat(timespec="seconds")
    table = Vacancies()
    table.feed(fetch(PORTAL))
    items = ElementTree.fromstring(fetch(RSS)).findall("./channel/item")
    if not table.by_id or not items:
        raise ValueError("TU/e returned an unrecognized catalogue")
    previous = json.loads(FEED.read_text(encoding="utf-8")) if FEED.exists() else {"jobs": []}
    old = {job["id"]: job for job in previous["jobs"]}
    new = {}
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
                        institution="Eindhoven University of Technology", source="TU/e", deadline=deadline,
                        first_seen=old.get(key, {}).get("first_seen", stamp), last_verified=stamp)
    if not new and old:
        raise ValueError("No matching vacancies, retaining the last published catalogue for review")
    catalogue = {"updated_at": stamp, "sources": [{"name": "TU/e", "url": PORTAL, "status": "ok",
                  "checked_at": stamp}], "jobs": sorted(new.values(), key=lambda j: j["id"])}
    FEED.parent.mkdir(parents=True, exist_ok=True)
    temp = FEED.with_suffix(".tmp")
    temp.write_text(json.dumps(catalogue, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    temp.replace(FEED)
    print(f"Published {len(new)} TU/e listings")


if __name__ == "__main__":
    main()
