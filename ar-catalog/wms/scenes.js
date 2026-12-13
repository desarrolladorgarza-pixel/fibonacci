// Escenas GLB del tablero de pedidos y de las tarimas cargadas (solo navegador: usa <canvas>).
// La tarima, el mueble de la pantalla y el cartón de las cajas vienen horneados de Blender
// (tools/blender_wms.py → wms/assets); aquí se arma la escena de cada respuesta.
import { Glb, Cajas, Placas, panel } from './glb.js';

export const SERIES = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef'];
export const OTROS = '#8d8d8d';
export const SIMULADO = '#eb6263'; // pedidos ficticios de la simulación
export const MARCAS = {
  'TOTAL PARTS': { clave: 'totalparts', nombre: 'Total Parts' },
  INJETECH: { clave: 'injetech', nombre: 'Injetech' },
  DYNAMIK: { clave: 'dynamik', nombre: 'Dynamik' },
};
export const marcaDe = (nombre) => MARCAS[nombre] ?? { clave: 'generica', nombre: 'Otras marcas' };

// Pantalla en los colores de Ciosa: grises oscuros y el naranja institucional para los datos.
const FONDO = '#1f1f1f', TARJETA = '#2d2d2d', TINTA = '#ffffff', TINTA2 = '#b5b5b5', LINEA = '#474747', AZUL = '#ff8300';
const FUENTE = "'Swiss721BT-Roman', 'Swiss 721 BT', 'Helvetica Neue', Helvetica, Arial, sans-serif";

const lineal = (hex) => [1, 3, 5].map((i) => {
  const c = parseInt(hex.slice(i, i + 2), 16) / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});

export const num = (n, d = 0) => n.toLocaleString('es-MX', { minimumFractionDigits: d, maximumFractionDigits: d });
const m3 = (v) => num(v, v < 0.01 ? 4 : 2);

// ---- piezas horneadas ------------------------------------------------------------

const cache = new Map();
const unaVez = (clave, crea) => cache.get(clave) ?? cache.set(clave, crea()).get(clave);

// Todas las piezas viajan en un solo archivo de texto (tools/pack-assets.mjs): el hosting
// lo sirve desde el mismo dominio que la página, sin depender de un segundo servidor.
const paquete = () => unaVez('paquete', async () => {
  if (window.__WMS__?.['assets.json']) return window.__WMS__['assets.json'];
  const res = await fetch(new URL('assets.json', document.baseURI));
  if (!res.ok) throw new Error('no se pudieron descargar las texturas');
  return res.json();
});

const bytes = (archivo) => unaVez(archivo, async () => {
  const b64 = (await paquete())[archivo];
  if (!b64) throw new Error(`falta ${archivo} en assets.json`);
  const texto = atob(b64);
  const out = new Uint8Array(texto.length);
  for (let i = 0; i < texto.length; i++) out[i] = texto.charCodeAt(i);
  return out;
});

/** Malla exportada por Blender: posición, normal, UV e índices en un solo archivo. */
const pieza = (nombre) => unaVez(`pieza ${nombre}`, async () => {
  const [meta, bin] = await Promise.all([bytes(`${nombre}.json`), bytes(`${nombre}.bin`)]);
  const { vertices: n, indices } = JSON.parse(new TextDecoder().decode(meta));
  const f = new Float32Array(bin.buffer, bin.byteOffset, n * 8);
  return {
    positions: f.subarray(0, n * 3), normals: f.subarray(n * 3, n * 6), uvs: f.subarray(n * 6, n * 8),
    indices: new Uint32Array(bin.buffer, bin.byteOffset + n * 32, indices),
  };
});

// Las imágenes se piden con fetch (no con <img>): el hosting puede servirlas desde otro
// dominio y un <img> así «mancha» el lienzo y el navegador ya no deja exportarlo.
const imagen = (archivo) => unaVez(`img ${archivo}`, async () => {
  const blob = new Blob([await bytes(archivo)], { type: 'image/png' });
  if (window.createImageBitmap) {
    try { return await createImageBitmap(blob); } catch { /* navegadores que no lo aceptan con un Blob: se usa <img> */ }
  }
  const url = URL.createObjectURL(blob); // un blob: propio no «mancha» el lienzo
  try {
    const img = new Image();
    await new Promise((ok, falla) => { img.onload = ok; img.onerror = () => falla(new Error(`no se pudo leer ${archivo}`)); img.src = url; });
    return img;
  } finally { URL.revokeObjectURL(url); }
});

