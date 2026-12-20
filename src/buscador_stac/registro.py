"""El registro de catálogos y productos (catalogos.json), compartido con la página web."""
from __future__ import annotations

import json
from functools import lru_cache
from importlib import resources


@lru_cache(maxsize=1)
def registro() -> dict:
    return json.loads((resources.files("buscador_stac") / "catalogos.json").read_text(encoding="utf-8"))


def catalogos() -> dict:
    return registro()["catalogos"]


def productos() -> dict:
    return registro()["productos"]


def producto(nombre: str) -> dict:
    p = productos().get(nombre)
    if not p:
        raise ValueError(f"producto desconocido: {nombre}. Hay: {', '.join(productos())}")
    return p


def fuente(nombre_producto: str, catalogo: str) -> dict:
    f = producto(nombre_producto)["fuentes"].get(catalogo)
    if not f:
        hay = ", ".join(producto(nombre_producto)["fuentes"])
        raise ValueError(f"{catalogo} no tiene {nombre_producto}. Lo tienen: {hay}")
    return f


def acceso_texto(clave: str) -> str:
    return registro()["accesos"][clave]["texto"]


def acceso_orden(clave: str) -> int:
    return registro()["accesos"][clave]["orden"]
