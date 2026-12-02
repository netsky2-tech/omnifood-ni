#!/usr/bin/env python3
"""TikTok research through Apify actors (clockworks).

Reads APIFY_TOKEN from the repository root .env and sends it only in the
Authorization header: never in the URL, never in stdout, never in logs.

Usage:
    python3 scripts/tiktok_apify.py hashtag "puntodeventa,posnicaragua" 10
    python3 scripts/tiktok_apify.py profile "randt_innova" 10

Modes:
    hashtag -> clockworks~tiktok-hashtag-scraper  {"hashtags": [...], "resultsPerPage": N}
    profile -> clockworks~tiktok-scraper         {"profiles": [...],  "resultsPerPage": N}

The hard cap is 10 results per query (skill rule competencia-nhilos); a larger
requested limit is clamped to 10. Prints one clean JSON array on stdout and
progress notes on stderr, so the output can be piped.
"""

from __future__ import annotations

import http.client
import json
import os
import sys
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ENV_FILE = ROOT / ".env"
ACTORS = {
    "hashtag": ("clockworks~tiktok-hashtag-scraper", "hashtags"),
    "profile": ("clockworks~tiktok-scraper", "profiles"),
}
API_BASE = "https://api.apify.com/v2/acts"
MAX_RESULTS = 10
TIMEOUT_SECONDS = 300
TEXT_LIMIT = 180
COUNTERS = ("playCount", "diggCount", "commentCount", "shareCount", "collectCount")


_TOKEN_SEEN = ""


def die(message: str, secret: str = "") -> "NoReturn":
    """Exit with a message that can never carry the token.

    Scrubs both the explicitly passed secret and the token this process read,
    so a future call site that forgets the argument still cannot leak it.
    """
    text = message
    for candidate in {secret, _TOKEN_SEEN}:
        if candidate:
            text = text.replace(candidate, "***")
    print(f"error: {text}", file=sys.stderr)
    raise SystemExit(1)


def read_token() -> str:
    """APIFY_TOKEN from the environment, else from the repository root .env."""
    token = (os.environ.get("APIFY_TOKEN") or "").strip()
    if token:
        return token
    if not ENV_FILE.exists():
        die(f"missing APIFY_TOKEN: {ENV_FILE} does not exist")
    token = ""
    for raw_line in ENV_FILE.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        if key.strip() != "APIFY_TOKEN":
            continue
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ('"', "'"):
            value = value[1:-1]
        token = value.strip()
        break
    if not token:
        die(f"missing APIFY_TOKEN in {ENV_FILE}")
    global _TOKEN_SEEN
    _TOKEN_SEEN = token
    return token


def post(url: str, payload: dict, token: str) -> list:
    """POST one actor run and return its dataset items."""
    body = json.dumps(payload).encode("utf-8")
    request = urllib.request.Request(url, data=body, method="POST")
    request.add_header("Authorization", f"Bearer {token}")
    request.add_header("Content-Type", "application/json")
    request.add_header("Accept", "application/json")
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as response:
            raw = response.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as error:
        detail = error.read().decode("utf-8", "replace")[:400].strip()
        die(f"Apify HTTP {error.code}: {detail or 'no body'}", token)
    except urllib.error.URLError as error:
        die(f"Apify request failed: {error.reason}", token)
    except http.client.HTTPException as error:
        die(f"Apify connection failed: {type(error).__name__}", token)
    except OSError as error:
        die(f"Apify request failed: {error}", token)
    try:
        data = json.loads(raw)
    except json.JSONDecodeError:
        die("Apify returned a non-JSON body", token)
    if isinstance(data, dict):
        if data.get("error"):
            die(f"Apify error: {data['error']}", token)
        data = data.get("items") or (data.get("data") or {}).get("items") or []
    return data if isinstance(data, list) else []


def clean_item(item: dict) -> dict:
    """Keep only the audited fields, in a fixed order."""
    meta = item.get("authorMeta") or {}
    author = item.get("author") if isinstance(item.get("author"), str) else ""
    author = author or meta.get("name") or meta.get("uniqueId") or item.get("authorName") or ""
    text = (item.get("text") or item.get("desc") or "").strip()

    hashtags = []
    for tag in item.get("hashtags") or []:
        name = tag.get("name") if isinstance(tag, dict) else tag
        name = str(name or "").strip().lstrip("#")
        if name:
            hashtags.append(name)

    created = item.get("createTimeISO")
    if not created and item.get("createTime"):
        try:
            created = datetime.fromtimestamp(
                int(item["createTime"]), tz=timezone.utc
            ).isoformat()
        except (TypeError, ValueError, OSError):
            created = None

    record = {"author": author, "text": text[:TEXT_LIMIT]}
    for key in COUNTERS:
        record[key] = item.get(key)
    record["createTimeISO"] = created
    record["hashtags"] = hashtags
    record["webVideoUrl"] = item.get("webVideoUrl")
    return record


def main(argv: list) -> int:
    usage = __doc__.strip()
    if len(argv) < 3 or argv[1] not in ACTORS:
        print(usage, file=sys.stderr)
        return 2

    mode = argv[1]
    queries = [q.strip().lstrip("#") for q in argv[2].split(",")]
    queries = [q for q in queries if q]
    if not queries:
        die("no query given")

    limit = MAX_RESULTS
    if len(argv) > 3:
        try:
            limit = int(argv[3])
        except ValueError:
            die(f"invalid limit: {argv[3]}")
        if limit < 1:
            die("limit must be >= 1")
        if limit > MAX_RESULTS:
            print(
                f"limit {limit} clamped to {MAX_RESULTS} (skill rule competencia-nhilos)",
                file=sys.stderr,
            )
            limit = MAX_RESULTS

    actor, input_field = ACTORS[mode]
    url = f"{API_BASE}/{actor}/run-sync-get-dataset-items"
    print(f"{mode}: {','.join(queries)} limit={limit} actor={actor}", file=sys.stderr)

    token = read_token()
    items = post(url, {input_field: queries, "resultsPerPage": limit}, token)

    seen, records = set(), []
    for item in items:
        if not isinstance(item, dict):
            continue
        key = item.get("webVideoUrl") or item.get("id")
        if key in seen:
            continue
        seen.add(key)
        records.append(clean_item(item))

    print(f"items={len(items)} unique={len(records)}", file=sys.stderr)
    json.dump(records, sys.stdout, ensure_ascii=False, indent=2)
    sys.stdout.write("\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
