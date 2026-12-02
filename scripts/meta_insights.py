#!/usr/bin/env python3
"""Nhilos Meta Graph API insights (Instagram + Facebook).

Usage:
    python3 scripts/meta_insights.py [ig|fb|all] [limit]

Credentials are resolved in this order of precedence:
    1. real environment variables
    2. <repo-root>/.env
    3. <repo-root>/apps/admin_backend/.env

Required variables:
    META_ACCESS_TOKEN, NHILOS_IG_ID, NHILOS_FB_PAGE_ID

The access token is never printed, logged, or included in the JSON output.
Standard library only, no external dependencies.
"""

import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

API_VERSION = "v21.0"
BASE_URL = "https://graph.facebook.com/" + API_VERSION

CAPTION_LIMIT = 120
DEFAULT_LIMIT = 15
REQUEST_TIMEOUT = 30

IG_CREDENTIALS = ("META_ACCESS_TOKEN", "NHILOS_IG_ID")
FB_CREDENTIALS = ("META_ACCESS_TOKEN", "NHILOS_FB_PAGE_ID")
IG_MEDIA_METRICS = ("reach", "saved", "shares", "total_interactions")


class GraphError(Exception):
    """A sanitized Graph API error that never contains the access token."""


def project_root():
    return Path(__file__).resolve().parent.parent


def parse_env_file(path):
    values = {}
    try:
        text = path.read_text(encoding="utf-8", errors="ignore")
    except OSError:
        return values
    for raw_line in text.splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("export "):
            line = line[len("export "):].lstrip()
        if "=" not in line:
            continue
        key, _, value = line.partition("=")
        key = key.strip()
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
            value = value[1:-1]
        if key:
            values[key] = value
    return values


def load_credentials(required):
    root = project_root()
    merged = {}
    for candidate in (root / "apps" / "admin_backend" / ".env", root / ".env"):
        merged.update(parse_env_file(candidate))
    resolved = {}
    missing = []
    for key in required:
        value = os.environ.get(key) or merged.get(key)
        if value:
            resolved[key] = value
        else:
            missing.append(key)
    return resolved, missing


def _sanitize_graph_error(body):
    try:
        payload = json.loads(body)
    except (ValueError, TypeError):
        return "Graph API error (unparseable response)"
    error = payload.get("error") or {}
    pieces = []
    if error.get("message"):
        pieces.append(str(error["message"]))
    if error.get("type"):
        pieces.append("type=" + str(error["type"]))
    if error.get("code") is not None:
        pieces.append("code=" + str(error["code"]))
    if error.get("error_subcode") is not None:
        pieces.append("subcode=" + str(error["error_subcode"]))
    return " | ".join(pieces) if pieces else "Graph API error"


def graph_get(path, params):
    params = dict(params)
    url = BASE_URL + "/" + path.lstrip("/")
    query = urllib.parse.urlencode(params, safe=",()")
    request = urllib.request.Request(url + "?" + query, headers={"Accept": "application/json"})
    try:
        with urllib.request.urlopen(request, timeout=REQUEST_TIMEOUT) as response:
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        body = ""
        try:
            body = exc.read().decode("utf-8", errors="ignore")
        except Exception:
            pass
        raise GraphError(_sanitize_graph_error(body)) from None
    except urllib.error.URLError:
        raise GraphError("network error: could not reach graph.facebook.com") from None
    except ValueError:
        raise GraphError("invalid JSON in Graph API response") from None


def _parse_insights(payload):
    metrics = {}
    for item in payload.get("data") or []:
        name = item.get("name")
        if not name:
            continue
        values = item.get("values") or []
        if values:
            metrics[name] = values[0].get("value")
        elif isinstance(item.get("total_value"), dict):
            metrics[name] = item["total_value"].get("value")
    return metrics


def fetch_media_insights(token, media_id):
    metrics = list(IG_MEDIA_METRICS)
    try:
        payload = graph_get(
            media_id + "/insights",
            {"metric": ",".join(metrics), "access_token": token},
        )
        return _parse_insights(payload)
    except GraphError:
        pass
    collected = {}
    errors = {}
    for metric in metrics:
        try:
            payload = graph_get(
                media_id + "/insights",
                {"metric": metric, "access_token": token},
            )
            parsed = _parse_insights(payload)
            if metric in parsed:
                collected[metric] = parsed[metric]
        except GraphError as exc:
            errors[metric] = str(exc)
    if not collected and errors:
        return {"error": "; ".join(f"{name}: {message}" for name, message in errors.items())}
    return collected


