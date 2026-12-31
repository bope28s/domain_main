# 읽은 책 기록 — 데이터 구조와 갱신 방법

`jake82.com/books/` 페이지의 데이터는 `books.json` 한 파일에서 나옵니다. 표지 이미지는 `covers/`(지도·목록용 140px)와 `covers/lg/`(상세 모달용 300px)에 있습니다.

## books.json

```jsonc
{
  "updated": "2026-12-08",
  "total": 95,
  "years": [2023, 2024, 2025, 2026],
  "genres":   [{ "id": "biz", "name": "경영·경제·투자", "short": "경영·경제", "color": "#6c7bff" }, ...],
  "clusters": [{ "id": "biz", "cx": -743, "cy": -229, "rx": 461, "ry": 399, "lx": -1180, "ly": -620, "count": 28 }, ...],
  "edges":    [["2025-053", "2025-060", 0.31], ...],   // 유사도 연결선 (id, id, score)
  "books": [
    {
      "id": "2026-077",
      "year": 2026,
      "title": "안녕이라 그랬어",
      "author": "김애란",
      "period": "26.04",          // 읽은 시기 (엑셀 표기 그대로)
      "sat": "추천",             // 추천 / 좋음 / 무난 / 애매 (높은 순)
      "review": "계급, 불안, 여운...",  // 한 줄 서평 (없으면 "")
      "summary": "계급과 불안을 벼려낸 문장으로 ...",  // 핵심 요약 1~2문장
      "genre": "fic",             // biz | tech | fic | hum | life
      "tags": ["한국소설", "계급", "단편", "문장"],
      "cover": "covers/2026-077.webp",
      "page": 280,                 // 쪽수 (읽은 당시 판본 기준, pagecounts.json 에서 병합)
      "x": -204.5, "y": 231.8,    // 지도 좌표(월드 단위)
      "similar": ["2026-079", "2026-081", "2026-094"]
    }
  ]
}
```

- `genre`는 지도의 5개 지형(경영·경제·투자 / AI·기술·미래 / 소설·문학 / 심리·인문·사회 / 자기계발·에세이·라이프) 중 하나입니다.
- `tags`는 비슷한 책 계산에 쓰입니다(태그 겹침 + 같은 저자 + 같은 장르).
- `similar`는 상세 화면의 "비슷한 책" 3권입니다.

## 엑셀(.xlsx)을 새로 받았을 때

엑셀 형식: 시트 이름 = 연도(`2023`…), 머리글 `구분·제목·저자·시기·만족도·한 줄 서평`, 2행부터 데이터.

```bash
cd books/tools
python3 parse_excel.py "../../../attachments/<날짜>/읽은 책 목록_*.xlsx"   # → raw.json
# 새 책의 표지 찾기 (알라딘 검색) → matched.json 생성/갱신
python3 - <<'PY'
import aladin, json
...  # aladin.search() / aladin.pick() 참고
PY
python3 fetch_covers.py        # 표지 내려받아 covers/ 에 WebP로 저장
python3 build_data.py          # → ../books.json (요약·태그는 authored.py 에서 관리)
```

`authored.py`에 책마다 `핵심 요약 / 장르 / 태그`를 적어 두었습니다. 새 책은 여기에 한 줄 추가하면 됩니다(형식: `add("2026|제목", "fic", ["태그", ...], "요약")`).

## 요약 점검 (책 소개 대조)

`authored.py`의 핵심 요약이 실제 책 내용과 맞는지 확인할 때 쓰는 스크립트입니다.

```bash
cd books
python3 tools/collect_isbn.py     # 알라딘 상품 페이지에서 ISBN을 모아 tools/cache/isbn.json
python3 tools/fetch_kyobo.py      # ISBN으로 교보문고 상품 페이지의 한줄소개·책소개를 받아 tools/cache/kyobo/<id>.txt
```

교보문고는 CloudFront가 `requests`의 TLS 지문을 막아 0바이트를 주므로 `fetch_kyobo.py`는 `curl`로 받습니다. 교보문고에 없는 ISBN은 알라딘 상품 페이지·출판사 소개·서점 검색으로 대조합니다. `tools/cache/`의 수집물은 커밋하지 않습니다.

## 만족도 4단계 이름

