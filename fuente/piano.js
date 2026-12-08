/* Piano de cola grabado para el Transcriptor: Salamander Grand Piano V2 (Yamaha C5), de Alexander Holm,
   licencia CC BY 3.0. Las 30 grabaciones (una cada tercera menor, de La 0 a Do 8) van en este mismo
   archivo, en self.CANTOR_PIANO, así que suena sin conexión. Cada nota usa la grabación más cercana,
   ajustada a su altura, y se apaga al soltarse, como con el pedal arriba.
   PIANO.load() → Promise;  PIANO.ok → true cuando está listo;  PIANO.note(ctx, out, midi, start, dur, vol) → nodo o null */
var PIANO = (function () {
  var notes = [], bufs = [], ok = false, loading = null;
  function load() {
    if (loading) return loading;
    loading = new Promise(function (res, rej) {
      var data = self.CANTOR_PIANO;
      var OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      if (!data || !OAC) { rej(new Error('Este navegador no puede cargar el piano.')); return; }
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
          var n = Math.min(ab.length - a, Math.round(ab.sampleRate * 8));
          var b = oc.createBuffer(ab.numberOfChannels, n, ab.sampleRate);
          for (var c = 0; c < ab.numberOfChannels; c++) b.getChannelData(c).set(ab.getChannelData(c).subarray(a, a + n));
          notes[i] = it[0]; bufs[i] = b;
          if (--left === 0 && !failed) { ok = true; self.CANTOR_PIANO = null; res(); }
        };
        var fail = function (e) { if (!failed) { failed = true; loading = null; rej(e || new Error('No se pudo decodificar el piano.')); } };
        var pr = oc.decodeAudioData(bin.buffer, done, fail);
        if (pr && pr.then) pr.then(function () {}, function () {});
      });
    });
    return loading;
  }
  function note(ctx, out, midi, start, dur, vol) {
    if (!ok) return null;
    var best = 0;
    for (var i = 1; i < notes.length; i++) if (Math.abs(notes[i] - midi) < Math.abs(notes[best] - midi)) best = i;
    var s = ctx.createBufferSource(); s.buffer = bufs[best];
    s.playbackRate.value = Math.pow(2, (midi - notes[best]) / 12);
    var g = ctx.createGain(), v = vol === undefined ? 0.8 : vol, end = start + Math.max(0.05, dur);
    g.gain.setValueAtTime(v, start);
    g.gain.setValueAtTime(v, end);
    g.gain.setTargetAtTime(0, end, 0.09); // se suelta la tecla: el apagador detiene el sonido
    s.connect(g); g.connect(out);
    s.start(start); s.stop(end + 0.6);
    return s;
  }
  return { load: load, note: note, get ok() { return ok; } };
})();
