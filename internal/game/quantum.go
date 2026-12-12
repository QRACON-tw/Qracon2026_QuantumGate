// Package game ports the original quantum simulator, level checks and QR
// tokens (public/js/quantum.js, gates.js, levels.js, server/game.js,
// server/tokens.js). The server is authoritative; vectors in testdata are
// produced from the JS by tools/gen-vectors.js.
package game

import (
	"math"
	"sort"
)

type cplx [2]float64

type matrix [2][2]cplx

func ex(t float64) cplx { return cplx{math.Cos(t), math.Sin(t)} }

var mats = map[string]matrix{
	"I": {{{1, 0}, {0, 0}}, {{0, 0}, {1, 0}}},
	"X": {{{0, 0}, {1, 0}}, {{1, 0}, {0, 0}}},
	"Y": {{{0, 0}, {0, -1}}, {{0, 1}, {0, 0}}},
	"Z": {{{1, 0}, {0, 0}}, {{0, 0}, {-1, 0}}},
	"H": {{{math.Sqrt2 / 2, 0}, {math.Sqrt2 / 2, 0}}, {{math.Sqrt2 / 2, 0}, {-math.Sqrt2 / 2, 0}}},
	"S": {{{1, 0}, {0, 0}}, {{0, 0}, {0, 1}}},
	"T": {{{1, 0}, {0, 0}}, {{0, 0}, ex(math.Pi / 4)}},
}

func init() {
	// JS uses Math.SQRT1_2; keep the identical constant.
	s := 0.7071067811865476
	mats["H"] = matrix{{{s, 0}, {s, 0}}, {{s, 0}, {-s, 0}}}
}

func gateMatrix(name string, theta float64) matrix {
	h := theta / 2
	co, si := math.Cos(h), math.Sin(h)
	switch name {
	case "RX":
		return matrix{{{co, 0}, {0, -si}}, {{0, -si}, {co, 0}}}
	case "RY":
		return matrix{{{co, 0}, {-si, 0}}, {{si, 0}, {co, 0}}}
	case "RZ":
		return matrix{{ex(-h), {0, 0}}, {{0, 0}, ex(h)}}
	}
	if m, ok := mats[name]; ok {
		return m
	}
	return mats["I"]
}

// GateDef mirrors the fields of Q.GATES the server needs.
type GateDef struct {
	NC, NT int
	Base   string
	Param  bool
	Swap   bool
	Label  string
}

var Gates = map[string]GateDef{
	"X":    {NT: 1, Label: "X"},
	"H":    {NT: 1, Label: "H"},
	"Z":    {NT: 1, Label: "Z"},
	"CNOT": {NC: 1, NT: 1, Base: "X", Label: "CNOT"},
	"Y":    {NT: 1, Label: "Y"},
	"S":    {NT: 1, Label: "S"},
	"T":    {NT: 1, Label: "T"},
	"RX":   {NT: 1, Param: true, Label: "Rx"},
	"RY":   {NT: 1, Param: true, Label: "Ry"},
	"RZ":   {NT: 1, Param: true, Label: "Rz"},
	"CZ":   {NC: 1, NT: 1, Base: "Z", Label: "CZ"},
	"SWAP": {NT: 2, Swap: true, Label: "SWAP"},
	"CCX":  {NC: 2, NT: 1, Base: "X", Label: "CCX"},
}

// Basic gates everyone owns from the start (the ones levels 1–5 need); the rest are found by scanning cards.
// Must equal Q.CONFIG.BASIC in public/js/config.js.
var Basic = []string{"X", "H", "Z", "CNOT"}

// Collectible is Q.CONFIG.COLLECTIBLE (also the display order).
var Collectible = []string{"X", "H", "Z", "CNOT", "Y", "S", "T", "RX", "RY", "RZ", "CZ", "SWAP", "CCX"}

// IsGate reports whether name is a known gate.
func IsGate(name string) bool { _, ok := Gates[name]; return ok }

type state struct {
	n, dim int
	re, im []float64
}

func newState(n int) *state {
	dim := 1 << n
	s := &state{n: n, dim: dim, re: make([]float64, dim), im: make([]float64, dim)}
	s.re[0] = 1
	return s
}

func (s *state) mask(k int) int { return 1 << (s.n - 1 - k) }

func (s *state) ctrlMask(controls []int) int {
	m := 0
	for _, c := range controls {
		m |= s.mask(c)
	}
	return m
}

func (s *state) apply1(u matrix, t int, controls []int) {
	tm, cm := s.mask(t), s.ctrlMask(controls)
	re, im := s.re, s.im
	ar, ai, br, bi := u[0][0][0], u[0][0][1], u[0][1][0], u[0][1][1]
	cr, ci, dr, di := u[1][0][0], u[1][0][1], u[1][1][0], u[1][1][1]
	for i := 0; i < s.dim; i++ {
		if i&tm != 0 || i&cm != cm {
			continue
		}
		j := i | tm
		xr, xi, yr, yi := re[i], im[i], re[j], im[j]
		re[i] = ar*xr - ai*xi + br*yr - bi*yi
		im[i] = ar*xi + ai*xr + br*yi + bi*yr
		re[j] = cr*xr - ci*xi + dr*yr - di*yi
		im[j] = cr*xi + ci*xr + dr*yi + di*yr
	}
}

func (s *state) swap(a, b int, controls []int) {
	am, bm, cm := s.mask(a), s.mask(b), s.ctrlMask(controls)
	for i := 0; i < s.dim; i++ {
		if i&am == 0 || i&bm != 0 || i&cm != cm {
			continue
		}
		j := (i ^ am) | bm
		s.re[i], s.re[j] = s.re[j], s.re[i]
		s.im[i], s.im[j] = s.im[j], s.im[i]
	}
}

func (s *state) probs() []float64 {
	p := make([]float64, s.dim)
	for i := range p {
		p[i] = s.re[i]*s.re[i] + s.im[i]*s.im[i]
	}
	return p
}

func (s *state) fidelity(target []cplx) float64 {
	var r, i float64
	for k := 0; k < s.dim; k++ {
		var a, b float64
		if k < len(target) {
			a, b = target[k][0], target[k][1]
		}
		x, y := s.re[k], s.im[k]
		r += a*x + b*y
		i += a*y - b*x
	}
	return r*r + i*i
}

// Gate is one cleaned gate placement.
type Gate struct {
	Type     string   `json:"type"`
	Col      int      `json:"col"`
	Targets  []int    `json:"targets"`
	Controls []int    `json:"controls"`
	Param    *float64 `json:"param,omitempty"`
}

// Circuit is a cleaned circuit (init is always all zeros for levels).
type Circuit struct {
	N     int    `json:"n"`
	Cols  int    `json:"cols"`
	Init  []int  `json:"init"`
	Gates []Gate `json:"gates"`
}

func simulate(c Circuit) *state {
	st := newState(c.N)
	gates := append([]Gate(nil), c.Gates...)
	sort.SliceStable(gates, func(a, b int) bool { return gates[a].Col < gates[b].Col })
	for _, g := range gates {
		if g.Col > c.Cols-1 {
			break
		}
		d := Gates[g.Type]
		if d.Swap {
			st.swap(g.Targets[0], g.Targets[1], g.Controls)
			continue
		}
		theta := math.Pi / 2
		if g.Param != nil {
			theta = *g.Param
		}
		base := g.Type
		if d.Base != "" {
			base = d.Base
		}
		st.apply1(gateMatrix(base, theta), g.Targets[0], g.Controls)
	}
	return st
}
