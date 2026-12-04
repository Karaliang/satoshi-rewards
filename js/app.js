/* App shell: router, top bar (常駐報價), toasts, modal, shared components */
(function () {
  const { t, t2, bi, esc } = window.I18N;
  const F = window.Fmt;

  const ROUTES = ['home', 'redeem', 'wallet', 'backtest', 'withdraw'];
  const NAV = [
    { r: 'home', k: 'nav_home' }, { r: 'redeem', k: 'nav_redeem' }, { r: 'wallet', k: 'nav_wallet' },
    { r: 'backtest', k: 'nav_backtest' }, { r: 'withdraw', k: 'nav_withdraw', testnet: true },
  ];

  const App = {
    views: {},
    current: null,
    route: null,
    params: {},
    quote: null,
    quoteError: null,

    // ---------- shared UI ----------
    toast(msg, type = '') {
      const box = document.getElementById('toasts');
      const el = document.createElement('div');
      el.className = 'toast ' + type;
      el.innerHTML = msg;
      box.appendChild(el);
      setTimeout(() => { el.style.transition = 'opacity .3s'; el.style.opacity = '0'; setTimeout(() => el.remove(), 300); }, type === 'err' ? 4800 : 3200);
    },
    modal(html, onMount) {
      const back = document.createElement('div');
      back.className = 'modal-back';
      back.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${html}</div>`;
      const close = () => { back.remove(); document.removeEventListener('keydown', onKey); };
      const onKey = (e) => { if (e.key === 'Escape') close(); };
      back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
      document.addEventListener('keydown', onKey);
      document.body.appendChild(back);
      onMount && onMount(back.querySelector('.modal'), close);
      return close;
    },

    cardIcon(code) {
      if (code === 'pay') return `<svg class="pc-icon" viewBox="0 0 34 34" fill="none" stroke="#fff" stroke-width="2.6"><circle cx="13" cy="17" r="9"/><circle cx="21" cy="17" r="9" stroke-opacity=".7"/></svg>`;
      if (code === 'mart') return `<svg class="pc-icon" viewBox="0 0 34 34" fill="none" stroke="#fff" stroke-width="2.6"><rect x="4" y="4" width="26" height="26" rx="7"/><path d="M17 11v12M11 17h12" stroke-linecap="round"/></svg>`;
      return `<svg class="pc-icon" viewBox="0 0 34 34" fill="none" stroke="#fff" stroke-width="2.2" stroke-linejoin="round"><path d="M4 13L17 5l13 8z"/><path d="M7 14v11M12.5 14v11M17 14v11M21.5 14v11M27 14v11M4 28h26" stroke-linecap="round"/></svg>`;
    },
    /** physical-card style point source (no brand logos) */
    pointCard(s, { cls = '', perPoint = false, href = null } = {}) {
      const color = ['pay', 'mart', 'bank'].includes(s.color) ? s.color : 'bank';
      let days = '';
      if (s.balance > 0 && s.days_left !== null && s.days_left !== undefined && s.days_left <= 30) {
        days = `<div class="pc-days ${s.days_left <= 7 ? 'urgent' : ''}">${s.days_left < 0 ? esc(t('expired')) : s.days_left === 0 ? esc(t('expires_today')) : esc(t('days_left', { n: s.days_left }))}</div>`;
      }
      const tag = href ? 'a' : 'div';
      return `<${tag} class="pcard ${color} ${cls}" ${href ? `href="${href}"` : ''} data-code="${esc(s.code)}">
        <div class="pc-head"><div><div class="pc-name">${esc(F.srcName(s))}</div><div class="pc-zh">${esc(F.srcName2(s))}</div></div>${App.cardIcon(s.color === 'mart' || s.code === 'mart' ? 'mart' : s.color === 'pay' || s.code === 'pay' ? 'pay' : 'bank')}</div>
        <div class="pc-pts"><b>${F.fmtInt(s.balance)}</b><span>${esc(t('pts'))}</span></div>
        <div class="pc-foot"><span>${perPoint ? 'NT$' + F.fmtDec(s.value_per_point, 2) + ' ' + esc(t('per_pt')) : F.twd(s.value_twd, Dec.of(s.value_twd).round(0).cmp(s.value_twd) === 0 ? 0 : 2)}</span><span>${s.expires_at ? esc(F.fmtDate(s.expires_at, { month: 'short', day: 'numeric', year: 'numeric' })) : ''}</span></div>
        ${days}
      </${tag}>`;
    },
    /** twd: drop .00 for whole numbers (design style) */
    twdSmart(s) { return F.twd(s, Dec.of(s).round(0).cmp(s) === 0 ? 0 : 2); },

    // ---------- quote (FR3：頂部常駐報價) ----------
    async refreshQuote(force = false) {
      try {
        this.quote = await API.quote(force);
        this.quoteError = null;
        if (this.quote.fallback_reason && !this._warned) {
          this._warned = true;
          this.toast('⚠️ ' + esc(t('quote_fallback')) + ` (${esc(this.quote.fallback_reason)})`, 'err');
        }
        if (!this.quote.fallback_reason) this._warned = false;
      } catch (e) {
        this.quoteError = e;
      }
      this.renderQuoteChip();
      return this.quote;
    },
    quotePrice() { return this.quote ? this.quote.price_twd : window.SR_CONFIG.FIXED_QUOTE_TWD; },
    renderQuoteChip() {
      const el = document.getElementById('quoteChip');
      if (!el) return;
      const q = this.quote;
      if (!q) { el.querySelector('.price').textContent = '—'; return; }
      const fixed = q.source === 'fixed';
      el.querySelector('.price').textContent = 'NT$' + F.fmtDec(q.price_twd, 0);
      el.querySelector('.meta').innerHTML = `<i class="dot ${q.fallback_reason ? 'warn' : fixed ? 'fixed' : 'live'}"></i>${esc(t(fixed ? 'quote_label_fixed' : 'quote_label_live'))}, ${F.fmtTime(q.fetched_at)}`;
      el.title = q.fallback_reason ? t('quote_fallback') : '';
    },
    openQuotePopover() {
      const pop = document.getElementById('quotePop');
      if (pop.classList.contains('open')) { pop.classList.remove('open'); return; }
      const mode = (this.quote && this.quote.mode) || 'fixed';
      const q = this.quote || {};
      pop.innerHTML = `
        <h4>${bi('quote_settings')}</h4>
        <div class="opt ${mode === 'fixed' ? 'on' : ''}" data-mode="fixed"><i class="dot fixed" style="margin-top:6px"></i><div><b>${esc(t('quote_mode_fixed'))}</b><small>${esc(t('quote_mode_fixed_d'))}</small></div></div>
        <div class="opt ${mode === 'live' ? 'on' : ''}" data-mode="live"><i class="dot live" style="margin-top:6px"></i><div><b>${esc(t('quote_mode_live'))}</b><small>${esc(t('quote_mode_live_d'))}</small></div></div>
        <div class="sep"></div>
        <div class="kv"><span>source</span><b>${esc(q.source || '—')}${q.fallback_reason ? ' (' + esc(q.fallback_reason) + ')' : ''}</b></div>
        <div class="kv"><span>fetched_at</span><span>${q.fetched_at ? esc(new Date(q.fetched_at).toLocaleString()) : '—'}</span></div>
        <div class="kv"><span>API</span><span>${esc(t(API.mode() === 'mock' ? 'backend_mock' : 'backend_remote'))}</span></div>
        <div class="row-actions">
          <button class="btn btn-ghost btn-sm" data-act="refresh">↻ ${esc(t('refresh_now'))}</button>
          <button class="btn btn-ghost btn-sm" data-act="reset">${esc(t('reset_demo'))}</button>
        </div>`;
      pop.classList.add('open');
      pop.onclick = async (e) => {
        e.stopPropagation();
        const opt = e.target.closest('.opt');
        const act = e.target.closest('[data-act]');
        if (opt) {
          try { await API.setQuoteMode(opt.dataset.mode); } catch (err) { this.toast(esc(F.errMsg(err)), 'err'); }
          pop.classList.remove('open');
          await this.refreshQuote(true);
          this.remount();
        } else if (act && act.dataset.act === 'refresh') {
          await this.refreshQuote(true); pop.classList.remove('open');
        } else if (act && act.dataset.act === 'reset') {
          if (!confirm(t('reset_confirm'))) return;
          await API.reset(); pop.classList.remove('open');
          this.toast('✓ ' + esc(t('reset_done')), 'ok');
          await this.refreshQuote(true);
          this.remount();
        }
      };
    },

    // ---------- shell ----------
    renderShell() {
      const lang = I18N.lang;
      document.getElementById('topbar').innerHTML = `
        <a class="brand" href="#/home"><span class="logo">S</span><span>Satoshi Rewards</span></a>
        <nav class="nav" aria-label="Main">
          ${NAV.map((n) => `<a href="#/${n.r}" data-r="${n.r}"><span class="en">${esc(t(n.k))}${n.testnet ? `<span class="tag-testnet">${esc(t('testnet'))}</span>` : ''}</span><span class="zh">${esc(t2(n.k))}</span></a>`).join('')}
        </nav>
        <div class="topbar-right">
          <div style="position:relative">
            <button class="quote-chip" id="quoteChip" aria-haspopup="true"><span class="price">—</span><span class="meta"></span></button>
            <div class="popover" id="quotePop"></div>
          </div>
          <span class="badge-demo"><span class="d-only">${esc(t('demo_data'))} </span><span class="m-only">Demo</span><b class="d-only bi-s" style="color:inherit;font-size:1em;font-weight:700"> ${esc(t2('demo_data'))}</b></span>
          <button class="lang-toggle" id="langToggle" aria-label="Switch language"><span class="${lang === 'en' ? 'on' : ''}">EN</span><span class="${lang === 'zh' ? 'on' : ''}">中</span></button>
        </div>`;
      document.getElementById('tabbar').innerHTML = NAV.map((n) => `<a href="#/${n.r}" data-r="${n.r}">${esc(t(n.k))}</a>`).join('');
      document.getElementById('footer').innerHTML = `
        <span>${esc(t('footer_data'))}</span>
        <span>${esc(t('sim_env'))} · <a href="tests.html">Tests 測試</a> · <a href="https://github.com/karaliang/satoshi-rewards/blob/main/docs/API.md" target="_blank" rel="noopener">API</a></span>`;
      document.getElementById('quoteChip').onclick = (e) => { e.stopPropagation(); this.openQuotePopover(); };
      document.getElementById('langToggle').onclick = () => { I18N.setLang(I18N.lang === 'en' ? 'zh' : 'en'); this.renderShell(); this.remount(); };
      this.renderQuoteChip();
      this.markNav();
    },
    markNav() {
      document.querySelectorAll('[data-r]').forEach((a) => a.classList.toggle('active', a.dataset.r === this.route));
    },
    parseHash() {
      const h = location.hash.replace(/^#\/?/, '');
      const [r, qs] = h.split('?');
      const route = ROUTES.includes(r) ? r : 'home';
      const params = Object.fromEntries(new URLSearchParams(qs || ''));
      return { route, params };
    },
    async mount() {
      const { route, params } = this.parseHash();
      if (this.current && this.current.unmount) this.current.unmount();
      this.route = route; this.params = params;
      this.markNav();
      const root = document.getElementById('view');
      root.innerHTML = `<div class="empty">${esc(t('loading'))}</div>`;
      const view = this.views[route];
      this.current = view;
      document.title = t('nav_' + route) + ' · Satoshi Rewards';
      try {
        await view.mount(root, params);
        root.classList.remove('page-enter'); void root.offsetWidth; root.classList.add('page-enter');
      } catch (e) {
        console.error(e);
        root.innerHTML = `<div class="card empty"><p>${esc(F.errMsg(e))}</p><button class="btn btn-dark btn-sm" onclick="App.remount()">${esc(t('retry'))}</button></div>`;
      }
      window.scrollTo({ top: 0 });
    },
    remount() { this.mount(); },
    go(hash) { if (location.hash === hash) this.mount(); else location.hash = hash; },

    async start() {
      I18N.setLang(I18N.lang);
      this.renderShell();
      document.addEventListener('click', () => { const p = document.getElementById('quotePop'); p && p.classList.remove('open'); });
      window.addEventListener('hashchange', () => this.mount());
      await this.refreshQuote();
      setInterval(() => this.refreshQuote(), 30000); // 後端快取 60 秒，前端每 30 秒更新
      this.mount();
    },
  };

  window.App = App;
})();
