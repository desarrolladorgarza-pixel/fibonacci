# Guía de continuidad para agentes (Codex, Claude Code u otro)

Lee este archivo completo antes de tocar nada. Resume qué es el proyecto, cómo se corre, cómo
está armado, qué se decidió y por qué, qué está probado y qué falta. El detalle de uso para
personas está en `README.md`; aquí está lo que necesita quien continúa el desarrollo. La guía de
todo el repositorio (incluido el otro proyecto, Fibonacci) está en `../AGENTS.md`.

Idioma de trabajo: **español** (código, comentarios, textos de la interfaz y respuestas al dueño
del proyecto). Los nombres de funciones y variables del módulo `wms/` están en español a propósito.

## 1. Qué es

`ar-catalog/` es una web estática (HTML + JS de módulos, sin framework y sin paso de compilación
para desarrollar) con tres piezas de realidad aumentada para Ciosa (distribuidora de autopartes,
ciosa.com):

| Pieza | Entrada | Qué hace | Estado |
| --- | --- | --- | --- |
| Catálogo AR | `index.html` + `app.js` | Una autoparte del catálogo en 3D/AR con fichas, vista explosionada, foto real y giro 360° | Funciona; ver §3b |
| Cable THW | `cable-thw.html` | Vista explotada 3D de un cable THW-LS/THHW-LS que se desarma por componentes | Funciona; ver §3c |
| **Pedidos del WMS en AR** | `wms/index.html` | Tablero de pedidos pendientes y acomodo en tarimas, en 3D/AR a escala real | **Línea de trabajo activa** |

La carpeta vive dentro del repositorio `fibonacci`, cuyo resto (`fibonacci/`, `tests/`, `CODEX.md`,
etc.) es **otro proyecto sin relación** (un agente en Python, descrito en `../AGENTS.md`). No
mezcles dependencias entre los dos: `ar-catalog/` es autónoma y puede moverse a su propio repositorio tal cual.

## 2. Arranque en un servidor nuevo

Requisitos: Node 22 o superior, Python 3.11 o superior. Sin base de datos, sin backend, sin llaves ni
variables de entorno.

```bash
cd ar-catalog
npm ci                                   # three, model-viewer, qrcode-generator, esbuild
npm run serve                            # http://localhost:8080  (wms en /wms/)
npm run wms:packing                      # valida el acomodo, sin navegador
```

Las pruebas con navegador y varias herramientas usan Playwright, que **no** está en
`package.json` (en el entorno original venía preinstalado). En un servidor nuevo:

```bash
npm i -D playwright && npx playwright install --with-deps chromium
npm run wms:test                         # recorre la página en escritorio y teléfono
npm run wms:single && npm run wms:single:test   # HTML único y su prueba sin red
```

Solo si vas a regenerar texturas o modelos (no hace falta para desarrollar la página):

```bash
python3 -m venv .venv-blender && .venv-blender/bin/pip install bpy   # Blender 5.3 como módulo; ~1 GB
pip install openpyxl pillow              # import_orders.py y cutout.py
```

`node_modules/`, `.venv-blender/` y `dist/` no se versionan (`.gitignore`).

## 3. Módulo WMS: cómo funciona

El usuario pregunta por texto, voz o pestañas; `intencion()` clasifica la pregunta con expresiones
regulares (no hay modelo de lenguaje) y cada intención genera en el navegador un GLB que
`<model-viewer>` muestra en 3D y proyecta en AR.

| Intención | Pregunta típica | Vista | Función en `wms/app.js` |
| --- | --- | --- | --- |
| `tablero` | ¿Cuántos pedidos están pendientes por procesar? | Pantalla sobre un mueble con indicadores | `verTablero` |
| `tarima` | Proyéctalos en la tarima | Una tarima cargada por capas, % ocupado | `verTarima(false)` |
| `capacidad` | ¿Cuántos pedidos más caben? | La misma tarima y qué pedidos entran o no | `verTarima(true)` |
| `simula` | Simula que llegan más pedidos | Varias tarimas en fila | `simula` → `verTarimas` |
| `reinicia` | Quita los simulados | Vuelve a los pedidos reales | `reinicia` |

Flujo de datos:

