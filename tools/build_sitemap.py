#!/usr/bin/env python3
"""jake82.com/sitemap.xml 생성기.

    /, /books/, /wines/ + 게임 소개 4종(/games/<slug>/) + 책 개별 페이지(/books/<id>/) + 와인 개별 페이지(/wines/<slug>/)

원천 데이터 두 개만 읽는다.
  - books/books.json      (책 id)
  - wines/data.json       (와인 slug — 없으면 orig 최솟값)

    python3 tools/build_sitemap.py                 # work/domain_main 기준, lastmod = 오늘(Asia/Seoul)
    python3 tools/build_sitemap.py --lastmod 2026-12-28

books/tools/build_site.sh 와 work/wine_archive/sync_site.sh 가 마지막에 이 스크립트를 실행한다.
"""
import argparse
import datetime as dt
import json
import pathlib
from xml.sax.saxutils import escape
from zoneinfo import ZoneInfo

ROOT = pathlib.Path(__file__).resolve().parents[1]          # work/domain_main
SITE = "https://www.jake82.com"
OUT = ROOT / "sitemap.xml"
GAME_SLUGS = ["germ", "world-trip", "world-diplomacy", "small-village"]   # games/<slug>/index.html


def wine_slug(w):
    if w.get("slug"):
        return str(w["slug"])
    if w.get("orig"):
        return str(min(w["orig"]))
    return str(w["no"])


def entry(loc, lastmod, changefreq, priority):
    return (
        "  <url>\n"
        f"    <loc>{escape(loc)}</loc>\n"
        f"    <lastmod>{escape(lastmod)}</lastmod>\n"
        f"    <changefreq>{changefreq}</changefreq>\n"
        f"    <priority>{priority}</priority>\n"
        "  </url>\n"
    )


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--lastmod", default=None, help="YYYY-MM-DD (기본: 오늘 Asia/Seoul)")
    args = ap.parse_args()
    if args.lastmod:
        lastmod = args.lastmod
    else:
        lastmod = dt.datetime.now(ZoneInfo("Asia/Seoul")).date().isoformat()

    books = json.loads((ROOT / "books" / "books.json").read_text(encoding="utf-8"))["books"]
    wines = json.loads((ROOT / "wines" / "data.json").read_text(encoding="utf-8"))["wines"]

    book_ids = [b["id"] for b in books]
    wine_slugs = [wine_slug(w) for w in wines]
    if len(set(book_ids)) != len(book_ids):
        raise SystemExit("duplicate book id in books.json")
    if len(set(wine_slugs)) != len(wine_slugs):
        raise SystemExit("duplicate wine slug in wines/data.json")

    out = ['<?xml version="1.0" encoding="UTF-8"?>\n',
           '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n']
    out.append(entry(f"{SITE}/", lastmod, "monthly", "1.0"))
    out.append(entry(f"{SITE}/books/", lastmod, "monthly", "0.8"))
    out.append(entry(f"{SITE}/wines/", lastmod, "monthly", "0.8"))
    for slug in GAME_SLUGS:
        out.append(entry(f"{SITE}/games/{slug}/", lastmod, "monthly", "0.8"))
    for bid in book_ids:
        out.append(entry(f"{SITE}/books/{bid}/", lastmod, "monthly", "0.6"))
    for slug in wine_slugs:
        out.append(entry(f"{SITE}/wines/{slug}/", lastmod, "monthly", "0.6"))
    out.append("</urlset>\n")

    OUT.write_text("".join(out), encoding="utf-8")
    total = 3 + len(GAME_SLUGS) + len(book_ids) + len(wine_slugs)
    print(f"wrote {OUT} · {total} URLs (3 + {len(GAME_SLUGS)} games + {len(book_ids)} books + {len(wine_slugs)} wines) · lastmod {lastmod}")


if __name__ == "__main__":
    main()
