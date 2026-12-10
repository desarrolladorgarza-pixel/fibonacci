// Escenas GLB del tablero de pedidos y de la tarima cargada (solo navegador: usa <canvas>).
import { Glb, Cajas, panel } from './glb.js';

export const SERIES = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef'];
export const OTROS = '#8d8d8d';
export const SIMULADO = '#eb6263'; // pedidos ficticios de la simulación
const FONDO = '#191919', TINTA = '#efefef', TINTA2 = '#9c9c9c', LINEA = '#303030';
const FUENTE = "system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif";

const lineal = (hex) => [1, 3, 5].map((i) => {
  const c = parseInt(hex.slice(i, i + 2), 16) / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});

export const num = (n, d = 0) => n.toLocaleString('es-MX', { minimumFractionDigits: d, maximumFractionDigits: d });

async function png(canvas) {
  const blob = await new Promise((ok) => canvas.toBlob(ok, 'image/png'));
  return new Uint8Array(await blob.arrayBuffer());
}

function lienzo(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const g = canvas.getContext('2d');
  g.fillStyle = FONDO; g.fillRect(0, 0, w, h);
  g.textBaseline = 'alphabetic';
  return [canvas, g];
}

function texto(g, str, x, y, { size = 32, color = TINTA, weight = 400, align = 'left' } = {}) {
  g.font = `${weight} ${size}px ${FUENTE}`;
  g.fillStyle = color; g.textAlign = align;
  g.fillText(str, x, y);
}

function tableroLienzo(d) {
  const W = 2048, H = 1152;
  const [canvas, g] = lienzo(W, H);
  texto(g, 'PEDIDOS PENDIENTES POR PROCESAR', 64, 92, { size: 34, color: TINTA2, weight: 600 });
  texto(g, `Corte ${d.corte ?? 's/d'} · WMS (${d.fuente})`, W - 64, 92, { size: 28, color: TINTA2, align: 'right' });
  g.fillStyle = LINEA; g.fillRect(64, 122, W - 128, 2);

  texto(g, num(d.pedidos.length), 64, 400, { size: 280, weight: 700 });
  texto(g, 'pedidos pendientes', 64, 462, { size: 44, color: TINTA2 });

  const kpis = [
    ['Líneas', num(d.total.lineas)], ['Piezas', num(d.total.piezas)],
    ['Volumen', `${num(d.total.m3, 2)} m³`], ['Peso', `${num(d.total.kg, 0)} kg`],
    ['Más antiguo', `${num(d.diasMax)} días`], ['Tarimas necesarias', num(d.tarimas)],
  ];
  kpis.forEach(([nombre, valor], i) => {
    const x = 64 + (i % 2) * 300, y = 560 + Math.floor(i / 2) * 170;
    texto(g, nombre, x, y, { size: 28, color: TINTA2 });
    texto(g, valor, x, y + 66, { size: 60, weight: 600 });
  });

  // Tabla: una fila por pedido; la barra compara volumen (misma escala para todas).
  const X = 700, cols = { pedido: X + 36, folio: X + 190, quien: X + 440, fecha: X + 690, dias: X + 930, pzas: X + 1040, bar: X + 1070 };
  const y0 = 200, alto = Math.min(84, 850 / d.pedidos.length), k = alto / 84, barMax = W - 64 - cols.bar - 150;
  const etiqueta = d.hayCliente ? 'Cliente' : 'Serie';
  [['Pedido', cols.pedido], ['Folio', cols.folio], [etiqueta, cols.quien], ['Registro', cols.fecha]].forEach(([t, x]) =>
    texto(g, t, x, y0, { size: 26, color: TINTA2 }));
  texto(g, 'Días', cols.dias, y0, { size: 26, color: TINTA2, align: 'right' });
  texto(g, 'Pzas', cols.pzas, y0, { size: 26, color: TINTA2, align: 'right' });
  texto(g, 'Volumen (m³)', cols.bar, y0, { size: 26, color: TINTA2 });
  const max = Math.max(...d.pedidos.map((p) => p.m3));
  d.pedidos.forEach((p, i) => {
    const y = y0 + 30 + i * alto;
    g.fillStyle = LINEA; g.fillRect(X, y, W - 64 - X, 1);
    const base = y + 54 * k;
    g.fillStyle = p.color;
    g.beginPath(); g.roundRect(X, y + 22 * k, 16, 40 * k, 4); g.fill();
    texto(g, String(p.id), cols.pedido, base, { size: 32 * k, weight: 600 });
    texto(g, p.folio, cols.folio, base, { size: 30 * k });
    texto(g, d.hayCliente ? (p.cliente ?? 's/d').slice(0, 14) : p.simulado ? 'Simulado' : `Serie ${p.serie}`, cols.quien, base, { size: 30 * k });
    texto(g, p.fecha.slice(0, 10), cols.fecha, base, { size: 30 * k, color: TINTA2 });
    texto(g, num(p.dias), cols.dias, base, { size: 30 * k, align: 'right' });
    texto(g, num(p.piezas), cols.pzas, base, { size: 30 * k, align: 'right' });
    const w = Math.max(3, (p.m3 / max) * barMax);
    g.fillStyle = p.color;
    g.beginPath(); g.roundRect(cols.bar, y + 24 * k, w, 36 * k, [0, 4, 4, 0]); g.fill();
    texto(g, num(p.m3, p.m3 < 0.01 ? 4 : 2), cols.bar + w + 14, base, { size: 28 * k });
  });
  const pie = d.hayCliente
    ? 'Volumen y peso calculados con las medidas por pieza del WMS.'
    : 'El archivo no trae cliente: se muestra la serie del folio (primeros 2 dígitos).';
  texto(g, pie, X, H - 44, { size: 26, color: TINTA2 });
  return canvas;
}

