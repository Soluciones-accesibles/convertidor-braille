/* Percusión en braille, en el formato de partitura por instrumentos (compás sobre compás):
   una leyenda «Nombre del instrumento ...... >AB'» y, en cada sistema, una línea por instrumento
   que empieza con su abreviatura, con los compases alineados en columnas.
   PERCB.detect(texto, modo) · PERCB.parse(texto, modo) → pieza para la interfaz (con xml, desc y play)
   PERCB.render(score, opts) → { text, unicode, pages, warnings } (lo usa M2B.render con una batería) */
var PERCB = (function () {
  'use strict';
  var SP = 0, NUM = 60, PFX = 28, DOT3 = 4, GUIDE = 16;
  var LET = { 1: 'a', 3: 'b', 9: 'c', 25: 'd', 17: 'e', 11: 'f', 27: 'g', 19: 'h', 10: 'i', 26: 'j', 5: 'k', 7: 'l', 13: 'm', 29: 'n', 21: 'o', 15: 'p', 31: 'q', 23: 'r', 14: 's', 30: 't', 37: 'u', 39: 'v', 58: 'w', 45: 'x', 61: 'y', 53: 'z' };
  var LETDOTS = {}; Object.keys(LET).forEach(function (k) { LETDOTS[LET[k]] = +k; });
  var UPDIG = { 1: 1, 3: 2, 9: 3, 25: 4, 17: 5, 11: 6, 27: 7, 19: 8, 10: 9, 26: 0 };
  var LOWDIG = { 2: 1, 6: 2, 18: 3, 50: 4, 34: 5, 22: 6, 54: 7, 38: 8, 20: 9, 52: 0 };
  var DIGUP = {}, DIGLOW = {};
  Object.keys(UPDIG).forEach(function (k) { DIGUP[UPDIG[k]] = +k; });
  Object.keys(LOWDIG).forEach(function (k) { DIGLOW[LOWDIG[k]] = +k; });
  var STEP_OF = { 25: 0, 17: 1, 11: 2, 27: 3, 19: 4, 10: 5, 26: 6 }; // do re mi fa sol la si (puntos 1 2 4 5)
  var STEP_DOTS = [25, 17, 11, 27, 19, 10, 26];
  var OCT_OF = { 8: 1, 24: 2, 56: 3, 16: 4, 40: 5, 48: 6, 32: 7 };
  var OCT_DOTS = { 1: 8, 2: 24, 3: 56, 4: 16, 5: 40, 6: 48, 7: 32 };
  var RESTS = { 13: 0, 37: 1, 39: 2, 45: 3 }; // redonda, blanca, negra, corchea (o semicorchea… en valores pequeños)
  var REPEAT = 54, FINAL = [35, 5], REP_START = [35, 54], REP_END = [35, 6];
  var TPQ = 192; // como la interfaz
  var BIG = [TPQ * 4, TPQ * 2, TPQ, TPQ / 2], SMALL = [TPQ / 4, TPQ / 8, TPQ / 16, TPQ / 32];
  var NAMES = ['redonda', 'blanca', 'negra', 'corchea', 'semicorchea', 'fusa', 'semifusa', 'garrapatea'];
  var TYPE_MX = ['whole', 'half', 'quarter', 'eighth', '16th', '32nd', '64th', '128th'];

  function cellsOf(line, mode) { return B2M.cells(line, mode); }
  function isLetter(d) { return LET.hasOwnProperty(d); }
  // «>CH'» al comienzo: devuelve { abbr, end }
  function prefixAt(c, i) {
    if (c[i] !== PFX) return null;
    var k = i + 1, s = '';
    while (k < c.length && isLetter(c[k])) { s += LET[c[k]]; k++; }
    if (!s || s.length > 5 || c[k] !== DOT3) return null;
    return { abbr: s, end: k + 1 };
  }
  function textOf(cells) { // texto sencillo: letras, mayúsculas (puntos 46 o 6), números, guion
    var out = '', cap = false, num = false;
    cells.forEach(function (d) {
      if (d === SP) { out += ' '; num = false; return; }
      if (d === NUM) { num = true; return; }
      if (d === 40 || d === 32) { cap = true; num = false; return; }
      if (d === 36) { out += '-'; num = false; return; }
      if (num && UPDIG.hasOwnProperty(d)) { out += UPDIG[d]; return; }
      if (isLetter(d)) { var l = LET[d]; out += cap ? l.toUpperCase() : l; cap = false; num = false; return; }
      num = false;
    });
    return out.replace(/\s+/g, ' ').trim();
  }
  function numberOnly(c) { // línea con sólo un número: «#G» (compás) o «#B» (página)
    var t = c.filter(function (d) { return d !== SP; });
    if (t.length < 2 || t[0] !== NUM) return null;
    var n = '';
    for (var k = 1; k < t.length; k++) { if (!UPDIG.hasOwnProperty(t[k])) return null; n += UPDIG[t[k]]; }
    return +n;
  }
  function timeSig(c) { // «#D4» = 4/4
    var t = c.filter(function (d) { return d !== SP; });
    if (t[0] !== NUM) return null;
    var k = 1, a = '', b = '';
    while (k < t.length && UPDIG.hasOwnProperty(t[k])) a += UPDIG[t[k++]];
    while (k < t.length && LOWDIG.hasOwnProperty(t[k])) b += LOWDIG[t[k++]];
    if (!a || !b || k < t.length) return null;
    return { beats: +a, type: +b };
  }

  function detect(text, mode) {
    if (mode === 'unicode') mode = null;
    var lines = String(text).replace(/\f/g, '').split(/\r?\n/), n = 0, leg = 0;
    for (var i = 0; i < lines.length && i < 400; i++) {
      var c = cellsOf(lines[i], mode);
      var p = prefixAt(c, 0);
      if (p && c[p.end] === SP) n++;
      else if (c.some(function (d, k) { return d === PFX && prefixAt(c, k) && k > 3; })) leg++;
    }
    return n >= 2 && leg >= 1;
  }

  // ---------------------------------------------------------------- lectura
  function parse(text, opts) {
    opts = opts || {};
    var mode = opts.mode;
    var lines = String(text).replace(/\f/g, '').split(/\r?\n/);
    var warnings = [];
    function warn(line, col, msg) { warnings.push({ line: line, col: col, msg: msg }); }
    var legend = {}, order = [], time = null, title = '', firstMusic = -1;
    var systems = [], sys = null;
    lines.forEach(function (raw, li) {
      var c = cellsOf(raw, mode);
      if (!c.some(function (d) { return d !== SP; })) { sys = null; return; }
      var p = prefixAt(c, 0);
      if (p && c[p.end] === SP) {
        if (firstMusic < 0) firstMusic = li;
        if (!sys) { sys = { start: null, lines: [] }; systems.push(sys); }
        sys.lines.push({ abbr: p.abbr, cells: c.slice(p.end + 1), line: li + 1, col: p.end + 2 });
        return;
      }
      // leyenda: nombre, puntos guía y abreviatura
      for (var k = 1; k < c.length; k++) {
        var q = prefixAt(c, k);
        if (q && c[k - 1] === SP) {
          var nameCells = c.slice(0, k);
          while (nameCells.length && (nameCells[nameCells.length - 1] === SP || nameCells[nameCells.length - 1] === GUIDE)) nameCells.pop();
          var name = textOf(nameCells);
          if (!legend[q.abbr]) order.push(q.abbr);
          legend[q.abbr] = name;
          return;
        }
      }
      var ts = timeSig(c);
      if (ts) { if (!time) time = ts; else if (sys === null) { sys = { start: null, lines: [], time: ts }; systems.push(sys); } return; }
      var nb = numberOnly(c);
      if (nb !== null) {
        var ind = c.findIndex(function (x) { return x !== SP; });
        if (ind < 20) { sys = { start: nb, lines: [] }; systems.push(sys); } // número de compás (a la izquierda); los de página van a la derecha
        return;
      }
      if (firstMusic < 0 && !order.length && !title) title = textOf(c);
    });
    time = time || { beats: 4, type: 4 };
    // instrumentos
    var inst = {};
    order.forEach(function (ab) { inst[ab] = { abbr: ab, name: legend[ab], drum: DRUMS.byName(legend[ab]), hits: [], measures: [] }; });
    systems.forEach(function (s) { s.lines.forEach(function (l) { if (!inst[l.abbr]) { order.push(l.abbr); inst[l.abbr] = { abbr: l.abbr, name: l.abbr.toUpperCase(), drum: null, hits: [], measures: [] }; warn(l.line, 1, 'La abreviatura «' + l.abbr.toUpperCase() + '» no está en la leyenda.'); } }); });
    if (!order.length) throw new Error('No se encontraron líneas de instrumentos de percusión.');
    // compases de cada instrumento
    var measureLen = Math.round(time.beats * TPQ * 4 / time.type), curLen = measureLen;
    var total = 0;
    systems.forEach(function (s) {
      if (s.time) { time = s.time; curLen = Math.round(time.beats * TPQ * 4 / time.type); }
      var counts = [];
      s.lines.forEach(function (l) {
        var I = inst[l.abbr], toks = [], cur = [], col = l.col, startCol = col;
        l.cells.forEach(function (d, k) {
          if (d === SP) { if (cur.length) toks.push({ c: cur, col: startCol }); cur = []; startCol = l.col + k + 1; }
          else cur.push(d);
        });
        if (cur.length) toks.push({ c: cur, col: startCol });
        toks = toks.filter(function (t) { return !t.c.every(function (d) { return d === DOT3; }); });
        toks.forEach(function (t) { I.measures.push(readMeasure(t.c, I, curLen, l.line, t.col, warn)); });
        counts.push(toks.length);
      });
      if (counts.some(function (n) { return n !== counts[0]; })) warn(s.lines[0].line, 1, 'Las líneas de este sistema no tienen el mismo número de compases.');
    });
    var nMeas = Math.max.apply(null, order.map(function (ab) { return inst[ab].measures.length; }));
    // repeticiones de compás
    order.forEach(function (ab) {
      var I = inst[ab];
      I.measures.forEach(function (m, k) {
        if (m.repeat) {
          var prev = I.measures[k - 1];
          var src = prev && !prev.repeat ? prev : prev && prev.resolved;
          m.resolved = src || { items: [], len: m.len, rest: true };
        }
      });
    });
    function real(m) { return m.repeat ? m.resolved : m; }
    // instrumento MIDI de cada línea (por el nombre; si no, por el lugar de su primera nota)
    var usedMidi = {};
    order.forEach(function (ab) {
      var I = inst[ab], d = I.drum;
      if (!d) {
        var fn = null; I.measures.some(function (m) { var r = real(m); return r && r.items.some(function (x) { if (x.note) { fn = x; return true; } return false; }); });
        d = fn ? DRUMS.byDisplay(fn.step, fn.oct, null) : null;
        if (d) warn(0, 0, 'El instrumento «' + I.name + '» no se reconoció por su nombre; se tomó ' + d.name + ' por su lugar en el pentagrama.');
      }
      if (d && usedMidi[d.midi]) { var free = 27; while (usedMidi[free]) free++; d = Object.assign({}, d, { midi: free }); }
      I.drum = d || { midi: 38, head: 'normal', name: I.name, line: 3 };
      usedMidi[I.drum.midi] = 1;
      I.foot = /bass|bombo|kick|pedal|bassdrum/i.test(I.name) || [35, 36, 44].indexOf(I.drum.midi) >= 0;
    });
    // tiempos de cada compás
    var mStart = [], t = 0, lens = [];
    for (var mi = 0; mi < nMeas; mi++) {
      var len = 0;
      order.forEach(function (ab) { var m = inst[ab].measures[mi]; if (m) len = Math.max(len, real(m).len || 0); });
      lens.push(len || measureLen); mStart.push(t); t += lens[mi];
    }
    var bars = [];
    for (var bi = 0; bi < nMeas; bi++) {
      var bb = { start: false, end: false, fin: false };
      order.forEach(function (ab) { var m = inst[ab].measures[bi]; if (m && m.bars) { bb.start = bb.start || m.bars.start; bb.end = bb.end || m.bars.end; bb.fin = bb.fin || m.bars.fin; } });
      bars.push(bb);
    }
    var piece = {
      bars: bars,
      percussion: true, title: title || 'Batería', composer: '', subtitle: '', measureCount: nMeas, warnings: warnings, lyricChunks: [],
      instruments: order.map(function (ab) { return inst[ab]; }), time: time, lens: lens, mStart: mStart, totalTicks: t,
      build: function (meta) { return build(piece, meta || {}); }
    };
    piece.real = real;
    return piece;
  }

  // un compás de una línea: notas y silencios
  function readMeasure(c, I, expected, line, col, warn) {
    var bars = { start: false, end: false, fin: false };
    // signos de repetición: «<7» al comienzo, «<2» al final; y la doble barra final «<K»
    while (c.length >= 2 && c[0] === REP_START[0] && c[1] === REP_START[1]) { bars.start = true; c = c.slice(2); col += 2; }
    for (var guard = 0; guard < 3 && c.length >= 2; guard++) {
      var a2 = c[c.length - 2], b2 = c[c.length - 1];
      if (a2 === REP_END[0] && b2 === REP_END[1]) { bars.end = true; c = c.slice(0, -2); }
      else if (a2 === FINAL[0] && b2 === FINAL[1]) { bars.fin = true; c = c.slice(0, -2); }
      else break;
    }
    if (c.length === 1 && c[0] === REPEAT) return { repeat: true, len: expected, bars: bars };
    var items = [], k = 0, prev = I.prevDiat;
    var oct = null, tripLeft = 0;
    while (k < c.length) {
      var d = c[k];
      if (d === 6 && k + 1 < c.length) { tripLeft = 3; k++; continue; } // signo de tresillo
      if (OCT_OF.hasOwnProperty(d) && k + 1 < c.length && STEP_OF.hasOwnProperty(c[k + 1] & 27) && !RESTS.hasOwnProperty(c[k + 1])) { oct = OCT_OF[d]; k++; continue; }
      if (d === 8 && c[k + 1] === 9) { if (items.length) items[items.length - 1].tie = true; k += 2; continue; } // ligadura
      if (RESTS.hasOwnProperty(d)) {
        var it = { rest: true, cls: RESTS[d], dots: 0, col: col + k }; k++;
        if (tripLeft) { it.trip = true; tripLeft--; }
        while (c[k] === DOT3) { it.dots++; k++; }
        items.push(it); continue;
      }
      if (STEP_OF.hasOwnProperty(d & 27) && (d & ~(27 | 4 | 32)) === 0) {
        var step = STEP_OF[d & 27], cls = (d & 4 ? (d & 32 ? 0 : 1) : (d & 32 ? 2 : 3));
        var o;
        if (oct !== null) o = oct;
        else if (prev === undefined || prev === null) { o = 4; warn(line, col + k, 'Falta el signo de octava de la primera nota; se tomó la cuarta octava.'); }
        else {
          // sin signo: la más cercana si es una 2.ª o 3.ª; si no, la misma octava
          var po = Math.floor(prev / 7), best = null;
          [po - 1, po, po + 1].forEach(function (oo) { var dd = Math.abs(oo * 7 + step - prev); if (dd <= 2 && (best === null || dd < Math.abs(best * 7 + step - prev))) best = oo; });
          o = best !== null ? best : po;
        }
        oct = null;
        var nt = { note: true, step: step, oct: o, cls: cls, dots: 0, col: col + k }; k++;
        if (tripLeft) { nt.trip = true; tripLeft--; }
        while (c[k] === DOT3) { nt.dots++; k++; }
        items.push(nt); prev = o * 7 + step; continue;
      }
      warn(line, col + k, 'Signo desconocido en la línea de ' + I.name + ' (puntos ' + dotsName(d) + ').');
      k++;
    }
    I.prevDiat = prev;
    // valores: cada signo vale una figura grande (redonda a corchea) o pequeña (semicorchea a garrapatea);
    // en un grupo, la primera nota lleva su valor y las siguientes se escriben como corcheas (agrupación braille)
    function tv(x, t) { return Math.round(TPQ * 4 / Math.pow(2, t) * (2 - Math.pow(0.5, x.dots)) * (x.trip ? 2 / 3 : 1)); }
    function solve(list) {
      var n = list.length, res = new Array(n), grp = new Array(n), nodes = 0;
      function rec(i, acc, gt) {
        if (acc > expected || ++nodes > 300000) return false;
        if (i === n) return acc === expected;
        var x = list[i], opts = [];
        if (gt !== null && x.note && x.cls === 3 && !x.dots && !x.trip) opts.push({ t: gt, g: true });
        opts.push({ t: x.cls }, { t: x.cls + 4 });
        for (var o = 0; o < opts.length; o++) {
          var t = opts[o].t;
          res[i] = t; grp[i] = !!opts[o].g;
          var ng = opts[o].g ? gt : (x.note && t >= 4 && !x.dots ? t : null);
          if (rec(i + 1, acc + tv(x, t), ng)) return true;
        }
        return false;
      }
      return rec(0, 0, null) ? { types: res, grouped: grp } : null;
    }
    function same(a, b) { return a.note === b.note && a.cls === b.cls && a.dots === b.dots && (!a.note || (a.step === b.step && a.oct === b.oct)); }
    var sol = solve(items);
    if (!sol) {
      // notas repetidas: un mismo golpe escrito dos veces en el original (en un acorde o en otra voz)
      // se exporta a veces como dos notas o dos grupos seguidos; se quita la copia
      var removed = [];
      for (var round = 0; round < 4 && !sol; round++) {
        var found = null;
        for (var kk = Math.floor(items.length / 2); kk >= 1 && !found; kk--) {
          var cands = [];
          for (var st = 0; st + 2 * kk <= items.length; st++) {
            var ok = true, hasNote = false;
            for (var q = 0; q < kk && ok; q++) { ok = same(items[st + q], items[st + kk + q]); if (items[st + q].note) hasNote = true; }
            if (!ok || !hasNote) continue;
            var run = 2; while (st + (run + 1) * kk <= items.length) { var ok2 = true; for (var q2 = 0; q2 < kk && ok2; q2++) ok2 = same(items[st + q2], items[st + run * kk + q2]); if (!ok2) break; run++; }
            cands.push({ st: st, run: run });
          }
          cands.sort(function (a, b) { return b.run - a.run || a.st - b.st; });
          for (var ci = 0; ci < cands.length && !found; ci++) {
            var trial = items.slice(); trial.splice(cands[ci].st + kk, kk);
            if (solve(trial)) found = { st: cands[ci].st + kk, k: kk };
          }
          if (!found && kk === 1 && cands.length) found = { st: cands[0].st + 1, k: 1, partial: true };
        }
        if (!found) break;
        removed = removed.concat(items.splice(found.st, found.k));
        sol = solve(items);
      }
      if (sol && removed.length) {
        var nn = removed.filter(function (x) { return x.note; }).length;
        warn(line, col, 'En el compás de ' + I.name + (nn === 1 ? ' sobraba una nota repetida' : ' sobraban ' + nn + ' notas repetidas') + ' (en el original suele ser el mismo golpe escrito dos veces, en un acorde o en otra voz); se ' + (nn === 1 ? 'quitó' : 'quitaron') + '.');
      } else if (removed.length) {
        removed.forEach(function (x) { var at = items.indexOf(items.filter(function (y) { return y.col > x.col; })[0]); items.splice(at < 0 ? items.length : at, 0, x); });
      }
    }
    if (!sol) {
      // tresillos sin su signo: grupos de tres notas iguales seguidas
      for (var g = 0; g + 2 < items.length; g++) {
        var a = items[g], b = items[g + 1], cc = items[g + 2];
        if (a.note && b.note && cc.note && !a.trip && !b.trip && !cc.trip && a.cls === b.cls && b.cls === cc.cls && !a.dots && !b.dots && !cc.dots) {
          a.trip = b.trip = cc.trip = a.guessed = b.guessed = cc.guessed = true; g += 2;
        }
      }
      sol = items.some(function (x) { return x.guessed; }) ? solve(items) : null;
      if (sol) warn(line, col, 'En el compás de ' + I.name + ' faltan los signos de tresillo; se leyeron como tresillos los grupos de tres notas iguales.');
      else items.forEach(function (x) { if (x.guessed) { x.trip = false; x.guessed = false; } });
    }
    var whole = !sol && items.length === 1 && items[0].rest && items[0].cls === 0; // silencio de compás
    if (!sol && !whole) warn(line, col, 'El compás de ' + I.name + ' no suma lo que indica el compás (' + fmtTicks(items.reduce(function (a3, x) { return a3 + tv(x, x.cls); }, 0)) + ' en vez de ' + fmtTicks(expected) + ').');
    var on = 0;
    items.forEach(function (x, xi) {
      x.type = sol ? sol.types[xi] : x.cls;
      x.grouped = sol ? sol.grouped[xi] : false;
      x.ticks = whole ? expected : tv(x, x.type);
      x.small = x.type >= 4;
      x.on = on; on += x.ticks;
    });
    return { items: items, len: Math.max(on, expected), rest: items.every(function (x) { return x.rest; }), bars: bars };
  }
  function dotsName(d) { var s = ''; for (var b = 0; b < 6; b++) if (d & (1 << b)) s += (b + 1); return s || '0'; }
  function fmtTicks(t) { return (t / TPQ) + ' negras'; }

  // ---------------------------------------------------------------- pieza → MusicXML, lectura por compases y sonido
  function typeOf(x) { return x.type !== undefined ? x.type : x.cls + (x.small ? 4 : 0); }
  function build(piece, meta) {
    var I = piece.instruments, real = piece.real, DIV = TPQ;
    var title = meta.title || piece.title;
    var X = [];
    X.push('<?xml version="1.0" encoding="UTF-8" standalone="no"?>');
    X.push('<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">');
    X.push('<score-partwise version="4.0">');
    X.push('  <work><work-title>' + esc(title) + '</work-title></work>');
    X.push('  <identification>' + (meta.composer ? '<creator type="composer">' + esc(meta.composer) + '</creator>' : '') + '<encoding><software>Convertidor de partituras braille</software></encoding></identification>');
    var ins = '', mid = '';
    I.forEach(function (x) {
      var id = 'P1-I' + (x.drum.midi + 1);
      ins += '<score-instrument id="' + id + '"><instrument-name>' + esc(x.name) + '</instrument-name></score-instrument>';
      mid += '<midi-instrument id="' + id + '"><midi-channel>10</midi-channel><midi-unpitched>' + (x.drum.midi + 1) + '</midi-unpitched></midi-instrument>';
    });
    X.push('  <part-list><score-part id="P1"><part-name>Batería</part-name>' + ins + mid + '</score-part></part-list>');
    X.push('  <part id="P1">');
    var desc = [], play = [];
    for (var mi = 0; mi < piece.measureCount; mi++) {
      var len = piece.lens[mi];
      var BB = piece.bars ? piece.bars[mi] : {};
      X.push('    <measure number="' + (mi + 1) + '">');
      if (BB.start) X.push('      <barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>');
      if (mi === 0) X.push('      <attributes><divisions>' + DIV + '</divisions><key><fifths>0</fifths></key><time><beats>' + piece.time.beats + '</beats><beat-type>' + piece.time.type + '</beat-type></time><clef><sign>percussion</sign></clef></attributes>');
      var parts = [];
      // dos voces: manos (arriba) y pies (abajo)
      var pos = 0;
      [false, true].forEach(function (foot, vi) {
        var hits = [];
        I.forEach(function (x) {
          if (x.foot !== foot) return;
          var m = x.measures[mi]; if (!m) return;
          real(m).items.forEach(function (it) { if (it.note) hits.push({ x: x, it: it }); });
        });
        if (!hits.length && vi === 1) return;
        if (vi === 1) { X.push('      <backup><duration>' + pos + '</duration></backup>'); pos = 0; }
        var onsets = []; hits.forEach(function (h) { if (onsets.indexOf(h.it.on) < 0) onsets.push(h.it.on); });
        onsets.sort(function (a, b) { return a - b; });
        var voice = vi + 1, cur = 0, trip = 0;
        function tm(r) {
          if (!r.trip) return { mod: '', not: '' };
          var st = trip % 3 === 0 ? '<tuplet type="start" bracket="yes"/>' : trip % 3 === 2 ? '<tuplet type="stop"/>' : '';
          trip++;
          return { mod: '<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>', not: st ? '<notations>' + st + '</notations>' : '' };
        }
        function rest(to) { durParts(to - cur).forEach(function (r) { var q = tm(r); X.push('      <note><rest/><duration>' + r.t + '</duration><voice>' + voice + '</voice><type>' + r.type + '</type>' + (r.dots ? '<dot/>' : '') + q.mod + q.not + '</note>'); cur += r.t; }); }
        if (!onsets.length) { X.push('      <note><rest measure="yes"/><duration>' + len + '</duration><voice>' + voice + '</voice></note>'); pos = len; return; }
        onsets.forEach(function (on, oi) {
          if (on > cur) rest(on);
          var at = hits.filter(function (h) { return h.it.on === on; });
          var next = oi + 1 < onsets.length ? onsets[oi + 1] : len;
          var want = Math.min(next - on, Math.max.apply(null, at.map(function (h) { return h.it.ticks; })));
          var d = durParts(want)[0] || { t: want, type: 'eighth', dots: 0 };
          var q = tm(d);
          at.forEach(function (h, k) {
            var dr = h.x.drum, disp = { step: h.it.step, oct: h.it.oct };
            X.push('      <note>' + (k ? '<chord/>' : '') + '<unpitched><display-step>' + 'CDEFGAB'.charAt(disp.step) + '</display-step><display-octave>' + disp.oct + '</display-octave></unpitched><duration>' + d.t + '</duration><instrument id="P1-I' + (dr.midi + 1) + '"/><voice>' + voice + '</voice><type>' + d.type + '</type>' + (d.dots ? '<dot/>' : '') +
              q.mod + '<stem>' + (foot ? 'down' : 'up') + '</stem>' + (dr.head && dr.head !== 'normal' ? '<notehead>' + DRUMS.headToMusicXML(dr.head) + '</notehead>' : '') + (k ? '' : q.not) + '</note>');
            play.push({ t: piece.mStart[mi] + on, d: d.t, midi: 60, drum: dr.midi });
          });
          cur = on + d.t;
        });
        if (cur < len) rest(len);
        pos = len;
      });
      if (BB.end) X.push('      <barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"/></barline>');
      X.push('    </measure>');
      // lectura
      if (BB.start) parts.push({ label: 'Repetición', text: 'comienza aquí' });
      I.forEach(function (x) {
        var m = x.measures[mi]; if (!m) return;
        var txt = m.repeat ? 'repite el compás anterior' : real(m).rest ? 'silencio' : describe(real(m).items);
        parts.push({ label: x.name, text: txt });
      });
      if (BB.end) parts.push({ label: 'Repetición', text: 'se repite desde el comienzo de la repetición' });
      desc.push({ n: mi + 1, parts: parts });
    }
    if (!(piece.bars && piece.bars[piece.measureCount - 1].end)) X[X.length - 1] = X[X.length - 1].replace('</measure>', '<barline location="right"><bar-style>light-heavy</bar-style></barline></measure>');
    X.push('  </part>', '</score-partwise>');
    return { xml: X.join('\n'), desc: desc, play: play, mStart: piece.mStart, totalTicks: piece.totalTicks, title: title };
  }
  // figuras que suman t; si no se puede, en tresillos (3 en el tiempo de 2)
  function durParts(t) {
    var sp = split(t), sum = sp.reduce(function (a, x) { return a + x.t; }, 0);
    if (sum === t) return sp;
    var out = [];
    [TPQ * 4 / 3, TPQ * 2 / 3, TPQ / 3, TPQ / 6, TPQ / 12].some(function (u) {
      if (t % u !== 0) return false;
      var base = split(u * 1.5)[0];
      for (var k = 0; k < t / u; k++) out.push({ t: u, type: base.type, dots: 0, trip: true });
      return true;
    });
    return out.length ? out : sp;
  }
  function split(t) { // figuras (con puntillo) que suman t
    var out = [], left = t, guard = 0;
    var vals = [];
    for (var k = 0; k < 7; k++) { var b = TPQ * 4 / Math.pow(2, k); vals.push({ t: b * 1.5, type: TYPE_MX[k], dots: 1 }, { t: b, type: TYPE_MX[k], dots: 0 }); }
    vals.sort(function (a, b) { return b.t - a.t; });
    while (left > 0 && guard++ < 30) {
      var v = vals.filter(function (x) { return x.t <= left && x.t === Math.round(x.t); })[0];
      if (!v) break;
      out.push(v); left -= v.t;
    }
    return out;
  }
  function describe(items) {
    var words = [], last = null, n = 0;
    function flush() { if (last) words.push(n > 1 ? n + ' ' + plural(last) : last); }
    function plural(w) { return w.replace(/^silencio de (\w+)/, 'silencios de $1').replace(/^(\w+)( con puntillo)?$/, function (m, a, b) { return a + 's' + (b || ''); }); }
    items.forEach(function (x) {
      var w = (x.rest ? 'silencio de ' : '') + NAMES[typeOf(x)] + (x.dots ? ' con puntillo' : '');
      if (w === last) n++; else { flush(); last = w; n = 1; }
    });
    flush();
    return words.join(', ');
  }
  function esc(t) { return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

  // ---------------------------------------------------------------- escritura: partitura (M2B) → braille
  function render(score, opts) {
    opts = opts || {};
    var W = opts.width || 40, H = opts.height || 25, table = opts.table || 'es';
    var warnings = [];
    var part = score.parts.filter(function (p) { return p.percussion; })[0];
    if (!part) return null;
    // instrumentos (por MIDI) y sus golpes por compás
    var insts = {}, list = [];
    part.measures.forEach(function (m, mi) {
      var div = m.divisions || 1;
      m.events.forEach(function (e) {
        if (e.kind !== 'note' || e.grace) return;
        e.pitches.forEach(function (p) {
          var d = DRUMS.of(p), key = d.midi;
          if (!insts[key]) { insts[key] = { midi: key, name: p.inst || d.name, step: p.step, oct: p.oct, hits: {} }; list.push(insts[key]); }
          var I = insts[key];
          (I.hits[mi] = I.hits[mi] || []).push({ on: Math.round(e.onset * TPQ / div), dur: Math.round((e.q || 0.5) * TPQ), step: p.step, oct: p.oct });
        });
      });
    });
    if (!list.length) return null;
    list.sort(function (a, b) { return (b.oct * 7 + b.step) - (a.oct * 7 + a.step) || a.midi - b.midi; });
    // abreviaturas: iniciales de las dos primeras palabras
    var usedAb = {};
    list.forEach(function (I) {
      var w = String(I.name).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z\s-]/g, ' ').split(/[\s-]+/).filter(Boolean);
      var cand = w.length >= 2 ? w[0][0] + w[1][0] : (w[0] || 'x').slice(0, 2);
      if (cand.length < 2) cand = (cand + 'x').slice(0, 2);
      var k = 2, base = w.join('');
      while (usedAb[cand] && k < base.length) { cand = cand[0] + base[k++]; }
      var n = 2; while (usedAb[cand]) cand = cand.slice(0, 2) + LET[DIGUP[n++] || 1];
      usedAb[cand] = 1; I.abbr = cand;
    });
    // compases de cada instrumento en celdas
    var nMeas = part.measures.length;
    list.forEach(function (I) {
      I.cells = [];
      var prevKey = null;
      for (var mi = 0; mi < nMeas; mi++) {
        var m = part.measures[mi], len = Math.round((m.time ? m.time.beats * 4 / m.time.type : m.length || 4) * TPQ);
        var hits = (I.hits[mi] || []).sort(function (a, b) { return a.on - b.on || b.dur - a.dur; })
          .filter(function (h, k, arr) { return !k || arr[k - 1].on !== h.on; }); // el mismo golpe escrito dos veces va una sola vez
        var cells, key;
        if (!hits.length) { cells = [13]; key = 'rest'; }
        else {
          cells = []; var cur = 0, prev = null, trip = 0;
          // figura de cada golpe
          var plan = [], c0 = 0;
          hits.forEach(function (h, k) {
            if (h.on < c0) return;
            var next = k + 1 < hits.length ? hits[k + 1].on : len;
            var dur = Math.min(h.dur, next - h.on);
            var sp0 = durParts(dur)[0] || { t: dur, type: 'eighth', dots: 0 };
            plan.push({ h: h, sp: sp0 }); c0 = h.on + sp0.t;
          });
          // agrupación braille: semicorcheas (o figuras menores) que llenan un tiempo: la primera con su valor, las demás como corcheas
          var beat = (m.time && m.time.type === 8 && m.time.beats % 3 === 0 && m.time.beats > 3) ? TPQ * 1.5 : TPQ * 4 / (m.time ? m.time.type : 4);
          for (var pi = 0; pi < plan.length; pi++) {
            var P = plan[pi], ty = TYPE_MX.indexOf(P.sp.type);
            if (ty < 4 || P.sp.dots || P.sp.trip || P.h.on % beat !== 0) continue;
            var pj = pi, end = P.h.on;
            while (pj < plan.length && plan[pj].h.on === end && plan[pj].sp.type === P.sp.type && !plan[pj].sp.dots && !plan[pj].sp.trip && end < P.h.on + beat) { end += plan[pj].sp.t; pj++; }
            if (end === P.h.on + beat && pj - pi >= 3) { for (var gq = pi + 1; gq < pj; gq++) plan[gq].grouped = true; pi = pj - 1; }
          }
          plan.forEach(function (P) {
            var h = P.h, sp = P.sp;
            if (h.on > cur) cells = cells.concat(restCells(h.on - cur)), cur = h.on;
            if (sp.trip) { if (trip % 3 === 0) cells.push(6); trip++; }
            var diat = h.oct * 7 + h.step;
            if (prev === null || Math.abs(diat - prev) > 4 || (Math.abs(diat - prev) > 2 && Math.floor(diat / 7) !== Math.floor(prev / 7))) cells.push(OCT_DOTS[h.oct] || 16);
            cells.push(noteCell(h.step, P.grouped ? { type: 'eighth' } : sp));
            if (sp.dots) cells.push(DOT3);
            prev = diat; cur = h.on + sp.t;
          });
          if (cur < len) cells = cells.concat(restCells(len - cur));
          key = cells.join(',');
        }
        var repL = m.barLeft === 'repeat', repR = m.barRight === 'repeat';
        if (key === prevKey && key !== 'rest' && !repL && !(part.measures[mi - 1] && part.measures[mi - 1].barRight === 'repeat')) cells = [REPEAT];
        if (repL) cells = REP_START.concat(cells);
        if (repR) cells = cells.concat(REP_END);
        I.cells.push({ cells: cells, key: key });
        prevKey = key;
      }
      // la doble barra final (si el último compás no termina con un signo de repetición)
      var lastM = I.cells[nMeas - 1], lm = part.measures[nMeas - 1];
      if (lastM && !(lm && lm.barRight === 'repeat')) lastM.cells = lastM.cells.concat(FINAL);
    });
    // líneas de la página
    var out = [];
    function push(cells, keep) { out.push({ cells: cells, keep: keep || 1 }); }
    function txt(s) { return M2B.textCells(s, table); }
    var heads = [score.title, score.subtitle, score.composer, score.arranger ? (table === 'es' ? 'Arreglo: ' : 'Arranged by ') + score.arranger : '', score.rights].filter(Boolean);
    heads.forEach(function (h) { push(centre(txt(h))); });
    if (heads.length) push([]);
    // leyenda
    list.forEach(function (I) {
      var name = txt(I.name), ab = [PFX].concat(I.abbr.split('').map(function (l) { return LETDOTS[l]; })).concat([DOT3]);
      var room = W - ab.length - 2 - name.length - 1;
      var line = name.concat([SP]);
      for (var g = 0; g < room; g++) line.push(GUIDE);
      push(line.concat([SP, SP]).concat(ab));
    });
    push([]);
    var m0 = part.measures[0], ts = m0 && m0.time ? m0.time : { beats: 4, type: 4 };
    push(centre(numberUp(ts.beats).concat(String(ts.type).split('').map(function (d) { return DIGLOW[+d]; }))));
    // sistemas: tantos compases como quepan en el ancho
    var pre = 5, mi = 0, first = true;
    while (mi < nMeas) {
      var cols = [], width = pre;
      while (mi + cols.length < nMeas) {
        var k = mi + cols.length;
        if (cols.length && part.measures[k].barLeft === 'repeat') break; // cada repetición empieza un sistema nuevo
        var cw = Math.max.apply(null, list.map(function (I) { return I.cells[k].cells.length; }));
        if (cols.length && width + cw + (cols.length ? 1 : 0) > W) break;
        cols.push(cw); width += cw + (cols.length > 1 ? 1 : 0);
        if (width > W) break;
      }
      var block = [];
      if (!first) block.push([SP, SP, SP, SP, SP, SP].concat(numberUp(mi + 1)));
      list.forEach(function (I) {
        var line = [PFX].concat(I.abbr.split('').map(function (l) { return LETDOTS[l]; })).concat([DOT3, SP]);
        cols.forEach(function (cw, j) {
          var c = I.cells[mi + j].cells, pad = cw - c.length;
          if (j) line.push(SP);
          line = line.concat(c);
          if (j < cols.length - 1) {
            if (pad >= 6) { line.push(SP); for (var g = 1; g < pad; g++) line.push(DOT3); }
            else for (var g2 = 0; g2 < pad; g2++) line.push(SP);
          }
        });
        block.push(line);
      });
      block.forEach(function (l, k) { push(l, k === 0 ? block.length : 1); });
      push([]);
      mi += cols.length; first = false;
    }
    // páginas
    var pages = [], page = [];
    out.forEach(function (l) {
      if (page.length + l.keep > H && page.length) { pages.push(page); page = []; }
      if (!page.length && !l.cells.length) return;
      page.push(l.cells);
    });
    if (page.length) pages.push(page);
    pages.forEach(function (pg) { while (pg.length && !pg[pg.length - 1].length) pg.pop(); });
    function centre(c) { var pad = Math.max(0, Math.floor((W - c.length) / 2)), l = []; for (var k = 0; k < pad; k++) l.push(SP); return l.concat(c); }
    var nl = opts.newline || '\r\n';
    var toChars = function (cells) {
      return cells.map(function (d) {
        if (d === SP) return ' ';
        if (table === 'unicode') return String.fromCharCode(0x2800 + d);
        return table === 'es' ? (B2M.esChar(d) || '?') : (B2M.NABCC[d] || '?');
      }).join('').replace(/\s+$/, '');
    };
    var text = pages.map(function (pg) { return pg.map(toChars).join(nl); }).join(opts.formFeed === false ? nl + nl : nl + '\f');
    var unicode = pages.map(function (pg) { return pg.map(function (cells) { return cells.map(function (d) { return String.fromCharCode(0x2800 + d); }).join(''); }).join('\n'); }).join('\n\n');
    return { text: text + nl, unicode: unicode, pages: pages.length, warnings: warnings, percussion: true };
  }
  function numberUp(n) { return [NUM].concat(String(n).split('').map(function (d) { return DIGUP[+d]; })); }
  function noteCell(step, sp) {
    var k = TYPE_MX.indexOf(sp.type), cls = k >= 4 ? k - 4 : k;
    return STEP_DOTS[step] | (cls === 0 ? 36 : cls === 1 ? 4 : cls === 2 ? 32 : 0);
  }
  function restCells(t) {
    var out = [];
    durParts(t).forEach(function (r) {
      var k = TYPE_MX.indexOf(r.type), cls = k >= 4 ? k - 4 : k;
      out.push([13, 37, 39, 45][cls]);
      if (r.dots) out.push(DOT3);
    });
    return out;
  }

  // ---------------------------------------------------------------- revisión: el mismo golpe (o la misma nota) escrito dos veces a la vez
  // pasa al copiar y pegar, o al escribir en otra voz sin ver lo que ya había: suena doble y BrailleScore lo escribe dos veces
  function lint(score) {
    var out = [], NOTE = ['do', 're', 'mi', 'fa', 'sol', 'la', 'si'];
    function when(m, onset) {
      var tp = m.time ? m.time.type : 4, b = onset / (m.divisions || 1) * tp / 4 + 1, w = Math.floor(b), f = Math.round((b - w) * 1000) / 1000;
      return 'tiempo ' + w + (f === 0 ? '' : f === 0.5 ? ' y medio' : f === 0.25 ? ' y cuarto' : f === 0.75 ? ' y tres cuartos' : ' (+' + String(f).replace('.', ',') + ')');
    }
    score.parts.forEach(function (part) {
      part.measures.forEach(function (m, mi) {
        var seen = {}, rep = {};
        m.events.forEach(function (e) {
          if (e.kind !== 'note' || e.grace || e.cue) return;
          e.pitches.forEach(function (q) {
            if (q.tieStop) return;
            var drum = part.percussion || q.unpitched;
            var id = drum ? 'd' + DRUMS.of(q).midi : 'n' + q.step + ':' + (q.alter || 0) + ':' + q.oct;
            var key = (drum ? '' : (e.staff || 1) + '|') + Math.round(e.onset * 1000 / (m.divisions || 1)) + '|' + id;
            var v = ((e.voice || 1) - 1) % 4 + 1;
            if (!seen[key]) { seen[key] = { voices: [v], e: e, q: q, drum: drum }; return; }
            seen[key].voices.push(v); rep[key] = seen[key];
          });
        });
        // un aviso por instrumento (o nota) y compás, con los tiempos
        var groups = {};
        Object.keys(rep).forEach(function (k) {
          var r = rep[k], nm0 = r.drum ? (r.q.inst || DRUMS.of(r.q).name) : NOTE[r.q.step] + (r.q.alter > 0 ? ' sostenido' : r.q.alter < 0 ? ' bemol' : '') + ' ' + r.q.oct;
          var vs = r.voices.slice().sort(), same = vs.every(function (x) { return x === vs[0]; });
          var where = same ? 'dos veces en el mismo acorde (voz ' + vs[0] + ')' : 'en las voces ' + vs.filter(function (x, i) { return vs.indexOf(x) === i; }).join(' y ');
          var g = nm0 + '|' + where;
          (groups[g] = groups[g] || { name: nm0, where: where, at: [] }).at.push({ o: r.e.onset, t: when(m, r.e.onset) });
        });
        Object.keys(groups).forEach(function (g) {
          var G = groups[g]; G.at.sort(function (a, b) { return a.o - b.o; });
          // por tiempo: «tiempo 3 (4 golpes)»; si es un solo golpe en el tiempo, su lugar exacto
          var byBeat = [], idx = {};
          G.at.forEach(function (x) { var bt = x.t.replace(/^tiempo (\d+).*$/, '$1'); if (idx[bt] === undefined) { idx[bt] = byBeat.length; byBeat.push({ bt: bt, n: 0, t: x.t }); } byBeat[idx[bt]].n++; });
          var ts = byBeat.map(function (x) { return x.n > 1 ? 'tiempo ' + x.bt + ' (' + x.n + ' golpes)' : x.t; });
          out.push({ measure: mi + 1, part: part.name, msg: 'Compás ' + (m.number || mi + 1) + (score.parts.length > 1 && part.name ? ' (' + part.name + ')' : '') + ': ' + G.name + ' está escrito ' + G.where + ', en ' + (ts.length > 1 ? 'los tiempos: ' + ts.slice(0, -1).join(', ') + ' y ' + ts[ts.length - 1] : 'el ' + ts[0]) + '. Suena doble; conviene borrar la copia.' });
        });
      });
    });
    return out;
  }

  // quita del MusicXML las notas repetidas que encuentra lint: la copia que viene después.
  // En un acorde se borra la nota; si el golpe estaba solo en su voz, queda un silencio del mismo valor.
  function dedupeXML(xml) {
    var removed = 0;
    function keyOf(n) {
      var st = (/<staff>(\d+)<\/staff>/.exec(n) || [0, '1'])[1];
      var ins = /<instrument\s+id="([^"]+)"/.exec(n);
      var u = /<unpitched>[\s\S]*?<display-step>(\w)<\/display-step>[\s\S]*?<display-octave>(\d+)<\/display-octave>/.exec(n);
      var pt = /<pitch>[\s\S]*?<step>(\w)<\/step>(?:\s*<alter>([-\d.]+)<\/alter>)?[\s\S]*?<octave>(\d+)<\/octave>/.exec(n);
      if (ins && u) return 'i' + ins[1];
      if (u) return st + '|u' + u[1] + u[2];
      if (pt) return st + '|p' + pt[1] + (pt[2] || 0) + pt[3];
      return null;
    }
    function toRest(n) {
      n = n.replace(/<(pitch|unpitched)>[\s\S]*?<\/\1>/, '<rest/>')
        .replace(/\s*<instrument\b[^>]*\/>/g, '').replace(/\s*<notehead\b[^>]*>[\s\S]*?<\/notehead>/g, '').replace(/\s*<notehead\b[^>]*\/>/g, '')
        .replace(/\s*<stem\b[^>]*>[\s\S]*?<\/stem>/g, '').replace(/\s*<beam\b[^>]*>[\s\S]*?<\/beam>/g, '').replace(/\s*<tie\b[^>]*\/>/g, '')
        .replace(/\s*<accidental\b[^>]*>[\s\S]*?<\/accidental>/g, '').replace(/\s*<lyric\b[\s\S]*?<\/lyric>/g, '').replace(/\s*<play\b[\s\S]*?<\/play>/g, '');
      return n.replace(/<notations>([\s\S]*?)<\/notations>/g, function (all, inner) { var t = inner.match(/<tuplet\b[^>]*\/>/g); return t ? '<notations>' + t.join('') + '</notations>' : ''; });
    }
    var out = xml.replace(/<measure\b[^>]*>[\s\S]*?<\/measure>/g, function (meas) {
      var toks = [], re = /<note\b[\s\S]*?<\/note>|<backup>[\s\S]*?<\/backup>|<forward>[\s\S]*?<\/forward>/g, mt;
      while ((mt = re.exec(meas))) toks.push({ s: mt[0], at: mt.index });
      var pos = 0, last = 0, seen = {}, groups = [], cur = null;
      toks.forEach(function (t) {
        var d = +((/<duration>([\d.]+)<\/duration>/.exec(t.s) || [0, 0])[1]);
        if (/^<backup/.test(t.s)) { pos -= d; cur = null; return; }
        if (/^<forward/.test(t.s)) { pos += d; cur = null; return; }
        if (/<grace\b/.test(t.s) || /<cue\/>/.test(t.s)) return;
        var chord = /<chord\s*\/>/.test(t.s), on = chord ? last : pos;
        if (!chord) { last = pos; pos += d; cur = { notes: [] }; groups.push(cur); }
        if (!cur) { cur = { notes: [] }; groups.push(cur); }
        t.rest = /<rest\b/.test(t.s);
        if (!t.rest && !/<tie\s+type="stop"/.test(t.s)) {
          var k = keyOf(t.s);
          if (k) { var key = on + '|' + k; if (seen[key]) t.dup = true; else seen[key] = 1; }
        }
        cur.notes.push(t);
      });
      var rep = [];
      groups.forEach(function (g) {
        var dups = g.notes.filter(function (t) { return t.dup; }); if (!dups.length) return;
        removed += dups.length;
        var keep = g.notes.filter(function (t) { return !t.dup; });
        if (!keep.length) { // todo el acorde era copia: silencio
          rep.push({ t: g.notes[0], s: toRest(g.notes[0].s) });
          g.notes.slice(1).forEach(function (t) { rep.push({ t: t, s: '' }); });
          return;
        }
        g.notes.forEach(function (t, i) {
          if (t.dup) rep.push({ t: t, s: '' });
          else if (i > 0 && t === keep[0] && g.notes[0].dup) rep.push({ t: t, s: t.s.replace(/\s*<chord\s*\/>/, '') });
        });
      });
      if (!rep.length) return meas;
      rep.sort(function (a, b) { return b.t.at - a.t.at; });
      rep.forEach(function (r) {
        var a = r.t.at, b = a + r.t.s.length;
        if (!r.s) { var ws = a; while (ws > 0 && /\s/.test(meas.charAt(ws - 1))) ws--; a = ws; }
        meas = meas.slice(0, a) + r.s + meas.slice(b);
      });
      return meas;
    });
    return { xml: out, removed: removed };
  }

  return { detect: detect, parse: parse, render: render, lint: lint, dedupeXML: dedupeXML };
})();