// ---- dibujo ----------------------------------------------------------------------

async function png(canvas) {
  const blob = await new Promise((ok) => canvas.toBlob(ok, 'image/png'));
  return new Uint8Array(await blob.arrayBuffer());
}

function lienzo(w, h, fondo = FONDO) {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const g = canvas.getContext('2d');
  g.fillStyle = fondo; g.fillRect(0, 0, w, h);
  g.textBaseline = 'alphabetic';
  return [canvas, g];
}

/** Rectángulo de esquinas redondeadas; `roundRect` falta en navegadores de hace unos años. */
function redondo(g, x, y, w, h, r) {
  g.beginPath();
  if (g.roundRect) return g.roundRect(x, y, w, h, r);
  const [a, b, c, d] = (Array.isArray(r) ? r : [r, r, r, r]).map((v) => Math.min(v, w / 2, h / 2));
  g.moveTo(x + a, y); g.arcTo(x + w, y, x + w, y + h, b); g.arcTo(x + w, y + h, x, y + h, c);
  g.arcTo(x, y + h, x, y, d); g.arcTo(x, y, x + w, y, a); g.closePath();
}

function texto(g, str, x, y, { size = 32, color = TINTA, weight = 400, align = 'left', espacio = 0 } = {}) {
  g.font = `${weight} ${size}px ${FUENTE}`;
  g.letterSpacing = `${espacio}px`;
  g.fillStyle = color; g.textAlign = align;
  g.fillText(str, x, y);
  g.letterSpacing = '0px';
}

function tarjeta(g, x, y, w, h, titulo) {
  g.fillStyle = TARJETA; redondo(g, x, y, w, h, 18); g.fill();
  g.strokeStyle = LINEA; g.lineWidth = 2; g.stroke();
  if (titulo) texto(g, titulo.toUpperCase(), x + 28, y + 50, { size: 24, color: TINTA2, weight: 600, espacio: 1.5 });
}

function logo(g, img, x, y, alto, maxAncho = Infinity) {
  const k = Math.min(alto / img.height, maxAncho / img.width);
  g.drawImage(img, x, y + (alto - img.height * k) / 2, img.width * k, img.height * k);
  return img.width * k;
}

