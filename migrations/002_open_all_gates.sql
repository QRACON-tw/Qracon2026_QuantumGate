-- 活動直接開放全部邏輯閘，不再需要先收集卡片。
-- 之後仍可從後台「全部解鎖」開關關回去（migration 只會跑一次）。
INSERT INTO qgate.settings(key, value, updated_by)
VALUES ('unlock_all', 'true'::jsonb, 'migration:002')
ON CONFLICT (key) DO UPDATE SET value = 'true'::jsonb, updated_at = clock_timestamp(), updated_by = 'migration:002';
