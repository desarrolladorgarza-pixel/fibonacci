// Pedidos pendientes del WMS en realidad aumentada: tablero estratégico y acomodo en tarima.
import { TARIMA, resumenPedido, carga, acomoda } from './packing.js';
import { tablero, tarimaCargada, tarimasCargadas, marcaDe, SERIES, OTROS, SIMULADO, num } from './scenes.js';

const $ = (id) => document.getElementById(id);
const viewer = $('viewer');
const estado = { vista: null, enTarima: null, excluidos: new Set(), extra: [], rechazados: [], url: null };
const quieto = matchMedia('(prefers-reduced-motion: reduce)');
let datos, pedidos;

// ---- datos -----------------------------------------------------------------------

let fuente, reales, simulados = [];

async function cargaDatos() {
  // En la versión de un solo archivo (tools/build-single.mjs) los datos ya vienen en la página.
  const lee = async (f) => window.__WMS__?.[f] ?? (await fetch(f)).json();
  const [pedidosWms, marcas] = await Promise.all(['pedidos.json', 'marcas.json'].map(lee));
  fuente = pedidosWms;
  for (const p of fuente.pedidos) for (const l of p.lineas) l.marca = marcas[l.sku] ?? null; // marca del catálogo
  reales = fuente.pedidos.map(prepara);
  // Color por pedido: los 7 de mayor volumen llevan tono propio; el resto, gris «otros».
  const grandes = [...reales].sort((a, b) => b.m3 - a.m3).slice(0, SERIES.length).map((p) => p.id);
  let tono = 0;
  for (const p of reales) p.color = grandes.includes(p.id) ? SERIES[tono++] : OTROS;
  recalcula();
}

function prepara(p) {
  const corte = fuente.corte ? new Date(fuente.corte + 'T23:59:59') : new Date();
  return {
    ...p, ...resumenPedido(p),
    serie: p.simulado ? 'SIM' : p.folio.slice(0, 2),
    dias: Math.max(0, Math.floor((corte - new Date(p.fecha)) / 864e5)),
  };
}

/** Reparte los pedidos en tarimas: cada una se llena con los que van quedando, del más antiguo al más reciente. */
function reparte(lista) {
  const tarimas = [];
  let resto = lista;
  while (resto.length && tarimas.length < 50) {
    const r = carga([], resto);
    if (!r.dentro.length) break; // un pedido que no cabe ni solo en una tarima
    tarimas.push(r);
    resto = r.rechazados.map((x) => x.pedido);
  }
  return { tarimas, sinTarima: resto };
}

function recalcula() {
  pedidos = [...reales, ...simulados];
  const plan = reparte(pedidos);
  datos = {
    fuente: fuente.fuente, corte: fuente.corte, pedidos, plan,
    tarimas: plan.tarimas.length, sinTarima: plan.sinTarima,
    tarimasReales: reparte(reales).tarimas.length,
    simulados: simulados.length,
    hayCliente: pedidos.some((p) => p.cliente),
    diasMax: Math.max(...pedidos.map((p) => p.dias)),
    total: pedidos.reduce((t, p) => ({ lineas: t.lineas + p.renglones, piezas: t.piezas + p.piezas, m3: t.m3 + p.m3, kg: t.kg + p.kg }),
      { lineas: 0, piezas: 0, m3: 0, kg: 0 }),
    capacidadM3: (TARIMA.largo * TARIMA.ancho * TARIMA.altoCarga) / 1e9, pesoMax: TARIMA.pesoMax,
    marcas: porMarca(pedidos),
    sinMedidas: pedidos.flatMap((p) => p.sinMedidas.map((l) => ({ pedido: p.id, ...l }))),
  };
  estado.enTarima = null;
  estado.excluidos.clear();
  if (window.wms) window.wms.datos = datos;
}

/** Piezas por marca, de la que más tiene a la que menos. */
function porMarca(lista) {
  const cuenta = new Map();
  for (const p of lista) for (const l of p.lineas) {
    const m = marcaDe(l.marca);
    cuenta.set(m.clave, { ...m, piezas: (cuenta.get(m.clave)?.piezas ?? 0) + l.cant });
  }
  return [...cuenta.values()].sort((a, b) => b.piezas - a.piezas);
}

// ---- simulación de pedidos que llegan --------------------------------------------

