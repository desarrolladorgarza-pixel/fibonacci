// Catálogo AR: muestra una pieza del catálogo como modelo 3D que se puede
// colocar en el espacio real, con puntos de detalle y fichas de información
// (descripción, características y aplicaciones) tomadas de la ficha web.

const $ = (id) => document.getElementById(id);
const viewer = $('viewer');
const sheet = $('sheet');
const tabs = [...$('tabs').querySelectorAll('button')];
const modeButtons = [...$('modes').querySelectorAll('button')];

let product = null;
let base = '';
let mode = 'model';
let openTab = null;
let cameraStream = null;

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const sentence = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : '');
const getJson = async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
};

function status(text) {
  $('status').textContent = text ?? '';
  $('status').hidden = !text;
}

// ---- fichas de información ----------------------------------------------------

const panels = {
  description: {
    title: 'Descripción',
    render: (p) => `
      <p class="brand">${esc(p.brand)} · NPC ${esc(p.code)}</p>
      <h3>${esc(p.title)}</h3>
      <dl class="facts">
        ${[
          ['Sistema', p.system],
          ['Grupo', p.group],
          ['Subgrupo', p.subgroup],
          ['Medidas aprox.', p.model ? `${p.model.dimensionsMm.map((v) => Math.round(v / 10)).join(' × ')} cm` : null],
        ]
          .filter(([, v]) => v)
          .map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(sentence(v))}</dd>`)
          .join('')}
      </dl>
      ${p.model ? `<p class="note">${esc(p.model.note)}</p>` : ''}
      <p class="note">Fuente: <a href="${esc(p.source)}" style="color:inherit">ficha del catálogo</a>, consultada el ${esc(p.extractedAt)}.</p>`,
  },
  specs: {
    title: 'Características técnicas',
    render: (p) =>
      p.specs?.length
        ? `<dl class="facts">${p.specs.map((s) => `<dt>${esc(s.label)}</dt><dd>${esc(s.value)}</dd>`).join('')}</dl>`
        : '<p class="note">El catálogo no publica características para esta pieza.</p>',
  },
  applications: {
    title: 'Aplicaciones',
    render: (p) =>
      p.applications?.length
        ? `<table class="apps">
            <thead><tr><th>Años</th><th>Marca</th><th>Modelo</th><th>Motor</th></tr></thead>
            <tbody>${p.applications
              .map(
                (a) =>
                  `<tr><td>${esc(a.from)}–${esc(a.to)}</td><td>${esc(a.make)}</td><td>${esc(a.model)}${a.info ? ` · ${esc(a.info)}` : ''}</td><td>${esc(a.engine)}</td></tr>`,
              )
              .join('')}</tbody>
          </table>`
        : `<p class="note">El catálogo no publica tabla de vehículos para esta pieza. Aplicación según la descripción:</p>
           <h3>${esc(p.title)}</h3>`,
  },
  photos: {
    title: 'Fotos del catálogo',
    render: (p) =>
      `<div class="gallery">${p.photos
        .map((ph, i) => `<img src="${esc(base + ph.file)}" alt="Foto ${i + 1} de ${p.photos.length}" loading="lazy" />`)
        .join('')}</div>`,
  },
};

function showSheet(title, html, tab = null) {
  openTab = tab;
  $('sheet-title').textContent = title;
  $('sheet-body').innerHTML = html;
  $('sheet-body').scrollTop = 0;
  sheet.hidden = false;
  tabs.forEach((b) => b.setAttribute('aria-expanded', String(b.dataset.tab === tab)));
  if (!tab) return;
  viewer.querySelectorAll('.hotspot').forEach((h) => h.setAttribute('aria-pressed', 'false'));
}

function closeSheet() {
  openTab = null;
  sheet.hidden = true;
  tabs.forEach((b) => b.setAttribute('aria-expanded', 'false'));
  viewer.querySelectorAll('.hotspot').forEach((h) => h.setAttribute('aria-pressed', 'false'));
}

tabs.forEach((button) =>
  button.addEventListener('click', () => {
    const tab = button.dataset.tab;
    if (openTab === tab) return closeSheet();
    showSheet(panels[tab].title, panels[tab].render(product), tab);
  }),
);
$('sheet-close').addEventListener('click', closeSheet);

// ---- puntos de detalle -----------------------------------------------------------

function renderHotspots() {
  viewer.querySelectorAll('.hotspot').forEach((h) => h.remove());
  for (const spot of product.hotspots ?? []) {
    const button = document.createElement('button');
    button.className = 'hotspot';
    button.slot = `hotspot-${spot.id}`;
    button.dataset.position = spot.position.map((v) => `${v}m`).join(' ');
    button.dataset.visibilityAttribute = 'visible';
    button.dataset.normal = spot.normal.join(' ');
    button.setAttribute('aria-pressed', 'false');
    button.innerHTML = `<span>${esc(spot.label)}</span>`;
    button.addEventListener('click', () => {
      const photo = product.photos[spot.photo];
      showSheet(
        spot.label,
        `<div class="detail">
           ${photo ? `<img src="${esc(base + photo.file)}" alt="Foto del catálogo: ${esc(spot.label)}" />` : ''}
           <div>
             <p>${esc(spot.text)}</p>
             ${spot.spec ? `<span class="value">${esc(spot.spec.label)}: ${esc(spot.spec.value)}</span>` : ''}
           </div>
         </div>`,
      );
      viewer.querySelectorAll('.hotspot').forEach((h) => h.setAttribute('aria-pressed', String(h === button)));
    });
    viewer.insertBefore(button, viewer.firstChild);
  }
}

// ---- modelo 3D: fichas dentro de la escena y vista explosionada -------------------

/** Las fichas 3D son parte del modelo; se ocultan volviendo transparente su material. */
function applyCards() {
  if (!viewer.model) return;
  const on = $('cards').checked;
  for (const material of viewer.model.materials) {
    if (!material.name.startsWith('Ficha')) continue;
    const [r, g, b] = material.pbrMetallicRoughness.baseColorFactor;
    material.pbrMetallicRoughness.setBaseColorFactor([r, g, b, on ? 1 : 0]);
    material.setAlphaMode(on ? 'OPAQUE' : 'MASK');
    material.setAlphaCutoff(0.5);
  }
  frame();
}

/**
 * Encuadre. Con las fichas ocultas la cámara mira solo la pieza. En pantallas
 * angostas los controles tapan la mitad inferior, así que se apunta por debajo
 * de la escena para que suba a la parte libre.
 */
function frame() {
  const m = product?.model;
  if (!m) return;
  const cards = $('cards').checked;
  // Con las fichas la pieza se ve más chica: los puntos van sin etiqueta para no encimarse.
  viewer.classList.toggle('compact', compact.matches || cards);
  const center = cards ? m.sceneCenter : m.center;
  const extent = cards ? Math.max(...m.sceneSize) : Math.max(...m.dimensionsMm) / 1000;
  // La vista explosionada crece hacia atrás de la pieza: se abre el encuadre.
  const t = Number($('explode').value);
  const reach = extent * (cards ? 2.5 : 2.6) * (compact.matches ? 1.45 : 1) * (1 + (cards ? 0.15 : 0.5) * t);
  const drop = compact.matches ? reach * (cards ? 0.1 : 0.13) : 0;
  viewer.cameraTarget = `${(center[0] - 0.05 * t).toFixed(3)}m ${(center[1] - drop).toFixed(3)}m ${center[2]}m`;
  viewer.cameraOrbit = `${cards ? 24 : 32}deg ${cards ? 80 : 72}deg ${reach.toFixed(2)}m`;
}

viewer.addEventListener('load', () => {
  status(null);
  if (product?.model?.explode) {
    viewer.animationName = product.model.explode;
    viewer.pause();
    viewer.currentTime = 0;
  }
  applyCards();
});
viewer.addEventListener('error', () => status('No se pudo cargar el modelo 3D de esta pieza.'));

$('cards').addEventListener('change', applyCards);
$('explode').addEventListener('input', (e) => {
  const t = Number(e.target.value);
  viewer.pause();
  // El final del clip vuelve al inicio; se queda un pelo antes.
  viewer.currentTime = Math.min(t, 0.999);
  // Los puntos de detalle están fijos a la pieza armada.
  viewer.querySelectorAll('.hotspot').forEach((h) => (h.hidden = t > 0.02));
  frame();
});

// ---- realidad aumentada -------------------------------------------------------------

async function webxrSupported() {
  try {
    return !!(await navigator.xr?.isSessionSupported('immersive-ar'));
  } catch {
    return false;
  }
}

function showNoAr(text) {
  $('no-ar-text').textContent = text;
  try {
    const qr = window.qrcode(0, 'M');
    qr.addData(location.href);
    qr.make();
    $('qr').innerHTML = qr.createSvgTag({ scalable: true, margin: 0 });
    $('qr').hidden = false;
  } catch {
    $('qr').hidden = true;
  }
  $('no-ar').showModal();
}

$('ar-button').addEventListener('click', async () => {
  // 1) AR dentro de la página (Chrome en Android): conserva puntos y fichas.
  // 2) Visor nativo: Quick Look en iOS, Scene Viewer en Android sin WebXR.
  if ((await webxrSupported()) || (viewer.canActivateAR && !/android/i.test(navigator.userAgent))) {
    $('explode').value = 0;
    $('explode').dispatchEvent(new Event('input'));
    viewer.activateAR();
    return;
  }
  if (/android/i.test(navigator.userAgent) && location.protocol === 'https:') {
    const file = new URL(base + product.model.arSrc, location.href).href;
    const params = new URLSearchParams({ file, mode: 'ar_preferred', title: `${product.code} · ${product.title}` });
    location.href =
      `intent://arvr.google.com/scene-viewer/1.2?${params}#Intent;scheme=https;package=com.google.ar.core;` +
      `action=android.intent.action.VIEW;S.browser_fallback_url=${encodeURIComponent(location.href)};end;`;
    return;
  }
  showNoAr(
    window.isSecureContext
      ? 'Este dispositivo o navegador no tiene realidad aumentada. Escanea el código con un teléfono Android (Chrome) o un iPhone (Safari) para colocar la pieza en tu espacio.'
      : 'La realidad aumentada necesita que la página se sirva por HTTPS.',
  );
});

