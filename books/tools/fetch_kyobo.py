# -*- coding: utf-8 -*-
"""교보문고 상품 페이지에서 책 소개(출판사 제공)를 받아 cache/kyobo/ 에 저장한다.
사용: python3 tools/fetch_kyobo.py [--force]
ISBN은 tools/cache/isbn.json (알라딘 상품 페이지에서 수집) 을 쓴다.
"""
import json, re, html, os, sys, time, random
import requests

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36")
H = {
    "User-Agent": UA,
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8",
    "Accept-Language": "ko-KR,ko;q=0.9,en;q=0.8",
    "sec-ch-ua": '"Not_A Brand";v="8", "Chromium";v="120", "Google Chrome";v="120"',
    "sec-ch-ua-mobile": "?0",
    "sec-ch-ua-platform": '"Windows"',
    "Sec-Fetch-Dest": "document",
    "Sec-Fetch-Mode": "navigate",
    "Sec-Fetch-Site": "none",
    "Sec-Fetch-User": "?1",
    "Upgrade-Insecure-Requests": "1",
}
S = requests.Session()
S.headers.update(H)
BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(BASE, "tools", "cache")
OUT = os.path.join(CACHE, "kyobo")
os.makedirs(OUT, exist_ok=True)


def strip(s):
    s = re.sub(r"<script.*?</script>", "", s, flags=re.S)
    s = re.sub(r"<br\s*/?>", "\n", s)
    s = re.sub(r"</(p|div|li|h\d)>", "\n", s)
    s = re.sub(r"<[^>]+>", "", s)
    s = html.unescape(s)
    s = re.sub(r"[ \t\u00a0]+", " ", s)
    s = re.sub(r"\n\s*\n+", "\n", s)
    return s.strip()


def div_by_id(h, idname):
    """id="..." 인 div 의 내용을 태그 균형으로 잘라낸다."""
    m = re.search(r'<div[^>]*\bid="%s"[^>]*>' % re.escape(idname), h)
    if not m:
        return ""
    start = m.end()
    depth = 1
    pos = start
    for t in re.finditer(r"<(/?)div\b[^>]*>", h[start:]):
        if t.group(1) == "/":
            depth -= 1
            if depth == 0:
                pos = start + t.start()
                break
        else:
            depth += 1
    return h[start:pos]


def get(isbn):
    """교보문고는 CloudFront 가 requests 의 TLS 지문을 막아 0바이트를 주므로 curl 로 받는다."""
    import subprocess
    url = "https://www.kyobobook.co.kr/product/detailViewKor.laf?barcode=%s" % isbn
    cmd = [
        "curl", "-sS", "--compressed", "-L", "--max-time", "40",
        "-H", "User-Agent: " + UA,
        "-H", "Accept: text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8",
        "-H", "Accept-Language: ko-KR,ko;q=0.9,en;q=0.8",
        "-H", 'sec-ch-ua: "Not_A Brand";v="8", "Chromium";v="120", "Google Chrome";v="120"',
        "-H", "sec-ch-ua-mobile: ?0",
        "-H", 'sec-ch-ua-platform: "Windows"',
        "-H", "Sec-Fetch-Dest: document",
        "-H", "Sec-Fetch-Mode: navigate",
        "-H", "Sec-Fetch-Site: none",
        "-H", "Sec-Fetch-User: ?1",
        "-H", "Upgrade-Insecure-Requests: 1",
        url,
    ]
    r = subprocess.run(cmd, capture_output=True)
    return r.stdout.decode("utf-8", "replace")


def main():
    force = "--force" in sys.argv
    meta = json.load(open(os.path.join(CACHE, "isbn.json")))
    for bid, info in meta.items():
        path = os.path.join(OUT, bid + ".txt")
        if os.path.exists(path) and not force and os.path.getsize(path) > 300:
            continue
        isbn = info.get("isbn")
        if not isbn:
            print(bid, "NO ISBN", flush=True)
            continue
        try:
            h = get(isbn)
        except Exception as e:
            print(bid, "ERR", e, flush=True)
            time.sleep(3)
            continue
        simple = strip(div_by_id(h, "bookSimpleIntro"))
        desc = strip(div_by_id(h, "bookDescription"))
        toc = strip(div_by_id(h, "bookToc"))
        title = re.search(r'<meta property="og:title" content="([^"]*)"', h)
        lines = [
            "# %s | %s" % (info.get("title"), info.get("author")),
            "kyobo: %s  isbn: %s  og: %s" % (len(h), isbn, title.group(1) if title else ""),
            "## 한줄소개",
            simple,
            "## 책소개",
            desc,
            "## 목차",
            toc,
        ]
        open(path, "w").write("\n".join(lines))
        print(bid, isbn, len(desc), len(toc), flush=True)
        time.sleep(1.0 + random.random())


if __name__ == "__main__":
    main()