const LOTE = 6, MAX_SIMULADOS = 18;

function azar(semilla) { // generador reproducible (mulberry32): la demo da siempre lo mismo
  let a = semilla >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Crea pedidos ficticios con artículos que ya existen en los pedidos reales. */
function simulaLlegada(n) {
  const articulos = [...new Map(reales.flatMap((p) => p.lineas).filter((l) => l.mm.every((m) => m > 0)).map((l) => [l.sku, l])).values()];
  const nuevos = [];
  for (let k = 0; k < n; k++) {
    const i = simulados.length + nuevos.length + 1;
    const rnd = azar(20261210 + i * 7919);
    const entre = (a, b) => a + Math.floor(rnd() * (b - a + 1));
    const t = rnd();
    const [renglones, cantMax] = t < 0.35 ? [entre(1, 3), 3] : t < 0.8 ? [entre(8, 20), 6] : [entre(25, 40), 12];
    const usados = new Set();
    const lineas = [];
    while (lineas.length < Math.min(renglones, articulos.length)) {
      const a = articulos[entre(0, articulos.length - 1)];
      if (usados.has(a.sku)) continue;
      usados.add(a.sku);
      lineas.push({ ...a, pos: (lineas.length + 1) * 10, cant: entre(1, cantMax) });
    }
    nuevos.push(prepara({
      id: 900000 + i, folio: `SIM-${String(i).padStart(4, '0')}`, entrega: 's/d', simulado: true, cliente: null,
      fecha: `${fuente.corte ?? new Date().toISOString().slice(0, 10)}T08:00:00`, lineas,
    }));
    nuevos[nuevos.length - 1].color = SIMULADO;
  }
  simulados = [...simulados, ...nuevos];
  recalcula();
  return nuevos;
}

const porId = (id) => pedidos.find((p) => p.id === id);
const color = (id) => porId(id).color;

// ---- interpretación de la pregunta -----------------------------------------------

/** Devuelve 'tablero', 'tarima', 'capacidad', 'simula', 'reinicia' o null a partir de texto libre en español. */
export function intencion(pregunta) {
  const t = pregunta.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (/quita|borra|reinicia|sin simul|solo (los )?reales/.test(t)) return 'reinicia';
  if (/simul|(llega\w*|entra\w*|hay|agrega\w*|suma\w*) (\w+ )?(mas|nuevos|otros) pedidos|mas tarimas|cuantas tarimas/.test(t)) return 'simula';
  if (/\b(cab\w+|entra\w*)\b/.test(t) && /\bmas\b|llega|cuant/.test(t)) return 'capacidad';
  if (/espacio (libre|disponible)|cuanto (espacio|queda)/.test(t)) return 'capacidad';
  if (/tarima|pallet|palet|acomod|proyect|estiba/.test(t)) return 'tarima';
  if (/pedido|pendiente|tablero|dashboard|cliente|procesar/.test(t)) return 'tablero';
  return null;
}

// ---- vistas ----------------------------------------------------------------------

function muestra(bytes, alt, hud, orbita) {
  if (viewer.dataset.orbita !== orbita) viewer.cameraOrbit = viewer.dataset.orbita = orbita;
  if (estado.url) URL.revokeObjectURL(estado.url);
  estado.url = URL.createObjectURL(new Blob([bytes], { type: 'model/gltf-binary' }));
  viewer.src = estado.url;
  viewer.alt = alt;
  $('empty').hidden = true;
  $('hud').hidden = false;
  $('hud').innerHTML = hud;
  $('ar').disabled = false;
  $('centra').hidden = false;
}

const kpi = (nombre, valor, extra = '', clase = '') => `<div class="kpi ${clase}"><span>${nombre}</span><b>${valor}</b>${extra}</div>`;
const m3 = (v) => num(v, v < 0.01 ? 4 : 2);

// Piezas de la lista: un renglón por pedido o tarima, con su interruptor cuando se puede quitar.
const sello = (p) => `<i class="sw" style="background:${p.color}"></i>`;
const interruptor = (p, activo, texto) => `<label class="interruptor"><input type="checkbox" data-pedido="${p.id}" aria-label="${texto}" ${activo ? 'checked' : ''} /><span></span></label>`;
const fila = (inicio, titulo, detalle, fin, apagada = false) =>
  `<li${apagada ? ' class="apagada"' : ''}>${inicio}<div class="quien"><b>${titulo}</b><small>${detalle}</small></div>${fin}</li>`;
const lista = (titulo, pista, filas) => `<section class="lista"><h2>${titulo}</h2>${pista ? `<p>${pista}</p>` : ''}<ul>${filas.join('')}</ul></section>`;
const barra = (fraccion, texto, tono = 'var(--dato)') =>
  `<div class="vol"><span class="barra"><i style="width:${Math.max(2, Math.min(100, fraccion * 100))}%;background:${tono}"></i></span><b>${texto}</b></div>`;
const cuantos = (n, uno, varios = uno + 's') => `${num(n)} ${n === 1 ? uno : varios}`;

async function verTablero() {
  estado.vista = 'tablero';
  fichas();
  $('base-toggle').hidden = true;
  const t = datos.total;
  const quien = datos.hayCliente
    ? `de ${new Set(pedidos.map((p) => p.cliente)).size} clientes`
    : `en ${new Set(reales.map((p) => p.serie)).size} series de folio` + (datos.simulados ? ` más ${datos.simulados} simulados` : '');
  responde(`Hay ${pedidos.length} pedidos pendientes por procesar ${quien}: ${num(t.lineas)} líneas, ${num(t.piezas)} piezas, ` +
    `${num(t.m3, 2)} m³ y ${num(t.kg, 0)} kg. El más antiguo lleva ${num(datos.diasMax)} días en espera ` +
    `y se necesitan ${cuantos(datos.tarimas, 'tarima')} para surtirlos todos.`);
  $('kpis').innerHTML = kpi('Pedidos pendientes', pedidos.length, '', 'hero') + kpi('Líneas', num(t.lineas)) + kpi('Piezas', num(t.piezas)) +
    kpi('Volumen', `${num(t.m3, 2)} m³`) + kpi('Peso', `${num(t.kg, 0)} kg`) + kpi('Más antiguo', `${num(datos.diasMax)} días`) +
    kpi('Tarimas necesarias', datos.tarimas);
  const notas = [];
  if (datos.simulados) notas.push(`Incluye ${datos.simulados} pedidos simulados (folio SIM).`);
  if (!datos.hayCliente) notas.push('El archivo no trae columna de cliente; se muestra la serie del folio. Con una columna «cliente» el tablero agrupa por cliente.');
  if (datos.sinMedidas.length) notas.push(`${datos.sinMedidas.length} líneas sin medidas ni peso (no cuentan en el volumen): ` +
    datos.sinMedidas.map((l) => `${l.sku} del pedido ${l.pedido}`).join(', ') + '.');
  nota(notas.join(' '));
  const max = Math.max(...pedidos.map((p) => p.m3));
  $('detail').innerHTML = lista('Pedidos pendientes', 'Del más antiguo al más reciente. La barra compara el volumen.', pedidos.map((p) => fila(
    sello(p), p.simulado ? p.folio : p.id,
    `${num(p.dias)} días en espera · ${num(p.piezas)} pzas en ${cuantos(p.renglones, 'línea')} · ${num(p.kg, 1)} kg<br>` +
      (p.simulado ? 'Pedido simulado' : `Folio ${p.folio} · ${datos.hayCliente ? (p.cliente ?? 'sin cliente') : `serie ${p.serie}`} · ${p.fecha.slice(0, 10)}`),
    barra(p.m3 / max, `${m3(p.m3)} m³`, p.color))));
  muestra(await tablero(datos), 'Tablero 3D de pedidos pendientes',
    `<b>${pedidos.length} pedidos pendientes</b>${num(t.piezas)} piezas · ${num(t.m3, 2)} m³ · ${datos.tarimas} tarimas`, '-14deg 80deg auto');
}

async function verTarima(capacidad = false, animar = true) {
  estado.vista = 'tarima';
  $('base-toggle').hidden = false;
  if (!estado.enTarima) estado.enTarima = carga([], pedidos).dentro.map((p) => p.id); // del más antiguo al más reciente
  const fijos = pedidos.filter((p) => estado.enTarima.includes(p.id));
  const resto = pedidos.filter((p) => !estado.enTarima.includes(p.id));
  const r = carga(fijos, capacidad ? resto : []);
  estado.extra = r.agregados.map((p) => p.id);
  estado.rechazados = capacidad ? r.rechazados : [];

  const pct = num(r.ocupacion * 100, 0);
  let texto;
  if (!capacidad) {
    texto = `Acomodé ${cuantos(fijos.length, 'pedido')} (${num(r.piezas)} piezas) en la tarima, de mayor a menor volumen: ocupan el ${pct} % ` +
      `del volumen útil, con ${num(r.alto / 1000, 2)} m de altura y ${num(r.kg, 0)} kg.`;
    if (resto.length) texto += ` ${resto.length === 1 ? 'Queda' : 'Quedan'} fuera ${cuantos(resto.length, 'pedido')}: ${resto.map((p) => p.id).join(', ')}.`;
  } else if (!resto.length) {
    texto = `No quedan pedidos pendientes fuera de la tarima. Va al ${pct} % y le quedan ${num(r.libreM3, 2)} m³ libres.`;
  } else {
    texto = r.agregados.length
      ? `${r.agregados.length === 1 ? 'Cabe' : 'Caben'} ${cuantos(r.agregados.length, 'pedido')} más de ${resto.length} por llegar: ${r.agregados.map((p) => p.id).join(', ')}. Con eso la tarima llega al ${pct} %.`
      : `${resto.length === 1 ? 'El pedido que falta por llegar no cabe completo' : `No cabe completo ninguno de los ${resto.length} pedidos por llegar`}; la tarima se queda en ${pct} %.`;
    const altoLibre = (TARIMA.altoCarga - r.alto) / 1000;
    for (const x of r.rechazados) {
      texto += x.motivo === 'peso'
        ? ` El ${x.pedido.id} rebasa el peso máximo.`
        : ` El ${x.pedido.id} no cabe: por sí solo necesita ${num(acomoda([x.pedido]).alto / 1000, 2)} m de altura y quedan ${num(altoLibre, 2)} m libres; va en otra tarima.`;
    }
  }
  if (!r.base.completo) texto += ' Ojo: la selección actual no cabe completa en una tarima.';
  responde(texto);

  $('kpis').innerHTML = kpi('Ocupación de la tarima', `${pct} %`, `<div class="meter"><i style="width:${Math.min(100, r.ocupacion * 100)}%"></i></div>`, 'hero') +
    kpi('Pedidos en tarima', r.dentro.length) + kpi('Piezas', num(r.piezas)) + kpi('Volumen', `${num(r.m3, 2)} m³`) +
    kpi('Libre', `${num(r.libreM3, 2)} m³`) + kpi('Altura', `${num(r.alto / 1000, 2)} m`) + kpi('Peso', `${num(r.kg, 0)} kg`);
  nota(`Tarima de ${num(TARIMA.largo / 1000, 2)} × ${num(TARIMA.ancho / 1000, 2)} m, carga hasta ${num(TARIMA.altoCarga / 1000, 2)} m y ${num(TARIMA.pesoMax)} kg. ` +
    'La ocupación es volumen de producto entre volumen útil; el acomodo es un plan por capas y no valida aplastamiento ni centro de gravedad.' +
    (fijos.some((p) => p.sinMedidas.length) ? ' Las líneas sin medidas en el WMS no se acomodan.' : '') +
    (r.base.completo ? '' : ` No caben ${[...r.base.fuera.values()].reduce((a, b) => a + b, 0)} piezas de la selección.`));

  const etiqueta = (p) => {
    if (estado.enTarima.includes(p.id)) return '<span class="tag">en tarima</span>';
    if (estado.extra.includes(p.id)) return '<span class="tag si">sí cabe</span>';
    const x = estado.rechazados.find((k) => k.pedido.id === p.id);
    return x ? `<span class="tag no">no cabe${x.motivo === 'peso' ? ' (peso)' : ''}</span>` : '<span class="tag">pendiente</span>';
  };
  $('detail').innerHTML = lista('Pedidos', 'Apaga un pedido para sacarlo de la tarima; la carga se reacomoda al momento.', pedidos.map((p) => fila(
    interruptor(p, estado.enTarima.includes(p.id), `Pedido ${p.id} en la tarima`) + sello(p), p.simulado ? p.folio : p.id,
    `${num(p.piezas)} pzas · ${m3(p.m3)} m³ · ${num(p.kg, 1)} kg`, etiqueta(p), !estado.enTarima.includes(p.id))));

  muestra(await tarimaCargada(r, TARIMA, color, { base: $('base').checked, animar: animar && !quieto.matches }), 'Tarima con los pedidos acomodados',
    `<b>${pct} % ocupado</b>${r.dentro.length} pedidos · ${num(r.piezas)} piezas · ${num(r.libreM3, 2)} m³ libres` +
    (capacidad ? `<br>${r.agregados.length ? `Más por llegar que caben: ${r.agregados.length}` : 'No cabe otro pedido completo'}` : ''), '-28deg 72deg auto');
  fichas();
}

async function verTarimas(nuevos = [], antes = null, animar = true) {
  estado.vista = 'tarimas';
  $('base-toggle').hidden = false;
  // Los pedidos que se quitaron de la lista no se reparten.
  const activos = pedidos.filter((p) => !estado.excluidos.has(p.id));
  const quitados = pedidos.length - activos.length;
  const { tarimas, sinTarima } = quitados ? reparte(activos) : datos.plan;
  const t = activos.reduce((a, p) => ({ piezas: a.piezas + p.piezas, m3: a.m3 + p.m3, kg: a.kg + p.kg }), { piezas: 0, m3: 0, kg: 0 });
  let texto = quitados ? `Sin ${cuantos(quitados, 'pedido')} (${[...estado.excluidos].join(', ')}): ` : '';
  if (nuevos.length) {
    texto = `Simulé la llegada de ${cuantos(nuevos.length, 'pedido')} más, armados con artículos de los pedidos reales. `;
  }
  texto += `${quitados ? 'quedan' : 'Ahora hay'} ${cuantos(activos.length, 'pedido')}${quitados ? '' : ' pendientes'} (${num(t.piezas)} piezas, ${num(t.m3, 2)} m³, ${num(t.kg, 0)} kg). `;
  if (antes !== null && tarimas.length > antes) {
    texto += `Ya no alcanzan ${cuantos(antes, 'tarima')}: se requieren ${tarimas.length}, es decir ${cuantos(tarimas.length - antes, 'tarima')} más. `;
  } else if (antes !== null) {
    texto += `Siguen alcanzando ${cuantos(tarimas.length, 'tarima')}: los nuevos pedidos caben en el espacio libre. `;
  } else {
    texto += `${tarimas.length === 1 ? 'Se requiere' : 'Se requieren'} ${cuantos(tarimas.length, 'tarima')}`;
    texto += quitados && tarimas.length !== datos.tarimas ? ` en lugar de ${datos.tarimas}. ` : '. ';
  }
  texto += tarimas.map((r, i) => `Tarima ${i + 1}: ${cuantos(r.dentro.length, 'pedido')}, ${num(r.ocupacion * 100, 0)} %`).join('; ') + '.';
  if (sinTarima.length) texto += ` ${cuantos(sinTarima.length, 'pedido')} no cabe ni solo en una tarima: ${sinTarima.map((p) => p.id).join(', ')}.`;
  responde(texto);

  const ultima = tarimas[tarimas.length - 1];
  $('kpis').innerHTML = kpi('Tarimas requeridas', tarimas.length,
    datos.simulados ? `<span>con solo los pedidos reales: ${datos.tarimasReales}</span>` : '', 'hero') +
    kpi('Pedidos a surtir', activos.length) + kpi('De ellos simulados', activos.filter((p) => p.simulado).length) + kpi('Piezas', num(t.piezas)) +
    kpi('Volumen', `${num(t.m3, 2)} m³`) + kpi('Peso', `${num(t.kg, 0)} kg`) +
    kpi('Libre en la última', `${num(ultima.libreM3, 2)} m³`);
  nota((datos.simulados ? `Los ${datos.simulados} pedidos con folio SIM son ficticios: se generan al azar (siempre igual) con artículos y medidas de los pedidos reales. ` : '') +
    `Cada tarima es de ${num(TARIMA.largo / 1000, 2)} × ${num(TARIMA.ancho / 1000, 2)} m, carga hasta ${num(TARIMA.altoCarga / 1000, 2)} m y ${num(TARIMA.pesoMax)} kg; ` +
    'se llenan en orden de antigüedad con pedidos completos. El acomodo es un plan por capas y no valida aplastamiento ni centro de gravedad.');

  const donde = new Map(tarimas.flatMap((r, i) => r.dentro.map((p) => [p.id, i + 1])));
  $('detail').innerHTML = lista('Tarimas', '', tarimas.map((r, i) => fila('', `Tarima ${i + 1}`,
    `${cuantos(r.dentro.length, 'pedido')} · ${num(r.piezas)} pzas · ${num(r.kg, 0)} kg · ${num(r.alto / 1000, 2)} m de altura`,
    barra(r.ocupacion, `${num(r.ocupacion * 100, 0)} %`)))) +
    lista('Pedidos', 'Apaga un pedido para dejarlo fuera; las tarimas se recalculan al momento.', pedidos.map((p) => fila(
      interruptor(p, !estado.excluidos.has(p.id), `Incluir el pedido ${p.id}`) + sello(p), p.simulado ? p.folio : p.id,
      `${num(p.piezas)} pzas · ${m3(p.m3)} m³${p.simulado ? ' · simulado' : ''}`,
      donde.has(p.id) ? `<span class="tag">Tarima ${donde.get(p.id)}</span>` : estado.excluidos.has(p.id) ? '<span class="tag">fuera</span>' : '<span class="tag no">no cabe</span>',
      estado.excluidos.has(p.id))));

  muestra(await tarimasCargadas(tarimas, TARIMA, color, { base: $('base').checked, animar: animar && !quieto.matches }), `${tarimas.length} tarimas con los pedidos acomodados`,
    `<b>${cuantos(tarimas.length, 'tarima')} ${tarimas.length === 1 ? 'requerida' : 'requeridas'}</b>${cuantos(activos.length, 'pedido')}` +
    (quitados ? ` · ${quitados} quitados` : '') + ` · ${num(t.m3, 2)} m³`, '-24deg 70deg auto');
  fichas();
}

async function simula() {
  if (simulados.length >= MAX_SIMULADOS) {
    await verTarimas();
    return responde(`Ya hay ${MAX_SIMULADOS} pedidos simulados, que es el tope de esta demo. ${$('reply').textContent}`);
  }
  const antes = datos.tarimas;
  await verTarimas(simulaLlegada(Math.min(LOTE, MAX_SIMULADOS - simulados.length)), antes);
}

async function reinicia() {
  const habia = simulados.length;
  simulados = [];
  recalcula();
  await verTablero();
  if (habia) responde(`Quité los ${cuantos(habia, 'pedido simulado', 'pedidos simulados')}. ${$('reply').textContent}`);
}

/** ¿El pedido está en la escena? En una tarima, los que se cargaron; en varias, los no quitados. */
const incluido = (id) => (estado.vista === 'tarimas' ? !estado.excluidos.has(id) : estado.enTarima?.includes(id) ?? false);

/** Quita o regresa un pedido y reacomoda al momento (también dentro de la vista AR). */
function alterna(id, avisar = true) {
  if (estado.vista !== 'tarimas' && estado.vista !== 'tarima') return undefined;
  const estaba = incluido(id);
  if (estado.vista === 'tarimas') {
    if (!estaba) estado.excluidos.delete(id);
    else if (estado.excluidos.size < pedidos.length - 1) estado.excluidos.add(id); // siempre queda al menos uno
    else return aviso('Tiene que quedar al menos un pedido.', () => {});
  } else {
    estado.enTarima = estaba ? estado.enTarima.filter((k) => k !== id) : [...estado.enTarima, id];
  }
  ocupado(true);
  const nombre = porId(id).simulado ? porId(id).folio : id;
  if (avisar) aviso(estaba ? `Quitaste el pedido ${nombre}.` : `Regresaste el pedido ${nombre}.`, () => alterna(id, false));
  else $('aviso').hidden = true;
  return estado.vista === 'tarimas' ? verTarimas([], null, false) : verTarima(false, false);
}

/** Fila de pedidos sobre la escena: se ve también en AR, donde la tabla no está a la mano. */
function fichas() {
  const caja = $('fichas');
  caja.hidden = estado.vista === 'tablero';
  if (caja.hidden) return;
  const lugar = caja.scrollLeft;
  caja.innerHTML = pedidos.map((p) => `<button type="button" data-pedido="${p.id}" aria-pressed="${incluido(p.id)}"
    aria-label="Pedido ${p.id}, ${num(p.piezas)} piezas"><i class="sw" style="background:${p.color}"></i>${p.simulado ? p.folio : p.id}<small>${num(p.piezas)} pzas</small></button>`).join('');
  caja.scrollLeft = lugar;
}

function responde(texto) {
  $('reply').textContent = texto;
  if (estado.voz && 'speechSynthesis' in window) {
    const u = new SpeechSynthesisUtterance(texto);
    u.lang = 'es-MX';
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  }
}

function nota(texto, abierta = false) {
  $('notas').hidden = !texto;
  $('notas').open = abierta;
  $('note').textContent = texto;
}

/** La escena se está armando: la barra de avance se quita cuando el visor termina de cargarla. */
const ocupado = (si) => $('stage').toggleAttribute('data-ocupado', si);

let avisoReloj;
/** Aviso breve al pie, con una acción para deshacer. */
function aviso(texto, deshacer) {
  clearTimeout(avisoReloj);
  $('aviso-texto').textContent = texto;
  $('aviso').hidden = false;
  $('deshacer').onclick = () => { $('aviso').hidden = true; deshacer(); };
  avisoReloj = setTimeout(() => { $('aviso').hidden = true; }, 6000);
}

async function pregunta(texto, voz = false) {
  estado.voz = voz;
  const que = intencion(texto);
  $('aviso').hidden = true;
  ocupado(que !== null);
  for (const b of $('chips').children) b.setAttribute('aria-pressed', String(intencion(b.dataset.q) === que));
  try {
    if (que === 'tablero') await verTablero();
    else if (que === 'tarima') await verTarima(false);
    else if (que === 'capacidad') await verTarima(true);
    else if (que === 'simula') await simula();
    else if (que === 'reinicia') await reinicia();
    else responde('No entendí la pregunta. Puedo decirte cuántos pedidos hay pendientes, proyectarlos en la tarima, calcular cuántos más caben o simular que llegan más pedidos.');
  } catch (error) {
    console.error(error);
    ocupado(false);
    nota(`No se pudo dibujar la escena 3D (${error.message}). Recarga la página; si sigue igual, revisa la conexión.`, true);
  }
  $('quita').hidden = simulados.length === 0;
}

// La escena de tarimas trae una animación que las arma capa por capa: se reproduce una vez.
viewer.addEventListener('load', () => {
  ocupado(false);
  $('repite').hidden = !viewer.availableAnimations.length;
  if (!viewer.availableAnimations.length) return;
  viewer.currentTime = 0;
  viewer.play({ repetitions: 1 });
});

// ---- eventos ---------------------------------------------------------------------

$('ask').addEventListener('submit', (e) => {
  e.preventDefault();
  const texto = $('q').value.trim();
  if (texto) pregunta(texto);
});
$('chips').addEventListener('click', (e) => {
  const q = e.target.closest('button')?.dataset.q;
  if (q) { $('q').value = q; pregunta(q); }
});
$('detail').addEventListener('change', (e) => {
  const id = Number(e.target.dataset.pedido);
  if (id) alterna(id);
});
$('fichas').addEventListener('click', (e) => {
  const id = Number(e.target.closest('button')?.dataset.pedido);
  if (id) alterna(id);
});
// En AR, tocar la lista no debe contar como toque sobre la escena (movería la tarima).
for (const id of ['fichas', 'hud', 'ar-tip']) $(id).addEventListener('beforexrselect', (e) => e.preventDefault());
$('base').addEventListener('change', () => (estado.vista === 'tarimas' ? verTarimas([], null, false) : verTarima(estado.extra.length > 0 || estado.rechazados.length > 0, false)));

const Reconocedor = window.SpeechRecognition || window.webkitSpeechRecognition;
if (Reconocedor) {
  const mic = $('mic');
  mic.hidden = false;
  const rec = new Reconocedor();
  rec.lang = 'es-MX';
  rec.onresult = (e) => { const t = e.results[0][0].transcript; $('q').value = t; pregunta(t, true); };
  rec.onend = () => mic.setAttribute('aria-pressed', 'false');
  rec.onerror = (e) => { if (e.error !== 'aborted' && e.error !== 'no-speech') responde('No pude usar el micrófono. Escribe la pregunta o usa los botones.'); };
  mic.addEventListener('click', () => {
    if (mic.getAttribute('aria-pressed') === 'true') return rec.stop();
    mic.setAttribute('aria-pressed', 'true');
    try { rec.start(); } catch { mic.setAttribute('aria-pressed', 'false'); }
  });
}

$('repite').addEventListener('click', () => {
  viewer.currentTime = 0;
  viewer.play({ repetitions: 1 });
});
$('centra').addEventListener('click', () => {
  // Cambiar a «auto» y regresar obliga al visor a volver a la vista inicial aunque el valor sea el mismo.
  viewer.cameraOrbit = 'auto auto auto';
  viewer.cameraTarget = 'auto auto auto';
  requestAnimationFrame(() => { viewer.cameraOrbit = viewer.dataset.orbita; });
});

// ---- realidad aumentada ----------------------------------------------------------

function sinAr(texto) {
  $('no-ar-text').textContent = texto;
  const qr = window.qrcode(0, 'M');
  // El archivo abierto desde el disco apunta a la versión publicada; en un sitio se usa su propia dirección.
  qr.addData(location.protocol === 'file:' ? (window.__WMS__?.url ?? location.href) : location.href);
  qr.make();
  $('qr').innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
  $('no-ar').showModal();
}
$('no-ar').addEventListener('click', (e) => { if (e.target.closest('[data-close]') || e.target === $('no-ar')) $('no-ar').close(); });

// Dentro de la sesión AR: qué hacer mientras el teléfono encuentra el piso.
viewer.addEventListener('ar-status', (e) => {
  const texto = {
    'session-started': 'Mueve el teléfono despacio apuntando al piso o a la tarima.',
    failed: 'No se pudo iniciar la realidad aumentada en este dispositivo.',
  }[e.detail.status];
  $('ar-tip').hidden = !texto;
  $('ar-tip').textContent = texto ?? '';
});

$('ar').addEventListener('click', () => {
  if (viewer.canActivateAR) return viewer.activateAR();
  if (/android/i.test(navigator.userAgent) && !simulados.length) {
    // Sin WebXR, Scene Viewer necesita un archivo público: se usa la escena guardada del estado inicial.
    const file = new URL(estado.vista === 'tablero' ? 'tablero.glb' : 'tarima.glb', location.href).href;
    const params = new URLSearchParams({ file, mode: 'ar_preferred', title: document.title, resizable: 'false' });
    location.href = `intent://arvr.google.com/scene-viewer/1.2?${params}#Intent;scheme=https;package=com.google.ar.core;` +
      `action=android.intent.action.VIEW;S.browser_fallback_url=${encodeURIComponent(location.href)};end;`;
    return;
  }
  const enTelefono = 'Escanea el código con un teléfono Android (Chrome) o un iPhone (Safari) y párate frente a la tarima.';
  if (window.__WMS__?.url && !window.isSecureContext) {
    sinAr(`La realidad aumentada usa la cámara de un teléfono. ${enTelefono} Abre la misma vista, lista para AR.`);
  } else if (window.isSecureContext) {
    sinAr(`Este dispositivo o navegador no tiene realidad aumentada. ${enTelefono}`);
  } else {
    sinAr('La realidad aumentada necesita que la página se sirva por HTTPS.');
  }
});

// Arranque dentro de una función (y no con `await` suelto) para que también corra en
// navegadores de hace unos años; si los datos no llegan, se dice en pantalla.
(async () => {
  await cargaDatos();
  window.wms = {
    datos, estado, pregunta, intencion,
    // Escenas sin animación del estado inicial, para guardarlas como archivo (Scene Viewer).
    estaticas: async () => ({
      tablero: await tablero(datos),
      tarima: await tarimaCargada(carga([], reales), TARIMA, color),
    }),
  }; // para pruebas y para guardar las escenas
  const inicial = new URLSearchParams(location.search).get('q');
  if (inicial) { $('q').value = inicial; pregunta(inicial); }
  else pregunta('¿Cuántos pedidos están pendientes por procesar?'); // al abrir se muestra el tablero, no una vista vacía
})().catch((error) => window.__falla?.(`no se pudieron leer los pedidos (${error.message})`));
