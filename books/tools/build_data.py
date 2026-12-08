# -*- coding: utf-8 -*-
"""books.json 빌드: Excel 파싱 결과 + 직접 작성한 요약/태그 + 커버 + 클러스터 레이아웃"""
import json, math, os, re, sys, random
from datetime import date
sys.path.insert(0, '.')
from authored import A
from title_fix import fix_title, fix_author
from sat_scale import fix_sat, SAT_LEVELS

raw = json.load(open('raw.json'))
matched = json.load(open('matched.json'))
# tools/ 어디서 실행해도 저장소의 books/pagecounts.json 을 찾도록 경로를 잡는다
_here = os.path.dirname(os.path.abspath(__file__))
PAGECOUNTS = os.path.normpath(os.path.join(_here, '..', 'pagecounts.json'))
pagecounts = json.load(open(PAGECOUNTS)) if os.path.exists(PAGECOUNTS) else {}

GENRES = {
    'biz':  {'name': '경영·경제·투자', 'short': '경영·경제', 'color': '#6c7bff'},
    'tech': {'name': 'AI·기술·미래', 'short': 'AI·기술', 'color': '#21a89c'},
    'fic':  {'name': '소설·문학', 'short': '소설', 'color': '#df5f86'},
    'hum':  {'name': '심리·인문·사회', 'short': '인문·사회', 'color': '#c1852f'},
    'life': {'name': '자기계발·에세이·라이프', 'short': '에세이·라이프', 'color': '#4a9a5b'},
}
# 클러스터 중심과 반경(월드 좌표)
CENTERS = {
    'biz':  (-620, -215, 330),
    'tech': (195, -405, 220),
    'hum':  (590, 105, 250),
    'fic':  (-545, 340, 245),
    'life': (55, 430, 255),
}

SAT_ORDER = {s: i for i, s in enumerate(SAT_LEVELS)}   # 추천 0 · 좋음 1 · 무난 2 · 애매 3

def norm_period(p):
    p = str(p).strip()
    m = re.match(r'^(\d{2})\.(\d)$', p)
    if m and m.group(2) == '1':   # 엑셀에서 23.1 은 10월
        return m.group(1) + '.10'
    m = re.match(r'^(\d{2})\.(\d)$', p)
    if m:
        return m.group(1) + '.0' + m.group(2)
    return p

books = []
for i, b in enumerate(raw):
    title = fix_title(b['title'])      # raw.json이 예전 파싱 결과여도 오타를 교정
    author = fix_author(b['author'])   # 저자 표기도 같은 곳에서 교정
    key = f"{b['year']}|{title}"
    a = A[key]
    bid = f"{b['year']}-{i:03d}"
    books.append({
        'id': bid, 'year': b['year'], 'title': title, 'author': author,
        'period': norm_period(b['period']), 'sat': fix_sat(b['satisfaction']), 'review': b['review'],
        'summary': a['sum'], 'genre': a['g'], 'tags': a['tags'],
        'cover': f"covers/{bid}.webp",
        # 쪽수는 pagecounts.json(읽은 당시 판본 기준)에서 가져온다. 아직 없으면 null.
        'page': (pagecounts.get(bid) or {}).get('page'),
    })

def author_tokens(s):
    s = re.sub(r'\(.*?\)', '', s)
    parts = re.split(r'[ ,·、]|외$', s)
    return {p.strip() for p in parts if len(p.strip()) >= 2}

for b in books:
    b['_at'] = author_tokens(b['author'])
    b['_tg'] = set(b['tags'])

def sim(a, b):
    inter = len(a['_tg'] & b['_tg'])
    tot = len(a['_tg']) + len(b['_tg'])
    dice = (2.0 * inter / tot) if tot else 0.0
    au = 1.0 if (a['_at'] & b['_at']) else 0.0
    g = 1.0 if a['genre'] == b['genre'] else 0.0
    return 0.58 * dice + 0.30 * au + 0.10 * g

n = len(books)
S = [[0.0] * n for _ in range(n)]
for i in range(n):
    for j in range(i + 1, n):
        S[i][j] = S[j][i] = sim(books[i], books[j])

for i, b in enumerate(books):
    order = sorted([j for j in range(n) if j != i], key=lambda j: -S[i][j])[:3]
    b['similar'] = [books[j]['id'] for j in order]

edges = set()
for i in range(n):
    order = sorted([j for j in range(n) if j != i], key=lambda j: -S[i][j])[:2]
    for j in order:
        if S[i][j] >= 0.24:
            edges.add((min(i, j), max(i, j)))
edges = sorted(edges)

# ---------------- 클러스터별 로컬 레이아웃 ----------------
CW, CH = 100.0, 142.0   # 카드 점유 크기(여백 포함)
pos = [[0.0, 0.0] for _ in range(n)]
random.seed(11)

