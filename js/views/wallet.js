/* Wallet 錢包 — US3, FR6 */
(function () {
  const { t, t2, bi, esc } = window.I18N;
  const F = window.Fmt;

  const Wallet = {
    async mount(root) {
      this.root = root;
      this.unit = localStorage.getItem('sr_unit') || 'sats';
      this.filter = 'all';
      this.open = new Set();
      this.data = await API.ledger();
      this.render();
    },

    balanceHtml() {
      const b = this.data.balance_sats;
      const price = App.quotePrice();
      if (this.unit === 'btc') return `<span class="num">${Engine.satsToBtc(b).toFixed(8)}</span><span class="sats-unit">BTC</span>`;
      if (this.unit === 'twd') return `<span class="num">${F.fmtDec(Engine.satsToTwd(b, price), 0)}</span><span class="sats-unit">NT$</span>`;
      return `<span class="num">${F.fmtInt(b)}</span><span class="sats-unit">sats</span>`;
    },

    render() {
      const d = this.data;
      const price = App.quotePrice();
      const approx = Engine.satsToTwd(d.balance_sats, price).round(0);
      const totalBySrc = Object.values(d.by_source).reduce((a, b) => a + b, 0) || 1;
      const srcMeta = Object.fromEntries(d.sources.map((s) => [s.code, s]));
      const comp = Object.entries(d.by_source).filter(([, v]) => v > 0);
      const fallbackColor = (code) => (srcMeta[code] && srcMeta[code].color) || 'bank';

      this.root.innerHTML = `
        <section class="grid wallet-top">
          <div class="card">
            <div class="bal-head">
              <span class="muted">${esc(t('balance_sim'))} <span class="zh-sub">${esc(t2('balance_sim'))}</span></span>
              <div class="seg" id="unitSeg">
                <button data-u="sats" class="${this.unit === 'sats' ? 'on' : ''}">sats</button>
                <button data-u="btc" class="${this.unit === 'btc' ? 'on' : ''}">BTC</button>
                <button data-u="twd" class="${this.unit === 'twd' ? 'on' : ''}">NT$</button>
              </div>
            </div>
            <div class="hero-num display" id="balNum" style="margin-top:22px">${this.balanceHtml()}</div>
            <p class="approx">${this.unit === 'twd' ? F.fmtInt(d.balance_sats) + ' sats' : '≈ NT$' + F.fmtDec(approx, 0) + ' ' + esc(t('at_today_quote'))}</p>
            <div class="compbar">${comp.map(([code, v]) => `<i style="flex-grow:${v};background:linear-gradient(90deg,var(--${fallbackColor(code)}-1),var(--${fallbackColor(code)}-2))" title="${esc(code)} ${F.fmtInt(v)}"></i>`).join('') || '<i style="flex-grow:1;background:var(--surface-2)"></i>'}</div>
            <div class="legend">
              ${comp.map(([code, v]) => `<span><i class="sw" style="background:var(--${fallbackColor(code)}-1)"></i>${esc(srcMeta[code] ? F.srcName(srcMeta[code]) : code)} ${F.fmtInt(v)}</span>`).join('')}
              ${d.withdrawn_sats ? `<span><i class="sw" style="background:var(--orange)"></i>${esc(t('withdraw'))} −${F.fmtInt(d.withdrawn_sats)}</span>` : ''}
              <span class="right">${esc(t2('by_source'))}</span>
            </div>
          </div>
          <div class="wallet-stats">
            <div class="card stat"><div class="label">${esc(t('points_redeemed'))}</div><div class="val">${App.twdSmart(d.points_value_redeemed)}</div><div class="sub">${esc(t2('n_redemptions', { n: d.redemption_count }))}</div></div>
            <div class="card stat"><div class="label">${esc(t('fees_paid'))}</div><div class="val">${F.twd(d.fees_paid)}</div><div class="sub">${esc(t2('fee_share', { p: F.pct(d.fee_ratio) }))}</div></div>
          </div>
        </section>
        <section class="grid">
          <div class="card">
            <div class="bal-head">
              <h2 class="card-title">${bi('activity')}</h2>
              <div class="seg" id="filterSeg">
                <button data-f="all" class="${this.filter === 'all' ? 'on' : ''}">${esc(t('all'))}</button>
                <button data-f="redeem" class="${this.filter === 'redeem' ? 'on' : ''}">${esc(t('redeem'))}</button>
                <button data-f="withdraw" class="${this.filter === 'withdraw' ? 'on' : ''}">${esc(t('withdraw'))}</button>
              </div>
            </div>
            <table class="table">
              <thead><tr><th style="padding-left:74px">${esc(t('col_item'))}</th><th>${esc(t('col_converted'))}</th><th>${esc(t('col_quote'))}</th><th class="num-r">${esc(t('col_sats'))}</th></tr></thead>
              <tbody id="rows"></tbody>
            </table>
          </div>
        </section>`;
      this.renderRows();
      this.root.querySelector('#unitSeg').onclick = (e) => {
        const b = e.target.closest('button'); if (!b) return;
        this.unit = b.dataset.u; localStorage.setItem('sr_unit', this.unit); this.render();
      };
      this.root.querySelector('#filterSeg').onclick = (e) => {
        const b = e.target.closest('button'); if (!b) return;
        this.filter = b.dataset.f;
        this.root.querySelectorAll('#filterSeg button').forEach((x) => x.classList.toggle('on', x === b));
        this.renderRows();
      };
      this.root.querySelector('#rows').onclick = (e) => {
        const tr = e.target.closest('tr.row'); if (!tr) return;
        const id = tr.dataset.id;
        this.open.has(id) ? this.open.delete(id) : this.open.add(id);
        this.renderRows();
      };
    },

    renderRows() {
      const rows = this.data.entries.filter((e) => this.filter === 'all' || (this.filter === 'redeem' ? e.type === 'redeem' : e.type !== 'redeem'));
      const tb = this.root.querySelector('#rows');
      if (!rows.length) { tb.innerHTML = `<tr><td colspan="4" class="empty">${esc(t('no_activity'))}</td></tr>`; return; }
      tb.innerHTML = rows.map((e) => {
        const d = e.detail || {};
        let main, conv, quote, detail;
        if (e.type === 'redeem') {
          main = `<div class="tx-main"><div class="tx-swatch ${esc(d.color)}"></div><div><b>${esc(F.srcName({ name: d.source_name, name_zh: d.source_name_zh }))}, ${F.fmtInt(d.points)} pts</b><small>${esc(F.fmtDateTime(e.created_at))}</small></div></div>`;
          conv = F.twd(d.net);
          quote = `${F.fmtDec(d.price_twd, 0)} <span class="pill ${d.quote_source === 'fixed' ? 'orange' : 'gray'}" style="margin-left:4px">${esc(d.quote_source === 'fixed' ? t('src_fixed') : 'CoinGecko')}</span>`;
          detail = `
            <div><span>${esc(t('breakdown'))}</span>${F.twd(d.gross)} − ${F.twd(d.fee)} − ${F.twd(d.fixed_fee)} = <b>${F.twd(d.net)}</b></div>
            <div><span>${esc(t('total_cost', { p: '' }))}</span>${F.pct(d.cost_ratio)}</div>
            <div><span>${esc(t('dust'))}</span>${esc(d.dust_sats)} sat</div>
            <div><span>${esc(t('quote_id'))}</span><code>${esc(d.quote_id)}</code></div>
            <div><span>${esc(t('idem_key'))}</span><code>${esc(d.idempotency_key)}</code></div>
            <div><span>ledger</span><code>${esc(e.id)} → ${esc(e.ref_id)}</code></div>
            <div><span>${esc(t('status'))}</span>${esc(d.status)}</div>`;
        } else {
          const st = d.status;
          main = `<div class="tx-main"><div class="tx-swatch withdraw">${e.type === 'refund' ? '↩' : '↗'}</div><div><b>${esc(e.type === 'refund' ? t('refund') : t('withdrawal_to', { a: (d.address || '').slice(0, 8) + '…' + (d.address || '').slice(-6) }))}</b><small>${esc(F.fmtDateTime(e.created_at))} · <span class="pill ${st === 'confirmed' ? 'green' : st === 'failed' ? 'red' : 'orange'}" style="padding:1px 8px;font-size:11.5px">${esc(t('st_' + st))}</span></small></div></div>`;
          conv = `<span class="muted">${esc(t('network_fee_incl', { n: F.fmtInt(d.fee_sats || 0) }))}</span>`;
          quote = `<span class="muted">testnet4${d.simulated ? ' · ' + esc(t('sim_badge')) : ''}</span>`;
          detail = `
            <div><span>address</span><code>${esc(d.address)}</code></div>
            <div><span>txid</span><code>${esc(d.txid)}</code></div>
            <div><span>${esc(t('network_fee'))}</span>${F.fmtInt(d.fee_sats)} sats (${d.fee_rate} sat/vB × ${d.tx_vbytes} vB)</div>
            <div><span>${esc(t('arrives'))}</span>${F.fmtInt(d.amount_received)} sats</div>
            <div><span>confirmations</span>${d.confirmations}/3</div>`;
        }
        const neg = e.delta_sats < 0;
        return `<tr class="row" data-id="${esc(e.id)}"><td>${main}</td><td class="hide-m">${conv}</td><td class="hide-m">${quote}</td>
          <td class="sats-delta ${neg ? 'neg' : ''}">${neg ? '−' : '+'}${F.fmtInt(Math.abs(e.delta_sats))}</td></tr>
          ${this.open.has(e.id) ? `<tr class="detail-row"><td colspan="4"><div class="detail-grid">${detail}</div></td></tr>` : ''}`;
      }).join('');
    },
  };

  App.views.wallet = Wallet;
})();