viewer.addEventListener('ar-status', (e) => {
  if (e.detail.status === 'session-started') status('Mueve el teléfono despacio para detectar el piso o la mesa.');
  else if (e.detail.status === 'object-placed') status(null);
  else if (e.detail.status === 'failed') status('No se pudo iniciar la realidad aumentada en este dispositivo.');
  else status(null);
});

// ---- modo «foto real»: la foto recortada del catálogo sobre la cámara ---------------

const cutout = $('cutout');
const pose = { x: 0, y: 0, scale: 1, angle: 0 };
const pointers = new Map();
let gesture = null;

const applyPose = () =>
  (cutout.style.transform = `translate(-50%, -50%) translate(${pose.x}px, ${pose.y}px) rotate(${pose.angle}rad) scale(${pose.scale})`);

function gestureStart() {
  const pts = [...pointers.values()];
  gesture = { pose: { ...pose }, pts: pts.map((p) => ({ ...p })) };
}

$('photo-stage').addEventListener('pointerdown', (e) => {
  $('photo-stage').setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  gestureStart();
});
$('photo-stage').addEventListener('pointermove', (e) => {
  if (!pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  const now = [...pointers.values()];
  const then = gesture.pts;
  if (now.length === 1) {
    pose.x = gesture.pose.x + now[0].x - then[0].x;
    pose.y = gesture.pose.y + now[0].y - then[0].y;
  } else if (now.length >= 2) {
    const span = (p) => Math.hypot(p[1].x - p[0].x, p[1].y - p[0].y);
    const turn = (p) => Math.atan2(p[1].y - p[0].y, p[1].x - p[0].x);
    const mid = (p) => ({ x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2 });
    pose.scale = Math.min(6, Math.max(0.2, gesture.pose.scale * (span(now) / Math.max(span(then), 1))));
    pose.angle = gesture.pose.angle + turn(now) - turn(then);
    pose.x = gesture.pose.x + mid(now).x - mid(then).x;
    pose.y = gesture.pose.y + mid(now).y - mid(then).y;
  }
  applyPose();
});
for (const type of ['pointerup', 'pointercancel'])
  $('photo-stage').addEventListener(type, (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size) gestureStart();
  });
