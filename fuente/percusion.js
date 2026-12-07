/* Percusión sin altura: instrumentos de batería (General MIDI), sus nombres en LilyPond y en español,
   y su lugar en el pentagrama de percusión (línea de MuseScore: 0 = línea superior, cada paso baja un grado). */
var DRUMS = (function () {
  'use strict';
  // midi, nombre LilyPond (largo, corto), línea, cabeza, nombre en español, palabras para reconocerlo
  var T = [
    [35, 'acousticbassdrum', 'bda', 7, 'normal', 'Bombo acústico', /acoustic bass|bombo ac/],
    [36, 'bassdrum', 'bd', 7, 'normal', 'Bombo', /bass ?drum|kick|bombo|grosse caisse|gran cassa|bass$/],
    [37, 'sidestick', 'ss', 3, 'cross', 'Golpe de aro', /side ?stick|rim ?shot|cross ?stick|aro/],
    [38, 'snare', 'sn', 3, 'normal', 'Caja', /snare|caja|redoblante|tarola|tambor militar|caisse claire|tamburo/],
    [39, 'handclap', 'hc', 3, 'slash', 'Palmas', /clap|palma/],
    [40, 'electricsnare', 'sne', 3, 'normal', 'Caja eléctrica', /electric snare|caja el/],
    [41, 'lowfloortom', 'tomfl', 6, 'normal', 'Tom de piso grave', /low floor tom|tom de piso grave|timbal de piso grave/],
    [42, 'hihat', 'hh', -1, 'cross', 'Charles cerrado', /closed hi-?hat|hi-?hat cerrado|charles cerrado|contratiempo cerrado/],
    [43, 'highfloortom', 'tomfh', 5, 'normal', 'Tom de piso', /floor tom|tom de piso|tom base|timbal de piso|surdo/],
    [44, 'pedalhihat', 'hhp', 9, 'cross', 'Charles con pedal', /pedal hi-?hat|hi-?hat pedal|charles (con )?pedal|charles de pie/],
    [45, 'lowtom', 'toml', 4, 'normal', 'Tom grave', /low tom|tom grave|tom bajo|tom 3/],
    [46, 'openhihat', 'hho', -1, 'cross', 'Charles abierto', /open hi-?hat|hi-?hat abierto|charles abierto/],
    [47, 'lowmidtom', 'tomml', 2, 'normal', 'Tom medio grave', /low-?mid tom|tom medio grave/],
    [48, 'himidtom', 'tommh', 2, 'normal', 'Tom medio', /hi-?mid tom|mid tom|tom medio|tom 2/],
    [49, 'crashcymbal', 'cymc', -2, 'cross', 'Platillo crash', /crash/],
    [50, 'hightom', 'tomh', 1, 'normal', 'Tom agudo', /high tom|hi tom|tom agudo|tom alto|tom 1|tom$/],
    [51, 'ridecymbal', 'cymr', 0, 'cross', 'Platillo ride', /ride|platillo de ritmo/],
    [52, 'chinesecymbal', 'cymch', -2, 'cross', 'Platillo china', /chin/],
    [53, 'ridebell', 'rb', 0, 'diamond', 'Campana del ride', /ride bell|campana del ride|cúpula|cupula/],
    [54, 'tambourine', 'tamb', 1, 'cross', 'Pandereta', /tambourine|pandereta|pandero/],
    [55, 'splashcymbal', 'cyms', -2, 'cross', 'Platillo splash', /splash/],
    [56, 'cowbell', 'cb', 0, 'triangle', 'Cencerro', /cowbell|cencerro|campana de vaca/],
    [57, 'crashcymbalb', 'cymcb', -2, 'cross', 'Platillo crash 2', /crash (cymbal )?2/],
    [58, 'vibraslap', 'vibs', 3, 'normal', 'Vibraslap', /vibra ?slap/],
    [59, 'ridecymbalb', 'cymrb', 0, 'cross', 'Platillo ride 2', /ride (cymbal )?2/],
    [60, 'hibongo', 'boh', 3, 'normal', 'Bongó agudo', /hi(gh)? bongo|bong[oó] agudo|macho/],
    [61, 'lobongo', 'bol', 5, 'normal', 'Bongó grave', /lo(w)? bongo|bong[oó] grave|hembra|bong[oó]/],
    [62, 'mutehiconga', 'cghm', 3, 'cross', 'Conga aguda apagada', /mute hi(gh)? conga|conga apagada/],
    [63, 'openhiconga', 'cgho', 3, 'normal', 'Conga aguda', /open hi(gh)? conga|hi(gh)? conga|quinto|conga aguda/],
    [64, 'loconga', 'cgl', 5, 'normal', 'Conga grave', /low? conga|tumba|conga grave|conga/],
    [65, 'hitimbale', 'timh', 3, 'normal', 'Timbal agudo', /hi(gh)? timbale|timbal agudo|timbales?/],
    [66, 'lotimbale', 'timl', 5, 'normal', 'Timbal grave', /low? timbale|timbal grave/],
    [67, 'hiagogo', 'agh', 1, 'normal', 'Agogó agudo', /hi(gh)? agogo|agog[oó] agudo|agog[oó]/],
    [68, 'loagogo', 'agl', 3, 'normal', 'Agogó grave', /low? agogo|agog[oó] grave/],
    [69, 'cabasa', 'cab', 1, 'normal', 'Cabasa', /cabasa|afuch/],
    [70, 'maracas', 'mar', 1, 'normal', 'Maracas', /maraca|shaker|chaj/],
    [71, 'shortwhistle', 'whs', 0, 'normal', 'Silbato corto', /short whistle|silbato corto/],
    [72, 'longwhistle', 'whl', 0, 'normal', 'Silbato largo', /long whistle|silbato( largo)?/],
    [73, 'shortguiro', 'guis', 3, 'normal', 'Güiro corto', /short guiro|g[uü]iro corto/],
    [74, 'longguiro', 'guil', 3, 'normal', 'Güiro', /long guiro|g[uü]iro/],
    [75, 'claves', 'cl', 3, 'normal', 'Claves', /clave/],
    [76, 'hiwoodblock', 'wbh', 3, 'normal', 'Bloque de madera agudo', /hi(gh)? wood ?block|bloque de madera agudo|wood ?block|bloque|caja china/],
    [77, 'lowoodblock', 'wbl', 5, 'normal', 'Bloque de madera grave', /low? wood ?block|bloque de madera grave/],
    [78, 'mutecuica', 'cuim', 3, 'normal', 'Cuíca apagada', /mute cuica|cu[ií]ca apagada/],
    [79, 'opencuica', 'cuio', 3, 'normal', 'Cuíca', /cu[ií]ca/],
    [80, 'mutetriangle', 'trim', 0, 'cross', 'Triángulo apagado', /mute triangle|tri[aá]ngulo apagado/],
    [81, 'opentriangle', 'trio', 0, 'cross', 'Triángulo', /triangle|tri[aá]ngulo/]
  ].map(function (r) { return { midi: r[0], ly: r[1], lyShort: r[2], line: r[3], head: r[4], name: r[5], re: r[6] }; });
  var byMidiT = {}, byLyT = {};
  T.forEach(function (d) { byMidiT[d.midi] = d; byLyT[d.ly] = d; byLyT[d.lyShort] = d; });
  // otros nombres de LilyPond
  var ALIAS = { closedhihat: 42, hhc: 42, halfopenhihat: 46, hhho: 46, acousticsnare: 38, sna: 38, crashcymbala: 49, cymca: 49, ridecymbala: 51, cymra: 51, triangle: 81, tri: 81, guiro: 74, gui: 74, cymbal: 49, cym: 49, mutehibongo: 60, bohm: 60, openhibongo: 60, boho: 60, mutelobongo: 61, bolm: 61, openlobongo: 61, bolo: 61, muteloconga: 64, cglm: 64, openloconga: 64, cglo: 64, hiconga: 63, cgh: 63, timbale: 65, tim: 65, whistle: 72, wh: 72 };
  Object.keys(ALIAS).forEach(function (k) { if (!byLyT[k]) byLyT[k] = byMidiT[ALIAS[k]]; });

  function byMidi(m) { return byMidiT[m] || null; }
  function byLy(w) { return byLyT[w] || null; }
  function byName(text) {
    var t = String(text || '').toLowerCase().normalize('NFC');
    if (!t) return null;
    // gana la coincidencia más larga («charles con pedal» antes que «charles»)
    var best = null, bl = 0;
    T.forEach(function (d) { var m = t.match(d.re); if (m && m[0].length > bl) { best = d; bl = m[0].length; } });
    if (best) return best;
    if (/hi-?hat|charles|contratiempo/.test(t)) return byMidiT[42];
    if (/platillo|cymbal|plato/.test(t)) return byMidiT[49];
    return null;
  }
  // lugar en el pentagrama ↔ «nota» que se muestra (en clave de sol)
  function lineToDisplay(line) { var d = 38 - line; return { step: ((d % 7) + 7) % 7, oct: Math.floor(d / 7) }; }
  function displayToLine(step, oct) { return 38 - (oct * 7 + step); }
  function byDisplay(step, oct, head) {
    var line = displayToLine(step, oct), best = null;
    T.forEach(function (d) { if (d.line === line && (!best || (head && d.head === head && best.head !== head))) best = d; });
    return best;
  }
  // cabezas de nota: MusicXML ↔ MuseScore ↔ LilyPond
  var HEAD_MX = { normal: 'normal', cross: 'x', diamond: 'diamond', slash: 'slash', triangle: 'triangle', xcircle: 'circle-x' };
  function headToMusicXML(h) { return HEAD_MX[h] || null; }
  function headFromMusicXML(t) { t = String(t || '').trim(); for (var k in HEAD_MX) if (HEAD_MX[k] === t) return k; return t === 'cross' ? 'cross' : t === 'circle-x' ? 'xcircle' : t ? t : 'normal'; }
  // instrumento de una nota de percusión del modelo (por MIDI, por nombre o por su lugar)
  function of(p) { return (p.midi !== undefined && p.midi !== null && byMidi(p.midi)) || byName(p.inst) || byDisplay(p.step, p.oct, p.head) || byMidiT[38]; }
  return { of: of, list: T, byMidi: byMidi, byLy: byLy, byName: byName, lineToDisplay: lineToDisplay, displayToLine: displayToLine, byDisplay: byDisplay, headToMusicXML: headToMusicXML, headFromMusicXML: headFromMusicXML };
})();
