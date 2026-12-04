/* Exact decimal arithmetic (NFR「計算精確」：金額一律 Decimal，不使用浮點數)
 * 以 BigInt 儲存，固定 10 位小數。sats 一律為整數、無條件捨去。
 */
(function () {
  const DIGITS = 10;
  const SCALE = 10n ** BigInt(DIGITS);

  function parse(x) {
    if (x instanceof Dec) return x.raw;
    if (typeof x === 'bigint') return x * SCALE;
    if (typeof x === 'number') {
      if (!Number.isFinite(x)) throw new Error('Invalid number');
      x = x.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 10 });
    }
    let s = String(x).trim().replace(/,/g, '');
    if (!/^-?\d*(\.\d*)?$/.test(s) || s === '' || s === '-') throw new Error('Invalid decimal: ' + x);
    const neg = s.startsWith('-');
    if (neg) s = s.slice(1);
    const [i, f = ''] = s.split('.');
    const frac = (f + '0'.repeat(DIGITS)).slice(0, DIGITS);
    const v = BigInt(i || '0') * SCALE + BigInt(frac || '0');
    return neg ? -v : v;
  }

  // floor division for BigInt (handles negatives)
  function fdiv(a, b) {
    const q = a / b;
    return (a % b !== 0n && (a < 0n) !== (b < 0n)) ? q - 1n : q;
  }

  class Dec {
    constructor(raw) { this.raw = raw; }
    static of(x) { return x instanceof Dec ? x : new Dec(parse(x)); }
    add(o) { return new Dec(this.raw + Dec.of(o).raw); }
    sub(o) { return new Dec(this.raw - Dec.of(o).raw); }
    mul(o) { return new Dec(fdiv(this.raw * Dec.of(o).raw, SCALE)); }
    div(o) {
      const d = Dec.of(o).raw;
      if (d === 0n) throw new Error('Division by zero');
      return new Dec(fdiv(this.raw * SCALE, d));
    }
    floorInt() { return fdiv(this.raw, SCALE); }            // BigInt
    /** round to dp decimals, half-up (away from zero) */
    round(dp = 2) {
      const unit = 10n ** BigInt(DIGITS - dp);
      const half = unit / 2n;
      const r = this.raw >= 0n ? fdiv(this.raw + half, unit) : -fdiv(-this.raw + half, unit);
      return new Dec(r * unit);
    }
    /** truncate toward zero to dp decimals */
    trunc(dp = 2) {
      const unit = 10n ** BigInt(DIGITS - dp);
      return new Dec((this.raw / unit) * unit);
    }
    cmp(o) { const b = Dec.of(o).raw; return this.raw < b ? -1 : this.raw > b ? 1 : 0; }
    lt(o) { return this.cmp(o) < 0; }
    lte(o) { return this.cmp(o) <= 0; }
    gt(o) { return this.cmp(o) > 0; }
    gte(o) { return this.cmp(o) >= 0; }
    isZero() { return this.raw === 0n; }
    isNeg() { return this.raw < 0n; }
    /** string with exactly dp decimals (rounding half-up) */
    toFixed(dp = 2) {
      const r = this.round(dp).raw;
      const neg = r < 0n;
      const abs = neg ? -r : r;
      const i = abs / SCALE;
      let f = (abs % SCALE).toString().padStart(DIGITS, '0').slice(0, dp);
      return (neg ? '-' : '') + i.toString() + (dp > 0 ? '.' + f : '');
    }
    /** shortest exact string */
    toString() {
      const neg = this.raw < 0n;
      const abs = neg ? -this.raw : this.raw;
      const i = abs / SCALE;
      let f = (abs % SCALE).toString().padStart(DIGITS, '0').replace(/0+$/, '');
      return (neg ? '-' : '') + i.toString() + (f ? '.' + f : '');
    }
    /** for display / charts only — never for accounting */
    toNumber() { return Number(this.toString()); }
  }

  window.Dec = Dec;
})();
