/* LilyPond ↔ MusicXML para el Convertidor de partituras braille. Sin dependencias.
   LY.fromScore(score)  : escribe código LilyPond (.ly) a partir de la partitura leída por M2B.readScore.
   LY.toMusicXML(texto) : lee un archivo .ly (el subconjunto que se usa en la práctica) y devuelve MusicXML. */
var LY = (function () {
  'use strict';

  // ---------------------------------------------------------------- comunes
  var NAMES_ES = ['do', 're', 'mi', 'fa', 'sol', 'la', 'si'];
  var ALT_ES = { '-2': 'bb', '-1': 'b', '0': '', '1': 's', '2': 'ss' };
  var KEY_ES = { '0': 'do', '1': 'sol', '2': 're', '3': 'la', '4': 'mi', '5': 'si', '6': 'fas', '7': 'dos', '-1': 'fa', '-2': 'sib', '-3': 'mib', '-4': 'lab', '-5': 'reb', '-6': 'solb', '-7': 'dob' };
  var KEY_ES_MIN = { '0': 'la', '1': 'mi', '2': 'si', '3': 'fas', '4': 'dos', '5': 'sols', '6': 'res', '7': 'las', '-1': 're', '-2': 'sol', '-3': 'do', '-4': 'fa', '-5': 'sib', '-6': 'mib', '-7': 'lab' };
  function keyLy(f, mode) { return mode === 'minor' ? '\\key ' + (KEY_ES_MIN[String(f)] || 'la') + ' \\minor' : '\\key ' + (KEY_ES[String(f)] || 'do') + ' \\major'; }
  var TYPE_DUR_LY = { whole: '1', half: '2', quarter: '4', eighth: '8', '16th': '16', '32nd': '32', breve: '\\breve' };
  var TYPES = ['maxima', 'long', 'breve', 'whole', 'half', 'quarter', 'eighth', '16th', '32nd', '64th', '128th'];
  var TYPE_Q = { maxima: 32, long: 16, breve: 8, whole: 4, half: 2, quarter: 1, eighth: 0.5, '16th': 0.25, '32nd': 0.125, '64th': 0.0625, '128th': 0.03125 };
  var TYPE_LY = { maxima: '\\maxima', long: '\\longa', breve: '\\breve', whole: '1', half: '2', quarter: '4', eighth: '8', '16th': '16', '32nd': '32', '64th': '64', '128th': '128' };
  var LY_DYN = ['ppppp', 'pppp', 'ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff', 'ffff', 'fffff', 'fp', 'sf', 'sff', 'sfz', 'sp', 'spp', 'rfz', 'fz', 'sfp', 'n'];
  var ART_LY = { staccato: '-.', staccatissimo: '-!', tenuto: '--', accent: '->', 'strong-accent': '-^', 'detached-legato': '-_', spiccato: '\\staccatissimo' };
  var ORN_LY = { 'trill-mark': '\\trill', turn: '\\turn', 'inverted-turn': '\\reverseturn', mordent: '\\mordent', 'inverted-mordent': '\\prall' };

  function gcd(a, b) { a = Math.abs(a); b = Math.abs(b); while (b) { var t = a % b; a = b; b = t; } return a || 1; }
  function xesc(t) { return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function lyStr(s) { return '"' + String(s).replace(/[\r\n]+/g, ' ').replace(/\\/g, '\\\\').replace(/"/g, '\\"').trim() + '"'; }
  function varName(base, used) {
    var s = String(base || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z ]+/g, ' ').trim().split(/\s+/).filter(Boolean)
      .map(function (w, i) { return i ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase(); }).join('') || 'musica';
    var out = s, k = 0;
    while (used[out]) out = s + 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.charAt(k++ % 26) + (k > 26 ? k : '');
    used[out] = 1; return out;
  }

  // ======================================================================
  //  ESCRITURA: partitura (modelo de M2B.readScore) → LilyPond
  // ======================================================================
  var EPS = 1e-6;
  function durFromQ(q) {
    for (var k = 0; k < TYPES.length; k++) {
      var b = TYPE_Q[TYPES[k]];
      for (var d = 0; d <= 2; d++) {
        var v = b * (d === 0 ? 1 : d === 1 ? 1.5 : 1.75);
        if (Math.abs(v - q) < EPS) return TYPE_LY[TYPES[k]] + (d ? (d === 1 ? '.' : '..') : '');
      }
    }
    var n = Math.round(q * 3360), dd = 4 * 3360, g = gcd(n, dd);
    n /= g; dd /= g;
    return dd === 1 ? '1*' + n : '1*' + n + '/' + dd;
  }
  function pName(p) { return NAMES_ES[p.step] + (ALT_ES[String(Math.round(p.alter || 0))] || ''); }
  function diat(p) { return p.oct * 7 + p.step; }
  function marks(o) { return o > 0 ? new Array(o + 1).join("'") : o < 0 ? new Array(-o + 1).join(',') : ''; }
  function absPitch(p) { return pName(p) + marks(p.oct - 3); }
  function relPitch(W, p) {
    var prevStep = ((W.prev % 7) + 7) % 7;
    var c0 = W.prev + ((p.step - prevStep + 7 + 3) % 7) - 3;
    var o = Math.round((diat(p) - c0) / 7);
    W.prev = diat(p);
    return pName(p) + marks(o);
  }
  // percusión: nombre de LilyPond del instrumento (por MIDI, por nombre o por lugar en el pentagrama)
  function pitchLy(W, p) {
    if (!W.drum) return relPitch(W, p);
    var d = DRUMS.of(p);
    // se guarda el lugar y la cabeza de la partitura original para la tabla de estilos de la batería
    if (W.styles && !W.styles[d.ly]) W.styles[d.ly] = { pos: (p.oct * 7 + p.step) - (4 * 7 + 6), head: p.head || d.head };
    return d.lyShort;
  }
  var LY_HEAD = { normal: 'default', cross: 'cross', xcircle: 'xcircle', diamond: 'harmonic', triangle: 'triangle', slash: 'slash' };
  function clefName(c) {
    if (!c) return 'treble';
    var sign = (c.sign || 'G').toUpperCase(), line = String(c.line || ''), oct = c.oct || 0;
    var base;
    if (sign === 'G') base = line === '1' ? 'french' : 'treble';
    else if (sign === 'F') base = line === '3' ? 'varbaritone' : line === '5' ? 'subbass' : 'bass';
    else if (sign === 'C') base = { '1': 'soprano', '2': 'mezzosoprano', '3': 'alto', '4': 'tenor', '5': 'baritone' }[line] || 'alto';
    else if (sign === 'PERCUSSION') return 'percussion';
    else if (sign === 'TAB') return 'tab';
    else base = 'treble';
    if (oct === -1) return '"' + base + '_8"';
    if (oct === 1) return '"' + base + '^8"';
    if (oct === -2) return '"' + base + '_15"';
    if (oct === 2) return '"' + base + '^15"';
    return base;
  }
  function clefFromCode(code) { // "G2", "F4"…
    var m = /^([A-Za-z]+)(\d*)$/.exec(code || '');
    return m ? { sign: m[1], line: m[2], oct: 0 } : null;
  }
  function measureQ(m) {
    var full = m.time ? m.time.beats * 4 / m.time.type : m.length;
    return full;
  }
  function dynLy(d) {
    if (d.wedge) return d.wedge === 'crescendo' ? '\\<' : d.wedge === 'diminuendo' ? '\\>' : d.wedge === 'stop' ? '\\!' : '';
    var t = String(d.text || '').trim();
    if (LY_DYN.indexOf(t) >= 0) return '\\' + t;
    return t ? '_\\markup { \\dynamic ' + lyStr(t) + ' }' : '';
  }
  function lyricToken(l) {
    var t = String(l.text || '');
    var simple = t.replace(/‿/g, '~');
    var tok = /^[^\s"{}\\#$0-9]+$/.test(simple) && simple !== '_' && !/^(--|__)/.test(simple) ? simple : lyStr(t.replace(/‿/g, ' '));
    if (l.syllabic === 'begin' || l.syllabic === 'middle') tok += ' --';
    if (l.extend) tok += ' __';
    return tok;
  }

  function fromScore(score, opts) {
    opts = opts || {};
    var warnings = [], warned = {};
    function warn(k, msg) { if (!warned[k]) { warned[k] = 1; warnings.push({ msg: msg }); } }
    var used = {};
    'global time key clef bar mark tempo score header book bookpart layout paper midi repeat alternative new context with set unset override revert relative fixed absolute transpose tuplet times grace acciaccatura appoggiatura partial voice voices lyrics lyricmode lyricsto addlyrics markup major minor default music skip break fermata trill staccato accent tenuto marcato portato arpeggio turn mordent prall p pp ppp f ff fff mp mf sf sfz fp n cresc dim once hide omit tag version include language'.split(' ').forEach(function (w) { used[w] = 1; });
    // claves de octava (guitarra, tenor): el modelo guarda la altura escrita; LilyPond, la real
    score = JSON.parse(JSON.stringify(score));
    score.parts.forEach(function (p) {
      for (var s = 1; s <= (p.staves || 1); s++) {
        var c0 = null; ((p.measures[0] || {}).clefChanges || []).forEach(function (c) { if (c.staff === s && c0 === null) c0 = c; });
        if (!c0 || !c0.oct) continue;
        p.measures.forEach(function (m) { m.events.forEach(function (e) { if (e.staff === s) e.pitches.forEach(function (q) { q.oct += c0.oct; }); }); });
      }
    });
    var parts = score.parts.filter(function (p) { return p.measures && p.measures.length; });
    if (!parts.length) throw new Error('La partitura no tiene compases.');
    var first = parts[0], m0 = first.measures[0];
    var key0 = typeof m0.key === 'number' ? m0.key : 0, time0 = m0.time;
    var pickup = m0.time && (m0.implicit || m0.length < measureQ(m0) - EPS) && m0.length > EPS ? m0.length : 0;

    // datos que van al primer pentagrama (compases del Score)
    function scoreMarks(m, mi, measures) {
      var pre = '', post = '';
      var prev = measures[mi - 1], next = measures[mi + 1];
      if (m.barLeft === 'repeat' && !(prev && prev.barRight === 'repeat')) pre += '\\bar ".|:" ';
      if (m.endings && m.endings.length) pre += "\\set Score.repeatCommands = #'((volta " + lyStr(m.endings.join(', ') + '.') + ')) ';
      if (m.endingStop) post += " \\set Score.repeatCommands = #'((volta #f))";
      if (m.barRight === 'repeat') post += (next && next.barLeft === 'repeat') ? ' \\bar ":..:"' : ' \\bar ":|."';
      else if (m.barRight === 'final') post += ' \\bar "|."';
      else if (m.barRight === 'double') post += ' \\bar "||"';
      return { pre: pre, post: post };
    }

    var out = '';
    var title = score.title || opts.title || '';
    var dt = new Date().toISOString().slice(0, 10);
    out += '% ' + (title || 'Partitura') + '\n% Generado por el Convertidor de partituras braille el ' + dt + '.\n% Para obtener el PDF:  lilypond ' + (opts.fileName || 'partitura') + '.ly\n\n';
    out += '\\version "2.20.0"\n\\language "espanol"\n\n\\header {\n';
    if (title) out += '  title = ' + lyStr(title) + '\n';
    if (score.subtitle) out += '  subtitle = ' + lyStr(score.subtitle) + '\n';
    if (score.composer) out += '  composer = ' + lyStr(score.composer) + '\n';
    if (score.lyricist) out += '  poet = ' + lyStr('Letra: ' + score.lyricist) + '\n';
    if (score.arranger) out += '  arranger = ' + lyStr(score.arranger) + '\n';
    if (score.rights) out += '  copyright = ' + lyStr(score.rights) + '\n';
    out += '  tagline = ##f\n}\n\n';
    out += 'global = {\n  ' + keyLy(key0, m0.mode) + '\n';
    if (time0) out += '  \\time ' + time0.beats + '/' + time0.type + '\n';
    if (pickup) out += '  \\partial ' + durFromQ(pickup) + '\n';
    out += '}\n\n';

    var staffBlocks = []; // por parte: { part, staves: [{ voices: [{ v, lyr }], clef }] }
    parts.forEach(function (part, pi) {
      var pBase = parts.length === 1 && !part.name ? 'musica' : (part.name || 'parte');
      var staves = [];
      for (var s = 1; s <= (part.staves || 1); s++) {
        // voces de este pentagrama, en orden de aparición
        var vids = [];
        part.measures.forEach(function (m) { m.events.forEach(function (e) { if (e.staff === s && vids.indexOf(e.voice) < 0) vids.push(e.voice); }); });
        if (!vids.length) vids.push('1');
        var sSuffix = (part.staves || 1) === 1 ? '' : (part.staves === 2 ? [' derecha', ' izquierda'][s - 1] : ' pentagrama ' + ['uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis'][s - 1]);
        var clef0 = null;
        (part.measures[0].clefChanges || []).forEach(function (c) { if (c.staff === s && clef0 === null) clef0 = c; });
        if (!clef0) clef0 = clefFromCode(part.clefs && part.clefs[String(s)]);
        var voicesOut = [], staffStyles = {};
        if (vids.length > 4) warn('voces', 'Algún pentagrama tiene más de cuatro voces; LilyPond las escribe todas, pero pueden superponerse.');
        vids.forEach(function (vid, vi) {
          var vName = varName(pBase + sSuffix + (vi ? ' voz ' + ['', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho'][vi] : ''), used);
          var firstP = null;
          part.measures.forEach(function (m) { m.events.forEach(function (e) { if (!firstP && e.staff === s && e.voice === vid && e.kind === 'note' && e.pitches.length) firstP = e.pitches[0]; }); });
          var W = { prev: firstP ? diat(firstP) : 3 * 7 + 3, dur: null, slur: false, top: pi === 0, drum: !!part.percussion, styles: staffStyles };
          var lines = W.drum ? [] : ['\\clef ' + clefName(clef0)];
          if (vids.length > 1) lines.push(['\\voiceOne', '\\voiceTwo', '\\voiceThree', '\\voiceFour'][vi] || '\\voiceTwo');
          var lyr = { count: 0, v: {} }, hasLyr = false;
          part.measures.forEach(function (m, mi) {
            var mq = measureQ(m);
            if (mi === 0 && pickup) mq = m.length;
            else if (m.implicit && m.length > EPS && m.length < mq) mq = m.length;
            var head = [];
            if (mi > 0) {
              if (m.keyChange !== null && m.keyChange !== undefined) head.push(keyLy(m.keyChange, m.mode));
              if (m.timeChange) head.push('\\time ' + m.timeChange.beats + '/' + m.timeChange.type);
              if (!W.drum) (m.clefChanges || []).forEach(function (c) { if (c.staff === s) head.push('\\clef ' + clefName(c)); });
            }
            var sm = (pi === 0 && s === 1 && vi === 0) ? scoreMarks(m, mi, part.measures) : { pre: '', post: '' };
            var body = voiceMeasure(W, m, s, vid, vi === 0, mq, warn, lyr, function () { hasLyr = true; });
            lines.push(sm.pre + head.concat(body ? [body] : []).join(' ') + sm.post + ' | % ' + m.number);
          });
          if (W.slur) warn('ligadura', 'Una ligadura de expresión no se cerró; LilyPond avisará al compilar.');
          voicesOut.push({ name: vName, start: firstP ? absPitch(firstP) : "fa", lines: lines, lyrics: hasLyr ? lyr : null, drum: W.drum });
        });
        staves.push({ voices: voicesOut, label: sSuffix, styles: staffStyles });
      }
      staffBlocks.push({ part: part, staves: staves });
    });

    // variables de música y letra
    staffBlocks.forEach(function (b) {
      b.staves.forEach(function (st) {
        st.voices.forEach(function (v) {
          out += v.name + (v.drum ? ' = \\drummode {\n' : ' = \\relative ' + v.start + ' {\n') + v.lines.map(function (l) { return '  ' + l; }).join('\n') + '\n}\n\n';
          v.lyrNames = [];
          if (v.lyrics) Object.keys(v.lyrics.v).sort(function (a, b) { return (parseInt(a, 10) || 0) - (parseInt(b, 10) || 0); }).forEach(function (n, k) {
            var ln = varName(v.name + ' letra' + (k ? ' ' + ['', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez'][k] : ''), used);
            v.lyrNames.push(ln);
            var src = v.lyrics.v[n], words = [], rows = [], row = '';
            for (var q = 0; q < v.lyrics.count; q++) words.push(src[q] || '_');
            while (words.length && words[words.length - 1] === '_') words.pop();
            words.forEach(function (w) { if ((row + ' ' + w).length > 72 && row) { rows.push(row); row = w; } else row = row ? row + ' ' + w : w; });
            if (row) rows.push(row);
            out += ln + ' = \\lyricmode {\n  \\set ignoreMelismata = ##t\n' + rows.map(function (r) { return '  ' + r; }).join('\n') + '\n}\n\n';
          });
        });
      });
    });

    // \score
    out += '\\score {\n  <<\n';
    var vocal = function (b) { return b.staves.length === 1 && b.staves[0].voices.some(function (v) { return v.lyrics; }); };
    var i = 0;
    function staffLy(b, st, ind, withName) {
      var nm = b.part.name;
      var w = withName && nm ? ' \\with { instrumentName = ' + lyStr(nm) + (b.part.abbr ? ' shortInstrumentName = ' + lyStr(b.part.abbr) : '') + ' }' : '';
      var isDrum = st.voices[0] && st.voices[0].drum;
      if (isDrum) {
        var tbl = Object.keys(st.styles || {}).map(function (k) { var y = st.styles[k]; return '(' + k + ' ' + (LY_HEAD[y.head] || 'default') + ' #f ' + y.pos + ')'; });
        if (tbl.length) w = w ? w.replace(/ \}$/, ' drumStyleTable = #(alist->hash-table \'(' + tbl.join(' ') + ')) }') : ' \\with { drumStyleTable = #(alist->hash-table \'(' + tbl.join(' ') + ')) }';
      }
      var s = ind + (isDrum ? '\\new DrumStaff' : '\\new Staff') + w + ' <<\n' + ind + '  \\global\n';
      if (st.voices[0] && st.voices[0].drum) st.voices.forEach(function (v) { s += ind + '  \\new DrumVoice = ' + lyStr(v.name) + ' { \\' + v.name + ' }\n'; });
      else
      st.voices.forEach(function (v) { s += ind + '  \\new Voice = ' + lyStr(v.name) + ' { \\' + v.name + ' }\n'; });
      s += ind + '>>\n';
      st.voices.forEach(function (v) { v.lyrNames.forEach(function (ln) { s += ind + '\\new Lyrics \\lyricsto ' + lyStr(v.name) + ' { \\' + ln + ' }\n'; }); });
      return s;
    }
    while (i < staffBlocks.length) {
      var b = staffBlocks[i];
      if (b.staves.length > 1) {
        var grp = /piano|teclado|organ|órgano|organo|clave|harp|arpa|celesta|marimba|vibr/i.test(b.part.name || '') || !b.part.name ? 'PianoStaff' : 'GrandStaff';
        out += '    \\new ' + grp + (b.part.name ? ' \\with { instrumentName = ' + lyStr(b.part.name) + ' }' : '') + ' <<\n';
        b.staves.forEach(function (st) { out += staffLy(b, st, '      ', false); });
        out += '    >>\n'; i++;
      } else if (vocal(b) && i + 1 < staffBlocks.length && vocal(staffBlocks[i + 1])) {
        out += '    \\new ChoirStaff <<\n';
        while (i < staffBlocks.length && vocal(staffBlocks[i])) { out += staffLy(staffBlocks[i], staffBlocks[i].staves[0], '      ', true); i++; }
        out += '    >>\n';
      } else { out += staffLy(b, b.staves[0], '    ', parts.length > 1); i++; }
    }
    out += '  >>\n  \\layout { }\n  \\midi { }\n}\n';
    return { text: out, warnings: warnings };
  }

  // Un compás de una voz
  function voiceMeasure(W, m, staffNo, vid, isFirstVoice, mq, warn, lyr, gotLyric) {
    W.dur = null;
    var evs = m.events.filter(function (e) { return e.staff === staffNo && e.voice === vid; });
    var div = m.divisions || 1;
    if (!evs.length) {
      var d0 = durFromQ(mq); W.dur = null;
      return isFirstVoice ? 'R' + d0 : 's' + d0;
    }
    var items = [], p = 0, graces = [], tup = null;
    // indicaciones de texto: a la primera nota de la primera voz que esté en su posición o después
    var words = {}, tempos = {};
    if (isFirstVoice && staffNo === 1 && W.top) (m.tempos || []).forEach(function (d) {
      var t = evs.filter(function (e) { return !e.grace && e.onset >= d.at - EPS; })[0] || evs[evs.length - 1];
      var u = TYPE_DUR_LY[d.unit] ? TYPE_DUR_LY[d.unit] + (d.dot ? '.' : '') : '4';
      tempos[evs.indexOf(t)] = '\\tempo ' + (d.text ? lyStr(d.text) + ' ' : '') + u + ' = ' + (parseInt(d.bpm, 10) || 60) + ' ';
    });
    if (isFirstVoice) (m.dirs || []).forEach(function (d) {
      if (d.staff !== staffNo || (d.tempo && W.top)) return;
      var t = evs.filter(function (e) { return !e.grace && e.onset >= d.at - EPS; })[0] || evs[evs.length - 1];
      (words[evs.indexOf(t)] = words[evs.indexOf(t)] || []).push(d.text);
    });
    function closeTup() { if (tup) { items[items.length - 1] += ' }'; tup = null; } }
    evs.forEach(function (ev, k) {
      if (ev.grace) { graces.push(ev); return; }
      var on = ev.onset / div;
      if (on < p - EPS) { warn('superpuestas', 'Algunas notas se superponían dentro de una misma voz y se omitieron (compás ' + m.number + ').'); return; }
      if (on > p + EPS) { closeTup(); var sd = durFromQ(on - p); items.push('s' + sd); W.dur = sd; p = on; }
      // tresillos y otros grupos
      var tm = ev.tmod;
      if (tup && (!tm || tm.actual !== tup.a || tm.normal !== tup.n || (ev.tupletStart && tup.started))) closeTup();
      var pre = '';
      if (tm && !tup) { pre = '\\tuplet ' + tm.actual + '/' + tm.normal + ' { '; tup = { a: tm.actual, n: tm.normal, started: true }; }
      var g = '';
      if (graces.length) {
        var gs = graces.map(function (x) { return evStr(W, x); });
        g = graces.length === 1 ? (graces[0].grace === 'short' ? '\\acciaccatura ' : '\\grace ') + gs[0] + ' ' : '\\grace { ' + gs.join(' ') + ' } ';
        graces = [];
      }
      var s;
      if (ev.measureRest) { s = 'R' + durFromQ(mq); W.dur = null; if (ev.fermata) s += '\\fermata'; }
      else s = evStr(W, ev);
      if (words[k]) words[k].forEach(function (t) { s += '^\\markup { \\italic ' + lyStr(t) + ' }'; });
      items.push((tempos[k] || '') + pre + g + s);
      if (ev.tupletStop && tup) closeTup();
      p += ev.measureRest ? mq : ev.q;
      // letra: una sílaba por nota (o «_» si la nota no lleva)
      if (ev.kind === 'note' && !ev.hidden) {
        var idx = lyr.count++, vs = ev.verses || (ev.lyric ? { '1': ev.lyric } : null);
        if (vs) Object.keys(vs).forEach(function (n) { (lyr.v[n] = lyr.v[n] || [])[idx] = lyricToken(vs[n]); gotLyric(); });
      }
    });
    closeTup();
    if (graces.length) items.push('\\grace { ' + graces.map(function (x) { return evStr(W, x); }).join(' ') + ' }');
    if (p < mq - EPS) { var rd = durFromQ(mq - p); items.push('s' + rd); W.dur = rd; }
    return items.join(' ');
  }

  function evStr(W, ev) {
    var s;
    var allTied = ev.kind === 'note' && ev.pitches.length && ev.pitches.every(function (p) { return p.tieStart; });
    if (ev.kind === 'rest') s = ev.hidden ? 's' : 'r';
    else if (ev.pitches.length === 1) s = pitchLy(W, ev.pitches[0]);
    else {
      var first = diat(ev.pitches[0]);
      s = '<' + ev.pitches.map(function (p) { return pitchLy(W, p) + (!allTied && p.tieStart ? '~' : '') + (p.finger && /^\d$/.test(p.finger) ? '-' + p.finger : ''); }).join(' ') + '>';
      W.prev = first;
    }
    var d = ev.type && TYPE_LY[ev.type] ? TYPE_LY[ev.type] + (ev.dots ? new Array(ev.dots + 1).join('.') : '') : durFromQ(ev.q || 1);
    if (d !== W.dur || ev.grace) { s += d; if (!ev.grace) W.dur = d; else W.dur = d; }
    if (ev.kind === 'note' && ev.pitches.length === 1 && ev.pitches[0].finger && /^\d$/.test(ev.pitches[0].finger)) s += '-' + ev.pitches[0].finger;
    if (allTied) s += '~';
    (ev.artic || []).forEach(function (a) { if (ART_LY[a]) s += ART_LY[a]; });
    if (ev.orn && ORN_LY[ev.orn]) s += ORN_LY[ev.orn];
    if (ev.fermata) s += '\\fermata';
    if (ev.arpeggio) s += '\\arpeggio';
    (ev.dyn || []).forEach(function (d) { s += dynLy(d); });
    if (ev.kind === 'note' && !ev.grace) {
      if (ev.slurStop && W.slur) { s += ')'; W.slur = false; }
      if (ev.slurStart && !W.slur) { s += '('; W.slur = true; }
    }
    return s;
  }

  // ======================================================================
  //  LECTURA: LilyPond → MusicXML
  // ======================================================================
  var TPQ = 3360, TPW = TPQ * 4;

  // ---------- nombres de notas por idioma
  function pitchTable(lang) {
    var t = {}, i, steps;
    function add(name, step, alter) { if (!(name in t)) t[name] = { step: step, alter: alter }; }
    lang = (lang || 'nederlands').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (/^(espanol|portugues|catalan|italiano|francais|vlaams|svenska|suomi)$/.test(lang) && /^(espanol|portugues|catalan|italiano|francais)$/.test(lang)) {
      steps = ['do', 're', 'mi', 'fa', 'sol', 'la', 'si'];
      var sharp = lang === 'espanol' || lang === 'portugues' ? ['s', 'ss', 'x'] : ['d', 'dd', 'x'];
      if (lang === 'francais') sharp = ['d', 'dd', 'x'];
      for (i = 0; i < 7; i++) {
        add(steps[i], i, 0);
        add(steps[i] + sharp[0], i, 1); add(steps[i] + sharp[1], i, 2); add(steps[i] + sharp[2], i, 2);
        add(steps[i] + 'b', i, -1); add(steps[i] + 'bb', i, -2);
        if (lang === 'espanol') { add(steps[i] + 'x', i, 2); }
        if (lang === 'catalan') { add(steps[i] + 's', i, 1); add(steps[i] + 'ss', i, 2); }
      }
      return t;
    }
    if (lang === 'english') {
      steps = ['c', 'd', 'e', 'f', 'g', 'a', 'b'];
      for (i = 0; i < 7; i++) {
        add(steps[i], i, 0);
        ['s', 'sharp', '-sharp'].forEach(function (x) { add(steps[i] + x, i, 1); });
        ['ss', 'x', 'sharpsharp', '-sharpsharp'].forEach(function (x) { add(steps[i] + x, i, 2); });
        ['f', 'flat', '-flat'].forEach(function (x) { add(steps[i] + x, i, -1); });
        ['ff', 'flatflat', '-flatflat'].forEach(function (x) { add(steps[i] + x, i, -2); });
      }
    }
    // nederlands (por defecto); también se acepta junto al inglés
    steps = ['c', 'd', 'e', 'f', 'g', 'a', 'b'];
    if (lang === 'deutsch') steps = ['c', 'd', 'e', 'f', 'g', 'a', 'h'];
    for (i = 0; i < 7; i++) {
      var n = steps[i];
      add(n, i, 0); add(n + 'is', i, 1); add(n + 'isis', i, 2);
      if (n === 'e' || n === 'a') { add(n + 's', i, -1); add(n + 'ses', i, -2); add(n + 'es', i, -1); add(n + 'eses', i, -2); }
      else { add(n + 'es', i, -1); add(n + 'eses', i, -2); }
    }
    if (lang === 'deutsch') { add('b', 6, -1); add('heses', 6, -2); add('bes', 6, -2); }
    return t;
  }

  // ---------- tokens
  function tokenize(src) {
    var toks = [], i = 0, n = src.length, line = 1;
    function push(t, v, a, b) { toks.push({ t: t, v: v, a: a, b: b, line: line }); }
    while (i < n) {
      var c = src.charAt(i);
      if (c === '\n') { line++; i++; continue; }
      if (/\s/.test(c)) { i++; continue; }
      if (c === '%') {
        if (src.charAt(i + 1) === '{') { var e = src.indexOf('%}', i + 2); var seg = src.slice(i, e < 0 ? n : e + 2); line += (seg.match(/\n/g) || []).length; i = e < 0 ? n : e + 2; }
        else { var nl = src.indexOf('\n', i); i = nl < 0 ? n : nl; }
        continue;
      }
      var a = i;
      if (c === '"') {
        var s = '', j = i + 1;
        while (j < n && src.charAt(j) !== '"') { if (src.charAt(j) === '\\' && j + 1 < n) { j++; s += src.charAt(j) === 'n' ? '\n' : src.charAt(j); } else s += src.charAt(j); if (src.charAt(j) === '\n') line++; j++; }
        i = j + 1; push('str', s, a, i); continue;
      }
      if (c === '#' || c === '$') {
        // expresión de Scheme: se salta entera
        var j2 = i + 1;
        if (src.charAt(j2) === '#') j2++;
        if (src.charAt(j2) === "'" || src.charAt(j2) === '`') j2++;
        if (src.charAt(j2) === '(') {
          var depth = 0;
          for (; j2 < n; j2++) {
            var ch = src.charAt(j2);
            if (ch === '"') { j2++; while (j2 < n && src.charAt(j2) !== '"') { if (src.charAt(j2) === '\\') j2++; j2++; } continue; }
            if (ch === ';') { while (j2 < n && src.charAt(j2) !== '\n') j2++; continue; }
            if (ch === '\n') line++;
            if (ch === '(') depth++;
            else if (ch === ')') { depth--; if (!depth) { j2++; break; } }
          }
        } else if (src.charAt(j2) === '"') { j2++; while (j2 < n && src.charAt(j2) !== '"') { if (src.charAt(j2) === '\\') j2++; j2++; } j2++; }
        else while (j2 < n && !/[\s{}()<>]/.test(src.charAt(j2))) j2++;
        i = j2; push('scheme', src.slice(a, i), a, i); continue;
      }
      if (c === '\\') {
        var nx = src.charAt(i + 1);
        if (nx === '\\') { i += 2; push('cmd', '\\\\', a, i); continue; }
        if ('()<>!'.indexOf(nx) >= 0) { i += 2; push('cmd', '\\' + nx, a, i); continue; }
        var mm = /^\\[A-Za-z][A-Za-z\-]*[A-Za-z]|^\\[A-Za-z]/.exec(src.slice(i, i + 60));
        if (mm) { i += mm[0].length; push('cmd', mm[0], a, i); continue; }
        i++; push('sym', '\\', a, i); continue;
      }
      if (c === '<' && src.charAt(i + 1) === '<') { i += 2; push('ls', '<<', a, i); continue; }
      if (c === '>' && src.charAt(i + 1) === '>') { i += 2; push('rs', '>>', a, i); continue; }
      if (/[A-Za-zÀ-ÿ]/.test(c)) {
        var j3 = i + 1;
        while (j3 < n && /[A-Za-zÀ-ÿ]/.test(src.charAt(j3))) j3++;
        // nombres con guion del inglés («c-sharp»)
        var mw = /^-(sharp|flat|sharpsharp|flatflat)\b/.exec(src.slice(j3, j3 + 12));
        if (mw) j3 += mw[0].length;
        i = j3; push('word', src.slice(a, i), a, i); continue;
      }
      if (/[0-9]/.test(c)) { var j4 = i + 1; while (j4 < n && /[0-9]/.test(src.charAt(j4))) j4++; i = j4; push('num', parseInt(src.slice(a, i), 10), a, i); continue; }
      i++; push('sym', c, a, i);
    }
    return toks;
  }

  // ---------- parser
  function Parser(src, warn) {
    this.src = src; this.toks = tokenize(src); this.i = 0; this.warn = warn;
    this.lang = 'nederlands'; this.ptab = pitchTable('nederlands');
    this.vars = {}; this.header = {}; this.scores = []; this.topMusic = [];
    this.lastDur = { den: 4, dots: 0, mul: [1, 1], ticks: TPQ };
  }
  var P = Parser.prototype;
  P.peek = function (k) { return this.toks[this.i + (k || 0)]; };
  P.next = function () { return this.toks[this.i++]; };
  P.is = function (t, v, k) { var x = this.peek(k); return !!x && x.t === t && (v === undefined || x.v === v); };
  P.eat = function (t, v) { if (this.is(t, v)) return this.next(); return null; };
  P.lineOf = function (tok) { return tok ? tok.line : '?'; };
  P.skipBlock = function () { // salta { … } o << … >> equilibrado
    var o = this.peek(); if (!o) return;
    var open = o.t === 'ls' ? 'ls' : 'sym', close = o.t === 'ls' ? 'rs' : 'sym';
    if (o.t === 'sym' && o.v === '{') { var d = 0; while (this.peek()) { var t = this.next(); if (t.t === 'sym' && t.v === '{') d++; else if (t.t === 'sym' && t.v === '}') { d--; if (!d) return; } } return; }
    if (o.t === 'ls') { var d2 = 0; while (this.peek()) { var t2 = this.next(); if (t2.t === 'ls') d2++; else if (t2.t === 'rs') { d2--; if (!d2) return; } } return; }
    this.next();
  };
  P.rawBlock = function () { // devuelve el texto bruto de un bloque { … }
    var o = this.peek();
    if (!o || !(o.t === 'sym' && o.v === '{')) return null;
    var startTok = this.i; this.skipBlock();
    var a = this.toks[startTok].b, last = this.toks[this.i - 1];
    return this.src.slice(a, last.a);
  };

  P.parseFile = function () {
    while (this.peek()) {
      var t = this.peek();
      if (t.t === 'cmd') {
        var v = t.v;
        if (v === '\\version' || v === '\\include' || v === '\\language') {
          this.next(); var s = this.eat('str');
          if (v === '\\language' && s) this.setLang(s.v);
          if (v === '\\include' && s && !/^(articulate|predefined-[a-z-]+|gregorian|event-listener|lilypond-book-preamble|english|deutsch|italiano|espanol|español|nederlands|catalan|portugues|francais)\.ly$/i.test(s.v)) this.warn('include', 'El archivo incluye «' + s.v + '», que no se puede abrir aquí; lo que defina no se tendrá en cuenta.');
          if (v === '\\include' && s && /\.ly$/i.test(s.v)) { var lg = s.v.replace(/\.ly$/i, ''); if (/^(english|deutsch|italiano|espanol|español|nederlands|catalan|portugues|francais)$/i.test(lg)) this.setLang(lg); }
          continue;
        }
        if (v === '\\header') { this.next(); this.parseHeader(); continue; }
        if (v === '\\paper' || v === '\\layout' || v === '\\midi') { this.next(); this.skipBlock(); continue; }
        if (v === '\\score') { this.next(); this.parseScore(); continue; }
        if (v === '\\book' || v === '\\bookpart') { this.next(); if (this.is('sym', '{')) { this.next(); continue; } continue; }
        if (/^\\(pointAndClickOff|pointAndClickOn|sourcefilename|sourcefileline)$/.test(v)) { this.next(); this.eat('str'); continue; }
      }
      if (t.t === 'sym' && t.v === '}') { this.next(); continue; } // cierre de \book
      if (t.t === 'word' && this.is('sym', '=', 1)) { this.parseAssignment(); continue; }
      if (t.t === 'str' && this.is('sym', '=', 1)) { this.parseAssignment(); continue; }
      var mus = this.parseMusic();
      if (mus) this.topMusic.push(mus);
      else { this.warnTok(t); this.next(); }
    }
  };
  P.warnTok = function (t) { this.warn('tok:' + t.v, 'No se entendió «' + String(t.v).slice(0, 30) + '» (línea ' + t.line + '); se pasó por alto.'); };
  P.setLang = function (l) { this.lang = l; this.ptab = pitchTable(l); };
  P.parseHeader = function () {
    if (!this.eat('sym', '{')) return;
    while (this.peek() && !this.is('sym', '}')) {
      var k = this.next();
      if (k.t === 'word' && this.eat('sym', '=')) {
        var val = this.parseMarkupText();
        this.header[k.v] = val;
      }
    }
    this.eat('sym', '}');
  };
  P.parseMarkupText = function () { // valor de texto: "…", \markup …, número o scheme
    var t = this.peek();
    if (!t) return '';
    if (t.t === 'str') { this.next(); return t.v; }
    if (t.t === 'scheme') { this.next(); var m = /"([^"]*)"/.exec(t.v); return m ? m[1] : ''; }
    if (t.t === 'num') { this.next(); return String(t.v); }
    if (t.t === 'cmd' && (t.v === '\\markup' || t.v === '\\markuplist')) { this.next(); return this.markupArg(); }
    if (t.t === 'word') { this.next(); return t.v; }
    this.next(); return '';
  };
  P.markupArg = function () { // texto plano de un argumento de \markup
    var t = this.peek(); if (!t) return '';
    if (t.t === 'sym' && t.v === '{') {
      var raw = this.rawBlock() || '';
      return raw.replace(/\\[A-Za-z-]+/g, ' ').replace(/#'?\S+/g, ' ').replace(/"([^"]*)"/g, '$1').replace(/[{}]/g, ' ').replace(/\s+/g, ' ').trim();
    }
    if (t.t === 'str') { this.next(); return t.v; }
    if (t.t === 'cmd') {
      this.next();
      if (/^\\(fontsize|abs-fontsize|hspace|vspace|translate|raise|lower|magnify|override|with-color|pad-around|rotate|scale)$/.test(t.v)) { this.next(); }
      return this.markupArg();
    }
    if (t.t === 'scheme') { this.next(); return this.markupArg(); }
    this.next(); return String(t.v);
  };
  P.parseAssignment = function () {
    var name = this.next().v; this.next(); // =
    var t = this.peek();
    if (!t) return;
    if (t.t === 'cmd' && (t.v === '\\lyricmode' || t.v === '\\lyrics')) { this.next(); this.vars[name] = { type: 'lyrics', raw: this.expandLyr(this.rawBlock() || '') }; return; }
    if (t.t === 'cmd' && (t.v === '\\markup' || t.v === '\\markuplist')) { this.next(); this.vars[name] = { type: 'text', text: this.markupArg() }; return; }
    if (t.t === 'cmd' && (t.v === '\\drummode' || t.v === '\\drums')) { this.next(); var dm0 = this.drumMode; this.drumMode = true; var dmus = this.parseMusic(); this.drumMode = dm0; this.vars[name] = dmus ? { type: 'music', music: { type: 'drums', music: dmus } } : { type: 'skip' }; return; }
    if (t.t === 'cmd' && /^\\(chordmode|chords|figuremode|figures)$/.test(t.v)) { this.next(); this.skipBlock(); this.vars[name] = { type: 'skip' }; this.warn('modo:' + t.v, 'Se omitió una sección en ' + t.v + ' (cifrados, acordes o percusión): este convertidor no la lee.'); return; }
    if (t.t === 'str') { this.next(); this.vars[name] = { type: 'text', text: t.v }; return; }
    if (t.t === 'num' || t.t === 'scheme') { this.next(); this.vars[name] = { type: 'skip' }; return; }
    if (t.t === 'cmd' && (t.v === '\\layout' || t.v === '\\paper' || t.v === '\\midi' || t.v === '\\header')) { this.next(); this.skipBlock(); this.vars[name] = { type: 'skip' }; return; }
    var mus = this.parseMusic();
    this.vars[name] = mus ? { type: 'music', music: mus } : { type: 'skip' };
  };
  P.parseScore = function () {
    if (!this.eat('sym', '{')) return;
    var music = null;
    while (this.peek() && !this.is('sym', '}')) {
      var t = this.peek();
      if (t.t === 'cmd' && (t.v === '\\layout' || t.v === '\\midi')) { this.next(); this.skipBlock(); continue; }
      if (t.t === 'cmd' && t.v === '\\header') { this.next(); this.parseHeader(); continue; }
      var m = this.parseMusic();
      if (m) { if (!music) music = m; else music = { type: 'sim', items: [music, m] }; }
      else { this.warnTok(t); this.next(); }
    }
    this.eat('sym', '}');
    if (music) this.scores.push(music);
  };

  // ---------- música
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  P.parseMusic = function () {
    var i0 = this.i;
    var m = this.parseMusicPrimary();
    if (this.i === i0) { if (m && this.peek()) this.next(); if (this.i === i0) return null; }
    if (!m) return null;
    // \addlyrics tras la música
    while (this.is('cmd', '\\addlyrics')) {
      this.next();
      var raw = this.lyricsArg();
      if (m.type !== 'addlyrics') m = { type: 'addlyrics', music: m, lyrics: [] };
      if (raw !== null) m.lyrics.push(raw);
    }
    return m;
  };
  P.lyricsArg = function () { // { … } o una variable de letra
    if (this.is('cmd', '\\lyricmode')) this.next();
    if (this.is('sym', '{')) return this.expandLyr(this.rawBlock());
    var t = this.peek();
    if (t && t.t === 'cmd') {
      var vn = t.v.slice(1);
      if (this.vars[vn] && this.vars[vn].type === 'lyrics') { this.next(); return this.vars[vn].raw; }
    }
    return null;
  };
  P.expandLyr = function (raw, depth) { // sustituye las variables de letra dentro de la letra
    var self = this; depth = depth || 0;
    if (raw === null || depth > 8) return raw;
    return raw.replace(/\\([A-Za-z]+)/g, function (m, n) {
      var v = self.vars[n];
      return v && v.type === 'lyrics' ? ' ' + self.expandLyr(v.raw, depth + 1) + ' ' : m;
    });
  };
  P.parseSeq = function () {
    this.next(); // {
    var items = [];
    while (this.peek() && !this.is('sym', '}')) {
      var m = this.parseMusic();
      if (m) items.push(m);
      else { var t = this.next(); if (t) this.warnTok(t); }
    }
    this.eat('sym', '}');
    return { type: 'seq', items: items };
  };
  P.parseSim = function () {
    this.next(); // <<
    var groups = [[]], split = false;
    while (this.peek() && !this.is('rs')) {
      if (this.is('cmd', '\\\\')) { this.next(); split = true; groups.push([]); continue; }
      var m = this.parseMusic();
      if (m) groups[groups.length - 1].push(m);
      else { var t = this.next(); if (t) this.warnTok(t); }
    }
    this.eat('rs');
    if (split) return { type: 'sim', split: true, items: groups.map(function (g) { return g.length === 1 ? g[0] : { type: 'seq', items: g }; }) };
    return { type: 'sim', items: groups[0] };
  };
  P.parseWith = function () { // \with { instrumentName = "…" … }
    var w = {};
    if (!this.eat('sym', '{')) return w;
    while (this.peek() && !this.is('sym', '}')) {
      var t = this.next();
      if (t.t === 'word' && this.is('sym', '=')) { this.next(); if (this.is('scheme')) w[t.v + '#'] = this.peek().v; w[t.v] = this.parseMarkupText(); }
      else if (t.t === 'cmd' && /^\\(override|set|consists|remove|accepts|denies|alias|defaultchild|description|name|type|revert)$/.test(t.v)) { /* se ignoran */ }
    }
    this.eat('sym', '}');
    return w;
  };
  P.parseDuration = function (allowDefault) { // devuelve {den, dots, mul:[n,d], ticks} o null
    var t = this.peek(), den = null;
    if (t && t.t === 'num' && [1, 2, 4, 8, 16, 32, 64, 128, 256].indexOf(t.v) >= 0) { this.next(); den = t.v; }
    else if (t && t.t === 'cmd' && (t.v === '\\breve' || t.v === '\\longa' || t.v === '\\maxima')) { this.next(); den = t.v === '\\breve' ? 0.5 : t.v === '\\longa' ? 0.25 : 0.125; }
    if (den === null) return allowDefault ? clone(this.lastDur) : null;
    var dots = 0; while (this.is('sym', '.')) { this.next(); dots++; }
    var mul = [1, 1];
    while (this.is('sym', '*')) {
      this.next(); var a = this.eat('num'), b = 1;
      if (this.is('sym', '/')) { this.next(); var bb = this.eat('num'); b = bb ? bb.v : 1; }
      if (a) { mul[0] *= a.v; mul[1] *= b; }
    }
    var base = TPW / den, ticks = base * (2 - 1 / Math.pow(2, dots)) * mul[0] / mul[1];
    var d = { den: den, dots: dots, mul: mul, ticks: Math.round(ticks) };
    this.lastDur = d;
    return d;
  };
  P.pitchWord = function (w) {
    if (this.drumMode) { var d = DRUMS.byLy(w); return d ? { step: 0, alter: 0, drum: d } : null; }
    return this.ptab[w] || null;
  };
  P.parsePitchMarks = function () {
    var o = 0;
    while (this.peek() && this.peek().t === 'sym' && (this.peek().v === "'" || this.peek().v === ',')) { o += this.next().v === "'" ? 1 : -1; }
    return o;
  };
  P.parseRawPitch = function (w) { // tras el nombre: octava, !, ?, =octava
    var pt = this.pitchWord(w);
    if (pt.drum) { var dp = DRUMS.lineToDisplay(pt.drum.line); return { step: dp.step, alter: 0, marks: 0, drum: pt.drum, dispOct: dp.oct }; }
    var r = { step: pt.step, alter: pt.alter, marks: this.parsePitchMarks() };
    while (this.is('sym', '!') || this.is('sym', '?')) { this.next(); r.forceAcc = true; }
    if (this.is('sym', '=')) { this.next(); this.parsePitchMarks(); }
    return r;
  };
  // postfijos de una nota: ~ ( ) [ ] articulaciones, digitaciones, matices, textos
  P.parsePost = function (ev) {
    for (;;) {
      var t = this.peek(); if (!t) return;
      if (t.t === 'sym' && t.v === '~') { this.next(); ev.tie = true; continue; }
      if (t.t === 'sym' && t.v === '(') { this.next(); ev.slurStart = (ev.slurStart || 0) + 1; continue; }
      if (t.t === 'sym' && t.v === ')') { this.next(); ev.slurStop = (ev.slurStop || 0) + 1; continue; }
      if (t.t === 'sym' && t.v === '[') { this.next(); ev.beamStart = true; continue; }
      if (t.t === 'sym' && t.v === ']') { this.next(); ev.beamStop = true; continue; }
      if (t.t === 'cmd' && (t.v === '\\(' || t.v === '\\)')) { this.next(); continue; }
      if (t.t === 'cmd' && (t.v === '\\<' || t.v === '\\>' || t.v === '\\!')) { this.next(); (ev.wedge = ev.wedge || []).push(t.v === '\\<' ? 'crescendo' : t.v === '\\>' ? 'diminuendo' : 'stop'); continue; }
      if (t.t === 'cmd' && this.postCmd(ev, t.v)) { this.next(); continue; }
      if (t.t === 'sym' && (t.v === '-' || t.v === '^' || t.v === '_')) {
        var n = this.peek(1); if (!n) return;
        if (n.t === 'sym' && '.->!^_+'.indexOf(n.v) >= 0) { this.next(); this.next(); var am = { '.': 'staccato', '>': 'accent', '-': 'tenuto', '!': 'staccatissimo', '^': 'strong-accent', '_': 'detached-legato' }[n.v]; if (am) (ev.artic = ev.artic || []).push(am); continue; }
        if (n.t === 'sym' && n.v === '-' ) { this.next(); continue; }
        if (n.t === 'num') { this.next(); this.next(); (ev.finger = ev.finger || []).push(String(n.v)); continue; }
        if (n.t === 'str') { this.next(); this.next(); (ev.words = ev.words || []).push(n.v); continue; }
        if (n.t === 'cmd' && (n.v === '\\markup')) { this.next(); this.next(); var tx = this.markupArg(); if (tx) (ev.words = ev.words || []).push(tx); continue; }
        if (n.t === 'cmd') {
          this.next();
          if (n.v === '\\<' || n.v === '\\>' || n.v === '\\!') { this.next(); (ev.wedge = ev.wedge || []).push(n.v === '\\<' ? 'crescendo' : n.v === '\\>' ? 'diminuendo' : 'stop'); continue; }
          if (this.postCmd(ev, n.v)) { this.next(); continue; }
          if (n.v === '\\tweak') { this.next(); this.skipProp(); this.skipValue(); continue; }
          this.next(); continue;
        }
        return;
      }
      if (t.t === 'cmd' && t.v === '\\tweak') { this.next(); this.skipProp(); this.skipValue(); continue; }
      if (t.t === 'sym' && t.v === ':') { this.next(); this.eat('num'); continue; } // trémolo de una nota
      return;
    }
  };
  var ART_CMD = { '\\staccato': 'staccato', '\\accent': 'accent', '\\tenuto': 'tenuto', '\\marcato': 'strong-accent', '\\staccatissimo': 'staccatissimo', '\\portato': 'detached-legato' };
  var ORN_CMD = { '\\trill': 'trill-mark', '\\turn': 'turn', '\\reverseturn': 'inverted-turn', '\\mordent': 'mordent', '\\prall': 'inverted-mordent', '\\prallprall': 'inverted-mordent' };
  P.postCmd = function (ev, v) {
    var name = v.slice(1);
    if (ART_CMD[v]) { (ev.artic = ev.artic || []).push(ART_CMD[v]); return true; }
    if (ORN_CMD[v]) { ev.orn = ORN_CMD[v]; return true; }
    if (v === '\\fermata' || v === '\\shortfermata' || v === '\\longfermata' || v === '\\verylongfermata') { ev.fermata = true; return true; }
    if (v === '\\arpeggio') { ev.arpeggio = true; return true; }
    if (LY_DYN.indexOf(name) >= 0) { (ev.dyn = ev.dyn || []).push(name); return true; }
    if (v === '\\cresc' || v === '\\cr') { (ev.wedge = ev.wedge || []).push('crescendo'); return true; }
    if (v === '\\decresc' || v === '\\decr' || v === '\\dim') { (ev.wedge = ev.wedge || []).push('diminuendo'); return true; }
    if (/^\\(laissezVibrer|repeatTie|glissando|upbow|downbow|flageolet|open|stopped|snappizzicato|espressivo|segno|coda|varcoda|signumcongruentiae|thumb|lheel|rheel|ltoe|rtoe|halfopen|upmordent|downmordent|prallmordent|prallup|pralldown|lineprall|upprall|downprall|ictus|accentus|circulus|semicirculus|startTrillSpan|stopTrillSpan|startTextSpan|stopTextSpan|harmonic|breathe|sustainOn|sustainOff|sostenutoOn|sostenutoOff|unaCorda|treCorde|startGroup|stopGroup)$/.test(v)) return true;
    return false;
  };
  P.skipProp = function () { // Staff.TimeSignature.color o NoteHead.color
    if (this.is('scheme')) { this.next(); return; }
    if (this.is('word')) { this.next(); while (this.is('sym', '.') && this.is('word', undefined, 1)) { this.next(); this.next(); } }
  };
  P.skipValue = function () {
    var t = this.peek(); if (!t) return;
    if (t.t === 'scheme' || t.t === 'str' || t.t === 'num' || t.t === 'word') { this.next(); return; }
    if (t.t === 'cmd' && t.v === '\\markup') { this.next(); this.markupArg(); return; }
    if (t.t === 'sym' && t.v === '-') { this.next(); this.eat('num'); return; }
    if (t.t === 'sym' && t.v === '{') { this.skipBlock(); return; }
  };
  P.makeEvent = function (kind, pitches, tok) {
    var dur = this.parseDuration(true);
    var ev = { type: 'event', kind: kind, pitches: pitches || [], den: dur.den, dots: dur.dots, mul: dur.mul, ticks: dur.ticks, line: tok ? tok.line : 0 };
    if (dur.mul[0] !== dur.mul[1]) ev.scaled = true;
    this.parsePost(ev);
    return ev;
  };
  P.parseChord = function (tok) {
    this.next(); // <
    var ps = [];
    while (this.peek() && !this.is('sym', '>')) {
      var t = this.peek();
      if (t.t === 'word' && this.pitchWord(t.v)) {
        this.next(); var rp = this.parseRawPitch(t.v);
        var sub = {}; this.parsePost(sub);
        if (sub.tie) rp.tie = true;
        if (sub.finger) rp.finger = sub.finger[0];
        ps.push(rp); continue;
      }
      this.next();
    }
    this.eat('sym', '>');
    var ev = this.makeEvent('note', ps, tok);
    ev.chord = true;
    return ev;
  };

  P.parseMusicPrimary = function () {
    var t = this.peek(); if (!t) return null;
    if (t.t === 'sym' && t.v === '{') return this.parseSeq();
    if (t.t === 'ls') return this.parseSim();
    if (t.t === 'sym' && t.v === '<') return this.parseChord(t);
    if (t.t === 'sym' && t.v === '|') { this.next(); return { type: 'cmd', cmd: 'check' }; }
    if (t.t === 'word') {
      if (t.v === 'r' || t.v === 'R' || t.v === 's') { this.next(); var ev = this.makeEvent(t.v === 'r' ? 'rest' : t.v === 'R' ? 'mrest' : 'space', [], t); return ev; }
      if (t.v === 'q') { this.next(); var eq = this.makeEvent('note', [], t); eq.repeatChord = true; return eq; }
      if (this.pitchWord(t.v)) { this.next(); var rp = this.parseRawPitch(t.v); return this.makeEvent('note', [rp], t); }
      if (t.v === 'skip') { this.next(); return this.makeEvent('space', [], t); }
      return null;
    }
    if (t.t === 'num') { // duración sola: repite la última nota (sintaxis «c4 8 8»)
      if ([1, 2, 4, 8, 16, 32, 64, 128, 256].indexOf(t.v) < 0) { this.next(); this.warnTok(t); return { type: 'cmd', cmd: 'none' }; }
      var dd = this.makeEvent('note', [], t); dd.repeatLast = true; return dd;
    }
    if (t.t === 'cmd') return this.parseCommand();
    if (t.t === 'str') { this.next(); return { type: 'cmd', cmd: 'none' }; }
    if (t.t === 'scheme') { this.next(); return { type: 'cmd', cmd: 'none' }; }
    return null;
  };

  P.parseKey = function () {
    var t = this.peek();
    if (!t || t.t !== 'word' || !this.pitchWord(t.v)) { return { type: 'cmd', cmd: 'none' }; }
    this.next(); var rp = this.parseRawPitch(t.v);
    var mode = 'major', mt = this.peek();
    if (mt && mt.t === 'cmd') { this.next(); mode = mt.v.slice(1); }
    var base = [0, 2, 4, -1, 1, 3, 5][rp.step] + 7 * rp.alter;
    var off = { major: 0, ionian: 0, minor: -3, aeolian: -3, dorian: -2, phrygian: -4, lydian: 1, mixolydian: -1, locrian: -5 }[mode];
    if (off === undefined) off = 0;
    var f = base + off;
    while (f > 7) f -= 12; while (f < -7) f += 12;
    return { type: 'cmd', cmd: 'key', fifths: f, mode: mode === 'minor' || mode === 'aeolian' ? 'minor' : 'major' };
  };
  var CLEFS = {
    treble: ['G', 2], violin: ['G', 2], G: ['G', 2], G2: ['G', 2], french: ['G', 1], GG: ['G', 2, -1], tenorG: ['G', 2, -1],
    bass: ['F', 4], F: ['F', 4], varbaritone: ['F', 3], subbass: ['F', 5],
    alto: ['C', 3], C: ['C', 3], tenor: ['C', 4], soprano: ['C', 1], mezzosoprano: ['C', 2], baritone: ['C', 5],
    percussion: ['percussion', 0], tab: ['TAB', 0], varC: ['C', 3]
  };
  P.parseClef = function () {
    var t = this.next(); if (!t) return { type: 'cmd', cmd: 'none' };
    var name = String(t.v), oct = 0;
    if (t.t === 'word') { // treble_8 sin comillas
      if (this.is('sym', '_') || this.is('sym', '^')) { var sg = this.next().v, nn = this.eat('num'); if (nn) oct = (sg === '_' ? -1 : 1) * (nn.v === 15 ? 2 : 1); }
    } else if (t.t === 'str') {
      var m = /^([A-Za-z]+)([_^])(8|15)$/.exec(name); if (m) { name = m[1]; oct = (m[2] === '_' ? -1 : 1) * (m[3] === '15' ? 2 : 1); }
    }
    var c = CLEFS[name];
    if (!c) { this.warn('clave:' + name, 'Clave «' + name + '» desconocida; se usó la de sol.'); c = CLEFS.treble; }
    if (c[0] === 'TAB') this.warn('tab', 'La partitura usa tablatura; se escribe como pentagrama normal.');
    return { type: 'cmd', cmd: 'clef', sign: c[0], line: c[1], oct: oct + (c[2] || 0) };
  };
  P.parseCommand = function () {
    var t = this.next(), v = t.v, self = this;
    var vn = v.slice(1);
    // variables
    if (this.vars[vn]) {
      var vr = this.vars[vn];
      if (vr.type === 'music') return clone(vr.music);
      if (vr.type === 'lyrics') return { type: 'lyricsRaw', raw: vr.raw };
      return { type: 'cmd', cmd: 'none' };
    }
    switch (v) {
      case '\\relative': {
        var ref = null, rt = this.peek();
        if (rt && rt.t === 'word' && this.pitchWord(rt.v)) { this.next(); ref = this.parseRawPitch(rt.v); }
        var body = this.parseMusic();
        return { type: 'relative', ref: ref, music: body };
      }
      case '\\fixed': {
        var ft = this.next(); var fref = ft && ft.t === 'word' && this.pitchWord(ft.v) ? this.parseRawPitch(ft.v) : { step: 0, alter: 0, marks: 1 };
        return { type: 'fixed', ref: fref, music: this.parseMusic() };
      }
      case '\\absolute': return this.parseMusic();
      case '\\transpose': {
        var a = this.next(), b = this.next();
        var pa = a && this.pitchWord(a.v) ? this.parseRawPitchAfter(a.v) : null;
        var pb = b && this.pitchWord(b.v) ? this.parseRawPitchAfter(b.v) : null;
        return { type: 'transpose', from: pa, to: pb, music: this.parseMusic() };
      }
      case '\\new': case '\\context': {
        var ctx = this.next(); var cname = null, w = {};
        if (this.is('sym', '=')) { this.next(); var nt = this.next(); cname = nt ? String(nt.v) : null; }
        if (this.is('cmd', '\\with')) { this.next(); w = this.parseWith(); }
        var c = ctx ? String(ctx.v) : 'Staff';
        if (c === 'Lyrics') {
          if (this.is('cmd', '\\lyricsto')) { this.next(); var tg = this.next(); var raw = this.lyricsArg(); return { type: 'lyrics', target: tg ? String(tg.v) : null, raw: raw || '' }; }
          var lr = this.lyricsArg(); return { type: 'lyrics', name: cname, target: w.associatedVoice || null, raw: lr || '' };
        }
        if (/^(ChordNames|FiguredBass|Dynamics|FretBoards|NoteNames)$/.test(c)) { this.warn('ctx:' + c, 'Se omitió un contexto ' + c + ', que este convertidor no lee.'); this.parseMusic(); return { type: 'cmd', cmd: 'none' }; }
        var body2 = this.parseMusic();
        return { type: 'context', ctx: c, name: cname, with: w, music: body2 };
      }
      case '\\lyricsto': { var tg2 = this.next(); var raw2 = this.lyricsArg(); return { type: 'lyrics', target: tg2 ? String(tg2.v) : null, raw: raw2 || '' }; }
      case '\\lyricmode': case '\\lyrics': { var raw3 = this.expandLyr(this.rawBlock()); return { type: 'lyricsRaw', raw: raw3 || '' }; }
      case '\\addlyrics': { var raw4 = this.lyricsArg(); return { type: 'lyricsRaw', raw: raw4 || '' }; }
      case '\\drummode': case '\\drums': { var dm1 = this.drumMode; this.drumMode = true; var dm2 = this.parseMusic(); this.drumMode = dm1; return { type: 'drums', music: dm2 }; }
      case '\\chordmode': case '\\chords': case '\\figuremode': case '\\figures':
        this.skipBlock(); this.warn('modo:' + v, 'Se omitió una sección en ' + v + ': este convertidor no la lee.'); return { type: 'cmd', cmd: 'none' };
      case '\\key': return this.parseKey();
      case '\\time': {
        if (this.is('scheme')) this.next();
        var nums = [], beats = 0, n1 = this.eat('num');
        if (!n1) return { type: 'cmd', cmd: 'none' };
        beats = n1.v;
        if (this.is('sym', ',')) { while (this.is('sym', ',') && this.is('num', undefined, 1)) { this.next(); this.next(); } var n2 = this.eat('num'); if (n2) beats = n2.v; } // \time 2,3 7/8
        while (this.is('sym', '+')) { this.next(); var nn = this.eat('num'); if (nn) beats += nn.v; }
        var bt = 4; if (this.eat('sym', '/')) { var d = this.eat('num'); if (d) bt = d.v; }
        return { type: 'cmd', cmd: 'time', beats: beats, beatType: bt };
      }
      case '\\partial': { var pd = this.parseDuration(false); return { type: 'cmd', cmd: 'partial', ticks: pd ? pd.ticks : 0 }; }
      case '\\clef': return this.parseClef();
      case '\\bar': { var bs = this.eat('str'); return { type: 'cmd', cmd: 'bar', style: bs ? bs.v : '|' }; }
      case '\\tempo': {
        var text = '', bpm = null, unit = null;
        if (this.is('str')) text = this.next().v;
        else if (this.is('cmd', '\\markup')) { this.next(); text = this.markupArg(); }
        if (this.is('num')) {
          var ud = this.parseDuration(false);
          if (this.eat('sym', '=')) { var bn = this.eat('num'); if (bn) bpm = bn.v; if (this.is('sym', '-')) { this.next(); this.eat('num'); } }
          unit = ud;
        }
        return { type: 'cmd', cmd: 'tempo', text: text, bpm: bpm, unit: unit };
      }
      case '\\mark': { if (this.is('cmd', '\\default')) this.next(); else this.parseMarkupText(); return { type: 'cmd', cmd: 'none' }; }
      case '\\tuplet': case '\\times': {
        var na = this.eat('num'); this.eat('sym', '/'); var nb = this.eat('num');
        var save = clone(this.lastDur), span = 0;
        if (v === '\\tuplet' && this.is('num')) { var sp = this.parseDuration(false); span = sp ? sp.ticks : 0; this.lastDur = save; } // duración de cada grupo
        var inner = this.parseMusic();
        var A = na ? na.v : 3, B = nb ? nb.v : 2;
        if (v === '\\times') { var tmp = A; A = B; B = tmp; }
        return { type: 'tuplet', actual: A, normal: B, music: inner, span: span };
      }
      case '\\grace': case '\\acciaccatura': case '\\appoggiatura': case '\\slashedGrace':
        return { type: 'grace', kind: v === '\\acciaccatura' || v === '\\slashedGrace' ? 'short' : 'long', music: this.parseMusic() };
      case '\\afterGrace': {
        if (this.is('num') || this.is('scheme')) this.next();
        var main = this.parseMusic(); this.parseMusic();
        this.warn('aftergrace', 'Las notas de adorno escritas con \\afterGrace se omitieron.');
        return main;
      }
      case '\\repeat': {
        var kind = this.next(); var cnt = this.eat('num');
        var bodyR = this.parseMusic(), alts = [];
        if (this.is('cmd', '\\alternative')) {
          this.next();
          if (this.is('sym', '{')) { this.next(); while (this.peek() && !this.is('sym', '}')) { var am = this.parseMusic(); if (am) alts.push(am); else this.next(); } this.eat('sym', '}'); }
        }
        var k = kind ? String(kind.v) : 'volta';
        if (k === 'tremolo') this.warn('tremolo', 'Los trémolos entre notas (\\repeat tremolo) se escriben como notas normales.');
        return { type: 'repeat', kind: k, count: cnt ? cnt.v : 2, music: bodyR, alts: alts };
      }
      case '\\partCombine': case '\\partcombine': { var pa1 = this.parseMusic(), pa2 = this.parseMusic(); return { type: 'sim', split: true, items: [pa1, pa2].filter(Boolean) }; }
      case '\\override': case '\\set': {
        if (this.is('scheme')) this.next(); else this.skipProp();
        if (this.eat('sym', '=')) this.skipValue();
        else if (this.is('scheme')) { this.next(); if (this.eat('sym', '=')) this.skipValue(); }
        return { type: 'cmd', cmd: 'none' };
      }
      case '\\revert': case '\\unset': case '\\omit': case '\\hide': case '\\undo': this.skipProp(); return { type: 'cmd', cmd: 'none' };
      case '\\once': case '\\temporary': case '\\single': return this.parseMusicPrimary() || { type: 'cmd', cmd: 'none' };
      case '\\tweak': this.skipProp(); this.skipValue(); return this.parseMusicPrimary();
      case '\\change': this.next(); if (this.eat('sym', '=')) this.next(); this.warn('change', 'Los cambios de pentagrama (\\change Staff) se ignoraron: esas notas quedan en su pentagrama original.'); return { type: 'cmd', cmd: 'none' };
      case '\\skip': { var sd = this.parseDuration(true); return { type: 'event', kind: 'space', pitches: [], den: sd.den, dots: sd.dots, mul: sd.mul, ticks: sd.ticks }; }
      case '\\barNumberCheck': case '\\octaveCheck': if (this.is('scheme')) this.next(); else this.next(); return { type: 'cmd', cmd: 'none' };
      case '\\cadenzaOn': this.warn('cadenza', 'La partitura tiene pasajes sin compás (\\cadenzaOn); los compases pueden quedar distintos.'); return { type: 'cmd', cmd: 'cadenza', on: true };
      case '\\cadenzaOff': return { type: 'cmd', cmd: 'cadenza', on: false };
      case '\\markup': this.markupArg(); return { type: 'cmd', cmd: 'none' };
      case '\\header': this.parseHeader(); return { type: 'cmd', cmd: 'none' };
      case '\\layout': case '\\paper': case '\\midi': this.skipBlock(); return { type: 'cmd', cmd: 'none' };
      case '\\language': { var ls = this.eat('str'); if (ls) this.setLang(ls.v); return { type: 'cmd', cmd: 'none' }; }
      case '\\parallelMusic': this.warn('parallel', '\\parallelMusic no se puede leer; convierta esa parte de otra forma.'); if (this.is('scheme')) this.next(); this.parseMusic(); return { type: 'cmd', cmd: 'none' };
      case '\\shape': this.skipValue(); this.skipProp(); return { type: 'cmd', cmd: 'none' };
      case '\\keepWithTag': case '\\removeWithTag': case '\\tag': this.skipValue(); return this.parseMusic();
      case '\\unfoldRepeats': case '\\articulate': case '\\compressMMRests': case '\\compressFullBarRests': case '\\fixed-octave': return this.parseMusic();
      case '\\voices': this.skipValue(); return this.parseMusic();
    }
    // comandos sin argumentos que no cambian la música
    if (/^\\(voiceOne|voiceTwo|voiceThree|voiceFour|oneVoice|stemUp|stemDown|stemNeutral|slurUp|slurDown|slurNeutral|tieUp|tieDown|tieNeutral|dynamicUp|dynamicDown|dynamicNeutral|phrasingSlurUp|phrasingSlurDown|autoBeamOn|autoBeamOff|break|noBreak|pageBreak|noPageBreak|pageTurn|numericTimeSignature|defaultTimeSignature|default|startStaff|stopStaff|showStaffSwitch|hideStaffSwitch|mergeDifferentlyDottedOn|mergeDifferentlyHeadedOn|shiftOn|shiftOff|shiftOnn|shiftOnnn|tupletUp|tupletDown|tupletNeutral|textLengthOn|textLengthOff|dotsUp|dotsDown|arpeggioArrowUp|arpeggioArrowDown|arpeggioNormal|melisma|melismaEnd|bassFigureExtendersOn|sustainOn|sustainOff|teeny|tiny|small|normalsize|large|huge|easyHeadsOn|easyHeadsOff|improvisationOn|improvisationOff|xNotesOn|xNotesOff|hideNotes|unHideNotes|harmonicsOn|harmonicsOff|accidentalStyle|deadNote|ottava|hairpinUp|dynamicLineSpanner|clefTransposition|override|breathe|fermataMarkup|cueDuring|killCues|transposedCueDuring|partial|break|bendAfter|stopTrillSpan|startTrillSpan|laissezVibrer|crossStaff|autoChange|ignore|tieDashed|tieDotted|tieSolid|slurDashed|slurDotted|slurSolid|phrasingSlurDashed|predefinedFretboardsOff|sacredHarpHeads|aikenHeads|walkerHeads|southernHarmonyHeads|funkHeads|shapeNoteStyles|compressEmptyMeasures|expandEmptyMeasures|grobdescriptions|RemoveEmptyStaves|RemoveAllEmptyStaves|ambitusAfter|inStaffSegno|section|fine|codaMark|segnoMark|sectionLabel|jump|caesura|staffHighlight|stopStaffHighlight|consists|remove)$/.test(v)) {
      if (v === '\\ottava' || v === '\\accidentalStyle' || v === '\\clefTransposition' || v === '\\sectionLabel' || v === '\\jump' || v === '\\codaMark' || v === '\\segnoMark') this.skipValue();
      if (v === '\\autoChange') return this.parseMusic();
      return { type: 'cmd', cmd: 'none' };
    }
    // marcas que van sueltas (\p, \fermata…) se aplican al evento anterior: se convierten en evento vacío
    var ev = { type: 'event', kind: 'post', pitches: [], ticks: 0 };
    if (this.postCmd(ev, v)) { this.parsePost(ev); return ev; }
    this.warn('cmd:' + v, 'Se pasó por alto el comando ' + v + ' (línea ' + t.line + ').');
    return { type: 'cmd', cmd: 'none' };
  };
  P.parseRawPitchAfter = function (w) { var pt = this.pitchWord(w); return { step: pt.step, alter: pt.alter, marks: this.parsePitchMarks() }; };

  // ---------- resolución de alturas (absoluto, \relative, \fixed, \transpose) y adornos/grupos
  var SEMI = [0, 2, 4, 5, 7, 9, 11];
  function resolve(m, st) {
    if (!m) return;
    switch (m.type) {
      case 'seq': case 'sim': m.items.forEach(function (x) { resolve(x, st); }); return;
      case 'addlyrics': resolve(m.music, st); return;
      case 'context': case 'drums': resolve(m.music, st); return;
      case 'grace': resolve(m.music, st); markAll(m.music, function (e) { e.grace = m.kind; }); return;
      case 'tuplet': resolve(m.music, st); applyTuplet(m); return;
      case 'repeat': resolve(m.music, st); m.alts.forEach(function (a) { resolve(a, st); }); return;
      case 'relative': {
        var ref = m.ref ? 3 * 7 + m.ref.step + 7 * m.ref.marks : 3 * 7 + 3;
        var st2 = { mode: 'rel', prev: ref, lastChord: null, lastPitches: null };
        resolve(m.music, st2); return;
      }
      case 'fixed': resolve(m.music, { mode: 'fixed', oct: 3 + m.ref.marks, lastChord: null, lastPitches: null }); return;
      case 'transpose': {
        resolve(m.music, st);
        if (m.from && m.to) {
          var dDia = (m.to.step + 7 * m.to.marks) - (m.from.step + 7 * m.from.marks);
          var dSemi = (SEMI[m.to.step] + m.to.alter + 12 * m.to.marks) - (SEMI[m.from.step] + m.from.alter + 12 * m.from.marks);
          markAll(m.music, function (e) {
            e.pitches.forEach(function (p) {
              var d0 = p.oct * 7 + p.step, s0 = p.oct * 12 + SEMI[p.step] + p.alter;
              var d1 = d0 + dDia, oct = Math.floor(d1 / 7), step = ((d1 % 7) + 7) % 7;
              p.step = step; p.oct = oct; p.alter = s0 + dSemi - (oct * 12 + SEMI[step]);
            });
          });
        }
        return;
      }
      case 'event': {
        if (m.repeatChord || m.repeatLast) {
          var src = m.repeatChord ? st.lastChord : st.lastPitches;
          m.pitches = src ? clone(src).map(function (p) { delete p.tie; return p; }) : [];
          if (!m.pitches.length) m.kind = 'rest';
          if (m.tie) m.pitches.forEach(function (p) { p.tie = true; });
          return;
        }
        if (!m.pitches.length) return;
        if (m.pitches[0].drum) { m.pitches.forEach(function (p) { p.oct = p.dispOct; if (m.tie) p.tie = true; }); st.lastPitches = clone(m.pitches); if (m.pitches.length > 1) st.lastChord = clone(m.pitches); return; }
        var first = null;
        m.pitches.forEach(function (p, i) {
          var d;
          if (st.mode === 'rel') {
            var prevStep = ((st.prev % 7) + 7) % 7;
            var c0 = st.prev + ((p.step - prevStep + 7 + 3) % 7) - 3;
            d = c0 + 7 * p.marks;
            st.prev = d;
          } else if (st.mode === 'fixed') d = (st.oct + p.marks) * 7 + p.step;
          else d = (3 + p.marks) * 7 + p.step;
          p.oct = Math.floor(d / 7);
          if (i === 0) first = d;
          if (m.tie) p.tie = true;
        });
        if (st.mode === 'rel' && m.pitches.length > 1) st.prev = first;
        if (m.pitches.length > 1) st.lastChord = clone(m.pitches);
        st.lastPitches = clone(m.pitches);
        return;
      }
    }
  }
  function markAll(m, fn) {
    if (!m) return;
    if (m.type === 'event') { fn(m); return; }
    if (m.items) m.items.forEach(function (x) { markAll(x, fn); });
    if (m.music) markAll(m.music, fn);
    if (m.alts) m.alts.forEach(function (x) { markAll(x, fn); });
  }
  function applyTuplet(m) {
    var evs = [];
    markAll(m.music, function (e) { if (e.kind !== 'post') evs.push(e); });
    evs.forEach(function (e) {
      e.ticks = Math.round(e.ticks * m.normal / m.actual);
      e.tup = e.tup ? { actual: e.tup.actual * m.actual, normal: e.tup.normal * m.normal } : { actual: m.actual, normal: m.normal };
    });
    var real = evs.filter(function (e) { return e.kind !== 'space' && !e.grace; });
    if (!real.length) return;
    if (m.span > 0) { // \tuplet 3/2 4 { … }: un corchete por cada grupo
      var acc = 0, open = false;
      real.forEach(function (e, i) {
        if (!open) { e.tupStart = true; open = true; }
        acc += e.ticks;
        if (acc >= m.span - 1 || i === real.length - 1) { e.tupStop = true; open = false; acc = 0; }
      });
    } else { real[0].tupStart = true; real[real.length - 1].tupStop = true; }
  }

  // ---------- reproducción: tiempos, voces, pentagramas
  function Builder(warn) { this.warn = warn; this.staves = []; this.lyricLinks = []; this.voiceNames = {}; this.globalCmds = []; this.autoVoice = 0; }
  var B = Builder.prototype;
  B.newStaff = function (name, group, groupName, abbr) {
    var s = { name: name || '', abbr: abbr || '', group: group || null, groupName: groupName || '', voices: {}, order: [], cmds: [] };
    this.staves.push(s); return s;
  };
  B.voice = function (staff, key) {
    if (!staff.voices[key]) { staff.voices[key] = { key: key, events: [] }; staff.order.push(key); }
    return staff.voices[key];
  };
  B.hasStaffCtx = function (m) {
    if (!m) return false;
    if (m.type === 'context') return /Staff$|^Staff/.test(m.ctx) || /^(StaffGroup|ChoirStaff|PianoStaff|GrandStaff|InnerStaffGroup|InnerChoirStaff|RhythmicStaff|DrumStaff|TabStaff|Score)$/.test(m.ctx) || this.hasStaffCtx(m.music);
    if (m.type === 'seq' || m.type === 'sim') return m.items.some(this.hasStaffCtx, this);
    if (m.type === 'addlyrics' || m.type === 'drums') return this.hasStaffCtx(m.music);
    if (m.type === 'lyrics') return true;
    return false;
  };
  B.layout = function (m, group, groupName) {
    if (!m) return;
    if (m.type === 'context') {
      if (/^(PianoStaff|GrandStaff)$/.test(m.ctx)) { var gid = {}; this.layout(m.music, gid, m.with.instrumentName || ''); return; }
      if (/^(StaffGroup|ChoirStaff|InnerStaffGroup|InnerChoirStaff|Score)$/.test(m.ctx)) { this.layout(m.music, group, groupName); return; }
      if (/Staff$/.test(m.ctx)) {
        var st = this.newStaff(m.with.instrumentName || '', group, groupName, m.with.shortInstrumentName || '');
        if (m.ctx === 'DrumStaff') {
          st.perc = true;
          // tabla de estilos propia: (nombre estilo artic posición)
          var tb = m.with['drumStyleTable#'], re = /\(\s*([a-z]+)\s+([a-z-]+)\s+\S+\s+(-?\d+)\s*\)/g, mm;
          if (tb) { st.drumStyle = {}; while ((mm = re.exec(tb))) st.drumStyle[mm[1]] = { pos: parseInt(mm[3], 10), style: mm[2] }; }
        }
        this.play(m.music, st, 'v', 0); return;
      }
      if (m.ctx === 'Voice' || m.ctx === 'DrumVoice' || m.ctx === 'CueVoice' || m.ctx === 'NullVoice') { var st2 = this.newStaff('', group, groupName); this.play(m, st2, 'v', 0); return; }
      this.layout(m.music, group, groupName); return;
    }
    if (m.type === 'lyrics') { this.lyricLinks.push({ target: m.target, name: m.name, raw: m.raw }); return; }
    if ((m.type === 'seq' || m.type === 'sim') && this.hasStaffCtx(m)) {
      var self = this;
      // música suelta (\global, variables de comandos) junto a los pentagramas: compases y armaduras comunes
      m.items.forEach(function (x) {
        if (self.hasStaffCtx(x)) self.layout(x, group, groupName);
        else { var tmp = { voices: {}, order: [], cmds: [] }; var end = self.play(x, tmp, 'v', 0); if (tmp.order.some(function (k) { return tmp.voices[k].events.some(function (e) { return e.kind === 'note' || e.kind === 'rest'; }); })) { var s3 = self.newStaff('', group, groupName); self.play(x, s3, 'v', 0); } else self.globalCmds = self.globalCmds.concat(tmp.cmds); }
      });
      return;
    }
    if (m.type === 'addlyrics' && this.hasStaffCtx(m.music)) { this.layout(m.music, group, groupName); var self2 = this; m.lyrics.forEach(function (r) { self2.lyricLinks.push({ target: null, raw: r, firstOf: self2.staves[self2.staves.length - 1] }); }); return; }
    var st4 = this.newStaff('', group, groupName); this.play(m, st4, 'v', 0);
  };
  // reproduce la música en un pentagrama; devuelve el tiempo final
  B.play = function (m, st, vkey, t) {
    var self = this;
    if (!m) return t;
    switch (m.type) {
      case 'seq': m.items.forEach(function (x) { t = self.play(x, st, vkey, t); }); return t;
      case 'sim': {
        var end = t, used = 0;
        m.items.forEach(function (x, k) {
          var key = vkey;
          if (m.split) key = k === 0 ? vkey : vkey + '/' + k;
          else if (self.hasNotes(x) && !(x.type === 'context' && x.ctx === 'Voice')) { key = used ? vkey + '/s' + used : vkey; used++; }
          end = Math.max(end, self.play(x, st, key, t));
        });
        return end;
      }
      case 'context': {
        if (m.ctx === 'Voice' || m.ctx === 'DrumVoice' || m.ctx === 'CueVoice' || m.ctx === 'NullVoice') {
          var key2 = m.name ? 'n:' + m.name : vkey + '/c' + (++this.autoVoice);
          if (m.name) this.voiceNames[m.name] = { staff: st, key: key2 };
          if (m.ctx === 'NullVoice') { var tmp = { voices: {}, order: [], cmds: [] }; this.voiceNames[m.name || '_'] = { staff: tmp, key: key2 }; return this.play(m.music, tmp, key2, t); }
          return this.play(m.music, st, key2, t);
        }
        if (/Staff$/.test(m.ctx) || /^(PianoStaff|GrandStaff|StaffGroup|ChoirStaff)$/.test(m.ctx)) { this.warn('anidado', 'Hay pentagramas dentro de otros; se leyeron como voces.'); return this.play(m.music, st, vkey, t); }
        return this.play(m.music, st, vkey, t);
      }
      case 'addlyrics': {
        var before = st.order.length;
        var e2 = this.play(m.music, st, vkey, t);
        var vk = st.order[before] || vkey;
        var self3 = this;
        m.lyrics.forEach(function (r) { self3.lyricLinks.push({ staff: st, key: vk, raw: r }); });
        return e2;
      }
      case 'lyrics': this.lyricLinks.push({ target: m.target, name: m.name, raw: m.raw }); return t;
      case 'lyricsRaw': return t;
      case 'relative': case 'fixed': case 'transpose': case 'grace': case 'tuplet': return this.play(m.music, st, vkey, t);
      case 'drums': st.perc = true; return this.play(m.music, st, vkey, t);
      case 'repeat': {
        if (m.kind === 'unfold' || m.kind === 'percent') {
          for (var k = 0; k < (m.count || 2); k++) t = this.play(clone(m.music), st, vkey, t);
          m.alts.forEach(function (a) { t = self.play(a, st, vkey, t); });
          return t;
        }
        st.cmds.push({ t: t, cmd: 'repeatStart' });
        t = this.play(m.music, st, vkey, t);
        if (!m.alts.length) { st.cmds.push({ t: t, cmd: 'repeatEnd' }); return t; }
        var nAlt = m.alts.length, reps = Math.max(m.count || 2, nAlt);
        m.alts.forEach(function (a, ai) {
          var nums = ai === 0 && reps > nAlt ? (function () { var r = []; for (var q = 1; q <= reps - nAlt + 1; q++) r.push(q); return r; })() : [ai + 1 + Math.max(0, reps - nAlt)];
          st.cmds.push({ t: t, cmd: 'endingStart', n: nums.join(', ') });
          t = self.play(a, st, vkey, t);
          st.cmds.push({ t: t, cmd: 'endingStop', n: nums.join(', '), last: ai === nAlt - 1 });
          if (ai < nAlt - 1) st.cmds.push({ t: t, cmd: 'repeatEnd' });
        });
        return t;
      }
      case 'cmd': {
        if (m.cmd === 'none' || m.cmd === 'check') return t;
        st.cmds.push({ t: t, cmd: m.cmd, data: m, voice: vkey });
        return t;
      }
      case 'event': {
        var v = this.voice(st, vkey);
        if (m.kind === 'post') { var last = v.events[v.events.length - 1]; if (last) mergePost(last, m); return t; }
        var ev = clone(m); ev.t = t;
        v.events.push(ev);
        return t + (ev.grace ? 0 : ev.ticks);
      }
    }
    return t;
  };
  function mergePost(a, b) {
    ['artic', 'dyn', 'wedge', 'words', 'finger'].forEach(function (k) { if (b[k]) a[k] = (a[k] || []).concat(b[k]); });
    if (b.orn) a.orn = b.orn; if (b.fermata) a.fermata = true; if (b.arpeggio) a.arpeggio = true;
    if (b.slurStart) a.slurStart = (a.slurStart || 0) + b.slurStart; if (b.slurStop) a.slurStop = (a.slurStop || 0) + b.slurStop;
  }
  B.hasNotes = function (m) {
    var found = false;
    markAll(m, function (e) { if (e.kind === 'note' || e.kind === 'rest' || e.kind === 'mrest' || e.kind === 'space') found = true; });
    return found;
  };

  // ---------- letra
  function lyricTokens(raw) {
    var toks = [], ignore = false, i = 0, s = raw || '';
    s = s.replace(/%\{[\s\S]*?%\}/g, ' ').replace(/%[^\n]*/g, ' ');
    var re = /"((?:[^"\\]|\\.)*)"|\\[A-Za-z]+|[{}]|[^\s{}"]+/g, m;
    var arr = [];
    while ((m = re.exec(s))) arr.push(m);
    for (i = 0; i < arr.length; i++) {
      var w = arr[i][0];
      if (w === '{' || w === '}') continue;
      if (w.charAt(0) === '\\') {
        if (w === '\\set' || w === '\\override' || w === '\\once') {
          // \set prop = valor
          var j = i + 1, txt = '';
          while (j < arr.length && arr[j][0] !== '=') { txt += arr[j][0]; j++; }
          if (j < arr.length) j++;
          var val = j < arr.length ? arr[j][0] : '';
          if (/ignoreMelismata/.test(txt)) ignore = /#t/.test(val);
          i = j; continue;
        }
        if (w === '\\unset') { if (/ignoreMelismata/.test((arr[i + 1] || [''])[0])) ignore = false; i++; continue; }
        if (w === '\\skip') { var dur = arr[i + 1] && /^\d/.test(arr[i + 1][0]) ? 1 : 0; i += dur; toks.push({ skip: true }); continue; }
        if (w === '\\markup') { // salta su argumento
          var nx = arr[i + 1]; if (nx && nx[0] === '{') { var d = 0; for (j = i + 1; j < arr.length; j++) { if (arr[j][0] === '{') d++; else if (arr[j][0] === '}') { d--; if (!d) break; } } i = j; } else i++;
          continue;
        }
        if (w === '\\lyricmode' || w === '\\lyrics') continue;
        continue;
      }
      if (w === '--') { if (toks.length) toks[toks.length - 1].hyphen = true; continue; }
      if (w === '__') { if (toks.length) toks[toks.length - 1].extend = true; continue; }
      if (w === '_') { toks.push({ skip: true }); continue; }
      var text;
      if (arr[i][1] !== undefined) text = arr[i][1].replace(/\\(.)/g, '$1');
      else {
        text = w.replace(/(\D)\d+\.*$/, '$1').replace(/~/g, '‿').replace(/_/g, ' ');
        if (/^\d+\.*$/.test(w)) continue; // una duración suelta
      }
      toks.push({ text: text });
    }
    return { toks: toks, ignore: ignore };
  }
  function attachLyrics(voice, raw, verse) {
    var L = lyricTokens(raw), toks = L.toks, k = 0;
    var notes = voice.events.filter(function (e) { return e.kind === 'note' && !e.grace && !e.contTie; });
    var inSlur = 0, inBeam = false, tiedFrom = false;
    var prevTok = null;
    voice.events.forEach(function (e) {
      if (e.kind !== 'note' || e.grace) return;
      var melisma = false;
      if (!L.ignore) {
        if (e.tieStop) melisma = true;
        if (inSlur > 0) melisma = true;
        if (inBeam) melisma = true;
      }
      if (e.slurStart) inSlur += e.slurStart;
      if (e.slurStop) inSlur = Math.max(0, inSlur - e.slurStop);
      if (e.beamStart) inBeam = true;
      if (e.beamStop) inBeam = false;
      // la nota que cierra la ligadura también es melisma (ya se contó arriba)
      if (melisma) return;
      if (k >= toks.length) return;
      var tk = toks[k++];
      if (tk.skip) return;
      var prevHy = prevTok && prevTok.hyphen;
      var syl = tk.hyphen ? (prevHy ? 'middle' : 'begin') : (prevHy ? 'end' : 'single');
      (e.lyrics = e.lyrics || []).push({ n: verse, text: tk.text, syllabic: syl, extend: !!tk.extend });
      prevTok = tk;
    });
    return toks.length - k;
  }

  // ---------- MusicXML
  function splitDisplay(ticks, f) { // ticks reales → figuras (con factor de grupo f = normal/actual)
    var out = [], left = ticks / f;
    var order = ['breve', 'whole', 'half', 'quarter', 'eighth', '16th', '32nd', '64th', '128th'];
    var guard = 0;
    while (left > 0.5 && guard++ < 40) {
      var done = false;
      for (var k = 0; k < order.length && !done; k++) {
        var b = TYPE_Q[order[k]] * TPQ;
        for (var d = 2; d >= 0 && !done; d--) {
          var v = b * (d === 0 ? 1 : d === 1 ? 1.5 : 1.75);
          if (v <= left + 0.5) { out.push({ type: order[k], dots: d, ticks: Math.round(v * f) }); left -= v; done = true; }
        }
      }
      if (!done) break;
    }
    // ajusta el redondeo al total exacto
    if (out.length) { var sum = out.reduce(function (a, x) { return a + x.ticks; }, 0); out[out.length - 1].ticks += ticks - sum; }
    return out;
  }
  function typeOfEvent(e) {
    if (e.den !== undefined && e.den !== null && e.mul && e.mul[0] === e.mul[1]) {
      var tn = { 0.125: 'maxima', 0.25: 'long', 0.5: 'breve', 1: 'whole', 2: 'half', 4: 'quarter', 8: 'eighth', 16: '16th', 32: '32nd', 64: '64th', 128: '128th', 256: '256th' }[e.den];
      if (tn) return { type: tn, dots: e.dots };
    }
    return null;
  }

  function toMusicXML(src, opts) {
    opts = opts || {};
    var warnings = [], warned = {};
    function warn(k, msg) { if (!warned[k]) { warned[k] = 1; warnings.push({ msg: msg }); } }
    var p = new Parser(String(src || '').replace(/\r\n?/g, '\n'), warn);
    p.parseFile();
    var music = p.scores[0] || (p.topMusic.length === 1 ? p.topMusic[0] : p.topMusic.length ? { type: 'sim', items: p.topMusic } : null);
    if (p.scores.length > 1) warn('scores', 'El archivo tiene ' + p.scores.length + ' bloques \\score; se convirtió el primero.');
    if (!music) throw new Error('No se encontró música en el archivo LilyPond.');
    resolve(music, { mode: 'abs', lastChord: null, lastPitches: null });

    var b = new Builder(warn);
    b.layout(music, null, '');
    var staves = b.staves.filter(function (s) { return s.order.some(function (k) { return s.voices[k].events.some(function (e) { return e.kind !== 'space'; }); }); });
    if (!staves.length) throw new Error('No se encontraron notas en el archivo LilyPond.');
    var HEAD_LY = { default: 'normal', cross: 'cross', xcircle: 'xcircle', harmonic: 'diamond', triangle: 'triangle', slash: 'slash', 'harmonic-black': 'diamond' };
    staves.forEach(function (s) {
      if (!s.drumStyle) return;
      s.order.forEach(function (k) { s.voices[k].events.forEach(function (e) { (e.pitches || []).forEach(function (q) {
        var y = q.drum && s.drumStyle[q.drum.ly];
        if (!y) return;
        var d = 4 * 7 + 6 + y.pos;
        q.step = ((d % 7) + 7) % 7; q.oct = Math.floor(d / 7);
        q.drum = Object.assign({}, q.drum, { head: HEAD_LY[y.style] || q.drum.head });
      }); }); });
    });

    // ligaduras de prolongación: marca la nota que recibe la ligadura
    staves.forEach(function (s) {
      s.order.forEach(function (k) {
        var prev = null;
        s.voices[k].events.forEach(function (e) {
          if (e.kind !== 'note' || e.grace) return;
          if (prev && prev.pitches.some(function (p) { return p.tie; })) {
            var stopAll = true;
            e.pitches.forEach(function (q) {
              var hit = prev.pitches.some(function (pp) { return pp.tie && pp.step === q.step && pp.oct === q.oct && pp.alter === q.alter; });
              if (hit) q.tieStop = true; else stopAll = false;
            });
            if (stopAll && e.pitches.length) e.tieStop = true;
          }
          prev = e;
        });
      });
    });

    // letra
    b.lyricLinks.forEach(function (L) {
      var target = null;
      if (L.staff) target = L.staff.voices[L.key];
      else if (L.target && b.voiceNames[L.target]) { var vn = b.voiceNames[L.target]; target = vn.staff.voices[vn.key]; }
      else if (L.firstOf) target = L.firstOf.voices[L.firstOf.order[0]];
      else if (L.name && b.voiceNames[L.name]) { var vn2 = b.voiceNames[L.name]; target = vn2.staff.voices[vn2.key]; }
      if (!target) { warn('letra:' + (L.target || ''), 'Hay letra asociada a la voz «' + (L.target || '?') + '», que no se encontró; esa letra se omitió.'); return; }
      var verse = (target.verses = (target.verses || 0) + 1);
      var left = attachLyrics(target, L.raw, verse);
      if (left > 0) warn('letrasobra:' + verse, 'Sobraron ' + left + ' sílabas de letra que no tenían nota.');
    });

    // compases: indicaciones de compás y anacrusa (de todos los pentagramas y de \global)
    var allCmds = b.globalCmds.slice();
    staves.forEach(function (s) { allCmds = allCmds.concat(s.cmds); });
    var end = 0;
    staves.forEach(function (s) { s.order.forEach(function (k) { s.voices[k].events.forEach(function (e) { end = Math.max(end, e.t + (e.grace ? 0 : e.ticks)); }); }); });
    var times = allCmds.filter(function (c) { return c.cmd === 'time'; }).sort(function (a, c) { return a.t - c.t; });
    var partial = allCmds.filter(function (c) { return c.cmd === 'partial' && c.t === 0; })[0];
    function timeAt(t) { var r = null; times.forEach(function (c) { if (c.t <= t) r = c.data; }); return r || { beats: 4, beatType: 4 }; }
    var measures = [], t0 = 0;
    if (partial && partial.data.ticks > 0) { measures.push({ start: 0, end: partial.data.ticks, pickup: true }); t0 = partial.data.ticks; }
    var guard = 0;
    while (t0 < end - 0.5 && guard++ < 5000) {
      var ts = timeAt(t0), len = Math.round(ts.beats * TPW / ts.beatType);
      var nextTime = times.filter(function (c) { return c.t > t0 + 0.5 && c.t < t0 + len - 0.5; })[0];
      var e1 = nextTime ? nextTime.t : t0 + len;
      measures.push({ start: t0, end: e1 });
      t0 = e1;
    }
    if (!measures.length) measures.push({ start: 0, end: TPW });

    // partes: los pentagramas de un mismo PianoStaff forman una parte
    var parts = [];
    staves.forEach(function (s) {
      var last = parts[parts.length - 1];
      if (s.group && last && last.group === s.group) last.staves.push(s);
      else parts.push({ group: s.group, name: s.group ? (s.groupName || s.name) : s.name, abbr: s.abbr, staves: [s] });
    });

    var hdr = p.header, xml = [];
    var title = hdr.title || opts.title || '';
    xml.push('<?xml version="1.0" encoding="UTF-8" standalone="no"?>');
    xml.push('<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">');
    xml.push('<score-partwise version="4.0">');
    if (title) xml.push('  <work><work-title>' + xesc(title) + '</work-title></work>');
    if (hdr.subtitle) xml.push('  <movement-title>' + xesc(hdr.subtitle) + '</movement-title>');
    xml.push('  <identification>');
    if (hdr.composer) xml.push('    <creator type="composer">' + xesc(hdr.composer) + '</creator>');
    if (hdr.poet || hdr.lyricist) xml.push('    <creator type="lyricist">' + xesc(String(hdr.poet || hdr.lyricist).replace(/^Letra:\s*/i, '')) + '</creator>');
    if (hdr.arranger) xml.push('    <creator type="arranger">' + xesc(hdr.arranger) + '</creator>');
    if (hdr.copyright) xml.push('    <rights>' + xesc(hdr.copyright) + '</rights>');
    xml.push('    <encoding><software>Convertidor de partituras braille (LilyPond)</software></encoding>');
    xml.push('  </identification>');
    xml.push('  <part-list>');
    parts.forEach(function (pt, i) {
      var used = {}, ins = '', mid = '';
      pt.staves.forEach(function (s) { s.order.forEach(function (k) { s.voices[k].events.forEach(function (e) { (e.pitches || []).forEach(function (q) { if (q.drum) used[q.drum.midi] = q.drum; }); }); }); });
      Object.keys(used).sort(function (a, b) { return a - b; }).forEach(function (m) {
        var d = used[m], id = 'P' + (i + 1) + '-I' + (d.midi + 1);
        ins += '<score-instrument id="' + id + '"><instrument-name>' + xesc(d.name) + '</instrument-name></score-instrument>';
        mid += '<midi-instrument id="' + id + '"><midi-channel>10</midi-channel><midi-unpitched>' + (d.midi + 1) + '</midi-unpitched></midi-instrument>';
      });
      var isPerc = !!ins;
      xml.push('    <score-part id="P' + (i + 1) + '"><part-name>' + xesc(pt.name || (isPerc ? 'Batería' : parts.length > 1 ? 'Parte ' + (i + 1) : 'Música')) + '</part-name>' + (pt.abbr ? '<part-abbreviation>' + xesc(pt.abbr) + '</part-abbreviation>' : '') + ins + mid + '</score-part>');
    });
    xml.push('  </part-list>');

    parts.forEach(function (pt, pi) {
      xml.push('  <part id="P' + (pi + 1) + '">');
      writePart(pt, pi, measures, allCmds, xml, warn);
      xml.push('  </part>');
    });
    xml.push('</score-partwise>');
    var nMeas = measures.length;
    return { xml: xml.join('\n'), warnings: warnings, title: title, measures: nMeas, parts: parts.length, header: hdr };
  }

  function writePart(pt, pi, measures, allCmds, xml, warn) {
    var nst = pt.staves.length;
    // prepara cada voz: trozos que no cruzan la barra de compás
    var staffData = pt.staves.map(function (s, si) {
      var cmds = s.cmds.concat(allCmds.filter(function (c) { return c.cmd === 'key' || c.cmd === 'time'; }));
      var voices = s.order.map(function (k, vi) {
        var evs = [];
        s.voices[k].events.forEach(function (e) { pieces(e, measures, warn).forEach(function (x) { evs.push(x); }); });
        evs.sort(function (a, b) { return a.t - b.t || (a.grace ? -1 : 0) - (b.grace ? -1 : 0); });
        return { no: si * 4 + vi + 1, events: evs };
      }).filter(function (v) { return v.events.length; });
      return { staff: s, no: si + 1, voices: voices, cmds: s.cmds };
    });
    function firstCmd(name, t0, t1, list) { var r = null; list.forEach(function (c) { if (c.cmd === name && c.t >= t0 && c.t < t1 && !r) r = c; }); return r; }
    function lastBefore(name, t, list) { var r = null; list.forEach(function (c) { if (c.cmd === name && c.t <= t + 0.5 && (!r || c.t >= r.t)) r = c; }); return r; }
    var globalCmds = allCmds;
    var curKey = null, curTime = null, curClef = {}, clefOct = {};
    var tempoDone = {};
    measures.forEach(function (ms, mi) {
      var num = measures[0].pickup ? mi : mi + 1;
      xml.push('    <measure number="' + num + '"' + (ms.pickup ? ' implicit="yes"' : '') + '>');
      // barras izquierdas
      var left = [];
      var rs = globalCmds.filter(function (c) { return c.cmd === 'repeatStart' && Math.abs(c.t - ms.start) < 1 && c.t > 0; })[0] || globalCmds.filter(function (c) { return c.cmd === 'repeatStart' && c.t === 0 && ms.start === 0 && mi === 0 && false; })[0];
      var es = globalCmds.filter(function (c) { return c.cmd === 'endingStart' && Math.abs(c.t - ms.start) < 1; })[0];
      var barLeftCmd = globalCmds.filter(function (c) { return c.cmd === 'bar' && Math.abs(c.t - ms.start) < 1 && /^\.?\|:|^\[\|:/.test(c.data.style); })[0];
      if (rs || es || barLeftCmd) {
        xml.push('      <barline location="left">' + (rs || barLeftCmd ? '<bar-style>heavy-light</bar-style>' : '') + (es ? '<ending number="' + es.n + '" type="start">' + es.n + '.</ending>' : '') + (rs || barLeftCmd ? '<repeat direction="forward"/>' : '') + '</barline>');
      }
      // atributos
      var attrs = [];
      var kc = lastBefore('key', ms.start, globalCmds.concat(staffData[0].cmds));
      var keyF = kc ? kc.data.fifths : 0, keyMode = kc ? kc.data.mode : 'major';
      var tc = lastBefore('time', ms.start, globalCmds);
      var tsig = tc ? tc.data : null;
      if (mi === 0) attrs.push('<divisions>' + TPQ + '</divisions>');
      if (mi === 0 || keyF + keyMode !== curKey) { attrs.push('<key><fifths>' + keyF + '</fifths><mode>' + keyMode + '</mode></key>'); curKey = keyF + keyMode; }
      var tKey = tsig ? tsig.beats + '/' + tsig.beatType : '4/4';
      if (mi === 0 || tKey !== curTime) { var tt = tsig || { beats: 4, beatType: 4 }; attrs.push('<time><beats>' + tt.beats + '</beats><beat-type>' + tt.beatType + '</beat-type></time>'); curTime = tKey; }
      if (mi === 0 && nst > 1) attrs.push('<staves>' + nst + '</staves>');
      staffData.forEach(function (sd) {
        var cc = lastBefore('clef', ms.start, sd.cmds);
        var cl = cc ? cc.data : (mi === 0 ? { sign: 'G', line: 2, oct: 0 } : null);
        if (mi === 0 && !cc) { // clave inicial: la primera que aparezca en el pentagrama antes de cualquier nota
          var fc = sd.cmds.filter(function (c) { return c.cmd === 'clef'; })[0];
          if (fc && fc.t <= ms.start + 0.5) cl = fc.data;
          else cl = guessClef(sd);
        }
        if (cl) {
          var code = cl.sign + cl.line + (cl.oct || 0);
          if (curClef[sd.no] !== code) {
            curClef[sd.no] = code; clefOct[sd.no] = cl.oct || 0;
            attrs.push('<clef' + (nst > 1 ? ' number="' + sd.no + '"' : '') + '><sign>' + cl.sign + '</sign>' + (cl.sign !== 'percussion' && cl.sign !== 'TAB' ? '<line>' + cl.line + '</line>' : '') + (cl.oct ? '<clef-octave-change>' + cl.oct + '</clef-octave-change>' : '') + '</clef>');
          }
        }
      });
      if (attrs.length) xml.push('      <attributes>' + attrs.join('') + '</attributes>');
      // tempo al comienzo del compás
      var tp = globalCmds.concat(staffData[0].cmds).filter(function (c) { return c.cmd === 'tempo' && c.t >= ms.start && c.t < ms.end && !tempoDone[c.t + ':' + (c.data.text || '')]; })[0];
      if (tp && pi === 0) {
        tempoDone[tp.t + ':' + (tp.data.text || '')] = 1;
        var dir = '      <direction placement="above"><direction-type>';
        if (tp.data.text) dir += '<words font-weight="bold">' + xesc(tp.data.text) + '</words>';
        dir += '</direction-type>';
        if (tp.data.bpm) {
          var uq = tp.data.unit ? tp.data.unit.ticks / TPQ : 1;
          dir = dir.replace('</direction-type>', (tp.data.text ? '</direction-type><direction-type>' : '') + '<metronome><beat-unit>' + (typeFromTicks(tp.data.unit ? tp.data.unit.ticks : TPQ) || 'quarter') + '</beat-unit>' + (tp.data.unit && tp.data.unit.dots ? '<beat-unit-dot/>' : '') + '<per-minute>' + tp.data.bpm + '</per-minute></metronome></direction-type>');
          dir += '<sound tempo="' + Math.round(tp.data.bpm * uq) + '"/>';
        }
        if (tp.data.text || tp.data.bpm) xml.push(dir + '</direction>');
      }
      // notas, pentagrama por pentagrama y voz por voz
      var pos = ms.start, mlen = ms.end - ms.start, wrote = false;
      staffData.forEach(function (sd) {
        var any = false;
        sd.voices.forEach(function (v) {
          var evs = v.events.filter(function (e) { return e.t >= ms.start - 0.5 && e.t < ms.end - 0.5; });
          if (!evs.length) return;
          if (pos > ms.start) xml.push('      <backup><duration>' + (pos - ms.start) + '</duration></backup>');
          pos = ms.start;
          var visible = false;
          evs.forEach(function (e) {
            if (e.t > pos + 0.5) { xml.push('      <forward><duration>' + (e.t - pos) + '</duration><voice>' + v.no + '</voice>' + (nst > 1 ? '<staff>' + sd.no + '</staff>' : '') + '</forward>'); pos = e.t; }
            if (e.t < pos - 0.5 && !e.grace) { warn('solape', 'Algunas notas de una misma voz se superponían y se omitieron.'); return; }
            // cambio de clave a mitad de compás
            if (v === sd.voices[0]) sd.cmds.forEach(function (c) {
              if (c.cmd === 'clef' && c.t > ms.start + 0.5 && c.t <= e.t + 0.5 && !c.done) {
                c.done = true;
                var code = c.data.sign + c.data.line + (c.data.oct || 0);
                if (curClef[sd.no] !== code) { curClef[sd.no] = code; clefOct[sd.no] = c.data.oct || 0; xml.push('      <attributes><clef' + (nst > 1 ? ' number="' + sd.no + '"' : '') + '><sign>' + c.data.sign + '</sign><line>' + c.data.line + '</line>' + (c.data.oct ? '<clef-octave-change>' + c.data.oct + '</clef-octave-change>' : '') + '</clef></attributes>'); }
              }
            });
            if (e.kind === 'space') { xml.push('      <forward><duration>' + e.ticks + '</duration><voice>' + v.no + '</voice>' + (nst > 1 ? '<staff>' + sd.no + '</staff>' : '') + '</forward>'); pos += e.ticks; return; }
            writeDirections(e, sd.no, nst, xml);
            writeNote(e, v.no, sd.no, nst, mlen, xml, -(clefOct[sd.no] || 0), 'P' + (pi + 1));
            if (e.kind !== 'space') visible = true;
            if (!e.grace) pos += e.ticks;
          });
          if (visible) any = true;
        });
        if (!any) {
          if (pos > ms.start) xml.push('      <backup><duration>' + (pos - ms.start) + '</duration></backup>');
          xml.push('      <note><rest measure="yes"/><duration>' + mlen + '</duration><voice>' + ((sd.no - 1) * 4 + 1) + '</voice>' + (nst > 1 ? '<staff>' + sd.no + '</staff>' : '') + '</note>');
          pos = ms.end;
        }
        wrote = true;
      });
      // barras derechas
      var re = globalCmds.filter(function (c) { return c.cmd === 'repeatEnd' && Math.abs(c.t - ms.end) < 1; })[0];
      var ee = globalCmds.filter(function (c) { return c.cmd === 'endingStop' && Math.abs(c.t - ms.end) < 1; })[0];
      var bc = globalCmds.concat(staffData[0].cmds).filter(function (c) { return c.cmd === 'bar' && Math.abs(c.t - ms.end) < 1; }).pop();
      var style = null, back = !!re;
      if (bc) {
        var bs = bc.data.style;
        if (/:\|/.test(bs) && /\|:/.test(bs) || /:\.\.:|:\|\.\|:/.test(bs)) back = true;
        else if (/:\|/.test(bs)) back = true;
        else if (bs === '|.') style = 'light-heavy';
        else if (bs === '||') style = 'light-light';
        else if (bs === '.|') style = 'heavy-light';
        else if (bs === '!' ) style = 'dashed';
      }
      if (back || ee || style) {
        xml.push('      <barline location="right">' + (back ? '<bar-style>light-heavy</bar-style>' : style ? '<bar-style>' + style + '</bar-style>' : '') + (ee ? '<ending number="' + ee.n + '" type="' + (back ? 'stop' : 'discontinue') + '"/>' : '') + (back ? '<repeat direction="backward"/>' : '') + '</barline>');
      }
      // repetición que empieza en el compás siguiente con \bar ":..:"
      if (bc && (/\|:/.test(bc.data.style) || /:\.\.:/.test(bc.data.style)) && measures[mi + 1]) globalCmds.push({ t: ms.end, cmd: 'repeatStart' });
      xml.push('    </measure>');
    });
  }
  function guessClef(sd) { // sin \clef: sol o fa según la altura media (o percusión)
    if (sd.staff.perc || sd.voices.some(function (v) { return v.events.some(function (e) { return e.pitches.some(function (p) { return p.drum; }); }); })) return { sign: 'percussion', line: 0, oct: 0 };
    var sum = 0, n = 0;
    sd.voices.forEach(function (v) { v.events.forEach(function (e) { e.pitches.forEach(function (p) { sum += p.oct * 7 + p.step; n++; }); }); });
    if (n && sum / n < 4 * 7) return { sign: 'F', line: 4, oct: 0 };
    return { sign: 'G', line: 2, oct: 0 };
  }
  function typeFromTicks(t) {
    for (var k = 0; k < TYPES.length; k++) { var b = TYPE_Q[TYPES[k]] * TPQ; if (Math.abs(b - t) < 1 || Math.abs(b * 1.5 - t) < 1) return TYPES[k]; }
    return null;
  }
  // divide un evento en trozos que caben en cada compás y tienen figura
  function pieces(e, measures, warn) {
    if (e.grace) {
      var ty = typeOfEvent(e) || { type: 'eighth', dots: 0 };
      return [Object.assign({}, e, { dispType: ty.type, dispDots: ty.dots })];
    }
    if (e.kind === 'mrest') {
      var out0 = [], t = e.t, endT = e.t + e.ticks;
      measures.forEach(function (ms) { if (ms.start >= t - 0.5 && ms.start < endT - 0.5) out0.push(Object.assign({}, e, { t: ms.start, ticks: ms.end - ms.start, measureRest: true })); });
      if (!out0.length) out0.push(Object.assign({}, e, { measureRest: true }));
      return out0;
    }
    var segs = [], a = e.t, b = e.t + e.ticks;
    measures.forEach(function (ms) {
      var s = Math.max(a, ms.start), en = Math.min(b, ms.end);
      if (en - s > 0.5) segs.push([s, en]);
    });
    if (!segs.length) segs.push([a, b]);
    var f = e.tup ? e.tup.normal / e.tup.actual : 1;
    var ty0 = typeOfEvent(e);
    var out = [];
    segs.forEach(function (sg, si) {
      var len = sg[1] - sg[0];
      var parts;
      if (segs.length === 1 && ty0 && !e.scaled) parts = [{ type: ty0.type, dots: ty0.dots, ticks: len }];
      else parts = splitDisplay(len, f);
      var t = sg[0];
      parts.forEach(function (pp, k) {
        var first = si === 0 && k === 0, last = si === segs.length - 1 && k === parts.length - 1;
        var x = Object.assign({}, e, { t: t, ticks: pp.ticks, dispType: pp.type, dispDots: pp.dots });
        x.pitches = e.pitches.map(function (p) {
          var q = Object.assign({}, p);
          if (!first) q.tieStop = true;
          if (!last) q.tie = true;
          return q;
        });
        if (!first) { x.lyrics = null; x.slurStart = 0; x.dyn = null; x.wedge = null; x.words = null; x.tupStart = false; x.artic = null; x.finger = null; }
        if (!last) { x.slurStop = 0; x.tupStop = false; x.fermata = false; }
        out.push(x);
        t += pp.ticks;
      });
    });
    if (out.length > 1 && e.kind === 'note' && segs.length === 1 && !e.scaled) warn('dividida', 'Algunas duraciones no tienen una sola figura y se escribieron como notas ligadas.');
    return out;
  }
  var DYN_XML = ['p', 'pp', 'ppp', 'pppp', 'ppppp', 'f', 'ff', 'fff', 'ffff', 'fffff', 'mp', 'mf', 'sf', 'sfp', 'sfpp', 'fp', 'rf', 'rfz', 'sfz', 'sffz', 'fz', 'n', 'pf', 'sfzp'];
  function writeDirections(e, staffNo, nst, xml) {
    var st = nst > 1 ? '<staff>' + staffNo + '</staff>' : '';
    (e.dyn || []).forEach(function (d) {
      var inner = DYN_XML.indexOf(d) >= 0 ? '<' + d + '/>' : '<other-dynamics>' + xesc(d) + '</other-dynamics>';
      xml.push('      <direction placement="below"><direction-type><dynamics>' + inner + '</dynamics></direction-type>' + st + '</direction>');
    });
    (e.wedge || []).forEach(function (w) {
      xml.push('      <direction placement="below"><direction-type><wedge type="' + w + '"/></direction-type>' + st + '</direction>');
    });
    (e.words || []).forEach(function (w) {
      xml.push('      <direction placement="above"><direction-type><words>' + xesc(w) + '</words></direction-type>' + st + '</direction>');
    });
  }
  function writeNote(e, voice, staffNo, nst, mlen, xml, octShift, partId) {
    var st = nst > 1 ? '<staff>' + staffNo + '</staff>' : '';
    var tm = e.tup && !e.measureRest ? '<time-modification><actual-notes>' + e.tup.actual + '</actual-notes><normal-notes>' + e.tup.normal + '</normal-notes></time-modification>' : '';
    var typ = e.measureRest ? '' : '<type>' + (e.dispType || 'quarter') + '</type>' + new Array((e.dispDots || 0) + 1).join('<dot/>');
    if (e.kind === 'rest' || e.kind === 'mrest' || !e.pitches.length) {
      xml.push('      <note>' + (e.grace ? '<grace/>' : '') + '<rest' + (e.measureRest ? ' measure="yes"' : '') + '/>' + (e.grace ? '' : '<duration>' + e.ticks + '</duration>') + '<voice>' + voice + '</voice>' + typ + tm + st + notationsXml(e, null, true) + '</note>');
      return;
    }
    e.pitches.forEach(function (p, i) {
      var s = '      <note>';
      if (e.grace) s += '<grace' + (e.grace === 'short' ? ' slash="yes"' : '') + '/>';
      if (i > 0) s += '<chord/>';
      if (p.drum) s += '<unpitched><display-step>' + 'CDEFGAB'.charAt(p.step) + '</display-step><display-octave>' + p.oct + '</display-octave></unpitched>';
      else s += '<pitch><step>' + 'CDEFGAB'.charAt(p.step) + '</step>' + (p.alter ? '<alter>' + p.alter + '</alter>' : '') + '<octave>' + (p.oct + (octShift || 0)) + '</octave></pitch>';
      if (!e.grace) s += '<duration>' + e.ticks + '</duration>';
      if (p.tieStop) s += '<tie type="stop"/>';
      if (p.tie) s += '<tie type="start"/>';
      if (p.drum && partId) s += '<instrument id="' + partId + '-I' + (p.drum.midi + 1) + '"/>';
      s += '<voice>' + voice + '</voice>' + typ;
      var acc = { '-2': 'flat-flat', '-1': 'flat', '1': 'sharp', '2': 'double-sharp' }[String(p.alter || 0)];
      if (p.forceAcc && !p.drum) s += '<accidental>' + (acc || 'natural') + '</accidental>';
      s += tm + (p.drum && p.drum.head !== 'normal' ? '<notehead>' + DRUMS.headToMusicXML(p.drum.head) + '</notehead>' : '') + st + notationsXml(e, p, i === 0);
      if (i === 0) (e.lyrics || []).forEach(function (l) {
        s += '<lyric number="' + l.n + '"><syllabic>' + l.syllabic + '</syllabic><text>' + xesc(l.text) + '</text>' + (l.extend ? '<extend/>' : '') + '</lyric>';
      });
      s += '</note>';
      xml.push(s);
    });
  }
  function notationsXml(e, p, first) {
    var n = '';
    if (p) { if (p.tieStop) n += '<tied type="stop"/>'; if (p.tie) n += '<tied type="start"/>'; }
    if (first) {
      if (e.slurStop) n += '<slur type="stop" number="1"/>';
      if (e.slurStart) n += '<slur type="start" number="1"/>';
      if (e.tup && e.tupStart) n += '<tuplet type="start" bracket="yes"/>';
      if (e.tup && e.tupStop) n += '<tuplet type="stop"/>';
      var art = (e.artic || []).map(function (a) { return '<' + a + '/>'; }).join('');
      if (art) n += '<articulations>' + art + '</articulations>';
      if (e.orn) n += '<ornaments><' + e.orn + '/></ornaments>';
      if (e.fermata) n += '<fermata type="upright"/>';
      if (e.arpeggio) n += '<arpeggiate/>';
    }
    var fg = p && p.finger ? p.finger : (first && e.finger && e.finger.length && e.pitches.length === 1 ? e.finger[0] : null);
    if (fg) n += '<technical><fingering>' + xesc(fg) + '</fingering></technical>';
    return n ? '<notations>' + n + '</notations>' : '';
  }

  return { fromScore: fromScore, toMusicXML: toMusicXML, durFromQ: durFromQ, _tokenize: tokenize };
})();
