# Shiori

App personal para leer y llevar la cuenta de novelas ligeras, manga y libros. Se instala en el iPhone desde Safari, funciona sin conexión y guarda todo en el propio móvil: no hay cuentas ni servidor.

- [Probarla en el iPhone desde el PC](#probarla-en-el-iphone-desde-el-pc)
- [Publicarla gratis](#publicarla-gratis)
- [Activar las descargas gratis](#activar-las-descargas-gratis-proxy)
- [Leer en español un libro en inglés](#leer-en-español-un-libro-en-inglés)
- [Instalarla en el iPhone](#instalarla-en-el-iphone)
- [Pasar libros del PC al iPhone](#pasar-libros-del-pc-al-iphone)
- [Copias de seguridad](#copias-de-seguridad)
- [Google Books (opcional)](#google-books-opcional)
- [Añadir una fuente de lectura](#añadir-una-fuente-de-lectura)
- [Para desarrollar](#para-desarrollar)

## Probarla en el iPhone desde el PC

Necesitas [Node.js](https://nodejs.org) 22.12 o posterior, y el PC y el iPhone en la misma Wi-Fi.

```powershell
npm install
```

```powershell
npm run dev -- --host
```

En la terminal salen una o varias líneas `Network`. Abre en Safari la de tu Wi-Fi, que suele empezar por `192.168.1.` (la `192.168.56.1` es de VirtualBox y no sirve). Por ejemplo: `http://192.168.1.19:5173/`. Ese número puede cambiar al reiniciar el router.

**Si no carga**, el Firewall de Windows está cerrando el paso. Abre PowerShell **como administrador** y ejecuta:

```powershell
New-NetFirewallRule -DisplayName "Shiori (desarrollo)" -Direction Inbound -Protocol TCP -LocalPort 5173 -Action Allow -Profile Private
```

La regla solo vale en redes privadas. Si tu Wi-Fi está como pública, cámbiala en Configuración > Red e Internet > Wi-Fi > propiedades de tu red. Si tienes un antivirus con su propio cortafuegos (Kaspersky, por ejemplo), puede que tengas que permitirlo también ahí.

Para quitar la regla:

```powershell
Remove-NetFirewallRule -DisplayName "Shiori (desarrollo)"
```

Así sirve para probar, pero no para el día a día. Sin HTTPS, Safari no permite usarla sin conexión ni mantener la pantalla encendida. Además, lo que guardes en esa dirección **no pasa** a la versión publicada, salvo con una copia de seguridad.

## Publicarla gratis

Elige **una** opción y no cambies después de dirección: la biblioteca va unida a ella. Si algún día cambias, haz antes una copia de seguridad.

### Opción A: GitHub Pages (recomendada, se actualiza sola)

1. Crea una cuenta en [github.com](https://github.com) y un repositorio nuevo, vacío y **público** (Pages es gratis en repositorios públicos). Por ejemplo, `shiori`. Se publica el código, nunca tus libros.
2. En el repositorio, entra en **Settings > Pages** y en **Source** elige **GitHub Actions**.
3. En la carpeta del proyecto, con [Git](https://git-scm.com/download/win) instalado, ejecuta estas órdenes, cambiando `TU-USUARIO`:

   ```powershell
   git init -b main
   ```

   ```powershell
   git add .
   ```

   ```powershell
   git commit -m "Shiori"
   ```

   ```powershell
   git remote add origin https://github.com/TU-USUARIO/shiori.git
   ```

   ```powershell
   git push -u origin main
   ```

4. Abre la pestaña **Actions** y espera a que salga la marca verde (un par de minutos).
5. Tu app está en `https://TU-USUARIO.github.io/shiori/`.

Cada vez que subas cambios se publica otra vez, y la app te avisa de que hay una versión nueva.

### Opción B: Netlify (sin Git)

1. Compila:

   ```powershell
   npm run build
   ```

2. Entra en [app.netlify.com/drop](https://app.netlify.com/drop) y arrastra la carpeta `dist`.
3. Crea la cuenta gratuita cuando te lo pida; si no, la página caduca. Para actualizarla, arrastra la nueva `dist` en la sección **Deploys** del mismo sitio.

### Opción C: Vercel

Con el código ya en GitHub, entra en [vercel.com/new](https://vercel.com/new), importa el repositorio y pulsa **Deploy**. Detecta Vite solo.

## Activar las descargas gratis (proxy)

Project Gutenberg no deja que otra web descargue sus libros directamente. Para leerlos con un toque hace falta un intermediario muy pequeño, que está en `proxy/worker.js`. Solo deja pasar unas pocas direcciones y no guarda nada. Cloudflare lo aloja gratis.

**Standard Ebooks** rechaza las peticiones que vienen de Cloudflare. Sus libros también son gratis y legales, pero hay que descargar el EPUB en su web e importarlo: la app te pone el enlace en «Gratis para leer».

**Sin el proxy funciona todo lo demás.** En los libros gratuitos verás un botón para descargarlos en Safari e importarlos a mano.

1. Crea una cuenta gratuita en [dash.cloudflare.com](https://dash.cloudflare.com/sign-up).
2. En **Workers & Pages**, crea un Worker a partir del ejemplo «Hello World», llámalo `shiori-proxy` y pulsa **Deploy**.
3. Pulsa **Edit code**, borra lo que haya, pega el contenido de `proxy/worker.js` y vuelve a pulsar **Deploy**.
4. En **Settings > Variables and Secrets** añade una variable de texto llamada `ALLOWED_ORIGINS` con la dirección de tu app **sin carpeta ni barra final**, por ejemplo `https://TU-USUARIO.github.io`. Así nadie más puede usar tu proxy desde otra web.
5. Copia la dirección del Worker (`https://shiori-proxy.TU-CUENTA.workers.dev`) y pégala en la app, en **Ajustes > Fuentes y conexión**.

Si prefieres no escribirla en cada móvil y usas GitHub Pages, guárdala en el repositorio: **Settings > Secrets and variables > Actions > Variables**, con el nombre `VITE_PROXY_URL`. Después lanza la publicación otra vez desde **Actions**.

También puedes desplegarlo desde la terminal. Pon antes tu dirección en `ALLOWED_ORIGINS`, dentro de `proxy/wrangler.toml`:

```powershell
npx wrangler deploy --config proxy/wrangler.toml
```

## Leer en español un libro en inglés

En el lector de EPUB, toca el centro de la pantalla y después el icono de idiomas (**文A**). El capítulo se va traduciendo, empezando por la página que tienes delante, y el siguiente se adelanta solo. Otro toque vuelve al original.

- La hace una inteligencia artificial: se entiende bien, pero puede equivocarse y no iguala a una edición oficial.
- Lo traducido se guarda en el móvil. Volver a leerlo no gasta y funciona sin conexión.
- Es gratis, con un tope diario que se renueva a las 00:00 UTC. Si se acaba, la app avisa y el resto se queda en el idioma original.
- El texto del capítulo se envía a tu proxy de Cloudflare para traducirlo.
- Solo funciona con EPUB. En manga, cómic y PDF las páginas son imágenes.

**Para activarla** hace falta el proxy del apartado anterior y un paso más: en el Worker, **Bindings > Add binding > Workers AI**, con el nombre de variable `AI`. Si lo creaste antes de que existiera la traducción, pega también el código nuevo de `proxy/worker.js`.

## Instalarla en el iPhone

> **Instálala antes de empezar a usarla.** La app instalada y la pestaña de Safari guardan bibliotecas distintas. Lo que añadas en Safari no aparecerá en la app.

1. Abre en **Safari** la dirección publicada (la de `https://`).
2. Toca **Compartir** (el cuadrado con la flecha; en algunas versiones está dentro de **···**).
3. Elige **Añadir a pantalla de inicio**. Si aparece **Abrir como app web**, déjalo activado.
4. Abre Shiori **desde su icono** y úsala siempre desde ahí. La primera vez, déjala abierta unos segundos con conexión para que se guarde entera.

Si ya habías añadido cosas en Safari, haz allí una copia en **Ajustes > Guardar biblioteca y progreso** y recupérala en la app instalada.

**Borrar el icono borra también la biblioteca.** Haz antes una copia.

## Pasar libros del PC al iPhone

La app abre **EPUB, PDF, CBZ y CBR** sin protección (DRM).

Con iCloud Drive:

1. En el PC, instala [iCloud para Windows](https://apps.microsoft.com/detail/9pktq5699m62) o entra en [icloud.com/iclouddrive](https://www.icloud.com/iclouddrive).
2. Copia los archivos en una carpeta, por ejemplo `Libros`.
3. En el iPhone, abre Shiori y toca **+** en la Biblioteca. En el selector, elige **iCloud Drive** y marca uno o varios archivos.

También valen Google Drive, OneDrive o Dropbox si tienes su app en el iPhone y la activas en la app Archivos, o un cable USB con la app **Dispositivos Apple** de Windows.

- Los volúmenes de una misma serie se agrupan solos si el nombre lleva el número: `Kaze v01.cbz`, `Kaze v02.cbz`…
- Para unir un archivo a una ficha que ya tienes, ábrela y toca **Adjuntar mi archivo** o **Añadir otro volumen**.
- La app guarda su propia copia. Después puedes borrar el original de iCloud.

## Copias de seguridad

Todo vive en el iPhone, así que conviene guardar una copia de vez en cuando. En **Ajustes > Copia de seguridad**:

- **Guardar biblioteca y progreso**: un archivo pequeño con fichas, progreso, notas, subrayados y estadísticas. Es el que conviene hacer a menudo. Elige **Guardar en Archivos** e iCloud Drive.
- **Guardar también los libros**: un ZIP con todo lo anterior y los archivos. Puede ocupar mucho.
- **Recuperar una copia**: acepta cualquiera de los dos. Junta la copia con lo que ya tengas, no lo borra.

La copia no incluye la clave de Google Books; tendrías que volver a escribirla.

## Google Books (opcional)

Google ya no permite buscar sin una clave. Sin ella, los libros salen de Open Library, que suele bastar. Con ella aparecen más ediciones y sinopsis en español. Es gratis:

1. Entra en [console.cloud.google.com](https://console.cloud.google.com), crea un proyecto y activa **Books API** en la biblioteca de APIs.
2. En **Credenciales**, crea una **clave de API**. Restríngela a Books API y a la dirección de tu app.
3. Pégala en **Ajustes > Fuentes y conexión**.

## Añadir una fuente de lectura

Solo fuentes oficiales y legales, que permitan la descarga. Una fuente es un objeto que cumple la interfaz `Source` (`src/sources/types.ts`):

1. Crea `src/sources/mifuente.ts`:

   ```ts
   import type { Source } from './types.ts'
   import { cached } from '../lib/net.ts'

   interface Libro { id: string; titulo: string; autor: string; portada?: string }

   export const miFuente: Source = {
     id: 'mifuente',            // único y fijo: se guarda en las fichas
     name: 'Mi fuente',         // lo que se ve en la app
     filters: ['all', 'free'],  // en qué filtros de Buscar participa

     async search(query, _filter, signal) {
       const url = `https://api.ejemplo.org/libros?q=${encodeURIComponent(query)}`
       // Guarda la respuesta un día y deja 1 segundo entre peticiones.
       const libros = await cached<Libro[]>(`mifuente:${query}`, url, { gap: 1000, signal })
       return libros.map(l => ({
         kind: 'book', title: l.titulo, altTitles: [], authors: [l.autor], genres: [], coverUrl: l.portada,
         refs: [{ provider: 'mifuente', id: l.id }],
         free: { sourceId: 'mifuente', data: l.id }, // hace que aparezca «Leer ahora»
       }))
     },

     // Página a la que se manda al lector si no se puede descargar desde la app.
     browseUrl: q => `https://ejemplo.org/buscar?q=${encodeURIComponent(q)}`,
     // Direcciones del EPUB: se prueban en orden.
     downloadUrls: id => [`https://ejemplo.org/descargas/${id}.epub`],
   }
   ```

2. Añádela a la lista `SOURCES` de `src/sources/index.ts`.
3. Añade su dominio y sus rutas a `ALLOWED` en `proxy/worker.js`, y vuelve a desplegar el Worker. Sin esto, el proxy la rechaza.

Para un buscador que solo da fichas, sin lectura, cumple `Provider` y añádelo a `PROVIDERS`.

## Para desarrollar

| Orden | Qué hace |
| --- | --- |
| `npm run dev` | App en local, con el proxy incluido |
| `npm test` | Comprueba los tipos y la lógica |
| `npm run build` | Compila en `dist` |
| `npm run preview` | Sirve lo compilado |
| `npm run e2e` | Prueba la app entera a 390×844 en Chrome y en WebKit, el motor de Safari |
| `npm run iconos` | Vuelve a generar los iconos |

Antes del primer `npm run e2e`, ejecuta `npx playwright install webkit`. También necesita tener Chrome instalado.

El nombre de la app se cambia solo en `src/config.ts`. Las decisiones técnicas están en `DECISIONES.md`.
