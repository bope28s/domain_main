#!/usr/bin/env python3
"""와인마다 고유 URL 을 가진 개별 정적 페이지(SSG)를 만든다 → wines/<slug>/index.html

slug 는 data.json 의 각 와인 `slug`(= 원본 번호 orig 의 최솟값, 예: 크래기 레인지 → 81).
화면 번호 `no` 는 새 와인 추가 때 다시 매겨지므로 URL 에 쓰지 않는다.

    cd wines
    python3 tools/build_pages.py          # wines/<slug>/index.html 전체 생성
    python3 tools/build_pages.py --prune  # data.json 에 없는 옛 페이지 폴더 삭제

각 페이지에 들어가는 것
  - 고유 <title>·<meta description>·canonical·og/twitter 카드·GA4(G-W0SB0LXMVP)·SUIT Variable(jsDelivr)
  - JSON-LD(@graph): Product(내 평점이 있으면 Product.review 로 Review 를 직접 중첩,
    없으면 @type 을 WebPage 로) + BreadcrumbList
    · 실제 판매 상품이 아니므로 offers·aggregateRating 같은 가짜 값은 넣지 않는다
  - 한 줄 시음평·와인 특징·사실 정보·시음시기·비슷한 와인 3종(내부 링크)·/wines/ 복귀 링크
  - 보틀 이미지(없으면 스타일 플레이스홀더 SVG), 공용 스타일 /wines/page.css
  - 광고·제휴 링크 없음. Vivino 링크는 참고 정보 링크(일반 링크)뿐이다.

와인을 추가·수정한 뒤에는 work/wine_archive/sync_site.sh 가 build_static_list.py → build_pages.py →
work/domain_main/tools/build_sitemap.py 를 차례로 실행해 허브·개별 페이지·sitemap.xml 을 맞춘다.
"""
import argparse
import html
import json
import pathlib
import re
import shutil

ROOT = pathlib.Path(__file__).resolve().parents[1]          # work/domain_main/wines
DATA = ROOT / "data.json"
SITE = "https://www.jake82.com"
PAGE_CSS_VERSION = "20261228"
CSS_HREF = f"/wines/page.css?v={PAGE_CSS_VERSION}"

FAVICON = (
    '<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,'
    '%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2064%2064%22'
    '%3E%3Crect%20width%3D%2264%22%20height%3D%2264%22%20rx%3D%2213%22%20fill%3D%22%2315151a%22%2F%3E'
    '%3Ctext%20x%3D%2232%22%20y%3D%2233%22%20text-anchor%3D%22middle%22%20dominant-baseline%3D%22central%22'
    '%20fill%3D%22%23f5f3ff%22%20font-family%3D%22system-ui%2Csans-serif%22%20font-size%3D%2220%22'
    '%20font-weight%3D%22700%22%3EP%26amp%3BS%3C%2Ftext%3E%3C%2Fsvg%3E" />'
)

SUIT_FONT = (
    '<link rel="preconnect" href="https://cdn.jsdelivr.net" crossorigin>\n'
    '  <link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/sun-typeface/SUIT@2.0.5/fonts/variable/woff2/SUIT-Variable.css">'
)

GTAG = """<script async src="https://www.googletagmanager.com/gtag/js?id=G-W0SB0LXMVP"></script>
  <script>
    window.dataLayer = window.dataLayer || [];
    function gtag(){dataLayer.push(arguments);}
    gtag('js', new Date());
    gtag('config', 'G-W0SB0LXMVP');
  </script>"""

STYLE_CLASS = {"레드": "st-red", "화이트": "st-white", "스파클링": "st-spark", "로제": "st-rose"}
PH_COLOR = {"레드": "#cf4767", "화이트": "#b0762a", "스파클링": "#159a8f", "로제": "#d84a76"}
MINI_COLOR = {"레드": "#cf4767", "화이트": "#b0762a", "스파클링": "#159a8f", "로제": "#d84a76"}

SLUG_RE = re.compile(r"^\d+$")


def esc(s):
    return html.escape(str(s if s is not None else ""), quote=True)


def fmt(n):
    """app.js 의 fmt 와 같게: 3.3 → "3.3", 15.0 → "15"."""
    if n is None:
        return ""
    return ("%.2f" % (round(n * 100) / 100)).rstrip("0").rstrip(".")


