// Código QR en PNG para abrir una dirección en el teléfono.
//   node tools/qr.mjs https://…/wms/index.html salida.png "Pedidos pendientes WMS · AR"
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const qrcode = require('qrcode-generator');

const [, , url, salida = 'qr.png', titulo = ''] = process.argv;
if (!url) { console.log('uso: node tools/qr.mjs <url> [salida.png] [título]'); process.exit(2); }
const qr = qrcode(0, 'M');
qr.addData(url);
qr.make();
const limpio = titulo.replace(/[<&]/g, '');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 720, height: 850 }, deviceScaleFactor: 2 });
await page.setContent(`<body style="margin:0;background:#fff;font-family:Helvetica,Arial,sans-serif;text-align:center">
<div style="padding:40px 60px 0">${qr.createSvgTag({ scalable: true, margin: 2 })}</div>
<p style="font-size:30px;font-weight:700;margin:14px 0 6px;color:#2d2d2d">${limpio}</p>
<p style="font-size:20px;margin:0;color:#5f5f5f">Android: Chrome · iPhone: Safari</p></body>`);
await page.screenshot({ path: salida });
await browser.close();
console.log('listo:', salida);
