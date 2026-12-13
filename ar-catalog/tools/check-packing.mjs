// Valida el acomodo sin navegador: que ninguna caja se traslape ni se salga de la tarima,
// y muestra qué pedidos entran en orden de llegada.   node tools/check-packing.mjs
import fs from 'node:fs';
import { carga, acomoda, resumenPedido, TARIMA } from '../wms/packing.js';

const { pedidos } = JSON.parse(fs.readFileSync(new URL('../wms/pedidos.json', import.meta.url)));
const t0 = Date.now();
const r = carga([], pedidos);
console.log('entran (orden de llegada):', r.dentro.map((p) => p.id).join(', '));
console.log('no entran:', r.rechazados.map((x) => `${x.pedido.id} (${x.motivo})`).join(', ') || 'ninguno');
console.log(`ocupación ${(r.ocupacion * 100).toFixed(1)} % · alto ${r.alto} mm · ${r.kg.toFixed(1)} kg`);
for (const p of pedidos) {
  const a = acomoda([p]);
  const s = resumenPedido(p);
  console.log(`  ${p.id}: ${s.piezas} pzas, ${s.m3.toFixed(3)} m³, alto ${a.alto} mm, sin acomodar ${a.faltan}`);
}
const c = r.plan.cajas;
let malas = 0;
for (let i = 0; i < c.length; i++) {
  const a = c[i];
  if (a.x < 0 || a.y < 0 || a.x + a.w > TARIMA.largo || a.y + a.d > TARIMA.ancho || a.z + a.h > TARIMA.altoCarga) malas++;
  for (let j = i + 1; j < c.length; j++) {
    const b = c[j];
    if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.d && b.y < a.y + a.d && a.z < b.z + b.h && b.z < a.z + a.h) malas++;
  }
}
console.log(`cajas ${c.length} · traslapes o fuera de la tarima: ${malas} · ${Date.now() - t0} ms`);
process.exit(malas ? 1 : 0);
