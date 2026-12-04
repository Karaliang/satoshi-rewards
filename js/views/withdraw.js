/* Withdraw 提領（Phase 2）— US6, FR9 */
(function () {
  const { t, t2, bi, esc } = window.I18N;
  const F = window.Fmt;
  const C = window.SR_CONFIG;
  // BIP-173 官方測試向量中的 testnet P2WPKH 地址（僅供示範格式）
  const EXAMPLE_ADDR = 'tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx';

  const Withdraw = {
    async mount(root) {
      this.root = root;
      const [list, fee] = await Promise.all([API.withdrawals(), API.feeEstimate()]);
      this.list = list.withdrawals;
      this.balance = list.balance_sats;
      this.fee = fee;
      this.address = localStorage.getItem('sr_wd_addr') || '';
      this.amount = Math.min(50000, this.balance);
      this.selected = this.list[0] || null;
      this.idemKey = F.uuid();
      this.render();
      this.poll = setInterval(() => this.refreshSelected(), 4000);
    },
    unmount() { clearInterval(this.poll); },

    render() {
      this.root.innerHTML = `
        <section class="grid wd-grid">
          <div class="card">
            <div class="wd-head">
              <div><h2 class="card-title">${esc(t('send_title'))}</h2><div class="zh-sub">${esc(t2('send_title'))}</div></div>
              <span class="pill orange">${esc(t('testnet_badge'))}</span>
            </div>
            <div class="field-label"><label for="addr">${esc(t('your_address'))}</label><button id="exAddr" type="button">${esc(t('paste_example'))}</button></div>
            <div class="input-box" id="addrBox"><input id="addr" spellcheck="false" autocomplete="off" placeholder="tb1q…" value="${esc(this.address)}"><span id="addrPill"></span></div>
            <div class="field-err" id="addrErr"></div>
            <div class="field-label" style="margin-top:6px"><label for="wamt">${esc(t('amount'))}</label></div>
            <div class="input-box" id="amtBox"><input id="wamt" class="big num" inputmode="numeric" value="${F.fmtInt(this.amount)}"><span class="unit">sats</span><span class="of">${esc(t('of_balance', { n: F.fmtInt(this.balance) }))}</span></div>
            <div class="fee-rows" id="feeRows"></div>
            <button class="btn btn-primary btn-block" id="btnSend"></button>
            <div class="receipt-note">${esc(t2('min_withdraw_note'))}</div>
            <div class="field-err" id="sendErr" style="text-align:center"></div>
          </div>
          <div class="card" id="status"></div>
        </section>`;
      const addr = this.root.querySelector('#addr');
      const wamt = this.root.querySelector('#wamt');
      addr.addEventListener('input', () => { this.address = addr.value.trim(); localStorage.setItem('sr_wd_addr', this.address); this.validate(); });
      this.root.querySelector('#exAddr').onclick = () => { addr.value = EXAMPLE_ADDR; addr.dispatchEvent(new Event('input')); };
      wamt.addEventListener('input', () => {
        const d = wamt.value.replace(/[^\d]/g, '');
        this.amount = d ? parseInt(d, 10) : 0;
        wamt.value = d ? F.fmtInt(this.amount) : '';
        this.validate();
      });
      this.root.querySelector('#btnSend').onclick = () => this.send();
      this.validate();
      this.renderStatus();
    },

    validate() {
      const v = window.Bech32.validateAddress(this.address);
      const box = this.root.querySelector('#addrBox');
      const pill = this.root.querySelector('#addrPill');
      const err = this.root.querySelector('#addrErr');
      if (!this.address) { pill.innerHTML = ''; box.classList.remove('bad'); err.textContent = ''; }
      else if (v.valid) { pill.innerHTML = `<span class="pill green">${esc(t('valid'))} · ${esc(v.type)}</span>`; box.classList.remove('bad'); err.textContent = ''; }
      else {
        pill.innerHTML = `<span class="pill red">${esc(t('invalid'))}</span>`; box.classList.add('bad');
        err.textContent = v.reason === 'mainnet' ? (I18N.lang === 'en' ? 'Mainnet address — use a testnet4 address (tb1…)' : '這是主網地址，請改用 testnet4 地址（tb1 開頭）')
          : v.reason === 'checksum' ? (I18N.lang === 'en' ? 'Checksum mismatch — check for typos' : '校驗碼錯誤，請檢查是否打錯') : (I18N.lang === 'en' ? 'Not a testnet address (must start with tb1)' : '非 testnet 地址（須為 tb1 開頭）');
      }
      const f = this.fee;
      const arrive = this.amount - f.fee_sats;
      this.root.querySelector('#feeRows').innerHTML = `
        <div class="rrow"><span>${esc(t('fee_rate_row'))}</span><span class="r">${f.fee_rate} sat/vB</span></div>
        <div class="rrow"><span>${esc(t('tx_size'))}</span><span class="r">${f.tx_vbytes} vB</span></div>
        <div class="rrow"><span>${esc(t('network_fee'))}</span><span class="r">− ${F.fmtInt(f.fee_sats)} sats</span></div>
        ${f.source === 'fallback' ? `<div class="receipt-warn" style="margin:4px 0 8px">${esc(t('fee_src_fallback', { n: f.fee_rate }))}</div>` : `<div class="faint" style="font-size:12px;text-align:right">mempool.space testnet4 · halfHourFee</div>`}
        <div class="hr"></div>
        <div class="arrives"><b>${esc(t('arrives'))}</b><span class="v">${arrive > 0 ? F.fmtInt(arrive) : 0} sats</span></div>`;
      const amtOk = this.amount >= C.WITHDRAW_MIN_SATS && this.amount <= this.balance && arrive >= 546;
      this.root.querySelector('#amtBox').classList.toggle('bad', this.amount > 0 && !amtOk);
      const btn = this.root.querySelector('#btnSend');
      btn.textContent = this.busy ? t('sending') : t('send_n', { n: F.fmtInt(this.amount) });
      btn.disabled = this.busy || !v.valid || !amtOk;
      const se = this.root.querySelector('#sendErr');
      se.textContent = this.amount > this.balance ? (I18N.lang === 'en' ? `Not enough sats (balance ${F.fmtInt(this.balance)})` : `sats 餘額不足（目前 ${F.fmtInt(this.balance)}）`)
        : this.amount > 0 && this.amount < C.WITHDRAW_MIN_SATS ? (I18N.lang === 'en' ? 'Minimum withdrawal is 1,000 sats' : '低於最低提領 1,000 sats') : '';
    },

    async send() {
      if (this.busy) return;
      this.busy = true; this.validate();
      try {
        const r = await API.withdraw(this.address, this.amount, this.idemKey);
        this.idemKey = F.uuid();
        this.balance = r.balance_sats;
        this.selected = r.withdrawal;
        this.list = [r.withdrawal, ...this.list.filter((w) => w.id !== r.withdrawal.id)];
        App.toast('✓ ' + esc(t('broadcast', { t: F.fmtTime(r.withdrawal.broadcast_at) })), 'ok');
        this.amount = Math.min(this.amount, this.balance);
        this.busy = false;
        this.render();
        return;
      } catch (e) {
        this.root.querySelector('#sendErr').textContent = F.errMsg(e);
        App.toast('⚠ ' + esc(F.errMsg(e)), 'err');
      }
      this.busy = false; this.validate();
    },

    async refreshSelected() {
      const w = this.selected;
      if (!w || w.status === 'confirmed' || w.status === 'failed') return;
      try {
        const r = await API.withdrawal(w.id);
        const changed = r.withdrawal.confirmations !== w.confirmations || r.withdrawal.status !== w.status;
        this.selected = r.withdrawal;
        this.list = this.list.map((x) => (x.id === w.id ? r.withdrawal : x));
        if (changed) this.renderStatus();
      } catch { /* keep last state */ }
    },

    renderStatus() {
      const el = this.root.querySelector('#status');
      const w = this.selected;
      let body;
      if (!w) {
        body = `<div class="cubes">${[1, 2, 3].map((i) => `<div class="cube-col">${Charts.cube(false)}<b>${esc(t('confirmation_n', { n: i }))}</b><small>${esc(t('waiting'))}</small></div>${i < 3 ? '<div class="cube-link"></div>' : ''}`).join('')}</div>
          <div class="wd-empty"><b>${esc(t('no_withdrawal'))}</b><br>${esc(t('no_withdrawal_d'))}</div>`;
      } else {
        const c = w.confirmations || 0;
        const ct = w.confirmation_times || [];
        const tl = [
          `<span><i class="dot done"></i>${esc(t('created', { t: F.fmtTime(w.created_at) }))}</span>`,
          `<span><i class="dot ${w.status === 'failed' ? 'warn' : 'done'}"></i>${esc(t('broadcast', { t: F.fmtTime(w.broadcast_at) }))}</span>`,
          w.status === 'failed' ? `<span><i class="dot warn"></i>${esc(t('st_failed'))}</span>`
            : `<span><i class="dot ${c >= 3 ? 'done' : 'now'}"></i>${esc(c >= 3 ? t('confirmed_all') : t('n_of_3', { n: c }))}</span>`,
        ].join('');
        const cubes = [1, 2, 3].map((i) => `<div class="cube-col">${Charts.cube(c >= i)}<b>${esc(t('confirmation_n', { n: i }))}</b><small>${c >= i ? esc(t('block_mined')) + (ct[i - 1] ? ' · ' + F.fmtTime(ct[i - 1]) : '') : esc(t('waiting'))}</small></div>${i < 3 ? `<div class="cube-link ${c > i ? 'done' : ''}"></div>` : ''}`).join('');
        const short = w.txid.slice(0, 6) + '…' + w.txid.slice(-6);
        body = `
          <div class="timeline">${tl}</div>
          <div class="cubes">${cubes}</div>
          <div class="txbox">
            <div><div class="l">${esc(t('txid'))} txid ${w.simulated ? `<span class="pill orange" style="padding:1px 8px;font-size:11px">${esc(t('sim_badge'))}</span>` : ''}</div><div class="v" title="${esc(w.txid)}">${esc(short)}</div></div>
            <div class="acts">
              <button class="btn btn-ghost btn-sm" id="btnCopy">${esc(t('copy'))}</button>
              ${w.simulated ? `<button class="btn btn-dark btn-sm" disabled title="${esc(t(API.mode() === 'remote' ? 'sim_note_backend' : 'sim_note'))}">${esc(t('view_mempool'))}</button>`
                : `<a class="btn btn-dark btn-sm" href="${esc(External.Mempool.txUrl(w.txid))}" target="_blank" rel="noopener">${esc(t('view_mempool'))} ↗</a>`}
            </div>
          </div>
          <p class="faint" style="font-size:13.5px;margin:16px 4px 0">${esc(t2('ledger_rule'))}</p>
          ${w.simulated ? `<div class="sim-note">${esc(t(API.mode() === 'remote' ? 'sim_note_backend' : 'sim_note'))}</div>` : ''}`;
      }
      const list = this.list.length > 1 ? `<div class="wd-list"><b style="font-size:14px">${esc(t('history'))}</b>${this.list.map((x) => `
        <div class="wd-item ${this.selected && x.id === this.selected.id ? 'on' : ''}" data-id="${esc(x.id)}">
          <span class="pill ${x.status === 'confirmed' ? 'green' : x.status === 'failed' ? 'red' : 'orange'}">${esc(t('st_' + x.status))}</span>
          <span class="a">${esc(F.fmtDateTime(x.created_at))} · ${esc(x.address)}</span><b>${F.fmtInt(x.sats)} sats</b></div>`).join('')}</div>` : '';
      el.innerHTML = `
        <h2 class="card-title">${esc(t('on_its_way'))} <span class="bi-s">${esc(t2('on_its_way'))}</span></h2>
        ${body}${list}
        <div class="track">
          <h4>${esc(t('track_title'))}</h4>
          <p>${esc(t('track_hint'))}</p>
          <div class="input-box"><input id="trackId" placeholder="txid (64 hex)" spellcheck="false" value="${esc(localStorage.getItem('sr_track') || '')}"><button class="btn btn-dark btn-sm" id="btnTrack">${esc(t('track'))}</button></div>
          <div class="track-res" id="trackRes"></div>
        </div>`;
      const copy = el.querySelector('#btnCopy');
      if (copy) copy.onclick = async () => {
        try { await navigator.clipboard.writeText(w.txid); } catch { const ta = document.createElement('textarea'); ta.value = w.txid; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
        copy.textContent = t('copied'); setTimeout(() => (copy.textContent = t('copy')), 1400);
      };
      el.querySelectorAll('.wd-item').forEach((it) => (it.onclick = () => { this.selected = this.list.find((x) => x.id === it.dataset.id); this.renderStatus(); this.refreshSelected(); }));
      el.querySelector('#btnTrack').onclick = () => this.track();
    },

    async track() {
      const id = this.root.querySelector('#trackId').value.trim();
      const out = this.root.querySelector('#trackRes');
      if (!/^[0-9a-fA-F]{64}$/.test(id)) { out.innerHTML = `<span class="pill red">txid must be 64 hex characters</span>`; return; }
      localStorage.setItem('sr_track', id);
      out.innerHTML = esc(t('loading'));
      try {
        const st = await External.Mempool.txStatus(id);
        let msg;
        if (st.confirmed) {
          const tip = await External.Mempool.tipHeight();
          const n = tip - st.block_height + 1;
          msg = `<span class="pill green">${esc(t('tx_confirmed_n', { n: F.fmtInt(n), h: F.fmtInt(st.block_height) }))}</span>`;
        } else msg = `<span class="pill orange">${esc(t('tx_unconfirmed'))}</span>`;
        out.innerHTML = `${msg} <a href="${esc(External.Mempool.txUrl(id))}" target="_blank" rel="noopener" style="margin-left:8px">${esc(t('view_mempool'))} ↗</a>`;
      } catch (e) {
        out.innerHTML = `<span class="pill red">${esc(e.message && e.message.includes('404') ? t('tx_not_found') : F.errMsg(e))}</span>`;
      }
    },
  };

  App.views.withdraw = Withdraw;
})();
