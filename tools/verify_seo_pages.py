#!/usr/bin/env python3
"""jake82.com 개별 SEO 페이지(책·와인) 검증 스크립트.

  0) 로컬 개별 정적 페이지(wines 72·books 97)의 JSON-LD 구조 검증
     - Product 노드에는 offers·review·aggregateRating 중 최소 하나가 직접 들어 있어야 한다
     - review 가 있으면 reviewRating.ratingValue·author.name 이 유효해야 하고(중첩 review 에 itemReviewed 없음)
     - Review 는 @graph 최상위에 따로 두지 않고 부모 노드 안에 중첩한다
  1) sitemap.xml 이 200 OK 이고 URL 이 172개(허브 3 + 책 97 + 와인 72)인지, 모든 URL 이 HTTP 200 인지
  2) 대표 페이지(허브·대표 책·대표 와인·경계 사례)를 데스크탑(1280x800)·모바일(390x844)으로 열어
     콘솔 오류/경고 0 · 페이지 오류 0 · 실패 요청 0 · SUIT Variable 폰트 로드 · GA4 태그 포함 ·
     가로 넘침 없음 · 스크린샷 저장
  3) 허브 인터랙션(목록 행 → 모달, 모달의 '개별 페이지로 열기', 목록의 '개별 페이지' 링크 이동,
     ?book= 딥링크, 와인 모달 뒤로가기 popstate, 지도 점 개수) 확인

사용:
  python3 work/domain_main/tools/verify_seo_pages.py --base http://127.0.0.1:8791 --shots work/seo-pages-shots/local
  python3 work/domain_main/tools/verify_seo_pages.py --base https://www.jake82.com --shots work/seo-pages-shots/live
  python3 work/domain_main/tools/verify_seo_pages.py --base https://www.jake82.com --skip-http   # HTTP 172 전수는 건너뜀
"""
import argparse
import concurrent.futures
import json
import os
import pathlib
import re
import urllib.request
import xml.etree.ElementTree as ET
from urllib.parse import urlparse

os.environ.setdefault(
    "LD_LIBRARY_PATH",
    "/workspace/.cache/chlibs/root/usr/lib/x86_64-linux-gnu:/workspace/.cache/chlibs/root/lib/x86_64-linux-gnu:"
    "/workspace/.cache/chlibs/root/usr/lib:/workspace/.cache/chlibs/root/lib",
)
os.environ.setdefault("PLAYWRIGHT_BROWSERS_PATH", "/workspace/.cache/ms-playwright")
from playwright.sync_api import sync_playwright  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("--base", default="https://www.jake82.com")
ap.add_argument("--shots", default="work/seo-pages-shots")
ap.add_argument("--skip-http", action="store_true")
ap.add_argument("--expect-count", type=int, default=172)
ap.add_argument("--expect-lastmod", default="2026-12-28")
args = ap.parse_args()
BASE = args.base.rstrip("/")
SHOTS = args.shots
os.makedirs(SHOTS, exist_ok=True)

SUIT_CSS = "cdn.jsdelivr.net/gh/sun-typeface/SUIT@2.0.5/fonts/variable/woff2/SUIT-Variable.css"
FAILS = []


def check(name, cond, extra=""):
    print(("PASS" if cond else "FAIL"), name, str(extra)[:300])
    if not cond:
        FAILS.append(name)


