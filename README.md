# Transcriptor musical braille

Convierte partituras de musicografía braille (.brf, .bra, .txt) a MusicXML, con la letra de las obras vocales, y de MusicXML a braille (.bra o .brf).

También trabaja con LilyPond:

- Braille → LilyPond (.ly), además de MusicXML.
- LilyPond (.ly) → braille.
- LilyPond → MusicXML y MusicXML → LilyPond.

Copia facsimilar (Formato): cada sistema de la tinta empieza una sección en braille y se marca el cambio de página impresa, con los saltos que traen los MusicXML y los archivos de MuseScore.

Interfaz: una sola partitura abierta, con barra de menús (Alt o F10): Archivo (abrir cualquier formato, guardar braille y exportar), Edición, Formato, Ver, Reproducir y Ayuda.

Estado: en desarrollo, publicado para pruebas.

Usar en línea: https://soluciones-accesibles.github.io/transcriptor-musical-braille/ (también se puede descargar el archivo `index.html` y abrirlo directamente en Chrome o Edge, sin conexión).

En desarrollo (`fuente/`): modo libro (separa texto y ejemplos musicales de un libro braille, con la digitación p i m a en líneas aparte) y exportación a MuseScore (.mscz). Todavía no están en la página.

## Licencia

Software libre bajo la licencia GNU GPL 3.0 (ver `LICENSE`). Desarrollado por Soluciones Accesibles.

El sonido de piano es el Salamander Grand Piano V2 (Yamaha C5), grabado por Alexander Holm, licencia CC BY 3.0.
Cuerdas, maderas, metales, arpa, timbales y percusión: VSCO 2 Community Edition (Versilian Studios), dominio público (CC0); órgano grabado por Simon Dalzell (Ivy Audio). Son las mismas grabaciones del Anotador Musical Braille.
Voces sin letra («Aah» y «Ooh»): las mismas de Corole, banco MS Basic de MuseScore (FluidR3 de Frank Wen, FluidR3Mono de Michael Cowgill, adaptado por S. Christian Collins), licencia MIT.
El sonido de guitarra clásica son muestras de «quartertone» (Freesound), tomadas de tonejs-instruments (Nicholaus Brosowsky), licencia CC BY 3.0.
