import { crear } from "./buscador.mjs";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const LUGARES = {
  bogota: { nombre: "Bogotá, Colombia", bbox: [-74.2, 4.5, -73.98, 4.78] },
  manaos: { nombre: "Manaos, Brasil", bbox: [-60.1, -3.2, -59.9, -3.0] },
  cdmx: { nombre: "Ciudad de México", bbox: [-99.25, 19.3, -99.05, 19.5] },
  lima: { nombre: "Lima, Perú", bbox: [-77.12, -12.15, -76.92, -11.95] },
  santiago: { nombre: "Santiago, Chile", bbox: [-70.75, -33.55, -70.55, -33.35] },
  quito: { nombre: "Quito, Ecuador", bbox: [-78.6, -0.32, -78.4, -0.1] },
  cali: { nombre: "Cali, Colombia", bbox: [-76.6, 3.35, -76.45, 3.5] },
};

const registro = await (await fetch("catalogos.json")).json();
const B = crear(registro);
const CAT = registro.catalogos;
let resultado = null, elegida = null, copiaElegida = null;

// ---------- formulario
for (const [k, p] of Object.entries(registro.productos)) $("producto").insertAdjacentHTML("beforeend", "<option value=\"" + k + "\">" + esc(p.nombre) + "</option>");
for (const [k, l] of Object.entries(LUGARES)) $("lugar").insertAdjacentHTML("beforeend", "<option value=\"" + k + "\">" + esc(l.nombre) + "</option>");
const hoy = new Date(), antes = new Date(Date.now() - 90 * 864e5);
$("hasta").value = hoy.toISOString().slice(0, 10);
$("desde").value = antes.toISOString().slice(0, 10);
$("nubes").addEventListener("input", () => { $("nubes-v").textContent = $("nubes").value + " %"; });
$("producto").addEventListener("change", () => {
  const p = registro.productos[$("producto").value];
  $("nubes-caja").hidden = !p.nubes;
  if ($("producto").value === "cop-dem-glo-30") { $("desde").value = "2000-01-01"; $("hasta").value = hoy.toISOString().slice(0, 10); }
});

// ---------- mapa
const mapa = new maplibregl.Map({ container: "mapa", style: "https://tiles.openfreemap.org/styles/positron", center: [-74.09, 4.64], zoom: 10.3, dragRotate: false, attributionControl: { compact: true } });
mapa.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
const areaActual = () => {
  const l = LUGARES[$("lugar").value];
  if (l) return l.bbox;
  const b = mapa.getBounds();
  const r = (x) => Math.round(x * 10000) / 10000;
  return [r(Math.max(b.getWest(), -180)), r(Math.max(b.getSouth(), -90)), r(Math.min(b.getEast(), 180)), r(Math.min(b.getNorth(), 90))];
};
const pintarArea = () => { const a = areaActual(); $("area").textContent = a.join(", "); };
mapa.on("moveend", () => { if (!LUGARES[$("lugar").value]) pintarArea(); });
$("lugar").addEventListener("change", () => { const l = LUGARES[$("lugar").value]; if (l) mapa.fitBounds([[l.bbox[0], l.bbox[1]], [l.bbox[2], l.bbox[3]]], { padding: 40, duration: 600 }); pintarArea(); });
mapa.on("dragstart", () => { if ($("lugar").value) { $("lugar").value = ""; pintarArea(); } });

const vacio = { type: "FeatureCollection", features: [] };
mapa.on("load", () => {
  mapa.addSource("area", { type: "geojson", data: vacio });
  mapa.addSource("huellas", { type: "geojson", data: vacio });
  mapa.addSource("elegida", { type: "geojson", data: vacio });
  mapa.addLayer({ id: "huellas", type: "line", source: "huellas", paint: { "line-color": "#1c3328", "line-width": 0.8, "line-opacity": 0.35 } });
  mapa.addLayer({ id: "elegida-borde", type: "line", source: "elegida", paint: { "line-color": "#0f5636", "line-width": 2.5 } });
  mapa.addLayer({ id: "area", type: "line", source: "area", paint: { "line-color": "#c8941a", "line-width": 2, "line-dasharray": [2, 1.5] } });
  pintarArea();
});
const rect = (b) => ({ type: "Feature", geometry: { type: "Polygon", coordinates: [[[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]], [b[0], b[1]]]] }, properties: {} });
const huella = (e) => ({ type: "Feature", geometry: e.geometria || rect(e.bbox).geometry, properties: { clave: e.clave } });