/** La pantalla del tablero: indicadores arriba y tres gráficas abajo. 2048 × 1152 px. */
async function pantallaLienzo(d) {
  const W = 2048, H = 1152, M = 40;
  const [canvas, g] = lienzo(W, H);
  const logos = Object.fromEntries(await Promise.all(
    ['ciosa', 'totalparts', 'injetech', 'dynamik'].map(async (k) => [k, await imagen(`logo-${k}.png`)])));

  // Encabezado
  const x0 = M + logo(g, logos.ciosa, M, 30, 60) + 32;
  g.fillStyle = LINEA; g.fillRect(x0 - 16, 34, 2, 52);
  texto(g, 'Pedidos pendientes por surtir', x0, 74, { size: 40, weight: 600 });
  texto(g, `Corte ${d.corte ?? 's/d'}  ·  Fuente: WMS${d.simulados ? `  ·  incluye ${d.simulados} simulados` : ''}`, W - M, 72, { size: 28, color: TINTA2, align: 'right' });
  g.fillStyle = LINEA; g.fillRect(M, 112, W - 2 * M, 2);

  // Indicadores
  const ocupacion = d.plan.tarimas.reduce((s, r) => s + r.ocupacion, 0) / Math.max(1, d.plan.tarimas.length);
  const kpis = [
    ['Pedidos pendientes', num(d.pedidos.length), `más antiguo: ${num(d.diasMax)} días`],
    ['Piezas', num(d.total.piezas), `${num(d.total.lineas)} líneas`],
    ['Volumen', `${num(d.total.m3, 2)} m³`, `${num(d.capacidadM3, 2)} m³ útiles por tarima`],
    ['Peso', `${num(d.total.kg, 0)} kg`, `límite ${num(d.pesoMax)} kg por tarima`],
    ['Tarimas requeridas', num(d.tarimas), `ocupación media ${num(ocupacion * 100, 0)} %`],
  ];
  const kw = (W - 2 * M - 4 * 24) / 5;
  kpis.forEach(([nombre, valor, pie], i) => {
    const x = M + i * (kw + 24);
    tarjeta(g, x, 140, kw, 250, nombre);
    if (i === 0) { g.fillStyle = AZUL; redondo(g, x, 140, 8, 250, [18, 0, 0, 18]); g.fill(); }
    texto(g, valor, x + 28, 300, { size: i === 0 ? 150 : 104, weight: 700 });
    texto(g, pie, x + 28, 356, { size: 26, color: TINTA2 });
  });

  const y1 = 420, h1 = H - y1 - M, cw = (W - 2 * M - 2 * 24) / 3;

  // 1. Antigüedad: cuántos pedidos hay en cada tramo de días de espera.
  tarjeta(g, M, y1, cw, h1, 'Antigüedad de los pedidos');
  const tramos = [['0–90', 0, 90], ['91–180', 91, 180], ['181–365', 181, 365], ['más de 365', 366, Infinity]]
    .map(([nombre, a, b]) => [nombre, d.pedidos.filter((p) => p.dias >= a && p.dias <= b).length]);
  const maxTramo = Math.max(1, ...tramos.map(([, n]) => n));
  const base = y1 + h1 - 96, altoMax = h1 - 250, bw = (cw - 56 - 3 * 28) / 4;
  g.fillStyle = LINEA; g.fillRect(M + 28, base, cw - 56, 2);
  tramos.forEach(([nombre, n], i) => {
    const x = M + 28 + i * (bw + 28), h = (n / maxTramo) * altoMax;
    if (n) { g.fillStyle = AZUL; redondo(g, x, base - h, bw, h, [8, 8, 0, 0]); g.fill(); }
    texto(g, num(n), x + bw / 2, base - h - 16, { size: 44, weight: 600, align: 'center' });
    texto(g, nombre, x + bw / 2, base + 40, { size: 26, color: TINTA2, align: 'center' });
  });
  texto(g, 'días en espera', M + cw / 2, base + 76, { size: 22, color: TINTA2, align: 'center' });

  // 2. Volumen: los pedidos más grandes; el color es el de su etiqueta en la tarima.
  const x2 = M + cw + 24;
  tarjeta(g, x2, y1, cw, h1, 'Volumen por pedido (m³)');
  const orden = [...d.pedidos].sort((a, b) => b.m3 - a.m3);
  const top = orden.slice(0, 8), resto = orden.slice(8);
  const maxVol = top[0].m3, fila = (h1 - 150) / 9, anchoBarra = cw - 56 - 150 - 110;
  top.forEach((p, i) => {
    const y = y1 + 92 + i * fila;
    texto(g, String(p.id), x2 + 28, y + fila * 0.62, { size: 28, weight: 500 });
    g.fillStyle = p.color; redondo(g, x2 + 178, y + fila * 0.2, Math.max(4, (p.m3 / maxVol) * anchoBarra), fila * 0.56, [0, 6, 6, 0]); g.fill();
    texto(g, m3(p.m3), x2 + 178 + Math.max(4, (p.m3 / maxVol) * anchoBarra) + 12, y + fila * 0.62, { size: 26 });
  });
  if (resto.length) {
    texto(g, `+ ${num(resto.length)} pedidos más: ${m3(resto.reduce((s, p) => s + p.m3, 0))} m³`, x2 + 28, y1 + 92 + 8 * fila + fila * 0.62, { size: 26, color: TINTA2 });
  }

  // 3. Marcas y tarimas.
  const x3 = M + 2 * (cw + 24);
  tarjeta(g, x3, y1, cw, h1, 'Piezas por marca');
  const maxMarca = Math.max(...d.marcas.map((m) => m.piezas));
  d.marcas.slice(0, 4).forEach((m, i) => {
    const y = y1 + 84 + i * 76;
    if (logos[m.clave]) logo(g, logos[m.clave], x3 + 28, y + 6, 44, 180);
    else texto(g, m.nombre, x3 + 28, y + 40, { size: 26, color: TINTA2 });
    const w = Math.max(4, (m.piezas / maxMarca) * (cw - 56 - 210 - 110));
    g.fillStyle = AZUL; redondo(g, x3 + 238, y + 10, w, 36, [0, 6, 6, 0]); g.fill();
    texto(g, num(m.piezas), x3 + 238 + w + 12, y + 38, { size: 28 });
  });
  const yt = y1 + 84 + 4 * 76 + 14;
  g.fillStyle = LINEA; g.fillRect(x3 + 28, yt, cw - 56, 2);
  texto(g, 'OCUPACIÓN POR TARIMA', x3 + 28, yt + 46, { size: 24, color: TINTA2, weight: 600, espacio: 1.5 });
  const visibles = d.plan.tarimas.slice(0, 5), ft = Math.min(56, (y1 + h1 - yt - 80) / visibles.length);
  visibles.forEach((r, i) => {
    const y = yt + 70 + i * ft, w = cw - 56 - 150 - 100;
    texto(g, `Tarima ${i + 1}`, x3 + 28, y + 24, { size: 26 });
    g.fillStyle = LINEA; redondo(g, x3 + 178, y + 4, w, 22, 11); g.fill();
    g.fillStyle = AZUL; redondo(g, x3 + 178, y + 4, Math.max(22, w * Math.min(1, r.ocupacion)), 22, 11); g.fill();
    texto(g, `${num(r.ocupacion * 100, 0)} %`, x3 + cw - 28, y + 24, { size: 28, weight: 600, align: 'right' });
  });
  return canvas;
}

