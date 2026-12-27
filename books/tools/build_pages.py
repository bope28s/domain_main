#!/usr/bin/env python3
"""책마다 고유 URL 을 가진 개별 정적 페이지(SSG)를 만든다 → books/<id>/index.html

books/books.json 하나에서 97권 전체를 다시 쓴다(증분 아님).

    cd books
    python3 tools/build_pages.py          # books/<id>/index.html 전체 생성
    python3 tools/build_pages.py --prune  # books.json 에 없는 옛 페이지 폴더 삭제

각 페이지에 들어가는 것
  - 고유 <title>·<meta description>·canonical·og/twitter 카드·GA4(G-W0SB0LXMVP)·SUIT Variable(jsDelivr)
  - JSON-LD(@graph): Book + Review(만족도 4단계를 ratingValue 5/4/3/2 로 옮긴 값) + BreadcrumbList
    · 만족도가 없는 책은 Review 를 뺀다
  - 핵심 요약·한 줄 서평(있는 책만)·서지 정보·비슷한 책 3권(내부 링크)·/books/ 복귀 링크
  - 표지 이미지 /books/covers/lg/<id>.webp, 공용 스타일 /books/page.css

책을 추가·수정한 뒤에는 build_static_list.py → build_pages.py → ../tools/build_sitemap.py 순으로
다시 돌리면 허브(index.html) 정적 목록·개별 페이지·sitemap.xml 이 한 번에 맞춰진다.
(한 번에: books/tools/build_site.sh)
"""
import argparse
import html
import json
import pathlib
import re
import shutil

ROOT = pathlib.Path(__file__).resolve().parents[1]          # work/domain_main/books
DATA = ROOT / "books.json"
SITE = "https://www.jake82.com"
PAGE_CSS_VERSION = "20261228"
CSS_HREF = f"/books/page.css?v={PAGE_CSS_VERSION}"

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

# 만족도 4단계 → Review.reviewRating(5점 만점). 화면에는 글자 등급만 보여 준다.
SAT_RATING = {"추천": 5, "좋음": 4, "무난": 3, "애매": 2}

PAGE_RE = re.compile(r"^\d{4}-\d{3}$")


def esc(s):
    return html.escape(str(s if s is not None else ""), quote=True)


def fmt_period(p):
    """'23.03' → '2023.03' (books/index.html 의 fmtPeriod 와 같은 규칙)."""
    s = str(p or "")
    m = re.match(r"^(\d{2})[.\-](\d{1,2})$", s)
    if m:
        return "20" + m.group(1) + "." + m.group(2).rjust(2, "0")
    return s


def ko(n):
    return f"{int(n):,}"


