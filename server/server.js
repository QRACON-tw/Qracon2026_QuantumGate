'use strict';
/* ===========================================================
 * 量子邏輯閘大冒險：遊戲伺服器
 *   - 提供前端網頁（public/）
 *   - 玩家 API：建立玩家、兌換 QR 代碼、送出過關電路（伺服器重新模擬驗證）
 *   - 後台 API：登入、統計、玩家管理、查票、排行榜、掃描紀錄、產生 QR 代碼、匯出、備份
 * 啟動：npm start（或 node server/server.js --port 8080）
 * 環境變數：PORT、HOST、ADMIN_PASSWORD、QGATE_SECRET、DB_PATH、TRUST_PROXY、UNLOCK_ALL
 * =========================================================== */
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { openDb } = require('./db');
const game = require('./game');
const tokens = require('./tokens');

const ROOT = path.join(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const argv = process.argv.slice(2);
const argPort = argv.includes('--port') ? argv[argv.indexOf('--port') + 1] : '';
const PORT = Number(argPort || process.env.PORT || 8080);
const HOST = process.env.HOST || '0.0.0.0';
const DB_PATH = process.env.DB_PATH || path.join(ROOT, 'data', 'qgate.db');
const UNLOCK_ALL = process.env.UNLOCK_ALL === '1';
const TRUST_PROXY = ['1', 'cloudflare'].includes(process.env.TRUST_PROXY) ? process.env.TRUST_PROXY : '';

const db = openDb(DB_PATH);
const SECRET = process.env.QGATE_SECRET || db.setting('qr_secret', () => crypto.randomBytes(24).toString('base64url'));
const SESSION_KEY = db.setting('session_key', () => crypto.randomBytes(32).toString('base64url'));
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || db.setting('admin_password', () => crypto.randomBytes(9).toString('base64url'));

/* ---------- 共用工具 ---------- */
const SEC_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()',
  'Content-Security-Policy': "default-src 'self'; script-src 'self' https://cdn.jsdelivr.net https://cdnjs.cloudflare.com; " +
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; " +
    "img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
};

function send(res, status, body, headers) {
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, SEC_HEADERS, headers || {}));
  res.end(data);
}
const fail = (res, status, error) => send(res, status, { ok: false, error });
const httpError = (status, message) => Object.assign(new Error(message), { status });

function readJson(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > limit) { reject(httpError(413, '資料太大')); req.destroy(); } else chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        const v = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(v && typeof v === 'object' ? v : {});
      } catch (e) { reject(httpError(400, 'JSON 格式錯誤')); }
    });
    req.on('error', reject);
  });
}

const clampInt = (v, lo, hi, def) => { const n = parseInt(v, 10); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : def; };
const cleanNick = s => String(s || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 16);
const sha = s => crypto.createHash('sha256').update(String(s)).digest();
const sameSecret = (a, b) => crypto.timingSafeEqual(sha(a), sha(b));
/* 玩家的 IP（頻率限制用）
 *   TRUST_PROXY=1          前面有一層反向代理（Coolify／Nginx）：取 X-Forwarded-For 最右邊、由代理自己加上的那一個
 *   TRUST_PROXY=cloudflare 前面是 Cloudflare 代理（橘色雲）：取 Cloudflare 覆寫的 CF-Connecting-IP
 *   沒設定                   直接連線：取連線的來源位址
 * 玩家自己送來的標頭都可以偽造，所以只信任代理加上的那一段 */
function clientIp(req) {
  if (TRUST_PROXY === 'cloudflare' && req.headers['cf-connecting-ip']) return String(req.headers['cf-connecting-ip']).trim();
  if (TRUST_PROXY) {
    const hops = String(req.headers['x-forwarded-for'] || '').split(',').map(s => s.trim()).filter(Boolean);
    if (hops.length) return hops[hops.length - 1];
  }
  return req.socket.remoteAddress || '';
}

/* 簡單的頻率限制（記憶體內）
 * 會場 Wi-Fi 通常所有人共用同一個對外 IP，所以「每個 IP」的上限放得很寬；
 * 擋亂猜靠的是另外兩道：每個 IP 的錯誤代碼次數、每張票號的恢復碼嘗試次數。 */
