#!/usr/bin/env node
// Extrae un producto del catálogo web (ficha + especificaciones + fotos) y lo
// deja en catalog/<codigo>/ listo para la app de AR.
//
//   node tools/extract.mjs https://www.ciosa.com/productos/detalle/51012C
//
// La página trae la ficha como JSON embebido (`let npc = {...}`), las
// especificaciones como pares de cajas encabezado/valor y las aplicaciones de
// vehículos en un endpoint aparte; no hace falta un navegador para leerla.
//
// Detrás de un proxy corporativo: NODE_USE_ENV_PROXY=1 (Node >= 22.21).

import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const UA = 'Mozilla/5.0 (ar-catalog extractor)';

const url = process.argv[2];
if (!url) {
  console.error('uso: node tools/extract.mjs <url-del-producto>');
  process.exit(2);
}

const decode = (s) =>
  s
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

/** Lee el objeto JSON que sigue a `let npc =` respetando cadenas y llaves. */
function readEmbeddedJson(html, marker) {
  const at = html.indexOf(marker);
  if (at < 0) return null;
  const start = html.indexOf('{', at);
  let depth = 0;
  let inString = false;
  for (let i = start; i < html.length; i++) {
    const c = html[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return JSON.parse(html.slice(start, i + 1));
  }
  return null;
}

/** Las especificaciones vienen en filas alternas: una de <strong>, una de <p>. */
function readSpecs(html) {
  const at = html.indexOf('id="especificaciones-prod"');
  if (at < 0) return [];
  const boxes = html.slice(at).split('bordered-box').slice(1);
  const specs = [];
  for (let i = 0; i + 1 < boxes.length; i += 2) {
    const heads = [...boxes[i].matchAll(/<strong>([\s\S]*?)<\/strong>/g)].map((m) => decode(m[1]));
    const values = [...boxes[i + 1].matchAll(/<p>([\s\S]*?)<\/p>/g)].map((m) => decode(m[1]));
    heads.forEach((label, k) => {
      if (label && values[k]) specs.push({ label, value: values[k] });
    });
  }
  return specs;
}

/**
 * Las aplicaciones (vehículos compatibles) no vienen en la ficha: el sitio las
 * pide aparte a productos/getApp y recibe una tabla HTML con todas las filas.
 */
async function readApplications(origin, code) {
  const res = await fetch(`${origin}/productos/getApp`, {
    method: 'POST',
    headers: {
      'User-Agent': UA,
      'X-Requested-With': 'XMLHttpRequest',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ npc: code, page: '1' }),
  });
  if (!res.ok) throw new Error(`${res.status} al pedir las aplicaciones`);
  const html = await res.text();
  const body = html.split('<tbody')[1]?.split('</tbody>')[0] ?? '';
  const cell = (row, cls) => {
    const m = row.match(new RegExp(`<td class="[^"]*\\b${cls}\\b[^"]*">([\\s\\S]*?)</td>`));
    return m ? decode(m[1]) : '';
  };
  return body
    .split('<tr>')
    .slice(1)
    .map((row) => ({
      from: cell(row, 'moin'),
      to: cell(row, 'mofi'),
      make: cell(row, 'marca'),
      model: cell(row, 'submarca'),
      info: cell(row, 'info'),
      engine: cell(row, 'motor'),
    }))
    .filter((a) => a.make || a.model);
}

async function get(u, as = 'text') {
  const res = await fetch(u, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`${res.status} al pedir ${u}`);
  return as === 'text' ? res.text() : Buffer.from(await res.arrayBuffer());
}

const html = await get(url);
const npc = readEmbeddedJson(html, 'let npc =');
if (!npc?.codigo) {
  console.error('No encontré la ficha del producto (`let npc = {...}`) en la página.');
  process.exit(1);
}

const dir = path.join(ROOT, 'catalog', npc.codigo);
await mkdir(path.join(dir, 'photos'), { recursive: true });

const photos = [];
for (const img of npc.img_producto ?? []) {
  const file = img.nombre;
  await writeFile(path.join(dir, 'photos', file), await get(img.ruta, 'buffer'));
  const photo = { file: `photos/${file}`, source: img.ruta };
  // Los recortes los genera tools/cutout.py; si ya existen se conservan.
  const cutout = `cutouts/${path.parse(file).name}.webp`;
  if (existsSync(path.join(dir, cutout))) photo.cutout = cutout;
  photos.push(photo);
  console.log('foto', file);
}

// Lo que no sale del catálogo (modelo 3D y puntos de detalle, que escribe
// tools/build-model.mjs) se conserva entre extracciones.
const productPath = path.join(dir, 'product.json');
const previous = existsSync(productPath) ? JSON.parse(await readFile(productPath, 'utf8')) : {};
const kept = Object.fromEntries(['model', 'hotspots'].filter((k) => k in previous).map((k) => [k, previous[k]]));

const product = {
  code: npc.codigo,
  title: npc.prod_dcompl || npc.descripcion,
  shortTitle: npc.descripcion,
  brand: npc.m_desc,
  system: npc.s_desc,
  group: npc.g_desc,
  subgroup: npc.sub_desc,
  specs: readSpecs(html),
  applications: await readApplications(new URL(url).origin, npc.codigo),
  photos,
  source: url,
  extractedAt: new Date().toISOString().slice(0, 10),
  ...kept,
};

await writeFile(productPath, JSON.stringify(product, null, 2) + '\n');

// Índice del catálogo: lo que la app ofrece en su selector de piezas.
const indexPath = path.join(ROOT, 'catalog', 'index.json');
const index = existsSync(indexPath) ? JSON.parse(await readFile(indexPath, 'utf8')) : [];
const entry = { code: product.code, title: product.title, brand: product.brand, thumb: photos[0]?.file ?? null };
const at = index.findIndex((p) => p.code === product.code);
if (at >= 0) index[at] = entry;
else index.push(entry);
await writeFile(indexPath, JSON.stringify(index, null, 2) + '\n');
console.log(`listo: catalog/${npc.codigo}/product.json (${photos.length} fotos, ${product.specs.length} especificaciones, ${product.applications.length} aplicaciones)`);
