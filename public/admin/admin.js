/* ===========================================================
 * 遊戲後台：總覽、玩家管理、查票、排行榜、掃描紀錄、印卡片、答案
 * 所有資料都來自伺服器的 /api/admin/*（需要登入）
 * =========================================================== */
(function (Q) {
  'use strict';
  const UI = Q.UI, esc = UI.esc, CFG = Q.CONFIG;
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));
  const pad2 = n => String(n).padStart(2, '0');
  const LEVELS = Q.LEVELS, GATES = CFG.COLLECTIBLE;
  const BASE_KEY = 'qgate-admin-base';

  /* ---------- 呼叫後台 API（帶自訂標頭防跨站請求） ---------- */
  function api(method, url, body) {
    const headers = { Accept: 'application/json', 'X-Requested-With': 'qgate-admin' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    return fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), credentials: 'same-origin' })
      .then(res => res.json().catch(() => ({})).then(data => {
        if (res.status === 401 && !url.endsWith('/login')) showLogin();
        if (!res.ok) throw Object.assign(new Error(data.error || ('伺服器錯誤（' + res.status + '）')), { status: res.status });
        return data;
      }), () => { throw new Error('連不上伺服器'); });
  }

  const time = t => (t ? new Date(t).toLocaleString('zh-TW', { hour12: false, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
  const clock = t => (t ? new Date(t).toLocaleTimeString('zh-TW', { hour12: false }) : '—');
  function ago(t) {
    if (!t) return '—';
    const s = Math.max(0, Math.round((Date.now() - t) / 1000));
    if (s < 60) return s + ' 秒前';
    if (s < 3600) return Math.floor(s / 60) + ' 分鐘前';
    if (s < 86400) return Math.floor(s / 3600) + ' 小時前';
    return time(t);
  }
  const levelList = s => String(s || '').split(',').filter(Boolean).map(Number);
  const dots = done => `<span class="lv-dots">${LEVELS.map(l => `<i class="${done.includes(l.id) ? 'on' : ''}" title="第 ${l.id} 關">${l.id}</i>`).join('')}</span>`;
  const head = (kicker, title, extra) => `<div class="section__head"><div><p class="kicker">${kicker}</p><h2 class="section__title">${title}</h2></div>${extra || ''}</div>`;
  const pane = name => $(`[data-pane="${name}"]`);
  const LOCK_SVG = '<svg viewBox="0 0 24 24" width="52" height="52" fill="none" stroke="#000" stroke-width="2.25" stroke-linecap="square" aria-hidden="true"><path d="M6 11h12v10H6zM9 11V8a3 3 0 0 1 5.7-1.3"/></svg>';

  /* ---------- 登入／登出 ---------- */
  let tab = 'overview', timer = 0;
  function showLogin() {
    clearInterval(timer);
    UI.closeModal();
    $('#login').hidden = false; $('#app').hidden = true; $('#tabs').hidden = true; $('#logoutBtn').hidden = true;
    setTimeout(() => $('#pw').focus(), 50);
  }
  function showApp() {
    $('#login').hidden = true; $('#app').hidden = false; $('#tabs').hidden = false; $('#logoutBtn').hidden = false;
    switchTab(tab);
  }
  $('#loginForm').addEventListener('submit', e => {
    e.preventDefault();
    api('POST', '/api/admin/login', { password: $('#pw').value }).then(() => { $('#pw').value = ''; showApp(); }, err => UI.toast(err.message));
  });
  $('#logoutBtn').addEventListener('click', () => api('POST', '/api/admin/logout').then(showLogin, showLogin));

  /* ---------- 分頁 ---------- */
  const render = {};
  function switchTab(name) {
    tab = name;
    try { history.replaceState(null, '', '#' + name); } catch (e) { /* ignore */ }
    $$('#tabs [data-tab]').forEach(b => b.classList.toggle('is-current', b.dataset.tab === name));
    $$('.pane').forEach(p => { p.hidden = p.dataset.pane !== name; });
    clearInterval(timer);
    render[name]();
    if (['overview', 'board', 'scans'].includes(name)) {
      timer = setInterval(() => { if (!document.hidden && !document.querySelector('.overlay')) render[name](); }, 10000);
    }
  }
  $('#tabs').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) switchTab(b.dataset.tab); });

  /* ---------- 總覽 ---------- */
  render.overview = function () {
    api('GET', '/api/admin/stats').then(({ stats: s }) => {
      const byLevel = Object.fromEntries(s.levels.map(r => [r.level, r.n]));
      const byGate = Object.fromEntries(s.gates.map(r => [r.gate, r.n]));
      const base = Math.max(1, s.players);
      pane('overview').innerHTML = head('Overview', '總覽', `<span class="small muted">每 10 秒自動更新・${clock(Date.now())}</span>`) +
        `<dl class="stat-grid">${[
          ['玩家', s.players], ['10 分鐘內活躍', s.active10m], ['收集過邏輯閘', s.collectors], ['五關全破', s.cleared],
          ['平均分數', s.avgScore], ['近一小時掃描', s.scans1h], ['無效掃描（累計）', s.badScans]
        ].map(([k, v]) => `<div><dt>${k}</dt><dd class="sign">${v}</dd></div>`).join('')}</dl>
        <h3 class="sub">各關過關人數</h3>
        <div class="bars">${LEVELS.map(l => {
          const n = byLevel[l.id] || 0, pct = Math.round(n / base * 100);
          return `<div class="bars__row"><span class="sign bars__no">${pad2(l.id)}</span><span class="bars__name">${l.title}</span>
            <span class="bars__bar"><i style="width:${pct}%"></i></span><span class="bars__val"><b class="sign">${n}</b> 人・${pct}%</span></div>`;
        }).join('')}</div>
        <h3 class="sub">各種邏輯閘的收集人數</h3>
        <div class="gate-counts">${GATES.map(g => `<div>${Q.gateIcon(g, 36)}<span>${Q.GATES[g].label}</span><b class="sign">${byGate[g] || 0}</b></div>`).join('')}</div>`;
    }, err => { pane('overview').innerHTML = `<p class="notice">${esc(err.message)}</p>`; });
  };

  /* ---------- 玩家 ---------- */
  let pq = '';
  render.players = function () {
    const el = pane('players');
    if (!el.dataset.ready) {
      el.dataset.ready = '1';
      el.innerHTML = head('Players', '玩家', '<span class="section__count" id="pTotal"></span>') +
        `<div class="tool-row no-print">
           <input class="input" id="pq" placeholder="搜尋暱稱或票號" autocomplete="off">
           <span class="grow"></span>
           <a class="btn btn--line btn--sm" href="/api/admin/export.csv">匯出 CSV</a>
           <a class="btn btn--line btn--sm" href="/api/admin/backup.db">下載資料庫備份</a>
         </div>
         <div class="table-wrap"><table class="data"><thead><tr><th>#</th><th>票號</th><th>暱稱</th><th class="num">分數</th><th>過關</th><th class="num">收集</th><th>最後活動</th></tr></thead>
         <tbody id="pRows"></tbody></table></div>
         <p class="small muted">依分數排序；同分時比較早拿到該分數的人在前。點一列可以看詳細資料。</p>`;
      let t = 0;
      $('#pq').addEventListener('input', e => { clearTimeout(t); t = setTimeout(() => { pq = e.target.value.trim(); render.players(); }, 250); });
      const open = e => { const tr = e.target.closest('tr[data-id]'); if (tr) openPlayer(tr.dataset.id); };
      $('#pRows').addEventListener('click', open);
      $('#pRows').addEventListener('keydown', e => { if (e.key === 'Enter') open(e); });
    }
    api('GET', '/api/admin/players?limit=300&q=' + encodeURIComponent(pq)).then(r => {
      $('#pTotal').innerHTML = `<b class="sign">${r.total}</b> 人`;
      $('#pRows').innerHTML = r.rows.map((p, i) => `<tr data-id="${p.id}" tabindex="0">
          <td class="sign">${i + 1}</td><td class="sign">${esc(p.ticket_no)}</td><td>${esc(p.nick) || '<span class="muted">未填</span>'}</td>
          <td class="num sign">${p.score}</td><td>${dots(levelList(p.level_list))}</td><td class="num sign">${p.gates}</td>
          <td class="muted">${ago(p.last_seen)}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">找不到玩家。</td></tr>';
    }, err => UI.toast(err.message));
  };

  /* ---------- 排行榜 ---------- */
  render.board = function () {
    api('GET', '/api/admin/leaderboard?limit=50').then(r => {
      pane('board').innerHTML = head('Leaderboard', '排行榜', '<button type="button" class="btn btn--line btn--sm no-print" data-full>全螢幕投影</button>') +
        (r.rows.length ? `<ol class="board">${r.rows.map((p, i) => `<li>
            <span class="board__rank sign">${i + 1}</span>
            <span class="board__who"><b>${esc(p.nick) || '未填暱稱'}</b><small class="sign">No.${esc(p.ticket_no)}</small></span>
            ${dots(levelList(p.level_list))}
            <span class="board__score"><b class="sign">${p.score}</b> 分</span></li>`).join('')}</ol>`
          : '<p class="muted">還沒有人過關。</p>') +
        '<p class="small muted board__note">同分時，比較早拿到這個分數的人排前面。每 10 秒自動更新。</p>';
    }, err => UI.toast(err.message));
  };
  pane('board').addEventListener('click', e => {
    if (!e.target.closest('[data-full]')) return;
    const el = pane('board');
    if (el.requestFullscreen) el.requestFullscreen().catch(() => UI.toast('這個瀏覽器不支援全螢幕'));
  });

  /* ---------- 掃描紀錄 ---------- */
  let badOnly = false;
  render.scans = function () {
    api('GET', '/api/admin/scans?limit=200' + (badOnly ? '&bad=1' : '')).then(r => {
      pane('scans').innerHTML = head('Scans', '掃描紀錄', `<label class="check no-print"><input type="checkbox" data-bad ${badOnly ? 'checked' : ''}> 只看無效的</label>`) +
        `<div class="table-wrap"><table class="data"><thead><tr><th>時間</th><th>票號</th><th>暱稱</th><th>掃到的內容</th><th>邏輯閘</th><th>結果</th></tr></thead><tbody>${
          r.rows.map(s => `<tr${s.player_id ? ` data-id="${s.player_id}" tabindex="0"` : ''}>
            <td class="sign">${clock(s.created_at)}</td><td class="sign">${esc(s.ticket_no || '—')}</td><td>${esc(s.nick || '')}</td>
            <td class="mono">${esc(s.token || s.raw)}</td><td>${s.gate ? esc(s.gate === 'ALL' ? '全部（工作人員卡）' : s.gate) : '—'}</td>
            <td>${s.ok ? '有效' : UI.stamp('無效', { size: 'sm', rot: 0 })}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">還沒有掃描紀錄。</td></tr>'
        }</tbody></table></div>
        <p class="small muted">最近 200 筆，每 10 秒自動更新。同一位玩家出現很多無效掃描，可能是在亂猜代碼。</p>`;
    }, err => UI.toast(err.message));
  };
  pane('scans').addEventListener('change', e => { if (e.target.matches('[data-bad]')) { badOnly = e.target.checked; render.scans(); } });
  pane('scans').addEventListener('click', e => { const tr = e.target.closest('tr[data-id]'); if (tr) openPlayer(tr.dataset.id); });

  /* ---------- 印卡片 ---------- */
  render.cards = function () {
    const el = pane('cards');
    if (el.dataset.ready) return;
    el.dataset.ready = '1';
    let base = '';
    try { base = localStorage.getItem(BASE_KEY) || ''; } catch (e) { base = ''; }
    el.innerHTML = head('Cards', '印 QR Code 卡片') +
      `<div class="panel no-print">
         <label class="field field--wide">卡片指向的遊戲網址<input class="input" id="cBase" value="${esc(base || location.origin + '/')}"></label>
         <p class="small muted">玩家掃描卡片時會打開這個網址並自動兌換。正式活動請用 https:// 網址。</p>
         <div class="gate-rows">${GATES.map(g => `<label class="grow-row">${Q.gateIcon(g, 32)}<span>${Q.GATES[g].name}</span>
           <input type="number" min="0" max="99" value="${['X', 'H', 'Z', 'CNOT'].includes(g) ? 3 : 1}" data-g="${g}" aria-label="${Q.GATES[g].name} 張數"></label>`).join('')}</div>
         <div class="opts"><label>起始流水號 <input type="number" id="cStart" min="1" max="900" value="1"></label>
           <label><input type="checkbox" id="cStaff"> 加印一張工作人員卡（解鎖全部邏輯閘，測試用，不要貼出去）</label></div>
         <div class="row-actions"><button type="button" class="btn btn--ink" data-gen>產生卡片</button>
           <button type="button" class="btn btn--line" data-print>列印（A4，每列 3 張）</button><span class="small muted" id="cInfo"></span></div>
       </div>
       <div class="cards" id="cOut"></div>
       <div class="panel no-print"><h3 class="sub" style="margin-top:0">代碼清單（CSV）</h3><textarea id="cList" rows="6" readonly aria-label="代碼清單"></textarea></div>`;
    el.addEventListener('click', e => {
      if (e.target.closest('[data-gen]')) gen();
      if (e.target.closest('[data-print]')) ($('#cOut').children.length ? Promise.resolve() : gen()).then(() => window.print());
    });
  };
  function qrSVG(text) {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    try { return qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); } catch (e) { return qr.createImgTag(4, 0); }
  }
  function cardHTML(t, url) {
    const staff = t.gate === 'ALL', d = Q.GATES[t.gate];
    return `<div class="qcard${staff ? ' staff' : ''}">
      <div class="qc-top"><img class="qc-wordmark" src="../assets/brand/qracon-wordmark.webp" width="1200" height="319" alt="QRACON 2026"><span class="sign">${staff ? 'STAFF' : 'No.' + pad2(t.serial)}</span></div>
      <div class="qc-head">${staff ? LOCK_SVG : Q.gateIcon(t.gate, 52)}<div><div class="qc-name">${staff ? '工作人員卡' : d.name}</div>
        <div class="qc-short">${staff ? '解鎖全部邏輯閘，請勿張貼' : d.short + '・掃描收集邏輯閘'}</div></div></div>
      <div class="qc-qr">${qrSVG(url)}</div>
      <div class="qc-code">${t.token}</div>
      <div class="qc-foot">${esc(CFG.TITLE)}</div></div>`;
  }
  function gen() {
    if (typeof window.qrcode !== 'function') { UI.toast('QR Code 函式庫載入失敗，請確認網路連線'); return Promise.resolve(); }
    const base = $('#cBase').value.trim();
    try { localStorage.setItem(BASE_KEY, base); } catch (e) { /* ignore */ }
    const counts = {};
    $$('[data-g]', pane('cards')).forEach(i => { counts[i.dataset.g] = parseInt(i.value, 10) || 0; });
    return api('POST', '/api/admin/tokens', { counts, start: parseInt($('#cStart').value, 10) || 1, staff: $('#cStaff').checked }).then(r => {
      const link = tok => base + (base.includes('?') ? '&' : '?') + 'g=' + encodeURIComponent(tok);
      $('#cOut').innerHTML = r.tokens.map(t => cardHTML(t, link(t.token))).join('');
      $('#cList').value = 'gate,code,url\n' + r.tokens.map(t => [t.gate, t.token, link(t.token)].join(',')).join('\n');
      $('#cInfo').textContent = `已產生 ${r.tokens.length} 張卡片。`;
    }, err => UI.toast(err.message));
  }

  /* ---------- 答案 ---------- */
  render.answers = function () {
    pane('answers').innerHTML = head('Answer Key', '標準答案') +
      `<ol class="answers">
        <li><b>量子翻轉（5 分）</b>：q0 放 X。</li>
        <li><b>疊加態（5 分）</b>：q0 放 H。X → H 也可以，機率一樣是各 50%。</li>
        <li><b>相位挑戰（10 分）</b>：q0 依序放 H → Z → H。</li>
        <li><b>量子糾纏（10 分）</b>：q0 放 H，下一步放 CNOT（● 在 q0、⊕ 在 q1）。</li>
        <li><b>最終挑戰（20 分）</b>：q0 放 H，再放 CNOT，最後在 q0 放 Z。X → H → CNOT 也正確。</li>
      </ol>
      <p class="small muted">伺服器用真正的量子模擬驗證玩家送出的電路，只要最後的量子態正確，任何電路都算過關。</p>`;
  };

  /* ---------- 玩家詳細資料（可補登、給予、收回、改名、刪除） ---------- */
  function openPlayer(id) { api('GET', '/api/admin/players/' + id).then(r => showPlayer(r.player), err => UI.toast(err.message)); }
  $('#lookupForm').addEventListener('submit', e => {
    e.preventDefault();
    const t = $('#lookupInput').value.replace(/\D/g, '');
    if (!t) { UI.toast('請輸入票號。'); return; }
    api('GET', '/api/admin/lookup?ticket=' + t).then(r => showPlayer(r.player), err => UI.toast(err.message));
  });

  function playerHTML(p) {
    const done = Object.fromEntries(p.completions.map(c => [c.level, c]));
    const owned = Object.fromEntries(p.gates.map(g => [g.gate, g]));
    return `<p class="kicker dlg-kicker">Player No.${esc(p.ticketNo)}</p><h2>${esc(p.nick) || '未填暱稱'}</h2>
      <dl class="ticket__cells">
        <div><dt>票號</dt><dd><span class="sign">${esc(p.ticketNo)}</span></dd></div>
        <div><dt>恢復碼</dt><dd><span class="sign">${esc(p.pin)}</span></dd></div>
        <div><dt>分數</dt><dd><span class="sign">${p.score}</span> / ${Q.TOTAL_POINTS}</dd></div>
      </dl>
      <p class="small muted" style="margin-top:.75rem">加入 ${time(p.createdAt)}・最後活動 ${ago(p.lastSeen)}</p>
      <h3 class="sub">過關紀錄</h3>
      <div class="lv-rows">${LEVELS.map(l => {
        const c = done[l.id];
        return `<div class="lv-row"><span class="sign lv-row__no">${pad2(l.id)}</span>
          <div class="lv-row__main"><b>${l.title}</b>${c ? `<small>${time(c.createdAt)}・${c.source === 'staff' ? '工作人員補登' : esc(c.summary)}</small>` : '<small class="muted">未過關</small>'}</div>
          ${c ? UI.stamp('已過關', { size: 'sm', rot: -2 }) : ''}
          <button type="button" class="btn btn--sm btn--line" data-level="${l.id}" data-has="${c ? 1 : 0}">${c ? '取消' : '補登過關'}</button></div>`;
      }).join('')}</div>
      <h3 class="sub">邏輯閘（點一下給予或收回）</h3>
      <div class="gate-toggles">${GATES.map(g => `<button type="button" class="gt${owned[g] ? ' on' : ''}" data-gate="${g}" title="${Q.GATES[g].name}">
        ${Q.gateIcon(g, 36)}<span>${owned[g] ? (owned[g].source === 'staff' ? '後台給予' : '已收集') : '未收集'}</span></button>`).join('')}</div>
      <h3 class="sub">最近掃描</h3>
      ${p.scans.length ? `<ul class="scan-list">${p.scans.slice(0, 12).map(s => `<li><span class="sign">${clock(s.createdAt)}</span><span class="mono">${esc(s.token || s.raw)}</span><span>${s.ok ? '有效' : '無效'}</span></li>`).join('')}</ul>`
        : '<p class="small muted">沒有掃描紀錄。</p>'}
      <div class="dlg-actions"><button type="button" class="btn btn--line" data-act="rename">改暱稱</button>
        <button type="button" class="btn btn--line" data-act="delete">刪除玩家</button>
        <button type="button" class="btn btn--ink" data-close>關閉</button></div>`;
  }

  function showPlayer(p) {
    const dlg = UI.modal(playerHTML(p), {
      cls: 'wide',
      onClose: () => { if (['overview', 'players', 'board', 'scans'].includes(tab)) render[tab](); },
      onClick: e => {
        const b = e.target.closest('button');
        if (!b) return;
        const update = r => { p = r.player; dlg.el.innerHTML = playerHTML(p); };
        const fail = err => UI.toast(err.message);
        if (b.dataset.level) {
          const lv = Number(b.dataset.level), has = b.dataset.has === '1';
          if (has && !confirm(`確定要取消第 ${lv} 關的過關紀錄？分數會被扣掉。`)) return;
          api(has ? 'DELETE' : 'POST', `/api/admin/players/${p.id}/levels${has ? '/' + lv : ''}`, has ? undefined : { level: lv }).then(update, fail);
        } else if (b.dataset.gate) {
          const g = b.dataset.gate, has = b.classList.contains('on');
          if (has && !confirm(`確定要收回 ${Q.GATES[g].name}？`)) return;
          api(has ? 'DELETE' : 'POST', `/api/admin/players/${p.id}/gates${has ? '/' + g : ''}`, has ? undefined : { gate: g }).then(update, fail);
        } else if (b.dataset.act === 'rename') {
          const nick = prompt('新的暱稱（最多 16 個字）', p.nick || '');
          if (nick != null) api('PATCH', '/api/admin/players/' + p.id, { nick }).then(update, fail);
        } else if (b.dataset.act === 'delete') {
          if (!confirm(`確定要刪除票號 ${p.ticketNo} 的所有資料？這個動作無法復原。`)) return;
          api('DELETE', '/api/admin/players/' + p.id).then(() => { UI.closeModal(); UI.toast('已刪除。'); }, fail);
        }
      }
    });
  }

  /* ---------- 啟動 ---------- */
  const initial = (location.hash || '').slice(1);
  if (render[initial]) tab = initial;
  api('GET', '/api/admin/session').then(showApp, () => showLogin());
})(window.Q);
