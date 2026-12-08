/* Instrumentos grabados para el Transcriptor musical braille. Sin conexión: las grabaciones van en el mismo archivo.
   - Piano: Salamander Grand Piano V2 (Yamaha C5), de Alexander Holm, CC BY 3.0 (self.CANTOR_PIANO, 30 notas).
   - Guitarra clásica (nailon): muestras de quartertone (Freesound), vía tonejs-instruments, CC BY 3.0 (self.TMB_GUITAR, 29 notas).
   Cada nota usa la grabación más cercana, ajustada a su altura, y se apaga al soltarse.
   PIANO.load(banco) → Promise;  PIANO.ok → piano listo;  PIANO.has(banco);
   PIANO.note(ctx, out, midi, start, dur, vol, banco) → nodo o null   (banco: 'piano' o 'guitar'; por omisión 'piano') */
var PIANO = (function () {
  var BANKS = { piano: { key: 'CANTOR_PIANO', release: 0.09, max: 8 }, guitar: { key: 'TMB_GUITAR', release: 0.35, max: 3.2, norm: 0.5 } };
  var st = {};
  function load(name) {
    name = name || 'piano';
    var B = BANKS[name]; if (!B) return Promise.reject(new Error('Instrumento desconocido: ' + name));
    var S = st[name] || (st[name] = { notes: [], bufs: [], ok: false, loading: null });
    if (S.loading) return S.loading;
    S.loading = new Promise(function (res, rej) {
      var data = self[B.key];
      var OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      if (!data || !OAC) { rej(new Error('Este navegador no puede cargar el instrumento.')); return; }
      var oc = new OAC(1, 1, 44100), left = data.length, failed = false;
      data.forEach(function (it, i) {
        var raw = atob(it[1]), bin = new Uint8Array(raw.length);
        for (var k = 0; k < raw.length; k++) bin[k] = raw.charCodeAt(k);
        var done = function (ab) {
          // se quita el silencio inicial de la grabación para que la nota suene a tiempo
          var d = ab.getChannelData(0), pk = 1e-9, a = 0;
          for (var k2 = 0; k2 < d.length; k2++) if (Math.abs(d[k2]) > pk) pk = Math.abs(d[k2]);
          while (a < d.length && Math.abs(d[a]) < 0.02 * pk) a++;
          a = Math.max(0, a - Math.round(ab.sampleRate * 0.002));
          var n = Math.min(ab.length - a, Math.round(ab.sampleRate * B.max));
          var b = oc.createBuffer(ab.numberOfChannels, n, ab.sampleRate);
          for (var c = 0; c < ab.numberOfChannels; c++) b.getChannelData(c).set(ab.getChannelData(c).subarray(a, a + n));
          // mismo volumen para todas las grabaciones del instrumento
          if (B.norm) { var g = B.norm / pk; for (var c2 = 0; c2 < b.numberOfChannels; c2++) { var x = b.getChannelData(c2); for (var q = 0; q < x.length; q++) x[q] *= g; } }
          S.notes[i] = it[0]; S.bufs[i] = b;
          if (--left === 0 && !failed) { S.ok = true; self[B.key] = null; res(); }
        };
        var fail = function (e) { if (!failed) { failed = true; S.loading = null; rej(e || new Error('No se pudo decodificar el instrumento.')); } };
        var pr = oc.decodeAudioData(bin.buffer, done, fail);
        if (pr && pr.then) pr.then(function () {}, function () {});
      });
    });
    return S.loading;
  }
  function has(name) { return !!(st[name || 'piano'] && st[name || 'piano'].ok); }
  function note(ctx, out, midi, start, dur, vol, name) {
    name = name || 'piano';
    var S = st[name]; if (!S || !S.ok) return null;
    var B = BANKS[name], best = 0;
    for (var i = 1; i < S.notes.length; i++) if (Math.abs(S.notes[i] - midi) < Math.abs(S.notes[best] - midi)) best = i;
    var s = ctx.createBufferSource(); s.buffer = S.bufs[best];
    s.playbackRate.value = Math.pow(2, (midi - S.notes[best]) / 12);
    var g = ctx.createGain(), v = (vol === undefined ? 0.8 : vol) , end = start + Math.max(0.05, dur);
    g.gain.setValueAtTime(v, start);
    g.gain.setValueAtTime(v, end);
    g.gain.setTargetAtTime(0, end, B.release); // se suelta la nota
    s.connect(g); g.connect(out);
    s.start(start); s.stop(end + B.release * 6);
    return s;
  }
  return { load: load, note: note, has: has, get ok() { return has('piano'); } };
})();