def score(v):
    return f"{v:.1f}" if v is not None else "—"


def json_ld(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")


def slug_of(w):
    if w.get("slug"):
        return str(w["slug"])
    if w.get("orig"):
        return str(min(w["orig"]))
    return str(w["no"])


def placeholder_svg(w, cls=""):
    c = PH_COLOR.get(w.get("main_style"), "#8b95ff")
    return (
        f'<svg viewBox="0 0 80 240" aria-hidden="true" class="{cls}">'
        '<defs><linearGradient id="phg" x1="0" y1="0" x2="1" y2="1">'
        f'<stop offset="0" stop-color="{c}" stop-opacity=".92"/><stop offset="1" stop-color="{c}" stop-opacity=".45"/>'
        '</linearGradient></defs>'
        '<path d="M33 10h14v50c0 8 5 12 11 19 5 6 8 13 8 22v112c0 9-6 15-15 15H29c-9 0-15-6-15-15V101c0-9 3-16 8-22 6-7 11-11 11-19V10z" fill="url(#phg)"/>'
        '<rect x="27" y="128" width="26" height="54" rx="4" fill="rgba(255,255,255,.9)"/>'
        f'<text x="40" y="150" text-anchor="middle" font-size="8.5" font-weight="700" fill="#222">{esc(w.get("main_style"))}</text>'
        f'<text x="40" y="164" text-anchor="middle" font-size="7" fill="#555">{esc(w.get("vintage"))}</text>'
        '<rect x="31" y="6" width="18" height="8" rx="2" fill="#666"/>'
        '</svg>'
    )


def mini_placeholder(w):
    c = MINI_COLOR.get(w.get("main_style"), "#8b95ff")
    return (
        '<svg viewBox="0 0 24 44" width="16" height="38" aria-hidden="true">'
        f'<path d="M10 2h4v9c0 2 1.6 3 3 4.6 1.2 1.4 2 3 2 5V39c0 2-1.4 3-3.4 3H8.4C6.4 42 5 41 5 39V20.6c0-2 .8-3.6 2-5C8.4 14 10 13 10 11V2z" fill="{c}" opacity=".85"/>'
        '<rect x="8" y="24" width="8" height="10" rx="1.5" fill="#fff" opacity=".85"/></svg>'
    )


def page_title(w):
    return f"{w['ko']} 시음평 및 평점 · 와인셀러 | Play & Stay"


def meta_description(w):
    bits = []
    prod = w.get("producer") or ""
    place = " ".join(x for x in [w.get("country") or "", w.get("region") or ""] if x)
    style = w.get("style") or ""
    grapes = w.get("grapes") or ""
    head = f"{w['ko']}"
    if prod:
        head += f" ({prod})"
    bits.append(head + ".")
    tail = " · ".join(x for x in [place, style, grapes] if x)
    if tail:
        bits.append(tail + ".")
    sc = []
    if w.get("myscore") is not None:
        sc.append(f"내 평점 {score(w['myscore'])}/5.0")
    if w.get("vivino") is not None:
        sc.append(f"비비노 {score(w['vivino'])}")
    if sc:
        bits.append(" ".join(sc) + ".")
    if (w.get("review") or "").strip():
        bits.append(f"“{w['review'].strip()}”")
    return " ".join(bits)


def build_html(w, by_no, meta):
    slug = slug_of(w)
    no = w["no"]
    ko_name = w["ko"]
    en = w.get("en") or ""
    producer = w.get("producer") or ""
    country = w.get("country") or ""
    region = w.get("region") or ""
    style = w.get("style") or ""
    main_style = w.get("main_style") or style
    grapes = w.get("grapes") or ""
    vintage = w.get("vintage") or ""
    review = (w.get("review") or "").strip()
    desc = (w.get("desc") or "").strip()
    myscore = w.get("myscore")
    vivino = w.get("vivino")
    vd = w.get("vivino_data") or {}
    times = w.get("times") or 1
    recent = w.get("recent") or ""
    paid = w.get("paid")
    price = w.get("price")
    tb = w.get("tb")
    fruit = w.get("fruit")
    bottle_file = w.get("bottle_file")
    bottle_src = w.get("bottle_src") or ""
    basis = w.get("basis") or ""
    style_cls = STYLE_CLASS.get(main_style, "")

    url = f"{SITE}/wines/{slug}/"
    ptitle = page_title(w)
    pdesc = meta_description(w)
    bottle_url = f"/wines/{bottle_file}" if bottle_file else ""
    bottle_abs = f"{SITE}/wines/{bottle_file}" if bottle_file else ""
    img_alt = f"{ko_name} 보틀 이미지"

    # ---------- JSON-LD ----------
    # 실제 판매 상품이 아니라 offers/aggregateRating 은 넣지 않는다.
    # 내 평점이 있으면 Review 를 Product 안에 직접 중첩하고, 없으면 WebPage 로 둔다.
    product = {
        "@type": "Product" if myscore is not None else "WebPage",
        "@id": f"{url}#product",
        "name": ko_name,
        "url": url,
        "description": desc,
        "category": f"{main_style} 와인",
    }
    if en:
        product["alternateName"] = en
    if producer:
        product["brand"] = {"@type": "Brand", "name": producer}
    if bottle_abs:
        product["image"] = bottle_abs
    if country:
        product["countryOfOrigin"] = {"@type": "Country", "name": country}
    if grapes:
        product["keywords"] = grapes
    if myscore is not None:
        rv = {
            "@type": "Review",
            "@id": f"{url}#review",
            "reviewRating": {
                "@type": "Rating",
                "ratingValue": round(float(myscore), 1),
                "bestRating": 5,
                "worstRating": 1,
            },
            "author": {"@type": "Person", "name": "JK"},
        }
        if review:
            rv["reviewBody"] = review
        if re.match(r"^\d{4}-\d{2}-\d{2}$", str(w.get("recent_full") or "")):
            rv["datePublished"] = w["recent_full"]
        product["review"] = rv
    graph = [product]
    graph.append({
        "@type": "BreadcrumbList",
        "itemListElement": [
            {"@type": "ListItem", "position": 1, "name": "Play & Stay", "item": f"{SITE}/"},
            {"@type": "ListItem", "position": 2, "name": "와인셀러", "item": f"{SITE}/wines/"},
            {"@type": "ListItem", "position": 3, "name": ko_name, "item": url},
        ],
    })
    ld = {"@context": "https://schema.org", "@graph": graph}

    # ---------- media ----------
    if bottle_file:
        media = f'<img src="{esc(bottle_url)}" alt="{esc(img_alt)}" />'
        cap = f'<figcaption class="mcap">{esc(bottle_src or "Vivino 공개 페이지")}</figcaption>'
        media_cls = "media"
    else:
        media = placeholder_svg(w)
        cap = '<figcaption class="mcap">보틀 이미지 미확보 · 스타일 플레이스홀더</figcaption>'
        media_cls = "media ph"

    # ---------- badges ----------
    badges = []
    if main_style or style:
        badges.append(f'<span class="badge {style_cls}"><i class="bdot"></i>{esc(style or main_style)}</span>')
    if country:
        badges.append(f'<span class="badge">{esc(country)}</span>')
    if vintage:
        badges.append(f'<span class="badge">{esc(vintage)}</span>')
    if times and int(times) >= 2:
        badges.append(f'<span class="badge">{int(times)}회 시음</span>')
    if w.get("price_is_ref"):
        badges.append('<span class="badge">참고가 기준</span>')

    # ---------- scores ----------
    def bar(v):
        pct = max(0, min(100, ((v - 1) / 4) * 100)) if v is not None else 0
        return f'<i class="sbar"><u style="width:{pct:.0f}%"></u></i>'

    if vivino is None:
        viv_note = vd.get("note") or "비비노 평점 없음"
    else:
        viv_note = vd.get("note") or ""

    diff = None if (vivino is None or myscore is None) else round(float(myscore) - float(vivino), 1)
    if diff is None:
        cmp_txt = "비비노 평점은 확인되지 않았습니다"
    elif abs(diff) < 0.05:
        cmp_txt = "비비노와 <b>같은 점수</b>"
    elif diff > 0:
        cmp_txt = f"비비노보다 <b>+{diff:.1f}</b> 높게"
    else:
        cmp_txt = f"비비노보다 <b>{diff:.1f}</b> 낮게"

    # ---------- facts ----------
    if paid is None:
        paid_txt = f'미입력 <small>· 참고가 {fmt(price)}만원</small>'
    else:
        paid_txt = f'<b>{fmt(paid)}만원</b> <small>· 참고가 {fmt(price)}만원</small>'
    if "," in str(vintage):
        vintage_txt = f'{esc(vintage)} <small>· 빈티지 병합</small>'
    else:
        vintage_txt = esc(vintage)
    place = " · ".join(x for x in [country, region] if x)
    facts = [
        ("구매가", paid_txt),
        ("빈티지", vintage_txt),
        ("시음 기록", f'<b>{int(times)}회</b> <small>· 최근 {esc(recent)}</small>'),
        ("스타일", esc(style)),
        ("주요 품종", esc(grapes)),
        ("탄닌·바디 / 과실 풍미", f"{esc(tb)} / 5 · {esc(fruit)} / 5"),
    ]
    if producer:
        facts.append(("생산자", esc(producer)))
    if place:
        facts.append(("국가 · 산지", esc(place)))
    facts_html = "\n".join(
        f'            <div class="fact"><dt>{k}</dt><dd>{v}</dd></div>' for k, v in facts
    )

    # ---------- dates ----------
    month_count = {}
    for d in (w.get("dates_full") or []):
        m = str(d)[:7]
        month_count[m] = month_count.get(m, 0) + 1
    month_list = list(w.get("dates_list") or []) or sorted(month_count.keys())
    if not month_list and recent:
        month_list = [recent]
    dchips = []
    for i, m in enumerate(month_list):
        cls = "dchip first" if i == len(month_list) - 1 else "dchip"
        many = f'<em>×{month_count[m]}</em>' if month_count.get(m, 0) > 1 else ""
        dchips.append(f'<span class="{cls}">{esc(m)}{many}</span>')
    dates_html = "".join(dchips)

    # ---------- similar ----------
    sims = [by_no[n] for n in (w.get("similar") or []) if n in by_no and n != no][:3]
    sim_items = []
    for s in sims:
        s_slug = slug_of(s)
        if s.get("bottle_file"):
            thumb = f'<img src="/wines/{esc(s["bottle_file"])}" alt="" loading="lazy">'
        else:
            thumb = mini_placeholder(s)
        sim_items.append(
            f'            <a class="sim" href="/wines/{esc(s_slug)}/">'
            f'<span class="simimg">{thumb}</span>'
            f'<span class="simt"><b>{esc(s.get("short") or s.get("ko"))}</b>'
            f'<span>내 {score(s.get("myscore"))} · 비비노 {score(s.get("vivino"))} · {fmt(s.get("price_used"))}만원</span></span></a>'
        )
    sim_html = ""
    if sim_items:
        sim_html = (
            '        <section class="sec" aria-labelledby="simh">\n'
            '          <h2 id="simh">비슷한 와인</h2>\n'
            '          <div class="sims">\n' + "\n".join(sim_items) + "\n          </div>\n"
            '        </section>\n'
        )

    viv_link = ""
    if vd.get("url"):
        viv_link = (
            f'          <a class="btn" href="{esc(vd["url"])}" target="_blank" rel="noopener">Vivino에서 보기 ↗</a>\n'
        )

    note_html = ""
    if basis:
        note_html = f'        <p class="note">참고 가격 기준: {esc(basis)}</p>\n'

    years_span = f"{meta.get('year_first', '2024')}–{meta.get('year_last', '2026')}"

    return f"""<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  {FAVICON}
  <title>{esc(ptitle)}</title>
  <meta name="description" content="{esc(pdesc)}" />
  <link rel="canonical" href="{url}" />

  <!-- 검색·공유 메타 -->
  <meta property="og:type" content="article" />
  <meta property="og:title" content="{esc(ptitle)}" />
  <meta property="og:description" content="{esc(pdesc)}" />
  <meta property="og:url" content="{url}" />
  <meta property="og:site_name" content="Play &amp; Stay" />
  <meta property="og:locale" content="ko_KR" />
{f'  <meta property="og:image" content="{esc(bottle_abs)}" />' + chr(10) + f'  <meta property="og:image:alt" content="{esc(img_alt)}" />' + chr(10) if bottle_abs else ''}  <meta name="twitter:card" content="summary" />
  <meta name="twitter:title" content="{esc(ptitle)}" />
  <meta name="twitter:description" content="{esc(pdesc)}" />
{f'  <meta name="twitter:image" content="{esc(bottle_abs)}" />' + chr(10) if bottle_abs else ''}
  <!-- Google tag (gtag.js) -->
  {GTAG}

  <!-- SUIT 웹폰트: 공식 sun-typeface/SUIT v2.0.5 가변폰트 · jsDelivr CDN -->
  {SUIT_FONT}
  <link rel="stylesheet" href="{CSS_HREF}" />

  <script type="application/ld+json">{json_ld(ld)}</script>
</head>
<body>
<div class="page">
  <div class="wrap">
    <nav class="crumbs" aria-label="위치">
      <a class="back" href="/wines/"><span>←</span><span>와인셀러</span></a>
      <span class="crumb">/</span><span class="crumb">{esc(main_style)}</span>
    </nav>

    <main>
      <article class="detail">
        <header class="hero">
          <figure class="{media_cls}">
            <div class="frame">{media}</div>
            {cap}
          </figure>
          <div class="head">
            <div class="badges">
              {" ".join(badges)}
            </div>
            <h1>{esc(ko_name)}</h1>
            <p class="en">{esc(en)}</p>
            <p class="sub">{esc(" · ".join(x for x in [producer, country, region] if x))}</p>

            <div class="scores">
              <div class="sc mine">
                <div class="sk"><span>내 평점</span><span>5점 만점</span></div>
                <div class="sv"><b>{score(myscore)}</b><small>/ 5.0</small></div>
                {bar(myscore)}
                <div class="snote">{'한 줄 시음평 남김' if review else '시음평 없음'}</div>
              </div>
              <div class="sc viv">
                <div class="sk"><span>비비노 평점</span><span>Vivino</span></div>
                <div class="sv"><b>{score(vivino)}</b><small>/ 5.0</small></div>
                {bar(vivino)}
                <div class="snote">{esc(viv_note)}</div>
              </div>
            </div>
            <div class="compare">{cmp_txt}</div>
          </div>
        </header>

        <section class="sec" aria-labelledby="revh">
          <h2 id="revh">내 한 줄 시음평</h2>
          <blockquote class="review">“{esc(review)}”</blockquote>
        </section>

        <section class="sec" aria-labelledby="desch">
          <h2 id="desch">와인 특징</h2>
          <p class="desc">{esc(desc)}</p>
        </section>

        <section class="sec" aria-labelledby="factsh">
          <h2 id="factsh">시음 정보</h2>
          <dl class="facts">
{facts_html}
          </dl>
        </section>

        <section class="sec" aria-labelledby="dateh">
          <h2 id="dateh">시음시기 · {int(times)}회</h2>
          <div class="dates">{dates_html}</div>
        </section>

{sim_html}{note_html}
        <div class="actions">
          <a class="btn primary" href="/wines/">와인셀러 전체 지도 보기 →</a>
{viv_link}        </div>
      </article>
    </main>

    <footer class="foot">
      <div>© 2026 Jake · {esc(years_span)}</div>
      <div><a href="/wines/">와인셀러</a> · <a href="/books/">북카페</a> · <a href="/">jake82.com</a></div>
    </footer>
  </div>
</div>
</body>
</html>
"""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--prune", action="store_true", help="data.json 에 없는 옛 와인 폴더 삭제")
    args = ap.parse_args()

    data = json.loads(DATA.read_text(encoding="utf-8"))
    wines = data["wines"]
    meta = data.get("meta") or {}
    by_no = {w["no"]: w for w in wines}

    seen = set()
    for w in wines:
        slug = slug_of(w)
        if not SLUG_RE.match(slug):
            raise SystemExit(f"unexpected wine slug: {slug!r} (no {w['no']})")
        if slug in seen:
            raise SystemExit(f"duplicate wine slug: {slug}")
        seen.add(slug)
        out_dir = ROOT / slug
        out_dir.mkdir(parents=True, exist_ok=True)
        (out_dir / "index.html").write_text(build_html(w, by_no, meta), encoding="utf-8")

    removed = []
    if args.prune:
        for d in ROOT.iterdir():
            if d.is_dir() and SLUG_RE.match(d.name) and d.name not in seen:
                shutil.rmtree(d)
                removed.append(d.name)

    print(f"wrote {len(wines)} wine pages -> {ROOT}/<slug>/index.html"
          + (f" · removed {len(removed)}: {', '.join(removed)}" if removed else ""))


if __name__ == "__main__":
    main()
