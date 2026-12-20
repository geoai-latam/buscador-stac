"""
Corre de verdad el código de descarga que genera buscador-stac, en un recorte de 2 × 2 km, para cada
combinación producto-catálogo que se puede bajar sin cuenta. Necesita red; tarda un par de minutos.

    python scripts/probar_descargas.py
"""
from __future__ import annotations

import os
import subprocess
import sys
import tempfile
from pathlib import Path

from buscador_stac.buscar import buscar
from buscador_stac.codigo import codigo
from buscador_stac.registro import productos

BOGOTA = [-74.08, 4.60, -74.06, 4.62]
MANAOS = [-60.03, -3.13, -60.01, -3.11]
CASOS = [  # producto, catálogo, área, desde, hasta
    ("sentinel-2-l2a", "earth-search", BOGOTA, "2025-01-01", "2025-03-01"),
    ("sentinel-2-l2a", "planetary-computer", BOGOTA, "2025-01-01", "2025-03-01"),
    ("sentinel-2-l2a", "inpe-bdc", MANAOS, "2025-07-01", "2025-09-01"),
    ("landsat-c2-l2", "planetary-computer", BOGOTA, "2025-01-01", "2025-04-01"),
    ("sentinel-1-rtc", "planetary-computer", MANAOS, "2026-07-01", "2026-08-01"),
    ("sentinel-1-rtc", "inpe-bdc", MANAOS, "2026-07-01", "2026-08-01"),
    ("cop-dem-glo-30", "earth-search", BOGOTA, "2000-01-01", "2030-01-01"),
    ("cop-dem-glo-30", "planetary-computer", BOGOTA, "2000-01-01", "2030-01-01"),
    ("cbers-4-wfi-16d", "inpe-bdc", MANAOS, "2025-06-01", "2025-09-01"),
]


def main() -> int:
    fallas = 0
    carpeta = Path(tempfile.mkdtemp(prefix="buscador-stac-"))
    for prod, cat, area, desde, hasta in CASOS:
        r = buscar(prod, area, desde, hasta, en=[cat], maximo_por_catalogo=20)
        escenas = [e for e in r.escenas if cat in e.catalogos]
        if productos()[prod].get("nubes"):
            escenas.sort(key=lambda e: e.nube if e.nube is not None else 100)
        if not escenas:
            print(f"NO  {prod:<16} {cat:<20} sin escenas ({r.por_catalogo[cat]})")
            fallas += 1
            continue
        copia = next(c for c in escenas[0].copias if c.catalogo == cat)
        guion = carpeta / f"{prod}_{cat}.py"
        guion.write_text(codigo(prod, cat, copia.id, area, salida=str(carpeta / f"{prod}_{cat}.tif").replace("\\", "/")), encoding="utf-8")
        # sin PROJ_LIB/GDAL_DATA heredados: si otro programa (PostgreSQL, QGIS) los fija, rasterio usa sus propias tablas
        entorno = {k: v for k, v in os.environ.items() if k not in ("PROJ_LIB", "PROJ_DATA", "GDAL_DATA")}
        p = subprocess.run([sys.executable, str(guion)], capture_output=True, text=True, timeout=600, encoding="utf-8", env=entorno)
        ok = p.returncode == 0 and "listo:" in p.stdout
        fallas += not ok
        detalle = p.stdout.strip().splitlines()[-1] if ok else (p.stderr.strip().splitlines() or ["?"])[-1]
        print(f"{'OK ' if ok else 'NO '} {prod:<16} {cat:<20} {copia.id[:44]:<44} {detalle[:120]}")
    print(f"\n{len(CASOS) - fallas} de {len(CASOS)} descargas funcionan · guiones en {carpeta}")
    return 1 if fallas else 0


if __name__ == "__main__":
    raise SystemExit(main())
