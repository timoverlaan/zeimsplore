#!/usr/bin/env python3
"""Bundle the color explorer into a single self-contained HTML file.

Inlines styles.css, app.js and colors.json so the result runs by simply
double-clicking it in any browser -- no server, no Python/Node, fully offline.
Output: dist/keim-color-explorer.html
"""
import json
from pathlib import Path

ROOT = Path(__file__).parent
DIST = ROOT / "dist"


def main() -> None:
    html = (ROOT / "index.html").read_text(encoding="utf-8")
    css = (ROOT / "styles.css").read_text(encoding="utf-8")
    js = (ROOT / "app.js").read_text(encoding="utf-8")
    colors = json.loads((ROOT / "colors.json").read_text(encoding="utf-8"))

    # Compact JSON, and escape "</" so a stray sequence can't close the <script>.
    data = json.dumps(colors, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")

    html = html.replace(
        '<link rel="stylesheet" href="styles.css">',
        f"<style>\n{css}\n</style>",
    )
    html = html.replace(
        '<script src="app.js"></script>',
        f"<script>window.__COLORS__={data};</script>\n<script>\n{js}\n</script>",
    )

    DIST.mkdir(exist_ok=True)
    out = DIST / "keim-color-explorer.html"
    out.write_text(html, encoding="utf-8")
    mb = out.stat().st_size / 1_048_576
    print(f"Wrote {out} ({mb:.2f} MB, {len(colors):,} colors)")
    print("Ship this one file — open it by double-clicking; works offline.")


if __name__ == "__main__":
    main()
