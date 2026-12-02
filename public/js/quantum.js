/* ===========================================================
 * 量子電路模擬器（狀態向量 state vector）
 *  - 量子位元 q0 是最上面那條線，也是 ket 標籤最左邊的位元
 *    例如 |01⟩ 代表 q0 = 0、q1 = 1
 *  - 振幅以實部 re / 虛部 im 兩個 Float64Array 儲存
 * =========================================================== */
(function (Q) {
  'use strict';

  function State(n, initBits) {
    this.n = n;
    this.dim = 1 << n;
    this.re = new Float64Array(this.dim);
    this.im = new Float64Array(this.dim);
    var idx = 0;
    if (initBits) {
      for (var k = 0; k < n; k++) if (initBits[k]) idx |= 1 << (n - 1 - k);
    }
    this.re[idx] = 1;
  }

  State.prototype.mask = function (k) { return 1 << (this.n - 1 - k); };

  State.prototype.ctrlMask = function (controls) {
    var m = 0;
    if (controls) for (var i = 0; i < controls.length; i++) m |= this.mask(controls[i]);
    return m;
  };

  /* 套用 2x2 么正矩陣 U 到目標位元 t（可加控制位元） */
  State.prototype.apply1 = function (U, t, controls) {
    var tm = this.mask(t), cm = this.ctrlMask(controls);
    var re = this.re, im = this.im;
    var ar = U[0][0][0], ai = U[0][0][1], br = U[0][1][0], bi = U[0][1][1];
    var cr = U[1][0][0], ci = U[1][0][1], dr = U[1][1][0], di = U[1][1][1];
    for (var i = 0; i < this.dim; i++) {
      if ((i & tm) !== 0 || (i & cm) !== cm) continue;
      var j = i | tm;
      var xr = re[i], xi = im[i], yr = re[j], yi = im[j];
      re[i] = ar * xr - ai * xi + br * yr - bi * yi;
      im[i] = ar * xi + ai * xr + br * yi + bi * yr;
      re[j] = cr * xr - ci * xi + dr * yr - di * yi;
      im[j] = cr * xi + ci * xr + dr * yi + di * yr;
    }
  };

  /* 交換兩個量子位元（可加控制位元 = Fredkin） */
  State.prototype.swap = function (a, b, controls) {
    var am = this.mask(a), bm = this.mask(b), cm = this.ctrlMask(controls);
    var re = this.re, im = this.im, t;
    for (var i = 0; i < this.dim; i++) {
      if ((i & am) === 0 || (i & bm) !== 0 || (i & cm) !== cm) continue;
      var j = (i ^ am) | bm;
      t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  };

  State.prototype.probs = function () {
    var p = new Float64Array(this.dim);
    for (var i = 0; i < this.dim; i++) p[i] = this.re[i] * this.re[i] + this.im[i] * this.im[i];
    return p;
  };

  /* 量子位元 k 測量到 1 的機率 */
  State.prototype.probOne = function (k) {
    var m = this.mask(k), p = 0;
    for (var i = 0; i < this.dim; i++) if (i & m) p += this.re[i] * this.re[i] + this.im[i] * this.im[i];
    return p;
  };

  /* 量子位元 k 的 Bloch 向量（由約化密度矩陣計算；糾纏時長度 < 1） */
  State.prototype.bloch = function (k) {
    var m = this.mask(k), p0 = 0, p1 = 0, rr = 0, ri = 0;
    for (var i = 0; i < this.dim; i++) {
      if (i & m) continue;
      var j = i | m;
      var ar = this.re[i], ai = this.im[i], br = this.re[j], bi = this.im[j];
      p0 += ar * ar + ai * ai;
      p1 += br * br + bi * bi;
      rr += ar * br + ai * bi;   // Re(a · conj(b))
      ri += ai * br - ar * bi;   // Im(a · conj(b))
    }
    return { x: 2 * rr, y: -2 * ri, z: p0 - p1 };
  };

  /* 保真度 |⟨target|ψ⟩|²：完全相同（忽略整體相位）時為 1 */
  State.prototype.fidelity = function (tre, tim) {
    var r = 0, i = 0;
    for (var k = 0; k < this.dim; k++) {
      var a = tre[k] || 0, b = (tim && tim[k]) || 0;
      var x = this.re[k], y = this.im[k];
      r += a * x + b * y;
      i += a * y - b * x;
    }
    return r * r + i * i;
  };

  /* 依機率抽樣測量結果 */
  State.prototype.sample = function (shots) {
    var p = this.probs(), counts = new Array(this.dim).fill(0), last = 0;
    for (var k = 0; k < this.dim; k++) if (p[k] > 1e-12) last = k;
    for (var s = 0; s < shots; s++) {
      var r = Math.random(), pick = last;
      for (var i = 0; i < this.dim; i++) {
        if (r < p[i]) { pick = i; break; }
        r -= p[i];
      }
      counts[pick]++;
    }
    return counts;
  };

  Q.State = State;

  /* ---------- 執行電路 ---------- */
  Q.applyGate = function (st, g) {
    var d = Q.GATES[g.type];
    if (!d) return;
    if (d.swap) st.swap(g.targets[0], g.targets[1], g.controls);
    else st.apply1(Q.gateMatrix(d.base || g.type, g.param), g.targets[0], g.controls);
  };

  /* uptoCol：只執行到第幾步（0 起算）；-1 = 初始狀態；省略 = 全部 */
  Q.simulate = function (c, uptoCol) {
    var st = new State(c.n, c.init);
    var last = uptoCol == null ? c.cols - 1 : uptoCol;
    var gates = c.gates.slice().sort(function (a, b) { return a.col - b.col; });
    for (var i = 0; i < gates.length; i++) {
      if (gates[i].col > last) break;
      Q.applyGate(st, gates[i]);
    }
    return st;
  };

  /* ---------- 顯示用的格式化工具 ---------- */
  function trimNum(v) { return Math.abs(v).toFixed(3).replace(/\.?0+$/, ''); }

  Q.ket = function (i, n) { return '|' + i.toString(2).padStart(n, '0') + '⟩'; };

  Q.fmtAmp = function (re, im) {
    var E = 5e-4;
    var R = Math.abs(re) < E ? 0 : re, I = Math.abs(im) < E ? 0 : im;
    if (!R && !I) return '0';
    var iPart = function (v) { var s = trimNum(v); return (s === '1' ? '' : s) + 'i'; };
    if (!I) return (R < 0 ? '−' : '+') + trimNum(R);
    if (!R) return (I < 0 ? '−' : '+') + iPart(I);
    return (R < 0 ? '−' : '+') + trimNum(R) + (I < 0 ? '−' : '+') + iPart(I);
  };

  Q.fmtAngle = function (t) {
    var r = t / Math.PI, dens = [1, 2, 3, 4, 6, 8, 12, 16];
    for (var j = 0; j < dens.length; j++) {
      var d = dens[j], k = Math.round(r * d);
      if (Math.abs(k / d - r) < 1e-9) {
        if (k === 0) return '0';
        var num = Math.abs(k) === 1 ? 'π' : Math.abs(k) + 'π';
        return (k < 0 ? '−' : '') + num + (d === 1 ? '' : '/' + d);
      }
    }
    return (t * 180 / Math.PI).toFixed(1) + '°';
  };

  /* 相位 → 色相：＋ 藍、− 橘、＋i 洋紅、−i 綠 */
  Q.phaseHue = function (re, im) {
    return ((Math.atan2(im, re) * 180 / Math.PI) + 210 + 720) % 360;
  };
})(window.Q);
