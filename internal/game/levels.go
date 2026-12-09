package game

import (
	"encoding/json"
	"errors"
	"math"
	"strings"
)

// Level is the server-side subset of Q.LEVELS.
type Level struct {
	ID      int
	Points  int
	N, Cols int
	Allowed []string
	probs   []float64 // target.p
	amp     []cplx    // target.amp
}

const sq = 0.7071067811865476

var (
	bellPlus  = []cplx{{sq, 0}, {0, 0}, {0, 0}, {sq, 0}}
	bellMinus = []cplx{{sq, 0}, {0, 0}, {0, 0}, {-sq, 0}}
)

// Levels: points 5/5/10/10/20.
var Levels = []Level{
	{ID: 1, Points: 5, N: 1, Cols: 4, Allowed: []string{"X", "Z"}, probs: []float64{0, 1}},
	{ID: 2, Points: 5, N: 1, Cols: 4, Allowed: []string{"X", "H", "Z"}, probs: []float64{0.5, 0.5}},
	{ID: 3, Points: 10, N: 1, Cols: 5, Allowed: []string{"H", "Z"}, probs: []float64{0, 1}},
	{ID: 4, Points: 10, N: 2, Cols: 5, Allowed: []string{"X", "H", "Z", "CNOT"}, amp: bellPlus},
	{ID: 5, Points: 20, N: 2, Cols: 5, Allowed: []string{"X", "H", "Z", "CNOT"}, amp: bellMinus},
}

// FirstBonus is awarded once for the first cleared level; MaxQXP = 5 + 50.
const (
	FirstBonus = 5
	MaxQXP     = 55
	MaxGates   = 60
)

// LevelByID returns nil for unknown ids.
func LevelByID(id int) *Level {
	for i := range Levels {
		if Levels[i].ID == id {
			return &Levels[i]
		}
	}
	return nil
}

func (l *Level) allows(t string) bool {
	for _, a := range l.Allowed {
		if a == t {
			return true
		}
	}
	return false
}

func (l *Level) targetProbs() []float64 {
	if l.probs != nil {
		return l.probs
	}
	p := make([]float64, len(l.amp))
	for i, a := range l.amp {
		p[i] = a[0]*a[0] + a[1]*a[1]
	}
	return p
}

// check is Q.checkLevel's ok result.
func (l *Level) check(c Circuit) bool {
	st := simulate(c)
	p, tp := st.probs(), l.targetProbs()
	tv := 0.0
	for i := range p {
		t := 0.0
		if i < len(tp) {
			t = tp[i]
		}
		tv += math.Abs(p[i] - t)
	}
	tv /= 2
	ok := tv < 0.005
	if l.amp != nil {
		ok = st.fidelity(l.amp) > 0.999
	}
	for _, g := range c.Gates {
		if !l.allows(g.Type) {
			return false
		}
	}
	return ok
}

// Error kinds returned by Verify.
var (
	ErrCircuitInvalid = errors.New("circuit_invalid")
	ErrGateMissing    = errors.New("gate_missing")
	ErrVerifyFailed   = errors.New("verify_failed")
)

// VerifyError carries a Traditional Chinese reason matching the original text.
type VerifyError struct {
	Kind   error
	Reason string
}

func (e *VerifyError) Error() string { return e.Reason }
func (e *VerifyError) Unwrap() error { return e.Kind }

func invalid(reason string) error { return &VerifyError{Kind: ErrCircuitInvalid, Reason: reason} }

func asInt(v any) (int, bool) {
	n, ok := v.(json.Number)
	if !ok {
		return 0, false
	}
	f, err := n.Float64()
	if err != nil || math.IsInf(f, 0) || math.IsNaN(f) || f != math.Trunc(f) || math.Abs(f) > 1<<30 {
		return 0, false
	}
	return int(f), true
}

func asIntList(v any) ([]int, bool) {
	arr, ok := v.([]any)
	if !ok {
		return nil, false
	}
	out := make([]int, 0, len(arr))
	for _, x := range arr {
		n, ok := asInt(x)
		if !ok {
			return nil, false // JS rejects via Number.isInteger in the wire check
		}
		out = append(out, n)
	}
	return out, true
}

