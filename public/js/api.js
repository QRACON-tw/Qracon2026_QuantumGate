/* ===========================================================
 * 呼叫大地遊戲 API（/api/qgate/*）的小工具
 *   身分沿用大地遊戲登入：sessionStorage 的 qracon.session，
 *   工作人員手機另存在 localStorage 的 qracon.staff.session
 *   Q.api(method, url, body) → Promise<資料>
 *   失敗時丟出 Error：err.status、err.code（伺服器錯誤碼）、err.network
 * =========================================================== */
(function (Q) {
  'use strict';
  var MESSAGES = {
    unauthorized: '登入已失效，請回到地圖重新登入。',
    forbidden: '沒有權限。',
    game_not_open: '遊戲還沒開放。',
    rate_limited: '操作太頻繁了，請稍等一下再試。',
    invalid_code: '代碼不正確，請再確認一次。',
    invalid_level: '沒有這一關。',
    gate_missing: '還沒收集到這個電路用到的邏輯閘。',
    circuit_invalid: '電路格式不正確。',
    verify_failed: '伺服器驗證未通過，請再檢查電路。',
    authentication_unavailable: '登入服務暫時無法使用，稍後會自動重試。',
    unavailable: '遊戲伺服器暫時無法使用，稍後會自動重試。',
    origin_not_allowed: '這個網址不能使用遊戲伺服器。'
  };

  Q.token = function () {
    try {
      var v = (sessionStorage.getItem('qracon.session') || '').trim();
      if (v) return v;
      var staff = (localStorage.getItem('qracon.staff.session') || '').trim();
      if (staff) sessionStorage.setItem('qracon.session', staff);
      return staff;
    } catch (e) { return ''; }
  };

  Q.api = function (method, url, body) {
    var headers = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    var tok = Q.token();
    if (tok) headers.Authorization = 'Bearer ' + tok;
    return fetch((Q.CONFIG.API_BASE || '') + url, {
      method: method,
      headers: headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'omit',
      cache: 'no-store'
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) {
          var code = data.error || '';
          var err = new Error((code === 'verify_failed' || code === 'gate_missing' || code === 'circuit_invalid') && data.reason
            ? data.reason : (MESSAGES[code] || ('伺服器錯誤（' + res.status + '）')));
          err.status = res.status;
          err.code = code;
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
