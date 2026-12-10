// Escritor mínimo de GLB (glTF 2.0 binario) para cajas, líneas y paneles con textura.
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
    if (type === 'VEC3' && target === 34962) {
      const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < array.length; i++) {
        min[i % 3] = Math.min(min[i % 3], array[i]);
        max[i % 3] = Math.max(max[i % 3], array[i]);
      }
      acc.min = min; acc.max = max;
    }
    return this.json.accessors.push(acc) - 1;
  }

  /** color: [r,g,b] o [r,g,b,a] lineal 0–1; png: Uint8Array opcional (textura base). */
  material({ name, color = [1, 1, 1], png, roughness = 0.8, metallic = 0, luz = false, dobleCara = false }) {
    const pbr = { baseColorFactor: [...color, 1].slice(0, 4), roughnessFactor: roughness, metallicFactor: metallic };
    const mat = { name, pbrMetallicRoughness: pbr, doubleSided: dobleCara };
    if (color[3] < 1) mat.alphaMode = 'BLEND';
    if (png) {
      const j = this.json;
      j.images ??= []; j.textures ??= []; j.samplers ??= [{ magFilter: 9729, minFilter: 9987 }];
      const image = j.images.push({ bufferView: this.view(png), mimeType: 'image/png' }) - 1;
      const texture = { index: j.textures.push({ source: image, sampler: 0 }) - 1 };
      pbr.baseColorTexture = texture;
      if (luz) { // el panel se lee igual con poca luz
        pbr.baseColorFactor = [0.2, 0.2, 0.2, 1];
        mat.emissiveTexture = texture;
        mat.emissiveFactor = [1, 1, 1];
      }
    }
    return this.json.materials.push(mat) - 1;
  }

  mesh({ name, material, positions, normals, uvs, indices, lineas = false }) {
    const attributes = { POSITION: this.accessor(new Float32Array(positions), 'VEC3', 34962) };
    if (normals) attributes.NORMAL = this.accessor(new Float32Array(normals), 'VEC3', 34962);
    if (uvs) attributes.TEXCOORD_0 = this.accessor(new Float32Array(uvs), 'VEC2', 34962);
    const primitive = { attributes, material, indices: this.accessor(new Uint32Array(indices), 'SCALAR', 34963) };
    if (lineas) primitive.mode = 1;
    const mesh = this.json.meshes.push({ name, primitives: [primitive] }) - 1;
    this.json.scenes[0].nodes.push(this.json.nodes.push({ name, mesh }) - 1);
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

/** Acumula cajas {min:[x,y,z], size:[w,h,d]} (metros, Y arriba) en una sola malla y sus aristas. */
export class Cajas {
  constructor() {
    this.positions = []; this.normals = []; this.indices = [];
    this.linePositions = []; this.lineIndices = [];
  }
  add([x, y, z], [w, h, d]) {
    for (const [n, ...esquinas] of CARAS) {
      const base = this.positions.length / 3;
      for (const [a, b, c] of esquinas) {
        this.positions.push(x + a * w, y + b * h, z + c * d);
        this.normals.push(...n);
      }
      this.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    const base = this.linePositions.length / 3;
    for (let i = 0; i < 8; i++) this.linePositions.push(x + (i & 1) * w, y + ((i >> 1) & 1) * h, z + ((i >> 2) & 1) * d);
    for (const [a, b] of ARISTAS) this.lineIndices.push(base + a, base + b);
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
