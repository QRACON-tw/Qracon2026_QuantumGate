// Package server is the qgate HTTP API (spec qgate-integration-v3 §6–§8).
package server

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"strconv"
	"time"

	"github.com/redis/go-redis/v9"

	"qracon-quantumgate/internal/game"
)

// SettlementLockKey must equal orienteering scoring.SettlementLockKey
// (server/internal/scoring/postgres.go). Settlement takes it exclusively.
const SettlementLockKey int64 = 727241026114

const (
	ruleID     = "game_quantum_gate"
	islandID   = "game-logic-gates"
	maxBody    = 16 << 10
	maxTokens  = 500
	anomalyMin = 30 // distinct players on one card before the admin page flags it
)

// Server holds dependencies; build with fields set, then call Handler.
type Server struct {
	DB             *sql.DB
	Redis          redis.UniversalClient
	AllowedOrigins []string
	TrustedProxies []*net.IPNet
	IPHashKey      []byte
}

// Handler returns the routed API.
func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /health/live", func(w http.ResponseWriter, _ *http.Request) { respond(w, 200, map[string]string{"status": "ok"}) })
	mux.HandleFunc("GET /health/ready", s.ready)
	mux.HandleFunc("GET /api/qgate/me", s.requireAuth(false, s.me))
	mux.HandleFunc("POST /api/qgate/redeem", s.requireAuth(false, s.redeem))
	mux.HandleFunc("POST /api/qgate/complete", s.requireAuth(false, s.complete))
	mux.HandleFunc("GET /api/qgate/admin/stats", s.requireAuth(true, s.stats))
	mux.HandleFunc("POST /api/qgate/admin/tokens", s.requireAuth(true, s.tokens))
	mux.HandleFunc("POST /api/qgate/admin/unlock-all", s.requireAuth(true, s.unlockAll))
	return s.originMiddleware(mux)
}

func (s *Server) ready(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
	defer cancel()
	if s.DB.PingContext(ctx) != nil || s.Redis.Ping(ctx).Err() != nil {
		fail(w, http.StatusServiceUnavailable, "unavailable")
		return
	}
	respond(w, 200, map[string]string{"status": "ok"})
}

func (s *Server) ipHash(ip string) string {
	m := hmac.New(sha256.New, s.IPHashKey)
	m.Write([]byte(ip))
	return hex.EncodeToString(m.Sum(nil))
}

func readJSON(w http.ResponseWriter, r *http.Request, dst any) bool {
	r.Body = http.MaxBytesReader(w, r.Body, maxBody)
	dec := json.NewDecoder(r.Body)
	dec.UseNumber()
	if err := dec.Decode(dst); err != nil {
		return false
	}
	return true
}

type querier interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
}

func unlockAllOn(ctx context.Context, q querier) (bool, error) {
	var on bool
	err := q.QueryRowContext(ctx, `SELECT value = 'true'::jsonb FROM qgate.settings WHERE key='unlock_all'`).Scan(&on)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	return on, err
}

// ownedGates returns the player's gates in Collectible order (basic gates always, plus scanned ones; all of them when unlock_all is on).
func ownedGates(ctx context.Context, q querier, user string) ([]string, bool, error) {
	all, err := unlockAllOn(ctx, q)
	if err != nil {
		return nil, false, err
	}
	if all {
		return append([]string(nil), game.Collectible...), true, nil
	}
	rows, err := q.QueryContext(ctx, `SELECT gate FROM qgate.collections WHERE user_id=$1`, user)
	if err != nil {
		return nil, false, err
	}
	defer rows.Close()
	have := map[string]bool{}
	for _, g := range game.Basic {
		have[g] = true
	}
	for rows.Next() {
		var g string
		if err := rows.Scan(&g); err != nil {
			return nil, false, err
		}
		have[g] = true
	}
	if err := rows.Err(); err != nil {
		return nil, false, err
	}
	var out []string
	for _, g := range game.Collectible {
		if have[g] {
			out = append(out, g)
		}
	}
	return out, false, nil
}

