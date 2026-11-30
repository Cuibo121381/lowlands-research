"""Published vacancy metadata for Dutch government employers and physics institutes."""

import json
import re
from datetime import date, timedelta
from html.parser import HTMLParser
from urllib.parse import urlencode, urlsplit
from xml.etree import ElementTree

GOV = "https://www.werkenvoornederland.nl"
INSPIRE = "https://inspirehep.net"
# Exact institution records plus the employer's own vacancy host confirm the location.
PHYSICS_EMPLOYERS = {
    "902640": ("University of Amsterdam", "Amsterdam", "werkenbij.uva.nl", "/en/vacancies/"),
    "903832": ("Nikhef", "Amsterdam", "jobs.nikhef.nl", "/jobs/"),
}


def position_type(title):
    if re.search(r"\bpost[ -]?doc", title, re.I):
        return "postdoc"
    if re.search(r"\b(ph\.?d|promovend\w*|doctoral candidate)\b", title, re.I):
        return "phd"
    return None


class StructuredPosting(HTMLParser):
    def __init__(self):
        super().__init__()
        self.scripts = []
        self.inside = False
        self.deadline_label = False

    def handle_starttag(self, tag, attrs):
        if tag == "script":
            self.inside = dict(attrs).get("type", "").lower() == "application/ld+json"
            if self.inside:
                self.scripts.append("")

    def handle_data(self, data):
        if self.inside:
            self.scripts[-1] += data
        elif data.strip().casefold().startswith("solliciteer voor "):
            self.deadline_label = True

    def handle_endtag(self, tag):
        if tag == "script":
            self.inside = False

    def posting(self):
        for script in self.scripts:
            obj = json.loads(script)
            records = obj if isinstance(obj, list) else obj.get("@graph", [obj])
            for record in records:
                if record.get("@type") == "JobPosting":
                    return record
        raise ValueError("Government vacancy has no JobPosting metadata")


def government_jobs(fetch, today):
    sitemap = ElementTree.fromstring(fetch(GOV + "/sitemap-vacatures.xml"))
    urls = {node.text for node in sitemap.findall("{*}url/{*}loc") if node.text}
    if not urls:
        raise ValueError("Government sitemap contains no listings")
    result = []
    for url in sorted(urls):
        if not url.startswith(GOV + "/vacatures/") or not position_type(urlsplit(url).path.replace("-", " ")):
            continue
        page = StructuredPosting()
        page.feed(fetch(url))
        data = page.posting()
        address = data["jobLocation"]["address"]
        kind = position_type(data["title"])
        if not kind or address.get("addressCountry") != "NL":
            continue
        deadline = date.fromisoformat(data["validThrough"][:10])
        if page.deadline_label:
            deadline -= timedelta(days=1)
        if deadline.isoformat() < today:
            continue
        reference = re.search(r"-([A-Za-z0-9]+-\d{4}-\d+)$", urlsplit(url).path)
        job_id = reference[1].lower() if reference else str(data["identifier"]["value"])
        result.append(dict(id="gov:" + job_id,
                           title=data["title"].strip(), city=address["addressLocality"].strip(),
                           institution=data["hiringOrganization"]["name"].strip(), country="NL",
                           kind=kind, url=url, source="Werken voor Nederland", deadline=deadline.isoformat()))
    return result


def physics_jobs(fetch, today):
    params = dict(size=100, status="open", region="Europe", sort="mostrecent",
                  fields="institutions,position,status,deadline_date,ranks,arxiv_categories,urls")
    page = 1
    result = []
    while True:
        params["page"] = page
        response = json.loads(fetch(INSPIRE + "/api/jobs?" + urlencode(params)))["hits"]
        for hit in response["hits"]:
            data = hit["metadata"]
            places = data.get("institutions", [])
            if len(places) != 1 or data.get("status") != "open":
                continue
            institution_id = places[0].get("record", {}).get("$ref", "").rsplit("/", 1)[-1]
            if institution_id not in PHYSICS_EMPLOYERS:
                continue
            institution, city, hostname, prefix = PHYSICS_EMPLOYERS[institution_id]
            kind = "postdoc" if data.get("ranks") == ["POSTDOC"] else position_type(data.get("position", ""))
            deadline = data.get("deadline_date")
            if not kind or (deadline and date.fromisoformat(deadline).isoformat() < today):
                continue
            for link in data.get("urls", []):
                url = link.get("value", "")
                parsed = urlsplit(url)
                if parsed.scheme == "https" and parsed.hostname == hostname and parsed.path.startswith(prefix):
                    result.append(dict(id="inspire:" + str(hit["id"]), title=data["position"], institution=institution,
                                       city=city, country="NL", kind=kind, url=url, source="INSPIRE Jobs",
                                       deadline=deadline, field=" ".join(data.get("arxiv_categories", []))))
                    break
        if page * params["size"] >= response["total"]:
            return result
        if not response["hits"]:
            raise ValueError("INSPIRE pagination ended before all results were read")
        page += 1