$('photo-stage').addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    pose.scale = Math.min(6, Math.max(0.2, pose.scale * (e.deltaY < 0 ? 1.08 : 0.93)));
    applyPose();
  },
  { passive: false },
);

const spinFrame = (i) => base + product.spin.pattern.replace('{i}', String(i).padStart(2, '0'));

/** `index` es el número de foto del catálogo, o 'spin' para el giro renderizado. */
function selectAngle(index) {
  const spinning = index === 'spin';
  cutout.classList.toggle('spin', spinning);
  $('spin-row').hidden = !spinning;
  if (spinning) {
    cutout.src = spinFrame(Number($('spin').value));
    cutout.alt = `Render de la pieza ${product.code}, giro de 360°`;
  } else {
    const photo = product.photos[index];
    cutout.src = base + (photo.cutout ?? photo.file);
    cutout.alt = `Foto ${index + 1} de la pieza ${product.code}`;
  }
  [...$('angles').children].forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.angle === String(index))));
}

$('spin').addEventListener('input', (e) => (cutout.src = spinFrame(Number(e.target.value))));

function renderAngles() {
  $('angles').innerHTML = '';
  if (product.spin) {
    const button = document.createElement('button');
    button.className = 'spin-button';
    button.dataset.angle = 'spin';
    button.textContent = '360°';
    button.setAttribute('aria-label', 'Giro de 360° renderizado');
    button.addEventListener('click', () => selectAngle('spin'));
    $('angles').append(button);
    $('spin').max = product.spin.frames - 1;
    $('spin').value = 0;
    // Se precargan para que el giro no parpadee al arrastrar.
    for (let i = 0; i < product.spin.frames; i++) new Image().src = spinFrame(i);
  }
  product.photos.forEach((photo, i) => {
    const button = document.createElement('button');
    button.dataset.angle = String(i);
    button.setAttribute('aria-label', `Foto ${i + 1}`);
    button.innerHTML = `<img src="${esc(base + photo.file)}" alt="" loading="lazy" />`;
    button.addEventListener('click', () => selectAngle(i));
    $('angles').append(button);
  });
  Object.assign(pose, { x: 0, y: 0, scale: 1, angle: 0 });
  applyPose();
  selectAngle(product.spin ? 'spin' : 0);
}

