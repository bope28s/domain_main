# -*- coding: utf-8 -*-
"""읽은 책 엑셀 → raw.json (build_data.py 입력)

사용: python3 parse_excel.py "../../../attachments/<날짜>/읽은 책 목록_*.xlsx"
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
            'satisfaction': (r[4] or '').strip(),
            'review': (r[5] or '').strip(),
        })
json.dump(books, open('raw.json', 'w'), ensure_ascii=False, indent=1)
print(len(books), 'books -> raw.json')
