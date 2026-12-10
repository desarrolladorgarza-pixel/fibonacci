#!/usr/bin/env python3
"""Convierte el Excel de pedidos pendientes del WMS al JSON que lee la vista AR.

    python3 tools/import_orders.py muestra_10_pedidos.xlsx

Espera una fila por artículo con las columnas: pedido_id, folio, entrega,
fecha_registro, posicion, material, descripcion, cantidad, umedida, largo_mm,
ancho_mm, alto_mm, peso_kg. Si existe una columna `cliente`, también se lleva.
Las dimensiones y el peso son por unidad. Requiere openpyxl.
"""
import json
import re
import sys
from pathlib import Path

import openpyxl

ROOT = Path(__file__).resolve().parent.parent


def main() -> int:
    if len(sys.argv) != 2:
        print(__doc__)
        return 2
    source = Path(sys.argv[1])
    sheet = openpyxl.load_workbook(source, data_only=True, read_only=True).active
    rows = sheet.iter_rows(values_only=True)
    header = [str(h).strip().lower() for h in next(rows)]
    orders: dict = {}
    for values in rows:
        row = dict(zip(header, values))
        if row.get("pedido_id") is None:
            continue
        order = orders.setdefault(
            row["pedido_id"],
            {
                "id": row["pedido_id"],
                "folio": str(row["folio"]),
                "entrega": str(row["entrega"]),
                "fecha": row["fecha_registro"].isoformat(timespec="seconds"),
                "cliente": (str(row["cliente"]).strip() if row.get("cliente") else None),
                "lineas": [],
            },
        )
        order["lineas"].append(
            {
                "pos": row["posicion"],
                "sku": str(row["material"]),
                "desc": str(row["descripcion"]).strip(),
                "cant": row["cantidad"],
                "um": row["umedida"],
                "mm": [row["largo_mm"] or 0, row["ancho_mm"] or 0, row["alto_mm"] or 0],
                "kg": row["peso_kg"] or 0,
            }
        )
    # La fecha de corte sale del nombre del archivo (…_2026-12-10.xlsx) si la trae.
    cut = re.search(r"\d{4}-\d{2}-\d{2}", source.name)
    data = {
        "fuente": re.sub(r"^[0-9a-f]{8}-", "", source.name),
        "corte": cut.group(0) if cut else None,
        "pedidos": sorted(orders.values(), key=lambda o: o["fecha"]),
    }
    out = ROOT / "wms" / "pedidos.json"
    out.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    lines = sum(len(o["lineas"]) for o in data["pedidos"])
    print(f"listo: wms/pedidos.json ({len(data['pedidos'])} pedidos, {lines} líneas)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
