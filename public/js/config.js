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

  // 遊戲伺服器的位址。前端和伺服器在同一個網址時留空即可。
  // （QR Code 的密語、後台密碼都只存在伺服器，見 README）
  API_BASE: '',

  // 場地上可以收集的邏輯閘（也是「我的邏輯閘」圖鑑的順序）
  COLLECTIBLE: ['X', 'H', 'Z', 'CNOT', 'Y', 'S', 'T', 'RX', 'RY', 'RZ', 'CZ', 'SWAP', 'CCX'],

  // 自由實驗室是否開放全部邏輯閘
  //   false = 只能用自己收集到的（鼓勵大家去找 QR Code）
  //   true  = 全部開放
  SANDBOX_ALL_GATES: false,

  // 自由實驗室的上限
  MAX_QUBITS: 5,
  MAX_COLS: 14,

  // 瀏覽器儲存資料用的名稱（換一個名字 = 所有玩家進度重新開始）
  STORAGE_KEY: 'qgate-save-v1',
};
