/* ===========================================================
 * 網站內建的 QR Code 掃描器
 *   優先使用瀏覽器內建 BarcodeDetector，不支援時（例如 iPhone）
 *   自動載入 jsQR 函式庫。相機需要 HTTPS 網址才能啟動。
 * =========================================================== */
(function (Q) {
  'use strict';
  var JSQR_URL = 'js/vendor/jsQR.js'; // jsqr 1.4.0，自行託管（CSP 不允許外部 script）
  var stream = null, running = false, raf = 0;

  function loadJsQR() {
    if (window.jsQR) return Promise.resolve();
    return new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = JSQR_URL; s.onload = res; s.onerror = rej;
      document.head.appendChild(s);
    });
  }

  function stop() {
    running = false;
    cancelAnimationFrame(raf);
    if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
    stream = null;
  }

  /* onCode(text) 回傳 true 代表成功、停止掃描；false 代表繼續掃 */
  Q.openScanner = function (onCode, onManual) {
    var dlg = Q.UI.modal(
      '<p class="kicker dlg-kicker">Scan</p><h2>掃描卡片</h2>' +
      '<div class="scan-box"><video playsinline muted></video><div class="scan-frame"></div></div>' +
      '<p class="scan-status">正在啟動相機…</p>' +
      '<div class="manual"><input class="code-input" placeholder="或輸入卡片下方的代碼，例如 H-01-ABCD" autocomplete="off" autocapitalize="characters" aria-label="卡片代碼">' +
      '<button type="button" class="btn btn--ink" data-act="submit">兌換</button></div>',
      {
        cls: 'scanner',
        onClose: stop,
        onClick: function (e) {
          if (e.target.closest('[data-act="submit"]')) submit();
        }
      });
    var video = dlg.el.querySelector('video'), status = dlg.el.querySelector('.scan-status');
    var input = dlg.el.querySelector('.code-input');
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') submit(); });

    function submit() {
      var v = input.value.trim();
      if (!v) { input.focus(); return; }
      Promise.resolve(onManual(v)).then(function (ok) { if (!ok && input.isConnected) input.select(); });
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      status.innerHTML = '此瀏覽器無法在網頁中開啟相機（需要 HTTPS 網址）。<br>請改用手機相機掃描，或在下方輸入代碼。';
      return;
    }

    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
      .then(function (s) {
        if (!dlg.el.isConnected) { s.getTracks().forEach(function (t) { t.stop(); }); return; }
        stream = s;
        video.srcObject = s;
        return video.play();
      })
      .then(function () {
        if (!stream) return;
        var detector = null;
        if ('BarcodeDetector' in window) {
          try { detector = new window.BarcodeDetector({ formats: ['qr_code'] }); } catch (e) { detector = null; }
        }
        return (detector ? Promise.resolve() : loadJsQR()).then(function () { loop(detector); });
      })
      .catch(function (err) {
        status.innerHTML = (err && err.name === 'NotAllowedError' ? '相機權限被拒絕。' : '無法啟動相機。') +
          '<br>可以改用手機相機掃描，或在下方輸入代碼。';
      });

    function loop(detector) {
      running = true;
      status.textContent = '把卡片上的 QR Code 放進框內。';
      var canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true });
      var busy = false, pausedUntil = 0;
      function tick() {
        if (!running) return;
        raf = requestAnimationFrame(tick);
        if (busy || Date.now() < pausedUntil || video.readyState < 2) return;
        busy = true;
        var found = function (text) {
          if (!text || !running) { busy = false; return; }
          status.textContent = '確認卡片中…';
          Promise.resolve(onCode(text)).then(function (ok) {
            busy = false;
            if (ok) stop();
            else { status.textContent = '這不是遊戲的卡片，換一張試試。'; pausedUntil = Date.now() + 1500; }
          }, function (err) {
            busy = false;
            status.textContent = (err && err.message) || '連線失敗，請再試一次。';
            pausedUntil = Date.now() + 2500;
          });
        };
        if (detector) {
          detector.detect(video).then(function (r) { found(r && r.length ? r[0].rawValue : null); }, function () { busy = false; });
        } else {
          var w = 480, h = Math.round(video.videoHeight / video.videoWidth * w) || 360;
          canvas.width = w; canvas.height = h;
          ctx.drawImage(video, 0, 0, w, h);
          var r = window.jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' });
          found(r ? r.data : null);
        }
      }
      tick();
    }
    return dlg;
  };
})(window.Q);
