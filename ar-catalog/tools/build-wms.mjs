// Prueba la página WMS en un navegador sin ventana. Con --save guarda las escenas
// iniciales (wms/tablero.glb, wms/tarima.glb) que usa Scene Viewer en Android sin WebXR.
//   node tools/build-wms.mjs --save
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { serve, ROOT } from './serve.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const out = process.env.SHOTS ? process.env.SHOTS + '/' : null; // carpeta opcional para capturas
const save = process.argv.includes('--save');
const server = await serve(0);
const url = `http://127.0.0.1:${server.address().port}/wms/`;
const browser = await chromium.launch();
for (const [name, w, h] of [['desk', 1280, 820], ['phone', 390, 800]]) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  page.on('console', (m) => { if (m.type() === 'error') console.log('console:', m.text()); });
  page.on('pageerror', (e) => console.log('pageerror:', e.message));
  await page.goto(url);
  await page.waitForFunction(() => window.wms);
  const steps = [['tablero', '¿Cuántos pedidos están pendientes por procesar?'], ['tarima', 'proyéctame los pedidos en una tarima'], ['capacidad', 'cuantos pedidos mas cabrian']];
  for (const [key, q] of steps) {
    await page.fill('#q', q);
    const loaded = page.evaluate(() => new Promise((ok) => document.getElementById('viewer').addEventListener('load', ok, { once: true })));
    await page.press('#q', 'Enter');
    await loaded;
    await page.waitForTimeout(key === 'tablero' ? 1200 : 5000);
    console.log(name, key, '→', await page.textContent('#reply'));
    if (out) await page.screenshot({ path: `${out}wms-${name}-${key}.png`, fullPage: name === 'phone' });
  }
  if (save && name === 'desk') {
    const escenas = await page.evaluate(async () => {
      const b64 = (buf) => { let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000)); return btoa(s); };
      return Object.entries(await window.wms.estaticas()).map(([k, v]) => [k, b64(v)]);
    });
    for (const [key, b64] of escenas) {
      fs.writeFileSync(`${ROOT}/wms/${key}.glb`, Buffer.from(b64, 'base64'));
      console.log('guardado', key + '.glb', Buffer.from(b64, 'base64').length);
    }
  }
  if (name === 'desk') {
    await page.uncheck('input[data-pedido="135170"]', { force: true });
    await page.waitForTimeout(800);
    await page.click('[data-q*="más caben"]');
    await page.waitForTimeout(1500);
    console.log('selección →', await page.textContent('#reply'));
    for (const paso of ['llegada 1', 'llegada 2']) {
      await page.fill('#q', 'simula que llegan más pedidos');
      await page.press('#q', 'Enter');
      await page.waitForTimeout(14000);
      console.log(paso, '→', await page.textContent('#reply'));
      if (out) await page.screenshot({ path: `${out}wms-desk-${paso.replace(' ', '')}.png` });
    }
    await page.evaluate(() => document.querySelector('#fichas [data-pedido="201194"]').click());
    await page.waitForTimeout(3000);
    console.log('quitar en escena →', await page.textContent('#reply'));
    if (out) await page.screenshot({ path: `${out}wms-desk-quitar.png` });
    await page.click('[data-q*="pendientes por procesar"]');
    await page.waitForTimeout(1500);
    if (out) await page.screenshot({ path: `${out}wms-desk-tablero-sim.png` });
    await page.click('#quita');
    await page.waitForTimeout(1500);
    console.log('reinicio →', await page.textContent('#reply'));
    if (out) await page.screenshot({ path: `${out}wms-desk-sim.png` });
    console.log('overflow', await page.evaluate(() => document.documentElement.scrollWidth > innerWidth));
  } else {
    await page.click('[data-q*="Simula"]');
    await page.waitForTimeout(14000);
    await page.evaluate(() => document.querySelector('#fichas [data-pedido="114915"]').click());
    await page.waitForTimeout(3000);
    console.log('phone quitar →', await page.textContent('#reply'));
    if (out) await page.screenshot({ path: `${out}wms-phone-llegada.png`, fullPage: true });
    console.log('overflow', await page.evaluate(() => document.documentElement.scrollWidth > innerWidth));
  }
  await page.close();
}
await browser.close(); server.close();