def fetch_status(url, timeout=30):
    req = urllib.request.Request(url, headers={"User-Agent": "jake82-seo-verify/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            r.read(64)
            return r.status
    except Exception as e:  # noqa: BLE001
        code = getattr(e, "code", None)
        return code if code else f"ERR {e}"


# ---------------- 0) 로컬 개별 페이지 JSON-LD 구조 검증 ----------------
print("== local JSON-LD ==")
REPO = pathlib.Path(__file__).resolve().parents[1]
LD_RE = re.compile(r'<script[^>]*type="application/ld\+json"[^>]*>(.*?)</script>', re.S)


def _ld_nodes(doc):
    """JSON-LD 문서의 @graph 노드 목록(없으면 문서 자체와 중첩 객체까지)."""
    if isinstance(doc, dict) and isinstance(doc.get("@graph"), list):
        return doc["@graph"]
    return doc if isinstance(doc, list) else [doc]


def _types(node):
    t = node.get("@type")
    return t if isinstance(t, list) else [t]


def _review_valid(rv, where, errs):
    if not isinstance(rv, dict):
        errs.append(f"{where}: review 가 객체가 아님")
        return
    if "itemReviewed" in rv:
        errs.append(f"{where}: 중첩 review 에 itemReviewed 가 남아 있음")
    rr = rv.get("reviewRating")
    val = rr.get("ratingValue") if isinstance(rr, dict) else None
    if isinstance(val, bool) or not isinstance(val, (int, float)) or not (1 <= val <= 5):
        errs.append(f"{where}: reviewRating.ratingValue 유효하지 않음({val!r})")
    au = rv.get("author")
    au_list = au if isinstance(au, list) else [au]
    if not au_list or not all(isinstance(a, dict) and isinstance(a.get("name"), str) and a["name"].strip() for a in au_list):
        errs.append(f"{where}: review author.name 유효하지 않음({au!r})")


ld_files = sorted((REPO / "wines").glob("*/index.html")) + sorted((REPO / "books").glob("*/index.html"))
n_ld_wines = sum(1 for p in ld_files if p.parts[-3] == "wines")
n_ld_books = sum(1 for p in ld_files if p.parts[-3] == "books")
check("local JSON-LD pages == 72 wines + 97 books", (n_ld_wines, n_ld_books) == (72, 97), (n_ld_wines, n_ld_books))
ld_bad, ld_product, ld_review, ld_fake = [], 0, 0, []
for p in ld_files:
    rel = p.relative_to(REPO)
    text = p.read_text(encoding="utf-8")
    blocks = LD_RE.findall(text)
    if not blocks:
        ld_bad.append(f"{rel}: ld+json 없음")
        continue
    for raw in blocks:
        try:
            doc = json.loads(raw)
        except Exception as e:  # noqa: BLE001
            ld_bad.append(f"{rel}: JSON 파싱 실패 {e}")
            continue
        for node in _ld_nodes(doc):
            if not isinstance(node, dict):
                continue
            ts = _types(node)
            if "Review" in ts:
                ld_bad.append(f"{rel}: Review 가 @graph 최상위에 따로 있음")
            if "Product" in ts:
                ld_product += 1
                if not any(k in node for k in ("offers", "review", "aggregateRating")):
                    ld_bad.append(f"{rel}: Product 에 offers·review·aggregateRating 모두 없음")
                if "offers" in node or "aggregateRating" in node or "review" not in node:
                    ld_fake.append(str(rel))
            if "review" in node:
                ld_review += 1
                _review_valid(node["review"], str(rel), ld_bad)
check("local JSON-LD structure valid", not ld_bad, ld_bad[:10])
_wines_data = json.loads((REPO / "wines" / "data.json").read_text(encoding="utf-8"))["wines"]
_books_data = json.loads((REPO / "books" / "books.json").read_text(encoding="utf-8"))["books"]
expect_reviews = sum(1 for w in _wines_data if w.get("myscore") is not None) + sum(1 for b in _books_data if b.get("sat") in ("추천", "좋음", "무난", "애매"))
check("local JSON-LD nested review count", ld_review == expect_reviews, (ld_review, expect_reviews))
check("Product 는 fake offers/aggregateRating 없이 review 중첩만", not ld_fake, ld_fake[:10])
print(f"  Product nodes {ld_product} · nested reviews {ld_review}")

# ---------------- 1) sitemap + 전체 URL HTTP 200 ----------------
print("== sitemap ==")
sm_url = BASE + "/sitemap.xml"
req = urllib.request.Request(sm_url, headers={"User-Agent": "jake82-seo-verify/1.0"})
try:
    with urllib.request.urlopen(req, timeout=30) as r:
        sm_status = r.status
        sm_body = r.read()
except Exception as e:  # noqa: BLE001
    sm_status, sm_body = f"ERR {e}", b""
check("sitemap.xml HTTP 200", sm_status == 200, sm_status)

locs, lastmods = [], set()
if sm_body:
    ns = {"s": "http://www.sitemaps.org/schemas/sitemap/0.9"}
    root = ET.fromstring(sm_body)
    for u in root.findall("s:url", ns):
        locs.append(u.find("s:loc", ns).text)
        lastmods.add(u.find("s:lastmod", ns).text)
check(f"sitemap URL count == {args.expect_count}", len(locs) == args.expect_count, len(locs))
check("sitemap URLs unique", len(set(locs)) == len(locs), len(set(locs)))
check(f"sitemap lastmod == {args.expect_lastmod}", lastmods == {args.expect_lastmod}, lastmods)
check("sitemap includes /", "https://www.jake82.com/" in locs)
check("sitemap includes /books/ + /wines/", "https://www.jake82.com/books/" in locs and "https://www.jake82.com/wines/" in locs)
n_books = sum(1 for u in locs if "/books/" in u and u.rstrip("/").split("/")[-1].count("-") == 1)
n_wines = sum(1 for u in locs if "/wines/" in u and u.rstrip("/").split("/")[-1].isdigit())
check("sitemap 97 book + 72 wine URLs", (n_books, n_wines) == (97, 72), (n_books, n_wines))

if not args.skip_http and locs:
    targets = [BASE + urlparse(u).path for u in locs]
    print(f"== HTTP GET {len(targets)} URLs on {BASE} ==")
    bad = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as ex:
        for url, st in zip(targets, ex.map(fetch_status, targets)):
            if st != 200:
                bad.append((url, st))
    check(f"all {len(targets)} sitemap URLs HTTP 200", not bad, bad[:10])

# ---------------- 2) Playwright 페이지 검사 ----------------
PROBE_JS = r"""
() => {
  const de = document.documentElement;
  const faces = Array.from(document.fonts).map(f => ({family: f.family, status: f.status}));
  const links = Array.from(document.querySelectorAll('link[rel="stylesheet"]')).map(l => l.href);
  const imgs = Array.from(document.images).filter(i => {
    const r = i.getBoundingClientRect();
    const visible = r.width > 0 && r.height > 0 && r.bottom >= 0 && r.top <= innerHeight && !i.closest('[hidden]');
    if (i.loading === 'lazy' && !visible) return false;   // 아직 화면 밖인 지연 로딩 이미지는 제외
    return !i.complete || i.naturalWidth === 0;
  }).map(i => i.currentSrc || i.src);
  const h1 = document.querySelector('h1');
  const bad = [];
  for (const el of document.querySelectorAll('main *, header.hero *')) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && (r.right > de.clientWidth + 1 || r.left < -1)) bad.push((el.className || el.tagName) + ':' + Math.round(r.left) + '..' + Math.round(r.right));
    if (bad.length > 8) break;
  }
  return {
    title: document.title,
    h1: h1 ? h1.textContent.trim() : null,
    scrollW: de.scrollWidth, clientW: de.clientWidth,
    bodyScrollW: document.body.scrollWidth,
    faces, links, badImgs: imgs, overflowEls: bad.slice(0, 8),
    check400: document.fonts.check('400 16px "SUIT Variable"'),
    check700: document.fonts.check('700 16px "SUIT Variable"'),
    cssLink: links.some(l => l.includes('SUIT-Variable.css')),
    googleFont: performance.getEntriesByType('resource').filter(e => /fonts\.(googleapis|gstatic)\.com/i.test(e.name)).map(e => e.name),
    ga: Array.from(document.querySelectorAll('script')).some(s => (s.src || '').includes('googletagmanager.com/gtag/js?id=G-W0SB0LXMVP')) || (document.body.innerHTML.includes('G-W0SB0LXMVP')),
    canonical: (document.querySelector('link[rel="canonical"]') || {}).href || null,
  };
}
"""

VIEWS = [("desktop", {"width": 1280, "height": 800}), ("mobile", {"width": 390, "height": 844})]
# 이름, 경로, 전체 페이지 스크린샷 여부
PAGES = [
    ("books-nudge", "/books/2026-096/", True),      # 대표 책(넛지)
    ("wines-craggy", "/wines/81/", True),           # 대표 와인(크래기 레인지)
    ("books-noreview", "/books/2023-000/", True),   # 한 줄 서평 없음 + 애매
    ("wines-nobottle", "/wines/10/", True),         # 보틀 이미지 없음(플레이스홀더)
    ("books-hub", "/books/", False),
    ("wines-hub", "/wines/", False),
]

with sync_playwright() as pw:
    browser = pw.chromium.launch()
    for vname, vp in VIEWS:
        for tag, path, full in PAGES:
            ctx = browser.new_context(viewport=vp, device_scale_factor=1)
            page = ctx.new_page()
            errs, reqfails, css_ok, woff_ok = [], [], [], []
            page.on("console", lambda m: errs.append(f"[{m.type}] {m.text}") if m.type in ("error", "warning") else None)
            page.on("pageerror", lambda e: errs.append(f"[pageerror] {e}"))
            page.on("requestfailed", lambda r: reqfails.append(f"FAILED {r.method} {r.url} :: {r.failure}"))
            page.on("response", lambda r: (reqfails.append(f"HTTP {r.status} {r.url}") if r.status >= 400 else None))
            page.on("response", lambda r: (css_ok.append(r.status) if SUIT_CSS in r.url else None))
            page.on("response", lambda r: (woff_ok.append(r.status) if "SUIT-Variable.woff2" in r.url else None))
            resp = page.goto(BASE + path, wait_until="networkidle", timeout=60000)
            page.evaluate("() => document.fonts.ready.then(() => true)")
            page.wait_for_timeout(450)
            st = page.evaluate(PROBE_JS)
            key = f"{vname}:{tag}"
            check(f"{key} HTTP 200", resp is not None and resp.status == 200, resp.status if resp else None)
            check(f"{key} console errors/warnings 0", len(errs) == 0, errs)
            check(f"{key} failed requests / HTTP>=400 0", len(reqfails) == 0, reqfails)
            check(f"{key} SUIT font loaded", st["cssLink"] and st["check400"] and st["check700"]
                  and any("SUIT" in f["family"] and f["status"] == "loaded" for f in st["faces"]),
                  {"css": css_ok[:2], "woff": woff_ok[:2], "faces": st["faces"][:4]})
            check(f"{key} no Google Fonts", len(st["googleFont"]) == 0, st["googleFont"])
            check(f"{key} GA4 tag present", bool(st["ga"]))
            check(f"{key} no horizontal overflow", st["scrollW"] <= st["clientW"] + 1,
                  (st["scrollW"], st["clientW"], st["overflowEls"]))
            check(f"{key} images loaded", len(st["badImgs"]) == 0, st["badImgs"][:5])
            if "hub" not in tag:
                check(f"{key} canonical", st["canonical"] == f"https://www.jake82.com{path}", st["canonical"])
                check(f"{key} title/h1 present", bool(st["title"]) and bool(st["h1"]), (st["title"], st["h1"]))
            out = os.path.join(SHOTS, f"{vname}-{tag}.png")
            page.screenshot(path=out, full_page=full)
            print("  shot:", out)
            ctx.close()

    # ---------------- 3) 허브 인터랙션 ----------------
    print("== interactions ==")
    ctx = browser.new_context(viewport={"width": 1280, "height": 800}, device_scale_factor=1)
    page = ctx.new_page()
    errs = []
    page.on("console", lambda m: errs.append(f"[{m.type}] {m.text}") if m.type in ("error", "warning") else None)
    page.on("pageerror", lambda e: errs.append(f"[pageerror] {e}"))

    # --- /books/ ---
    page.goto(BASE + "/books/", wait_until="networkidle", timeout=60000)
    page.wait_for_timeout(500)
    check("books hub map dots == 97", page.locator("#mapView .book").count() == 97, page.locator("#mapView .book").count())
    page.click("#tabList")
    page.wait_for_timeout(250)
    rows = page.locator("#listView .row")
    check("books list rows == 97", rows.count() == 97, rows.count())
    check("books list rows have .ropen href", page.locator("#listView .row .ropen").count() == 97,
          page.locator("#listView .row .ropen").count())
    first = page.locator("#listView .row").first
    first_id = first.get_attribute("data-id")
    check("books row .ropen href points to book page",
          page.locator("#listView .row .ropen").first.get_attribute("href") == f"/books/{first_id}/",
          page.locator("#listView .row .ropen").first.get_attribute("href"))
    # 행(요약 글) 클릭 → 모달
    first.locator(".rsum").click()
    page.wait_for_timeout(200)
    check("books list row click opens modal", page.locator("#modal").is_visible())
    mlink = page.locator("#modal .mact a.openlink")
    check("books modal has 개별 페이지로 열기 link", mlink.count() == 1 and mlink.get_attribute("href") == f"/books/{first_id}/",
          mlink.get_attribute("href") if mlink.count() else None)
    check("books modal copy button still there", page.locator("#modal .mact button.copy").count() == 1)
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    check("books modal closes with Esc", not page.locator("#modal").is_visible())
    # 목록의 .ropen 클릭 → 이동
    page.locator("#listView .row .ropen").first.click()
    page.wait_for_load_state("networkidle")
    page.wait_for_timeout(400)
    check("books .ropen navigates to individual page",
          urlparse(page.url).path == f"/books/{first_id}/" and page.locator("h1").count() == 1,
          page.url)
    check("books detail has similar links", page.locator(".sims a.sim").count() >= 1, page.locator(".sims a.sim").count())
    check("books detail has back link to /books/", page.locator("a.back[href='/books/']").count() == 1)
    # 딥링크 ?book=
    page.goto(BASE + "/books/?book=2026-096", wait_until="networkidle", timeout=60000)
    page.wait_for_timeout(500)
    check("books ?book= deep link opens modal", page.locator("#modal").is_visible()
          and "넛지" in (page.locator("#mtitle").text_content() or ""), page.locator("#mtitle").text_content() if page.locator("#mtitle").count() else None)

    # --- /wines/ ---
    page.goto(BASE + "/wines/", wait_until="networkidle", timeout=60000)
    page.wait_for_timeout(600)
    check("wines hub map dots == 72", page.locator("#svg .wine").count() == 72, page.locator("#svg .wine").count())
    page.click("#tabList")
    page.wait_for_timeout(300)
    trs = page.locator("#tblwrap tr[data-no]")
    check("wines table rows rendered", trs.count() >= 72, trs.count())
    check("wines table rows have .wopen", page.locator("#tblwrap tr[data-no] .wopen").count() == trs.count(),
          (page.locator("#tblwrap tr[data-no] .wopen").count(), trs.count()))
    # 행 클릭(리뷰 셀) → 모달 + popstate
    tr0 = page.locator("#tblwrap tr[data-no]").first
    no0 = tr0.get_attribute("data-no")
    tr0.locator(".c-review").click()
    page.wait_for_timeout(250)
    check("wines row click opens modal", page.locator("#modal").is_visible())
    wlink = page.locator("#modal .mfoot a.openlink")
    href0 = wlink.get_attribute("href") if wlink.count() else None
    check("wines modal has 개별 페이지로 열기 link", wlink.count() == 1 and href0 and href0.startswith("/wines/") and href0.endswith("/"), href0)
    page.go_back()
    page.wait_for_timeout(350)
    check("wines modal closes on browser back (popstate)", not page.locator("#modal").is_visible())
    check("wines stays on /wines/ after back", urlparse(page.url).path == "/wines/", page.url)
    # 카드 보기
    page.click("#viewCards")
    page.wait_for_timeout(250)
    cards = page.locator("#cards .wcard")
    check("wines cards rendered + .wopen each",
          cards.count() >= 72 and page.locator("#cards .wcard .wopen").count() == cards.count(),
          (cards.count(), page.locator("#cards .wcard .wopen").count()))
    page.locator("#cards .wcard .wopen").first.click()
    page.wait_for_load_state("networkidle")
    page.wait_for_timeout(400)
    check("wines .wopen navigates to individual page",
          urlparse(page.url).path.startswith("/wines/") and urlparse(page.url).path != "/wines/" and page.locator("h1").count() == 1,
          page.url)
    check("wines detail has similar links", page.locator(".sims a.sim").count() >= 1, page.locator(".sims a.sim").count())
    check("wines detail has back link to /wines/", page.locator("a.back[href='/wines/']").count() == 1)
    check("hub interactions console errors 0", len(errs) == 0, errs)
    ctx.close()
    browser.close()

print("\nFAILS:", FAILS if FAILS else "none")
print("RESULT:", "PASS" if not FAILS else "FAIL")
raise SystemExit(1 if FAILS else 0)
