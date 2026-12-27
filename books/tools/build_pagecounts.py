import json, re, difflib
BOOKS = 'work/domain_main/books/books.json'
MATCH = 'work/books_build/matched.json'
CACHE = 'work/domain_main/books/tools/cache/pages.json'
OUT = 'work/domain_main/books/pagecounts.json'

books = json.load(open(BOOKS))['books']
matched = json.load(open(MATCH))
cache = json.load(open(CACHE))

# 세트/다권 항목은 권별 합계로 직접 계산 (검증 완료)
SETS = {
 '2023-006': (1008, '[세트] 서울 자가에 대기업 다니는 김 부장 이야기 1~3 세트 - 전3권', '송희구',
   '3권 세트 표지 항목 — 권별 쪽수 1권 296 + 2권 344 + 3권 368 = 1008쪽 (알라딘 세트 표기 1008쪽과 일치). 읽은 쪽수는 3권 합계로 계산.'),
 '2025-054': (460, '이원복 교수의 와인의 세계, 세계의 와인 1~2 세트 - 전2권', '이원복',
   '2권 세트 표지 항목(1,2권) — 권별 쪽수 1권 228 + 2권 232 = 460쪽 (알라딘 세트 표기 460쪽과 일치). 읽은 쪽수는 2권 합계로 계산.'),
}
# 읽은 당시 판본이 현행 판본과 다른 책: 쪽수와 표지 모두 '읽은 시기의 판본' 기준으로 맞춘다.
# page 는 cache[itemId] 에서 그대로 읽어 오고, newer 는 참고용(현행 판본 쪽수)이다.
EDITIONS = {
 '2023-000': {'itemId': '106366621', 'title': '아몬드 (무선)', 'pub': '2017-03', 'read': '23.03',
   'newer': {'itemId': '318933239', 'title': '아몬드', 'pub': '2023-07', 'page': 314}},
 '2023-005': {'itemId': '244139735', 'title': '기분이 태도가 되지 않게', 'pub': '2020-07', 'read': '23.04',
   'newer': {'itemId': '408754695', 'title': '기분이 태도가 되지 않게 (헬로키티 에디션, 미니북 한정판)', 'pub': '2025-11', 'page': 204}},
 '2023-012': {'itemId': '281994590', 'title': '그래서 브랜딩이 필요합니다', 'pub': '2021-10', 'read': '23.09',
   'newer': {'itemId': '355193433', 'title': '그래서 브랜딩이 필요합니다', 'pub': '2025-01', 'page': 248}},
 '2024-031': {'itemId': '188276096', 'title': '여행의 이유', 'pub': '2019-04', 'read': '24.01',
   'newer': {'itemId': '337633173', 'title': '여행의 이유 (개정증보판)', 'pub': '2024-04', 'page': 260}},
}
# 영문판은 알라딘 itemId 가 ISBN 으로 저장돼 있어 실제 상품 ID 로 조회함
HP = {'2025-068': '339870', '2025-069': '339874', '2025-070': '2706936'}
# 판본 선택 사유를 남길 책 (자동 계산 note 를 덮어쓴다)
NOTES = {
 '2026-095': "알에이치코리아 2015년 1월 판본(396쪽, 표지 동일 판본) 기준. 2026-10에 읽은 책이라 현재 판매 중인 "
             "2025-06 리커버 특별판(400쪽)도 후보였으나, 교보문고 주간베스트에 오른 대표 판본이자 알라딘 기본 상품인 "
             "2015년 판본으로 맞췄다(초판본 양장 2020-06도 396쪽).",
 '2026-096': "리더스북 2022-06-20 양장본 488쪽(ISBN 9788901260679, 알라딘 ItemId 296614068) 기준.",
}


def norm(s):
    s = re.sub(r'\(.*?\)|\[.*?\]', '', s or '')
    return re.sub(r'[^0-9A-Za-z가-힣]', '', s).lower()


out = {}
report = []
for i, b in enumerate(books):
    bid = b['id']
    m = matched[str(i)]['match']
    if bid in EDITIONS:
        ed = EDITIONS[bid]
        c = cache.get(ed['itemId'], {})
        page = c.get('page')
        newer = dict(ed['newer'])
        newer['page'] = cache.get(newer['itemId'], {}).get('page') or newer.get('page')
        note = f"읽은 시기({ed['read']})의 판본인 {ed['pub']} {ed['title']} 기준 {page}쪽과 그 판본 표지로 맞췄다"
        if newer['page'] == page:
            note += f". 이후 판본({newer['pub']} {newer['title']})도 {newer['page']}쪽으로 같다."
        else:
            note += f". 이후 판본({newer['pub']} {newer['title']})은 {newer['page']}쪽({newer['page'] - page:+d}쪽)이다."
        if c.get('page_src'):
            note += ' 쪽수는 알라딘 전자책/오디오북 상품 페이지의 종이책 페이지수 표기값.'
        out[bid] = {
            'page': page,
            'matched_title': ed['title'],
            'matched_author': m['author'],
            'note': note,
            'read_edition': {'title': ed['title'], 'pub': ed['pub'], 'itemId': ed['itemId']},
            'newer_edition': newer,
        }
        continue
    iid = HP.get(bid, m['itemId'])
    c = cache.get(iid, {})
    if bid in SETS:
        page, mt, ma, note = SETS[bid]
    else:
        page = c.get('page'); mt = m['title']; ma = m['author']
        note = ''
        if c.get('page_src'): note = "알라딘 해당 상품 페이지가 전자책/오디오북이라 '종이책 페이지수' 표기값으로 확인"
        if bid in HP: note = '영문 원서 알라딘 등록 판본(ISBN 일치) 기준 쪽수'
        if page is None:
            note = '알라딘 상품 페이지에서 쪽수 확인 실패: ' + str(c.get('err') or c.get('status') or 'no info')
    og = c.get('og') or ''
    # og:title 검증 (제목 일치 여부)
    ratio = difflib.SequenceMatcher(None, norm(b['title']), norm(og.split('|')[0] if og else '')).ratio()
    if og and norm(b['title']) not in norm(og) and ratio < 0.6:
        report.append(('CHECK', bid, b['title'], og, page))
    if bid in NOTES:
        note = NOTES[bid]
    out[bid] = {'page': page, 'matched_title': mt, 'matched_author': ma, 'note': note}

json.dump(out, open(OUT, 'w'), ensure_ascii=False, indent=1)
print('saved', len(out), 'null=', sum(1 for v in out.values() if v['page'] is None))
for r in report: print(r)
