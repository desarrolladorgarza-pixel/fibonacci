# Catálogo AR de autopartes

Web app (sin build, HTML + JS estático) que toma una pieza de un catálogo web y
la muestra en **realidad aumentada**: modelo 3D a escala real con puntos de
detalle, vista explosionada y fichas de **descripción, características técnicas
y aplicaciones de vehículos** extraídas de la misma ficha del catálogo.

Ejemplo incluido: [marcha Nippondenso PLGR 51012C](https://www.ciosa.com/productos/detalle/51012C).

## Qué hace

| Modo | Qué se ve | Dónde funciona |
| --- | --- | --- |
| **Modelo 3D** | Pieza en 3D orbitable, 6 puntos de detalle (cada uno con su foto real y su dato del catálogo), vista explosionada, fichas 3D | Cualquier navegador con WebGL |
| **Ver en mi espacio** | La pieza a tamaño real sobre el piso o la mesa, con el tríptico de fichas detrás | Android (Chrome, ARCore) e iPhone/iPad (Safari, Quick Look) |
| **Foto real** | La foto del catálogo, recortada, sobre la imagen de la cámara; se arrastra, escala y gira | Cualquier teléfono con cámara |

Las fichas existen dos veces a propósito: como HTML (se quedan en pantalla
durante la AR dentro de la página, WebXR) y **dentro del modelo 3D**, porque los
visores nativos de Android (Scene Viewer) y iOS (Quick Look) no muestran la
página, solo el modelo.

## Límite honesto

El catálogo publica **fotos, no modelos 3D**, y seis fotos sobre fondo blanco no
alcanzan para una fotogrametría. El modelo de la marcha es **paramétrico**
(`models/starter-plgr.js`): se construyó con las proporciones de las fotos y los
datos de la ficha (por ejemplo, el piñón lleva los 10 dientes del catálogo), pero
sus medidas son aproximadas. Por eso existe el modo *Foto real*, que usa la
imagen exacta del catálogo, y por eso cada punto de detalle enseña la foto real.

Una pieza sin generador de modelo (ejemplo: la bomba `55418C`) funciona solo en
modo *Foto real*, con sus fichas completas.

## Uso

```bash
npm install                 # solo para las herramientas (three, model-viewer)
npm run serve               # http://localhost:8080
```

La cámara y la AR exigen **HTTPS** (o `localhost`). Para probar en el teléfono,
publica la carpeta `ar-catalog/` tal cual en cualquier hosting estático con
HTTPS (GitHub Pages, Cloudflare Pages, Netlify, S3 + CloudFront…).

## Agregar una pieza del catálogo

```bash
# 1. Ficha, especificaciones, aplicaciones y fotos
NODE_USE_ENV_PROXY=1 node tools/extract.mjs https://www.ciosa.com/productos/detalle/<CODIGO>
# 2. Fotos recortadas para el modo «foto real» (requiere Pillow)
python3 tools/cutout.py <CODIGO>
# 3. (opcional) Modelo 3D, si hay un generador para ese tipo de pieza
node tools/build-model.mjs <CODIGO> starter-plgr
# 4. (opcional) Acabado en Blender: modelo de AR con texturas horneadas + giro de 360°
python3 -m venv .venv-blender && .venv-blender/bin/pip install bpy
.venv-blender/bin/python tools/blender_pipeline.py <CODIGO>
```

- `tools/extract.mjs` lee la ficha embebida en la página (`let npc = {…}`), la
  tabla de especificaciones y el endpoint `productos/getApp` (aplicaciones), y
  descarga las fotos de `img.ciosa.com`. La extracción se hace en el servidor o
  en tu máquina, no en el navegador: el catálogo no envía cabeceras CORS.
- `tools/build-model.mjs` corre el generador dentro de Chromium (Playwright)
  para tener canvas real, dibuja las fichas con los datos del producto y exporta
  `model.glb` (con animación «Explosionado») y `model-ar.glb` (sin animación,
  para Scene Viewer).

## Blender en el proceso

Blender no renderiza dentro de la AR (el teléfono dibuja la pieza en tiempo
real); trabaja antes, sin interfaz, sobre el `model.glb` del paso 3:

- **Modelo para AR** (`model-hq.glb`, `model-hq-ar.glb`): redondea las aristas,
  despliega toda la pieza en un atlas UV y hornea con Cycles la oclusión
  (sombras de contacto), el grano de la fundición (mapa de normales) y la
  rugosidad. Conserva las fichas 3D y la animación «Explosionado».
- **Giro de 360°** (`spin/00.webp` … `23.webp`): 24 renders de Cycles con luz de
  estudio, fondo transparente y la sombra de la pieza en el canal alfa. En el
  modo *Foto real* aparece como el botón **360°** con un deslizador.

En CPU (4 núcleos) tarda unos 4 min el horneado y ~35 s cada imagen del giro.
`--no-spin`, `--only-spin`, `--frames` y `--samples` ajustan el trabajo. También
corre dentro de Blender: `blender -b -P tools/blender_pipeline.py -- <CODIGO>`.

El realismo sigue acotado por el modelo de origen: Blender mejora materiales, luz
y sombras, no la fidelidad de la forma.

## Estructura

```
index.html · app.js · styles.css    la app
vendor/                             model-viewer 4.4 y qrcode-generator (MIT/Apache-2.0)
models/starter-plgr.js              generador paramétrico de la marcha
models/info-cards.js                fichas 3D (descripción, características, aplicaciones)
catalog/index.json                  piezas disponibles
catalog/<codigo>/product.json       datos extraídos + modelo + puntos de detalle
catalog/<codigo>/photos|cutouts     fotos del catálogo y sus recortes
catalog/<codigo>/spin               giro de 360° renderizado en Blender
tools/                              extractor, recortes, generador de GLB, proceso de Blender, servidor
```

## Siguiente paso natural

Sustituir el modelo paramétrico por uno fiel: CAD del fabricante, escaneo
(fotogrametría con 40–80 fotos por pieza) o un servicio de imagen-a-3D
alimentado con las fotos del catálogo. La app no cambia: basta dejar el `.glb`
en `catalog/<codigo>/` y apuntarlo en `product.json`.

## Pedidos pendientes del WMS en AR (`wms/`)

`wms/index.html` responde cuatro peticiones (por texto, voz o botones) sobre los pedidos
pendientes y muestra la respuesta en 3D/AR a escala real:

1. **¿Cuántos pedidos están pendientes?** → tablero con indicadores y una barra por pedido.
2. **Proyéctalos en la tarima** → acomodo por capas, de mayor a menor volumen, con % de ocupación.
3. **¿Cuántos pedidos más caben?** → prueba los pedidos que no están en la tarima y dice cuáles entran.
4. **Simula que llegan más pedidos** → agrega 6 pedidos ficticios (folio SIM, con artículos de los
   pedidos reales), recalcula cuántas tarimas se requieren y las muestra en fila. «Quita los simulados» los borra.

```bash
python3 tools/import_orders.py pedidos.xlsx   # Excel del WMS → wms/pedidos.json
node tools/build-wms.mjs --save               # prueba la página y guarda tablero.glb / tarima.glb
```

- `wms/packing.js`: acomodo (tarima 1.20 × 1.00 m, 1.50 m de carga, 1 000 kg; se cambia en `TARIMA`).
  Es un plan aproximado: no valida aplastamiento ni centro de gravedad.
- `wms/glb.js` + `wms/scenes.js`: generan el GLB en el navegador, sin dependencias.
- `tools/blender_wms.py --logos <carpeta>`: hornea en Blender (Cycles) la tarima de madera, el
  mueble de la pantalla y el cartón de cada marca con su logotipo → `wms/assets/`. La escena
  se arma con esas piezas y una animación que carga cada tarima capa por capa.
- `wms/fonts.css`: Barlow y Barlow Condensed (SIL OFL 1.1) incrustadas; `wms/styles.css` usa la
  cinta amarilla de andén para lo activo y el azul solo para datos.
- `node tools/build-single.mjs`: empaqueta todo en `dist/pedidos-ar.html`, un solo archivo que se abre
  con doble clic sin servidor ni internet (vista 3D; la AR con cámara necesita HTTPS).
- `tools/pack-assets.mjs`: junta `wms/assets/*` en `wms/assets.json` (base64), que es lo que lee la
  página; córrelo después de `blender_wms.py`.
- `tools/fetch_brands.mjs`: consulta en el catálogo la marca de cada artículo → `wms/marcas.json`.
  Cada caja lleva el cartón de su marca y una etiqueta del color de su pedido.
- Si el Excel trae una columna `cliente`, el tablero agrupa por cliente; si no, por serie de folio.
- En AR, apaga «Tarima virtual» para proyectar solo la carga sobre una tarima real.
- Sobre la escena hay una fila de pedidos: al tocar uno se quita o regresa y la carga se reacomoda
  al momento. En Android (WebXR) la fila sigue visible dentro de la sesión AR; en iPhone (Quick Look) no.