def json_ld(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")


def img_size(path, fallback=(300, 440)):
    try:
        from PIL import Image
        with Image.open(path) as im:
            return im.size
    except Exception:  # noqa: BLE001
        return fallback


def meta_description(b):
    title, author = b["title"], b.get("author") or ""
    summary = (b.get("summary") or "").strip()
    review = (b.get("review") or "").strip()
    head = f"『{title}』"
    if author:
        head += f" ({author})"
    desc = f"{head} 독서 기록. {summary}"
    if review:
        desc += f" 한 줄 서평: “{review}”"
    return desc


def page_title(b):
    title, author = b["title"], b.get("author") or ""
    review = (b.get("review") or "").strip()
    if review:
        return f"{title} 요약 및 한 줄 서평 - {author} · 북카페 | Play & Stay"
    return f"{title} 핵심 요약과 독서 기록 - {author} · 북카페 | Play & Stay"


def build_html(b, by_id, genres, data):
    bid = b["id"]
    title = b["title"]
    author = b.get("author") or ""
    sat = b.get("sat") or ""
    genre = genres.get(b.get("genre"), {})
    gname = genre.get("name") or ""
    gshort = genre.get("short") or gname
    period = fmt_period(b.get("period"))
    year = b.get("year")
    page = b.get("page")
    summary = (b.get("summary") or "").strip()
    review = (b.get("review") or "").strip()
    tags = [t for t in (b.get("tags") or []) if t]

    url = f"{SITE}/books/{bid}/"
    cover_lg = f"{SITE}/books/covers/lg/{bid}.webp"
    cover_sm = b.get("cover") or f"covers/{bid}.webp"
    cw, ch = img_size(ROOT / "covers" / "lg" / f"{bid}.webp")

    ptitle = page_title(b)
    pdesc = meta_description(b)
    img_alt = f"『{title}』 표지"

    # ---------- JSON-LD ----------
    authors = [a.strip() for a in re.split(r"\s*,\s*", author) if a.strip()]
    if len(authors) > 1:
        author_node = [{"@type": "Person", "name": a} for a in authors]
    else:
        author_node = {"@type": "Person", "name": author}
    book_node = {
        "@type": "Book",
        "@id": f"{url}#book",
        "name": title,
        "author": author_node,
        "image": cover_lg,
        "url": url,
        "inLanguage": "ko",
        "description": summary,
    }
    if gname:
        book_node["genre"] = gname
    if page:
        book_node["numberOfPages"] = int(page)
    if tags:
        book_node["keywords"] = ", ".join(tags)
    graph = [book_node]
    rating = SAT_RATING.get(sat)
    if rating is not None:
        rv = {
            "@type": "Review",
            "@id": f"{url}#review",
            "itemReviewed": {"@id": f"{url}#book"},
            "reviewRating": {
                "@type": "Rating",
                "ratingValue": rating,
                "bestRating": 5,
                "worstRating": 1,
            },
            "author": {"@type": "Person", "name": "JK"},
        }
        if review:
            rv["reviewBody"] = review
        graph.append(rv)
    graph.append({
        "@type": "BreadcrumbList",
        "itemListElement": [
            {"@type": "ListItem", "position": 1, "name": "Play & Stay", "item": f"{SITE}/"},
            {"@type": "ListItem", "position": 2, "name": "북카페", "item": f"{SITE}/books/"},
            {"@type": "ListItem", "position": 3, "name": title, "item": url},
        ],
    })
    ld = {"@context": "https://schema.org", "@graph": graph}

    # ---------- similar ----------
    sims = [by_id[s] for s in (b.get("similar") or []) if s in by_id and s != bid][:3]
    sim_html = ""
    if sims:
        items = []
        for s in sims:
            s_sat = esc(s.get("sat") or "")
            meta_bits = [esc(s.get("author") or "")]
            if s_sat:
                meta_bits.append(s_sat)
            items.append(
                f'            <a class="sim" href="/books/{esc(s["id"])}/">'
                f'<img src="/books/{esc(s.get("cover") or ("covers/" + s["id"] + ".webp"))}" width="40" height="58" loading="lazy" alt="">'
                f'<span class="simt"><b>{esc(s["title"])}</b><span>{" · ".join(x for x in meta_bits if x)}</span></span></a>'
            )
        sim_html = (
            '        <section class="sec" aria-labelledby="simh">\n'
            '          <h2 id="simh">비슷한 책</h2>\n'
            '          <div class="sims">\n' + "\n".join(items) + "\n          </div>\n"
            '        </section>\n'
        )

    # ---------- facts ----------
    facts = []
    if author:
        facts.append(("저자", esc(author)))
    if gname:
        facts.append(("장르", esc(gname)))
    if period:
        facts.append(("읽은 시기", esc(period)))
    if page:
        facts.append(("쪽수", f"{ko(page)}쪽"))
    if sat:
        facts.append(("만족도", esc(sat)))
    if year:
        facts.append(("기록", f"{esc(year)}년에 읽음"))
    facts_html = "\n".join(
        f'            <div class="fact"><dt>{k}</dt><dd>{v}</dd></div>' for k, v in facts
    )

    tags_html = ""
    if tags:
        tags_html = '            <div class="tags">' + "".join(
            f"<span>{esc(t)}</span>" for t in tags
        ) + "</div>\n"

    review_html = ""
    if review:
        review_html = (
            '        <section class="sec" aria-labelledby="revh">\n'
            '          <h2 id="revh">한 줄 서평</h2>\n'
            f'          <blockquote class="review">“{esc(review)}”</blockquote>\n'
            '        </section>\n'
        )

    badges = []
    if sat:
        badges.append(f'<span class="badge sat" data-s="{esc(sat)}">{esc(sat)}</span>')
    if b.get("genre"):
        badges.append(f'<span class="badge g" data-g="{esc(b["genre"])}">{esc(gname)}</span>')
    if period:
        badges.append(f'<span class="badge">{esc(period)} 읽음</span>')
    if page:
        badges.append(f'<span class="badge">{ko(page)}쪽</span>')

    years = data.get("years") or sorted({x.get("year") for x in data["books"] if x.get("year")})
    span = f"{min(years)}–{max(years)}" if years else ""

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
  <meta property="og:image" content="{cover_lg}" />
  <meta property="og:image:alt" content="{esc(img_alt)}" />
  <meta name="twitter:card" content="summary" />
  <meta name="twitter:title" content="{esc(ptitle)}" />
  <meta name="twitter:description" content="{esc(pdesc)}" />
  <meta name="twitter:image" content="{cover_lg}" />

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
      <a class="back" href="/books/"><span>←</span><span>북카페</span></a>
      <span class="crumb">/</span><span class="crumb">{esc(gshort)}</span>
    </nav>

    <main>
      <article class="detail">
        <header class="hero">
          <figure class="cover">
            <img src="/books/covers/lg/{esc(bid)}.webp" width="{cw}" height="{ch}" alt="{esc(img_alt)}" />
          </figure>
          <div class="head">
            <div class="badges">
              {" ".join(badges)}
            </div>
            <h1>{esc(title)}</h1>
            <p class="author">{esc(author)}</p>
{tags_html}          </div>
        </header>

        <section class="sec" aria-labelledby="sumh">
          <h2 id="sumh">핵심 요약</h2>
          <p class="summary">{esc(summary)}</p>
        </section>

{review_html}        <section class="sec" aria-labelledby="factsh">
          <h2 id="factsh">서지 정보</h2>
          <dl class="facts">
{facts_html}
          </dl>
        </section>

{sim_html}        <div class="actions">
          <a class="btn primary" href="/books/?book={esc(bid)}">표지 지도에서 보기 →</a>
          <a class="btn" href="/books/">북카페 전체 보기</a>
        </div>
      </article>
    </main>

    <footer class="foot">
      <div>© 2026 Jake · {esc(span)}</div>
      <div><a href="/books/">북카페</a> · <a href="/wines/">와인셀러</a> · <a href="/">jake82.com</a></div>
    </footer>
  </div>
</div>
</body>
</html>
"""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--prune", action="store_true", help="books.json 에 없는 옛 책 폴더 삭제")
    args = ap.parse_args()

    data = json.loads(DATA.read_text(encoding="utf-8"))
    books = data["books"]
    by_id = {b["id"]: b for b in books}
    genres = {g["id"]: g for g in data["genres"]}

    for b in books:
        bid = b["id"]
        if not re.match(r"^\d{4}-\d{3}$", bid):
            raise SystemExit(f"unexpected book id: {bid!r}")
        out_dir = ROOT / bid
        out_dir.mkdir(parents=True, exist_ok=True)
        page = build_html(b, by_id, genres, data)
        (out_dir / "index.html").write_text(page, encoding="utf-8")

    removed = []
    if args.prune:
        for d in ROOT.iterdir():
            if d.is_dir() and PAGE_RE.match(d.name) and d.name not in by_id:
                shutil.rmtree(d)
                removed.append(d.name)

    print(f"wrote {len(books)} book pages -> {ROOT}/<id>/index.html"
          + (f" · removed {len(removed)}: {', '.join(removed)}" if removed else ""))


if __name__ == "__main__":
    main()
