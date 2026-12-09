# 量子邏輯閘大冒險（QRACON 2026 大地遊戲）

## 大地遊戲整合版後端（Go，`qgate`）

規格：`docs/spec-v3.md`（qgate-integration-v3）。這一版取代下方的 Node.js 伺服器；`server/` 的 JS 目前只用來產生一致性測試向量（`node tools/gen-vectors.js`），前端改版完成後移除。

- API：`/api/qgate/me`、`/redeem`、`/complete`、`/admin/stats`、`/admin/tokens`、`/admin/unlock-all`，以及 `/health/live`、`/health/ready`。身分使用大地遊戲的 session（同一個 Redis、同一個資料庫）。
- 第一次部署：
  1. DB 超級使用者執行 `deploy/roles.sql`（psql 變數 `migrator_password`、`app_password`）。
  2. 大地遊戲加上 `game_quantum_gate` 計分規則（Orienteering migration 033）。
  3. `qgate init-secret`：產生卡片密語。**如果卡片已經用舊版 `QGATE_SECRET` 印好，執行時帶同一組 `QGATE_SECRET`**，否則舊卡全部失效。
  4. 啟動映像（`Dockerfile`），環境變數見 `.env.example`。NPM 把 `/api/qgate/` 轉到本服務。
- 卡片密語外洩：刪除 `qgate.settings` 的 `qr_secret` 再跑 `init-secret`，所有舊卡失效、需重印。
- 測試：`go test ./...`；整合測試需要 `QGATE_IT_DATABASE_URL`（qgate_app）、`QGATE_IT_ADMIN_URL`（超級使用者）、`QGATE_IT_REDIS_URL`，資料庫須先有大地遊戲 schema 與測試帳號 u-att、u-wrk、u-crew、u-off。
- 回滾：移除 NPM 的 `/api/qgate/` 規則，大地遊戲回復舊外框頁。


玩家在會場掃描 QR Code 收集量子邏輯閘，再到網站上把邏輯閘拖進量子電路，完成五道關卡（總分 50 分）。

整套系統包含三個部分：

- **遊戲網站**（`public/`）：真正的量子電路模擬器（狀態向量，最多 5 個量子位元）、五道關卡、自由實驗室。
- **遊戲伺服器＋資料庫**（`server/`）：用 Node.js 和 SQLite，保存玩家、收集到的邏輯閘、掃描紀錄和過關紀錄。
- **管理後台**（`/admin/`）：要密碼登入，可以看總覽、查票、管理玩家、看排行榜和掃描紀錄、印 QR 卡片。

## 防作弊的設計

- **過關要伺服器驗證**：玩家送出電路後，伺服器會用同一套量子模擬器重新跑一次，確認結果正確、用到的邏輯閘都有收集到，才會記分。在瀏覽器改資料改不到分數。
- **QR 代碼由伺服器驗證**：檢查碼是 `HMAC-SHA256(QGATE_SECRET, 閘名|流水號)`，密語只在伺服器，前端看不到，無法自己編造代碼。
- **頻率限制**：會場 Wi-Fi 通常所有人共用同一個對外 IP，所以每個 IP 的上限放得很寬，開場大家一起打開也不會被擋：
  - 建立玩家：每個 IP 每分鐘 300 人
  - 兌換代碼：每個 IP 每分鐘 600 次，每位玩家每分鐘 30 次
  - 找回進度：每個 IP 每 10 分鐘 60 次

  擋亂猜靠的是另外兩道限制：
  - 錯誤代碼：每個 IP 每分鐘最多 60 次，超過就整個 IP 暫停 1 分鐘
  - 恢復碼：每張票號每 10 分鐘最多試 10 次
  - 後台登入：每個 IP 每 10 分鐘 10 次

  玩家被限制時，遊戲會顯示「現在人有點多」，15 秒後自動重新連線。
- **後台保護**：密碼登入，使用簽章過的 HttpOnly cookie，會改資料的請求還要帶自訂標頭，擋掉跨站請求。

## 需要的環境

- Node.js **22.13 以上**（建議 24）。資料庫用 Node 內建的 `node:sqlite`，**不需要 `npm install`**。

## 本機啟動

1. 第一次使用時，把 `.env.example` 複製成 `.env`，填入 `ADMIN_PASSWORD` 和 `QGATE_SECRET`。這個資料夾裡已經有一份自動產生的 `.env`，可以直接用。
2. 啟動：

```powershell
npm start
```

3. 打開：
   - 遊戲：<http://localhost:8080>
   - 後台：<http://localhost:8080/admin/>，密碼是 `.env` 裡的 `ADMIN_PASSWORD`

資料庫會建立在 `data/qgate.db`。開發時可以用 `npm run dev`，改了伺服器程式會自動重啟。

## 設定（環境變數或 `.env`）

| 變數 | 說明 |
| --- | --- |
| `ADMIN_PASSWORD` | 後台密碼。沒有設定時，伺服器會自動產生一組並在啟動時印出來。 |
| `QGATE_SECRET` | QR 代碼的密語。**印卡片之前就要決定好，之後不要改**，否則已印的卡片會全部失效。沒有設定時，會自動產生並存在資料庫裡。 |
| `PORT` / `HOST` | 埠號（預設 8080）／監聽位址（預設 0.0.0.0）。 |
| `DB_PATH` | 資料庫檔案位置（預設 `data/qgate.db`）。 |
| `TRUST_PROXY` | 前面有一層反向代理（Coolify、Nginx、雲端平台）時設為 `1`；走 Cloudflare 代理（橘色雲）時設為 `cloudflare`。頻率限制才拿得到玩家真正的 IP，cookie 也才會加上 Secure。 |
| `UNLOCK_ALL` | 測試用，設為 `1` 時所有玩家直接擁有全部邏輯閘。 |

