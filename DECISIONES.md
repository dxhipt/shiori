# Decisiones

Qué se decidió al construir Shiori y por qué. Las comprobaciones de las APIs son del 3 de diciembre de 2026.

## Fuentes y red

- **El proxy hace falta, pero es opcional.** Gutenberg y Standard Ebooks no envían cabeceras CORS en sus descargas, así que el navegador las bloquea. `proxy/worker.js` solo admite GET y HEAD, solo las rutas de su lista blanca, y revisa cada redirección. En local, Vite ejecuta ese mismo archivo en `/__proxy`. Sin proxy, la app enseña un enlace para descargar a mano.
- **Espejo oficial de Gutenberg como reserva.** gutenberg.org respondía 503 por mantenimiento. Si falla, se prueba `gutenberg.pglaf.org`, el espejo de la propia fundación.
- **Gutendex con reserva.** No respondió en ninguna prueba. Se le esperan 9 segundos y después se pregunta a Open Library, que enlaza parte del catálogo de Gutenberg (menos libros y sin idioma).
- **Standard Ebooks: solo sus novedades.** Su catálogo OPDS completo es para mecenas (401). Se usa el feed público de novedades, con unos 15 títulos, y un enlace a su buscador. Además, su web responde 403 a las peticiones que salen de Cloudflare: desde el proxy publicado no hay novedades ni descarga directa. Se respeta, no se intenta esquivar, y queda el enlace.
- **Google Books necesita clave.** Sin ella responde 429 con cuota diaria 0. La clave es opcional y se escribe en Ajustes. Sin clave, la app deja de intentarlo durante 24 horas.
- **Kitsu completa a AniList.** AniList no tiene muchas novelas web chinas, coreanas e inglesas (*Lord of the Mysteries*, *Shadow Slave*, *Reverend Insanity*). Kitsu sí, es gratis, sin clave y con CORS. Enlaza sus fichas con las de AniList, y con eso se quitan los duplicados. MangaUpdates rechaza peticiones de otras webs.
- **Buscar en español.** AniList y Kitsu casi no tienen títulos en español. Lo escrito se busca también con su título en inglés, que sale de Wikidata o, si no lo conoce, del traductor gratuito MyMemory. A MyMemory solo llega el texto de la búsqueda, y solo cuando parece español.
- **Solo español e inglés.** Open Library, Google Books y Gutenberg se filtran por esos idiomas. En AniList y Kitsu no se puede: no dicen a qué idiomas está traducida cada obra, y ocultar las que no lo dicen dejaría fuera casi todo. «En español» sale solo cuando consta; que no salga no significa que no exista.
- **Añadir a mano.** Ningún catálogo lo tiene todo: al final de los resultados se puede crear la ficha.
- **Límites de uso.** Open Library permite 1 petición por segundo y AniList 30 por minuto. Las peticiones se espacian y las respuestas se guardan un día.
- **Tiempos de espera a mano.** `AbortSignal.any` con `AbortSignal.timeout` no llegaba a saltar en WebKit y la búsqueda se quedaba colgada. Se usa un `AbortController` con `setTimeout`.
- **Sinopsis de AniList.** Suelen venir en inglés. No se traducen: haría falta un servicio externo.

## Archivos

- **zip.js en lugar de JSZip.** Lee trozos sueltos del archivo, sin cargar un CBZ de cientos de MB en la memoria del iPhone.
- **CBR convertido a CBZ al importar.** RAR obliga a descomprimir con WebAssembly. Se hace una sola vez y después se lee igual de rápido que un CBZ.
- **El selector de archivos no filtra por tipo.** iOS deja en gris los CBZ y CBR cuando se usa `accept`. El tipo se comprueba al importar.

## Lectores

- **foliate-js para EPUB.** Da paginación, posición exacta (CFI), índice y subrayados. El scroll continuo va capítulo a capítulo porque solo muestra uno a la vez: al final aparece «Siguiente capítulo», o se sigue tirando.
- **Columnas de píxeles enteros.** WebKit redondea el desplazamiento y, con anchos fraccionarios, algunos toques no pasaban página. El margen se ajusta para que el ancho sea entero, y un toque ya no lanza la animación de encaje de foliate-js.
- **La posición guardada no la mueve la maquetación.** Girar el móvil o cambiar la letra recoloca el texto, pero solo pasar página guarda una posición nueva.
- **Nada de scripts dentro de los EPUB.** El lector los muestra en un iframe del mismo origen, así que una CSP en la versión compilada impide que se ejecuten. En desarrollo no hay CSP, porque Vite necesita scripts en línea.
- **PDF con el lector de cómics.** Se trata como páginas de imagen, con los mismos modos y zoom.

- **Traducción con Workers AI en el propio proxy.** Los traductores gratuitos sin clave dan unas 5.000 letras al día, menos que un capítulo. Cloudflare regala 10.000 «neuronas» diarias. Se usa Gemma 4 (26B) y, si falla o se salta un párrafo, Llama 3.1 (8B). En el plan gratuito no se puede gastar dinero: al llegar al tope, da error.
- **La traducción cambia el texto, no la estructura.** Cada párrafo va entero a un solo nodo y los demás se vacían, para que las posiciones sigan valiendo. Se pierden las cursivas sueltas dentro de un párrafo.
- **Posiciones y subrayados recuerdan si eran de la traducción.** Al cambiar de idioma se va al principio del párrafo. Un subrayado solo se pinta sobre el texto en el que se hizo.
- **Las traducciones no van en la copia de seguridad.** Se pueden volver a generar.
- **No se repiten estilos iguales en el lector.** Recargaba la tipografía al terminar de abrir y, en WebKit, a veces reabría una página antes.

## App

- **Rutas con `#` y `base: './'`.** Funciona igual en la subcarpeta de GitHub Pages, en Netlify y en Vercel, sin reglas de redirección.
- **Las actualizaciones se ofrecen, no se aplican solas.** Recargar en mitad de una lectura sería peor que esperar.
- **Recuperar una copia junta, no reemplaza.** Nunca se pierde lo que ya había. La clave de Google Books no sale en la copia.
- **El nombre interno de la base de datos (`shiori`) no cambia** aunque se cambie el nombre de la app. Si cambiara, se perdería la biblioteca.

## Pruebas

- **WebKit de Playwright no es Safari de iOS.** Usa el mismo motor, pero no prueba la instalación, el selector de archivos de iOS, las zonas seguras ni el uso sin conexión. Este último se prueba en Chrome.
- **Errores de foliate-js al cerrar.** A veces deja un repintado pendiente y escribe un error en la consola. No afecta a nada y las pruebas lo ignoran.
- **Avisos de `npm audit`.** Los 4 moderados vienen de `workbox-build`, que solo se usa al compilar y no llega a la app. El arreglo que propone npm es volver a una versión anterior de `vite-plugin-pwa`.