type clock struct {
	now            time.Time
	openAt, cutoff sql.NullTime
}

func readClock(ctx context.Context, q querier) (clock, error) {
	var c clock
	err := q.QueryRowContext(ctx, `SELECT clock_timestamp(),
		(SELECT (value #>> '{}')::timestamptz FROM config WHERE key='games.online_open_at'),
		(SELECT (value #>> '{}')::timestamptz FROM config WHERE key='scoring.cutoff_at')`).Scan(&c.now, &c.openAt, &c.cutoff)
	return c, err
}

// 2026-12-13：量子邏輯閘不再受 games.online_open_at 限制，隨時開放（openAt 仍照實回報給前端）。
// A missing cutoff still fails closed: not scoring.
func (c clock) open() bool    { return true }
func (c clock) scoring() bool { return c.cutoff.Valid && c.now.Before(c.cutoff.Time) }

func islandQXP(ctx context.Context, q querier, user string) (int, error) {
	var n int
	err := q.QueryRowContext(ctx, `SELECT COALESCE(SUM(points),0) FROM score_events
		WHERE user_id=$1 AND rule_id=$2 AND status='posted'`, user, ruleID).Scan(&n)
	return n, err
}

func (s *Server) me(w http.ResponseWriter, r *http.Request) {
	ctx, user := r.Context(), principal(r).ID
	gates, all, err := ownedGates(ctx, s.DB, user)
	if err != nil {
		fail(w, 503, "unavailable")
		return
	}
	clk, err := readClock(ctx, s.DB)
	if err != nil {
		fail(w, 503, "unavailable")
		return
	}
	qxp, err := islandQXP(ctx, s.DB, user)
	if err != nil {
		fail(w, 503, "unavailable")
		return
	}
	rows, err := s.DB.QueryContext(ctx, `SELECT level, points, created_at FROM qgate.completions WHERE user_id=$1 ORDER BY level`, user)
	if err != nil {
		fail(w, 503, "unavailable")
		return
	}
	defer rows.Close()
	type done struct {
		Level  int       `json:"level"`
		Points int       `json:"points"`
		At     time.Time `json:"at"`
	}
	completions := []done{}
	for rows.Next() {
		var d done
		if rows.Scan(&d.Level, &d.Points, &d.At) != nil {
			fail(w, 503, "unavailable")
			return
		}
		completions = append(completions, d)
	}
	if rows.Err() != nil {
		fail(w, 503, "unavailable")
		return
	}
	if gates == nil {
		gates = []string{}
	}
	var openAt *time.Time
	if clk.openAt.Valid {
		openAt = &clk.openAt.Time
	}
	respond(w, 200, map[string]any{
		"gates": gates, "completions": completions, "unlockAll": all,
		"open": clk.open(), "openAt": openAt, "qxp": qxp, "qxpMax": game.MaxQXP, "scoring": clk.scoring(),
	})
}

