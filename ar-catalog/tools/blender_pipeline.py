#!/usr/bin/env python3
"""Pasa el modelo de una pieza por Blender para acercarlo a una foto.

    python tools/blender_pipeline.py 51012C            # todo
    python tools/blender_pipeline.py 51012C --no-spin  # solo el modelo de AR
    blender -b -P tools/blender_pipeline.py -- 51012C  # dentro de Blender

Hace dos cosas con catalog/<codigo>/model.glb (el que escribe build-model.mjs):

1. Modelo para AR. Redondea las aristas, despliega las UV de toda la pieza en un
   solo atlas y hornea con Cycles lo que el teléfono no puede calcular en vivo:
   sombras de contacto (oclusión), el grano de la fundición (normales) y las
   variaciones de rugosidad. Escribe model-hq.glb (con la vista explosionada) y
   model-hq-ar.glb (sin animación, para Scene Viewer).

2. Giro de 360°. Renderiza la pieza con Cycles desde N ángulos, con fondo
   transparente y su sombra, en catalog/<codigo>/spin/. Lo usa el modo
   «Foto real» de la app.

Necesita el módulo `bpy` (pip install bpy) o Blender 4.2+.
"""
from __future__ import annotations

import argparse
import json
import math
import struct
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

ROOT = Path(__file__).resolve().parent.parent
ATLAS = 2048
CARD_PREFIX = "Ficha"  # las fichas de información no se tocan
ANIMATION = "Explosionado"


def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else sys.argv[1:]
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("code", help="código del producto en catalog/")
    parser.add_argument("--no-spin", action="store_true", help="no renderizar el giro de 360°")
    parser.add_argument("--only-spin", action="store_true", help="solo el giro; no rehacer el modelo de AR")
    parser.add_argument("--frames", type=int, default=24, help="imágenes del giro (24 = cada 15°)")
    parser.add_argument("--samples", type=int, default=48, help="muestras de Cycles por píxel en el giro")
    parser.add_argument("--bake-samples", type=int, default=48, help="muestras al hornear la oclusión")
    return parser.parse_args(argv)


# ----------------------------------------------------------------- escena


def is_card(obj: bpy.types.Object) -> bool:
    return any(slot.material and slot.material.name.startswith(CARD_PREFIX) for slot in obj.material_slots)


def load(path: Path) -> tuple[list, list]:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(path), merge_vertices=True)
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    return [o for o in meshes if not is_card(o)], [o for o in meshes if is_card(o)]


def select(objects: list) -> None:
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]


def round_edges(parts: list) -> None:
    """Ninguna arista real es un filo perfecto: el bisel es lo que atrapa la luz."""
    # Los sólidos de revolución del generador pueden venir con la cara hacia adentro;
    # con la normal al revés la oclusión horneada sale negra.
    select(parts)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=0.00002)
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    for obj in parts:
        for polygon in obj.data.polygons:
            polygon.use_smooth = True
        bevel = obj.modifiers.new("Bisel", "BEVEL")
        bevel.width = 0.0007
        bevel.segments = 2
        bevel.limit_method = "ANGLE"
        bevel.angle_limit = math.radians(40)
        weighted = obj.modifiers.new("Normales", "WEIGHTED_NORMAL")
        weighted.keep_sharp = True
    # Se aplican ya: el horneado y la exportación deben ver la misma malla.
    depsgraph = bpy.context.evaluated_depsgraph_get()
    for obj in parts:
        baked = bpy.data.meshes.new_from_object(
            obj.evaluated_get(depsgraph), preserve_all_data_layers=True, depsgraph=depsgraph
        )
        obj.modifiers.clear()
        obj.data = baked


def unwrap(parts: list) -> None:
    """Un solo atlas para toda la pieza: una textura de cada tipo, no una por parte."""
    select(parts)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.002)
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(margin=0.004)
    bpy.ops.object.mode_set(mode="OBJECT")


# ----------------------------------------------------------------- materiales

# Acabado de cada material del generador: (escala del grano, relieve, variación de rugosidad).
FINISH = {
    "Aluminio fundido": (900.0, 0.3, 0.07),
    "Aluminio maquinado": (2500.0, 0.03, 0.04),
    "Acero pintado negro": (1400.0, 0.06, 0.05),
    "Baquelita": (1800.0, 0.05, 0.04),
    "Cobre": (2200.0, 0.03, 0.05),
    "Acero galvanizado": (2200.0, 0.03, 0.05),
    "Acero templado": (1600.0, 0.05, 0.06),
}