const buckets = new Map();
function limited(key, max, windowMs) {
  const now = Date.now();
  let b = buckets.get(key);
  if (!b || b.reset < now) { b = { n: 0, reset: now + windowMs }; buckets.set(key, b); }
  return ++b.n > max;
}
/* 只檢查、不計數：給「要等結果出來才知道算不算」的限制用（例如錯誤代碼） */
function exhausted(key, max) {
  const b = buckets.get(key);
  return !!b && b.reset >= Date.now() && b.n >= max;
}
setInterval(() => { const now = Date.now(); for (const [k, b] of buckets) if (b.reset < now) buckets.delete(k); }, 60000).unref();

/* ---------- 後台登入（簽章 cookie） ---------- */
const SESSION_MS = 12 * 3600 * 1000;
const sign = s => crypto.createHmac('sha256', SESSION_KEY).update(s).digest('base64url');
const issueSession = () => { const exp = Date.now() + SESSION_MS; return exp + '.' + sign('admin|' + exp); };
function validSession(tok) {
  if (!tok) return false;
  const i = tok.indexOf('.');
  const exp = tok.slice(0, i), sig = tok.slice(i + 1);
  if (i < 1 || !(Number(exp) > Date.now())) return false;
  const good = sign('admin|' + exp);
  return sig.length === good.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good));
}
function cookies(req) {
  const out = {};
  String(req.headers.cookie || '').split(';').forEach(p => {
    const i = p.indexOf('=');
    if (i > 0) { try { out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); } catch (e) { /* ignore */ } }
  });
  return out;
}
function cookie(name, value, req, maxAge) {
  const secure = req.socket.encrypted || (TRUST_PROXY && req.headers['x-forwarded-proto'] === 'https');
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}

/* ---------- 玩家 ---------- */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const lastTouch = new Map();
function playerFrom(req) {
  const id = String(req.headers['x-player-id'] || '');
  if (!UUID.test(id)) return null;
  const p = db.player(id);
  if (p && (lastTouch.get(id) || 0) < Date.now() - 30000) { lastTouch.set(id, Date.now()); db.touch(id); }
  return p;
}
function stateOf(p) {
  const gates = {};
  if (UNLOCK_ALL) game.COLLECTIBLE.forEach(g => { gates[g] = p.created_at; });
  db.gates(p.id).forEach(r => { gates[r.gate] = r.created_at; });
  const progress = {};
  let score = 0;
  db.completions(p.id).forEach(r => { progress[r.level] = { t: r.created_at, points: r.points }; score += r.points; });
  return { ticketNo: p.ticket_no, pin: p.pin, nick: p.nick, gates, progress, score };
}
const ownedGates = p => (UNLOCK_ALL ? new Set(game.COLLECTIBLE) : db.gateSet(p.id));

function detailOf(p) {
  const completions = db.completions(p.id).map(c => {
    const circuit = c.circuit ? JSON.parse(c.circuit) : null;
    return { level: c.level, points: c.points, source: c.source, createdAt: c.created_at, summary: circuit ? game.describe(circuit) : '' };
  });
  return {
    id: p.id, ticketNo: p.ticket_no, pin: p.pin, nick: p.nick, createdAt: p.created_at, lastSeen: p.last_seen,
    score: completions.reduce((a, c) => a + c.points, 0),
    gates: db.gates(p.id).map(g => ({ gate: g.gate, source: g.source, createdAt: g.created_at })),
    completions, scans: db.playerScans(p.id).map(s => ({ raw: s.raw, token: s.token, gate: s.gate, ok: !!s.ok, createdAt: s.created_at }))
  };
}