/** Tablero: una pantalla de piso (mueble horneado en Blender) con los indicadores en vivo. */
export async function tablero(d) {
  const glb = new Glb();
  const mueble = await pieza('pantalla');
  glb.mesh({
    name: 'Mueble',
    material: glb.material({ name: 'Mueble', mapa: glb.textura(await bytes('pantalla.jpg'), 'image/jpeg'), roughness: 0.5, metallic: 0.35 }),
    ...mueble,
  });
  const ancho = 1.6, alto = 0.9, centro = 1.45;
  const vidrio = glb.material({ name: 'Pantalla', png: await png(await pantallaLienzo(d)), luz: 1, roughness: 0.25 });
  glb.mesh({ name: 'Pantalla', material: vidrio, ...panel([-ancho / 2, centro - alto / 2, 0.0312], [ancho, 0, 0], [0, alto, 0]) });
  return glb.build();
}

// ---- tarimas ---------------------------------------------------------------------

function letreroLienzo(r, tarima, titulo) {
  const W = 1200, H = 700;
  const [canvas, g] = lienzo(W, H, '#ffffff');
  const tinta = '#2d2d2d', gris = '#5f5f5f';
  g.fillStyle = tinta; g.fillRect(0, 0, W, 110);
  texto(g, titulo, 44, 74, { size: 46, color: '#ffffff', weight: 700, espacio: 2 });
  texto(g, `${num(tarima.largo / 1000, 2)} × ${num(tarima.ancho / 1000, 2)} m`, W - 44, 74, { size: 34, color: '#d4d4d4', align: 'right' });
  texto(g, `${num(r.ocupacion * 100, 0)} %`, 44, 370, { size: 250, color: tinta, weight: 700 });
  texto(g, 'ocupado', 52, 436, { size: 48, color: gris });
  g.fillStyle = '#e3e3e3'; redondo(g, 44, 480, W - 88, 34, 17); g.fill();
  g.fillStyle = '#ff8300'; redondo(g, 44, 480, Math.max(34, (W - 88) * Math.min(1, r.ocupacion)), 34, 17); g.fill();
  const datos = [[num(r.dentro.length), r.dentro.length === 1 ? 'pedido' : 'pedidos'], [num(r.piezas), 'piezas'],
    [num(r.kg, 0), 'kg'], [num(r.alto / 1000, 2), 'm de altura']];
  datos.forEach(([valor, unidad], i) => {
    const x = 44 + i * ((W - 88) / 4);
    texto(g, valor, x, 610, { size: 66, color: tinta, weight: 700 });
    texto(g, unidad, x, 656, { size: 30, color: gris });
  });
  return canvas;
}

const PASO_CAPA = 0.14; // segundos entre una capa y la siguiente al armar la tarima

