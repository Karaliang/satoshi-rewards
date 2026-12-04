/* API client — 前端只透過這裡存取後端（計畫書 3.6 API 規格）。
 * API_BASE 為空 → 使用 MockServer；否則以 fetch 呼叫真正後端。
 */
(function () {
  const C = window.SR_CONFIG;
  let mock = null;
  const getMock = () => (mock = mock || new window.MockServer());

  class ApiError extends Error {
    constructor(status, err) {
      super((err && err.message) || 'Request failed');
      this.status = status;
      this.code = (err && err.code) || 'ERROR';
      this.message_zh = (err && err.message_zh) || this.message;
      this.extra = err || {};
    }
  }

  async function call(method, path, body) {
    if (!C.API_BASE) {
      await new Promise((r) => setTimeout(r, 60 + Math.random() * 90)); // 模擬網路延遲
      const r = await getMock().handle(method, path, body);
      if (r.status >= 400) throw new ApiError(r.status, r.body.error);
      return r.body;
    }
    const headers = body ? { 'Content-Type': 'application/json' } : {};
    const pin = sessionStorage.getItem('sr_pin');
    if (pin) headers['X-Demo-Pin'] = pin;
    // 免費主機閒置會休眠，第一次請求可能要 30–60 秒
    const slow = setTimeout(() => window.App && App.toast(I18N.lang === 'en' ? '⏳ Waking up the server… (up to a minute)' : '⏳ 後端伺服器喚醒中…（最多約一分鐘）'), 4000);
    let res;
    try {
      res = await fetch(C.API_BASE.replace(/\/$/, '') + path, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (e) {
      throw new ApiError(0, { code: 'NETWORK_ERROR', message: 'Cannot reach the server', message_zh: '無法連線到後端伺服器' });
    } finally {
      clearTimeout(slow);
    }
    let data = null;
    try { data = await res.json(); } catch { /* empty body */ }
    if (!res.ok) {
      // 支援 { error: {...} } 或 FastAPI 預設 { detail: ... }
      const err = (data && (data.error || (typeof data.detail === 'object' && !Array.isArray(data.detail) ? data.detail : null))) ||
        { code: 'HTTP_' + res.status, message: data && typeof data.detail === 'string' ? data.detail : 'HTTP ' + res.status };
      const apiErr = new ApiError(res.status, err);
      // Demo 密碼保護：提示輸入後重試一次
      if (apiErr.code === 'INVALID_PIN') sessionStorage.removeItem('sr_pin');
      if ((apiErr.code === 'PIN_REQUIRED' || apiErr.code === 'INVALID_PIN') && !call._retrying) {
        const p = prompt(I18N.lang === 'en' ? 'This action needs the demo PIN:' : '此操作需要 Demo 密碼：');
        if (p) {
          sessionStorage.setItem('sr_pin', p);
          call._retrying = true;
          try { return await call(method, path, body); } finally { call._retrying = false; }
        }
      }
      throw apiErr;
    }
    return data;
  }

  window.ApiError = ApiError;
  window.API = {
    mode: () => (C.API_BASE ? 'remote' : 'mock'),
    points: () => call('GET', '/api/points'),
    importPoints: (payload) => call('POST', '/api/points/import', payload),
    quote: (refresh) => call('GET', '/api/quote' + (refresh ? '?refresh=1' : '')),
    preview: (source_code, points) => call('POST', '/api/redeem/preview', { source_code, points }),
    confirm: (quote_id, idempotency_key) => call('POST', '/api/redeem/confirm', { quote_id, idempotency_key }),
    ledger: (type = 'all') => call('GET', '/api/ledger' + (type !== 'all' ? '?type=' + type : '')),
    backtest: (params) => call('POST', '/api/backtest', params),
    feeEstimate: () => call('GET', '/api/withdraw/fee-estimate'),
    withdraw: (address, sats, idempotency_key) => call('POST', '/api/withdraw', { address, sats, idempotency_key }),
    withdrawal: (id) => call('GET', '/api/withdraw/' + encodeURIComponent(id)),
    withdrawals: () => call('GET', '/api/withdraw'),
    reset: () => call('POST', '/api/admin/reset'),
    setQuoteMode: (mode) => call('POST', '/api/admin/quote-mode', { mode }),
  };
})();