```
Excel del WMS ──tools/import_orders.py──▶ wms/pedidos.json ─┐
ciosa.com ──────tools/fetch_brands.mjs──▶ wms/marcas.json ──┼─▶ wms/app.js
Blender ──tools/blender_wms.py──▶ wms/assets/* ──tools/pack-assets.mjs──▶ wms/assets.json ─┘
                                                                              │
              packing.js (acomodo) ─▶ scenes.js (escena) ─▶ glb.js (bytes GLB) ─▶ <model-viewer>
```

Archivos:

- `wms/packing.js` — acomodo, sin DOM (corre en Node). `TARIMA` (1200 × 1000 mm, 1500 mm de carga,
  base de 144 mm, 1 000 kg). `resumenPedido(p)` → `{piezas, m3, kg, renglones, sinMedidas}`.
  `acomoda(pedidos)` → `{cajas, fuera, alto, capas, faltan}`: por capas, artículos de mayor a menor
  volumen, la altura de cada capa se elige por densidad y las filas repiten el mismo artículo
  (eficiencia ≈ 0.8). `carga(fijos, candidatos)` mete pedidos **completos** en orden de llegada y
  devuelve `{plan, dentro, agregados, rechazados, ocupacion, libreM3, …}`.
- `wms/glb.js` — escritor de GLB sin dependencias: `Glb` (texturas compartidas, materiales con
  color/normal/oclusión/emisión, mallas de varias primitivas, nodos, una animación «Armado»),
  `Cajas`, `Placas`, `panel`.
- `wms/scenes.js` — arma las escenas: `tablero(d)` (mueble de Blender + pantalla dibujada en un
  canvas de 2048 × 1152 por `pantallaLienzo`), `tarimaCargada` y `tarimasCargadas` (madera, marcas
  en el piso, una malla por capa con el cartón de cada marca y una etiqueta del color del pedido,
  letrero con poste, animación capa por capa; `PASO_CAPA = 0.14`).
- `wms/app.js` — estado, intenciones, vistas, simulación (`simulaLlegada`: lotes de 6, máximo 18,
  folios `SIM-0001…`, generador con semilla, siempre da lo mismo), quitar y regresar pedidos
  (`alterna`, con «Deshacer»), fichas sobre la escena, voz, botón de AR. Expone
  `window.wms = {datos, estado, pregunta, intencion, estaticas}` para las pruebas. Admite `?q=texto`.
- `wms/index.html`, `wms/styles.css` — interfaz. Identidad de Ciosa: naranja `#ff8300` (hover
  `#e67300`), grises `#2d2d2d` / `#3f3f3f` / `#474747` / `#f1f1f1`, familia
  `'Swiss721BT-Roman','Swiss 721 BT','Helvetica Neue',Helvetica,Arial,sans-serif`. La fuente no se
  incrusta (licencia comercial); cae a Helvetica o Arial.
- `wms/pedidos.json` — 10 pedidos, 154 renglones, 1 081 piezas, 1.78 m³, 641.7 kg. Medidas y peso
  son **por unidad**. `wms/datos/muestra_10_pedidos_2026-12-10.xlsx` es el Excel de origen.
- `wms/marcas.json` — marca por artículo (154): Total Parts 62, Injetech 63, Dynamik 26, otras 3.
- `wms/assets/` — salida de Blender (mallas `.bin` + `.json`, texturas `.jpg`, logotipos `.png`).
  `wms/assets.json` es lo mismo en base64 y **es lo único que la página lee**.
- `wms/tablero.glb`, `wms/tarima.glb` — escenas iniciales estáticas para Scene Viewer (Android
  sin WebXR). Las regenera `npm run wms:save`.

Herramientas (`tools/`):

| Archivo | Uso |
| --- | --- |
| `import_orders.py <excel>` | Excel → `wms/pedidos.json`. Columnas: `pedido_id, folio, entrega, fecha_registro, posicion, material, descripcion, cantidad, umedida, largo_mm, ancho_mm, alto_mm, peso_kg` y opcional `cliente` |
| `fetch_brands.mjs` | Marca de cada artículo desde ciosa.com → `wms/marcas.json` (con proxy: `NODE_USE_ENV_PROXY=1`) |
| `blender_wms.py --logos tools/logos [--samples 64] [--only tarima\|pantalla\|cajas]` | Hornea en Cycles tarima, mueble y cartones → `wms/assets/` |
| `raster-logos.mjs` | SVG → PNG transparente para los cartones (`tools/logos/fuente/` → `tools/logos/`) |
| `pack-assets.mjs` | `wms/assets/*` → `wms/assets.json`. **Córrelo después de cada horneado** |
| `build-wms.mjs [--save]` | Prueba de punta a punta; `SHOTS=<carpeta>` guarda capturas |
| `check-packing.mjs` | Sin traslapes ni cajas fuera de la tarima |
| `build-single.mjs` | `dist/pedidos-ar.html` y `wms/pedidos-ar.html`: todo en un archivo, que abre con doble clic o publicado. **El segundo se versiona: reconstruye y súbelo cada vez que cambie `wms/`** |
| `check-single.mjs` | Abre ese archivo desde disco y sin red |
| `check-compat.mjs` | Simula un navegador sin `roundRect`, `createImageBitmap` ni `Array.at`, y comprueba el aviso en pantalla cuando los datos no llegan |
| `qr.mjs <url> [png] [título]` | Código QR en PNG |
| `serve.mjs [puerto]` | Servidor estático de desarrollo |

