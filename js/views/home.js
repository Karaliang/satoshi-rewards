/* Home 總覽 — US1, FR1, FR2 */
(function () {
  const { t, t2, bi, esc } = window.I18N;
  const F = window.Fmt;

  const EXAMPLE = {
    mode: 'merge',
    sources: [
      { code: 'pay', balance: 1200, expires_at: '2026-12-31' },
      { code: 'mart', balance: 3500, expires_at: '2027-03-31' },
      { code: 'bank', balance: 3200, expires_at: '2027-06-30' },
      { code: 'air', name: 'Air Miles', name_zh: '航空哩程', value_per_point: '0.30', min_redeem: 2000, fee_rate: '0.015', fixed_fee: '2.00', balance: 0, expires_at: '2027-09-30', color: 'bank' },
    ],
  };

  function greeting() {
    const h = new Date().getHours();
    return h < 12 ? 'good_morning' : h < 18 ? 'good_afternoon' : 'good_evening';
  }

  function openImport(points) {
    const rows = points.sources.map((s) => `<tr data-code="${esc(s.code)}"><td>${esc(F.srcName(s))}<br><small class="faint">${esc(s.code)}</small></td>
      <td><input type="number" min="0" step="1" value="${s.balance}" data-f="balance"></td>
      <td><input type="date" value="${esc(s.expires_at || '')}" data-f="expires_at"></td></tr>`).join('');
    App.modal(`
      <h3>${bi('import_title')}</h3>
      <p class="muted" style="margin:4px 0 16px;font-size:14px">FR1 · POST /api/points/import</p>
      <div class="seg" id="impTabs" style="margin-bottom:16px"><button class="on" data-tab="manual">${esc(t('import_manual'))}</button><button data-tab="json">${esc(t('import_json'))}</button></div>
      <div data-pane="manual">
        <table><thead><tr><th>${esc(t('source'))}</th><th>${esc(t('balance'))}</th><th>${esc(t('expires'))}</th></tr></thead><tbody>${rows}</tbody></table>
      </div>
      <div data-pane="json" style="display:none">
        <p class="muted" style="font-size:13.5px;margin:0 0 10px">${esc(t('import_hint'))}</p>
        <textarea id="impJson" spellcheck="false">${esc(JSON.stringify({ mode: 'merge', sources: points.sources.map((s) => ({ code: s.code, balance: s.balance, expires_at: s.expires_at })) }, null, 2))}</textarea>
      </div>
      <div class="field-err" id="impErr"></div>
      <div class="actions">
        <button class="btn btn-ghost btn-sm" id="impExample" style="margin-right:auto;display:none">${esc(t('load_example'))}</button>
        <button class="btn btn-ghost btn-sm" data-close>${esc(t('cancel'))}</button>
        <button class="btn btn-dark btn-sm" id="impGo">${esc(t('import_btn'))}</button>
      </div>`, (m, close) => {
      let tab = 'manual';
      m.querySelector('#impTabs').onclick = (e) => {
        const b = e.target.closest('button'); if (!b) return;
        tab = b.dataset.tab;
        m.querySelectorAll('#impTabs button').forEach((x) => x.classList.toggle('on', x === b));
        m.querySelectorAll('[data-pane]').forEach((p) => (p.style.display = p.dataset.pane === tab ? '' : 'none'));
        m.querySelector('#impExample').style.display = tab === 'json' ? '' : 'none';
      };
      m.querySelector('#impExample').onclick = () => { m.querySelector('#impJson').value = JSON.stringify(EXAMPLE, null, 2); };
      m.querySelector('[data-close]').onclick = close;
      m.querySelector('#impGo').onclick = async () => {
        const err = m.querySelector('#impErr');
        err.textContent = '';
        let payload;
        if (tab === 'json') {
          try { payload = JSON.parse(m.querySelector('#impJson').value); } catch (e) { err.textContent = 'JSON: ' + e.message; return; }
        } else {
          payload = { mode: 'merge', sources: [...m.querySelectorAll('tbody tr')].map((tr) => ({
            code: tr.dataset.code,
            balance: Number(tr.querySelector('[data-f=balance]').value),
            expires_at: tr.querySelector('[data-f=expires_at]').value || null,
          })) };
        }
        try {
          const r = await API.importPoints(payload);
          close();
          App.toast('✓ ' + esc(t('import_done', { n: r.imported })), 'ok');
          App.remount();
        } catch (e) { err.textContent = F.errMsg(e); }
      };
    });
  }

  const Home = {
    async mount(root) {
      const [points, ledger] = await Promise.all([API.points(), API.ledger()]);
      const price = App.quotePrice();
      const bal = ledger.balance_sats;
      const approx = Engine.satsToTwd(bal, price).round(0);

      // card stack: soonest expiry in front
      const ordered = [...points.sources].sort((a, b) => (a.days_left ?? 1e9) - (b.days_left ?? 1e9));
      const stackCards = ordered.slice(0, 3).map((s, i) => App.pointCard(s, { cls: 'pos-' + i, href: `#/redeem?src=${s.code}` })).join('');

      // expiring alert: soonest within 30 days that can be redeemed
      const urgent = ordered.find((s) => s.expiring_soon && s.days_left >= 0 && s.balance > 0 && s.meets_minimum);
      let alertHtml;
      if (urgent) {
        const est = Engine.convert({ points: urgent.balance, value_per_point: urgent.value_per_point, fee_rate: urgent.fee_rate, fixed_fee: urgent.fixed_fee, price_twd: price });
        alertHtml = `<div class="card dark alert">
          <div class="ico">⏳</div>
          <div><h3>${esc(t('expire_in', { pts: F.fmtInt(urgent.balance), name: F.srcName(urgent), n: urgent.days_left }))}</h3>
          <p>${esc(t('redeem_now_for', { sats: F.fmtInt(est.sats) }))}<br>${esc(t2('expire_in', { pts: F.fmtInt(urgent.balance), name: F.srcName2(urgent), n: urgent.days_left }))}</p></div>
          <a class="btn btn-primary" href="#/redeem?src=${urgent.code}&pts=${urgent.balance}">${esc(t('redeem_n_points', { n: F.fmtInt(urgent.balance) }))}</a>
        </div>`;
      } else {
        alertHtml = `<div class="card dark alert"><div class="ico">✅</div>
          <div><h3>${esc(t('no_expiring'))}</h3><p>${esc(t('no_expiring_d'))}</p></div>
          <a class="btn btn-primary" href="#/backtest">${esc(t('go_backtest'))}</a></div>`;
      }
      const others = ordered.filter((s) => s !== urgent).slice(0, 2);
      const minis = others.map((s) => {
        if (s.meets_minimum) {
          return `<a class="card mini" href="#/redeem?src=${s.code}" style="text-decoration:none">
            <div class="src">${esc(F.srcName(s))}</div><h3>${bi('ready_to_redeem')}</h3>
            <span class="pill green">${esc(t('meets_min', { n: F.fmtInt(s.min_redeem) }))}</span></a>`;
        }
        const pctDone = Math.min(100, (s.balance / s.min_redeem) * 100);
        return `<div class="card mini"><div class="src">${esc(F.srcName(s))}</div>
          <h3>${esc(t('points_short', { n: F.fmtInt(s.shortfall) }))}</h3>
          <div class="progress"><i style="width:${pctDone}%"></i></div>
          <div class="foot">${esc(t2('short_detail', { n: F.fmtInt(s.shortfall), min: F.fmtInt(s.min_redeem) }))}</div></div>`;
      }).join('');

      root.innerHTML = `
        <section class="grid home-top">
          <div class="card">
            <p class="greet">${esc(t(greeting()))}, demo01 <span class="zh-sub">${esc(t2(greeting()))}</span></p>
            <p class="stack-label">${bi('your_stack')}</p>
            <div class="hero-num display"><span class="num" id="heroNum">0</span><span class="sats-unit">sats</span></div>
            <p class="approx">≈ <b>NT$${F.fmtDec(approx, 0)}</b> ${esc(t('at_today_quote'))} <span class="zh-sub">${esc(t2('at_today_quote'))}</span></p>
            <div id="stepChart" style="margin-top:34px;height:230px"></div>
            ${bal === 0 ? `<p class="faint" style="text-align:center">${esc(t('empty_stack'))}</p>` : ''}
          </div>
          <div style="position:relative">
            <div class="stack-total">
              <div class="label">${esc(t('points_value'))}</div>
              <div class="val">${App.twdSmart(points.total_value_twd)}</div>
              <div class="sub">${esc(t2('n_sources', { n: points.sources.length }))}</div>
            </div>
            <div class="stack">${stackCards}</div>
            <div class="home-actions"><button class="btn btn-ghost btn-sm" id="btnImport">⤓ ${esc(t('import_points'))}</button></div>
          </div>
        </section>
        <section class="grid home-bottom">${alertHtml}${minis}</section>`;

      // count-up animation for the hero number
      const el = root.querySelector('#heroNum');
      const start = performance.now(), dur = 700;
      const tick = (now) => {
        const k = Math.min(1, (now - start) / dur);
        el.textContent = F.fmtInt(Math.round(bal * (1 - Math.pow(1 - k, 3))));
        if (k < 1) this._raf = requestAnimationFrame(tick);
      };
      this._raf = requestAnimationFrame(tick);

      // stack history (ledger is append-only → running sum)
      const asc = [...ledger.entries].sort((a, b) => a.created_at.localeCompare(b.created_at));
      let run = 0;
      const pts = asc.map((e) => { run += e.delta_sats; return { t: Date.parse(e.created_at), v: run, label: F.fmtDate(e.created_at) }; });
      if (pts.length) {
        pts.push({ t: Math.max(Date.now(), pts[pts.length - 1].t + 86400000), v: run });
        Charts.stepChart(root.querySelector('#stepChart'), pts);
      }
      root.querySelector('#btnImport').onclick = () => openImport(points);
    },
    unmount() { cancelAnimationFrame(this._raf); },
  };

  App.views.home = Home;
})();
