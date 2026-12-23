import { crear } from "./buscador.mjs";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const LUGARES = {
  bogota: { nombre: "Bogotá", bbox: [-74.2, 4.5, -73.98, 4.78] },
  manaos: { nombre: "Manaos", bbox: [-60.1, -3.2, -59.9, -3.0] },
  cdmx: { nombre: "Ciudad de México", bbox: [-99.25, 19.3, -99.05, 19.5] },
  lima: { nombre: "Lima", bbox: [-77.12, -12.15, -76.92, -11.95] },
  santiago: { nombre: "Santiago", bbox: [-70.75, -33.55, -70.55, -33.35] },
  quito: { nombre: "Quito", bbox: [-78.6, -0.32, -78.4, -0.1] },
  cali: { nombre: "Cali", bbox: [-76.6, 3.35, -76.45, 3.5] },
};
// para qué sirve cada producto, en una línea: quien llega nuevo no sabe qué es «L2A»
const PARA = {
  "sentinel-2-l2a": "Color real y bandas para vegetación y agua, cada 5 días, a 10 m. La más usada.",
  "landsat-c2-l2": "Desde 1982, a 30 m: para comparar con hace décadas.",
  "sentinel-1-rtc": "Radar: ve a través de las nubes, de día y de noche. Útil en el trópico lluvioso.",
  "cop-dem-glo-30": "Modelo de elevación del terreno a 30 m. No cambia con las fechas.",
  "cbers-4-wfi-16d": "Cubo de datos del INPE: mosaicos de 16 días del satélite chino-brasileño CBERS-4.",
};

const registro = await (await fetch("catalogos.json")).json();
const B = crear(registro);
const CAT = registro.catalogos;
let resultado = null, elegida = null, copiaElegida = null, vista = "galeria", areaFija = null;

// ---------- 1. qué
const prods = Object.entries(registro.productos);
for (const [k, p] of prods) $("producto").insertAdjacentHTML("beforeend", "<option value=\"" + k + "\">" + esc(p.nombre) + "</option>");
$("productos").innerHTML = prods.map(([k, p], i) => "<button type=\"button\" role=\"radio\" aria-checked=\"" + (i === 0) + "\" data-k=\"" + k + "\">" + esc(p.nombre.split(",")[0].split(" (")[0]) + "</button>").join("");
$("productos").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => {
  $("productos").querySelectorAll("button").forEach((x) => x.setAttribute("aria-checked", String(x === b)));
  $("producto").value = b.dataset.k; $("producto").dispatchEvent(new Event("change"));
}));
const ayudaProducto = () => { const k = $("producto").value; $("producto-ayuda").textContent = registro.productos[k].nombre + ". " + (PARA[k] || ""); };

// ---------- 3. cuándo
const hoy = new Date(), iso = (d) => d.toISOString().slice(0, 10), haceDias = (n) => iso(new Date(Date.now() - n * 864e5));
const RANGOS = [["Último mes", 30], ["3 meses", 90], ["Un año", 365]];
$("rangos").innerHTML = RANGOS.map(([t, n], i) => "<button type=\"button\" data-n=\"" + n + "\" aria-pressed=\"" + (i === 1) + "\">" + t + "</button>").join("");
$("rangos").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => {
  $("rangos").querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
  $("desde").value = haceDias(Number(b.dataset.n)); $("hasta").value = iso(hoy);
}));
$("hasta").value = iso(hoy); $("desde").value = haceDias(90);
$("nubes").addEventListener("input", () => { $("nubes-v").textContent = $("nubes").value + " %"; });
$("producto").addEventListener("change", () => {
  const p = registro.productos[$("producto").value];
  $("nubes-caja").hidden = !p.nubes; $("despejadas").parentElement.hidden = !p.nubes;
  if ($("producto").value === "cop-dem-glo-30") { $("desde").value = "2000-01-01"; $("hasta").value = iso(hoy); }
  ayudaProducto();
});
ayudaProducto();

// ---------- mapa
const mapa = new maplibregl.Map({ container: "mapa", style: "https://tiles.openfreemap.org/styles/positron", center: [-74.09, 4.64], zoom: 10.3, dragRotate: false, attributionControl: { compact: true } });
mapa.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
const r4 = (x) => Math.round(x * 10000) / 10000;
const areaActual = () => {
  if (areaFija) return areaFija;
  const b = mapa.getBounds();
  return [r4(Math.max(b.getWest(), -180)), r4(Math.max(b.getSouth(), -90)), r4(Math.min(b.getEast(), 180)), r4(Math.min(b.getNorth(), 90))];
};
const kmLado = (a) => { const lat = (a[1] + a[3]) / 2 * Math.PI / 180; return [Math.abs(a[2] - a[0]) * 111.32 * Math.cos(lat), Math.abs(a[3] - a[1]) * 110.57]; };
const pintarArea = () => {
  const a = areaActual(), [x, y] = kmLado(a);
  $("area").textContent = (areaFija ? "" : "la vista del mapa, ") + Math.round(x) + " × " + Math.round(y) + " km";
  $("area").title = a.join(", ");
  if (mapa.getSource("area")) mapa.getSource("area").setData(areaFija ? rect(areaFija) : vacio);
};
const fijarArea = (bbox, volar = true) => {
  areaFija = bbox.map(r4);
  if (volar) mapa.fitBounds([[bbox[0], bbox[1]], [bbox[2], bbox[3]]], { padding: 50, duration: 700 });
  pintarArea();
};
mapa.on("moveend", () => { if (!areaFija) pintarArea(); });

