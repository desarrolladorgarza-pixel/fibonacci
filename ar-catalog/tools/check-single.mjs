// Abre dist/pedidos-ar.html desde el disco y sin red, recorre las cuatro vistas, quita un
// pedido y abre el aviso de AR. Falla si la página pide algo fuera del archivo.
//   node tools/build-single.mjs && node tools/check-single.mjs
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { ROOT } from './serve.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const archivo = pathToFileURL(path.join(ROOT, 'dist/pedidos-ar.html')).href;
let fallas = 0;
const falla = (texto) => { fallas++; console.log('FALLA:', texto); };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 820 }, offline: true });
const page = await ctx.newPage();
page.on('pageerror', (e) => falla(e.message));
page.on('request', (r) => { if (!/^(blob|data):/.test(r.url()) && r.url() !== archivo) falla('pide ' + r.url().slice(0, 100)); });
await page.goto(archivo);
await page.waitForFunction(() => window.wms, null, { timeout: 30000 });
for (const [q, espera] of [['pendientes por procesar', 'pedidos pendientes'], ['tarima', 'ocupado'], ['más caben', 'No cabe'], ['Simula', 'requeridas']]) {
  await page.click(`[data-q*="${q}"]`);
  await page.waitForFunction((e) => document.getElementById('hud').textContent.includes(e), espera, { timeout: 30000 });
  await page.waitForFunction(() => document.getElementById('viewer').loaded && !document.getElementById('stage').hasAttribute('data-ocupado'), null, { timeout: 30000 });
  console.log('ok |', (await page.textContent('#hud')).slice(0, 70));
}
await page.evaluate(() => document.querySelector('.interruptor input[data-pedido="114915"]').click());
await page.waitForFunction(() => document.getElementById('hud').textContent.includes('quitados'));
console.log('ok |', await page.textContent('#aviso-texto'));
await page.click('#ar');
await page.waitForFunction(() => document.getElementById('no-ar').open);
console.log('ok | aviso de AR con código QR');
if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, 'single.png') });
await browser.close();
process.exit(fallas ? 1 : 0);
