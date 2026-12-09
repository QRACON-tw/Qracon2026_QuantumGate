-- qgate schema (spec qgate-integration-v3 §4.1). Requires the orienteering
-- schema (users, config, scoring_rules, score_events, participation_logs).
-- Schema qgate is created by deploy/roles.sql (owned by qgate_migrator).

CREATE TABLE qgate.collections (
    user_id TEXT NOT NULL REFERENCES public.users(id),
    gate TEXT NOT NULL,
    source TEXT NOT NULL CHECK (source IN ('card', 'staff-card')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (user_id, gate)
);

CREATE TABLE qgate.scans (
    id BIGSERIAL PRIMARY KEY,
    user_id TEXT NOT NULL,
    raw TEXT NOT NULL CHECK (length(raw) <= 300),
    token TEXT,
    gate TEXT,
    ok BOOLEAN NOT NULL,
    ip_hash TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX idx_qgate_scans_token ON qgate.scans (token) WHERE ok;
CREATE INDEX idx_qgate_scans_user ON qgate.scans (user_id, token);

CREATE TABLE qgate.completions (
    user_id TEXT NOT NULL REFERENCES public.users(id),
    level INT NOT NULL,
    points INT NOT NULL,
    circuit JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (user_id, level)
);

CREATE TABLE qgate.settings (
    key TEXT PRIMARY KEY,
    value JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_by TEXT
);

CREATE TABLE qgate.audit (
    id BIGSERIAL PRIMARY KEY,
    actor_id TEXT,
    action TEXT NOT NULL,
    before JSONB,
    after JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
