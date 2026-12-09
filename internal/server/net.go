package server

import (
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"strings"
)

// Copies of orienteering auth/client_ip.go and httpapi/origin.go (keep in sync).

// ParseTrustedProxyCIDRs parses a comma-separated CIDR list; empty means none.
func ParseTrustedProxyCIDRs(value string) ([]*net.IPNet, error) {
	value = strings.TrimSpace(value)
	if value == "" {
		return nil, nil
	}
	var networks []*net.IPNet
	for _, item := range strings.Split(value, ",") {
		item = strings.TrimSpace(item)
		if item == "" {
			return nil, errors.New("trusted proxy CIDR list contains an empty entry")
		}
		_, network, err := net.ParseCIDR(item)
		if err != nil {
			return nil, fmt.Errorf("invalid trusted proxy CIDR")
		}
		networks = append(networks, network)
	}
	return networks, nil
}

func (s *Server) clientIP(r *http.Request) (string, bool) {
	peer := parseIP(r.RemoteAddr, true)
	if peer == nil {
		return "", false
	}
	if !s.trusted(peer) {
		return peer.String(), true
	}
	forwarded := strings.TrimSpace(r.Header.Get("X-Forwarded-For"))
	if forwarded == "" {
		return peer.String(), true
	}
	addresses := strings.Split(forwarded, ",")
	for i := len(addresses) - 1; i >= 0; i-- {
		address := parseIP(addresses[i], false)
		if address == nil {
			return "", false
		}
		if !s.trusted(address) {
			return address.String(), true
		}
	}
	return peer.String(), true
}

func (s *Server) trusted(ip net.IP) bool {
	for _, n := range s.TrustedProxies {
		if n != nil && n.Contains(ip) {
			return true
		}
	}
	return false
}

func parseIP(value string, hostPort bool) net.IP {
	value = strings.TrimSpace(value)
	if hostPort {
		if host, _, err := net.SplitHostPort(value); err == nil {
			value = host
		}
	}
	ip := net.ParseIP(strings.Trim(value, "[]"))
	if ip == nil {
		return nil
	}
	if v4 := ip.To4(); v4 != nil {
		return v4
	}
	return ip.To16()
}

// ParseAllowedOrigins validates exact web origins (HTTP only for loopback).
func ParseAllowedOrigins(value string) ([]string, error) {
	value = strings.TrimSpace(value)
	if value == "" {
		return nil, errors.New("CORS_ALLOWED_ORIGINS is required")
	}
	var origins []string
	for _, item := range strings.Split(value, ",") {
		o, err := canonicalOrigin(strings.TrimSpace(item))
		if err != nil {
			return nil, errors.New("CORS_ALLOWED_ORIGINS contains an invalid origin")
		}
		origins = append(origins, o)
	}
	return origins, nil
}

func canonicalOrigin(value string) (string, error) {
	if value == "" {
		return "", errors.New("origin is empty")
	}
	u, err := url.Parse(value)
	if err != nil || u.Opaque != "" || u.User != nil || u.Host == "" || u.Path != "" || u.RawQuery != "" || u.Fragment != "" {
		return "", errors.New("invalid origin")
	}
	scheme := strings.ToLower(u.Scheme)
	if scheme != "https" {
		if scheme != "http" {
			return "", errors.New("unsupported origin scheme")
		}
		host := strings.ToLower(u.Hostname())
		ip := net.ParseIP(host)
		if host != "localhost" && (ip == nil || !ip.IsLoopback()) {
			return "", errors.New("HTTP origins must be loopback")
		}
	}
	return scheme + "://" + strings.ToLower(u.Host), nil
}

func (s *Server) originMiddleware(next http.Handler) http.Handler {
	allowed := map[string]bool{}
	for _, o := range s.AllowedOrigins {
		allowed[o] = true
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "private, no-store")
		w.Header().Add("Vary", "Authorization")
		origin := strings.TrimSpace(r.Header.Get("Origin"))
		if r.Method == http.MethodOptions {
			c, err := canonicalOrigin(origin)
			if err != nil || !allowed[c] {
				fail(w, http.StatusForbidden, "origin_not_allowed")
				return
			}
			w.Header().Add("Vary", "Origin")
			w.Header().Set("Access-Control-Allow-Origin", c)
			w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
			w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type")
			w.Header().Set("Access-Control-Max-Age", "600")
			w.WriteHeader(http.StatusNoContent)
			return
		}
		if origin == "" {
			if r.Method != http.MethodGet && r.Method != http.MethodHead {
				fail(w, http.StatusForbidden, "origin_not_allowed")
				return
			}
			next.ServeHTTP(w, r)
			return
		}
		c, err := canonicalOrigin(origin)
		if err != nil || !allowed[c] {
			fail(w, http.StatusForbidden, "origin_not_allowed")
			return
		}
		w.Header().Add("Vary", "Origin")
		w.Header().Set("Access-Control-Allow-Origin", c)
		next.ServeHTTP(w, r)
	})
}

func respond(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}

func fail(w http.ResponseWriter, status int, code string) {
	respond(w, status, map[string]string{"error": code})
}
