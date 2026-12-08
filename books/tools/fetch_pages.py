import json, re, time, random, os, sys
import requests

UA="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36"
S=requests.Session(); S.headers.update({"User-Agent":UA,"Accept-Language":"ko-KR,ko;q=0.9"})
CACHE='work/domain_main/books/tools/cache/pages.json'
cache=json.load(open(CACHE)) if os.path.exists(CACHE) else {}

def info(iid):
    r=S.get(f"https://www.aladin.co.kr/shop/wproduct.aspx?ItemId={iid}",timeout=25)
    h=r.text
    out={"status":r.status_code,"len":len(h)}
    m=re.search(r'<meta property="og:title" content="([^"]*)"',h)
    out["og"]=m.group(1) if m else None
    m=re.search(r'<div class="conts_info_list1"><ul>(.*?)</ul>',h,re.S)
    out["info1"]=re.sub(r'<[^>]+>','|',m.group(1)) if m else None
    out["page"]=None
    if out["info1"]:
        mp=re.search(r'(\d+)쪽',out["info1"])
        if mp: out["page"]=int(mp.group(1))
    if out["page"] is None:
        mp=re.search(r'종이책 페이지수\s*:\s*([\d,]+)쪽',h)
        if mp: out["page"]=int(mp.group(1).replace(',','')); out["page_src"]="종이책 페이지수(전자책/오디오북 페이지에서)"
    mp=re.search(r'전자책 페이지수\s*:\s*([\d,]+)쪽',h)
    return out

ids=sys.argv[1:]
for iid in ids:
    if iid in cache and cache[iid].get("page"):
        continue
    try:
        cache[iid]=info(iid)
    except Exception as e:
        cache[iid]={"err":str(e)}
    print(iid, cache[iid].get("page"), (cache[iid].get("og") or '')[:70], cache[iid].get("info1"), flush=True)
    json.dump(cache, open(CACHE,'w'), ensure_ascii=False, indent=1)
    time.sleep(1.0+random.random()*0.9)
