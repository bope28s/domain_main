import json, os, io, time, random, re
import requests
from PIL import Image

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36"
S = requests.Session()
S.headers.update({"User-Agent": UA, "Referer": "https://www.aladin.co.kr/"})

OUT = 'work/domain_main/books/covers'
os.makedirs(OUT, exist_ok=True)
matched = json.load(open('matched.json'))
raw = json.load(open('raw.json'))

# manual overrides
OVERRIDE = {
    '6':  {'itemId': '334207716', 'title': '서울 자가에 대기업 다니는 김 부장 이야기 1~3 세트', 'author': '송희구',
           'cover': 'https://image.aladin.co.kr/product/33420/77/cover200/k782938538_2.jpg', 'pub': '2024-03'},
    '22': {'itemId': '265658321', 'title': '빅데이터 시대, 성과를 이끌어 내는 데이터 문해력', 'author': '카시와기 요시키',
           'cover': 'https://image.aladin.co.kr/product/26565/83/cover200/8965402913_2.jpg', 'pub': '2021-02'},
    '52': {'itemId': '329386807', 'title': '이처럼 사소한 것들', 'author': '클레어 키건',
           'cover': 'https://image.aladin.co.kr/product/32938/68/cover200/k472936042_2.jpg', 'pub': '2023-11'},
}
for k, v in OVERRIDE.items():
    matched[k]['match'] = v
    matched[k]['score'] = 1.0

report = []
for i in range(len(raw)):
    key = str(i)
    m = matched[key]['match']
    bid = f"{raw[i]['year']}-{i:03d}"
    dst = f"{OUT}/{bid}.webp"
    if not m or not m.get('cover'):
        report.append((bid, raw[i]['title'], 'NOCOVER', ''))
        continue
    if os.path.exists(dst):
        report.append((bid, raw[i]['title'], 'EXISTS', m['title']))
        continue
    ok = False
    for attempt in range(3):
        try:
            r = S.get(m['cover'], timeout=25)
            if r.status_code == 200 and len(r.content) > 1000:
                im = Image.open(io.BytesIO(r.content)).convert('RGB')
                w, h = im.size
                nw = 140
                nh = max(1, round(h * nw / w))
                im2 = im.resize((nw, nh), Image.LANCZOS)
                im2.save(dst, 'WEBP', quality=80, method=6)
                report.append((bid, raw[i]['title'], f'OK {w}x{h}', m['title']))
                ok = True
                break
            else:
                report.append((bid, raw[i]['title'], f'HTTP {r.status_code} {len(r.content)}', m['title']))
        except Exception as e:
            report.append((bid, raw[i]['title'], f'ERR {e}', m['title']))
        time.sleep(2)
    time.sleep(0.25 + random.random() * 0.2)

json.dump(matched, open('work/books_build/matched.json', 'w'), ensure_ascii=False, indent=1)
with open('work/books_build/covers_report.txt', 'w') as f:
    for row in report:
        f.write(' | '.join(str(x) for x in row) + '\n')
print(len(report))
from collections import Counter
print(Counter(r[2].split()[0] for r in report))
for r in report:
    if not r[2].startswith(('OK', 'EXISTS')):
        print('PROBLEM', r)
