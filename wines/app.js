/* /wines/ 2탭 도식 시안 — app.js
   - 포도 품종 맵: X = 탄닌·바디(가벼움↔묵직함), Y = 과실 풍미(진한↔은은함), 5개 클러스터 배경 영역
   - 가격·만족도 맵: X = 구매가(≤1만원~5만원+ 클램프, 비선형 눈금), Y = 내 평점(5.0→2.5), 좌상단 가성비 추천 구역(방사형 할로)
   - 공통: 스타일·국가 필터, 검색, 4.0점 이상·숨은 보석 강조, 목록(테이블/카드), 상세 모달(시음시기 YYYY-MM)
*/
(function () {
  'use strict';

  const DATA = window.WINE_DATA;
  if (!DATA || !Array.isArray(DATA.wines) || !DATA.meta) {
    // data.js 가 오래됐거나 일부만 받아진 경우 — 통째로 죽지 않고 안내만 남긴다
    const st = document.getElementById('stats');
    if (st) st.textContent = '와인 데이터를 불러오지 못했습니다. 새로고침해 주세요.';
    return;
  }
  const WINES = DATA.wines;
  const META = DATA.meta;
  const CLUSTERS = DATA.clusters || [];
  const byNo = new Map(WINES.map(w => [w.no, w]));
  const SVGNS = 'http://www.w3.org/2000/svg';
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  // 캐시된 옛 HTML 과 새 스크립트가 섞여 들어와도 통째로 멈추지 않게 — 없는 요소는 null 로 두고 건너뛴다
  // (2026-12-27: HTML 은 재검증되지만 assets 에 ?v= 가 없어 버전이 섞이던 문제의 방어)
  const on = (target, type, fn, opt) => { if (target && target.addEventListener) target.addEventListener(type, fn, opt); };
  const setHTML = (target, html) => { if (target) target.innerHTML = html; };
  const setText = (target, text) => { if (target) target.textContent = text; };
  const setAttr = (target, k, v) => { if (target) target.setAttribute(k, v); };
  const toggleCls = (target, cls, force) => { if (target) target.classList.toggle(cls, force); };

  const STYLE_CLASS = { '레드': 'st-red', '화이트': 'st-white', '스파클링': 'st-spark', '로제': 'st-rose' };
  // 개별 정적 페이지 경로 — slug 는 data.json 의 orig 기반 고유키(새 와인 추가 때 no 가 바뀌어도 고정)
  const pagePath = w => '/wines/' + (w.slug || w.no) + '/';
  const STYLE_COLOR = { '레드': 'var(--c-red)', '화이트': 'var(--c-white)', '스파클링': 'var(--c-spark)', '로제': 'var(--c-rose)' };
  const PRICE_CHIPS = [
    { id: 'value', label: '가성비 추천', color: 'var(--c-good)', test: w => (w.price_used <= 2.5 && (w.myscore || 0) >= 4.0) },
    { id: 'premium', label: '프리미엄 만족', color: '#8b95ff', test: w => (w.price_used >= 4.0 && (w.myscore || 0) >= 4.0) },
    { id: 'ref', label: '참고가 기준', color: 'var(--muted)', test: w => w.price_is_ref },
  ];

  const state = {
    view: 'map', tab: 'grape',
    style: '전체', country: '전체', q: '', quick: false, gem: false, chip: null,
    year: null, listMode: 'table', modalNo: null,
  };

  /* ---------------- 확대·이동 (view) ----------------
     화면 좌표 = plot.x0 + (월드X - vx) * k.  k=1 · vx=plot.x0 · vy=plot.y0 이 전체 보기(1×).
     월드 좌표는 컨테이너 크기(W×H) 기준 1× 레이아웃이고, 확대해도 점 위치는 그대로다.
     화면에 그려지는 글씨·점 크기는 월드 단위 u(= zoomScale(k)/k)로 보정해 확대해도 읽기 좋은 크기를 유지한다. */
  const KMAX = 4;
  const ZOOM_LABELS_MIN_K = 1.7;   // 모바일: 이 배율 이상 확대하면 보이는 와인 이름을 모두 표시(1× 에서는 대표 12개만)
  const view = { k: 1, vx: 0, vy: 0 };
  let viewPlot = null, lastFrame = null, lastDots = null;
  let anim = null, resolveTimer = null, suppressClick = false;
  let tickXEls = [], tickYEls = [];

  // 숨은 보석: 내 점수 > 비비노 평점 (2026-12-26 확정 필터)
  const isGem = w => w.vivino != null && w.myscore != null && w.myscore > w.vivino;

  /* ---------------- 시음 연도 집계 (2026-12-27 개편) ----------------
     최근 시음 연도가 아니라 전체 시음시기(dates_list) 기준으로 연도마다 잡는다.
     - 연도별 종수: 그 해에 1회 이상 마신 고유 와인 수(여러 해에 마신 와인은 각 연도에 모두 포함)
     - 연도별 병수: 그 해에 마신 병수 합. dates_list는 한 달에 여러 번 마신 횟수를 한 항목으로 합쳐 두므로
       (예: 2025-03에 두 번 → dates_list '2025-03' 하나), dates_full의 월별 횟수로 가중한다.
       전 연도 병수 합 = META.bottles(94). dates_list가 없으면 recent의 연도로 대체하고 병수는 times.
     예) 타카 쇼블: 전체 1종 6병 → 2025년 1종·3병, 2026년 1종·3병 양쪽에 잡힌다. */
  const yearInfo = new Map();   // no -> { years: ['2024', ...], bottles: { 2024: 2, ... } }
  function buildYearInfo(w) {
    let yi = yearInfo.get(w.no);
    if (yi) return yi;
    const dl = Array.isArray(w.dates_list) ? w.dates_list : [];
    const mc = {};
    (w.dates_full || []).forEach(d => { const m = String(d).slice(0, 7); mc[m] = (mc[m] || 0) + 1; });
    const bottles = {};
    dl.forEach(d => {
      const m7 = String(d).slice(0, 7), y = m7.slice(0, 4);
      if (!/^\d{4}$/.test(y)) return;
      bottles[y] = (bottles[y] || 0) + Math.max(1, mc[m7] || 0);
    });
    if (!dl.length) {
      const m = /^(\d{4})/.exec(String(w.recent || ''));
      if (m) bottles[m[1]] = w.times || 1;
    }
    yi = { years: Object.keys(bottles).sort(), bottles };
    yearInfo.set(w.no, yi);
    return yi;
  }
  // 그 와인을 마신 연도들(오래된 해 → 최신). 없으면 [](연도 미상)
  function yearsOf(w) { return buildYearInfo(w).years; }
  function yearHas(w, y) { return buildYearInfo(w).years.indexOf(y) >= 0; }
  function yearBottles(w, y) { return buildYearInfo(w).bottles[y] || 0; }
  // 최근 시음시기(YYYY-MM)의 연도 — 기존 호출 호환용
  function yearOf(w) {
    const list = Array.isArray(w.dates_list) ? w.dates_list : [];
    const s = String(w.recent || list[list.length - 1] || '');
    const m = /^(\d{4})/.exec(s);
    return m ? m[1] : '';
  }
  const YEARS = (() => {
    const n = {}, b = {};
    WINES.forEach(w => {
      yearsOf(w).forEach(y => { n[y] = (n[y] || 0) + 1; b[y] = (b[y] || 0) + yearBottles(w, y); });
    });
    return Object.keys(n).sort((x, y) => y.localeCompare(x)).map(y => ({ year: y, n: n[y], bottles: b[y] }));
  })();

  const fmt = n => {
    if (n == null) return '';
    return (Math.round(n * 100) / 100).toString();
  };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const measure = (() => {
    const ctx = document.createElement('canvas').getContext('2d');
    return (text, font) => { ctx.font = font; return ctx.measureText(text).width; };
  })();

  /* ---------------- 필터 ---------------- */
  function matches(w, includeChip) {
    if (state.style !== '전체' && w.main_style !== state.style) return false;
    if (state.country !== '전체' && w.country !== state.country) return false;
    if (state.year && !yearHas(w, state.year)) return false;
    if (state.quick && !((w.myscore || 0) >= 4.0)) return false;
    if (state.gem && !isGem(w)) return false;
    if (state.q) {
      const q = state.q.trim().toLowerCase();
      if (q) {
        const hay = [w.ko, w.en, w.grapes, w.region, w.country, w.producer, w.review, w.desc, w.vintage, w.style].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
    }
    if (includeChip && state.chip) {
      if (state.tab === 'grape') { if (w.cluster !== state.chip) return false; }
      else if (state.tab === 'price') {
        const c = PRICE_CHIPS.find(c => c.id === state.chip);
        if (!c || !c.test(w)) return false;
      }
    }
    return true;
  }

  /* ---------------- 헤더·툴바 ---------------- */
  function renderHeader() {
    const st = META.styles || {};
    const yr = `${META.year_first}–${META.year_last}`;
    const myAvg = META.my_avg != null ? META.my_avg.toFixed(2) : '—';
    const vivAvg = META.viv_avg != null ? META.viv_avg.toFixed(2) : '—';
    setHTML($('#stats'),
      `<span class="stat"><b>${META.n}</b>종</span>` +
      `<span class="stat"><b>${META.bottles}</b>병 · ${yr}</span>` +
      `<span class="stat">레드 <b>${st['레드'] || 0}</b> · 화이트 <b>${st['화이트'] || 0}</b> · 스파클링 <b>${st['스파클링'] || 0}</b> · 로제 <b>${st['로제'] || 0}</b></span>` +
      `<span class="stat">내 평점 평균 <b>${myAvg}</b></span>` +
      `<span class="stat">비비노 평균 <b>${vivAvg}</b></span>` +
      `<span class="statsum"><b>${META.n}종</b> · ${META.bottles}병 · 내 평점 <b>${myAvg}</b></span>`);
    setText($('#quickN'), (META.enough || []).length);
    setText($('#gemN'), (META.gems || []).length);
    const H = META.highlights;
    if (H && H.most && H.best && H.grape) {
      // 2026-12-27 사용자 확정: #stats 의 .statsum 과 같은 둥근 칩 테두리 하나 안에 가운데 점(·)으로 이은 한 줄 요약,
      // 최애 품종은 괄호 안에 종수·병수(해당 품종 와인들의 시음 횟수 합)를 함께 표기.
      const gq = H.grape.bottles != null ? `${H.grape.count}종·${H.grape.bottles}병` : `${H.grape.count}종`;
      const sep = `<span class="hsep" aria-hidden="true"> · </span>`;
      setHTML($('#highlights'),
        `<span class="hlsum">` +
        `<span class="hk">최다</span> <b>${esc(H.most.name)}</b><span class="hv">(${H.most.times}회)</span>` + sep +
        `<span class="hk">최고</span> <b>${esc(H.best.name)}</b><span class="hv">(${fmt(H.best.score)})</span>` + sep +
        `<span class="hk">최애</span> <b>${esc(H.grape.name)}</b><span class="hv">(${gq})</span>` +
        `</span>`);
    }
  }

  function renderPills() {
    const styleOrder = ['전체', '레드', '화이트', '스파클링', '로제'];
    const styleCls = { '레드': 'c-red', '화이트': 'c-white', '스파클링': 'c-spark', '로제': 'c-rose' };
    setHTML($('#stylePills'), styleOrder.map(s => {
      const n = s === '전체' ? META.n : ((META.styles || {})[s] || 0);
      const sw = s === '전체' ? '' : `<span class="sw"></span>`;
      return `<button class="pill ${styleCls[s] || ''}${state.style === s ? ' on' : ''}" data-style="${s}">${sw}${s} <span class="n">${n}</span></button>`;
    }).join('') + '<span class="gap"></span>');

    const countriesMap = META.countries || {};
    const countries = ['전체'].concat(Object.keys(countriesMap));
    setHTML($('#countryPills'), countries.map(c => {
      const n = c === '전체' ? META.n : countriesMap[c];
      const label = c === '전체' ? '국가 전체' : c;
      return `<button class="pill${state.country === c ? ' on' : ''}" data-country="${c}">${label} <span class="n">${n}</span></button>`;
    }).join(''));

    const yp = $('#yearPills');
    if (yp) {
      yp.innerHTML = `<span class="pilllabel" aria-hidden="true">시음 연도</span>` + YEARS.map(y =>
        `<button class="pill ypill${state.year === y.year ? ' on' : ''}" data-year="${y.year}" aria-pressed="${state.year === y.year}" title="${y.year}년에 마신 와인만 보기 — ${y.n}종 · ${y.bottles}병"><span class="y">${y.year}</span><span class="n">${y.n}종<i class="sep">·</i>${y.bottles}병</span></button>`
      ).join('');
    }
  }

  function updateFilterBadge() {
    let n = 0;
    if (state.style !== '전체') n++;
    if (state.country !== '전체') n++;
    if (state.year) n++;
    if (state.quick) n++;
    if (state.gem) n++;
    const b = $('#fcount');
    if (b) { b.textContent = n; b.hidden = n === 0; }
    toggleCls($('#filterToggle'), 'has', n > 0);
  }

  /* ---------------- 클러스터 바 ---------------- */
  function renderClusterBar() {
    const bar = $('#clusterBar');
    if (!bar) return;
    const hint = state.tab === 'grape'
      ? '점을 눌러 상세 보기 · 휠·핀치로 확대 · 칩으로 클러스터 확대'
      : '점을 눌러 상세 보기 · 휠·핀치로 확대 · 칩으로 구역 확대';
    if (state.tab === 'grape') {
      const items = [`<button class="pill${state.chip == null ? ' on' : ''}" data-chip=""><span class="sw" style="background:var(--faint)"></span>전체 <span class="n">${META.n}</span></button>`];
      CLUSTERS.forEach(c => {
        const on = state.chip === c.id;
        items.push(`<button class="pill${on ? ' on' : ''}" data-chip="${c.id}"><span class="sw sq" style="background:${c.color}"></span>${c.name} <span class="n">${c.n}</span></button>`);
      });
      bar.innerHTML = items.join('') + `<span class="barhint">${hint}</span>`;
    } else {
      const items = [`<button class="pill${state.chip == null ? ' on' : ''}" data-chip=""><span class="sw" style="background:var(--faint)"></span>전체 <span class="n">${META.n}</span></button>`];
      PRICE_CHIPS.forEach(c => {
        const n = WINES.filter(c.test).length;
        const on = state.chip === c.id;
        items.push(`<button class="pill${on ? ' on' : ''}" data-chip="${c.id}"><span class="sw sq" style="background:${c.color}"></span>${c.label} <span class="n">${n}</span></button>`);
      });
      bar.innerHTML = items.join('') + `<span class="barhint">${hint}</span>`;
    }
  }

  /* ---------------- SVG 유틸 ---------------- */
  function el(tag, attrs, parent) {
    const e = document.createElementNS(SVGNS, tag);
    if (attrs) for (const k in attrs) {
      if (k === 'text') e.textContent = attrs[k];
      else e.setAttribute(k, attrs[k]);
    }
    if (parent) parent.appendChild(e);
    return e;
  }

  /* ---------------- 라벨 배치: 밀집한 점부터 후보 위치를 탐색하는 그리디 ---------------- */
  function solveLabels(items, dotPts, obstacles, plot, compact, S) {
    const n = items.length;
    if (!n) return;
    S = S || 1;                       // 화면 1px 에 해당하는 월드 단위(확대 배율 보정)
    const gap = 3 * S;
    const dotR = (compact ? 5.0 : 6.0) * S;
    // 방향: 좌우(0) · 완만한 대각(4) · 가파른 대각(6) · 위아래(9) — 12방향
    const dirs = [
      { deg: 0, pen: 0 }, { deg: 180, pen: 0 },
      { deg: 30, pen: 4 }, { deg: -30, pen: 4 }, { deg: 150, pen: 4 }, { deg: -150, pen: 4 },
      { deg: 60, pen: 6 }, { deg: -60, pen: 6 }, { deg: 120, pen: 6 }, { deg: -120, pen: 6 },
      { deg: 90, pen: 9 }, { deg: -90, pen: 9 },
    ].map(d => {
      const a = d.deg * Math.PI / 180;
      return { k: 'a' + d.deg, ux: Math.cos(a), uy: Math.sin(a), pen: d.pen };
    });
    const steps = (compact ? [0, 9, 19, 30, 42, 56, 70] : [0, 9, 19, 30, 42, 56, 72, 90]).map(s => s * S);

    const candRect = (it, d, st) => {
      // 점 중심에서 방향 d 로 (7+st)만큼 떨어진 자리에 라벨 사각형의 가장자리를 붙인다
      const R = 7 * S + st;
      const support = Math.abs(d.ux) * it.w / 2 + Math.abs(d.uy) * it.h / 2;
      let cx = it.x + d.ux * (R + support) - it.w / 2;
      let cy = it.y + d.uy * (R + support) - it.h / 2;
      if (cx < plot.x0 + 2 * S) cx = plot.x0 + 2 * S;
      if (cx + it.w > plot.x1 - 2 * S) cx = plot.x1 - 2 * S - it.w;
      if (cy < plot.y0 + 2 * S) cy = plot.y0 + 2 * S;
      if (cy + it.h > plot.y1 - 2 * S) cy = plot.y1 - 2 * S - it.h;
      return { x: cx, y: cy, w: it.w, h: it.h };
    };

    const costOf = (it, c, placed) => {
      let cost = 0;
      // 라벨·장애물 겹침(간격 gap 포함) — 비용은 화면 px 기준으로 정규화
      for (let p = 0; p < placed.length; p++) {
        const o = placed[p];
        const ox = Math.min(c.x + c.w + gap, o.x + o.w) - Math.max(c.x - gap, o.x);
        if (ox <= 0) continue;
        const oy = Math.min(c.y + c.h + gap, o.y + o.h) - Math.max(c.y - gap, o.y);
        if (oy <= 0) continue;
        cost += (ox / S) * (oy / S) * 30 + 400;
      }
      for (let k = 0; k < obstacles.length; k++) {
        const o = obstacles[k];
        const ox = Math.min(c.x + c.w + gap, o.x + o.w) - Math.max(c.x - gap, o.x);
        if (ox <= 0) continue;
        const oy = Math.min(c.y + c.h + gap, o.y + o.h) - Math.max(c.y - gap, o.y);
        if (oy <= 0) continue;
        cost += (ox / S) * (oy / S) * 30 + 400;
      }
      // 다른 점 덮음 — 라벨이 붙지 않은 점까지 모두 피한다(모바일 대표 라벨 포함)
      for (let j = 0; j < dotPts.length; j++) {
        const d = dotPts[j];
        if (d.no === it.no) continue;
        const nx = Math.max(c.x, Math.min(d.x, c.x + c.w));
        const ny = Math.max(c.y, Math.min(d.y, c.y + c.h));
        const ddx = nx - d.x, ddy = ny - d.y;
        if (ddx * ddx + ddy * ddy < dotR * dotR) cost += 420;
      }
      // 점에서의 거리(가까울수록 좋음)
      const nx = Math.max(c.x, Math.min(it.x, c.x + c.w));
      const ny = Math.max(c.y, Math.min(it.y, c.y + c.h));
      cost += Math.hypot(nx - it.x, ny - it.y) / S * 1.2;
      return cost;
    };

    const densOf = it => {
      let c = 0;
      for (let j = 0; j < n; j++) {
        const o = items[j];
        if (o !== it && Math.abs(o.x - it.x) < 56 * S && Math.abs(o.y - it.y) < 38 * S) c++;
      }
      return c;
    };
    const order = items.slice().sort((a, b) => densOf(b) - densOf(a) || (a.x - b.x) || (a.no - b.no));

    const bestFor = (it, others) => {
      let best = null, bestScore = Infinity, bestBase = Infinity;
      for (const d of dirs) {
        for (const st of steps) {
          const c = candRect(it, d, st);
          const base = costOf(it, c, others);
          const score = base + d.pen + (st / S) * 0.25;
          if (score < bestScore) { bestScore = score; bestBase = base; best = c; }
        }
      }
      return { rect: best, base: bestBase, score: bestScore };
    };

    // 1) 밀집한 점부터 그리디 배치
    const placed = [];
    order.forEach(it => {
      const { rect } = bestFor(it, placed);
      placed.push(rect);
    });
    // 2) 겹침이 남은 라벨만 다시 맡김 — 엄격히 좋아질 때만 옮기고, 더 이상 변하지 않을 때까지 반복
    for (let pass = 0; pass < 40; pass++) {
      let moved = 0;
      for (let k = 0; k < order.length; k++) {
        const it = order[k];
        const others = placed.filter((p, j) => j !== k);
        const curBase = costOf(it, placed[k], others);
        if (curBase <= 0.5) continue;
        const { rect, base } = bestFor(it, others);
        if (base < curBase - 0.01) { placed[k] = rect; moved++; }
      }
      if (!moved) break;
    }
    order.forEach((it, k) => { it.lx = placed[k].x; it.ly = placed[k].y; it._rect = placed[k]; });
  }

  function diagLabels(items, dotPts, obstacles, plot, compact, S) {
    S = S || 1;
    let ll = 0, lo = 0, ld = 0, oob = 0;
    const pairs = [];
    const n = items.length;
    const coverR = (compact ? 4.2 : 4.8) * S;
    for (let i = 0; i < n; i++) {
      const a = items[i];
      if (a.lx < plot.x0 - 0.5 * S || a.lx + a.w > plot.x1 + 0.5 * S || a.ly < plot.y0 - 0.5 * S || a.ly + a.h > plot.y1 + 0.5 * S) oob++;
      for (let j = i + 1; j < n; j++) {
        const b = items[j];
        if (a.lx < b.lx + b.w - 0.5 * S && b.lx < a.lx + a.w - 0.5 * S && a.ly < b.ly + b.h - 0.5 * S && b.ly < a.ly + a.h - 0.5 * S) { ll++; pairs.push([a.no, b.no]); }
      }
      for (const o of obstacles) {
        if (a.lx < o.x + o.w - 1 * S && o.x < a.lx + a.w - 1 * S && a.ly < o.y + o.h - 1 * S && o.y < a.ly + a.h - 1 * S) lo++;
      }
      for (let j = 0; j < dotPts.length; j++) {
        const d = dotPts[j];
        if (d.no === a.no) continue;
        const nx = Math.max(a.lx, Math.min(d.x, a.lx + a.w));
        const ny = Math.max(a.ly, Math.min(d.y, a.ly + a.h));
        if ((nx - d.x) ** 2 + (ny - d.y) ** 2 < coverR * coverR) ld++;
      }
    }
    return { labels: n, labelLabelOverlaps: ll, pairs, labelObstacleOverlaps: lo, labelsCoveringDots: ld, outOfBounds: oob };
  }

  /* ---------------- 확대·이동 도우미 ---------------- */
  const clampN = (n, a, b) => Math.max(a, Math.min(b, n));
  const zoomScale = k => Math.min(1.22, Math.pow(k, 0.16));   // 확대할 때 글씨는 이만큼만 살짝 키운다(화면 px 배율)

  function clampView(v, plot) {
    v.k = clampN(v.k, 1, KMAX);
    const pw = plot.x1 - plot.x0, ph = plot.y1 - plot.y0;
    const vw = pw / v.k, vh = ph / v.k;
    v.vx = clampN(v.vx, plot.x0, plot.x1 - vw);
    v.vy = clampN(v.vy, plot.y0, plot.y1 - vh);
    return v;
  }
  function fitTarget() { return { k: 1, vx: viewPlot.x0, vy: viewPlot.y0 }; }
  function cancelAnim() { if (anim) { cancelAnimationFrame(anim.raf); anim = null; } }
  function clearResolve() { if (resolveTimer) { clearTimeout(resolveTimer); resolveTimer = null; } }
  function scheduleResolve(delay) {
    clearResolve();
    resolveTimer = setTimeout(() => { resolveTimer = null; if (state.view === 'map') renderMap(); }, delay == null ? 130 : delay);
  }

  // 보이는 그대로 갱신(저비용): 월드 변환·글씨 배율·점 크기·눈금 위치. 라벨 재계산은 renderMap() 이 맡는다.
  function applyView() {
    const svg = $('#svg');
    const wrap = $('#mapwrap');
    if (!svg || !viewPlot) return;
    const plot = viewPlot;
    const k = view.k, vx = view.vx, vy = view.vy;
    const u = zoomScale(k) / k;
    svg.style.setProperty('--u', u.toFixed(5));
    const world = svg.querySelector('.world');
    if (world) world.setAttribute('transform', `translate(${(plot.x0 - vx * k).toFixed(2)} ${(plot.y0 - vy * k).toFixed(2)}) scale(${k.toFixed(4)})`);
    svg.querySelectorAll('[data-rb]').forEach(c => c.setAttribute('r', (Number(c.getAttribute('data-rb')) * u).toFixed(2)));
    tickXEls.forEach(t => {
      const sx = plot.x0 + (t.wx - vx) * k;
      const on = sx >= plot.x0 - 0.01 && sx <= plot.x1 + 0.01;
      t.line.style.display = on ? '' : 'none';
      t.txt.style.display = on ? '' : 'none';
      if (on) {
        t.line.setAttribute('x1', sx.toFixed(1));
        t.line.setAttribute('x2', sx.toFixed(1));
        t.txt.setAttribute('x', sx.toFixed(1));
      }
    });
    tickYEls.forEach(t => {
      const sy = plot.y0 + (t.wy - vy) * k;
      const on = sy >= plot.y0 - 0.01 && sy <= plot.y1 + 0.01;
      t.line.style.display = on ? '' : 'none';
      t.txt.style.display = on ? '' : 'none';
      if (on) {
        t.line.setAttribute('y1', sy.toFixed(1));
        t.line.setAttribute('y2', sy.toFixed(1));
        t.txt.setAttribute('y', (sy + 3.5).toFixed(1));
      }
    });
    if (wrap) wrap.classList.toggle('zoomed', k > 1.02);
    const zin = $('#zin'), zout = $('#zout');
    if (zin) zin.disabled = k >= KMAX - 1e-4;
    if (zout) zout.disabled = k <= 1 + 1e-4;
  }

  // 부드러운 확대·포커스(칩·리셋·+/− 버튼). 이동 중에는 applyView 로만 그리고, 끝나면 라벨을 다시 푼다.
  function animateView(target, dur, done) {
    cancelAnim(); clearResolve();
    if (!viewPlot) return;
    const plot = viewPlot;
    const to = clampView({ k: target.k, vx: target.vx, vy: target.vy }, plot);
    dur = dur == null ? 420 : dur;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) dur = 0;
    if (dur <= 0) {
      view.k = to.k; view.vx = to.vx; view.vy = to.vy;
      applyView(); renderMap(); if (done) done();
      return;
    }
    const pw = plot.x1 - plot.x0, ph = plot.y1 - plot.y0;
    const from = { k: view.k, vx: view.vx, vy: view.vy };
    const L0 = Math.log(from.k), L1 = Math.log(to.k);
    const c0 = { x: from.vx + pw / (2 * from.k), y: from.vy + ph / (2 * from.k) };
    const c1 = { x: to.vx + pw / (2 * to.k), y: to.vy + ph / (2 * to.k) };
    const t0 = performance.now();
    const step = now => {
      const p = Math.min(1, (now - t0) / dur);
      const e = 1 - Math.pow(1 - p, 3);
      view.k = Math.exp(L0 + (L1 - L0) * e);
      const cx = c0.x + (c1.x - c0.x) * e, cy = c0.y + (c1.y - c0.y) * e;
      view.vx = cx - pw / (2 * view.k); view.vy = cy - ph / (2 * view.k);
      clampView(view, plot);
      applyView();
      if (p < 1) anim = { raf: requestAnimationFrame(step) };
      else { anim = null; renderMap(); if (done) done(); }
    };
    anim = { raf: requestAnimationFrame(step) };
  }

  // 화면의 한 점(px,py — mapwrap 기준)을 중심으로 배율 factor 만큼 확대·축소
  function zoomAtScreen(px, py, factor, animate) {
    if (!viewPlot) return;
    const plot = viewPlot;
    const k0 = view.k;
    const k2 = clampN(k0 * factor, 1, KMAX);
    if (Math.abs(k2 - k0) < 0.002) return;
    const wx = view.vx + (px - plot.x0) / k0;
    const wy = view.vy + (py - plot.y0) / k0;
    const vx = wx - (px - plot.x0) / k2;
    const vy = wy - (py - plot.y0) / k2;
    if (animate) { animateView({ k: k2, vx, vy }, 220); return; }
    cancelAnim();
    view.k = k2; view.vx = vx; view.vy = vy;
    clampView(view, plot);
    applyView();
  }

  // 와인 점들이 화면에 잘 들어오도록 그 묶음의 외접 사각형에 맞춰 확대·포커스
  function focusDots(pts, opts) {
    if (!viewPlot || !pts || !pts.length) { animateView(fitTarget(), 380); return; }
    opts = opts || {};
    const plot = viewPlot;
    const pw = plot.x1 - plot.x0, ph = plot.y1 - plot.y0;
    let minx = Infinity, maxx = -Infinity, miny = Infinity, maxy = -Infinity;
    pts.forEach(p => {
      if (p.x < minx) minx = p.x; if (p.x > maxx) maxx = p.x;
      if (p.y < miny) miny = p.y; if (p.y > maxy) maxy = p.y;
    });
    const comp = !!(lastLayout && lastLayout.compact);
    const padS = opts.pad != null ? opts.pad : (comp ? 20 : 68);   // 화면 px 여백(라벨 자리)
    const bw = Math.max(8, maxx - minx), bh = Math.max(8, maxy - miny);
    let k = Math.min((pw - padS * 2) / bw, (ph - padS * 2) / bh);
    k = clampN(k, 1, opts.maxK || 3.4);
    if (k < 1.18) k = 1;
    const cx = (minx + maxx) / 2, cy = (miny + maxy) / 2;
    const vx = cx - pw / (2 * k), vy = cy - ph / (2 * k);
    animateView(clampView({ k, vx, vy }, plot), 420);
  }

  // 필터(★ 4.0점 이상 · ◆ 숨은 보석 · 칩)가 켜지면 그 와인들에 맞춰 확대, 모두 꺼지면 전체 보기로 복귀
  function autoFocusForFilters() {
    if (state.view !== 'map' || !viewPlot || !lastDots) return;
    const active = state.quick || state.gem || state.chip;
    if (!active) { animateView(fitTarget(), 380); return; }
    const pts = [];
    WINES.forEach(w => { if (matches(w, true)) { const d = lastDots.get(w.no); if (d) pts.push(d); } });
    if (!pts.length) { animateView(fitTarget(), 380); return; }
    focusDots(pts);
  }

  /* ---------------- 지도 렌더 ---------------- */
  let lastLayout = null;

  // 상단 헤더·통계·탭·필터 아래 남은 실제 뷰포트 높이에 맞춰 지도 높이를 맞춘다
  // (지도 아래 클러스터 칩 바·범례 안내까지 스크롤 없이 한 화면에 들어오게 — books/index.html 의 fitMapHeight 와 같은 방식).
  // 창이 낮거나 폭이 좁을수록 상단이 여러 줄로 늘어나므로 매 렌더 전에 다시 잰다.
  function fitMapHeight() {
    const wrap = $('#mapwrap');
    if (!wrap) return;
    const rect = wrap.getBoundingClientRect();
    const docTop = rect.top + (window.pageYOffset || document.documentElement.scrollTop || 0);
    const bar = $('#clusterBar'), hint = $('#hintLine');
    let reserve = 8;
    if (bar) reserve += bar.offsetHeight + 6;
    if (hint && getComputedStyle(hint).display !== 'none') reserve += hint.offsetHeight;
    const narrow = (window.innerWidth || 0) <= 720;
    const maxH = narrow ? 640 : 660;
    const minH = narrow ? 280 : 340;
    const avail = Math.round((window.innerHeight || 0) - docTop - reserve);
    const h = Math.max(minH, Math.min(avail, maxH));
    wrap.style.minHeight = '0';
    wrap.style.height = h + 'px';
  }

  function renderMap() {
    fitMapHeight();
    const wrap = $('#mapwrap'), svg = $('#svg');
    if (!wrap || !svg) return;          // 캐시된 옛 HTML 에 지도 컨테이너가 없으면 건너뛴다
    const W = Math.max(280, Math.round(wrap.clientWidth));
    const H = Math.max(280, Math.round(wrap.clientHeight));
    const compact = W < 640;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.innerHTML = '';
    const isGrape = state.tab === 'grape';
    const m = compact ? { l: 36, r: 8, t: 24, b: 42 } : { l: 64, r: 20, t: 26, b: 52 };
    const plot = { x0: m.l, y0: m.t, x1: W - m.r, y1: H - m.b };

    // 컨테이너 크기·탭이 바뀌면 시야를 새 프레임에 맞춘다(확대 중이면 보던 중심을 유지)
    const prev = lastFrame;
    if (prev && prev.tab === state.tab && (prev.W !== W || prev.H !== H)) {
      if (view.k > 1.001) {
        const ofx = (view.vx + (prev.plot.x1 - prev.plot.x0) / view.k / 2 - prev.plot.x0) / (prev.plot.x1 - prev.plot.x0);
        const ofy = (view.vy + (prev.plot.y1 - prev.plot.y0) / view.k / 2 - prev.plot.y0) / (prev.plot.y1 - prev.plot.y0);
        view.vx = plot.x0 + ofx * (plot.x1 - plot.x0) - (plot.x1 - plot.x0) / view.k / 2;
        view.vy = plot.y0 + ofy * (plot.y1 - plot.y0) - (plot.y1 - plot.y0) / view.k / 2;
      } else {
        view.vx = plot.x0; view.vy = plot.y0;
      }
    }
    clampView(view, plot);
    viewPlot = plot;
    const k = view.k;
    const zoomed = k > 1.02;
    const zs = zoomScale(k);
    const u = zs / k;                       // 화면 1px → 월드 단위
    svg.style.setProperty('--u', u.toFixed(5));
    wrap.classList.toggle('compact', compact);
    wrap.classList.toggle('zoomed', zoomed);
    // 지금 보이는 월드 영역(플롯 프레임 안)
    const vp0 = {
      x0: Math.max(plot.x0, view.vx), y0: Math.max(plot.y0, view.vy),
      x1: Math.min(plot.x1, view.vx + (plot.x1 - plot.x0) / k),
      y1: Math.min(plot.y1, view.vy + (plot.y1 - plot.y0) / k),
    };
    const inView = p => p.x >= vp0.x0 - 0.5 && p.x <= vp0.x1 + 0.5 && p.y >= vp0.y0 - 0.5 && p.y <= vp0.y1 + 0.5;
    const scr2world = (sx, sy, sw, sh) => ({ x: view.vx + (sx - plot.x0) / k, y: view.vy + (sy - plot.y0) / k, w: sw / k, h: sh / k });

    const fontPx = compact ? 10 : 10.5;
    const labelH = compact ? 12.5 : 14;
    const font = `500 ${fontPx * u}px "SUIT Variable", SUIT, system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif`;
    const defs = el('defs', null, svg);
    // 플롯 프레임(화면 고정) 바깥으로 그려지지 않게 자르는 클립
    const wclip = el('clipPath', { id: 'wclip' }, defs);
    el('rect', { x: plot.x0, y: plot.y0, width: plot.x1 - plot.x0, height: plot.y1 - plot.y0 }, wclip);

    let xOf, yOf, xticks, yticks, xTickFmt = v => v, yTickFmt = v => v;
    let blobs = [], clusterLabels = [], dots = new Map();

    if (isGrape) {
      const padX = compact ? 40 : 104;
      const padY = compact ? 46 : 58;
      xOf = tb => plot.x0 + padX + ((tb - 1) / 4) * (plot.x1 - plot.x0 - 2 * padX);
      yOf = fr => plot.y0 + padY + ((5 - fr) / 2) * (plot.y1 - plot.y0 - 2 * padY);
      xticks = [1, 2, 3, 4, 5];
      yticks = [5, 4, 3];

      // 점 배치: (탄닌·바디, 과실 풍미) 칸마다 황금각 나선으로 흩뿌림
      const cells = new Map();
      WINES.forEach(w => {
        const kk = w.tb + '_' + w.fruit;
        if (!cells.has(kk)) cells.set(kk, []);
        cells.get(kk).push(w);
      });
      const sx = xOf(2) - xOf(1), sy = yOf(4) - yOf(3);
      cells.forEach((list, kk) => {
        const parts = kk.split('_').map(Number);
        const tb = parts[0], fr = parts[1];
        const cx = xOf(tb), cy = yOf(fr), n = list.length;
        const rx = Math.min(24 * Math.sqrt(n), sx * 0.50);
        const ry = Math.min((compact ? 12.5 : 13.5) * Math.sqrt(n), Math.abs(sy) * 0.48);
        list.sort((a, b) => ((b.featured ? 1 : 0) - (a.featured ? 1 : 0)) || (a.no - b.no));
        const phase = ((tb * 37 + fr * 53) % 360) * Math.PI / 180;
        list.forEach((w, i) => {
          const r = Math.sqrt((i + 0.55) / n);
          const th = i * 2.399963 + phase;
          dots.set(w.no, { x: cx + rx * r * Math.cos(th), y: cy + ry * r * Math.sin(th) });
        });
      });

      // 클러스터 배경 영역 + 이름 (글씨·여백은 u 로 보정)
      CLUSTERS.forEach((c, ci) => {
        const pts = c.nos.map(no => dots.get(no)).filter(Boolean);
        const minx = Math.min(...pts.map(p => p.x)), maxx = Math.max(...pts.map(p => p.x));
        const miny = Math.min(...pts.map(p => p.y)), maxy = Math.max(...pts.map(p => p.y));
        const padx = compact ? 12 : 24, pady = compact ? 10 : 20;
        const bcx = (minx + maxx) / 2, bcy = (miny + maxy) / 2;
        const brx = (maxx - minx) / 2 + padx, bry = (maxy - miny) / 2 + pady;
        blobs.push({ cx: bcx, cy: bcy, rx: brx, ry: bry, color: c.color });

        const nameText = c.name;
        const subText = compact ? `${c.n}종` : `${c.n}종 · ${c.sub}`;
        const fsName = (compact ? 11 : 12.5) * u;
        const fsSub = (compact ? 9.5 : 10.5) * u;
        const nw = measure(nameText, `700 ${fsName}px "SUIT Variable", SUIT, system-ui, sans-serif`);
        const sw2 = measure(subText, `400 ${fsSub}px "SUIT Variable", SUIT, system-ui, sans-serif`);
        const bw = Math.max(nw, sw2) + 4 * u;
        let lx = bcx - brx * 0.95;
        if (lx + bw > plot.x1 - 2 * u) lx = plot.x1 - bw - 2 * u;
        if (lx < plot.x0 + 2 * u) lx = plot.x0 + 2 * u;
        let lyName = bcy - bry - 24 * u;   // 이름 기준선
        let lySub = lyName + (compact ? 12 : 14) * u;
        let below = false;
        if (lyName - 12 * u < plot.y0 + 12 * u) { // 위 공간이 없으면 아래에
          below = true;
          lyName = bcy + bry + 22 * u;
          lySub = lyName + (compact ? 12 : 14) * u;
          if (lySub > plot.y1 - 2 * u) { lyName = bcy - bry + 20 * u; lySub = lyName + 14 * u; below = false; }
        }
        clusterLabels.push({ x: lx, yName: lyName, ySub: lySub, name: nameText, sub: subText, color: c.color, below, w: bw, h: (compact ? 24 : 28) * u });
      });
    } else {
      // 가격 · 만족도 맵
      // X축: ≤1만원 ~ 5만원+ 클램프 + 구간별 비선형 스케일(1~3만원 밀집 구간을 넓게 펌)
      const yMin = 2.42, yMax = 5.06;
      const X_STOPS = [[1, 0.045], [1.5, 0.135], [2, 0.295], [2.5, 0.445], [3, 0.57], [4, 0.755], [5, 0.955]];
      const clampPrice = p => Math.max(1, Math.min(5, p));
      const xFrac = p => {
        const q = clampPrice(p);
        for (let i = 1; i < X_STOPS.length; i++) {
          if (q <= X_STOPS[i][0]) {
            const a0 = X_STOPS[i - 1][0], f0 = X_STOPS[i - 1][1], a1 = X_STOPS[i][0], f1 = X_STOPS[i][1];
            return f0 + (f1 - f0) * ((q - a0) / (a1 - a0));
          }
        }
        return X_STOPS[X_STOPS.length - 1][1];
      };
      window.__winePriceScale = { clampPrice, xFrac };
      xOf = p => plot.x0 + xFrac(p) * (plot.x1 - plot.x0);
      yOf = s => plot.y0 + (1 - (s - yMin) / (yMax - yMin)) * (plot.y1 - plot.y0);
      xticks = [1, 1.5, 2, 2.5, 3, 4, 5];
      xTickFmt = v => v === 1 ? '≤1' : v === 5 ? '5만+' : String(v);
      yticks = [2.5, 3.0, 3.5, 4.0, 4.5, 5.0];
      yTickFmt = v => v.toFixed(1);

      // 같은 (구매가, 평점) 중복점은 작게 흩어 놓기 (클램프 후 같은 X가 되는 점끼리 묶음)
      const groups = new Map();
      WINES.forEach(w => {
        const kk = clampPrice(w.price_used) + '_' + w.myscore;
        if (!groups.has(kk)) groups.set(kk, []);
        groups.get(kk).push(w);
      });
      groups.forEach(list => {
        const n = list.length;
        list.forEach((w, i) => {
          const ang = (2 * Math.PI * i) / Math.max(n, 1) + (w.no * 0.7);
          const rad = n > 1 ? (compact ? 2.6 : 3.5) : 0;
          dots.set(w.no, { x: xOf(w.price_used) + Math.cos(ang) * rad, y: yOf(w.myscore) + Math.sin(ang) * rad });
        });
      });
    }

    /* ---- 레이어: 화면 고정 클립 안의 월드(확대·이동에 따라 변환) ---- */
    const viewport = el('g', { class: 'viewport', 'clip-path': 'url(#wclip)' }, svg);
    const world = el('g', {
      class: 'world',
      transform: `translate(${(plot.x0 - view.vx * k).toFixed(2)} ${(plot.y0 - view.vy * k).toFixed(2)}) scale(${k.toFixed(4)})`,
    }, viewport);

    /* ---- 배경(클러스터 영역) ---- */
    if (isGrape) {
      const dark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
      const g = el('g', { class: 'blobs' }, world);
      blobs.forEach((b, i) => {
        const id = 'bgrad' + i;
        const grad = el('radialGradient', { id, cx: '50%', cy: '50%', r: '50%' }, defs);
        el('stop', { offset: '0%', 'stop-color': b.color, 'stop-opacity': dark ? 0.26 : 0.22 }, grad);
        el('stop', { offset: '55%', 'stop-color': b.color, 'stop-opacity': dark ? 0.12 : 0.10 }, grad);
        el('stop', { offset: '100%', 'stop-color': b.color, 'stop-opacity': 0 }, grad);
        el('ellipse', { cx: b.cx.toFixed(1), cy: b.cy.toFixed(1), rx: b.rx.toFixed(1), ry: b.ry.toFixed(1), fill: `url(#${id})` }, g);
      });
    }

    /* ---- 격자(월드): 눈금선은 내용과 함께 움직이고, 눈금 숫자는 화면 고정 축에 붙는다 ---- */
    const gg = el('g', { class: 'grid' }, world);
    xticks.forEach(v => {
      const x = xOf(v);
      el('line', { class: 'grid-line', x1: x, y1: plot.y0, x2: x, y2: plot.y1 }, gg);
    });
    yticks.forEach(v => {
      const y = yOf(v);
      el('line', { class: 'grid-line', x1: plot.x0, y1: y, x2: plot.x1, y2: y }, gg);
    });

    /* ---- 가격 맵: 가성비 추천 구역 · 평균선 (월드) ---- */
    if (!isGrape) {
      // 가성비 추천 구역 — 포도 품종 맵 클러스터와 같은 은은한 방사형 할로(radial halo)
      const zx1 = xOf(2.5), zy0 = plot.y0, zy1 = yOf(4.0);
      const darkZ = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
      const goodHex = (getComputedStyle(document.documentElement).getPropertyValue('--c-good') || '').trim() || '#6fbb7d';
      const zgrad = el('radialGradient', { id: 'zgrad', cx: '50%', cy: '50%', r: '50%' }, defs);
      el('stop', { offset: '0%', 'stop-color': goodHex, 'stop-opacity': darkZ ? 0.30 : 0.26 }, zgrad);
      el('stop', { offset: '55%', 'stop-color': goodHex, 'stop-opacity': darkZ ? 0.14 : 0.12 }, zgrad);
      el('stop', { offset: '100%', 'stop-color': goodHex, 'stop-opacity': 0 }, zgrad);
      const zclip = el('clipPath', { id: 'zclip' }, defs);
      el('rect', { x: plot.x0, y: plot.y0, width: plot.x1 - plot.x0, height: plot.y1 - plot.y0 }, zclip);
      const zg = el('g', { class: 'zone', 'clip-path': 'url(#zclip)' }, world);
      const zcx = (plot.x0 + zx1) / 2, zcy = (zy0 + zy1) / 2;
      el('ellipse', { cx: zcx.toFixed(1), cy: zcy.toFixed(1), rx: ((zx1 - plot.x0) * 0.68).toFixed(1), ry: ((zy1 - zy0) * 0.68).toFixed(1), fill: 'url(#zgrad)' }, zg);
      el('text', { x: plot.x0 + 12 * u, y: zy0 + (compact ? 19 : 21) * u, fill: 'var(--c-good-ink)', 'font-size': (compact ? 12 : 13) * u, 'font-weight': 700, text: '가성비 추천' }, zg);
      el('text', { x: plot.x0 + 12 * u, y: zy0 + (compact ? 33 : 38) * u, fill: 'var(--muted)', 'font-size': (compact ? 9 : 10.5) * u, text: (compact ? '≤2.5만 · 4.0점+' : `2.5만원 이하 · 4.0점 이상 · ${META.value.length}종`) }, zg);
      // 평균선
      const ag = el('g', { class: 'avglines' }, world);
      const ax = xOf(META.avg_paid), ay = yOf(META.my_avg);
      el('line', { x1: ax, y1: plot.y0, x2: ax, y2: plot.y1, stroke: 'var(--accent)', 'stroke-width': 1 * u, 'stroke-dasharray': `${3 * u} ${5 * u}`, opacity: .55 }, ag);
      el('line', { x1: plot.x0, y1: ay, x2: plot.x1, y2: ay, stroke: 'var(--accent)', 'stroke-width': 1 * u, 'stroke-dasharray': `${3 * u} ${5 * u}`, opacity: .55 }, ag);
      if (!compact) {
        el('text', { x: ax + 4 * u, y: plot.y1 - 5 * u, fill: 'var(--faint)', 'font-size': 10 * u, text: `평균 구매가 ${META.avg_paid}만원` }, ag);
        el('text', { x: plot.x1 - 4 * u, y: ay - 4 * u, fill: 'var(--faint)', 'font-size': 10 * u, 'text-anchor': 'end', text: `내 평점 평균 ${META.my_avg}` }, ag);
      }
    }

    /* ---- 클러스터 이름 (월드) ---- */
    if (isGrape) {
      const cg = el('g', { class: 'clabels' }, world);
      clusterLabels.forEach(c => {
        el('text', { class: 'clabel-name', x: c.x, y: c.yName, fill: c.color, text: c.name }, cg);
        el('text', { class: 'clabel-sub', x: c.x, y: c.ySub, text: c.sub }, cg);
      });
    }

    /* ---- 라벨 풀이: 지금 보이는 영역(vp0) 안의 점만, 확대하면 모두 ---- */
    const items = [];
    const obstacles = [];
    if (isGrape) {
      clusterLabels.forEach(c => {
        const o = { x: c.x - 2 * u, y: c.yName - (compact ? 11 : 13) * u, w: c.w, h: c.h };
        if (o.x < vp0.x1 && o.x + o.w > vp0.x0 && o.y < vp0.y1 && o.y + o.h > vp0.y0) obstacles.push(o);
      });
      // 화면 고정 축 설명이 플롯 안쪽으로 걸치는 부분 — 라벨이 축 설명 글자 위에 깔리지 않게
      obstacles.push(scr2world(compact ? 4 : 8, plot.y0 - 3, compact ? 92 : 104, compact ? 16 : 17));
      obstacles.push(scr2world(compact ? 4 : 8, plot.y1 - 19, compact ? 98 : 112, 17));
    }
    if (!compact) obstacles.push(scr2world(W - 285, 6, 279, 34));   // 우상단 범례(화면 고정) 자리
    // 우하단 확대·이동 버튼(화면 고정) 자리 — 라벨이 버튼 밑에 깔리지 않게
    const hudEl = $('#mapHud');
    if (hudEl) {
      const hr = hudEl.getBoundingClientRect(), wr = wrap.getBoundingClientRect();
      if (hr.width > 0) {
        const o = scr2world(hr.left - wr.left - 4, hr.top - wr.top - 4, hr.width + 8, hr.height + 8);
        if (o.x < vp0.x1 && o.x + o.w > vp0.x0 && o.y < vp0.y1 && o.y + o.h > vp0.y0) obstacles.push(o);
      }
    }
    if (!isGrape) {
      // 가성비 추천 구역 제목 자리
      obstacles.push({ x: plot.x0 + 8 * u, y: plot.y0 + 4 * u, w: (compact ? 92 : 170) * u, h: (compact ? 34 : 40) * u });
    }
    if (!compact && !isGrape) {
      // 평균선 캡션 자리
      obstacles.push({ x: xOf(META.avg_paid) + 2 * u, y: plot.y1 - 18 * u, w: 112 * u, h: 17 * u });
      obstacles.push({ x: plot.x1 - 108 * u, y: yOf(META.my_avg) - 18 * u, w: 108 * u, h: 17 * u });
    }
    const visibleNo = new Set();
    const inViewMatched = [];
    WINES.forEach(w => {
      const ok = matches(w, true);
      if (ok) visibleNo.add(w.no);
      if (!ok) return;
      const d = dots.get(w.no);
      if (inView(d)) inViewMatched.push(w);
    });
    const visibleMatched = inViewMatched.length;
    // 모바일 1× 전체 보기는 대표(featured) 12종만. 확대하면 보이는 와인 모두, 또는 숨은 보석·칩 필터처럼
    // 좁혀진 묶음(≤13종)이면 1× 에서도 이름을 전부 붙인다.
    const narrowFilter = !!(state.quick || state.gem || state.chip || state.year);
    const showAll = compact ? (k >= ZOOM_LABELS_MIN_K || (narrowFilter && visibleMatched <= 16)) : true;
    inViewMatched.forEach(w => {
      if (!(showAll || w.featured)) return;
      const d = dots.get(w.no);
      const text = w.short + (!isGrape && w.price_is_ref ? ' ○' : '');
      const wd = measure(text, font) + 3 * u;
      items.push({ no: w.no, x: d.x, y: d.y, w: wd, h: labelH * u, text });
    });
    const dotPts = [];
    dots.forEach((p, no) => { if (inView(p)) dotPts.push({ no, x: p.x, y: p.y }); });
    solveLabels(items, dotPts, obstacles, vp0, compact, u);
    const itemByNo = new Map(items.map(it => [it.no, it]));
    lastDots = dots;
    lastLayout = {
      W, H, compact, k, zoomed, showAll, visibleMatched, renderedLabels: items.length,
      hiddenLabels: visibleMatched - items.length,
      diag: diagLabels(items, dotPts, obstacles, vp0, compact, u),
    };

    /* ---- 리더선 + 와인 점·라벨 (월드) ---- */
    const lg = el('g', { class: 'leaders' }, world);
    const wg = el('g', { class: 'wines' }, world);
    // draw order: matched first (labels visible), then dim
    const ordered = WINES.slice().sort((a, b) => (visibleNo.has(a.no) ? 0 : 1) - (visibleNo.has(b.no) ? 0 : 1) || a.no - b.no);
    const dotRb = compact ? 3.4 : 4;
    const hitRb = compact ? 11 : 10;
    ordered.forEach(w => {
      const d = dots.get(w.no);
      const it = itemByNo.get(w.no);
      const cls = ['wine', STYLE_CLASS[w.main_style] || ''];
      if (w.featured) cls.push('feat');
      if (!isGrape && w.price_is_ref) cls.push('ref');
      if (!visibleNo.has(w.no)) cls.push('dim');
      const g = el('g', { class: cls.join(' '), 'data-no': w.no }, wg);
      let nx = d.x, ny = d.y;
      if (it) {
        nx = Math.max(it.lx, Math.min(d.x, it.lx + it.w));
        ny = Math.max(it.ly, Math.min(d.y, it.ly + it.h));
        const dist = Math.hypot(nx - d.x, ny - d.y);
        if (dist > 8.5 * u) {
          el('line', { class: 'lead', x1: d.x.toFixed(1), y1: d.y.toFixed(1), x2: nx.toFixed(1), y2: ny.toFixed(1) }, lg);
        }
      }
      el('circle', { class: 'hit', cx: d.x.toFixed(1), cy: d.y.toFixed(1), r: (hitRb * u).toFixed(2), 'data-rb': hitRb }, g);
      el('circle', { class: 'dot', cx: d.x.toFixed(1), cy: d.y.toFixed(1), r: (dotRb * u).toFixed(2), 'data-rb': dotRb }, g);
      if (it) {
        el('text', { class: 'lbl', x: it.lx.toFixed(1), y: (it.ly + (compact ? 9.5 : 11) * u).toFixed(2), text: it.text }, g);
      }
    });

    /* ---- 축 (화면 고정): 확대·이동 중에도 눈금 숫자·축 설명이 프레임에 붙어 있어 현재 위치를 읽기 쉽다 ---- */
    const axisY = el('g', { class: 'axes' }, svg);
    tickXEls = []; tickYEls = [];
    xticks.forEach(v => {
      const wx = xOf(v);
      const line = el('line', { class: 'axis-line', x1: 0, y1: plot.y1, x2: 0, y2: plot.y1 + 4, 'stroke-opacity': '.7' }, axisY);
      const txt = el('text', { class: 'axis-tick', x: 0, y: plot.y1 + (compact ? 14 : 17), 'text-anchor': 'middle', text: xTickFmt(v) }, axisY);
      tickXEls.push({ wx, line, txt });
    });
    yticks.forEach(v => {
      const wy = yOf(v);
      const line = el('line', { class: 'axis-line', x1: plot.x0 - 4, y1: 0, x2: plot.x0, y2: 0, 'stroke-opacity': '.7' }, axisY);
      const txt = el('text', { class: 'axis-tick', x: plot.x0 - 7, y: 0, 'text-anchor': 'end', text: yTickFmt(v) }, axisY);
      tickYEls.push({ wy, line, txt });
    });
    // 축 테두리(왼·아래)
    el('line', { class: 'axis-line', x1: plot.x0, y1: plot.y0 - 6, x2: plot.x0, y2: plot.y1, 'stroke-opacity': '.55' }, axisY);
    el('line', { class: 'axis-line', x1: plot.x0, y1: plot.y1, x2: plot.x1, y2: plot.y1, 'stroke-opacity': '.55' }, axisY);
    if (isGrape) {
      el('text', { class: 'axis-end', x: compact ? 8 : 12, y: plot.y0 + 8, text: '진한 과실 풍미 ↑' }, axisY);
      el('text', { class: 'axis-end', x: compact ? 8 : 12, y: plot.y1 - 6, text: '은은함 · 미네랄 ↓' }, axisY);
      el('text', { class: 'axis-end', x: plot.x0, y: plot.y1 + (compact ? 30 : 37), text: '← 가벼움 · 산뜻함' }, axisY);
      el('text', { class: 'axis-end', x: plot.x1, y: plot.y1 + (compact ? 30 : 37), 'text-anchor': 'end', text: '묵직함 · 탄닌감 →' }, axisY);
    } else {
      el('text', { class: 'axis-end', x: compact ? 8 : 12, y: plot.y0 - 9, text: '내 평점 ↑' }, axisY);
      el('text', { class: 'axis-end', x: plot.x1, y: plot.y1 + (compact ? 30 : 37), 'text-anchor': 'end', text: '구매가 (만원) →' }, axisY);
    }

    /* ---- 범례 ---- */
    const lgEl = $('#mapLegend');
    const legendItems = [
      `<span class="lg"><i class="dot red"></i>레드</span>`,
      `<span class="lg"><i class="dot white"></i>화이트</span>`,
      `<span class="lg"><i class="dot spark"></i>스파클링</span>`,
      `<span class="lg"><i class="dot rose"></i>로제</span>`,
    ];
    if (!isGrape) legendItems.push(`<span class="lg"><i class="dot ref"></i>참고가 기준</span>`);
    setHTML(lgEl, legendItems.join(''));

    lastFrame = { W, H, compact, tab: state.tab, plot: { ...plot } };
    applyView();
  }

  /* ---------------- 목록 ---------------- */
  function bottleThumb(w) {
    if (w.bottle_file) return `<img src="${w.bottle_file}" alt="" loading="lazy">`;
    return miniPlaceholder(w);
  }

  function miniPlaceholder(w) {
    const c = w.main_style === '레드' ? '#cf4767' : w.main_style === '화이트' ? '#b0762a' : w.main_style === '스파클링' ? '#159a8f' : '#d84a76';
    return `<svg viewBox="0 0 24 44" width="18" height="34" aria-hidden="true"><path d="M10 2h4v9c0 2 1.6 3 3 4.6 1.2 1.4 2 3 2 5V39c0 2-1.4 3-3.4 3H8.4C6.4 42 5 41 5 39V20.6c0-2 .8-3.6 2-5C8.4 14 10 13 10 11V2z" fill="${c}" opacity=".85"/><rect x="8" y="24" width="8" height="10" rx="1.5" fill="#fff" opacity=".85"/></svg>`;
  }

  const LIST_HEAD = `<colgroup><col class="col-no"><col class="col-wine"><col class="col-style"><col class="col-region"><col class="col-vin"><col class="col-price"><col class="col-my"><col class="col-viv"><col class="col-times"><col class="col-rev"></colgroup><thead><tr>
          <th style="text-align:right">#</th><th>와인</th><th>스타일</th><th>국가 · 산지</th><th>빈티지</th>
          <th style="text-align:center">구매가(만원)</th><th style="text-align:center">내 평점</th><th style="text-align:center">비비노</th>
          <th style="text-align:center">시음</th><th>내 한 줄 시음평</th>
        </tr></thead>`;

  // 연도 블록 안에서의 시음 횟수 표기: 그 해에 마신 병수(yb)가 총 병수(w.times)와 다르면 함께 보여 준다
  function timesCellHTML(w, yb) {
    const n = yb == null ? w.times : yb;
    const extra = n !== w.times ? `<small>총 ${w.times}회</small>` : '';
    return `${n}회${extra}`;
  }
  function timesCardHTML(w, yb) {
    const n = yb == null ? w.times : yb;
    return n !== w.times ? `시음 ${n}회(총 ${w.times}회)` : `시음 ${n}회`;
  }

  function listRowHTML(w, yb) {
    const priceTxt = w.paid == null ? `${fmt(w.price)} <small style="color:var(--faint)">참고</small>` : fmt(w.paid);
    return `<tr data-no="${w.no}">
          <td class="c-no">${w.no}</td>
          <td><div class="c-wine"><span class="thumb">${bottleThumb(w)}</span><span class="wtxt"><span class="wname">${esc(w.ko)}</span><span class="wsub">${esc(w.producer)}</span><a class="wopen" href="${pagePath(w)}" aria-label="${esc(w.ko)} 개별 페이지">개별 페이지 →</a></span></div></td>
          <td class="c-style"><span class="badge ${STYLE_CLASS[w.main_style]}"><i class="bdot"></i>${esc(w.main_style)}</span></td>
          <td class="c-region">${esc(w.country)} · ${esc(w.region)}</td>
          <td class="c-num">${esc(w.vintage)}</td>
          <td class="c-num">${priceTxt}</td>
          <td class="c-num"><span class="score-badge">${w.myscore != null ? w.myscore.toFixed(1) : '—'}<small>/5</small></span></td>
          <td class="c-num"><span class="score-badge viv">${w.vivino != null ? w.vivino.toFixed(1) : '—'}</span></td>
          <td class="c-num c-times">${timesCellHTML(w, yb)}</td>
          <td class="c-review">${esc(w.review)}</td>
        </tr>`;
  }

  function listCardHTML(w, yb) {
    const priceTxt = w.paid == null ? `참고가 ${fmt(w.price)}만원` : `${fmt(w.paid)}만원`;
    return `<article class="wcard" data-no="${w.no}">
          <div class="cimg">${bottleThumb(w)}</div>
          <div class="cbody">
            <div class="ctitle">${esc(w.ko)}</div>
            <div class="csub">${esc(w.en)}</div>
            <div class="cbadges">
              <span class="badge ${STYLE_CLASS[w.main_style]}"><i class="bdot"></i>${esc(w.main_style)}</span>
              <span class="badge">${esc(w.country)}</span>
              <span class="badge">${esc(w.vintage)}</span>
            </div>
            <div class="cscores">
              <span class="cs-main">★ 내 평점 <b>${w.myscore != null ? w.myscore.toFixed(1) : '—'}</b></span>
              <span class="cs-viv">비비노 <b>${w.vivino != null ? w.vivino.toFixed(1) : '—'}</b></span>
            </div>
            <p class="crev">${esc(w.review)}</p>
            <div class="cmeta"><span>${esc(w.region)}</span><span>${esc(w.vintage)}</span><span>${priceTxt}</span><span>${timesCardHTML(w, yb)}</span><a class="wopen" href="${pagePath(w)}" aria-label="${esc(w.ko)} 개별 페이지">개별 페이지 →</a></div>
          </div>
        </article>`;
  }

  // books/index.html 의 .yearblock + .yearhead 와 같은 연도별 섹션 헤더 — 그 해 종수·병수
  function yearHeadHTML(y, n, bottles) {
    const cnt = bottles == null ? `${n}종` : `${n}종 · ${bottles}병`;
    return `<div class="yearhead"><h2>${esc(y || '연도 미상')}</h2><span class="cnt">${cnt}</span><span class="ln"></span></div>`;
  }

  function renderList() {
    const list = WINES.filter(w => matches(w, false));
    setHTML($('#listCount'), `<b>${list.length}</b> / ${META.n}종 · 시음 연도별 묶음`);
    // 시음 연도별 묶음(최신 연도부터). 여러 해에 마신 와인은 그 모든 해의 블록에 들어간다.
    // 연도 필터가 켜졌을 때는 선택된 연도의 블록 하나만 보인다. 연도가 없는 행은 맨 아래 '연도 미상' 묶음으로.
    const groups = new Map();   // year -> [{ w, yb }]  (yb = 그 해에 마신 병수)
    list.forEach(w => {
      let ys = state.year ? [state.year] : yearsOf(w);
      if (!ys.length) ys = [''];
      ys.forEach(y => {
        if (!groups.has(y)) groups.set(y, []);
        groups.get(y).push({ w, yb: y ? yearBottles(w, y) : w.times });
      });
    });
    const years = Array.from(groups.keys()).sort((a, b) => (b || '').localeCompare(a || ''));
    const blockHTML = (y, inner) => {
      const items = groups.get(y);
      const bottles = y ? items.reduce((s, it) => s + it.yb, 0) : null;
      const label = `${y || '연도 미상'} · ${items.length}종` + (bottles == null ? '' : ` · ${bottles}병`);
      return `<div class="yearblock" data-year="${esc(y)}" aria-label="${esc(label)}">` + yearHeadHTML(y, items.length, bottles) + inner + `</div>`;
    };
    const tblwrap = $('#tblwrap'), cardsEl = $('#cards');
    if (state.listMode === 'table') {
      if (tblwrap) tblwrap.hidden = false;
      if (cardsEl) cardsEl.hidden = true;
      setHTML(tblwrap, years.map(y =>
        blockHTML(y, `<div class="tblwrap"><table class="wtable">${LIST_HEAD}<tbody>${groups.get(y).map(it => listRowHTML(it.w, it.yb)).join('')}</tbody></table></div>`)
      ).join('') || `<div class="empty">조건에 맞는 와인이 없습니다.</div>`);
    } else {
      if (tblwrap) tblwrap.hidden = true;
      if (cardsEl) cardsEl.hidden = false;
      setHTML(cardsEl, years.map(y =>
        blockHTML(y, `<div class="cards">${groups.get(y).map(it => listCardHTML(it.w, it.yb)).join('')}</div>`)
      ).join('') || `<div class="empty">조건에 맞는 와인이 없습니다.</div>`);
    }
  }

  /* ---------------- 모달 ---------------- */
  function placeholderBottle(w) {
    const c = w.main_style === '레드' ? '#cf4767' : w.main_style === '화이트' ? '#b0762a' : w.main_style === '스파클링' ? '#159a8f' : '#d84a76';
    return `<svg viewBox="0 0 80 240" aria-hidden="true">
      <defs><linearGradient id="phg${w.no}" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="${c}" stop-opacity=".92"/><stop offset="1" stop-color="${c}" stop-opacity=".45"/></linearGradient></defs>
      <path d="M33 10h14v50c0 8 5 12 11 19 5 6 8 13 8 22v112c0 9-6 15-15 15H29c-9 0-15-6-15-15V101c0-9 3-16 8-22 6-7 11-11 11-19V10z" fill="url(#phg${w.no})"/>
      <rect x="27" y="128" width="26" height="54" rx="4" fill="rgba(255,255,255,.9)"/>
      <text x="40" y="150" text-anchor="middle" font-size="8.5" font-weight="700" fill="#222">${esc(w.main_style)}</text>
      <text x="40" y="164" text-anchor="middle" font-size="7" fill="#555">${esc(w.vintage)}</text>
      <rect x="31" y="6" width="18" height="8" rx="2" fill="#666"/>
    </svg>`;
  }

  function scoreBar(v) {
    const pct = Math.max(0, Math.min(100, ((v - 1) / 4) * 100));
    return `<i class="sbar"><u style="width:${pct.toFixed(0)}%"></u></i>`;
  }

  function modalHTML(w) {
    const vd = w.vivino_data || {};
    const styleCls = STYLE_CLASS[w.main_style] || '';
    const diff = (w.vivino == null || w.myscore == null) ? null : Math.round((w.myscore - w.vivino) * 10) / 10;
    const cmp = diff == null
      ? '비비노 평점은 확인되지 않았습니다'
      : Math.abs(diff) < 0.05
        ? '비비노와 <b>같은 점수</b>'
        : diff > 0 ? `비비노보다 <b>+${diff.toFixed(1)}</b> 높게` : `비비노보다 <b>${diff.toFixed(1)}</b> 낮게`;
    const vivNote = w.vivino == null
      ? (vd.note || '비비노 평점 없음')
      : (vd.note || '');
    const paidTxt = w.paid == null
      ? `미입력 <small>· 참고가 ${fmt(w.price)}만원</small>`
      : `<b>${fmt(w.paid)}만원</b> <small>· 참고가 ${fmt(w.price)}만원</small>`;
    const vintageTxt = w.vintage.includes(',') ? `${esc(w.vintage)} <small>· 빈티지 병합</small>` : esc(w.vintage);

    const facts = [
      ['구매가', paidTxt],
      ['빈티지', vintageTxt],
      ['시음 기록', `<b>${w.times}회</b> <small>· 최근 ${esc(w.recent)}</small>`],
      ['스타일', esc(w.style)],
      ['주요 품종', esc(w.grapes)],
      ['탄닌·바디 / 과실 풍미', `${w.tb} / 5 · ${w.fruit} / 5`],
    ].map(f => `<div class="fact"><div class="fk">${f[0]}</div><div class="fv">${f[1]}</div></div>`).join('');

    // 시음시기(연·월) — 같은 달에 여러 번 시음하면 ×N으로 표시
    const monthCount = {};
    (w.dates_full || []).forEach(d => { const m = String(d).slice(0, 7); monthCount[m] = (monthCount[m] || 0) + 1; });
    const monthList = (w.dates_list && w.dates_list.length) ? w.dates_list : Object.keys(monthCount).sort();
    const dates = monthList.map((m, i) => `<span class="dchip${i === monthList.length - 1 ? ' first' : ''}">${esc(m)}${monthCount[m] > 1 ? `<em>×${monthCount[m]}</em>` : ''}</span>`).join('');

    const sims = (w.similar || []).map(no => {
      const s = byNo.get(no);
      if (!s) return '';
      const thumb = s.bottle_file ? `<img src="${s.bottle_file}" alt="" loading="lazy">` : miniPlaceholder(s);
      return `<button type="button" data-sim="${s.no}">
        <span class="simimg">${thumb}</span>
        <span class="simt"><b>${esc(s.short)}</b><span>내 ${s.myscore != null ? s.myscore.toFixed(1) : '—'} · 비비노 ${s.vivino != null ? s.vivino.toFixed(1) : '—'} · ${fmt(s.price_used)}만원</span></span>
      </button>`;
    }).join('');

    const vivLink = vd.url ? `<a class="copy" href="${esc(vd.url)}" target="_blank" rel="noopener">Vivino에서 보기 ↗</a>` : '';
    const pageLink = `<a class="copy openlink" href="${pagePath(w)}">개별 페이지로 열기 →</a>`;

    return `
    <div class="mrow">
      <div class="mcol">
        <div class="mmedia${w.bottle_file ? '' : ' ph'}">
          ${w.bottle_file ? `<img src="${w.bottle_file}" alt="${esc(w.ko)} 보틀 이미지" />` : placeholderBottle(w)}
        </div>
        <div class="mcap">${w.bottle_file ? esc(w.bottle_src || 'Vivino 공개 페이지') : '보틀 이미지 미확보 · 스타일 플레이스홀더'}</div>
      </div>
      <div class="mhead">
        <div class="mbadges">
          <span class="badge ${styleCls}"><i class="bdot"></i>${esc(w.style)}</span>
          <span class="badge">${esc(w.country)}</span>
          <span class="badge">${esc(w.vintage)}</span>
          ${w.times >= 2 ? `<span class="badge">${w.times}회 시음</span>` : ''}
          ${w.price_is_ref ? `<span class="badge">참고가 기준</span>` : ''}
        </div>
        <h2 class="mtitle" id="mTitle">${esc(w.ko)}</h2>
        <div class="mauthor">${esc(w.en)}</div>
        <div class="msub">${esc(w.producer)} · ${esc(w.country)} · ${esc(w.region)}</div>

        <div class="mscore">
          <div class="sc mine">
            <div class="sk"><span>내 평점</span><span>5점 만점</span></div>
            <div class="sv"><b>${w.myscore != null ? w.myscore.toFixed(1) : '—'}</b><small>/ 5.0</small></div>
            ${scoreBar(w.myscore || 1)}
            <div class="snote">${w.review ? '한 줄 시음평 남김' : '시음평 없음'}</div>
          </div>
          <div class="sc viv">
            <div class="sk"><span>비비노 평점</span><span>Vivino</span></div>
            <div class="sv"><b>${w.vivino != null ? w.vivino.toFixed(1) : '—'}</b><small>/ 5.0</small></div>
            ${scoreBar(w.vivino || 1)}
            <div class="snote">${esc(vivNote)}</div>
          </div>
        </div>
        <div class="mcompare">${cmp}</div>
      </div>

      <div class="mbody">
        <div class="facts">${facts}</div>
        <div class="msec rev"><h3>내 한 줄 시음평</h3><p>${esc(w.review)}</p></div>
        <div class="msec"><h3>와인 특징</h3><p>${esc(w.desc)}</p></div>
        <div class="msec"><h3>시음시기 · ${w.times}회</h3><div class="dates">${dates}</div></div>
        <div class="msec"><h3>비슷한 와인</h3><div class="msim">${sims}</div></div>
        <div class="mfoot">
          ${pageLink}
          ${vivLink}
          <span class="mnote">참고 가격 기준: ${esc(w.basis)}</span>
        </div>
      </div>
    </div>`;
  }

  /* ---------------- 모달 ----------------
     상세 모달과 히스토리
     - 모달을 열면 history.pushState({ wineModal: no }) 로 한 단계 쌓는다.
     - 브라우저 뒤로가기(popstate)는 페이지를 떠나지 않고 모달만 닫아 직전 와인셀러 화면(탭·필터·줌 유지)으로 돌아온다.
     - 모달 안 '비슷한 와인'으로 다른 와인을 열면 replaceState 로 같은 히스토리 항목만 바꾼다.
     - X·배경 클릭·Esc 로 닫을 때도 history.back() 으로 항목을 정리해 중복 히스토리를 남기지 않는다. */
  function showModalUI(no) {
    const w = byNo.get(no);
    const modal = $('#modal'), body = $('#modalBody');
    if (!w || !modal || !body) return false;
    state.modalNo = no;
    body.innerHTML = modalHTML(w);
    modal.hidden = false;
    document.body.style.overflow = 'hidden';
    const sheet = $('.sheet', modal);
    if (sheet) sheet.scrollTop = 0;
    $$('.msim button', modal).forEach(b => b.addEventListener('click', () => openModal(Number(b.dataset.sim))));
    return true;
  }

  function hideModalUI() {
    const modal = $('#modal');
    if (!modal) { state.modalNo = null; return; }
    if (state.modalNo == null && modal.hidden) return;
    state.modalNo = null;
    modal.hidden = true;
    document.body.style.overflow = '';
  }

  function openModal(no) {
    const wasOpen = state.modalNo != null;
    if (!showModalUI(no)) return;
    if (wasOpen) {
      if (history.state && history.state.wineModal != null) history.replaceState(Object.assign({}, history.state, { wineModal: no }), '');
    } else {
      history.pushState({ wineModal: no }, '');
    }
  }

  function closeModal() {
    if (state.modalNo == null) return;
    hideModalUI();
    // 모달을 열며 쌓은 히스토리 항목이 있으면 되돌린다(popstate — 이미 닫힌 상태라 아무 일 없음)
    if (history.state && history.state.wineModal != null) history.back();
  }

  window.addEventListener('popstate', e => {
    const st = e.state;
    if (st && st.wineModal != null) showModalUI(Number(st.wineModal));
    else hideModalUI();
  });

  /* ---------------- 상태 전환 ---------------- */
  function syncView() {
    const isMap = state.view === 'map';
    const mapView = $('#mapView'), listView = $('#listView');
    if (mapView) mapView.hidden = !isMap;
    if (listView) listView.hidden = isMap;
    const tabGrape = $('#tabGrape'), tabPrice = $('#tabPrice'), tabList = $('#tabList');
    toggleCls(tabGrape, 'on', isMap && state.tab === 'grape');
    toggleCls(tabPrice, 'on', isMap && state.tab === 'price');
    toggleCls(tabList, 'on', !isMap);
    setAttr(tabGrape, 'aria-selected', String(isMap && state.tab === 'grape'));
    setAttr(tabPrice, 'aria-selected', String(isMap && state.tab === 'price'));
    setAttr(tabList, 'aria-selected', String(!isMap));
    if (isMap) {
      renderClusterBar();
      renderMap();
    } else {
      renderList();
    }
  }

  function rerenderVisible() {
    if (state.view === 'map') renderMap();
    else renderList();
    updateFilterBadge();
  }

  /* ---------------- 이벤트 ---------------- */
  function bind() {
    // 탭
    on($('#tabGrape'), 'click', () => {
      if (state.view === 'map' && state.tab === 'grape') return;
      cancelAnim(); clearResolve(); view.k = 1;
      state.view = 'map'; state.tab = 'grape'; state.chip = null; syncView();
    });
    on($('#tabPrice'), 'click', () => {
      if (state.view === 'map' && state.tab === 'price') return;
      cancelAnim(); clearResolve(); view.k = 1;
      state.view = 'map'; state.tab = 'price'; state.chip = null; syncView();
    });
    on($('#tabList'), 'click', () => {
      cancelAnim(); clearResolve();
      state.view = 'list'; state.chip = null; syncView();
    });
    // 목록 테이블/카드
    const viewTable = $('#viewTable'), viewCards = $('#viewCards');
    on(viewTable, 'click', () => {
      state.listMode = 'table';
      toggleCls(viewTable, 'on', true); toggleCls(viewCards, 'on', false);
      setAttr(viewTable, 'aria-selected', 'true'); setAttr(viewCards, 'aria-selected', 'false');
      renderList();
    });
    on(viewCards, 'click', () => {
      state.listMode = 'cards';
      toggleCls(viewCards, 'on', true); toggleCls(viewTable, 'on', false);
      setAttr(viewCards, 'aria-selected', 'true'); setAttr(viewTable, 'aria-selected', 'false');
      renderList();
    });
    // 4.0 이상
    const quickPick = $('#quickPick');
    on(quickPick, 'click', () => {
      state.quick = !state.quick;
      toggleCls(quickPick, 'on', state.quick);
      setAttr(quickPick, 'aria-pressed', String(state.quick));
      rerenderVisible();
      autoFocusForFilters();
    });
    // 숨은 보석 (내 점수 > 비비노)
    const quickGem = $('#quickGem');
    on(quickGem, 'click', () => {
      state.gem = !state.gem;
      toggleCls(quickGem, 'on', state.gem);
      setAttr(quickGem, 'aria-pressed', String(state.gem));
      rerenderVisible();
      autoFocusForFilters();
    });
    // 검색
    const q = $('#q'), clr = $('#clr');
    on(q, 'input', () => {
      state.q = q.value;
      if (clr) clr.style.display = q.value ? 'block' : 'none';
      rerenderVisible();
    });
    on(clr, 'click', () => {
      if (q) { q.value = ''; q.focus(); }
      state.q = ''; if (clr) clr.style.display = 'none'; rerenderVisible();
    });
    // 필터 토글 (모바일) — 연도 칩까지 펼쳐지면 지도 높이를 다시 맞춘다
    const filterToggle = $('#filterToggle'), filterPanel = $('#filterPanel');
    on(filterToggle, 'click', () => {
      if (!filterPanel) return;
      const open = filterPanel.classList.toggle('open');
      toggleCls(filterToggle, 'open', open);
      setAttr(filterToggle, 'aria-expanded', String(open));
      if (state.view === 'map') renderMap();
    });
    // 스타일·국가 pill (동적)
    on($('#stylePills'), 'click', e => {
      const b = e.target.closest('button[data-style]');
      if (!b) return;
      state.style = b.dataset.style;
      renderPills();
      rerenderVisible();
    });
    on($('#countryPills'), 'click', e => {
      const b = e.target.closest('button[data-country]');
      if (!b) return;
      state.country = b.dataset.country;
      renderPills();
      rerenderVisible();
    });
    // 시음 연도 칩 (누르면 그 연도만, 다시 누르면 해제 — books 연도 필터와 같은 토글)
    // 옛 HTML 에는 이 요소가 없을 수 있다 — on() 이 빠진 요소를 건너뛴다
    on($('#yearPills'), 'click', e => {
      const b = e.target.closest('button[data-year]');
      if (!b) return;
      state.year = (state.year === b.dataset.year) ? null : b.dataset.year;
      renderPills();
      rerenderVisible();
    });
    // 클러스터 바: 칩을 누르면 그 클러스터·구역이 화면에 잘 들어오게 부드럽게 확대·포커스, 전체 칩은 1× 전체 보기
    on($('#clusterBar'), 'click', e => {
      const b = e.target.closest('button[data-chip]');
      if (!b) return;
      const id = b.dataset.chip || null;
      state.chip = (state.chip === id) ? null : id;
      renderClusterBar();
      cancelAnim(); clearResolve();
      renderMap();
      if (state.chip) autoFocusForFilters();
      else animateView(fitTarget(), 380);
    });
    // 지도 클릭(와인) — 드래그·핀치 뒤에 따라오는 클릭은 무시해서 상세 모달과 충돌하지 않게
    on($('#svg'), 'click', e => {
      if (suppressClick) { suppressClick = false; return; }
      const g = e.target.closest('.wine');
      if (!g || g.classList.contains('dim')) return;
      openModal(Number(g.dataset.no));
    });
    // 목록 클릭(연도별 섹션 안의 테이블·카드 모두 — 위임이라 블록이 다시 그려져도 유지)
    on($('#tblwrap'), 'click', e => {
      if (e.target.closest('a')) return;   // 개별 페이지 링크는 그대로 이동
      const tr = e.target.closest('tr[data-no]');
      if (tr) openModal(Number(tr.dataset.no));
    });
    on($('#cards'), 'click', e => {
      if (e.target.closest('a')) return;   // 개별 페이지 링크는 그대로 이동
      const c = e.target.closest('.wcard[data-no]');
      if (c) openModal(Number(c.dataset.no));
    });
    // 모달 닫기
    on($('#modal'), 'click', e => {
      if (e.target.closest('[data-close]')) closeModal();
    });
    document.addEventListener('keydown', e => {
      const modal = $('#modal');
      if (e.key === 'Escape' && modal && !modal.hidden) closeModal();
    });
    // 리사이즈
    let rt = null;
    window.addEventListener('resize', () => {
      clearTimeout(rt);
      rt = setTimeout(() => { cancelAnim(); clearResolve(); if (state.view === 'map') renderMap(); }, 120);
    });
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => { if (state.view === 'map') renderMap(); });
    }
    if (window.matchMedia) {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      if (mq && mq.addEventListener) mq.addEventListener('change', () => {
        if (state.view === 'map') renderMap();
      });
    }
  }

  /* ---------------- 확대·이동 조작(휠·핀치·드래그·버튼) ---------------- */
  function bindPanZoom() {
    const wrap = $('#mapwrap');
    if (!wrap) return;
    const pointers = new Map();
    let dragging = false, lastPt = null, pinch = null, moved = false, downPt = null;

    wrap.addEventListener('pointerdown', e => {
      if (e.target.closest('.mapHud') || e.target.closest('.mapLegend')) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (!viewPlot) return;
      cancelAnim(); clearResolve();
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1) {
        dragging = true; moved = false; suppressClick = false;
        lastPt = { x: e.clientX, y: e.clientY };
        downPt = { x: e.clientX, y: e.clientY };
      } else if (pointers.size === 2) {
        const [a, b] = Array.from(pointers.values());
        const rect = wrap.getBoundingClientRect();
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        pinch = {
          d: Math.hypot(a.x - b.x, a.y - b.y) || 1,
          k: view.k,
          wx: view.vx + (mx - rect.left - viewPlot.x0) / view.k,
          wy: view.vy + (my - rect.top - viewPlot.y0) / view.k,
        };
        dragging = false; moved = true; suppressClick = true;
      }
    });

    window.addEventListener('pointermove', e => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const plot = viewPlot;
      if (!plot) return;
      if (pointers.size >= 2 && pinch) {
        // 핀치: 두 손가락 거리 비율로 확대·축소 + 중점 이동(팬)을 함께
        const [a, b] = Array.from(pointers.values());
        const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        const rect = wrap.getBoundingClientRect();
        const mx = (a.x + b.x) / 2 - rect.left, my = (a.y + b.y) / 2 - rect.top;
        const target = clampN(pinch.k * (d / pinch.d), 1, KMAX);
        view.k = target;
        view.vx = pinch.wx - (mx - plot.x0) / target;
        view.vy = pinch.wy - (my - plot.y0) / target;
        clampView(view, plot);
        applyView();
      } else if (dragging && lastPt) {
        const dx = e.clientX - lastPt.x, dy = e.clientY - lastPt.y;
        lastPt = { x: e.clientX, y: e.clientY };
        if (!moved && downPt && Math.hypot(e.clientX - downPt.x, e.clientY - downPt.y) > 6) {
          moved = true; suppressClick = true; wrap.classList.add('drag');   // 이동 threshold: 6px
        }
        if (moved) {
          view.vx -= dx / view.k; view.vy -= dy / view.k;
          clampView(view, plot);
          applyView();
        }
      }
    });

    function up(e) {
      if (!pointers.has(e.pointerId)) return;
      pointers.delete(e.pointerId);
      if (pointers.size === 1) {
        // 핀치 → 한 손가락 팬으로 전환
        const p = Array.from(pointers.values())[0];
        lastPt = { x: p.x, y: p.y }; pinch = null; dragging = true;
        scheduleResolve(140);
      } else if (pointers.size === 0) {
        const wasMoved = moved || !!pinch;
        dragging = false; pinch = null; lastPt = null; downPt = null;
        wrap.classList.remove('drag');
        if (wasMoved) scheduleResolve(60);
      }
    }
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);

    // 마우스 휠 확대·축소(커서 위치 기준)
    wrap.addEventListener('wheel', e => {
      if (!viewPlot) return;
      e.preventDefault();
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
      const rate = e.ctrlKey ? 0.01 : 0.002;      // 트랙패드 핀치(ctrl+wheel)는 델타가 작다
      const factor = clampN(Math.exp(-dy * rate), 0.7, 1.4);
      const rect = wrap.getBoundingClientRect();
      zoomAtScreen(e.clientX - rect.left, e.clientY - rect.top, factor, false);
      scheduleResolve(150);
    }, { passive: false });

    wrap.addEventListener('dblclick', e => {
      if (e.target.closest('.wine') || e.target.closest('.mapHud')) return;
      const rect = wrap.getBoundingClientRect();
      zoomAtScreen(e.clientX - rect.left, e.clientY - rect.top, 1.6, true);
    });

    on($('#zin'), 'click', () => {
      if (!viewPlot) return;
      zoomAtScreen((viewPlot.x0 + viewPlot.x1) / 2, (viewPlot.y0 + viewPlot.y1) / 2, 1.4, true);
    });
    on($('#zout'), 'click', () => {
      if (!viewPlot) return;
      zoomAtScreen((viewPlot.x0 + viewPlot.x1) / 2, (viewPlot.y0 + viewPlot.y1) / 2, 1 / 1.4, true);
    });
    on($('#zfit'), 'click', () => {
      if (!viewPlot) return;
      animateView(fitTarget(), 380);
    });
  }

  /* ---------------- 시작 ---------------- */
  // 한 단계가 실패(예: 캐시된 옛 HTML 에 요소가 없음)해도 나머지 단계는 계속 진행한다
  function safe(fn, name) {
    try { fn(); } catch (err) {
      if (window.console && console.warn) console.warn('[wines] ' + name + ' 건너뜀:', err && err.message ? err.message : err);
    }
  }
  safe(renderHeader, 'renderHeader');
  safe(renderPills, 'renderPills');
  safe(renderClusterBar, 'renderClusterBar');
  safe(updateFilterBadge, 'updateFilterBadge');
  safe(bind, 'bind');
  safe(bindPanZoom, 'bindPanZoom');
  safe(syncView, 'syncView');

  // 시안 검수용: 콘솔에서 상태 조작 가능
  window.__winePreview = {
    state, openModal, closeModal, years: YEARS, yearOf, yearsOf, yearBottles, yearHas,
    diag() { return lastLayout && Object.assign({}, lastLayout); },
    view() { return { k: view.k, vx: view.vx, vy: view.vy }; },
    busy() { return !!anim || !!resolveTimer; },
    fit(animate) { if (viewPlot) animateView(fitTarget(), animate ? 380 : 0); },
    zoom(factor) {
      if (!viewPlot) return;
      zoomAtScreen((viewPlot.x0 + viewPlot.x1) / 2, (viewPlot.y0 + viewPlot.y1) / 2, factor, false);
      clearResolve(); renderMap();
    },
    show(tab, opts) {
      opts = opts || {};
      cancelAnim(); clearResolve(); view.k = 1;
      state.view = opts.view || 'map';
      state.tab = tab || 'grape';
      state.chip = opts.chip || null;
      if (opts.style !== undefined) state.style = opts.style;
      if (opts.country !== undefined) state.country = opts.country;
      if (opts.year !== undefined) state.year = opts.year || null;
      if (opts.quick !== undefined) {
        state.quick = !!opts.quick;
        toggleCls($('#quickPick'), 'on', state.quick);
        setAttr($('#quickPick'), 'aria-pressed', String(state.quick));
      }
      if (opts.gem !== undefined) {
        state.gem = !!opts.gem;
        toggleCls($('#quickGem'), 'on', state.gem);
        setAttr($('#quickGem'), 'aria-pressed', String(state.gem));
      }
      if (opts.listMode) {
        state.listMode = opts.listMode;
        toggleCls($('#viewTable'), 'on', state.listMode === 'table');
        toggleCls($('#viewCards'), 'on', state.listMode === 'cards');
      }
      renderPills();
      updateFilterBadge();
      syncView();
    },
  };
})();
