// buscador-stac en el navegador: la misma lógica que el paquete de Python (src/buscador_stac),
// sobre el mismo catalogos.json. tests/test_web.py comprueba que el código generado sea idéntico.

export function crear(registro) {
  const productos = registro.productos, catalogos = registro.catalogos, accesos = registro.accesos;

  function claveDe(nombreProducto, item) {
    const regla = productos[nombreProducto].clave;
    const props = item.properties || {};
    const dia = (props.datetime || props.start_datetime || "").slice(0, 10);
    if (regla.por === "id") return item.id;
    if (regla.por === "tile-dia") {
      let tile = null;
      for (const campo of regla.campos_tile || []) {
        if (props[campo]) { tile = String(props[campo]).replace("MGRS-", ""); break; }
      }
      if (!tile) { const m = item.id.match(new RegExp(regla.patron)); tile = m ? m[1] : null; }
      return tile ? tile + "_" + dia : null;
    }
    if (regla.por === "patron") { const m = item.id.match(new RegExp(regla.patron)); return m ? m.slice(1).join("_") : null; }
    return null;
  }

  function bboxDe(geom) {
    if (!geom) return null;
    let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
    const rec = (c) => { if (typeof c[0] === "number") { w = Math.min(w, c[0]); e = Math.max(e, c[0]); s = Math.min(s, c[1]); n = Math.max(n, c[1]); } else c.forEach(rec); };
    rec(geom.coordinates);
    return [w, s, e, n];
  }
  function marcoDe(it) {
    const props = it.properties || {};
    const epsg = Number(String(props["proj:code"] || props["proj:epsg"] || "").replace("EPSG:", ""));
    if (!(epsg > 32600 && epsg < 32761)) return null;
    // la miniatura cubre la tesela entera: su marco es el del activo más grande (proj:bbox, o transform + shape)
    for (const a of Object.values(it.assets || {})) {
      if (Array.isArray(a["proj:bbox"]) && a["proj:bbox"].length === 4) return { epsg, bbox: a["proj:bbox"] };
      const t = a["proj:transform"], s = a["proj:shape"];
      if (Array.isArray(t) && Array.isArray(s) && t[1] === 0 && t[3] === 0) return { epsg, bbox: [t[2], t[5] + t[4] * s[0], t[2] + t[0] * s[1], t[5]] };
    }
    return Array.isArray(props["proj:bbox"]) ? { epsg, bbox: props["proj:bbox"] } : null;
  }
  const cruzan = (a, b) => !a || !b || !(a[2] < b[0] || b[2] < a[0] || a[3] < b[1] || b[3] < a[1]);
  const ordenAcceso = (c) => accesos[c.acceso].orden;

  function agrupar(nombreProducto, items, conExtra = false) {
    const prod = productos[nombreProducto], regla = prod.clave;
    const escenas = new Map(), sinClave = [];
    for (const [cat, it] of items) {
      const f = prod.fuentes[cat], props = it.properties || {};
      const nube = props["eo:cloud_cover"];
      let miniatura = null;
      for (const k of f.miniatura || []) { const a = (it.assets || {})[k]; if (a && String(a.href || "").startsWith("http")) { miniatura = a.href; break; } }
      const copia = { catalogo: cat, id: it.id, coleccion: f.coleccion, fecha: props.datetime || props.start_datetime || "",
        nube: nube == null ? null : Math.round(nube * 10) / 10, acceso: f.acceso, miniatura,
        tilejson: (it.assets || {}).tilejson ? it.assets.tilejson.href : null };
      if (conExtra) copia.extra = {
        plataforma: props.platform || props.constellation || null,
        sol: props["view:sun_elevation"] ?? (props["s2:mean_solar_zenith"] != null ? Math.round((90 - props["s2:mean_solar_zenith"]) * 10) / 10 : null),
        gsd: props.gsd ?? null, orbita: props["sat:relative_orbit"] ?? props["s2:datatake_id"] ?? null,
        wrs: props["landsat:wrs_path"] ? props["landsat:wrs_path"] + "/" + props["landsat:wrs_row"] : null,
        polarizaciones: props["sar:polarizations"] || null, modo: props["sar:instrument_mode"] || null,
        nubeTierra: props["landsat:cloud_cover_land"] ?? null, sinDatos: props["s2:nodata_pixel_percentage"] ?? null,
        // el marco de la tesela entera (la miniatura la cubre toda, también lo que no tiene dato): para ponerla en su sitio
        marco: marcoDe(it),
      };
      const bbox = it.bbox || bboxDe(it.geometry);
      let k = claveDe(nombreProducto, it);
      if (k === null && regla.por === "tiempo") {
        const t = Date.parse(copia.fecha);
        const otra = sinClave.find((e) => Math.abs(Date.parse(e.fecha) - t) <= (regla.segundos || 90) * 1000 && cruzan(bbox, e.bbox) && !e.copias.some((c) => c.catalogo === cat));
        if (otra) otra.copias.push(copia);
        else sinClave.push({ clave: it.id, producto: nombreProducto, fecha: copia.fecha, nube: copia.nube, bbox, geometria: it.geometry, copias: [copia] });
        continue;
      }
      k = k || cat + ":" + it.id;
      const e = escenas.get(k);
      if (!e) escenas.set(k, { clave: k, producto: nombreProducto, fecha: copia.fecha, nube: copia.nube, bbox, geometria: it.geometry, copias: [copia] });
      else if (!e.copias.some((c) => c.catalogo === cat)) { e.copias.push(copia); if (e.nube === null) e.nube = copia.nube; }
    }
    const todas = [...escenas.values(), ...sinClave];
    for (const e of todas) e.mejor = [...e.copias].sort((a, b) => ordenAcceso(a) - ordenAcceso(b))[0];
    return todas.sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : 0));
  }

  async function buscarEn(cat, coleccion, bbox, intervalo, maximo) {
    const url = catalogos[cat].url.replace(/\/$/, "") + "/search";
    const cuerpo = { collections: [coleccion], bbox, datetime: intervalo, limit: Math.min(maximo, 100) };
    const t0 = performance.now();
    const info = { items: 0, segundos: null, error: null, truncado: false };
    let items = [];
    try {
      let r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
      for (;;) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        const d = await r.json();
        items = items.concat(d.features || []);
        const sig = (d.links || []).find((l) => l.rel === "next");
        if (items.length >= maximo || !sig || !(d.features || []).length) { info.truncado = !!sig && items.length >= maximo; break; }
        if ((sig.method || "GET").toUpperCase() === "POST") {
          const b = sig.merge ? { ...cuerpo, ...(sig.body || {}) } : (sig.body || cuerpo);
          r = await fetch(sig.href, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) });
        } else r = await fetch(sig.href);
      }
    } catch (e) { info.error = e.message.startsWith("HTTP") ? e.message : "sin respuesta"; }
    items = items.slice(0, maximo);
    info.items = items.length;
    info.segundos = Math.round((performance.now() - t0) / 10) / 100;
    return [items, info];
  }

  async function buscar(nombreProducto, bbox, desde, hasta, { nubeMax = null, en = null, maximo = 200, alAvanzar = () => {} } = {}) {
    const prod = productos[nombreProducto];
    const fuentes = Object.entries(prod.fuentes).filter(([c]) => (!en || en.includes(c)));
    const intervalo = desde + "T00:00:00Z/" + hasta + "T23:59:59Z";
    const res = await Promise.all(fuentes.map(async ([c, f]) => {
      if (!catalogos[c].navegador) return [[], { items: 0, segundos: null, error: "no responde a navegadores (CORS): úsalo desde Python", truncado: false, escenas: 0 }];
      const r = await buscarEn(c, f.coleccion, bbox, intervalo, maximo);
      alAvanzar(c, r[1]);
      return r;
    }));
    const porCatalogo = {}, juntos = [];
    fuentes.forEach(([c], i) => {
      let [items, info] = res[i];
      if (nubeMax !== null && prod.nubes) items = items.filter((x) => x.properties["eo:cloud_cover"] == null || x.properties["eo:cloud_cover"] <= nubeMax);
      info.escenas = items.length;
      porCatalogo[c] = info;
      for (const x of items) juntos.push([c, x]);
    });
    return { producto: nombreProducto, bbox, desde, hasta, escenas: agrupar(nombreProducto, juntos, true), porCatalogo };
  }

  const PREPARAR = {
    "firma-gratuita": "catalogo = pystac_client.Client.open(URL, modifier=planetary_computer.sign_inplace)\n",
    "cuenta-gratuita": "# Claves S3 de Copernicus Data Space: se crean gratis en\n# https://eodata-s3keysmanager.dataspace.copernicus.eu/ y van en estas dos variables de entorno.\nconfigure_rio(\n    cloud_defaults=True,\n    AWS_ACCESS_KEY_ID=os.environ[\"CDSE_S3_ACCESS_KEY\"],\n    AWS_SECRET_ACCESS_KEY=os.environ[\"CDSE_S3_SECRET_KEY\"],\n    AWS_S3_ENDPOINT=\"eodata.dataspace.copernicus.eu\",\n    AWS_VIRTUAL_HOSTING=\"FALSE\",\n    AWS_HTTPS=\"YES\",\n)\ncatalogo = pystac_client.Client.open(URL)\n",
    "cuenta-aws": "# Los archivos están en un bucket «requester pays»: la transferencia la paga tu cuenta de AWS\n# (configúrala con «aws configure» o las variables AWS_ACCESS_KEY_ID y AWS_SECRET_ACCESS_KEY).\nconfigure_rio(cloud_defaults=True, AWS_REQUEST_PAYER=\"requester\")\ncatalogo = pystac_client.Client.open(URL)\n",
    "abierto": "catalogo = pystac_client.Client.open(URL)\n",
  };
  const num = (x) => x.toFixed(5).replace(/0+$/, "").replace(/\.$/, "");

  function codigo(nombreProducto, cat, idEscena, bbox = null, bandas = null, salida = null) {
    const prod = productos[nombreProducto], f = prod.fuentes[cat], c = catalogos[cat];
    bandas = bandas && bandas.length ? bandas : prod.bandas_por_defecto;
    const activos = bandas.map((b) => f.bandas[b]);
    salida = salida || idEscena.slice(0, 60) + ".tif";
    const acceso = f.acceso, sinFirma = !!f.sin_firma_s3;
    let s = "# " + prod.nombre + ": escena " + idEscena + "\n";
    s += "# Catálogo: " + c.nombre + " (" + c.quien + ") · colección " + f.coleccion + "\n";
    s += "# Acceso: " + accesos[acceso].texto + "\n";
    s += "# Generado por buscador-stac: https://github.com/geoai-latam/buscador-stac\n#\n";
    s += "# pip install pystac-client odc-stac rioxarray" + (acceso === "firma-gratuita" ? " planetary-computer" : "") + "\n";
    if (acceso === "cuenta-gratuita") s += "import os\n\n";
    if (acceso === "firma-gratuita") s += "import planetary_computer\n";
    s += "import pystac_client\nimport rioxarray  # noqa: F401  (activa .rio para escribir el GeoTIFF)\n";
    s += (acceso === "cuenta-gratuita" || acceso === "cuenta-aws" || sinFirma) ? "from odc.stac import configure_rio, load\n\n" : "from odc.stac import load\n\n";
    s += "URL = \"" + c.url + "\"\n";
    s += bbox ? "AREA = [" + bbox.map(num).join(", ") + "]  # oeste, sur, este, norte (grados)\n" : "AREA = None  # toda la escena\n";
    s += "\n";
    if (sinFirma) s += "configure_rio(cloud_defaults=True, AWS_NO_SIGN_REQUEST=\"YES\")  # bucket público de AWS\n";
    s += PREPARAR[acceso];
    s += "items = list(catalogo.search(collections=[\"" + f.coleccion + "\"], ids=[\"" + idEscena + "\"]).items())\n";
    s += "assert items, \"el catálogo ya no tiene esa escena\"\n";
    if (f.alterno) s += "for item in items:  # los enlaces https piden inicio de sesión; los de S3 no\n    for activo in item.assets.values():\n        activo.href = activo.extra_fields.get(\"alternate\", {}).get(\"" + f.alterno + "\", {}).get(\"href\", activo.href)\n";
    s += "\n# " + bandas.join(", ") + " · " + prod.resolucion_m + " m, en la zona UTM que le toca al área\n";
    s += "datos = load(items, bands=[" + activos.map((a) => "\"" + a + "\"").join(", ") + "], bbox=AREA, crs=\"utm\", resolution=" + prod.resolucion_m + ", chunks={})\n";
    s += "datos = datos.rename({" + bandas.map((b, i) => "\"" + activos[i] + "\": \"" + b + "\"").join(", ") + "}).isel(time=0).compute()\n";
    s += "datos.to_array(\"banda\").rio.to_raster(\"" + salida + "\", compress=\"deflate\")\n";
    s += "print(\"listo:\", \"" + salida + "\", dict(datos.sizes), datos.rio.crs)\n";
    return s;
  }

  return { agrupar, buscar, codigo, claveDe };
}
