package server

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib"
	"github.com/redis/go-redis/v9"

	"qracon-quantumgate/internal/game"
)

// Runs only with QGATE_IT_DATABASE_URL (qgate_app), QGATE_IT_ADMIN_URL
// (superuser, for fixtures) and QGATE_IT_REDIS_URL. Fixture users: u-att,
// u-wrk (worker), u-crew (attendee with team), u-off (revoked).
type it struct {
	t      *testing.T
	srv    *httptest.Server
	admin  *sql.DB
	rdb    *redis.Client
	secret string
}

const origin = "https://qracon.example"

func setup(t *testing.T) *it {
	app, adm, rurl := os.Getenv("QGATE_IT_DATABASE_URL"), os.Getenv("QGATE_IT_ADMIN_URL"), os.Getenv("QGATE_IT_REDIS_URL")
	if app == "" || adm == "" || rurl == "" {
		t.Skip("integration env not set")
	}
	db, _ := sql.Open("pgx", app)
	admin, _ := sql.Open("pgx", adm)
	ropt, _ := redis.ParseURL(rurl)
	rdb := redis.NewClient(ropt)
	ctx := context.Background()
	rdb.FlushDB(ctx)
	for _, q := range []string{
		`DELETE FROM participation_logs WHERE target='game-logic-gates'`,
		`DELETE FROM score_events WHERE rule_id='game_quantum_gate'`,
		`TRUNCATE qgate.collections, qgate.scans, qgate.completions, qgate.audit`,
		`DELETE FROM qgate.settings WHERE key='unlock_all'`,
		`UPDATE config SET value='"2026-01-01T00:00:00+08:00"' WHERE key='games.online_open_at'`,
		`UPDATE config SET value='"2099-01-01T00:00:00+08:00"' WHERE key='scoring.cutoff_at'`,
	} {
		if _, err := admin.Exec(q); err != nil {
			t.Fatal(q, err)
		}
	}
	var secret string
	if err := admin.QueryRow(`SELECT value #>> '{}' FROM qgate.settings WHERE key='qr_secret'`).Scan(&secret); err != nil {
		t.Fatal(err)
	}
	s := &Server{DB: db, Redis: rdb, AllowedOrigins: []string{origin}, IPHashKey: []byte(strings.Repeat("k", 32))}
	x := &it{t: t, srv: httptest.NewServer(s.Handler()), admin: admin, rdb: rdb, secret: secret}
	t.Cleanup(func() { x.srv.Close(); db.Close(); admin.Close(); rdb.Close() })
	return x
}

func (x *it) session(user string) string {
	b := make([]byte, 32)
	rand.Read(b)
	tok := base64.RawURLEncoding.EncodeToString(b)
	x.rdb.Set(context.Background(), sessionRedisKey(tok), user, time.Hour)
	return tok
}

func (x *it) call(method, path, tok, body string) (int, map[string]any) {
	req, _ := http.NewRequest(method, x.srv.URL+path, strings.NewReader(body))
	if tok != "" {
		req.Header.Set("Authorization", "Bearer "+tok)
	}
	req.Header.Set("Origin", origin)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		x.t.Fatal(err)
	}
	defer resp.Body.Close()
	var out map[string]any
	json.NewDecoder(resp.Body).Decode(&out)
	return resp.StatusCode, out
}

var solutions = map[int]string{
	1: `{"n":1,"gates":[{"type":"X","col":0,"targets":[0],"controls":[]}]}`,
	2: `{"n":1,"gates":[{"type":"H","col":0,"targets":[0],"controls":[]}]}`,
	3: `{"n":1,"gates":[{"type":"H","col":0,"targets":[0]},{"type":"Z","col":1,"targets":[0]},{"type":"H","col":2,"targets":[0]}]}`,
	4: `{"n":2,"gates":[{"type":"H","col":0,"targets":[0]},{"type":"CNOT","col":1,"targets":[1],"controls":[0]}]}`,
	5: `{"n":2,"gates":[{"type":"H","col":0,"targets":[0]},{"type":"CNOT","col":1,"targets":[1],"controls":[0]},{"type":"Z","col":2,"targets":[0]}]}`,
}

func complete(level int) string {
	return `{"level":` + string(rune('0'+level)) + `,"circuit":` + solutions[level] + `}`
}

func (x *it) qxp(user string) int {
	var n int
	x.admin.QueryRow(`SELECT COALESCE(SUM(points),0) FROM score_events WHERE user_id=$1 AND rule_id='game_quantum_gate'`, user).Scan(&n)
	return n
}

