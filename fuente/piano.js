/* Instrumentos grabados del Transcriptor musical braille. Sin conexión: las grabaciones van en el mismo archivo.
   - Piano: Salamander Grand Piano V2 (Yamaha C5), de Alexander Holm, CC BY 3.0 (self.CANTOR_PIANO).
   - Guitarra clásica (nailon): muestras de quartertone (Freesound), vía tonejs-instruments, CC BY 3.0 (self.TMB_GUITAR).
   - Orquesta, órgano y percusión: los mismos del Anotador Musical Braille (self.TMB_INST): VSCO 2 Community Edition
     (Versilian Studios, dominio público CC0) y órgano grabado por Simon Dalzell (Ivy Audio).
   Cada nota usa la grabación más cercana, ajustada a su altura. Los instrumentos que sostienen el sonido (cuerdas frotadas,
   vientos, órgano) repiten en bucle la parte estable de la grabación; el arpa, los timbales y la percusión resuenan un poco.
   - Coro «Aah» y «Ooh»: los mismos de Corole, del banco MS Basic de MuseScore (FluidR3 de Frank Wen, FluidR3Mono de
     Michael Cowgill, adaptado por S. Christian Collins), licencia MIT (self.TMB_CHOIR). Cantan sin letra.
   PIANO.load(banco) → Promise;  PIANO.ok → piano listo;  PIANO.has(banco);  PIANO.names[banco] → nombre en español
   PIANO.note(ctx, out, midi, start, dur, vol, banco) → nodo o null
   PIANO.bankForProgram(programa GM), PIANO.bankForName(nombre de la parte), PIANO.drumBank(nota de batería GM) */
