/* Core conversion engine（換算規則，計畫書 3.3）
 *   可兌換金額 net = P × v × (1 − f) − c
 *   sats = ⌊ net ÷ S × 10⁸ ⌋
 * 手續費 fee = P × v × f，四捨五入至小數第 2 位（NT$ 分）。
 * 捨去零頭 dust 不入帳，只顯示。
 */
(function () {
  const SATS_PER_BTC = '100000000';

  function convert({ points, value_per_point, fee_rate, fixed_fee, price_twd }) {
    const P = Dec.of(points);
    const gross = P.mul(value_per_point);                  // P × v
    const fee = gross.mul(fee_rate).round(2);              // 價差與手續費
    const fixed = Dec.of(fixed_fee);
    const net = gross.sub(fee).sub(fixed);                 // 可兌換金額
    const exact = net.isNeg() ? Dec.of(0) : net.mul(SATS_PER_BTC).div(price_twd);
    const sats = exact.floorInt();                          // 無條件捨去
    const dust = exact.sub(sats);                           // 捨去零頭（sat）
    const costRatio = gross.isZero() ? Dec.of(0) : fee.add(fixed).div(gross);
    return {
      gross: gross.toFixed(2),
      fee: fee.toFixed(2),
      fixed_fee: fixed.toFixed(2),
      net: net.toFixed(2),
      sats: Number(sats),                                   // safe: < 2^53
      dust_sats: dust.round(2).toFixed(2),
      cost_ratio: costRatio.round(4).toFixed(4),
      price_twd: Dec.of(price_twd).toString(),
    };
  }

  function satsToTwd(sats, price_twd) {
    return Dec.of(BigInt(sats)).mul(price_twd).div(SATS_PER_BTC);
  }

  function satsToBtc(sats) {
    return Dec.of(BigInt(sats)).div(SATS_PER_BTC);
  }

  window.Engine = { convert, satsToTwd, satsToBtc, SATS_PER_BTC };
})();

/* Bech32 / Bech32m address validation（BIP-173 / BIP-350）— 用於 testnet 地址驗證（T11） */
(function () {
  const CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
  const GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  function polymod(values) {
    let chk = 1;
    for (const v of values) {
      const b = chk >>> 25;
      chk = ((chk & 0x1ffffff) << 5) ^ v;
      for (let i = 0; i < 5; i++) if ((b >>> i) & 1) chk ^= GEN[i];
    }
    return chk >>> 0;
  }
  function hrpExpand(hrp) {
    const r = [];
    for (let i = 0; i < hrp.length; i++) r.push(hrp.charCodeAt(i) >> 5);
    r.push(0);
    for (let i = 0; i < hrp.length; i++) r.push(hrp.charCodeAt(i) & 31);
    return r;
  }
  function convertBits(data, from, to) {
    let acc = 0, bits = 0; const ret = []; const maxv = (1 << to) - 1;
    for (const v of data) {
      acc = (acc << from) | v; bits += from;
      while (bits >= to) { bits -= to; ret.push((acc >> bits) & maxv); }
    }
    if (bits >= from || ((acc << (to - bits)) & maxv)) return null;
    return ret;
  }
  /** returns { valid, network, type, reason } */
  function validateAddress(addr) {
    const a = (addr || '').trim();
    if (!a) return { valid: false, reason: 'empty' };
    if (a !== a.toLowerCase() && a !== a.toUpperCase()) return { valid: false, reason: 'mixed_case' };
    const s = a.toLowerCase();
    const pos = s.lastIndexOf('1');
    if (pos < 1 || pos + 7 > s.length || s.length > 90) return { valid: false, reason: 'format' };
    const hrp = s.slice(0, pos);
    if (hrp === 'bc') return { valid: false, reason: 'mainnet' };
    if (hrp !== 'tb') return { valid: false, reason: 'not_testnet' };
    const data = [];
    for (const c of s.slice(pos + 1)) {
      const d = CHARSET.indexOf(c);
      if (d === -1) return { valid: false, reason: 'charset' };
      data.push(d);
    }
    const pm = polymod(hrpExpand(hrp).concat(data));
    const enc = pm === 1 ? 'bech32' : pm === 0x2bc830a3 ? 'bech32m' : null;
    if (!enc) return { valid: false, reason: 'checksum' };
    const ver = data[0];
    const prog = convertBits(data.slice(1, -6), 5, 8);
    if (!prog || prog.length < 2 || prog.length > 40 || ver > 16) return { valid: false, reason: 'program' };
    if (ver === 0 && enc !== 'bech32') return { valid: false, reason: 'checksum' };
    if (ver !== 0 && enc !== 'bech32m') return { valid: false, reason: 'checksum' };
    if (ver === 0 && prog.length !== 20 && prog.length !== 32) return { valid: false, reason: 'program' };
    const type = ver === 0 ? (prog.length === 20 ? 'P2WPKH' : 'P2WSH') : ver === 1 ? 'P2TR' : 'witness_v' + ver;
    return { valid: true, network: 'testnet', type };
  }
  window.Bech32 = { validateAddress };
})();