func TestIntegrationFlow(t *testing.T) {
	x := setup(t)
	att := x.session("u-att")

	// Auth: none / revoked / unknown token.
	if c, _ := x.call("GET", "/api/qgate/me", "", ""); c != 401 {
		t.Fatalf("anon %d", c)
	}
	if c, _ := x.call("GET", "/api/qgate/me", x.session("u-off"), ""); c != 401 {
		t.Fatalf("revoked %d", c)
	}

	// Basic gates (X, H, Z, CNOT) are owned before any scan.
	if _, b := x.call("GET", "/api/qgate/me", att, ""); len(b["gates"].([]any)) != 4 || b["unlockAll"] != false {
		t.Fatalf("basic gates %v", b["gates"])
	}
	// Redeem cards: X, H, Z, CNOT (already basic, still recorded) (one as URL, lower case).
	for i, g := range []string{"X", "H", "Z", "CNOT"} {
		code := game.MakeToken(x.secret, g, i+1)
		if g == "H" {
			code = "https://qracon.example/g?g=" + strings.ToLower(code)
		}
		c, b := x.call("POST", "/api/qgate/redeem", att, `{"code":"`+code+`"}`)
		if c != 200 || b["gate"] != g || b["dup"] != false {
			t.Fatalf("redeem %s %d %v", g, c, b)
		}
	}
	if c, b := x.call("POST", "/api/qgate/redeem", att, `{"code":"`+game.MakeToken(x.secret, "X", 1)+`"}`); c != 200 || b["dup"] != true {
		t.Fatalf("dup %d %v", c, b)
	}
	if c, b := x.call("POST", "/api/qgate/redeem", att, `{"code":"X-01-AAAA"}`); c != 422 || b["error"] != "invalid_code" {
		t.Fatalf("bad code %d %v", c, b)
	}

	// Wrong circuit, then all five levels → 55; replay adds nothing.
	if c, b := x.call("POST", "/api/qgate/complete", att, `{"level":5,"circuit":`+solutions[4]+`}`); c != 422 || b["error"] != "verify_failed" {
		t.Fatalf("wrong %d %v", c, b)
	}
	want := map[int]float64{1: 10, 2: 5, 3: 10, 4: 10, 5: 20}
	for l := 1; l <= 5; l++ {
		c, b := x.call("POST", "/api/qgate/complete", att, complete(l))
		if c != 200 || b["isNew"] != true || b["qxpAwarded"] != want[l] {
			t.Fatalf("level %d %d %v", l, c, b)
		}
	}
	if c, b := x.call("POST", "/api/qgate/complete", att, complete(5)); c != 200 || b["isNew"] != false || b["qxpAwarded"] != 0.0 {
		t.Fatalf("replay %d %v", c, b)
	}
	if x.qxp("u-att") != 55 {
		t.Fatalf("qxp %d", x.qxp("u-att"))
	}
	_, me := x.call("GET", "/api/qgate/me", att, "")
	if me["qxp"] != 55.0 || len(me["completions"].([]any)) != 5 || len(me["gates"].([]any)) != 4 || me["open"] != true || me["scoring"] != true {
		t.Fatalf("me %v", me)
	}
	var logs int
	x.admin.QueryRow(`SELECT count(*) FROM participation_logs WHERE user_id='u-att' AND target='game-logic-gates'`).Scan(&logs)
	if logs != 5 {
		t.Fatalf("participation logs %d", logs)
	}

	// Worker scores normally (spec v3 §3); attendee cannot use admin API.
	wrk := x.session("u-wrk")
	x.call("POST", "/api/qgate/redeem", wrk, `{"code":"`+game.MakeToken(x.secret, "ALL", 1)+`"}`)
	if c, b := x.call("POST", "/api/qgate/complete", wrk, complete(1)); c != 200 || b["qxpAwarded"] != 10.0 {
		t.Fatalf("worker %d %v", c, b)
	}
	if c, _ := x.call("POST", "/api/qgate/admin/unlock-all", att, `{"enabled":true}`); c != 403 {
		t.Fatalf("attendee admin %d", c)
	}

	// Crew may administer; unlock_all lets a fresh player clear without cards.
	crew := x.session("u-crew")
	if c, b := x.call("POST", "/api/qgate/admin/unlock-all", crew, `{"enabled":true}`); c != 200 || b["unlockAll"] != true {
		t.Fatalf("unlock %d %v", c, b)
	}
	if c, b := x.call("POST", "/api/qgate/complete", crew, complete(4)); c != 200 || b["qxpAwarded"] != 15.0 {
		t.Fatalf("unlock complete %d %v", c, b)
	}
	if c, b := x.call("POST", "/api/qgate/admin/tokens", crew, `{"gate":"H","from":1,"count":3}`); c != 200 || len(b["tokens"].([]any)) != 3 {
		t.Fatalf("tokens %d %v", c, b)
	}
	if c, b := x.call("GET", "/api/qgate/admin/stats", crew, ""); c != 200 || b["players"] != 3.0 {
		t.Fatalf("stats %d %v", c, b)
	}
	var audits int
	x.admin.QueryRow(`SELECT count(*) FROM qgate.audit`).Scan(&audits)
	if audits != 2 {
		t.Fatalf("audits %d", audits)
	}

	// After cutoff: completion recorded, no QXP. Opening time no longer gates.
	x.admin.Exec(`UPDATE config SET value='"2026-01-02T00:00:00+08:00"' WHERE key='scoring.cutoff_at'`)
	if c, b := x.call("POST", "/api/qgate/complete", crew, complete(1)); c != 200 || b["isNew"] != true || b["qxpAwarded"] != 0.0 {
		t.Fatalf("after cutoff %d %v", c, b)
	}
	// games.online_open_at 不再限制量子邏輯閘：開賽時間未到也照常收件。
	x.admin.Exec(`UPDATE config SET value='"2099-01-01T00:00:00+08:00"' WHERE key='games.online_open_at'`)
	if c, b := x.call("POST", "/api/qgate/complete", crew, complete(2)); c != 200 {
		t.Fatalf("open despite openAt %d %v", c, b)
	}
}

