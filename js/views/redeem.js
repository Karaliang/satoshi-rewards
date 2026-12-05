/* Redeem 兌換 — US2, US3, FR3–FR5（核心 Demo 頁） */
(function () {
  const { t, t2, bi, esc } = window.I18N;
  const F = window.Fmt;
  const LOCK = () => window.SR_CONFIG.QUOTE_LOCK_S;

  const Redeem = {
    async mount(root, params) {
      this.root = root;
      this.points = await API.points();
      const list = this.points.sources;
      const byDays = [...list].sort((a, b) => (a.days_left ?? 1e9) - (b.days_left ?? 1e9));
      this.src = list.find((s) => s.code === params.src) || byDays.find((s) => s.meets_minimum && s.balance > 0) || list[0];
      const want = parseInt(params.pts, 10);
      this.amount = Number.isFinite(want) ? want : this.defaultAmount(this.src);
      this.preview = null; this.previewErr = null; this.deadline = 0; this.result = null; this.busy = false;
      this.render();
      this.requestPreview(0);
      this.timer = setInterval(() => this.tick(), 250);
    },
    unmount() { clearInterval(this.timer); clearTimeout(this.debounce); this.seq = (this.seq || 0) + 1; },

    defaultAmount(s) { return s.balance >= s.min_redeem ? s.balance : s.min_redeem; },

    render() {
      const s = this.src;
      const list = this.points.sources;
      const max = Math.max(s.balance, s.min_redeem);
      this.root.innerHTML = `
        <section class="grid redeem-grid">
          <div class="redeem-left">
            <div class="card amount-card">
              <div id="srcCard">${App.pointCard(s, { perPoint: true })}</div>
              <div>
                <div class="src-tabs" role="tablist" aria-label="${esc(t('choose_source'))}">
                  ${list.map((x) => `<button data-code="${esc(x.code)}" class="${x.code === s.code ? 'on' : ''}"><i class="tx-swatch ${esc(x.color)}" style="width:14px;height:14px;border-radius:5px"></i>${esc(F.srcName(x))}</button>`).join('')}
                </div>
                <label class="amount-label" for="amt">${bi('how_many')}</label>
                <input id="amt" class="amount-input num" inputmode="numeric" autocomplete="off" value="${F.fmtInt(this.amount)}">
                <input id="rng" class="range" type="range" min="0" max="${max}" step="1" value="${Math.min(this.amount, max)}" ${s.balance === 0 ? 'disabled' : ''}
                  style="--c1:var(--${s.color}-1);--c2:var(--${s.color}-2)">
                <div class="chips">
                  <button class="chip" data-v="min">${esc(t('min_chip', { n: F.fmtInt(s.min_redeem) }))}</button>
                  <button class="chip" data-v="25">25%</button>
                  <button class="chip" data-v="50">50%</button>
                  <button class="chip" data-v="max">${esc(t('max'))}</button>
                </div>
              </div>
            </div>
            <div class="card">
              <h2 class="card-title">${bi('where_points_go')}</h2>
              <div class="path" id="path"></div>
              <div class="notebox"><div id="curve"></div><p id="curveText"></p></div>
            </div>
          </div>
          <aside class="card receipt" id="receipt" aria-live="polite"></aside>
        </section>`;

      const amt = this.root.querySelector('#amt');
      const rng = this.root.querySelector('#rng');
      amt.addEventListener('input', () => {
        const digits = amt.value.replace(/[^\d]/g, '');
        const v = digits ? parseInt(digits, 10) : 0;
        this.setAmount(v, { fromInput: true });
      });
      amt.addEventListener('blur', () => { amt.value = F.fmtInt(this.amount); });
      rng.addEventListener('input', () => this.setAmount(parseInt(rng.value, 10)));
      this.root.querySelector('.chips').onclick = (e) => {
        const b = e.target.closest('.chip'); if (!b) return;
        const v = b.dataset.v;
        const n = v === 'min' ? s.min_redeem : v === 'max' ? s.balance : Math.floor((s.balance * Number(v)) / 100);
        this.setAmount(n);
      };
      this.root.querySelector('.src-tabs').onclick = (e) => {
        const b = e.target.closest('button'); if (!b) return;
        const ns = list.find((x) => x.code === b.dataset.code);
        if (!ns || ns === this.src) return;
        this.src = ns; this.amount = this.defaultAmount(ns); this.result = null;
        history.replaceState(null, '', `#/redeem?src=${ns.code}`);
        this.render(); this.requestPreview(0);
      };
      this.markChips();
      this.renderPath();
      this.renderReceipt();
    },

    setAmount(v, { fromInput = false } = {}) {
      this.amount = Math.max(0, Math.min(v, 99999999));
      this.result = null;
      const amt = this.root.querySelector('#amt');
      const rng = this.root.querySelector('#rng');
      if (!fromInput) amt.value = F.fmtInt(this.amount);
      else { amt.value = this.amount ? F.fmtInt(this.amount) : ''; amt.setSelectionRange(amt.value.length, amt.value.length); }
      rng.value = this.amount;
      this.markChips();
      this.requestPreview(220);
    },
    markChips() {
      const s = this.src;
      const rng = this.root.querySelector('#rng');
      const max = Number(rng.max) || 1;
      rng.style.setProperty('--fill', Math.min(100, (Math.min(this.amount, max) / max) * 100) + '%');
      this.root.querySelectorAll('.chip').forEach((c) => {
        const v = c.dataset.v;
        const n = v === 'min' ? s.min_redeem : v === 'max' ? s.balance : Math.floor((s.balance * Number(v)) / 100);
        c.classList.toggle('on', n === this.amount && n > 0);
        c.disabled = n < s.min_redeem || n > s.balance;
      });
    },

    requestPreview(delay) {
      clearTimeout(this.debounce);
      this.loading = true;
      this.renderReceipt();
      const seq = (this.seq = (this.seq || 0) + 1);
      this.debounce = setTimeout(async () => {
        try {
          const p = await API.preview(this.src.code, this.amount);
          if (seq !== this.seq) return;
          this.preview = p; this.previewErr = null;
          this.deadline = Date.now() + p.expires_in * 1000;
          this.idemKey = F.uuid(); // one idempotency key per locked quote
        } catch (e) {
          if (seq !== this.seq) return;
          this.preview = null; this.previewErr = e;
        }
        this.loading = false;
        this.renderPath();
        this.renderReceipt();
      }, delay);
    },

    remaining() { return this.preview ? Math.max(0, (this.deadline - Date.now()) / 1000) : 0; },
    tick() {
      if (!this.preview || this.result) return;
      const ring = this.root.querySelector('#ring');
      const rem = this.remaining();
      if (ring) Charts.ring(ring, { remaining: rem, total: LOCK() });
      const expired = rem <= 0;
      if (expired !== this._expired) { this._expired = expired; this.renderReceipt(); }
    },

    renderPath() {
      const p = this.preview;
      const s = this.src;
      const el = this.root.querySelector('#path');
      if (!el) return;
      const gross = p ? p.gross : Dec.of(this.amount).mul(s.value_per_point).toFixed(2);
      const fees = p ? Dec.of(p.fee).add(p.fixed_fee).toFixed(2) : null;
      const unitTwd = (v) => String(v).replace(/^(-?)NT\$/, '$1<span class="u">NT$</span>');
      el.innerHTML = `
        <div class="pnode n1"><div class="l">${esc(t('points_value'))}</div><div class="v">${unitTwd(App.twdSmart(gross))}</div></div>
        <div class="parrow">${fees ? esc(t('fees_label', { n: F.fmtDec(fees, Dec.of(fees).round(0).cmp(fees) === 0 ? 0 : 2) })) : '—'}
          <svg width="150" height="12" viewBox="0 0 150 12"><path d="M2 6h134" stroke="#B9BED0" stroke-width="2" stroke-dasharray="6 6"/><path d="M138 1l10 5-10 5z" fill="#B9BED0"/></svg></div>
        <div class="pnode n2"><div class="l">${esc(t('you_convert'))}</div><div class="v">${p ? unitTwd(App.twdSmart(p.net)) : '—'}</div></div>
        <div class="parrow">${esc(t('btc_quote'))}
          <svg width="150" height="12" viewBox="0 0 150 12"><path d="M2 6h134" stroke="#B9BED0" stroke-width="2" stroke-dasharray="6 6"/><path d="M138 1l10 5-10 5z" fill="#B9BED0"/></svg></div>
        <div class="pnode n3"><div class="l">${esc(t('you_get'))}</div><div class="v">${p ? F.fmtInt(p.sats) + ' <span class="u">sats</span>' : '—'}</div></div>`;

      // small-redemption cost curve
      const price = p ? p.price_twd : App.quotePrice();
      const ratio = (n) => Dec.of(Engine.convert({ points: Math.max(1, Math.round(n)), value_per_point: s.value_per_point, fee_rate: s.fee_rate, fixed_fee: s.fixed_fee, price_twd: price }).cost_ratio).toNumber();
      // 划算門檻：固定費用占比降到 0.2% 以下（點數價值 ≥ 固定費用 ÷ 0.2%，預設 NT$2 → NT$1,000）
      const GOOD_FIXED_SHARE = '0.002';
      const goodValue = Dec.of(s.fixed_fee).div(GOOD_FIXED_SHARE);
      const good = Math.max(s.min_redeem, Math.ceil(goodValue.div(s.value_per_point).toNumber()));
      const small = Math.max(s.min_redeem, Math.round(Dec.of(200).div(s.value_per_point).toNumber()));
      const cur = Math.max(1, this.amount);
      Charts.costCurve(this.root.querySelector('#curve'), { fn: ratio, min: Math.max(1, Math.min(small, cur) * 0.6), max: Math.max(s.balance, cur, good * 4), current: cur, mark: good, color: `var(--${s.color}-1)` });
      const ff = F.twd(s.fixed_fee, 0), fr = F.pct(s.fee_rate, 1);
      const fixedShare = Dec.of(s.fixed_fee).div(Dec.of(s.value_per_point).mul(cur)).toNumber();
      const vars = { b: F.fmtInt(cur), pb: F.pct(ratio(cur)), ff, fr, pf: F.pct(fixedShare), g: F.fmtInt(good), gv: F.twd(Dec.of(good).mul(s.value_per_point).toFixed(0), 0), pg: F.pct(ratio(good)) };
      const isGood = cur >= good;
      this.root.querySelector('#curveText').innerHTML = `<b>${esc(t(isGood ? 'good_cost_title' : 'small_cost_title'))}</b> ${esc(t(isGood ? 'good_cost_body' : 'small_cost_body', vars))}<br><small>${esc(t('cost_curve_note', { ff, fr }))}</small>`;
    },

    renderReceipt() {
      const el = this.root.querySelector('#receipt');
      if (!el) return;
      if (this.result) return this.renderSuccess(el);
      const p = this.preview;
      const err = this.previewErr;
      const sk = this.loading && !p ? 'skeleton' : '';
      const rem = this.remaining();
      const expired = p && rem <= 0;
      const pctFee = Dec.of(this.src.fee_rate).mul(100).toString() + '%';
      el.classList.toggle('is-error', !!err);
      const srcLbl = p ? (p.quote_source === 'fixed' ? t('src_fixed') : t('src_coingecko')) : '';
      el.innerHTML = `
        <div class="receipt-head">
          <div><h2 class="card-title">${esc(t('receipt_preview'))}</h2><div class="zh-sub">${esc(t2('receipt_preview'))}</div></div>
          <div class="ring" id="ring" title="${esc(t('lock_note'))}"></div>
        </div>
        <div class="rrow"><span>${F.fmtInt(this.amount)} pts × NT$${F.fmtDec(this.src.value_per_point, 2)}</span><span class="r ${sk}">${p ? F.twd(p.gross) : err ? '—' : 'NT$0,000.00'}</span></div>
        <div class="rrow"><span>${esc(t('spread_fee', { p: pctFee }))}</span><span class="r ${sk}">${p ? '− ' + F.twd(p.fee) : err ? '—' : '− NT$00.00'}</span></div>
        <div class="rrow"><span>${esc(t('fixed_fee'))}</span><span class="r ${sk}">${p ? '− ' + F.twd(p.fixed_fee) : err ? '—' : '− NT$0.00'}</span></div>
        <div class="rrow strong"><span>${esc(t('you_convert'))}</span><span class="r ${sk}">${p ? F.twd(p.net) : err ? '—' : 'NT$0,000.00'}</span></div>
        <div class="rrow small"><span>${p ? esc(t('quote_row', { src: srcLbl, t: F.fmtTime(p.quote_fetched_at, true) })) : 'BTC/TWD'}</span><span class="r ${sk}">${p ? 'NT$' + F.fmtDec(String(p.price_twd), 0) : '—'}</span></div>
        <div class="tear"></div>
        <div class="receive-label">${esc(t('you_receive'))} <span class="zh-sub">${esc(t2('you_receive'))}</span></div>
        <div class="receive-num display"><span class="num ${sk}">${p ? F.fmtInt(p.sats) : err ? '0' : '00,000'}</span><span class="sats-unit">sats</span></div>
        <div class="receive-meta">
          <span>${p ? Engine.satsToBtc(p.sats).toFixed(8) + ' BTC' : ''}</span>
          <span>${p ? esc(t('rounded_down', { n: p.dust_sats })) : ''}</span>
          <span>${p ? esc(t('total_cost', { p: F.pct(p.cost_ratio) })) : ''}</span>
        </div>
        ${err ? `<div class="receipt-error">⚠ ${esc(F.errMsg(err))}<br><small>${esc(I18N.lang === 'en' ? err.message_zh : err.message)}</small></div>` : ''}
        ${p && p.fallback_reason ? `<div class="receipt-warn">${esc(t('quote_fallback'))} (${esc(p.fallback_reason)})</div>` : ''}
        ${expired ? `<div class="receipt-warn">⏱ ${esc(t('quote_expired'))}</div>` : ''}
        <div class="receipt-actions">
          <button class="btn ${expired ? 'btn-primary' : 'btn-ghost'}" id="btnRefresh">${esc(t('refresh_quote'))}</button>
          <button class="btn ${expired ? 'btn-ghost' : 'btn-primary'}" id="btnConfirm" ${!p || expired || this.busy ? 'disabled' : ''}>${esc(t(this.busy ? 'confirming' : 'confirm_redemption'))}</button>
        </div>
        <div class="receipt-note">${esc(t2('lock_note'))}</div>`;
      if (p) Charts.ring(el.querySelector('#ring'), { remaining: rem, total: LOCK() });
      else Charts.ring(el.querySelector('#ring'), { remaining: 0, total: LOCK() });
      el.querySelector('#btnRefresh').onclick = () => this.requestPreview(0);
      el.querySelector('#btnConfirm').onclick = () => this.confirm();
    },

    async confirm() {
      if (!this.preview || this.busy) return;
      this.busy = true; this.renderReceipt();
      try {
        const r = await API.confirm(this.preview.quote_id, this.idemKey);
        this.result = r;
        if (r.replayed) App.toast(esc(t('replayed')));
        App.toast('✓ ' + esc(t('redeemed_ok', { sats: F.fmtInt(r.redemption.sats) })), 'ok');
        // refresh local balances
        this.points = await API.points();
        this.src = this.points.sources.find((x) => x.code === this.src.code) || this.src;
        this.root.querySelector('#srcCard').innerHTML = App.pointCard(this.src, { perPoint: true });
      } catch (e) {
        App.toast('⚠ ' + esc(F.errMsg(e)), 'err');
        if (e.code === 'QUOTE_EXPIRED' || e.code === 'QUOTE_NOT_FOUND' || e.code === 'DUPLICATE_SUBMISSION') this.requestPreview(0);
      }
      this.busy = false;
      this.renderReceipt();
    },

    renderSuccess(el) {
      const r = this.result.redemption;
      el.classList.remove('is-error');
      el.innerHTML = `
        <div class="success">
          <div class="check">✓</div>
          <h2 class="card-title">${esc(t('redeemed_title'))}</h2>
          <div class="zh-sub">${esc(t2('redeemed_title'))}</div>
          <div class="receive-num display" style="justify-content:center"><span>+${F.fmtInt(r.sats)}</span><span class="sats-unit">sats</span></div>
        </div>
        <div class="rrow"><span>${esc(F.srcName(r.source_name ? { name: r.source_name, name_zh: r.source_name_zh } : this.src))}</span><span class="r">${F.fmtInt(r.points)} pts</span></div>
        <div class="rrow"><span>${esc(t('you_convert'))}</span><span class="r">${F.twd(r.net)}</span></div>
        <div class="rrow"><span>BTC/TWD · ${esc(r.quote_source === 'fixed' ? t('src_fixed') : 'CoinGecko')}</span><span class="r">NT$${F.fmtDec(r.price_twd, 0)}</span></div>
        <div class="rrow small"><span>${esc(t('quote_id'))}</span><span class="r"><code>${esc(r.quote_id)}</code></span></div>
        <div class="tear"></div>
        <div class="rrow strong"><span>${esc(t('new_balance'))}</span><span class="r sats-text" style="font-size:22px">${F.fmtInt(this.result.balance_sats)} sats</span></div>
        <div class="receipt-actions">
          <button class="btn btn-ghost" id="btnMore">${esc(t('redeem_more'))}</button>
          <a class="btn btn-dark" href="#/wallet">${esc(t('view_wallet'))} →</a>
        </div>`;
      el.querySelector('#btnMore').onclick = () => { this.result = null; this.amount = this.defaultAmount(this.src); this.render(); this.requestPreview(0); };
    },
  };

  App.views.redeem = Redeem;
})();
