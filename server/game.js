'use strict';
/* ===========================================================
 * 伺服器端的遊戲規則：直接載入前端同一份量子模擬器與關卡定義，
 * 玩家送出的電路會在這裡重新模擬一次，通過才記分。
 * =========================================================== */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const JS_DIR = path.join(__dirname, '..', 'public', 'js');
const sandbox = { console, Math };
sandbox.window = sandbox;
vm.createContext(sandbox);
for (const f of ['config', 'quantum', 'gates', 'levels']) {
  vm.runInContext(fs.readFileSync(path.join(JS_DIR, f + '.js'), 'utf8'), sandbox, { filename: f + '.js' });
}
const Q = sandbox.Q;

const COLLECTIBLE = Array.from(Q.CONFIG.COLLECTIBLE);
const LEVELS = Array.from(Q.LEVELS);
const TOTAL_POINTS = Q.TOTAL_POINTS;
const isGate = g => Object.prototype.hasOwnProperty.call(Q.GATES, g);
const level = id => LEVELS.find(l => l.id === Number(id)) || null;

/* 檢查電路格式，回傳乾淨的電路物件；有問題就丟出錯誤訊息 */
function cleanCircuit(L, c) {
  if (!c || typeof c !== 'object') throw new Error('電路格式錯誤');
  if (c.n !== L.n) throw new Error('量子位元數量不符');
  if (!Array.isArray(c.gates) || c.gates.length > 60) throw new Error('邏輯閘數量不合理');
  const spans = [];
  const gates = c.gates.map(g => {
    if (!g || typeof g !== 'object' || !isGate(g.type)) throw new Error('未知的邏輯閘');
    const d = Q.GATES[g.type];
    if (!L.allowed.includes(g.type)) throw new Error('這一關不能使用 ' + d.label + ' 閘');
    if (!Number.isInteger(g.col) || g.col < 0 || g.col >= L.cols) throw new Error('邏輯閘位置錯誤');
    const targets = Array.isArray(g.targets) ? g.targets : null;
    const controls = Array.isArray(g.controls) ? g.controls : [];
    if (!targets || targets.length !== (d.nT || 1) || controls.length !== (d.nC || 0)) throw new Error('邏輯閘接線錯誤');
    const wires = controls.concat(targets);
    if (wires.some(w => !Number.isInteger(w) || w < 0 || w >= L.n) || new Set(wires).size !== wires.length) throw new Error('邏輯閘接線錯誤');
    const lo = Math.min(...wires), hi = Math.max(...wires);
    if (spans.some(s => s.col === g.col && !(s.hi < lo || s.lo > hi))) throw new Error('同一步的邏輯閘重疊了');
    spans.push({ col: g.col, lo, hi });
    const out = { type: g.type, col: g.col, targets: targets.slice(), controls: controls.slice() };
    if (d.param) {
      if (typeof g.param !== 'number' || !Number.isFinite(g.param)) throw new Error('角度錯誤');
      out.param = g.param;
    }
    return out;
  });
  return { n: L.n, cols: L.cols, init: new Array(L.n).fill(0), gates };
}

/* 驗證過關：格式正確、只用到玩家擁有的閘、模擬結果符合目標 */
function verify(L, circuit, ownedGates) {
  let c;
  try { c = cleanCircuit(L, circuit); } catch (e) { return { ok: false, reason: e.message }; }
  const missing = [...new Set(c.gates.map(g => g.type))].filter(t => !ownedGates.has(t));
  if (missing.length) return { ok: false, reason: '還沒收集到 ' + missing.map(t => Q.GATES[t].label + ' 閘').join('、') };
  const r = Q.checkLevel(L, c, Q.simulate(c));
  if (!r.ok) return { ok: false, reason: '模擬結果沒有達成目標' };
  return { ok: true, circuit: c };
}

/* 把電路寫成一行文字，給後台看 */
function describe(c) {
  if (!c || !Array.isArray(c.gates) || !c.gates.length) return '（空）';
  return c.gates.slice().sort((a, b) => a.col - b.col || Math.min(...a.targets) - Math.min(...b.targets)).map(g => {
    const d = Q.GATES[g.type] || { label: g.type };
    const ang = d.param ? '(' + Q.fmtAngle(g.param) + ')' : '';
    if (g.controls && g.controls.length) return `${d.label}${ang}[${g.controls.map(q => 'q' + q).join(',')}→${g.targets.map(q => 'q' + q).join(',')}]@${g.col + 1}`;
    if (d.swap) return `SWAP[q${g.targets[0]}↔q${g.targets[1]}]@${g.col + 1}`;
    return `${d.label}${ang}[q${g.targets[0]}]@${g.col + 1}`;
  }).join(' ');
}

module.exports = { Q, COLLECTIBLE, LEVELS, TOTAL_POINTS, isGate, level, verify, describe };
