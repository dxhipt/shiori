# Proyecto: app de lectura para el móvil (novelas ligeras, manga y libros)

## Contexto
Quiero una app para leer en el móvil, de uso personal: **novelas ligeras, manga, cómics y libros de ficción**.
- Nombre provisional: **Shiori** ("marcapáginas" en japonés), fácil de cambiar en un solo sitio.
- **Solo para móvil.** Uso **Windows** y un **iPhone** (no tengo Mac), así que será una **PWA**: la publico gratis y en el iPhone la instalo desde Safari con "Compartir → Añadir a pantalla de inicio". Tiene que abrirse a pantalla completa y sentirse como una app nativa.
- **Biblioteca y progreso guardados en el propio móvil.** Sin cuentas ni servidor propio.
- **Gratis**: solo APIs públicas y gratuitas, sin claves de pago.
- Interfaz en **español**.

Lo esencial: **busco un libro, manga o novela ligera, lo añado a mi biblioteca y la app guarda mi progreso**. Puedo leer dentro de la app los libros gratuitos y legales y los archivos que yo importe, y llevar el seguimiento de lo que leo en otro sitio.

**Solo fuentes legales.** Nada de webs que suben manga o novelas sin permiso. Las fuentes de lectura van en módulos separados (una interfaz común `Source`) para poder añadir más fuentes oficiales en el futuro.

Trabaja por fases, compila y prueba al final de cada una, y no me preguntes nada salvo que estés bloqueado. Apunta las decisiones importantes en `DECISIONES.md`.

## Stack
- Vite + React + TypeScript + Tailwind CSS.
- `vite-plugin-pwa`: manifest, iconos, `apple-touch-icon` y caché de la app para que la biblioteca y los libros descargados se abran sin conexión.
- **Dexie (IndexedDB)** para la biblioteca y el progreso. Los archivos de libros, en IndexedDB u OPFS. Llama a `navigator.storage.persist()`.
- Lectores:
  - **EPUB**: `foliate-js` o `epub.js`.
  - **PDF**: `pdf.js`.
  - **CBZ** (manga y cómic): `JSZip`. **CBR**: `libarchive.js` si funciona bien en iOS; si no, apúntalo y deja solo CBZ.
- Requisitos de iOS: `viewport-fit=cover` con safe areas, inputs de 16 px como mínimo, gestos táctiles fluidos y sin zoom accidental fuera del lector.
- Vitest para la lógica (cálculo de progreso, estadísticas, importar y exportar).
- Comprueba primero que hay Node.js LTS (`node -v`); si no, dime cómo instalarlo en Windows y para.

## Búsqueda (APIs gratuitas)
Una pestaña **Buscar** con un solo campo y filtros por tipo: **Todo / Libros / Manga / Novelas ligeras / Gratis para leer**. Lanza las búsquedas en paralelo y junta los resultados, quitando duplicados.

| Qué | API | Para qué |
|---|---|---|
| Libros | **Open Library** (`openlibrary.org/search.json`, portadas de `covers.openlibrary.org`) y **Google Books** (sin clave) | Ficha, portada, autor, año, páginas y sinopsis |
| Manga y novelas ligeras | **AniList** (GraphQL público, gratuito; `format: MANGA, ONE_SHOT, NOVEL`) | Portada, autores, estado (en emisión / terminado), número de capítulos y volúmenes, géneros y sinopsis |
| Gratis para leer | **Gutendex** (catálogo de Project Gutenberg) y **Standard Ebooks** (OPDS) | Libros de dominio público que se descargan en EPUB y se leen dentro de la app |

- Comprueba los límites de uso y las condiciones de cada API y respétalos: caché de resultados, `debounce` al escribir y sin peticiones en bucle.
- Algunas descargas (los EPUB de Gutenberg o Standard Ebooks) pueden no permitir CORS. En ese caso, crea un **Cloudflare Worker gratuito** que haga de proxy **solo para esos dominios** (lista blanca) y guíame para desplegarlo. Si no hace falta, no lo crees.
- **Resultado de búsqueda**: tarjeta con portada, título, autor, tipo (Libro / Manga / Novela ligera), año y, si los tiene, capítulos o volúmenes. Al tocarla se abre la **ficha**: portada grande, sinopsis, géneros, datos y los botones:
  - **"Añadir a la biblioteca"**, eligiendo estantería.
  - **"Leer ahora"**, si es de dominio público: lo descarga y lo abre.
  - **"Adjuntar mi archivo"**, para vincular un EPUB, PDF o CBZ que yo tenga.

## Biblioteca
- Cuadrícula de portadas (y vista de lista), con una **barra de progreso** sobre cada portada.
- **Estanterías**: Leyendo, Quiero leer, Terminados, En pausa y Abandonados.
- Filtros por tipo, buscador dentro de la biblioteca y orden: último leído, título, autor, progreso o fecha añadida.
- Arriba, un carrusel **"Seguir leyendo"** con los últimos abiertos.
- **Importar archivos** desde la app Archivos del iPhone (EPUB, PDF, CBZ y CBR si se puede). Lee el título, el autor y la portada del propio archivo, y ofrece buscar la ficha en las APIs para completar los datos.
- **Dos tipos de entrada**:
  1. **Con archivo**: se lee en la app y el progreso se guarda solo, en la posición exacta.
  2. **Solo seguimiento**: un manga o novela que leo en otro sitio (por ejemplo, en la app oficial). El progreso lo marco yo: capítulo, volumen o página, con un botón rápido **"+1 capítulo"** desde la biblioteca y la ficha. Se puede adjuntar un archivo más tarde.