// ---------- 2. dónde: lugares de ejemplo, buscador de lugares y rectángulo dibujado
$("lugares").innerHTML = Object.entries(LUGARES).map(([k, l]) => "<button type=\"button\" data-k=\"" + k + "\"><span class=\"geo\">" + esc(l.nombre) + "</span></button>").join("");
$("lugares").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => { $("lugar").value = ""; fijarArea(LUGARES[b.dataset.k].bbox); marcarChip(b); }));
const marcarChip = (b) => $("lugares").querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));

let tBusca = null;
$("lugar-q").addEventListener("input", () => {
  clearTimeout(tBusca);
  const q = $("lugar-q").value.trim();
  if (q.length < 3) { $("lugar-lista").hidden = true; return; }
  tBusca = setTimeout(async () => {
    try {
      // Photon (Komoot) sobre OpenStreetMap: sin llave, con CORS; se le pide sesgo hacia el centro del mapa
      const c = mapa.getCenter();
      const r = await (await fetch("https://photon.komoot.io/api/?limit=6&q=" + encodeURIComponent(q) + "&lat=" + c.lat.toFixed(2) + "&lon=" + c.lng.toFixed(2))).json();
      const fs = (r.features || []).filter((f) => f.geometry);
      $("lugar-lista").innerHTML = fs.length ? fs.map((f, i) => {
        const p = f.properties, sub = [p.state, p.country].filter(Boolean).join(", ");
        return "<li role=\"option\" tabindex=\"0\" data-i=\"" + i + "\"><b>" + esc(p.name || q) + "</b> <span>" + esc(sub) + "</span></li>";
      }).join("") : "<li class=\"nada\">Sin resultados</li>";
      $("lugar-lista").hidden = false;
      $("lugar-lista").querySelectorAll("li[data-i]").forEach((li) => {
        const ir = () => {
          const f = fs[Number(li.dataset.i)], e = f.properties.extent;
          const [lon, lat] = f.geometry.coordinates;
          // un punto (un pueblo, una cumbre) se vuelve un cuadro de unos 12 km; un municipio grande se recorta a 1,5°
          let bb = e ? [e[0], e[3], e[2], e[1]] : [lon - 0.055, lat - 0.055, lon + 0.055, lat + 0.055];
          if (bb[2] - bb[0] > 1.5 || bb[3] - bb[1] > 1.5) bb = [lon - 0.75, lat - 0.75, lon + 0.75, lat + 0.75];
          if (bb[2] - bb[0] < 0.02) bb = [lon - 0.055, lat - 0.055, lon + 0.055, lat + 0.055];
          $("lugar-q").value = f.properties.name || q; $("lugar-lista").hidden = true; marcarChip(null);
          fijarArea(bb);
        };
        li.addEventListener("click", ir);
        li.addEventListener("keydown", (k) => { if (k.key === "Enter") ir(); });
      });
    } catch { $("lugar-lista").innerHTML = "<li class=\"nada\">El buscador de lugares no respondió: mueve el mapa o dibuja el área</li>"; $("lugar-lista").hidden = false; }
  }, 350);
});

let dibujando = null;
$("dibujar").addEventListener("click", () => {
  dibujando = { a: null };
  mapa.getCanvas().style.cursor = "crosshair";
  avisoMapa("Toca una esquina del área y luego la esquina opuesta");
});
mapa.on("click", (ev) => {
  if (!dibujando) return;
  const p = [ev.lngLat.lng, ev.lngLat.lat];
  if (!dibujando.a) { dibujando.a = p; avisoMapa("Ahora la esquina opuesta"); return; }
  const a = dibujando.a; dibujando = null; mapa.getCanvas().style.cursor = ""; avisoMapa(null);
  marcarChip(null); fijarArea([Math.min(a[0], p[0]), Math.min(a[1], p[1]), Math.max(a[0], p[0]), Math.max(a[1], p[1])], false);
});
mapa.on("mousemove", (ev) => {
  if (!dibujando || !dibujando.a) return;
  const a = dibujando.a, p = [ev.lngLat.lng, ev.lngLat.lat];
  mapa.getSource("area").setData(rect([Math.min(a[0], p[0]), Math.min(a[1], p[1]), Math.max(a[0], p[0]), Math.max(a[1], p[1])]));
});
function avisoMapa(t) { $("aviso-mapa").hidden = !t; $("aviso-mapa").textContent = t || ""; }

