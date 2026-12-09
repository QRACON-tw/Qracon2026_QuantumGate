package server

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"net/http"
	"strings"

	"github.com/redis/go-redis/v9"
)

// Read-only copy of orienteering auth.Authenticate (server/internal/auth/auth.go).
// Keep the key format, token shape and role rules in sync with that file.

var errAuthUnavailable = errors.New("authentication unavailable")

// Principal is reloaded from PostgreSQL for each request.
type Principal struct {
	ID    string
	Role  string
	Crew  bool
	Super bool
}

// CanAdmin mirrors Principal.allows for {"admin"}: admin role, Crew or Super.
func (p Principal) CanAdmin() bool { return p.Role == "admin" || p.Crew || p.Super }

func sessionRedisKey(token string) string {
	digest := sha256.Sum256([]byte(token))
	return "qracon:auth:session:" + hex.EncodeToString(digest[:])
}

func bearerToken(header string) string {
	parts := strings.Fields(header)
	if len(parts) != 2 || !strings.EqualFold(parts[0], "Bearer") {
		return ""
	}
	decoded, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil || len(decoded) != 32 {
		return ""
	}
	return parts[1]
}

func authenticate(ctx context.Context, db *sql.DB, rdb redis.UniversalClient, token string) (Principal, bool, error) {
	if token == "" {
		return Principal{}, false, nil
	}
	var userID string
	if err := rdb.Get(ctx, sessionRedisKey(token)).Scan(&userID); err != nil {
		if errors.Is(err, redis.Nil) {
			return Principal{}, false, nil
		}
		return Principal{}, false, errAuthUnavailable
	}
	var p Principal
	var status string
	err := db.QueryRowContext(ctx, `
		SELECT id, role, status, cardinality(teams) > 0, is_super
		FROM users WHERE id = $1`, userID).Scan(&p.ID, &p.Role, &status, &p.Crew, &p.Super)
	if errors.Is(err, sql.ErrNoRows) {
		return Principal{}, false, nil
	}
	if err != nil {
		return Principal{}, false, errAuthUnavailable
	}
	if status != "active" || (p.Role != "attendee" && p.Role != "worker" && p.Role != "admin") {
		return Principal{}, false, nil
	}
	return p, true, nil
}

type principalKey struct{}

func (s *Server) requireAuth(admin bool, next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		p, ok, err := authenticate(r.Context(), s.DB, s.Redis, bearerToken(r.Header.Get("Authorization")))
		if err != nil {
			fail(w, http.StatusServiceUnavailable, "authentication_unavailable")
			return
		}
		if !ok {
			fail(w, http.StatusUnauthorized, "unauthorized")
			return
		}
		if admin && !p.CanAdmin() {
			fail(w, http.StatusForbidden, "forbidden")
			return
		}
		next(w, r.WithContext(context.WithValue(r.Context(), principalKey{}, p)))
	}
}

func principal(r *http.Request) Principal {
	p, _ := r.Context().Value(principalKey{}).(Principal)
	return p
}
