# 量子邏輯閘島：大地遊戲整合規格

- 版本：qgate-integration-v2（2026-12-09）；修訂自 v1（sha256 373acd65…f5164），處置見 `review-v1.md`
- 來源：MJ-Chang/qracon-quantum-gate-game（作者 kindle1126，團隊成員，依團隊要求整合）
- 決議紀錄：Qracon_Orienteering/PROJECT-MAP.md「量子邏輯閘遊戲整合決議」
- 標 ⚠ 者待使用者確認

## 1. 目標與範圍

把原作（Node.js＋SQLite、獨立票號帳號）改包成大地遊戲的一座島：
- 會眾可自由遊玩；身分、資料庫、QXP 帳本沿用大地遊戲。
- 後端以 Go 重寫，放在本 repo（QRACON-tw/Qracon2026_QuantumGate，public），獨立容器。
- 前端在 `/2026/orienteering/games/logic-gates/`，取代大地遊戲既有外框頁（島 id 沿用 `game-logic-gates`）。

不在範圍：原作票號、恢復碼、暱稱、排行榜、獨立後台密碼、SQLite 備份。

## 2. 身分（複製大地遊戲 `auth.Authenticate` 的唯讀版本）

1. 取 `Authorization: Bearer <token>`；token 須為 base64 RawURLEncoding 且解碼後正好 32 bytes，否則 401。
2. Redis key = `"qracon:auth:session:" + hex(sha256(token 字串的 UTF-8 位元組))`（對文字雜湊，不是對解碼後位元組）。`REDIS_URL` 的 DB index 必須與大地遊戲相同。
3. Redis 回 Nil → 401；其他錯誤 → 503 `authentication_unavailable`。
4. 查 `users`：須 `status='active'` 且 `role IN ('attendee','worker','admin')`，否則 401（qgate 不刪 session）。同時讀 `cardinality(teams)>0`（Crew）、`is_super`。
5. 管理權限沿用大地遊戲 `Principal.allows` 語意：role=admin、Crew 或 Super 皆可進 `/api/qgate/admin/*`。
6. 契約測試：固定 token→key 測試向量；CI 以鎖定的大地遊戲 commit 簽發真實 session 後通過 qgate 驗證。PROJECT-MAP 記錄此耦合，任一邊改 auth 須同步。

## 3. 遊玩與計分資格 ⚠

- role=attendee（含 Crew）：可玩、計 QXP（與現行一致；Crew 仍不進抽獎，由抽獎端既有規則處理）。
- role=worker／admin：可玩、記 completions，不寫 score_events；回應 `qxpAwarded:0`，頁首改顯示「工作人員帳號不計 QXP」。

## 4. 資料庫

### 4.1 schema `qgate`（本 repo migration）
```
qgate.collections (user_id TEXT REFERENCES users(id), gate TEXT, source TEXT CHECK (source IN ('card','staff-card')), created_at TIMESTAMPTZ, PRIMARY KEY (user_id, gate))
qgate.scans       (id BIGSERIAL, user_id TEXT, raw TEXT CHECK (length(raw)<=300), token TEXT, gate TEXT, ok BOOLEAN, ip_hash TEXT, created_at TIMESTAMPTZ)
qgate.completions (user_id TEXT REFERENCES users(id), level INT, points INT, circuit JSONB, created_at TIMESTAMPTZ, PRIMARY KEY (user_id, level))
qgate.settings    (key TEXT PRIMARY KEY, value JSONB, updated_at TIMESTAMPTZ, updated_by TEXT)   -- qr_secret、unlock_all
qgate.audit       (id BIGSERIAL, actor_id TEXT, action TEXT, before JSONB, after JSONB, created_at TIMESTAMPTZ)
qgate.schema_migrations (version TEXT PRIMARY KEY, applied_at TIMESTAMPTZ)
```
- scans 只存 IP 的 HMAC 雜湊；活動結束 30 天後清除 scans。
- qgate migration 使用獨立帳本與獨立 advisory lock key，不碰 `qracon_schema_migrations`。
- 先決條件：大地遊戲 schema（users、scoring_rules、config、score_events、participation_logs）已存在。
- `qr_secret` 由部署時腳本隨機產生寫入，不得有預設值、不得進 repo。

### 4.2 大地遊戲端 migration（在 Orienteering repo）
- 新增 `033_quantum_gate.sql`：`INSERT INTO scoring_rules (id,label,points,category) VALUES ('game_quantum_gate','量子邏輯閘',5,'physical') ON CONFLICT DO NOTHING`。

### 4.3 DB 角色
- `qgate_migrator`：擁有 schema `qgate`（DDL）。
- `qgate_app`（DATABASE_URL）：qgate 全部表 DML；public 只有 SELECT users、config、scoring_rules、score_events，INSERT score_events、participation_logs。
- 同一人併發以 `pg_advisory_xact_lock(hashtextextended('qgate:'||user_id,0))` 序列化，不鎖 users。