const vacio = { type: "FeatureCollection", features: [] };
const VERDE = "#0f5636", OCRE = "#c8941a", GRIS = "#8a8f86";
mapa.on("load", () => {
  mapa.addSource("area", { type: "geojson", data: vacio });
  mapa.addSource("huellas", { type: "geojson", data: vacio });
  mapa.addSource("elegida", { type: "geojson", data: vacio });
  mapa.addSource("encima", { type: "geojson", data: vacio });
  // las huellas se tiñen por nubes: verde despejada, ocre a medias, gris nublada
  const color = ["case", ["==", ["get", "nube"], -1], "#1c3328", ["<", ["get", "nube"], 20], VERDE, ["<", ["get", "nube"], 60], OCRE, GRIS];
  mapa.addLayer({ id: "huellas-relleno", type: "fill", source: "huellas", paint: { "fill-color": color, "fill-opacity": 0 } });
  mapa.addLayer({ id: "huellas", type: "line", source: "huellas", paint: { "line-color": color, "line-width": 1, "line-opacity": 0.55 } });
  mapa.addLayer({ id: "encima", type: "line", source: "encima", paint: { "line-color": "#2f6e78", "line-width": 2.5, "line-dasharray": [1, 1] } });
  mapa.addLayer({ id: "elegida-borde", type: "line", source: "elegida", paint: { "line-color": VERDE, "line-width": 3 } });
  mapa.addLayer({ id: "area", type: "line", source: "area", paint: { "line-color": OCRE, "line-width": 2.2, "line-dasharray": [2, 1.5] } });
  pintarArea();
  mapa.on("click", "huellas-relleno", (ev) => {
    if (dibujando || !resultado) return;
    // de las escenas bajo el dedo, la menos nublada
    const claves = new Set(ev.features.map((f) => f.properties.clave));
    const cand = visibles().filter(({ e }) => claves.has(e.clave)).sort((a, b) => (a.e.nube ?? 99) - (b.e.nube ?? 99));
    if (cand.length) elegir(cand[0].i, true);
  });
  mapa.on("mouseenter", "huellas-relleno", () => { if (!dibujando) mapa.getCanvas().style.cursor = "pointer"; });
  mapa.on("mouseleave", "huellas-relleno", () => { if (!dibujando) mapa.getCanvas().style.cursor = ""; });
});
const rect = (b) => ({ type: "Feature", geometry: { type: "Polygon", coordinates: [[[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]], [b[0], b[1]]]] }, properties: {} });
const huella = (e) => ({ type: "Feature", geometry: e.geometria || rect(e.bbox).geometry, properties: { clave: e.clave, nube: e.nube == null ? -1 : e.nube } });

// cuánto del área cubre la escena (por cajas: aproximado, y por eso se dice «≈»)
function cobertura(e, a) {
  if (!e.bbox) return null;
  const w = Math.max(0, Math.min(e.bbox[2], a[2]) - Math.max(e.bbox[0], a[0])), h = Math.max(0, Math.min(e.bbox[3], a[3]) - Math.max(e.bbox[1], a[1]));
  return Math.round(100 * w * h / ((a[2] - a[0]) * (a[3] - a[1])));
}
const miniaturaDe = (e) => (e.copias.find((c) => c.miniatura && c.catalogo === "earth-search") || e.copias.find((c) => c.miniatura) || {}).miniatura;
const extraDe = (e) => Object.assign({}, ...e.copias.map((c) => Object.fromEntries(Object.entries(c.extra || {}).filter(([, v]) => v != null))));

// ---------- búsqueda
$("form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const prod = $("producto").value, bbox = areaActual();
  const p = registro.productos[prod];
  $("buscar").disabled = true; $("buscar").textContent = "Buscando…";
  $("detalle").hidden = true; $("escenas").innerHTML = ""; $("resumen").innerHTML = ""; $("linea").hidden = true; $("vistas").hidden = true;
  quitarImagen();
  $("estado").innerHTML = "<p class=\"titulo-estado\">Preguntando a cada catálogo</p>" + Object.keys(p.fuentes).map((c) => "<div class=\"cat cargando\" id=\"st-" + c + "\"><span>" + esc(CAT[c].nombre) + " <span class=\"quien\">· " + esc(CAT[c].quien) + "</span></span><span class=\"mono\"></span></div>").join("");
  if (!areaFija) mapa.getSource("area").setData(rect(bbox));
  try {
    resultado = await B.buscar(prod, bbox, $("desde").value, $("hasta").value, {
      nubeMax: p.nubes ? Number($("nubes").value) : null, maximo: 150,
      alAvanzar: (c, info) => pintarEstado(c, info),
    });
    for (const [c, info] of Object.entries(resultado.porCatalogo)) pintarEstado(c, info);
    pintarResultado();
  } finally { $("buscar").disabled = false; $("buscar").textContent = "Buscar otra vez"; }
});

