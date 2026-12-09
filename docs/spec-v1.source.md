# 量子邏輯閘島：大地遊戲整合規格

- 版本：qgate-integration-v1（2026-12-09）
- 來源：MJ-Chang/qracon-quantum-gate-game（作者 kindle1126，團隊成員，依團隊要求整合）
- 決議紀錄：Qracon_Orienteering/PROJECT-MAP.md「量子邏輯閘遊戲整合決議」

## 1. 目標與範圍

把原作（Node.js＋SQLite、獨立票號帳號）改包成大地遊戲的一座島：
- 會眾可自由遊玩；身分、資料庫、QXP 帳本全部沿用大地遊戲。
- 後端以 Go 重寫，放在本 repo（QRACON-tw/Qracon2026_QuantumGate），獨立部署成一個容器。
- 前端放在大地遊戲同一網址底下，取代既有外框頁 `/2026/orienteering/games/logic-gates/`。

不在範圍：原作的票號、恢復碼、暱稱、排行榜、獨立後台密碼、SQLite 備份下載。

## 2. 身分

- 前端沿用大地遊戲的 session token（`readToken()`，sessionStorage／工作人員 localStorage），以 `Authorization: Bearer` 送出。
- Go 服務直接讀同一套 Redis／Postgres 驗證（唯讀）：Redis key `qracon:auth:session:<hex(sha256(token))>` → user_id，再查 `users` 確認存在。金鑰推導須與 `server/internal/auth/auth.go` `sessionRedisKey` 完全一致，並以測試向量鎖定。
- 允許角色：attendee、worker、admin（工作人員也能玩，但 QXP 規則與大地遊戲其他島一致：工作人員帳號不計分——見 §5）。
- 未登入：顯示「請先回到地圖，感應吊牌登入後再來玩」，不提供匿名遊玩。

## 3. 資料庫（大地遊戲 Postgres，獨立 schema `qgate`）

```
qgate.collections (user_id TEXT REFERENCES users(id), gate TEXT, source TEXT CHECK (source IN ('card','staff-card','unlock-all')), created_at TIMESTAMPTZ, PRIMARY KEY (user_id, gate))
qgate.scans       (id BIGSERIAL, user_id TEXT, raw TEXT, token TEXT, gate TEXT, ok BOOLEAN, ip INET, created_at TIMESTAMPTZ)
qgate.completions (user_id TEXT REFERENCES users(id), level INT, points INT, circuit JSONB, created_at TIMESTAMPTZ, PRIMARY KEY (user_id, level))
qgate.settings    (key TEXT PRIMARY KEY, value JSONB)   -- qr_secret、unlock_all
```
- migration 由本 repo 管理（`migrations/qgate_NNN_*.sql`），只建立／修改 `qgate` schema；對 public schema 只做 §5 的 scoring_rules 新增。
- 服務使用專屬 DB 角色：`qgate` schema 讀寫；public 只能 SELECT users、INSERT score_events、SELECT score_events。

## 4. 邏輯閘取得（A 為預設，可切 B）

- A：掃實體 QR 卡。代碼格式與 HMAC 檢查碼沿用原作 `tokens.js`（`閘名-流水號-檢查碼`、32 字元表、HMAC-SHA256 前 4 碼、`ALL` 為工作人員萬用卡）；secret 存 `qgate.settings.qr_secret`，舊卡在 secret 不變下仍有效。
- B：`qgate.settings.unlock_all = true` 時，所有關卡視為已擁有全部邏輯閘；前端隱藏掃卡要求。切換即時生效、不需重新部署。
- 頻率限制沿用原作數值（redeem：每 IP 600/分、每人 30/分；錯誤代碼每 IP 60/分；complete：每人 40/分），計數存 Redis（`qgate:rl:*`）。

## 5. 計分（QXP）