Las demás (`extract.mjs`, `cutout.py`, `build-model.mjs`, `builder.html`, `blender_pipeline.py`)
son del catálogo AR y están explicadas en `README.md`.

## 3b. Catálogo AR (`index.html` + `app.js`)

Muestra una autoparte del catálogo de ciosa.com en tres modos: **Modelo 3D** (orbitable, puntos de
detalle, vista explosionada, fichas 3D), **Ver en mi espacio** (AR a tamaño real: WebXR, Scene
Viewer en Android o Quick Look en iPhone) y **Foto real** (la foto recortada del catálogo sobre la
imagen de la cámara, con gestos y giro de 360°).

- Datos por pieza en `catalog/<codigo>/product.json`: ficha, especificaciones, aplicaciones,
  fotos, y si hay modelo: `model {generator, src, arSrc, explode, dimensionsMm, center, note}` y
  `hotspots[]` (posición 3D, texto, dato del catálogo y foto). `catalog/index.json` lista las piezas.
- Piezas incluidas: `51012C` (marcha Nippondenso PLGR; modelo, Blender y giro 360° completos) y
  `55418C` (bomba de gasolina; solo *Foto real*, no tiene generador de modelo).
- `models/starter-plgr.js` es un generador **paramétrico** en three.js (metros, piñón hacia +X,
  cada grupo con su desplazamiento `explode`). No es un escaneo: sus medidas son aproximadas.
  `models/info-cards.js` dibuja las fichas 3D que viajan dentro del GLB, porque Scene Viewer y
  Quick Look no muestran la página, solo el modelo.
- Proceso para agregar una pieza (comandos en `README.md`): `extract.mjs` → `cutout.py` →
  `build-model.mjs` (corre el generador dentro de Chromium con Playwright y exporta `model.glb`
  y `model-ar.glb`) → `blender_pipeline.py` (bisel, atlas UV, horneado de oclusión, normales y
  rugosidad → `model-hq*.glb`; y 24 renders → `spin/*.webp`).
- La extracción lee `let npc = {…}` embebido en la página del producto y el endpoint
  `productos/getApp`. Se hace fuera del navegador porque el catálogo no envía cabeceras CORS.
  Si ciosa.com cambia su HTML, `extract.mjs` y `fetch_brands.mjs` dejan de funcionar: es el
  punto más frágil.
- No tiene prueba automática propia (la página se verificó a mano con capturas). Es un hueco.

## 3c. Cable THW (`cable-thw.html`)

Página única y autónoma: vista explotada 3D de un cable THW-LS / THHW-LS calibre 12 AWG. Un
deslizador o la rueda del ratón retrae el aislamiento de PVC y deja ver los 7 hilos de cobre, con
etiquetas técnicas tipo CAD; permite cambiar el color del forro y tiene una «Vista auto».

- Usa three.js 0.183.2 **desde el CDN jsdelivr** por `importmap` (OrbitControls, RoomEnvironment
  y bloom). Es la única pieza que **necesita internet** para abrir; para dejarla sin red hay
  que servir three desde `node_modules` o empaquetarla como se hizo con `build-single.mjs`.
- No tiene modo AR ni prueba automática.

## 4. Decisiones que no hay que deshacer sin motivo

1. **Los recursos se cargan del mismo origen y en un solo archivo** (`assets.json`). Con imágenes
   sueltas de otro origen el canvas quedaba «tainted» y la pantalla del tablero no se dibujaba.
   Por la misma razón `imagen()` usa `fetch → Blob → createImageBitmap`, no `<img>`.
