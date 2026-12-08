# -*- coding: utf-8 -*-
"""엑셀에 적힌 제목의 오타·표기 교정.

parse_excel.py(엑셀 파싱)와 build_data.py(raw.json → books.json)가 함께 쓴다.
같은 엑셀을 다시 파싱해도 교정된 제목이 유지되고, authored.py의 키도
교정된 제목을 쓴다.
"""

TITLE_FIXES = {
    # 해리 포터 1·2권: Poter → Potter, Philasopher → Philosopher, Secret → Secrets
    "Harry Poter and the Philasopher's Stone": "Harry Potter and the Philosopher's Stone",
    "Harry Poter and the Chamber of Secret": "Harry Potter and the Chamber of Secrets",
}


def fix_title(title):
    t = (title or "").strip()
    return TITLE_FIXES.get(t, t)
