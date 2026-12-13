#!/usr/bin/env node
// Empaqueta la vista de pedidos del WMS en un solo HTML que se abre con doble clic,
// sin servidor ni instalación: dist/pedidos-ar.html
//   node tools/build-single.mjs
// Lleva dentro el visor 3D, el código, las fuentes, las texturas y los pedidos. La realidad
// aumentada necesita la cámara de un teléfono y HTTPS: desde el archivo local, «Ver en AR»
// muestra un código QR que abre la versión publicada de este mismo commit.
import fs from 'node:fs';
import { execSync } from 'node:child_process';
import { build } from 'esbuild';
import { ROOT } from './serve.mjs';

const lee = (ruta) => fs.readFileSync(`${ROOT}/${ruta}`, 'utf8');
const dentroDeScript = (codigo) => codigo.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');

const { outputFiles } = await build({
  entryPoints: [`${ROOT}/wms/app.js`], bundle: true, format: 'esm', target: 'es2019', minify: true, write: false,
});
const datos = { 'pedidos.json': JSON.parse(lee('wms/pedidos.json')), 'marcas.json': JSON.parse(lee('wms/marcas.json')), 'assets.json': JSON.parse(lee('wms/assets.json')) };
// Dirección pública de esta misma versión: es a donde lleva el código QR de «Ver en AR»,
// porque la cámara en AR solo funciona en un teléfono y por HTTPS. Se puede fijar con WMS_URL.
const git = (cmd) => execSync(`git ${cmd}`, { cwd: ROOT }).toString().trim();
const repo = git('remote get-url origin').replace(/\.git$/, '').split('/').slice(-2).join('/');
datos.url = process.env.WMS_URL ?? `https://rawcdn.githack.com/${repo}/${git('rev-parse HEAD')}/ar-catalog/wms/index.html`;
const logo = `data:image/svg+xml;base64,${Buffer.from(lee('wms/logo-ciosa.svg')).toString('base64')}`;

let html = lee('wms/index.html');
const cambia = (buscado, nuevo) => {
  if (!html.includes(buscado)) throw new Error(`No se encontró en index.html: ${buscado}`);
  html = html.replace(buscado, () => nuevo);
};
cambia('<link rel="stylesheet" href="styles.css" />', `<style>${lee('wms/styles.css')}</style>`);
cambia('<script type="module" src="../vendor/model-viewer.min.js"></script>', `<script type="module">${dentroDeScript(lee('vendor/model-viewer.min.js'))}</script>`);
cambia('<script src="../vendor/qrcode.js" defer></script>', `<script>${dentroDeScript(lee('vendor/qrcode.js'))}</script>`);
cambia('<script type="module" src="app.js"></script>',
  `<script>window.__WMS__ = ${dentroDeScript(JSON.stringify(datos))};</script>\n    <script type="module">${dentroDeScript(outputFiles[0].text)}</script>`);
cambia('src="logo-ciosa.svg"', `src="${logo}"`);

fs.mkdirSync(`${ROOT}/dist`, { recursive: true });
fs.writeFileSync(`${ROOT}/dist/pedidos-ar.html`, html);
// La misma página queda publicable junto a la normal: un solo archivo, sin descargas aparte,
// para teléfonos o redes donde los archivos secundarios no llegan.
fs.writeFileSync(`${ROOT}/wms/pedidos-ar.html`, html);
console.log(`listo: dist/pedidos-ar.html y wms/pedidos-ar.html (${(html.length / 1048576).toFixed(1)} MB)\nAR por QR: ${datos.url}`);
