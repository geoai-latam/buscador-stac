"""Pruebas sin red: el registro es coherente, las escenas se juntan bien y el código generado compila."""
from __future__ import annotations

import os

import pytest

from buscador_stac.buscar import agrupar, clave_de
from buscador_stac.codigo import codigo
from buscador_stac.registro import catalogos, productos, registro


def item(id_, fecha, nube=None, **props):
    return {"id": id_, "bbox": [-74.2, 4.5, -74.0, 4.7], "geometry": None,
            "properties": {"datetime": fecha, **({"eo:cloud_cover": nube} if nube is not None else {}), **props}, "assets": {}}


def test_registro_coherente():
    accesos = set(registro()["accesos"])
    for nombre, p in productos().items():
        assert p["bandas_por_defecto"], nombre
        for cat, f in p["fuentes"].items():
            assert cat in catalogos(), (nombre, cat)
            assert f["acceso"] in accesos, (nombre, cat)
            assert set(p["bandas_por_defecto"]) <= set(f["bandas"]), (nombre, cat)


def test_sentinel2_se_junta_por_tile_y_dia_aunque_la_hora_difiera():
    # Earth Search pone la hora de proceso (15:32) y Copernicus la de toma (15:27): es la misma escena
    items = [
        ("earth-search", item("S2C_T18NWL_20250211T152718_L2A", "2025-02-11T15:32:25Z", 98.3, **{"grid:code": "MGRS-18NWL"})),
        ("copernicus", item("S2C_MSIL2A_20250211T152721_N0511_R025_T18NWL_20250211T185212", "2025-02-11T15:27:21Z", 99.7, **{"grid:code": "MGRS-18NWL"})),
        ("planetary-computer", item("S2B_MSIL2A_20250206T152659_R025_T18NWL_20250206T202139", "2025-02-06T15:26:59Z", 86.9, **{"s2:mgrs_tile": "18NWL"})),
        ("inpe-bdc", item("S2B_MSIL2A_20250206T152659_N0511_R025_T18NWL_20250206T194531", "2025-02-06T15:26:59Z", 86.9)),
    ]
    escenas = agrupar("sentinel-2-l2a", items)
    assert [sorted(e.catalogos) for e in escenas] == [["copernicus", "earth-search"], ["inpe-bdc", "planetary-computer"]]


def test_landsat_se_junta_aunque_usgs_agregue_sufijo():
    a = item("LC09_L2SP_008057_20261212_02_T1", "2026-12-12T15:12:58Z", 40)
    b = item("LC09_L2SP_008057_20261212_20261213_02_T1_SR", "2026-12-12T15:12:58Z", 40)
    assert clave_de("landsat-c2-l2", a) == clave_de("landsat-c2-l2", b)
    assert len(agrupar("landsat-c2-l2", [("planetary-computer", a), ("usgs", b)])) == 1


def test_radar_se_junta_por_tiempo_y_no_mezcla_pasadas():
    pc = item("S1D_IW_GRDH_1SDV_20260730T093844_rtc", "2026-07-30T09:38:56Z")
    inpe = item("S1D_IW_RTCH_1SDV_20260730_003901_0070DB_D54F", "2026-07-30T09:38:44Z")
    otra = item("S1D_IW_GRDH_1SDV_20260718T093843_rtc", "2026-07-18T09:38:56Z")
    escenas = agrupar("sentinel-1-rtc", [("planetary-computer", pc), ("inpe-bdc", inpe), ("planetary-computer", otra)])
    assert sorted(len(e.copias) for e in escenas) == [1, 2]


def test_mejor_copia_prefiere_la_abierta():
    items = [("planetary-computer", item("Copernicus_DSM_COG_10_N04_00_W075_00_DEM", "2021-04-22T00:00:00Z")),
             ("earth-search", item("Copernicus_DSM_COG_10_N04_00_W075_00_DEM", "2021-04-22T00:00:00Z"))]
    (e,) = agrupar("cop-dem-glo-30", items)
    assert e.mejor_copia().catalogo == "earth-search"


@pytest.mark.parametrize("prod,cat", [(p, c) for p, d in productos().items() for c in d["fuentes"]])
def test_el_codigo_generado_compila(prod, cat):
    src = codigo(prod, cat, "ID_DE_PRUEBA", [-74.1, 4.6, -74.0, 4.7])
    compile(src, f"{prod}_{cat}.py", "exec")
    assert "ID_DE_PRUEBA" in src and productos()[prod]["fuentes"][cat]["coleccion"] in src


def test_banda_que_no_existe_explica_cuales_hay():
    with pytest.raises(ValueError, match="Hay:"):
        codigo("sentinel-1-rtc", "inpe-bdc", "x", None, ["rojo"])


@pytest.mark.skipif(not os.environ.get("CON_RED"), reason="pon CON_RED=1 para consultar los catálogos de verdad")
def test_busqueda_real():
    from buscador_stac.buscar import buscar
    r = buscar("cop-dem-glo-30", [-74.2, 4.5, -74.0, 4.7], "2000-01-01", "2030-01-01")
    assert r.escenas and len(r.escenas[0].copias) >= 2