遊戲本身的設定（標題、可收集的邏輯閘、實驗室上限、年會日期地點）在 `public/js/config.js`。

## 管理後台能做什麼

- **總覽**：玩家數、10 分鐘內活躍人數、五關全破人數、平均分數、掃描次數、無效掃描次數、各關過關人數、各種邏輯閘的收集人數。每 10 秒自動更新。
- **查票**：輸入玩家闖關卡上的票號，馬上看到資料庫裡的正確分數，發獎品時核對用。
- **玩家**：搜尋暱稱或票號。點開可以看每一關的過關時間和電路，也能：
  - 補登或取消過關（例如玩家手機壞了）
  - 給予或收回邏輯閘
  - 改暱稱、刪除玩家
  - 看恢復碼，幫玩家換手機
- **排行榜**：同分時，比較早拿到該分數的人排前面。有「全螢幕投影」可以投在會場大螢幕。
- **掃描紀錄**：每一次掃描或輸入代碼都有紀錄，可以只看無效的，抓亂猜代碼的人。
- **印卡片**：伺服器產生代碼，前端畫出 QR Code，A4 每列 3 張。
- **匯出／備份**：匯出所有玩家的 CSV（Excel 可以直接開），或下載一份完整的資料庫備份檔。
- **答案**：五關的標準答案。

## 玩家換手機

每位玩家有一組**票號**（印在闖關卡上）和 **6 位數恢復碼**。在首頁按「換手機找回進度」，輸入兩組號碼就能在別支手機或別的瀏覽器接著玩。這也解決了用 LINE 掃描時，網頁開在 LINE 內建瀏覽器的問題。工作人員也能在後台查到恢復碼。

會場網路不穩時，遊戲會先用手機裡的資料繼續玩，過關紀錄暫存在手機，恢復連線後自動上傳。兌換 QR 代碼一定要連得上伺服器。

## 部署

伺服器需要**能長期保存檔案的磁碟**放資料庫（`data/` 或 `DB_PATH`），否則重新部署時資料會消失。可以選：

- **自己的主機／VPS**：安裝 Node.js 24，設定 `.env`，用 `npm start`（建議配合 pm2 或 systemd 常駐），前面放 Nginx 或 Caddy 提供 HTTPS，並設定 `TRUST_PROXY=1`。
- **Docker**：已附 `Dockerfile`，資料庫在容器內的 `/data`，一定要掛載磁碟：

```powershell
docker build -t qgate .
```

```powershell
docker run -d -p 8080:8080 -v qgate-data:/data -e ADMIN_PASSWORD=你的密碼 -e QGATE_SECRET=你的密語 -e TRUST_PROXY=1 qgate
```

- **雲端平台**（Zeabur、Railway、Fly.io、Render 等）：用 Dockerfile 部署，並在平台上加一個掛載到 `/data` 的永久磁碟（Volume），環境變數照上表設定。

上線後的檢查清單：

1. 一定要用 **HTTPS**，手機相機才能在網頁裡啟動。
2. 先設定好 `QGATE_SECRET`，再到後台「印卡片」，網址填正式網址。
3. 活動中可以隨時在後台下載資料庫備份。活動結束後匯出 CSV 留存。

## API 一覽

| 方法與路徑 | 用途 |
| --- | --- |
| `POST /api/players` | 建立玩家（回傳玩家 ID、票號、恢復碼） |
| `GET /api/me`、`PATCH /api/me` | 讀取玩家狀態、改暱稱（標頭 `X-Player-Id`） |
| `POST /api/redeem` | 兌換 QR 代碼 |
| `POST /api/complete` | 送出過關電路，伺服器重新模擬驗證 |
| `POST /api/restore` | 用票號＋恢復碼找回進度 |
| `/api/admin/*` | 後台：login、stats、players、lookup、leaderboard、scans、tokens、export.csv、backup.db |

## 檔案結構

```
server/
  server.js    HTTP 伺服器、API、後台登入、靜態檔案
  db.js        SQLite 資料表與查詢
  game.js      載入前端同一份模擬器，驗證過關電路
  tokens.js    QR 代碼（HMAC 檢查碼）
public/        對外公開的網站（伺服器只開放這個資料夾）
  index.html   遊戲
  admin/       管理後台
  js/          遊戲程式（quantum.js 模擬器、levels.js 關卡、store.js 與伺服器同步……）
  css/         樣式
  assets/brand QRACON 2026 字標、薛丁格的貓、網站圖示
data/          資料庫（不要提交到 git）
.env           本機設定（不要提交到 git）
```

## 視覺風格

視覺沿用 QRACON 2026 官網的設計系統（[github.com/QRACON-tw/2026](https://github.com/QRACON-tw/2026) 的 `docs/01-design-system.md` 與 `src/styles/tokens.css`）：

- **顏色**：全站沒有任何彩色，只用墨 `#000`、紙 `#D9D9D9`、白 `#FFF`。CSS 變數名稱和官網的 `tokens.css` 一致，官網改色時可以直接對照。
- **字型**：Noto Sans TC（標題用 900）與 Barlow Condensed（數字、英文標籤）。
- **元素**：
  - 車票：首頁資訊卡、闖關卡
  - 路線圖：五道關卡
  - 長方形戳章：已過關
  - 票價表式的表格
  - 雙狹縫干涉網點：首頁背景
- **振幅的相位**：因為不能用顏色，改用圖樣區分。實心長條代表正，斜線長條代表負，灰色代表其他相位。
- **圖檔**：`public/assets/brand/` 裡的字標、躍起的貓和網站圖示是從官網 repo 複製來的原檔；網頁實際載入的是縮小過的 `.webp`。
