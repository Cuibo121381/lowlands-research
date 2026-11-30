"""Publish the validated public catalogue in one PostgreSQL transaction."""

import json
import os
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

from check_feed import check_feed


def publish(feed, project_url, service_key):
    check_feed(feed)
    host = urlsplit(project_url)
    if host.scheme != "https" or not host.hostname or host.username or host.query or host.fragment:
        raise ValueError("Use the HTTPS project URL for Supabase")
    headers = {"Content-Type": "application/json", "apikey": service_key}
    if service_key.count(".") == 2:
        headers["Authorization"] = "Bearer " + service_key
    url = project_url.rstrip("/") + "/rest/v1/rpc/publish_job_snapshot"
    payload = json.dumps({"feed": feed}, ensure_ascii=False).encode("utf-8")
    request = Request(url, data=payload, headers=headers, method="POST")
    try:
        with urlopen(request, timeout=60) as response:
            print(f"Published {len(feed['jobs'])} catalogue rows (HTTP {response.status})")
    except HTTPError as error:
        raise RuntimeError(f"Database publication returned HTTP {error.code}") from None


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[1]
    snapshot = json.loads((root / "public/data/jobs.json").read_text(encoding="utf-8"))
    publish(snapshot, os.environ["SUPABASE_URL"], os.environ["SUPABASE_SERVICE_ROLE_KEY"])
