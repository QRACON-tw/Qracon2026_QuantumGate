/* ===========================================================
 * 畫面：首頁、關卡、自由實驗室（QRACON 2026 風格）
 * =========================================================== */
(function (Q) {
  'use strict';
  const S = Q.Store, UI = Q.UI, CFG = Q.CONFIG, esc = UI.esc, icon = UI.icon;
  const Screens = Q.Screens = {};
  const range = n => Array.from({ length: n }, (_, i) => i);
  const uniq = a => [...new Set(a)];
  const pad2 = n => String(n).padStart(2, '0');
  const go = (name, size) => icon(name, size).replace('class="ic"', 'class="ic ic-go"');

  /* 需要的邏輯閘：小圖示，沒拿到的變淡 */
  const needIcon = g => {
    const d = Q.GATES[g], has = S.has(g);
    return `<span class="need${has ? '' : ' missing'}" title="${d.name}${has ? '' : '（未取得）'}">${Q.gateIcon(g, 24)}</span>`;
  };
  const gateNames = list => list.map(g => Q.GATES[g].label + ' 閘').join('、');

  /* 選取邏輯閘時，說明列顯示它的用途 */
  function armInfo(view, t) {
    const el = view.querySelector('#armedInfo');
    if (!el.dataset.def) el.dataset.def = el.innerHTML;
    if (!t) { el.innerHTML = el.dataset.def; el.classList.remove('on'); return; }
    const d = Q.GATES[t];
    el.classList.add('on');
    el.innerHTML = `${Q.gateIcon(t, 28)}<span><b>${d.name}</b>：${d.desc}<br>點電路上的格子放置；再點一次托盤裡的 ${d.label} 取消選取。</span>`;
  }

  /* 逐步觀察：0 = 初始狀態，最大值 = 全部執行 */
  function stepper(view, ed, onChange) {
    const el = view.querySelector('#step'), lbl = view.querySelector('#stepLbl');
    let atEnd = true;
    const text = v => v <= 0 ? '初始狀態' : (v >= ed.circuit.cols ? '全部執行' : `執行到第 ${v} 步`);
    el.addEventListener('input', () => {
      const v = +el.value;
      atEnd = v >= ed.circuit.cols;
      ed.setStep(atEnd ? null : v - 1);
      lbl.textContent = text(v);
      onChange(ed.circuit);
    });
    return {
      sync(c) {
        el.max = c.cols;
        if (atEnd) el.value = c.cols;
        lbl.textContent = text(+el.value);
      },
      upto(c) { const v = +el.value; return v >= c.cols ? null : v - 1; },
      label(c) { const v = +el.value; return v >= c.cols ? '' : text(v); }
    };
  }

  const benchHTML = (extraTop, info) => `
    <section class="panel bench">
      <div class="panel__head"><div><p class="kicker">Circuit</p><h2>量子電路</h2></div><span class="small muted">拖曳或點選放置</span></div>
      ${extraTop || ''}
      <div class="tray" id="palette"></div>
      <div class="info-line" id="armedInfo"><span>${info}</span></div>
      <div id="circuit"></div>
      <p class="circuit-cap">電路由左往右執行，右側是測到 1 的機率</p>
      <div class="toolbar">
        <button type="button" class="btn btn--sm btn--line" data-act="undo">${icon('undo', 16)}復原</button>
        <button type="button" class="btn btn--sm btn--line" data-act="clear">清除電路</button>
        <span class="grow"></span>
        <span class="extra-tools"></span>
      </div>
      <div class="stepper"><span>逐步觀察</span><input type="range" id="step" min="0" max="4" value="4" aria-label="逐步觀察"><b id="stepLbl">全部執行</b></div>
      <div class="feedback" id="feedback"></div>
    </section>`;

  const pageHead = (crumb, no, title, lede, extra) => `
    <header class="page-head">
      <div class="page-head__top">
        <nav class="breadcrumbs" aria-label="麵包屑"><ol><li><a href="#home">首頁</a></li><li><span aria-current="page">${crumb}</span></li></ol></nav>
        ${extra || ''}
      </div>
      <div class="page-head__heading">
        <span class="page-head__no sign">${no}</span>
        <h1 class="page-head__title">${title}</h1>
        <span id="lvStamp"></span>
      </div>
      <p class="page-head__lede">${lede}</p>
    </header>`;

  /* ---------------- 首頁 ---------------- */
  Screens.home = function (view, app) {
    const col = CFG.COLLECTIBLE, got = S.collected().length, score = S.score();
    const doneN = Q.LEVELS.filter(l => S.isDone(l.id)).length;
    const stops = Q.LEVELS.map(L => `<li class="route__stop${S.isDone(L.id) ? ' is-done' : ''}"><a href="#level/${L.id}">
        <span class="route__dot" aria-hidden="true"></span><span class="route__no">${pad2(L.id)}</span><span class="route__label">${L.title}</span></a></li>`).join('');
    const rows = Q.LEVELS.map(L => `<a class="station" href="#level/${L.id}">
        <span class="station__no sign">${pad2(L.id)}</span>
        <span class="station__main"><b>${L.title}</b><small>${L.brief}<span class="pts-inline">・${L.points} QXP</span></small></span>
        <span class="station__needs needs">${L.needs.map(needIcon).join('')}</span>
        <span class="station__pts"><span class="sign">${L.points}</span> QXP</span>
        <span class="station__state">${S.isDone(L.id) ? UI.stamp('已過關', { size: 'sm', rot: UI.stampRot(L.id) }) : '<span class="todo">未過關</span>'}</span>
      </a>`).join('');
    const tiles = col.map(g => {
      const d = Q.GATES[g], has = S.has(g);
      return `<button type="button" class="sticker${has ? '' : ' locked'}" data-gate="${g}" title="${d.name}">${Q.gateIcon(g, 44)}<span>${has ? d.short : '未收集'}</span></button>`;
    }).join('');

    view.innerHTML = `
      <section class="hero">
        <canvas class="hero__field" aria-hidden="true"></canvas>
        <div class="wrap hero__grid">
          <div class="hero__title">
            <p class="kicker">QRACON 2026 / Field Game</p>
            <h1>
              <img class="hero__wordmark" src="assets/brand/qracon-wordmark.webp" width="1200" height="319" alt="QRACON 2026">
              <span class="hero__name">${esc(CFG.TITLE)}</span>
            </h1>
            <p class="hero__en">Quantum Gate Adventure</p>
          </div>
          <div class="ticket-drop"><div class="ticket ticket--slits"><div class="ticket__frame">
            <div class="ticket__row"><span>學生量子電腦年會・大地遊戲</span><span class="sign">ORIENTEERING</span></div>
            <p class="ticket__lead">${S.data.unlockAll ? '全部邏輯閘已開放' : '在會場收集邏輯閘卡片'}</p>
            <p class="ticket__big">組出你的量子電路</p>
            <dl class="ticket__cells">
              <div><dt>本島 QXP</dt><dd><span class="sign">${score}</span> / ${CFG.QXP_MAX}</dd></div>
              <div><dt>過關</dt><dd><span class="sign">${doneN}</span> / ${Q.LEVELS.length} 關</dd></div>
              <div><dt>收集</dt><dd><span class="sign">${got}</span> / ${col.length} 種</dd></div>
            </dl>
            <div class="ticket__actions">
              ${S.data.unlockAll ? `<a class="btn btn--ink" href="#level/${(Q.LEVELS.find(l => !S.isDone(l.id)) || Q.LEVELS[0]).id}"><span>開始挑戰</span>${go('arrow-right', 18)}</a>` : `<button type="button" class="btn btn--ink" data-act="scan"><span>掃描卡片</span>${icon('scan', 18)}</button>`}
              <button type="button" class="btn btn--line" data-act="help"><span>玩法說明</span>${go('arrow-right', 18)}</button>
            </div>
          </div></div></div>
        </div>
      </section>

      <section class="wrap section">
        <div class="section__head"><div><p class="kicker">QRACON 2026 / Route</p><h2 class="section__title">關卡路線</h2></div>
          <span class="section__count"><span class="sign">${score}</span> / ${CFG.QXP_MAX} QXP</span></div>
        <ol class="route" role="list">${stops}</ol>
        <div class="stations">
          <div class="stations__head"><span>關卡</span><span>名稱與任務</span><span>需要的閘</span><span>QXP</span><span>狀態</span></div>
          ${rows}
        </div>
      </section>

      <section class="ink-band">
        <div class="wrap section">
          <div class="section__head"><div><p class="kicker">QRACON 2026 / Collection</p><h2 class="section__title">邏輯閘收集冊</h2></div>
            <span class="section__count"><b class="sign">${got}</b> / ${col.length} 種</span></div>
          <div class="album">${tiles}</div>
          <p class="album-note">${S.data.unlockAll ? '目前全部邏輯閘都已開放，點一下可以看說明。' : '虛線框是還沒找到的邏輯閘，點一下可以看說明。'}</p>
        </div>
      </section>

      <section class="wrap section">
        <a class="route-row" href="#lab"><span><b>自由實驗室</b>
          <small>最多 ${CFG.MAX_QUBITS} 個量子位元，用收集到的邏輯閘自己設計電路。內建半加器、量子傳態等範例。</small></span>
          <span class="route-row__go">進入實驗室${icon('arrow-right', 18)}</span></a>
        <div class="me">
          <div class="row-actions">
            <button type="button" class="btn btn--line" data-act="card">打開闖關卡</button>
            ${S.data.unlockAll ? '' : '<button type="button" class="btn btn--line" data-act="code">輸入代碼</button>'}
            <span class="grow"></span>
            <a class="btn btn--text" href="${CFG.MAP_URL}">回到地圖</a>
          </div>
        </div>
      </section>`;

    view.onclick = e => {
      const t = e.target.closest('[data-gate]');
      if (t) { app.gateInfo(t.dataset.gate); return; }
      const a = e.target.closest('[data-act]');
      if (!a) return;
      const fn = { scan: app.scan, help: app.help, card: app.card, code: app.scan }[a.dataset.act];
      if (fn) fn();
    };

    const canvas = view.querySelector('.hero__field');
    Q.drawField(canvas);
    let timer = 0;
    const onResize = () => { clearTimeout(timer); timer = setTimeout(() => Q.drawField(canvas), 150); };
    window.addEventListener('resize', onResize);
    return { destroy: () => { window.removeEventListener('resize', onResize); clearTimeout(timer); } };
  };

  /* ---------------- 關卡 ---------------- */
  Screens.level = function (view, app, id) {
    const L = Q.LEVELS.find(l => l.id === id);
    const missing = L.needs.filter(g => !S.has(g));
    const prev = Q.LEVELS.find(l => l.id === id - 1), next = Q.LEVELS.find(l => l.id === id + 1);
    const nav = `<nav class="page-nav" aria-label="其他關卡">${prev ? `<a href="#level/${prev.id}">${icon('arrow-left', 16)}第 ${prev.id} 關</a>` : ''}${next ? `<a href="#level/${next.id}">第 ${next.id} 關${icon('arrow-right', 16)}</a>` : ''}</nav>`;
    view.innerHTML = `
      <div class="wrap">
        ${pageHead(`第 ${L.id} 關`, pad2(L.id), L.title, L.goalHTML, nav)}
        <section class="brief">
          <dl>
            <div class="brief__row"><dt>成功條件</dt><dd>${L.condition}</dd></div>
            <div class="brief__row"><dt>QXP</dt><dd><span class="sign">${L.points}</span> QXP</dd></div>
            <div class="brief__row"><dt>需要</dt><dd><span class="needs">${L.needs.map(needIcon).join('')}</span></dd></div>
          </dl>
          <details><summary>學習重點</summary><ul class="learn">${L.learn.map(x => `<li><b>${x[0]}</b><span>${x[1]}</span></li>`).join('')}</ul></details>
          <details><summary>目標狀態長什麼樣子</summary>${Q.targetView(L)}</details>
        </section>
        ${missing.length ? `<div class="notice"><div>還沒取得 ${gateNames(missing)}。在會場找到這些卡片才能過關。</div>
          <button type="button" class="btn btn--sm btn--on-ink" data-act="scan">${icon('scan', 16)}掃描卡片</button></div>` : ''}
        <div class="layout">
          <div class="main-col">${benchHTML('', '把托盤裡的邏輯閘拖到線上，或先點一下邏輯閘、再點格子。點電路上的閘可以調整或刪除。')}</div>
          <aside class="side-col"><section class="panel readout" id="results"></section></aside>
        </div>
      </div>`;
    view.querySelector('.extra-tools').innerHTML = '<button type="button" class="btn btn--sm btn--line" data-act="hint">提示</button>';
    if (S.isDone(L.id)) view.querySelector('#lvStamp').innerHTML = UI.stamp('已過關', { size: 'lg', rot: UI.stampRot(L.id) });

    const saved = S.data.drafts[L.id];
    const circuit = saved && saved.n === L.n && Array.isArray(saved.gates) ? saved : Q.Circuit.create(L.n, L.cols);
    circuit.cols = L.cols;
    circuit.init = new Array(L.n).fill(0);
    const res = Q.createResults(view.querySelector('#results'));
    const fb = view.querySelector('#feedback');
    let wasOk = null, hintIdx = 0;

    const ed = Q.createEditor({
      host: view.querySelector('#circuit'), palette: view.querySelector('#palette'),
      circuit, allowed: L.allowed, isUnlocked: g => S.has(g),
      onChange: update, onToast: UI.toast, onLocked: app.lockedInfo, onArm: t => armInfo(view, t)
    });
    const step = stepper(view, ed, update);

    function update(c) {
      S.data.drafts[L.id] = c; S.save();
      step.sync(c);
      const full = Q.simulate(c), upto = step.upto(c);
      const shown = upto == null ? full : Q.simulate(c, upto);
      ed.setOutputs(range(c.n).map(q => shown.probOne(q)));
      res.set(shown, step.label(c));
      const r = Q.checkLevel(L, c, full);
      feedback(r, c);
      if (r.ok && (wasOk === false || (wasOk === null && !S.isDone(L.id)))) solved(c);
      wasOk = r.ok;
    }

    function feedback(r, c) {
      const pct = Math.round(r.sim * 100);
      let msg, cls = '';
      if (r.illegal.length) { msg = '這一關不能使用 ' + gateNames(uniq(r.illegal.map(g => g.type))) + '。'; cls = 'bad'; }
      else if (r.ok) { msg = UI.stamp('達成目標', { size: 'sm', rot: -2 }) + '電路做出的量子態和目標一樣。'; cls = 'ok'; }
      else if (r.phaseIssue) { msg = '<mark>' + (r.altMsg || '測量機率已經對了，但相對相位不同。注意振幅的正負號。') + '</mark>'; cls = 'warn'; }
      else if (!c.gates.length) msg = '電路上還沒有邏輯閘。';
      else msg = '還沒達成。';
      fb.innerHTML = `<div class="sim"><span>與目標的相似度</span><div class="simbar"><i style="width:${pct}%"></i></div><span class="sign">${pct}%</span></div>
        <p class="fb ${cls}">${msg}</p>`;
    }

    /* 達成目標：送到伺服器重新驗證，通過才蓋章計分 */
    function solved(c) {
      const stampEl = view.querySelector('#lvStamp');
      const done = () => UI.stamp('已過關', { size: 'lg', rot: UI.stampRot(L.id) });
      if (!S.isDone(L.id)) stampEl.innerHTML = '<span class="todo">伺服器驗證中…</span>';
      S.complete(L.id, c).then(r => {
        app.updateScore();
        if (!stampEl.isConnected) return;
        stampEl.innerHTML = UI.stamp('已過關', { size: 'lg', rot: UI.stampRot(L.id), press: r.isNew });
        if (r.isNew) setTimeout(() => app.success(L, r), 650);
        else UI.toast('再次達成目標。QXP 只會計算一次。');
      }, e => {
        if (stampEl.isConnected) stampEl.innerHTML = S.isDone(L.id) ? done() : '';
        if (e.status === 401) { app.needLogin(); return; }
        UI.toast(e.code === 'verify_failed' ? '伺服器驗證未通過，請再檢查電路。' : e.message, 4000);
      });
    }

    function showHint() {
      hintIdx = Math.min(hintIdx + 1, L.hints.length);
      UI.modal(`<p class="kicker dlg-kicker">Hint ${hintIdx} / ${L.hints.length}</p><h2>提示</h2>
        <ol class="hints">${L.hints.slice(0, hintIdx).map(h => `<li>${h}</li>`).join('')}</ol>
        <div class="dlg-actions">${hintIdx < L.hints.length ? '<button type="button" class="btn btn--line" data-more>再給一個提示</button>' : ''}
        <button type="button" class="btn btn--ink" data-close>關閉</button></div>`,
        { onClick: e => { if (e.target.closest('[data-more]')) showHint(); } });
    }

    view.onclick = e => {
      const a = e.target.closest('[data-act]');
      if (!a) return;
      const act = a.dataset.act;
      if (act === 'undo') ed.undo();
      else if (act === 'clear') ed.clear();
      else if (act === 'hint') showHint();
      else if (act === 'scan') app.scan();
    };

    update(ed.circuit);
    return { destroy: () => ed.destroy() };
  };

  /* ---------------- 自由實驗室 ---------------- */
  Screens.lab = function (view, app) {
    const unlocked = g => CFG.SANDBOX_ALL_GATES || S.has(g);
    const saved = S.data.lab;
    const circuit = saved && saved.n && Array.isArray(saved.gates) ? saved : Q.Circuit.create(2, 6);
    const presetOpts = Q.PRESETS.map(p => {
      const ok = !p.after || S.isDone(p.after);
      return `<option value="${p.id}"${ok ? '' : ' disabled'}>${p.name}${ok ? '' : `（第 ${p.after} 關過關後開放）`}</option>`;
    }).join('');
    view.innerHTML = `
      <div class="wrap">
        ${pageHead('自由實驗室', 'LAB', '自由實驗室', `不計分。最多 ${CFG.MAX_QUBITS} 個量子位元，用收集到的邏輯閘自由組合。`)}
        <div class="layout">
          <div class="main-col">
            ${benchHTML(`<div class="lab-bar">
                <div class="qctl"><span>量子位元</span><button type="button" class="btn btn--line btn--square" data-act="qm" aria-label="減少一個量子位元">−</button><b id="qn" class="sign">${circuit.n}</b><button type="button" class="btn btn--line btn--square" data-act="qp" aria-label="增加一個量子位元">+</button></div>
                <select id="preset" class="select" aria-label="範例電路"><option value="">載入範例電路</option>${presetOpts}</select>
              </div>
              <div class="note hidden" id="presetDesc"></div>`,
              '點左邊的 |0⟩ 可以把初始值切換成 |1⟩。點電路上的閘可以調整控制端、目標端或角度。' +
              (CFG.SANDBOX_ALL_GATES ? '' : '有鎖頭的邏輯閘要先在會場收集。'))}
          </div>
          <aside class="side-col"><section class="panel readout" id="results"></section></aside>
        </div>
      </div>`;

    const res = Q.createResults(view.querySelector('#results'));
    const ed = Q.createEditor({
      host: view.querySelector('#circuit'), palette: view.querySelector('#palette'),
      circuit, allowed: CFG.COLLECTIBLE, isUnlocked: unlocked, sandbox: true, autoGrow: true, maxCols: CFG.MAX_COLS,
      onChange: update, onToast: UI.toast, onLocked: app.lockedInfo, onArm: t => armInfo(view, t)
    });
    const step = stepper(view, ed, update);
    const desc = view.querySelector('#presetDesc');

    function update(c) {
      S.data.lab = c; S.save();
      view.querySelector('#qn').textContent = c.n;
      step.sync(c);
      const st = Q.simulate(c, step.upto(c));
      ed.setOutputs(range(c.n).map(q => st.probOne(q)));
      res.set(st, step.label(c));
      view.querySelector('#feedback').innerHTML = `<p class="small muted"><span class="sign">${c.n}</span> 個量子位元、<span class="sign">${c.gates.length}</span> 個邏輯閘，共有 <span class="sign">${1 << c.n}</span> 種可能的測量結果。</p>`;
    }

    view.onclick = e => {
      const a = e.target.closest('[data-act]');
      if (!a) return;
      const act = a.dataset.act;
      if (act === 'undo') ed.undo();
      else if (act === 'clear') ed.clear();
      else if (act === 'qp' || act === 'qm') {
        const c = ed.circuit, up = act === 'qp';
        if (up && c.n >= CFG.MAX_QUBITS) { UI.toast(`最多 ${CFG.MAX_QUBITS} 個量子位元。`); return; }
        if (!up && c.n <= 1) return;
        ed.mutate(c0 => {
          if (up) { c0.n++; c0.init.push(0); return; }
          const last = c0.n - 1, before = c0.gates.length;
          c0.gates = c0.gates.filter(g => Q.Circuit.wires(g).every(w => w < last));
          c0.n--; c0.init.pop();
          if (c0.gates.length < before) UI.toast('已移除用到 q' + last + ' 的邏輯閘。');
        });
      }
    };

    view.querySelector('#preset').addEventListener('change', e => {
      const p = Q.PRESETS.find(x => x.id === e.target.value);
      if (!p) { desc.classList.add('hidden'); return; }
      ed.mutate(c0 => Object.assign(c0, Q.presetCircuit(p)));
      const locked = uniq(p.gates.map(g => g[0])).filter(g => !unlocked(g));
      desc.innerHTML = `<b>${p.name}</b>：${p.desc}` + (locked.length ? `<br>這個範例用到你還沒收集的 ${gateNames(locked)}，可以觀察，但不能自己新增。` : '');
      desc.classList.remove('hidden');
    });

    update(ed.circuit);
    return { destroy: () => ed.destroy() };
  };
})(window.Q);
