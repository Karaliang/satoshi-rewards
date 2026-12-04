/* External public APIs（外部服務）
 *  - CoinGecko：BTC/TWD 即時價格、歷史日價格（Phase 1）
 *  - mempool.space testnet4：建議費率、交易狀態、區塊高度（Phase 2）
 * 全部為公開、免金鑰、支援 CORS 的 GET 端點。
 */
(function () {
  const C = window.SR_CONFIG;

  async function fetchJson(url, timeoutMs = C.HTTP_TIMEOUT_MS) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) {
        const err = new Error('HTTP ' + res.status);
        err.code = res.status === 429 ? 'RATE_LIMITED' : 'UPSTREAM_ERROR';
        throw err;
      }
      const ct = res.headers.get('content-type') || '';
      return ct.includes('json') ? res.json() : res.text();
    } catch (e) {
      if (e.name === 'AbortError') { const err = new Error('timeout'); err.code = 'UPSTREAM_TIMEOUT'; throw err; }
      if (!e.code) e.code = 'NETWORK_ERROR';
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }

  function cgUrl(path, params = {}) {
    const u = new URL(C.COINGECKO_BASE + path);
    Object.entries(params).forEach(([k, v]) => u.searchParams.set(k, v));
    if (C.COINGECKO_API_KEY) u.searchParams.set('x_cg_demo_api_key', C.COINGECKO_API_KEY);
    return u.toString();
  }

  const CoinGecko = {
    /** GET /simple/price?ids=bitcoin&vs_currencies=twd&include_last_updated_at=true */
    async spotTwd() {
      const j = await fetchJson(cgUrl('/simple/price', { ids: 'bitcoin', vs_currencies: 'twd', include_last_updated_at: 'true' }));
      const p = j && j.bitcoin && j.bitcoin.twd;
      if (!p) { const e = new Error('bad payload'); e.code = 'UPSTREAM_ERROR'; throw e; }
      return { price_twd: String(p), last_updated_at: j.bitcoin.last_updated_at ? new Date(j.bitcoin.last_updated_at * 1000).toISOString() : null };
    },
    /** GET /coins/bitcoin/market_chart?vs_currency=twd&days=365&interval=daily → 每月最後一日收盤價 */
    async monthlyCloses(months = 12) {
      const j = await fetchJson(cgUrl('/coins/bitcoin/market_chart', { vs_currency: 'twd', days: '365', interval: 'daily' }), 10000);
      const byMonth = new Map();
      for (const [ts, price] of j.prices || []) {
        const d = new Date(ts);
        const key = d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0');
        byMonth.set(key, { month: key, close_twd: String(Math.round(price)), date: d.toISOString().slice(0, 10) }); // later entries overwrite → last day of month
      }
      const arr = [...byMonth.values()].slice(-months);
      if (arr.length < months) { const e = new Error('not enough history'); e.code = 'UPSTREAM_ERROR'; throw e; }
      return arr;
    },
  };

  const Mempool = {
    /** GET /api/v1/fees/recommended → { fastestFee, halfHourFee, hourFee, economyFee, minimumFee } */
    feesRecommended: () => fetchJson(C.MEMPOOL_BASE + '/api/v1/fees/recommended'),
    /** GET /api/tx/:txid/status → { confirmed, block_height, block_hash, block_time } */
    txStatus: (txid) => fetchJson(C.MEMPOOL_BASE + '/api/tx/' + encodeURIComponent(txid) + '/status'),
    /** GET /api/tx/:txid → full tx (vin/vout/fee/weight) */
    tx: (txid) => fetchJson(C.MEMPOOL_BASE + '/api/tx/' + encodeURIComponent(txid)),
    /** GET /api/blocks/tip/height → number (text) */
    tipHeight: async () => Number(await fetchJson(C.MEMPOOL_BASE + '/api/blocks/tip/height')),
    txUrl: (txid) => C.MEMPOOL_BASE.replace(/\/api$/, '') + '/tx/' + txid,
  };

  window.External = { CoinGecko, Mempool, fetchJson };
})();
