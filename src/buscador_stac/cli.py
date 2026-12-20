"""buscador-stac: imágenes de varios catálogos STAC en una sola búsqueda, con el código para bajarlas."""
from __future__ import annotations

import argparse
import json
import sys

from . import __version__
from .buscar import buscar
from .codigo import codigo
from .registro import acceso_texto, catalogos, productos


def _bbox(s: str) -> list[float]:
    v = [float(x) for x in s.split(",")]
    if len(v) != 4:
        raise argparse.ArgumentTypeError("el área va como oeste,sur,este,norte")
    return v


def main(argv: list[str] | None = None) -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    p = argparse.ArgumentParser(prog="buscador-stac", description=__doc__)
    p.add_argument("--version", action="version", version=__version__)
    sub = p.add_subparsers(dest="orden", required=True)

    sub.add_parser("productos", help="qué se puede buscar y dónde está")

    b = sub.add_parser("buscar", help="busca en todos los catálogos a la vez")
    b.add_argument("producto")
    b.add_argument("--area", type=_bbox, required=True, help="oeste,sur,este,norte en grados")
    b.add_argument("--desde", required=True)
    b.add_argument("--hasta", required=True)
    b.add_argument("--nubes", type=float, default=None, help="porcentaje máximo de nubes")
    b.add_argument("--en", default="", help="catálogos separados por coma (por defecto, todos)")
    b.add_argument("--json", action="store_true")

    c = sub.add_parser("codigo", help="el script para bajar una escena")
    c.add_argument("producto")
    c.add_argument("catalogo")
    c.add_argument("id")
    c.add_argument("--area", type=_bbox, default=None)
    c.add_argument("--bandas", default="")

    sub.add_parser("mcp", help="corre el servidor MCP por stdio")

    a = p.parse_args(argv)
    if a.orden == "productos":
        for k, pr in productos().items():
            print(f"{k}  ·  {pr['nombre']}  ·  {pr['resolucion_m']} m")
            for cat, f in pr["fuentes"].items():
                print(f"    {cat:<20} {f['coleccion']:<22} {acceso_texto(f['acceso'])}")
        return 0
    if a.orden == "codigo":
        print(codigo(a.producto, a.catalogo, a.id, a.area, [x for x in a.bandas.split(",") if x] or None))
        return 0
    if a.orden == "mcp":
        from .servidor_mcp import correr
        correr()
        return 0
    r = buscar(a.producto, a.area, a.desde, a.hasta, nube_max=a.nubes, en=[x for x in a.en.split(",") if x] or None)
    if a.json:
        print(json.dumps(r.como_dict(), ensure_ascii=False, indent=1))
        return 0
    cats = list(r.por_catalogo)
    print(f"{len(r.escenas)} escenas de {r.producto} entre {r.desde} y {r.hasta}\n")
    for cat, info in r.por_catalogo.items():
        estado = info["error"] or f"{info['escenas']} escenas en {info['segundos']} s" + (" (cortado)" if info["truncado"] else "")
        print(f"  {catalogos()[cat]['nombre']:<24} {estado}")
    print("\n  fecha              nubes  " + "  ".join(f"{c[:10]:<10}" for c in cats) + "  mejor copia")
    for e in r.escenas[:40]:
        marcas = "  ".join(f"{'●' if c in e.catalogos else '·':<10}" for c in cats)
        nube = f"{e.nube:5.1f}" if e.nube is not None else "    -"
        m = e.mejor_copia()
        print(f"  {e.fecha[:16]:<18} {nube}  {marcas}  {m.catalogo}: {m.id}")
    if len(r.escenas) > 40:
        print(f"  … y {len(r.escenas) - 40} más (usa --json para verlas todas)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
