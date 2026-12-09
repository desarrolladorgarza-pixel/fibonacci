#!/usr/bin/env python3
"""Recorta el fondo blanco de las fotos del catálogo para el modo «foto real».

    python3 tools/cutout.py 51012C

El fondo es todo lo casi-blanco que está conectado con el borde de la foto:
así los brillos blancos del interior de la pieza no se convierten en agujeros.
Solo necesita Pillow.
"""
import json
import sys
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
WHITE = 232      # por encima de esto (en el canal más oscuro) un píxel puede ser fondo
MAX_SIDE = 900


def keep_largest(alpha: Image.Image) -> Image.Image:
    """Deja solo la isla más grande: quita sombras sueltas bajo la pieza."""
    small = alpha.resize((alpha.width // 4, alpha.height // 4), Image.NEAREST)
    px = small.load()
    best, label = 0, 0
    for y in range(small.height):
        for x in range(small.width):
            if px[x, y] == 255:
                label += 1
                tag = label % 200 + 1  # 1..200: distinto de 0 (fondo) y 255 (sin visitar)
                ImageDraw.floodfill(small, (x, y), tag)
                size = small.histogram()[tag]
                if size > best:
                    best, seed = size, (x, y)
                ImageDraw.floodfill(small, (x, y), 0 if size < best else 254)
    # Todo lo que quedó en 254 son islas que fueron «la mayor» en su momento;
    # la definitiva es la que contiene `seed`.
    ImageDraw.floodfill(small, seed, 253)
    keep = small.point(lambda v: 255 if v == 253 else 0)
    keep = keep.resize(alpha.size, Image.NEAREST).filter(ImageFilter.MaxFilter(9))
    return ImageChops.multiply(alpha, keep)


def cutout(src: Path, dst: Path) -> None:
    rgb = Image.open(src).convert("RGB")
    r, g, b = rgb.split()
    darkest = ImageChops.darker(ImageChops.darker(r, g), b)
    # 255 = candidato a fondo, 0 = pieza
    mask = darkest.point(lambda v: 255 if v >= WHITE else 0)
    # Marco de 1 px para que el relleno alcance todo el borde desde una esquina.
    framed = Image.new("L", (rgb.width + 2, rgb.height + 2), 255)
    framed.paste(mask, (1, 1))
    ImageDraw.floodfill(framed, (0, 0), 128)
    background = framed.crop((1, 1, rgb.width + 1, rgb.height + 1)).point(
        lambda v: 255 if v == 128 else 0
    )
    alpha = keep_largest(ImageChops.invert(background))
    # Come 1 px de halo blanco y suaviza el borde.
    alpha = alpha.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.8))
    out = rgb.convert("RGBA")
    out.putalpha(alpha)
    out = out.crop(alpha.point(lambda v: 255 if v > 8 else 0).getbbox())
    out.thumbnail((MAX_SIDE, MAX_SIDE), Image.LANCZOS)
    dst.parent.mkdir(parents=True, exist_ok=True)
    out.save(dst, "WEBP", quality=88, method=6)


def main() -> int:
    if len(sys.argv) != 2:
        print(__doc__)
        return 2
    folder = ROOT / "catalog" / sys.argv[1]
    product_path = folder / "product.json"
    product = json.loads(product_path.read_text(encoding="utf-8"))
    for photo in product["photos"]:
        name = Path(photo["file"]).stem + ".webp"
        cutout(folder / photo["file"], folder / "cutouts" / name)
        photo["cutout"] = f"cutouts/{name}"
        print("recorte", name)
    product_path.write_text(
        json.dumps(product, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