func (s *Server) redeem(w http.ResponseWriter, r *http.Request) {
	ctx, user := r.Context(), principal(r).ID
	ip, ok := s.clientIP(r)
	if !ok {
		fail(w, http.StatusBadRequest, "invalid_request")
		return
	}
	ipKey := s.ipHash(ip)
	for _, c := range []struct {
		kind, id string
		limit    int64
		window   time.Duration
	}{{"redeem-ip", ipKey, 3000, time.Minute}, {"redeem-user", user, 30, time.Minute}} {
		ok, err := s.hit(ctx, c.kind, c.id, c.limit, c.window)
		if err != nil {
			fail(w, 503, "unavailable")
			return
		}
		if !ok {
			fail(w, http.StatusTooManyRequests, "rate_limited")
			return
		}
	}
	for _, c := range []struct {
		kind, id string
		limit    int64
	}{{"bad-ip", ipKey, 300}, {"bad-user", user, 30}} {
		over, err := s.over(ctx, c.kind, c.id, c.limit)
		if err != nil {
			fail(w, 503, "unavailable")
			return
		}
		if over {
			fail(w, http.StatusTooManyRequests, "rate_limited")
			return
		}
	}
	var in struct {
		Code string `json:"code"`
	}
	if !readJSON(w, r, &in) {
		fail(w, http.StatusBadRequest, "invalid_request")
		return
	}
	raw := in.Code
	if rs := []rune(raw); len(rs) > game.MaxRawCode {
		raw = string(rs[:game.MaxRawCode])
	}
	var secret string
	err := s.DB.QueryRowContext(ctx, `SELECT value #>> '{}' FROM qgate.settings WHERE key='qr_secret'`).Scan(&secret)
	if err != nil || secret == "" {
		fail(w, 503, "unavailable")
		return
	}
	t, valid := game.ParseToken(secret, raw)
	if !valid {
		// Count failures only: 60/min per IP, 30/hour per player.
		if _, err := s.hit(ctx, "bad-ip", ipKey, 300, time.Minute); err != nil {
			fail(w, 503, "unavailable")
			return
		}
		if _, err := s.hit(ctx, "bad-user", user, 30, time.Hour); err != nil {
			fail(w, 503, "unavailable")
			return
		}
		_, _ = s.DB.ExecContext(ctx, `INSERT INTO qgate.scans(user_id,raw,ok,ip_hash) VALUES($1,$2,false,$3)`, user, raw, ipKey)
		fail(w, http.StatusUnprocessableEntity, "invalid_code")
		return
	}
	gates, source := []string{t.Gate}, "card"
	if t.Gate == "ALL" {
		gates, source = game.Collectible, "staff-card"
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		fail(w, 503, "unavailable")
		return
	}
	defer tx.Rollback()
	var dup bool
	if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM qgate.scans WHERE user_id=$1 AND token=$2 AND ok)`, user, t.Token).Scan(&dup); err != nil {
		fail(w, 503, "unavailable")
		return
	}
	newly := []string{}
	for _, g := range gates {
		res, err := tx.ExecContext(ctx, `INSERT INTO qgate.collections(user_id,gate,source) VALUES($1,$2,$3) ON CONFLICT DO NOTHING`, user, g, source)
		if err != nil {
			fail(w, 503, "unavailable")
			return
		}
		if n, _ := res.RowsAffected(); n == 1 {
			newly = append(newly, g)
		}
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO qgate.scans(user_id,raw,token,gate,ok,ip_hash) VALUES($1,$2,$3,$4,true,$5)`, user, raw, t.Token, t.Gate, ipKey); err != nil {
		fail(w, 503, "unavailable")
		return
	}
	if tx.Commit() != nil {
		fail(w, 503, "unavailable")
		return
	}
	respond(w, 200, map[string]any{"gate": t.Gate, "gates": gates, "newly": newly, "dup": dup})
}