function pintarEstado(c, info) {
  const el = $("st-" + c); if (!el) return;
  el.classList.remove("cargando");
  el.classList.toggle("error", !!info.error);
  el.lastElementChild.textContent = info.error ? info.error : (info.escenas ?? info.items) + " escenas · " + info.segundos + " s" + (info.truncado ? " · cortado" : "");
}

const visibles = () => resultado.escenas.slice(0, 150).map((e, i) => ({ e, i })).filter(({ e }) => !$("despejadas").checked || (e.nube ?? 0) < 20);

function pintarResultado() {
  const r = resultado, cats = Object.keys(r.porCatalogo);
  const activos = cats.filter((c) => r.porCatalogo[c].escenas > 0);
  mapa.getSource("huellas").setData({ type: "FeatureCollection", features: r.escenas.map(huella) });
  if (!r.escenas.length) { $("resumen").innerHTML = "<p class=\"vacio\">Ningún catálogo tiene escenas de este producto en esa área y esas fechas. Prueba un rango más largo o sube el límite de nubes.</p>"; return; }
  const faltan = activos.map((c) => [c, r.escenas.filter((e) => !e.copias.some((x) => x.catalogo === c)).length]).filter(([, n]) => n > 0);
  const abiertas = r.escenas.filter((e) => e.mejor.acceso === "abierto" || e.mejor.acceso === "firma-gratuita").length;
  const desp = r.escenas.filter((e) => e.nube != null && e.nube < 20).length;
  const cifras = [[r.escenas.length, "escenas distintas"], [abiertas, "se bajan sin cuenta"]];
  if (registro.productos[r.producto].nubes) cifras.push([desp, "con menos de 20 % de nubes"]);
  let h = "<div class=\"cifras\">" + cifras.map(([n, t]) => "<div><b>" + n + "</b><span>" + t + "</span></div>").join("") + "</div>";
  if (faltan.length) h += "<p class=\"faltan\"><b>Lo que no verías buscando en uno solo:</b> " + faltan.map(([c, n]) => esc(CAT[c].nombre) + " no tiene " + n).join("; ") + ".</p>";
  $("resumen").innerHTML = h;
  pintarLinea();
  $("vistas").hidden = false;
  pintarEscenas();
  pintarLeyenda();
  const b = r.bbox; mapa.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: 60, duration: 500 });
  // de entrada, la menos nublada que cubre el centro; las que se pueden pintar sobre el mapa llevan ventaja
  const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
  const cubre = (e) => !e.bbox || (e.bbox[0] <= cx && cx <= e.bbox[2] && e.bbox[1] <= cy && cy <= e.bbox[3]);
  const costo = (e) => (e.nube ?? 50) + (e.copias.some((c) => c.tilejson) ? 0 : 15) + (cubre(e) ? 0 : 1000);
  let mejor = 0;
  r.escenas.slice(0, 150).forEach((e, i) => { if (costo(e) < costo(r.escenas[mejor])) mejor = i; });
  elegir(mejor, false);
}

