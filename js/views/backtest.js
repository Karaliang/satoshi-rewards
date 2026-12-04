/* Backtest 回測 — US4, FR7, FR8 */
(function () {
  const { t, t2, bi, esc } = window.I18N;
  const F = window.Fmt;

  const Backtest = {
    async mount(root) {
      this.root = root;
      const saved = JSON.parse(localStorage.getItem('sr_bt') || 'null');
      this.p = saved || { source_code: 'pay', points_per_month: 1000, period: 'illustrative_up', expiry_rate: '0.10', scenario: '0' };
      this.renderFrame();
      await this.run();
    },

    renderFrame() {
      const p = this.p;
      const sel = (v, cur) => (v === cur ? 'selected' : '');
      this.root.innerHTML = `
        <section class="bt-head">
          <div>
            <h1 class="bt-title">${esc(t('bt_title'))}</h1>
            <p class="bt-sub">${esc(t2('bt_sub'))}</p>
          </div>
          <div class="params">
            <div class="param"><label for="ppm">${esc(t('ppm'))}</label>
              <div class="ctl-wrap"><input id="ppm" class="ctl num" type="number" min="1" step="100" value="${p.points_per_month}"><span>Pay Points</span></div></div>
            <div class="param"><label for="period">${esc(t('period'))}</label>
              <select id="period" class="ctl">
                <option value="illustrative_up" ${sel('illustrative_up', p.period)}>${I18N.lang === 'en' ? 'Last 12 months · illustrative ↑' : '最近 12 個月・示意上漲'}</option>
                <option value="illustrative_down" ${sel('illustrative_down', p.period)}>${I18N.lang === 'en' ? 'Alt. period · illustrative ↓' : '對照期間・示意下跌'}</option>
                <option value="coingecko_12m" ${sel('coingecko_12m', p.period)}>${I18N.lang === 'en' ? 'Last 12 months · CoinGecko' : '最近 12 個月・CoinGecko'}</option>
              </select></div>
            <div class="param"><label for="exp">${esc(t('expiry_kept'))}</label>
              <select id="exp" class="ctl">${['0', '0.05', '0.10', '0.20', '0.30'].map((v) => `<option value="${v}" ${sel(v, p.expiry_rate)}>${Math.round(Number(v) * 100)}%</option>`).join('')}</select></div>
            <div class="param scen"><label>${esc(t('price_scenario'))}</label>
              <div class="seg" id="scen">
                <button data-s="-0.30" class="${p.scenario === '-0.30' ? 'on' : ''}">−30%</button>
                <button data-s="0" class="${p.scenario === '0' ? 'on' : ''}">${esc(t('today'))}</button>
                <button data-s="0.30" class="${p.scenario === '0.30' ? 'on' : ''}">+30%</button>
              </div></div>
          </div>
        </section>
        <section class="grid bt-grid">
          <div class="card">
            <div class="bt-chart-head">
              <h2 class="card-title">${esc(t('value_of_rewards'))}</h2>
              <span class="pill orange" id="srcPill">…</span>
            </div>
            <div id="chart" style="margin-top:18px;min-height:300px"></div>
            <div class="bt-legend">
              <span><i style="background:var(--orange)"></i>${esc(t('a_monthly'))}</span>
              <span><i style="background:repeating-linear-gradient(90deg,var(--pay-1) 0 6px,transparent 6px 10px)"></i>${esc(t('b_lump'))}</span>
              <span><i style="background:#A3A8BA"></i>${esc(t('c_keep'))}</span>
              <span id="scenNote" style="margin-left:auto"></span>
            </div>
          </div>
          <div class="results" id="results"></div>
        </section>
        <p class="bt-note" id="note" style="text-align:right"></p>`;

      const upd = (k, v) => { this.p[k] = v; localStorage.setItem('sr_bt', JSON.stringify(this.p)); this.run(); };
      const ppm = this.root.querySelector('#ppm');
      ppm.addEventListener('change', () => upd('points_per_month', Math.max(1, parseInt(ppm.value, 10) || 1000)));
      this.root.querySelector('#period').onchange = (e) => upd('period', e.target.value);
      this.root.querySelector('#exp').onchange = (e) => upd('expiry_rate', e.target.value);
      this.root.querySelector('#scen').onclick = (e) => {
        const b = e.target.closest('button'); if (!b) return;
        this.root.querySelectorAll('#scen button').forEach((x) => x.classList.toggle('on', x === b));
        upd('scenario', b.dataset.s);
      };
    },

    async run() {
      const seq = (this.seq = (this.seq || 0) + 1);
      let r;
      try {
        r = await API.backtest(this.p);
      } catch (e) {
        App.toast('⚠ ' + esc(F.errMsg(e)), 'err');
        return;
      }
      if (seq !== this.seq) return;
      this.r = r;
      if (r.fallback_reason) App.toast('⚠ ' + esc(t('cg_fallback')) + ` (${esc(r.fallback_reason)})`, 'err');
      const pill = this.root.querySelector('#srcPill');
      pill.innerHTML = r.price_source === 'coingecko' ? `${esc(t('cg_prices'))} <b>${esc(t2('cg_prices'))}</b>` : `${esc(t('illustrative'))} <b>${esc(t2('illustrative'))}</b>`;
      pill.className = 'pill ' + (r.price_source === 'coingecko' ? 'green' : 'orange');

      const num = (arr) => arr.map((x) => Dec.of(x).toNumber());
      const labels = r.months.map((m) => F.monthName(m));
      Charts.lineChart(this.root.querySelector('#chart'), {
        labels,
        series: [
          { key: 'C', label: t('c_keep'), color: '#A3A8BA', width: 2.5, values: num(r.series.C), labelColor: '#5B6178' },
          { key: 'B', label: t('b_lump'), color: '#4B2FE0', width: 3, dash: '9 8', values: num(r.series.B) },
          { key: 'A', label: t('a_monthly'), color: '#F7931A', width: 4, fill: true, endDot: true, values: num(r.series.A), labelColor: '#1B1F3B' },
        ],
        tooltip: (i) => `<b>${esc(F.monthName(r.months[i], true))} ${r.months[i].slice(0, 4)}</b><br>
          <span class="faint" style="color:#B9BED0">${esc(t('price_line'))}: NT$${F.fmtDec(i === r.months.length - 1 ? r.scenario_price : r.prices[i], 0)}</span><br>
          <i class="sw" style="background:#F7931A"></i>A ${F.twd(r.series.A[i], 0)}<br>
          <i class="sw" style="background:#7C63F5"></i>B ${F.twd(r.series.B[i], 0)}<br>
          <i class="sw" style="background:#A3A8BA"></i>C ${F.twd(r.series.C[i], 0)}`,
      });

      const A = r.results.A, B = r.results.B, C = r.results.C;
      const diff = Dec.of(r.diff_a_vs_b);
      const diffStr = (diff.isNeg() ? '−' : '+') + 'NT$' + F.fmtDec(diff.isNeg() ? Dec.of(0).sub(diff) : diff, 0);
      const lastMonth = F.monthName(r.months[r.months.length - 1], true);
      const best = (k) => (r.best === k ? `<span class="pill ${k === 'A' ? 'orange' : 'green'} best-tag">★ ${esc(t('best'))}</span>` : '');
      this.root.querySelector('#results').innerHTML = `
        <div class="card dark res">${best('A')}
          <div class="label">${esc(t('a_card'))}</div>
          <div class="val">${F.twd(A.value_twd, 0)}</div>
          <div class="diff">${esc(t('vs_lump', { d: diffStr }))}</div>
          <div class="sub">${F.fmtInt(A.sats)} sats · ${esc(t('fees_total', { n: F.fmtDec(A.fees_twd, 0) }))}</div>
        </div>
        <div class="card res">${best('B')}
          <div class="label">${esc(t('b_card', { m: lastMonth }))}</div>
          <div class="val">${F.twd(B.value_twd, 0)}</div>
          <div class="sub">${F.fmtInt(B.sats)} sats · ${esc(t('fees_total', { n: F.fmtDec(B.fees_twd, 0) }))}</div>
        </div>
        <div class="card res">${best('C')}
          <div class="label">${esc(t('c_card', { p: Math.round(Number(r.params.expiry_rate) * 100) + '%' }))}</div>
          <div class="val">${F.twd(C.value_twd, 0)}</div>
          <div class="sub">${esc(t('still_points'))} · ${F.fmtInt(C.points_left)} pts</div>
        </div>`;
      const scen = Number(r.params.scenario);
      this.root.querySelector('#scenNote').textContent = scen ? t('scenario_note', { p: 'NT$' + F.fmtDec(r.scenario_price, 0), s: (scen > 0 ? '+' : '') + Math.round(scen * 100) + '%' }) : '';
      const src = r.price_source === 'coingecko' ? 'CoinGecko BTC/TWD' : (I18N.lang === 'en' ? 'illustrative prices (simulated)' : '示意價格（模擬）');
      this.root.querySelector('#note').innerHTML = `${esc(t('bt_note', { src }))}<br><span class="faint">${esc(t2('bt_note', { src }))}</span>`;
    },
  };

  App.views.backtest = Backtest;
})();
