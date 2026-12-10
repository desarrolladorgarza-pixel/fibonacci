// Pedidos pendientes del WMS en realidad aumentada: tablero estratégico y acomodo en tarima.
import { TARIMA, resumenPedido, carga, acomoda } from './packing.js';
import { tablero, tarimaCargada, SERIES, OTROS, num } from './scenes.js';

const $ = (id) => document.getElementById(id);
const viewer = $('viewer');
const estado = { vista: null, enTarima: null, extra: [], rechazados: [], url: null };
let datos, pedidos;

// ---- datos -----------------------------------------------------------------------

async function cargaDatos() {
  const bruto = await (await fetch('pedidos.json')).json();
  const corte = bruto.corte ? new Date(bruto.corte + 'T23:59:59') : new Date();
  pedidos = bruto.pedidos.map((p) => ({
    ...p, ...resumenPedido(p),
    serie: p.folio.slice(0, 2),
    dias: Math.max(0, Math.floor((corte - new Date(p.fecha)) / 864e5)),
  }));
  // Color por pedido: los 7 de mayor volumen llevan tono propio; el resto, gris «otros».
  const grandes = [...pedidos].sort((a, b) => b.m3 - a.m3).slice(0, SERIES.length).map((p) => p.id);
  let tono = 0;
  for (const p of pedidos) p.color = grandes.includes(p.id) ? SERIES[tono++] : OTROS;

  // Tarimas necesarias: se llenan una tras otra con los pedidos que van quedando.
  let resto = pedidos, tarimas = 0;
  while (resto.length && tarimas < 50) {
    const r = carga([], resto);
    if (!r.dentro.length) break; // un pedido que no cabe ni solo en una tarima
    tarimas++;
    resto = r.rechazados.map((x) => x.pedido);
  }
  datos = {
    fuente: bruto.fuente, corte: bruto.corte, pedidos, tarimas, sinTarima: resto,
    hayCliente: pedidos.some((p) => p.cliente),
    diasMax: Math.max(...pedidos.map((p) => p.dias)),
    total: pedidos.reduce((t, p) => ({ lineas: t.lineas + p.renglones, piezas: t.piezas + p.piezas, m3: t.m3 + p.m3, kg: t.kg + p.kg }),
      { lineas: 0, piezas: 0, m3: 0, kg: 0 }),
    sinMedidas: pedidos.flatMap((p) => p.sinMedidas.map((l) => ({ pedido: p.id, ...l }))),
  };
}

const porId = (id) => pedidos.find((p) => p.id === id);
const color = (id) => porId(id).color;

// ---- interpretación de la pregunta -----------------------------------------------

/** Devuelve 'tablero', 'tarima', 'capacidad' o null a partir de texto libre en español. */
export function intencion(pregunta) {
  const t = pregunta.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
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
}

const kpi = (nombre, valor, extra = '', clase = '') => `<div class="kpi ${clase}"><span>${nombre}</span><b>${valor}</b>${extra}</div>`;
const m3 = (v) => num(v, v < 0.01 ? 4 : 2);
const cuantos = (n, uno, varios = uno + 's') => `${num(n)} ${n === 1 ? uno : varios}`;

async function verTablero() {
  estado.vista = 'tablero';
  $('base-toggle').hidden = true;
  const t = datos.total;
  const quien = datos.hayCliente
    ? `de ${new Set(pedidos.map((p) => p.cliente)).size} clientes`
    : `en ${new Set(pedidos.map((p) => p.serie)).size} series de folio`;
  responde(`Hay ${pedidos.length} pedidos pendientes por procesar ${quien}: ${num(t.lineas)} líneas, ${num(t.piezas)} piezas, ` +
    `${num(t.m3, 2)} m³ y ${num(t.kg, 0)} kg. El más antiguo lleva ${num(datos.diasMax)} días en espera ` +
    `y se necesitan ${cuantos(datos.tarimas, 'tarima')} para surtirlos todos.`);
  $('kpis').innerHTML = kpi('Pedidos pendientes', pedidos.length, '', 'hero') + kpi('Líneas', num(t.lineas)) + kpi('Piezas', num(t.piezas)) +
    kpi('Volumen', `${num(t.m3, 2)} m³`) + kpi('Peso', `${num(t.kg, 0)} kg`) + kpi('Más antiguo', `${num(datos.diasMax)} días`) +
    kpi('Tarimas necesarias', datos.tarimas);
  const notas = [];
  if (!datos.hayCliente) notas.push('El archivo no trae columna de cliente; se muestra la serie del folio. Con una columna «cliente» el tablero agrupa por cliente.');
  if (datos.sinMedidas.length) notas.push(`${datos.sinMedidas.length} líneas sin medidas ni peso (no cuentan en el volumen): ` +
    datos.sinMedidas.map((l) => `${l.sku} del pedido ${l.pedido}`).join(', ') + '.');
  nota(notas.join(' '));
  const max = Math.max(...pedidos.map((p) => p.m3));
  $('detail').innerHTML = `<div class="scroll"><table><thead><tr><th>Pedido</th><th>Folio</th><th>${datos.hayCliente ? 'Cliente' : 'Serie'}</th>
    <th>Registro</th><th class="n">Días</th><th class="n">Líneas</th><th class="n">Piezas</th><th class="n">kg</th><th>Volumen (m³)</th></tr></thead><tbody>` +
    pedidos.map((p) => `<tr><td><i class="sw" style="background:${p.color}"></i>${p.id}</td><td>${p.folio}</td>
      <td>${datos.hayCliente ? (p.cliente ?? 's/d') : p.serie}</td><td>${p.fecha.slice(0, 10)}</td><td class="n">${num(p.dias)}</td>
      <td class="n">${p.renglones}</td><td class="n">${num(p.piezas)}</td><td class="n">${num(p.kg, 1)}</td>
      <td><i class="bar" style="background:${p.color};width:${Math.round((p.m3 / max) * 90)}px"></i>${m3(p.m3)}</td></tr>`).join('') +
    '</tbody></table></div>';
  muestra(await tablero(datos), 'Tablero 3D de pedidos pendientes',
    `<b>${pedidos.length} pedidos pendientes</b>${num(t.piezas)} piezas · ${num(t.m3, 2)} m³ · ${datos.tarimas} tarimas`, '-14deg 80deg auto');
}