// ---------- búsqueda
$("form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const prod = $("producto").value, bbox = areaActual();
  const p = registro.productos[prod];
  $("buscar").disabled = true;
  $("detalle").hidden = true; $("escenas").innerHTML = ""; $("resumen").innerHTML = "";
  quitarImagen();
  $("estado").innerHTML = Object.keys(p.fuentes).map((c) => "<div class=\"cat cargando\" id=\"st-" + c + "\"><span>" + esc(CAT[c].nombre) + " <span class=\"mono\">· " + esc(CAT[c].quien) + "</span></span><span class=\"mono\"></span></div>").join("");
  mapa.getSource("area").setData(rect(bbox));
  try {
    resultado = await B.buscar(prod, bbox, $("desde").value, $("hasta").value, {
      nubeMax: p.nubes ? Number($("nubes").value) : null, maximo: 150,
      alAvanzar: (c, info) => pintarEstado(c, info),
    });
    for (const [c, info] of Object.entries(resultado.porCatalogo)) pintarEstado(c, info);
    pintarResultado();
  } finally { $("buscar").disabled = false; }
});

function pintarEstado(c, info) {
  const el = $("st-" + c); if (!el) return;
  el.classList.remove("cargando");
  el.classList.toggle("error", !!info.error);
  el.lastElementChild.textContent = info.error ? info.error : (info.escenas ?? info.items) + " escenas · " + info.segundos + " s" + (info.truncado ? " · cortado" : "");
}

