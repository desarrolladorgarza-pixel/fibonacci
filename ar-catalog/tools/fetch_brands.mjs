#!/usr/bin/env node
// Consulta en el catálogo la marca de cada artículo de wms/pedidos.json y la guarda en
// wms/marcas.json ({ sku: "TOTAL PARTS" }). Reanuda lo ya consultado.
//   NODE_USE_ENV_PROXY=1 node tools/fetch_brands.mjs
import fs from 'node:fs';
import { ROOT } from './serve.mjs';

const salida = `${ROOT}/wms/marcas.json`;
const marcas = fs.existsSync(salida) ? JSON.parse(fs.readFileSync(salida, 'utf8')) : {};
const { pedidos } = JSON.parse(fs.readFileSync(`${ROOT}/wms/pedidos.json`, 'utf8'));
const faltan = [...new Set(pedidos.flatMap((p) => p.lineas.map((l) => l.sku)))].filter((s) => !(s in marcas));

async function marca(sku) {
  const res = await fetch(`https://www.ciosa.com/productos/detalle/${encodeURIComponent(sku)}`);
  if (!res.ok) return null;
  const m = (await res.text()).match(/let npc = \{[^\n]*?"m_desc":"([^"]*)"/);
  return m ? JSON.parse(`"${m[1]}"`).trim() : null;
}

let i = 0;
await Promise.all(Array.from({ length: 4 }, async () => {
  while (i < faltan.length) {
    const sku = faltan[i++];
    try { marcas[sku] = await marca(sku); } catch { marcas[sku] = null; }
  }
}));
const orden = Object.fromEntries(Object.entries(marcas).sort(([a], [b]) => (a < b ? -1 : 1)));
fs.writeFileSync(salida, JSON.stringify(orden, null, 1) + '\n');
const cuenta = {};
for (const m of Object.values(orden)) cuenta[m ?? 'sin dato'] = (cuenta[m ?? 'sin dato'] || 0) + 1;
console.log(`listo: wms/marcas.json (${Object.keys(orden).length} artículos)`, cuenta);
