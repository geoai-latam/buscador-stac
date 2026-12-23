# buscador-stac

**Imágenes satelitales de cinco catálogos en una sola búsqueda, con el código para bajarlas.**

[Abrir el buscador](https://geoai-latam.github.io/buscador-stac/) · CLI · servidor MCP · Apache-2.0

![Sentinel-2 sobre Bogotá: tres catálogos, la imagen pintada en el mapa y las escenas que le faltan a cada uno](docs/bogota-sentinel2.png)

La misma escena de Sentinel-2 está en Earth Search, en Planetary Computer y en Copernicus Data Space.
O no: buscando sobre Bogotá entre enero y marzo de 2025, Planetary Computer no tenía 4 de las 18 escenas
que sí tenían los otros dos (consulta del 20-dic-2026). Y el radar de Sentinel-1 sobre Manaos está en
Planetary Computer y en el Brazil Data Cube del INPE, pero no siempre las mismas fechas. Cada catálogo
habla STAC, pero hay que preguntarle a cada uno por separado, con nombres de colección y de banda
distintos, y cada uno se baja de una forma: sin cuenta, con una firma, con una cuenta gratuita o pagando
la transferencia en AWS.

buscador-stac le pregunta a todos a la vez, junta la misma escena cuando aparece en varios, dice cuál es
la copia más fácil de bajar y escribe el script de Python que la baja recortada a tu área.

| Producto | Catálogos |
|---|---|
| Sentinel-2 L2A (10 m) | Earth Search · Planetary Computer · Copernicus Data Space · Brazil Data Cube (INPE, solo Brasil) |
| Landsat 8 y 9, Colección 2 nivel 2 (30 m) | Planetary Computer · Earth Search · USGS LandsatLook |
| Sentinel-1 RTC, radar (10 m) | Planetary Computer · Brazil Data Cube |
| Copernicus DEM (30 m) | Earth Search · Planetary Computer · Copernicus Data Space |
| CBERS-4 WFI, cubo de 16 días (64 m) | Brazil Data Cube |

Los catálogos, sus colecciones y el nombre de cada banda viven en un solo archivo,
[`catalogos.json`](src/buscador_stac/catalogos.json): sumar un catálogo de la región cuando publique STAC
es agregar unas líneas ahí.

## En el navegador

[geoai-latam.github.io/buscador-stac](https://geoai-latam.github.io/buscador-stac/) consulta los catálogos
directamente desde tu navegador, sin servidor en el medio, en tres pasos: qué imagen, dónde (busca un lugar,
dibuja un rectángulo o usa `?lugar=` en la dirección) y cuándo. Lo que devuelve:

- **Las vistas previas** de cada escena en una galería, y la de la escena elegida puesta sobre su tesela en el
  mapa, con una barra de transparencia. Salen de Earth Search, que sirve la miniatura de cada tesela MGRS.
- **Una línea de tiempo** con el porcentaje de nubes de cada fecha, para ver de un vistazo cuándo hubo días
  despejados. Las huellas en el mapa van coloreadas por nubes, y una casilla deja solo las de menos de 20 %.
- **La ficha de la escena**: plataforma, ángulo del sol, resolución, órbita, nubes sobre tierra y píxeles sin dato.
- **Qué catálogo la tiene**, lo que pide cada copia para bajarla y el código.

La página también explica en qué se diferencia de STAC Browser, Planetary Computer Explorer, Copernicus Browser
y stac-map. LandsatLook del USGS no responde a navegadores (CORS): se consulta desde Python.

![El detalle de una escena: dónde está, qué pide cada copia y el código](docs/codigo.png)

## En la terminal

```bash
pip install "buscador-stac[descarga] @ git+https://github.com/geoai-latam/buscador-stac"

buscador-stac productos
buscador-stac buscar sentinel-2-l2a --area=-74.2,4.5,-73.98,4.78 --desde 2025-01-01 --hasta 2025-03-15 --nubes 30
buscador-stac codigo sentinel-2-l2a earth-search S2C_T18NXL_20250122T152858_L2A --area=-74.08,4.6,-74.06,4.62 > bajar.py
python bajar.py
```

El área va en grados, oeste,sur,este,norte. Con `--json` sale todo el resultado, con las copias de cada
escena y lo que tardó cada catálogo.

## Con un agente (MCP)

```bash
pip install "buscador-stac[mcp] @ git+https://github.com/geoai-latam/buscador-stac"
```

En Claude Desktop, Claude Code, Cursor o cualquier cliente MCP:

```json
{ "mcpServers": { "buscador-stac": { "command": "buscador-stac", "args": ["mcp"] } } }
```

Tres herramientas: `listar_productos`, `buscar_imagenes` (devuelve las escenas juntas, con la copia más
fácil de bajar ya marcada) y `codigo_descarga`. Así un agente puede contestar «¿hay alguna imagen sin
nubes de Cali en agosto?» y entregar el script, sin inventarse nombres de colección.

## El código que entrega

Un script corto con [pystac-client](https://github.com/stac-utils/pystac-client) y
[odc-stac](https://github.com/opendatacube/odc-stac): vuelve a encontrar la escena por su id, lee solo el
recorte (las imágenes son COG, no se baja la escena entera), la reproyecta a la zona UTM del área y la
escribe en un GeoTIFF con las bandas en nombres comunes (rojo, verde, azul, nir…). Si la copia pide
cuenta o firma, el script lo dice y lo deja preparado.

`python scripts/probar_descargas.py` corre ese código de verdad en las nueve combinaciones que se bajan
sin cuenta; el 20-dic-2026 las nueve funcionaron. Las copias de Copernicus Data Space (cuenta gratuita y
claves S3) y las de Landsat en AWS (requester pays) se generan pero no se prueban, porque piden credenciales.

## Desarrollo

```bash
pip install -e ".[dev]"
pytest              # sin red: el registro, cómo se juntan las escenas y que el código compile
CON_RED=1 pytest    # además, una búsqueda real
```

La página (`web/`) usa la misma lógica en JavaScript (`web/buscador.mjs`); `tests/test_web.py` comprueba
con Node que genere exactamente el mismo código que el paquete de Python. `web/catalogos.json` es una
copia del registro, y la prueba falla si se desalinean.

## Límites

- Trae hasta 200 escenas por catálogo y búsqueda (150 en la página): para periodos largos, acorta las fechas.
- La misma escena se reconoce por tile y día (Sentinel-2), por el id de la escena (Landsat, DEM) o por la
  hora de toma con 90 s de margen (radar). Un catálogo que reprocese con otra hora puede salir dos veces.
- El filtro de nubes usa la cifra que publica cada catálogo; no siempre coinciden para la misma escena.

---

Un proyecto de [GeoAI LATAM](https://geoailatam.terrnova.com).