def add_finish(material: bpy.types.Material) -> list:
    """Añade grano procedural al material; devuelve los enlaces creados para poder quitarlos."""
    scale, bump_strength, rough_spread = FINISH.get(material.name.split(".")[0], (1500.0, 0.04, 0.08))
    tree = material.node_tree
    shader = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")
    base_roughness = shader.inputs["Roughness"].default_value

    coords = tree.nodes.new("ShaderNodeTexCoord")
    noise = tree.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = scale
    noise.inputs["Detail"].default_value = 6
    noise.inputs["Roughness"].default_value = 0.6
    blotches = tree.nodes.new("ShaderNodeTexNoise")  # manchas grandes: desgaste desigual
    blotches.inputs["Scale"].default_value = 60
    blotches.inputs["Detail"].default_value = 3
    bump = tree.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = bump_strength
    bump.inputs["Distance"].default_value = 0.0004
    ramp = tree.nodes.new("ShaderNodeMapRange")
    ramp.inputs["From Min"].default_value = 0.3
    ramp.inputs["From Max"].default_value = 0.7
    ramp.inputs["To Min"].default_value = max(0.04, base_roughness - rough_spread)
    ramp.inputs["To Max"].default_value = min(1.0, base_roughness + rough_spread)

    links = tree.links
    created = [
        links.new(coords.outputs["Object"], noise.inputs["Vector"]),
        links.new(coords.outputs["Object"], blotches.inputs["Vector"]),
        links.new(noise.outputs["Fac"], bump.inputs["Height"]),
        links.new(blotches.outputs["Fac"], ramp.inputs["Value"]),
    ]
    shading = [
        links.new(bump.outputs["Normal"], shader.inputs["Normal"]),
        links.new(ramp.outputs["Result"], shader.inputs["Roughness"]),
    ]
    return [(tree, link) for link in shading]


def part_materials(parts: list) -> list:
    seen = []
    for obj in parts:
        for slot in obj.material_slots:
            if slot.material and slot.material not in seen:
                seen.append(slot.material)
    return seen


# ----------------------------------------------------------------- horneado


def new_image(name: str, color: tuple, data: bool) -> bpy.types.Image:
    image = bpy.data.images.new(name, ATLAS, ATLAS, alpha=False, is_data=data)
    image.generated_color = color
    return image


def bake(parts: list, materials: list, kind: str, image: bpy.types.Image, samples: int) -> np.ndarray:
    """Hornea `kind` de todas las partes sobre la misma imagen y la devuelve como arreglo."""
    for material in materials:
        nodes = material.node_tree.nodes
        target = nodes.get("_bake") or nodes.new("ShaderNodeTexImage")
        target.name = "_bake"
        target.image = image
        nodes.active = target
    scene = bpy.context.scene
    scene.cycles.samples = samples
    select(parts)
    bpy.ops.object.bake(type=kind, use_clear=False, margin=6, normal_space="TANGENT")
    pixels = np.empty(ATLAS * ATLAS * 4, dtype=np.float32)
    image.pixels.foreach_get(pixels)
    return pixels.reshape(ATLAS, ATLAS, 4)


def save_jpeg(pixels: np.ndarray, path: Path, quality: int) -> None:
    image = bpy.data.images.new(path.stem, ATLAS, ATLAS, alpha=False, is_data=True)
    image.pixels.foreach_set(pixels.astype(np.float32).ravel())
    scene = bpy.context.scene
    scene.render.image_settings.file_format = "JPEG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.quality = quality
    scene.view_settings.view_transform = "Standard"  # son datos, no una foto: sin curva de color
    image.save_render(str(path), scene=scene)
    bpy.data.images.remove(image)


def bake_textures(parts: list, materials: list, out: Path, samples: int) -> dict:
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    occlusion = bake(parts, materials, "AO", new_image("ao", (1, 1, 1, 1), True), samples)
    roughness = bake(parts, materials, "ROUGHNESS", new_image("rough", (0.5, 0.5, 0.5, 1), True), 4)
    normal = bake(parts, materials, "NORMAL", new_image("normal", (0.5, 0.5, 1, 1), True), 4)

    # glTF empaqueta oclusión (R), rugosidad (G) y metal (B) en una sola textura.
    # El metal se deja en 1: cada material conserva su propio factor.
    orm = np.ones((ATLAS, ATLAS, 4), dtype=np.float32)
    orm[..., 0] = occlusion[..., 0]
    orm[..., 1] = roughness[..., 0]
    files = {"orm": out / "_orm.jpg", "normal": out / "_normal.jpg"}
    save_jpeg(orm, files["orm"], 88)
    save_jpeg(normal, files["normal"], 93)
    for material in materials:
        material.node_tree.nodes.remove(material.node_tree.nodes["_bake"])
    return files


# ----------------------------------------------------------------- giro de 360°