2. **El GLB se genera en el navegador**, no en servidor: por eso quitar un pedido reacomoda al
   momento (≈ 100 ms de generación + ≈ 300 ms de carga) y la página es 100 % estática.
3. **Los pedidos no se parten**: `carga()` mete un pedido completo o lo rechaza.
4. **Los controles viven dentro de `<model-viewer>`** para seguir visibles en la sesión WebXR
   (DOM overlay); llevan `beforexrselect` con `preventDefault` para que tocar no mueva el modelo.
5. **Texturas de Blender en lineal y flotante** (`is_data`): hornear en sRGB las dejaba pálidas.
   En el script, `import bpy` va antes de `import bmesh`.
6. **La lógica no depende del diseño**: el rediseño visual no tocó `packing.js` ni los cálculos.
   El dueño pidió expresamente que no parezca «hecha por IA»: nada de fuentes de moda,
   degradados ni tarjetas genéricas; identidad sobria de Ciosa.
7. **AR desde archivo local**: no es posible (cámara y WebXR exigen HTTPS y un teléfono). El HTML
   único muestra un QR hacia la versión publicada; la dirección va en `window.__WMS__.url` y se
   fija con la variable `WMS_URL` al empaquetar. Si no se define, apunta al espejo
   `rawcdn.githack.com/<repo>/<commit>/ar-catalog/wms/index.html` del commit actual, así que hay
   que **publicar (push) antes de empaquetar**.

8. **La página debe decir por qué no arrancó.** `index.html` lleva un script clásico (`__falla`)
   que muestra en pantalla el error y el navegador si `window.wms` no llega a existir. El dueño
   reportó desde su teléfono «no carga los datos ni las imágenes» sin que se pudiera reproducir
   en Chromium; por eso hay respaldos para navegadores sin `roundRect`/`createImageBitmap`, el
   arranque no usa `await` suelto y existe `wms/pedidos-ar.html` (sin descargas secundarias).
   **La causa real en ese teléfono sigue sin confirmarse.**

## 5. Qué está probado y qué no

Probado (automático, Chromium sin ventana, escritorio 1280 × 820 y teléfono 390 × 800):

- Las cinco intenciones, quitar y regresar pedidos, deshacer, simulación de 6 y 12 llegadas.
- Acomodo: 536 cajas, 0 traslapes. Orden de llegada: entran 9 de 10 pedidos (48.4 %, 1.01 m,
  389 kg); el 201194 necesita tarima propia → 2 tarimas. Con 6 simulados → 3 tarimas.
- HTML único desde `file://` sin red: sin peticiones externas.
- Exportación USDZ (iPhone) con texturas: tablero ≈ 0.7 MB, tarima ≈ 9 MB.

**No probado: la AR con cámara en un teléfono real** (Android/WebXR, Scene Viewer e iPhone/Quick
Look). Nadie la ha validado todavía; hay que pedírselo al dueño o probarla en un dispositivo.
Tampoco está probada la fila de pedidos dentro de la sesión AR. En iPhone esa fila no existe:
Quick Look solo muestra el modelo.

## 6. Límites conocidos

- El acomodo es una heurística: no valida aplastamiento, centro de gravedad, orientación
  obligatoria ni fragilidad. No es un plan de estiba certificable.
- Dos renglones del pedido 135170 vienen sin medidas (0 mm); se cuentan en piezas y peso, pero no
  ocupan volumen. La página lo avisa en «Supuestos y avisos».
- El Excel de muestra no trae cliente: el tablero agrupa por serie de folio. Con columna `cliente`
  agrupa por cliente (camino implementado, sin datos reales para probarlo).
- Las fechas de registro son antiguas, por eso la antigüedad sale en cientos de días.
- Los datos son un archivo estático: no hay conexión al WMS.
- La respuesta «por voz» usa las API de voz del navegador; no hay modelo de lenguaje.

## 7. Pendientes, en orden

Cada punto dice qué hacer y cómo saber que quedó. Los marcados **(dueño)** necesitan una decisión
o una acción de la persona; pregúntale y sigue con los demás mientras tanto.

**Pedidos del WMS (línea activa)**

1. **Validar la AR en teléfonos reales (dueño).** Android con Chrome (WebXR y, sin WebXR, Scene
   Viewer) e iPhone con Safari (Quick Look). Revisar: escala real de la tarima (1.20 × 1.00 m),
   que se vean texturas y logotipos, que la fila de pedidos responda dentro de la sesión en
   Android, y el interruptor «Tarima virtual». Listo cuando el dueño confirme cada caso o haya
   un reporte de lo que falló.