만족도 등급은 `추천 · 좋음 · 무난 · 애매`(높은 순) 4단계입니다. 2026-12-09 전에는 `적극추천 · 추천 · 보통 · 별로`였고, `tools/sat_scale.py`의 `SAT_MAP`이 옛 이름을 새 이름으로 바꿉니다.

| 엑셀에 적힌 이름 | books.json의 이름 |
| --- | --- |
| 적극추천 | 추천 |
| 추천 | 좋음 |
| 보통 | 무난 |
| 별로 | 애매 |

변환은 dict 한 번 조회(단일 패스)라 `적극추천 → 추천 → 좋음`처럼 두 번 바뀌지 않습니다. 단, 옛 `추천`과 새 `추천`은 글자가 같아서 **두 번 적용하면 옛 2단계가 `좋음`으로 넘어가므로, `fix_sat()`은 파이프라인에서 딱 한 번만 불러야 합니다.** 그래서 `parse_excel.py`는 엑셀 표기를 그대로 `raw.json`에 넣고, `build_data.py`가 `raw.json → books.json`을 만들 때 `fix_sat()`을 한 번 적용합니다. 이렇게 하면 옛 형식 엑셀을 다시 보내거나, 옛 이름이 든 `raw.json`으로 다시 빌드하거나, 새 이름 엑셀을 보내도 결과는 항상 `추천/좋음/무난/애매`입니다(이미 새 이름인 값은 그대로 통과). 등급을 더하거나 이름을 또 바꿀 때는 `sat_scale.py`의 `SAT_MAP`·`SAT_LEVELS`와 `books/index.html`의 `SATS`·CSS(`[data-s="..."]`)를 함께 고칩니다.

엑셀에 적힌 제목의 오타는 `title_fix.py`의 `TITLE_FIXES`에, 저자 표기는 `AUTHOR_FIXES`에 넣어 두면 `parse_excel.py`(파싱)와 `build_data.py`(books.json 생성) 양쪽에서 교정됩니다. 교정된 제목이 `authored.py`의 키가 되므로, 오타를 고칠 때는 `TITLE_FIXES`와 `authored.py` 키를 함께 맞춰 주세요.

`build_data.py`는 요약·태그와 저자로 유사도를 계산하고, 클러스터별로 겹치지 않게 배치한 뒤 `books.json`을 씁니다. 좌표 계산은 결정적(seed 고정)이라 같은 입력이면 같은 배치가 나옵니다.

## 책별 쪽수 (pagecounts.json)

`../pagecounts.json` 은 95권 각각의 쪽수(`page`)와 알라딘 매칭 정보(`matched_title`, `matched_author`), 사유·특이사항(`note`)을 담습니다. 표지와 같은 판본의 알라딘 상품 페이지에서 뽑았습니다(상품 페이지 `conts_info_list1` 의 `N쪽`, 전자책·오디오북 상품이면 `종이책 페이지수`).

**쪽수와 표지는 '읽은 당시 판본' 기준입니다.** 읽은 시기보다 나중에 나온 개정판·신판으로 표지가 잡힌 책은 `build_pagecounts.py` 의 `EDITIONS` 에 읽은 시기 판본의 `itemId` 를 적어 두고, 그 판본의 쪽수를 `page` 로 쓰고 표지도 그 판본으로 내려받습니다. 현재 해당하는 책은 `아몬드`(2017-03, 236쪽) · `기분이 태도가 되지 않게`(2020-07, 204쪽) · `그래서 브랜딩이 필요합니다`(2021-10, 200쪽) · `여행의 이유`(2019-04, 216쪽) 4권이며, `newer_edition` 에 현행 판본 쪽수를 참고로 남깁니다. 표지를 바꿀 때는 `EDITIONS` 의 `itemId` 로 `cover500` 이미지를 받아 `covers/<id>.webp`(140px)·`covers/lg/<id>.webp`(300px) WebP로 다시 저장합니다.

```bash
cd books                          # work/domain_main/books
python3 tools/fetch_pages.py <itemId> ...   # 상품 페이지 쪽수 수집 → tools/cache/pages.json (재실행 시 캐시 재사용)
python3 tools/build_pagecounts.py           # → ../pagecounts.json
python3 tools/pagecounts_summary.py         # → ../pagecounts_summary.json, ../pagecounts_report.md (연도별·월별 합계)
```