async function verTarima(capacidad = false) {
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
  $('detail').innerHTML = `<div class="scroll"><table><thead><tr><th>En tarima</th><th>Pedido</th><th class="n">Piezas</th><th class="n">m³</th><th class="n">kg</th><th>Estado</th></tr></thead><tbody>` +
    pedidos.map((p) => `<tr><td><input type="checkbox" data-pedido="${p.id}" aria-label="Pedido ${p.id} en tarima" ${estado.enTarima.includes(p.id) ? 'checked' : ''} /></td>
      <td><i class="sw" style="background:${p.color}"></i>${p.id}</td><td class="n">${num(p.piezas)}</td><td class="n">${m3(p.m3)}</td>
      <td class="n">${num(p.kg, 1)}</td><td>${etiqueta(p)}</td></tr>`).join('') + '</tbody></table></div>';

  muestra(await tarimaCargada(r, TARIMA, color, { base: $('base').checked }), 'Tarima con los pedidos acomodados',
    `<b>${pct} % ocupado</b>${r.dentro.length} pedidos · ${num(r.piezas)} piezas · ${num(r.libreM3, 2)} m³ libres` +
    (capacidad ? `<br>${r.agregados.length ? `Más por llegar que caben: ${r.agregados.length}` : 'No cabe otro pedido completo'}` : ''), '-28deg 72deg auto');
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

function nota(texto) {
  $('note').hidden = !texto;
  $('note').textContent = texto;
}

async function pregunta(texto, voz = false) {
  estado.voz = voz;
  const que = intencion(texto);
  for (const b of $('chips').children) b.setAttribute('aria-pressed', String(intencion(b.dataset.q) === que));
  if (que === 'tablero') await verTablero();
  else if (que === 'tarima') await verTarima(false);
  else if (que === 'capacidad') await verTarima(true);
  else responde('No entendí la pregunta. Puedo decirte cuántos pedidos hay pendientes, proyectarlos en la tarima o calcular cuántos más caben.');
}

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
  if (!id) return;
  estado.enTarima = e.target.checked ? [...estado.enTarima, id] : estado.enTarima.filter((k) => k !== id);
  verTarima(false);
});
$('base').addEventListener('change', () => verTarima(estado.extra.length > 0 || estado.rechazados.length > 0));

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

// ---- realidad aumentada ----------------------------------------------------------

function sinAr(texto) {
  $('no-ar-text').textContent = texto;
  const qr = window.qrcode(0, 'M');
  qr.addData(location.href);
  qr.make();
  $('qr').innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
  $('no-ar').showModal();
}
$('no-ar').addEventListener('click', (e) => { if (e.target.closest('[data-close]') || e.target === $('no-ar')) $('no-ar').close(); });

$('ar').addEventListener('click', () => {
  if (viewer.canActivateAR) return viewer.activateAR();
  if (/android/i.test(navigator.userAgent)) {
    // Sin WebXR, Scene Viewer necesita un archivo público: se usa la escena guardada del estado inicial.
    const file = new URL(estado.vista === 'tablero' ? 'tablero.glb' : 'tarima.glb', location.href).href;
    const params = new URLSearchParams({ file, mode: 'ar_preferred', title: document.title, resizable: 'false' });
    location.href = `intent://arvr.google.com/scene-viewer/1.2?${params}#Intent;scheme=https;package=com.google.ar.core;` +
      `action=android.intent.action.VIEW;S.browser_fallback_url=${encodeURIComponent(location.href)};end;`;
    return;
  }
  sinAr(window.isSecureContext
    ? 'Este dispositivo o navegador no tiene realidad aumentada. Escanea el código con un teléfono Android (Chrome) o un iPhone (Safari) y párate frente a la tarima.'
    : 'La realidad aumentada necesita que la página se sirva por HTTPS.');
});

await cargaDatos();
window.wms = { datos, estado, pregunta, intencion }; // para pruebas y para guardar las escenas
const inicial = new URLSearchParams(location.search).get('q');
if (inicial) { $('q').value = inicial; pregunta(inicial); }
