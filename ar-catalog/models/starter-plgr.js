// Marcha (motor de arranque) con reducción planetaria y solenoide superior,
// del tipo Nippondenso PLGR. Modelo paramétrico: no es un escaneo de la pieza,
// se construyó tomando proporciones de las fotos del catálogo.
//
// Ejes (metros): X = eje del motor, con el piñón hacia +X; Y = arriba.
// Cada grupo lleva `explode`, el desplazamiento que recibe en la vista
// explosionada.

const TAU = Math.PI * 2;
const r3 = (v) => Math.round(v * 1000) / 1000;

export const id = 'starter-plgr';

export function build(THREE, product) {
  const teeth = Number(product?.specs?.find((s) => /DIENTES/i.test(s.label))?.value) || 10;

  const mat = (name, color, metalness, roughness) =>
    Object.assign(new THREE.MeshStandardMaterial({ color, metalness, roughness }), { name });
  const M = {
    cast: mat('Aluminio fundido', 0xa3a6a5, 0.6, 0.6),
    machined: mat('Aluminio maquinado', 0xdadcdd, 0.9, 0.28),
    black: mat('Acero pintado negro', 0x161618, 0.35, 0.48),
    plastic: mat('Baquelita', 0x121214, 0.0, 0.55),
    copper: mat('Cobre', 0xc47a45, 1.0, 0.32),
    zinc: mat('Acero galvanizado', 0xcfd3d6, 1.0, 0.3),
    gear: mat('Acero templado', 0x2b2b2e, 0.85, 0.42),
  };
  // Los sólidos de revolución quedan abiertos por dentro (la nariz se ve por su boca).
  M.cast.side = THREE.DoubleSide;

  // ---- ayudas de geometría -------------------------------------------------
  /** Cilindro con su eje sobre X, entre x0 y x1. */
  const tube = (r, x0, x1, material, { y = 0, z = 0, sides = 48 } = {}) => {
    const g = new THREE.CylinderGeometry(r, r, Math.abs(x1 - x0), sides);
    g.rotateZ(-Math.PI / 2);
    const m = new THREE.Mesh(g, material);
    m.position.set((x0 + x1) / 2, y, z);
    return m;
  };
  /** Sólido de revolución sobre X a partir de pares [radio, x]. */
  const lathe = (profile, material, { y = 0, z = 0 } = {}) => {
    const g = new THREE.LatheGeometry(profile.map(([r, x]) => new THREE.Vector2(r, x)), 64);
    g.rotateZ(-Math.PI / 2);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, material);
    m.position.set(0, y, z);
    return m;
  };
  /** Perfil plano (en Z-Y) extruido sobre X desde x0. */
  const extrude = (shape, x0, depth, material, bevel = 0.0008) => {
    const g = new THREE.ExtrudeGeometry(shape, {
      depth: depth - bevel * 2,
      bevelEnabled: bevel > 0,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelSegments: 2,
      curveSegments: 24,
    });
    g.translate(0, 0, bevel);
    g.rotateY(Math.PI / 2);
    const m = new THREE.Mesh(g, material);
    m.position.x = x0;
    return m;
  };
  const box = (sx, sy, sz, x, y, z, material) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), material);
    m.position.set(x, y, z);
    return m;
  };
  const group = (name, explode, ...children) => {
    const g = new THREE.Group();
    g.name = name;
    g.userData.explode = explode;
    g.add(...children);
    return g;
  };
  /** Envolvente convexa de varios círculos: la silueta de la brida. */
  const hullOfCircles = (circles) => {
    const pts = [];
    for (const [cx, cy, r] of circles)
      for (let i = 0; i < 40; i++)
        pts.push([cx + r * Math.cos((i / 40) * TAU), cy + r * Math.sin((i / 40) * TAU)]);
    pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const half = (list) => {
      const h = [];
      for (const p of list) {
        while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop();
        h.push(p);
      }
      h.pop();
      return h;
    };
    const hull = [...half(pts), ...half([...pts].reverse())];
    return new THREE.Shape(hull.map(([x, y]) => new THREE.Vector2(x, y)));
  };
  const circleHole = (cx, cy, r) => new THREE.Path().absarc(cx, cy, r, 0, TAU, true);

  // ---- piñón ----------------------------------------------------------------
  const pinionShape = new THREE.Shape();
  const rRoot = 0.0162;
  const rTip = 0.0222;
  for (let i = 0; i < teeth; i++) {
    const a = (i / teeth) * TAU;
    const step = TAU / teeth;
    const corners = [
      [rRoot, 0.0],
      [rRoot, 0.2],
      [rTip, 0.34],
      [rTip, 0.62],
      [rRoot, 0.78],
    ];
    for (const [r, f] of corners) {
      const t = a + f * step;
      pinionShape[i === 0 && f === 0 ? 'moveTo' : 'lineTo'](r * Math.cos(t), r * Math.sin(t));
    }
  }
  pinionShape.closePath();
  const pinion = group(
    'Piñón',
    [0.1, 0, 0],
    extrude(pinionShape, 0.128, 0.032, M.gear, 0.0012),
    tube(0.0105, 0.1, 0.166, M.gear, { sides: 24 }),
    tube(0.014, 0.16, 0.1645, M.zinc, { sides: 24 }),
  );

  // ---- nariz y brida de montaje ----------------------------------------------
  const ears = [160, 20, 270].map((deg) => {
    const a = (deg / 360) * TAU;
    return [0.079 * Math.cos(a), 0.079 * Math.sin(a)];
  });
  const flangeShape = hullOfCircles([[0, 0, 0.061], ...ears.map(([u, v]) => [u, v, 0.018])]);
  for (const [u, v] of ears) flangeShape.holes.push(circleHole(u, v, 0.0068));
  const nose = group(
    'Nariz y brida',
    [0.05, 0, 0],
    extrude(flangeShape, 0.075, 0.014, M.machined, 0.0015),
    lathe(
      [
        [0.0, 0.1],
        [0.0265, 0.1],
        [0.0265, 0.136],
        [0.033, 0.136],
        [0.0345, 0.133],
        [0.037, 0.12],
        [0.05, 0.1],
        [0.053, 0.089],
      ],
      M.cast,
    ),
  );

  // ---- caja de reducción + alojamiento del solenoide (una sola fundición) ------
  const SOL_Y = 0.088;
  const housing = group(
    'Caja de reducción',
    [0, 0, 0],
    tube(0.052, 0.008, 0.0755, M.cast),
    tube(0.035, -0.022, 0.0755, M.cast, { y: SOL_Y }),
    box(0.064, SOL_Y, 0.056, 0.0425, SOL_Y / 2, 0, M.cast),
    // costillas de la fundición
    box(0.006, 0.07, 0.074, 0.03, 0.05, 0, M.cast),
    box(0.006, 0.07, 0.074, 0.055, 0.05, 0, M.cast),
  );

  // ---- carcasa de campo --------------------------------------------------------
  const frame = group(
    'Carcasa de campo',
    [-0.07, 0, 0],
    tube(0.0462, -0.055, 0.008, M.black),
    tube(0.0458, -0.14, -0.055, M.cast),
    // tornillo de la zapata polar
    (() => {
      const g = new THREE.CylinderGeometry(0.006, 0.006, 0.003, 20);
      g.rotateX(Math.PI / 2);
      const m = new THREE.Mesh(g, M.zinc);
      m.position.set(-0.022, 0.004, 0.0468);
      return m;
    })(),
    // pasacables de hule por donde entra el puente de cobre
    box(0.02, 0.012, 0.024, -0.046, 0.047, -0.016, M.plastic),
  );

  // ---- tapa trasera -----------------------------------------------------------
  const boltAt = [-35, 145].map((deg) => {
    const a = (deg / 360) * TAU;
    return [0.0515 * Math.sin(a), 0.0515 * Math.cos(a)]; // [y, z]
  });
  const endCap = group(
    'Tapa trasera',
    [-0.125, 0, 0],
    lathe(
      [
        [0.0, -0.171],
        [0.02, -0.171],
        [0.022, -0.167],
        [0.04, -0.165],
        [0.0462, -0.158],
        [0.0462, -0.14],
      ],
      M.cast,
    ),
    ...boltAt.map(([y, z]) => tube(0.009, -0.162, -0.14, M.cast, { y, z, sides: 20 })),
  );

  // ---- tornillos pasantes -------------------------------------------------------
  const bolts = group(
    'Tornillos pasantes',
    [-0.2, 0, 0],
    ...boltAt.flatMap(([y, z]) => [
      tube(0.0028, -0.166, 0.012, M.zinc, { y, z, sides: 12 }),
      tube(0.0065, -0.169, -0.162, M.zinc, { y, z, sides: 6 }),
    ]),
  );

  // ---- tapa del solenoide con sus bornes -------------------------------------------
  const studZ = [-0.016, 0.016];
  const solenoidCap = group(
    'Solenoide',
    [-0.06, 0.07, 0],
    tube(0.0335, -0.056, -0.022, M.plastic, { y: SOL_Y }),
    tube(0.03, -0.062, -0.056, M.plastic, { y: SOL_Y }),
    ...studZ.flatMap((z) => [
      tube(0.005, -0.09, -0.062, M.copper, { y: SOL_Y, z, sides: 16 }),
      tube(0.0092, -0.077, -0.069, M.copper, { y: SOL_Y, z, sides: 6 }),
      tube(0.011, -0.0655, -0.062, M.copper, { y: SOL_Y, z, sides: 20 }),
    ]),
    // borne de señal (S)
    tube(0.0025, -0.076, -0.062, M.zinc, { y: SOL_Y + 0.023, z: 0.008, sides: 10 }),
    tube(0.0048, -0.07, -0.066, M.zinc, { y: SOL_Y + 0.023, z: 0.008, sides: 6 }),
    // puente de cobre del solenoide al motor
    box(0.002, 0.04, 0.016, -0.068, SOL_Y - 0.02, studZ[0], M.copper),
    box(0.024, 0.002, 0.016, -0.057, SOL_Y - 0.039, studZ[0], M.copper),
  );

  const root = new THREE.Group();
  root.name = 'Marcha';
  root.add(pinion, nose, housing, frame, endCap, bolts, solenoidCap);

  // Apoya la pieza sobre el piso: en AR se ancla por la base de su caja.
  const bounds = new THREE.Box3().setFromObject(root);
  root.position.y = -bounds.min.y;
  const lift = root.position.y;

  const spec = (pattern) => product?.specs?.find((s) => pattern.test(s.label));
  const hotspots = [
    {
      id: 'pinon',
      label: 'Piñón',
      text: 'Engrana con la cremallera del volante para dar el primer giro al motor.',
      spec: spec(/DIENTES/i),
      position: [0.146, r3(lift + 0.021), 0.006],
      normal: [0.3, 0.9, 0.3],
      photo: 3,
    },
    {
      id: 'brida',
      label: 'Brida de montaje',
      text: 'Cara maquinada con tres barrenos: es donde la marcha se atornilla al motor.',
      position: [0.09, r3(lift + ears[1][1] - 0.02), r3(-ears[1][0] + 0.01)],
      normal: [1, 0, 0],
      photo: 3,
    },
    {
      id: 'reduccion',
      label: 'Reducción planetaria',
      text: 'Juego de engranes que multiplica el par del motor eléctrico antes del piñón.',
      spec: spec(/SERIE/i),
      position: [0.042, r3(lift + 0.02), 0.05],
      normal: [0, 0.3, 1],
      photo: 0,
    },
    {
      id: 'campo',
      label: 'Carcasa de campo',
      text: 'Aloja el inducido y los campos del motor eléctrico.',
      spec: spec(/GIRO/i),
      position: [-0.085, r3(lift + 0.03), 0.036],
      normal: [0, 0.6, 0.8],
      photo: 4,
    },
    {
      id: 'solenoide',
      label: 'Solenoide',
      text: 'Empuja el piñón hacia el volante y cierra el circuito de potencia.',
      spec: spec(/SISTEMA OEM/i),
      position: [0.02, r3(lift + SOL_Y + 0.025), 0.025],
      normal: [0, 0.6, 0.8],
      photo: 2,
    },
    {
      id: 'bornes',
      label: 'Bornes de cobre',
      text: 'Entrada del cable de batería y puente de cobre hacia el motor.',
      spec: spec(/VOLTS/i),
      position: [-0.09, r3(lift + SOL_Y), 0.016],
      normal: [-0.6, 0.3, 0.7],
      photo: 5,
    },
  ];

  const size = new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3());
  return {
    root,
    parts: [pinion, nose, housing, frame, endCap, bolts, solenoidCap],
    hotspots,
    dimensionsMm: [size.x, size.y, size.z].map((v) => Math.round(v * 1000)),
  };
}