for g, (cxc, cyc, R) in CENTERS.items():
    idx = [i for i, b in enumerate(books) if b['genre'] == g]
    m = len(idx)
    # 목표 반경(면적 기준)
    R = math.sqrt(m * CW * CH * 1.25 / math.pi)
    local = {}
    for k, i in enumerate(idx):
        ang = 2 * math.pi * (k * 0.6180339887) % (2 * math.pi)
        rad = R * 0.92 * math.sqrt((k + 0.5) / m)
        local[i] = [math.cos(ang) * rad, math.sin(ang) * rad]
    springs = []
    for i in idx:
        order = sorted([j for j in idx if j != i], key=lambda j: -S[i][j])[:3]
        for rank, j in enumerate(order):
            springs.append((i, j, S[i][j] * (1.0 - rank * 0.2)))
    for it in range(700):
        t = 1.0 - it / 700.0
        disp = {i: [0.0, 0.0] for i in idx}
        for a in idx:
            for b2 in idx:
                if b2 <= a:
                    continue
                dx = local[a][0] - local[b2][0]
                dy = local[a][1] - local[b2][1]
                d2 = dx * dx + (dy * 1.3) ** 2 + 1
                d = math.sqrt(d2)
                f = 12000.0 / d2
                ux, uy = dx / (d + 0.001), dy / (d + 0.001)
                disp[a][0] += ux * f
                disp[a][1] += uy * f
                disp[b2][0] -= ux * f
                disp[b2][1] -= uy * f
        for a, b2, w in springs:
            dx = local[b2][0] - local[a][0]
            dy = local[b2][1] - local[a][1]
            d = math.hypot(dx, dy) + 0.001
            f = (d - 135) / 135 * w * 1.1
            ux, uy = dx / d, dy / d
            disp[a][0] += ux * f
            disp[a][1] += uy * f
            disp[b2][0] -= ux * f
            disp[b2][1] -= uy * f
        for a in idx:
            disp[a][0] += -local[a][0] * 0.055
            disp[a][1] += -local[a][1] * 0.055
        for a in idx:
            dl = math.hypot(disp[a][0], disp[a][1]) + 0.001
            st = min(dl, 5.0 * t + 0.3)
            local[a][0] += disp[a][0] / dl * st
            local[a][1] += disp[a][1] / dl * st

    # 유사도 기반 배치를 촘촘한 격자에 스냅
    grid = []
    step_x, step_y = CW + 7, CH + 7
    for row in range(-20, 21):
        for col in range(-20, 21):
            gx = col * step_x + (abs(row) % 2) * (step_x / 2)
            gy = row * step_y
            grid.append((math.hypot(gx, gy), gx, gy))
    grid.sort()
    grid = [(gx, gy) for _, gx, gy in grid[:m]]
    used = [False] * len(grid)
    order = sorted(idx, key=lambda a: math.hypot(local[a][0], local[a][1]))
    for a in order:
        best_i, best_d = -1, 1e18
        for gi, (gx, gy) in enumerate(grid):
            if used[gi]:
                continue
            d = (local[a][0] - gx) ** 2 + ((local[a][1] - gy) * 1.35) ** 2
            if d < best_d:
                best_d, best_i = d, gi
        used[best_i] = True
        local[a][0], local[a][1] = grid[best_i]

    ax = sum(local[a][0] for a in idx) / len(idx)
    ay = sum(local[a][1] for a in idx) / len(idx)
    for a in idx:
        pos[a][0] = cxc + local[a][0] - ax
        pos[a][1] = cyc + local[a][1] - ay

# 클러스터 간 겹침 제거(전체 하드 분리)
for _pass in range(400):
    moved = False
    for i in range(n):
        for j in range(i + 1, n):
            dx = pos[j][0] - pos[i][0]
            dy = pos[j][1] - pos[i][1]
            ox = (CW + 6) - abs(dx)
            oy = (CH + 6) - abs(dy)
            if ox > 0 and oy > 0:
                moved = True
                if ox / CW < oy / CH:
                    push = ox / 2 + 0.3
                    sgn = 1 if dx >= 0 else -1
                    pos[i][0] -= sgn * push
                    pos[j][0] += sgn * push
                else:
                    push = oy / 2 + 0.3
                    sgn = 1 if dy >= 0 else -1
                    pos[i][1] -= sgn * push
                    pos[j][1] += sgn * push
    if not moved:
        break

XSTRETCH = 1.2
for p in pos:
    p[0] *= XSTRETCH

for b, p in zip(books, pos):
    b['x'] = round(p[0], 1)
    b['y'] = round(p[1], 1)

gcx = sum(b['x'] for b in books) / len(books)
gcy = sum(b['y'] for b in books) / len(books)
clusters = []
for g, meta in GENRES.items():
    members = [b for b in books if b['genre'] == g]
    mx = sum(b['x'] for b in members) / len(members)
    my = sum(b['y'] for b in members) / len(members)
    rx = max(abs(b['x'] - mx) for b in members) + CW / 2 + 18
    ry = max(abs(b['y'] - my) for b in members) + CH / 2 + 18
    dx, dy = mx - gcx, my - gcy
    dl = math.hypot(dx, dy) or 1.0
    lx = mx + dx / dl * rx * 0.98
    ly = my + dy / dl * ry * 0.98
    clusters.append({'id': g, 'name': meta['name'], 'short': meta['short'], 'color': meta['color'],
                     'count': len(members), 'cx': round(mx, 1), 'cy': round(my, 1),
                     'rx': round(rx, 1), 'ry': round(ry, 1),
                     'lx': round(lx, 1), 'ly': round(ly, 1)})

for b in books:
    del b['_at'], b['_tg']

data = {
    'updated': date.today().isoformat(),
    'total': len(books),
    'years': [2023, 2024, 2025, 2026],
    'genres': [{'id': k, 'name': v['name'], 'short': v['short'], 'color': v['color']} for k, v in GENRES.items()],
    'clusters': clusters,
    'edges': [[books[i]['id'], books[j]['id'], round(S[i][j], 2)] for i, j in edges],
    'books': books,
}
os.makedirs('..', exist_ok=True)
json.dump(data, open('../books.json', 'w'), ensure_ascii=False, indent=1)

xs = [b['x'] for b in books]; ys = [b['y'] for b in books]
print('books', len(books), 'edges', len(edges))
print('bbox', min(xs), max(xs), min(ys), max(ys))
for c in clusters:
    print(c['id'], c['count'], c['cx'], c['cy'], c['rx'], c['ry'])
