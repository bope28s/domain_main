#!/usr/bin/env python3
"""wines/index.html 안의 검색엔진용 정적 목록을 data.json 에서 다시 만든다.

포도 품종 맵·가격·만족도 맵·목록은 브라우저에서 data.js 를 불러 그리므로, 크롤러가
처음 받는 HTML 에는 와인 정보가 없다. 이 스크립트는 화면에 보이지 않는(.sr-only)
시맨틱 목록을 index.html 에 넣어 크롤러가 와인명(한글·영문)·생산자·국가·세부 산지·
스타일·주요 품종·빈티지·시음시기·내 평점·비비노 평점·한 줄 시음평·와인 특징을
그대로 읽게 한다. books/tools/build_static_list.py 와 같은 방식이다.

    python3 wines/tools/build_static_list.py

index.html 의 <!-- static-list:start --> 와 <!-- static-list:end --> 사이만 바꾼다.
배포본(domain_main/wines/index.html)을 먼저 고치고, 작업본
(work/wine_archive/preview/index.html)이 있으면 그쪽도 같은 내용으로 고친다.
"""
import html
import json
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parents[1]          # work/domain_main/wines/
DATA = ROOT / "data.json"
PAGES = [ROOT / "index.html"]
PREVIEW_PAGE = ROOT.parents[1] / "wine_archive" / "preview" / "index.html"
if PREVIEW_PAGE.exists():
    PAGES.append(PREVIEW_PAGE)

START = "<!-- static-list:start -->"
END = "<!-- static-list:end -->"
STYLE_ORDER = ["레드", "화이트", "스파클링", "로제"]


def esc(s):
    return html.escape(str(s if s is not None else ""), quote=True)


def score(v):
    return f"{v:.1f}" if v is not None else "—"


def slug_of(w):
    """개별 페이지 URL 키 — build_preview_data.py 가 넣은 slug(원본 번호 orig 최솟값)."""
    if w.get("slug"):
        return str(w["slug"])
    if w.get("orig"):
        return str(min(w["orig"]))
    return str(w["no"])


def build_section(data):
    wines = data["wines"]
    meta = data.get("meta") or {}
    span = f"{meta.get('year_first', '2024')}–{meta.get('year_last', '2026')}"

    # 스타일 그룹: 레드 · 화이트 · 스파클링 · 로제 순, 그 안은 번호(no) 순
    groups = []
    for st in STYLE_ORDER:
        items = sorted([w for w in wines if w.get("main_style") == st], key=lambda w: w.get("no") or 0)
        if items:
            groups.append((st, items))
    others = sorted([w for w in wines if w.get("main_style") not in STYLE_ORDER], key=lambda w: w.get("no") or 0)
    if others:
        groups.append(("기타", others))

    out = [START]
    out.append('    <section class="sr-only" aria-label="시음한 와인 전체 목록">')
    out.append(f"      <h2>시음한 와인 전체 목록 ({span}, {len(wines)}종)</h2>")
    out.append(
        f"      <p>{span}년에 시음한 {len(wines)}종의 와인을 스타일별로 정리했습니다. "
        "와인마다 한글·영문 이름, 생산자, 국가, 세부 산지, 스타일, 주요 품종, 빈티지, 시음시기, "
        "내 평점, 비비노 평점, 한 줄 시음평, 와인 특징을 적었습니다.</p>"
    )

    for st, items in groups:
        out.append(f'      <section aria-label="{esc(st)} 와인">')
        out.append(f"        <h3>{esc(st)} ({len(items)}종)</h3>")
        out.append("        <ul>")
        for w in items:
            out.append("          <li>")
            out.append("            <article>")
            out.append(f"              <h4><a href=\"/wines/{esc(slug_of(w))}/\">{esc(w.get('ko'))}</a></h4>")
            if w.get("en"):
                out.append(f"              <p>영문명: {esc(w['en'])}</p>")
            out.append(
                f"              <p>생산자: {esc(w.get('producer'))} · 국가: {esc(w.get('country'))} · "
                f"세부 산지: {esc(w.get('region'))} · 스타일: {esc(w.get('style'))}</p>"
            )
            out.append(f"              <p>주요 품종: {esc(w.get('grapes'))} · 빈티지: {esc(w.get('vintage'))}</p>")
            months = w.get("dates_list") or ([w["recent"]] if w.get("recent") else [])
            when = ", ".join(str(m) for m in months)
            if w.get("times"):
                when += f" ({w['times']}회 시음 · 최근 {w.get('recent')})"
            out.append(f"              <p>시음시기: {esc(when)}</p>")
            if w.get("vivino") is not None:
                viv = f"{score(w['vivino'])} / 5.0"
            else:
                note = (w.get("vivino_data") or {}).get("note") or "비비노 평점 없음"
                viv = f"미확인 ({note})"
            out.append(f"              <p>내 평점: {score(w.get('myscore'))} / 5.0 · 비비노 평점: {esc(viv)}</p>")
            if w.get("review"):
                out.append(f"              <p>한 줄 시음평: {esc(w['review'])}</p>")
            if w.get("desc"):
                out.append(f"              <p>와인 특징: {esc(w['desc'])}</p>")
            out.append("            </article>")
            out.append("          </li>")
        out.append("        </ul>")
        out.append("      </section>")

    out.append("    </section>")
    out.append("    " + END)
    return "\n".join(out)


def apply(page, section):
    pattern = re.compile(re.escape(START) + r".*?" + re.escape(END), re.S)
    if pattern.search(page):
        return pattern.sub(lambda m: section, page, count=1)
    anchor = '    <footer class="foot">'
    if anchor not in page:
        raise SystemExit("footer anchor not found in wines/index.html")
    return page.replace(anchor, section + "\n\n" + anchor, 1)


def main():
    data = json.loads(DATA.read_text(encoding="utf-8"))
    section = build_section(data)
    for page_path in PAGES:
        page = page_path.read_text(encoding="utf-8")
        new = apply(page, section)
        page_path.write_text(new, encoding="utf-8")
        print(f"wrote static list ({len(data['wines'])} wines, {len(section)} chars) -> {page_path}")


if __name__ == "__main__":
    main()