def bounds(objects: list) -> tuple[Vector, Vector]:
    points = [obj.matrix_world @ Vector(corner) for obj in objects for corner in obj.bound_box]
    low = Vector(min(p[i] for p in points) for i in range(3))
    high = Vector(max(p[i] for p in points) for i in range(3))
    return low, high


def render_spin(parts: list, out: Path, frames: int, samples: int) -> dict:
    scene = bpy.context.scene
    low, high = bounds(parts)
    center = (low + high) / 2
    reach = (high - low).length

    rig = bpy.data.objects.new("_rig", None)  # cámara y luces giran juntas: la pieza no se toca
    rig.location = (center.x, center.y, low.z)
    scene.collection.objects.link(rig)
    made = [rig]

    def child(obj, location):
        scene.collection.objects.link(obj)
        obj.parent = rig
        obj.location = location
        made.append(obj)
        return obj

    def aim(obj, target=Vector((0, 0, center.z - low.z))):
        obj.rotation_euler = (target - obj.location).to_track_quat("-Z", "Y").to_euler()

    camera = child(bpy.data.objects.new("_camara", bpy.data.cameras.new("_camara")), (0, 0, 0))
    camera.data.lens = 85
    elevation = math.radians(27)
    distance = reach * 2.5
    camera.location = (0, -distance * math.cos(elevation), center.z - low.z + distance * math.sin(elevation))
    aim(camera)
    scene.camera = camera

    # Estudio de producto: principal cálida, relleno, contra fría y un cielo suave.
    for name, location, size, watts, color in [
        ("_principal", (-0.9, -1.0, 1.1), 0.9, 42, (1.0, 0.95, 0.88)),
        ("_relleno", (1.1, -0.7, 0.5), 1.2, 9, (0.9, 0.95, 1.0)),
        ("_contra", (0.5, 1.2, 0.9), 0.7, 40, (0.8, 0.9, 1.0)),
        ("_cenital", (0.0, 0.0, 1.5), 1.6, 14, (1.0, 1.0, 1.0)),
    ]:
        light = bpy.data.lights.new(name, "AREA")
        light.size = size
        light.energy = watts
        light.color = color
        aim(child(bpy.data.objects.new(name, light), Vector(location) * (reach / 0.42)))

    world = bpy.data.worlds.new("_estudio")
    world.use_nodes = True
    background = world.node_tree.nodes["Background"]
    background.inputs["Color"].default_value = (0.55, 0.58, 0.62, 1)
    background.inputs["Strength"].default_value = 0.15
    scene.world = world

    # El piso solo existe para recoger la sombra, que sale en el canal alfa.
    bpy.ops.mesh.primitive_plane_add(size=reach * 8, location=(center.x, center.y, low.z))
    floor = bpy.context.active_object
    floor.name = "_piso"
    floor.is_shadow_catcher = True
    made.append(floor)

    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.render.film_transparent = True
    scene.render.resolution_x = 800
    scene.render.resolution_y = 640
    scene.render.resolution_percentage = 100
    scene.view_settings.view_transform = "AgX"
    try:
        scene.view_settings.look = "AgX - Medium High Contrast"
    except TypeError:
        pass
    scene.render.image_settings.file_format = "WEBP"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.quality = 86
    scene.frame_set(0)

    out.mkdir(parents=True, exist_ok=True)
    for stale in out.glob("*.webp"):
        stale.unlink()
    for i in range(frames):
        rig.rotation_euler = (0, 0, math.radians(35) + math.tau * i / frames)  # arranca en tres cuartos
        scene.render.filepath = str(out / f"{i:02d}.webp")
        try:
            bpy.ops.render.render(write_still=True)
        except RuntimeError:
            # Sin el eliminador de ruido (según cómo se compiló Blender) se compensa con muestras.
            scene.cycles.use_denoising = False
            scene.cycles.samples = samples * 3
            bpy.ops.render.render(write_still=True)
        print(f"giro {i + 1}/{frames}", flush=True)

    for obj in made:
        bpy.data.objects.remove(obj, do_unlink=True)
    scene.render.film_transparent = False
    return {"frames": frames, "pattern": "spin/{i}.webp", "width": 800, "height": 640}


# ----------------------------------------------------------------- exportación


def export(path: Path, animated: bool) -> None:
    bpy.ops.object.select_all(action="DESELECT")
    bpy.ops.export_scene.gltf(
        filepath=str(path),
        export_format="GLB",
        export_animations=animated,
        export_apply=False,
        export_yup=True,
    )


