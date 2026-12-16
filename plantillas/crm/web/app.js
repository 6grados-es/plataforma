(() => {
  const CFG = window.CRM || {}, app = document.getElementById("app");
  const PRUEBA = !CFG.url;
  const sb = PRUEBA ? null : window.supabase.createClient(CFG.url, CFG.clave, { auth: { flowType: "pkce" } });

  const ESTADOS = {
    sin_contactar: "Sin contactar", no_responde: "No responde", cogida: "Ha cogido la llamada",
    mensaje: "Mensaje enviado", cliente: "Cliente", descartado: "Descartado",
  };
  const CONTACTADO = ["no_responde", "cogida", "mensaje"];
  const hoy = () => new Date().toLocaleDateString("sv");
  const VISTAS = [
    ["hoy", "Para hoy", (c) => c.seguimiento && c.seguimiento <= hoy()],
    ["sin", "Sin contactar", (c) => c.estado === "sin_contactar"],
    ["contactados", "Contactados", (c) => CONTACTADO.includes(c.estado)],
    ["clientes", "Clientes", (c) => c.estado === "cliente"],
    ["descartados", "Descartados", (c) => c.estado === "descartado"],
    ["todos", "Todos", () => true],
  ];
  const S = { clientes: [], vista: null, busca: "", abierto: null, ficha: null, correo: "", tope: 100 };

  // ---------- utilidades ----------
  const $ = (tag, attrs, ...hijos) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
      else if (k in e && k !== "list" && k !== "type") e[k] = v;
      else e.setAttribute(k, v === true ? "" : v);
    }
    e.append(...hijos.flat().filter((h) => h != null && h !== false));
    return e;
  };
  const llano = (t) => String(t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const cifras = (t) => String(t ?? "").replace(/\D/g, "");
  const mas = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString("sv"); };
  const fecha = (iso) => {
    const d = new Date(iso.length === 10 ? iso + "T12:00" : iso), k = d.toLocaleDateString("sv");
    if (k === hoy()) return "hoy"; if (k === mas(1)) return "mañana"; if (k === mas(-1)) return "ayer";
    return d.toLocaleDateString("es-ES", { day: "numeric", month: "short", ...(d.getFullYear() !== new Date().getFullYear() && { year: "numeric" }) });
  };
  let reloj;
  const aviso = (t) => {
    document.querySelector(".aviso")?.remove();
    document.body.append($("div", { className: "aviso", role: "status" }, t));
    clearTimeout(reloj); reloj = setTimeout(() => document.querySelector(".aviso")?.remove(), 5000);
  };
  async function pide(fn, args = {}) {
    if (PRUEBA) return window.CRM_PRUEBA[fn](args);
    const { data, error } = await sb.rpc(fn, args);
    if (error) { const e = new Error(error.message); e.permiso = /sin_permiso|permission denied/.test(error.message); throw e; }
    return data;
  }

  // ---------- entrada ----------
  const marca = () => $("div", { className: "marca" },
    CFG.logo && $("img", { src: CFG.logo, alt: "" }), $("strong", {}, CFG.negocio || "Clientes"));

  function pintaEntrada(mensaje) { // mensaje: vacío la primera vez
    app.className = "entrada";
    app.replaceChildren($("section", {}, marca(), $("h1", {}, "Tus clientes"),
      mensaje && $("p", { className: "error" }, mensaje),
      $("button", { className: "principal", onclick: entrar }, "Entrar con Google")));
  }
  async function entrar() {
    const { error } = await sb.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: location.origin + location.pathname, queryParams: { prompt: "select_account" } },
    });
    if (error) pintaEntrada("No se ha podido abrir Google. Prueba otra vez.");
  }
  async function salir(mensaje) { await sb.auth.signOut({ scope: "local" }); pintaEntrada(mensaje); }

  async function cargar() {
    try { S.clientes = await pide("crm_lista"); }
    catch (e) {
      if (e.permiso) return salir(`${S.correo || "Esa cuenta"} no tiene permiso para entrar.`);
      app.className = "entrada";
      return app.replaceChildren($("section", {}, marca(), $("p", { className: "error" }, "No se han podido cargar los clientes."),
        $("button", { className: "principal", onclick: cargar }, "Probar otra vez")));
    }
    if (!S.vista) S.vista = S.clientes.some(VISTAS[0][2]) ? "hoy" : "sin";
    pintaTodo();
  }

  // ---------- pantalla ----------
  let lista, pestanas, panel;
  function pintaTodo() {
    app.className = "crm";
    lista = $("div", { className: "lista" }); pestanas = $("nav", { className: "pestanas" }); panel = $("section", { className: "ficha" });
    app.replaceChildren(...[
      $("header", {}, marca(),
        $("div", { className: "acciones" },
          $("button", { onclick: importar }, "Importar"),
          !PRUEBA && $("button", { onclick: () => salir() }, "Salir"))),
      PRUEBA && $("p", { className: "prueba" }, "Datos inventados: falta conectar la base (config.js)"),
      $("div", { className: "cuerpo" },
        $("section", { className: "izquierda" },
          $("input", { type: "search", placeholder: "Buscar por nombre o teléfono", value: S.busca, "aria-label": "Buscar",
            oninput: (e) => { S.busca = e.target.value; S.tope = 100; pintaLista(); } }),
          pestanas, lista),
        panel)].filter(Boolean));
    pintaLista(); pintaFicha();
  }

  function visibles() {
    const q = llano(S.busca).trim(), n = cifras(S.busca);
    if (q) return S.clientes.filter((c) => llano(c.nombre + " " + c.correo).includes(q) || (n.length > 2 && cifras(c.telefono).includes(n)));
    const r = S.clientes.filter(VISTAS.find((v) => v[0] === S.vista)[2]);
    return S.vista === "hoy" ? r.sort((a, b) => a.seguimiento.localeCompare(b.seguimiento)) : r;
  }

  function pintaLista() {
    pestanas.replaceChildren(...VISTAS.map(([k, t, f]) => $("button", {
      className: !S.busca && S.vista === k ? "activa" : "",
      onclick: () => { S.vista = k; S.busca = ""; S.tope = 100; app.querySelector("input[type=search]").value = ""; pintaLista(); lista.scrollTop = 0; },
    }, t, $("span", {}, String(S.clientes.filter(f).length)))));
    const v = visibles();
    lista.replaceChildren(...v.slice(0, S.tope).map((c) => $("button", {
      className: "fila" + (c.id === S.abierto ? " abierta" : ""), onclick: () => abrir(c.id),
    },
      $("i", { className: "punto " + c.estado }),
      $("span", { className: "quien" }, $("strong", {}, c.nombre || c.telefono || c.correo), $("small", {}, c.comentario || c.telefono || c.correo)),
      $("span", { className: "cuando" }, $("small", {}, ESTADOS[c.estado]),
        c.seguimiento && $("b", { className: c.seguimiento <= hoy() ? "toca" : "" }, fecha(c.seguimiento))))));
    if (v.length > S.tope) lista.append($("button", { className: "mas", onclick: () => { S.tope += 200; pintaLista(); } }, `Ver más (${v.length - S.tope})`));
    if (!v.length) lista.append($("p", { className: "vacio" }, !S.clientes.length ? "Aún no hay clientes. Pulsa Importar." : S.busca ? "Nadie con ese nombre o teléfono." : S.vista === "hoy" ? "Nada para hoy. Sigue con «Sin contactar»." : "Nadie por aquí."));
  }

  async function abrir(id) {
    S.abierto = id; S.ficha = null; pintaLista(); pintaFicha();
    if (id == null) return;
    try { const f = await pide("crm_ficha", { p_id: id }); if (S.abierto === id) { S.ficha = f; pintaFicha(true); } }
    catch (e) { e.permiso ? salir("Vuelve a entrar.") : aviso("No se ha podido abrir su historial."); }
  }

  // Se pinta al momento y se guarda por detrás; si falla, vuelve a como estaba.
  async function apuntar(cambio, args) {
    const c = S.clientes.find((x) => x.id === S.abierto), antes = { ...c };
    Object.assign(c, cambio); pintaLista(); pintaFicha(true);
    try {
      const f = await pide("crm_apuntar", { p_id: c.id, ...args });
      Object.assign(c, f.cliente); pintaLista();
      if (S.abierto === c.id) { S.ficha = f; pintaFicha(true); }
      return true;
    } catch (e) {
      Object.assign(c, antes); pintaLista(); if (S.abierto === c.id) pintaFicha(true);
      e.permiso ? salir("Vuelve a entrar.") : aviso("No se ha guardado. Prueba otra vez.");
      return false;
    }
  }

  function pintaFicha(conserva) {
    const c = S.clientes.find((x) => x.id === S.abierto);
    app.classList.toggle("con-ficha", !!c);
    if (!c) return panel.replaceChildren($("p", { className: "vacio" }, "Elige un cliente de la lista."));
    const escrito = conserva ? panel.querySelector("textarea")?.value || "" : "", foco = conserva && document.activeElement?.tagName === "TEXTAREA";
    const boton = (e) => $("button", {
      className: "estado " + e + (c.estado === e ? " activa" : ""),
      onclick: () => apuntar({ estado: e, ...(e === "descartado" && { seguimiento: null }) }, { p_estado: e }),
    }, ESTADOS[e]);
    const dia = (t, d) => $("button", { className: c.seguimiento === d ? "activa" : "", onclick: () => apuntar({ seguimiento: d }, { p_seguimiento: d }) }, t);
    const texto = $("textarea", { placeholder: "¿Qué te ha dicho?", rows: 3, value: escrito, "aria-label": "Comentario" });
    const guardar = async () => {
      const t = texto.value.trim(); if (!t) return texto.focus();
      texto.value = ""; const id = c.id;
      if (!await apuntar({ comentario: t }, { p_comentario: t }) && S.abierto === id) panel.querySelector("textarea").value = t;
    };
    const visible = visibles(), i = visible.findIndex((x) => x.id === c.id), sig = visible[i + 1];
    panel.replaceChildren(...[
      $("div", { className: "cabeza" },
        $("button", { className: "volver", onclick: () => abrir(null) }, "← Lista"),
        sig && $("button", { className: "siguiente", onclick: () => abrir(sig.id) }, "Siguiente →")),
      $("h1", {}, c.nombre || "Sin nombre"),
      $("div", { className: "contacto" },
        c.telefono && $("a", { className: "principal", href: "tel:" + c.telefono.replace(/[^\d+]/g, "") }, "Llamar · " + c.telefono),
        c.correo && $("span", {}, c.correo)),
      $("h2", {}, "Contactado"), $("div", { className: "botones" }, CONTACTADO.map(boton)),
      $("h2", {}, "Cómo ha quedado"), $("div", { className: "botones" }, ["cliente", "descartado", "sin_contactar"].map(boton)),
      $("h2", {}, "Seguimiento" + (c.seguimiento ? " · " + fecha(c.seguimiento) : "")),
      $("div", { className: "botones" }, dia("Mañana", mas(1)), dia("En 3 días", mas(3)), dia("En una semana", mas(7)),
        $("input", { type: "date", value: c.seguimiento || "", "aria-label": "Día de seguimiento",
          onchange: (e) => e.target.value && e.target.value >= "2000" && apuntar({ seguimiento: e.target.value }, { p_seguimiento: e.target.value }) }),
        c.seguimiento && $("button", { onclick: () => apuntar({ seguimiento: null }, { p_quitar_seguimiento: true }) }, "Quitar")),
      $("h2", {}, "Comentario"), texto,
      $("button", { className: "principal", onclick: guardar }, "Guardar comentario"),
      S.ficha && S.ficha.cliente.id === c.id && $("div", {},
        S.ficha.historial.length > 0 && $("h2", {}, "Lo que ha pasado"),
        $("ol", { className: "historial" }, S.ficha.historial.map((h) => $("li", { className: h.tipo },
          $("small", {}, fecha(h.cuando)),
          $("span", {}, h.tipo === "estado" ? ESTADOS[h.texto] : h.tipo === "comentario" ? h.texto : h.texto ? "Seguimiento: " + fecha(h.texto) : "Seguimiento quitado")))),
        Object.keys(S.ficha.datos).length > 0 && $("details", {}, $("summary", {}, "Más datos"),
          $("dl", {}, Object.entries(S.ficha.datos).flatMap(([k, v]) => [$("dt", {}, k), $("dd", {}, String(v))]))))].filter(Boolean));
    if (foco) { const t = panel.querySelector("textarea"); t.focus(); t.setSelectionRange(t.value.length, t.value.length); }
    if (!conserva) { panel.scrollTop = 0; }
  }

  // ---------- importar (CSV o JSON; todo se lee en el navegador) ----------
  function leeCsv(t) {
    t = t.replace(/^﻿/, "");
    const m = t.match(/^sep=(.)\r?\n/i); if (m) t = t.slice(m[0].length);
    const una = t.split(/\r?\n/, 1)[0];
    const sep = m ? m[1] : [";", "\t", ","].sort((a, b) => una.split(b).length - una.split(a).length)[0];
    const filas = []; let fila = [], campo = "", dentro = false;
    for (let i = 0; i < t.length; i++) {
      const x = t[i];
      if (dentro) { if (x !== '"') campo += x; else if (t[i + 1] === '"') { campo += '"'; i++; } else dentro = false; }
      else if (x === '"' && !campo) dentro = true;
      else if (x === sep) { fila.push(campo); campo = ""; }
      else if (x === "\n") { fila.push(campo.replace(/\r$/, "")); filas.push(fila); fila = []; campo = ""; }
      else campo += x;
    }
    if (campo || fila.length) { fila.push(campo.replace(/\r$/, "")); filas.push(fila); }
    const llenas = filas.filter((f) => f.some((x) => x.trim())), cab = (llenas.shift() || []).map((x, i) => x.trim() || "Columna " + (i + 1));
    return { cab, filas: llenas.map((f) => Object.fromEntries(cab.map((k, i) => [k, (f[i] ?? "").trim()]))) };
  }
  async function leeArchivo(a) {
    const b = await a.arrayBuffer(); let t;
    try { t = new TextDecoder("utf-8", { fatal: true }).decode(b); } catch { t = new TextDecoder("windows-1252").decode(b); }
    if (!/\.json$/i.test(a.name)) return leeCsv(t);
    const filas = JSON.parse(t); if (!Array.isArray(filas)) throw 0;
    return { cab: [...new Set(filas.flatMap(Object.keys))], filas };
  }
  const ADIVINA = {
    nombre: /^(nombre|cliente|name|razon social|nombre completo|nombre y apellidos)/, apellidos: /^(apellido|last ?name|surname)/,
    telefono: /(movil|telefono|tlf|tel\b|phone|whatsapp|celular)/, correo: /(correo|e-?mail|mail)/,
  };
  function importar() {
    const caja = $("dialog", { className: "importar", onclose: () => caja.remove() });
    const pinta = (...h) => caja.replaceChildren($("h1", {}, "Importar clientes"), ...h, $("button", { onclick: () => caja.close() }, "Cerrar"));
    const elegir = async (e) => {
      let d; try { d = await leeArchivo(e.target.files[0]); } catch { d = null; }
      if (!d || !d.filas.length) return pinta($("p", { className: "error" }, "No se ha podido leer. En Excel: Guardar como › CSV."), entrada());
      const sel = {};
      const campo = (k, t) => {
        const puesto = d.cab.find((x) => ADIVINA[k].test(llano(x)));
        sel[k] = $("select", {}, $("option", { value: "" }, "Ninguna"), d.cab.map((x) => $("option", { value: x, selected: x === puesto }, x)));
        return $("label", {}, t, sel[k]);
      };
      const campos = [campo("nombre", "Nombre"), campo("apellidos", "Apellidos"), campo("telefono", "Teléfono"), campo("correo", "Correo")];
      const boton = $("button", { className: "principal", onclick: async () => {
        const u = Object.fromEntries(Object.entries(sel).map(([k, s]) => [k, s.value])), usados = Object.values(u), val = (f, k) => String(u[k] ? f[u[k]] ?? "" : "").trim();
        const filas = d.filas.map((f) => ({
          nombre: [val(f, "nombre"), val(f, "apellidos")].filter(Boolean).join(" "), telefono: val(f, "telefono"), correo: val(f, "correo"),
          datos: Object.fromEntries(Object.entries(f).filter(([k, v]) => !usados.includes(k) && String(v ?? "").trim())),
        }));
        boton.disabled = true; const r = { nuevos: 0, repetidos: 0, vacios: 0 };
        try {
          for (let i = 0; i < filas.length; i += 300) {
            boton.textContent = `Importando ${Math.min(i + 300, filas.length)} de ${filas.length}`;
            const p = await pide("crm_importar", { p_filas: filas.slice(i, i + 300) }); for (const k in r) r[k] += p[k];
          }
        } catch { pinta($("p", { className: "error" }, `Se ha cortado con ${r.nuevos} metidos. Repítelo: los que ya están no se duplican.`)); return cargar(); }
        pinta($("p", {}, `Clientes nuevos: ${r.nuevos}` + (r.repetidos ? ` · repetidos, sin meter: ${r.repetidos}` : "") + (r.vacios ? ` · filas vacías: ${r.vacios}` : "")));
        S.vista = "sin"; cargar();
      } }, `Importar ${d.filas.length} clientes`);
      pinta($("p", {}, "Qué columna es cada cosa. Las demás se guardan en «Más datos»."), $("div", { className: "campos" }, campos), boton);
    };
    const entrada = () => $("input", { type: "file", accept: ".csv,.txt,.json", "aria-label": "Archivo", onchange: elegir });
    pinta($("p", {}, "Elige el archivo CSV. Desde Excel: Guardar como › CSV."), entrada());
    document.body.append(caja); caja.showModal();
  }

  // ---------- arranque ----------
  (async () => {
    document.title = "Clientes · " + (CFG.negocio || "");
    if (PRUEBA) return cargar();
    const fallo = new URLSearchParams(location.search).get("error_description");
    const { data } = await sb.auth.getSession();
    if (location.search || location.hash) history.replaceState(null, "", location.pathname);
    if (!data.session) return pintaEntrada(fallo && "Google no ha dejado entrar. Prueba otra vez.");
    S.correo = data.session.user.email; cargar();
  })();
})();
