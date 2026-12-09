package game

import (
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf16"
)

const alph = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"

// MaxRawCode is the longest accepted scan input.
const MaxRawCode = 300

func pad(n int) string {
	s := strconv.Itoa(n)
	if len(s) < 2 {
		s = "0" + s
	}
	return s
}

func tag(secret, gate, serial string) string {
	m := hmac.New(sha256.New, []byte(secret))
	m.Write([]byte(gate + "|" + serial))
	sum := m.Sum(nil)
	b := make([]byte, 4)
	for i := range b {
		b[i] = alph[sum[i]%32]
	}
	return string(b)
}

// MakeToken returns GATE-SN-TAG, SN padded to at least two digits.
func MakeToken(secret, gate string, serial int) string {
	sn := pad(serial)
	return gate + "-" + sn + "-" + tag(secret, gate, sn)
}

var (
	urlParam = regexp.MustCompile(`(?i)[?&#]g=([^&#\s]+)`)
	shape    = regexp.MustCompile(`^([A-Z]+)-?(\d{1,3})-?([A-Z0-9]{4})$`)
)

// ParsedToken is a verified scan.
type ParsedToken struct {
	Gate, Serial, Token string
}

// ParseToken ports tokens.parseToken: accepts a bare code or a URL with g=.
func ParseToken(secret, raw string) (ParsedToken, bool) {
	if raw == "" || len(utf16.Encode([]rune(raw))) > MaxRawCode {
		return ParsedToken{}, false
	}
	s := strings.TrimFunc(raw, unicode.IsSpace)
	if m := urlParam.FindStringSubmatch(s); m != nil {
		if d, err := url.PathUnescape(m[1]); err == nil {
			s = d
		} else {
			s = m[1]
		}
	}
	s = strings.Map(func(r rune) rune {
		if r == '_' || unicode.IsSpace(r) {
			return -1
		}
		return r
	}, strings.ToUpper(s))
	mm := shape.FindStringSubmatch(s)
	if mm == nil {
		return ParsedToken{}, false
	}
	gate := mm[1]
	n, _ := strconv.Atoi(mm[2])
	sn, chk := pad(n), mm[3]
	if gate != "ALL" && !IsGate(gate) {
		return ParsedToken{}, false
	}
	good := tag(secret, gate, sn)
	if subtle.ConstantTimeCompare([]byte(chk), []byte(good)) != 1 {
		return ParsedToken{}, false
	}
	return ParsedToken{Gate: gate, Serial: sn, Token: gate + "-" + sn + "-" + good}, true
}