- Al llegar al final, pregunta si lo marco como terminado y me deja poner una **nota de 1 a 5 estrellas** y una reseña corta.

## Lector de libros y novelas ligeras (EPUB)
- **Paginado** (pasar página tocando los lados o deslizando) o **scroll continuo**.
- **Ajustes de lectura** en un panel que sale desde abajo:
  - tamaño de letra;
  - fuente (con serifa, sin serifa y una muy legible, por ejemplo Literata y Atkinson Hyperlegible);
  - interlineado, márgenes y justificado;
  - tema: claro, sepia, oscuro y negro puro.
  Los ajustes se recuerdan para todos los libros, con la opción de cambiarlos para uno solo.
- **Índice** de capítulos, porcentaje leído y "**x min para acabar el capítulo**" (calculado con mi velocidad de lectura).
- **Marcadores, subrayados con colores y notas**, con una lista para ir a cada uno.
- Tocar el centro de la pantalla muestra u oculta las barras. Al volver, la app me deja donde lo dejé, al carácter exacto.
- Mantener la pantalla encendida mientras leo (Wake Lock API, si el navegador la soporta).

## Lector de manga y cómic (CBZ, PDF de imágenes)
- **Modos de lectura**: **derecha a izquierda** (manga, por defecto si es manga), **izquierda a derecha** (cómic) y **vertical continuo** (webtoon/manhwa). Se recuerda por título.
- Zoom con dos dedos y doble toque, y ajuste a ancho o a alto.
- **Doble página** con el móvil en horizontal.
- Precarga de las páginas siguientes para que pasar página sea instantáneo.
- Barra inferior con deslizador de páginas y miniaturas.
- Si un título tiene varios volúmenes o archivos, se agrupan bajo la misma ficha, ordenados, y al acabar uno ofrece abrir el siguiente.

## Estadísticas
- Tiempo leído hoy, esta semana y en total; páginas o capítulos por día; racha de días leyendo.
- **Reto anual**: "Quiero leer N libros este año", con su barra de progreso.
- Libros y mangas terminados por mes y géneros que más leo.

## Ajustes
- Ajustes de lectura por defecto, dirección por defecto del manga y mantener la pantalla encendida.
- **Exportar e importar** la biblioteca y el progreso a un archivo JSON (los libros importados, opcionalmente, en un ZIP aparte), para no perder nada si cambio de móvil.
- Espacio usado por los archivos, con la opción de borrar los descargados de los libros terminados.
- Borrar todos los datos (con confirmación propia, nada de `alert`).

## Diseño
- Oscuro por defecto (también modo claro), con las **portadas como protagonistas**: grandes, con esquinas redondeadas y sombra suave.
- Limpio y tranquilo, sin distracciones en el lector.
- Barra inferior con 4 pestañas: **Biblioteca, Buscar, Estadísticas y Ajustes**.
- Animaciones suaves al abrir un libro (la portada se expande) y al cambiar de pestaña.
- Icono propio: un marcapáginas sobre un libro abierto.
- Estados vacíos útiles: "Tu biblioteca está vacía. Busca algo para leer o importa un archivo".

## Fases (compila y prueba al final de cada una)
1. Proyecto, PWA, diseño base con las 4 pestañas y modelo de datos en Dexie.
2. Búsqueda (Open Library, Google Books, AniList), ficha y añadir a la biblioteca con estanterías. Seguimiento manual con "+1 capítulo".
3. Importar archivos y lector EPUB completo con progreso automático, ajustes, índice, marcadores y subrayados.
4. Lector de manga y cómic (CBZ, PDF) con sus modos de lectura.
5. "Gratis para leer" (Gutendex y Standard Ebooks), con el proxy solo si hace falta.
6. Estadísticas, reto anual, exportar e importar, gestión del espacio.
7. Pulido visual y prueba completa en 390×844 (con Playwright si puedes).

## Probar y publicar
- Para probar en el iPhone mientras desarrollas: `npm run dev -- --host` y abrir en Safari la IP de mi PC (misma Wi-Fi). Dime la URL y, si hace falta, cómo abrir el puerto en el Firewall de Windows.
- Publicación gratis con HTTPS en **GitHub Pages** (con GitHub Actions), Netlify o Vercel. Guíame paso a paso.
- Escribe `LEEME.md` en español con:
  - Cómo instalarla en el iPhone. **Avisa** de que hay que instalarla antes de empezar, porque la app instalada no comparte la biblioteca con la pestaña de Safari.
  - Cómo pasar archivos EPUB, PDF o CBZ del PC al iPhone (por ejemplo, con iCloud Drive) e importarlos.
  - Cómo hacer copias de seguridad.
  - Cómo añadir una fuente de lectura nueva (la interfaz `Source`).