function pintarResultado() {
  const r = resultado, cats = Object.keys(r.porCatalogo);
  const activos = cats.filter((c) => r.porCatalogo[c].escenas > 0);
  mapa.getSource("huellas").setData({ type: "FeatureCollection", features: r.escenas.map(huella) });
  if (!r.escenas.length) { $("resumen").innerHTML = "<p>Ningún catálogo tiene escenas de este producto en esa área y esas fechas.</p>"; return; }
  // lo que vale saber: qué escenas le faltan a cada catálogo que sí respondió
  const faltan = activos.map((c) => [c, r.escenas.filter((e) => !e.copias.some((x) => x.catalogo === c)).length]).filter(([, n]) => n > 0);
  const abiertas = r.escenas.filter((e) => e.mejor.acceso === "abierto" || e.mejor.acceso === "firma-gratuita").length;
  let h = "<p><b>" + r.escenas.length + " escenas</b> distintas";
  if (activos.length > 1) h += ", " + r.escenas.filter((e) => e.copias.length === activos.length).length + " en los " + activos.length + " catálogos que tienen datos aquí";
  h += ". " + abiertas + " se bajan sin cuenta.</p>";
  if (faltan.length) h += "<p>" + faltan.map(([c, n]) => esc(CAT[c].nombre) + " no tiene " + n).join("; ") + ".</p>";
  $("resumen").innerHTML = h;
  const filas = r.escenas.slice(0, 120).map((e, i) => {
    const celdas = cats.map((c) => {
      const tiene = e.copias.some((x) => x.catalogo === c);
      return "<td><span class=\"punto " + (e.mejor.catalogo === c ? "mejor" : tiene ? "si" : "no") + "\" title=\"" + esc(CAT[c].nombre) + (tiene ? (e.mejor.catalogo === c ? ": la copia más fácil de bajar" : ": la tiene") : ": no la tiene") + "\"></span></td>";
    }).join("");
    const nube = e.nube == null ? "" : "<span class=\"mono\">" + Math.round(e.nube) + " %</span><span class=\"nube\" aria-hidden=\"true\"><span style=\"width:" + e.nube + "%\"></span></span>";
    const tile = registro.productos[e.producto].clave.por === "tile-dia" ? "<span class=\"tile\">" + esc(e.clave.split("_")[0]) + "</span>" : "";
    return "<tr data-i=\"" + i + "\" tabindex=\"0\" aria-selected=\"false\"><td><span class=\"mono\">" + e.fecha.slice(0, 10) + "</span>" + tile + " " + nube + "</td>" + celdas + "</tr>";
  }).join("");
  $("escenas").innerHTML = "<table><thead><tr><th>" + (registro.productos[r.producto].nubes ? "Fecha y nubes" : "Fecha") + "</th>" + cats.map((c) => "<th>" + esc(CAT[c].nombre.split(" ")[0]) + "</th>").join("") + "</tr></thead><tbody>" + filas + "</tbody></table>" +
    (r.escenas.length > 120 ? "<p class=\"mas\">Y " + (r.escenas.length - 120) + " más: acorta las fechas.</p>" : "") +
    "<p class=\"mas\"><span class=\"punto mejor\"></span> la copia más fácil de bajar · <span class=\"punto si\"></span> la tiene · <span class=\"punto no\"></span> no la tiene</p>";
  $("escenas").querySelectorAll("tbody tr").forEach((tr) => {
    const ir = () => elegir(Number(tr.dataset.i));
    tr.addEventListener("click", ir);
    tr.addEventListener("keydown", (k) => { if (k.key === "Enter" || k.key === " ") { k.preventDefault(); ir(); } });
  });
  const b = r.bbox; mapa.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: 60, duration: 500 });
  // de entrada, la escena menos nublada que cubre el centro del área (entre las 120 de la tabla)
  const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
  const cubre = (e) => !e.bbox || (e.bbox[0] <= cx && cx <= e.bbox[2] && e.bbox[1] <= cy && cy <= e.bbox[3]);
  let mejor = 0;
  // las que Planetary Computer puede pintar sobre el mapa llevan ventaja: se ve la imagen, no solo la huella
  const costo = (e) => (e.nube ?? 50) + (e.copias.some((c) => c.tilejson) ? 0 : 15);
  r.escenas.slice(0, 120).forEach((e, i) => { const m = r.escenas[mejor]; if (cubre(e) && (!cubre(m) || costo(e) < costo(m))) mejor = i; });
  elegir(mejor);
}

// ---------- una escena
function elegir(i) {
  elegida = resultado.escenas[i];
  copiaElegida = elegida.mejor;
  $("escenas").querySelectorAll("tbody tr").forEach((tr) => tr.setAttribute("aria-selected", String(Number(tr.dataset.i) === i)));
  mapa.getSource("elegida").setData({ type: "FeatureCollection", features: [huella(elegida)] });
  pintarDetalle();
  mostrarImagen();
}

