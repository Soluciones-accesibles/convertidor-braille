/* Partituras y libros para MuseScore (.mscx, formato 3.02, que MuseScore 4 abre y actualiza).
   MSCZ.fromBook(items, meta): items = [{kind:'heading'|'para'|'sep', text} | {kind:'music', score, title, number}]
   score = partitura leída por M2B.readScore. Devuelve { mscx, warnings }. */
var MSCZ = (function () {
  'use strict';
  var DIV = 480, WHOLE = DIV * 4;
  var STEP_SEMI = [0, 2, 4, 5, 7, 9, 11], STEP_TPC = [14, 16, 18, 13, 15, 17, 19];
  var TYPES = { breve: 2 * WHOLE, whole: WHOLE, half: WHOLE / 2, quarter: DIV, eighth: DIV / 2, '16th': DIV / 4, '32nd': DIV / 8, '64th': DIV / 16, '128th': DIV / 32 };
  var ORDER = ['breve', 'whole', 'half', 'quarter', 'eighth', '16th', '32nd', '64th', '128th'];
  var ARTIC = { staccato: 'articStaccatoAbove', accent: 'articAccentAbove', tenuto: 'articTenutoAbove', 'strong-accent': 'articMarcatoAbove', staccatissimo: 'articStaccatissimoAbove' };
  var DYN = { p: 1, pp: 1, ppp: 1, f: 1, ff: 1, fff: 1, mp: 1, mf: 1, sf: 1, sfz: 1, fp: 1, rfz: 1, fz: 1 };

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
  // duraciones sin grupo: figura + puntillos que suman «ticks»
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
  function durXml(type, dots, ind) {
    return (dots ? ind + '<dots>' + dots + '</dots>\n' : '') + ind + '<durationType>' + type + '</durationType>\n';
  }

  // ---------------------------------------------------------------- un ejemplo
  // devuelve las medidas ya preparadas para escribirse
  function prepare(score, warn) {
    var part = score.parts[0];
    if (!part) return null;
    if (score.parts.length > 1) warn('Un ejemplo tiene ' + score.parts.length + ' partes; se juntaron en un pentagrama.');
    // voces: (parte, pentagrama, voz) → 0..3
    var vmap = {}, vcount = 0, dropped = 0;
    var measures = part.measures.map(function (m, mi) {
      var all = [];
      score.parts.forEach(function (p, pi) { var mm = p.measures[mi]; if (mm) mm.events.forEach(function (e) { all.push({ e: e, div: mm.divisions || 1, key: pi + ':' + e.staff + ':' + e.voice }); }); });
      return { m: m, all: all };
    });
    measures.forEach(function (M) { M.all.forEach(function (x) { if (!(x.key in vmap)) { if (vcount < 4) vmap[x.key] = vcount++; else { vmap[x.key] = -1; } } }); });
    var out = [], tickAbs = 0;
    measures.forEach(function (M, mi) {
      var m = M.m;
      var nominal = m.time ? Math.round(m.time.beats * WHOLE / m.time.type) : WHOLE;
      var voices = [[], [], [], []], end = 0;
      M.all.forEach(function (x) {
        var vi = vmap[x.key];
        if (vi < 0) { dropped++; return; }
        var e = x.e, on = Math.round(e.onset * DIV / x.div), du = e.grace ? 0 : Math.round((e.q || 0) * DIV);
        if (e.measureRest) du = 0;
        voices[vi].push({ e: e, on: on, du: du });
        end = Math.max(end, on + du);
      });
      var len = nominal;
      if (end > 0 && end !== nominal && (m.implicit || end < nominal || end > nominal)) len = end;
      voices.forEach(function (v) { v.sort(function (a, b) { return a.on - b.on || (a.e.grace ? -1 : 0) - (b.e.grace ? -1 : 0); }); });
      out.push({ m: m, nominal: nominal, len: len, voices: voices, abs: tickAbs, idx: mi });
      tickAbs += len;
    });
    if (dropped) warn('Un ejemplo tiene más de cuatro voces; se omitieron ' + dropped + ' notas.');
    return out;
  }

  function writeExample(ex, lines, opts, warn, isLastSection) {
    var meas = prepare(ex.score, warn);
    if (!meas || !meas.length) return;
    // posiciones para ligaduras: [compás, tick dentro del compás]
    var noteList = [[], [], [], []];
    meas.forEach(function (M, mi) {
      M.voices.forEach(function (v, vi) { v.forEach(function (x) { if (x.e.kind === 'note' && !x.e.grace) noteList[vi].push({ mi: mi, on: x.on, x: x }); }); });
    });
    var tieTo = new Map(), tieFrom = new Map(), slurTo = new Map(), slurFrom = new Map();
    noteList.forEach(function (lst) {
      var openSlur = null;
      lst.forEach(function (a, k) {
        a.x.e.pitches.forEach(function (p, pi) {
          if (!p.tieStart) return;
          for (var q = k + 1; q < lst.length && q <= k + 3; q++) {
            var b = lst[q], hit = -1;
            b.x.e.pitches.forEach(function (pp, ppi) { if (hit < 0 && pp.step === p.step && pp.oct === p.oct && (pp.alter || 0) === (p.alter || 0)) hit = ppi; });
            if (hit >= 0) { tieTo.set(a.x.e.pitches[pi], { from: a, to: b }); tieFrom.set(b.x.e.pitches[hit], { from: a, to: b }); break; }
          }
        });
        if (a.x.e.slurStop && openSlur) { slurTo.set(openSlur.x, { from: openSlur, to: a }); slurFrom.set(a.x, { from: openSlur, to: a }); openSlur = null; }
        if (a.x.e.slurStart && !openSlur) openSlur = a;
      });
    });
    function loc(from, to, ind) {
      var dm = to.mi - from.mi, df = to.on - from.on;
      var s = ind + '<location>\n';
      if (dm) s += ind + '  <measures>' + dm + '</measures>\n';
      if (df) s += ind + '  <fractions>' + frac(df) + '</fractions>\n';
      return s + ind + '  </location>\n';
    }
    function rev(l) { return { mi: -l.mi, on: -l.on }; }

    var I = '      ';
    meas.forEach(function (M, mi) {
      var m = M.m, attrs = M.len !== M.nominal ? ' len="' + frac(M.len) + '"' : '';
      lines.push('    <Measure' + attrs + '>');
      if (mi === 0 && M.len < M.nominal) lines.push(I + '<irregular>1</irregular>');
      if (mi === meas.length - 1 && !isLastSection) lines.push(I + '<LayoutBreak>\n' + I + '  <subtype>section</subtype>\n' + I + '  </LayoutBreak>');
      var usedVoices = M.voices.map(function (v, vi) { return vi === 0 || v.length ? vi : -1; }).filter(function (x) { return x >= 0; });
      usedVoices.forEach(function (vi) {
        var v = M.voices[vi], J = I + '  ';
        lines.push(I + '<voice>');
        if (vi === 0) {
          if (mi === 0 || (m.keyChange !== null && m.keyChange !== undefined)) lines.push(J + '<KeySig>\n' + J + '  <accidental>' + (typeof m.key === 'number' ? m.key : 0) + '</accidental>\n' + J + '  </KeySig>');
          if (mi === 0 || m.timeChange) {
            var t = m.time || { beats: 4, type: 4 };
            lines.push(J + '<TimeSig>\n' + (t.symbol === 'common' ? J + '  <subtype>1</subtype>\n' : t.symbol === 'cut' ? J + '  <subtype>2</subtype>\n' : '') + J + '  <sigN>' + t.beats + '</sigN>\n' + J + '  <sigD>' + t.type + '</sigD>\n' + J + '  </TimeSig>');
          }
          if (mi === 0 && ex.tempoText) lines.push(J + '<Tempo>\n' + J + '  <tempo>2</tempo>\n' + J + '  <followText>1</followText>\n' + J + '  <text>' + esc(ex.tempoText) + '</text>\n' + J + '  </Tempo>');
        }
        var pos = 0, inTup = null;
        function fill(to) {
          if (to <= pos) return;
          if (vi === 0) splitTicks(to - pos).forEach(function (d) { lines.push(J + '<Rest>\n' + durXml(d.type, d.dots, J + '  ') + J + '  </Rest>'); });
          else lines.push(J + '<location>\n' + J + '  <fractions>' + frac(to - pos) + '</fractions>\n' + J + '  </location>');
          pos = to;
        }
        function closeTup() { if (inTup) { lines.push(J + '<endTuplet/>'); inTup = null; } }
        v.forEach(function (x, k) {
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
          (e.dyn || []).forEach(function (d) {
            if (d.text && DYN[d.text]) lines.push(J + '<Dynamic>\n' + J + '  <subtype>' + d.text + '</subtype>\n' + J + '  </Dynamic>');
          });
          if (e.measureRest) { lines.push(J + '<Rest>\n' + J + '  <durationType>measure</durationType>\n' + J + '  <duration>' + frac(M.len) + '</duration>\n' + J + '  </Rest>'); pos = M.len; return; }
          var type = e.type && TYPES[e.type] ? e.type : null, dots = e.dots || 0;
          if (!type) { var sp = splitTicks(x.du); type = sp.length ? sp[0].type : 'quarter'; dots = sp.length ? sp[0].dots : 0; }
          if (e.kind === 'rest') {
            lines.push(J + '<Rest>\n' + (e.hidden ? J + '  <visible>0</visible>\n' : '') + durXml(type, dots, J + '  ') + J + '  </Rest>');
          } else {
            var sl = slurTo.get(x);
            if (sl) lines.push(J + '<Spanner type="Slur">\n' + J + '  <Slur>\n' + J + '    </Slur>\n' + J + '  <next>\n' + loc(sl.from, sl.to, J + '    ').replace(/^/, '') + J + '    </next>\n' + J + '  </Spanner>');
            var s = J + '<Chord>\n';
            if (e.grace) s += J + '  ' + (e.grace === 'short' ? '<acciaccatura/>' : '<appoggiatura/>') + '\n';
            s += durXml(type, dots, J + '  ');
            (e.artic || []).forEach(function (a) { if (ARTIC[a]) s += J + '  <Articulation>\n' + J + '    <subtype>' + ARTIC[a] + '</subtype>\n' + J + '    </Articulation>\n'; });
            if (e.fermata) s += J + '  <Articulation>\n' + J + '    <subtype>fermataAbove</subtype>\n' + J + '    </Articulation>\n';
            e.pitches.forEach(function (p, pi) {
              var midi = (p.oct + 1) * 12 + STEP_SEMI[p.step] + (p.alter || 0) + (opts.octaveDown ? -12 : 0);
              var tpc = STEP_TPC[p.step] + 7 * (p.alter || 0);
              var K = J + '    ';
              s += J + '  <Note>\n';
              if (p.finger) s += K + '<Fingering>\n' + K + '  <text>' + esc(p.finger) + '</text>\n' + K + '  </Fingering>\n';
              if (p.pluck) s += K + '<Fingering>\n' + K + '  <text>' + esc(p.pluck) + '</text>\n' + K + '  </Fingering>\n';
              if (p.string) s += K + '<Fingering>\n' + K + '  <text>' + esc(p.string) + '</text>\n' + K + '  </Fingering>\n';
              var tf = tieFrom.get(p), tt = tieTo.get(p);
              if (tt) s += K + '<Spanner type="Tie">\n' + K + '  <Tie>\n' + K + '    </Tie>\n' + K + '  <next>\n' + loc(tt.from, tt.to, K + '    ') + K + '    </next>\n' + K + '  </Spanner>\n';
              if (tf) s += K + '<Spanner type="Tie">\n' + K + '  <prev>\n' + loc(tf.to, tf.from, K + '    ') + K + '    </prev>\n' + K + '  </Spanner>\n';
              s += K + '<pitch>' + midi + '</pitch>\n' + K + '<tpc>' + tpc + '</tpc>\n' + J + '    </Note>\n';
            });
            s += J + '  </Chord>';
            lines.push(s);
            var sf = slurFrom.get(x);
            if (sf) lines.push(J + '<Spanner type="Slur">\n' + J + '  <prev>\n' + loc(sf.to, sf.from, J + '    ') + J + '    </prev>\n' + J + '  </Spanner>');
          }
          if (!e.grace) pos = x.on + x.du;
          if (e.tupletStop) closeTup();
        });
        closeTup();
        if (vi === 0) fill(M.len);
        lines.push(I + '</voice>');
      });
      lines.push('      </Measure>'.slice(2));
    });
  }

  // ---------------------------------------------------------------- libro
  function fromBook(items, meta) {
    meta = meta || {};
    var warnings = [], seen = {};
    function warn(msg) { if (!seen[msg]) { seen[msg] = 1; warnings.push(msg); } }
    var octaveDown = meta.instrument === 'guitar';
    var lines = [];
    // marcos de texto: se juntan los párrafos seguidos en marcos de hasta ~38 líneas
    var box = [];
    var WIDTH = meta.width || 78, MAXL = 42;
    function flushBox() {
      if (!box.length) return;
      // grupos: títulos seguidos → un marco centrado; párrafos seguidos → marcos de texto de hasta MAXL líneas
      var groups = [];
      box.forEach(function (b) {
        var g = groups[groups.length - 1];
        if (b.style === 'heading') {
          if (g && g.style === 'heading') g.lines.push(b.text); else groups.push({ style: 'heading', lines: [b.text] });
        } else {
          var ls = wrap(b.text, WIDTH);
          ls[0] = '    ' + ls[0];
          if (!g || g.style !== 'para' || g.lines.length + ls.length > MAXL) groups.push(g = { style: 'para', lines: [] });
          // un párrafo más largo que un marco se reparte
          while (g.lines.length + ls.length > MAXL) { var take = MAXL - g.lines.length; g.lines = g.lines.concat(ls.slice(0, take)); ls = ls.slice(take); groups.push(g = { style: 'para', lines: [] }); }
          g.lines = g.lines.concat(ls);
        }
      });
      groups.forEach(function (g) {
        if (!g.lines.length) return;
        var hd = g.style === 'heading';
        var h = g.lines.length * (hd ? 3.6 : 2.8) + 2;
        lines.push('    <VBox>');
        lines.push('      <height>' + (Math.round(h * 10) / 10) + '</height>');
        lines.push('      <Text>');
        lines.push(hd ? '        <style>Subtitle</style>' : '        <style>Frame</style>\n        <size>11</size>\n        <align>left,top</align>');
        lines.push('        <text>' + esc(g.lines.join('\n')) + '</text>');
        lines.push('        </Text>');
        lines.push('      </VBox>');
      });
      box = [];
    }
    // portada
    lines.push('    <VBox>\n      <height>' + (meta.composer ? 14 : 10) + '</height>');
    lines.push('      <Text>\n        <style>Title</style>\n        <text>' + esc(meta.title || 'Libro') + '</text>\n        </Text>');
    if (meta.subtitle) lines.push('      <Text>\n        <style>Subtitle</style>\n        <text>' + esc(meta.subtitle) + '</text>\n        </Text>');
    if (meta.composer) lines.push('      <Text>\n        <style>Composer</style>\n        <text>' + esc(meta.composer) + '</text>\n        </Text>');
    lines.push('      </VBox>');
    var lastMusic = -1;
    items.forEach(function (it, k) { if (it.kind === 'music' && it.score) lastMusic = k; });
    items.forEach(function (it, k) {
      if (it.kind === 'heading') box.push({ style: 'heading', text: it.text });
      else if (it.kind === 'para') box.push({ style: 'para', text: it.text });
      else if (it.kind === 'music' && it.score) {
        box.push({ style: 'heading', text: 'Ejemplo ' + it.number + (it.title ? ': ' + it.title : '') });
        flushBox();
        writeExample(it, lines, { octaveDown: octaveDown }, warn, k === lastMusic && !items.slice(k + 1).some(function (x) { return x.kind === 'para' || x.kind === 'heading'; }));
      }
    });
    flushBox();
    // si el libro termina en texto, el último compás ya lleva salto de sección (correcto)
    var inst = meta.instrument === 'guitar'
      ? { name: 'Guitarra', short: 'Guit.', id: 'pluck.guitar.nylon-string', clef: 'G8vb', program: 24, min: 40, max: 83 }
      : meta.instrument === 'piano' ? { name: 'Piano', short: 'Pno.', id: 'keyboard.piano', clef: 'G', program: 0, min: 21, max: 108 }
      : { name: meta.instrumentName || 'Música', short: '', id: 'keyboard.piano', clef: 'G', program: 0, min: 21, max: 108 };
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
      '    <metaTag name="arranger"></metaTag>',
      '    <metaTag name="composer">' + esc(meta.composer || '') + '</metaTag>',
      '    <metaTag name="copyright"></metaTag>',
      '    <metaTag name="creationDate">' + new Date().toISOString().slice(0, 10) + '</metaTag>',
      '    <metaTag name="lyricist"></metaTag>',
      '    <metaTag name="movementNumber"></metaTag>',
      '    <metaTag name="movementTitle"></metaTag>',
      '    <metaTag name="platform">Convertidor de partituras braille</metaTag>',
      '    <metaTag name="source"></metaTag>',
      '    <metaTag name="translator"></metaTag>',
      '    <metaTag name="workNumber"></metaTag>',
      '    <metaTag name="workTitle">' + esc(meta.title || '') + '</metaTag>',
      '    <Part>',
      '      <Staff id="1">',
      '        <StaffType group="pitched">',
      '          <name>stdNormal</name>',
      '          </StaffType>',
      '        </Staff>',
      '      <trackName>' + esc(inst.name) + '</trackName>',
      '      <Instrument>',
      '        <longName>' + esc(inst.name) + '</longName>',
      '        <shortName>' + esc(inst.short) + '</shortName>',
      '        <trackName>' + esc(inst.name) + '</trackName>',
      '        <minPitchP>' + inst.min + '</minPitchP>',
      '        <maxPitchP>' + inst.max + '</maxPitchP>',
      '        <minPitchA>' + inst.min + '</minPitchA>',
      '        <maxPitchA>' + inst.max + '</maxPitchA>',
      '        <instrumentId>' + inst.id + '</instrumentId>',
      '        <clef>' + inst.clef + '</clef>',
      '        <Channel>',
      '          <program value="' + inst.program + '"/>',
      '          </Channel>',
      '        </Instrument>',
      '      </Part>',
      '    <Staff id="1">'
    ];
    var tail = ['      </Staff>', '    </Score>', '  </museScore>', ''];
    // sangría de los compases y marcos dentro de <Staff>
    var body = lines.map(function (l) { return l.split('\n').map(function (x) { return '  ' + x; }).join('\n'); });
    return { mscx: head.concat(body, tail).join('\n').replace(/\n  <\/museScore>/, '\n</museScore>'), warnings: warnings };
  }

  // .mscz: zip con META-INF/container.xml y la partitura
  function zipMscz(mscx, name, zipFn) {
    var base = (name || 'partitura') + '.mscx';
    return zipFn([
      { name: 'META-INF/container.xml', data: '<?xml version="1.0" encoding="UTF-8"?>\n<container>\n  <rootfiles>\n    <rootfile full-path="' + base + '"/>\n    </rootfiles>\n  </container>\n' },
      { name: base, data: mscx }
    ]);
  }

  return { fromBook: fromBook, zipMscz: zipMscz };
})();
