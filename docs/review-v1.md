# v1 審查處置（source qgate-integration-v1 / 373acd6504eb0c385657932ba6cb14b64925044743b4c336a72fba5ededf5164）

審查者：standers-claude-spec-reviewer（Sonnet high，唯讀一輪），24 項。

| # | 等級 | 處置 |
|---|---|---|
| 1 | 阻擋 | 採納：權限補 config/scoring_rules/participation_logs，改 advisory lock（§4.3） |
| 2 | 阻擋 | 採納：取結算 shared lock 727241026114（§6） |
| 3 | 阻擋 | 採納：精確驗證步驟＋向量＋契約測試（§2） |
| 4 | 阻擋 | 採納預設＝與現況一致，待使用者確認（§3 ⚠） |
| 5 | 阻擋 | 採納：寫 participation_logs 並列大地遊戲修改清單（§6.7、§10） |
| 6 | 阻擋 | 採納：scoring_rules 移到大地遊戲 033；qgate 獨立帳本；兩個 DB 角色（§4） |
| 7 | 阻擋 | 採納：改 POST；照搬 Origin 規則；補 CORS_ALLOWED_ORIGINS（§8、§11） |
| 8 | 重要 | 採納：交易細節寫死（§6） |
| 9 | 重要 | 採納：契約測試、PROJECT-MAP 記錄耦合（§2.6） |
| 10 | 重要 | 採納：沿用 allows 語意；qgate.audit（§2.5、§4.1） |
| 11 | 重要 | 採納：每人錯誤上限、異常卡、ALL 卡應變、secret 不進 repo（§5） |
| 12 | 重要 | 採納：逐點相容與向量（§5） |
| 13 | 重要 | 採納：門檻向量、限制、本體上限、UX（§7） |
| 14 | 重要 | 採納：限流細節、fail-closed、TRUSTED_PROXY_CIDRS、IP 雜湊（§8、§4.1） |
| 15 | 重要 | 採納：vendor、CSP、innerHTML 檢查（§9） |
| 16 | 重要 | 採納：契約表與錯誤碼、離線佇列規則（§8） |
| 17–24 | 建議 | 採納（unlock-all 不寫列、settings 稽核欄位、/me 用量可接受、網址對齊 games/logic-gates、鎖 commit、scans 截斷與保留、health/回滾、驗收補強） |