/* ---------- 玩家 API ---------- */
async function handleApi(req, res, url) {
  const m = req.method, p = url.pathname, ip = clientIp(req);
  if (p === '/api/health') return send(res, 200, { ok: true });
  if (p.startsWith('/api/admin/')) return handleAdmin(req, res, url, ip);

  if (p === '/api/players' && m === 'POST') {
    // 每個 IP 每分鐘 300 人：開場時整個會場一起打開也不會被擋
    if (limited('new:' + ip, 300, 60000)) return fail(res, 429, '同時打開遊戲的人很多，請稍後再試');
    const pl = db.createPlayer();
    return send(res, 201, { ok: true, id: pl.id, state: stateOf(pl) });
  }
  if (p === '/api/restore' && m === 'POST') {
    if (limited('restore:' + ip, 60, 600000)) return fail(res, 429, '嘗試太多次，請 10 分鐘後再試');
    const b = await readJson(req);
    const ticketNo = String(b.ticketNo || '').replace(/\D/g, '').slice(0, 8);
    // 每張票號 10 分鐘最多試 10 次：猜不到 6 位數恢復碼，也不會因為共用 IP 擋到別人
    if (limited('restore-ticket:' + ticketNo, 10, 600000)) return fail(res, 429, '這張票號嘗試太多次，請 10 分鐘後再試');
    const pl = db.playerByTicket(ticketNo);
    if (!pl || !sameSecret(pl.pin, String(b.pin || '').replace(/\D/g, ''))) return fail(res, 404, '票號或恢復碼不正確');
    return send(res, 200, { ok: true, id: pl.id, state: stateOf(pl) });
  }

  const pl = playerFrom(req);
  if (!pl) return fail(res, 401, '找不到玩家資料');

  if (p === '/api/me' && m === 'GET') return send(res, 200, { ok: true, state: stateOf(pl) });
  if (p === '/api/me' && m === 'PATCH') {
    const b = await readJson(req);
    if (typeof b.nick === 'string') db.setNick(pl.id, cleanNick(b.nick));
    return send(res, 200, { ok: true, state: stateOf(db.player(pl.id)) });
  }
  if (p === '/api/redeem' && m === 'POST') {
    // 每個 IP 每分鐘 600 次（會場共用 IP），每位玩家每分鐘 30 次
    if (limited('redeem:' + ip, 600, 60000) || limited('redeem:' + pl.id, 30, 60000)) return fail(res, 429, '太頻繁了，請稍後再試');
    // 錯誤代碼另外算：每個 IP 每分鐘最多 60 次，超過就整個 IP 暫停 1 分鐘，亂猜代碼一樣猜不到
    if (exhausted('bad-code:' + ip, 60)) return fail(res, 429, '輸入錯誤的代碼太多次，請 1 分鐘後再試');
    const b = await readJson(req);
    const raw = String(b.code || '').slice(0, 300);
    const t = tokens.parseToken(SECRET, raw, game.isGate);
    if (!t) {
      limited('bad-code:' + ip, 60, 60000);
      db.logScan(pl.id, raw, null, null, false, ip);
      return fail(res, 422, '代碼不正確');
    }
    const dup = db.scannedBefore(pl.id, t.token);
    const gates = t.gate === 'ALL' ? game.COLLECTIBLE : [t.gate];
    const newly = db.tx(() => gates.filter(g => db.addGate(pl.id, g, t.gate === 'ALL' ? 'staff-card' : 'card')));
    db.logScan(pl.id, raw, t.token, t.gate, true, ip);
    return send(res, 200, { ok: true, gate: t.gate, gates, newly, dup, state: stateOf(pl) });
  }
  if (p === '/api/complete' && m === 'POST') {
    if (limited('complete:' + pl.id, 40, 60000)) return fail(res, 429, '太頻繁了，請稍後再試');
    const b = await readJson(req);
    const L = game.level(b.level);
    if (!L) return fail(res, 400, '沒有這一關');
    const v = game.verify(L, b.circuit, ownedGates(pl));
    if (!v.ok) return fail(res, 422, v.reason);
    const isNew = db.addCompletion(pl.id, L.id, L.points, v.circuit, 'play');
    return send(res, 200, { ok: true, isNew, points: L.points, state: stateOf(pl) });
  }
  return fail(res, 404, '找不到這個 API');
}