function repisaLienzo(d, paso) {
  const W = 1600, H = 500;
  const [canvas, g] = lienzo(W, H);
  texto(g, 'Volumen por pedido (m³) · del más antiguo al más reciente', 40, H - 28, { size: 26, color: TINTA2 });
  d.pedidos.forEach((p, i) => {
    const x = (i + 0.5) * paso * 1000 + (W - d.pedidos.length * paso * 1000) / 2;
    const k = paso / 0.15;
    texto(g, String(p.id), x, 330, { size: 30 * k, weight: 600, align: 'center' });
    texto(g, num(p.m3, p.m3 < 0.01 ? 4 : 2), x, 330 + 42 * k, { size: 28 * k, color: TINTA2, align: 'center' });
  });
  return canvas;
}

/** Tablero estratégico: panel con indicadores y una barra 3D por pedido. Mide 1.6 × 0.5 × 1.85 m. */
export async function tablero(d) {
  const glb = new Glb();
  const ancho = 1.6, fondo = 0.5, mesa = 0.6, barraMax = 0.3;
  const paso = Math.min(0.15, 1.5 / d.pedidos.length);
  const mueble = new Cajas().add([-ancho / 2, 0, -fondo / 2], [ancho, mesa - 0.002, fondo]);
  mueble.add([-ancho / 2, mesa, -fondo / 2 - 0.02], [ancho, 1.25, 0.02]); // respaldo del panel
  glb.mesh({ name: 'Mueble', material: glb.material({ name: 'Mueble', color: lineal('#22262b'), roughness: 0.6 }), ...mueble });

  const top = panel([-ancho / 2, mesa, fondo / 2], [ancho, 0, 0], [0, 0, -fondo]);
  glb.mesh({ name: 'Repisa', material: glb.material({ name: 'Repisa', png: await png(repisaLienzo(d, paso)), luz: true }), ...top });
  const alto = (ancho * 1152) / 2048;
  const frente = panel([-ancho / 2, mesa + 0.35, -fondo / 2 + 0.001], [ancho, 0, 0], [0, alto, 0]);
  glb.mesh({ name: 'Panel', material: glb.material({ name: 'Panel', png: await png(tableroLienzo(d)), luz: true }), ...frente });

  const max = Math.max(...d.pedidos.map((p) => p.m3));
  const porColor = new Map();
  d.pedidos.forEach((p, i) => {
    const x = (i + 0.5 - d.pedidos.length / 2) * paso;
    const h = Math.max(0.004, (p.m3 / max) * barraMax);
    if (!porColor.has(p.color)) porColor.set(p.color, new Cajas());
    porColor.get(p.color).add([x - paso * 0.3, mesa, -0.19], [paso * 0.6, h, 0.09]);
  });
  for (const [color, cajas] of porColor) {
    glb.mesh({ name: `Barras ${color}`, material: glb.material({ name: `Barras ${color}`, color: lineal(color), roughness: 0.5 }), ...cajas });
  }
  return glb.build();
}

function letreroLienzo(r, tarima, titulo) {
  const W = 1200, H = 420;
  const [canvas, g] = lienzo(W, H);
  texto(g, `${titulo ?? 'TARIMA'} · ${num(tarima.largo / 1000, 2)} × ${num(tarima.ancho / 1000, 2)} m · carga hasta ${num(tarima.altoCarga / 1000, 2)} m`, 48, 70, { size: 30, color: TINTA2, weight: 600 });
  texto(g, `${num(r.ocupacion * 100, 0)} %`, 48, 250, { size: 190, weight: 700 });
  texto(g, 'ocupado', 48, 310, { size: 40, color: TINTA2 });
  // Medidor: fracción del volumen útil ocupada por producto.
  g.fillStyle = LINEA; g.beginPath(); g.roundRect(48, 350, W - 96, 22, 11); g.fill();
  g.fillStyle = '#338ced'; g.beginPath(); g.roundRect(48, 350, (W - 96) * Math.min(1, r.ocupacion), 22, 11); g.fill();
  const x = 600;
  [[`${num(r.dentro.length)} pedidos`, `${num(r.piezas)} piezas`],
    [`${num(r.m3, 2)} m³`, `de ${num(r.capacidadM3, 2)} m³ útiles`],
    [`${num(r.kg, 0)} kg`, `altura ${num(r.alto / 1000, 2)} m`]].forEach(([a, b], i) => {
    texto(g, a, x, 150 + i * 70, { size: 46, weight: 600 });
    texto(g, b, x + 290, 150 + i * 70, { size: 32, color: TINTA2 });
  });
  return canvas;
}