async function recursos(glb) {
  const sombra = glb.textura(await bytes('caja-ao.jpg'), 'image/jpeg');
  const carton = {};
  for (const clave of ['totalparts', 'injetech', 'dynamik', 'generica']) {
    carton[clave] = glb.material({
      name: `Cartón ${clave}`, mapa: glb.textura(await bytes(`caja-${clave}.jpg`), 'image/jpeg'), sombra, roughness: 0.86,
    });
  }
  const madera = glb.material({
    name: 'Madera', mapa: glb.textura(await bytes('tarima.jpg'), 'image/jpeg'),
    normal: glb.textura(await bytes('tarima-n.jpg'), 'image/jpeg'), roughness: 0.88,
  });
  return {
    carton,
    tarima: glb.malla('Tarima', [{ material: madera, ...(await pieza('tarima')) }]),
    poste: glb.material({ name: 'Poste', color: lineal('#3a4048'), roughness: 0.45, metallic: 0.6 }),
    cinta: glb.material({ name: 'Marca de piso', color: lineal('#f2c200'), roughness: 0.55 }),
    etiquetas: new Map(),
    contorno: glb.material({ name: 'Volumen útil', color: [0.55, 0.75, 1] }),
  };
}

/**
 * Una tarima con su carga, su letrero y su marca de piso. Con `armar` (segundos) la carga
 * aparece capa por capa a partir de ese instante.
 */
async function agregaTarima(glb, rec, r, tarima, color, { base, titulo, dx, contorno, armar }) {
  const L = tarima.largo / 1000, A = tarima.ancho / 1000, hBase = tarima.altoBase / 1000;
  const y0 = base ? hBase : 0, piso = base ? 0 : -hBase; // sin tarima virtual, el origen es la tarima real
  const grupo = glb.nodo({ name: titulo, translation: [dx, 0, 0] });
  const aparece = (nodo, t) => glb.anima(nodo, 'scale', [0, t], [[1e-4, 1e-4, 1e-4], [1, 1, 1]], 'STEP');

  if (base) {
    const nodo = glb.nodo({ name: `${titulo} · madera`, malla: rec.tarima, padre: grupo });
    // Marca amarilla de piso alrededor de la posición, como en un andén de embarque.
    const m = 0.09, g = 0.05, x = L / 2 + m, z = A / 2 + m, y = 0.002;
    const marca = new Placas()
      .add([-x, y, z], [2 * x, 0, 0], [0, 0, -g]).add([-x, y, -z + g], [2 * x, 0, 0], [0, 0, -g])
      .add([-x, y, z - g], [g, 0, 0], [0, 0, -(2 * z - 2 * g)]).add([x - g, y, z - g], [g, 0, 0], [0, 0, -(2 * z - 2 * g)]);
    glb.nodo({ name: `${titulo} · piso`, malla: glb.malla('Marca de piso', [{ material: rec.cinta, ...marca }]), padre: grupo });
    if (armar !== undefined) aparece(nodo, armar);
  }

  // Cajas: una malla por capa, con una primitiva por marca y las etiquetas de cada pedido.
  const capas = new Map();
  const hol = 0.001; // 1 mm de holgura entre cajas
  for (const c of r.plan.cajas) {
    if (!capas.has(c.capa)) capas.set(c.capa, { carton: new Map(), etiquetas: new Map() });
    const capa = capas.get(c.capa);
    const clave = marcaDe(c.marca).clave;
    if (!capa.carton.has(clave)) capa.carton.set(clave, new Cajas());
    const min = [c.x / 1000 - L / 2 + hol, y0 + c.z / 1000, c.y / 1000 - A / 2 + hol];
    const size = [c.w / 1000 - 2 * hol, c.h / 1000 - hol, c.d / 1000 - 2 * hol];
    capa.carton.get(clave).add(min, size);

    // Etiqueta de color del pedido en la esquina superior de los cuatro costados.
    if (!capa.etiquetas.has(c.pedido)) capa.etiquetas.set(c.pedido, new Placas());
    const placas = capa.etiquetas.get(c.pedido);
    const [x, y, z] = min, [w, h, d] = size, e = 0.0006;
    const lado = (a) => Math.min(0.04, Math.max(0.01, 0.22 * Math.min(a, h)));
    const kx = lado(w), kz = lado(d), sep = (k) => k * 0.25;
    placas.add([x + w - sep(kx) - kx, y + h - sep(kx) - kx, z + d + e], [kx, 0, 0], [0, kx, 0]);
    placas.add([x + sep(kx) + kx, y + h - sep(kx) - kx, z - e], [-kx, 0, 0], [0, kx, 0]);
    placas.add([x + w + e, y + h - sep(kz) - kz, z + sep(kz) + kz], [0, 0, -kz], [0, kz, 0]);
    placas.add([x - e, y + h - sep(kz) - kz, z + d - sep(kz) - kz], [0, 0, kz], [0, kz, 0]);
  }
  const orden = [...capas.keys()].sort((a, b) => a - b);
  orden.forEach((n, i) => {
    const capa = capas.get(n);
    const primitivas = [...capa.carton].map(([clave, cajas]) => ({ material: rec.carton[clave], ...cajas.solido }));
    for (const [pedido, placas] of capa.etiquetas) {
      if (!rec.etiquetas.has(pedido)) {
        rec.etiquetas.set(pedido, glb.material({ name: `Etiqueta ${pedido}`, color: lineal(color(pedido)), roughness: 0.6 }));
      }
      primitivas.push({ material: rec.etiquetas.get(pedido), ...placas });
    }
    const nodo = glb.nodo({ name: `${titulo} · capa ${i + 1}`, malla: glb.malla(`${titulo} capa ${i + 1}`, primitivas), padre: grupo });
    if (armar !== undefined) {
      const t = armar + 0.3 + i * PASO_CAPA;
      aparece(nodo, t);
      glb.anima(nodo, 'translation', [0, t, t + 0.12, t + 0.3], [[0, 0.4, 0], [0, 0.4, 0], [0, 0.1, 0], [0, 0, 0]]);
    }
  });

  if (contorno) {
    const limite = new Cajas().add([-L / 2, y0, -A / 2], [L, tarima.altoCarga / 1000, A]);
    glb.nodo({ name: 'Volumen útil', padre: grupo, malla: glb.malla('Volumen útil', [{ material: rec.contorno, positions: limite.linePositions, indices: limite.lineIndices, lineas: true }]) });
  }

  // Letrero en un poste detrás de la tarima, justo arriba de la carga.
  const w = 0.72, h = (w * 700) / 1200, z = -A / 2 - 0.09;
  const yLetrero = y0 + Math.max(r.alto / 1000, 0.5) + 0.16;
  const fierro = new Cajas()
    .add([-0.015, piso, z - 0.015], [0.03, yLetrero - piso + h / 2, 0.03])
    .add([-0.16, piso, z - 0.11], [0.32, 0.012, 0.22])
    .add([-w / 2 - 0.012, yLetrero - 0.012, z + 0.016], [w + 0.024, h + 0.024, 0.014]);
  const hoja = glb.material({ name: `Letrero ${titulo}`, png: await png(letreroLienzo(r, tarima, titulo)), luz: 0.55, roughness: 0.7 });
  const letrero = glb.nodo({
    name: `${titulo} · letrero`, padre: grupo,
    malla: glb.malla(`Letrero ${titulo}`, [
      { material: rec.poste, positions: fierro.positions, normals: fierro.normals, indices: fierro.indices },
      { material: hoja, ...panel([-w / 2, yLetrero, z + 0.0305], [w, 0, 0], [0, h, 0]) },
    ]),
  });
  if (armar !== undefined) aparece(letrero, armar + 0.3 + orden.length * PASO_CAPA + 0.2);
  return armar === undefined ? 0 : armar + 0.3 + orden.length * PASO_CAPA + 0.5;
}