function pintarDetalle() {
  const e = elegida, p = registro.productos[e.producto];
  const mini = (e.copias.find((c) => c.miniatura) || {}).miniatura;
  const f = p.fuentes[copiaElegida.catalogo];
  const marcadas = new Set(document.querySelectorAll(".bandas input:checked").length ? [...document.querySelectorAll(".bandas input:checked")].map((x) => x.value) : p.bandas_por_defecto);
  $("detalle").hidden = false;
  $("detalle").innerHTML =
    "<h2>" + esc(e.fecha.slice(0, 16).replace("T", " ")) + " UTC</h2>" +
    "<p class=\"mono\">" + esc(copiaElegida.id) + "</p>" +
    (mini ? "<img class=\"miniatura\" alt=\"Vista previa de la escena\" src=\"" + esc(mini) + "\" loading=\"lazy\">" : "") +
    "<p><b>Dónde está</b> (elige de cuál bajarla)</p><ul class=\"copias\" role=\"radiogroup\">" + e.copias.slice().sort((a, b) => registro.accesos[a.acceso].orden - registro.accesos[b.acceso].orden).map((c) =>
      "<li role=\"radio\" tabindex=\"0\" aria-checked=\"" + (c.catalogo === copiaElegida.catalogo) + "\" data-c=\"" + c.catalogo + "\"><input type=\"radio\" name=\"copia\" tabindex=\"-1\" " + (c.catalogo === copiaElegida.catalogo ? "checked" : "") + "><span><b>" + esc(CAT[c.catalogo].nombre) + "</b> <span class=\"mono\">" + esc(c.coleccion) + "</span></span><span class=\"acc " + c.acceso + "\">" + esc(registro.accesos[c.acceso].texto) + "</span></li>").join("") + "</ul>" +
    "<p><b>Bandas</b></p><div class=\"bandas\">" + Object.keys(f.bandas).map((b) => "<label><input type=\"checkbox\" value=\"" + b + "\" " + (marcadas.has(b) ? "checked" : "") + "> " + b + "</label>").join("") + "</div>" +
    "<p><b>Código para bajarla</b>, recortada al área, a un GeoTIFF:</p><pre><code id=\"codigo\"></code></pre>" +
    "<div class=\"acciones\"><button class=\"boton\" id=\"copiar\" type=\"button\">Copiar el código</button><button class=\"boton sec\" id=\"bajar\" type=\"button\">Guardar como .py</button></div>";
  $("detalle").querySelectorAll(".copias li").forEach((li) => {
    const ir = () => { copiaElegida = e.copias.find((c) => c.catalogo === li.dataset.c); pintarDetalle(); };
    li.addEventListener("click", ir);
    li.addEventListener("keydown", (k) => { if (k.key === "Enter" || k.key === " ") { k.preventDefault(); ir(); } });
  });
  $("detalle").querySelectorAll(".bandas input").forEach((x) => x.addEventListener("change", pintarCodigo));
  $("copiar").addEventListener("click", async () => { await navigator.clipboard.writeText($("codigo").textContent); $("copiar").textContent = "Copiado"; setTimeout(() => { $("copiar").textContent = "Copiar el código"; }, 1600); });
  $("bajar").addEventListener("click", () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([$("codigo").textContent], { type: "text/x-python" }));
    a.download = "bajar_" + copiaElegida.id.slice(0, 40) + ".py"; a.click(); URL.revokeObjectURL(a.href);
  });
  pintarCodigo();
}

function pintarCodigo() {
  const bandas = [...document.querySelectorAll(".bandas input:checked")].map((x) => x.value);
  if (!bandas.length) { $("codigo").textContent = "# elige al menos una banda"; return; }
  $("codigo").textContent = B.codigo(elegida.producto, copiaElegida.catalogo, copiaElegida.id, resultado.bbox, bandas);
}

// la imagen misma sobre el mapa, cuando Planetary Computer la puede pintar
function quitarImagen() { if (mapa.getLayer("imagen")) mapa.removeLayer("imagen"); if (mapa.getSource("imagen")) mapa.removeSource("imagen"); }
async function mostrarImagen() {
  quitarImagen();
  const c = elegida.copias.find((x) => x.tilejson);
  if (!c) return;
  try {
    const tj = await (await fetch(c.tilejson)).json();
    if (!tj.tiles) return;
    mapa.addSource("imagen", { type: "raster", tiles: tj.tiles, tileSize: 256, bounds: tj.bounds, minzoom: tj.minzoom || 0, maxzoom: tj.maxzoom || 18, attribution: "Imagen: Planetary Computer" });
    mapa.addLayer({ id: "imagen", type: "raster", source: "imagen", paint: { "raster-opacity": 0.92 } }, "huellas");
  } catch (e) { /* sin la imagen se queda la huella */ }
}

pintarArea();
