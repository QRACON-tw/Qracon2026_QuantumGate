package server

import (
	"net/http/httptest"
	"testing"
)

// Contract vector shared with orienteering auth.sessionRedisKey: the key hashes
// the token text, not its decoded bytes.
func TestSessionKeyVector(t *testing.T) {
	token := "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" // 32 zero bytes
	if bearerToken("Bearer "+token) != token {
		t.Fatal("valid token rejected")
	}
	got := sessionRedisKey(token)
	if got != "qracon:auth:session:0f007385b6f9d4b7eeb2748605afe1a984a0a3bfa3f014d09e2a784ce9e5cd1a" {
		t.Fatalf("key %s", got)
	}
	for _, bad := range []string{"", "Bearer", "Bearer abc", "Basic " + token, "Bearer " + token + "A"} {
		if bearerToken(bad) != "" {
			t.Errorf("accepted %q", bad)
		}
	}
}

func TestClientIP(t *testing.T) {
	nets, _ := ParseTrustedProxyCIDRs("10.0.0.0/8, 172.16.0.0/12")
	s := &Server{TrustedProxies: nets}
	r := httptest.NewRequest("GET", "/", nil)
	r.RemoteAddr = "10.1.1.1:5000"
	r.Header.Set("X-Forwarded-For", "6.6.6.6, 1.2.3.4, 172.16.0.9")
	if ip, _ := s.clientIP(r); ip != "1.2.3.4" {
		t.Fatalf("got %s", ip)
	}
	r.RemoteAddr = "8.8.8.8:1"
	if ip, _ := s.clientIP(r); ip != "8.8.8.8" {
		t.Fatalf("untrusted peer: got %s", ip)
	}
}
