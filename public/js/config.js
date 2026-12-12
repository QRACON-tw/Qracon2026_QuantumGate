/* ===========================================================
 * 遊戲設定：活動前可以修改這裡
 * =========================================================== */
window.Q = window.Q || {};

Q.CONFIG = {
  // 遊戲名稱（顯示在標題列）
  TITLE: '量子邏輯閘大冒險',

  // 年會資訊（顯示在頁尾的「終點站」）
  EVENT: {
    name: 'QRACON 學生量子電腦年會',
    edition: '第四屆',
    date: '2026.12.13',
    datetime: '2026-12-13',
    weekday: '日',
    place: '中央研究院 南部院區',
    city: '臺南',
    url: 'https://qracon.entangletech.tw/2026/'
  },

  // 大地遊戲 API 的位址：由大地遊戲建置時寫進 <meta name="qgate-api">（PUBLIC_API_BASE_URL）。
  // 空白或 same-origin 代表與網頁同一個網址。
  API_BASE: (function () {
    var m = document.querySelector('meta[name="qgate-api"]');
    var v = m ? (m.getAttribute('content') || '').trim() : '';
    return v === 'same-origin' ? '' : v.replace(/\/+$/, '');
  })(),

  // 回到大地遊戲地圖的網址（本頁在 <base>/games/logic-gates/）
  MAP_URL: '../../',

  // 整座島最多可得的 QXP（第一次過關 5 ＋ 五關 50）
  QXP_MAX: 55,

  // 場地上可以收集的邏輯閘（也是「我的邏輯閘」圖鑑的順序）
  COLLECTIBLE: ['X', 'H', 'Z', 'CNOT', 'Y', 'S', 'T', 'RX', 'RY', 'RZ', 'CZ', 'SWAP', 'CCX'],

  // 一開始每個人都有的基本邏輯閘（關卡一到五用得到的）；其餘要在會場掃卡片。要和後端 game.Basic 一致
  BASIC: ['X', 'H', 'Z', 'CNOT'],

  // 自由實驗室是否開放全部邏輯閘
  //   false = 只能用自己收集到的（鼓勵大家去找 QR Code）
  //   true  = 全部開放
  SANDBOX_ALL_GATES: false,

  // 自由實驗室的上限
  MAX_QUBITS: 5,
  MAX_COLS: 14,

  // 瀏覽器儲存電路草稿用的名稱（進度存在伺服器，這裡只有草稿與待上傳的過關紀錄）
  STORAGE_KEY: 'qgate-orienteering-v1',
};
