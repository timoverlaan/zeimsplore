#!/usr/bin/env python3
"""Scrape all paint colors from the KEIM Innostar color picker.

The mineraalverf.nl product page renders an Alpine.js `colorPicker` component
whose `allColors: [...]` array contains every color inline (id, name, hex code).
There is no real server-side pagination to click through -- the "250 pages" in
the UI are just a client-side pager over this one embedded array.

This script fetches the page, extracts that array, cleans it up, and writes
both colors.json and colors.csv.
"""
from __future__ import annotations

import csv
import json
import re
import sys
from pathlib import Path

import requests

URL = "https://mineraalverf.nl/keim-verf/keim-binnenmuurverf/keim-innostar/"
HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/124.0 Safari/537.36"
    )
}
OUT_DIR = Path(__file__).parent
HEX_RE = re.compile(r"^[0-9A-Fa-f]{6}$")


def fetch(url: str = URL, cache: Path | None = None) -> str:
    """Return page HTML, using a local cache file if present."""
    if cache and cache.exists():
        print(f"Using cached HTML: {cache}", file=sys.stderr)
        return cache.read_text(encoding="utf-8", errors="replace")
    print(f"Fetching {url} ...", file=sys.stderr)
    resp = requests.get(url, headers=HEADERS, timeout=60)
    resp.raise_for_status()
    html = resp.text
    if cache:
        cache.write_text(html, encoding="utf-8")
    return html


def extract_all_colors_array(html: str) -> str:
    """Find `allColors:` and return the raw JSON text of its array via
    balanced-bracket scanning (robust against any `]` inside the data)."""
    marker = "allColors:"
    idx = html.find(marker)
    if idx == -1:
        raise ValueError("Could not find `allColors:` in page HTML")
    start = html.find("[", idx)
    if start == -1:
        raise ValueError("No array opening `[` after `allColors:`")
    depth = 0
    in_str = False
    esc = False
    for i in range(start, len(html)):
        c = html[i]
        if in_str:
            if esc:
                esc = False
            elif c == "\\":
                esc = True
            elif c == '"':
                in_str = False
            continue
        if c == '"':
            in_str = True
        elif c == "[":
            depth += 1
        elif c == "]":
            depth -= 1
            if depth == 0:
                return html[start : i + 1]
    raise ValueError("Unterminated allColors array")


def normalize_hex(code: str) -> str | None:
    """Return a clean 6-digit uppercase hex, or None if the source value is
    corrupt (the dataset contains a few Excel-mangled values like '9,16E+')."""
    if code is None:
        return None
    c = code.strip().lstrip("#").upper()
    if HEX_RE.match(c):
        return c
    return None


def hex_to_rgb(h: str) -> tuple[int, int, int]:
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def main() -> None:
    cache = OUT_DIR / "page.html"
    html = fetch(cache=cache)
    raw = extract_all_colors_array(html)
    records = json.loads(raw)
    print(f"Parsed {len(records)} raw records", file=sys.stderr)

    colors = []
    seen = set()
    invalid = 0
    for rec in records:
        cid = rec.get("id")
        name = (rec.get("name") or "").strip()
        hex_code = normalize_hex(rec.get("code"))
        if cid in seen:
            continue
        seen.add(cid)
        entry = {
            "id": cid,
            "name": name,
            "hex": hex_code,
        }
        if hex_code:
            r, g, b = hex_to_rgb(hex_code)
            entry.update(r=r, g=g, b=b)
        else:
            invalid += 1
        colors.append(entry)

    colors.sort(key=lambda e: int(e["id"]) if str(e["id"]).isdigit() else 0)

    json_path = OUT_DIR / "colors.json"
    json_path.write_text(
        json.dumps(colors, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    csv_path = OUT_DIR / "colors.csv"
    with csv_path.open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["id", "name", "hex", "r", "g", "b"])
        for e in colors:
            w.writerow(
                [e["id"], e["name"], e.get("hex") or "",
                 e.get("r", ""), e.get("g", ""), e.get("b", "")]
            )

    print(
        f"Wrote {len(colors)} unique colors "
        f"({invalid} with unparseable hex) to:\n  {json_path}\n  {csv_path}",
        file=sys.stderr,
    )


if __name__ == "__main__":
    main()
