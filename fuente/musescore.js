/* MuseScore (.mscz / .mscx) para el Convertidor de partituras braille. Sin dependencias.
   Escritura en el formato 3.02, que MuseScore 3 abre y MuseScore 4 actualiza al abrir.
   MSCZ.fromScore(score, meta)  : una partitura (modelo de M2B.readScore) → { mscx, warnings }
   MSCZ.fromBook(items, meta)   : libro con texto y ejemplos → { mscx, warnings }
   MSCZ.toMusicXML(mscxText)    : lee un .mscx de MuseScore 2, 3 o 4 → { xml, warnings, title }
   MSCZ.zipFiles(mscx, name)    : lista de archivos para el ZIP .mscz */
var MSCZ = (function () {
  'use strict';
  var DIV = 480, WHOLE = DIV * 4;
  var STEP_SEMI = [0, 2, 4, 5, 7, 9, 11], STEP_TPC = [14, 16, 18, 13, 15, 17, 19];
  var TYPES = { breve: 2 * WHOLE, whole: WHOLE, half: WHOLE / 2, quarter: DIV, eighth: DIV / 2, '16th': DIV / 4, '32nd': DIV / 8, '64th': DIV / 16, '128th': DIV / 32 };
  var ORDER = ['breve', 'whole', 'half', 'quarter', 'eighth', '16th', '32nd', '64th', '128th'];
  var ARTIC = { staccato: 'articStaccatoAbove', accent: 'articAccentAbove', tenuto: 'articTenutoAbove', 'strong-accent': 'articMarcatoAbove', staccatissimo: 'articStaccatissimoAbove' };
  var ORN = { 'trill-mark': 'ornamentTrill', turn: 'ornamentTurn', 'inverted-turn': 'ornamentTurnInverted', mordent: 'ornamentMordent', 'inverted-mordent': 'ornamentShortTrill' };
  var DYN = { p: 1, pp: 1, ppp: 1, pppp: 1, f: 1, ff: 1, fff: 1, ffff: 1, mp: 1, mf: 1, sf: 1, sfz: 1, sffz: 1, fp: 1, rfz: 1, rf: 1, fz: 1, sfp: 1 };

  function esc(t) { return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function gcd(a, b) { a = Math.abs(a); b = Math.abs(b); while (b) { var t = a % b; a = b; b = t; } return a || 1; }
  function frac(ticks) { var g = gcd(ticks, WHOLE); return (ticks / g) + '/' + (WHOLE / g); }
  function wrap(text, width) {
    var out = [];
    String(text).split('\n').forEach(function (par) {
      var line = '';
      par.split(/\s+/).filter(Boolean).forEach(function (w) {
        if (line && (line + ' ' + w).length > width) { out.push(line); line = w; } else line = line ? line + ' ' + w : w;
      });
      out.push(line);
    });
    return out;
  }
  function splitTicks(ticks) {
    var out = [], left = ticks, guard = 0;
    while (left > 0 && guard++ < 40) {
      var done = false;
      for (var k = 0; k < ORDER.length && !done; k++) {
        var b = TYPES[ORDER[k]];
        for (var d = 2; d >= 0 && !done; d--) {
          var v = d === 0 ? b : d === 1 ? b * 1.5 : b * 1.75;
          if (v <= left && v === Math.round(v)) { out.push({ type: ORDER[k], dots: d, ticks: v }); left -= v; done = true; }
        }
      }
      if (!done) break;
    }
    return out;
  }
  function durXml(type, dots, ind) { return (dots ? ind + '<dots>' + dots + '</dots>\n' : '') + ind + '<durationType>' + type + '</durationType>\n'; }
  function clefName(c) {
    if (!c) return null;
    var sign = String(c.sign || 'G').toUpperCase(), line = String(c.line || ''), oct = c.oct || 0;
    if (sign === 'G') return line === '1' ? 'G_1' : oct === -1 ? 'G8vb' : oct === 1 ? 'G8va' : oct === 2 ? 'G15ma' : oct === -2 ? 'G15mb' : 'G';
    if (sign === 'F') return line === '3' ? 'F_B' : line === '5' ? 'F_C' : oct === -1 ? 'F8vb' : oct === 1 ? 'F_8va' : 'F';
    if (sign === 'C') return 'C' + (line || '3');
    if (sign === 'PERCUSSION') return 'PERC';
    if (sign === 'TAB') return 'TAB';
    return 'G';
  }
  function clefFromCode(code) { var m = /^([A-Za-z]+)(\d*)$/.exec(code || ''); return m ? { sign: m[1], line: m[2], oct: 0 } : null; }

  // ---------------------------------------------------------------- escritura
  // disposición: lista de pentagramas globales; cada partitura se reparte en ellos
  function layoutOf(score, single) {
    if (single) return { parts: [{ name: '', staves: 1 }], map: function () { return 0; }, count: 1, ginfo: [{ pi: 0, s: null }] };
    var parts = [], base = {}, n = 0, ginfo = [];
    score.parts.forEach(function (p, pi) { base[pi] = n; parts.push({ name: p.name || '', abbr: p.abbr || '', staves: p.staves || 1, clefs: p.clefs || {} }); for (var s = 1; s <= (p.staves || 1); s++) ginfo.push({ pi: pi, s: s }); n += p.staves || 1; });
    return { parts: parts, map: function (pi, staff) { return base[pi] + Math.min((staff || 1), parts[pi].staves) - 1; }, count: n, ginfo: ginfo };
  }
  // una partitura → compases con los eventos de cada pentagrama global (hasta 4 voces cada uno)
  function prepare(score, layout, warn) {
    var main = score.parts[0];
    if (!main) return [];
    var vmap = {}, vcount = {}, dropped = 0;
    var out = [];
    main.measures.forEach(function (m, mi) {
      var nominal = m.time ? Math.round(m.time.beats * WHOLE / m.time.type) : WHOLE;
      var staves = [], end = 0;
      for (var g = 0; g < layout.count; g++) staves.push([[], [], [], []]);
      score.parts.forEach(function (p, pi) {
        var mm = p.measures[mi]; if (!mm) return;
        var div = mm.divisions || 1;
        mm.events.forEach(function (e) {
          var g = layout.map(pi, e.staff), key = pi + ':' + e.staff + ':' + e.voice;
          if (!(key in vmap)) { vcount[g] = vcount[g] || 0; vmap[key] = vcount[g] < 4 ? vcount[g]++ : -1; }
          var vi = vmap[key];
          if (vi < 0) { dropped++; return; }
          var on = Math.round(e.onset * DIV / div), du = e.grace || e.measureRest ? 0 : Math.round((e.q || 0) * DIV);
          staves[g][vi].push({ e: e, on: on, du: du });
          end = Math.max(end, on + du);
        });
      });
      var len = nominal;
      if (end > 0 && end !== nominal) len = end;
      staves.forEach(function (vs) { vs.forEach(function (v) { v.sort(function (a, b) { return a.on - b.on || (a.e.grace ? -1 : 0) - (b.e.grace ? -1 : 0); }); }); });
      out.push({ m: m, pm: score.parts.map(function (p) { return p.measures[mi] || null; }), nominal: nominal, len: len, staves: staves, idx: mi });
    });
    if (dropped) warn('Algún pentagrama tiene más de cuatro voces; se omitieron ' + dropped + ' notas.');
    return out;
  }
  // ligaduras: posiciones (compás, tick) de origen y destino
  function links(meas, g) {
    var tieTo = new Map(), tieFrom = new Map(), slurTo = new Map(), slurFrom = new Map(), wedge = new Map();
    for (var vi = 0; vi < 4; vi++) {
      var lst = [];
      meas.forEach(function (M, mi) { M.staves[g][vi].forEach(function (x) { if (x.e.kind === 'note' && !x.e.grace) lst.push({ mi: mi, on: x.on, x: x }); }); });
      var openSlur = null;
      lst.forEach(function (a, k) {
        a.x.e.pitches.forEach(function (p, pi) {
          if (!p.tieStart) return;
          for (var q = k + 1; q < lst.length && q <= k + 4; q++) {
            var b = lst[q], hit = -1;
            b.x.e.pitches.forEach(function (pp, ppi) { if (hit < 0 && pp.step === p.step && pp.oct === p.oct && (pp.alter || 0) === (p.alter || 0)) hit = ppi; });
            if (hit >= 0) { tieTo.set(a.x.e.pitches[pi], { from: a, to: b }); tieFrom.set(b.x.e.pitches[hit], { from: a, to: b }); break; }
          }
        });
        if (a.x.e.slurStop && openSlur && openSlur !== a) { slurTo.set(openSlur.x, { from: openSlur, to: a }); slurFrom.set(a.x, { from: openSlur, to: a }); openSlur = null; }
        if (a.x.e.slurStart && !openSlur) openSlur = a;
      });
    }
    return { tieTo: tieTo, tieFrom: tieFrom, slurTo: slurTo, slurFrom: slurFrom };
  }
  function loc(from, to, ind) {
    var dm = to.mi - from.mi, df = to.on - from.on;
    var s = ind + '<location>\n';
    if (dm) s += ind + '  <measures>' + dm + '</measures>\n';
    if (df) s += ind + '  <fractions>' + frac(df) + '</fractions>\n';
    return s + ind + '  </location>\n';
  }

  // escribe los compases de una sección (partitura) para el pentagrama global g
  function writeSection(sec, g, lines, opts, warn) {
    var meas = sec.meas, L = links(meas, g), I = '      ', gi = sec.ginfo[g] || { pi: 0, s: null }, doneDirs = new Set();
    function mine(st) { return gi.s === null || (st || 1) === gi.s; }
    var octShift = opts.octaveDown ? -12 : (sec.octs && sec.octs[g]) ? sec.octs[g] * 12 : 0;
    meas.forEach(function (M, mi) {
      var m = M.m, pm = M.pm[gi.pi] || m;
      lines.push('    <Measure' + (M.len !== M.nominal ? ' len="' + frac(M.len) + '"' : '') + '>');
      if (g === 0 && mi === 0 && M.len < M.nominal && meas.length > 1) lines.push(I + '<irregular>1</irregular>');
      if (m.barLeft === 'repeat') lines.push(I + '<startRepeat/>');
      if (m.barRight === 'repeat') lines.push(I + '<endRepeat>2</endRepeat>');
      if (g === 0 && mi === meas.length - 1 && sec.sectionBreak) lines.push(I + '<LayoutBreak>\n' + I + '  <subtype>section</subtype>\n' + I + '  </LayoutBreak>');
      var used = [0, 1, 2, 3].filter(function (vi) { return vi === 0 || M.staves[g][vi].length; });
      used.forEach(function (vi) {
        var v = M.staves[g][vi], J = I + '  ';
        lines.push(I + '<voice>');
        if (vi === 0) {
          var clef = null;
          if (mi === 0) clef = sec.clefs[g];
          if (mi > 0) (pm.clefChanges || []).forEach(function (c) { if (mine(c.staff) && !c.at) clef = clefName(c); });
          if (clef && (mi > 0 || sec.index > 0 || clef !== sec.defaultClefs[g])) lines.push(J + '<Clef>\n' + J + '  <concertClefType>' + clef + '</concertClefType>\n' + J + '  <transposingClefType>' + clef + '</transposingClefType>\n' + J + '  </Clef>');
          if (mi === 0 || (m.keyChange !== null && m.keyChange !== undefined)) lines.push(J + '<KeySig>\n' + J + '  <accidental>' + (typeof m.key === 'number' ? m.key : 0) + '</accidental>\n' + (m.mode === 'minor' ? J + '  <mode>minor</mode>\n' : '') + J + '  </KeySig>');
          if (mi === 0 || m.timeChange) {
            var t = m.time || { beats: 4, type: 4 };
            lines.push(J + '<TimeSig>\n' + (t.symbol === 'common' ? J + '  <subtype>1</subtype>\n' : t.symbol === 'cut' ? J + '  <subtype>2</subtype>\n' : '') + J + '  <sigN>' + t.beats + '</sigN>\n' + J + '  <sigD>' + t.type + '</sigD>\n' + J + '  </TimeSig>');
          }
          if (g === 0 && mi === 0 && sec.mark) lines.push(J + '<RehearsalMark>\n' + J + '  <text>' + esc(sec.mark) + '</text>\n' + J + '  </RehearsalMark>');
          if (g === 0) (m.tempos || []).forEach(function (tp) {
            if (tp.at) return;
            var bpm = parseFloat(tp.bpm) || 60, uq = { whole: 4, half: 2, quarter: 1, eighth: 0.5, '16th': 0.25 }[tp.unit] || 1;
            if (tp.dot) uq *= 1.5;
            lines.push(J + '<Tempo>\n' + J + '  <tempo>' + (Math.round(bpm * uq / 60 * 10000) / 10000) + '</tempo>\n' + J + '  <followText>1</followText>\n' + J + '  <text>' + esc((tp.text ? tp.text + ' ' : '') + '♩ = ' + bpm) + '</text>\n' + J + '  </Tempo>');
          });
          (pm.dirs || []).forEach(function (d) {
            if (d.tempo || !mine(d.staff) || d.at) return;
            lines.push(J + '<StaffText>\n' + J + '  <text>' + esc(d.text) + '</text>\n' + J + '  </StaffText>');
          });
        }
        var pos = 0, inTup = null;
        function fill(to) {
          if (to <= pos) return;
          if (vi === 0) splitTicks(to - pos).forEach(function (d) { lines.push(J + '<Rest>\n' + durXml(d.type, d.dots, J + '  ') + J + '  </Rest>'); });
          else lines.push(J + '<location>\n' + J + '  <fractions>' + frac(to - pos) + '</fractions>\n' + J + '  </location>');
          pos = to;
        }
        function closeTup() { if (inTup) { lines.push(J + '<endTuplet/>'); inTup = null; } }
        v.forEach(function (x) {
          var e = x.e;
          if (x.on < pos && !e.grace) { warn('Notas superpuestas en una voz (compás ' + (mi + 1) + '); se omitieron.'); return; }
          if (x.on > pos) { closeTup(); fill(x.on); }
          if (!e.grace) {
            if (inTup && (!e.tmod || e.tupletStart)) closeTup();
            if (e.tmod && !inTup) {
              lines.push(J + '<Tuplet>\n' + J + '  <normalNotes>' + e.tmod.normal + '</normalNotes>\n' + J + '  <actualNotes>' + e.tmod.actual + '</actualNotes>\n' + J + '  <baseNote>' + (e.type || 'eighth') + '</baseNote>\n' + J + '  <Number>\n' + J + '    <style>Tuplet</style>\n' + J + '    <text>' + e.tmod.actual + '</text>\n' + J + '    </Number>\n' + J + '  </Tuplet>');
              inTup = e.tmod;
            }
          }
          if (vi === 0) (pm.dirs || []).forEach(function (d) {
            if (d.tempo || !mine(d.staff) || !d.at) return;
            var dat = Math.round(d.at * DIV / (pm.divisions || 1));
            if (dat <= x.on && !doneDirs.has(d)) { doneDirs.add(d); lines.push(J + '<StaffText>\n' + J + '  <text>' + esc(d.text) + '</text>\n' + J + '  </StaffText>'); }
          });
          (e.dyn || []).forEach(function (d) { if (d.text && DYN[d.text]) lines.push(J + '<Dynamic>\n' + J + '  <subtype>' + d.text + '</subtype>\n' + J + '  </Dynamic>'); });
          if (e.measureRest) { lines.push(J + '<Rest>\n' + J + '  <durationType>measure</durationType>\n' + J + '  <duration>' + frac(M.len) + '</duration>\n' + J + '  </Rest>'); pos = M.len; return; }
          var type = e.type && TYPES[e.type] ? e.type : null, dots = e.dots || 0;
          if (!type) { var sp = splitTicks(x.du || DIV); type = sp.length ? sp[0].type : 'quarter'; dots = sp.length ? sp[0].dots : 0; }
          if (e.kind === 'rest') {
            lines.push(J + '<Rest>\n' + (e.hidden ? J + '  <visible>0</visible>\n' : '') + durXml(type, dots, J + '  ') + J + '  </Rest>');
          } else {
            var sl = L.slurTo.get(x);
            if (sl) lines.push(J + '<Spanner type="Slur">\n' + J + '  <Slur>\n' + J + '    </Slur>\n' + J + '  <next>\n' + loc(sl.from, sl.to, J + '    ') + J + '    </next>\n' + J + '  </Spanner>');
            if (e.fermata) lines.push(J + '<Fermata>\n' + J + '  <subtype>fermataAbove</subtype>\n' + J + '  </Fermata>');
            var s = J + '<Chord>\n';
            if (e.grace) s += J + '  ' + (e.grace === 'short' ? '<acciaccatura/>' : '<appoggiatura/>') + '\n';
            s += durXml(type, dots, J + '  ');
            (e.verses ? Object.keys(e.verses).map(function (k) { return [k, e.verses[k]]; }) : e.lyric ? [['1', e.lyric]] : []).forEach(function (pair) {
              var ly = pair[1], no = (parseInt(pair[0], 10) || 1) - 1;
              s += J + '  <Lyrics>\n' + (no ? J + '    <no>' + no + '</no>\n' : '') + (ly.syllabic && ly.syllabic !== 'single' ? J + '    <syllabic>' + ly.syllabic + '</syllabic>\n' : '') + J + '    <text>' + esc(String(ly.text).replace(/‿/g, ' ')) + '</text>\n' + J + '    </Lyrics>\n';
            });
            (e.artic || []).forEach(function (a) { if (ARTIC[a]) s += J + '  <Articulation>\n' + J + '    <subtype>' + ARTIC[a] + '</subtype>\n' + J + '    </Articulation>\n'; });
            if (e.orn && ORN[e.orn]) s += J + '  <Articulation>\n' + J + '    <subtype>' + ORN[e.orn] + '</subtype>\n' + J + '    </Articulation>\n';
            e.pitches.forEach(function (p) {
              var midi = (p.oct + 1) * 12 + STEP_SEMI[p.step] + (p.alter || 0) + octShift;
              var tpc = STEP_TPC[p.step] + 7 * (p.alter || 0);
              var K = J + '    ', dk = null;
              if (sec.perc && sec.perc[g]) { // percusión: el sonido MIDI; el lugar lo da la tabla de la batería
                dk = sec.drumKit[g].of(p); midi = dk.midi; tpc = [14, 21, 16, 11, 18, 13, 20, 15, 10, 17, 12, 19][midi % 12];
              }
              s += J + '  <Note>\n';
              if (dk && dk.head !== 'normal') s += K + '<head>' + dk.head + '</head>\n';
              [p.finger, p.pluck || (e.rh && p === e.pitches[0] ? e.rh : null), p.string].forEach(function (f) { if (f) s += K + '<Fingering>\n' + K + '  <text>' + esc(f) + '</text>\n' + K + '  </Fingering>\n'; });
              var tt = L.tieTo.get(p), tf = L.tieFrom.get(p);
              if (tt) s += K + '<Spanner type="Tie">\n' + K + '  <Tie>\n' + K + '    </Tie>\n' + K + '  <next>\n' + loc(tt.from, tt.to, K + '    ') + K + '    </next>\n' + K + '  </Spanner>\n';
              if (tf) s += K + '<Spanner type="Tie">\n' + K + '  <prev>\n' + loc(tf.to, tf.from, K + '    ') + K + '    </prev>\n' + K + '  </Spanner>\n';
              s += K + '<pitch>' + midi + '</pitch>\n' + K + '<tpc>' + tpc + '</tpc>\n' + J + '    </Note>\n';
            });
            s += J + '  </Chord>';
            lines.push(s);
            var sf = L.slurFrom.get(x);
            if (sf) lines.push(J + '<Spanner type="Slur">\n' + J + '  <prev>\n' + loc(sf.to, sf.from, J + '    ') + J + '    </prev>\n' + J + '  </Spanner>');
          }
          if (!e.grace) pos = x.on + x.du;
          if (e.tupletStop) closeTup();
        });
        closeTup();
        if (vi === 0) fill(M.len);
        if (vi === 0 && m.barRight === 'final') lines.push(J + '<BarLine>\n' + J + '  <subtype>end</subtype>\n' + J + '  </BarLine>');
        else if (vi === 0 && m.barRight === 'double') lines.push(J + '<BarLine>\n' + J + '  <subtype>double</subtype>\n' + J + '  </BarLine>');
        lines.push(I + '</voice>');
      });
      lines.push('    </Measure>');
    });
  }

  // batería de una parte: cada nota → instrumento MIDI, con la línea y la cabeza de la partitura original
  function drumKit(part) {
    var used = {}, byKey = {};
    part.measures.forEach(function (m) { m.events.forEach(function (e) { (e.pitches || []).forEach(function (p) {
      var d = DRUMS.of(p), line = DRUMS.displayToLine(p.step, p.oct), head = p.head || d.head;
      var key = d.midi;
      // dos sonidos distintos en el mismo instrumento MIDI (por ejemplo, dos cajas): se separan
      var dup = function (u) { return u && (u.line !== line || u.head !== head); };
      if (dup(used[key])) {
        var alt = DRUMS.byDisplay(p.step, p.oct, head);
        if (alt && !used[alt.midi]) d = alt;
        else { var free = 27; while (used[free] && free < 127) free++; d = { midi: free, name: d.name }; }
      }
      if (!used[d.midi]) used[d.midi] = { midi: d.midi, line: line, head: head, name: p.inst || d.name };
      byKey[p.step + ':' + p.oct + ':' + (p.midi === undefined ? '' : p.midi) + ':' + (p.inst || '') + ':' + (p.head || '')] = used[d.midi];
    }); }); });
    return {
      used: used,
      of: function (p) { return byKey[p.step + ':' + p.oct + ':' + (p.midi === undefined ? '' : p.midi) + ':' + (p.inst || '') + ':' + (p.head || '')] || DRUMS.of(p); }
    };
  }
  // instrumento según el nombre
  function instrumentFor(name, staves, guitar) {
    var n = String(name || '').toLowerCase();
    if (guitar || /guitar/.test(n)) return { id: 'guitar-nylon', name: name || 'Guitarra', program: 24, clef: 'G8vb', min: 40, max: 83 };
    if (staves > 1 || /piano|teclado/.test(n)) return { id: 'piano', name: name || 'Piano', program: 0, clef: 'G', min: 21, max: 108 };
    if (/soprano|alto|contralto|tenor|bajo|bass|voz|voice|coro|canto/.test(n)) return { id: 'voice', name: name, program: 52, clef: /tenor/.test(n) ? 'G8vb' : /bajo|bass/.test(n) ? 'F' : 'G', min: 36, max: 84 };
    if (/viol[ií]n|violin/.test(n)) return { id: 'violin', name: name, program: 40, clef: 'G', min: 55, max: 103 };
    if (/flaut|flute/.test(n)) return { id: 'flute', name: name, program: 73, clef: 'G', min: 59, max: 98 };
    return { id: 'piano', name: name || 'Música', program: 0, clef: 'G', min: 21, max: 108 };
  }

  // marcos de texto
  function textBoxes(box, lines, width) {
    var MAXL = 42, groups = [];
    box.forEach(function (b) {
      var gg = groups[groups.length - 1];
      if (b.style !== 'para') {
        if (gg && gg.style === b.style && b.style === 'heading') gg.lines.push(b.text); else groups.push({ style: b.style, lines: [b.text] });
        return;
      }
      var ls = wrap(b.text, width); ls[0] = '    ' + ls[0];
      if (!gg || gg.style !== 'para' || gg.lines.length + ls.length > MAXL) groups.push(gg = { style: 'para', lines: [] });
      while (gg.lines.length + ls.length > MAXL) { var take = MAXL - gg.lines.length; gg.lines = gg.lines.concat(ls.slice(0, take)); ls = ls.slice(take); groups.push(gg = { style: 'para', lines: [] }); }
      gg.lines = gg.lines.concat(ls);
    });
    groups.forEach(function (gg) {
      if (!gg.lines.length) return;
      var hd = gg.style !== 'para';
      lines.push('    <VBox>');
      lines.push('      <height>' + (Math.round((gg.lines.length * (hd ? 3.6 : 2.8) + 2) * 10) / 10) + '</height>');
      lines.push('      <Text>');
      lines.push(hd ? '        <style>Subtitle</style>' : '        <style>Frame</style>\n        <size>11</size>\n        <align>left,top</align>');
      lines.push('        <text>' + esc(gg.lines.join('\n')) + '</text>');
      lines.push('        </Text>');
      lines.push('      </VBox>');
    });
  }

  function document(meta, layout, staffLines, insts) {
    var head = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<museScore version="3.02">',
      '  <programVersion>3.6.2</programVersion>',
      '  <programRevision>3224f34</programRevision>',
      '  <Score>',
      '    <LayerTag id="0" tag="default"></LayerTag>',
      '    <currentLayer>0</currentLayer>',
      '    <Division>' + DIV + '</Division>',
      '    <Style>',
      '      <Spatium>1.75</Spatium>',
      '      <createMultiMeasureRests>0</createMultiMeasureRests>',
      '      </Style>',
      '    <showInvisible>1</showInvisible>',
      '    <showUnprintable>1</showUnprintable>',
      '    <showFrames>1</showFrames>',
      '    <showMargins>0</showMargins>',
      '    <metaTag name="arranger">' + esc(meta.arranger || '') + '</metaTag>',
      '    <metaTag name="composer">' + esc(meta.composer || '') + '</metaTag>',
      '    <metaTag name="copyright">' + esc(meta.rights || '') + '</metaTag>',
      '    <metaTag name="lyricist">' + esc(meta.lyricist || '') + '</metaTag>',
      '    <metaTag name="platform">Convertidor de partituras braille</metaTag>',
      '    <metaTag name="workTitle">' + esc(meta.title || '') + '</metaTag>'
    ];
    var sid = 0;
    layout.parts.forEach(function (p, pi) {
      var inst = insts[pi];
      head.push('    <Part>');
      for (var s = 0; s < p.staves; s++) {
        sid++;
        head.push('      <Staff id="' + sid + '">', inst.drums ? '        <StaffType group="percussion">\n          <name>perc5Line</name>\n          </StaffType>' : '        <StaffType group="pitched">\n          <name>stdNormal</name>\n          </StaffType>');
        if (p.staves > 1 && s === 0) head.push('        <bracket type="1" span="' + p.staves + '" col="0"/>', '        <barLineSpan>' + p.staves + '</barLineSpan>');
        head.push('        </Staff>');
      }
      head.push('      <trackName>' + esc(inst.name) + '</trackName>', '      <Instrument>',
        '        <longName>' + esc(inst.name) + '</longName>',
        '        <shortName>' + esc(p.abbr || '') + '</shortName>',
        '        <trackName>' + esc(inst.name) + '</trackName>',
        '        <minPitchP>' + inst.min + '</minPitchP>', '        <maxPitchP>' + inst.max + '</maxPitchP>',
        '        <minPitchA>' + inst.min + '</minPitchA>', '        <maxPitchA>' + inst.max + '</maxPitchA>',
        '        <instrumentId>' + (inst.id === 'drumset' ? 'drum.group.set' : inst.id === 'guitar-nylon' ? 'pluck.guitar.nylon-string' : inst.id === 'voice' ? 'voice.vocals' : inst.id === 'violin' ? 'strings.violin' : inst.id === 'flute' ? 'wind.flutes.flute' : 'keyboard.piano') + '</instrumentId>');
      for (var s2 = 0; s2 < p.staves; s2++) head.push('        <clef staff="' + (s2 + 1) + '">' + inst.clefs[s2] + '</clef>');
      if (inst.drums) {
        head.push('        <useDrumset>1</useDrumset>');
        Object.keys(inst.drums).sort(function (a, b) { return a - b; }).forEach(function (m) {
          var d = inst.drums[m];
          head.push('        <Drum pitch="' + d.midi + '">', '          <head>' + d.head + '</head>', '          <line>' + d.line + '</line>', '          <voice>0</voice>', '          <name>' + esc(d.name) + '</name>', '          <stem>' + (d.line < 4 ? 1 : 2) + '</stem>', '          </Drum>');
        });
      }
      head.push('        <Channel>', '          <program value="' + inst.program + '"/>', '          </Channel>', '        </Instrument>', '      </Part>');
    });
    var body = [];
    staffLines.forEach(function (ls, g) {
      body.push('    <Staff id="' + (g + 1) + '">');
      ls.forEach(function (l) { body.push(l.split('\n').map(function (x) { return '  ' + x; }).join('\n')); });
      body.push('      </Staff>');
    });
    return head.concat(body, ['    </Score>', '</museScore>', '']).join('\n');
  }

  function titleBox(meta) {
    var l = ['    <VBox>', '      <height>' + (meta.composer || meta.subtitle ? 14 : 10) + '</height>'];
    if (meta.title) l.push('      <Text>\n        <style>Title</style>\n        <text>' + esc(meta.title) + '</text>\n        </Text>');
    if (meta.subtitle) l.push('      <Text>\n        <style>Subtitle</style>\n        <text>' + esc(meta.subtitle) + '</text>\n        </Text>');
    if (meta.composer) l.push('      <Text>\n        <style>Composer</style>\n        <text>' + esc(meta.composer) + '</text>\n        </Text>');
    if (meta.lyricist) l.push('      <Text>\n        <style>Lyricist</style>\n        <text>' + esc(meta.lyricist) + '</text>\n        </Text>');
    l.push('      </VBox>');
    return l;
  }

  function sectionOf(score, layout, single, index, warn) {
    var sec = { meas: prepare(score, layout, warn), index: index, clefs: [], defaultClefs: [], ginfo: layout.ginfo, perc: [], drumKit: [] };
    (layout.ginfo || []).forEach(function (gi, g) {
      var p = score.parts[gi.pi];
      if (p && p.percussion) { sec.perc[g] = true; sec.drumKit[g] = drumKit(p); }
    });
    for (var g = 0; g < layout.count; g++) sec.clefs[g] = null;
    score.parts.forEach(function (p, pi) {
      for (var s = 1; s <= (p.staves || 1); s++) {
        var g = single ? 0 : layout.map(pi, s);
        var c0 = null;
        ((p.measures[0] || {}).clefChanges || []).forEach(function (c) { if (c.staff === s && c0 === null) c0 = c; });
        if (!c0) c0 = clefFromCode(p.clefs && p.clefs[String(s)]);
        if (c0 && sec.clefs[g] === null) { sec.clefs[g] = clefName(c0); (sec.octs = sec.octs || [])[g] = c0.oct || 0; }
      }
    });
    return sec;
  }

  function fromScore(score, meta) {
    meta = meta || {};
    var warnings = [], seen = {};
    function warn(msg) { if (!seen[msg]) { seen[msg] = 1; warnings.push(msg); } }
    var guitar = !!meta.guitar;
    var layout = layoutOf(score, false);
    var sec = sectionOf(score, layout, false, 0, warn);
    var insts = layout.parts.map(function (p, pi) {
      var inst = score.parts[pi].percussion ? { id: 'drumset', name: p.name || 'Batería', program: 0, clef: 'PERC', min: 0, max: 127, drums: sec.drumKit[layout.map(pi, 1)].used }
        : instrumentFor(p.name, p.staves, (guitar && pi === 0) || sec.clefs[layout.map(pi, 1)] === 'G8vb' && /guit/i.test(p.name || ''));
      if (inst.drums) for (var s0 = 0; s0 < p.staves; s0++) sec.clefs[layout.map(pi, s0 + 1)] = 'PERC';
      inst.clefs = [];
      for (var s = 0; s < p.staves; s++) {
        var g = layout.map(pi, s + 1);
        if (guitar && pi === 0) { sec.clefs[g] = 'G8vb'; (sec.octs = sec.octs || [])[g] = -1; }
        var c = sec.clefs[g] || (s === 1 ? 'F' : inst.clef);
        inst.clefs.push(c); sec.defaultClefs[g] = c;
      }
      return inst;
    });
    var staffLines = [];
    for (var g = 0; g < layout.count; g++) {
      var ls = g === 0 ? titleBox({ title: meta.title || score.title, subtitle: meta.subtitle || score.subtitle, composer: meta.composer || score.composer, lyricist: score.lyricist }) : [];
      writeSection(sec, g, ls, {}, warn);
      staffLines.push(ls);
    }
    return { mscx: document({ title: meta.title || score.title, composer: meta.composer || score.composer, lyricist: score.lyricist, arranger: score.arranger, rights: score.rights }, layout, staffLines, insts), warnings: warnings };
  }

  // libro: un pentagrama; texto en marcos; cada ejemplo, una sección con su marca de ensayo (E1, E2…)
  function fromBook(items, meta) {
    meta = meta || {};
    var warnings = [], seen = {};
    function warn(msg) { if (!seen[msg]) { seen[msg] = 1; warnings.push(msg); } }
    var guitar = meta.instrument === 'guitar';
    var layout = { parts: [{ name: '', staves: 1 }], map: function () { return 0; }, count: 1, ginfo: [{ pi: 0, s: null }] };
    var inst = instrumentFor(guitar ? 'Guitarra' : meta.instrumentName || 'Música', 1, guitar);
    inst.clefs = [inst.clef];
    var lines = titleBox(meta), box = [], idx = 0;
    var musicIdx = []; items.forEach(function (it, k) { if (it.kind === 'music' && it.score) musicIdx.push(k); });
    var lastK = musicIdx[musicIdx.length - 1];
    items.forEach(function (it, k) {
      if (it.kind === 'heading') box.push({ style: 'heading', text: it.text });
      else if (it.kind === 'para') box.push({ style: 'para', text: it.text });
      else if (it.kind === 'music' && it.score) {
        box.push({ style: 'heading', text: 'Ejemplo ' + it.number + (it.title ? ': ' + it.title : '') });
        textBoxes(box, lines, meta.width || 78); box = [];
        var sec = sectionOf(it.score, layout, true, idx++, warn);
        sec.mark = 'E' + it.number;
        sec.defaultClefs[0] = inst.clef;
        if (guitar) sec.clefs[0] = null;
        sec.sectionBreak = !(k === lastK && !items.slice(k + 1).some(function (x) { return x.kind === 'para' || x.kind === 'heading'; }));
        writeSection(sec, 0, lines, { octaveDown: guitar }, warn);
      }
    });
    textBoxes(box, lines, meta.width || 78);
    if (!musicIdx.length) warn('El libro no tiene ejemplos musicales.');
    layout.parts[0].name = inst.name;
    return { mscx: document(meta, layout, [lines], [inst]), warnings: warnings };
  }

  function zipFiles(mscx, name) {
    var base = (name || 'partitura') + '.mscx';
    return [
      { name: 'META-INF/container.xml', data: '<?xml version="1.0" encoding="UTF-8"?>\n<container>\n  <rootfiles>\n    <rootfile full-path="' + base + '"/>\n    </rootfiles>\n  </container>\n' },
      { name: base, data: mscx }
    ];
  }

  // ================================================================ lectura
  var DUR_W = { long: 4, breve: 2, whole: 1, half: 0.5, quarter: 0.25, eighth: 0.125, '16th': 1 / 16, '32nd': 1 / 32, '64th': 1 / 64, '128th': 1 / 128 };
  function parseFrac(s) { var m = /^\s*(-?\d+)\s*\/\s*(\d+)\s*$/.exec(s || ''); return m ? parseInt(m[1], 10) / parseInt(m[2], 10) : parseFloat(s) || 0; }
  function plainText(el) { // texto de un <text> con etiquetas de formato y símbolos
    if (!el) return '';
    var SYM = { metNoteQuarterUp: '♩', metNoteHalfUp: '𝅗𝅥', metNote8thUp: '♪', metAugmentationDot: '.', space: ' ' };
    var out = el.text || '';
    (function walk(n) { n.children.forEach(function (c) { if (c.name === 'sym') out += SYM[c.text.trim()] || ''; else { out += c.text || ''; walk(c); } }); })(el);
    return out.replace(/\s+/g, ' ').trim();
  }
  function tpcStep(tpc) { var k = ((tpc + 1) % 7 + 7) % 7; return { step: 'FCGDAEB'.charAt(k), alter: Math.floor((tpc + 1) / 7) - 2 }; }
  var SEMI = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  var CLEF_MX = { G: ['G', 2, 0], G8vb: ['G', 2, -1], G8va: ['G', 2, 1], G15ma: ['G', 2, 2], G15mb: ['G', 2, -2], G_1: ['G', 1, 0], G1: ['G', 1, 0], F: ['F', 4, 0], F8vb: ['F', 4, -1], F_8va: ['F', 4, 1], F15mb: ['F', 4, -2], F_B: ['F', 3, 0], F_C: ['F', 5, 0], C1: ['C', 1, 0], C2: ['C', 2, 0], C3: ['C', 3, 0], C4: ['C', 4, 0], C5: ['C', 5, 0], PERC: ['percussion', 0, 0], PERC2: ['percussion', 0, 0], TAB: ['TAB', 5, 0], TAB4: ['TAB', 5, 0] };
  var ARTIC_IN = { articStaccato: 'staccato', articAccent: 'accent', articTenuto: 'tenuto', articMarcato: 'strong-accent', articStaccatissimo: 'staccatissimo', articTenutoStaccato: 'detached-legato', articStaccatissimoWedge: 'staccatissimo', articAccentStaccato: 'accent' };
  var ORN_IN = { ornamentTrill: 'trill-mark', ornamentTurn: 'turn', ornamentTurnInverted: 'inverted-turn', ornamentMordent: 'mordent', ornamentShortTrill: 'inverted-mordent', ornamentPrallMordent: 'inverted-mordent' };

  function toMusicXML(text, opts) {
    opts = opts || {};
    var X = opts.parseXML || (typeof M2B !== 'undefined' ? M2B.parseXML : null);
    var warnings = [], seen = {};
    function warn(msg) { if (!seen[msg]) { seen[msg] = 1; warnings.push({ msg: msg }); } }
    var doc = X(text);
    function kids(el, n) { return el ? el.children.filter(function (c) { return !n || c.name === n; }) : []; }
    function kid(el, n) { if (!el) return null; for (var k = 0; k < el.children.length; k++) if (el.children[k].name === n) return el.children[k]; return null; }
    function txt(el, n) { var c = n ? kid(el, n) : el; return c ? c.text.trim() : ''; }
    var root = kid(doc, 'museScore');
    if (!root) throw new Error('No es un archivo de MuseScore.');
    var version = parseFloat(root.attrs.version || '3');
    if (version < 2) warn('El archivo es de una versión muy antigua de MuseScore; puede que no se lea completo.');
    var sc = kid(root, 'Score');
    if (!sc) throw new Error('El archivo de MuseScore no tiene partitura.');
    var D = parseInt(txt(sc, 'Division'), 10) || 480, W = D * 4;
    var meta = {};
    kids(sc, 'metaTag').forEach(function (t) { meta[t.attrs.name] = t.text.trim(); });
    // partes
    var parts = [], staffPart = {}, autoId = 0, tieEnds = {};
    kids(sc, 'Part').forEach(function (p) {
      var ins = kid(p, 'Instrument'), lab = kid(ins, 'InstrumentLabel') || ins;
      var name = plainText(kid(lab, 'longName')) || txt(p, 'trackName') || '';
      var ids = kids(p, 'Staff').map(function (s) { autoId++; return s.attrs.id || String(autoId); });
      var tc = parseInt(txt(ins, 'transposeChromatic') || '0', 10) || 0, td = parseInt(txt(ins, 'transposeDiatonic') || '0', 10) || 0;
      var defClef = {};
      kids(ins, 'clef').forEach(function (c) { defClef[c.attrs.staff || '1'] = c.text.trim(); });
      kids(p, 'Staff').forEach(function (s, si) { var dc = kid(s, 'defaultClef'); if (dc) defClef[String(si + 1)] = dc.text.trim(); });
      var drums = null;
      if (txt(ins, 'useDrumset') === '1' || kids(p, 'Staff').some(function (st) { var ty = kid(st, 'StaffType'); return ty && ty.attrs.group === 'percussion'; })) {
        drums = {};
        kids(ins, 'Drum').forEach(function (d) {
          var pm = parseInt(d.attrs.pitch, 10); if (isNaN(pm)) return;
          var hd = txt(d, 'head'); if (/^\d+$/.test(hd)) hd = ['normal', 'cross', 'diamond', 'triangle', 'slash', 'xcircle'][parseInt(hd, 10)] || 'normal';
          drums[pm] = { midi: pm, line: parseInt(txt(d, 'line') || '4', 10), head: hd || 'normal', name: txt(d, 'name') };
        });
      }
      var part = { name: name, drums: drums, abbr: plainText(kid(lab, 'shortName')), ids: ids, tc: tc, td: td, defClef: defClef };
      parts.push(part);
      ids.forEach(function (id, k) { staffPart[id] = { part: part, n: k + 1 }; });
    });
    // títulos en los marcos
    var title = meta.workTitle || '', subtitle = meta.subtitle || '', composer = meta.composer || '', lyricist = meta.lyricist || '';
    var staves = kids(sc, 'Staff');
    if (!staves.length) throw new Error('El archivo de MuseScore no tiene pentagramas.');
    kids(staves[0]).forEach(function (el) {
      if (el.name !== 'VBox') return;
      kids(el, 'Text').forEach(function (t) {
        var st = txt(t, 'style').toLowerCase(), tx = plainText(kid(t, 'text'));
        if (st === 'title' && !title) title = tx; else if (st === 'subtitle' && !subtitle) subtitle = tx;
        else if (st === 'composer' && !composer) composer = tx; else if ((st === 'lyricist' || st === 'poet') && !lyricist) lyricist = tx;
      });
    });
    if (staves.length > 1 || kids(staves[0], 'VBox').length > 2) {
      var frames = 0; kids(staves[0], 'VBox').forEach(function (v, k) { if (k > 0) frames++; });
      if (frames > 1) warn('Los marcos de texto de la partitura (salvo el título) no se pasan al braille.');
    }

    // lectura de los compases de cada pentagrama
    var perStaff = {};
    staves.forEach(function (stEl) {
      var id = stEl.attrs.id, sp = staffPart[id];
      if (!sp) return;
      var meas = [];
      var curTime = { n: 4, d: 4, sym: null };
      var clefOct = { cur: sp.part.defClef[String(sp.n)] || 'G' };
      var pendingSlurs = [], pendingWedges = [], voltas = [];
      kids(stEl, 'Measure').forEach(function (mEl, mi) {
        var M = { eid: txt(mEl, 'eid'), len: null, voices: [[], [], [], []], key: null, mode: null, time: null, clefs: [], startRepeat: !!kid(mEl, 'startRepeat'), endRepeat: !!kid(mEl, 'endRepeat'), bar: null, dirs: [], tempos: [], irregular: !!kid(mEl, 'irregular') };
        var lenAttr = mEl.attrs.len ? Math.round(parseFrac(mEl.attrs.len) * W) : null;
        var vEls = kids(mEl, 'voice');
        if (!vEls.length && (kid(mEl, 'Chord') || kid(mEl, 'Rest'))) vEls = [mEl]; // MuseScore 1.x
        vEls.forEach(function (vEl, vi) {
          if (vi > 3) return;
          var tick = 0, tups = [], tupById = {}, pendFermata = false, pendDyn = [], pendWords = [];
          var evs = M.voices[vi];
          kids(vEl).forEach(function (el) {
            switch (el.name) {
              case 'location': tick += Math.round(parseFrac(txt(el, 'fractions')) * W); break;
              case 'Tuplet': {
                var t = { n: parseInt(txt(el, 'normalNotes'), 10) || 2, a: parseInt(txt(el, 'actualNotes'), 10) || 3, first: true, last: null };
                if (el.attrs.id) tupById[el.attrs.id] = t; else tups.push(t);
                break;
              }
              case 'endTuplet': { var tt = tups.pop(); if (tt && tt.last) tt.last.tupletStop = true; break; }
              case 'Clef': {
                var ct = txt(el, 'concertClefType') || txt(el, 'subtype') || txt(el, 'transposingClefType');
                if (ct) { M.clefs.push({ at: tick, type: ct }); }
                break;
              }
              case 'KeySig': {
                var k = txt(el, 'concertKey') || txt(el, 'accidental') || txt(el, 'key');
                if (k !== '' && vi === 0) { M.key = parseInt(k, 10) || 0; M.mode = txt(el, 'mode') || null; }
                break;
              }
              case 'TimeSig': {
                var n = parseInt(txt(el, 'sigN'), 10), d = parseInt(txt(el, 'sigD'), 10);
                if (n && d) { M.time = { n: n, d: d, sym: txt(el, 'subtype') === '1' ? 'common' : txt(el, 'subtype') === '2' ? 'cut' : null }; }
                break;
              }
              case 'Tempo': { var tp = parseFloat(txt(el, 'tempo')) || 0; M.tempos.push({ at: tick, bpm: Math.round(tp * 60), text: plainText(kid(el, 'text')).replace(/[♩♪𝅗𝅥]\s*=\s*\d+(\.\d+)?/, '').trim() }); break; }
              case 'Dynamic': { var dt = txt(el, 'subtype') || plainText(kid(el, 'text')); if (dt) pendDyn.push(dt); break; }
              case 'StaffText': case 'SystemText': case 'Expression': case 'RehearsalMark': {
                var wt = plainText(kid(el, 'text')); if (wt && !/^E\d+$/.test(wt)) M.dirs.push({ at: tick, text: wt });
                break;
              }
              case 'Fermata': pendFermata = true; break;
              case 'BarLine': { var bs = txt(el, 'subtype'); if (/end|final/.test(bs)) M.barAt = { t: tick, b: 'final' }; else if (/double/.test(bs)) M.barAt = { t: tick, b: 'double' }; break; }
              case 'Spanner': {
                var ty = el.attrs.type, nx = kid(el, 'next'), lc = nx ? kid(nx, 'location') : null;
                if (!nx) break;
                var dm = lc ? parseInt(txt(lc, 'measures') || '0', 10) : 0, df = lc ? Math.round(parseFrac(txt(lc, 'fractions')) * W) : 0;
                if (ty === 'Slur') pendingSlurs.push({ vi: vi, mi: mi, at: tick, emi: mi + dm, eat: tick + df });
                else if (ty === 'HairPin') { var hs = parseInt(txt(kid(el, 'HairPin'), 'subtype') || '0', 10); pendingWedges.push({ vi: vi, mi: mi, at: tick, emi: mi + dm, eat: tick + df, type: hs % 2 ? 'diminuendo' : 'crescendo' }); }
                else if (ty === 'Volta') { var vo = kid(el, 'Volta'); voltas.push({ mi: mi, emi: mi + dm + (df > 0 ? 1 : 0) - 1, endings: (txt(vo, 'endings') || txt(vo, 'beginText') || '1').replace(/[^\d,]/g, '').replace(/,+/g, ', ') || '1', open: txt(vo, 'endHookType') === '0' || /open/i.test(txt(vo, 'endHookType')) }); }
                break;
              }
              case 'Chord': case 'Rest': {
                var dtp = txt(el, 'durationType'), dots = parseInt(txt(el, 'dots') || '0', 10) || 0;
                var grace = kid(el, 'acciaccatura') ? 'short' : (kid(el, 'appoggiatura') || kid(el, 'grace4') || kid(el, 'grace8') || kid(el, 'grace16') || kid(el, 'grace32') || kid(el, 'grace8after') || kid(el, 'grace16after') || kid(el, 'grace32after')) ? 'long' : null;
                var ev = { eid: txt(el, 'eid'), kind: el.name === 'Rest' ? 'rest' : 'note', at: tick, type: dtp, dots: dots, pitches: [], grace: grace, lyrics: [], artic: [], orn: null, fermata: pendFermata, dyn: pendDyn, visible: txt(el, 'visible') !== '0' };
                pendFermata = false; pendDyn = [];
                var dur;
                if (dtp === 'measure') { dur = Math.round(parseFrac(txt(el, 'duration')) * W) || (lenAttr || Math.round(curTime.n * W / curTime.d)); ev.measureRest = true; ev.type = null; }
                else dur = Math.round((DUR_W[dtp] || 0.25) * W * (2 - Math.pow(0.5, dots)));
                var tref = kid(el, 'Tuplet'), active = tref ? tupById[tref.text.trim()] : tups[tups.length - 1];
                var ratio = 1;
                if (tref && tupById[tref.text.trim()]) ratio = active.n / active.a;
                else tups.forEach(function (t) { ratio *= t.n / t.a; });
                if (active && !grace) { ev.tmod = { actual: active.a, normal: active.n }; if (active.first) { ev.tupletStart = true; active.first = false; } active.last = ev; }
                if (!grace) dur = Math.round(dur * ratio); else dur = 0;
                ev.dur = dur;
                kids(el, 'Articulation').forEach(function (a) {
                  var sb = txt(a, 'subtype').replace(/(Above|Below)$/, '');
                  if (ARTIC_IN[sb]) ev.artic.push(ARTIC_IN[sb]); else if (ORN_IN[sb]) ev.orn = ORN_IN[sb]; else if (/^fermata/.test(sb)) ev.fermata = true;
                });
                kids(el, 'Ornament').forEach(function (a) { var sb = txt(a, 'subtype'); if (ORN_IN[sb]) ev.orn = ORN_IN[sb]; });
                kids(el, 'Lyrics').forEach(function (l) {
                  var no = parseInt(txt(l, 'no') || '0', 10) || 0;
                  ev.lyrics.push({ n: no + 1, text: plainText(kid(l, 'text')), syllabic: txt(l, 'syllabic') || 'single', extend: !!kid(l, 'ticks') || !!kid(l, 'ticks_f') });
                });
                kids(el, 'Note').forEach(function (nEl) {
                  var midi = parseInt(txt(nEl, 'pitch'), 10), tpc = parseInt(txt(nEl, 'tpc2') || txt(nEl, 'tpc'), 10);
                  if (isNaN(midi)) return;
                  if (sp.part.drums) { // percusión: lugar según la tabla de la batería
                    var dd = sp.part.drums[midi], gm = DRUMS.byMidi(midi);
                    var line = dd ? dd.line : gm ? gm.line : 3, disp = DRUMS.lineToDisplay(line);
                    var hd = txt(nEl, 'head') || (dd ? dd.head : gm ? gm.head : 'normal');
                    var dp = { step: 'CDEFGAB'.charAt(disp.step), alter: 0, oct: disp.oct, unpitched: true, midi: midi, inst: (dd && dd.name) || (gm ? gm.name : 'Percusión'), head: hd, tie: false, tieStop: false, fingers: [] };
                    kids(nEl, 'Spanner').forEach(function (s) { if (s.attrs.type === 'Tie') { if (kid(s, 'Tie') && kid(s, 'next')) dp.tie = true; if (kid(s, 'prev')) dp.tieStop = true; } });
                    ev.pitches.push(dp);
                    return;
                  }
                  var hasTpc2 = !!kid(nEl, 'tpc2');
                  var written = midi - sp.part.tc;
                  if (isNaN(tpc)) tpc = [14, 21, 16, 11, 18, 13, 20, 15, 10, 17, 12, 19][((written % 12) + 12) % 12];
                  else if (sp.part.tc && !hasTpc2) { tpc = tpc - sp.part.td * 0; } // sin tpc2 se escribe tal cual
                  var ps = tpcStep(tpc);
                  var oct = Math.round((written - SEMI[ps.step] - ps.alter) / 12) - 1;
                  var p = { eid: txt(nEl, 'eid'), step: ps.step, alter: ps.alter, oct: oct, midi: written, tie: false, tieStop: false, fingers: [] };
                  var tEl = kid(nEl, 'Tie'); if (tEl && kid(tEl, 'endElement')) tieEnds[txt(tEl, 'endElement')] = 1; // formato 5
                  kids(nEl, 'Spanner').forEach(function (s) { if (s.attrs.type === 'Tie') { if (kid(s, 'Tie') && kid(s, 'next')) p.tie = true; if (kid(s, 'prev')) p.tieStop = true; } });
                  if (kid(nEl, 'Tie')) p.tie = true;
                  if (kid(nEl, 'endSpanner')) p.tieStop = true;
                  kids(nEl, 'Fingering').forEach(function (f) { var ft = plainText(kid(f, 'text')); if (ft) p.fingers.push(ft); });
                  if (kid(nEl, 'Accidental')) p.acc = txt(kid(nEl, 'Accidental'), 'subtype');
                  ev.pitches.push(p);
                });
                if (ev.kind === 'note' && !ev.pitches.length) break;
                evs.push(ev);
                if (!grace) tick += dur;
                break;
              }
            }
          });
          if (tups.length) tups.forEach(function (t) { if (t.last) t.last.tupletStop = true; });
          if (vi === 0) M.end = tick;
          M.voices[vi].end = tick;
        });
        if (M.time) curTime = M.time; else M.time = null;
        M.timeNow = curTime;
        var nominal = Math.round(curTime.n * W / curTime.d);
        M.len = lenAttr || Math.max(nominal, 0);
        if (M.barAt && M.barAt.t >= M.len) M.bar = M.barAt.b;
        M.nominal = nominal;
        meas.push(M);
      });
      // ligaduras de expresión y reguladores: se marcan en las notas de inicio y final
      function noteAt(mi, at, vi) {
        var M = meas[mi]; if (!M) return null;
        var list = M.voices[vi] || [], best = null;
        list.forEach(function (e) { if (e.kind === 'note' && !e.grace && e.at <= at && (!best || e.at >= best.at)) best = e; });
        return best;
      }
      pendingSlurs.forEach(function (s) {
        var a = noteAt(s.mi, s.at, s.vi), b = noteAt(s.emi, s.eat, s.vi);
        if (a && b && a !== b) { a.slurStart = (a.slurStart || 0) + 1; b.slurStop = (b.slurStop || 0) + 1; }
      });
      pendingWedges.forEach(function (w) {
        var a = noteAt(w.mi, w.at, w.vi) || (meas[w.mi] && meas[w.mi].voices[w.vi][0]), b = noteAt(w.emi, w.eat, w.vi);
        if (a) (a.wedges = a.wedges || []).push(w.type);
        if (b) (b.wedgeStop = true);
      });
      perStaff[id] = { meas: meas, sp: sp, voltas: voltas };
    });
    // formato 5 de MuseScore: ligaduras por identificador y mapa de líneas (ligaduras de expresión, casillas, reguladores)
    var byEid = {}, measEid = {};
    Object.keys(perStaff).forEach(function (id) {
      perStaff[id].meas.forEach(function (M, mi) {
        if (M.eid) measEid[M.eid] = { id: id, mi: mi };
        M.voices.forEach(function (v) { v.forEach(function (e) { if (e.eid) byEid[e.eid] = e; e.pitches.forEach(function (q) { if (q.eid && tieEnds[q.eid]) q.tieStop = true; if (q.eid) byEid[q.eid] = e; }); }); });
      });
    });
    var smap = kid(sc, 'SpannerMap');
    if (smap) kids(smap).forEach(function (el) {
      var a = txt(el, 'startElement'), b = txt(el, 'endElement');
      if (el.name === 'Slur' && byEid[a] && byEid[b] && byEid[a] !== byEid[b]) { byEid[a].slurStart = (byEid[a].slurStart || 0) + 1; byEid[b].slurStop = (byEid[b].slurStop || 0) + 1; }
      else if (el.name === 'Volta' && measEid[a]) {
        var ps = perStaff[measEid[a].id], end = measEid[b] ? measEid[b].mi : measEid[a].mi;
        ps.voltas.push({ mi: measEid[a].mi, emi: end, endings: (txt(el, 'endings') || txt(el, 'beginText') || '1').replace(/[^\d,]/g, '').replace(/,+/g, ', ') || '1', open: txt(el, 'endHookType') !== '1' });
      } else if (el.name === 'HairPin' && kid(el, 'startTick')) {
        var tr = parseInt(txt(el, 'track') || '0', 10), sid = Object.keys(perStaff)[Math.floor(tr / 4)], vi = tr % 4;
        var ps2 = sid && perStaff[sid]; if (!ps2) return;
        var st0 = Math.round(parseFrac(txt(el, 'startTick')) * W), en0 = st0 + Math.round(parseFrac(txt(el, 'ticks')) * W), acc = 0, sN = null, eN = null;
        ps2.meas.forEach(function (M) { (M.voices[vi] || []).forEach(function (e) { var at = acc + e.at; if (e.kind === 'note' && !e.grace) { if (!sN && at >= st0) sN = e; if (at <= en0) eN = e; } }); acc += M.len; });
        var hs = parseInt(txt(el, 'subtype') || '0', 10);
        if (sN) (sN.wedges = sN.wedges || []).push(hs % 2 ? 'diminuendo' : 'crescendo');
        if (eN && eN !== sN) eN.wedgeStop = true;
      }
    });

    // ---------- MusicXML
    var xml = [], DIVS = D;
    xml.push('<?xml version="1.0" encoding="UTF-8" standalone="no"?>');
    xml.push('<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">');
    xml.push('<score-partwise version="4.0">');
    if (title) xml.push('  <work><work-title>' + esc(title) + '</work-title></work>');
    if (subtitle) xml.push('  <movement-title>' + esc(subtitle) + '</movement-title>');
    xml.push('  <identification>');
    if (composer) xml.push('    <creator type="composer">' + esc(composer) + '</creator>');
    if (lyricist) xml.push('    <creator type="lyricist">' + esc(lyricist) + '</creator>');
    if (meta.arranger) xml.push('    <creator type="arranger">' + esc(meta.arranger) + '</creator>');
    if (meta.copyright) xml.push('    <rights>' + esc(meta.copyright) + '</rights>');
    xml.push('    <encoding><software>Convertidor de partituras braille (MuseScore)</software></encoding>');
    xml.push('  </identification>');
    xml.push('  <part-list>');
    parts.forEach(function (p, pi) {
      var ins = '', mid = '', used = {};
      if (p.drums) p.ids.forEach(function (id) { var ps = perStaff[id]; if (ps) ps.meas.forEach(function (M) { M.voices.forEach(function (v) { v.forEach(function (e) { e.pitches.forEach(function (q) { if (q.unpitched) used[q.midi] = q.inst; }); }); }); }); });
      Object.keys(used).sort(function (a, b) { return a - b; }).forEach(function (m) {
        var id = 'P' + (pi + 1) + '-I' + (+m + 1);
        ins += '<score-instrument id="' + id + '"><instrument-name>' + esc(used[m] || 'Percusión') + '</instrument-name></score-instrument>';
        mid += '<midi-instrument id="' + id + '"><midi-channel>10</midi-channel><midi-unpitched>' + (+m + 1) + '</midi-unpitched></midi-instrument>';
      });
      xml.push('    <score-part id="P' + (pi + 1) + '"><part-name>' + esc(p.name || 'Parte ' + (pi + 1)) + '</part-name>' + (p.abbr ? '<part-abbreviation>' + esc(p.abbr) + '</part-abbreviation>' : '') + ins + mid + '</score-part>');
    });
    xml.push('  </part-list>');
    var DYN_XML = ['p', 'pp', 'ppp', 'pppp', 'f', 'ff', 'fff', 'ffff', 'mp', 'mf', 'sf', 'sfp', 'fp', 'rf', 'rfz', 'sfz', 'sffz', 'fz'];
    var TYPE_OK = { breve: 1, whole: 1, half: 1, quarter: 1, eighth: 1, '16th': 1, '32nd': 1, '64th': 1, '128th': 1, long: 1 };
    parts.forEach(function (p, pi) {
      var sts = p.ids.map(function (id) { return perStaff[id]; }).filter(Boolean);
      if (!sts.length) return;
      var nst = sts.length;
      var octaveClef = {}; // pentagramas con clave de octava (guitarra): las notas se escriben una octava arriba
      xml.push('  <part id="P' + (pi + 1) + '">');
      var count = Math.max.apply(null, sts.map(function (s) { return s.meas.length; }));
      var curKey = null, curTime = null, curClef = {};
      var first = sts[0].meas;
      var numbering = 0;
      for (var mi = 0; mi < count; mi++) {
        var M0 = first[mi] || sts[0].meas[sts[0].meas.length - 1];
        var len = Math.max.apply(null, sts.map(function (s) { var M = s.meas[mi]; return M ? Math.max(M.len, M.end || 0) : 0; }));
        var pickup = mi === 0 && M0.len < M0.nominal;
        numbering = pickup ? 0 : numbering + 1;
        if (mi === 0 && !pickup) numbering = 1;
        xml.push('    <measure number="' + numbering + '"' + (pickup || (M0.irregular && M0.len < M0.nominal) ? ' implicit="yes"' : '') + '>');
        var vol = sts[0].voltas.filter(function (v) { return v.mi === mi; })[0];
        var volEnd = sts[0].voltas.filter(function (v) { return v.emi === mi; })[0];
        if (M0.startRepeat || vol) xml.push('      <barline location="left">' + (M0.startRepeat ? '<bar-style>heavy-light</bar-style>' : '') + (vol ? '<ending number="' + vol.endings + '" type="start">' + vol.endings + '.</ending>' : '') + (M0.startRepeat ? '<repeat direction="forward"/>' : '') + '</barline>');
        var attrs = [];
        if (mi === 0) attrs.push('<divisions>' + DIVS + '</divisions>');
        var key = M0.key !== null ? M0.key : (mi === 0 ? 0 : null);
        if (key !== null && key + (M0.mode || '') !== curKey) { attrs.push('<key><fifths>' + key + '</fifths>' + (M0.mode ? '<mode>' + M0.mode + '</mode>' : '') + '</key>'); curKey = key + (M0.mode || ''); }
        var tnow = M0.timeNow, tk = tnow.n + '/' + tnow.d;
        if (tk !== curTime) { attrs.push('<time' + (tnow.sym ? ' symbol="' + tnow.sym + '"' : '') + '><beats>' + tnow.n + '</beats><beat-type>' + tnow.d + '</beat-type></time>'); curTime = tk; }
        if (mi === 0 && nst > 1) attrs.push('<staves>' + nst + '</staves>');
        var midClefs = [];
        sts.forEach(function (s, si) {
          var M = s.meas[mi]; if (!M) return;
          var c0 = mi === 0 ? (p.defClef[String(si + 1)] || (p.drums ? 'PERC' : 'G')) : null;
          M.clefs.forEach(function (c) { if (c.at === 0) c0 = c.type; else midClefs.push({ si: si, c: c }); });
          if (c0 && curClef[si] !== c0) {
            curClef[si] = c0;
            var cm = CLEF_MX[c0] || CLEF_MX.G;
            octaveClef[si] = cm[2] === -1 && (cm[0] === 'G' || cm[0] === 'F') && !p.tc;
            attrs.push('<clef' + (nst > 1 ? ' number="' + (si + 1) + '"' : '') + '><sign>' + cm[0] + '</sign>' + (cm[0] !== 'percussion' ? '<line>' + cm[1] + '</line>' : '') + (cm[2] ? '<clef-octave-change>' + cm[2] + '</clef-octave-change>' : '') + '</clef>');
          }
        });
        if (attrs.length) xml.push('      <attributes>' + attrs.join('') + '</attributes>');
        // tempo y textos
        sts.forEach(function (s, si) {
          var M = s.meas[mi]; if (!M) return;
          M.tempos.forEach(function (t) {
            if (si > 0) return;
            xml.push('      <direction placement="above">' + (t.at ? '<offset>' + t.at + '</offset>' : '') + (t.text ? '<direction-type><words font-weight="bold">' + esc(t.text) + '</words></direction-type>' : '') + (t.bpm ? '<direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>' + t.bpm + '</per-minute></metronome></direction-type><sound tempo="' + t.bpm + '"/>' : '') + (nst > 1 ? '<staff>' + (si + 1) + '</staff>' : '') + '</direction>');
          });
          M.dirs.forEach(function (d) { xml.push('      <direction placement="above"><direction-type><words>' + esc(d.text) + '</words></direction-type>' + (d.at ? '<offset>' + d.at + '</offset>' : '') + (nst > 1 ? '<staff>' + (si + 1) + '</staff>' : '') + '</direction>'); });
        });
        var pos = 0, wrote = false;
        sts.forEach(function (s, si) {
          var M = s.meas[mi]; if (!M) return;
          M.voices.forEach(function (evs, vi) {
            if (!evs.length) return;
            var voiceNo = si * 4 + vi + 1;
            if (pos > 0) xml.push('      <backup><duration>' + pos + '</duration></backup>');
            pos = 0;
            evs.forEach(function (e) {
              if (e.at > pos) { xml.push('      <forward><duration>' + (e.at - pos) + '</duration><voice>' + voiceNo + '</voice>' + (nst > 1 ? '<staff>' + (si + 1) + '</staff>' : '') + '</forward>'); pos = e.at; }
              if (e.at < pos && !e.grace) return;
              midClefs.forEach(function (mc) {
                if (mc.si === si && vi === 0 && !mc.done && mc.c.at <= e.at) {
                  mc.done = true; var cm = CLEF_MX[mc.c.type] || CLEF_MX.G;
                  octaveClef[si] = cm[2] === -1 && (cm[0] === 'G' || cm[0] === 'F') && !p.tc;
                  xml.push('      <attributes><clef' + (nst > 1 ? ' number="' + (si + 1) + '"' : '') + '><sign>' + cm[0] + '</sign><line>' + cm[1] + '</line>' + (cm[2] ? '<clef-octave-change>' + cm[2] + '</clef-octave-change>' : '') + '</clef></attributes>');
                }
              });
              var stx = nst > 1 ? '<staff>' + (si + 1) + '</staff>' : '';
              (e.dyn || []).forEach(function (d) { xml.push('      <direction placement="below"><direction-type><dynamics>' + (DYN_XML.indexOf(d) >= 0 ? '<' + d + '/>' : '<other-dynamics>' + esc(d) + '</other-dynamics>') + '</dynamics></direction-type>' + stx + '</direction>'); });
              (e.wedges || []).forEach(function (w) { xml.push('      <direction placement="below"><direction-type><wedge type="' + w + '"/></direction-type>' + stx + '</direction>'); });
              var typ = e.measureRest ? '' : (TYPE_OK[e.type] ? '<type>' + e.type + '</type>' : '') + new Array((e.dots || 0) + 1).join('<dot/>');
              var tm = e.tmod ? '<time-modification><actual-notes>' + e.tmod.actual + '</actual-notes><normal-notes>' + e.tmod.normal + '</normal-notes></time-modification>' : '';
              var notN = '';
              if (e.slurStop) notN += '<slur type="stop" number="1"/>';
              if (e.slurStart) notN += '<slur type="start" number="1"/>';
              if (e.tupletStart) notN += '<tuplet type="start" bracket="yes"/>';
              if (e.tupletStop) notN += '<tuplet type="stop"/>';
              if (e.artic.length) notN += '<articulations>' + e.artic.map(function (a) { return '<' + a + '/>'; }).join('') + '</articulations>';
              if (e.orn) notN += '<ornaments><' + e.orn + '/></ornaments>';
              if (e.fermata) notN += '<fermata type="upright"/>';
              if (e.kind === 'rest') {
                xml.push('      <note>' + (e.visible ? '' : '') + '<rest' + (e.measureRest ? ' measure="yes"' : '') + '/><duration>' + (e.measureRest ? Math.max(len, e.dur) : e.dur) + '</duration><voice>' + voiceNo + '</voice>' + typ + tm + stx + (notN ? '<notations>' + notN + '</notations>' : '') + '</note>');
                if (!e.visible) xml[xml.length - 1] = xml[xml.length - 1].replace('<note>', '<note print-object="no">');
              } else {
                e.pitches.forEach(function (pt, k) {
                  var shift = octaveClef[si] ? 1 : 0;
                  var s2 = '      <note>' + (e.grace ? '<grace' + (e.grace === 'short' ? ' slash="yes"' : '') + '/>' : '') + (k ? '<chord/>' : '');
                  if (pt.unpitched) s2 += '<unpitched><display-step>' + pt.step + '</display-step><display-octave>' + pt.oct + '</display-octave></unpitched>';
                  else s2 += '<pitch><step>' + pt.step + '</step>' + (pt.alter ? '<alter>' + pt.alter + '</alter>' : '') + '<octave>' + (pt.oct + shift) + '</octave></pitch>';
                  if (!e.grace) s2 += '<duration>' + e.dur + '</duration>';
                  if (pt.tieStop) s2 += '<tie type="stop"/>';
                  if (pt.tie) s2 += '<tie type="start"/>';
                  if (pt.unpitched) s2 += '<instrument id="P' + (pi + 1) + '-I' + (pt.midi + 1) + '"/>';
                  var nh = pt.unpitched && pt.head && pt.head !== 'normal' ? DRUMS.headToMusicXML(pt.head) || (/cross|x/.test(pt.head) ? 'x' : /diamond/.test(pt.head) ? 'diamond' : /slash/.test(pt.head) ? 'slash' : /triangle/.test(pt.head) ? 'triangle' : null) : null;
                  s2 += '<voice>' + voiceNo + '</voice>' + typ + tm + (nh ? '<notehead>' + nh + '</notehead>' : '') + stx;
                  var nn = (k === 0 ? notN : '');
                  if (pt.tieStop) nn = '<tied type="stop"/>' + nn;
                  if (pt.tie) nn = '<tied type="start"/>' + nn;
                  var tech = '';
                  pt.fingers.forEach(function (f) {
                    if (/^[pimac]$/.test(f)) tech += '<pluck>' + esc(f) + '</pluck>';
                    else if (/^\d$/.test(f) || /^\d$/.test(f.replace(/\D/g, ''))) tech += '<fingering>' + esc(f) + '</fingering>';
                  });
                  if (tech) nn += '<technical>' + tech + '</technical>';
                  if (nn) s2 += '<notations>' + nn + '</notations>';
                  if (k === 0) e.lyrics.forEach(function (l) { s2 += '<lyric number="' + l.n + '"><syllabic>' + l.syllabic + '</syllabic><text>' + esc(l.text) + '</text>' + (l.extend ? '<extend/>' : '') + '</lyric>'; });
                  s2 += '</note>';
                  xml.push(s2);
                });
              }
              if (e.wedgeStop) xml.push('      <direction placement="below"><direction-type><wedge type="stop"/></direction-type>' + stx + '</direction>');
              if (!e.grace) pos += e.dur;
              wrote = true;
            });
          });
        });
        if (!wrote) xml.push('      <note><rest measure="yes"/><duration>' + len + '</duration><voice>1</voice></note>');
        var back = sts.some(function (s) { return s.meas[mi] && s.meas[mi].endRepeat; });
        var fin = M0.bar === 'final' || (mi === count - 1 && !back);
        if (back || volEnd || fin || M0.bar === 'double') {
          xml.push('      <barline location="right">' + (back || fin ? '<bar-style>light-heavy</bar-style>' : '<bar-style>light-light</bar-style>') + (volEnd ? '<ending number="' + volEnd.endings + '" type="' + (back && !volEnd.open ? 'stop' : 'discontinue') + '"/>' : '') + (back ? '<repeat direction="backward"/>' : '') + '</barline>');
        }
        xml.push('    </measure>');
      }
      xml.push('  </part>');
    });
    xml.push('</score-partwise>');
    return { xml: xml.join('\n'), warnings: warnings, title: title };
  }

  return { fromScore: fromScore, fromBook: fromBook, toMusicXML: toMusicXML, zipFiles: zipFiles };
})();
