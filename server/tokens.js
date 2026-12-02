'use strict';
/* ===========================================================
 * QR Code 代碼：閘名-流水號-檢查碼，例如 H-01-K7QD
 * 檢查碼 = HMAC-SHA256(SECRET, 閘名|流水號) 的前 4 個字元
 * SECRET 只存在伺服器，前端看不到，所以玩家無法自己造代碼
 * =========================================================== */
const crypto = require('node:crypto');

// 不含 0 / O / 1 / I 等容易看錯的字元，方便手動輸入
const ALPH = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

function pad(n) { return String(parseInt(n, 10)).padStart(2, '0'); }

function tag(secret, gate, serial) {
  const mac = crypto.createHmac('sha256', secret).update(gate + '|' + serial).digest();
  let out = '';
  for (let i = 0; i < 4; i++) out += ALPH[mac[i] % 32];
  return out;
}

function makeToken(secret, gate, serial) {
  const sn = pad(serial);
  return gate + '-' + sn + '-' + tag(secret, gate, sn);
}

/* 可以吃完整網址（…?g=H-01-K7QD）或純代碼；validGate(gate) 判斷閘名是否存在 */
function parseToken(secret, raw, validGate) {
  if (typeof raw !== 'string' || !raw || raw.length > 300) return null;
  let s = raw.trim();
  const m = s.match(/[?&#]g=([^&#\s]+)/i);
  if (m) { try { s = decodeURIComponent(m[1]); } catch (e) { s = m[1]; } }
  s = s.toUpperCase().replace(/[\s_]+/g, '');
  const mm = s.match(/^([A-Z]+)-?(\d{1,3})-?([A-Z0-9]{4})$/);
  if (!mm) return null;
  const gate = mm[1], sn = pad(mm[2]), chk = mm[3];
  if (gate !== 'ALL' && !validGate(gate)) return null;
  const good = tag(secret, gate, sn);
  if (!crypto.timingSafeEqual(Buffer.from(chk), Buffer.from(good))) return null;
  return { gate, serial: sn, token: gate + '-' + sn + '-' + good };
}

module.exports = { makeToken, parseToken };