`build_pagecounts.py` 안의 `SETS`(세트 항목 권별 합계), `EDITIONS`(읽은 당시 판본으로 맞출 책), `HP`(영문판 실제 itemId)를 새 책에 맞춰 손보면 됩니다. 알라딘 itemId 는 `work/books_build/matched.json` 에 있습니다.

`build_data.py` 는 이 `pagecounts.json` 을 읽어 `books.json` 의 각 책에 `page` 를 넣습니다(pagecounts.json 이 없으면 `null`). 실행 순서는 `build_pagecounts.py` → `pagecounts_summary.py` → `build_data.py` 이고, 새 책을 넣었을 때는 `matched.json` 에 그 책의 itemId 가 먼저 있어야 쪽수를 받아옵니다.

페이지 상단에는 `books.json` 의 `page` 를 연도별로 더한 총 읽은 쪽수를 보여 주고(권당 평균·권수 같은 해석 수치는 넣지 않음), 목록과 상세 모달에는 책별 쪽수를 표시합니다.

## 검색엔진용 정적 HTML

페이지의 표지 지도·목록은 브라우저에서 `books.json` 을 불러 그리기 때문에, 크롤러가 처음 받는 HTML 에는 책 정보가 없습니다. 그래서 `index.html` 의 `<!-- static-list:start -->` … `<!-- static-list:end -->` 사이에 화면에 보이지 않는(`.sr-only`) 시맨틱 목록을 넣어 두었습니다. 레이아웃·스크롤·지도·팝업에는 영향이 없고, 화면은 그대로 `books.json` 을 씁니다.

`books.json` 을 새로 만들었거나 책을 고쳤을 때는 이 목록도 다시 만들어 커밋합니다.

```bash
cd books                          # work/domain_main/books
python3 tools/build_static_list.py   # index.html 의 static-list 구간만 다시 씀
```

`sitemap.xml`(사이트 루트)의 `lastmod` 도 함께 고쳐 주면 검색엔진이 갱신 시점을 빨리 알아챕니다.

## 개별 책 페이지(`/books/<id>/`)와 sitemap.xml

책마다 고유 URL(`/books/2026-096/` 등, 책 id 그대로)을 가진 정적 페이지를 `books/<id>/index.html` 에 만듭니다. 각 페이지는 표지·핵심 요약·한 줄 서평(있는 책만)·서지 정보·비슷한 책 3권(내부 링크)·`/books/?book=<id>` 딥링크와 `/books/` 복귀 버튼을 담고, 고유 title/description/canonical/OG/twitter 카드, GA4, SUIT Variable(jsDelivr), JSON-LD(Book + Review + BreadcrumbList)를 포함합니다. 스타일은 `books/page.css` 하나를 공유합니다. 만족도(`추천/좋음/무난/애매`)는 JSON-LD Review 의 ratingValue 5/4/3/2 로만 옮기고 화면에는 글자 그대로 보입니다.

`/books/` 허브의 상세 모달(`개별 페이지로 열기 →`)·목록 행(`개별 페이지 →`)과 `index.html` 의 정적 목록 제목에도 각 책 페이지로 가는 링크가 들어갑니다. `sitemap.xml` 은 `/`·`/books/`·`/wines/` + 게임 소개 4 + 책 97 + 와인 72 = 176 URL 로 `tools/build_sitemap.py` 가 만듭니다.

```bash
work/domain_main/books/tools/build_site.sh   # 정적 목록 → 개별 페이지 97권 → sitemap.xml 한 번에
# 하나씩: cd books && python3 tools/build_static_list.py && python3 tools/build_pages.py --prune && python3 ../tools/build_sitemap.py
```

새 책을 넣고 `books.json` 을 다시 만든 뒤 `build_site.sh` 를 돌리면 `/books/` 정적 목록·개별 페이지·`sitemap.xml` 이 함께 갱신됩니다. `build_pages.py --prune` 은 `books.json` 에 없는 옛 책 폴더를 지웁니다.

## 표지 출처

알라딘 상품 표지(cover200/cover500)와, 해리 포터 영문판처럼 알라딘에 표지가 없던 책은 OpenLibrary 표지를 썼습니다. 표지는 사이트에서 직접 서빙하도록 로컬에 저장했습니다(핫링크 없음).
