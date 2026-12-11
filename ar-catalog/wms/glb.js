// Escritor mínimo de GLB (glTF 2.0 binario): cajas, paneles con textura, mallas ya hechas
// y una animación sencilla.
// Sin dependencias: basta para generar la escena en el navegador y pasarla a <model-viewer>.

const FLOAT = 5126, UINT = 5125;

export class Glb {
  constructor() {
    this.chunks = [];
    this.length = 0;
    this.json = {
      asset: { version: '2.0', generator: 'ar-catalog/wms' },
      scene: 0,
      scenes: [{ nodes: [] }],
      nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [],
      buffers: [{ byteLength: 0 }],
    };
  }

  view(bytes, target) {
    const pad = (4 - (this.length % 4)) % 4;
    if (pad) { this.chunks.push(new Uint8Array(pad)); this.length += pad; }
    const view = { buffer: 0, byteOffset: this.length, byteLength: bytes.byteLength };
    if (target) view.target = target;
    this.chunks.push(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    this.length += bytes.byteLength;
    return this.json.bufferViews.push(view) - 1;
  }

  accessor(array, type, target) {
    const size = { SCALAR: 1, VEC2: 2, VEC3: 3 }[type];
    const acc = {
      bufferView: this.view(array, target),
      componentType: array instanceof Uint32Array ? UINT : FLOAT,
      count: array.length / size,
      type,
    };
    if (type === 'VEC3' && target === 34962 && array.length) {
      const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < array.length; i++) {
        min[i % 3] = Math.min(min[i % 3], array[i]);
        max[i % 3] = Math.max(max[i % 3], array[i]);
      }
      acc.min = min; acc.max = max;
    }
    return this.json.accessors.push(acc) - 1;
  }

  /** Guarda una imagen (PNG o JPEG) una sola vez y devuelve su textura. */
  textura(bytes, mime = 'image/png') {
    const j = this.json;
    j.images ??= []; j.textures ??= []; j.samplers ??= [{ magFilter: 9729, minFilter: 9987 }];
    const image = j.images.push({ bufferView: this.view(bytes), mimeType: mime }) - 1;
    return j.textures.push({ source: image, sampler: 0 }) - 1;
  }

  /**
   * color: [r,g,b] o [r,g,b,a] lineal 0–1. `png` (bytes) o `mapa` (textura ya guardada) dan
   * el color base; `normal` y `sombra` son texturas; la sombra usa el segundo juego de UV.
   * `luz` hace que la imagen brille por sí misma (pantallas y letreros).
   */
  material({ name, color = [1, 1, 1], png, mapa, normal, sombra, roughness = 0.8, metallic = 0, luz = 0, dobleCara = false }) {
    const pbr = { baseColorFactor: [...color, 1].slice(0, 4), roughnessFactor: roughness, metallicFactor: metallic };
    const mat = { name, pbrMetallicRoughness: pbr, doubleSided: dobleCara };
    if (color[3] < 1) mat.alphaMode = 'BLEND';
    if (png) mapa = this.textura(png);
    if (mapa !== undefined) {
      pbr.baseColorTexture = { index: mapa };
      if (luz) {
        const resto = 1 - luz * 0.8;
        pbr.baseColorFactor = [resto, resto, resto, 1];
        mat.emissiveTexture = { index: mapa };
        mat.emissiveFactor = [luz, luz, luz];
      }
    }
    if (normal !== undefined) mat.normalTexture = { index: normal };
    if (sombra !== undefined) mat.occlusionTexture = { index: sombra, texCoord: 1, strength: 1 };
    return this.json.materials.push(mat) - 1;
  }

  /** Una primitiva: geometría con su material. */
  primitiva({ material, positions, normals, uvs, uvs2, indices, lineas = false }) {
    const attributes = { POSITION: this.accessor(new Float32Array(positions), 'VEC3', 34962) };
    if (normals) attributes.NORMAL = this.accessor(new Float32Array(normals), 'VEC3', 34962);
    if (uvs) attributes.TEXCOORD_0 = this.accessor(new Float32Array(uvs), 'VEC2', 34962);
    if (uvs2) attributes.TEXCOORD_1 = this.accessor(new Float32Array(uvs2), 'VEC2', 34962);
    const primitive = { attributes, material, indices: this.accessor(new Uint32Array(indices), 'SCALAR', 34963) };
    if (lineas) primitive.mode = 1;
    return primitive;
  }

  /** Malla con una o varias primitivas; devuelve su índice para usarla en uno o más nodos. */
  malla(name, primitivas) {
    return this.json.meshes.push({ name, primitives: primitivas.map((p) => this.primitiva(p)) }) - 1;
  }

  /** Nodo en la raíz de la escena (o hijo de `padre`). Devuelve su índice. */
  nodo({ name, malla, translation, padre }) {
    const node = { name };
    if (malla !== undefined) node.mesh = malla;
    if (translation) node.translation = translation;
    const index = this.json.nodes.push(node) - 1;
    if (padre === undefined) this.json.scenes[0].nodes.push(index);
    else (this.json.nodes[padre].children ??= []).push(index);
    return index;
  }

  /** Atajo: una malla de una sola primitiva en su propio nodo. */
  mesh({ name, ...primitiva }) {
    return this.nodo({ name, malla: this.malla(name, [primitiva]) });
  }

  /** Agrega claves a la única animación de la escena. path: 'translation' | 'scale'. */
  anima(nodo, path, tiempos, valores, interpolation = 'LINEAR') {
    const j = this.json;
    j.animations ??= [{ name: 'Armado', samplers: [], channels: [] }];
    const a = j.animations[0];
    const times = new Float32Array(tiempos);
    const input = this.accessor(times, 'SCALAR');
    j.accessors[input].min = [Math.min(...times)];
    j.accessors[input].max = [Math.max(...times)];
    const sampler = a.samplers.push({ input, output: this.accessor(new Float32Array(valores.flat()), 'VEC3'), interpolation }) - 1;
    a.channels.push({ sampler, target: { node: nodo, path } });
  }