def attach_textures(path: Path, files: dict) -> None:
    """Conecta las texturas horneadas a los materiales de la pieza dentro del .glb.

    Se hace sobre el archivo y no con nodos de Blender: así el resultado no depende
    de qué montaje de nodos reconozca cada versión del exportador.
    """
    raw = path.read_bytes()
    json_len = struct.unpack_from("<I", raw, 12)[0]
    gltf = json.loads(raw[20 : 20 + json_len])
    bin_start = 20 + json_len
    bin_len = struct.unpack_from("<I", raw, bin_start)[0]
    binary = bytearray(raw[bin_start + 8 : bin_start + 8 + bin_len])

    def add_texture(file: Path) -> int:
        data = file.read_bytes()
        while len(binary) % 4:
            binary.append(0)
        gltf.setdefault("bufferViews", []).append({"buffer": 0, "byteOffset": len(binary), "byteLength": len(data)})
        binary.extend(data)
        gltf.setdefault("images", []).append({"bufferView": len(gltf["bufferViews"]) - 1, "mimeType": "image/jpeg"})
        gltf.setdefault("textures", []).append({"source": len(gltf["images"]) - 1})
        return len(gltf["textures"]) - 1

    orm = add_texture(files["orm"])
    normal = add_texture(files["normal"])
    for material in gltf["materials"]:
        if material.get("name", "").startswith(CARD_PREFIX):
            continue
        pbr = material.setdefault("pbrMetallicRoughness", {})
        pbr["metallicRoughnessTexture"] = {"index": orm}
        pbr["roughnessFactor"] = 1.0  # la rugosidad ya viene completa en la textura
        material["occlusionTexture"] = {"index": orm, "strength": 0.9}
        material["normalTexture"] = {"index": normal, "scale": 1.0}

    # La app busca la vista explosionada por nombre, y la quiere en un solo clip.
    animations = gltf.get("animations", [])
    if animations:
        merged = {"name": ANIMATION, "channels": [], "samplers": []}
        for animation in animations:
            shift = len(merged["samplers"])
            merged["samplers"].extend(animation["samplers"])
            merged["channels"].extend({**c, "sampler": c["sampler"] + shift} for c in animation["channels"])
        gltf["animations"] = [merged]

    while len(binary) % 4:
        binary.append(0)
    gltf["buffers"][0]["byteLength"] = len(binary)
    text = json.dumps(gltf, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    text += b" " * (-len(text) % 4)
    total = 12 + 8 + len(text) + 8 + len(binary)
    path.write_bytes(
        struct.pack("<4sII", b"glTF", 2, total)
        + struct.pack("<I4s", len(text), b"JSON")
        + text
        + struct.pack("<I4s", len(binary), b"BIN\0")
        + bytes(binary)
    )


# ----------------------------------------------------------------- principal


def main() -> int:
    args = parse_args()
    folder = ROOT / "catalog" / args.code
    product_path = folder / "product.json"
    product = json.loads(product_path.read_text(encoding="utf-8"))
    if "model" not in product:
        print("Este producto no tiene modelo 3D: corre antes tools/build-model.mjs.")
        return 2
    source = folder / product["model"].get("baseSrc", product["model"]["src"])

    parts, cards = load(source)
    print(f"{len(parts)} mallas de la pieza, {len(cards)} fichas", flush=True)
    for card in cards:
        card.hide_render = True  # ni dan sombra al hornear ni salen en el giro

    round_edges(parts)
    unwrap(parts)
    materials = part_materials(parts)
    shading_links = [link for material in materials for link in add_finish(material)]
    files = None if args.only_spin else bake_textures(parts, materials, folder, args.bake_samples)

    spin = None if args.no_spin else render_spin(parts, folder / "spin", args.frames, args.samples)

    if args.only_spin:
        product["spin"] = spin
        product_path.write_text(json.dumps(product, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"listo: {spin['frames']} imágenes del giro")
        return 0

    # El exportador no sabe traducir el grano procedural; ya quedó en las texturas.
    for tree, link in shading_links:
        tree.links.remove(link)
    for card in cards:
        card.hide_render = False
    for name, animated in [("model-hq.glb", True), ("model-hq-ar.glb", False)]:
        export(folder / name, animated)
        attach_textures(folder / name, files)
    for file in files.values():
        file.unlink()

    model = product["model"]
    model["baseSrc"] = source.name
    model["src"] = "model-hq.glb"
    model["arSrc"] = "model-hq-ar.glb"
    model["note"] = (
        "Modelo 3D paramétrico construido a partir de las fotos del catálogo; proporciones y medidas "
        "aproximadas. Aristas, texturas y sombras de contacto procesadas en Blender."
    )
    if spin:
        product["spin"] = spin
    product_path.write_text(json.dumps(product, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"listo: catalog/{args.code}/model-hq.glb" + (f" y {spin['frames']} imágenes del giro" if spin else ""))
    return 0


if __name__ == "__main__":
    sys.exit(main())
