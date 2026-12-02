/* ===========================================================
 * 首頁背景：雙狹縫干涉的網點圖（呼應 QRACON 2026 主視覺）
 * 每個網點的大小 = 兩個波源在該點的干涉強度 cos²(π·Δd/λ)
 * 同相（建設性干涉）→ 大點；反相（破壞性干涉）→ 沒有點
 * =========================================================== */
(function (Q) {
  'use strict';
  Q.drawField = function (canvas) {
    if (!canvas || !canvas.getContext) return;
    var w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    var narrow = w < 700;
    var step = narrow ? 7 : 8, k = 2 * Math.PI / (narrow ? 26 : 34);
    /* 兩個波源：每一點取兩道圓形波的疊加，看得到漣漪與干涉的節線 */
    var s1 = { x: w * 0.9, y: h * 0.18 }, s2 = { x: w * (narrow ? 0.7 : 0.74), y: h * 0.92 };
    for (var y = step / 2; y < h; y += step) {
      for (var x = step / 2; x < w; x += step) {
        var d1 = Math.hypot(x - s1.x, y - s1.y), d2 = Math.hypot(x - s2.x, y - s2.y);
        var u = (Math.cos(k * d1) + Math.cos(k * d2)) / 2;          // -1 ~ 1
        var fade = Math.min(1, Math.max(0, (x / w - (narrow ? 0.12 : 0.28)) / 0.4)); // 左側淡出，標題才好讀
        var r = Math.pow((u + 1) / 2, 1.6) * fade * step * 0.34;
        if (r < 0.4) continue;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, 6.2832);
        ctx.fill();
      }
    }
  };
})(window.Q);