## 5. 邏輯閘取得（預設 A，可切 B）

- A：掃 QR 卡，代碼與原作 `tokens.js` 逐點相容：
  - 字元表 `23456789ABCDEFGHJKLMNPQRSTUVWXYZ`，tag = HMAC-SHA256(secret, `閘|序號`) 前 4 bytes 各 `%32`。
  - 序號以 parseInt 後補到至少 2 位（`001`→`01`，`100` 保持）；輸入先轉大寫、去空白與底線；網址型取 `[?&#]g=` 之值；長度上限 300。
  - 比對用 `subtle.ConstantTimeCompare`；閘須屬 COLLECTIBLE 13 種或 `ALL`（`ALL`→source `staff-card`，其他 `card`）。
  - 以 JS 產生的向量（前導零、三位序號、網址、大小寫、錯誤碼）做 Go 測試。
- B：`qgate.settings.unlock_all=true` 時視為擁有全部閘（不寫 collections），前端隱藏掃卡。切回 A 時既有過關紀錄維持有效。B 模式下人人可得 55 屬預期。切換寫 `qgate.audit`。
- 卡片安全：
  - 每人錯誤代碼每小時上限 30 次，超過鎖該帳號兌換 1 小時；保留每 IP 60/分。
  - 每張卡（閘＋序號）兌換人數記錄於 scans，後台顯示異常卡。
  - `ALL` 卡序號由後台管控；洩漏應變＝人工更換 `qr_secret`（所有舊卡失效，需重印），寫入 README 操作流程。

## 6. 計分交易（POST complete）

同一交易：
1. `pg_advisory_xact_lock_shared(727241026114)`（＝大地遊戲 `scoring.SettlementLockKey`，程式註解標明須同步）。
2. 個人 advisory lock（§4.3）。
3. 讀 `clock_timestamp()`、`config.games.online_open_at`、`config.scoring.cutoff_at`；`now < open_at` → 403 `game_not_open`。
4. 伺服器驗證電路（§7），失敗 → 422。
5. `INSERT qgate.completions … ON CONFLICT DO NOTHING`；非新紀錄 → 回 `isNew:false, qxpAwarded:0`。
6. 新紀錄且具計分資格（§3）且 `now < cutoff`：
   - score_events：rule `game_quantum_gate`、points＝關卡分數、`dedupe_key='qgate:level:<user>:<level>'`、ref_type `qgate`、ref_id `<level>`、slot_id `game-logic-gates`、`created_at=occurred_at=now`、id `gen_random_uuid()::text`。
   - 首次獎勵：同上，points 5、`dedupe_key='qgate:first:<user>'`、ref_id `first`，`ON CONFLICT (dedupe_key) DO NOTHING`（冪等，不以 count 判斷）。
7. 寫 participation_logs（target `game-logic-gates`，action `complete`，points＝本次實得，actor_id＝user）供地圖上色、領獎卡、活動紀錄沿用。
- 關卡分數 5/5/10/10/20，上限 55。
- 「本島已得 QXP」＝`SUM(points) FROM score_events WHERE user_id=$1 AND rule_id='game_quantum_gate' AND status='posted'`。
- 事件被作廢後 dedupe_key 仍佔位、不重發，屬預期。

## 7. 過關驗證

- Go 移植 `quantum.js`、`gates.js`、`levels.js`（checkLevel）、`game.js`（cleanCircuit／verify）。
- 保留限制：gates ≤60、col／wire 範圍、同欄重疊、param 為有限數（拒絕 NaN/Infinity）、請求本體 ≤16 KiB。
- 一致性向量由原 JS 產生：每關正解、常見錯解、所有閘、RX/RY/RZ 角度掃描貼近門檻（tv<0.005、fidelity>0.999、1e-9）。伺服器為準；前端過但伺服器不過時顯示「伺服器驗證未通過，請再檢查電路」。

## 8. API（`/api/qgate/*`，NAS 反向代理轉本服務）

| 方法 | 路徑 | 請求 | 回應 |
|---|---|---|---|
| GET | `/api/qgate/me` | — | `{gates:[…], completions:[{level,points,at}], unlockAll, open, openAt, qxp, qxpMax:55, scoring:bool}` |
| POST | `/api/qgate/redeem` | `{code}` | `{gate, gates:[…], newly:[…], dup}` |
| POST | `/api/qgate/complete` | `{level, circuit}` | `{isNew, points, qxpAwarded}` |
| GET | `/api/qgate/admin/stats` | — | 玩家數、各關過關數、掃描數、異常卡 |
| POST | `/api/qgate/admin/tokens` | `{gate, from, count}` | `{tokens:[…]}` |
| POST | `/api/qgate/admin/unlock-all` | `{enabled}` | `{unlockAll}` |
| GET | `/health/live`、`/health/ready` | — | — |