/* ---------- 後台 API ---------- */
const fmt = t => (t ? new Date(t).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false }) : '');
function csvCell(v) {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;          // 避免試算表公式注入
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

async function handleAdmin(req, res, url, ip) {
  const m = req.method, p = url.pathname;
  if (p === '/api/admin/login' && m === 'POST') {
    if (limited('login:' + ip, 10, 600000)) return fail(res, 429, '嘗試太多次，請 10 分鐘後再試');
    const b = await readJson(req);
    if (!sameSecret(String(b.password || ''), ADMIN_PASSWORD)) return fail(res, 401, '密碼不正確');
    return send(res, 200, { ok: true }, { 'Set-Cookie': cookie('qadmin', issueSession(), req, SESSION_MS / 1000) });
  }
  if (p === '/api/admin/logout' && m === 'POST') return send(res, 200, { ok: true }, { 'Set-Cookie': cookie('qadmin', '', req, 0) });
  if (!validSession(cookies(req).qadmin)) return fail(res, 401, '請先登入');
  // 會改資料的請求必須帶自訂標頭，擋掉跨站請求（CSRF）
  if (m !== 'GET' && req.headers['x-requested-with'] !== 'qgate-admin') return fail(res, 403, '請從後台操作');

  if (p === '/api/admin/session' && m === 'GET') return send(res, 200, { ok: true, unlockAll: UNLOCK_ALL });
  if (p === '/api/admin/stats' && m === 'GET') return send(res, 200, { ok: true, stats: db.stats(), now: Date.now() });

  if (p === '/api/admin/players' && m === 'GET') {
    const qs = (url.searchParams.get('q') || '').trim().slice(0, 40);
    const limit = clampInt(url.searchParams.get('limit'), 1, 500, 100), offset = clampInt(url.searchParams.get('offset'), 0, 1e6, 0);
    return send(res, 200, Object.assign({ ok: true }, db.listPlayers(qs, limit, offset)));
  }
  if (p === '/api/admin/lookup' && m === 'GET') {
    const pl = db.playerByTicket((url.searchParams.get('ticket') || '').replace(/\D/g, ''));
    return pl ? send(res, 200, { ok: true, player: detailOf(pl) }) : fail(res, 404, '找不到這個票號');
  }
  const mp = p.match(/^\/api\/admin\/players\/([0-9a-f-]{36})(?:\/(gates|levels)(?:\/([A-Za-z]+|\d+))?)?$/);
  if (mp) {
    const pl = db.player(mp[1]);
    if (!pl) return fail(res, 404, '找不到玩家');
    const sub = mp[2], arg = mp[3];
    const ok = () => send(res, 200, { ok: true, player: detailOf(db.player(pl.id)) });
    if (!sub && m === 'GET') return ok();
    if (!sub && m === 'PATCH') { const b = await readJson(req); if (typeof b.nick === 'string') db.setNick(pl.id, cleanNick(b.nick)); return ok(); }
    if (!sub && m === 'DELETE') { db.deletePlayer(pl.id); return send(res, 200, { ok: true }); }
    if (sub === 'gates' && m === 'POST') {
      const b = await readJson(req);
      if (!game.isGate(b.gate)) return fail(res, 400, '沒有這個邏輯閘');
      db.addGate(pl.id, b.gate, 'staff'); return ok();
    }
    if (sub === 'gates' && m === 'DELETE' && arg) { db.removeGate(pl.id, arg.toUpperCase()); return ok(); }
    if (sub === 'levels' && m === 'POST') {
      const b = await readJson(req), L = game.level(b.level);
      if (!L) return fail(res, 400, '沒有這一關');
      db.addCompletion(pl.id, L.id, L.points, null, 'staff'); return ok();
    }
    if (sub === 'levels' && m === 'DELETE' && arg) { db.removeCompletion(pl.id, Number(arg)); return ok(); }
  }

  if (p === '/api/admin/leaderboard' && m === 'GET') return send(res, 200, { ok: true, rows: db.leaderboard(clampInt(url.searchParams.get('limit'), 1, 200, 30)) });
  if (p === '/api/admin/scans' && m === 'GET') {
    return send(res, 200, { ok: true, rows: db.recentScans(clampInt(url.searchParams.get('limit'), 1, 1000, 200), url.searchParams.get('bad') === '1') });
  }
  if (p === '/api/admin/tokens' && m === 'POST') {
    const b = await readJson(req);
    const start = clampInt(b.start, 1, 900, 1), list = [];
    for (const g of game.COLLECTIBLE) {
      const n = clampInt((b.counts || {})[g], 0, 99, 0);
      for (let i = 0; i < n; i++) list.push({ gate: g, serial: start + i, token: tokens.makeToken(SECRET, g, start + i) });
    }
    if (b.staff) list.push({ gate: 'ALL', serial: start, token: tokens.makeToken(SECRET, 'ALL', start) });
    if (list.length > 600) return fail(res, 400, '一次最多產生 600 張');
    return send(res, 200, { ok: true, tokens: list });
  }
  if (p === '/api/admin/export.csv' && m === 'GET') {
    const head = ['排名', '票號', '暱稱', '分數', '過關數', '過關關卡', '收集邏輯閘數', '最後過關時間', '加入時間', '最後活動'];
    const lines = [head.join(',')].concat(db.allPlayers().map((r, i) => [
      i + 1, r.ticket_no, r.nick, r.score, r.levels, r.level_list || '', r.gates, fmt(r.last_clear), fmt(r.created_at), fmt(r.last_seen)
    ].map(csvCell).join(',')));
    const stamp = new Date().toISOString().slice(0, 16).replace(/\D/g, '');
    return send(res, 200, '﻿' + lines.join('\r\n'), {
      'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="qgate-players-${stamp}.csv"`
    });
  }
  if (p === '/api/admin/backup.db' && m === 'GET') {
    const tmp = path.join(os.tmpdir(), `qgate-backup-${process.pid}-${Date.now()}.db`);
    db.backupTo(tmp);
    const buf = fs.readFileSync(tmp);
    fs.unlinkSync(tmp);
    const stamp = new Date().toISOString().slice(0, 16).replace(/\D/g, '');
    return send(res, 200, buf, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="qgate-backup-${stamp}.db"` });
  }
  return fail(res, 404, '找不到這個 API');
}

/* ---------- 靜態檔案（只開放 public/） ---------- */
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.json': 'application/json'
};
function serveStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, 'Method not allowed');
  let rel;
  try { rel = decodeURIComponent(url.pathname); } catch (e) { return fail(res, 400, 'Bad request'); }
  if (rel === '/admin') { res.writeHead(301, { Location: '/admin/' }); return res.end(); }
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC + path.sep)) return fail(res, 403, 'Forbidden');
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, '<!doctype html><meta charset="utf-8"><title>404</title><p>找不到這個頁面。<a href="/">回遊戲首頁</a></p>', { 'Content-Type': 'text/html; charset=utf-8' });
    const etag = 'W/"' + st.size.toString(16) + '-' + Math.floor(st.mtimeMs).toString(16) + '"';
    const headers = Object.assign({
      'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'ETag': etag, 'Cache-Control': rel.startsWith('/assets/') ? 'public, max-age=86400' : 'no-cache'
    }, SEC_HEADERS);
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); return res.end(); }
    headers['Content-Length'] = st.size;
    res.writeHead(200, headers);
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

/* ---------- 啟動 ---------- */
const server = http.createServer(async (req, res) => {
  let url;
  try { url = new URL(req.url, 'http://localhost'); } catch (e) { return fail(res, 400, 'Bad request'); }
  try {
    if (url.pathname.startsWith('/api/')) await handleApi(req, res, url);
    else serveStatic(req, res, url);
  } catch (e) {
    if (!e.status) console.error(e);
    if (!res.headersSent) fail(res, e.status || 500, e.status ? e.message : '伺服器錯誤');
  }
});

server.listen(PORT, HOST, () => {
  console.log(`量子邏輯閘大冒險：http://localhost:${PORT}`);
  console.log(`遊戲後台：http://localhost:${PORT}/admin/`);
  console.log(`資料庫：${DB_PATH}`);
  if (process.env.ADMIN_PASSWORD) console.log('後台密碼：使用 ADMIN_PASSWORD（寫在 .env 或環境變數）');
  else console.log(`後台密碼（沒有設定 ADMIN_PASSWORD，使用自動產生的密碼）：${ADMIN_PASSWORD}`);
  if (!process.env.QGATE_SECRET) console.log('QR 密語：自動產生並存在資料庫中。正式活動建議設定 QGATE_SECRET，換資料庫時卡片才不會失效。');
  if (UNLOCK_ALL) console.log('注意：UNLOCK_ALL=1，所有玩家都擁有全部邏輯閘（測試模式）。');
});

function shutdown() {
  server.close(() => { try { db.raw.close(); } catch (e) { /* ignore */ } process.exit(0); });
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
