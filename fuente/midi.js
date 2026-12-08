/* MIDI y audio para el Transcriptor musical braille. Sin dependencias (el MP3 usa lamejs desde cdnjs, si hay conexión).
   MIDI.fromScore(score, opts)  → Uint8Array (archivo MIDI estándar, formato 1)
   MIDI.toMusicXML(bytes, opts) → { xml, warnings, title }
   MIDI.events(score, opts)     → { notes: [{ t, d, midi, vel, ch, drum }], seconds, tempo } (tiempos en segundos)
   MIDI.renderAudio(score, opts) → Promise<AudioBuffer>;  MIDI.wav(buffer) → Blob;  MIDI.mp3(buffer) → Promise<Blob> */
var MIDI = (function () {
  'use strict';
  var PPQ = 480;
  var SEMI = [0, 2, 4, 5, 7, 9, 11];
  var DYN_VEL = { pppp: 20, ppp: 28, pp: 38, p: 52, mp: 66, mf: 80, f: 96, ff: 110, fff: 120, ffff: 127, sf: 110, sfz: 112, fz: 110, fp: 96, rfz: 110 };

  function programFor(name, perc) {
    var n = String(name || '').toLowerCase();
    if (perc) return 0;
    var map = [[/piano|teclado/, 0], [/clave|cembalo|harpsichord/, 6], [/órgano|organo|organ/, 19], [/guitarra el[eé]ctrica|electric guitar/, 27], [/guitar/, 24], [/bajo el[eé]ctrico|electric bass|bass guitar/, 33], [/bajo ac[uú]stico|acoustic bass/, 32],
      [/violonchelo|violoncello|cello/, 42], [/viola/, 41], [/viol[ií]n|violin/, 40], [/contrabajo|double bass|contrabass/, 43], [/arpa|harp/, 46],
      [/trompeta|trumpet/, 56], [/tromb[oó]n|trombone/, 57], [/tuba/, 58], [/corno|trompa|horn/, 60], [/saxo/, 65], [/oboe/, 68], [/fagot|bassoon/, 70], [/clarinete|clarinet/, 71],
      [/flauta dulce|recorder/, 74], [/flauta|flute/, 73], [/soprano|alto|contralto|tenor|bajo|bass|baritono|barítono|voz|voice|coro|choir|canto/, 52], [/xil[oó]fono|xylophone/, 13], [/marimba/, 12], [/vibr[aá]fono/, 11], [/acorde[oó]n|accordion/, 21], [/arm[oó]nica|harmonica/, 22]];
    for (var i = 0; i < map.length; i++) if (map[i][0].test(n)) return map[i][1];
    return 0;
  }

  // ---------------------------------------------------------------- partitura → lista de notas (en tics de PPQ)
  function collect(score, opts) {
    opts = opts || {};
    var parts = [], tempoMap = [], timeSigs = [], keySigs = [], lyrics = [];
    var main = score.parts[0];
    if (!main) return { parts: [], tempoMap: [{ t: 0, bpm: 100 }], timeSigs: [], keySigs: [], end: 0, lyrics: [] };
    // comienzo de cada compás (por la primera parte)
    var mStart = [], t = 0;
    main.measures.forEach(function (m, mi) {
      mStart.push(t);
      var len = m.time ? m.time.beats * 4 / m.time.type : (m.length || 4);
      if (mi === 0 && m.implicit && m.length) len = m.length; // anacrusa
      t += Math.round(len * PPQ);
      if (m.time && mi === 0 && len < m.time.beats * 4 / m.time.type) {
        // anacrusa: un compás corto con su propia indicación (así lo leen MuseScore y este transcriptor)
        var dd = m.time.type, nn = len * dd / 4;
        while (Math.round(nn) !== nn && dd < 64) { dd *= 2; nn = len * dd / 4; }
        timeSigs.push({ t: 0, n: Math.round(nn), d: dd }); timeSigs.push({ t: Math.round(len * PPQ), n: m.time.beats, d: m.time.type });
      } else if (m.time && (mi === 0 || m.timeChange)) timeSigs.push({ t: mStart[mi], n: m.time.beats, d: m.time.type });
      if (mi === 0 || (m.keyChange !== null && m.keyChange !== undefined)) keySigs.push({ t: mStart[mi], fifths: typeof m.key === 'number' ? m.key : 0, minor: m.mode === 'minor' });
      (m.tempos || []).forEach(function (tp) {
        var uq = { whole: 4, half: 2, quarter: 1, eighth: 0.5, '16th': 0.25 }[tp.unit] || 1;
        if (tp.dot) uq *= 1.5;
        tempoMap.push({ t: mStart[mi] + Math.round((tp.at || 0) * PPQ / (m.divisions || 1)), bpm: (parseFloat(tp.bpm) || 100) * uq });
      });
    });
    var end = t;
    timeSigs.sort(function (a, b) { return a.t - b.t; });
    if (!tempoMap.length || tempoMap[0].t > 0) tempoMap.unshift({ t: 0, bpm: opts.bpm || 100 });
    if (opts.bpm) tempoMap = [{ t: 0, bpm: opts.bpm }];
    var chUsed = 0;
    score.parts.forEach(function (p, pi) {
      var perc = !!p.percussion;
      var ch = perc ? 9 : (chUsed === 9 ? ++chUsed : chUsed) % 16;
      if (!perc) chUsed++;
      var notes = [], open = {}, vel = 80;
      // octava de las claves (guitarra, tenor): el modelo guarda la altura escrita
      var clefOct = {};
      p.measures.forEach(function (m, mi) {
        (m.clefChanges || []).forEach(function (c) { if (!c.at) clefOct[c.staff] = c.oct || 0; });
        var base = mStart[mi] !== undefined ? mStart[mi] : end, div = m.divisions || 1;
        var evs = m.events.slice().sort(function (a, b) { return a.onset - b.onset; });
        evs.forEach(function (e) {
          (e.dyn || []).forEach(function (d) { if (d.text && DYN_VEL[d.text]) vel = DYN_VEL[d.text]; });
          if (e.kind !== 'note') return;
          var on = base + Math.round(e.onset * PPQ / div), du = Math.round((e.q || 0) * PPQ);
          if (e.grace) { du = Math.round(PPQ / 8); on = Math.max(0, on - du); }
          var accent = (e.artic || []).some(function (a) { return a === 'accent' || a === 'strong-accent'; });
          var stacc = (e.artic || []).some(function (a) { return /staccat/.test(a); });
          e.pitches.forEach(function (q) {
            var key;
            if (perc || q.unpitched) key = (q.midi !== undefined && q.midi !== null) ? q.midi : DRUMS.of(q).midi;
            else key = (q.oct + 1) * 12 + SEMI[q.step] + (q.alter || 0) + 12 * (clefOct[e.staff || 1] || 0);
            var id = e.staff + ':' + key;
            if (q.tieStop && open[id]) { open[id].d = on + du - open[id].t; if (!q.tieStart) delete open[id]; return; }
            var n = { t: on, d: du, midi: key, vel: Math.min(127, vel + (accent ? 20 : 0)), ch: ch, drum: perc || !!q.unpitched };
            notes.push(n);
            if (q.tieStart) open[id] = n;
          });
          if (e.lyric && pi === 0) lyrics.push({ t: on, text: e.lyric.text + (e.lyric.syllabic === 'begin' || e.lyric.syllabic === 'middle' ? '-' : ' ') });
        });
      });
      var prog = programFor(p.name, perc);
      if (!perc && prog === 0 && !/piano|teclado/i.test(p.name || '') && clefOct[1] === -1) prog = 24; // clave de sol con 8 sin instrumento conocido: guitarra
      parts.push({ name: p.name || (perc ? 'Batería' : 'Parte ' + (pi + 1)), ch: ch, program: prog, notes: notes, perc: perc });
    });
    return { parts: parts, tempoMap: tempoMap, timeSigs: timeSigs, keySigs: keySigs, end: end, lyrics: lyrics };
  }

  // ---------------------------------------------------------------- escritura del archivo MIDI
  function vlq(n) { var b = [n & 127]; n >>= 7; while (n > 0) { b.unshift((n & 127) | 128); n >>= 7; } return b; }
  function str(s) { var u = unescape(encodeURIComponent(String(s))), a = []; for (var i = 0; i < u.length; i++) a.push(u.charCodeAt(i) & 255); return a; }
  function track(events, endT) { // events: [{ t, data: [] }]
    events.sort(function (a, b) { return a.t - b.t || (a.order || 0) - (b.order || 0); });
    var out = [], last = 0;
    events.forEach(function (e) { out = out.concat(vlq(Math.max(0, e.t - last)), e.data); last = Math.max(last, e.t); });
    out = out.concat(vlq(Math.max(0, (endT || 0) - last)), [0xFF, 0x2F, 0]);
    var len = out.length;
    return [0x4D, 0x54, 0x72, 0x6B, (len >>> 24) & 255, (len >>> 16) & 255, (len >>> 8) & 255, len & 255].concat(out);
  }
  function fromScore(score, opts) {
    opts = opts || {};
    var C = collect(score, opts), tracks = [];
    var ev = [];
    if (score.title) ev.push({ t: 0, data: [0xFF, 0x03].concat(vlq(str(score.title).length), str(score.title)) });
    if (score.composer) ev.push({ t: 0, data: [0xFF, 0x02].concat(vlq(str(score.composer).length), str(score.composer)) });
    C.tempoMap.forEach(function (tp) { var us = Math.round(60000000 / tp.bpm); ev.push({ t: tp.t, data: [0xFF, 0x51, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255] }); });
    C.timeSigs.forEach(function (ts) { ev.push({ t: ts.t, data: [0xFF, 0x58, 4, ts.n, Math.round(Math.log(ts.d) / Math.LN2), 24, 8] }); });
    C.keySigs.forEach(function (ks) { ev.push({ t: ks.t, data: [0xFF, 0x59, 2, ks.fifths & 255, ks.minor ? 1 : 0] }); });
    C.lyrics.forEach(function (l) { ev.push({ t: l.t, data: [0xFF, 0x05].concat(vlq(str(l.text).length), str(l.text)) }); });
    tracks.push(track(ev, C.end));
    C.parts.forEach(function (p) {
      var e2 = [{ t: 0, data: [0xFF, 0x03].concat(vlq(str(p.name).length), str(p.name)) }];
      if (!p.perc) e2.push({ t: 0, data: [0xC0 | p.ch, p.program] });
      p.notes.forEach(function (n) {
        e2.push({ t: n.t, data: [0x90 | n.ch, n.midi & 127, Math.max(1, n.vel)], order: 1 });
        e2.push({ t: n.t + Math.max(1, n.d - 2), data: [0x80 | n.ch, n.midi & 127, 64], order: 0 });
      });
      tracks.push(track(e2, C.end));
    });
    var head = [0x4D, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, (tracks.length >> 8) & 255, tracks.length & 255, (PPQ >> 8) & 255, PPQ & 255];
    var all = head; tracks.forEach(function (t) { all = all.concat(t); });
    return new Uint8Array(all);
  }

  // tics → segundos con el mapa de tempos
  function secondsOf(tempoMap) {
    return function (t) {
      var s = 0, prevT = 0, bpm = tempoMap[0].bpm;
      for (var i = 1; i < tempoMap.length && tempoMap[i].t < t; i++) { s += (tempoMap[i].t - prevT) / PPQ * 60 / bpm; prevT = tempoMap[i].t; bpm = tempoMap[i].bpm; }
      return s + (t - prevT) / PPQ * 60 / bpm;
    };
  }
  function events(score, opts) {
    var C = collect(score, opts), sec = secondsOf(C.tempoMap), notes = [];
    C.parts.forEach(function (p) { p.notes.forEach(function (n) { var a = sec(n.t); notes.push({ t: a, d: Math.max(0.05, sec(n.t + n.d) - a), midi: n.midi, vel: n.vel, ch: n.ch, drum: n.drum, program: p.program }); }); });
    return { notes: notes, seconds: sec(C.end), tempo: C.tempoMap[0].bpm };
  }

  // ---------------------------------------------------------------- lectura de un archivo MIDI
  function parseSMF(bytes) {
    var b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), p = 0;
    function u32() { var v = (b[p] << 24 | b[p + 1] << 16 | b[p + 2] << 8 | b[p + 3]) >>> 0; p += 4; return v; }
    function u16() { var v = b[p] << 8 | b[p + 1]; p += 2; return v; }
    function rvlq() { var v = 0, c; do { c = b[p++]; v = (v << 7) | (c & 127); } while (c & 128 && p < b.length); return v; }
    function tag() { var s = String.fromCharCode(b[p], b[p + 1], b[p + 2], b[p + 3]); p += 4; return s; }
    // RIFF (.rmi)
    if (tag() === 'RIFF') { p = 12; while (p < b.length && tag() !== 'data') { var l0 = b[p] | b[p + 1] << 8 | b[p + 2] << 16 | b[p + 3] << 24; p += 4 + l0; } p += 4; if (tag() !== 'MThd') throw new Error('No es un archivo MIDI.'); }
    else { p = 0; if (tag() !== 'MThd') throw new Error('No es un archivo MIDI.'); }
    var hl = u32(), format = u16(), ntr = u16(), div = u16(); p += hl - 6;
    if (div & 0x8000) throw new Error('Este archivo MIDI usa tiempo SMPTE, que no se puede convertir a partitura.');
    var tracks = [];
    for (var k = 0; k < ntr && p < b.length; k++) {
      var tg = tag(), len = u32(), end = Math.min(b.length, p + len);
      if (tg !== 'MTrk') { p = end; continue; }
      var t = 0, run = 0, evs = [], name = '', trEnd = 0;
      while (p < end) {
        t += rvlq();
        var st = b[p];
        if (st & 128) { p++; if (st < 0xF0) run = st; } else st = run;
        var type = st & 0xF0, ch = st & 15;
        if (st === 0xFF) { var mt = b[p++], ml = rvlq(); if (ml < 0 || p + ml > end) { p = end; break; } var data = b.subarray(p, p + ml); p += ml; evs.push({ t: t, meta: mt, data: data }); if (mt === 3 && !name) name = dec(data); if (mt === 0x2F) trEnd = t; }
        else if (st === 0xF0 || st === 0xF7) { var sl = rvlq(); if (sl < 0 || p + sl > end) { p = end; break; } p += sl; }
        else if (type === 0xC0 || type === 0xD0) { evs.push({ t: t, type: type, ch: ch, a: b[p++] }); }
        else { evs.push({ t: t, type: type, ch: ch, a: b[p++], b: b[p++] }); }
      }
      p = end;
      tracks.push({ evs: evs, name: name, end: trEnd });
    }
    return { format: format, div: div, tracks: tracks };
  }
  function dec(data) { var s = ''; for (var i = 0; i < data.length; i++) s += String.fromCharCode(data[i]); try { return decodeURIComponent(escape(s)); } catch (e) { return s; } }

  function toMusicXML(bytes, opts) {
    opts = opts || {};
    var warnings = [], seen = {};
    function warn(m) { if (!seen[m]) { seen[m] = 1; warnings.push({ msg: m }); } }
    var S = parseSMF(bytes), D = S.div;
    var tempo = null, times = [], keys = [], title = '', lyr = [];
    var groups = {}; // una parte por pista y canal
    var order = [];
    S.tracks.forEach(function (tr, ti) {
      var on = {}, prog = {};
      tr.evs.forEach(function (e) {
        if (e.meta !== undefined) {
          if (e.meta === 0x51 && e.data.length >= 3 && tempo === null) tempo = 60000000 / (e.data[0] << 16 | e.data[1] << 8 | e.data[2]);
          else if (e.meta === 0x58) times.push({ t: e.t, n: e.data[0], d: Math.pow(2, e.data[1]) });
          else if (e.meta === 0x59) keys.push({ t: e.t, fifths: e.data[0] > 127 ? e.data[0] - 256 : e.data[0], minor: e.data[1] === 1 });
          else if (e.meta === 0x03 && ti === 0 && !title && S.tracks.length > 1) title = dec(e.data);
          else if (e.meta === 0x05 || (e.meta === 0x01 && /^[\/\\]?[^\s@%]/.test(dec(e.data)) && false)) lyr.push({ t: e.t, text: dec(e.data) });
          return;
        }
        if (e.type === 0xC0) { prog[e.ch] = e.a; return; }
        var key = ti + ':' + e.ch;
        if (e.type === 0x90 && e.b > 0) {
          if (!groups[key]) { groups[key] = { name: tr.name, ch: e.ch, notes: [], program: prog[e.ch] || 0 }; order.push(key); }
          (on[e.ch + ':' + e.a] = on[e.ch + ':' + e.a] || []).push({ t: e.t, vel: e.b });
        } else if (e.type === 0x80 || (e.type === 0x90 && e.b === 0)) {
          var lst = on[e.ch + ':' + e.a];
          if (lst && lst.length) { var o = lst.shift(); groups[key].notes.push({ t: o.t, d: Math.max(1, e.t - o.t), midi: e.a, vel: o.vel }); }
        }
      });
    });
    if (!order.length) throw new Error('El archivo MIDI no tiene notas.');
    tempo = tempo || 120;
    // indicaciones de compás (la última de cada momento)
    var tmap = {}; times.forEach(function (x) { tmap[x.t] = x; });
    times = Object.keys(tmap).map(function (k) { return tmap[k]; }).sort(function (a, b) { return a.t - b.t; });
    if (!times.length || times[0].t > 0) times.unshift({ t: 0, n: 4, d: 4 });
    var pickupT = 0;
    if (times.length > 1) { var A = times[0], B = times[1], lenA = A.n * 4 * D / A.d; if (B.t === Math.round(lenA) && lenA < B.n * 4 * D / B.d) { pickupT = B.t; times.shift(); times[0] = { t: 0, n: B.n, d: B.d, from: B.t }; } }
    var ts0 = times[0];
    var key0 = keys[0] || { fifths: 0, minor: false };
    if (!keys.length) {
      // tonalidad probable por las notas (la armadura que deja menos alteraciones)
      var hist = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
      order.forEach(function (k) { if (groups[k].ch !== 9) groups[k].notes.forEach(function (n) { hist[n.midi % 12] += n.d; }); });
      var best = 0, bs = -1;
      for (var f = -6; f <= 6; f++) { var tonic = ((f * 7) % 12 + 12) % 12, sc = 0; [0, 2, 4, 5, 7, 9, 11].forEach(function (iv) { sc += hist[(tonic + iv) % 12]; }); if (sc > bs) { bs = sc; best = f; } }
      key0 = { fifths: best, minor: false };
    }
    // cuantización: la rejilla más fina que explique las notas (semicorcheas o tresillos)
    var grid16 = D / 4, grid12 = D / 3, grid24 = D / 6;
    function q(t, g) { return Math.round(t / g) * g; }
    var all = []; order.forEach(function (k) { all = all.concat(groups[k].notes); });
    var err16 = 0, err12 = 0;
    all.forEach(function (n) { err16 += Math.abs(n.t - q(n.t, grid16)); err12 += Math.abs(n.t - q(n.t, grid12)); });
    // notas de adorno: muy cortas y pegadas a la nota siguiente del mismo instrumento
    order.forEach(function (k) {
      var ns = groups[k].notes.slice().sort(function (a, b) { return a.t - b.t; });
      ns.forEach(function (n, i) {
        if (n.d > D / 8) return;
        var nx = ns.filter(function (m) { return m.t > n.t && m.t - (n.t + n.d) <= D / 16 && m.t - n.t <= D / 6; })[0];
        if (nx && nx.d > n.d * 2) { n.grace = true; n.main = nx; }
      });
      groups[k].graces = groups[k].notes.filter(function (n) { return n.grace; });
      groups[k].notes = groups[k].notes.filter(function (n) { return !n.grace; });
    });
    all = []; order.forEach(function (k) { all = all.concat(groups[k].notes); });
    // cada comienzo y cada final se ajusta a la rejilla más cercana: semicorcheas, o tresillos de corchea o de semicorchea
    var unit = D / 12, maxErr = 0, trips = 0;
    function snap(t) {
      var best = null;
      [D / 4, D / 3, D / 6].forEach(function (g, gi) { var v = q(t, g), e = Math.abs(v - t); if (!best || e < best.e - D / 96) best = { v: v, e: e, trip: gi > 0 && v % (D / 4) !== 0 }; });
      if (best.trip) trips++;
      maxErr = Math.max(maxErr, best.e);
      return best.v;
    }
    all.forEach(function (n) { var a = snap(n.t), e2 = snap(n.t + n.d); n.qt = a; n.qd = Math.max(D / 4 > e2 - a && e2 - a > 0 ? e2 - a : D / 4, e2 - a); });
    if (trips) warn('Hay notas en tresillo; revise esos compases.');
    if (maxErr > D / 16) warn('El MIDI parece tocado a mano (no está ajustado a una rejilla); el ritmo se aproximó a semicorcheas y puede necesitar correcciones.');
    var lastEnd = 0; all.forEach(function (n) { lastEnd = Math.max(lastEnd, n.qt + n.qd); });
    S.tracks.forEach(function (tr) { if (tr.end > lastEnd && tr.end - lastEnd < D * 64) lastEnd = tr.end; });
    // compases
    var meas = [], tt = 0, shown = null, guard = 0;
    if (pickupT) { meas.push({ start: 0, len: pickupT, sig: ts0, pickup: true }); tt = pickupT; shown = ts0; }
    while (tt < lastEnd - unit / 2 && guard++ < 10000) {
      var sig = times.filter(function (x) { return (x.from !== undefined ? x.from : x.t) <= tt; }).pop() || ts0;
      var ln = Math.round(sig.n * 4 * D / sig.d);
      var nx = times.filter(function (x) { return x.t > tt && x.t < tt + ln; })[0];
      if (nx) ln = nx.t - tt;
      meas.push({ start: tt, len: ln, sig: sig, change: !shown || shown.n !== sig.n || shown.d !== sig.d });
      shown = sig; tt += ln;
    }
    if (!meas.length) meas.push({ start: 0, len: Math.round(ts0.n * 4 * D / ts0.d), sig: ts0, change: true });
    meas[0].change = true;
    var nMeas = meas.length;

    // ---------- partes: piano en dos pentagramas; voces sin solaparse
    var DIV = 12; // divisiones por negra en el MusicXML (admite semicorcheas y tresillos)
    function toDiv(t) { return Math.round(t * DIV / D); }
    var partsOut = [];
    order.forEach(function (k) {
      var g = groups[k], perc = g.ch === 9;
      var name = g.name || (perc ? 'Batería' : GM_NAMES[g.program] || 'Parte');
      var piano = !perc && (g.program <= 7 || /piano/i.test(name));
      var lo = 127, hi = 0; g.notes.forEach(function (n) { lo = Math.min(lo, n.midi); hi = Math.max(hi, n.midi); });
      var staves = piano && lo < 57 && hi > 64 ? 2 : 1;
      // tenor y guitarra se escriben una octava más arriba de como suenan (clave de sol con 8)
      var bassOct = !perc && staves === 1 && g.program >= 32 && g.program <= 39;
      var octClef = !perc && staves === 1 && ((/tenor/i.test(name) && !/baj|bass/i.test(name)) || (g.program >= 24 && g.program <= 39));
      if (octClef) g.notes.forEach(function (n) { n.midi += 12; });
      var byStaff = [[], []];
      g.notes.forEach(function (n) { byStaff[staves === 2 && n.midi < 60 ? 1 : 0].push(n); });
      var stv = byStaff.slice(0, staves).map(function (ns, si) {
        // acordes (mismo comienzo y fin) y voces (sin solaparse)
        ns.sort(function (a, b) { return a.qt - b.qt || b.midi - a.midi; });
        var chords = [];
        ns.forEach(function (n) { var c = chords.filter(function (x) { return x.t === n.qt && x.d === n.qd; })[0]; if (c) c.notes.push(n); else chords.push({ t: n.qt, d: n.qd, notes: [n] }); });
        (g.graces || []).forEach(function (gn) { var c = chords.filter(function (x) { return x.notes.indexOf(gn.main) >= 0; })[0]; if (c) (c.graces = c.graces || []).push(gn); });
        var voices = [];
        chords.forEach(function (c) {
          var v = voices.filter(function (vv) { return vv.end <= c.t; })[0];
          if (!v) { if (voices.length >= 4) { var vv2 = voices.slice().sort(function (a, b) { return a.end - b.end; })[0]; c.d = Math.max(unit, Math.min(c.d, c.t + c.d - vv2.end)); c.t = Math.max(c.t, vv2.end); v = vv2; warn('Hay más de cuatro voces superpuestas; algunas notas se acortaron.'); } else { v = { chords: [], end: 0 }; voices.push(v); } }
          v.chords.push(c); v.end = c.t + c.d;
        });
        var avg = 0, cnt = 0; ns.forEach(function (n) { avg += n.midi; cnt++; });
        avg = cnt ? avg / cnt : 60;
        var clef = perc ? { sign: 'percussion' } : bassOct ? { sign: 'F', line: 4, oct: -1 } : octClef ? { sign: 'G', line: 2, oct: -1 } : staves === 2 ? (si === 0 ? { sign: 'G', line: 2 } : { sign: 'F', line: 4 }) : avg < 55 ? { sign: 'F', line: 4 } : { sign: 'G', line: 2 };
        return { voices: voices, clef: clef };
      });
      partsOut.push({ name: name, perc: perc, staves: stv, program: g.program, ch: g.ch });
    });

    // ---------- MusicXML
    var X = [];
    X.push('<?xml version="1.0" encoding="UTF-8" standalone="no"?>');
    X.push('<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">');
    X.push('<score-partwise version="4.0">');
    title = title || opts.title || '';
    if (title) X.push('  <work><work-title>' + esc(title) + '</work-title></work>');
    X.push('  <identification><encoding><software>Transcriptor musical braille (MIDI)</software></encoding></identification>');
    X.push('  <part-list>');
    partsOut.forEach(function (p, pi) {
      var ins = '', mid = '';
      if (p.perc) {
        var used = {};
        p.staves.forEach(function (s) { s.voices.forEach(function (v) { v.chords.forEach(function (c) { c.notes.forEach(function (n) { used[n.midi] = 1; }); }); }); });
        Object.keys(used).forEach(function (m) { var d = DRUMS.byMidi(+m); var id = 'P' + (pi + 1) + '-I' + (+m + 1); ins += '<score-instrument id="' + id + '"><instrument-name>' + esc(d ? d.name : 'Percusión ' + m) + '</instrument-name></score-instrument>'; mid += '<midi-instrument id="' + id + '"><midi-channel>10</midi-channel><midi-unpitched>' + (+m + 1) + '</midi-unpitched></midi-instrument>'; });
      }
      X.push('    <score-part id="P' + (pi + 1) + '"><part-name>' + esc(p.name) + '</part-name>' + ins + mid + '</score-part>');
    });
    X.push('  </part-list>');
    var SPELL_SHARP = [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0], [3, 0], [3, 1], [4, 0], [4, 1], [5, 0], [5, 1], [6, 0]];
    var SPELL_FLAT = [[0, 0], [1, -1], [1, 0], [2, -1], [2, 0], [3, 0], [4, -1], [4, 0], [5, -1], [5, 0], [6, -1], [6, 0]];
    var SPELL_C = [[0, 0], [0, 1], [1, 0], [2, -1], [2, 0], [3, 0], [3, 1], [4, 0], [4, 1], [5, 0], [6, -1], [6, 0]];
    var spell = key0.fifths > 0 ? SPELL_SHARP : key0.fifths < 0 ? SPELL_FLAT : SPELL_C;
    var TY = [[48, 'whole', 0], [36, 'half', 1], [24, 'half', 0], [18, 'quarter', 1], [12, 'quarter', 0], [9, 'eighth', 1], [6, 'eighth', 0], [3, '16th', 0]];
    var TT = [[16, 'half'], [8, 'quarter'], [4, 'eighth'], [2, '16th']]; // tresillos (3 en el tiempo de 2), en divisiones de 12 por negra
    function pieces(len, at) { // figuras que suman len (en divisiones), empezando en at
      var out = [], left = len, pos = at;
      while (left > 0) {
        var ok = TY.filter(function (x) { return x[0] <= left; })[0];
        if (ok && left % 3 === 0) { out.push({ len: ok[0], type: ok[1], dots: ok[2] }); left -= ok[0]; pos += ok[0]; continue; }
        var tt = TT.filter(function (x) { return x[0] <= left; })[0];
        if (!tt) { out.push({ len: left, type: '16th', dots: 0 }); break; }
        out.push({ len: tt[0], type: tt[1], dots: 0, trip: true }); left -= tt[0]; pos += tt[0];
      }
      return out;
    }
    partsOut.forEach(function (p, pi) {
      X.push('  <part id="P' + (pi + 1) + '">');
      var nst = p.staves.length;
      for (var mi = 0; mi < nMeas; mi++) {
        var MM = meas[mi], mLen = toDiv(MM.len);
        X.push('    <measure number="' + (meas[0].pickup ? mi : mi + 1) + '"' + (MM.pickup ? ' implicit="yes"' : '') + '>');
        if (mi > 0 && MM.change) X.push('      <attributes><time><beats>' + MM.sig.n + '</beats><beat-type>' + MM.sig.d + '</beat-type></time></attributes>');
        if (mi === 0) {
          var at = '<attributes><divisions>' + DIV + '</divisions><key><fifths>' + key0.fifths + '</fifths>' + (key0.minor ? '<mode>minor</mode>' : '') + '</key><time><beats>' + ts0.n + '</beats><beat-type>' + ts0.d + '</beat-type></time>' + (nst > 1 ? '<staves>' + nst + '</staves>' : '');
          p.staves.forEach(function (s, si) { at += '<clef' + (nst > 1 ? ' number="' + (si + 1) + '"' : '') + '><sign>' + s.clef.sign + '</sign>' + (s.clef.line ? '<line>' + s.clef.line + '</line>' : '') + (s.clef.oct ? '<clef-octave-change>' + s.clef.oct + '</clef-octave-change>' : '') + '</clef>'; });
          X.push('      ' + at + '</attributes>');
          if (pi === 0) X.push('      <direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>' + Math.round(tempo) + '</per-minute></metronome></direction-type><sound tempo="' + Math.round(tempo) + '"/></direction>');
        }
        var m0 = toDiv(MM.start), m1 = m0 + mLen, pos = 0, wrote = false;
        p.staves.forEach(function (s, si) {
          var vs = s.voices.length ? s.voices : [{ chords: [] }];
          vs.forEach(function (v, vi) {
            var voice = si * 4 + vi + 1, stx = nst > 1 ? '<staff>' + (si + 1) + '</staff>' : '';
            if (pos > 0) X.push('      <backup><duration>' + pos + '</duration></backup>');
            pos = 0;
            var trip = 0, cur = 0;
            function tmx(x) { if (!x.trip) return ['', '']; var a = trip % 3 === 0 ? '<tuplet type="start" bracket="yes"/>' : trip % 3 === 2 ? '<tuplet type="stop"/>' : ''; trip++; return ['<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>', a]; }
            function rest(to) {
              if (to <= cur) return;
              if (vi > 0) { X.push('      <forward><duration>' + (to - cur) + '</duration><voice>' + voice + '</voice>' + stx + '</forward>'); cur = to; return; }
              pieces(to - cur, cur).forEach(function (x) { var tm = tmx(x); X.push('      <note><rest/><duration>' + x.len + '</duration><voice>' + voice + '</voice><type>' + x.type + '</type>' + (x.dots ? '<dot/>' : '') + tm[0] + stx + (tm[1] ? '<notations>' + tm[1] + '</notations>' : '') + '</note>'); cur += x.len; });
            }
            var inside = v.chords.filter(function (c) { var a = toDiv(c.t), e = a + toDiv(c.d); return e > m0 && a < m1; });
            if (!inside.length && vi === 0) { X.push('      <note><rest measure="yes"/><duration>' + mLen + '</duration><voice>' + voice + '</voice>' + stx + '</note>'); pos = mLen; return; }
            if (!inside.length) return;
            inside.forEach(function (c) {
              var a = Math.max(toDiv(c.t), m0) - m0, e = Math.min(toDiv(c.t) + toDiv(c.d), m1) - m0;
              if (a < cur) a = cur;
              if (e <= a) return;
              rest(a);
              var tieIn = toDiv(c.t) < m0, tieOut = toDiv(c.t) + toDiv(c.d) > m1;
              if (!tieIn && c.graces) c.graces.forEach(function (gn) {
                var sp0 = spell[gn.midi % 12];
                X.push('      <note><grace slash="yes"/><pitch><step>' + 'CDEFGAB'.charAt(sp0[0]) + '</step>' + (sp0[1] ? '<alter>' + sp0[1] + '</alter>' : '') + '<octave>' + (Math.floor(gn.midi / 12) - 1) + '</octave></pitch><voice>' + voice + '</voice><type>eighth</type>' + stx + '</note>');
              });
              var ps = pieces(e - a, a);
              ps.forEach(function (x, xi) {
                var tm = tmx(x);
                var tin = tieIn || xi > 0, tout = tieOut || xi < ps.length - 1;
                c.notes.forEach(function (n, ni) {
                  var s2 = '      <note>' + (ni ? '<chord/>' : '');
                  if (p.perc) { var dd = DRUMS.byMidi(n.midi), disp = DRUMS.lineToDisplay(dd ? dd.line : 3); s2 += '<unpitched><display-step>' + 'CDEFGAB'.charAt(disp.step) + '</display-step><display-octave>' + disp.oct + '</display-octave></unpitched>'; }
                  else { var sp = spell[n.midi % 12], oct = Math.floor(n.midi / 12) - 1; s2 += '<pitch><step>' + 'CDEFGAB'.charAt(sp[0]) + '</step>' + (sp[1] ? '<alter>' + sp[1] + '</alter>' : '') + '<octave>' + oct + '</octave></pitch>'; }
                  s2 += '<duration>' + x.len + '</duration>' + (tin && !p.perc ? '<tie type="stop"/>' : '') + (tout && !p.perc ? '<tie type="start"/>' : '');
                  if (p.perc) s2 += '<instrument id="P' + (pi + 1) + '-I' + (n.midi + 1) + '"/>';
                  s2 += '<voice>' + voice + '</voice><type>' + x.type + '</type>' + (x.dots ? '<dot/>' : '') + tm[0];
                  if (p.perc) { var dh = DRUMS.byMidi(n.midi); if (dh && dh.head !== 'normal') s2 += '<notehead>' + DRUMS.headToMusicXML(dh.head) + '</notehead>'; }
                  s2 += stx;
                  var nt = (ni === 0 ? tm[1] : '') + (tin && !p.perc ? '<tied type="stop"/>' : '') + (tout && !p.perc ? '<tied type="start"/>' : '');
                  if (nt) s2 += '<notations>' + nt + '</notations>';
                  if (ni === 0 && pi === 0 && si === 0 && vi === 0 && !tin) { var ly = lyr.filter(function (l) { return Math.abs(l.t - c.t) < D / 8; })[0]; if (ly) { var tx = ly.text.replace(/[\r\n\/\\]+/g, '').trim(), hy = /-$/.test(tx); s2 += '<lyric number="1"><syllabic>' + (hy ? 'begin' : 'single') + '</syllabic><text>' + esc(tx.replace(/-$/, '')) + '</text></lyric>'; } }
                  X.push(s2 + '</note>');
                });
                cur += x.len;
              });
              wrote = true;
            });
            if (vi === 0) rest(mLen);
            pos = vi === 0 ? mLen : cur;
          });
        });
        if (mi === nMeas - 1) X.push('      <barline location="right"><bar-style>light-heavy</bar-style></barline>');
        X.push('    </measure>');
      }
      X.push('  </part>');
    });
    X.push('</score-partwise>');
    return { xml: X.join('\n'), warnings: warnings, title: title };
  }
  function esc(t) { return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  var GM_NAMES = { 0: 'Piano', 6: 'Clave', 19: 'Órgano', 24: 'Guitarra', 25: 'Guitarra', 32: 'Bajo', 33: 'Bajo eléctrico', 40: 'Violín', 41: 'Viola', 42: 'Violonchelo', 43: 'Contrabajo', 46: 'Arpa', 48: 'Cuerdas', 52: 'Coro', 53: 'Voz', 56: 'Trompeta', 57: 'Trombón', 58: 'Tuba', 60: 'Corno', 65: 'Saxofón alto', 68: 'Oboe', 70: 'Fagot', 71: 'Clarinete', 73: 'Flauta', 74: 'Flauta dulce' };

  // ---------------------------------------------------------------- audio
  // sintetizador sencillo: cuerdas pulsadas y teclado con armónicos que se apagan; viento y voz sostenidos; batería con ruido
  function voiceKind(program) {
    if (program >= 24 && program <= 31) return 'pluck';
    if (program >= 40 && program <= 51 || program >= 52 && program <= 54 || program >= 56 && program <= 79) return 'sustain';
    if (program >= 32 && program <= 39) return 'bass';
    return 'piano';
  }
  function scheduleNote(ctx, out, n, noiseBuf) {
    var start = n.t + 0.05, vol = (n.vel || 80) / 127;
    if (n.drum) return drum(ctx, out, n.midi, start, vol, noiseBuf);
    var f = 440 * Math.pow(2, (n.midi - 69) / 12), kind = voiceKind(n.program || 0), dur = n.d;
    var g = ctx.createGain(); g.connect(out);
    var partials = kind === 'sustain' ? [[1, 1], [2, 0.35], [3, 0.18]] : kind === 'pluck' ? [[1, 1], [2, 0.5], [3, 0.25], [4, 0.12]] : kind === 'bass' ? [[1, 1], [2, 0.3]] : [[1, 1], [2, 0.45], [3, 0.2], [4, 0.1], [5, 0.05]];
    partials.forEach(function (pp) {
      var o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f * pp[0];
      var gg = ctx.createGain(); gg.gain.value = pp[1]; o.connect(gg); gg.connect(g);
      o.start(start); o.stop(start + dur + 1.2);
    });
    var peak = 0.22 * vol;
    g.gain.setValueAtTime(0, start);
    g.gain.linearRampToValueAtTime(peak, start + (kind === 'sustain' ? 0.06 : 0.008));
    if (kind === 'sustain') { g.gain.setValueAtTime(peak * 0.85, start + Math.max(0.08, dur - 0.05)); g.gain.linearRampToValueAtTime(0, start + dur + 0.12); }
    else {
      var decay = kind === 'pluck' ? 0.9 : kind === 'bass' ? 1.2 : 1.6;
      g.gain.setTargetAtTime(peak * 0.25, start + 0.01, decay * (f > 600 ? 0.4 : 1));
      g.gain.setTargetAtTime(0, start + dur, 0.08);
    }
  }
  function drum(ctx, out, midi, start, vol, noiseBuf) {
    var g = ctx.createGain(); g.gain.value = vol; g.connect(out);
    function tone(f0, f1, len, v) { var o = ctx.createOscillator(); o.frequency.setValueAtTime(f0, start); o.frequency.exponentialRampToValueAtTime(f1, start + len); var gg = ctx.createGain(); gg.gain.setValueAtTime(v, start); gg.gain.exponentialRampToValueAtTime(0.001, start + len); o.connect(gg); gg.connect(g); o.start(start); o.stop(start + len + 0.05); }
    function noise(type, freq, len, v) { var s = ctx.createBufferSource(); s.buffer = noiseBuf; var fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = freq; var gg = ctx.createGain(); gg.gain.setValueAtTime(v, start); gg.gain.exponentialRampToValueAtTime(0.001, start + len); s.connect(fl); fl.connect(gg); gg.connect(g); s.start(start); s.stop(start + len + 0.05); }
    if (midi === 35 || midi === 36) tone(120, 45, 0.35, 0.9);
    else if (midi === 38 || midi === 40 || midi === 37 || midi === 39) { noise('highpass', 1500, 0.18, 0.5); tone(220, 160, 0.1, 0.3); }
    else if (midi === 42 || midi === 44) noise('highpass', 7000, 0.06, 0.35);
    else if (midi === 46) noise('highpass', 6000, 0.35, 0.3);
    else if (midi === 49 || midi === 52 || midi === 55 || midi === 57) noise('highpass', 4000, 1.2, 0.35);
    else if (midi === 51 || midi === 53 || midi === 59) noise('bandpass', 5000, 0.5, 0.3);
    else if (midi === 56) { tone(800, 780, 0.2, 0.25); tone(540, 530, 0.2, 0.18); }
    else if (midi >= 41 && midi <= 50) tone([90, 0, 110, 0, 130, 0, 150, 170, 0, 190][midi - 41] || 140, 80, 0.3, 0.6);
    else if (midi === 80 || midi === 81) tone(4000, 3990, 0.6, 0.12);
    else noise('bandpass', 2500, 0.12, 0.35);
  }
  function renderAudio(score, opts) {
    opts = opts || {};
    var E = events(score, opts), rate = 44100, secs = Math.min(E.seconds + 2, 60 * 30);
    var OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OAC) return Promise.reject(new Error('Este navegador no puede generar audio.'));
    var ctx = new OAC(2, Math.ceil(secs * rate), rate);
    var master = ctx.createGain(); master.gain.value = 0.7;
    var comp = ctx.createDynamicsCompressor(); master.connect(comp); comp.connect(ctx.destination);
    var nb = ctx.createBuffer(1, rate, rate), d = nb.getChannelData(0); for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    E.notes.forEach(function (n) { scheduleNote(ctx, master, n, nb); });
    return ctx.startRendering();
  }
  function wav(buf) {
    var ch = buf.numberOfChannels, len = buf.length, rate = buf.sampleRate, bytes = 44 + len * ch * 2;
    var dv = new DataView(new ArrayBuffer(bytes)), p = 0;
    function s(t) { for (var i = 0; i < t.length; i++) dv.setUint8(p++, t.charCodeAt(i)); }
    s('RIFF'); dv.setUint32(p, bytes - 8, true); p += 4; s('WAVEfmt '); dv.setUint32(p, 16, true); p += 4; dv.setUint16(p, 1, true); p += 2; dv.setUint16(p, ch, true); p += 2;
    dv.setUint32(p, rate, true); p += 4; dv.setUint32(p, rate * ch * 2, true); p += 4; dv.setUint16(p, ch * 2, true); p += 2; dv.setUint16(p, 16, true); p += 2; s('data'); dv.setUint32(p, len * ch * 2, true); p += 4;
    var data = []; for (var c = 0; c < ch; c++) data.push(buf.getChannelData(c));
    for (var i = 0; i < len; i++) for (var c2 = 0; c2 < ch; c2++) { var v = Math.max(-1, Math.min(1, data[c2][i])); dv.setInt16(p, v < 0 ? v * 0x8000 : v * 0x7FFF, true); p += 2; }
    return new Blob([dv], { type: 'audio/wav' });
  }
  var lamePromise = null;
  function loadLame() {
    if (window.lamejs) return Promise.resolve(window.lamejs);
    if (lamePromise) return lamePromise;
    lamePromise = new Promise(function (res, rej) {
      var sc = document.createElement('script');
      sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/lamejs/1.2.1/lame.min.js';
      sc.onload = function () { window.lamejs ? res(window.lamejs) : rej(new Error('lamejs')); };
      sc.onerror = function () { lamePromise = null; rej(new Error('Sin conexión para el codificador MP3.')); };
      document.head.appendChild(sc);
    });
    return lamePromise;
  }
  function mp3(buf) {
    return loadLame().then(function (lame) {
      var enc = new lame.Mp3Encoder(2, buf.sampleRate, 160), L = buf.getChannelData(0), R = buf.numberOfChannels > 1 ? buf.getChannelData(1) : L;
      var block = 1152, out = [];
      function i16(a, from, to) { var r = new Int16Array(to - from); for (var i = from; i < to; i++) { var v = Math.max(-1, Math.min(1, a[i])); r[i - from] = v < 0 ? v * 0x8000 : v * 0x7FFF; } return r; }
      for (var i = 0; i < L.length; i += block) { var e = Math.min(L.length, i + block), b = enc.encodeBuffer(i16(L, i, e), i16(R, i, e)); if (b.length) out.push(new Uint8Array(b)); }
      var f = enc.flush(); if (f.length) out.push(new Uint8Array(f));
      return new Blob(out, { type: 'audio/mpeg' });
    });
  }

  return { fromScore: fromScore, toMusicXML: toMusicXML, events: events, renderAudio: renderAudio, wav: wav, mp3: mp3, parse: parseSMF };
})();
