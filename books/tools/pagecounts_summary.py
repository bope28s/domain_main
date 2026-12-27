import json
from datetime import date
from collections import defaultdict
B='work/domain_main/books/books.json'; P='work/domain_main/books/pagecounts.json'
S='work/domain_main/books/pagecounts_summary.json'
bs=json.load(open(B))['books']; pc=json.load(open(P))
yt=defaultdict(lambda:[0,0]); mt=defaultdict(lambda:[0,0])
missing=[]
pages=[]
for b in bs:
    v=pc[b['id']]
    if v['page'] is None: missing.append((b['id'],b['title'])); continue
    p=v['page']; pages.append(p)
    yt[b['year']][0]+=p; yt[b['year']][1]+=1
    mm=int(b['period'].split('.')[1]); mt[(b['year'],mm)][0]+=p; mt[(b['year'],mm)][1]+=1
tot=sum(v[0] for v in yt.values()); cnt=sum(v[1] for v in yt.values())
summ={
 "generated":date.today().isoformat(),
 "source":"알라딘 상품 페이지 쪽수 — 읽은 당시 판본 기준(개정·신판은 읽은 시기 판본의 쪽수와 표지로 맞춤)",
 "total_books":cnt,
 "total_pages":tot,
 "resolved":len(pages),
 "unresolved":missing,
 "years":{str(y):{"pages":yt[y][0],"books":yt[y][1],"avg":round(yt[y][0]/yt[y][1],1)} for y in sorted(yt)},
 "monthly":{str(y):{f"{m:02d}":{"pages":mt[(y,m)][0],"books":mt[(y,m)][1]} for m in range(1,13) if (y,m) in mt} for y in sorted(yt)},
 "avg_page":round(tot/cnt,1),
 "max_page":max(pages),"min_page":min(pages),
}
json.dump(summ,open(S,'w'),ensure_ascii=False,indent=1)
print(json.dumps(summ['years'],ensure_ascii=False))
print(tot,cnt,summ['avg_page'],summ['max_page'],summ['min_page'])

# markdown table
last_y=max(yt); last_m=max(int(b['period'].split('.')[1]) for b in bs if b['year']==last_y)
lines=["# 읽은 책 쪽수 집계 (2023~2026)","",
f"- 총 {cnt}권 / {tot:,}쪽 (2026년은 {date.today().isoformat()} 기준 {last_m}월까지 기록)","",
"## 연도별","","| 연도 | 권수 | 쪽수 | 권당 평균 |","| --- | ---: | ---: | ---: |"]
for y in sorted(yt):
    lines.append(f"| {y} | {yt[y][1]} | {yt[y][0]:,} | {yt[y][0]/yt[y][1]:.0f} |")
lines.append(f"| **합계** | **{cnt}** | **{tot:,}** | **{tot/cnt:.0f}** |")
lines+=["","## 연도별 월별 (쪽수 / 권수)","","| 연도 | "+" | ".join(f"{m}월" for m in range(1,13))+" | 합계 |","| --- |"+" ---: |"*13]
for y in sorted(yt):
    cells=[f"{mt[(y,m)][0]:,}<br>{mt[(y,m)][1]}권" if (y,m) in mt else "–" for m in range(1,13)]
    lines.append(f"| {y} | "+" | ".join(cells)+f" | **{yt[y][0]:,}**<br>{yt[y][1]}권 |")
open('work/domain_main/books/pagecounts_report.md','w').write("\n".join(lines)+"\n")
print("md ok")