// la línea de tiempo: cada punto es una escena; abajo las despejadas. Responde «¿cuándo hubo días claros?»
function pintarLinea() {
  const r = resultado, conNube = registro.productos[r.producto].nubes;
  const t0 = Date.parse(r.desde), t1 = Date.parse(r.hasta) + 864e5, W = 392, H = conNube ? 92 : 46, x = (t) => 8 + (W - 16) * (t - t0) / (t1 - t0);
  const y = (n) => conNube ? 10 + (H - 30) * ((n ?? 50) / 100) : H / 2 - 6;
  const meses = []; const d = new Date(r.desde); d.setDate(1); d.setMonth(d.getMonth() + 1);
  while (d.getTime() < t1) { meses.push(d.getTime()); d.setMonth(d.getMonth() + (t1 - t0 > 400 * 864e5 ? 6 : t1 - t0 > 120 * 864e5 ? 2 : 1)); }
  const NOMBRE = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  let s = "<svg viewBox=\"0 0 " + W + " " + H + "\" role=\"img\" aria-label=\"Escenas en el tiempo" + (conNube ? ", más abajo, menos nubes" : "") + "\">";
  if (conNube) s += "<rect x=\"0\" y=\"" + (y(20) ) + "\" width=\"" + W + "\" height=\"" + (H - 20 - y(20)) + "\" class=\"banda-clara\"/><text x=\"" + (W - 4) + "\" y=\"" + (H - 24) + "\" text-anchor=\"end\" class=\"rot\">menos de 20 % de nubes</text>";
  for (const m of meses) { const md = new Date(m); s += "<line x1=\"" + x(m) + "\" x2=\"" + x(m) + "\" y1=\"4\" y2=\"" + (H - 16) + "\" class=\"mes\"/><text x=\"" + (x(m) + 2) + "\" y=\"" + (H - 4) + "\" class=\"rot\">" + NOMBRE[md.getMonth()] + (md.getMonth() === 0 ? " " + md.getFullYear() : "") + "</text>"; }
  r.escenas.slice(0, 150).forEach((e, i) => {
    const c = e.nube == null ? "#1c3328" : e.nube < 20 ? VERDE : e.nube < 60 ? OCRE : GRIS;
    s += "<circle data-i=\"" + i + "\" cx=\"" + x(Date.parse(e.fecha)).toFixed(1) + "\" cy=\"" + y(e.nube).toFixed(1) + "\" r=\"" + (3 + e.copias.length) + "\" fill=\"" + c + "\" fill-opacity=\".75\"><title>" + e.fecha.slice(0, 10) + (e.nube == null ? "" : " · " + Math.round(e.nube) + " % nubes") + " · en " + e.copias.length + " catálogo" + (e.copias.length > 1 ? "s" : "") + "</title></circle>";
  });
  s += "</svg>";
  $("linea").innerHTML = "<p class=\"titulo-linea\">Cuándo pasó el satélite" + (conNube ? " <span>· más abajo, más despejada; más grande, en más catálogos</span>" : "") + "</p>" + s;
  $("linea").hidden = false;
  $("linea").querySelectorAll("circle").forEach((c) => c.addEventListener("click", () => elegir(Number(c.dataset.i), true)));
}

function pintarEscenas() {
  const r = resultado, cats = Object.keys(r.porCatalogo), v = visibles();
  if (!v.length) { $("escenas").innerHTML = "<p class=\"vacio\">Ninguna con menos de 20 % de nubes en esas fechas.</p>"; return; }
  if (vista === "galeria") {
    $("escenas").innerHTML = "<div class=\"galeria\">" + v.slice(0, 60).map(({ e, i }) => {
      const mini = miniaturaDe(e), cob = cobertura(e, r.bbox), x = extraDe(e);
      return "<button class=\"tarjeta\" data-i=\"" + i + "\" aria-pressed=\"false\">" +
        (mini ? "<img loading=\"lazy\" crossorigin=\"anonymous\" alt=\"\" src=\"" + esc(mini) + "\" onerror=\"this.replaceWith(Object.assign(document.createElement('span'),{className:'sin-mini',textContent:'Sin vista previa'}))\">" : "<span class=\"sin-mini\">Sin vista previa en el catálogo</span>") +
        "<span class=\"t-fecha mono\">" + e.fecha.slice(0, 10) + "</span>" +
        "<span class=\"t-datos\">" + (e.nube == null ? "" : nubeChip(e.nube)) + (cob == null ? "" : "<span class=\"mono\">≈" + Math.min(cob, 100) + " % del área</span>") + "</span>" +
        "<span class=\"t-cats\">" + cats.map((c) => { const t = e.copias.some((y) => y.catalogo === c); return "<i class=\"" + (e.mejor.catalogo === c ? "mejor" : t ? "si" : "no") + "\" title=\"" + esc(CAT[c].nombre) + (t ? "" : ": no la tiene") + "\">" + esc(CAT[c].nombre.split(" ")[0].slice(0, 5)) + "</i>"; }).join("") + "</span>" +
        (x.plataforma ? "<span class=\"t-plat\">" + esc(x.plataforma) + "</span>" : "") + "</button>";
    }).join("") + "</div>" + (v.length > 60 ? "<p class=\"mas\">Y " + (v.length - 60) + " más: acorta las fechas o marca «solo despejadas».</p>" : "");
    $("escenas").querySelectorAll(".tarjeta").forEach((t) => {
      t.addEventListener("click", () => elegir(Number(t.dataset.i), true));
      t.addEventListener("mouseenter", () => resaltar(Number(t.dataset.i)));
      t.addEventListener("mouseleave", () => resaltar(null));
    });
  } else {
    const filas = v.map(({ e, i }) => {
      const celdas = cats.map((c) => { const tiene = e.copias.some((x) => x.catalogo === c); return "<td><span class=\"punto " + (e.mejor.catalogo === c ? "mejor" : tiene ? "si" : "no") + "\" title=\"" + esc(CAT[c].nombre) + (tiene ? (e.mejor.catalogo === c ? ": la copia más fácil de bajar" : ": la tiene") : ": no la tiene") + "\"></span></td>"; }).join("");
      const tile = registro.productos[e.producto].clave.por === "tile-dia" ? "<span class=\"tile\">" + esc(e.clave.split("_")[0]) + "</span>" : "";
      return "<tr data-i=\"" + i + "\" tabindex=\"0\" aria-selected=\"false\"><td><span class=\"mono\">" + e.fecha.slice(0, 10) + "</span>" + tile + " " + (e.nube == null ? "" : nubeChip(e.nube)) + "</td>" + celdas + "</tr>";
    }).join("");
    $("escenas").innerHTML = "<table><thead><tr><th>Fecha</th>" + cats.map((c) => "<th>" + esc(CAT[c].nombre.split(" ")[0]) + "</th>").join("") + "</tr></thead><tbody>" + filas + "</tbody></table>" +
      "<p class=\"mas\"><span class=\"punto mejor\"></span> la copia más fácil de bajar · <span class=\"punto si\"></span> la tiene · <span class=\"punto no\"></span> no la tiene</p>";
    $("escenas").querySelectorAll("tbody tr").forEach((tr) => {
      const ir = () => elegir(Number(tr.dataset.i), true);
      tr.addEventListener("click", ir);
      tr.addEventListener("keydown", (k) => { if (k.key === "Enter" || k.key === " ") { k.preventDefault(); ir(); } });
      tr.addEventListener("mouseenter", () => resaltar(Number(tr.dataset.i)));
      tr.addEventListener("mouseleave", () => resaltar(null));
    });
  }
  marcarElegida();
}
const nubeChip = (n) => "<span class=\"nubechip " + (n < 20 ? "clara" : n < 60 ? "media" : "nublada") + "\">" + Math.round(n) + " % nubes</span>";
function resaltar(i) { if (mapa.getSource("encima")) mapa.getSource("encima").setData(i == null ? vacio : { type: "FeatureCollection", features: [huella(resultado.escenas[i])] }); }
for (const [id, v] of [["v-galeria", "galeria"], ["v-tabla", "tabla"]]) $(id).addEventListener("click", () => { vista = v; $("v-galeria").setAttribute("aria-selected", String(v === "galeria")); $("v-tabla").setAttribute("aria-selected", String(v === "tabla")); pintarEscenas(); });
$("despejadas").addEventListener("change", pintarEscenas);

