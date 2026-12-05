/* Lightweight SVG charts (no dependencies → works offline for the demo backup) */
(function () {
  const NS = 'http://www.w3.org/2000/svg';
  const { esc } = window.I18N;

  function niceStep(v) {
    const p = Math.pow(10, Math.floor(Math.log10(v)));
    const n = v / p;
    const c = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((x) => n <= x + 1e-9);
    return c * p;
  }
  function kfmt(v) {
    if (Math.abs(v) >= 1e6) return (v / 1e6).toFixed(v % 1e6 ? 1 : 0) + 'M';
    if (Math.abs(v) >= 1e3) return (v / 1e3).toFixed(v % 1e3 ? 1 : 0).replace(/\.0$/, '') + 'k';
    return String(Math.round(v));
  }

  /** Home: step chart of the sats stack over time. points: [{t: ms, v: sats, label}] */
  function stepChart(el, points, { width = 640, height = 230 } = {}) {
    if (!points.length) { el.innerHTML = ''; return; }
    const pad = { l: 10, r: 10, t: 34, b: 10 };
    const t0 = points[0].t, t1 = points[points.length - 1].t;
    const span = Math.max(1, t1 - t0);
    const maxV = Math.max(...points.map((p) => p.v), 1) * 1.05;
    const x = (t) => pad.l + 40 + ((t - t0) / span) * (width - pad.l - pad.r - 40);
    const y = (v) => height - pad.b - (v / maxV) * (height - pad.t - pad.b);
    let d = `M${x(t0) - 40},${y(0)} L${x(t0)},${y(0)}`;
    let prev = 0;
    const labels = [];
    points.forEach((p, i) => {
      d += ` L${x(p.t)},${y(prev)} L${x(p.t)},${y(p.v)}`;
      if (p.label && p.v > prev) labels.push({ x: x(p.t), y: y(p.v) - 12, text: p.label, delta: p.v - prev });
      prev = p.v;
    });
    const endX = width - pad.r;
    d += ` L${endX},${y(prev)}`;
    const area = d + ` L${endX},${y(0)} L${x(t0) - 40},${y(0)} Z`;
    // keep at most 4 labels (last ones)
    const shown = labels.slice(-4);
    el.innerHTML = `
      <svg class="chart" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="img" style="height:${height}px">
        <defs><linearGradient id="stepFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#F7931A" stop-opacity=".28"/><stop offset="1" stop-color="#F7931A" stop-opacity="0"/>
        </linearGradient></defs>
        <path d="${area}" fill="url(#stepFill)"/>
        <path d="${d}" fill="none" stroke="#F7931A" stroke-width="3.5" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
      </svg>
      ${shown.map((l) => `<div class="step-label" style="position:absolute;left:${(l.x / width) * 100}%;top:${(l.y / height) * 100}%;transform:translate(-50%,-100%);font-size:13.5px;color:var(--ink-2);white-space:nowrap">${esc(l.text)}</div>`).join('')}`;
    el.style.position = 'relative';
  }

  /** Backtest line chart. series: [{key,label,color,dash,width,fill,values:number[]}] */
  function lineChart(el, { labels, series, tooltip }) {
    const W = 900, H = 420;
    const pad = { l: 52, r: 150, t: 20, b: 40 };
    const all = series.flatMap((s) => s.values);
    const ticks = 4;
    const maxV = niceStep(Math.max(...all, 1) / ticks) * ticks;
    const n = labels.length;
    const x = (i) => pad.l + (i / Math.max(1, n - 1)) * (W - pad.l - pad.r);
    const y = (v) => H - pad.b - (v / maxV) * (H - pad.t - pad.b);
    let g = '';
    for (let k = 0; k <= ticks; k++) {
      const v = (maxV / ticks) * k;
      g += `<line class="grid-line" x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}"/>`;
      g += `<text x="${pad.l - 12}" y="${y(v) + 4}" text-anchor="end">${kfmt(v)}</text>`;
    }
    labels.forEach((l, i) => { g += `<text x="${x(i)}" y="${H - 12}" text-anchor="middle">${esc(l)}</text>`; });
    let paths = '';
    const ends = [];
    for (const s of series) {
      const pts = s.values.map((v, i) => [x(i), y(v)]);
      const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ');
      if (s.fill) {
        paths += `<defs><linearGradient id="fill-${s.key}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${s.color}" stop-opacity=".2"/><stop offset="1" stop-color="${s.color}" stop-opacity="0"/></linearGradient></defs>`;
        paths += `<path d="${d} L${x(n - 1)},${y(0)} L${x(0)},${y(0)} Z" fill="url(#fill-${s.key})"/>`;
      }
      paths += `<path class="ln" d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.width || 3}" ${s.dash ? `stroke-dasharray="${s.dash}"` : ''} stroke-linecap="round" stroke-linejoin="round"/>`;
      ends.push({ s, y: pts[n - 1][1] });
      if (s.endDot) paths += `<circle cx="${pts[n - 1][0]}" cy="${pts[n - 1][1]}" r="6" fill="${s.color}"/>`;
    }
    // end labels, de-overlapped
    ends.sort((a, b) => a.y - b.y);
    for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 24) ends[i].y = ends[i - 1].y + 24;
    const endLbls = ends.map((e) => `<text x="${x(n - 1) + 16}" y="${e.y + 5}" style="fill:${e.s.labelColor || e.s.color};font-weight:700;font-size:15px">${esc(e.s.label)}</text>`).join('');
    el.innerHTML = `<div class="chart-wrap">
      <svg class="chart" viewBox="0 0 ${W} ${H}" role="img">
        ${g}${paths}${endLbls}
        <line class="hover-line" x1="0" x2="0" y1="${pad.t}" y2="${H - pad.b}" stroke="#1B1F3B" stroke-opacity=".25" stroke-dasharray="3 4" style="display:none"/>
        <rect class="hit" x="${pad.l}" y="${pad.t}" width="${W - pad.l - pad.r}" height="${H - pad.t - pad.b}" fill="transparent"/>
      </svg><div class="tooltip"></div></div>`;
    const svg = el.querySelector('svg');
    const hit = el.querySelector('.hit');
    const hl = el.querySelector('.hover-line');
    const tip = el.querySelector('.tooltip');
    function move(ev) {
      const r = svg.getBoundingClientRect();
      const px = ((ev.clientX - r.left) / r.width) * W;
      const i = Math.max(0, Math.min(n - 1, Math.round(((px - pad.l) / (W - pad.l - pad.r)) * (n - 1))));
      hl.setAttribute('x1', x(i)); hl.setAttribute('x2', x(i)); hl.style.display = '';
      tip.innerHTML = tooltip(i);
      tip.classList.add('show');
      const left = (x(i) / W) * r.width;
      tip.style.left = Math.min(r.width - tip.offsetWidth - 4, Math.max(0, left + 14)) + 'px';
      tip.style.top = '10px';
    }
    hit.addEventListener('mousemove', move);
    hit.addEventListener('touchstart', (e) => move(e.touches[0]), { passive: true });
    hit.addEventListener('mouseleave', () => { tip.classList.remove('show'); hl.style.display = 'none'; });
  }

  /** Redeem: cost ratio vs points (small sparkline with marker) */
  function costCurve(el, { fn, min, max, current, mark, color = '#4B2FE0' }) {
    const W = 220, H = 70, pad = 8;
    const N = 40;
    const lo = Math.max(1, min), hi = Math.max(lo + 1, max);
    const xs = []; for (let i = 0; i <= N; i++) xs.push(lo * Math.pow(hi / lo, i / N));
    const ys = xs.map(fn);
    const yMax = Math.max(...ys), yMin = Math.min(...ys);
    const sx = (v) => pad + (Math.log(v / lo) / Math.log(hi / lo || 2)) * (W - 2 * pad);
    const sy = (v) => pad + (1 - (v - yMin) / Math.max(1e-9, yMax - yMin)) * (H - 2 * pad);
    const d = xs.map((v, i) => (i ? 'L' : 'M') + sx(v).toFixed(1) + ',' + sy(ys[i]).toFixed(1)).join(' ');
    const cx = sx(Math.max(lo, Math.min(hi, current))), cy = sy(fn(Math.max(lo, Math.min(hi, current))));
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}">
      ${mark && mark > lo && mark < hi ? `<line x1="${sx(mark).toFixed(1)}" x2="${sx(mark).toFixed(1)}" y1="${pad}" y2="${H - pad}" stroke="#12A46A" stroke-width="1.5" stroke-dasharray="3 3"/>` : ''}
      <path d="${d}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linecap="round"/>
      <circle cx="${cx}" cy="${cy}" r="6" fill="#F7931A" stroke="#fff" stroke-width="2"/></svg>`;
  }

  /** countdown ring */
  function ring(el, { remaining, total }) {
    const r = 32, c = 2 * Math.PI * r;
    const frac = Math.max(0, remaining / total);
    const color = remaining <= 0 ? '#E0465A' : remaining <= 10 ? '#F7931A' : '#12A46A';
    if (!el.querySelector('svg')) {
      el.innerHTML = `<svg width="74" height="74" viewBox="0 0 74 74"><circle cx="37" cy="37" r="${r}" fill="none" stroke="#EEF0F5" stroke-width="6"/>
        <circle class="fg" cx="37" cy="37" r="${r}" fill="none" stroke-width="6" stroke-linecap="round" stroke-dasharray="${c}"/></svg><div class="lbl"></div>`;
    }
    const fg = el.querySelector('.fg');
    fg.style.stroke = color;
    fg.style.strokeDashoffset = String(c * (1 - frac));
    el.querySelector('.lbl').textContent = Math.max(0, Math.ceil(remaining)) + 's';
  }

  /** isometric cube for confirmations */
  function cube(filled) {
    return `<div class="cube ${filled ? 'filled' : 'pending'}"><svg viewBox="0 0 92 104">
      <polygon class="top" points="46,2 90,27 46,52 2,27"/>
      <polygon class="left" points="2,27 46,52 46,102 2,77"/>
      <polygon class="right" points="90,27 46,52 46,102 90,77"/></svg></div>`;
  }

  window.Charts = { stepChart, lineChart, costCurve, ring, cube, kfmt };
})();
