"""La página usa la misma lógica que el paquete: el código que genera debe ser idéntico, carácter por carácter."""
from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import pytest

from buscador_stac.buscar import agrupar
from buscador_stac.codigo import codigo
from buscador_stac.registro import productos

RAIZ = Path(__file__).resolve().parents[1]
pytestmark = pytest.mark.skipif(not shutil.which("node"), reason="necesita node")


def _node(casos):
    p = subprocess.run(["node", str(RAIZ / "tests" / "codigo_node.mjs")], input=json.dumps(casos), capture_output=True,
                       text=True, encoding="utf-8", check=True)
    return json.loads(p.stdout)


def test_el_codigo_de_la_pagina_es_identico():
    casos = []
    for prod, d in productos().items():
        for cat in d["fuentes"]:
            casos.append({"producto": prod, "catalogo": cat, "id": "ID_1", "bbox": [-74.08, 4.6, -74.0612345, 4.62], "bandas": None})
            casos.append({"producto": prod, "catalogo": cat, "id": "ID_2" * 30, "bbox": None, "bandas": list(d["fuentes"][cat]["bandas"])[:2]})
    js = _node(casos)
    for c, salida_js in zip(casos, js):
        assert salida_js == codigo(c["producto"], c["catalogo"], c["id"], c["bbox"], c["bandas"]), (c["producto"], c["catalogo"])


def test_la_pagina_junta_igual():
    def it(id_, fecha, **p):
        return {"id": id_, "bbox": [-74.2, 4.5, -74.0, 4.7], "geometry": None, "properties": {"datetime": fecha, **p}, "assets": {}}
    items = [["earth-search", it("S2C_T18NWL_20250211T152718_L2A", "2025-02-11T15:32:25Z", **{"grid:code": "MGRS-18NWL"})],
             ["copernicus", it("S2C_MSIL2A_20250211T152721_N0511_R025_T18NWL_20250211T185212", "2025-02-11T15:27:21Z")],
             ["planetary-computer", it("S2B_MSIL2A_20250206T152659_R025_T18NWL_20250206T202139", "2025-02-06T15:26:59Z")]]
    py = [sorted(e.catalogos) for e in agrupar("sentinel-2-l2a", [tuple(x) for x in items])]
    assert _node([{"agrupar": True, "producto": "sentinel-2-l2a", "items": items}])[0] == py


def test_la_pagina_lleva_el_mismo_registro():
    assert (RAIZ / "web" / "catalogos.json").read_bytes() == (RAIZ / "src" / "buscador_stac" / "catalogos.json").read_bytes()
