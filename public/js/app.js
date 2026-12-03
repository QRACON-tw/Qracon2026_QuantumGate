/* ===========================================================
 * 主程式：路由、對話框（收集邏輯閘、過關、說明、闖關卡、換手機）、
 * 啟動時連線遊戲伺服器
 * =========================================================== */
(function (Q) {
  'use strict';
  const S = Q.Store, UI = Q.UI, CFG = Q.CONFIG, esc = UI.esc, icon = UI.icon;
  const view = document.getElementById('view');
  let cur = null, retryTimer = 0, pendingToken = null;

  const pad2 = n => String(n).padStart(2, '0');
  const fmtTime = t => new Date(t).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false });
  const fmtDate = d => d.getFullYear() + '.' + pad2(d.getMonth() + 1) + '.' + pad2(d.getDate());
  const usedIn = g => Q.LEVELS.filter(l => l.needs.includes(g)).map(l => l.id);
  const go = (name, size) => icon(name, size).replace('class="ic"', 'class="ic ic-go"');
  /* 先在前端擋掉明顯不是遊戲卡片的 QR Code，省一次連線 */
  const looksLikeCode = raw => {
    const s = String(raw || '').trim();
    return /[?&#]g=/i.test(s) || /^[A-Za-z]+-?\d{1,3}-?[A-Za-z0-9]{4}$/.test(s.replace(/[\s_]+/g, ''));
  };

  const app = Q.App = {
    render(keepScroll) {
      const h = (location.hash || '').replace(/^#\/?/, '');
      const parts = h.split('/'), name = parts[0], arg = +parts[1];
      if (cur && cur.destroy) cur.destroy();
      view.onclick = null;
      const y = window.scrollY;
      if (name === 'level' && Q.LEVELS.some(l => l.id === arg)) cur = Q.Screens.level(view, app, arg);
      else if (name === 'lab') cur = Q.Screens.lab(view, app);
      else cur = Q.Screens.home(view, app);
      document.body.dataset.screen = name || 'home';
      app.updateScore();
      window.scrollTo(0, keepScroll ? y : 0);
    },

    updateScore() {
      document.getElementById('scoreBtn').innerHTML = `<b>${S.score()}</b><span>/ ${Q.TOTAL_POINTS} 分</span>`;
    },

    scan() {
      Q.openScanner(text => app.redeem(text, false), text => app.redeem(text, true));
    },

    /* 兌換代碼（由伺服器驗證）；回傳 Promise<是否成功> */
    redeem(raw, manual) {
      if (!looksLikeCode(raw)) {
        if (manual) UI.toast('代碼格式不對，請再確認一次。');
        return Promise.resolve(false);
      }
      return S.redeem(raw).then(r => {
        app.showUnlock(r);
        app.render(true);
        return true;
      }, e => {
        if (e.status === 422) { if (manual) UI.toast('代碼不正確，請再確認一次。'); return false; }
        if (manual) { UI.toast(e.message); return false; }
        throw e;
      });
    },

    showUnlock(r) {
      const first = !S.data.seenIntro;
      const onClose = first ? () => { S.data.seenIntro = true; S.save(); setTimeout(app.help, 150); } : null;
      if (r.gate === 'ALL') {
        UI.modal(`<p class="kicker dlg-kicker">Staff</p><h2>工作人員卡</h2><p>已解鎖全部 ${r.gates.length} 種邏輯閘。</p>
          <div class="dlg-actions"><button type="button" class="btn btn--ink" data-close>好</button></div>`, { onClose });
        return;
      }
      const d = Q.GATES[r.gate], isNew = r.newly.length > 0, used = usedIn(r.gate);
      const status = isNew ? '收集到新的邏輯閘。' : (r.dup ? '這張卡已經掃過了。' : '這個邏輯閘你已經有了。');
      UI.modal(`<div class="got${isNew ? ' new' : ''}">
          <div class="got-art">${Q.gateIcon(r.gate, 88)}</div>
          <div><p class="kicker dlg-kicker">${isNew ? 'New Gate' : 'Collected'}</p><h2>${d.name}</h2>
            <p><b>${status}</b>${d.desc}</p>
            <p class="meta">${used.length ? `第 ${used.join('、')} 關會用到。` : '可以在自由實驗室使用。'}收集冊 <span class="sign">${S.collected().length}</span> / ${CFG.COLLECTIBLE.length}。</p></div>
        </div>
        <div class="dlg-actions"><button type="button" class="btn btn--ink" data-close>${isNew ? '收下' : '好'}</button></div>`, { onClose });
    },

    gateInfo(g) {
      const d = Q.GATES[g], has = S.has(g), used = usedIn(g);
      UI.modal(`<div class="got${has ? '' : ' is-locked'}">
          <div class="got-art">${Q.gateIcon(g, 80)}</div>
          <div><p class="kicker dlg-kicker">${has ? 'Collected' : 'Not Yet Found'}</p><h2>${d.name}</h2><p>${d.desc}</p>
            <p class="meta">${used.length ? `第 ${used.join('、')} 關會用到。` : ''}${has ? '' : '在會場找到這張卡片，掃描後就能使用。'}</p></div>
        </div>
        <div class="dlg-actions">${has ? '' : `<button type="button" class="btn btn--line" data-scan>${icon('scan', 16)}掃描卡片</button>`}
          <button type="button" class="btn btn--ink" data-close>好</button></div>`,
        { onClick: e => { if (e.target.closest('[data-scan]')) app.scan(); } });
    },

    lockedInfo(g) { app.gateInfo(g); },

    success(L, pending) {
      const next = Q.LEVELS.find(l => l.id === L.id + 1);
      const all = Q.LEVELS.every(l => S.isDone(l.id));
      UI.modal(`<p class="kicker dlg-kicker">Station ${pad2(L.id)} Cleared</p>
        <div class="success-head"><h2>第 ${L.id} 關・${L.title}</h2>${UI.stamp('已過關', { size: 'md', rot: UI.stampRot(L.id), press: true })}</div>
        <p class="gain">獲得 <span class="sign">+${L.points}</span> 分，目前共 <span class="sign">${S.score()}</span> 分</p>
        <p>${L.success}</p>
        ${pending ? '<p class="note" style="margin-top:1rem">目前連不上遊戲伺服器，這次過關已經記在手機裡，恢復連線後會自動上傳。</p>' : ''}
        ${all ? '<div class="all-clear"><img class="all-clear__cat" src="assets/brand/schrodinger-cat.webp" width="720" height="774" alt="躍起的薛丁格的貓"><p><mark>五關全部完成，你就是量子冒險者。</mark><br>請打開闖關卡，出示給工作人員。</p></div>' : ''}
        <div class="dlg-actions"><button type="button" class="btn btn--line" data-close>留在這一關</button>
          ${next && !all ? `<a class="btn btn--ink" href="#level/${next.id}" data-close><span>前往第 ${next.id} 關</span>${go('arrow-right', 18)}</a>` : '<button type="button" class="btn btn--ink" data-card>打開闖關卡</button>'}</div>`,
        { onClick: (e, close) => { if (e.target.closest('[data-card]')) { close(); app.card(); } } });
    },

    help() {
      UI.modal(`<p class="kicker dlg-kicker">How to Play</p><h2>玩法說明</h2>
        <ol class="howto">
          <li><b>收集邏輯閘</b>：會場各處貼著邏輯閘卡片。按「掃描卡片」掃 QR Code，或輸入卡片下方的代碼。</li>
          <li><b>選一關</b>：每一關要做出一個指定的量子態，需要用到特定的邏輯閘。</li>
          <li><b>排電路</b>：把邏輯閘拖到量子線上，或先點邏輯閘、再點格子。電路由左往右執行。</li>
          <li><b>看結果</b>：模擬結果會即時更新。達成目標時，伺服器會再驗證一次，通過就蓋上「已過關」章並計分。</li>
          <li><b>修改</b>：點一下放好的閘可以移動或刪除，CNOT 還能對調控制端（●）和目標端（⊕）。把閘拖到電路外面也會刪除。</li>
        </ol>
        <p class="note" style="margin:1.25rem 0 0">進度存在遊戲伺服器。換手機或換瀏覽器時，在首頁按「換手機找回進度」，輸入票號和恢復碼就能接著玩。</p>
        <div class="dlg-actions"><button type="button" class="btn btn--ink" data-close>知道了</button></div>`);
    },

    card() {
      const stops = Q.LEVELS.map(l => `<li class="route__stop${S.isDone(l.id) ? ' is-done' : ''}"><a>
          <span class="route__dot" aria-hidden="true"></span><span class="route__no">${pad2(l.id)}</span><span class="route__label">${l.title}</span></a></li>`).join('');
      const doneTimes = Q.LEVELS.filter(l => S.isDone(l.id)).map(l => `第 ${l.id} 關 ${fmtTime(S.data.progress[l.id].t)}`).join('・');
      const waiting = (S.data.pending || []).length;
      let timer = 0;
      const dlg = UI.modal(`<p class="kicker dlg-kicker">Pass Card</p><h2>闖關卡</h2>
        <div class="passcard ticket-drop"><div class="ticket ticket--slits"><div class="ticket__frame">
          <div class="ticket__row"><span class="pc-issuer"><img class="pc-wordmark" src="assets/brand/qracon-wordmark.webp" width="1200" height="319" alt="QRACON 2026"><span>${esc(CFG.TITLE)}</span></span><span class="sign">No.${esc(S.data.ticketNo)}</span></div>
          <p class="pc-label">持票人</p>
          <p class="pc-name">${esc(S.data.nick) || '未填暱稱'}</p>
          <span class="ticket__datestamp">${fmtDate(new Date())}</span>
          <dl class="ticket__cells">
            <div><dt>得分</dt><dd><span class="sign">${S.score()}</span> / ${Q.TOTAL_POINTS}</dd></div>
            <div><dt>收集</dt><dd><span class="sign">${S.collected().length}</span> / ${CFG.COLLECTIBLE.length}</dd></div>
            <div><dt>現在時間</dt><dd><span class="sign pc-clock" data-clock></span></dd></div>
          </dl>
          <ol class="route" role="list">${stops}</ol>
          <div class="pc-gates">${S.collected().map(g => Q.gateIcon(g, 24)).join('')}</div>
        </div></div></div>
        ${waiting ? `<p class="note" style="margin-top:1rem">有 ${waiting} 關還沒上傳到伺服器，恢復連線後會自動補傳。</p>` : ''}
        <p class="small muted" style="margin-top:1.25rem">${doneTimes ? '過關時間：' + doneTimes + '。' : ''}請把這個畫面出示給工作人員，工作人員會用票號在後台核對分數。</p>`,
        { onClose: () => clearInterval(timer) });
      const clock = dlg.el.querySelector('[data-clock]');
      const tick = () => { clock.textContent = new Date().toLocaleTimeString('zh-TW', { hour12: false }); };
      tick();
      timer = setInterval(tick, 1000);
    },

    /* 換手機：顯示這支手機的票號與恢復碼，或輸入別支手機的資料找回進度 */
    restore() {
      const d = S.data;
      const dlg = UI.modal(`<p class="kicker dlg-kicker">Transfer</p><h2>換手機找回進度</h2>
        <p>這支手機的闖關資料：</p>
        <dl class="ticket__cells restore-cells">
          <div><dt>票號</dt><dd><span class="sign">${esc(d.ticketNo)}</span></dd></div>
          <div><dt>恢復碼</dt><dd><span class="sign">${esc(d.pin)}</span></dd></div>
        </dl>
        <p class="small muted" style="margin-top:.75rem">換手機或換瀏覽器時，輸入這兩個號碼就能找回進度。恢復碼不要給別人看。</p>
        <h3 class="restore-title">在這支手機找回別支手機的進度</h3>
        <div class="restore-form">
          <label class="field">票號<input class="input" inputmode="numeric" maxlength="6" autocomplete="off" data-f="ticket"></label>
          <label class="field">恢復碼<input class="input" inputmode="numeric" maxlength="6" autocomplete="off" data-f="pin"></label>
        </div>
        <p class="small muted" style="margin-top:.5rem">找回後，這支手機會改用你輸入的票號。</p>
        <div class="dlg-actions"><button type="button" class="btn btn--line" data-close>關閉</button>
          <button type="button" class="btn btn--ink" data-go>找回進度</button></div>`, {
        onClick: (e, close) => {
          if (!e.target.closest('[data-go]')) return;
          const t = dlg.el.querySelector('[data-f="ticket"]').value.replace(/\D/g, '');
          const p = dlg.el.querySelector('[data-f="pin"]').value.replace(/\D/g, '');
          if (!t || p.length !== 6) { UI.toast('請輸入票號和 6 位數的恢復碼。'); return; }
          if (t === d.ticketNo) { UI.toast('這就是這支手機目前的票號。'); return; }
          S.restore(t, p).then(() => { close(); app.render(); UI.toast('已找回票號 ' + t + ' 的進度。'); }, err => UI.toast(err.message));
        }
      });
    }
  };

  /* 頁尾「終點站」：同 QRACON 官網頁尾，右邊是躍起的薛丁格的貓 */
  function renderFooter() {
    const ev = CFG.EVENT, foot = document.getElementById('siteFooter');
    if (!foot || !ev) return;
    foot.innerHTML = `<div class="site-footer__inner wrap">
        <div class="terminus">
          <p class="kicker">Terminus</p>
          <p class="terminus__date"><time datetime="${esc(ev.datetime)}">${esc(ev.date)}</time><span class="terminus__weekday">（${esc(ev.weekday)}）</span></p>
          <p class="terminus__place">${esc(ev.place)}<span class="terminus__city">（${esc(ev.city)}）</span></p>
          <p class="terminus__name">${esc(ev.name)}・${esc(ev.edition)}・大地遊戲</p>
          <p class="terminus__link"><a href="${esc(ev.url)}" target="_blank" rel="noopener">年會官網${icon('arrow-up-right', 16)}</a></p>
        </div>
        <img class="terminus__cat" src="assets/brand/schrodinger-cat.webp" width="720" height="774" alt="" loading="lazy" decoding="async">
      </div>`;
  }

  /* ---------- 啟動：連線遊戲伺服器 ---------- */
  function bootView(kind, msg) {
    const busy = kind === 'busy';
    view.innerHTML = kind === 'loading'
      ? `<div class="wrap boot"><p class="kicker">Connecting</p><h1 class="boot__title">連線中…</h1><p class="muted">正在連到遊戲伺服器。</p></div>`
      : `<div class="wrap boot"><p class="kicker">${busy ? 'Busy' : 'Offline'}</p><h1 class="boot__title">${busy ? '現在人有點多' : '連不上遊戲伺服器'}</h1><p>${esc(msg)}</p>
         <p class="small muted">15 秒後會自動重新連線，也可以按下面的按鈕馬上再試。</p>
         <div class="row-actions" style="margin-top:1.5rem"><button type="button" class="btn btn--ink" data-retry>重新連線</button></div></div>`;
    view.onclick = e => { if (e.target.closest('[data-retry]')) start(); };
  }

  function afterOnline() {
    clearTimeout(retryTimer);
    retryTimer = 0;
    if (pendingToken) {
      const t = pendingToken;
      pendingToken = null;
      app.redeem(t, true);
    } else if (!S.data.seenIntro) { S.data.seenIntro = true; S.save(); app.help(); }
  }

  function quietRetry() {
    S.init().then(() => { app.render(true); UI.toast('已重新連上伺服器。'); afterOnline(); },
      () => { retryTimer = setTimeout(quietRetry, 15000); });
  }

  function start() {
    clearTimeout(retryTimer);
    retryTimer = 0;
    bootView('loading');
    S.init().then(() => { app.render(false); afterOnline(); }, e => {
      if (e.network && S.data.playerId) {
        // 有舊資料：先用手機裡的資料繼續玩，背景每 15 秒重試
        app.render(false);
        UI.toast('目前離線，進度會在恢復連線後同步。', 4000);
        retryTimer = setTimeout(quietRetry, 15000);
        return;
      }
      // 還沒有資料可以玩：說明原因，15 秒後自動重試（會場人多被限流、網路不穩都不用自己按）
      if (e.status === 429) bootView('busy', '同時打開遊戲的人很多，伺服器請你稍等一下。');
      else bootView('offline', e.message);
      retryTimer = setTimeout(start, 15000);
    });
  }

  function boot() {
    S.load();
    document.title = CFG.TITLE + '｜QRACON 2026';
    const game = document.querySelector('.brand__game');
    if (game) game.textContent = CFG.TITLE;
    document.getElementById('scoreBtn').addEventListener('click', app.card);
    renderFooter();
    try { pendingToken = new URLSearchParams(location.search).get('g'); } catch (e) { pendingToken = null; }
    if (pendingToken) {
      try { history.replaceState(null, '', location.pathname + (location.hash || '')); } catch (e) { /* file:// 等情況 */ }
    }
    window.addEventListener('hashchange', () => app.render(false));
    window.addEventListener('online', () => { if (retryTimer) { clearTimeout(retryTimer); quietRetry(); } });
    start();
  }

  boot();
})(window.Q);
