/* ===========================================================
 * 量子邏輯閘後台：印 QR Code 卡片、總覽、答案
 *   身分沿用大地遊戲的管理員登入（Q.api 帶 Bearer token），
 *   伺服器 /api/qgate/admin/* 會再確認是不是管理員。
 * =========================================================== */
(function (Q) {
  'use strict';
  var UI = Q.UI, esc = UI.esc, CFG = Q.CONFIG;
  var $ = function (s, el) { return (el || document).querySelector(s); };
  var $$ = function (s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); };
  var GATES = CFG.COLLECTIBLE;
  var DEFAULT_COUNT = { X: 3, H: 3, Z: 3, CNOT: 3 };
  var GAME_URL = new URL('../', location.href).href; // 卡片 QR 指向的遊戲頁
  var LOCK_SVG = '<svg viewBox="0 0 24 24" width="52" height="52" fill="none" stroke="#000" stroke-width="2.25" stroke-linecap="square" aria-hidden="true"><path d="M6 11h12v10H6zM9 11V8a3 3 0 0 1 5.7-1.3"/></svg>';
  var head = function (kicker, title) { return '<div class="section__head"><div><p class="kicker">' + kicker + '</p><h2 class="section__title">' + title + '</h2></div></div>'; };
  var pane = function (name) { return $('[data-pane="' + name + '"]'); };

  /* ---------- 登入檢查：用總覽 API 確認是管理員 ---------- */
  function boot() {
    if (!Q.token()) return showLogin('請先登入');
    Q.api('GET', '/api/qgate/admin/stats').then(function (s) { showApp(s); }, function (err) {
      if (err.status === 401) showLogin('登入已失效，請重新登入');
      else if (err.status === 403) showLogin('這個帳號不是管理員');
      else showLogin(err.message);
    });
  }
  function showLogin(msg) {
    $('#loginMsg').textContent = msg;
    $('#login').hidden = false; $('#app').hidden = true; $('#tabs').hidden = true;
  }
  function showApp(stats) {
    $('#login').hidden = true; $('#app').hidden = false; $('#tabs').hidden = false;
    renderCards(); renderAnswers(); renderOverview(stats);
    switchTab('cards');
  }
  function switchTab(name) {
    $$('#tabs [data-tab]').forEach(function (b) { b.classList.toggle('is-current', b.dataset.tab === name); });
    $$('[data-pane]').forEach(function (p) { p.hidden = p.dataset.pane !== name; });
    if (name === 'overview') Q.api('GET', '/api/qgate/admin/stats').then(renderOverview, function (e) { UI.toast(e.message); });
  }
  $('#tabs').addEventListener('click', function (e) { var b = e.target.closest('[data-tab]'); if (b) switchTab(b.dataset.tab); });

  /* ---------- 印卡片 ---------- */
  function renderCards() {
    var el = pane('cards');
    el.innerHTML = head('Cards', '印 QR Code 卡片') +
      '<div class="panel no-print">' +
        '<p class="small muted">卡片 QR Code 指向 <span class="mono">' + esc(GAME_URL) + '</span>，玩家用手機相機掃描會打開遊戲並自動兌換；卡片下方的代碼也可以手動輸入。' +
        '同一個邏輯閘、同一個流水號，每次產生的代碼都一樣，重印不會讓舊卡失效。</p>' +
        '<div class="gate-rows">' + GATES.map(function (g) {
          return '<label class="grow-row">' + Q.gateIcon(g, 32) + '<span>' + esc(Q.GATES[g].name) + '</span>' +
            '<input type="number" min="0" max="99" value="' + (DEFAULT_COUNT[g] || 1) + '" data-g="' + g + '" aria-label="' + esc(Q.GATES[g].name) + ' 張數"></label>';
        }).join('') + '</div>' +
        '<div class="opts"><label>起始流水號 <input type="number" id="cStart" min="1" max="900" value="1"></label>' +
          '<label><input type="checkbox" id="cStaff"> 加印一張工作人員卡（解鎖全部邏輯閘，測試用，不要貼出去）</label></div>' +
        '<div class="row-actions"><button type="button" class="btn btn--ink" data-gen>產生卡片</button> ' +
          '<button type="button" class="btn btn--line" data-print>列印（A4，每列 3 張）</button> <span class="small muted" id="cInfo"></span></div>' +
      '</div>' +
      '<div class="cards" id="cOut"></div>' +
      '<div class="panel no-print"><h3 class="sub" style="margin-top:0">代碼清單（CSV）</h3><textarea id="cList" rows="6" readonly aria-label="代碼清單"></textarea></div>';
    el.addEventListener('click', function (e) {
      if (e.target.closest('[data-gen]')) gen();
      if (e.target.closest('[data-print]')) ($('#cOut').children.length ? Promise.resolve(true) : gen()).then(function (ok) { if (ok) window.print(); });
    });
  }
  function link(token) { return GAME_URL + '?g=' + encodeURIComponent(token); }
  function qrSVG(text) {
    var qr = window.qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    return qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  }
  function cardHTML(gate, token) {
    var staff = gate === 'ALL', d = Q.GATES[gate], serial = token.split('-').slice(-2, -1)[0];
    return '<div class="qcard' + (staff ? ' staff' : '') + '">' +
      '<div class="qc-top"><img class="qc-wordmark" src="../assets/brand/qracon-wordmark.webp" width="1200" height="319" alt="QRACON 2026"><span class="sign">' + (staff ? 'STAFF' : 'No.' + esc(serial)) + '</span></div>' +
      '<div class="qc-head">' + (staff ? LOCK_SVG : Q.gateIcon(gate, 52)) + '<div><div class="qc-name">' + (staff ? '工作人員卡' : esc(d.name)) + '</div>' +
        '<div class="qc-short">' + (staff ? '解鎖全部邏輯閘，請勿張貼' : esc(d.short) + '・掃描收集邏輯閘') + '</div></div></div>' +
      '<div class="qc-qr">' + qrSVG(link(token)) + '</div>' +
      '<div class="qc-code">' + esc(token) + '</div>' +
      '<div class="qc-foot">' + esc(CFG.TITLE) + '</div></div>';
  }
  function gen() {
    if (typeof window.qrcode !== 'function') { UI.toast('QR Code 函式庫載入失敗'); return Promise.resolve(false); }
    var from = parseInt($('#cStart').value, 10) || 1;
    var jobs = $$('[data-g]', pane('cards')).map(function (i) { return [i.dataset.g, parseInt(i.value, 10) || 0]; })
      .filter(function (j) { return j[1] > 0; });
    if ($('#cStaff').checked) jobs.push(['ALL', 1]);
    if (!jobs.length) { UI.toast('請至少填一種邏輯閘的張數'); return Promise.resolve(false); }
    if (jobs.some(function (j) { return from + j[1] - 1 > 999; })) { UI.toast('流水號最多到 999'); return Promise.resolve(false); }
    $('#cInfo').textContent = '產生中…';
    return Promise.all(jobs.map(function (j) {
      return Q.api('POST', '/api/qgate/admin/tokens', { gate: j[0], from: from, count: j[1] }).then(function (r) {
        return r.tokens.map(function (t) { return [j[0], t]; });
      });
    })).then(function (groups) {
      var all = [].concat.apply([], groups);
      $('#cOut').innerHTML = all.map(function (x) { return cardHTML(x[0], x[1]); }).join('');
      $('#cList').value = 'gate,code,url\n' + all.map(function (x) { return [x[0], x[1], link(x[1])].join(','); }).join('\n');
      $('#cInfo').textContent = '已產生 ' + all.length + ' 張卡片。';
      return true;
    }, function (err) { $('#cInfo').textContent = ''; UI.toast(err.message); return false; });
  }

  /* ---------- 總覽 ---------- */
  function renderOverview(s) {
    var levels = s.levels || {};
    pane('overview').innerHTML = head('Overview', '總覽') +
      '<dl class="stat-grid">' +
        '<div><dt>玩家</dt><dd class="sign">' + (s.players || 0) + '</dd></div>' +
        '<div><dt>有效掃描</dt><dd class="sign">' + (s.scans || 0) + '</dd></div>' +
        '<div><dt>無效掃描</dt><dd class="sign">' + (s.badScans || 0) + '</dd></div>' +
        '<div><dt>全部解鎖</dt><dd class="sign">' + (s.unlockAll ? '開' : '關') + '</dd></div>' +
      '</dl>' +
      '<h3 class="sub">各關過關人數</h3><div class="bars">' + Q.LEVELS.map(function (l) {
        var n = levels[String(l.id)] || 0, max = Math.max(1, s.players || 0);
        return '<div class="bars__row"><span class="bars__no sign">' + l.id + '</span><span class="bars__name">' + esc(l.title) + '</span>' +
          '<span class="bars__bar"><i style="width:' + Math.round(n / max * 100) + '%"></i></span><span class="bars__val"><span class="sign">' + n + '</span> 人</span></div>';
      }).join('') + '</div>' +
      '<h3 class="sub">要注意的卡片</h3>' +
      ((s.cards || []).length
        ? '<div class="table-wrap"><table class="data"><thead><tr><th>代碼</th><th class="num">掃過的人數</th></tr></thead><tbody>' +
          s.cards.map(function (c) { return '<tr><td class="mono">' + esc(c.token) + '</td><td class="num sign">' + c.players + '</td></tr>'; }).join('') +
          '</tbody></table></div><p class="small muted">工作人員卡被掃過，或同一張卡被很多人掃過（可能被拍照外流）。</p>'
        : '<p class="small muted">目前沒有異常。</p>');
  }

  /* ---------- 答案 ---------- */
  function renderAnswers() {
    pane('answers').innerHTML = head('Answer Key', '標準答案') +
      '<ol class="answers">' +
        '<li><b>量子翻轉（5 QXP）</b>：q0 放 X。</li>' +
        '<li><b>疊加態（5 QXP）</b>：q0 放 H。</li>' +
        '<li><b>相位挑戰（10 QXP）</b>：q0 依序放 H → Z → H。</li>' +
        '<li><b>量子糾纏（10 QXP）</b>：q0 放 H，下一步放 CNOT（● 在 q0、⊕ 在 q1）。</li>' +
        '<li><b>最終挑戰（20 QXP）</b>：q0 放 H，再放 CNOT，最後在 q0 放 Z。</li>' +
      '</ol>' +
      '<p class="small muted">伺服器用量子模擬驗證電路，只要最後的量子態正確，任何電路都算過關。第一次過關另加 5 QXP，本島最多 55 QXP。</p>';
  }

  boot();
})(window.Q);