function stopCamera() {
  cameraStream?.getTracks().forEach((t) => t.stop());
  cameraStream = null;
  $('camera').srcObject = null;
  $('camera-button').textContent = 'Activar cámara';
}

$('camera-button').addEventListener('click', async () => {
  if (cameraStream) return stopCamera();
  try {
    cameraStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
    $('camera').srcObject = cameraStream;
    await $('camera').play();
    $('camera-button').textContent = 'Apagar cámara';
    // Sobre la cámara la pieza va acompañada de su ficha, como en la escena 3D.
    if (sheet.hidden) showSheet(panels.description.title, panels.description.render(product), 'description');
    status('Arrastra la pieza; con dos dedos cambias su tamaño y la giras.');
    setTimeout(() => status(null), 4500);
  } catch {
    cameraStream = null;
    status('No hay acceso a la cámara aquí. Puedes mover y ampliar la foto sobre el fondo.');
  }
});

// Pantalla angosta: etiquetas de los puntos ocultas y encuadre más alto.
const compact = matchMedia('(max-width: 520px)');
const syncCompact = () => frame();
compact.addEventListener('change', syncCompact);

// ---- modos, selector de piezas y arranque ------------------------------------------

function setMode(next) {
  mode = next;
  modeButtons.forEach((b) => b.setAttribute('aria-selected', String(b.dataset.mode === mode)));
  $('photo-stage').hidden = mode !== 'photo';
  $('model-controls').hidden = mode !== 'model';
  $('photo-controls').hidden = mode !== 'photo';
  viewer.querySelectorAll('.hotspot').forEach((h) => (h.hidden = mode !== 'model' || Number($('explode').value) > 0.02));
  if (mode !== 'photo') stopCamera();
  status(null);
}
modeButtons.forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));

async function loadProduct(code) {
  closeSheet();
  stopCamera();
  status('Cargando pieza…');
  base = `catalog/${encodeURIComponent(code)}/`;
  product = await getJson(`${base}product.json`);
  document.title = `${product.code} · Catálogo AR`;
  $('product-code').textContent = `NPC ${product.code}`;
  $('product-title').textContent = product.title;
  $('product-thumb').src = base + product.photos[0].file;
  $('explode').value = 0;
  renderAngles();
  renderHotspots();
  const hasModel = !!product.model;
  modeButtons.find((b) => b.dataset.mode === 'model').hidden = !hasModel;
  if (hasModel) {
    viewer.alt = `Modelo 3D de ${product.title}`;
    viewer.src = base + product.model.src;
  } else {
    viewer.removeAttribute('src');
    status(null);
  }
  setMode(hasModel ? 'model' : 'photo');
  if (hasModel) status('Cargando pieza…');
}

async function start() {
  const catalog = await getJson('catalog/index.json');
  const list = $('picker-list');
  const choose = (code) => {
    list.querySelectorAll('button').forEach((b) => b.setAttribute('aria-current', String(b.dataset.code === code)));
    try {
      history.replaceState(null, '', `#${code}`);
    } catch {
      /* en un marco aislado no se puede tocar la URL */
    }
    return loadProduct(code);
  };
  for (const item of catalog) {
    const li = document.createElement('li');
    li.innerHTML = `<button data-code="${esc(item.code)}">
        <img src="catalog/${esc(item.code)}/${esc(item.thumb)}" alt="" />
        <span><strong>NPC ${esc(item.code)}</strong><span>${esc(item.title)}</span></span>
      </button>`;
    li.firstChild.addEventListener('click', () => {
      $('picker').close();
      choose(item.code);
    });
    list.append(li);
  }
  $('product-button').addEventListener('click', () => $('picker').showModal());
  document.querySelectorAll('dialog').forEach((dialog) => {
    dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', (e) => e.target === dialog && dialog.close());
  });
  const wanted = decodeURIComponent(location.hash.slice(1));
  await choose(catalog.some((p) => p.code === wanted) ? wanted : catalog[0].code);
}

viewer.classList.toggle('compact', compact.matches);

start().catch((error) => {
  console.error(error);
  status('No se pudo cargar el catálogo.');
});
