/* ===========================================================
 * 即時模擬結果的視覺化：
 *   機率長條 + 振幅（顏色 = 相位）、Bloch 球、測量抽樣
 * =========================================================== */
(function (Q) {
  'use strict';

  /* 相位用圖樣表示（QRACON 全站零色相）：實心＝正、斜線＝負、灰＝其他相位 */
  function phaseKind(re, im) {
    if (Math.abs(im) < 1e-9 && re > 0) return 'ph-pos';
    if (Math.abs(im) < 1e-9 && re < 0) return 'ph-neg';
    return 'ph-cpx';
  }

  function dial(re, im) {
    var m = Math.sqrt(re * re + im * im), a = Math.atan2(im, re);
    if (m < 1e-6) return '<svg class="dial" viewBox="-12 -12 24 24"><circle r="10"/></svg>';
    var x = (10 * Math.min(1, m) * Math.cos(a)).toFixed(2), y = (-10 * Math.min(1, m) * Math.sin(a)).toFixed(2);
    return '<svg class="dial" viewBox="-12 -12 24 24"><circle r="10"/><line x1="0" y1="0" x2="' + x + '" y2="' + y + '"/><circle class="tip" cx="' + x + '" cy="' + y + '" r="2.4"/></svg>';
  }

  /* 狀態表：opts { counts, total, probOnly, compact, hideZero } */
  function stateTable(st, opts) {
    opts = opts || {};
    var p = st.probs(), n = st.n, rows = '', hidden = 0;
    for (var i = 0; i < st.dim; i++) {
      var re = st.re[i], im = st.im[i], pr = p[i], zero = pr < 1e-9;
      var cnt = opts.counts ? opts.counts[i] : 0;
      if (opts.hideZero && zero && !cnt) { hidden++; continue; }
      var kind = opts.probOnly ? 'ph-prob' : phaseKind(re, im);
      rows += '<div class="srow' + (zero ? ' zero' : '') + '">' +
        '<span class="ket">' + Q.ket(i, n) + '</span>' +
        '<div class="bar"><i class="' + kind + '" style="width:' + (pr * 100).toFixed(2) + '%"></i>' +
        (opts.counts && opts.total ? '<u style="width:' + (cnt / opts.total * 100).toFixed(2) + '%"></u>' : '') + '</div>' +
        '<span class="pct">' + (pr * 100).toFixed(1) + '%</span>' +
        (opts.probOnly ? '' : '<span class="amp">' + Q.fmtAmp(re, im) + '</span>' + dial(re, im)) +
        (opts.counts ? '<span class="cnt">' + (cnt ? '×' + cnt : '') + '</span>' : '') +
        '</div>';
    }
    var head = '<div class="shead"><span>狀態</span><span>測量機率</span><span></span>' + (opts.probOnly ? '' : '<span>振幅</span><span>相位</span>') + (opts.counts ? '<span>實測</span>' : '') + '</div>';
    var cls = 'stable' + (opts.probOnly ? ' prob-only' : '') + (opts.counts ? ' with-counts' : '');
    return '<div class="' + cls + '">' + (opts.compact ? '' : head) + rows + '</div>' +
      (hidden ? '<div class="muted small">（已隱藏 ' + hidden + ' 個機率為 0 的狀態）</div>' : '');
  }

  /* ---------- Bloch 球（正投影，z 朝上） ---------- */
  var PHI = 20 * Math.PI / 180, EL = 18 * Math.PI / 180;
  function proj(x, y, z) {
    var sx = -x * Math.sin(PHI) + y * Math.cos(PHI);
    var sy = -x * Math.sin(EL) * Math.cos(PHI) - y * Math.sin(EL) * Math.sin(PHI) + z * Math.cos(EL);
    var depth = x * Math.cos(EL) * Math.cos(PHI) + y * Math.cos(EL) * Math.sin(PHI) + z * Math.sin(EL);
    return [sx, -sy, depth];
  }

  function blochSVG(v, size) {
    var s = size || 132, R = s * 0.36, c = s / 2;
    var P = function (x, y, z) { var p = proj(x, y, z); return [c + p[0] * R, c + p[1] * R, p[2]]; };
    var f = function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); };
    var front = '', back = '';
    for (var k = 0; k < 48; k++) {
      var a1 = k / 48 * 2 * Math.PI, a2 = (k + 1) / 48 * 2 * Math.PI;
      var p1 = P(Math.cos(a1), Math.sin(a1), 0), p2 = P(Math.cos(a2), Math.sin(a2), 0);
      var seg = 'M' + f(p1) + 'L' + f(p2);
      if (p1[2] + p2[2] >= 0) front += seg; else back += seg;
    }
    var len = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
    var tip = P(v.x, v.y, v.z), o = [c, c];
    var axis = function (x, y, z) { var p = P(x, y, z), q = P(-x, -y, -z); return '<line class="axis" x1="' + q[0].toFixed(1) + '" y1="' + q[1].toFixed(1) + '" x2="' + p[0].toFixed(1) + '" y2="' + p[1].toFixed(1) + '"/>'; };
    var lab = function (x, y, z, t, cls) { var p = P(x, y, z); return '<text class="' + (cls || 'lbl') + '" x="' + p[0].toFixed(1) + '" y="' + p[1].toFixed(1) + '">' + t + '</text>'; };
    var arrow = len < 0.04 ? '<circle class="vec-dot" cx="' + c + '" cy="' + c + '" r="3.5"/>' :
      '<line class="vec" x1="' + o[0] + '" y1="' + o[1] + '" x2="' + tip[0].toFixed(1) + '" y2="' + tip[1].toFixed(1) + '"/>' +
      '<circle class="vec-dot" cx="' + tip[0].toFixed(1) + '" cy="' + tip[1].toFixed(1) + '" r="4.5"/>';
    return '<svg class="bloch" viewBox="0 0 ' + s + ' ' + s + '" width="' + s + '" height="' + s + '">' +
      '<circle class="sphere" cx="' + c + '" cy="' + c + '" r="' + R + '"/>' +
      '<path class="eq back" d="' + back + '"/>' + axis(1.12, 0, 0) + axis(0, 1.12, 0) + axis(0, 0, 1.12) +
      '<path class="eq" d="' + front + '"/>' + arrow +
      lab(0, 0, 1.3, '|0⟩') + lab(0, 0, -1.36, '|1⟩') + lab(1.45, 0, 0, '|+⟩', 'lbl dim') + lab(0, 1.32, 0, '|+i⟩', 'lbl dim') +
      '</svg>';
  }

  /* ---------- 結果面板（關卡與實驗室共用） ---------- */
  Q.createResults = function (el, opts) {
    opts = opts || {};
    var st = null, counts = null, total = 0, last = null;
    el.innerHTML =
      '<div class="panel__head"><div><p class="kicker">Simulation</p><h2>模擬結果</h2></div><span class="small" data-ref="stepLbl"></span></div>' +
      '<div data-ref="table"></div>' +
      '<div class="legend"><span><i class="ph-pos"></i>振幅為正（＋）</span><span><i class="ph-neg"></i>振幅為負（−）</span><span><i class="ph-cpx"></i>其他相位，看右邊指針</span></div>' +
      '<h3>測量</h3>' +
      '<div class="measure"><button type="button" class="btn btn--sm btn--line" data-m="1">測量 1 次</button><button type="button" class="btn btn--sm btn--line" data-m="100">測量 100 次</button><button type="button" class="btn btn--text" data-m="0">清除結果</button></div>' +
      '<div class="measure-out" data-ref="mout"></div>' +
      '<h3>Bloch 球</h3>' +
      '<div class="bloch-row" data-ref="bloch"></div>' +
      '<p class="note-sm">箭頭朝上是 |0⟩，朝下是 |1⟩，停在赤道上是疊加態。箭頭變短，代表這個位元和別的位元糾纏在一起。</p>';
    var ref = function (k) { return el.querySelector('[data-ref="' + k + '"]'); };

    el.addEventListener('click', function (e) {
      var b = e.target.closest('[data-m]');
      if (!b || !st) return;
      var m = +b.dataset.m;
      if (!m) { counts = null; total = 0; last = null; draw(); return; }
      var r = st.sample(m);
      if (!counts) counts = new Array(st.dim).fill(0);
      for (var i = 0; i < r.length; i++) { counts[i] += r[i]; if (m === 1 && r[i]) last = i; }
      if (m !== 1) last = null;
      total += m;
      draw(true);
    });

    function draw(fromMeasure) {
      if (!st) return;
      var big = st.n >= 4;
      ref('table').innerHTML = stateTable(st, { counts: counts, total: total, hideZero: st.n >= 3 });
      var mo = ref('mout');
      if (!total) mo.innerHTML = '每按一次，就是把電路重新跑一遍再測量。';
      else mo.innerHTML = (last != null ? '<div class="shot' + (fromMeasure ? ' pop' : '') + '"><span>這次測到</span><span class="ket">' + Q.ket(last, st.n) + '</span></div>' : '') +
        '累計測量 ' + total + ' 次。長條底下的黑線是實際測到的比例。';
      if (!fromMeasure) {
        var h = '';
        for (var q = 0; q < st.n; q++) {
          var v = st.bloch(q), len = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
          h += '<figure class="bfig">' + blochSVG(v, big ? 104 : 132) + '<figcaption>q' + q +
            (len < 0.98 ? ' <span class="tag-ent">糾纏中</span>' : '') + '</figcaption></figure>';
        }
        ref('bloch').innerHTML = h;
      }
    }

    return {
      set: function (state, stepLabel) {
        st = state; counts = null; total = 0; last = null;
        ref('stepLbl').textContent = stepLabel || '';
        draw();
      }
    };
  };

  /* 目標狀態的小圖（關卡說明用） */
  Q.targetView = function (L) {
    var st = new Q.State(L.n);
    st.re[0] = 0;
    if (L.target.amp) L.target.amp.forEach(function (a, i) { st.re[i] = a[0]; st.im[i] = a[1]; });
    else L.target.p.forEach(function (p, i) { st.re[i] = Math.sqrt(p); });
    return '<div class="target-title">' + (L.target.amp ? '機率和振幅（相位）都要一樣：' : '只看測量機率（相位不限）：') + '</div>' +
      stateTable(st, { probOnly: !L.target.amp });
  };

  Q.Viz = { stateTable: stateTable, blochSVG: blochSVG };
})(window.Q);
