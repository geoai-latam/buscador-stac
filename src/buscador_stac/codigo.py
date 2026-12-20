"""
El código de descarga: un script de Python que baja ESA escena, de ESE catálogo, recortada al área, a un GeoTIFF.
Usa pystac-client para volver a encontrarla por su id y odc-stac para leer solo el recorte (las imágenes son COG).
"""
from __future__ import annotations

from .registro import acceso_texto, catalogos, fuente, producto

ENCABEZADO = '''# {titulo}
# Catálogo: {catalogo} ({quien}) · colección {coleccion}
# Acceso: {acceso}
# Generado por buscador-stac: https://github.com/geoai-latam/buscador-stac
#
# pip install pystac-client odc-stac rioxarray{extra_pip}
'''

PREPARAR = {
    "firma-gratuita": '''catalogo = pystac_client.Client.open(URL, modifier=planetary_computer.sign_inplace)
''',
    "cuenta-gratuita": '''# Claves S3 de Copernicus Data Space: se crean gratis en
# https://eodata-s3keysmanager.dataspace.copernicus.eu/ y van en estas dos variables de entorno.
configure_rio(
    cloud_defaults=True,
    AWS_ACCESS_KEY_ID=os.environ["CDSE_S3_ACCESS_KEY"],
    AWS_SECRET_ACCESS_KEY=os.environ["CDSE_S3_SECRET_KEY"],
    AWS_S3_ENDPOINT="eodata.dataspace.copernicus.eu",
    AWS_VIRTUAL_HOSTING="FALSE",
    AWS_HTTPS="YES",
)
catalogo = pystac_client.Client.open(URL)
''',
    "cuenta-aws": '''# Los archivos están en un bucket «requester pays»: la transferencia la paga tu cuenta de AWS
# (configúrala con «aws configure» o las variables AWS_ACCESS_KEY_ID y AWS_SECRET_ACCESS_KEY).
configure_rio(cloud_defaults=True, AWS_REQUEST_PAYER="requester")
catalogo = pystac_client.Client.open(URL)
''',
    "abierto": '''catalogo = pystac_client.Client.open(URL)
''',
}


def _num(x: float) -> str:
    return f"{x:.5f}".rstrip("0").rstrip(".")


def codigo(nombre_producto: str, catalogo: str, id_escena: str, bbox: list[float] | None = None,
           bandas: list[str] | None = None, salida: str | None = None) -> str:
    prod = producto(nombre_producto)
    f = fuente(nombre_producto, catalogo)
    cat = catalogos()[catalogo]
    bandas = bandas or prod["bandas_por_defecto"]
    faltan = [b for b in bandas if b not in f["bandas"]]
    if faltan:
        raise ValueError(f"{catalogo} no tiene {faltan} para {nombre_producto}. Hay: {', '.join(f['bandas'])}")
    activos = [f["bandas"][b] for b in bandas]
    salida = salida or f"{id_escena[:60]}.tif"
    acceso = f["acceso"]
    sin_firma = f.get("sin_firma_s3")
    lineas = [ENCABEZADO.format(titulo=f"{prod['nombre']}: escena {id_escena}", catalogo=cat["nombre"], quien=cat["quien"],
                                coleccion=f["coleccion"], acceso=acceso_texto(acceso),
                                extra_pip=" planetary-computer" if acceso == "firma-gratuita" else "")]
    lineas.append("import os\n\n" if acceso == "cuenta-gratuita" else "")
    if acceso == "firma-gratuita":
        lineas.append("import planetary_computer\n")
    lineas.append("import pystac_client\nimport rioxarray  # noqa: F401  (activa .rio para escribir el GeoTIFF)\n")
    lineas.append("from odc.stac import configure_rio, load\n\n" if acceso in ("cuenta-gratuita", "cuenta-aws") or sin_firma
                  else "from odc.stac import load\n\n")
    lineas.append(f'URL = "{cat["url"]}"\n')
    lineas.append(f'AREA = [{", ".join(_num(v) for v in bbox)}]  # oeste, sur, este, norte (grados)\n' if bbox else "AREA = None  # toda la escena\n")
    lineas.append("\n")
    if sin_firma:
        lineas.append('configure_rio(cloud_defaults=True, AWS_NO_SIGN_REQUEST="YES")  # bucket público de AWS\n')
    lineas.append(PREPARAR[acceso])
    lineas.append(f'items = list(catalogo.search(collections=["{f["coleccion"]}"], ids=["{id_escena}"]).items())\n')
    lineas.append('assert items, "el catálogo ya no tiene esa escena"\n')
    if f.get("alterno"):
        lineas.append(f'''for item in items:  # los enlaces https piden inicio de sesión; los de S3 no
    for activo in item.assets.values():
        activo.href = activo.extra_fields.get("alternate", {{}}).get("{f["alterno"]}", {{}}).get("href", activo.href)
''')
    nombres = ", ".join(f'"{a}": "{b}"' for b, a in zip(bandas, activos))
    lineas.append(f'''
# {", ".join(bandas)} · {prod["resolucion_m"]} m, en la zona UTM que le toca al área
datos = load(items, bands=[{", ".join(f'"{a}"' for a in activos)}], bbox=AREA, crs="utm", resolution={prod["resolucion_m"]}, chunks={{}})
datos = datos.rename({{{nombres}}}).isel(time=0).compute()
datos.to_array("banda").rio.to_raster("{salida}", compress="deflate")
print("listo:", "{salida}", dict(datos.sizes), datos.rio.crs)
''')
    return "".join(lineas)
