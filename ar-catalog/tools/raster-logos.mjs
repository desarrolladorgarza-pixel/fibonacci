// Convierte logotipos SVG a PNG con fondo transparente (1000 px de ancho), que es lo que
// estampa tools/blender_wms.py en el cartón.   node tools/raster-logos.mjs <carpeta> a.svg b.svg
import { createRequire } from 'node:module';
import fs from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');

const [, , dir, ...files] = process.argv;
if (!dir || !files.length) { console.log('uso: node tools/raster-logos.mjs <carpeta> logo.svg …'); process.exit(2); }
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
for (const f of files) {
  const svg = fs.readFileSync(`${dir}/${f}`).toString('base64');
  await page.setContent(`<body style="margin:0;background:transparent"><img id="i" style="width:1000px" src="data:image/svg+xml;base64,${svg}">`);
  await page.waitForFunction(() => document.getElementById('i').complete);
  await page.locator('#i').screenshot({ path: `${dir}/${f.replace('.svg', '.png')}`, omitBackground: true });
  console.log('listo:', f.replace('.svg', '.png'));
}
await browser.close();
