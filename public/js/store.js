/* ===========================================================
 * 玩家資料：以伺服器資料庫為準，瀏覽器只當快取
 *   - playerId 存在 localStorage，當作這位玩家的身分
 *   - 收集的邏輯閘、過關紀錄、分數：由伺服器驗證與保存
 *   - 電路草稿（drafts、lab）：只存在這支手機
 *   - 連不上伺服器時，過關紀錄先存在手機（pending），恢復連線後自動補傳
 * =========================================================== */
(function (Q) {
  'use strict';
  var CFG = Q.CONFIG;

  function fresh() {
    return { playerId: '', ticketNo: '', pin: '', nick: '', gates: {}, progress: {}, drafts: {}, lab: null, seenIntro: false, pending: [] };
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

  var nickTimer = 0;

  var S = Q.Store = {
    data: fresh(),

    load: function () {
      var d = null;
      try { d = JSON.parse(localStorage.getItem(CFG.STORAGE_KEY) || 'null'); } catch (e) { d = null; }
      var base = fresh();
      if (d && typeof d === 'object') for (var k in base) if (d[k] != null) base[k] = d[k];
      this.data = base;
    },

    save: function () {
      try { localStorage.setItem(CFG.STORAGE_KEY, JSON.stringify(this.data)); } catch (e) { /* 私密模式等情況 */ }
    },

    /* 套用伺服器傳回的狀態；還沒上傳的過關紀錄繼續顯示 */
    apply: function (state) {
      if (!state) return;
      var d = this.data;
      d.ticketNo = state.ticketNo;
      d.pin = state.pin;
      if (!nickTimer) d.nick = state.nick || '';
      d.gates = state.gates || {};
      d.progress = state.progress || {};
      (d.pending || []).forEach(function (p) {
        if (!d.progress[p.level]) d.progress[p.level] = { t: p.t, points: levelPoints(p.level), pending: true };
      });
      this.save();
    },

    /* 啟動：沒有身分就建立新玩家，有的話向伺服器拿最新資料 */
    init: function () {
      var self = this;
      var start = this.data.playerId
        ? Q.api('GET', '/api/me').then(function (r) { self.apply(r.state); }, function (e) {
          if (e.status === 401) { self.data.playerId = ''; return self.create(); }
          throw e;
        })
        : this.create();
      return start.then(function () { return self.flush(); });
    },

    create: function () {
      var self = this;
      return Q.api('POST', '/api/players').then(function (r) {
        self.data.playerId = r.id;
        self.data.pending = [];
        self.apply(r.state);
      });
    },

    has: function (g) { return !!this.data.gates[g]; },
    collected: function () {
      var self = this;
      return CFG.COLLECTIBLE.filter(function (g) { return self.has(g); });
    },
    isDone: function (id) { return !!this.data.progress[id]; },
    score: function () {
      var d = this.data.progress;
      return Q.LEVELS.reduce(function (a, l) { return a + (d[l.id] ? l.points : 0); }, 0);
    },

    /* 兌換 QR 代碼：由伺服器驗證 */
    redeem: function (raw) {
      var self = this;
      return Q.api('POST', '/api/redeem', { code: String(raw).slice(0, 300) }).then(function (r) { self.apply(r.state); return r; });
    },

    /* 過關：送到伺服器重新模擬驗證；連不上時先記在手機 */
    complete: function (id, circuit) {
      var self = this, body = { level: id, circuit: slim(circuit) };
      return Q.api('POST', '/api/complete', body).then(function (r) { self.apply(r.state); return r; }, function (e) {
        if (!e.network) throw e;
        var isNew = !self.isDone(id);
        self.data.pending = (self.data.pending || []).filter(function (p) { return p.level !== id; })
          .concat([{ level: id, circuit: body.circuit, t: Date.now() }]);
        if (!self.data.progress[id]) self.data.progress[id] = { t: Date.now(), points: levelPoints(id), pending: true };
        self.save();
        return { ok: true, isNew: isNew, pending: true };
      });
    },

    /* 補傳離線時的過關紀錄 */
    flush: function () {
      var self = this, list = (this.data.pending || []).slice();
      if (!list.length) return Promise.resolve();
      return list.reduce(function (chain, p) {
        return chain.then(function () {
          return Q.api('POST', '/api/complete', { level: p.level, circuit: p.circuit }).then(function (r) {
            self.data.pending = self.data.pending.filter(function (x) { return x.level !== p.level; });
            self.apply(r.state);
          }, function (e) {
            if (e.network) throw e;   // 還是連不上：保留，下次再試
            self.data.pending = self.data.pending.filter(function (x) { return x.level !== p.level; });
            delete self.data.progress[p.level];
            self.save();
          });
        });
      }, Promise.resolve()).catch(function () { /* 下次再補傳 */ });
    },

    setNick: function (nick) {
      var self = this;
      this.data.nick = nick;
      this.save();
      clearTimeout(nickTimer);
      nickTimer = setTimeout(function () {
        nickTimer = 0;
        Q.api('PATCH', '/api/me', { nick: nick }).then(function (r) { self.apply(r.state); }, function () { /* 下次再存 */ });
      }, 600);
    },

    /* 換手機：用票號＋恢復碼找回進度 */
    restore: function (ticketNo, pin) {
      var self = this;
      return Q.api('POST', '/api/restore', { ticketNo: ticketNo, pin: pin }).then(function (r) {
        self.data.playerId = r.id;
        self.data.pending = [];
        self.data.drafts = {};
        self.apply(r.state);
        return r;
      });
    }
  };
})(window.Q);
