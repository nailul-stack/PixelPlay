"""Server lokal PixelPlay. Pencarian Steam tidak mendukung CORS di browser."""
import json
import re
import xml.etree.ElementTree as ET
from email.utils import parsedate_to_datetime
from textwrap import shorten
from datetime import datetime, timedelta, timezone
from html import unescape
from http.client import HTTPException
from functools import lru_cache
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import urlopen


def normalize(title):
    return re.sub(r"[\W_]+", "", title.casefold())


@lru_cache(maxsize=512)
def steam_id(title, month):
    query = urlencode({"term": title, "l": "english", "cc": "id"})
    with urlopen("https://store.steampowered.com/api/storesearch/?" + query, timeout=6) as response:
        items = json.load(response)["items"]
    for item in items:
        if item["type"] == "app" and normalize(item["name"]) == normalize(title):
            return item["id"]
    return None


@lru_cache(maxsize=512)
def cover(title, month):
    query = urlencode({"page": 1, "query": title, "type": "games"})
    try:
        with urlopen("https://backloggd.com/search/results.turbo_stream?" + query, timeout=5) as response:
            results = response.read().decode("utf-8")
        for tag in re.findall(r"<img\b[^>]*>", results):
            attrs = dict(re.findall(r'(\w+)="([^"]*)"', tag))
            src = attrs.get("src", "")
            if (normalize(unescape(attrs.get("alt", ""))) == normalize(title)
                    and re.fullmatch(r"https://images\.igdb\.com/igdb/image/upload/t_cover_big/co\w+\.jpg", src)):
                return src
    except (OSError, HTTPException, ValueError):
        pass

    # Beberapa game baru menyimpan sampul Steam di subfolder khusus.
    app = steam_id(title, month)
    if app:
        with urlopen(f"https://api.steamcmd.net/v1/info/{app}", timeout=5) as response:
            common = json.load(response)["data"][str(app)]["common"]
        capsule = common.get("library_assets_full", {}).get("library_capsule", {})
        path = capsule.get("image2x", {}).get("english") or capsule.get("image", {}).get("english")
        if path and re.fullmatch(r"[a-f0-9]+/library_capsule(?:_2x)?\.jpg", path):
            return f"https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/{app}/{path}"
    return None


SOURCE_ERRORS = (OSError, HTTPException, ValueError, KeyError, TypeError, ET.ParseError)


def excerpt(text, limit):
    return shorten(unescape(re.sub(r"<[^>]*>", " ", text)), width=limit, placeholder="…")


def headlines(url, title, app=None):
    with urlopen(url, timeout=6) as response:
        feed = ET.fromstring(response.read(2_000_000))
    results = []
    for item in feed.findall("./channel/item"):
        link = item.findtext("link") or ""
        headline = item.findtext("title") or ""
        if app:
            if not link.startswith(f"https://store.steampowered.com/news/app/{app}/"):
                continue
        elif not link.startswith("https://news.google.com/") or normalize(title) not in normalize(headline):
            continue
        try:
            date = parsedate_to_datetime(item.findtext("pubDate") or "").timestamp()
        except (ValueError, TypeError, OverflowError):
            continue
        results.append({
            "title": headline, "url": link, "date": date,
            "source": "Steam" if app else item.findtext("source") or "Google News",
            "summary": excerpt(item.findtext("description") or "", 280) if app else ""
        })
    return sorted(results, key=lambda row: row["date"], reverse=True)[:3]


@lru_cache(maxsize=256)
def news(title, monday):
    result = {"items": [], "description": "", "app": None}
    try:
        app = steam_id(title, monday.strftime("%Y-%m"))
        if app:
            result["app"] = app
            with urlopen(f"https://store.steampowered.com/api/appdetails?appids={app}&cc=id&l=indonesian", timeout=5) as response:
                info = json.load(response)[str(app)]["data"]
            result["description"] = excerpt(info.get("short_description", ""), 600)
    except SOURCE_ERRORS:
        pass
    if result["app"]:
        try:
            result["items"] = headlines(f"https://store.steampowered.com/feeds/news/app/{app}/?l=english", title, app)
        except SOURCE_ERRORS:
            pass
    if not result["items"]:
        query = urlencode({"q": f'"{title}" game when:365d', "hl": "en-US", "gl": "US", "ceid": "US:en"})
        try:
            result["items"] = headlines("https://news.google.com/rss/search?" + query, title)
        except SOURCE_ERRORS:
            result["unavailable"] = True
    return result


class Handler(SimpleHTTPRequestHandler):
    def do_GET(self):
        url = urlsplit(self.path)
        if url.path not in ("/api/poster", "/api/cover", "/api/news"):
            return super().do_GET()
        title = parse_qs(url.query).get("title", [""])[0].strip()
        if not normalize(title) or len(title) > 160:
            return self.send_error(400)
        try:
            today = datetime.now(timezone(timedelta(hours=7))).date()
            if url.path == "/api/news":
                data = json.dumps(news(title, today - timedelta(days=today.weekday()))).encode()
            else:
                lookup = cover if url.path == "/api/cover" else steam_id
                data = json.dumps(lookup(title, today.strftime("%Y-%m"))).encode()
        except SOURCE_ERRORS:
            return self.send_error(502)
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store" if url.path == "/api/news" else "private, max-age=86400")
        self.end_headers()
        self.wfile.write(data)


if __name__ == "__main__":
    from functools import partial
    handler = partial(Handler, directory=str(Path(__file__).resolve().parent))
    ThreadingHTTPServer(("127.0.0.1", 5500), handler).serve_forever()