2. **Hosting propio con HTTPS (dueño decide dónde).** Cualquier estático sirve (GitHub Pages,
   Cloudflare Pages, Netlify, S3 + CloudFront, Nginx). Publicar la carpeta `ar-catalog/` tal
   cual y empaquetar con `WMS_URL=https://…/wms/index.html npm run wms:single`. Listo cuando el
   QR del HTML único abra el sitio propio sin la página intermedia de githack.
3. **Agregar Playwright a `devDependencies`** y un `npm test` que corra `wms:packing`,
   `wms:test` y `wms:single:test`; después, un flujo de CI que lo ejecute solo cuando cambie
   `ar-catalog/**` (el CI actual es del proyecto Python; no lo rompas).
4. **Datos reales del WMS (dueño entrega acceso o un Excel con cliente).** Un endpoint o una
   exportación periódica con el esquema de `pedidos.json`; en la página basta cambiar
   `cargaDatos()`. Probar el camino «agrupar por cliente», que hoy no tiene datos reales.
   Resolver con el dueño los renglones sin medidas (¿medida por defecto, excluir, avisar?).
5. **Reglas de estiba reales** en `packing.js`: peso abajo, frágil arriba, orientación
   obligatoria, límite de aplastamiento, centro de gravedad. Ampliar `check-packing.mjs` con
   cada regla nueva. Las reglas concretas las define el almacén **(dueño)**.
6. **Preguntas libres con un modelo de lenguaje** (opcional). Las cinco intenciones pasan a ser
   herramientas (`tablero`, `tarima`, `capacidad`, `simula`, `reinicia`, más `quitar_pedido`);
   la llamada al modelo va en un backend pequeño para no exponer la llave en la página, y
   `intencion()` queda de respaldo sin red. Requiere llave y proveedor **(dueño)**.
7. **Rendimiento en teléfonos modestos**: la tarima pesa ≈ 2 MB en GLB y ≈ 9 MB en USDZ. Medir
   en un equipo real antes de optimizar; opciones: texturas a 512, compresión KTX2/Basis.
8. **Accesibilidad**: no se ha auditado (contraste del naranja con texto blanco, foco, lector
   de pantalla, `prefers-reduced-motion` ya se respeta en la animación).

**Catálogo AR**

9. Prueba automática de `index.html` al estilo de `build-wms.mjs` (cargar ambas piezas, cambiar
   de modo, abrir fichas y puntos de detalle, explosionar).
10. Más piezas: hoy solo hay generador para marchas tipo PLGR. La vía realista para crecer no
    es escribir un generador por pieza sino conseguir modelos fieles (CAD del fabricante,
    fotogrametría con 40–80 fotos, o un servicio de imagen a 3D) **(dueño decide)**. La app no
    cambia: se deja el `.glb` en `catalog/<codigo>/` y se apunta en `product.json`.
11. Hacer robusta la extracción ante cambios de ciosa.com (errores claros cuando no encuentre
    `npc`), o pedir al dueño una fuente oficial de datos del catálogo.

**Cable THW**

12. Quitar la dependencia del CDN (servir three localmente o empaquetar en un solo archivo).
13. Modo AR, si el dueño lo quiere: exportar el cable a GLB y usar `<model-viewer>` como en
    las otras dos piezas.

**Repositorio**

14. **(dueño)** Decidir si `ar-catalog/` se separa a un repositorio propio y si debe ser privado
    (contiene un Excel de pedidos y logotipos de marcas). Ver `../AGENTS.md` §2.

## 8. Reglas de trabajo en este repositorio

- Rama de desarrollo usada hasta ahora: `claude/quirky-allen-s6z4n8` (no hay `main`; ver
  `../AGENTS.md` §2). No abras pull requests sin que te lo pidan.
- Antes de cada commit que toque `wms/`: `npm run wms:packing` y `npm run wms:test`. Si cambian
  las escenas, `npm run wms:save` para regenerar los GLB estáticos.
- Si cambias `wms/assets/`, corre `npm run wms:assets` y versiona `assets.json`.
- No subas `node_modules/`, `.venv-blender/` ni `dist/`.
- Los logotipos y fotos son de ciosa.com y sus marcas; úsalos solo para este proyecto.
- Di con claridad qué probaste y qué no. No declares probada la AR con cámara si no la viste
  funcionar en un teléfono.
