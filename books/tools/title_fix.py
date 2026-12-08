# -*- coding: utf-8 -*-
"""엑셀에 적힌 제목·저자의 오타·표기 교정.

parse_excel.py(엑셀 파싱)와 build_data.py(raw.json → books.json)가 함께 쓴다.
같은 엑셀을 다시 파싱해도 교정된 제목·저자가 유지되고, authored.py의 키도
교정된 제목을 쓴다.
"""

TITLE_FIXES = {
    # 해리 포터 1·2권: Poter → Potter, Philasopher → Philosopher, Secret → Secrets
    "Harry Poter and the Philasopher's Stone": "Harry Potter and the Philosopher's Stone",
    "Harry Poter and the Chamber of Secret": "Harry Potter and the Chamber of Secrets",
    # 클레어 키건 단편집: 이토록 → 이처럼
    "이토록 사소한 것들": "이처럼 사소한 것들",
    # 리처드 탈러: 행동심리학 → 행동경제학
    "행동심리학": "행동경제학",
}

AUTHOR_FIXES = {
    # 리처드 탈러: 띄어쓰기 보정
    "리처트탈러": "리처드 탈러",
}


def fix_title(title):
    t = (title or "").strip()
    return TITLE_FIXES.get(t, t)


def fix_author(author):
    a = (author or "").strip()
    return AUTHOR_FIXES.get(a, a)