// cleanCircuit ports server/game.js cleanCircuit. raw must be decoded with UseNumber.
func cleanCircuit(l *Level, raw any) (Circuit, error) {
	c, ok := raw.(map[string]any)
	if !ok {
		return Circuit{}, invalid("電路格式錯誤")
	}
	if n, ok := asInt(c["n"]); !ok || n != l.N {
		return Circuit{}, invalid("量子位元數量不符")
	}
	list, ok := c["gates"].([]any)
	if !ok || len(list) > MaxGates {
		return Circuit{}, invalid("邏輯閘數量不合理")
	}
	type span struct{ col, lo, hi int }
	var spans []span
	gates := make([]Gate, 0, len(list))
	for _, item := range list {
		g, ok := item.(map[string]any)
		if !ok {
			return Circuit{}, invalid("未知的邏輯閘")
		}
		typ, _ := g["type"].(string)
		d, ok := Gates[typ]
		if !ok {
			return Circuit{}, invalid("未知的邏輯閘")
		}
		if !l.allows(typ) {
			return Circuit{}, invalid("這一關不能使用 " + d.Label + " 閘")
		}
		col, ok := asInt(g["col"])
		if !ok || col < 0 || col >= l.Cols {
			return Circuit{}, invalid("邏輯閘位置錯誤")
		}
		targetsRaw, isArr := g["targets"].([]any)
		var controlsRaw []any
		if cr, ok := g["controls"].([]any); ok {
			controlsRaw = cr
		}
		nt := d.NT
		if nt == 0 {
			nt = 1
		}
		if !isArr || len(targetsRaw) != nt || len(controlsRaw) != d.NC {
			return Circuit{}, invalid("邏輯閘接線錯誤")
		}
		targets, ok1 := asIntList(targetsRaw)
		controls, ok2 := asIntList(controlsRaw)
		if !ok1 || !ok2 {
			return Circuit{}, invalid("邏輯閘接線錯誤")
		}
		wires := append(append([]int(nil), controls...), targets...)
		seen := map[int]bool{}
		lo, hi := math.MaxInt, math.MinInt
		for _, w := range wires {
			if w < 0 || w >= l.N || seen[w] {
				return Circuit{}, invalid("邏輯閘接線錯誤")
			}
			seen[w] = true
			lo, hi = min(lo, w), max(hi, w)
		}
		for _, s := range spans {
			if s.col == col && !(s.hi < lo || s.lo > hi) {
				return Circuit{}, invalid("同一步的邏輯閘重疊了")
			}
		}
		spans = append(spans, span{col, lo, hi})
		out := Gate{Type: typ, Col: col, Targets: targets, Controls: controls}
		if d.Param {
			n, ok := g["param"].(json.Number)
			f, err := n.Float64()
			if !ok || err != nil || math.IsInf(f, 0) || math.IsNaN(f) {
				return Circuit{}, invalid("角度錯誤")
			}
			out.Param = &f
		}
		gates = append(gates, out)
	}
	return Circuit{N: l.N, Cols: l.Cols, Init: make([]int, l.N), Gates: gates}, nil
}

// Verify ports server/game.js verify. owned answers whether the player holds a gate.
func Verify(l *Level, raw any, owned func(string) bool) (Circuit, error) {
	c, err := cleanCircuit(l, raw)
	if err != nil {
		return Circuit{}, err
	}
	var missing []string
	seen := map[string]bool{}
	for _, g := range c.Gates {
		if !seen[g.Type] {
			seen[g.Type] = true
			if !owned(g.Type) {
				missing = append(missing, Gates[g.Type].Label+" 閘")
			}
		}
	}
	if len(missing) > 0 {
		return Circuit{}, &VerifyError{Kind: ErrGateMissing, Reason: "還沒收集到 " + strings.Join(missing, "、")}
	}
	if !l.check(c) {
		return Circuit{}, &VerifyError{Kind: ErrVerifyFailed, Reason: "模擬結果沒有達成目標"}
	}
	return c, nil
}
