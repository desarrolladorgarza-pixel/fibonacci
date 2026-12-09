#!/usr/bin/env node
// Genera el modelo 3D de un producto ya extraído:
//
//   node tools/build-model.mjs 51012C starter-plgr
//
// Escribe catalog/<codigo>/model.glb (con vista explosionada), model-ar.glb
// (sin animación, para Scene Viewer) y anota modelo, puntos de detalle y
// medidas en product.json. El generador es un módulo de models/.
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { serve, ROOT } from './serve.mjs';

// Playwright suele estar instalado globalmente: `require` lo encuentra, `import` no.
const { chromium } = createRequire(import.meta.url)('playwright');

const [code, generatorArg] = process.argv.slice(2);
if (!code) {
  console.error('uso: node tools/build-model.mjs <codigo> [generador]');
  process.exit(2);
}
const dir = path.join(ROOT, 'catalog', code);
const productPath = path.join(dir, 'product.json');
const product = JSON.parse(await readFile(productPath, 'utf8'));
const generator = generatorArg ?? product.model?.generator;
if (!generator) {
  console.error('Este producto no tiene generador de modelo; indícalo como segundo argumento.');
  process.exit(2);
}

const server = await serve();
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('error en el builder:', e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/tools/builder.html`);
  await page.waitForFunction('window.ready === true');
  const out = await page.evaluate(([p, g]) => window.buildModel(p, g), [product, generator]);

  await writeFile(path.join(dir, 'model.glb'), Buffer.from(out.animated, 'base64'));
  await writeFile(path.join(dir, 'model-ar.glb'), Buffer.from(out.still, 'base64'));
  product.model = {
    generator,
    src: 'model.glb',
    arSrc: 'model-ar.glb',
    explode: 'Explosionado',
    dimensionsMm: out.dimensionsMm,
    center: out.center,
    sceneCenter: out.sceneCenter,
    sceneSize: out.sceneSize,
    note: 'Modelo 3D paramétrico construido a partir de las fotos del catálogo; proporciones y medidas aproximadas.',
  };
  product.hotspots = out.hotspots;
  await writeFile(productPath, JSON.stringify(product, null, 2) + '\n');
  console.log(`listo: catalog/${code}/model.glb (${out.dimensionsMm.join(' × ')} mm, ${out.hotspots.length} puntos de detalle)`);
} finally {
  await browser.close();
  server.close();
}
