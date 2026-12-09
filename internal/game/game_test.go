package game

import (
	"bytes"
	"encoding/json"
	"errors"
	"math"
	"os"
	"testing"
)

func TestTokenVectors(t *testing.T) {
	var v struct {
		Secret string
		Cases  []struct {
			Kind, Gate, Raw, Serial, Token string
			SerialN                        int `json:"serial_n"`
			OK                             bool
		}
	}
	data, err := os.ReadFile("testdata/tokens.json")
	if err != nil {
		t.Fatal(err)
	}
	// "serial" is a number for make cases and a string for parse cases.
	var raw struct {
		Secret string
		Cases  []map[string]any
	}
	if err := json.Unmarshal(data, &raw); err != nil {
		t.Fatal(err)
	}
	v.Secret = raw.Secret
	for i, c := range raw.Cases {
		switch c["kind"] {
		case "make":
			got := MakeToken(v.Secret, c["gate"].(string), int(c["serial"].(float64)))
			if got != c["token"] {
				t.Errorf("make %d: got %s want %s", i, got, c["token"])
			}
		case "parse":
			p, ok := ParseToken(v.Secret, c["raw"].(string))
			if ok != c["ok"].(bool) || p.Gate != c["gate"] || p.Serial != c["serial"] || p.Token != c["token"] {
				t.Errorf("parse %q: got %+v %v want %v", c["raw"], p, ok, c)
			}
		}
	}
}

func TestLevelVectors(t *testing.T) {
	data, err := os.ReadFile("testdata/levels.json")
	if err != nil {
		t.Fatal(err)
	}
	var v struct {
		Total int
		Cases []struct {
			Level   int
			Circuit json.RawMessage
			Owned   []string
			OK      bool
			Reason  string
			Probs   []float64
		}
	}
	if err := json.Unmarshal(data, &v); err != nil {
		t.Fatal(err)
	}
	total := 0
	for _, l := range Levels {
		total += l.Points
	}
	if total != v.Total || FirstBonus+total != MaxQXP {
		t.Fatalf("points total %d, js %d", total, v.Total)
	}
	pass := 0
	for i, c := range v.Cases {
		dec := json.NewDecoder(bytes.NewReader(c.Circuit))
		dec.UseNumber()
		var raw any
		if err := dec.Decode(&raw); err != nil {
			t.Fatal(err)
		}
		owned := map[string]bool{}
		for _, g := range c.Owned {
			owned[g] = true
		}
		circ, err := Verify(LevelByID(c.Level), raw, func(g string) bool { return owned[g] })
		if (err == nil) != c.OK {
			t.Errorf("case %d level %d: ok=%v want %v (%v / js %q)", i, c.Level, err == nil, c.OK, err, c.Reason)
			continue
		}
		if err != nil {
			var ve *VerifyError
			if !errors.As(err, &ve) || ve.Reason != c.Reason {
				t.Errorf("case %d: reason %q want %q", i, err, c.Reason)
			}
			continue
		}
		pass++
		p := simulate(circ).probs()
		for k := range p {
			if math.Abs(p[k]-c.Probs[k]) > 1e-12 {
				t.Errorf("case %d: probs %v want %v", i, p, c.Probs)
				break
			}
		}
	}
	if pass < 6 {
		t.Fatalf("only %d passing vectors", pass)
	}
}

func TestRotationThreshold(t *testing.T) {
	// Level 2 with an RY sweep near 50/50 (RY is not allowed in any level, so use check directly).
	l := Level{ID: 9, N: 1, Cols: 1, Allowed: []string{"RY"}, probs: []float64{0.5, 0.5}}
	for _, tc := range []struct {
		theta float64
		ok    bool
	}{{math.Pi / 2, true}, {math.Pi/2 + 0.009, true}, {math.Pi/2 + 0.011, false}} {
		th := tc.theta
		c := Circuit{N: 1, Cols: 1, Gates: []Gate{{Type: "RY", Targets: []int{0}, Param: &th}}}
		if l.check(c) != tc.ok {
			t.Errorf("theta %v: want %v", th, tc.ok)
		}
	}
}
