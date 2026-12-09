// Fichas de información que acompañan a la pieza dentro de la escena 3D:
// descripción, características técnicas y aplicaciones, con los datos del
// catálogo. Van dentro del modelo (y no solo como HTML) para que también se
// vean en los visores de AR nativos de Android e iOS, que no muestran la página.

const W = 768;
const H = 1024;
const CARD_W = 0.2; // metros
const CARD_H = (CARD_W * H) / W;
const INK = '#f4f6f8';
const MUTED = '#9fb0c3';
const ACCENT = '#ff8a1f';
const FONT = '"Helvetica Neue", Helvetica, Arial, "Liberation Sans", sans-serif';

const sentence = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : '');

function wrap(ctx, text, maxWidth) {
  const lines = [];
  let line = '';
  for (const word of String(text).split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > maxWidth) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

function card(title, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#0e1826';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = ACCENT;
  ctx.fillRect(0, 0, W, 14);
  ctx.textBaseline = 'top';
  ctx.fillStyle = ACCENT;
  ctx.font = `700 34px ${FONT}`;
  ctx.fillText(title.toUpperCase(), 48, 56);
  ctx.fillStyle = '#24364d';
  ctx.fillRect(48, 112, W - 96, 3);
  const text = (str, x, y, { size = 34, weight = 400, color = INK, width = W - 96, lh = 1.28 } = {}) => {
    ctx.font = `${weight} ${size}px ${FONT}`;
    ctx.fillStyle = color;
    for (const line of wrap(ctx, str, width)) {
      ctx.fillText(line, x, y);
      y += size * lh;
    }
    return y;
  };
  draw(ctx, text, 148);
  return canvas;
}

export function drawCards(product) {
  const description = card('Descripción', (ctx, text, y) => {
    y = text(`NPC ${product.code}`, 48, y, { size: 60, weight: 700 });
    y = text(product.brand ?? '', 48, y + 4, { size: 30, weight: 700, color: ACCENT });
    y = text(product.title, 48, y + 28, { size: 38, lh: 1.3 });
    y += 32;
    for (const [label, value] of [
      ['Sistema', product.system],
      ['Grupo', product.group],
      ['Subgrupo', product.subgroup],
    ]) {
      if (!value) continue;
      y = text(label.toUpperCase(), 48, y, { size: 24, weight: 700, color: MUTED });
      y = text(sentence(value), 48, y + 2, { size: 32 }) + 16;
    }
  });

  const specs = card('Características técnicas', (ctx, text, y) => {
    const rows = product.specs ?? [];
    const size = rows.length > 9 ? 28 : 34;
    for (const { label, value } of rows.slice(0, 13)) {
      const top = y;
      const yl = text(label, 48, top + 4, { size: size - 8, weight: 700, color: MUTED, width: 280 });
      const yv = text(value, 348, top, { size, weight: 700, width: W - 396 });
      y = Math.max(yl, yv) + 12;
      ctx.fillStyle = '#1b2a3d';
      ctx.fillRect(48, y - 8, W - 96, 2);
      y += 6;
    }
    if (!rows.length) text('El catálogo no publica características para esta pieza.', 48, y, { color: MUTED });
  });

  const applications = card('Aplicaciones', (ctx, text, y) => {
    const rows = product.applications ?? [];
    if (!rows.length) {
      y = text('El catálogo no publica tabla de vehículos para esta pieza.', 48, y, { size: 32, color: MUTED });
      y = text('Aplicación según la descripción:', 48, y + 36, { size: 26, weight: 700, color: MUTED });
      text(product.title, 48, y + 8, { size: 38, weight: 700, lh: 1.3 });
      return;
    }
    const shown = rows.slice(0, 7);
    for (const a of shown) {
      y = text(`${a.make} ${a.model}`.toUpperCase(), 48, y, { size: 36, weight: 700 });
      y = text([`${a.from}–${a.to}`, a.engine, a.info].filter(Boolean).join(' · '), 48, y, { size: 28, color: MUTED });
      y += 20;
    }
    if (rows.length > shown.length)
      text(`+ ${rows.length - shown.length} aplicaciones más en la ficha`, 48, y + 8, { size: 28, weight: 700, color: ACCENT });
  });

  return [
    { name: 'Ficha descripción', canvas: description },
    { name: 'Ficha características', canvas: specs },
    { name: 'Ficha aplicaciones', canvas: applications },
  ];
}

/**
 * Tríptico de fichas detrás de la pieza, por encima de ella para que no la
 * tapen. `bounds` es la caja de la pieza ya apoyada en el piso.
 */
export function buildCards(THREE, product, bounds) {
  const group = new THREE.Group();
  group.name = 'Fichas';
  const back = new THREE.MeshStandardMaterial({ color: 0x0e1826, roughness: 0.9, metalness: 0 });
  back.name = 'Ficha reverso';
  const gap = 0.012;
  const y = bounds.max.y + 0.03 + CARD_H / 2;
  const z = bounds.min.z - 0.07;
  const cx = (bounds.min.x + bounds.max.x) / 2;
  drawCards(product).forEach(({ name, canvas }, i) => {
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    // Emisiva: se lee igual en un cuarto oscuro que a pleno sol.
    const face = new THREE.MeshStandardMaterial({
      map,
      emissive: 0xffffff,
      emissiveMap: map,
      emissiveIntensity: 0.85,
      roughness: 1,
      metalness: 0,
    });
    face.name = name;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(CARD_W, CARD_H, 0.004), [back, back, back, back, face, back]);
    mesh.name = name;
    const side = i - 1; // -1, 0, 1
    const angle = side * -0.42;
    // Las laterales giran hacia quien mira, alrededor de su borde interior.
    const hinge = side * (CARD_W / 2 + gap);
    mesh.position.set(cx + hinge + side * (CARD_W / 2) * Math.cos(angle), y, z + (CARD_W / 2) * Math.abs(Math.sin(angle)));
    mesh.rotation.y = angle;
    group.add(mesh);
  });
  return group;
}