func (s *Server) complete(w http.ResponseWriter, r *http.Request) {
	ctx, user := r.Context(), principal(r).ID
	ok, err := s.hit(ctx, "complete", user, 40, time.Minute)
	if err != nil {
		fail(w, 503, "unavailable")
		return
	}
	if !ok {
		fail(w, http.StatusTooManyRequests, "rate_limited")
		return
	}
	var in struct {
		Level   json.Number `json:"level"`
		Circuit any         `json:"circuit"`
	}
	if !readJSON(w, r, &in) {
		fail(w, http.StatusBadRequest, "invalid_request")
		return
	}
	id, err := strconv.Atoi(in.Level.String())
	level := game.LevelByID(id)
	if err != nil || level == nil {
		fail(w, http.StatusBadRequest, "invalid_level")
		return
	}

	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		fail(w, 503, "unavailable")
		return
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, `SELECT pg_advisory_xact_lock_shared($1)`, SettlementLockKey); err != nil {
		fail(w, 503, "unavailable")
		return
	}
	if _, err := tx.ExecContext(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('qgate:'||$1,0))`, user); err != nil {
		fail(w, 503, "unavailable")
		return
	}
	clk, err := readClock(ctx, tx)
	if err != nil {
		fail(w, 503, "unavailable")
		return
	}
	if !clk.open() {
		fail(w, http.StatusForbidden, "game_not_open")
		return
	}
	gates, _, err := ownedGates(ctx, tx, user)
	if err != nil {
		fail(w, 503, "unavailable")
		return
	}
	have := map[string]bool{}
	for _, g := range gates {
		have[g] = true
	}
	circuit, err := game.Verify(level, in.Circuit, func(g string) bool { return have[g] })
	if err != nil {
		var ve *game.VerifyError
		if errors.As(err, &ve) {
			respond(w, http.StatusUnprocessableEntity, map[string]string{"error": ve.Kind.Error(), "reason": ve.Reason})
			return
		}
		fail(w, http.StatusUnprocessableEntity, "circuit_invalid")
		return
	}
	stored, _ := json.Marshal(circuit)
	res, err := tx.ExecContext(ctx, `INSERT INTO qgate.completions(user_id,level,points,circuit,created_at) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
		user, level.ID, level.Points, string(stored), clk.now)
	if err != nil {
		fail(w, 503, "unavailable")
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		respond(w, 200, map[string]any{"isNew": false, "points": level.Points, "qxpAwarded": 0})
		return
	}
	awarded := 0
	if clk.scoring() {
		ins := `INSERT INTO score_events(id,user_id,rule_id,points,slot_id,ref_type,ref_id,dedupe_key,created_at,occurred_at)
			VALUES(gen_random_uuid()::text,$1,$2,$3,$4,'qgate',$5,$6,$7,$7) ON CONFLICT (dedupe_key) DO NOTHING`
		for _, e := range []struct {
			points int
			ref    string
			key    string
		}{
			{level.Points, strconv.Itoa(level.ID), "qgate:level:" + user + ":" + strconv.Itoa(level.ID)},
			{game.FirstBonus, "first", "qgate:first:" + user},
		} {
			res, err := tx.ExecContext(ctx, ins, user, ruleID, e.points, islandID, e.ref, e.key, clk.now)
			if err != nil {
				fail(w, 503, "unavailable")
				return
			}
			if n, _ := res.RowsAffected(); n == 1 {
				awarded += e.points
			}
		}
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO participation_logs(id,user_id,target,action,points,actor_id,created_at)
		VALUES(gen_random_uuid()::text,$1,$2,'complete',$3,$1,$4)`, user, islandID, awarded, clk.now); err != nil {
		fail(w, 503, "unavailable")
		return
	}
	if tx.Commit() != nil {
		fail(w, 503, "unavailable")
		return
	}
	respond(w, 200, map[string]any{"isNew": true, "points": level.Points, "qxpAwarded": awarded})
}

func (s *Server) stats(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	out := map[string]any{}
	var players, scans, badScans int
	if err := s.DB.QueryRowContext(ctx, `SELECT
		(SELECT count(DISTINCT user_id) FROM (SELECT user_id FROM qgate.collections UNION SELECT user_id FROM qgate.completions) u),
		(SELECT count(*) FROM qgate.scans WHERE ok), (SELECT count(*) FROM qgate.scans WHERE NOT ok)`).Scan(&players, &scans, &badScans); err != nil {
		fail(w, 503, "unavailable")
		return
	}
	levels := map[string]int{}
	rows, err := s.DB.QueryContext(ctx, `SELECT level, count(*) FROM qgate.completions GROUP BY level`)
	if err != nil {
		fail(w, 503, "unavailable")
		return
	}
	for rows.Next() {
		var l, n int
		if rows.Scan(&l, &n) == nil {
			levels[strconv.Itoa(l)] = n
		}
	}
	rows.Close()
	type card struct {
		Token   string `json:"token"`
		Players int    `json:"players"`
	}
	cards := []card{}
	rows, err = s.DB.QueryContext(ctx, `SELECT token, count(DISTINCT user_id) n FROM qgate.scans WHERE ok
		GROUP BY token HAVING count(DISTINCT user_id) >= $1 OR token LIKE 'ALL-%' ORDER BY n DESC LIMIT 100`, anomalyMin)
	if err != nil {
		fail(w, 503, "unavailable")
		return
	}
	for rows.Next() {
		var c card
		if rows.Scan(&c.Token, &c.Players) == nil {
			cards = append(cards, c)
		}
	}
	rows.Close()
	all, err := unlockAllOn(ctx, s.DB)
	if err != nil {
		fail(w, 503, "unavailable")
		return
	}
	out["players"], out["scans"], out["badScans"], out["levels"], out["cards"], out["unlockAll"] = players, scans, badScans, levels, cards, all
	respond(w, 200, out)
}

func (s *Server) audit(ctx context.Context, tx *sql.Tx, actor, action string, before, after any) error {
	b, _ := json.Marshal(before)
	a, _ := json.Marshal(after)
	_, err := tx.ExecContext(ctx, `INSERT INTO qgate.audit(actor_id,action,before,after) VALUES($1,$2,$3,$4)`, actor, action, string(b), string(a))
	return err
}

func (s *Server) tokens(w http.ResponseWriter, r *http.Request) {
	ctx, actor := r.Context(), principal(r).ID
	var in struct {
		Gate  string `json:"gate"`
		From  int    `json:"from"`
		Count int    `json:"count"`
	}
	if !readJSON(w, r, &in) || (in.Gate != "ALL" && !game.IsGate(in.Gate)) || in.From < 1 || in.Count < 1 || in.Count > maxTokens || in.From+in.Count-1 > 999 {
		fail(w, http.StatusBadRequest, "invalid_request")
		return
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		fail(w, 503, "unavailable")
		return
	}
	defer tx.Rollback()
	var secret string
	if err := tx.QueryRowContext(ctx, `SELECT value #>> '{}' FROM qgate.settings WHERE key='qr_secret'`).Scan(&secret); err != nil || secret == "" {
		fail(w, 503, "unavailable")
		return
	}
	if err := s.audit(ctx, tx, actor, "tokens", nil, in); err != nil || tx.Commit() != nil {
		fail(w, 503, "unavailable")
		return
	}
	out := make([]string, 0, in.Count)
	for i := 0; i < in.Count; i++ {
		out = append(out, game.MakeToken(secret, in.Gate, in.From+i))
	}
	respond(w, 200, map[string]any{"tokens": out})
}

func (s *Server) unlockAll(w http.ResponseWriter, r *http.Request) {
	ctx, actor := r.Context(), principal(r).ID
	var in struct {
		Enabled *bool `json:"enabled"`
	}
	if !readJSON(w, r, &in) || in.Enabled == nil {
		fail(w, http.StatusBadRequest, "invalid_request")
		return
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		fail(w, 503, "unavailable")
		return
	}
	defer tx.Rollback()
	before, err := unlockAllOn(ctx, tx)
	if err != nil {
		fail(w, 503, "unavailable")
		return
	}
	val := []byte("false")
	if *in.Enabled {
		val = []byte("true")
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO qgate.settings(key,value,updated_at,updated_by) VALUES('unlock_all',$1,clock_timestamp(),$2)
		ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=EXCLUDED.updated_at, updated_by=EXCLUDED.updated_by`, string(val), actor); err != nil {
		fail(w, 503, "unavailable")
		return
	}
	if err := s.audit(ctx, tx, actor, "unlock_all", before, *in.Enabled); err != nil || tx.Commit() != nil {
		fail(w, 503, "unavailable")
		return
	}
	respond(w, 200, map[string]any{"unlockAll": *in.Enabled})
}
