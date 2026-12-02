/* ===========================================================
 * 呼叫遊戲伺服器的小工具
 *   Q.api(method, url, body) → Promise<資料>
 *   失敗時丟出 Error：err.status（HTTP 狀態碼）、err.network（連不上伺服器）
 * =========================================================== */
(function (Q) {
  'use strict';
  Q.api = function (method, url, body) {
    var headers = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    var pid = Q.Store && Q.Store.data && Q.Store.data.playerId;
    if (pid) headers['X-Player-Id'] = pid;
    return fetch((Q.CONFIG.API_BASE || '') + url, {
      method: method,
      headers: headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin'
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) {
          var err = new Error(data.error || ('伺服器錯誤（' + res.status + '）'));
          err.status = res.status;
          err.data = data;
          throw err;
        }
        return data;
      });
    }, function () {
      var err = new Error('連不上遊戲伺服器，請檢查網路');
      err.network = true;
      throw err;
    });
  };
})(window.Q);
