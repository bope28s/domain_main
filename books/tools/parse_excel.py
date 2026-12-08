# -*- coding: utf-8 -*-
"""읽은 책 엑셀 → raw.json (build_data.py 입력)

사용: python3 parse_excel.py "../../../attachments/<날짜>/읽은 책 목록_*.xlsx"

만족도는 엑셀에 적힌 이름 그대로 넣는다. 등급 이름 변환(적극추천→추천 등)은
build_data.py에서 fix_sat()으로 딱 한 번만 한다. 여기서도 바꾸면 raw.json의
'추천'(옛 2단계)이 빌드 때 '좋음'으로 또 바뀌는 이중 변환이 생긴다.
"""
import sys, json, re
import openpyxl
from title_fix import fix_title, fix_author

src = sys.argv[1]
wb = openpyxl.load_workbook(src)
books = []
for ws in wb.worksheets:
    year = int(re.sub(r'\D', '', ws.title))
    for r in ws.iter_rows(min_row=2, values_only=True):
        title = fix_title(r[1])          # 엑셀 제목의 오타는 title_fix.py에서 교정
        if not title:
            continue
        period = str(r[3]).strip()
        m = re.match(r'^(\d{2})\.(\d)$', period)
        if m and m.group(2) == '1':      # 엑셀의 23.1 은 10월
            period = m.group(1) + '.10'
        books.append({
            'year': year,
            'title': title,
            'author': fix_author(r[2]),             # 저자 표기는 title_fix.py에서 교정
            'period': period,
            'satisfaction': (r[4] or '').strip(),  # 엑셀 표기 그대로 (이름 변환은 build_data.py)
            'review': (r[5] or '').strip(),
        })
json.dump(books, open('raw.json', 'w'), ensure_ascii=False, indent=1)
print(len(books), 'books -> raw.json')
