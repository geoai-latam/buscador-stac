"""
Búsqueda federada: la misma consulta a cada catálogo que tiene el producto, a la vez, y las respuestas
juntadas por escena. Una escena que está en tres catálogos sale una vez, con los tres.
"""
from __future__ import annotations

import asyncio
import re
import time
from dataclasses import asdict, dataclass, field
from datetime import datetime

import httpx

from . import __version__
from .registro import acceso_orden, catalogos, producto

AGENTE = f"buscador-stac/{__version__} (+https://github.com/geoai-latam/buscador-stac)"


@dataclass
class Copia:
    """Una escena en un catálogo concreto."""
    catalogo: str
    id: str
    coleccion: str
    fecha: str
    nube: float | None
    acceso: str
    miniatura: str | None = None


@dataclass
class Escena:
    clave: str
    producto: str
    fecha: str
    nube: float | None
    plataforma: str | None
    bbox: list[float] | None
    geometria: dict | None
    copias: list[Copia] = field(default_factory=list)

    @property
    def catalogos(self) -> list[str]:
        return [c.catalogo for c in self.copias]

    def mejor_copia(self) -> Copia:
        """La de acceso más fácil (abierto antes que firma, firma antes que cuenta)."""
        return sorted(self.copias, key=lambda c: acceso_orden(c.acceso))[0]

    def como_dict(self) -> dict:
        d = asdict(self)
        d["catalogos"] = self.catalogos
        d["mejor"] = self.mejor_copia().catalogo
        return d


@dataclass
class Resultado:
    producto: str
    bbox: list[float]
    desde: str
    hasta: str
    escenas: list[Escena]
    por_catalogo: dict  # catalogo -> {items, segundos, error, truncado}

    def como_dict(self, con_geometria: bool = False) -> dict:
        escenas = [e.como_dict() for e in self.escenas]
        if not con_geometria:
            for e in escenas:
                e.pop("geometria", None)
        return {"producto": self.producto, "bbox": self.bbox, "desde": self.desde, "hasta": self.hasta,
                "escenas": escenas, "por_catalogo": self.por_catalogo, "resumen": resumen(self)}


def resumen(r: Resultado) -> dict:
    solo = {c: 0 for c in r.por_catalogo}
    for e in r.escenas:
        if len(e.copias) == 1:
            solo[e.copias[0].catalogo] += 1
    return {"escenas": len(r.escenas),
            "en_todos": sum(1 for e in r.escenas if len(e.copias) == sum(1 for v in r.por_catalogo.values() if v.get("escenas"))),
            "solo_en": solo}


def _bbox_de(geom: dict | None) -> list[float] | None:
    if not geom:
        return None
    xs, ys = [], []

    def recorrer(c):
        if isinstance(c[0], (int, float)):
            xs.append(c[0]); ys.append(c[1])
        else:
            for x in c:
                recorrer(x)
    recorrer(geom["coordinates"])
    return [min(xs), min(ys), max(xs), max(ys)]


def _miniatura(item: dict, claves: list[str]) -> str | None:
    for k in claves:
        a = item.get("assets", {}).get(k)
        if a and str(a.get("href", "")).startswith("http"):
            return a["href"]
    return None


def clave_de(nombre_producto: str, item: dict) -> str | None:
    """La clave que une la misma escena entre catálogos. None = se une por tiempo (ver _agrupar)."""
    regla = producto(nombre_producto)["clave"]
    props = item.get("properties", {})
    dia = (props.get("datetime") or props.get("start_datetime") or "")[:10]
    if regla["por"] == "id":
        return item["id"]
    if regla["por"] == "tile-dia":
        tile = None
        for campo in regla.get("campos_tile", []):
            v = props.get(campo)
            if v:
                tile = str(v).replace("MGRS-", "")
                break
        if not tile:
            m = re.search(regla["patron"], item["id"])
            tile = m.group(1) if m else None
        return f"{tile}_{dia}" if tile else None
    if regla["por"] == "patron":
        m = re.search(regla["patron"], item["id"])
        return "_".join(m.groups()) if m else None
    return None


def _fecha(item: dict) -> datetime | None:
    p = item.get("properties", {})
    s = p.get("datetime") or p.get("start_datetime")
    if not s:
        return None
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


def _cruzan(a: list[float] | None, b: list[float] | None) -> bool:
    if not a or not b:
        return True
    return not (a[2] < b[0] or b[2] < a[0] or a[3] < b[1] or b[3] < a[1])


def _plataforma(item: dict) -> str | None:
    p = item.get("properties", {}).get("platform")
    if p:
        return str(p).lower().replace("_", "-")
    m = re.match(r"(S2[ABCD]|S1[ABCD]|L[COTE]0\d)", item["id"])
    return m.group(1) if m else None


