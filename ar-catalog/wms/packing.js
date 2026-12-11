// Acomodo de pedidos en tarima. Módulo puro (sin DOM): lo usan la página y las pruebas.
//
// Heurística por capas: las piezas se ordenan de mayor a menor volumen; cada capa
// toma la altura de la pieza más grande que queda y se llena por filas, apilando
// piezas iguales en columnas hasta la altura de la capa. Es un plan de carga
// aproximado (no valida aplastamiento ni centro de gravedad).

export const TARIMA = {
  largo: 1200, // mm, eje X
  ancho: 1000, // mm, eje Y
  altoCarga: 1500, // mm de carga sobre la tarima
  altoBase: 144, // mm de la tarima de madera
  pesoMax: 1000, // kg
};

const ORIENTACIONES = [
  [0, 1, 2], [1, 0, 2], [0, 2, 1], [2, 0, 1], [1, 2, 0], [2, 1, 0],
];

/** Volumen (m³), peso (kg) y piezas de un pedido; aparta las líneas sin dimensiones. */
export function resumenPedido(pedido) {
  let piezas = 0, m3 = 0, kg = 0;
  const sinMedidas = [];
  for (const l of pedido.lineas) {
    piezas += l.cant;
    kg += l.cant * l.kg;
    const v = l.mm[0] * l.mm[1] * l.mm[2];
    if (v > 0) m3 += (l.cant * v) / 1e9;
    else sinMedidas.push(l);
  }
  return { piezas, m3, kg, renglones: pedido.lineas.length, sinMedidas };
}

function grupos(pedidos) {
  const out = [];
  for (const p of pedidos) {
    for (const l of p.lineas) {
      const vol = l.mm[0] * l.mm[1] * l.mm[2];
      if (!(vol > 0) || l.cant <= 0) continue;
      out.push({ pedido: p.id, sku: l.sku, marca: l.marca, desc: l.desc, mm: l.mm, kg: l.kg, vol, quedan: l.cant });
    }
  }
  // Mayor volumen primero; a igual volumen, mismo artículo junto.
  return out.sort((a, b) => b.vol - a.vol || (a.sku < b.sku ? -1 : a.sku > b.sku ? 1 : a.pedido - b.pedido));
}

// Llena una capa de altura `capaH` a partir de z. No modifica `quedan`: devuelve cuánto tomó.
function llenaCapa(pend, quedan, tarima, z, capaH) {
  const q = quedan.slice();
  const cajas = [];
  let y = 0, tope = 0, vol = 0;
  while (y < tarima.ancho) {
    let x = 0, fondo = 0; // fondo = profundidad de la fila (la fija su primera pieza)
    for (let i = 0; i < pend.length; ) {
      const g = pend[i];
      let mejor = null;
      if (q[i] > 0) {
        for (const [a, b, c] of ORIENTACIONES) {
          const w = g.mm[a], d = g.mm[b], h = g.mm[c];
          if (h > capaH || w > tarima.largo - x) continue;
          if (fondo ? d > fondo : d > tarima.ancho - y) continue;
          const nz = Math.min(q[i], Math.floor(capaH / h));
          const ny = Math.min(Math.ceil(q[i] / nz), Math.floor((fondo || tarima.ancho - y) / d));
          // Se prefiere la orientación que más llena la celda (alto × fondo) por ancho usado.
          const puntos = fondo
            ? (nz * ny * h * d) / (capaH * fondo)
            : (nz * h) / capaH + Math.min(ny * d, 400) / 4000;
          if (!mejor || puntos > mejor.puntos) mejor = { w, d, h, nz, ny, puntos };
        }
      }
      if (!mejor) { i++; continue; }
      if (!fondo) {
        // La primera pieza de la fila define el fondo: hasta ~400 mm de piezas iguales.
        mejor.ny = Math.max(1, Math.min(mejor.ny, Math.floor(400 / mejor.d)));
        fondo = mejor.ny * mejor.d;
      }
      for (let j = 0; j < mejor.ny && q[i] > 0; j++) {
        for (let k = 0; k < mejor.nz && q[i] > 0; k++) {
          cajas.push({
            pedido: g.pedido, sku: g.sku, marca: g.marca,
            x, y: y + j * mejor.d, z: z + k * mejor.h,
            w: mejor.w, d: mejor.d, h: mejor.h, kg: g.kg,
          });
          q[i]--;
          vol += g.vol;
          tope = Math.max(tope, (k + 1) * mejor.h);
        }
      }
      x += mejor.w; // el mismo artículo sigue en la fila mientras queden piezas
    }
    if (!fondo) break; // nada cupo en esta fila: la capa está llena
    y += fondo;
  }
  return { cajas, q, tope, vol };
}