func TestIntegrationConcurrentFirstBonus(t *testing.T) {
	x := setup(t)
	x.admin.Exec(`INSERT INTO qgate.settings(key,value) VALUES('unlock_all','true')`)
	tok := x.session("u-att")
	var wg sync.WaitGroup
	for l := 1; l <= 5; l++ {
		wg.Add(1)
		go func(l int) { defer wg.Done(); x.call("POST", "/api/qgate/complete", tok, complete(l)) }(l)
	}
	wg.Wait()
	if got := x.qxp("u-att"); got != 55 {
		t.Fatalf("concurrent qxp %d", got)
	}
}

func TestIntegrationSettlementLockWaits(t *testing.T) {
	x := setup(t)
	x.admin.Exec(`INSERT INTO qgate.settings(key,value) VALUES('unlock_all','true')`)
	tok := x.session("u-att")
	conn, _ := x.admin.Conn(context.Background())
	defer conn.Close()
	conn.ExecContext(context.Background(), `SELECT pg_advisory_lock($1)`, SettlementLockKey)
	done := make(chan int, 1)
	go func() { c, _ := x.call("POST", "/api/qgate/complete", tok, complete(1)); done <- c }()
	select {
	case <-done:
		t.Fatal("complete did not wait for the settlement lock")
	case <-time.After(700 * time.Millisecond):
	}
	conn.ExecContext(context.Background(), `SELECT pg_advisory_unlock($1)`, SettlementLockKey)
	if c := <-done; c != 200 {
		t.Fatalf("after unlock %d", c)
	}
}

func TestIntegrationOriginAndRedisDown(t *testing.T) {
	x := setup(t)
	tok := x.session("u-att")
	req, _ := http.NewRequest("POST", x.srv.URL+"/api/qgate/complete", strings.NewReader(complete(1)))
	req.Header.Set("Authorization", "Bearer "+tok)
	if resp, _ := http.DefaultClient.Do(req); resp.StatusCode != 403 {
		t.Fatalf("no origin write %d", resp.StatusCode)
	}
	req, _ = http.NewRequest("OPTIONS", x.srv.URL+"/api/qgate/complete", nil)
	req.Header.Set("Origin", origin)
	if resp, _ := http.DefaultClient.Do(req); resp.StatusCode != 204 || resp.Header.Get("Access-Control-Allow-Origin") != origin {
		t.Fatalf("preflight %d", resp.StatusCode)
	}
	req.Header.Set("Origin", "https://evil.example")
	if resp, _ := http.DefaultClient.Do(req); resp.StatusCode != 403 {
		t.Fatalf("bad preflight %d", resp.StatusCode)
	}
	// Redis down → auth 503.
	dead := &Server{DB: nil, Redis: redis.NewClient(&redis.Options{Addr: "127.0.0.1:1", MaxRetries: -1}), AllowedOrigins: []string{origin}}
	srv := httptest.NewServer(dead.Handler())
	defer srv.Close()
	req, _ = http.NewRequest("GET", srv.URL+"/api/qgate/me", nil)
	req.Header.Set("Authorization", "Bearer "+tok)
	if resp, _ := http.DefaultClient.Do(req); resp.StatusCode != 503 {
		t.Fatalf("redis down %d", resp.StatusCode)
	}
}