/**
 * Tarimas con la carga acomodada, en fila y separadas por un pasillo. `lista` son resultados
 * de carga(); `color(pedidoId)` da el color de la etiqueta de cada pedido. Con `base: false`
 * la carga arranca en el piso, para proyectarla sobre una tarima real. Con `animar` la
 * escena trae una animación que arma cada tarima capa por capa.
 */
export async function tarimasCargadas(lista, tarima, color, { base = true, animar = false, contorno = false } = {}) {
  const glb = new Glb();
  const rec = await recursos(glb);
  const paso = tarima.largo / 1000 + 0.55;
  let t = 0.15;
  for (let i = 0; i < lista.length; i++) {
    const titulo = lista.length > 1 ? `TARIMA ${i + 1} DE ${lista.length}` : 'TARIMA';
    const fin = await agregaTarima(glb, rec, lista[i], tarima, color, {
      base, titulo, contorno, dx: (i - (lista.length - 1) / 2) * paso, armar: animar ? t : undefined,
    });
    if (animar) t = Math.max(t + 0.7, fin - 1.3); // la siguiente empieza cuando esta va terminando
  }
  return glb.build();
}

export const tarimaCargada = (r, tarima, color, opciones) => tarimasCargadas([r], tarima, color, { contorno: true, ...opciones });
