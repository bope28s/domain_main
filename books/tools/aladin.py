import re, json, time, urllib.parse, difflib, os, random
import requests

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36"
S = requests.Session()
S.headers.update({"User-Agent": UA, "Accept-Language": "ko-KR,ko;q=0.9,en;q=0.8"})

BOX_RE = re.compile(r'<div class="ss_book_box" itemId="(\d+)">(.*?)</div>\s*</div>\s*</div>', re.S)


def norm(s):
    s = re.sub(r'\(.*?\)|\[.*?\]', '', s)
    s = re.sub(r'[^0-9A-Za-z가-힣]', '', s)
    return s.lower()


def parse_boxes(html):
    out = []
    parts = html.split('<div class="ss_book_box" itemId="')
    for p in parts[1:]:
        m = re.match(r'(\d+)">', p)
        if not m:
            continue
        item_id = m.group(1)
        title = None
        mt = re.search(r'class="bo3">([^<]+)</a>', p)
        if mt:
            title = mt.group(1)
        if not title:
            continue
        ma = re.search(r'AuthorSearch=[^"]*">([^<]+)</a>\s*\(지은이\)', p)
        author = ma.group(1) if ma else ''
        if not author:
            ma2 = re.search(r'AuthorSearch=[^"]*">([^<]+)</a>', p)
            author = ma2.group(1) if ma2 else ''
        mc = re.search(r'src="(https://image\.aladin\.co\.kr/product/[^"]+?/(?:cover200|cover500)/[^"]+)"', p)
        cover = mc.group(1) if mc else ''
        mp = re.search(r'(\d{4})년 (\d{1,2})월', p)
        pub = f"{mp.group(1)}-{int(mp.group(2)):02d}" if mp else ''
        out.append({"itemId": item_id, "title": title, "author": author, "cover": cover, "pub": pub})
    return out


def search(q, retries=3):
    url = "https://www.aladin.co.kr/search/wsearchresult.aspx?SearchTarget=All&SearchWord=" + urllib.parse.quote(q)
    for i in range(retries):
        try:
            r = S.get(url, timeout=25)
            if r.status_code == 200:
                return parse_boxes(r.text)
        except Exception as e:
            pass
        time.sleep(3 + i * 3)
    return []


def pick(results, title, author):
    nt = norm(title)
    best, bestscore = None, -1
    for r in results:
        score = difflib.SequenceMatcher(None, nt, norm(r["title"])).ratio()
        rt = norm(r["title"])
        if nt and (rt.startswith(nt) or nt.startswith(rt)):
            score += 0.15
        a_parts = [x for x in re.split(r'[ ,·]', author) if x]
        if a_parts:
            for ap in a_parts:
                if ap and (ap in r["author"] or norm(ap) in norm(r["author"])):
                    score += 0.12
                    break
        if score > bestscore:
            best, bestscore = r, score
    return best, bestscore


def product_category(item_id):
    url = f"https://www.aladin.co.kr/shop/wproduct.aspx?ItemId={item_id}"
    try:
        r = S.get(url, timeout=25)
        if r.status_code != 200:
            return []
        m = re.search(r'<ul id="ulCategory">(.*?)</ul>', r.text, re.S)
        if not m:
            return []
        cats = re.findall(r'>([^<>]{1,40})</a>', m.group(1))
        cats = [c.strip() for c in cats if c.strip() and c.strip() != '국내도서']
        return cats
    except Exception:
        return []


if __name__ == "__main__":
    raw = json.load(open('work/books_build/raw.json'))
    res = search(raw[0]["title"] + " " + raw[0]["author"])
    print(len(res))
    for r in res[:3]:
        print(r)
    print(pick(res, raw[0]["title"], raw[0]["author"]))
