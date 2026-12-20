"""
Servidor MCP de buscador-stac: tres herramientas para que un agente encuentre imágenes en varios catálogos
y le entregue a la persona el código para bajarlas.

    buscador-stac mcp            # por stdio, para Claude Desktop, Claude Code, Cursor...
"""
from __future__ import annotations

try:  # mcp 2.x
    from mcp.server.mcpserver import MCPServer as FastMCP
except ImportError:  # mcp 1.x
    from mcp.server.fastmcp import FastMCP

from .buscar import buscar_async
from .codigo import codigo
from .registro import acceso_texto, catalogos, productos

mcp = FastMCP("buscador-stac", instructions=(
    "Busca imágenes satelitales y modelos de elevación en varios catálogos STAC a la vez (Earth Search, "
    "Planetary Computer, Copernicus Data Space, Brazil Data Cube del INPE, USGS) y devuelve el código de "
    "Python para bajar una escena recortada. Las áreas van en grados [oeste, sur, este, norte]. "
    "Primero listar_productos, luego buscar_imagenes, luego codigo_descarga con el id y el catálogo elegidos. "
    "Prefiere la copia de acceso abierto: el campo «mejor» de cada escena ya la indica."))


@mcp.tool()
def listar_productos() -> dict:
    """Los productos que se pueden buscar, qué catálogos tienen cada uno y cómo se accede a cada copia."""
    return {
        "productos": {
            k: {"nombre": p["nombre"], "resolucion_m": p["resolucion_m"], "bandas": sorted({b for f in p["fuentes"].values() for b in f["bandas"]}),
                "catalogos": {c: acceso_texto(f["acceso"]) for c, f in p["fuentes"].items()}}
            for k, p in productos().items()
        },
        "catalogos": {k: {"nombre": c["nombre"], "quien": c["quien"], "url": c["url"]} for k, c in catalogos().items()},
    }


@mcp.tool()
async def buscar_imagenes(producto: str, oeste: float, sur: float, este: float, norte: float, desde: str, hasta: str,
                          nube_max: float | None = None, catalogos_a_usar: list[str] | None = None, maximo: int = 30) -> dict:
    """Busca un producto en todos los catálogos que lo tienen, a la vez, y junta la misma escena cuando está en varios.

    producto: uno de listar_productos (p. ej. «sentinel-2-l2a»). desde/hasta: AAAA-MM-DD.
    nube_max: porcentaje máximo de nubes (solo productos ópticos). maximo: cuántas escenas devolver (las más recientes).
    Devuelve las escenas con su fecha, nubes, en qué catálogos está y cuál es la copia más fácil de bajar,
    y por catálogo cuántas devolvió, cuánto tardó y si falló.
    """
    r = await buscar_async(producto, [oeste, sur, este, norte], desde, hasta, nube_max=nube_max, en=catalogos_a_usar)
    d = r.como_dict()
    d["escenas"] = d["escenas"][:maximo]
    for e in d["escenas"]:
        e.pop("bbox", None)
        for c in e["copias"]:
            c.pop("miniatura", None)
    return d


@mcp.tool()
def codigo_descarga(producto: str, catalogo: str, id_escena: str, oeste: float | None = None, sur: float | None = None,
                    este: float | None = None, norte: float | None = None, bandas: list[str] | None = None) -> str:
    """El script de Python que baja esa escena de ese catálogo, recortada al área, a un GeoTIFF.

    bandas: nombres comunes (rojo, verde, azul, nir, swir16, swir22, vv, vh, elevacion...). Sin bandas, las de
    siempre del producto. Sin área, la escena entera (puede pesar cientos de MB).
    """
    area = [oeste, sur, este, norte] if None not in (oeste, sur, este, norte) else None
    return codigo(producto, catalogo, id_escena, area, bandas)


def correr() -> None:
    mcp.run()