- 錯誤 `{"error":code}`：unauthorized 401、forbidden 403、game_not_open 403、rate_limited 429、invalid_code 422、invalid_level 400、gate_missing 422、circuit_invalid 422、verify_failed 422、authentication_unavailable 503、unavailable 503。
- CORS／Origin 照大地遊戲 `httpapi/origin.go`：白名單 `CORS_ALLOWED_ORIGINS`、寫入無 Origin 或不在白名單一律 403、方法 GET/POST/OPTIONS、`Cache-Control: private, no-store`、`Vary: Origin, Authorization`。
- 頻率限制：Redis 固定視窗，key `qgate:rl:<kind>:<id>`，INCR＋EXPIRE 以 pipeline 原子執行；錯誤碼僅在失敗時計數。Redis 故障 fail-closed 回 503。數值：redeem 每 IP 600/分、每人 30/分；錯誤碼每 IP 60/分、每人 30/時；complete 每人 40/分。
- 客戶端 IP 照搬大地遊戲 `ClientIPResolver`，環境變數 `TRUSTED_PROXY_CIDRS`（須涵蓋 Cloudflare 與 NPM 兩層）。
- 離線重送：前端 pending 佇列保留；complete 冪等。收到 game_not_open／403／422 即丟棄該筆並提示；429／503 稍後重試。

## 9. 前端

- 網址 `/2026/orienteering/games/logic-gates/`；大地遊戲建置時從本 repo **鎖定 commit SHA** 取 `public/`（記錄產物雜湊），不追 main。路徑與 `API_BASE` 改用大地遊戲 base 與 `PUBLIC_API_BASE_URL`。
- 頁首換成大地遊戲樣式：「← 地圖」／QRACON 2026 ORIENTEERING／「本島 QXP n / 55」。
- 島內保留原作視覺；移除票號、恢復碼、換手機、暱稱、`閘關票 No.`。
- 過關蓋章時同時顯示「+N QXP」。
- 地圖島嶼視窗加「進入遊戲」；島狀態沿用 participation_logs，地圖端不需改資料來源。
- 安全：jsQR 與字型自行託管並鎖版本；頁面 CSP 禁外部 script；上線前逐一檢查 innerHTML，插入伺服器或使用者字串者一律轉義；`Permissions-Policy: camera=(self)`。
- 進度以伺服器為準；localStorage 只存電路草稿與已讀說明。

## 10. 大地遊戲端修改清單

- `server/internal/checkins/online_games.go`：移除 `game-logic-gates`（舊 `/api/games/game-logic-gates` 停用）。
- `participation.go` `gameRules`、`participate.ts:14`、`app.ts:1623`：移除工作人員登錄邏輯閘（避免雙重計分）。
- `app.ts:245` 線上遊玩連結改指新頁；`map-islands.ts` 島嶼視窗加「進入遊戲」。
- `src/pages/games/logic-gates/index.astro`、`online-game.ts`：由新前端取代。
- `activity_admin.go` deleteActivity：新增 `qgate` 類型，作廢（非刪除）對應 score_events 並刪 completions。
- `lottery_claim.go`、`activity_admin.go` 名稱：沿用 participation_logs，無需改。
- 舊規則 `game_logic_gates` 已有分數保留不刪。
- `/api/me/activity`、recap：沿用 participation_logs 顯示。

## 11. 部署與回滾

- 本 repo 產出 Docker 映像，NAS compose 與大地遊戲 API 同網路；NPM 將 `/api/qgate/` 轉本服務。
- 環境變數：`DATABASE_URL`（qgate_app）、`MIGRATE_DATABASE_URL`（qgate_migrator）、`REDIS_URL`、`LISTEN_ADDR`、`CORS_ALLOWED_ORIGINS`、`TRUSTED_PROXY_CIDRS`、`IP_HASH_KEY`。TLS 與優雅關機沿用大地遊戲 deploy 文件。
- 回滾：移除 NPM `/api/qgate/` 規則、大地遊戲回復舊外框頁與 `onlineGames`。

## 12. 驗收

- Go 單元：模擬器向量、token 向量、session key 向量、計分冪等（併發兩關只給一次首次獎勵）。
- 整合（NAS 預覽）：
  - 掃卡 → 過五關 → 55 QXP；重複過關不增加。
  - unlock_all → 直接過關。
  - worker／admin 過關不寫 score_events。
  - 開放前 403、截止後只記 completions。
  - 結算排他鎖期間 complete 等待。
  - Redis／DB 故障回 503。
  - OPTIONS 預檢、無 Origin 寫入被擋。
  - 大地遊戲真實 session 通過驗證。
- 前端 390×844 截圖：首頁、關卡、過關提示、未登入、未開放、工作人員帳號。
