/* ===========================================================
 * 邏輯閘定義：矩陣、名稱、說明、圖示
 *   cat：flip 翻轉類 / super 疊加 / phase 相位 / rot 旋轉 / multi 多位元
 *   nC：控制端數量；nT：目標端數量；base：實際套用的單位元矩陣
 * =========================================================== */
(function (Q) {
  'use strict';
  var S2 = Math.SQRT1_2;
  function c(re, im) { return [re, im || 0]; }
  function ex(t) { return [Math.cos(t), Math.sin(t)]; }

  var MATS = {
    I: [[c(1), c(0)], [c(0), c(1)]],
    X: [[c(0), c(1)], [c(1), c(0)]],
    Y: [[c(0), c(0, -1)], [c(0, 1), c(0)]],
    Z: [[c(1), c(0)], [c(0), c(-1)]],
    H: [[c(S2), c(S2)], [c(S2), c(-S2)]],
    S: [[c(1), c(0)], [c(0), c(0, 1)]],
    T: [[c(1), c(0)], [c(0), ex(Math.PI / 4)]]
  };

  Q.gateMatrix = function (name, theta) {
    var t = theta == null ? Math.PI / 2 : theta, h = t / 2, co = Math.cos(h), si = Math.sin(h);
    switch (name) {
      case 'RX': return [[c(co), c(0, -si)], [c(0, -si), c(co)]];
      case 'RY': return [[c(co), c(-si)], [c(si), c(co)]];
      case 'RZ': return [[ex(-h), c(0)], [c(0), ex(h)]];
    }
    return MATS[name] || MATS.I;
  };

  Q.GATES = {
    X: {
      label: 'X', name: 'X 閘（NOT）', cat: 'flip', nC: 0, nT: 1, short: '翻轉',
      desc: '把 |0⟩ 變成 |1⟩、|1⟩ 變成 |0⟩，跟傳統電腦的 NOT 閘一樣。'
    },
    H: {
      label: 'H', name: 'H 閘（Hadamard）', cat: 'super', nC: 0, nT: 1, short: '疊加',
      desc: '把 |0⟩ 變成 |0⟩ 與 |1⟩ 各一半的疊加態，測量時 0 和 1 各有 50% 機率。連續用兩次會變回原狀。'
    },
    Z: {
      label: 'Z', name: 'Z 閘（相位翻轉）', cat: 'phase', nC: 0, nT: 1, short: '相位',
      desc: '|0⟩ 不變，把 |1⟩ 的振幅乘上 −1。單獨對 |0⟩ 使用，看不出任何變化。'
    },
    CNOT: {
      label: 'CNOT', name: 'CNOT 閘（受控 NOT）', cat: 'multi', nC: 1, nT: 1, base: 'X', short: '受控翻轉',
      desc: '作用在兩個量子位元：控制端（●）是 1 的時候，才翻轉目標端（⊕）。製造糾纏要靠它。'
    },
    Y: {
      label: 'Y', name: 'Y 閘', cat: 'flip', nC: 0, nT: 1, short: '翻轉＋相位',
      desc: '同時翻轉位元和相位：|0⟩ → i|1⟩、|1⟩ → −i|0⟩。'
    },
    S: {
      label: 'S', name: 'S 閘（90° 相位）', cat: 'phase', nC: 0, nT: 1, short: '轉 90°',
      desc: '把 |1⟩ 的相位轉 90°（乘上 i）。兩個 S 閘等於一個 Z 閘。'
    },
    T: {
      label: 'T', name: 'T 閘（45° 相位）', cat: 'phase', nC: 0, nT: 1, short: '轉 45°',
      desc: '把 |1⟩ 的相位轉 45°。兩個 T 閘等於一個 S 閘。'
    },
    RX: {
      label: 'Rx', name: 'Rx 旋轉閘', cat: 'rot', nC: 0, nT: 1, param: true, defParam: Math.PI / 2, short: '繞 X 軸',
      desc: '在 Bloch 球上繞 X 軸旋轉 θ 角。點一下放好的閘可以調整角度。'
    },
    RY: {
      label: 'Ry', name: 'Ry 旋轉閘', cat: 'rot', nC: 0, nT: 1, param: true, defParam: Math.PI / 2, short: '繞 Y 軸',
      desc: '在 Bloch 球上繞 Y 軸旋轉 θ 角，可以調出任意比例的 0 / 1 機率。點一下放好的閘可以調整角度。'
    },
    RZ: {
      label: 'Rz', name: 'Rz 旋轉閘', cat: 'rot', nC: 0, nT: 1, param: true, defParam: Math.PI / 2, short: '繞 Z 軸',
      desc: '在 Bloch 球上繞 Z 軸旋轉 θ 角，只改變相位。點一下放好的閘可以調整角度。'
    },
    CZ: {
      label: 'CZ', name: 'CZ 閘（受控 Z）', cat: 'multi', nC: 1, nT: 1, base: 'Z', short: '受控相位',
      desc: '兩個量子位元都是 1 的時候，把振幅乘上 −1。對調控制端和目標端，結果完全一樣。'
    },
    SWAP: {
      label: 'SWAP', name: 'SWAP 閘（交換）', cat: 'multi', nC: 0, nT: 2, swap: true, short: '交換',
      desc: '交換兩個量子位元的狀態。'
    },
    CCX: {
      label: 'CCX', name: 'Toffoli 閘（CCX）', cat: 'multi', nC: 2, nT: 1, base: 'X', short: '雙控制翻轉',
      desc: '兩個控制端都是 1 才翻轉目標端，等於量子版的 AND 閘，可以用來做加法器。'
    }
  };

  /* 放這個閘最少需要幾個量子位元 */
  Q.gateWidth = function (type) {
    var d = Q.GATES[type];
    return (d.nC || 0) + (d.nT || 1);
  };

  /* ---------- 顏色：QRACON 全站零色相，只用墨與白 ----------
   * 翻轉類（X、Y）用反白的黑底白字，就像 NOT 把 0 和 1 反過來；其他閘一律白底黑字 */
  var INK = '#000';
  Q.INK = INK;
  Q.gateFill = function (type) { return Q.GATES[type].cat === 'flip' ? INK : '#fff'; };
  Q.gateInk = function (type) { return Q.GATES[type].cat === 'flip' ? '#fff' : INK; };

  var FONT = "'Barlow Condensed','Arial Narrow',sans-serif";

  /* 閘的標籤：Rx → R 加下標 x */
  Q.gateLabelSVG = function (d) {
    if (d.param) return 'R<tspan font-size="70%" dy="0.18em">' + d.label.slice(1) + '</tspan>';
    return d.label;
  };
  Q.gateLabelHTML = function (d) {
    if (d.param) return 'R<sub>' + d.label.slice(1) + '</sub>';
    return d.label;
  };

  /* ---------- 圖示（SVG 字串）：教科書式的電路符號 ---------- */
  Q.gateIcon = function (type, size) {
    var d = Q.GATES[type], s = size || 44;
    if (!d) return '';
    var sw = Math.max(1.5, s * 0.05), pad = sw / 2 + s * 0.03, cx = s / 2;
    var f = function (v) { return Math.round(v * 100) / 100; };
    var h = '<svg class="gicon" viewBox="0 0 ' + s + ' ' + s + '" width="' + s + '" height="' + s + '" aria-hidden="true">' +
      '<rect x="' + f(pad) + '" y="' + f(pad) + '" width="' + f(s - 2 * pad) + '" height="' + f(s - 2 * pad) + '" rx="' + f(s * 0.07) +
      '" fill="' + Q.gateFill(type) + '" stroke="' + INK + '" stroke-width="' + f(sw) + '"/>';
    if (!d.nC && !d.swap) {
      var fs = d.param ? s * 0.5 : s * 0.62;
      return h + '<text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" font-family="' + FONT + '" font-weight="800" font-size="' + f(fs) +
        '" fill="' + Q.gateInk(type) + '">' + Q.gateLabelSVG(d) + '</text></svg>';
    }
    var line = function (y1, y2) { return '<line x1="' + cx + '" y1="' + f(y1) + '" x2="' + cx + '" y2="' + f(y2) + '" stroke="' + INK + '" stroke-width="' + f(sw) + '"/>'; };
    var dot = function (y) { return '<circle cx="' + cx + '" cy="' + f(y) + '" r="' + f(s * 0.085) + '" fill="' + INK + '"/>'; };
    var oplus = function (y) {
      var r = s * 0.15;
      return '<circle cx="' + cx + '" cy="' + f(y) + '" r="' + f(r) + '" fill="#fff" stroke="' + INK + '" stroke-width="' + f(sw) + '"/>' +
        '<path d="M' + f(cx - r) + ' ' + f(y) + 'H' + f(cx + r) + 'M' + cx + ' ' + f(y - r) + 'V' + f(y + r) + '" stroke="' + INK + '" stroke-width="' + f(sw) + '"/>';
    };
    var cross = function (y) {
      var r = s * 0.1;
      return '<path d="M' + f(cx - r) + ' ' + f(y - r) + 'L' + f(cx + r) + ' ' + f(y + r) + 'M' + f(cx + r) + ' ' + f(y - r) + 'L' + f(cx - r) + ' ' + f(y + r) +
        '" stroke="' + INK + '" stroke-width="' + f(sw * 1.2) + '" stroke-linecap="round"/>';
    };
    if (type === 'CNOT') h += line(s * 0.26, s * 0.68) + dot(s * 0.26) + oplus(s * 0.68);
    else if (type === 'CCX') h += line(s * 0.2, s * 0.73) + dot(s * 0.2) + dot(s * 0.43) + oplus(s * 0.73);
    else if (type === 'SWAP') h += line(s * 0.27, s * 0.73) + cross(s * 0.27) + cross(s * 0.73);
    else if (type === 'CZ') {
      var b = s * 0.32;
      h += line(s * 0.26, s * 0.6) + dot(s * 0.26) +
        '<rect x="' + f(cx - b / 2) + '" y="' + f(s * 0.68 - b / 2) + '" width="' + f(b) + '" height="' + f(b) + '" rx="' + f(b * 0.1) + '" fill="#fff" stroke="' + INK + '" stroke-width="' + f(sw) + '"/>' +
        '<text x="' + cx + '" y="' + f(s * 0.7) + '" dominant-baseline="middle" text-anchor="middle" font-family="' + FONT + '" font-weight="800" font-size="' + f(b * 0.8) + '" fill="' + INK + '">Z</text>';
    }
    return h + '</svg>';
  };
})(window.Q);