  build() {
    const j = this.json;
    j.buffers[0].byteLength = this.length;
    let text = new TextEncoder().encode(JSON.stringify(j));
    const jsonPad = (4 - (text.length % 4)) % 4;
    const binPad = (4 - (this.length % 4)) % 4;
    const total = 12 + 8 + text.length + jsonPad + 8 + this.length + binPad;
    const out = new Uint8Array(total);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
    dv.setUint32(12, text.length + jsonPad, true); dv.setUint32(16, 0x4e4f534a, true);
    out.set(text, 20);
    out.fill(0x20, 20 + text.length, 20 + text.length + jsonPad);
    let o = 20 + text.length + jsonPad;
    dv.setUint32(o, this.length + binPad, true); dv.setUint32(o + 4, 0x004e4942, true);
    o += 8;
    for (const c of this.chunks) { out.set(c, o); o += c.length; }
    return out;
  }
}

const CARAS = [ // normal y 4 esquinas (en unidades 0/1 de la caja), antihorario visto desde fuera
  [[1, 0, 0], [1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]],
  [[-1, 0, 0], [0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]],
  [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]],
  [[0, -1, 0], [0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]],
  [[0, 0, 1], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]],
  [[0, 0, -1], [1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]],
];
const ARISTAS = [[0, 1], [1, 3], [3, 2], [2, 0], [4, 5], [5, 7], [7, 6], [6, 4], [0, 4], [1, 5], [2, 6], [3, 7]];

// Lado «derecho» y «arriba» de cada cara (índices de [w, h, d]) en el orden de CARAS.
const LADOS = [[2, 1], [2, 1], [0, 2], [0, 2], [0, 1], [0, 1]];

/**
 * UV de una cara de a × b metros dentro de la hoja de cartón. La hoja tiene dos mitades:
 * arriba el lateral con el logotipo al centro y abajo la tapa con la cinta. Se toma una
 * ventana centrada con la proporción de la cara, para que el logotipo no se deforme, y
 * se gira cuando la cara es más alta que ancha.
 */
function ventana(a, b, tapa) {
  const proporcion = Math.max(a, b) / Math.min(a, b);
  const L = Math.min(1, Math.max(0.5, 0.16 * proporcion)), S = L / proporcion;
  const s0 = 0.5 - L / 2, s1 = 0.5 + L / 2;
  const v = (t) => 1 - ((tapa ? 0 : 0.5) + t * 0.5);
  const v0 = v(0.5 - S / 2), v1 = v(0.5 + S / 2);
  return a >= b ? [s0, v0, s1, v0, s1, v1, s0, v1] : [s0, v1, s0, v0, s1, v0, s1, v1];
}

/** Acumula cajas {min:[x,y,z], size:[w,h,d]} (metros, Y arriba) en una sola malla y sus aristas. */
export class Cajas {
  constructor() {
    this.positions = []; this.normals = []; this.uvs = []; this.uvs2 = []; this.indices = [];
    this.linePositions = []; this.lineIndices = [];
  }
  add([x, y, z], size) {
    const [w, h, d] = size;
    CARAS.forEach(([n, ...esquinas], cara) => {
      const base = this.positions.length / 3;
      for (const [a, b, c] of esquinas) {
        this.positions.push(x + a * w, y + b * h, z + c * d);
        this.normals.push(...n);
      }
      const [derecha, arriba] = LADOS[cara];
      this.uvs.push(...ventana(size[derecha], size[arriba], cara === 2 || cara === 3));
      this.uvs2.push(0, 1, 1, 1, 1, 0, 0, 0);
      this.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    });
    const base = this.linePositions.length / 3;
    for (let i = 0; i < 8; i++) this.linePositions.push(x + (i & 1) * w, y + ((i >> 1) & 1) * h, z + ((i >> 2) & 1) * d);
    for (const [a, b] of ARISTAS) this.lineIndices.push(base + a, base + b);
    return this;
  }
  get vacio() { return this.indices.length === 0; }
  /** Solo la geometría sólida, lista para Glb.primitiva(). */
  get solido() {
    return { positions: this.positions, normals: this.normals, uvs: this.uvs, uvs2: this.uvs2, indices: this.indices };
  }
}

/** Acumula rectángulos sueltos de un mismo material (etiquetas, marcas de piso). */
export class Placas {
  constructor() { this.positions = []; this.normals = []; this.indices = []; }
  add(o, u, v) {
    const base = this.positions.length / 3;
    const p = panel(o, u, v);
    this.positions.push(...p.positions);
    this.normals.push(...p.normals);
    this.indices.push(...p.indices.map((i) => i + base));
    return this;
  }
  get vacio() { return this.indices.length === 0; }
}

/** Panel rectangular con textura. `o` es la esquina inferior izquierda; `u` y `v` los lados. */
export function panel(o, u, v) {
  const p = [o, [o[0] + u[0], o[1] + u[1], o[2] + u[2]],
    [o[0] + u[0] + v[0], o[1] + u[1] + v[1], o[2] + u[2] + v[2]], [o[0] + v[0], o[1] + v[1], o[2] + v[2]]];
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const len = Math.hypot(...n);
  return {
    positions: p.flat(),
    normals: p.flatMap(() => n.map((k) => k / len)),
    uvs: [0, 1, 1, 1, 1, 0, 0, 0],
    indices: [0, 1, 2, 0, 2, 3],
  };
}
