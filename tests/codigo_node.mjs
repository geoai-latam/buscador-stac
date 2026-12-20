// Usado por tests/test_web.py: lee {producto, catalogo, id, bbox, bandas} por línea y escribe el código en JSON.
import { readFileSync } from "node:fs";
import { crear } from "../web/buscador.mjs";
const registro = JSON.parse(readFileSync(new URL("../src/buscador_stac/catalogos.json", import.meta.url), "utf-8"));
const b = crear(registro);
const casos = JSON.parse(readFileSync(0, "utf-8"));
process.stdout.write(JSON.stringify(casos.map((c) => c.agrupar ? b.agrupar(c.producto, c.items).map((e) => e.copias.map((x) => x.catalogo).sort()) : b.codigo(c.producto, c.catalogo, c.id, c.bbox, c.bandas))));
