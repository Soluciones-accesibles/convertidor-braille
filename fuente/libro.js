/* Libros de música en braille (texto + ejemplos musicales). Separa el texto de la música,
   quita las líneas de numeración de página, lee la digitación de la mano derecha escrita
   en líneas aparte (p i m a) y convierte cada ejemplo con B2M. */
var BOOK = (function () {
  'use strict';

  // ---------- ¿texto o música? (braille ASCII español de la ONCE)
  var VOW = 'aeiou($/0)98';
  var FW = {};
  ('de la el que y en los las se del por con una un para es a al lo su sus o u como no le les este esta estos estas ese esa sin sobre entre son ha han hay debe deben ser si ya muy tan pero mas m(s cada otro otra otros otras todo toda todos todas puede pueden hace hacer dedo dedos cuerda cuerdas nota notas mano mismo misma ejercicio ejercicios ' +
   'tambi$n cuando donde porque pues as/ bien sea cual cuyo cuya hasta desde hacia seg)n durante mientras parte forma modo manera vez veces tiene tienen').split(' ').forEach(function (w) { FW[w] = 1; });
  var ONSET2 = /^(bl|br|cl|cr|dr|fl|fr|gl|gr|pl|pr|tr|ch|ll|rr|kl|kr|gu|qu)$/;
  function isV(ch) { return VOW.indexOf(ch) >= 0 || ch === 'y'; }
  // ¿la palabra tiene forma de palabra española? (sílabas con vocal, grupos de consonantes posibles)
  function spanishLike(w) {
    if (!/^[a-z($/0)978]+$/.test(w) || !/[aeiou($/0)98]/.test(w)) return false;
    if (w.length === 1) return /^[aeouy]$/.test(w);
    var runs = w.match(/[^aeiou($/0)98]+/g) || [];
    for (var i = 0; i < runs.length; i++) {
      var r = runs[i], at = w.indexOf(r), first = at === 0, last = at + r.length === w.length;
      if (first) { if (r.length > 2 || (r.length === 2 && !ONSET2.test(r))) return false; }
      else if (last) { if (r.length > 2 || !/^(n|s|l|r|d|z|y|x|j|t|c|b|m|ns|bs|rs|ds|ls|ts)$/.test(r)) return false; }
      else {
        if (r.length > 4) return false;
        if (r.length >= 2) {
          // coda + ataque: n|tr, s|t, ns|tr …
          var ok = false;
          for (var k = 0; k <= Math.min(2, r.length - 1) && !ok; k++) {
            var coda = r.slice(0, k), ons = r.slice(k);
            if ((coda === '' || /^(n|s|l|r|d|z|b|c|g|m|p|t|x|y|ns|bs|rs)$/.test(coda)) && (ons.length === 1 || ONSET2.test(ons))) ok = true;
          }
          if (!ok) return false;
        }
      }
    }
    return true;
  }
  function words(s) {
    return s.split(/\s+/).filter(Boolean).map(function (x) { return x.replace(/^[{}2|>"'\-]+/, '').replace(/[.,;:}|\-?!8\]"]+$/, ''); });
  }
  var MUSIC_SIG = /\|\/l|\|\?l|\|\/\?|\|\/\+|2k\.?(?:@|\s|$)|2\|/;
  function lineScore(s) { // > 0 texto, < 0 música
    var ws = words(s), sc = 0, txt = 0, mus = 0;
    ws.forEach(function (w) {
      if (!w) return;
      if (FW[w]) { sc += 3; txt++; return; }
      if (/^#[a-j]+$/.test(w)) return; // número
      if (spanishLike(w)) { sc += w.length >= 4 ? 1.5 : 0.6; txt++; }
      else { sc -= /[%@^_&=\\<>*+]|[0-9]{2}/.test(w) ? 2 : 1.2; mus++; }
    });
    if (MUSIC_SIG.test(s)) sc -= 6;
    if (/[a-z($/0)]-$/.test(s)) sc += 3; // palabra cortada al final de línea
    if (/[%@^_]{1}[d-jn-tv-z&=(!)\\4-9]/.test(s.replace(/@:#/, ''))) sc -= 1.5;
    return sc;
  }

  var FING = /^(?:[pima]+|\|?sigue|\|)(?:\s+(?:[pima]+|\|?sigue|\||[pima]+\|sigue))*$/;
  function classify(raw) {
    var T = raw.map(function (l) {
      var s = l.replace(/\s+$/, ''), t = s.trim();
      if (!t) return 'B';
      if (/^@:#[a-j]+\s+#[a-j]+(?:\s+#[a-j]+)?$/.test(t) || /^#[a-j]+\s{4,}#[a-j]+$/.test(t)) return 'H'; // número de página
      if (/^[:]{4,}$/.test(t) || /^[-_=]{6,}$/.test(t)) return 'S';
      if (FING.test(t) && /[pima]/.test(t) && t.replace(/[^pima]/g, '').length <= t.length) return 'F?';
      var ind = s.length - s.replace(/^\s+/, '').length;
      var sc = lineScore(t);
      if (ind >= 6 && t.length <= 40 && sc > -6) return 'C?'; // línea centrada: título o indicación
      return sc > 0 ? 'T' : sc < 0 ? 'M' : '?';
    });
    // contexto
    function prevNB(i) { for (var k = i - 1; k >= 0; k--) if (T[k] !== 'B' && T[k] !== 'H') return k; return -1; }
    function nextNB(i) { for (var k = i + 1; k < T.length; k++) if (T[k] !== 'B' && T[k] !== 'H') return k; return -1; }
    for (var pass = 0; pass < 2; pass++) for (var i = 0; i < T.length; i++) {
      var p = prevNB(i), n = nextNB(i);
      if (T[i] === 'F?') T[i] = p >= 0 && (T[p] === 'M' || T[p] === 'F') ? 'F' : 'F?';
      if (T[i] === '?') {
        if (p >= 0 && T[p] === 'T' && /-\s*$/.test(raw[p])) T[i] = 'T';
        else if (p >= 0 && T[p] === 'M' && n >= 0 && (T[n] === 'M' || T[n] === 'F')) T[i] = 'M';
        else if (p >= 0 && T[p] === 'T' && n >= 0 && T[n] === 'T') T[i] = 'T';
      }
      // una línea de «texto» corta entre líneas de música es música (p. ej. «de6 %jdef»)
      if (T[i] === 'T' && p >= 0 && n >= 0 && T[p] === 'M' && (T[n] === 'M' || T[n] === 'F') && lineScore(raw[i].trim()) < 3 && !/-\s*$/.test(raw[i])) T[i] = 'M';
      // final de párrafo cortado: «tante.» después de una línea que termina en guion
      if (T[i] === 'M' && p >= 0 && T[p] === 'T' && /[a-z($/0)]-\s*$/.test(raw[p]) && !MUSIC_SIG.test(raw[i])) T[i] = 'T';
    }
    for (var j = 0; j < T.length; j++) {
      if (T[j] === 'F?') T[j] = 'T';
      if (T[j] === '?') T[j] = 'T';
      if (T[j] === 'C?') { var nn = nextNB(j); T[j] = nn >= 0 && (T[nn] === 'M' || T[nn] === 'C?' && nextIsMusic(nn)) ? 'CM' : 'CT'; }
    }
    function nextIsMusic(k) { var q = k; while ((q = nextNB(q)) >= 0) { if (T[q] === 'M') return true; if (T[q] !== 'C?' && T[q] !== 'CM') return false; } return false; }
    return T;
  }

  // ---------- libro
  function parseBook(text, opts) {
    opts = opts || {};
    var mode = opts.table && opts.table !== 'auto' ? opts.table : B2M.detectMode(text, opts.fileName);
    var raw = text.replace(/\u001a/g, '').replace(/\uFFFD/g, '').replace(/\f/g, '\n').split(/\r?\n/);
    var T = classify(raw);
    var items = [], page = '', para = null;
    function tinta(l) { return B2M.toText(l.trim(), mode).replace(/\s+/g, ' ').trim(); }
    function flush() { if (para) { items.push(para); para = null; } }
    var i = 0;
    while (i < raw.length) {
      var t = T[i], l = raw[i];
      if (t === 'H') { var pm = /#([a-j]+)\s*$/.exec(l.trim()); page = l.trim(); i++; continue; }
      if (t === 'B') { i++; continue; }
      if (t === 'S') { flush(); items.push({ kind: 'sep' }); i++; continue; }
      if (t === 'CT') { flush(); items.push({ kind: 'heading', text: tinta(l), line: i + 1 }); i++; continue; }
      if (t === 'T') {
        var s = tinta(l), newPara = /^\s{2,}\S/.test(l) || !para;
        if (newPara) { flush(); para = { kind: 'para', text: s, line: i + 1 }; }
        else para.text = /[A-Za-zÁÉÍÓÚáéíóúñÑü]-$/.test(para.text) ? para.text.slice(0, -1) + s : para.text + ' ' + s;
        i++; continue;
      }
      // música: cabeceras centradas + líneas de música, digitación y blancos
      flush();
      var a = i, heads = [];
      while (i < raw.length && (T[i] === 'CM' || T[i] === 'B' || T[i] === 'H')) { if (T[i] === 'CM') heads.push(i); i++; }
      var b = i;
      while (i < raw.length && (T[i] === 'M' || T[i] === 'F' || T[i] === 'B' || T[i] === 'H')) {
        i++;
        // un ejemplo termina en la doble barra final si lo que sigue no es música de la misma línea de trabajo
      }
      // recorta blancos finales
      var e = i; while (e > b && (T[e - 1] === 'B' || T[e - 1] === 'H')) e--;
      if (e <= b) { // sólo cabeceras centradas: son títulos
        heads.forEach(function (k) { items.push({ kind: 'heading', text: tinta(raw[k]), line: k + 1 }); });
        continue;
      }
      musicBlock(raw, T, a, e, mode, page, opts).forEach(function (x) { items.push(x); });
    }
    flush();
    var n = 0;
    items.forEach(function (x) { if (x.kind === 'music' && x.piece) x.number = ++n; });
    items = items.filter(function (x) { return x.kind !== 'music' || x.piece || x.error; });
    return { mode: mode, items: items, examples: n, lineTypes: T };
  }

  // Convierte un bloque de música (líneas a..e-1) en uno o varios ejemplos
  var CLEF_AT = /\|[\/#1?]l/;
  var SIG_TOK = /^(?:\{c|\{\|c|#[a-j]+[,;:*?+=(!)"]+|#[a-j]+|\.[c])$/;
  function splitLabel(line, mode) { // «#;a cuerda {c |/l…» → etiqueta «2.ª cuerda» y la línea sin ella (mismas columnas)
    var p = line.search(CLEF_AT);
    if (p <= 0) return null;
    var pre = line.slice(0, p), toks = pre.trim().split(/\s+/);
    while (toks.length && SIG_TOK.test(toks[toks.length - 1])) toks.pop();
    var lab = toks.join(' ').replace(/[,.]{3,}/g, ' ').trim();
    if (!lab || /sigue/.test(lab) || !(/[a-z($/0)]{2,}/.test(lab) || /^#[a-j]*[,;:*?+=(!)"]+[ao]$/.test(lab))) return null;
    var cut = pre.indexOf(toks[toks.length - 1]) + toks[toks.length - 1].length;
    var labRaw = pre.slice(0, cut);
    return { label: B2M.toText(labRaw.replace(/[,.]{3,}/g, ' '), mode).replace(/\s+/g, ' ').trim(), line: new Array(cut + 1).join(' ') + line.slice(cut) };
  }
  function musicBlock(raw, T, a, e, mode, page, opts) {
    var lines = [], fing = {}, extraFing = 0, segs = [], seg = null, lastM = -1;
    for (var k = a; k < e; k++) {
      if (T[k] === 'F') {
        // digitación: se alinea con la línea de música anterior
        var m = k - 1; while (m >= a && T[m] !== 'M') { if (T[m] === 'F') break; m--; }
        if (m >= a && T[m] === 'M' && !fing[m]) fing[m] = raw[k];
        else extraFing++;
        lines.push('');
        continue;
      }
      if (T[k] === 'H' || T[k] === 'S' || T[k] === 'B') { lines.push(''); continue; }
      var L = raw[k], lab = null;
      if (T[k] === 'M') {
        var sp = splitLabel(L, mode);
        if (sp) { lab = sp.label; L = sp.line; }
        var hasClef = CLEF_AT.test(L);
        var prevEnded = lastM >= 0 && /2k\.?(?:@|\s|$)|2k\.?@?\s*\|?etc/.test(raw[lastM]);
        if (!seg || lab || (hasClef && prevEnded)) { seg = { from: k, label: lab, heads: [] }; segs.push(seg); }
        lastM = k;
      } else if (T[k] === 'CM') {
        if (seg && seg.hasMusic) { seg = null; }
        if (!seg) { seg = { from: k, label: null, heads: [] }; segs.push(seg); }
        var htoks = L.trim().split(/\s+/); while (htoks.length && SIG_TOK.test(htoks[htoks.length - 1])) htoks.pop();
        var ht = htoks.join(' ');
        if (htoks.length && !/sigue/.test(ht) && !/^[pima\s|]+$/.test(ht)) {
          var htx = B2M.toText(ht, mode);
          if (htx.split(' ').length >= 3 && !/^\d/.test(htx)) (seg.sections = seg.sections || []).push(htx); else seg.heads.push(htx);
        }
      }
      if (seg && T[k] === 'M') seg.hasMusic = true;
      lines.push(L);
    }
    segs.forEach(function (sg, q) { sg.to = q + 1 < segs.length ? segs[q + 1].from : e; });
    var out = [];
    segs.forEach(function (sg) {
      var part = lines.map(function (l, q) { var abs = a + q; return abs >= sg.from && abs < sg.to ? l : ''; });
      var R;
      try { R = B2M.parse(part.join('\n'), { table: mode, bookMode: true, guitar: opts.guitar }); }
      catch (err) { out.push({ kind: 'music', error: String(err && err.message || err), line: sg.from + 1, page: page, src: raw.slice(sg.from, sg.to).join('\n') }); return; }
      R.pieces.forEach(function (pc) { pc.warnings.forEach(function (w) { if (w.line) w.line += a; }); });
      if (!R.pieces.length) { // sin notas: era texto
        var tx = raw.slice(sg.from, sg.to).filter(function (l) { return l.trim() && !/^\s*@:#/.test(l); }).map(function (l) { return B2M.toText(l.trim(), mode); }).join(' ').replace(/\s+/g, ' ').trim();
        if (tx) out.push({ kind: 'para', text: tx, line: sg.from + 1 });
        return;
      }
      R.pieces.forEach(function (pc, pi) {
        var byPos = {};
        Object.keys(pc.staves).forEach(function (sn) {
          pc.staves[sn].measures.forEach(function (ms) { ms.voices.forEach(function (v) { v.forEach(function (ev) { if (ev.kind === 'note' && !byPos[(ev.line - 1 + a) + ':' + ev.col]) byPos[(ev.line - 1 + a) + ':' + ev.col] = ev; }); }); });
        });
        var missed = 0;
        Object.keys(fing).forEach(function (ln) {
          if (ln < sg.from || ln >= sg.to) return;
          var f = fing[ln].replace(/\|?sigue/g, function (x) { return new Array(x.length + 1).join(' '); });
          for (var c = 0; c < f.length; c++) {
            if (!/[pima]/.test(f[c])) continue;
            var ev = [c + 1, c + 2, c].map(function (cc) { return byPos[ln + ':' + cc]; }).filter(function (x) { return x && !x.rh; })[0];
            if (ev) ev.rh = f[c]; else missed++;
          }
        });
        if (missed) pc.warnings.push({ line: 0, col: 0, msg: 'Digitación de la mano derecha: ' + missed + (missed === 1 ? ' letra no coincide' : ' letras no coinciden') + ' con ninguna nota.' });
        if (extraFing && pi === 0) pc.warnings.push({ line: 0, col: 0, msg: 'Hay digitaciones alternativas (una segunda línea de p i m a); sólo se tomó la primera.' });
        var title = [sg.label].concat(sg.heads).filter(Boolean).join(' · ') || '';
        if (pi === 0 && sg.sections) sg.sections.forEach(function (h) { out.push({ kind: 'heading', text: h, line: sg.from + 1 }); });
        out.push({ kind: 'music', piece: pc, line: sg.from + 1, page: page, src: raw.slice(sg.from, sg.to).join('\n'), title: title });
      });
    });
    return out;
  }

  // ---------- documentos para leer
  function esc(t) { return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function pageName(p) {
    var m = p && p.match(/#([a-j]+)/g);
    if (!m) return '';
    var n = m.map(function (x) { return x.slice(1).replace(/[a-j]/g, function (ch) { return '1234567890'.charAt('abcdefghij'.indexOf(ch)); }); });
    return n.length >= 2 ? 'página braille ' + n[1] + ' (en tinta ' + n[0] + ')' : 'página ' + n[0];
  }
  function page(head, body) {
    return '<!doctype html>\n<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(head) + '</title>' +
      '<style>body{font-family:system-ui,sans-serif;max-width:48rem;margin:2rem auto;padding:0 1rem;line-height:1.6;font-size:1.1rem}h2{margin-top:2rem}.ej{border-left:4px solid #888;padding-left:.6rem;font-weight:bold}pre{background:#f3f3f3;padding:.5rem;overflow-x:auto}section{border-top:1px solid #ccc;margin-top:1rem}</style></head><body>\n' + body + '\n</body></html>\n';
  }
  // el texto del libro en tinta, con la marca de cada ejemplo en su lugar
  function textDocument(B, meta) {
    meta = meta || {};
    var out = ['<h1>' + esc(meta.title || 'Libro') + '</h1>'];
    if (meta.composer) out.push('<p>' + esc(meta.composer) + '</p>');
    out.push('<p>Texto del libro pasado a tinta por el Convertidor de partituras braille. Cada partitura se indica con «Ejemplo» y su número; en el archivo de MuseScore, la marca de ensayo E y ese número lleva a ella (Control+F).</p>');
    B.items.forEach(function (x) {
      if (x.kind === 'heading') out.push('<h2>' + esc(x.text) + '</h2>');
      else if (x.kind === 'para') out.push('<p>' + esc(x.text) + '</p>');
      else if (x.kind === 'music') out.push('<p class="ej">[Ejemplo ' + x.number + (x.title ? ': ' + esc(x.title) : '') + (x.page ? ', ' + pageName(x.page) : '') + ']</p>');
    });
    return page(meta.title || 'Libro', out.join('\n'));
  }
  // informe de revisión: los ejemplos con avisos
  function report(B, meta) {
    meta = meta || {};
    var ok = 0, rows = [];
    B.items.forEach(function (x) {
      if (x.kind !== 'music') return;
      var ws = (x.error ? [x.error] : x.piece.warnings.map(function (w) { return (w.line ? 'Línea ' + w.line + ': ' : '') + w.msg; }))
        .filter(function (w) { return !/No se encontró indicación de compás|La primera nota no tiene/.test(w); });
      if (!ws.length) { ok++; return; }
      rows.push('<section><h3>' + (x.number ? 'Ejemplo ' + x.number : 'Fragmento que no se pudo leer') + (x.title ? ': ' + esc(x.title) : '') + '</h3><p>' + (x.page ? pageName(x.page) + ', ' : '') + 'línea ' + x.line + ' del archivo' + (x.piece ? ', ' + x.piece.measureCount + (x.piece.measureCount === 1 ? ' compás' : ' compases') : '') + '.</p><ul>' +
        ws.map(function (w) { return '<li>' + esc(w) + '</li>'; }).join('') + '</ul><details><summary>Braille original</summary><pre>' + esc(String(x.src || '').replace(/\s+$/gm, '')) + '</pre></details></section>');
    });
    var body = '<h1>Informe de conversión: ' + esc(meta.title || 'libro') + '</h1>\n<p>' + B.examples + ' ejemplos musicales. ' + ok + ' se leyeron sin avisos (sin contar la falta de indicación de compás, normal en escalas y notas sueltas). ' + rows.length + ' tienen avisos y se listan abajo.</p>\n' + (rows.length ? '<h2>Ejemplos con avisos</h2>\n' + rows.join('\n') : '');
    return page('Informe: ' + (meta.title || 'libro'), body);
  }

  // ¿el texto es un libro (mucho texto entre ejemplos musicales)?
  function looksLikeBook(text, mode) {
    if (mode && mode !== 'es') return false;
    var raw = text.replace(/\uFFFD/g, '').replace(/\f/g, '\n').split(/\r?\n/);
    if (raw.length < 60) return false;
    var T = classify(raw), t = 0, m = 0;
    T.forEach(function (x) { if (x === 'T') t++; else if (x === 'M') m++; });
    return t >= 40 && m >= 3 && t >= (t + m) * 0.35;
  }
  return { parseBook: parseBook, looksLikeBook: looksLikeBook, textDocument: textDocument, report: report, pageName: pageName, classify: classify, lineScore: lineScore, spanishLike: spanishLike };
})();
