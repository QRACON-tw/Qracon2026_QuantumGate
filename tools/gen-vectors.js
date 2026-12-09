'use strict';
// 用原作 JS 產生 Go 一致性測試向量：node tools/gen-vectors.js
// 輸出 internal/game/testdata/{tokens,levels}.json
const fs = require('node:fs');
const path = require('node:path');
const tokens = require('../server/tokens.js');
const game = require('../server/game.js');
const Q = game.Q;
const out = path.join(__dirname, '..', 'internal', 'game', 'testdata');

// ---------- 代碼 ----------
const SECRET = 'test-secret-do-not-use';
const tk = [];
for (const g of game.COLLECTIBLE.concat(['ALL'])) {
  for (const sn of [1, 7, 42, 99, 100, 999]) tk.push({ kind: 'make', gate: g, serial: sn, token: tokens.makeToken(SECRET, g, sn) });
}
const good = tokens.makeToken(SECRET, 'H', 3);
const parts = good.split('-');
const raws = [
  good, good.toLowerCase(), ' ' + good + ' ', parts.join(''), parts.join('_'),
  'H-003-' + parts[2], 'H-0003-' + parts[2], 'H-3-' + parts[2],
  'https://example.org/play?g=' + good, 'https://example.org/play?x=1&g=' + good.toLowerCase() + '#z',
  'https://example.org/#g=' + encodeURIComponent(good), 'https://example.org/?g=%E0%A4%A',
  'H-03-AAAA', 'Q-03-' + parts[2], '', 'x'.repeat(301), 'CNOT-05-' + tokens.makeToken(SECRET, 'CNOT', 5).split('-')[2],
  tokens.makeToken(SECRET, 'ALL', 1), 'ALL-1-' + tokens.makeToken(SECRET, 'ALL', 1).split('-')[2], 'H-03-' + parts[2] + 'X', 'H--03-' + parts[2],
];
for (const raw of raws) {
  const r = tokens.parseToken(SECRET, raw, game.isGate);
  tk.push({ kind: 'parse', raw, ok: !!r, gate: r ? r.gate : '', serial: r ? r.serial : '', token: r ? r.token : '' });
}
fs.writeFileSync(path.join(out, 'tokens.json'), JSON.stringify({ secret: SECRET, cases: tk }, null, 1));

// ---------- 關卡 ----------
let seed = 20261213;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const pick = a => a[Math.floor(rnd() * a.length)];
const ALL = Object.keys(Q.GATES);
const cases = [];
function add(level, circuit, owned) {
  const L = game.level(level);
  const v = game.verify(L, circuit, new Set(owned));
  let probs = null;
  if (v.ok) probs = Array.from(Q.simulate(v.circuit).probs());
  cases.push({ level, circuit, owned, ok: v.ok, reason: v.ok ? '' : v.reason, probs });
}
const G = (type, col, targets, controls, param) => { const o = { type, col, targets, controls: controls || [] }; if (param !== undefined) o.param = param; return o; };
const own = game.COLLECTIBLE;
// 正解
add(1, { n: 1, gates: [G('X', 0, [0])] }, own);
add(2, { n: 1, gates: [G('H', 2, [0])] }, own);
add(3, { n: 1, gates: [G('H', 0, [0]), G('Z', 1, [0]), G('H', 2, [0])] }, own);
add(4, { n: 2, gates: [G('H', 0, [0]), G('CNOT', 1, [1], [0])] }, own);
add(5, { n: 2, gates: [G('H', 0, [0]), G('CNOT', 1, [1], [0]), G('Z', 2, [0])] }, own);
add(5, { n: 2, gates: [G('H', 0, [0]), G('Z', 1, [0]), G('CNOT', 2, [1], [0])] }, own);
// 常見錯解與格式錯誤
add(4, { n: 2, gates: [G('H', 0, [0]), G('CNOT', 1, [1], [0]), G('Z', 2, [0])] }, own);
add(5, { n: 2, gates: [G('H', 0, [0]), G('CNOT', 1, [1], [0])] }, own);
add(3, { n: 1, gates: [G('X', 0, [0])] }, own);
add(1, { n: 1, gates: [G('Z', 0, [0])] }, own);
add(1, { n: 1, gates: [G('X', 0, [0])] }, ['H']);
add(4, { n: 2, gates: [G('H', 0, [0]), G('CNOT', 1, [1], [0])] }, ['H']);
add(1, { n: 2, gates: [G('X', 0, [0])] }, own);
add(1, { n: 1, gates: [G('X', 4, [0])] }, own);
add(1, { n: 1, gates: [G('X', 1.5, [0])] }, own);
add(1, { n: 1, gates: [G('X', -1, [0])] }, own);
add(1, { n: 1, gates: [G('X', 0, [1])] }, own);
add(1, { n: 1, gates: [G('X', 0, [0]), G('Z', 0, [0])] }, own);
add(1, { n: 1, gates: [G('RX', 0, [0], [], Math.PI)] }, own);
add(1, { n: 1, gates: [G('Q', 0, [0])] }, own);
add(4, { n: 2, gates: [G('CNOT', 0, [1], [1])] }, own);
add(4, { n: 2, gates: [G('CNOT', 0, [1])] }, own);
add(4, { n: 2, gates: [G('H', 0, [0], [1])] }, own);
add(1, { n: 1, gates: Array.from({ length: 61 }, () => G('X', 0, [0])) }, own);
add(1, { n: 1 }, own);
add(1, { n: 1, gates: [null] }, own);
add(1, { n: 1, gates: [{ type: 'X', col: 0 }] }, own);
// 隨機電路
for (let i = 0; i < 400; i++) {
  const level = 1 + Math.floor(rnd() * 5);
  const L = game.level(level);
  const gates = [];
  const k = Math.floor(rnd() * 6);
  for (let j = 0; j < k; j++) {
    const type = pick(rnd() < 0.85 ? L.allowed : ALL);
    const d = Q.GATES[type];
    const wires = [0, 1].slice(0, L.n).sort(() => rnd() - 0.5);
    const nc = d.nC || 0, nt = d.nT || 1;
    gates.push(G(type, Math.floor(rnd() * L.cols), wires.slice(nc, nc + nt).concat(nc + nt > L.n ? [0] : []).slice(0, nt), wires.slice(0, nc), d.param ? rnd() * 7 : undefined));
  }
  const owned = rnd() < 0.8 ? own : own.filter(() => rnd() < 0.6);
  add(level, { n: L.n, gates }, owned);
}
fs.writeFileSync(path.join(out, 'levels.json'), JSON.stringify({ total: Q.TOTAL_POINTS, cases }, null, 0));
console.log('tokens', tk.length, 'levels', cases.length, 'pass', cases.filter(c => c.ok).length);
