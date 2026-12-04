/* Satoshi Rewards — runtime configuration
 * ------------------------------------------------------------
 * API_BASE
 *   ''                       → 使用瀏覽器內建的模擬後端（js/mock-server.js，資料存在 localStorage）
 *   'http://localhost:8000'  → 改打真正的 FastAPI 後端（路徑與回應格式見 docs/API.md）
 *   目前預設為 Render 上的後端。
 *
 * COINGECKO_API_KEY
 *   可留空。若申請了 CoinGecko Demo API key（免費），填入可提高呼叫上限。
 *   以 query string x_cg_demo_api_key 傳送，避免 CORS 預檢。
 */
window.SR_CONFIG = {
  API_BASE: 'https://satoshi-rewards-api.onrender.com',  // Render 後端；網址加 ?api=mock 可切回瀏覽器內模擬

  // 報價
  COINGECKO_BASE: 'https://api.coingecko.com/api/v3',
  COINGECKO_API_KEY: '',
  FIXED_QUOTE_TWD: '2980000',   // 固定展示報價（CoinGecko 失敗時的備援，也是 Demo 腳本使用的價格）
  QUOTE_CACHE_S: 60,            // FR3：報價快取 60 秒
  QUOTE_LOCK_S: 60,             // FR4：預覽報價鎖定 60 秒
  HTTP_TIMEOUT_MS: 5000,

  // Phase 2 測試網
  MEMPOOL_BASE: 'https://mempool.space/testnet4',
  WITHDRAW_TX_VBYTES: 141,      // 1 input / 2 outputs P2WPKH
  WITHDRAW_MIN_SATS: 1000,
  FALLBACK_FEE_RATE: 2,         // sat/vB，mempool.space 失敗時使用
  SIM_CONFIRM_INTERVAL_S: 15,   // 模擬模式下每幾秒增加一次確認（僅 Demo 用）
};

/* 測試用：網址加上 ?api=http://localhost:8000 可切換到指定後端（會記住），?api=mock 切回瀏覽器內模擬。
 * 為了安全只接受 localhost 與 *.onrender.com。 */
(function () {
  const ok = (u) => /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(u) || /^https:\/\/[a-z0-9-]+\.onrender\.com$/.test(u);
  try {
    const p = new URLSearchParams(location.search).get('api');
    if (p !== null) {
      if (p === '' || p === 'mock') localStorage.setItem('sr_api_base', 'mock');
      else if (ok(p.replace(/\/$/, ''))) localStorage.setItem('sr_api_base', p.replace(/\/$/, ''));
    }
    const saved = localStorage.getItem('sr_api_base');
    if (saved === 'mock') window.SR_CONFIG.API_BASE = '';
    else if (saved && ok(saved)) window.SR_CONFIG.API_BASE = saved;
  } catch (e) { /* storage unavailable */ }
})();