def agrupar(nombre_producto: str, items: list[tuple[str, dict]]) -> list[Escena]:
    """items: (catalogo, item STAC). Devuelve las escenas, la más reciente primero."""
    prod = producto(nombre_producto)
    regla = prod["clave"]
    escenas: dict[str, Escena] = {}
    sin_clave: list[tuple[datetime | None, Escena]] = []
    for cat, it in items:
        f = prod["fuentes"][cat]
        props = it.get("properties", {})
        nube = props.get("eo:cloud_cover")
        copia = Copia(catalogo=cat, id=it["id"], coleccion=f["coleccion"], fecha=props.get("datetime") or props.get("start_datetime") or "",
                      nube=round(float(nube), 1) if nube is not None else None, acceso=f["acceso"], miniatura=_miniatura(it, f.get("miniatura", [])))
        bbox = it.get("bbox") or _bbox_de(it.get("geometry"))
        k = clave_de(nombre_producto, it)
        if k is None and regla["por"] == "tiempo":
            t = _fecha(it)
            for t2, e in sin_clave:
                if t and t2 and abs((t - t2).total_seconds()) <= regla.get("segundos", 90) and _cruzan(bbox, e.bbox) and cat not in e.catalogos:
                    e.copias.append(copia)
                    break
            else:
                e = Escena(clave=f"{it['id']}", producto=nombre_producto, fecha=copia.fecha, nube=copia.nube, plataforma=_plataforma(it),
                           bbox=bbox, geometria=it.get("geometry"), copias=[copia])
                sin_clave.append((t, e))
            continue
        k = k or f"{cat}:{it['id']}"
        e = escenas.get(k)
        if e is None:
            escenas[k] = Escena(clave=k, producto=nombre_producto, fecha=copia.fecha, nube=copia.nube, plataforma=_plataforma(it),
                                bbox=bbox, geometria=it.get("geometry"), copias=[copia])
        elif cat not in e.catalogos:
            e.copias.append(copia)
            if e.nube is None:
                e.nube = copia.nube
    todas = list(escenas.values()) + [e for _, e in sin_clave]
    return sorted(todas, key=lambda e: e.fecha, reverse=True)


async def _buscar_en(cliente: httpx.AsyncClient, cat: str, coleccion: str, bbox, intervalo: str, maximo: int) -> tuple[list[dict], dict]:
    url = catalogos()[cat]["url"].rstrip("/") + "/search"
    cuerpo = {"collections": [coleccion], "bbox": bbox, "datetime": intervalo, "limit": min(maximo, 100)}
    t0 = time.perf_counter()
    items: list[dict] = []
    info = {"items": 0, "segundos": None, "error": None, "truncado": False}
    try:
        r = await cliente.post(url, json=cuerpo)
        while True:
            r.raise_for_status()
            d = r.json()
            items += d.get("features", [])
            sig = next((l for l in d.get("links", []) if l.get("rel") == "next"), None)
            if len(items) >= maximo or not sig or not d.get("features"):
                info["truncado"] = bool(sig) and len(items) >= maximo
                break
            if sig.get("method", "GET").upper() == "POST":
                b = sig.get("body") or {}
                if sig.get("merge"):
                    b = {**cuerpo, **b}
                r = await cliente.post(sig["href"], json=b or cuerpo)
            else:
                r = await cliente.get(sig["href"])
    except httpx.HTTPStatusError as e:
        info["error"] = f"HTTP {e.response.status_code}"
    except httpx.HTTPError as e:
        info["error"] = type(e).__name__
    info["items"] = len(items[:maximo])
    info["segundos"] = round(time.perf_counter() - t0, 2)
    return items[:maximo], info


def _intervalo(desde: str, hasta: str) -> str:
    a = desde if "T" in desde else desde + "T00:00:00Z"
    b = hasta if "T" in hasta else hasta + "T23:59:59Z"
    return f"{a}/{b}"


async def buscar_async(nombre_producto: str, bbox: list[float], desde: str, hasta: str, nube_max: float | None = None,
                       en: list[str] | None = None, maximo_por_catalogo: int = 200, timeout: float = 40) -> Resultado:
    prod = producto(nombre_producto)
    if len(bbox) != 4 or not (-180 <= bbox[0] < bbox[2] <= 180 and -90 <= bbox[1] < bbox[3] <= 90):
        raise ValueError("bbox debe ser [oeste, sur, este, norte] en grados (EPSG:4326)")
    fuentes = {c: f for c, f in prod["fuentes"].items() if not en or c in en}
    if not fuentes:
        raise ValueError(f"ninguno de {en} tiene {nombre_producto}")
    intervalo = _intervalo(desde, hasta)
    async with httpx.AsyncClient(timeout=timeout, headers={"User-Agent": AGENTE}, follow_redirects=True) as cliente:
        res = await asyncio.gather(*(_buscar_en(cliente, c, f["coleccion"], bbox, intervalo, maximo_por_catalogo) for c, f in fuentes.items()))
    por_catalogo, juntos = {}, []
    for (items, info), cat in zip(res, fuentes):
        if nube_max is not None and prod.get("nubes"):
            items = [i for i in items if (i.get("properties", {}).get("eo:cloud_cover") is None
                                          or i["properties"]["eo:cloud_cover"] <= nube_max)]
        info["escenas"] = len(items)
        por_catalogo[cat] = info
        juntos += [(cat, i) for i in items]
    return Resultado(producto=nombre_producto, bbox=list(bbox), desde=desde, hasta=hasta,
                     escenas=agrupar(nombre_producto, juntos), por_catalogo=por_catalogo)


def buscar(*args, **kwargs) -> Resultado:
    return asyncio.run(buscar_async(*args, **kwargs))
