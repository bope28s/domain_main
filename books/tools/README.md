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

## 표지 출처

알라딘 상품 표지(cover200/cover500)와, 해리 포터 영문판처럼 알라딘에 표지가 없던 책은 OpenLibrary 표지를 썼습니다. 표지는 사이트에서 직접 서빙하도록 로컬에 저장했습니다(핫링크 없음).
