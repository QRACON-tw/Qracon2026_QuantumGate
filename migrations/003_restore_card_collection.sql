-- 還原成「基本邏輯閘（X、H、Z、CNOT）＋會場掃卡片收集其餘」。
-- 002 的本意只是不要開賽時間鎖，不是取消卡片收集。
-- 之後仍可從後台「全部解鎖」開關臨時全開。
INSERT INTO qgate.settings(key, value, updated_by)
VALUES ('unlock_all', 'false'::jsonb, 'migration:003')
ON CONFLICT (key) DO UPDATE SET value = 'false'::jsonb, updated_at = clock_timestamp(), updated_by = 'migration:003';
