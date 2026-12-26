/* /wines/ 2탭 도식 시안 — app.js
   - 포도 품종 맵: X = 탄닌·바디(가벼움↔묵직함), Y = 과실 풍미(진한↔은은함), 5개 클러스터 배경 영역
   - 가격·만족도 맵: X = 구매가(≤1만원~5만원+ 클램프, 비선형 눈금), Y = 내 평점(5.0→2.5), 좌상단 가성비 추천 구역(방사형 할로)
   - 공통: 스타일·국가 필터, 검색, 4.0점 이상·숨은 보석 강조, 목록(테이블/카드), 상세 모달(시음시기 YYYY-MM)
*/
(function () {
  'use strict';

  const DATA = window.WINE_DATA;
  const WINES = DATA.wines;
  const META = DATA.meta;
  const CLUSTERS = DATA.clusters;
  const byNo = new Map(WINES.map(w => [w.no, w]));
  const SVGNS = 'http://www.w3.org/2000/svg';
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));

  const STYLE_CLASS = { '레드': 'st-red', '화이트': 'st-white', '스파클링': 'st-spark', '로제': 'st-rose' };
  const STYLE_COLOR = { '레드': 'var(--c-red)', '화이트': 'var(--c-white)', '스파클링': 'var(--c-spark)', '로제': 'var(--c-rose)' };
  const PRICE_CHIPS = [
    { id: 'value', label: '가성비 추천', color: 'var(--c-good)', test: w => (w.price_used <= 2.5 && (w.myscore || 0) >= 4.0) },
    { id: 'premium', label: '프리미엄 만족', color: '#8b95ff', test: w => (w.price_used >= 4.0 && (w.myscore || 0) >= 4.0) },
    { id: 'ref', label: '참고가 기준', color: 'var(--muted)', test: w => w.price_is_ref },
  ];

  const state = {
    view: 'map', tab: 'grape',
    style: '전체', country: '전체', q: '', quick: false, gem: false, chip: null,
    listMode: 'table', modalNo: null,
  };

  // 숨은 보석: 내 점수 > 비비노 평점 (2026-12-26 확정 필터)
  const isGem = w => w.vivino != null && w.myscore != null && w.myscore > w.vivino;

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
    const st = META.styles;
    const yr = `${META.year_first}–${META.year_last}`;
    $('#stats').innerHTML =
      `<span class="stat"><b>${META.n}</b>종</span>` +
      `<span class="stat"><b>${META.bottles}</b>병 · ${yr}</span>` +
      `<span class="stat">레드 <b>${st['레드'] || 0}</b> · 화이트 <b>${st['화이트'] || 0}</b> · 스파클링 <b>${st['스파클링'] || 0}</b> · 로제 <b>${st['로제'] || 0}</b></span>` +
      `<span class="stat">내 평점 평균 <b>${META.my_avg.toFixed(2)}</b></span>` +
      `<span class="stat">비비노 평균 <b>${META.viv_avg.toFixed(2)}</b></span>` +
      `<span class="statsum"><b>${META.n}종</b> · ${META.bottles}병 · 내 평점 <b>${META.my_avg.toFixed(2)}</b></span>`;
    $('#quickN').textContent = META.enough.length;
    $('#gemN').textContent = META.gems.length;
    const H = META.highlights;
    if (H) {
      $('#highlights').innerHTML =
        `<span class="hl"><span class="hk">최다 시음:</span><b>${esc(H.most.name)}</b><span class="hv">(${H.most.times}회)</span></span>` +
        `<span class="hl"><span class="hk">최고 점수:</span><b>${esc(H.best.name)}</b><span class="hv">(${fmt(H.best.score)})</span></span>` +
        `<span class="hl"><span class="hk">최애 품종:</span><b>${esc(H.grape.name)}</b></span>`;
    }
  }

  function renderPills() {
    const styleOrder = ['전체', '레드', '화이트', '스파클링', '로제'];
    const styleCls = { '레드': 'c-red', '화이트': 'c-white', '스파클링': 'c-spark', '로제': 'c-rose' };
    $('#stylePills').innerHTML = styleOrder.map(s => {
      const n = s === '전체' ? META.n : (META.styles[s] || 0);
      const sw = s === '전체' ? '' : `<span class="sw"></span>`;
      return `<button class="pill ${styleCls[s] || ''}${state.style === s ? ' on' : ''}" data-style="${s}">${sw}${s} <span class="n">${n}</span></button>`;
    }).join('') + '<span class="gap"></span>';

    const countries = ['전체'].concat(Object.keys(META.countries));
    $('#countryPills').innerHTML = countries.map(c => {
      const n = c === '전체' ? META.n : META.countries[c];
      const label = c === '전체' ? '국가 전체' : c;
      return `<button class="pill${state.country === c ? ' on' : ''}" data-country="${c}">${label} <span class="n">${n}</span></button>`;
    }).join('');
  }

  function updateFilterBadge() {
    let n = 0;
    if (state.style !== '전체') n++;
    if (state.country !== '전체') n++;
    if (state.quick) n++;
    if (state.gem) n++;
    const b = $('#fcount');
    b.textContent = n;
    b.hidden = n === 0;
    $('#filterToggle').classList.toggle('has', n > 0);
  }

  /* ---------------- 클러스터 바 ---------------- */
  function renderClusterBar() {
    const bar = $('#clusterBar');
    const hint = state.tab === 'grape'
      ? '점을 눌러 상세 보기 · 칩으로 클러스터만 보기'
      : '점을 눌러 상세 보기 · 왼쪽 위 = 가성비 추천 구역';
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
  function solveLabels(items, dotPts, obstacles, plot, compact) {
    const n = items.length;
    if (!n) return;
    const gap = 3;
    const dotR = compact ? 5.0 : 6.0;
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
    const steps = compact ? [0, 9, 19, 30, 42, 56, 70] : [0, 9, 19, 30, 42, 56, 72, 90];

    const candRect = (it, d, st) => {
      // 점 중심에서 방향 d 로 (7+st)만큼 떨어진 자리에 라벨 사각형의 가장자리를 붙인다
      const R = 7 + st;
      const support = Math.abs(d.ux) * it.w / 2 + Math.abs(d.uy) * it.h / 2;
      let cx = it.x + d.ux * (R + support) - it.w / 2;
      let cy = it.y + d.uy * (R + support) - it.h / 2;
      if (cx < plot.x0 + 2) cx = plot.x0 + 2;
      if (cx + it.w > plot.x1 - 2) cx = plot.x1 - 2 - it.w;
      if (cy < plot.y0 + 2) cy = plot.y0 + 2;
      if (cy + it.h > plot.y1 - 2) cy = plot.y1 - 2 - it.h;
      return { x: cx, y: cy, w: it.w, h: it.h };
    };

    const costOf = (it, c, placed) => {
      let cost = 0;
      // 라벨·장애물 겹침(간격 gap 포함)
      for (let p = 0; p < placed.length; p++) {
        const o = placed[p];
        const ox = Math.min(c.x + c.w + gap, o.x + o.w) - Math.max(c.x - gap, o.x);
        if (ox <= 0) continue;
        const oy = Math.min(c.y + c.h + gap, o.y + o.h) - Math.max(c.y - gap, o.y);
        if (oy <= 0) continue;
        cost += ox * oy * 30 + 400;
      }
      for (let k = 0; k < obstacles.length; k++) {
        const o = obstacles[k];
        const ox = Math.min(c.x + c.w + gap, o.x + o.w) - Math.max(c.x - gap, o.x);
        if (ox <= 0) continue;
        const oy = Math.min(c.y + c.h + gap, o.y + o.h) - Math.max(c.y - gap, o.y);
        if (oy <= 0) continue;
        cost += ox * oy * 30 + 400;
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
      cost += Math.hypot(nx - it.x, ny - it.y) * 1.2;
      return cost;
    };

    const densOf = it => {
      let c = 0;
      for (let j = 0; j < n; j++) {
        const o = items[j];
        if (o !== it && Math.abs(o.x - it.x) < 56 && Math.abs(o.y - it.y) < 38) c++;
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
          const score = base + d.pen + st * 0.25;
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

  function diagLabels(items, dotPts, obstacles, plot, compact) {
    let ll = 0, lo = 0, ld = 0, oob = 0;
    const pairs = [];
    const n = items.length;
    const coverR = compact ? 4.2 : 4.8;
    for (let i = 0; i < n; i++) {
      const a = items[i];
      if (a.lx < plot.x0 - 0.5 || a.lx + a.w > plot.x1 + 0.5 || a.ly < plot.y0 - 0.5 || a.ly + a.h > plot.y1 + 0.5) oob++;
      for (let j = i + 1; j < n; j++) {
        const b = items[j];
        if (a.lx < b.lx + b.w - 0.5 && b.lx < a.lx + a.w - 0.5 && a.ly < b.ly + b.h - 0.5 && b.ly < a.ly + a.h - 0.5) { ll++; pairs.push([a.no, b.no]); }
      }
      for (const o of obstacles) {
        if (a.lx < o.x + o.w - 1 && o.x < a.lx + a.w - 1 && a.ly < o.y + o.h - 1 && o.y < a.ly + a.h - 1) lo++;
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

  /* ---------------- 지도 렌더 ---------------- */
  let lastLayout = null;

  function renderMap() {
    const wrap = $('#mapwrap');
    const W = Math.max(280, Math.round(wrap.clientWidth));
    const H = Math.max(280, Math.round(wrap.clientHeight));
    const compact = W < 640;
    const svg = $('#svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.innerHTML = '';
    const isGrape = state.tab === 'grape';
    const fontPx = compact ? 10 : 10.5;
    const labelH = compact ? 12.5 : 14;
    const font = `500 ${fontPx}px "SUIT Variable", SUIT, system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif`;

    const m = compact ? { l: 36, r: 8, t: 24, b: 42 } : { l: 64, r: 20, t: 26, b: 52 };
    const plot = { x0: m.l, y0: m.t, x1: W - m.r, y1: H - m.b };
    const defs = el('defs', null, svg);

    let xOf, yOf, xticks, yticks, xTickFmt = v => v, yTickFmt = v => v;
    let blobs = [], clusterLabels = [], dots = new Map(), dotTitle = [];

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
        const k = w.tb + '_' + w.fruit;
        if (!cells.has(k)) cells.set(k, []);
        cells.get(k).push(w);
      });
      const sx = xOf(2) - xOf(1), sy = yOf(4) - yOf(3);
      cells.forEach((list, k) => {
        const parts = k.split('_').map(Number);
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

      // 클러스터 배경 영역 + 이름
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
        const nw = measure(nameText, `700 ${compact ? 11 : 12.5}px "SUIT Variable", SUIT, system-ui, sans-serif`);
        const sw2 = measure(subText, `400 ${compact ? 9.5 : 10.5}px "SUIT Variable", SUIT, system-ui, sans-serif`);
        const bw = Math.max(nw, sw2) + 4;
        let lx = bcx - brx * 0.95;
        if (lx + bw > plot.x1 - 2) lx = plot.x1 - bw - 2;
        if (lx < plot.x0 + 2) lx = plot.x0 + 2;
        let lyName = bcy - bry - 24;   // 이름 기준선
        let lySub = lyName + (compact ? 12 : 14);
        let below = false;
        if (lyName - 12 < plot.y0 + 12) { // 위 공간이 없으면 아래에
          below = true;
          lyName = bcy + bry + 22;
          lySub = lyName + (compact ? 12 : 14);
          if (lySub > plot.y1 - 2) { lyName = bcy - bry + 20; lySub = lyName + 14; below = false; }
        }
        clusterLabels.push({ x: lx, yName: lyName, ySub: lySub, name: nameText, sub: subText, color: c.color, below, w: bw, h: (compact ? 24 : 28) });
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
        const k = clampPrice(w.price_used) + '_' + w.myscore;
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(w);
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

    /* ---- 배경(클러스터 영역) ---- */
    if (isGrape) {
      const dark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
      const g = el('g', { class: 'blobs' }, svg);
      blobs.forEach((b, i) => {
        const id = 'bgrad' + i;
        const grad = el('radialGradient', { id, cx: '50%', cy: '50%', r: '50%' }, defs);
        el('stop', { offset: '0%', 'stop-color': b.color, 'stop-opacity': dark ? 0.26 : 0.22 }, grad);
        el('stop', { offset: '55%', 'stop-color': b.color, 'stop-opacity': dark ? 0.12 : 0.10 }, grad);
        el('stop', { offset: '100%', 'stop-color': b.color, 'stop-opacity': 0 }, grad);
        el('ellipse', { cx: b.cx.toFixed(1), cy: b.cy.toFixed(1), rx: b.rx.toFixed(1), ry: b.ry.toFixed(1), fill: `url(#${id})` }, g);
      });
    }

    /* ---- 격자·축 ---- */
    const gg = el('g', { class: 'grid' }, svg);
    const axisY = el('g', { class: 'axes' }, svg);
    xticks.forEach(v => {
      const x = xOf(v);
      el('line', { class: 'grid-line', x1: x, y1: plot.y0, x2: x, y2: plot.y1 }, gg);
      el('line', { class: 'axis-line', x1: x, y1: plot.y1, x2: x, y2: plot.y1 + 4, 'stroke-opacity': '.7' }, axisY);
      el('text', { class: 'axis-tick', x, y: plot.y1 + (compact ? 14 : 17), 'text-anchor': 'middle', text: xTickFmt(v) }, axisY);
    });
    yticks.forEach(v => {
      const y = yOf(v);
      el('line', { class: 'grid-line', x1: plot.x0, y1: y, x2: plot.x1, y2: y }, gg);
      el('line', { class: 'axis-line', x1: plot.x0 - 4, y1: y, x2: plot.x0, y2: y, 'stroke-opacity': '.7' }, axisY);
      el('text', { class: 'axis-tick', x: plot.x0 - 7, y: y + 3.5, 'text-anchor': 'end', text: yTickFmt(v) }, axisY);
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
      const zg = el('g', { class: 'zone', 'clip-path': 'url(#zclip)' }, svg);
      const zcx = (plot.x0 + zx1) / 2, zcy = (zy0 + zy1) / 2;
      el('ellipse', { cx: zcx.toFixed(1), cy: zcy.toFixed(1), rx: ((zx1 - plot.x0) * 0.68).toFixed(1), ry: ((zy1 - zy0) * 0.68).toFixed(1), fill: 'url(#zgrad)' }, zg);
      el('text', { x: plot.x0 + 12, y: zy0 + (compact ? 19 : 21), fill: 'var(--c-good-ink)', 'font-size': compact ? 12 : 13, 'font-weight': 700, text: '가성비 추천' }, zg);
      el('text', { x: plot.x0 + 12, y: zy0 + (compact ? 33 : 38), fill: 'var(--muted)', 'font-size': compact ? 9 : 10.5, text: (compact ? '≤2.5만 · 4.0점+' : `2.5만원 이하 · 4.0점 이상 · ${META.value.length}종`) }, zg);
      // 평균선
      const ag = el('g', { class: 'avglines' }, svg);
      const ax = xOf(META.avg_paid), ay = yOf(META.my_avg);
      el('line', { x1: ax, y1: plot.y0, x2: ax, y2: plot.y1, stroke: 'var(--accent)', 'stroke-width': 1, 'stroke-dasharray': '3 5', opacity: .55 }, ag);
      el('line', { x1: plot.x0, y1: ay, x2: plot.x1, y2: ay, stroke: 'var(--accent)', 'stroke-width': 1, 'stroke-dasharray': '3 5', opacity: .55 }, ag);
      if (!compact) {
        el('text', { x: ax + 4, y: plot.y1 - 5, fill: 'var(--faint)', 'font-size': 10, text: `평균 구매가 ${META.avg_paid}만원` }, ag);
        el('text', { x: plot.x1 - 4, y: ay - 4, fill: 'var(--faint)', 'font-size': 10, 'text-anchor': 'end', text: `내 평점 평균 ${META.my_avg}` }, ag);
      }
      el('text', { class: 'axis-end', x: compact ? 8 : 12, y: plot.y0 - 9, text: '내 평점 ↑' }, axisY);
      el('text', { class: 'axis-end', x: plot.x1, y: plot.y1 + (compact ? 30 : 37), 'text-anchor': 'end', text: '구매가 (만원) →' }, axisY);
    }

    /* ---- 클러스터 이름 ---- */
    if (isGrape) {
      const cg = el('g', { class: 'clabels' }, svg);
      clusterLabels.forEach(c => {
        el('text', { class: 'clabel-name', x: c.x, y: c.yName, fill: c.color, text: c.name }, cg);
        el('text', { class: 'clabel-sub', x: c.x, y: c.ySub, text: c.sub }, cg);
      });
    }

    /* ---- 라벨 풀이 ---- */
    const items = [];
    const obstacles = isGrape ? clusterLabels.map(c => ({ x: c.x - 2, y: c.yName - (compact ? 11 : 13), w: c.w, h: c.h })) : [];
    if (!compact) obstacles.push({ x: W - 285, y: 6, w: 279, h: 34 });
    if (!isGrape) {
      // 가성비 추천 구역 제목 자리
      obstacles.push({ x: plot.x0 + 8, y: plot.y0 + 4, w: compact ? 92 : 170, h: compact ? 34 : 40 });
    }
    if (!compact && !isGrape) {
      // 평균선 캡션 자리
      obstacles.push({ x: xOf(META.avg_paid) + 2, y: plot.y1 - 18, w: 112, h: 17 });
      obstacles.push({ x: plot.x1 - 108, y: yOf(META.my_avg) - 18, w: 108, h: 17 });
    }
    const visibleNo = new Set();
    WINES.forEach(w => {
      const ok = matches(w, true);
      const showLabel = ok && (!compact || w.featured);
      if (ok) visibleNo.add(w.no);
      if (!showLabel) return;
      const d = dots.get(w.no);
      const text = w.short + (!isGrape && w.price_is_ref ? ' ○' : '');
      const wd = measure(text, font) + 3;
      items.push({ no: w.no, x: d.x, y: d.y, w: wd, h: labelH, text });
    });
    const dotPts = Array.from(dots.entries()).map(([no, p]) => ({ no, x: p.x, y: p.y }));
    solveLabels(items, dotPts, obstacles, plot, compact);
    const itemByNo = new Map(items.map(it => [it.no, it]));
    lastLayout = { W, H, compact, diag: diagLabels(items, dotPts, obstacles, plot, compact), renderedLabels: items.length };

    /* ---- 리더선 + 와인 점·라벨 ---- */
    const lg = el('g', { class: 'leaders' }, svg);
    const wg = el('g', { class: 'wines' }, svg);
    // draw order: matched first (labels visible), then dim
    const ordered = WINES.slice().sort((a, b) => (visibleNo.has(a.no) ? 0 : 1) - (visibleNo.has(b.no) ? 0 : 1) || a.no - b.no);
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
        if (dist > 8.5) {
          el('line', { class: 'lead', x1: d.x.toFixed(1), y1: d.y.toFixed(1), x2: nx.toFixed(1), y2: ny.toFixed(1) }, lg);
        }
      }
      el('circle', { class: 'hit', cx: d.x.toFixed(1), cy: d.y.toFixed(1), r: compact ? 11 : 10 }, g);
      el('circle', { class: 'dot', cx: d.x.toFixed(1), cy: d.y.toFixed(1), r: compact ? 3.4 : 4 }, g);
      if (it) {
        el('text', { class: 'lbl', x: it.lx.toFixed(1), y: (it.ly + (compact ? 9.5 : 11)).toFixed(1), text: it.text }, g);
      }
    });

    /* ---- 범례 ---- */
    const lgEl = $('#mapLegend');
    const legendItems = [
      `<span class="lg"><i class="dot red"></i>레드</span>`,
      `<span class="lg"><i class="dot white"></i>화이트</span>`,
      `<span class="lg"><i class="dot spark"></i>스파클링</span>`,
      `<span class="lg"><i class="dot rose"></i>로제</span>`,
    ];
    if (!isGrape) legendItems.push(`<span class="lg"><i class="dot ref"></i>참고가 기준</span>`);
    lgEl.innerHTML = legendItems.join('');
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

  function renderList() {
    const list = WINES.filter(w => matches(w, false));
    const count = $('#listCount');
    count.innerHTML = `<b>${list.length}</b> / ${META.n}종 · 최근 시음시기 순`;
    if (state.listMode === 'table') {
      $('#tblwrap').hidden = false;
      $('#cards').hidden = true;
      const table = $('#wtable');
      const rows = list.map(w => {
        const vd = w.vivino_data;
        const priceTxt = w.paid == null ? `${fmt(w.price)} <small style="color:var(--faint)">참고</small>` : fmt(w.paid);
        return `<tr data-no="${w.no}">
          <td class="c-no">${w.no}</td>
          <td><div class="c-wine"><span class="thumb">${bottleThumb(w)}</span><span class="wtxt"><span class="wname">${esc(w.ko)}</span><span class="wsub">${esc(w.producer)}</span></span></div></td>
          <td class="c-style"><span class="badge ${STYLE_CLASS[w.main_style]}"><i class="bdot"></i>${esc(w.main_style)}</span></td>
          <td class="c-region">${esc(w.country)} · ${esc(w.region)}</td>
          <td class="c-num">${esc(w.vintage)}</td>
          <td class="c-num">${priceTxt}</td>
          <td class="c-num"><span class="score-badge">${w.myscore != null ? w.myscore.toFixed(1) : '—'}<small>/5</small></span></td>
          <td class="c-num"><span class="score-badge viv">${w.vivino != null ? w.vivino.toFixed(1) : '—'}</span></td>
          <td class="c-num">${w.times}회</td>
          <td class="c-review">${esc(w.review)}</td>
        </tr>`;
      }).join('');
      table.innerHTML = `<colgroup><col class="col-no"><col class="col-wine"><col class="col-style"><col class="col-region"><col class="col-vin"><col class="col-price"><col class="col-my"><col class="col-viv"><col class="col-times"><col class="col-rev"></colgroup><thead><tr>
          <th style="text-align:right">#</th><th>와인</th><th>스타일</th><th>국가 · 산지</th><th>빈티지</th>
          <th style="text-align:center">구매가(만원)</th><th style="text-align:center">내 평점</th><th style="text-align:center">비비노</th>
          <th style="text-align:center">시음</th><th>내 한 줄 시음평</th>
        </tr></thead><tbody>${rows || `<tr class="empty"><td colspan="10">조건에 맞는 와인이 없습니다.</td></tr>`}</tbody>`;
    } else {
      $('#tblwrap').hidden = true;
      $('#cards').hidden = false;
      $('#cards').innerHTML = list.map(w => {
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
            <div class="cmeta"><span>${esc(w.region)}</span><span>${esc(w.vintage)}</span><span>${priceTxt}</span><span>시음 ${w.times}회</span></div>
          </div>
        </article>`;
      }).join('') || `<div class="empty">조건에 맞는 와인이 없습니다.</div>`;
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

    const sims = w.similar.map(no => {
      const s = byNo.get(no);
      if (!s) return '';
      const thumb = s.bottle_file ? `<img src="${s.bottle_file}" alt="" loading="lazy">` : miniPlaceholder(s);
      return `<button type="button" data-sim="${s.no}">
        <span class="simimg">${thumb}</span>
        <span class="simt"><b>${esc(s.short)}</b><span>내 ${s.myscore != null ? s.myscore.toFixed(1) : '—'} · 비비노 ${s.vivino != null ? s.vivino.toFixed(1) : '—'} · ${fmt(s.price_used)}만원</span></span>
      </button>`;
    }).join('');

    const vivLink = vd.url ? `<a class="copy" href="${esc(vd.url)}" target="_blank" rel="noopener">Vivino에서 보기 ↗</a>` : '';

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
          ${vivLink}
          <span class="mnote">참고 가격 기준: ${esc(w.basis)}</span>
        </div>
      </div>
    </div>`;
  }

  function openModal(no) {
    const w = byNo.get(no);
    if (!w) return;
    state.modalNo = no;
    $('#modalBody').innerHTML = modalHTML(w);
    const modal = $('#modal');
    modal.hidden = false;
    document.body.style.overflow = 'hidden';
    const sheet = $('.sheet', modal);
    if (sheet) sheet.scrollTop = 0;
    $$('.msim button', modal).forEach(b => b.addEventListener('click', () => openModal(Number(b.dataset.sim))));
  }

  function closeModal() {
    state.modalNo = null;
    $('#modal').hidden = true;
    document.body.style.overflow = '';
  }

  /* ---------------- 상태 전환 ---------------- */
  function syncView() {
    const isMap = state.view === 'map';
    $('#mapView').hidden = !isMap;
    $('#listView').hidden = isMap;
    $('#tabGrape').classList.toggle('on', isMap && state.tab === 'grape');
    $('#tabPrice').classList.toggle('on', isMap && state.tab === 'price');
    $('#tabList').classList.toggle('on', !isMap);
    $('#tabGrape').setAttribute('aria-selected', String(isMap && state.tab === 'grape'));
    $('#tabPrice').setAttribute('aria-selected', String(isMap && state.tab === 'price'));
    $('#tabList').setAttribute('aria-selected', String(!isMap));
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
    $('#tabGrape').addEventListener('click', () => {
      if (state.view === 'map' && state.tab === 'grape') return;
      state.view = 'map'; state.tab = 'grape'; state.chip = null; syncView();
    });
    $('#tabPrice').addEventListener('click', () => {
      if (state.view === 'map' && state.tab === 'price') return;
      state.view = 'map'; state.tab = 'price'; state.chip = null; syncView();
    });
    $('#tabList').addEventListener('click', () => {
      state.view = 'list'; state.chip = null; syncView();
    });
    // 목록 테이블/카드
    $('#viewTable').addEventListener('click', () => {
      state.listMode = 'table';
      $('#viewTable').classList.add('on'); $('#viewCards').classList.remove('on');
      $('#viewTable').setAttribute('aria-selected', 'true'); $('#viewCards').setAttribute('aria-selected', 'false');
      renderList();
    });
    $('#viewCards').addEventListener('click', () => {
      state.listMode = 'cards';
      $('#viewCards').classList.add('on'); $('#viewTable').classList.remove('on');
      $('#viewCards').setAttribute('aria-selected', 'true'); $('#viewTable').setAttribute('aria-selected', 'false');
      renderList();
    });
    // 4.0 이상
    $('#quickPick').addEventListener('click', () => {
      state.quick = !state.quick;
      $('#quickPick').classList.toggle('on', state.quick);
      $('#quickPick').setAttribute('aria-pressed', String(state.quick));
      rerenderVisible();
    });
    // 숨은 보석 (내 점수 > 비비노)
    $('#quickGem').addEventListener('click', () => {
      state.gem = !state.gem;
      $('#quickGem').classList.toggle('on', state.gem);
      $('#quickGem').setAttribute('aria-pressed', String(state.gem));
      rerenderVisible();
    });
    // 검색
    const q = $('#q');
    q.addEventListener('input', () => {
      state.q = q.value;
      $('#clr').style.display = q.value ? 'block' : 'none';
      rerenderVisible();
    });
    $('#clr').addEventListener('click', () => {
      q.value = ''; state.q = ''; $('#clr').style.display = 'none'; rerenderVisible(); q.focus();
    });
    // 필터 토글 (모바일)
    $('#filterToggle').addEventListener('click', () => {
      const open = $('#filterPanel').classList.toggle('open');
      $('#filterToggle').classList.toggle('open', open);
      $('#filterToggle').setAttribute('aria-expanded', String(open));
    });
    // 스타일·국가 pill (동적)
    $('#stylePills').addEventListener('click', e => {
      const b = e.target.closest('button[data-style]');
      if (!b) return;
      state.style = b.dataset.style;
      renderPills();
      rerenderVisible();
    });
    $('#countryPills').addEventListener('click', e => {
      const b = e.target.closest('button[data-country]');
      if (!b) return;
      state.country = b.dataset.country;
      renderPills();
      rerenderVisible();
    });
    // 클러스터 바
    $('#clusterBar').addEventListener('click', e => {
      const b = e.target.closest('button[data-chip]');
      if (!b) return;
      const id = b.dataset.chip || null;
      state.chip = (state.chip === id) ? null : id;
      renderClusterBar();
      renderMap();
    });
    // 지도 클릭(와인)
    $('#svg').addEventListener('click', e => {
      const g = e.target.closest('.wine');
      if (!g || g.classList.contains('dim')) return;
      openModal(Number(g.dataset.no));
    });
    // 목록 클릭
    $('#wtable').addEventListener('click', e => {
      const tr = e.target.closest('tr[data-no]');
      if (tr) openModal(Number(tr.dataset.no));
    });
    $('#cards').addEventListener('click', e => {
      const c = e.target.closest('.wcard[data-no]');
      if (c) openModal(Number(c.dataset.no));
    });
    // 모달 닫기
    $('#modal').addEventListener('click', e => {
      if (e.target.closest('[data-close]')) closeModal();
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !$('#modal').hidden) closeModal();
    });
    // 리사이즈
    let rt = null;
    window.addEventListener('resize', () => {
      clearTimeout(rt);
      rt = setTimeout(() => { if (state.view === 'map') renderMap(); }, 120);
    });
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => { if (state.view === 'map') renderMap(); });
    }
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      if (state.view === 'map') renderMap();
    });
  }

  /* ---------------- 시작 ---------------- */
  renderHeader();
  renderPills();
  renderClusterBar();
  updateFilterBadge();
  bind();
  syncView();

  // 시안 검수용: 콘솔에서 상태 조작 가능
  window.__winePreview = {
    state, openModal, closeModal,
    diag() { return lastLayout && Object.assign({}, lastLayout); },
    show(tab, opts) {
      opts = opts || {};
      state.view = opts.view || 'map';
      state.tab = tab || 'grape';
      state.chip = opts.chip || null;
      if (opts.style !== undefined) state.style = opts.style;
      if (opts.country !== undefined) state.country = opts.country;
      if (opts.quick !== undefined) {
        state.quick = !!opts.quick;
        $('#quickPick').classList.toggle('on', state.quick);
        $('#quickPick').setAttribute('aria-pressed', String(state.quick));
      }
      if (opts.gem !== undefined) {
        state.gem = !!opts.gem;
        $('#quickGem').classList.toggle('on', state.gem);
        $('#quickGem').setAttribute('aria-pressed', String(state.gem));
      }
      if (opts.listMode) {
        state.listMode = opts.listMode;
        $('#viewTable').classList.toggle('on', state.listMode === 'table');
        $('#viewCards').classList.toggle('on', state.listMode === 'cards');
      }
      renderPills();
      updateFilterBadge();
      syncView();
    },
  };
})();
