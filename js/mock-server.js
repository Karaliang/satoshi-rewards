/* In-browser mock backend — 依計畫書 3.5 資料模型、3.6 API 規格實作。
 * 前端在 SR_CONFIG.API_BASE 為空時使用它；後端完成後把 API_BASE 指向 FastAPI 即可，前端不需改。
 *
 * 一致性設計（對應 NFR）：
 *  - 每個寫入動作在「複製的 db」上完成所有異動，全部成功才一次寫回 → 等同單一資料庫交易
 *  - redemptions.idempotency_key / withdrawals.idempotency_key 唯一 → 重送只回傳第一筆結果
 *  - sats_ledger 只新增不修改；餘額 = Σ delta_sats；錯誤以反向紀錄更正
 */
(function () {
  const C = window.SR_CONFIG;
  const { convert, satsToTwd } = window.Engine;

  // ---------- seed（展示假設，不代表任何平台實際規則；與計畫書第三、四章數字一致） ----------
  const SEED_SOURCES = [
    { code: 'pay',  name: 'Pay Points',   name_zh: '支付點',   value_per_point: '1.00', min_redeem: 100,  fee_rate: '0.015', fixed_fee: '2.00', color: 'pay' },
    { code: 'mart', name: 'Mart Points',  name_zh: '超商點',   value_per_point: '0.50', min_redeem: 3500, fee_rate: '0.015', fixed_fee: '2.00', color: 'mart' },
    { code: 'bank', name: 'Bank Rewards', name_zh: '銀行紅利', value_per_point: '0.10', min_redeem: 5000, fee_rate: '0.015', fixed_fee: '2.00', color: 'bank' },
  ];
  const SEED_BALANCES = [
    { source_code: 'pay',  balance: 1200, expires_at: '2026-12-31' },
    { source_code: 'mart', balance: 3500, expires_at: '2027-03-31' },
    { source_code: 'bank', balance: 3200, expires_at: '2027-06-30' },
  ];
  // 兩筆歷史兌換（Wallet 設計稿）：85,140 sats
  const SEED_REDEMPTIONS = [
    { source_code: 'pay',  points: 800,  price_twd: '3050000', quote_source: 'coingecko', at: '2026-11-05T20:41:00+08:00' },
    { source_code: 'mart', points: 3500, price_twd: '2900000', quote_source: 'coingecko', at: '2026-11-28T10:05:00+08:00' },
  ];

  // 回測示意價格（每月最後一日收盤，BTC/TWD）。illustrative_up 會重現設計稿：A 401,975 sats / NT$11,979
  const ILLUSTRATIVE = {
    illustrative_up: {
      label: 'Illustrative · rising', label_zh: '示意 · 上漲期',
      months: ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'],
      closes: ['2820000', '2850000', '2890000', '2950000', '2981800', '2880000', '2930000', '3020000', '3060000', '2950000', '2920000', '2980000'],
    },
    illustrative_down: {
      label: 'Illustrative · falling', label_zh: '示意 · 下跌期',
      months: ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'],
      closes: ['3400000', '3520000', '3300000', '3150000', '3220000', '2990000', '2800000', '2850000', '2700000', '2620000', '2760000', '2980000'],
    },
  };

  // ---------- helpers ----------
  function hex(n) {
    const b = new Uint8Array(Math.ceil(n / 2));
    (window.crypto || {}).getRandomValues ? crypto.getRandomValues(b) : b.forEach((_, i) => (b[i] = Math.random() * 256));
    return [...b].map((x) => x.toString(16).padStart(2, '0')).join('').slice(0, n);
  }
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const ok = (body, status = 200) => ({ status, body });
  const fail = (status, code, en, zh, extra = {}) => ({ status, body: { error: { code, message: en, message_zh: zh, ...extra } } });
  const isInt = (x) => typeof x === 'number' && Number.isInteger(x);

  class MockServer {
    constructor(opts = {}) {
      this.storage = opts.storage || window.localStorage;
      this.key = opts.key || 'sr_db_v1';
      this.now = opts.now || (() => Date.now());
      this.coingecko = opts.coingecko || window.External.CoinGecko;
      this.mempool = opts.mempool || window.External.Mempool;
      if (!this._read()) this._write(this._seed());
    }

    // ---------- persistence ----------
    _read() { try { return JSON.parse(this.storage.getItem(this.key)); } catch { return null; } }
    _write(db) { this.storage.setItem(this.key, JSON.stringify(db)); }
    /** run fn on a copy; commit only if fn does not throw / return error */
    _tx(fn) {
      const db = clone(this._read());
      const result = fn(db);
      if (result && result.status < 400) this._write(db);
      return result;
    }
    _iso(ms = this.now()) { return new Date(ms).toISOString(); }

    _seed() {
      const db = {
        version: 1,
        settings: { quote_mode: 'fixed' },
        point_sources: clone(SEED_SOURCES),
        point_balances: clone(SEED_BALANCES),
        quotes: [],
        redemptions: [],
        sats_ledger: [],
        withdrawals: [],
        quote_cache: null,
        price_history: null,
      };
      for (const r of SEED_REDEMPTIONS) {
        const src = db.point_sources.find((s) => s.code === r.source_code);
        const at = new Date(r.at).toISOString();
        const q = { id: 'q_' + hex(4), price_twd: r.price_twd, source: r.quote_source, fetched_at: at, expires_at: at, used: true };
        db.quotes.push(q);
        const cv = convert({ points: r.points, value_per_point: src.value_per_point, fee_rate: src.fee_rate, fixed_fee: src.fixed_fee, price_twd: r.price_twd });
        const red = { id: 'r_' + hex(6), source_code: r.source_code, points: r.points, gross: cv.gross, fee: cv.fee, fixed_fee: cv.fixed_fee, net: cv.net,
          quote_id: q.id, price_twd: r.price_twd, quote_source: r.quote_source, sats: cv.sats, dust_sats: cv.dust_sats, cost_ratio: cv.cost_ratio,
          idempotency_key: 'seed-' + hex(8), status: 'completed', created_at: at };
        db.redemptions.push(red);
        db.sats_ledger.push({ id: 'l_' + hex(6), delta_sats: cv.sats, ref_type: 'redemption', ref_id: red.id, created_at: at });
      }
      return db;
    }

    // ---------- router ----------
    async handle(method, path, body = {}) {
      const url = new URL(path, 'http://mock');
      const p = url.pathname.replace(/\/+$/, '');
      const q = Object.fromEntries(url.searchParams);
      try {
        if (method === 'GET' && p === '/api/points') return this.getPoints();
        if (method === 'POST' && p === '/api/points/import') return this.importPoints(body);
        if (method === 'GET' && p === '/api/quote') return ok(await this.getQuote(q.refresh === '1'));
        if (method === 'POST' && p === '/api/redeem/preview') return this.preview(body);
        if (method === 'POST' && p === '/api/redeem/confirm') return this.confirm(body);
        if (method === 'GET' && p === '/api/ledger') return this.getLedger(q);
        if (method === 'POST' && p === '/api/backtest') return this.backtest(body);
        if (method === 'GET' && p === '/api/withdraw/fee-estimate') return ok(await this.feeEstimate());
        if (method === 'GET' && p === '/api/withdraw') return this.listWithdrawals();
        if (method === 'POST' && p === '/api/withdraw') return this.withdraw(body);
        let m;
        if (method === 'GET' && (m = p.match(/^\/api\/withdraw\/([\w-]+)$/))) return this.getWithdrawal(m[1]);
        if (method === 'POST' && p === '/api/admin/reset') { this._write(this._seed()); return ok({ reset: true }); }
        if (method === 'POST' && p === '/api/admin/quote-mode') return this.setQuoteMode(body);
        return fail(404, 'NOT_FOUND', 'Endpoint not found', '找不到此 API');
      } catch (e) {
        console.error(e);
        return fail(500, 'INTERNAL', e.message, '系統錯誤：' + e.message);
      }
    }

    // ---------- points ----------
    _sourceView(db, src) {
      const bal = db.point_balances.find((b) => b.source_code === src.code) || { balance: 0, expires_at: null };
      const value = Dec.of(bal.balance).mul(src.value_per_point);
      let days_left = null;
      if (bal.expires_at) {
        const today = new Date(this.now()); today.setHours(0, 0, 0, 0);
        days_left = Math.round((new Date(bal.expires_at + 'T00:00:00') - today) / 86400000);
      }
      return {
        ...src,
        balance: bal.balance,
        expires_at: bal.expires_at,
        value_twd: value.toFixed(2),
        days_left,
        expiring_soon: days_left !== null && days_left <= 30,
        meets_minimum: bal.balance >= src.min_redeem,
        shortfall: Math.max(0, src.min_redeem - bal.balance),
      };
    }
    getPoints() {
      const db = this._read();
      const sources = db.point_sources.map((s) => this._sourceView(db, s));
      const total = sources.reduce((a, s) => a.add(s.value_twd), Dec.of(0));
      return ok({ sources, total_value_twd: total.toFixed(2), as_of: this._iso() });
    }
    importPoints(body) {
      const list = Array.isArray(body) ? body : body && (body.sources || body.points);
      const mode = (body && body.mode) || 'merge';
      if (!Array.isArray(list) || !list.length) return fail(422, 'INVALID_IMPORT', 'Expected { sources: [...] }', '格式錯誤：需要 { sources: [...] }');
      return this._tx((db) => {
        if (mode === 'replace') db.point_balances = [];
        for (const [i, it] of list.entries()) {
          const where = `#${i + 1} (${it.code || '?'})`;
          if (!it.code || !/^[a-z0-9_]{2,20}$/.test(it.code)) return fail(422, 'INVALID_IMPORT', `${where}: code must be a-z0-9_`, `${where}：code 需為英數小寫`);
          if (!isInt(it.balance) || it.balance < 0) return fail(422, 'INVALID_IMPORT', `${where}: balance must be a non-negative integer`, `${where}：balance 須為非負整數`);
          if (it.expires_at && !/^\d{4}-\d{2}-\d{2}$/.test(it.expires_at)) return fail(422, 'INVALID_IMPORT', `${where}: expires_at must be YYYY-MM-DD`, `${where}：expires_at 格式須為 YYYY-MM-DD`);
          let src = db.point_sources.find((s) => s.code === it.code);
          if (!src) {
            for (const f of ['name', 'value_per_point', 'min_redeem']) {
              if (it[f] === undefined) return fail(422, 'INVALID_IMPORT', `${where}: new source needs ${f}`, `${where}：新的點數來源須提供 ${f}`);
            }
            src = { code: it.code, name: it.name, name_zh: it.name_zh || it.name, value_per_point: String(it.value_per_point), min_redeem: it.min_redeem,
              fee_rate: String(it.fee_rate ?? '0.015'), fixed_fee: String(it.fixed_fee ?? '2.00'), color: it.color || 'bank' };
            try { Dec.of(src.value_per_point); Dec.of(src.fee_rate); Dec.of(src.fixed_fee); } catch { return fail(422, 'INVALID_IMPORT', `${where}: invalid decimal`, `${where}：數值格式錯誤`); }
            db.point_sources.push(src);
          }
          db.point_balances = db.point_balances.filter((b) => b.source_code !== it.code);
          db.point_balances.push({ source_code: it.code, balance: it.balance, expires_at: it.expires_at || null });
        }
        const sources = db.point_sources.filter((s) => db.point_balances.some((b) => b.source_code === s.code)).map((s) => this._sourceView(db, s));
        db.point_sources = db.point_sources.filter((s) => db.point_balances.some((b) => b.source_code === s.code));
        return ok({ imported: list.length, sources });
      });
    }

    // ---------- quote (FR3) ----------
    setQuoteMode(body) {
      if (!['fixed', 'live'].includes(body.mode)) return fail(422, 'INVALID_MODE', 'mode must be fixed or live', 'mode 須為 fixed 或 live');
      return this._tx((db) => { db.settings.quote_mode = body.mode; db.quote_cache = null; return ok({ mode: body.mode }); });
    }
    async getQuote(force = false) {
      const db = this._read();
      const mode = db.settings.quote_mode;
      const now = this.now();
      if (mode === 'fixed') {
        return { price_twd: C.FIXED_QUOTE_TWD, source: 'fixed', fetched_at: this._iso(now), mode, cache_age_s: 0 };
      }
      const c = db.quote_cache;
      if (!force && c && now - c.fetched_ms < C.QUOTE_CACHE_S * 1000) {
        return { ...c, cache_age_s: Math.floor((now - c.fetched_ms) / 1000), mode };
      }
      let q;
      try {
        const r = await this.coingecko.spotTwd();
        q = { price_twd: r.price_twd, source: 'coingecko', fetched_at: this._iso(now), fetched_ms: now };
      } catch (e) {
        // US5 / T8：CoinGecko 失敗 → 固定展示報價，並標示原因
        q = { price_twd: C.FIXED_QUOTE_TWD, source: 'fixed', fetched_at: this._iso(now), fetched_ms: now, fallback_reason: e.code || 'UPSTREAM_ERROR' };
      }
      const db2 = this._read(); db2.quote_cache = q; this._write(db2);
      return { ...q, cache_age_s: 0, mode };
    }

    // ---------- redeem (FR4 / FR5) ----------
    _validateRedeem(db, source_code, points) {
      const src = db.point_sources.find((s) => s.code === source_code);
      if (!src) return fail(404, 'SOURCE_NOT_FOUND', 'Unknown point source', '找不到此點數來源');
      if (!isInt(points) || points <= 0) return fail(422, 'INVALID_AMOUNT', 'Points must be a whole number greater than 0', '兌換點數須為大於 0 的整數');
      const bal = db.point_balances.find((b) => b.source_code === source_code);
      if (points < src.min_redeem) return fail(422, 'BELOW_MINIMUM', `Below the minimum of ${src.min_redeem.toLocaleString()} points`, `未達最低兌換門檻 ${src.min_redeem.toLocaleString()} 點`, { min_redeem: src.min_redeem });
      if (!bal || points > bal.balance) return fail(422, 'INSUFFICIENT_POINTS', `Not enough points (balance ${(bal ? bal.balance : 0).toLocaleString()})`, `點數餘額不足（目前 ${(bal ? bal.balance : 0).toLocaleString()} 點）`);
      if (bal.expires_at && new Date(bal.expires_at + 'T23:59:59') < new Date(this.now())) return fail(422, 'POINTS_EXPIRED', 'These points have expired', '此點數已過期');
      return { src, bal };
    }
    async preview(body) {
      const { source_code, points } = body || {};
      let db = this._read();
      const v = this._validateRedeem(db, source_code, points);
      if (v.status) return v;
      const quote = await this.getQuote();
      const cv = convert({ points, value_per_point: v.src.value_per_point, fee_rate: v.src.fee_rate, fixed_fee: v.src.fixed_fee, price_twd: quote.price_twd });
      if (cv.sats <= 0) return fail(422, 'ZERO_SATS', 'Amount is too small: result would be 0 sats', '兌換金額過小：結果為 0 sats');
      const now = this.now();
      const id = 'q_' + hex(4);
      return this._tx((db) => {
        db.quotes.push({ id, price_twd: quote.price_twd, source: quote.source, fetched_at: quote.fetched_at, expires_at: this._iso(now + C.QUOTE_LOCK_S * 1000),
          source_code, points, used: false, fallback_reason: quote.fallback_reason || null });
        if (db.quotes.length > 300) db.quotes = db.quotes.filter((q) => q.used).concat(db.quotes.filter((q) => !q.used).slice(-100));
        return ok({
          quote_id: id,
          price_twd: Number(quote.price_twd),
          quote_source: quote.source,
          quote_fetched_at: quote.fetched_at,
          fallback_reason: quote.fallback_reason || null,
          source_code, points,
          value_per_point: v.src.value_per_point,
          fee_rate: v.src.fee_rate,
          gross: cv.gross, fee: cv.fee, fixed_fee: cv.fixed_fee, net: cv.net,
          sats: cv.sats, dust_sats: cv.dust_sats, cost_ratio: cv.cost_ratio,
          expires_in: C.QUOTE_LOCK_S,
          expires_at: this._iso(now + C.QUOTE_LOCK_S * 1000),
        });
      });
    }
    confirm(body) {
      const { quote_id, idempotency_key } = body || {};
      if (!idempotency_key || String(idempotency_key).length < 8) return fail(422, 'MISSING_IDEMPOTENCY_KEY', 'idempotency_key is required', '缺少冪等鍵 idempotency_key');
      return this._tx((db) => {
        // T7：同一冪等鍵只處理一次，第二次回傳第一筆結果
        const prev = db.redemptions.find((r) => r.idempotency_key === idempotency_key);
        if (prev) return ok({ redemption: this._redemptionView(db, prev), balance_sats: this._balance(db), replayed: true });
        const q = db.quotes.find((x) => x.id === quote_id);
        if (!q) return fail(404, 'QUOTE_NOT_FOUND', 'Quote not found — please refresh', '找不到報價，請重新報價');
        if (q.used) return fail(409, 'DUPLICATE_SUBMISSION', 'This quote was already used (duplicate submission)', '此報價已成交（重複送出）');
        if (this.now() > Date.parse(q.expires_at)) return fail(409, 'QUOTE_EXPIRED', 'Quote expired after 60 seconds — please refresh', '報價已逾 60 秒，請重新報價');
        const v = this._validateRedeem(db, q.source_code, q.points); // 確認前重新檢查餘額與門檻
        if (v.status) return v;
        const cv = convert({ points: q.points, value_per_point: v.src.value_per_point, fee_rate: v.src.fee_rate, fixed_fee: v.src.fixed_fee, price_twd: q.price_twd });
        const at = this._iso();
        const red = { id: 'r_' + hex(6), source_code: q.source_code, points: q.points, gross: cv.gross, fee: cv.fee, fixed_fee: cv.fixed_fee, net: cv.net,
          quote_id: q.id, price_twd: q.price_twd, quote_source: q.source, sats: cv.sats, dust_sats: cv.dust_sats, cost_ratio: cv.cost_ratio,
          idempotency_key, status: 'completed', created_at: at };
        // —— 同一筆交易：扣點 + 寫入兌換紀錄 + 寫入 sats 帳本 + 標記報價已使用 ——
        v.bal.balance -= q.points;
        db.redemptions.push(red);
        db.sats_ledger.push({ id: 'l_' + hex(6), delta_sats: cv.sats, ref_type: 'redemption', ref_id: red.id, created_at: at });
        q.used = true;
        return ok({ redemption: this._redemptionView(db, red), balance_sats: this._balance(db), replayed: false }, 201);
      });
    }

    // ---------- ledger (FR6) ----------
    _balance(db) { return db.sats_ledger.reduce((a, l) => a + l.delta_sats, 0); }
    _redemptionView(db, r) {
      const src = db.point_sources.find((s) => s.code === r.source_code) || SEED_SOURCES.find((s) => s.code === r.source_code) || { name: r.source_code, name_zh: r.source_code, color: 'bank' };
      return { ...r, source_name: src.name, source_name_zh: src.name_zh, color: src.color };
    }
    getLedger(q = {}) {
      const db = this._read();
      const type = q.type || 'all';
      const entries = db.sats_ledger.map((l) => {
        if (l.ref_type === 'redemption') {
          const r = db.redemptions.find((x) => x.id === l.ref_id);
          return { ...l, type: 'redeem', detail: this._redemptionView(db, r) };
        }
        const w = db.withdrawals.find((x) => x.id === l.ref_id);
        return { ...l, type: l.ref_type === 'withdrawal_refund' ? 'refund' : 'withdraw', detail: w };
      }).filter((e) => type === 'all' || (type === 'redeem' ? e.type === 'redeem' : e.type !== 'redeem'))
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      const reds = db.redemptions.filter((r) => r.status === 'completed');
      const gross = reds.reduce((a, r) => a.add(r.gross), Dec.of(0));
      const fees = reds.reduce((a, r) => a.add(r.fee).add(r.fixed_fee), Dec.of(0));
      const by_source = {};
      for (const r of reds) by_source[r.source_code] = (by_source[r.source_code] || 0) + r.sats;
      const withdrawn = db.withdrawals.filter((w) => w.status !== 'failed').reduce((a, w) => a + w.sats, 0);
      return ok({
        balance_sats: this._balance(db),
        points_value_redeemed: gross.toFixed(2),
        fees_paid: fees.toFixed(2),
        fee_ratio: gross.isZero() ? '0.0000' : fees.div(gross).round(4).toFixed(4),
        redemption_count: reds.length,
        withdrawn_sats: withdrawn,
        by_source,
        sources: db.point_sources.map((s) => ({ code: s.code, name: s.name, name_zh: s.name_zh, color: s.color })),
        entries,
      });
    }

    // ---------- backtest (FR7 / FR8) ----------
    async _priceSeries(period) {
      if (ILLUSTRATIVE[period]) return { ...ILLUSTRATIVE[period], price_source: 'illustrative' };
      if (period === 'coingecko_12m') {
        const db = this._read();
        const today = this._iso().slice(0, 10);
        if (db.price_history && db.price_history.fetched_on === today) return db.price_history.data;
        try {
          const rows = await this.coingecko.monthlyCloses(12);
          const data = { label: 'CoinGecko · last 12 months', label_zh: 'CoinGecko · 最近 12 個月', months: rows.map((r) => r.month), closes: rows.map((r) => r.close_twd), price_source: 'coingecko' };
          const db2 = this._read(); db2.price_history = { fetched_on: today, data }; this._write(db2);
          return data;
        } catch (e) {
          return { ...ILLUSTRATIVE.illustrative_up, price_source: 'illustrative', fallback_reason: e.code || 'UPSTREAM_ERROR' };
        }
      }
      return null;
    }
    async backtest(body = {}) {
      const db = this._read();
      const source_code = body.source_code || 'pay';
      const src = db.point_sources.find((s) => s.code === source_code) || SEED_SOURCES.find((s) => s.code === source_code);
      if (!src) return fail(404, 'SOURCE_NOT_FOUND', 'Unknown point source', '找不到此點數來源');
      const ppm = body.points_per_month ?? 1000;
      if (!isInt(ppm) || ppm <= 0 || ppm > 10000000) return fail(422, 'INVALID_AMOUNT', 'Points per month must be a positive whole number', '每月點數須為正整數');
      let expiry, scenario;
      try { expiry = Dec.of(body.expiry_rate ?? '0.10'); scenario = Dec.of(body.scenario ?? '0'); } catch { return fail(422, 'INVALID_PARAM', 'Invalid decimal parameter', '參數格式錯誤'); }
      if (expiry.lt(0) || expiry.gt(1)) return fail(422, 'INVALID_PARAM', 'expiry_rate must be between 0 and 1', '過期比例須介於 0–1');
      if (scenario.lt('-0.9') || scenario.gt('5')) return fail(422, 'INVALID_PARAM', 'scenario out of range', '價格情境超出範圍');
      const series = await this._priceSeries(body.period || 'illustrative_up');
      if (!series) return fail(422, 'INVALID_PARAM', 'Unknown period', '未知的回測期間');

      const n = series.closes.length;
      const rule = { value_per_point: src.value_per_point, fee_rate: src.fee_rate, fixed_fee: src.fixed_fee };
      const lastPrice = Dec.of(series.closes[n - 1]);
      const scenPrice = lastPrice.mul(Dec.of(1).add(scenario));
      const A = [], B = [], Cs = [];
      let satsA = 0, feesA = Dec.of(0);
      let satsB = 0, feesB = Dec.of(0), redeemedB = false;
      for (let i = 0; i < n; i++) {
        const price = series.closes[i];
        const isLast = i === n - 1;
        const valuePrice = isLast ? scenPrice : Dec.of(price);
        // A：每月兌換
        const ca = convert({ points: ppm, ...rule, price_twd: price });
        satsA += ca.sats; feesA = feesA.add(ca.fee).add(ca.fixed_fee);
        A.push(satsToTwd(satsA, valuePrice).toFixed(2));
        // B：最後一個月一次兌換；之前持有點數
        const held = ppm * (i + 1);
        if (isLast) {
          const cb = convert({ points: held, ...rule, price_twd: price });
          satsB = cb.sats; feesB = Dec.of(cb.fee).add(cb.fixed_fee); redeemedB = true;
          B.push(satsToTwd(satsB, valuePrice).toFixed(2));
        } else {
          B.push(Dec.of(held).mul(rule.value_per_point).toFixed(2));
        }
        // C：不兌換，套用過期比例
        Cs.push(Dec.of(held).mul(rule.value_per_point).mul(Dec.of(1).sub(expiry)).toFixed(2));
      }
      const aVal = Dec.of(A[n - 1]), bVal = Dec.of(B[n - 1]), cVal = Dec.of(Cs[n - 1]);
      const ranking = [['A', aVal], ['B', bVal], ['C', cVal]].sort((x, y) => y[1].cmp(x[1])).map((x) => x[0]);
      return ok({
        params: { source_code, points_per_month: ppm, period: body.period || 'illustrative_up', expiry_rate: expiry.toString(), scenario: scenario.toString() },
        period_label: series.label, period_label_zh: series.label_zh,
        price_source: series.price_source, fallback_reason: series.fallback_reason || null,
        months: series.months, prices: series.closes, scenario_price: scenPrice.round(0).toFixed(0),
        series: { A, B, C: Cs },
        results: {
          A: { value_twd: aVal.toFixed(2), sats: satsA, fees_twd: feesA.toFixed(2) },
          B: { value_twd: bVal.toFixed(2), sats: satsB, fees_twd: feesB.toFixed(2), redeemed: redeemedB },
          C: { value_twd: cVal.toFixed(2), points_left: Math.floor(ppm * n * (1 - expiry.toNumber())), expired_points: ppm * n - Math.floor(ppm * n * (1 - expiry.toNumber())) },
        },
        diff_a_vs_b: aVal.sub(bVal).toFixed(2),
        best: ranking[0],
        note: 'Past performance does not predict future results. 過去表現不代表未來。',
      });
    }

    // ---------- withdraw (FR9, Phase 2) ----------
    async feeEstimate() {
      let rate, source;
      try {
        const f = await this.mempool.feesRecommended();
        rate = Math.max(1, Math.ceil(Number(f.halfHourFee))); source = 'mempool.space';
      } catch (e) {
        rate = C.FALLBACK_FEE_RATE; source = 'fallback';
      }
      return { fee_rate: rate, tx_vbytes: C.WITHDRAW_TX_VBYTES, fee_sats: rate * C.WITHDRAW_TX_VBYTES, source, target: 'halfHourFee', min_withdraw_sats: C.WITHDRAW_MIN_SATS };
    }
    async withdraw(body = {}) {
      const { address, sats, idempotency_key } = body;
      if (!idempotency_key) return fail(422, 'MISSING_IDEMPOTENCY_KEY', 'idempotency_key is required', '缺少冪等鍵 idempotency_key');
      const db0 = this._read();
      const prev = db0.withdrawals.find((w) => w.idempotency_key === idempotency_key);
      if (prev) return ok({ withdrawal: prev, balance_sats: this._balance(db0), replayed: true });
      const av = window.Bech32.validateAddress(address);
      if (!av.valid) {
        const why = { mainnet: ['This is a mainnet address — use a testnet4 address (tb1…)', '這是主網地址，請改用 testnet4 地址（tb1 開頭）'],
          checksum: ['Address checksum is invalid', '地址校驗碼錯誤'] }[av.reason] || ['Not a valid testnet address (tb1…)', '非有效的 testnet 地址（須為 tb1 開頭）'];
        return fail(422, 'INVALID_ADDRESS', why[0], why[1], { reason: av.reason });
      }
      if (!isInt(sats) || sats <= 0) return fail(422, 'INVALID_AMOUNT', 'Amount must be a whole number of sats', '提領數量須為整數 sats');
      if (sats < C.WITHDRAW_MIN_SATS) return fail(422, 'BELOW_MIN_WITHDRAW', `Minimum withdrawal is ${C.WITHDRAW_MIN_SATS.toLocaleString()} sats`, `低於最低提領 ${C.WITHDRAW_MIN_SATS.toLocaleString()} sats`);
      const fee = await this.feeEstimate();
      if (sats - fee.fee_sats < 546) return fail(422, 'BELOW_DUST', 'Amount after network fee would be below the dust limit', '扣除網路費後低於粉塵門檻');
      return this._tx((db) => {
        const bal = this._balance(db);
        if (sats > bal) return fail(422, 'INSUFFICIENT_SATS', `Not enough sats (balance ${bal.toLocaleString()})`, `sats 餘額不足（目前 ${bal.toLocaleString()}）`);
        const now = this._iso();
        const w = { id: 'w_' + hex(6), address: address.trim(), address_type: av.type, sats, fee_rate: fee.fee_rate, tx_vbytes: fee.tx_vbytes, fee_sats: fee.fee_sats,
          amount_received: sats - fee.fee_sats, fee_source: fee.source, txid: hex(64), status: 'broadcast', confirmations: 0,
          created_at: now, broadcast_at: now, confirmed_at: null, idempotency_key, simulated: true, network: 'testnet4' };
        db.withdrawals.push(w);
        // 廣播成功即扣除 sats（只新增帳本紀錄）
        db.sats_ledger.push({ id: 'l_' + hex(6), delta_sats: -sats, ref_type: 'withdrawal', ref_id: w.id, created_at: now });
        return ok({ withdrawal: w, balance_sats: this._balance(db), replayed: false }, 201);
      });
    }
    _advance(db, w) {
      if (!w.simulated || w.status === 'confirmed' || w.status === 'failed') return;
      const elapsed = (this.now() - Date.parse(w.broadcast_at)) / 1000;
      if (elapsed > 24 * 3600 && w.confirmations < 3) {
        // 24 小時未確認 → 失敗並退回（反向紀錄）
        w.status = 'failed'; w.failure_reason = 'UNCONFIRMED_24H';
        db.sats_ledger.push({ id: 'l_' + hex(6), delta_sats: w.sats, ref_type: 'withdrawal_refund', ref_id: w.id, created_at: this._iso() });
        return;
      }
      const conf = Math.min(3, Math.floor(elapsed / C.SIM_CONFIRM_INTERVAL_S));
      if (conf !== w.confirmations) {
        w.confirmations = conf;
        w.confirmation_times = w.confirmation_times || [];
        for (let i = w.confirmation_times.length; i < conf; i++) w.confirmation_times.push(this._iso(Date.parse(w.broadcast_at) + (i + 1) * C.SIM_CONFIRM_INTERVAL_S * 1000));
        if (conf >= 3) { w.status = 'confirmed'; w.confirmed_at = this._iso(); }
      }
    }
    getWithdrawal(id) {
      return this._tx((db) => {
        const w = db.withdrawals.find((x) => x.id === id);
        if (!w) return fail(404, 'NOT_FOUND', 'Withdrawal not found', '找不到此提領');
        this._advance(db, w);
        return ok({ withdrawal: w });
      });
    }
    listWithdrawals() {
      return this._tx((db) => {
        db.withdrawals.forEach((w) => this._advance(db, w));
        return ok({ withdrawals: [...db.withdrawals].reverse(), balance_sats: this._balance(db) });
      });
    }
  }

  MockServer.ILLUSTRATIVE = ILLUSTRATIVE;
  MockServer.SEED_SOURCES = SEED_SOURCES;
  window.MockServer = MockServer;
})();
