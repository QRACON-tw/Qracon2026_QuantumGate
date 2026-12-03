'use strict';
/* ===========================================================
 * 資料庫（SQLite，使用 Node 內建的 node:sqlite，不需安裝套件）
 *   players      玩家（票號、恢復碼、暱稱）
 *   collections  玩家收集到的邏輯閘
 *   scans        每一次掃描／輸入代碼的紀錄（含無效的）
 *   completions  過關紀錄（含過關時的電路）
 *   settings     伺服器設定（QR 密語、後台工作階段金鑰）
 * =========================================================== */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS players (
  id         TEXT PRIMARY KEY,
  ticket_no  TEXT NOT NULL UNIQUE,
  pin        TEXT NOT NULL,
  nick       TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  last_seen  INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS collections (
  player_id  TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  gate       TEXT NOT NULL,
  source     TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (player_id, gate)
);
CREATE TABLE IF NOT EXISTS scans (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  player_id  TEXT REFERENCES players(id) ON DELETE CASCADE,
  raw        TEXT NOT NULL,
  token      TEXT,
  gate       TEXT,
  ok         INTEGER NOT NULL,
  ip         TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS completions (
  player_id  TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  level      INTEGER NOT NULL,
  points     INTEGER NOT NULL,
  circuit    TEXT,
  source     TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (player_id, level)
);
CREATE INDEX IF NOT EXISTS idx_scans_time ON scans(created_at);
CREATE INDEX IF NOT EXISTS idx_scans_player ON scans(player_id);
CREATE INDEX IF NOT EXISTS idx_completions_time ON completions(created_at);
`;

/* 玩家排名用的彙總欄位 */
const AGG = `
  COALESCE((SELECT SUM(points) FROM completions c WHERE c.player_id = p.id), 0) AS score,
  (SELECT COUNT(*) FROM completions c WHERE c.player_id = p.id) AS levels,
  (SELECT group_concat(level) FROM completions c WHERE c.player_id = p.id) AS level_list,
  (SELECT MAX(created_at) FROM completions c WHERE c.player_id = p.id) AS last_clear,
  (SELECT COUNT(*) FROM collections g WHERE g.player_id = p.id) AS gates`;

function openDb(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);

  const q = sql => db.prepare(sql);
  const st = {
    getSetting: q('SELECT value FROM settings WHERE key = ?'),
    putSetting: q('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'),
    insPlayer: q('INSERT INTO players (id, ticket_no, pin, nick, created_at, last_seen) VALUES (?, ?, ?, \'\', ?, ?)'),
    ticketTaken: q('SELECT 1 FROM players WHERE ticket_no = ?'),
    player: q('SELECT * FROM players WHERE id = ?'),
    byTicket: q('SELECT * FROM players WHERE ticket_no = ?'),
    touch: q('UPDATE players SET last_seen = ? WHERE id = ?'),
    setNick: q('UPDATE players SET nick = ? WHERE id = ?'),
    delPlayer: q('DELETE FROM players WHERE id = ?'),
    gates: q('SELECT gate, source, created_at FROM collections WHERE player_id = ? ORDER BY created_at'),
    addGate: q('INSERT OR IGNORE INTO collections (player_id, gate, source, created_at) VALUES (?, ?, ?, ?)'),
    delGate: q('DELETE FROM collections WHERE player_id = ? AND gate = ?'),
    comps: q('SELECT level, points, circuit, source, created_at FROM completions WHERE player_id = ? ORDER BY level'),
    addComp: q('INSERT OR IGNORE INTO completions (player_id, level, points, circuit, source, created_at) VALUES (?, ?, ?, ?, ?, ?)'),
    delComp: q('DELETE FROM completions WHERE player_id = ? AND level = ?'),
    logScan: q('INSERT INTO scans (player_id, raw, token, gate, ok, ip, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'),
    scannedOk: q('SELECT 1 FROM scans WHERE player_id = ? AND token = ? AND ok = 1 LIMIT 1'),
    playerScans: q('SELECT raw, token, gate, ok, created_at FROM scans WHERE player_id = ? ORDER BY id DESC LIMIT 50'),
    recentScans: q(`SELECT s.id, s.raw, s.token, s.gate, s.ok, s.ip, s.created_at, p.id AS player_id, p.ticket_no, p.nick
                    FROM scans s LEFT JOIN players p ON p.id = s.player_id
                    WHERE (? = 0 OR s.ok = 0) ORDER BY s.id DESC LIMIT ?`),
    list: q(`SELECT p.id, p.ticket_no, p.nick, p.created_at, p.last_seen, ${AGG} FROM players p
             WHERE ($qs = '' OR p.nick LIKE $like OR p.ticket_no LIKE $like)
             ORDER BY score DESC, last_clear ASC NULLS LAST, p.created_at ASC LIMIT $limit OFFSET $offset`),
    count: q(`SELECT COUNT(*) AS n FROM players p WHERE ($qs = '' OR p.nick LIKE $like OR p.ticket_no LIKE $like)`),
    board: q(`SELECT * FROM (SELECT p.id, p.ticket_no, p.nick, ${AGG} FROM players p) WHERE score > 0
              ORDER BY score DESC, last_clear ASC LIMIT ?`),
    all: q(`SELECT p.*, ${AGG} FROM players p ORDER BY score DESC, last_clear ASC NULLS LAST`)
  };

  const tx = fn => {
    db.exec('BEGIN IMMEDIATE');
    try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
  };

  const api = {
    raw: db,

    /* 讀設定；沒有的話用 make() 產生並存起來 */
    setting(key, make) {
      const row = st.getSetting.get(key);
      if (row) return row.value;
      const v = make();
      st.putSetting.run(key, v);
      return v;
    },

    createPlayer() {
      const now = Date.now(), id = crypto.randomUUID();
      const count = st.count.get({ qs: '', like: '' }).n;
      let digits = count > 8000 ? 5 : 4, tries = 0, ticket;
      // 號碼快用完時（例如有人用程式大量建立玩家）每抽 20 次就多一位數，不會卡在找空號的迴圈裡
      do {
        if (++tries % 20 === 0) digits++;
        ticket = String(crypto.randomInt(10 ** (digits - 1), 10 ** digits));
      } while (st.ticketTaken.get(ticket));
      const pin = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
      st.insPlayer.run(id, ticket, pin, now, now);
      return st.player.get(id);
    },
    player: id => st.player.get(id) || null,
    playerByTicket: t => st.byTicket.get(String(t)) || null,
    touch: id => st.touch.run(Date.now(), id),
    setNick: (id, nick) => st.setNick.run(nick, id),
    deletePlayer: id => st.delPlayer.run(id).changes > 0,

    gates: id => st.gates.all(id),
    gateSet: id => new Set(st.gates.all(id).map(r => r.gate)),
    addGate: (id, gate, source) => st.addGate.run(id, gate, source, Date.now()).changes > 0,
    removeGate: (id, gate) => st.delGate.run(id, gate).changes > 0,

    completions: id => st.comps.all(id),
    addCompletion: (id, level, points, circuit, source) =>
      st.addComp.run(id, level, points, circuit == null ? null : JSON.stringify(circuit), source, Date.now()).changes > 0,
    removeCompletion: (id, level) => st.delComp.run(id, level).changes > 0,

    logScan: (id, raw, token, gate, ok, ip) => st.logScan.run(id, String(raw).slice(0, 300), token, gate, ok ? 1 : 0, ip || null, Date.now()),
    scannedBefore: (id, token) => !!st.scannedOk.get(id, token),
    playerScans: id => st.playerScans.all(id),
    recentScans: (limit, invalidOnly) => st.recentScans.all(invalidOnly ? 1 : 0, limit),

    listPlayers(qs, limit, offset) {
      const like = qs ? '%' + qs.replace(/[%_]/g, '') + '%' : '';
      return { total: st.count.get({ qs: qs || '', like }).n, rows: st.list.all({ qs: qs || '', like, limit, offset }) };
    },
    leaderboard: limit => st.board.all(limit),
    allPlayers: () => st.all.all(),

    stats() {
      const now = Date.now();
      const one = sql => db.prepare(sql).get();
      return {
        players: one('SELECT COUNT(*) AS n FROM players').n,
        active10m: db.prepare('SELECT COUNT(*) AS n FROM players WHERE last_seen > ?').get(now - 600000).n,
        collectors: one('SELECT COUNT(DISTINCT player_id) AS n FROM collections').n,
        cleared: one('SELECT COUNT(*) AS n FROM (SELECT player_id FROM completions GROUP BY player_id HAVING COUNT(*) >= 5)').n,
        avgScore: one(`SELECT ROUND(AVG(s), 1) AS a FROM (SELECT SUM(points) AS s FROM completions GROUP BY player_id)`).a || 0,
        scans1h: db.prepare('SELECT COUNT(*) AS n FROM scans WHERE created_at > ?').get(now - 3600000).n,
        badScans: one('SELECT COUNT(*) AS n FROM scans WHERE ok = 0').n,
        levels: db.prepare('SELECT level, COUNT(*) AS n FROM completions GROUP BY level').all(),
        gates: db.prepare('SELECT gate, COUNT(*) AS n FROM collections GROUP BY gate').all()
      };
    },

    /* 用 VACUUM INTO 產生一份一致的備份檔 */
    backupTo(file) {
      if (fs.existsSync(file)) fs.unlinkSync(file);
      db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
    },

    tx
  };
  return api;
}

module.exports = { openDb };
