/* ===========================================================
 * 五道關卡 + 判定邏輯 + 自由實驗室範例
 *   target.p   ：只比對測量機率（不管相位）
 *   target.amp ：比對完整量子態（含相對相位，忽略整體相位）
 * =========================================================== */
(function (Q) {
  'use strict';
  var s = Math.SQRT1_2;
  var BELL_PLUS = [[s, 0], [0, 0], [0, 0], [s, 0]];
  var BELL_MINUS = [[s, 0], [0, 0], [0, 0], [-s, 0]];
  var FRAC = function (num) {
    return '<span class="frac"><span class="num">' + num + '</span><span class="den">√2</span></span>';
  };

  Q.LEVELS = [
    {
      id: 1, title: '量子翻轉', points: 5, n: 1, cols: 4,
      allowed: ['X', 'Z'], needs: ['X'],
      goalHTML: '將 <span class="ket">|0⟩</span> 變成 <span class="ket">|1⟩</span>',
      brief: '把 |0⟩ 變成 |1⟩',
      condition: '測量到 1 的機率為 100%',
      target: { p: [0, 1] },
      learn: [
        ['|0⟩', '可以想成傳統電腦的 0。'],
        ['|1⟩', '可以想成傳統電腦的 1。'],
        ['X Gate', '類似 NOT 邏輯閘，將 0 翻轉成 1，或 1 翻轉成 0。']
      ],
      hints: [
        '想想看：傳統電腦要把 0 變成 1，會用哪一種邏輯閘？',
        'X 閘就是量子版的 NOT 閘。',
        '把 X 閘拖到 q0 的線上。'
      ],
      success: 'X 閘把 |0⟩ 翻轉成 |1⟩，就像傳統電腦的 NOT 閘一樣。'
    },
    {
      id: 2, title: '疊加態', points: 5, n: 1, cols: 4,
      allowed: ['X', 'H', 'Z'], needs: ['H'],
      goalHTML: '讓測量結果有 <b>50%</b> 機率為 0、<b>50%</b> 機率為 1',
      brief: '讓 0 和 1 各有 50% 機率',
      condition: '測量到 0 與 1 的機率各為 50%',
      target: { p: [0.5, 0.5] },
      learn: [
        ['H Gate', 'Hadamard 閘，可將 |0⟩ 轉換成疊加態。'],
        ['疊加態', '量子位元在測量前可以同時具有 |0⟩ 和 |1⟩ 的機率振幅。']
      ],
      hints: [
        'X 閘只能讓結果「一定是 0」或「一定是 1」，你需要別的閘。',
        '有一個閘可以讓量子位元「同時」是 0 和 1……',
        '把 H 閘放進電路，再按「測量 100 次」看看結果。'
      ],
      success: '這就是疊加態：測量前它同時是 |0⟩ 和 |1⟩，每次測量會隨機得到 0 或 1。按「測量 100 次」，結果大約一半一半。'
    },
    {
      id: 3, title: '相位挑戰', points: 10, n: 1, cols: 5,
      allowed: ['H', 'Z'], needs: ['H', 'Z'],
      goalHTML: '只能使用 <b>H</b> 和 <b>Z</b>，將 <span class="ket">|0⟩</span> 變成 <span class="ket">|1⟩</span>',
      brief: '只用 H 和 Z 做出 |1⟩',
      condition: '測量到 1 的機率為 100%（這一關不能用 X 閘）',
      target: { p: [0, 1] },
      learn: [
        ['Z Gate', '改變 |1⟩ 分量的相位（將其振幅乘上 −1）。'],
        ['注意', '單獨使用 Z Gate 不會把 |0⟩ 變成 |1⟩。'],
        ['祕訣', '透過 H Gate 配合，可以達到與 X Gate 相同的效果。']
      ],
      hints: [
        '只放 Z 沒有用：|0⟩ 沒有 |1⟩ 的成分可以變號。',
        '先用 H 做出疊加態，再用 Z 改變 |1⟩ 的正負號，最後……再用一次 H？',
        '依序放置 H → Z → H。'
      ],
      success: 'H → Z → H 的效果和 X 閘完全相同：不同的量子閘組合，可以做出相同的操作。拉動「逐步觀察」可以看到每一步的振幅變化。'
    },
    {
      id: 4, title: '量子糾纏', points: 10, n: 2, cols: 5,
      allowed: ['X', 'H', 'Z', 'CNOT'], needs: ['H', 'CNOT'],
      goalHTML: '產生 Bell 態 ' + FRAC('|00⟩ + |11⟩'),
      brief: '做出 Bell 態 (|00⟩ + |11⟩)/√2',
      condition: '50% 測到 00、50% 測到 11，不會出現 01 或 10，而且相位要正確',
      target: { amp: BELL_PLUS },
      alt: { amp: BELL_MINUS, msg: '你做出的是 (|00⟩ − |11⟩)/√2：機率一樣，但 |11⟩ 前面是「−」號，這一關要的是「＋」號。' },
      learn: [
        ['Bell 態', '有 50% 機率測量到 00、50% 機率測量到 11，不會測量到 01 或 10。兩個量子位元的結果具有關聯性，這是典型的量子糾纏態。'],
        ['CNOT Gate', '控制端（●）為 1 時翻轉目標端（⊕）。點一下放好的 CNOT 可以對調控制端與目標端。']
      ],
      hints: [
        '先讓第一個量子位元 q0 進入疊加態。',
        '接著用 CNOT：q0 當控制端（●），q1 當目標端（⊕）。',
        '答案：第 1 步在 q0 放 H，第 2 步放 CNOT（● 在 q0、⊕ 在 q1）。'
      ],
      success: '兩個量子位元糾纏在一起了：不管測量幾次，q0 和 q1 的結果都一樣。看一下 Bloch 球，糾纏時單一位元的箭頭會縮到球心。'
    },
    {
      id: 5, title: '最終挑戰', points: 20, n: 2, cols: 5,
      allowed: ['X', 'H', 'Z', 'CNOT'], needs: ['H', 'CNOT', 'Z'],
      goalHTML: '產生另一種 Bell 態 ' + FRAC('|00⟩ − |11⟩'),
      brief: '做出 (|00⟩ − |11⟩)/√2',
      condition: '機率分布跟第四關一樣，但中間必須是「−」號（網站會檢查相對相位）',
      target: { amp: BELL_MINUS },
      alt: { amp: BELL_PLUS, msg: '你做出的是 (|00⟩ + |11⟩)/√2，也就是第四關的答案。機率對了，但 |11⟩ 的振幅要變成負的。' },
      learn: [
        ['相對相位', '與第四關很接近，但中間的 + 變成了 −，這代表兩個量子狀態的相對相位不同。'],
        ['特別注意', '如果只在一般計算基底測量，第四關與第五關會看到一樣的機率分布，所以要看「振幅」的正負號：實心長條是正、斜線長條是負。']
      ],
      hints: [
        '先做出第四關的 Bell 態。',
        '哪一個閘可以把 |1⟩ 的振幅乘上 −1？',
        '在 q0 再放一個 Z 閘（放在 H 之後的任何一步都可以）。'
      ],
      success: '疊加、相位、糾纏，量子計算的三個核心都用上了。兩種 Bell 態的測量機率一模一樣，差別只在測不出來的相對相位。'
    }
  ];

  Q.TOTAL_POINTS = Q.LEVELS.reduce(function (a, l) { return a + l.points; }, 0);

  function ampRe(a) { return a.map(function (x) { return x[0]; }); }
  function ampIm(a) { return a.map(function (x) { return x[1]; }); }

  Q.targetProbs = function (L) {
    return L.target.p || L.target.amp.map(function (a) { return a[0] * a[0] + a[1] * a[1]; });
  };

  /* 判定：回傳 { ok, probOk, sim(相似度 0~1), phaseIssue, altMsg, illegal } */
  Q.checkLevel = function (L, c, st) {
    var p = st.probs(), tp = Q.targetProbs(L), tv = 0;
    for (var i = 0; i < p.length; i++) tv += Math.abs(p[i] - (tp[i] || 0));
    tv /= 2;
    var probOk = tv < 0.005, ok = probOk, sim = 1 - tv, phaseIssue = false, altMsg = null;
    if (L.target.amp) {
      var f = st.fidelity(ampRe(L.target.amp), ampIm(L.target.amp));
      ok = f > 0.999;
      sim = f;
      if (probOk && !ok) {
        phaseIssue = true;
        if (L.alt && st.fidelity(ampRe(L.alt.amp), ampIm(L.alt.amp)) > 0.99) altMsg = L.alt.msg;
      }
    }
    var illegal = c.gates.filter(function (g) { return L.allowed.indexOf(g.type) < 0; });
    if (illegal.length) ok = false;
    return { ok: ok, probOk: probOk, sim: Math.max(0, Math.min(1, sim)), phaseIssue: phaseIssue, altMsg: altMsg, illegal: illegal };
  };

  /* ---------- 自由實驗室範例（after = 完成第幾關後才顯示，避免洩漏答案） ---------- */
  var P = Math.PI;
  Q.PRESETS = [
    {
      id: 'adder', name: '量子半加器（1 + 1）', n: 3, cols: 5, init: [1, 1, 0],
      desc: 'q0、q1 是兩個輸入（點左邊的 |0⟩/|1⟩ 可以切換），執行後 q1 = 和（sum）、q2 = 進位（carry）。1 + 1 = 10₂，所以結果是 |101⟩。',
      gates: [['CCX', 0, [2], [0, 1]], ['CNOT', 1, [1], [0]]]
    },
    {
      id: 'uniform', name: '三個位元的均勻疊加', n: 3, cols: 4, after: 2,
      desc: '每個量子位元各放一個 H，8 種結果機率都一樣是 12.5%。',
      gates: [['H', 0, [0]], ['H', 0, [1]], ['H', 0, [2]]]
    },
    {
      id: 'hzh', name: '干涉：H → Z → H = X', n: 1, cols: 4, after: 3,
      desc: '第三關的原理：相位的改變在第二個 H 之後變成了位元翻轉。',
      gates: [['H', 0, [0]], ['Z', 1, [0]], ['H', 2, [0]]]
    },
    {
      id: 'bell', name: 'Bell 態（量子糾纏）', n: 2, cols: 4, after: 4,
      desc: 'H + CNOT 讓兩個量子位元糾纏：結果只會是 00 或 11。',
      gates: [['H', 0, [0]], ['CNOT', 1, [1], [0]]]
    },
    {
      id: 'ghz', name: 'GHZ 態（三位元糾纏）', n: 3, cols: 5, after: 4,
      desc: '三個量子位元一起糾纏：結果只會是 000 或 111。',
      gates: [['H', 0, [0]], ['CNOT', 1, [1], [0]], ['CNOT', 2, [2], [1]]]
    },
    {
      id: 'padder', name: '量子平行：一次算完所有加法', n: 3, cols: 5, after: 4,
      desc: '先用 H 讓兩個輸入同時是 0 和 1，再跑半加器：0+0、0+1、1+0、1+1 四種結果同時出現在疊加態中！',
      gates: [['H', 0, [0]], ['H', 0, [1]], ['CCX', 1, [2], [0, 1]], ['CNOT', 2, [1], [0]]]
    },
    {
      id: 'deutsch', name: 'Deutsch 演算法', n: 2, cols: 6, after: 5,
      desc: '中間的 CNOT 是一個「平衡函數」黑盒子。只執行一次，q0 就 100% 測到 1，代表函數是平衡的（傳統電腦要問兩次）。',
      gates: [['X', 0, [1]], ['H', 1, [0]], ['H', 1, [1]], ['CNOT', 2, [1], [0]], ['H', 3, [0]]]
    },
    {
      id: 'teleport', name: '量子傳態（Teleportation）', n: 3, cols: 8, after: 5,
      desc: '用 Ry 把 q0 準備成一個特別的狀態，經過糾纏與操作後，這個狀態會「傳送」到 q2。比較第 1 步後 q0 和最後 q2 的 Bloch 球！',
      gates: [['RY', 0, [0], [], 2 * P / 3], ['H', 0, [1]], ['CNOT', 1, [2], [1]], ['CNOT', 2, [1], [0]], ['H', 3, [0]], ['CNOT', 4, [2], [1]], ['CZ', 5, [2], [0]]]
    }
  ];

  Q.presetCircuit = function (pr) {
    return {
      n: pr.n, cols: pr.cols,
      init: pr.init ? pr.init.slice() : new Array(pr.n).fill(0),
      gates: pr.gates.map(function (g, i) {
        var o = { id: 'p' + i + Date.now().toString(36), type: g[0], col: g[1], targets: g[2].slice(), controls: (g[3] || []).slice() };
        if (Q.GATES[g[0]].param) o.param = g[4] != null ? g[4] : Q.GATES[g[0]].defParam;
        return o;
      })
    };
  };
})(window.Q);
