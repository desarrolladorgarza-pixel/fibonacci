#!/usr/bin/env node
// Junta wms/assets/* en un solo archivo de texto (wms/assets.json, en base64).
// Así la página no depende de que el hosting sirva binarios desde otro dominio.
//   node tools/pack-assets.mjs
import fs from 'node:fs';
import { ROOT } from './serve.mjs';

const dir = `${ROOT}/wms/assets`;
const pack = {};
for (const file of fs.readdirSync(dir).sort()) pack[file] = fs.readFileSync(`${dir}/${file}`).toString('base64');
fs.writeFileSync(`${ROOT}/wms/assets.json`, JSON.stringify(pack) + '\n');
console.log(`listo: wms/assets.json (${Object.keys(pack).length} archivos, ${Math.round(fs.statSync(`${ROOT}/wms/assets.json`).size / 1024)} KB)`);
