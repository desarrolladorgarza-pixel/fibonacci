#!/usr/bin/env python3
"""Hornea en Blender (Cycles) los materiales reales de la vista de pedidos del WMS.

    python tools/blender_wms.py --logos carpeta_con_logos   # módulo bpy
    blender -b -P tools/blender_wms.py -- --logos carpeta   # dentro de Blender

Escribe en wms/assets/:

- tarima.bin/.json/.jpg/-n.jpg  Tarima de madera de 1200 × 1000 × 144 mm: tablas biseladas,
                                veta procedural, sombras de contacto y relieve horneados.
- pantalla.bin/.json/.jpg       Mueble con ruedas para la pantalla del tablero (la imagen
                                de la pantalla se dibuja en el navegador).
- caja-<marca>.jpg              Cartón de cada marca: arriba la cara lateral con el
                                logotipo impreso, abajo la tapa con su cinta.
- caja-ao.jpg                   Sombra de las aristas de una caja entre sus vecinas.

La página arma la escena con estas piezas (wms/scenes.js); las cajas cambian con cada
acomodo, así que su geometría no se hornea: solo sus texturas.

`--logos` es una carpeta con totalparts.png, injetech.png y dynamik.png (fondo
transparente). Sin ella las cajas salen sin logotipo.
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

import bpy
import bmesh  # noqa: I001  (bmesh solo existe después de importar bpy)
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "wms" / "assets"

# Cartón de cada marca: (color claro, color oscuro, archivo del logotipo, cinta).
BOXES = {
    "totalparts": ((0.66, 0.49, 0.30), (0.50, 0.35, 0.20), "totalparts.png", (0.70, 0.55, 0.33, 0.80)),
    "injetech": ((0.93, 0.92, 0.89), (0.83, 0.82, 0.79), "injetech.png", (1.0, 1.0, 1.0, 0.30)),
    "dynamik": ((0.14, 0.14, 0.15), (0.085, 0.085, 0.095), "dynamik.png", (0.45, 0.45, 0.47, 0.35)),
    "generica": ((0.68, 0.51, 0.32), (0.52, 0.37, 0.22), None, (0.70, 0.55, 0.33, 0.80)),
}


def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--logos", type=Path, help="carpeta con los logotipos en PNG")
    parser.add_argument("--samples", type=int, default=64, help="muestras de Cycles al hornear")
    parser.add_argument("--only", choices=["tarima", "pantalla", "cajas"], help="hornea solo una parte")
    return parser.parse_args(argv)


# ----------------------------------------------------------------- utilerías

def reset() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    world = bpy.data.worlds.new("Mundo")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (1, 1, 1, 1)
    scene.world = world


def select(objects: list) -> None:
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]


def block(name: str, size: tuple, center: tuple, turn: float = 0.0, material=None) -> bpy.types.Object:
    """Caja de `size` metros centrada en `center`; `turn` la gira sobre Z (grados)."""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = center
    obj.rotation_euler = (0, 0, math.radians(turn))
    bpy.context.scene.collection.objects.link(obj)
    if material:
        mesh.materials.append(material)
    return obj


def wheel(name: str, radius: float, width: float, center: tuple, material) -> bpy.types.Object:
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=24, radius1=radius, radius2=radius, depth=width)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = center
    obj.rotation_euler = (0, math.radians(90), 0)  # eje de giro a lo largo de X
    bpy.context.scene.collection.objects.link(obj)
    mesh.materials.append(material)
    return obj


def round_edges(objects: list, width: float) -> None:
    """Ninguna arista real es un filo perfecto: el bisel es lo que atrapa la luz."""
    for obj in objects:
        for polygon in obj.data.polygons:
            polygon.use_smooth = True
        bevel = obj.modifiers.new("Bisel", "BEVEL")
        bevel.width = width
        bevel.segments = 2
        bevel.limit_method = "ANGLE"
        bevel.angle_limit = math.radians(40)
        weighted = obj.modifiers.new("Normales", "WEIGHTED_NORMAL")
        weighted.keep_sharp = True
    depsgraph = bpy.context.evaluated_depsgraph_get()
    for obj in objects:
        baked = bpy.data.meshes.new_from_object(
            obj.evaluated_get(depsgraph), preserve_all_data_layers=True, depsgraph=depsgraph
        )
        obj.modifiers.clear()
        obj.data = baked


def unwrap(objects: list) -> None:
    select(objects)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.003)
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(margin=0.004)
    bpy.ops.object.mode_set(mode="OBJECT")


def bake(objects: list, kind: str, size: int, samples: int, data: bool, fill: tuple) -> np.ndarray:
    """Hornea `kind` de los objetos sobre una imagen cuadrada y la devuelve (fila 0 = abajo)."""
    # Siempre lineal y en coma flotante: así el horneado no pasa por una curva de color.
    image = bpy.data.images.new(f"_{kind}", size, size, alpha=False, float_buffer=True, is_data=True)
    image.generated_color = fill
    materials = {slot.material for obj in objects for slot in obj.material_slots if slot.material}
    for material in materials:
        nodes = material.node_tree.nodes
        target = nodes.get("_bake") or nodes.new("ShaderNodeTexImage")
        target.name = "_bake"
        target.image = image
        nodes.active = target
    bpy.context.scene.cycles.samples = samples
    select(objects)
    if kind == "DIFFUSE":
        bpy.ops.object.bake(type=kind, pass_filter={"COLOR"}, use_clear=False, margin=8)
    else:
        bpy.ops.object.bake(type=kind, use_clear=False, margin=8, normal_space="TANGENT")
    pixels = np.empty(size * size * 4, dtype=np.float32)
    image.pixels.foreach_get(pixels)
    bpy.data.images.remove(image)
    return pixels.reshape(size, size, 4)[..., :3]


def srgb(linear: np.ndarray) -> np.ndarray:
    linear = np.clip(linear, 0, 1)
    return np.where(linear <= 0.0031308, linear * 12.92, 1.055 * linear ** (1 / 2.4) - 0.055)


def save_jpeg(pixels: np.ndarray, path: Path, quality: int = 88) -> None:
    """Guarda un arreglo alto × ancho × 3 ya en el espacio de color final."""
    height, width = pixels.shape[:2]
    rgba = np.ones((height, width, 4), dtype=np.float32)
    rgba[..., :3] = pixels
    image = bpy.data.images.new(path.stem, width, height, alpha=False, is_data=True)
    image.pixels.foreach_set(rgba.ravel())
    scene = bpy.context.scene
    scene.render.image_settings.file_format = "JPEG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.quality = quality
    scene.view_settings.view_transform = "Standard"
    image.save_render(str(path), scene=scene)
    bpy.data.images.remove(image)
    print(f"  {path.relative_to(ROOT)}  {path.stat().st_size // 1024} KB", flush=True)


def export_mesh(objects: list, name: str) -> None:
    """Escribe la malla (Y arriba, metros) como arreglos planos: posición, normal, UV, índices."""
    rows, materials = [], []
    for obj in objects:
        mesh = obj.data
        mesh.calc_loop_triangles()
        world = np.array(obj.matrix_world)
        normal_matrix = np.linalg.inv(world[:3, :3]).T
        count = len(mesh.loops)
        co = np.empty(len(mesh.vertices) * 3, dtype=np.float32)
        mesh.vertices.foreach_get("co", co)
        loop_vertex = np.empty(count, dtype=np.int32)
        mesh.loops.foreach_get("vertex_index", loop_vertex)
        normals = np.empty(count * 3, dtype=np.float32)
        mesh.corner_normals.foreach_get("vector", normals)
        uv = np.empty(count * 2, dtype=np.float32)
        mesh.uv_layers.active.data.foreach_get("uv", uv)
        corners = np.empty(len(mesh.loop_triangles) * 3, dtype=np.int32)
        mesh.loop_triangles.foreach_get("loops", corners)
        position = co.reshape(-1, 3)[loop_vertex] @ world[:3, :3].T + world[:3, 3]
        normal = normals.reshape(-1, 3) @ normal_matrix.T
        normal /= np.linalg.norm(normal, axis=1, keepdims=True)
        table = np.hstack([position, normal, uv.reshape(-1, 2)])[corners]
        rows.append(table)
    table = np.vstack(rows)
    unique, index = np.unique(np.round(table, 5), axis=0, return_inverse=True)
    # Blender: Z arriba, frente hacia -Y.  glTF: Y arriba, frente hacia +Z.
    position = np.stack([unique[:, 0], unique[:, 2], -unique[:, 1]], axis=1).astype(np.float32)
    normal = np.stack([unique[:, 3], unique[:, 5], -unique[:, 4]], axis=1).astype(np.float32)
    uv = np.stack([unique[:, 6], 1 - unique[:, 7]], axis=1).astype(np.float32)
    indices = index.astype(np.uint32).ravel()
    with open(OUT / f"{name}.bin", "wb") as file:
        for array in (position, normal, uv, indices):
            file.write(array.tobytes())
    meta = {
        "vertices": int(len(unique)), "indices": int(len(indices)),
        "min": position.min(axis=0).round(4).tolist(), "max": position.max(axis=0).round(4).tolist(),
    }
    (OUT / f"{name}.json").write_text(json.dumps(meta) + "\n", encoding="utf-8")
    print(f"  wms/assets/{name}.bin  {meta['vertices']} vértices, {meta['indices'] // 3} triángulos", flush=True)


# ----------------------------------------------------------------- tarima

def wood_material() -> bpy.types.Material:
    """Pino sin cepillar: veta estirada a lo largo de la tabla y un tono distinto por tabla."""
    material = bpy.data.materials.new("Madera")
    material.use_nodes = True
    nodes, links = material.node_tree.nodes, material.node_tree.links
    bsdf = nodes["Principled BSDF"]
    coords = nodes.new("ShaderNodeTexCoord")
    info = nodes.new("ShaderNodeObjectInfo")
    mapping = nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (1.2, 22.0, 22.0)  # X local = largo de la tabla
    offset = nodes.new("ShaderNodeVectorMath")
    offset.operation = "SCALE"
    offset.inputs["Scale"].default_value = 40.0
    links.new(info.outputs["Random"], offset.inputs[0])
    links.new(offset.outputs["Vector"], mapping.inputs["Location"])
    links.new(coords.outputs["Object"], mapping.inputs["Vector"])
    grain = nodes.new("ShaderNodeTexNoise")
    grain.inputs["Scale"].default_value = 4.0
    grain.inputs["Detail"].default_value = 9.0
    grain.inputs["Roughness"].default_value = 0.62
    grain.inputs["Distortion"].default_value = 1.6
    links.new(mapping.outputs["Vector"], grain.inputs["Vector"])
    ramp = nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.30
    ramp.color_ramp.elements[0].color = (0.24, 0.13, 0.055, 1)
    ramp.color_ramp.elements[1].position = 0.72
    ramp.color_ramp.elements[1].color = (0.62, 0.42, 0.21, 1)
    links.new(grain.outputs["Fac"], ramp.inputs["Fac"])
    tone = nodes.new("ShaderNodeMapRange")  # cada tabla un poco más clara u oscura
    tone.inputs["To Min"].default_value = 0.72
    tone.inputs["To Max"].default_value = 1.12
    links.new(info.outputs["Random"], tone.inputs["Value"])
    tint = nodes.new("ShaderNodeVectorMath")
    tint.operation = "SCALE"
    links.new(ramp.outputs["Color"], tint.inputs[0])
    links.new(tone.outputs["Result"], tint.inputs["Scale"])
    links.new(tint.outputs["Vector"], bsdf.inputs["Base Color"])
    bump = nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.35
    bump.inputs["Distance"].default_value = 0.002
    links.new(grain.outputs["Fac"], bump.inputs["Height"])
    links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    bsdf.inputs["Roughness"].default_value = 0.85
    return material


def build_pallet(samples: int) -> None:
    print("tarima", flush=True)
    reset()
    wood = wood_material()
    rng = np.random.default_rng(7)
    L, W = 1.2, 1.0
    boards = []

    def plank(name, size, center, turn=0.0):
        # Ninguna tabla queda perfectamente alineada: unas décimas de grado y de milímetro.
        jitter = rng.uniform(-1, 1, 3) * (0.0015, 0.0015, 0.0)
        obj = block(name, size, tuple(np.array(center) + jitter), turn + rng.uniform(-0.35, 0.35), wood)
        boards.append(obj)

    for i in range(3):  # patines de abajo, a lo largo
        plank(f"Patín {i}", (L, 0.1, 0.022), (0, -W / 2 + 0.05 + i * (W - 0.1) / 2, 0.011))
    for ix in range(3):  # tacos y travesaños
        x = -L / 2 + 0.0725 + ix * (L - 0.145) / 2
        for iy in range(3):
            plank(f"Taco {ix}{iy}", (0.145, 0.1, 0.078), (x, -W / 2 + 0.05 + iy * (W - 0.1) / 2, 0.061))
        plank(f"Travesaño {ix}", (W, 0.145, 0.022), (x, 0, 0.111), 90)
    for i in range(7):  # tablas de arriba
        plank(f"Tabla {i}", (L, 0.1, 0.022), (0, -W / 2 + 0.05 + i * (W - 0.1) / 6, 0.133))

    round_edges(boards, 0.003)
    unwrap(boards)
    color = bake(boards, "DIFFUSE", 2048, 4, False, (0.4, 0.28, 0.15, 1))
    shade = bake(boards, "AO", 2048, samples, True, (1, 1, 1, 1))
    normal = bake(boards, "NORMAL", 2048, 4, True, (0.5, 0.5, 1, 1))
    save_jpeg(srgb(color) * (0.35 + 0.65 * shade), OUT / "tarima.jpg")
    save_jpeg(normal, OUT / "tarima-n.jpg", 92)
    export_mesh(boards, "tarima")


# ----------------------------------------------------------------- mueble de la pantalla

def paint(name: str, color: tuple) -> bpy.types.Material:
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    material.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (*color, 1)
    return material


def build_display(samples: int) -> None:
    """Pantalla de 1.60 × 0.90 m (≈72") sobre un carro con ruedas, como las de piso de almacén."""
    print("pantalla", flush=True)
    reset()
    black = paint("Carcasa", (0.012, 0.012, 0.014))
    steel = paint("Estructura", (0.05, 0.052, 0.056))
    rubber = paint("Hule", (0.02, 0.02, 0.02))
    parts = [
        block("Carcasa", (1.66, 0.06, 0.96), (0, 0, 1.45), material=black),
        block("Placa", (0.9, 0.02, 0.5), (0, 0.04, 1.45), material=steel),
        block("Repisa", (0.62, 0.3, 0.02), (0, -0.02, 0.78), material=steel),
        block("Larguero", (0.76, 0.06, 0.05), (0, 0.075, 0.115), material=steel),
    ]
    for x in (-0.35, 0.35):
        parts.append(block(f"Columna {x}", (0.07, 0.045, 1.52), (x, 0.075, 0.9), material=steel))
        parts.append(block(f"Pata {x}", (0.07, 0.78, 0.05), (x, 0, 0.115), material=steel))
        for y in (-0.34, 0.34):
            parts.append(wheel(f"Rueda {x}{y}", 0.045, 0.032, (x, y, 0.045), rubber))
    round_edges(parts, 0.004)
    unwrap(parts)
    color = bake(parts, "DIFFUSE", 1024, 4, False, (0.02, 0.02, 0.02, 1))
    shade = bake(parts, "AO", 1024, samples, True, (1, 1, 1, 1))
    save_jpeg(srgb(color) * (0.4 + 0.6 * shade), OUT / "pantalla.jpg")
    export_mesh(parts, "pantalla")


# ----------------------------------------------------------------- cajas

def cardboard(light: tuple, dark: tuple, samples: int) -> np.ndarray:
    """Hoja de cartón de 1024 px: fibra del papel y las líneas tenues del corrugado."""
    reset()
    material = bpy.data.materials.new("Cartón")
    material.use_nodes = True
    nodes, links = material.node_tree.nodes, material.node_tree.links
    coords = nodes.new("ShaderNodeTexCoord")
    stretch = nodes.new("ShaderNodeMapping")
    stretch.inputs["Scale"].default_value = (3.0, 60.0, 1.0)
    links.new(coords.outputs["UV"], stretch.inputs["Vector"])
    fibre = nodes.new("ShaderNodeTexNoise")
    fibre.inputs["Scale"].default_value = 9.0
    fibre.inputs["Detail"].default_value = 10.0
    fibre.inputs["Roughness"].default_value = 0.7
    links.new(stretch.outputs["Vector"], fibre.inputs["Vector"])
    blotch = nodes.new("ShaderNodeTexNoise")
    blotch.inputs["Scale"].default_value = 2.2
    blotch.inputs["Detail"].default_value = 3.0
    links.new(coords.outputs["UV"], blotch.inputs["Vector"])
    flute = nodes.new("ShaderNodeTexWave")
    flute.bands_direction = "Y"
    flute.inputs["Scale"].default_value = 46.0
    flute.inputs["Distortion"].default_value = 0.4
    links.new(coords.outputs["UV"], flute.inputs["Vector"])
    mix = nodes.new("ShaderNodeMath")
    mix.operation = "MULTIPLY_ADD"  # fibra × 0.75 + manchas
    mix.inputs[1].default_value = 0.75
    links.new(fibre.outputs["Fac"], mix.inputs[0])
    scaled = nodes.new("ShaderNodeMath")
    scaled.operation = "MULTIPLY"
    scaled.inputs[1].default_value = 0.25
    links.new(blotch.outputs["Fac"], scaled.inputs[0])
    links.new(scaled.outputs[0], mix.inputs[2])
    lines = nodes.new("ShaderNodeMath")
    lines.operation = "MULTIPLY_ADD"  # el corrugado apenas se insinúa
    lines.inputs[1].default_value = 0.06
    links.new(flute.outputs["Fac"], lines.inputs[0])
    links.new(mix.outputs[0], lines.inputs[2])
    ramp = nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.25
    ramp.color_ramp.elements[0].color = (*[c ** 2.2 for c in dark], 1)
    ramp.color_ramp.elements[1].position = 0.80
    ramp.color_ramp.elements[1].color = (*[c ** 2.2 for c in light], 1)
    links.new(lines.outputs[0], ramp.inputs["Fac"])
    links.new(ramp.outputs["Color"], nodes["Principled BSDF"].inputs["Base Color"])

    bpy.ops.mesh.primitive_plane_add(size=1)
    sheet = bpy.context.active_object
    sheet.data.materials.append(material)
    return srgb(bake([sheet], "DIFFUSE", 1024, samples, False, (*light, 1)))


def stamp(sheet: np.ndarray, logo_path: Path, width: float) -> None:
    """Imprime el logotipo centrado; la tinta deja ver un poco la fibra del cartón."""
    image = bpy.data.images.load(str(logo_path))
    target = int(sheet.shape[1] * width)
    image.scale(target, max(1, round(target * image.size[1] / image.size[0])))
    w, h = image.size
    logo = np.empty(w * h * 4, dtype=np.float32)
    image.pixels.foreach_get(logo)
    logo = logo.reshape(h, w, 4)
    y, x = (sheet.shape[0] - h) // 2, (sheet.shape[1] - w) // 2
    area = sheet[y:y + h, x:x + w]
    fibre = area.mean(axis=2, keepdims=True) / max(float(area.mean()), 1e-3)
    ink = np.clip(logo[..., :3] * (0.82 + 0.18 * fibre), 0, 1)
    alpha = logo[..., 3:4] * 0.94
    sheet[y:y + h, x:x + w] = area * (1 - alpha) + ink * alpha
    bpy.data.images.remove(image)


def lid(sheet: np.ndarray, tape: tuple) -> np.ndarray:
    """La tapa: la unión de las solapas y la cinta que la cierra, a lo largo del centro."""
    top = sheet[::-1].copy()  # la misma hoja, volteada para que no se repita el dibujo
    size = top.shape[0]
    mid, half = size // 2, int(size * 0.035)
    top[mid - 1:mid + 2] *= 0.55
    band = top[mid - half:mid + half]
    gloss = 1 + 0.10 * np.cos(np.linspace(-math.pi, math.pi, 2 * half))[:, None, None]
    band[:] = (band * (1 - tape[3]) + np.array(tape[:3]) * tape[3]) * gloss
    top[mid - half - 1] *= 0.88
    top[mid + half] *= 0.88
    return np.clip(top, 0, 1)


def box_shadow(samples: int) -> np.ndarray:
    """Oclusión de una cara de caja rodeada de otras: oscurece la arista, no el centro."""
    reset()
    plain = paint("Gris", (0.8, 0.8, 0.8))
    size, gap = 0.2, 0.004
    boxes = [block(f"Caja {i}{j}", (size, size, size), (i * (size + gap), j * (size + gap), 0), material=plain)
             for i in (-1, 0, 1) for j in (-1, 0, 1)]
    round_edges(boxes, 0.009)
    centre = next(b for b in boxes if b.name == "Caja 00")
    uv = centre.data.uv_layers.new(name="Cara")
    for loop in centre.data.loops:  # proyección desde arriba: la cara superior llena el cuadro
        co = centre.data.vertices[loop.vertex_index].co
        uv.data[loop.index].uv = (co.x / size + 0.5, co.y / size + 0.5)
    for polygon in centre.data.polygons:  # el resto se manda fuera para que no ensucie
        if polygon.normal.z < 0.3:
            for index in polygon.loop_indices:
                uv.data[index].uv = (-1, -1)
    bpy.context.scene.world.light_settings.distance = 0.06
    shade = bake([centre], "AO", 256, samples * 4, True, (1, 1, 1, 1))
    return np.clip(0.15 + 0.85 * shade ** 1.6, 0, 1)


def build_boxes(logos: Path | None, samples: int) -> None:
    print("cajas", flush=True)
    for name, (light, dark, logo, tape) in BOXES.items():
        sheet = cardboard(light, dark, 8)
        top = lid(sheet, tape)
        side = sheet.copy()
        if logo and logos and (logos / logo).exists():
            stamp(side, logos / logo, 0.30)
        elif logo:
            print(f"  sin logotipo para {name}: falta {logo}", flush=True)
        save_jpeg(np.vstack([top, side]), OUT / f"caja-{name}.jpg", 86)  # fila 0 = abajo: tapa abajo
    save_jpeg(box_shadow(samples), OUT / "caja-ao.jpg", 90)


def main() -> int:
    args = parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    if args.only in (None, "tarima"):
        build_pallet(args.samples)
    if args.only in (None, "pantalla"):
        build_display(args.samples)
    if args.only in (None, "cajas"):
        build_boxes(args.logos, args.samples)
    print("listo: wms/assets", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
