/* ===========================================================
 * 量子電路編輯器
 *  - 拖曳（滑鼠 / 手機觸控都可以）或「點選邏輯閘 → 點格子」放置
 *  - 拖曳已放好的閘可以移動；拖出電路外就移除
 *  - 點一下已放好的閘：調整控制端 / 目標端 / 角度、左右移動、刪除
 * =========================================================== */
(function (Q) {
  'use strict';
  var LABEL_W = 60, END_W = 58;
  var seq = 0;
  function newId() { return 'g' + Date.now().toString(36) + (seq++); }
  function range(n) { var a = []; for (var i = 0; i < n; i++) a.push(i); return a; }

  /* ---------- 電路資料模型 ---------- */
  var C = Q.Circuit = {
    create: function (n, cols) { return { n: n, cols: cols, init: new Array(n).fill(0), gates: [] }; },
    wires: function (g) { return (g.controls || []).concat(g.targets); },
    span: function (g) { var w = C.wires(g); return [Math.min.apply(null, w), Math.max.apply(null, w)]; },
    fits: function (c, g, ignoreId) {
      var w = C.wires(g);
      if (g.col < 0 || g.col >= c.cols) return false;
      for (var i = 0; i < w.length; i++) if (w[i] < 0 || w[i] >= c.n || w.indexOf(w[i]) !== i) return false;
      var sp = C.span(g);
      return !c.gates.some(function (o) {
        if (o.id === ignoreId || o.col !== g.col) return false;
        var os = C.span(o);
        return !(os[1] < sp[0] || os[0] > sp[1]);
      });
    },
    /* 放在第 q 條線時，依序嘗試的擺法 */
    layouts: function (type, q) {
      var d = Q.GATES[type];
      if (d.swap) return [{ c: [], t: [q, q + 1] }, { c: [], t: [q - 1, q] }];
      if (d.nC === 1) return [{ c: [q], t: [q + 1] }, { c: [q], t: [q - 1] }, { c: [q + 1], t: [q] }, { c: [q - 1], t: [q] }];
      if (d.nC === 2) return [{ c: [q, q + 1], t: [q + 2] }, { c: [q - 1, q], t: [q + 1] }, { c: [q - 2, q - 1], t: [q] }];
      return [{ c: [], t: [q] }];
    },
    make: function (c, type, q, col) {
      var d = Q.GATES[type], L = C.layouts(type, q);
      for (var i = 0; i < L.length; i++) {
        var g = { id: newId(), type: type, col: col, controls: L[i].c, targets: L[i].t };
        if (d.param) g.param = d.defParam;
        if (C.fits(c, g)) return g;
      }
      return null;
    },
    clone: function (c) { return JSON.parse(JSON.stringify(c)); }
  };

  /* ---------- 編輯器 ----------
   * opts: host, palette, circuit, allowed[], isUnlocked(type), sandbox(bool),
   *       autoGrow(bool), maxCols, onChange(c), onToast(msg), onLocked(type), onArm(type|null)
   */
  Q.createEditor = function (opts) {
    var ed = { circuit: opts.circuit, step: null, armed: null, history: [], selected: null, outputs: null };
    var host = opts.host, pal = opts.palette;
    host.classList.add('circuit-wrap');
    host.innerHTML = '<div class="circuit"></div>';
    var grid = host.firstChild, hint = null, W = 56, H = 60, drag = null, lastDragEnd = 0;
    var toast = opts.onToast || function () {};

    function find(id) { return ed.circuit.gates.filter(function (g) { return g.id === id; })[0]; }
    function pushHistory() {
      ed.history.push(JSON.stringify(ed.circuit));
      if (ed.history.length > 80) ed.history.shift();
    }
    function grow() {
      var c = ed.circuit;
      if (!opts.autoGrow) return;
      var maxCol = c.gates.reduce(function (m, g) { return Math.max(m, g.col); }, -1);
      while (maxCol >= c.cols - 1 && c.cols < (opts.maxCols || 14)) c.cols++;
    }
    function changed() {
      grow();
      render();
      if (opts.onChange) opts.onChange(ed.circuit);
    }

    /* ---------- 繪製 ---------- */
    function measure() {
      var c = ed.circuit, hw = host.clientWidth || 360, narrow = hw < 420;
      LABEL_W = narrow ? 46 : 60;
      END_W = narrow ? 44 : 58;
      grid.classList.toggle('narrow', narrow);
      var avail = hw - LABEL_W - END_W - 4;
      W = Math.max(narrow ? 40 : 46, Math.min(66, Math.floor(avail / c.cols)));
      H = Math.max(narrow ? 50 : 54, Math.min(64, W + 6));
    }

    function part(g, cls, q, w, h, inner, extra) {
      var d = Q.GATES[g.type];
      var x = LABEL_W + g.col * W + W / 2, y = q * H + H / 2;
      var fut = ed.step != null && g.col > ed.step ? ' future' : '';
      var sel = ed.selected === g.id ? ' selected' : '';
      return '<div class="gp ' + cls + ' cat-' + d.cat + fut + sel + '" data-gid="' + g.id + '" data-w="' + q + '"' +
        ' style="left:' + (x - w / 2) + 'px;top:' + (y - h / 2) + 'px;width:' + w + 'px;height:' + h + 'px' + (extra || '') + '">' + (inner || '') + '</div>';
    }

    function gateHTML(g) {
      var d = Q.GATES[g.type], sz = Math.min(W, H) - 12, out = '';
      if (!d.nC && !d.swap) {
        var sub = d.param ? '<small>' + Q.fmtAngle(g.param) + '</small>' : '';
        return part(g, 'g-box' + (d.param ? ' has-param' : ''), g.targets[0], sz, sz,
          '<b>' + Q.gateLabelHTML(d) + '</b>' + sub);
      }
      var sp = C.span(g), x = LABEL_W + g.col * W + W / 2;
      var fut = ed.step != null && g.col > ed.step ? ' future' : '';
      out += '<div class="g-line' + fut + '" style="left:' + (x - 0.75) + 'px;top:' + (sp[0] * H + H / 2) + 'px;height:' + ((sp[1] - sp[0]) * H) + 'px"></div>';
      g.controls.forEach(function (q) { out += part(g, 'g-dot', q, 38, 38); });
      g.targets.forEach(function (q) {
        if (d.swap) out += part(g, 'g-swap', q, 38, 38);
        else if (d.base === 'X') out += part(g, 'g-plus', q, 38, 38);
        else out += part(g, 'g-box small', q, sz * 0.78, sz * 0.78, '<b>' + d.base + '</b>');
      });
      return out;
    }

    function render() {
      var c = ed.circuit;
      measure();
      grid.style.width = (LABEL_W + c.cols * W + END_W) + 'px';
      grid.style.height = (c.n * H) + 'px';
      var h = '';
      for (var k = 0; k < c.cols; k++) {
        var cls = 'col' + (ed.step != null && k > ed.step ? ' future' : '') + (ed.step === k ? ' current' : '');
        h += '<div class="' + cls + '" style="left:' + (LABEL_W + k * W) + 'px;width:' + W + 'px"><span class="col-no">' + (k + 1) + '</span></div>';
      }
      for (var q = 0; q < c.n; q++) {
        var y = q * H + H / 2, p = ed.outputs ? ed.outputs[q] : (c.init[q] ? 1 : 0);
        h += '<div class="wire" style="top:' + y + 'px;left:' + (LABEL_W - 6) + 'px;width:' + (c.cols * W + 12) + 'px"></div>';
        h += '<button type="button" class="qlabel' + (opts.sandbox ? ' toggle' : '') + '" data-init="' + q + '" style="top:' + (q * H) + 'px;height:' + H + 'px;width:' + LABEL_W + 'px"' +
          (opts.sandbox ? ' title="點一下切換初始值"' : ' tabindex="-1"') + '><span class="qn">q' + q + '</span><span class="ket">|' + (c.init[q] ? 1 : 0) + '⟩</span></button>';
        h += '<div class="qout" data-q="' + q + '" style="top:' + (q * H) + 'px;height:' + H + 'px;left:' + (LABEL_W + c.cols * W) + 'px;width:' + END_W + 'px">' +
          '<div class="meter"><i style="height:' + (p * 100).toFixed(1) + '%"></i></div><span>' + Math.round(p * 100) + '%</span></div>';
      }
      c.gates.forEach(function (g) { h += gateHTML(g); });
      grid.innerHTML = h + '<div class="drop-hint hidden"></div>';
      hint = grid.querySelector('.drop-hint');
    }

    function renderPalette() {
      if (!pal) return;
      pal.innerHTML = opts.allowed.map(function (t) {
        var d = Q.GATES[t], un = opts.isUnlocked(t);
        return '<button type="button" class="pal-item cat-' + d.cat + (un ? '' : ' locked') + (ed.armed === t ? ' armed' : '') + '" data-pal="' + t + '" title="' + d.name + '">' +
          Q.gateIcon(t, 40) + '<span class="pal-name">' + (un ? d.short : '未取得') + '</span>' + (un ? '' : '<span class="pal-lock">' + Q.UI.icon('lock', 16) + '</span>') + '</button>';
      }).join('');
    }

    /* ---------- 座標 → 格子 ---------- */
    function cellAt(x, y) {
      var c = ed.circuit, r = grid.getBoundingClientRect();
      var lx = x - r.left - LABEL_W, ly = y - r.top;
      if (lx < -W * 0.6 || lx > c.cols * W + W * 0.4 || ly < -H * 0.45 || ly > c.n * H + H * 0.45) return null;
      return {
        col: Math.max(0, Math.min(c.cols - 1, Math.floor(lx / W))),
        q: Math.max(0, Math.min(c.n - 1, Math.floor(ly / H)))
      };
    }

    function proposal(cell) {
      var c = ed.circuit;
      if (drag.kind === 'new') {
        if (Q.gateWidth(drag.type) > c.n) return { bad: true, g: null };
        var g = C.make(c, drag.type, cell.q, cell.col);
        if (g) return { g: g };
        var L = C.layouts(drag.type, cell.q)[0];
        return { bad: true, g: { type: drag.type, col: cell.col, controls: L.c, targets: L.t } };
      }
      var g0 = find(drag.gid), dq = cell.q - drag.grabWire;
      var mv = JSON.parse(JSON.stringify(g0));
      mv.col = cell.col;
      mv.controls = g0.controls.map(function (w) { return w + dq; });
      mv.targets = g0.targets.map(function (w) { return w + dq; });
      return C.fits(c, mv, g0.id) ? { g: mv } : { bad: true, g: mv };
    }

    function showHint(pr) {
      if (!pr || !pr.g) { hint.classList.add('hidden'); return; }
      var sp = C.span(pr.g), n = ed.circuit.n;
      var a = Math.max(0, sp[0]), b = Math.min(n - 1, sp[1]);
      hint.className = 'drop-hint ' + (pr.bad ? 'bad' : 'ok');
      hint.style.left = (LABEL_W + pr.g.col * W + 2) + 'px';
      hint.style.top = (a * H + 2) + 'px';
      hint.style.width = (W - 4) + 'px';
      hint.style.height = ((b - a + 1) * H - 4) + 'px';
    }

    /* ---------- 拖曳 ---------- */
    function onDown(e) {
      if (e.button != null && e.button > 0) return;
      var pItem = e.target.closest('[data-pal]');
      var gp = e.target.closest('[data-gid]');
      if (pItem && pal && pal.contains(pItem)) {
        drag = { kind: 'new', type: pItem.dataset.pal, locked: pItem.classList.contains('locked') };
      } else if (gp && grid.contains(gp)) {
        var g = find(gp.dataset.gid);
        if (!g) return;
        drag = { kind: 'move', gid: g.id, type: g.type, grabWire: +gp.dataset.w };
      } else return;
      drag.x0 = e.clientX; drag.y0 = e.clientY; drag.started = false; drag.touch = e.pointerType === 'touch';
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onCancel);
      e.preventDefault();
    }

    function startDrag() {
      drag.started = true;
      var gh = document.createElement('div');
      gh.className = 'drag-ghost' + (drag.touch ? ' touch' : '');
      gh.innerHTML = Q.gateIcon(drag.type, 50) + '<span class="trash">' + Q.UI.icon('trash', 14) + '</span>';
      document.body.appendChild(gh);
      drag.ghost = gh;
      document.body.classList.add('dragging');
      if (drag.kind === 'move') grid.querySelectorAll('[data-gid="' + drag.gid + '"]').forEach(function (el) { el.classList.add('lifting'); });
    }

    function onMove(e) {
      if (!drag) return;
      if (!drag.started) {
        if (Math.abs(e.clientX - drag.x0) + Math.abs(e.clientY - drag.y0) < 7) return;
        if (drag.locked) { cleanup(); return; }
        startDrag();
      }
      drag.ghost.style.left = e.clientX + 'px';
      drag.ghost.style.top = e.clientY + 'px';
      var cell = cellAt(e.clientX, e.clientY);
      drag.pr = cell ? proposal(cell) : null;
      showHint(drag.pr);
      drag.ghost.classList.toggle('del', !cell && drag.kind === 'move');
      drag.ghost.classList.toggle('bad', !!(drag.pr && drag.pr.bad));
    }

    function onUp(e) {
      if (!drag) return;
      var d = drag;
      if (!d.started) { cleanup(); tap(d); return; }
      var cell = cellAt(e.clientX, e.clientY);
      var pr = cell ? proposal(cell) : null;
      cleanup();
      lastDragEnd = Date.now();
      var c = ed.circuit;
      if (d.kind === 'new') {
        if (!pr) return;
        if (pr.bad) { toast(pr.g ? '這裡放不下（被其他閘佔用或超出範圍）' : Q.GATES[d.type].name + ' 需要至少 ' + Q.gateWidth(d.type) + ' 個量子位元'); return; }
        pushHistory(); c.gates.push(pr.g); changed();
      } else {
        var g = find(d.gid);
        if (!g) return;
        if (!cell) { pushHistory(); c.gates.splice(c.gates.indexOf(g), 1); toast('已移除 ' + Q.GATES[g.type].name); changed(); return; }
        if (pr.bad) { toast('這裡放不下喔'); render(); return; }
        pushHistory(); g.col = pr.g.col; g.controls = pr.g.controls; g.targets = pr.g.targets; changed();
      }
    }

    function onCancel() { cleanup(); render(); }

    function cleanup() {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      if (drag && drag.ghost) drag.ghost.remove();
      document.body.classList.remove('dragging');
      grid.querySelectorAll('.lifting').forEach(function (el) { el.classList.remove('lifting'); });
      if (hint) hint.classList.add('hidden');
      drag = null;
    }

    function tap(d) {
      if (d.kind === 'new') {
        if (d.locked) { if (opts.onLocked) opts.onLocked(d.type); return; }
        ed.armed = ed.armed === d.type ? null : d.type;
        renderPalette();
        if (opts.onArm) opts.onArm(ed.armed);
      } else openSheet(d.gid);
    }

    /* 點格子放置（已選取邏輯閘時） */
    grid.addEventListener('click', function (e) {
      if (Date.now() - lastDragEnd < 400 || e.target.closest('[data-gid]')) return;
      var c = ed.circuit;
      var lab = e.target.closest('[data-init]');
      if (lab) {
        if (opts.sandbox) { pushHistory(); var q = +lab.dataset.init; c.init[q] = c.init[q] ? 0 : 1; changed(); }
        return;
      }
      if (!ed.armed) { toast('先點選上方的邏輯閘，或直接把它拖到線上'); return; }
      var cell = cellAt(e.clientX, e.clientY);
      if (!cell) return;
      if (Q.gateWidth(ed.armed) > c.n) { toast(Q.GATES[ed.armed].name + ' 需要至少 ' + Q.gateWidth(ed.armed) + ' 個量子位元'); return; }
      var g = C.make(c, ed.armed, cell.q, cell.col);
      if (!g) { toast('這一格已經有東西了'); return; }
      pushHistory(); c.gates.push(g); changed();
    });

    host.addEventListener('pointerdown', onDown);
    if (pal) pal.addEventListener('pointerdown', onDown);
    var onResize = function () { if (!drag) render(); };
    window.addEventListener('resize', onResize);

    /* ---------- 閘的設定面板 ---------- */
    function openSheet(gid) {
      var g0 = find(gid);
      if (!g0) return;
      var snap = JSON.stringify(ed.circuit);
      ed.selected = gid;
      render();
      var dlg = Q.UI.modal('', {
        sheet: true, cls: 'gate-sheet',
        onClick: function (e, close) {
          var b = e.target.closest('button');
          if (!b) return;
          var g = find(gid), c = ed.circuit;
          if (!g) { close(); return; }
          if (b.dataset.role) {
            var rp = b.dataset.role.split(':'), key = rp[0], idx = +rp[1], q = +b.dataset.q;
            var t = JSON.parse(JSON.stringify(g)), cur = t[key][idx];
            ['controls', 'targets'].forEach(function (k2) {
              t[k2] = t[k2].map(function (w, j) { return (w === q && !(k2 === key && j === idx)) ? cur : w; });
            });
            t[key][idx] = q;
            tryApply(g, t);
          } else if (b.dataset.ang) {
            g.param = parseFloat(b.dataset.ang) * Math.PI; changed(); fill();
          } else if (b.dataset.act === 'flip') {
            var t2 = JSON.parse(JSON.stringify(g));
            t2.controls = g.targets.slice(); t2.targets = g.controls.slice();
            tryApply(g, t2);
          } else if (b.dataset.act === 'left' || b.dataset.act === 'right') {
            var t3 = JSON.parse(JSON.stringify(g));
            t3.col += b.dataset.act === 'left' ? -1 : 1;
            if (t3.col >= c.cols && opts.autoGrow && c.cols < (opts.maxCols || 14)) c.cols++;
            tryApply(g, t3);
          } else if (b.dataset.act === 'del') {
            c.gates.splice(c.gates.indexOf(g), 1); close();
          } else if (b.dataset.act === 'done') close();
        },
        onClose: function () {
          ed.selected = null;
          if (JSON.stringify(ed.circuit) !== snap) { ed.history.push(snap); }
          changed();
        }
      });

      function tryApply(g, t) {
        if (!C.fits(ed.circuit, t, g.id)) { toast('那個位置被同一步的其他閘擋住了'); return; }
        g.col = t.col; g.controls = t.controls; g.targets = t.targets;
        changed(); fill();
      }

      function fill() {
        var g = find(gid), c = ed.circuit;
        if (!g) return;
        var d = Q.GATES[g.type];
        var h = '<div class="sheet-head">' + Q.gateIcon(g.type, 48) + '<div><h3>' + d.name + '</h3><p>' + d.desc + '</p></div></div>';
        if (d.nC || d.swap) {
          var roles = d.swap ? [['targets', 0, '交換 A'], ['targets', 1, '交換 B']] :
            g.controls.map(function (_, i) { return ['controls', i, '控制端 ●' + (d.nC > 1 ? ' ' + (i + 1) : '')]; })
              .concat([['targets', 0, d.base === 'X' ? '目標端 ⊕' : '目標端 ' + d.base]]);
          roles.forEach(function (r) {
            h += '<div class="role"><span>' + r[2] + '</span><div class="qsel">' + range(c.n).map(function (q) {
              return '<button type="button" data-role="' + r[0] + ':' + r[1] + '" data-q="' + q + '" class="' + (g[r[0]][r[1]] === q ? 'on' : '') + '">q' + q + '</button>';
            }).join('') + '</div></div>';
          });
          if (!d.swap && d.nC === 1) h += '<button type="button" class="btn btn--line btn--sm" data-act="flip">對調控制端與目標端</button>';
        }
        if (d.param) {
          h += '<div class="angle"><div class="angle-val">角度 θ = <b>' + Q.fmtAngle(g.param) + '</b></div>' +
            '<input type="range" min="0" max="32" step="1" value="' + Math.round(g.param / (Math.PI / 16)) + '" class="ang-range" aria-label="角度">' +
            '<div class="presets">' + [['π/4', 0.25], ['π/2', 0.5], ['π', 1], ['3π/2', 1.5], ['2π/3', 2 / 3]].map(function (p) {
              return '<button type="button" class="btn btn--line btn--sm" data-ang="' + p[1] + '">' + p[0] + '</button>';
            }).join('') + '</div></div>';
        }
        h += '<div class="sheet-actions"><button type="button" class="btn btn--line" data-act="left">' + Q.UI.icon('arrow-left') + '左移一步</button>' +
          '<button type="button" class="btn btn--line" data-act="right">右移一步' + Q.UI.icon('arrow-right') + '</button>' +
          '<button type="button" class="btn btn--line" data-act="del">' + Q.UI.icon('trash') + '移除</button><button type="button" class="btn btn--ink" data-act="done">完成</button></div>';
        dlg.el.innerHTML = h;
        var rg = dlg.el.querySelector('.ang-range');
        if (rg) rg.addEventListener('input', function () {
          var gg = find(gid);
          gg.param = (+rg.value) * Math.PI / 16;
          dlg.el.querySelector('.angle-val b').textContent = Q.fmtAngle(gg.param);
          changed();
        });
      }
      fill();
    }

    /* ---------- 對外方法 ---------- */
    ed.render = render;
    ed.renderPalette = renderPalette;
    ed.setCircuit = function (c) { ed.circuit = c; ed.history = []; changed(); };
    ed.setStep = function (k) { ed.step = k; render(); };
    ed.setOutputs = function (arr) {
      ed.outputs = arr;
      grid.querySelectorAll('.qout').forEach(function (el) {
        var p = arr[+el.dataset.q] || 0;
        el.querySelector('i').style.height = (p * 100).toFixed(1) + '%';
        el.querySelector('span').textContent = Math.round(p * 100) + '%';
      });
    };
    ed.undo = function () {
      if (!ed.history.length) { toast('沒有可以復原的步驟'); return; }
      ed.circuit = JSON.parse(ed.history.pop());
      changed();
    };
    ed.clear = function () {
      if (!ed.circuit.gates.length) return;
      pushHistory();
      ed.circuit.gates = [];
      changed();
    };
    ed.mutate = function (fn) { pushHistory(); fn(ed.circuit); changed(); };
    ed.destroy = function () { window.removeEventListener('resize', onResize); cleanup(); };

    renderPalette();
    render();
    return ed;
  };
})(window.Q);