var PIANO = (function () {
  var NAMES = { piano: 'piano', guitar: 'guitarra', violin: 'violín', viola: 'viola', cello: 'violonchelo', bass: 'contrabajo', harp: 'arpa',
    piccolo: 'flautín', flute: 'flauta', oboe: 'oboe', clarinet: 'clarinete', bassoon: 'fagot', horn: 'trompa', trumpet: 'trompeta',
    trombone: 'trombón', tuba: 'tuba', organ: 'órgano', organped: 'órgano (pedal)', timpani: 'timbales', snare: 'caja', bassdrum: 'bombo',
    cymbal: 'platillos', triangle: 'triángulo', strings: 'cuerdas', aah: 'coro (Aah)', ooh: 'coro (Ooh)' };
  var st = {};
  function bankDef(name) {
    if (name === 'piano') return { kind: 'piano', samples: self.CANTOR_PIANO, max: 8, clear: function () { self.CANTOR_PIANO = null; } };
    if (name === 'guitar') return { kind: 'pluck', samples: self.TMB_GUITAR, max: 3.2, norm: 0.5, clear: function () { self.TMB_GUITAR = null; } };
    if ((name === 'aah' || name === 'ooh') && self.TMB_CHOIR && self.TMB_CHOIR[name])
      return { kind: 'zones', zones: self.TMB_CHOIR[name], clear: function () { delete self.TMB_CHOIR[name]; } };
    var I = self.TMB_INST && self.TMB_INST[name];
    if (!I) return null;
    return { kind: I.k, samples: I.s, max: 10, clear: function () { delete self.TMB_INST[name]; } };
  }
  var STRINGS = ['violin', 'viola', 'cello', 'bass'];
  function stringFor(m) { return m >= 60 ? 'violin' : m >= 48 ? 'viola' : m >= 36 ? 'cello' : 'bass'; } // conjunto de cuerdas, según el registro
  function load(name) {
    name = name || 'piano';
    if (name === 'strings') return Promise.all(STRINGS.map(function (k) { return load(k); }));
    var S = st[name] || (st[name] = { list: [], ok: false, loading: null, kind: '' });
    if (S.ok) return Promise.resolve();
    if (S.loading) return S.loading;
    var B = bankDef(name);
    if (B && B.kind === 'zones') return (S.loading = loadZones(name, S, B));
    if (!B || !B.samples) return Promise.reject(new Error('No hay grabaciones de ' + (NAMES[name] || name) + '.'));
    S.kind = B.kind;
    S.loading = new Promise(function (res, rej) {
      var OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      if (!OAC) { rej(new Error('Este navegador no puede cargar instrumentos grabados.')); return; }
      var oc = new OAC(1, 1, 44100), left = B.samples.length, failed = false;
      B.samples.forEach(function (it) {
        var raw = atob(it[1]), bin = new Uint8Array(raw.length);
        for (var k = 0; k < raw.length; k++) bin[k] = raw.charCodeAt(k);
        var done = function (ab) {
          var b = ab, d = ab.getChannelData(0), pk = 1e-9;
          for (var k2 = 0; k2 < d.length; k2++) if (Math.abs(d[k2]) > pk) pk = Math.abs(d[k2]);
          if (B.kind === 'piano' || B.kind === 'pluck') {
            // se quita el silencio inicial para que la nota suene a tiempo (los bucles conservan sus puntos exactos)
            var a = 0; while (a < d.length && Math.abs(d[a]) < 0.02 * pk) a++;
            a = Math.max(0, a - Math.round(ab.sampleRate * 0.002));
            var n = Math.min(ab.length - a, Math.round(ab.sampleRate * B.max));
            b = oc.createBuffer(ab.numberOfChannels, n, ab.sampleRate);
            for (var c = 0; c < ab.numberOfChannels; c++) b.getChannelData(c).set(ab.getChannelData(c).subarray(a, a + n));
          }
          if (B.norm) { var g = B.norm / pk; for (var c2 = 0; c2 < b.numberOfChannels; c2++) { var x = b.getChannelData(c2); for (var q = 0; q < x.length; q++) x[q] *= g; } }
          S.list.push({ root: it[0], buf: b, ls: it[2], le: it[3] });
          if (--left === 0 && !failed) { S.list.sort(function (p, q2) { return (p.root || 0) - (q2.root || 0); }); S.ok = true; B.clear(); res(); }
        };
        var fail = function (e) { if (!failed) { failed = true; S.loading = null; S.list = []; rej(e || new Error('No se pudo decodificar ' + (NAMES[name] || name) + '.')); } };
        var pr = oc.decodeAudioData(bin.buffer, done, fail);
        if (pr && pr.then) pr.then(function () {}, function () {});
      });
    });
    return S.loading;
  }
  function dec64(oc, b64) {
    var raw = atob(b64), bin = new Uint8Array(raw.length);
    for (var k = 0; k < raw.length; k++) bin[k] = raw.charCodeAt(k);
    return new Promise(function (res, rej) { var pr = oc.decodeAudioData(bin.buffer, res, rej); if (pr && pr.then) pr.then(res, rej); });
  }
  function loadZones(name, S, B) {
    S.kind = 'zones';
    var OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OAC) return Promise.reject(new Error('Este navegador no puede cargar el coro.'));
    var oc = new OAC(1, 1, 44100);
    return Promise.all(B.zones.map(function (z) {
      return Promise.all([dec64(oc, z.d), z.dr ? dec64(oc, z.dr) : null]).then(function (ab) {
        var L = ab[0].getChannelData(0), Rr = ab[1] ? ab[1].getChannelData(0) : null, n = Math.min(L.length, Rr ? Rr.length : L.length), sr = ab[0].sampleRate;
        var b = oc.createBuffer(1, n, sr), x = b.getChannelData(0);
        for (var i = 0; i < n; i++) x[i] = Rr ? (L[i] + Rr[i]) * 0.5 : L[i];
        var ls = z.ls / z.rate, le = Math.min(n / sr, z.le / z.rate);
        // mismo volumen para todas las grabaciones: se iguala la parte sostenida
        var a = Math.floor(ls * sr), e2 = Math.floor(le * sr), sum = 0;
        for (var j = a; j < e2; j++) sum += x[j] * x[j];
        var g = 0.25 / Math.max(1e-6, Math.sqrt(sum / Math.max(1, e2 - a)));
        for (var q = 0; q < n; q++) x[q] *= g;
        // tiempo hasta la mitad del volumen: la nota se adelanta un poco para cantar a tiempo
        var w = Math.round(sr * 0.01), s2 = 0, on = 0;
        for (var t = 0; t < n; t++) { s2 += x[t] * x[t]; if (t >= w) s2 -= x[t - w] * x[t - w]; if (t >= w && Math.sqrt(s2 / w) > 0.125) { on = (t - (w >> 1)) / sr; break; } }
        return { lo: z.lo, hi: z.hi, root: z.root - (z.corr || 0) / 100, buf: b, ls: ls, le: le, on: Math.min(on, 0.09) };
      });
    })).then(function (list) { S.list = list; S.ok = true; B.clear(); }, function (e) { S.loading = null; throw e; });
  }
  function has(name) { if (name === 'strings') return STRINGS.every(has); return !!(st[name || 'piano'] && st[name || 'piano'].ok); }
  function note(ctx, out, midi, start, dur, vol, name) {
    name = name || 'piano';
    if (name === 'strings') name = stringFor(midi);
    var S = st[name]; if (!S || !S.ok || !S.list.length) return null;
    if (S.kind === 'zones') return zoneNote(ctx, out, S, midi, start, dur, vol);
    var x = S.list[0], bd = 1e9;
    S.list.forEach(function (y) { var dd = Math.abs((y.root == null ? midi : y.root) - midi); if (dd < bd) { bd = dd; x = y; } });
    var s = ctx.createBufferSource(); s.buffer = x.buf;
    if (S.kind !== 'perc' && x.root != null) s.playbackRate.value = Math.pow(2, (midi - x.root) / 12);
    var g = ctx.createGain(), v = vol === undefined ? 0.8 : vol, end = start + Math.max(0.05, dur);
    s.connect(g); g.connect(out);
    if (S.kind === 'loop') { // cuerdas frotadas, vientos y órgano: sostienen el sonido todo lo que dura la nota
      s.loop = true; s.loopStart = x.ls; s.loopEnd = x.le;
      g.gain.setValueAtTime(v, start); g.gain.setValueAtTime(v, end); g.gain.setTargetAtTime(0, end, 0.07);
      s.start(start); s.stop(end + 0.5); s.__end = end + 0.5;
    } else if (S.kind === 'piano' || S.kind === 'pluck') { // se suelta la tecla o se apaga la cuerda
      var rel = S.kind === 'piano' ? 0.09 : 0.35;
      g.gain.setValueAtTime(v, start); g.gain.setValueAtTime(v, end); g.gain.setTargetAtTime(0, end, rel);
      s.start(start); s.stop(end + rel * 6); s.__end = end + rel * 6;
    } else { // arpa, timbales y percusión: resuenan un poco después del valor escrito
      var ring = end + (S.kind === 'perc' ? 1.2 : 0.6);
      g.gain.setValueAtTime(v, start); g.gain.setValueAtTime(v, ring); g.gain.setTargetAtTime(0, ring, 0.15);
      var stop = Math.min(start + x.buf.duration / s.playbackRate.value, ring + 0.8);
      s.start(start); s.stop(stop); s.__end = stop;
    }
    return s;
  }
  function zoneNote(ctx, out, S, midi, start, dur, vol) { // coro: la zona que cubre la nota, en bucle mientras dura
    var z = S.list[S.list.length - 1];
    for (var i = 0; i < S.list.length; i++) if (midi >= S.list[i].lo && midi <= S.list[i].hi) { z = S.list[i]; break; }
    var s = ctx.createBufferSource(); s.buffer = z.buf; s.loop = true; s.loopStart = z.ls; s.loopEnd = z.le;
    s.playbackRate.value = Math.pow(2, (midi - z.root) / 12);
    var t0 = Math.max(ctx.currentTime, start - z.on), end = start + Math.max(0.08, dur), g = ctx.createGain(), v = (vol === undefined ? 0.8 : vol) * 0.75;
    g.gain.setValueAtTime(v, t0); g.gain.setValueAtTime(v, end); g.gain.setTargetAtTime(0, end, 0.08);
    s.connect(g); g.connect(out); s.start(t0); s.stop(end + 0.6); s.__end = end + 0.6;
    return s;
  }
  // instrumento General MIDI → banco grabado
  function bankForProgram(p) {
    p = +p || 0;
    if (p <= 7) return 'piano';
    if (p <= 15) return p === 8 || p === 9 || p === 14 ? 'piano' : 'harp'; // percusión afinada: lo más cercano
    if (p <= 23) return 'organ';
    if (p <= 31) return 'guitar';
    if (p <= 39) return 'bass';
    if (p === 40) return 'violin'; if (p === 41) return 'viola'; if (p === 42) return 'cello'; if (p === 43) return 'bass';
    if (p <= 45) return 'violin'; if (p === 46) return 'harp'; if (p === 47) return 'timpani';
    if (p <= 51) return 'strings';
    if (p === 53) return 'ooh';
    if (p <= 54) return 'aah'; // coro y voz: el coro grabado, sin letra
    if (p === 55) return 'piano';
    if (p === 56 || p === 59) return 'trumpet'; if (p === 57) return 'trombone'; if (p === 58) return 'tuba'; if (p === 60) return 'horn';
    if (p <= 63) return 'trumpet';
    if (p <= 67) return 'clarinet'; // saxofones: lo más cercano
    if (p === 68 || p === 69) return 'oboe'; if (p === 70) return 'bassoon'; if (p === 71) return 'clarinet'; if (p === 72) return 'piccolo';
    if (p <= 79) return 'flute';
    return 'piano';
  }
  var BY_NAME = [[/guitar|guitarra/, 'guitar'], [/fl(au)?t[ií]n|piccolo|ottavino/, 'piccolo'], [/flauta|flute|recorder/, 'flute'], [/oboe|corno ingl|english horn/, 'oboe'],
    [/clarinet|saxo/, 'clarinet'], [/fagot|bassoon/, 'bassoon'], [/trompa|corno|french horn|\bhorn/, 'horn'], [/trompeta|trumpet|corneta|fliscorno/, 'trumpet'],
    [/tromb[oó]n|trombone/, 'trombone'], [/tuba|bombard/, 'tuba'], [/violonchelo|violoncello|cello/, 'cello'], [/contrabajo|double bass|contrabass|bajo el[eé]ctrico|bajo ac[uú]stico|bass guitar/, 'bass'],
    [/viola(?!.*gamba)/, 'viola'], [/soprano|mezzo|contralto|\balto\b|tenor|bar[ií]tono|\bbajo\b|\bbass\b|\bvoz\b|voces|voice|\bcoro\b|choir|chorus|canto|vocal|cantante/, 'voice'], [/viol[ií]n|violin/, 'violin'], [/cuerdas|strings/, 'strings'], [/arpa|harp/, 'harp'], [/timbal|timpani|kettle/, 'timpani'],
    [/[oó]rgano|organ/, 'organ'], [/piano|teclado|clave|cembalo|harpsichord/, 'piano']];
  var voiceBank = 'aah';
  function bankForName(n) {
    n = String(n || '').toLowerCase();
    for (var i = 0; i < BY_NAME.length; i++) if (BY_NAME[i][0].test(n)) return BY_NAME[i][1] === 'voice' ? voiceBank : BY_NAME[i][1];
    return '';
  }
  // batería General MIDI → grabación de percusión (las que no tienen grabación siguen sintetizadas)
  function drumBank(m) {
    if (m === 35 || m === 36) return 'bassdrum';
    if (m === 37 || m === 38 || m === 39 || m === 40) return 'snare';
    if (m === 49 || m === 52 || m === 55 || m === 57) return 'cymbal';
    if (m === 80 || m === 81) return 'triangle';
    return '';
  }
  return { setVoice: function (v) { voiceBank = v === 'ooh' ? 'ooh' : 'aah'; }, load: load, note: note, has: has, names: NAMES, bankForProgram: bankForProgram, bankForName: bankForName, drumBank: drumBank, get ok() { return has('piano'); } };
})();