function pintarLeyenda() {
  const conNube = registro.productos[resultado.producto].nubes;
  $("leyenda").innerHTML = (conNube ? "<p><i style=\"background:" + VERDE + "\"></i> menos de 20 % de nubes</p><p><i style=\"background:" + OCRE + "\"></i> 20 a 60 %</p><p><i style=\"background:" + GRIS + "\"></i> más nublada</p>" : "<p><i style=\"background:#1c3328\"></i> huella de una escena</p>") + "<p><i class=\"raya\"></i> tu área</p><p class=\"chica\">Toca una huella para ver esa escena</p>";
  $("leyenda").hidden = false;
}

// ---------- una escena
function marcarElegida() {
  const i = resultado.escenas.indexOf(elegida);
  $("escenas").querySelectorAll("[data-i]").forEach((el) => { const on = Number(el.dataset.i) === i; el.setAttribute(el.tagName === "TR" ? "aria-selected" : "aria-pressed", String(on)); });
  $("linea").querySelectorAll("circle").forEach((c) => c.classList.toggle("on", Number(c.dataset.i) === i));
}
function elegir(i, desplazar) {
  elegida = resultado.escenas[i];
  copiaElegida = elegida.mejor;
  marcarElegida();
  mapa.getSource("elegida").setData({ type: "FeatureCollection", features: [huella(elegida)] });
  pintarDetalle();
  mostrarImagen();
  if (desplazar) $("detalle").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
}

