#!/usr/bin/env python3
"""books/index.html 안의 검색엔진용 정적 목록을 books.json 에서 다시 만든다.

표지 지도·필터·팝업은 브라우저에서 books.json 을 불러 그리므로, 크롤러가 처음 받는
HTML 에는 책 정보가 없다. 이 스크립트는 화면에 보이지 않는(sr-only) 시맨틱 목록을
index.html 에 넣어 크롤러가 제목·저자·요약·서평을 그대로 읽게 한다.

    python3 books/tools/build_static_list.py

index.html 의 <!-- static-list:start --> 와 <!-- static-list:end --> 사이만 바꾼다.
"""
import json
import html
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parents[1]          # books/
DATA = ROOT / "books.json"
PAGE = ROOT / "index.html"
START = "<!-- static-list:start -->"
END = "<!-- static-list:end -->"


def esc(s):
    return html.escape(str(s if s is not None else ""), quote=True)


def build_section(data):
    books = data["books"]
    genres = data["genres"]
    years = data.get("years") or sorted({b["year"] for b in books})
    span = f"{min(years)}–{max(years)}"

    out = [START]
    out.append('    <section class="sr-only" aria-label="읽은 책 전체 목록">')
    out.append(f"      <h2>읽은 책 전체 목록 ({span}, {len(books)}권)</h2>")
    out.append(
        f"      <p>{span}에 읽은 {len(books)}권의 책을 장르별로 정리했습니다. "
        "책마다 제목·저자·읽은 해·만족도와 핵심 요약, 남겨 둔 한 줄 서평을 적었습니다.</p>"
    )

    for g in genres:
        items = [b for b in books if b.get("genre") == g["id"]]
        items.sort(key=lambda b: (b.get("year") or 0, b.get("period") or ""))
        out.append(f'      <section aria-label="{esc(g["name"])}">')
        out.append(f'        <h3>{esc(g["name"])} ({len(items)}권)</h3>')
        out.append("        <ul>")
        for b in items:
            out.append("          <li>")
            out.append("            <article>")
            out.append(f'              <h4><a href="/books/{esc(b["id"])}/">{esc(b["title"])}</a></h4>')
            meta = f'{esc(b["author"])} · {esc(b["year"])}년'
            if b.get("sat"):
                meta += f' · 만족도 {esc(b["sat"])}'
            out.append(f"              <p>{meta}</p>")
            if b.get("summary"):
                out.append(f'              <p>{esc(b["summary"])}</p>')
            if b.get("review"):
                out.append(f'              <p>한 줄 서평: {esc(b["review"])}</p>')
            out.append("            </article>")
            out.append("          </li>")
        out.append("        </ul>")
        out.append("      </section>")

    out.append("    </section>")
    out.append("    " + END)
    return "\n".join(out)


def main():
    data = json.loads(DATA.read_text(encoding="utf-8"))
    page = PAGE.read_text(encoding="utf-8")
    section = build_section(data)

    pattern = re.compile(re.escape(START) + r".*?" + re.escape(END), re.S)
    if pattern.search(page):
        page = pattern.sub(lambda m: section, page, count=1)
    else:
        anchor = '    <footer class="foot">'
        if anchor not in page:
            raise SystemExit("footer anchor not found in books/index.html")
        page = page.replace(anchor, section + "\n\n" + anchor, 1)

    PAGE.write_text(page, encoding="utf-8")
    print(f"wrote {len(section)} chars for {len(data['books'])} books")


if __name__ == "__main__":
    main()
