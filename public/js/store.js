/* ===========================================================
 * 玩家資料：以大地遊戲伺服器為準，瀏覽器只當快取
 *   - 身分：大地遊戲登入（見 api.js）
 *   - 收集的邏輯閘、過關紀錄、本島 QXP：由伺服器驗證與保存
 *   - 電路草稿（drafts、lab）：只存在這支手機
 *   - 連不上伺服器時，過關紀錄先存在手機（pending），恢復連線後自動補傳；
 *     pending 綁定登入身分，換帳號登入就丟棄
 * =========================================================== */
(function (Q) {
  'use strict';
  var CFG = Q.CONFIG;

  function fresh() {
    return { owner: '', gates: {}, progress: {}, qxp: 0, unlockAll: false, open: true, openAt: null, scoring: true, drafts: {}, lab: null, seenIntro: false, pending: [] };
  }
  function levelPoints(id) {
    var L = Q.LEVELS.filter(function (l) { return l.id === id; })[0];
    return L ? L.points : 0;
  }
  /* 只送出伺服器需要的欄位 */
  function slim(c) {
    return {
      n: c.n, cols: c.cols,
      gates: c.gates.map(function (g) {
        var o = { type: g.type, col: g.col, targets: g.targets.slice(), controls: (g.controls || []).slice() };
        if (g.param != null) o.param = g.param;
        return o;
      })
    };
  }
  /* 不存 token 本身，只存一段指紋來判斷是不是同一次登入 */
  function owner() { var t = Q.token(); return t ? t.slice(0, 8) + t.length : ''; }

  var S = Q.Store = {
    data: fresh(),

    load: function () {
      var d = null;
      try { d = JSON.parse(localStorage.getItem(CFG.STORAGE_KEY) || 'null'); } catch (e) { d = null; }
      var base = fresh();
      if (d && typeof d === 'object') for (var k in base) if (d[k] != null) base[k] = d[k];
      if (base.owner !== owner()) { base.pending = []; base.progress = {}; base.gates = {}; base.qxp = 0; }
      base.owner = owner();
      this.data = base;
    },

    save: function () {
      try { localStorage.setItem(CFG.STORAGE_KEY, JSON.stringify(this.data)); } catch (e) { /* 私密模式等情況 */ }
    },

    /* 套用伺服器的 /api/qgate/me；還沒上傳的過關紀錄繼續顯示 */
    apply: function (me) {
      if (!me) return;
      var d = this.data;
      d.gates = {};
      (me.gates || []).forEach(function (g) { d.gates[g] = true; });
      d.progress = {};
      (me.completions || []).forEach(function (c) { d.progress[c.level] = { t: Date.parse(c.at), points: c.points }; });
      (d.pending || []).forEach(function (p) {
        if (!d.progress[p.level]) d.progress[p.level] = { t: p.t, points: levelPoints(p.level), pending: true };
      });
      d.qxp = me.qxp || 0;
      d.unlockAll = !!me.unlockAll;
      d.open = !!me.open;
      d.openAt = me.openAt || null;
      d.scoring = !!me.scoring;
      this.save();
    },

    refresh: function () {
      var self = this;
      return Q.api('GET', '/api/qgate/me').then(function (me) { self.apply(me); return me; });
    },

    /* 啟動：沒有登入就丟出 err.auth */
    init: function () {
      var self = this;
      if (!Q.token()) { var e = new Error('請先回到地圖登入'); e.auth = true; return Promise.reject(e); }
      return this.refresh().then(function () { return self.flush(); }, function (e) {
        if (e.status === 401) e.auth = true;
        throw e;
      });
    },

    has: function (g) { return !!this.data.unlockAll || !!this.data.gates[g]; },
    collected: function () {
      var self = this;
      return CFG.COLLECTIBLE.filter(function (g) { return self.has(g); });
    },
    isDone: function (id) { return !!this.data.progress[id]; },
    /* 本島已得 QXP（伺服器帳本） */
    score: function () { return this.data.qxp || 0; },

    /* 兌換 QR 代碼：由伺服器驗證 */
    redeem: function (raw) {
      var self = this;
      return Q.api('POST', '/api/qgate/redeem', { code: String(raw).slice(0, 300) }).then(function (r) {
        r.gates.forEach(function (g) { self.data.gates[g] = true; });
        self.save();
        return self.refresh().then(function () { return r; }, function () { return r; });
      });
    },

    /* 過關：送到伺服器重新模擬驗證；連不上或伺服器忙碌時先記在手機 */
    complete: function (id, circuit) {
      var self = this, body = { level: id, circuit: slim(circuit) };
      return Q.api('POST', '/api/qgate/complete', body).then(function (r) {
        return self.refresh().then(function () { return r; }, function () { return r; });
      }, function (e) {
        if (!(e.network || e.status === 429 || e.status === 503)) throw e;
        var isNew = !self.isDone(id);
        self.data.pending = (self.data.pending || []).filter(function (p) { return p.level !== id; })
          .concat([{ level: id, circuit: body.circuit, t: Date.now() }]);
        if (!self.data.progress[id]) self.data.progress[id] = { t: Date.now(), points: levelPoints(id), pending: true };
        self.save();
        return { isNew: isNew, pending: true, qxpAwarded: 0 };
      });
    },

    /* 補傳待上傳的過關紀錄：429／503／離線保留，其他錯誤（未開放、驗證失敗）丟棄 */
    flush: function () {
      var self = this, list = (this.data.pending || []).slice(), dropped = 0;
      if (!list.length) return Promise.resolve(0);
      return list.reduce(function (chain, p) {
        return chain.then(function () {
          return Q.api('POST', '/api/qgate/complete', { level: p.level, circuit: p.circuit }).then(function () {
            self.data.pending = self.data.pending.filter(function (x) { return x.level !== p.level; });
            self.save();
          }, function (e) {
            if (e.network || e.status === 429 || e.status === 503) throw e;
            dropped++;
            self.data.pending = self.data.pending.filter(function (x) { return x.level !== p.level; });
            delete self.data.progress[p.level];
            self.save();
          });
        });
      }, Promise.resolve()).catch(function () { /* 下次再補傳 */ }).then(function () {
        return self.refresh().catch(function () { /* 保留快取 */ });
      }).then(function () {
        if (dropped && Q.UI) Q.UI.toast('有 ' + dropped + ' 筆離線過關紀錄沒有通過伺服器驗證，請重新挑戰那一關。', 5000);
        return dropped;
      });
    }
  };
})(window.Q);