function pintarDetalle() {
  const e = elegida, p = registro.productos[e.producto], r = resultado;
  const mini = miniaturaDe(e), x = extraDe(e), cob = cobertura(e, r.bbox);
  const f = p.fuentes[copiaElegida.catalogo];
  const marcadas = new Set(document.querySelectorAll(".bandas input:checked").length ? [...document.querySelectorAll(".bandas input:checked")].map((y) => y.value) : p.bandas_por_defecto);
  const ficha = [
    ["Fecha y hora", e.fecha.slice(0, 16).replace("T", " ") + " UTC"],
    ["Satélite", x.plataforma],
    ["Nubes", e.nube == null ? null : Math.round(e.nube) + " %" + (x.nubeTierra != null ? " (" + Math.round(x.nubeTierra) + " % sobre tierra)" : "")],
    ["Cubre tu área", cob == null ? null : "≈" + Math.min(cob, 100) + " %"],
    ["Píxeles sin dato", x.sinDatos != null ? Math.round(x.sinDatos) + " % de la tesela" : null],
    ["Altura del sol", x.sol != null ? Math.round(x.sol) + "°" : null],
    ["Tesela", p.clave.por === "tile-dia" ? e.clave.split("_")[0] : x.wrs ? "WRS " + x.wrs : null],
    ["Modo radar", x.modo ? x.modo + (x.polarizaciones ? " · " + x.polarizaciones.join("+") : "") : null],
    ["Resolución", p.resolucion_m + " m"],
    ["Catálogos que la tienen", e.copias.length + " de " + Object.keys(r.porCatalogo).length],
  ].filter(([, v]) => v != null);
  const pinta = e.copias.some((c) => c.tilejson);
  $("detalle").hidden = false;
  $("detalle").innerHTML =
    "<h2>La escena del " + esc(fechaLarga(e.fecha)) + "</h2>" +
    (mini ? "<a class=\"mini-caja\" href=\"" + esc(mini) + "\" target=\"_blank\" rel=\"noopener\"><img class=\"miniatura\" crossorigin=\"anonymous\" alt=\"Vista previa de la escena del " + esc(e.fecha.slice(0, 10)) + "\" src=\"" + esc(mini) + "\"></a>" : "") +
    "<p class=\"nota-mapa\">" + (pinta ? "En el mapa: la imagen completa, servida por Planetary Computer." : e.copias.some((c) => c.extra && c.extra.marco && c.miniatura) ? "En el mapa: la miniatura del catálogo puesta en su tesela. Es una vista previa de baja resolución; la imagen completa se baja con el código." : "Este catálogo no trae una vista que se pueda poner en el mapa: ves su huella.") + "</p>" +
    (pinta || e.copias.some((c) => c.extra && c.extra.marco && c.miniatura) ? "<label class=\"opacidad\">Transparencia de la imagen <input type=\"range\" id=\"opacidad\" min=\"0\" max=\"100\" value=\"90\"></label>" : "") + "<dl class=\"ficha\">" + ficha.map(([k, v]) => "<dt>" + esc(k) + "</dt><dd>" + esc(v) + "</dd>").join("") + "</dl>" +
    "<h3>Dónde está y cómo se baja</h3><ul class=\"copias\" role=\"radiogroup\">" + e.copias.slice().sort((a, b) => registro.accesos[a.acceso].orden - registro.accesos[b.acceso].orden).map((c) =>
      "<li role=\"radio\" tabindex=\"0\" aria-checked=\"" + (c.catalogo === copiaElegida.catalogo) + "\" data-c=\"" + c.catalogo + "\"><input type=\"radio\" name=\"copia\" tabindex=\"-1\" " + (c.catalogo === copiaElegida.catalogo ? "checked" : "") + "><span><b>" + esc(CAT[c.catalogo].nombre) + "</b> <span class=\"quien\">" + esc(CAT[c.catalogo].quien) + "</span></span><span class=\"acc " + c.acceso + "\">" + esc(registro.accesos[c.acceso].texto) + (c.catalogo === e.mejor.catalogo ? " · la más fácil" : "") + "</span><span class=\"id mono\">" + esc(c.id) + "</span></li>").join("") + "</ul>" +
    "<h3>Bandas</h3><div class=\"bandas\">" + Object.keys(f.bandas).map((b) => "<label><input type=\"checkbox\" value=\"" + b + "\" " + (marcadas.has(b) ? "checked" : "") + "> " + b + "</label>").join("") + "</div>" +
    "<h3>Código para bajarla</h3><p class=\"ayuda\">Recortada a tu área, a un GeoTIFF. Pégalo en un cuaderno o guárdalo como <span class=\"mono\">.py</span>.</p><pre><code id=\"codigo\"></code></pre>" +
    "<div class=\"acciones\"><button class=\"boton\" id=\"copiar\" type=\"button\">Copiar el código</button><button class=\"boton sec\" id=\"bajar\" type=\"button\">Guardar como .py</button></div>";
  $("detalle").querySelectorAll(".copias li").forEach((li) => {
    const ir = () => { copiaElegida = e.copias.find((c) => c.catalogo === li.dataset.c); pintarDetalle(); };
    li.addEventListener("click", ir);
    li.addEventListener("keydown", (k) => { if (k.key === "Enter" || k.key === " ") { k.preventDefault(); ir(); } });
  });
  $("detalle").querySelectorAll(".bandas input").forEach((y) => y.addEventListener("change", pintarCodigo));
  if ($("opacidad")) $("opacidad").addEventListener("input", () => { for (const id of ["imagen", "miniatura"]) if (mapa.getLayer(id)) mapa.setPaintProperty(id, "raster-opacity", Number($("opacidad").value) / 100); });
  $("copiar").addEventListener("click", async () => { await navigator.clipboard.writeText($("codigo").textContent); $("copiar").textContent = "Copiado"; setTimeout(() => { $("copiar").textContent = "Copiar el código"; }, 1600); });
  $("bajar").addEventListener("click", () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([$("codigo").textContent], { type: "text/x-python" }));
    a.download = "bajar_" + copiaElegida.id.slice(0, 40) + ".py"; a.click(); URL.revokeObjectURL(a.href);
  });
  pintarCodigo();
}
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const fechaLarga = (f) => { const d = new Date(f); return d.getUTCDate() + " de " + MESES[d.getUTCMonth()] + " de " + d.getUTCFullYear(); };