/** Acomoda todas las piezas de `pedidos` y devuelve cajas colocadas y piezas que no cupieron. */
export function acomoda(pedidos, tarima = TARIMA) {
  const pend = grupos(pedidos);
  let quedan = pend.map((g) => g.quedan);
  const cajas = [];
  let z = 0, capas = 0;
  while (z < tarima.altoCarga) {
    const libre = tarima.altoCarga - z;
    // Alturas candidatas: las medidas de las piezas más grandes que quedan.
    const alturas = new Set();
    for (let i = 0, n = 0; i < pend.length && n < 6; i++) {
      if (quedan[i] <= 0) continue;
      n++;
      for (const m of pend[i].mm) for (const k of [1, 2]) if (m * k <= libre) alturas.add(m * k);
    }
    if (!alturas.size) {
      if (!quedan.some((n) => n > 0)) break;
      alturas.add(libre); // solo caben piezas más bajas que las grandes
    }
    let mejor = null;
    for (const h of alturas) {
      const capa = llenaCapa(pend, quedan, tarima, z, h);
      if (!capa.cajas.length) continue;
      capa.densidad = capa.vol / (tarima.largo * tarima.ancho * capa.tope);
      if (!mejor || capa.densidad > mejor.densidad) mejor = capa;
    }
    if (!mejor) break;
    for (const c of mejor.cajas) c.capa = capas; // capa a la que pertenece, de abajo hacia arriba
    capas++;
    cajas.push(...mejor.cajas);
    quedan = mejor.q;
    z += mejor.tope;
  }
  const fuera = new Map();
  pend.forEach((g, i) => { if (quedan[i] > 0) fuera.set(g.pedido, (fuera.get(g.pedido) || 0) + quedan[i]); });
  return { cajas, fuera, alto: z, capas, faltan: quedan.reduce((s, n) => s + Math.max(n, 0), 0) };
}

function metricas(plan, tarima) {
  let vol = 0, kg = 0;
  for (const c of plan.cajas) { vol += c.w * c.d * c.h; kg += c.kg; }
  const capacidad = tarima.largo * tarima.ancho * tarima.altoCarga;
  return {
    piezas: plan.cajas.length,
    m3: vol / 1e9,
    kg,
    alto: plan.alto,
    ocupacion: vol / capacidad, // volumen de producto / volumen útil de la tarima
    capacidadM3: capacidad / 1e9,
    libreM3: (capacidad - vol) / 1e9,
  };
}

/**
 * Carga pedidos completos en el orden dado: un pedido entra solo si todas sus
 * piezas caben junto con los que ya están y no se rebasa el peso máximo.
 * `fijos` ya están en la tarima; `candidatos` se prueban uno por uno.
 */
export function carga(fijos, candidatos, tarima = TARIMA) {
  const dentro = [...fijos];
  const agregados = [], rechazados = [];
  let plan = acomoda(dentro, tarima);
  const base = { completo: plan.faltan === 0, fuera: plan.fuera };
  for (const p of candidatos) {
    const prueba = acomoda([...dentro, p], tarima);
    const kg = prueba.cajas.reduce((s, c) => s + c.kg, 0);
    if (prueba.faltan === 0 && kg <= tarima.pesoMax) {
      dentro.push(p); agregados.push(p); plan = prueba;
    } else {
      rechazados.push({ pedido: p, motivo: prueba.faltan ? 'espacio' : 'peso', faltan: prueba.faltan });
    }
  }
  return { plan, dentro, agregados, rechazados, base, ...metricas(plan, tarima) };
}