/**
 * Tarima con la carga acomodada. `r` es el resultado de carga(); `color(pedidoId)` da el
 * color de cada pedido. Con `base: false` la carga arranca en el piso, para proyectarla
 * sobre una tarima real.
 */
export async function tarimaCargada(r, tarima, color, opciones) {
  return tarimasCargadas([r], tarima, color, opciones);
}

/** Varias tarimas en fila, separadas por un pasillo de 0.4 m, cada una con su letrero. */
export async function tarimasCargadas(lista, tarima, color, { base = true } = {}) {
  const glb = new Glb();
  const paso = tarima.largo / 1000 + 0.4;
  for (let i = 0; i < lista.length; i++) {
    const titulo = lista.length > 1 ? `TARIMA ${i + 1} DE ${lista.length}` : null;
    await agregaTarima(glb, lista[i], tarima, color, { base, titulo, dx: (i - (lista.length - 1) / 2) * paso, n: i + 1 });
  }
  return glb.build();
}

async function agregaTarima(glb, r, tarima, color, { base, titulo, dx, n }) {
  const L = tarima.largo / 1000, A = tarima.ancho / 1000, y0 = base ? tarima.altoBase / 1000 : 0;
  const X = dx - L / 2; // borde izquierdo de esta tarima
  if (base) {
    const madera = new Cajas();
    for (let i = 0; i < 7; i++) madera.add([X, y0 - 0.022, -A / 2 + i * ((A - 0.1) / 6)], [L, 0.022, 0.1]);
    for (const x of [X, dx - 0.05, dx + L / 2 - 0.1]) {
      madera.add([x, y0 - 0.044, -A / 2], [0.1, 0.022, A]);
      for (const z of [-A / 2, -0.0725, A / 2 - 0.145]) madera.add([x, 0.022, z], [0.1, y0 - 0.066, 0.145]);
    }
    for (const z of [-A / 2, -0.05, A / 2 - 0.1]) madera.add([X, 0, z], [L, 0.022, 0.1]);
    glb.mesh({ name: `Tarima ${n}`, material: glb.material({ name: `Tarima ${n}`, color: lineal('#b98d5a'), roughness: 0.9 }), ...madera });
  }

  const porPedido = new Map();
  const aristas = new Cajas();
  const g = 0.001; // 1 mm de holgura visual entre cajas
  for (const c of r.plan.cajas) {
    if (!porPedido.has(c.pedido)) porPedido.set(c.pedido, new Cajas());
    const min = [c.x / 1000 + X + g, y0 + c.z / 1000, c.y / 1000 - A / 2 + g];
    const size = [c.w / 1000 - 2 * g, c.h / 1000 - g, c.d / 1000 - 2 * g];
    porPedido.get(c.pedido).add(min, size);
    aristas.add(min, size);
  }
  for (const [id, cajas] of porPedido) {
    glb.mesh({ name: `Pedido ${id}`, material: glb.material({ name: `Pedido ${id}`, color: lineal(color(id)), roughness: 0.75 }), ...cajas });
  }
  const tinta = glb.material({ name: 'Aristas', color: [0.01, 0.01, 0.012] });
  if (!aristas.vacio) glb.mesh({ name: 'Aristas', material: tinta, positions: aristas.linePositions, indices: aristas.lineIndices, lineas: true });

  // Contorno del volumen útil (largo × ancho × altura máxima de carga).
  const limite = new Cajas().add([X, y0, -A / 2], [L, tarima.altoCarga / 1000, A]);
  glb.mesh({ name: 'Volumen útil', material: glb.material({ name: 'Volumen útil', color: [0.55, 0.75, 1] }), positions: limite.linePositions, indices: limite.lineIndices, lineas: true });

  const w = 1.0, h = (w * 420) / 1200, y = y0 + tarima.altoCarga / 1000 + 0.06, z = -A / 2;
  const imagen = glb.material({ name: 'Letrero', png: await png(letreroLienzo(r, tarima, titulo)), luz: true });
  glb.mesh({ name: 'Letrero', material: imagen, ...panel([dx - w / 2, y, z], [w, 0, 0], [0, h, 0]) });
  glb.mesh({ name: 'Letrero reverso', material: imagen, ...panel([dx + w / 2, y, z - 0.004], [-w, 0, 0], [0, h, 0]) });
}