- 新增 scoring_rule `game_quantum_gate`（名稱「量子邏輯閘」），type 同既有遊戲島。
- 過關時在同一交易內：
  1. `INSERT qgate.completions … ON CONFLICT DO NOTHING`；
  2. 若為新紀錄，寫入 `score_events`（points = 該關分數，dedupe_key `qgate:level:<user>:<level>`）；
  3. 若為此人第一筆過關，再寫一筆 5 QXP（dedupe_key `qgate:first:<user>`）。
- 關卡分數 5/5/10/10/20，總計 50＋首次 5＝上限 55。
- 是否計分與其他島一致：沿用大地遊戲計分截止時間與帳號資格（工作人員、截止後只記 completions 不寫 score_events）。實作時以大地遊戲既有判斷為準，不另立規則。
- 舊規則 `game_logic_gates` 與外框頁 `/api/games/game-logic-gates` 停用；若已有分數保留不刪。
- 開放時間沿用 `config.games.online_open_at`，開放前顯示開放時間。

## 6. 過關驗證

- Go 移植原作量子模擬器與關卡定義（`quantum.js`、`gates.js`、`levels.js` 的 checkLevel、`game.js` 的 cleanCircuit／verify）。
- 前端仍用原 JS 模擬器即時顯示；伺服器結果為準。
- 一致性：以原 JS 產生測試向量（每關正確解、常見錯解、所有閘的單位元／雙位元結果），Go 測試逐一比對，浮點容差與原作相同。

## 7. API（掛在大地遊戲 API 網域 `/api/qgate/*`，由 NAS 反向代理轉給本服務）

| 方法 | 路徑 | 說明 |
|---|---|---|
| GET | `/api/qgate/me` | 擁有的閘、過關紀錄、unlockAll、open/openAt、本島已得 QXP |
| POST | `/api/qgate/redeem` | `{code}` → 新解鎖的閘 |
| POST | `/api/qgate/complete` | `{level, circuit}` → `{isNew, points, qxpAwarded}` |
| GET | `/api/qgate/admin/stats` | admin 角色：玩家數、各關過關數、掃描數 |
| POST | `/api/qgate/admin/tokens` | admin：產生 QR 代碼（印卡用） |
| PUT | `/api/qgate/admin/unlock-all` | admin：切換 A/B |

錯誤格式沿用大地遊戲 `{"error":"code"}`；CORS 與快取標頭與大地遊戲 API 相同（private, no-store）。

## 8. 前端

- 網址：`/2026/orienteering/games/logic-gates/`（取代既有外框頁）。本 repo 的 `public/` 在大地遊戲建置時複製進該路徑（建置腳本或 CI 從本 repo 取指定 commit）。
- 頁首換成大地遊戲樣式：「← 地圖」／QRACON 2026 ORIENTEERING／「本島 QXP n / 55」。
- 島內保留原作視覺（大標題、車票、站牌、蓋章、電路編輯器、自由實驗室）。
- 移除：票號、恢復碼、換手機找回進度、暱稱、`閘關票 No.`。
- 過關蓋章時同時顯示大地遊戲樣式的「+N QXP」提示。
- 地圖島嶼視窗加「進入遊戲」，以島嶼視窗的轉場進入。回地圖時島嶼依進度上色。
- 進度以伺服器為準；localStorage 只存電路草稿與已看過說明。

## 9. 後台

- 不另設密碼；在大地遊戲 `/admin/` 加「量子邏輯閘」區塊（admin 角色）：統計、產生 QR 代碼、A/B 開關。

## 10. 部署

- 本 repo 產出 Docker 映像，在 NAS compose 與大地遊戲 API 同網路；NPM 將 `/api/qgate/` 轉到本服務。
- 環境變數：`DATABASE_URL`（qgate 專屬角色）、`REDIS_URL`、`LISTEN_ADDR`、`TRUST_PROXY`。

## 11. 驗收

- Go：`go test ./...`（模擬器一致性向量、計分交易冪等、token HMAC 相容、session key 推導）。
- 整合：NAS 預覽環境以測試帳號跑完「掃卡 → 過五關 → QXP 55」與「unlock_all → 直接過關」，重複過關 QXP 不增加。
- 前端：390×844 截圖檢視首頁、關卡、過關提示、未登入、未開放。
