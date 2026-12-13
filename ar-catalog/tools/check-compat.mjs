// Comprueba dos cosas que solo fallan en teléfonos: (1) que la página funcione en un navegador
// sin las funciones más nuevas (roundRect, createImageBitmap, Array.at), y (2) que, si los
// datos no llegan, lo diga en pantalla en vez de quedarse vacía.   node tools/check-compat.mjs
import { createRequire } from 'node:module';
import { serve } from './serve.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const server = await serve(0);
const url = `http://127.0.0.1:${server.address().port}/wms/`;
const browser = await chromium.launch();
let fallas = 0;

// 1. Navegador «viejo»
let page = await browser.newPage({ viewport: { width: 390, height: 800 } });
page.on('pageerror', (e) => { fallas++; console.log('FALLA:', e.message); });
await page.addInitScript(() => {
  delete CanvasRenderingContext2D.prototype.roundRect;
  delete Array.prototype.at;
  window.createImageBitmap = undefined;
});
await page.goto(url);
await page.waitForFunction(() => window.wms && document.getElementById('viewer').loaded, null, { timeout: 30000 });
for (const [q, espera] of [['tarima', 'ocupado'], ['Simula', 'requeridas']]) {
  await page.click(`[data-q*="${q}"]`);
  await page.waitForFunction((e) => document.getElementById('hud').textContent.includes(e), espera, { timeout: 30000 });
}
console.log('ok | sin roundRect, createImageBitmap ni Array.at:', (await page.textContent('#hud')).slice(0, 50));
await page.close();

// 2. Los datos no llegan
page = await browser.newPage({ viewport: { width: 390, height: 800 } });
await page.route('**/pedidos.json', (r) => r.abort());
await page.goto(url);
await page.waitForFunction(() => /no pudo iniciar/.test(document.getElementById('empty').textContent), null, { timeout: 20000 });
const aviso = (await page.innerText('#empty')).replace(/\s+/g, ' ');
if (!/Detalle: .+Navegador: /.test(aviso)) { fallas++; console.log('FALLA: el aviso no trae detalle'); }
console.log('ok | aviso cuando faltan los datos:', aviso.slice(0, 150));
if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/compat-aviso.png` });

await browser.close();
server.close();
process.exit(fallas ? 1 : 0);