function pintarCodigo() {
  const bandas = [...document.querySelectorAll(".bandas input:checked")].map((x) => x.value);
  if (!bandas.length) { $("codigo").textContent = "# elige al menos una banda"; return; }
  $("codigo").textContent = B.codigo(elegida.producto, copiaElegida.catalogo, copiaElegida.id, resultado.bbox, bandas);
}

// UTM (WGS84) a grados: para poner la miniatura en las cuatro esquinas reales de su tesela
function utmAGrados(epsg, E, N) {
  const zona = epsg % 100, sur = epsg > 32700, a = 6378137, f = 1 / 298.257223563, k0 = 0.9996;
  const e2 = f * (2 - f), ep2 = e2 / (1 - e2), x = E - 500000, y = sur ? N - 10000000 : N;
  const M = y / k0, mu = M / (a * (1 - e2 / 4 - 3 * e2 * e2 / 64 - 5 * e2 ** 3 / 256));
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const p1 = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu) + (21 * e1 * e1 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu) + (151 * e1 ** 3 / 96) * Math.sin(6 * mu);
  const C1 = ep2 * Math.cos(p1) ** 2, T1 = Math.tan(p1) ** 2, N1 = a / Math.sqrt(1 - e2 * Math.sin(p1) ** 2);
  const R1 = a * (1 - e2) / (1 - e2 * Math.sin(p1) ** 2) ** 1.5, D = x / (N1 * k0);
  const lat = p1 - (N1 * Math.tan(p1) / R1) * (D * D / 2 - (5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * ep2) * D ** 4 / 24 + (61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * ep2 - 3 * C1 * C1) * D ** 6 / 720);
  const lon = (D - (1 + 2 * T1 + C1) * D ** 3 / 6 + (5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * ep2 + 24 * T1 * T1) * D ** 5 / 120) / Math.cos(p1);
  return [(zona - 1) * 6 - 180 + 3 + lon * 180 / Math.PI, lat * 180 / Math.PI];
}

// la imagen misma sobre el mapa: los mosaicos de Planetary Computer si la escena está allá; si no, la miniatura del
// catálogo puesta en las esquinas de su tesela (vista previa, no los píxeles de verdad)
function quitarImagen() { for (const id of ["imagen", "miniatura"]) { if (mapa.getLayer(id)) mapa.removeLayer(id); if (mapa.getSource(id)) mapa.removeSource(id); } }
function ponerMiniatura() {
  const c = elegida.copias.find((x) => x.miniatura && x.extra && x.extra.marco);
  if (!c) return false;
  const { epsg, bbox: m } = c.extra.marco;
  const esq = [[m[0], m[3]], [m[2], m[3]], [m[2], m[1]], [m[0], m[1]]].map(([E, N]) => utmAGrados(epsg, E, N));
  mapa.addSource("miniatura", { type: "image", url: c.miniatura, coordinates: esq });
  mapa.addLayer({ id: "miniatura", type: "raster", source: "miniatura", paint: { "raster-opacity": 0.9, "raster-fade-duration": 0 } }, "huellas-relleno");
  return true;
}
async function mostrarImagen() {
  quitarImagen();
  const c = elegida.copias.find((x) => x.tilejson);
  if (!c) { ponerMiniatura(); return; }
  try {
    const tj = await (await fetch(c.tilejson)).json();
    if (!tj.tiles) return;
    quitarImagen();
    mapa.addSource("imagen", { type: "raster", tiles: tj.tiles, tileSize: 256, bounds: tj.bounds, minzoom: tj.minzoom || 0, maxzoom: tj.maxzoom || 18, attribution: "Imagen: Planetary Computer" });
    mapa.addLayer({ id: "imagen", type: "raster", source: "imagen", paint: { "raster-opacity": 0.95 } }, "huellas-relleno");
  } catch (e) { /* sin la imagen se queda la huella */ }
}

// se llega con un enlace: ?lugar=cali busca solo
const q = new URLSearchParams(location.search);
if (q.get("lugar") && LUGARES[q.get("lugar")]) { fijarArea(LUGARES[q.get("lugar")].bbox, false); mapa.once("load", () => $("form").requestSubmit()); }
pintarArea();
