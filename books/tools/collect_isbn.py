# -*- coding: utf-8 -*-
"""알라딘 상품 페이지에서 ISBN(og:barcode)만 모아 tools/cache/isbn.json 에 저장.
실행: python3 tools/collect_isbn.py
"""
import json, re, time, os, requests

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36")
S = requests.Session()
S.headers.update({"User-Agent": UA, "Accept-Language": "ko-KR,ko;q=0.9"})
BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WORK = os.path.dirname(os.path.dirname(BASE))  # work/
path = os.path.join(BASE, "tools", "cache", "isbn.json")

books = json.load(open(os.path.join(BASE, "books.json")))["books"]
matched = json.load(open(os.path.join(WORK, "books_build", "matched.json")))
pc = json.load(open(os.path.join(BASE, "pagecounts.json")))
out = json.load(open(path)) if os.path.exists(path) else {}

for i, b in enumerate(books):
    if b["id"] in out and out[b["id"]].get("isbn"):
        continue
    iid = matched[str(i)]["match"]["itemId"]
    if b["id"] in pc and pc[b["id"]].get("read_edition"):
        iid = pc[b["id"]]["read_edition"]["itemId"]
    try:
        h = S.get("https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=%s" % iid, timeout=25).text
        isbn = re.search(r'og:barcode" content="(\d+)"', h)
        title = re.search(r'og:title" content="([^"]*)"', h)
        out[b["id"]] = {"itemId": iid, "isbn": isbn.group(1) if isbn else None,
                        "og": title.group(1) if title else None,
                        "title": b["title"], "author": b["author"]}
    except Exception as e:
        out[b["id"]] = {"itemId": iid, "err": str(e)}
    print(b["id"], out[b["id"]].get("isbn"), (out[b["id"]].get("og") or "")[:50], flush=True)
    json.dump(out, open(path, "w"), ensure_ascii=False, indent=1)
    time.sleep(0.6)

print("DONE missing:", [k for k, v in out.items() if not v.get("isbn")])