def fetch_instagram_media(token, ig_id, limit):
    base_fields = "id,caption,media_type,timestamp,permalink,like_count,comments_count"
    try:
        return graph_get(
            ig_id + "/media",
            {"fields": base_fields + ",media_product_type", "limit": limit, "access_token": token},
        )
    except GraphError:
        return graph_get(
            ig_id + "/media",
            {"fields": base_fields, "limit": limit, "access_token": token},
        )


def fetch_instagram(token, ig_id, limit):
    profile = graph_get(
        ig_id,
        {
            "fields": "username,followers_count,follows_count,media_count",
            "access_token": token,
        },
    )
    media = fetch_instagram_media(token, ig_id, limit)
    posts = []
    for item in media.get("data") or []:
        media_id = item.get("id")
        caption = item.get("caption") or ""
        post = {
            "id": media_id,
            "caption": caption[:CAPTION_LIMIT],
            "timestamp": item.get("timestamp"),
            "type": item.get("media_product_type") or item.get("media_type"),
            "like_count": item.get("like_count"),
            "comments_count": item.get("comments_count"),
            "permalink": item.get("permalink"),
            "insights": fetch_media_insights(token, media_id) if media_id else {"error": "missing media id"},
        }
        posts.append(post)
    return {"profile": profile, "posts": posts}


def fetch_facebook(token, page_id, limit):
    page_token = token
    try:
        auth = graph_get(page_id, {"fields": "access_token", "access_token": token})
        if auth.get("access_token"):
            page_token = auth["access_token"]
    except GraphError:
        page_token = token

    profile = graph_get(
        page_id,
        {
            "fields": "name,fan_count,followers_count",
            "access_token": page_token,
        },
    )
    result = {"profile": profile, "posts": []}
    try:
        posts_payload = graph_get(
            page_id + "/posts",
            {
                "fields": "id,created_time,message,permalink_url,reactions.summary(total_count),comments.summary(total_count),shares",
                "limit": limit,
                "access_token": page_token,
            },
        )
    except GraphError as exc:
        result["posts_error"] = str(exc)
        return result

    for item in posts_payload.get("data") or []:
        message = item.get("message") or ""
        reactions = ((item.get("reactions") or {}).get("summary") or {}).get("total_count")
        comments = ((item.get("comments") or {}).get("summary") or {}).get("total_count")
        shares = (item.get("shares") or {}).get("count")
        result["posts"].append(
            {
                "id": item.get("id"),
                "created_time": item.get("created_time"),
                "message": message[:CAPTION_LIMIT],
                "reactions": reactions,
                "comments": comments,
                "shares": shares,
                "permalink_url": item.get("permalink_url"),
            }
        )
    return result


def parse_args(argv):
    mode = "all"
    limit = DEFAULT_LIMIT
    args = list(argv[1:])
    if args and args[0].lower() in ("ig", "fb", "all"):
        mode = args[0].lower()
        args = args[1:]
    if args:
        if not args[0].isdigit():
            raise ValueError("invalid limit: " + args[0])
        limit = int(args[0])
    if limit <= 0:
        raise ValueError("limit must be a positive integer")
    return mode, limit


def run_section(mode, limit):
    result = {}
    if mode in ("ig", "all"):
        credentials, missing = load_credentials(IG_CREDENTIALS)
        if missing:
            result["ig"] = {"error": "missing credentials: " + ", ".join(missing)}
        else:
            try:
                result["ig"] = fetch_instagram(credentials["META_ACCESS_TOKEN"], credentials["NHILOS_IG_ID"], limit)
            except GraphError as exc:
                result["ig"] = {"error": str(exc)}
    if mode in ("fb", "all"):
        credentials, missing = load_credentials(FB_CREDENTIALS)
        if missing:
            result["fb"] = {"error": "missing credentials: " + ", ".join(missing)}
        else:
            try:
                result["fb"] = fetch_facebook(credentials["META_ACCESS_TOKEN"], credentials["NHILOS_FB_PAGE_ID"], limit)
            except GraphError as exc:
                result["fb"] = {"error": str(exc)}
    return result


def section_failed(section):
    return isinstance(section, dict) and "error" in section and "profile" not in section


def main(argv):
    try:
        mode, limit = parse_args(argv)
    except ValueError as exc:
        print(json.dumps({"error": str(exc)}, ensure_ascii=False), file=sys.stderr)
        return 2

    result = run_section(mode, limit)

    if mode == "ig":
        payload = result.get("ig", {})
    elif mode == "fb":
        payload = result.get("fb", {})
    else:
        payload = result

    print(json.dumps(payload, ensure_ascii=False, indent=2))

    if mode == "all":
        return 1 if section_failed(payload.get("ig")) and section_failed(payload.get("fb")) else 0
    return 1 if section_failed(payload) else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
