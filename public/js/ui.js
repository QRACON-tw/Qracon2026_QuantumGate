/* ===========================================================
 * 共用介面元件：圖示、戳章、提示訊息、對話框
 * 視覺沿用 QRACON 2026 網站（github.com/QRACON-tw/2026）
 * =========================================================== */
(function (Q) {
  'use strict';
  var UI = Q.UI = {};

  UI.esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };

  /* ---------- 圖示：方角線條、2.25 線寬（同 QRACON 網站） ---------- */
  var ICONS = {
    'arrow-right': 'M4 12h15M13 6l6 6-6 6',
    'arrow-left': 'M20 12H5M11 6l-6 6 6 6',
    'arrow-up-right': 'M7 17 17 7M9 7h8v8',
    close: 'M5.5 5.5l13 13M18.5 5.5l-13 13',
    scan: 'M3 8V3h5M16 3h5v5M21 16v5h-5M8 21H3v-5M7 12h10',
    undo: 'M9 15 4 10l5-5M4 10h11a5 5 0 0 1 0 10h-4',
    trash: 'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15',
    lock: 'M6 11h12v10H6zM9 11V8a3 3 0 0 1 6 0v3',
    check: 'M4 12l5 5L20 6'
  };
  UI.icon = function (name, size) {
    var s = size || 18;
    return '<svg class="ic" viewBox="0 0 24 24" width="' + s + '" height="' + s + '" fill="none" stroke="currentColor" stroke-width="2.25"' +
      ' stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" focusable="false"><path d="' + (ICONS[name] || '') + '"/></svg>';
  };

  /* ---------- 戳章：長方形墨框、字距加寬、微微傾斜 ----------
   * opts: { size: sm|md|lg|xl, rot: 角度, press: 蓋章動畫, paper: 白底 } */
  UI.stamp = function (label, opts) {
    opts = opts || {};
    return '<span class="stamp stamp--' + (opts.size || 'md') + (opts.paper ? ' stamp--paper' : '') + (opts.press ? ' is-pressing' : '') +
      '" style="--stamp-angle:' + (opts.rot != null ? opts.rot : -3) + 'deg">' + UI.esc(label || '已過關') + '</span>';
  };
  /* 每一關固定一個角度，看起來像手蓋的 */
  UI.stampRot = function (id) { return [-3, 4, -5, 3, -2, 6][id % 6]; };

  /* ---------- 提示訊息 ---------- */
  var toastTimer = 0;
  UI.toast = function (msg, ms) {
    var t = document.getElementById('toast');
    if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.innerHTML = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, ms || 2400);
  };

  /* ---------- 對話框 ----------
   * opts: { cls, sheet(手機上從底部滑出), onClick(e, close), onClose() } */
  UI.modal = function (html, opts) {
    opts = opts || {};
    UI.closeModal();
    var wrap = document.createElement('div');
    wrap.className = 'overlay' + (opts.sheet ? ' as-sheet' : '');
    wrap.innerHTML = '<div class="dialog' + (opts.cls ? ' ' + opts.cls : '') + '" role="dialog" aria-modal="true">' +
      '<button type="button" class="dlg-x" data-close aria-label="關閉">' + UI.icon('close', 20) + '</button>' +
      '<div class="dialog-body">' + html + '</div></div>';
    document.body.appendChild(wrap);
    document.body.classList.add('has-modal');
    requestAnimationFrame(function () { wrap.classList.add('show'); });
    var ctl = {
      el: wrap.querySelector('.dialog-body'),
      close: function () {
        if (!wrap.isConnected) return;
        wrap.remove();
        if (UI._cur === ctl) UI._cur = null;
        if (!document.querySelector('.overlay')) document.body.classList.remove('has-modal');
        if (opts.onClose) opts.onClose();
      }
    };
    wrap.addEventListener('click', function (e) {
      if (e.target === wrap || e.target.closest('[data-close]')) { ctl.close(); return; }
      if (opts.onClick) opts.onClick(e, ctl.close);
    });
    UI._cur = ctl;
    return ctl;
  };

  UI.closeModal = function () { if (UI._cur) UI._cur.close(); };

  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') UI.closeModal(); });
})(window.Q);
