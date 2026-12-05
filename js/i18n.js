/* i18n + formatting helpers. 介面以英文為主、中文小字；右上角切換 EN／中 後主次對調。 */
(function () {
  const T = {
    // nav
    nav_home: ['Home', '總覽'], nav_redeem: ['Redeem', '兌換'], nav_wallet: ['Wallet', '錢包'],
    nav_backtest: ['Backtest', '回測'], nav_withdraw: ['Withdraw', '提領'],
    testnet: ['testnet', '測試網'],
    demo_data: ['Demo data', '模擬資料'],
    quote_label_fixed: ['BTC/TWD demo quote', 'BTC/TWD 展示報價'],
    quote_label_live: ['BTC/TWD CoinGecko', 'BTC/TWD CoinGecko 報價'],
    quote_fallback: ['CoinGecko unavailable — using demo quote', 'CoinGecko 無法連線，改用展示報價'],
    quote_settings: ['Quote source', '報價來源'],
    quote_mode_fixed: ['Demo quote (fixed)', '固定展示報價'],
    quote_mode_fixed_d: ['NT$2,980,000 — numbers match the demo script', 'NT$2,980,000，數字與 Demo 腳本一致'],
    quote_mode_live: ['Live CoinGecko', 'CoinGecko 即時報價'],
    quote_mode_live_d: ['Cached 60 s; falls back to demo quote on failure', '快取 60 秒，失敗時自動改用展示報價'],
    refresh_now: ['Refresh now', '立即更新'],
    reset_demo: ['Reset demo data', '重置示範資料'],
    reset_confirm: ['Reset all demo data to the starting state?', '確定將所有示範資料重置為初始狀態？'],
    reset_done: ['Demo data reset', '示範資料已重置'],
    backend_mock: ['In-browser mock API', '瀏覽器內模擬 API'],
    backend_remote: ['Remote API', '遠端 API'],

    // home
    good_morning: ['Good morning', '早安'], good_afternoon: ['Good afternoon', '午安'], good_evening: ['Good evening', '晚安'],
    your_stack: ['Your bitcoin stack', '已累積'],
    at_today_quote: ["at today's quote", '以目前報價計'],
    points_value: ['Points value', '點數總價值'],
    n_sources: ['{n} point sources', '{n} 個點數來源'],
    days_left: ['{n} days left', '剩 {n} 天'],
    expired: ['Expired', '已過期'],
    expires_today: ['Expires today', '今天到期'],
    pts: ['pts', '點'],
    per_pt: ['/ pt', '/ 點'],
    expire_in: ['{pts} {name} expire in {n} days', '{name} {pts} 點 {n} 天後到期'],
    redeem_now_for: ['Redeem now for about {sats} sats', '現在兌換約可得 {sats} sats'],
    redeem_n_points: ['Redeem {n} points', '兌換 {n} 點'],
    no_expiring: ['Nothing expires in the next 30 days', '30 天內沒有即將到期的點數'],
    no_expiring_d: ['Your points are safe for now. Explore a backtest to decide when to redeem.', '可以先用回測比較兌換時機。'],
    go_backtest: ['Open backtest', '前往回測'],
    ready_to_redeem: ['Ready to redeem', '可兌換'],
    meets_min: ['Meets {n} minimum', '已達 {n} 點門檻'],
    points_short: ['{n} points short', '還差 {n} 點'],
    short_detail: ['{n} more points to reach the {min}-point minimum', '距最低兌換門檻 {min} 點還差 {n} 點'],
    import_points: ['Import points', '匯入點數'],
    stack_history: ['sats over time', 'sats 累積走勢'],
    empty_stack: ['No sats yet — redeem points to start stacking.', '尚無 sats，兌換點數即可開始累積。'],

    // import modal
    import_title: ['Import points', '匯入點數'],
    import_json: ['JSON', 'JSON 匯入'], import_manual: ['Manual', '手動輸入'],
    import_hint: ['Paste JSON like the example. Unknown codes create a new point source.', '貼上與範例相同格式的 JSON；新的 code 會建立新的點數來源。'],
    import_mode_merge: ['Merge (update listed sources)', '合併（只更新列出的來源）'],
    import_mode_replace: ['Replace all balances', '全部取代'],
    import_btn: ['Import', '匯入'], cancel: ['Cancel', '取消'], close: ['Close', '關閉'],
    import_done: ['Imported {n} source(s)', '已匯入 {n} 個點數來源'],
    source: ['Source', '點數來源'], balance: ['Balance', '餘額'], expires: ['Expires', '到期日'],
    load_example: ['Load example', '載入範例'],

    // redeem
    how_many: ['How many points?', '兌換點數'],
    min_chip: ['{n} min', '最低 {n}'],
    max: ['Max', '全部'],
    receipt_preview: ['Receipt preview', '兌換明細'],
    spread_fee: ['Spread & fee ({p})', '價差與手續費（{p}）'],
    fixed_fee: ['Fixed fee', '固定費用'],
    you_convert: ['You convert', '可兌換金額'],
    quote_row: ['BTC/TWD, {src} {t}', 'BTC/TWD，{src} {t}'],
    src_fixed: ['demo quote', '展示報價'], src_coingecko: ['CoinGecko', 'CoinGecko'],
    you_receive: ['You receive', '可得'],
    rounded_down: ['Rounded down {n} sat', '捨去 {n} sat'],
    total_cost: ['Total cost {p}', '總成本 {p}'],
    refresh_quote: ['Refresh quote', '重新報價'],
    confirm_redemption: ['Confirm redemption', '確認兌換'],
    confirming: ['Confirming…', '處理中…'],
    lock_note: ['Quote locked for 60 seconds; refresh after it expires', '報價鎖定 60 秒，逾時需重新報價'],
    quote_expired: ['Quote expired — refresh to continue', '報價已過期，請重新報價'],
    where_points_go: ['Where your points go', '換算路徑'],
    fees_label: ['− fees NT${n}', '− 費用 NT${n}'],
    btc_quote: ['÷ BTC quote', '÷ BTC 報價'],
    you_get: ['You get', '可得'],
    small_cost_title: ['Small amount: the fixed fee weighs more.', '金額偏小，固定費用占比較高。'],
    small_cost_body: ['{b} points cost {pb} in total; the {ff} fixed fee alone is {pf}. Redeem {g} points ({gv}) or more to bring the total cost to {pg} or less.', '現在 {b} 點的總成本 {pb}，其中固定費用 {ff} 就占 {pf}。累積到 {g} 點（{gv}）以上再換，總成本可降到 {pg} 以下。'],
    good_cost_title: ['Good value: close to the lowest possible cost.', '這筆兌換已經很划算。'],
    good_cost_body: ['{b} points cost {pb} in total, close to the {fr} floor. Every redemption pays the {fr} spread & fee, so redeeming more will not go below it.', '{b} 點的總成本 {pb}，已接近最低成本 {fr}。{fr} 是每筆都要付的價差與手續費，換再多也不會低於它。'],
    cost_curve_note: ['Fixed {ff} per redemption: the more you redeem at once, the closer the cost gets to {fr}', '每筆固定費用 {ff}：一次換得越多，總成本越接近 {fr}'],
    redeemed_ok: ['Redeemed! +{sats} sats', '兌換成功！+{sats} sats'],
    redeemed_title: ['Redemption complete', '兌換完成'],
    new_balance: ['New balance', '新餘額'],
    view_wallet: ['View in wallet', '查看錢包'],
    redeem_more: ['Redeem more', '繼續兌換'],
    replayed: ['Duplicate click detected — returned the original result (idempotent)', '偵測到重複送出，回傳第一筆結果（冪等）'],
    choose_source: ['Choose a point source', '選擇點數來源'],
    no_points_left: ['No points left in this source', '此來源已無點數'],
    below_min_hint: ['Minimum {n} points', '最低兌換 {n} 點'],
    sats_unit: ['sats', 'sats'],

    // wallet
    balance_sim: ['Balance, simulated ledger', 'sats 餘額（模擬帳本）'],
    points_redeemed: ['Points redeemed', '累計兌換點數價值'],
    n_redemptions: ['Total points value, {n} redemptions', '累計兌換點數價值，{n} 筆'],
    fees_paid: ['Fees paid', '累計費用'],
    fee_share: ['{p} of redeemed value', '占兌換價值 {p}'],
    by_source: ['By point source', '依點數來源組成'],
    activity: ['Activity', '交易紀錄'],
    all: ['All', '全部'], redeem: ['Redeem', '兌換'], withdraw: ['Withdraw', '提領'],
    col_item: ['Item', '項目'], col_converted: ['Converted', '可兌換金額'], col_quote: ['BTC/TWD quote', 'BTC/TWD 報價'], col_sats: ['sats', 'sats'],
    withdrawal_to: ['Withdrawal to {a}', '提領至 {a}'],
    refund: ['Refund (failed withdrawal)', '退回（提領失敗）'],
    network_fee_incl: ['incl. network fee {n} sats', '含網路費 {n} sats'],
    no_activity: ['No activity yet', '尚無紀錄'],
    breakdown: ['Cost breakdown', '成本拆解'],
    quote_id: ['Quote ID', '報價編號'],
    idem_key: ['Idempotency key', '冪等鍵'],
    dust: ['Rounded down', '捨去零頭'],
    status: ['Status', '狀態'],

    // backtest
    bt_title: ['Redeem monthly, or all at once?', '每月兌換，還是一次兌換？'],
    bt_sub: ['Backtest with the last 12 months of prices', '每月兌換還是一次兌換？用過去 12 個月的價格回測'],
    ppm: ['Points per month', '每月點數'],
    period: ['Period', '期間'],
    expiry_kept: ['Expiry if kept', '不兌換時過期比例'],
    price_scenario: ['Price scenario', '價格情境'],
    today: ['Today', '目前'],
    value_of_rewards: ['Value of your rewards, NT$', '回饋資產價值（NT$）'],
    illustrative: ['Illustrative prices', '示意資料'],
    cg_prices: ['CoinGecko prices', 'CoinGecko 歷史價格'],
    cg_fallback: ['CoinGecko history unavailable — showing illustrative prices', 'CoinGecko 歷史價格無法取得，改用示意資料'],
    a_monthly: ['A Monthly', 'A 每月兌換'], b_lump: ['B Lump sum', 'B 一次兌換'], c_keep: ['C Keep points', 'C 不兌換'],
    a_card: ['A Monthly redemption', 'A 每月兌換'],
    b_card: ['B Lump sum in {m}', 'B 於 {m} 一次兌換'],
    c_card: ['C Keep points, {p} expire', 'C 不兌換，{p} 過期'],
    vs_lump: ['{d} vs lump sum', '比一次兌換 {d}'],
    still_points: ['Still points', '仍為點數'],
    fees_total: ['fees NT${n}', '費用 NT${n}'],
    bt_note: ['Results reflect only the selected period; past performance does not predict the future. Source: {src}.', '結果只反映所選期間，過去表現不代表未來。資料來源：{src}。'],
    scenario_note: ['Final value re-priced at {p} ({s})', '期末以 {p}（{s}）重新計價'],
    best: ['Best', '最佳'],
    price_line: ['BTC/TWD close', 'BTC/TWD 收盤'],

    // withdraw
    send_title: ['Send sats to your wallet', '提領到你的測試網錢包'],
    testnet_badge: ['Bitcoin testnet4, no real value', 'Bitcoin testnet4，無實際價值'],
    your_address: ['Your testnet address', '你的測試網地址'],
    valid: ['Valid', '有效'], invalid: ['Invalid', '無效'],
    amount: ['Amount', '數量'],
    of_balance: ['of {n}', '餘額 {n}'],
    fee_rate_row: ['Network fee rate, ~30 min', '網路費率（約 30 分鐘確認）'],
    tx_size: ['Transaction size', '交易大小'],
    network_fee: ['Network fee', '網路手續費'],
    arrives: ['Arrives in your wallet', '實際到帳'],
    send_n: ['Send {n} sats', '送出 {n} sats'],
    sending: ['Broadcasting…', '廣播中…'],
    min_withdraw_note: ['Minimum withdrawal 1,000 sats to stay above the dust limit', '最低提領 1,000 sats，避免低於粉塵門檻'],
    on_its_way: ['On its way', '交易狀態'],
    created: ['Created {t}', '建立 {t}'],
    broadcast: ['Broadcast {t}', '廣播 {t}'],
    n_of_3: ['{n} of 3 confirmations', '{n} / 3 次確認'],
    confirmed_all: ['Confirmed', '已完成確認'],
    confirmation_n: ['Confirmation {n}', '第 {n} 次確認'],
    block_mined: ['Block mined', '區塊已產出'],
    waiting: ['Waiting', '等待中'],
    txid: ['Transaction ID', 'txid'],
    copy: ['Copy', '複製'], copied: ['Copied', '已複製'],
    view_mempool: ['View on mempool.space', '在 mempool.space 查看'],
    ledger_rule: ['Sats are deducted on broadcast; failed or unconfirmed after 24 h → refunded to the ledger.', '廣播成功即扣除 sats；交易失敗或 24 小時未確認會退回帳本。'],
    sim_badge: ['Simulated broadcast', '模擬廣播'],
    sim_note_backend: ['Simulation mode: the backend has no platform wallet key configured (PLATFORM_WIF), so this transaction is simulated and is NOT on mempool.space. The sats ledger is still debited and confirmations are simulated.', '目前為模擬模式：後端尚未設定平台錢包私鑰（PLATFORM_WIF），因此這筆交易為模擬，無法在 mempool.space 查到；sats 帳本照常扣款，確認數為模擬。'],
    sim_note: ['Browser-only mode: signing needs the platform key on the backend (.env), so this transaction is simulated and is NOT on mempool.space. Connect the FastAPI backend to broadcast for real.', '目前為純前端模式：簽署需要後端 .env 中的平台私鑰，因此這筆交易為模擬，無法在 mempool.space 查到。接上 FastAPI 後端即可真正廣播。'],
    no_withdrawal: ['No withdrawal yet', '尚未提領'],
    no_withdrawal_d: ['Enter a tb1… address and an amount, then send. Each confirmation fills a block.', '輸入 tb1 開頭的地址與數量後送出；每次確認會填滿一個方塊。'],
    track_title: ['Track a real testnet4 transaction', '查詢真實 testnet4 交易'],
    track_hint: ['Paste a txid to read its live status from mempool.space (backup for the demo).', '貼上 txid，直接向 mempool.space 查詢即時狀態（Demo 備援）。'],
    track: ['Track', '查詢'],
    tx_unconfirmed: ['In mempool, unconfirmed', '在記憶池中，尚未確認'],
    tx_confirmed_n: ['{n} confirmations · block {h}', '{n} 次確認・區塊 {h}'],
    tx_not_found: ['Transaction not found on testnet4', '在 testnet4 找不到此交易'],
    history: ['Withdrawals', '提領紀錄'],
    fee_src_fallback: ['mempool.space unavailable — using {n} sat/vB', 'mempool.space 無法連線，改用 {n} sat/vB'],
    paste_example: ['Use example address', '使用範例地址'],
    st_broadcast: ['Broadcast', '已廣播'], st_confirmed: ['Confirmed', '已確認'], st_failed: ['Failed — refunded', '失敗，已退回'], st_pending: ['Pending', '待處理'],

    // generic
    loading: ['Loading…', '載入中…'],
    error_generic: ['Something went wrong', '發生錯誤'],
    retry: ['Retry', '重試'],
    sim_env: ['Simulated environment — not financial advice', '模擬環境，非投資建議'],
    footer_data: ['Points and fees are simulated. BTC quotes from CoinGecko public API; falls back to a fixed demo quote.', '點數、費率為模擬資料；BTC 報價來自 CoinGecko 公開 API，失敗時使用固定展示報價。'],
  };

  let lang = localStorage.getItem('sr_lang') || 'en';

  function fill(s, vars) {
    return vars ? s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? vars[k] : '{' + k + '}')) : s;
  }
  function pair(key) { return T[key] || [key, key]; }
  /** primary-language string */
  function t(key, vars) { const p = pair(key); return fill(lang === 'en' ? p[0] : p[1], vars); }
  /** secondary-language string */
  function t2(key, vars) { const p = pair(key); return fill(lang === 'en' ? p[1] : p[0], vars); }
  /** bilingual HTML: primary + small secondary */
  function bi(key, vars, cls = '') {
    const a = t(key, vars), b = t2(key, vars);
    return `<span class="bi ${cls}"><span class="bi-p">${esc(a)}</span>${a !== b ? ` <span class="bi-s">${esc(b)}</span>` : ''}</span>`;
  }
  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // ---------- formatting ----------
  const nf0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
  function fmtInt(n) { return nf0.format(Number(n)); }
  /** "1180.00" → "1,180.00"; exact on strings (no float) */
  function fmtDec(s, dp = 2) {
    const str = typeof s === 'string' ? Dec.of(s).toFixed(dp) : Dec.of(s).toFixed(dp);
    const neg = str.startsWith('-');
    const [i, f] = str.replace('-', '').split('.');
    return (neg ? '-' : '') + i.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (f ? '.' + f : '');
  }
  function twd(s, dp = 2) { const v = fmtDec(s, dp); return v.startsWith('-') ? '-NT$' + v.slice(1) : 'NT$' + v; }
  function pct(ratio, dp = 2) { return fmtDec(Dec.of(ratio).mul(100), dp) + '%'; }
  function fmtTime(iso, withSec = false) {
    const d = new Date(iso);
    return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', ...(withSec ? { second: '2-digit' } : {}) });
  }
  function fmtDate(iso, opts = { month: 'short', day: 'numeric' }) {
    const d = new Date(iso.length === 10 ? iso + 'T00:00:00' : iso);
    return lang === 'en' ? d.toLocaleDateString('en-US', opts) : d.toLocaleDateString('zh-TW', opts);
  }
  function fmtDateTime(iso) { return fmtDate(iso) + ', ' + fmtTime(iso); }
  function monthName(ym, long = false) {
    const d = new Date(ym + '-01T00:00:00');
    return lang === 'en' ? d.toLocaleDateString('en-US', { month: long ? 'long' : 'short' }) : (d.getMonth() + 1) + ' 月';
  }
  function uuid() {
    const b = new Uint8Array(16); crypto.getRandomValues(b);
    b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
    const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  }
  function errMsg(e) {
    if (!e) return t('error_generic');
    if (e instanceof window.ApiError) return lang === 'en' ? e.message : e.message_zh;
    return e.message || t('error_generic');
  }
  function srcName(s) { return lang === 'en' ? s.name : (s.name_zh || s.name); }
  function srcName2(s) { return lang === 'en' ? (s.name_zh || '') : s.name; }

  window.I18N = {
    t, t2, bi, esc, fill,
    get lang() { return lang; },
    setLang(l) { lang = l; localStorage.setItem('sr_lang', l); document.documentElement.lang = l === 'en' ? 'en' : 'zh-Hant'; },
  };
  window.Fmt = { fmtInt, fmtDec, twd, pct, fmtTime, fmtDate, fmtDateTime, monthName, uuid, errMsg, srcName, srcName2 };
})();
