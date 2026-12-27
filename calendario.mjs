// calendario.mjs — la pestaña «Calendario»: tu Google Calendar, para verlo y cambiarlo desde aquí. Sin dependencias.
// Se enciende con `pantallas.calendario` en datos.js.
//
// Hace falta una vez: un cliente OAuth de Google «Aplicación web» (gratis, en console.cloud.google.com, con «Google Calendar API»
// activada) que tenga como dirección de vuelta http://localhost:4700/api/calendario/vuelta. Su id y su secreto van en un archivo de
// tu carpeta de configuración, nunca en esta carpeta:
//   ~/.config/plataforma/google-calendario.json   { "id": "….apps.googleusercontent.com", "secreto": "…" }
// Vale también el archivo que descarga Google tal cual. Después, «Conectar» en la pestaña y das permiso en Google. El permiso se
// guarda en ~/.config/plataforma/calendario/ y solo sirve para leer tus calendarios y cambiar sus eventos.
//
// RUTAS
//   GET  /api/calendario/estado        si está conectado y con qué cuenta
//   GET  /api/calendario/conectar      lleva a Google a dar permiso      GET /api/calendario/vuelta   la vuelta de Google
//   GET  /api/calendario/lista         tus calendarios, con su nombre y su color de Google
//   GET  /api/calendario?dia=AAAA-MM-DD&vista=dia|semana&cals=id,id      los eventos
//   POST /api/calendario/cambiar       { accion: crear | mover | renombrar | borrar, … }
//   POST /api/calendario/desconectar   borra el permiso de este ordenador
//
// Si en este ordenador ya hay otra herramienta conectada a tu Google Calendar, se puede usar su permiso en vez de «Conectar». En
// ajustes.json: "calendario_fijo": { "permiso": "<json con client_id, client_secret y refresh_token>", "cuenta": "tu@correo.com",
//   "calendarios": [{ "id": "…", "nombre": "…", "color": "#4285f4", "principal": true, "marcado": true }, …] }
// Los calendarios se dicen a mano porque ese permiso puede no dejar pedir la lista: sale cada uno que se pueda leer. Como el permiso
// es de otra herramienta, desde aquí ni se conecta otro ni se desconecta.
//
// Se escribe siempre con sendUpdates=none: Google no manda correos a los invitados.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

// Los 11 colores que se le pueden poner a una cita, con los tonos que enseña hoy Google Calendar (su API devuelve los antiguos).
const COLOR_CITA = { 1: '#7986cb', 2: '#33b679', 3: '#8e24aa', 4: '#e67c73', 5: '#f6bf26', 6: '#f4511e', 7: '#039be5', 8: '#616161', 9: '#3f51b5', 10: '#0b8043', 11: '#d50000' };
// Y los 24 de los calendarios: el que da la API (antiguo) → el que se ve en la web de Google Calendar.
const COLOR_CAL = { '#ac725e': '#795548', '#d06b64': '#e67c73', '#f83a22': '#d50000', '#fa573c': '#f4511e', '#ff7537': '#ef6c00', '#ffad46': '#f09300', '#42d692': '#009688', '#16a765': '#0b8043',
  '#7bd148': '#7cb342', '#b3dc6c': '#c0ca33', '#fbe983': '#e4c441', '#fad165': '#f6bf26', '#92e1c0': '#33b679', '#9fe1e7': '#039be5', '#9fc6e7': '#4285f4', '#4986e7': '#3f51b5',
  '#9a9cff': '#7986cb', '#b99aff': '#b39ddb', '#c2c2c2': '#616161', '#cabdbf': '#a79b8e', '#cca6ac': '#ad1457', '#f691b2': '#d81b60', '#cd74e6': '#8e24aa', '#a47ae2': '#9e69af' };
const colorCal = c => { const x = String(c || '').toLowerCase(); return COLOR_CAL[x] || (/^#[0-9a-f]{6}$/.test(x) ? x : '#8a8f99'); };

const RUTA = '/api/calendario';
const P_EVENTOS = 'https://www.googleapis.com/auth/calendar.events';
const P_LISTA = 'https://www.googleapis.com/auth/calendar.calendarlist.readonly';
const GOOGLE = { autorizar: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', api: 'https://www.googleapis.com/calendar/v3' };
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

function err(status, mensaje, extra) { return Object.assign(new Error(mensaje), { status, extra }); }

function crearCalendario(opciones = {}) {
  if (typeof opciones.usuario !== 'function') throw new Error('calendario: falta usuario(req), la función que da el correo de quien ha entrado');
  const G = Object.assign({}, GOOGLE, opciones.google);   // solo para las pruebas con un Google falso
  const ZONA = opciones.zona || 'Europe/Madrid';
  const CARPETA = opciones.carpeta || path.join(os.homedir(), '.calendario-intranet');
  const BASES = (opciones.urls || ['http://localhost:4710']).filter(Boolean).map(u => new URL(u).origin);
  const VOLVER = opciones.volverA || '/#calendario';
  const cliente = () => {
    if (FIJO) { const p = delFijo(); return p && p.client_id ? { id: p.client_id, secreto: p.client_secret } : null; }
    const c = typeof opciones.cliente === 'function' ? opciones.cliente() : { id: process.env.GOOGLE_CLIENT_ID, secreto: process.env.GOOGLE_CLIENT_SECRET };
    return c && c.id && c.secreto ? c : null;
  };

  // ---------- el permiso de cada persona: un archivo por correo, en su carpeta, fuera del proyecto ----------
  const memoria = new Map();    // correo → { acceso, caduca, pidiendo, lista, listaEn }
  const inicios = new Map();    // state → { correo, base, hasta }
  const archivo = correo => path.join(CARPETA, crypto.createHash('sha256').update(correo).digest('hex').slice(0, 32) + '.json');
  const de = correo => { if (!memoria.has(correo)) memoria.set(correo, {}); return memoria.get(correo); };
  const FIJO = opciones.fijo || null;
  function delFijo() { try { return JSON.parse(fs.readFileSync(FIJO.permiso.replace(/^~(?=[/\\])/, os.homedir()), 'utf8')); } catch { return null; } }
  function permiso(correo) {
    if (FIJO) { const p = delFijo(); return p && p.refresh_token ? { cuenta: FIJO.cuenta || null, refresh_token: p.refresh_token } : null; }
    try { const p = JSON.parse(fs.readFileSync(archivo(correo), 'utf8')); return p.correo === correo && p.refresh_token ? p : null; } catch { return null; }
  }
  function guardar(correo, datos) {
    fs.mkdirSync(CARPETA, { recursive: true, mode: 0o700 });
    const f = archivo(correo), tmp = f + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(Object.assign({ correo }, datos)), { mode: 0o600 });
    fs.renameSync(tmp, f);
    memoria.delete(correo);
  }
  function olvidar(correo) { fs.rmSync(archivo(correo), { force: true }); memoria.delete(correo); }

  async function pedirToken(campos) {
    const c = cliente(); if (!c) throw err(503, 'Falta el cliente de Google (google-calendario.json)', { configurar: true });
    let r;
    try { r = await fetch(G.token, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: c.id, client_secret: c.secreto, ...campos }), signal: AbortSignal.timeout(15000) }); }
    catch { throw err(502, 'Google no responde. Prueba otra vez en un momento.'); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) {
      if (j.error === 'invalid_grant') throw err(409, 'El permiso de Google ha caducado. Conéctalo otra vez.', { conectar: true });
      throw err(502, 'Google no dio acceso: ' + (j.error_description || j.error || r.status));
    }
    return j;
  }
  function acceso(correo) {
    const m = de(correo);
    if (m.acceso && Date.now() < m.caduca) return Promise.resolve(m.acceso);
    if (!m.pidiendo) {   // varias lecturas a la vez piden un solo token
      const p = permiso(correo);
      if (!p) return Promise.reject(cliente() ? err(409, 'Conecta tu Google Calendar.', { conectar: true }) : err(503, 'Falta el cliente de Google (google-calendario.json)', { configurar: true }));
      m.pidiendo = pedirToken({ refresh_token: p.refresh_token, grant_type: 'refresh_token' })
        .then(j => { m.acceso = j.access_token; m.caduca = Date.now() + ((j.expires_in || 3600) - 120) * 1000; return m.acceso; })
        .finally(() => { m.pidiendo = null; });
    }
    return m.pidiendo;
  }
  async function google(correo, metodo, ruta, cuerpo) {
    const t = await acceso(correo);
    let r;
    try { r = await fetch(G.api + ruta, { method: metodo, headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: cuerpo ? JSON.stringify(cuerpo) : undefined, signal: AbortSignal.timeout(15000) }); }
    catch { throw err(502, 'Google no responde. Prueba otra vez en un momento.'); }
    if (r.status === 204) return {};
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) { de(correo).acceso = null; throw err(409, 'El permiso de Google ya no vale. Conéctalo otra vez.', { conectar: true }); }
    if (!r.ok) throw err(r.status === 404 || r.status === 410 ? 404 : 502, r.status === 404 || r.status === 410 ? 'Ese evento ya no está en Google Calendar.' : `Google ${r.status}: ${j.error?.message || 'error'}`);
    return j;
  }
  async function todas(correo, ruta, q) {   // todas las páginas
    let items = [], pag = '';
    do {
      const p = new URLSearchParams(q); if (pag) p.set('pageToken', pag);
      const j = await google(correo, 'GET', `${ruta}?${p}`);
      items = items.concat(j.items || []); pag = j.nextPageToken || '';
    } while (pag && items.length < 5000);
    return items;
  }

  // ---------- calendarios y eventos ----------
  // Se prueba cada uno y salen los que se leen; el papel (`accessRole`) dice si además se puede escribir en él. Si alguno no ha
  // contestado (sin red, por ejemplo), la lista vale un minuto y se vuelve a probar.
  async function calendariosFijos(correo) {
    await acceso(correo);   // sin permiso, que se diga aquí y no como una lista vacía
    let entera = true;
    const mira = await Promise.all((FIJO.calendarios || []).map(async c => {
      const dato = escribe => ({ id: c.id, nombre: c.nombre || c.id, color: colorCal(c.color), principal: !!c.principal, marcado: !!(c.marcado || c.principal), escribe });
      try { const papel = (await google(correo, 'GET', `/calendars/${encodeURIComponent(c.id)}/events?maxResults=1&fields=accessRole`)).accessRole; return dato(papel === 'owner' || papel === 'writer'); }
      catch (e) { if (e.status !== 404 && !/^Google 40[34]/.test(e.message)) entera = false; return c.marcado || c.principal ? dato(false) : null; }
    }));
    const x = de(correo); x.lista = mira.filter(Boolean); x.listaEn = Date.now(); x.entera = entera;
    return x.lista;
  }
  async function calendarios(correo) {
    const m = de(correo);
    if (m.lista && Date.now() - m.listaEn < (FIJO && m.entera ? 6 * 3600000 : FIJO ? 60000 : 10 * 60000)) return m.lista;
    if (FIJO) return calendariosFijos(correo);
    const items = await todas(correo, '/users/me/calendarList', { maxResults: '250' });
    const lista = items.filter(c => !c.deleted && !c.hidden).map(c => ({ id: c.id, nombre: c.summaryOverride || c.summary || c.id, color: colorCal(c.backgroundColor),
      principal: !!c.primary, marcado: !!(c.primary || c.selected), escribe: c.accessRole === 'owner' || c.accessRole === 'writer' }))
      .sort((a, b) => b.principal - a.principal || b.escribe - a.escribe || a.nombre.localeCompare(b.nombre, 'es'));
    const x = de(correo); x.lista = lista; x.listaEn = Date.now();
    return lista;
  }
  // Se puede cambiar si el calendario se puede escribir y el evento es suyo, o si quien lo organiza deja cambiarlo a los invitados.
  function sePuede(e, cal, lista) {
    if (!cal || !cal.escribe || (e.eventType && e.eventType !== 'default')) return false;
    return !!(e.organizer?.self || e.guestsCanModify || lista.some(c => c.escribe && c.id === e.organizer?.email));
  }
  function normal(e, cal, lista) {
    return { id: e.id, calId: cal.id, cals: [cal.id], titulo: e.summary || (e.visibility === 'private' || !e.organizer ? 'Ocupado' : '(sin título)'), inicio: e.start?.dateTime || e.start?.date, fin: e.end?.dateTime || e.end?.date,
      todoElDia: !e.start?.dateTime, editable: sePuede(e, cal, lista), organizador: e.organizer?.displayName || e.organizer?.email || null, invitados: (e.attendees || []).filter(a => !a.self && !a.resource).length, repite: !!e.recurringEventId,
      color: COLOR_CITA[e.colorId] || null, respuesta: ((e.attendees || []).find(a => a.self) || {}).responseStatus || null };
  }
  const hoy = () => new Intl.DateTimeFormat('en-CA', { timeZone: ZONA }).format(new Date());
  const masDias = (f, n) => { const d = new Date(f + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const desfase = instante => new Intl.DateTimeFormat('en', { timeZone: ZONA, timeZoneName: 'longOffset' }).formatToParts(new Date(instante)).find(p => p.type === 'timeZoneName').value.replace('GMT', '') || '+00:00';

  async function leer(correo, { dia, vista, cals } = {}) {
    dia = FECHA.test(dia || '') && !Number.isNaN(Date.parse(dia)) ? dia : hoy();
    let desde = dia, n = 1;
    if (vista === 'semana') { desde = masDias(dia, -((new Date(dia + 'T12:00:00Z').getUTCDay() + 6) % 7)); n = 7; }
    const hasta = masDias(desde, n), lista = await calendarios(correo);
    const ids = typeof cals === 'string' ? cals.split(',') : null;
    const pedidos = lista.filter(c => ids ? ids.includes(c.id) : c.marcado).slice(0, 30);
    const q = { timeMin: `${desde}T00:00:00${desfase(desde + 'T00:00:00Z')}`, timeMax: `${hasta}T00:00:00${desfase(hasta + 'T00:00:00Z')}`, singleEvents: 'true', orderBy: 'startTime', maxResults: '2500' };
    const fallos = []; let ultimo = null;
    const leidos = await Promise.all(pedidos.map(c => todas(correo, `/calendars/${encodeURIComponent(c.id)}/events`, q)
      .then(items => ({ c, items }), e => { if (e.extra) throw e; ultimo = e; fallos.push(c.nombre); return { c, items: [] }; })));
    if (pedidos.length && fallos.length === pedidos.length) throw ultimo;
    const eventos = [], vistos = new Map(), porHora = new Map();
    for (const { c, items } of leidos) for (const e of items) {
      if (e.status === 'cancelled' || !e.start) continue;
      const x = normal(e, c, lista), clave = (e.iCalUID || e.id) + '|' + x.inicio;
      // Apuntada a mano en dos calendarios (mismo nombre y misma hora de empezar): Google las da como citas distintas, y es una.
      // Las que no tienen nombre no se juntan: dos «Ocupado» a la vez son de dos personas.
      const igual = e.summary ? e.summary.trim().toLowerCase() + '|' + Date.parse(x.inicio) + '|' + x.todoElDia : null, otra = igual && porHora.get(igual);
      const ya = vistos.get(clave) || (otra && !otra.cals.includes(c.id) ? otra : null);
      if (!ya) { vistos.set(clave, x); if (igual && !otra) porHora.set(igual, x); eventos.push(x); continue; }
      // La misma cita en dos calendarios sale una vez, y se cambia desde el que se deje.
      const cs = ya.cals.concat(c.id);
      if (!ya.editable && x.editable) Object.assign(ya, x);
      ya.cals = cs;
    }
    eventos.sort((a, b) => Date.parse(a.inicio) - Date.parse(b.inicio));
    return { hoy: hoy(), dia, desde, hasta: masDias(hasta, -1), eventos, fallos };
  }

  async function cambiar(correo, b = {}) {
    const q = '?sendUpdates=none', lista = await calendarios(correo);
    const fecha = s => typeof s === 'string' && /T/.test(s) && !Number.isNaN(Date.parse(s));
    const horas = () => { if (!fecha(b.inicio) || !fecha(b.fin) || Date.parse(b.fin) <= Date.parse(b.inicio)) throw err(400, 'hora no válida'); return { start: { dateTime: b.inicio, timeZone: ZONA }, end: { dateTime: b.fin, timeZone: ZONA } }; };
    const titulo = () => { const t = String(b.titulo || '').trim(); if (!t) throw err(400, 'falta el nombre'); return t.slice(0, 500); };
    if (b.accion === 'crear') {
      const cal = lista.find(c => c.principal); if (!cal) throw err(400, 'no encuentro tu calendario principal');
      const cuerpo = { summary: titulo(), ...horas() }, sitio = `/calendars/${encodeURIComponent(cal.id)}/events`;
      // Lo que sale de la caja de Inicio trae su id (captura.mjs): Google no deja crearla dos veces, y si ya estaba es esa.
      if (/^cap[0-9a-f]{40}$/.test(b.idPropio || '')) cuerpo.id = b.idPropio;
      let e; try { e = await google(correo, 'POST', sitio + q, cuerpo); } catch (x) { if (!cuerpo.id || !/^Google 409/.test(x.message)) throw x; e = await google(correo, 'GET', sitio + '/' + cuerpo.id); }
      return { evento: normal(e, cal, lista) };
    }
    if (!['mover', 'renombrar', 'borrar'].includes(b.accion)) throw err(400, 'acción no válida');
    let cal = lista.find(c => c.id === b.calId);
    if (!cal || typeof b.id !== 'string' || !/^[\w-]+$/.test(b.id)) throw err(400, 'evento no válido');
    const ruta = c => `/calendars/${encodeURIComponent(c.id)}/events/${encodeURIComponent(b.id)}`;
    const e = await google(correo, 'GET', ruta(cal));
    if (!sePuede(e, cal, lista)) throw err(403, `«${e.summary || 'Evento'}» lo organiza ${e.organizer?.displayName || e.organizer?.email || 'otra persona'}: no se puede cambiar desde aquí`);
    if (b.sinInvitados && (e.attendees || []).some(a => !a.self && !a.resource)) throw err(403, `«${e.summary || 'Evento'}» tiene invitados: muévela tú en tu plataforma o en Google Calendar`);
    if (!e.organizer?.self && !e.guestsCanModify) cal = lista.find(c => c.escribe && c.id === e.organizer.email);
    if (b.accion === 'borrar') { await google(correo, 'DELETE', ruta(cal) + q); return { borrado: b.id }; }
    const cuerpo = b.accion === 'mover' ? horas() : { summary: titulo() };
    return { evento: normal(await google(correo, 'PATCH', ruta(cal) + q, cuerpo), cal, lista) };
  }

  // ---------- conectar con Google ----------
  function conectar(correo, base) {
    const c = cliente(); if (!c) throw err(503, 'Falta el cliente de Google (google-calendario.json)', { configurar: true });
    for (const [k, v] of inicios) if (v.hasta < Date.now()) inicios.delete(k);
    const state = crypto.randomBytes(24).toString('base64url');
    inicios.set(state, { correo, base, hasta: Date.now() + 10 * 60000 });
    return G.autorizar + '?' + new URLSearchParams({ client_id: c.id, redirect_uri: base + RUTA + '/vuelta', response_type: 'code', scope: P_EVENTOS + ' ' + P_LISTA, access_type: 'offline', prompt: 'consent', state });
  }
  async function vuelta(correo, base, p) {
    const i = inicios.get(p.get('state') || ''); inicios.delete(p.get('state') || '');
    if (!i || i.hasta < Date.now() || i.correo !== correo || i.base !== base) throw err(400, 'La conexión ha caducado. Pulsa «Conectar» otra vez.');
    if (p.get('error') || !p.get('code')) throw err(400, p.get('error') === 'access_denied' ? 'No has dado permiso, así que no se ha conectado nada.' : 'Google no ha dado permiso (' + (p.get('error') || 'sin código') + ').');
    const t = await pedirToken({ code: p.get('code'), grant_type: 'authorization_code', redirect_uri: base + RUTA + '/vuelta' });
    const dados = String(t.scope || '').split(' ');
    if (!dados.includes(P_EVENTOS) || !dados.includes(P_LISTA)) throw err(400, 'Faltaba marcar alguna casilla. Pulsa «Conectar» otra vez y deja marcadas las dos de Calendar.');
    if (!t.refresh_token) throw err(400, 'Google no ha dado un permiso duradero. Pulsa «Conectar» otra vez.');
    const r = await fetch(G.api + '/users/me/calendarList?maxResults=250', { headers: { Authorization: 'Bearer ' + t.access_token }, signal: AbortSignal.timeout(15000) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    if (!r || !r.ok) throw err(502, /has not been used|disabled/i.test(j.error?.message || '') ? 'Falta activar «Google Calendar API» en el proyecto de Google Cloud.' : 'Google no deja leer tus calendarios: ' + (j.error?.message || 'sin respuesta'));
    const cuenta = String((j.items || []).find(c => c.primary)?.id || '').toLowerCase();
    if (opciones.mismaCuenta !== false && cuenta !== correo) throw err(400, `Has elegido ${cuenta || 'otra cuenta'} y aquí has entrado como ${correo}. Conecta esa misma cuenta.`);
    guardar(correo, { cuenta, refresh_token: t.refresh_token, desde: new Date().toISOString() });
  }

  // ---------- HTTP ----------
  function responder(res, code, obj) { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); }
  function irA(res, a) { res.writeHead(302, { Location: a, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }); res.end(); }
  function aviso(res, code, texto) {
    const t = String(texto).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
    res.end(`<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Calendario</title><body style="font:16px/1.5 system-ui,sans-serif;max-width:440px;margin:18vh auto;padding:0 20px;text-align:center;color:#171213;background:#fff"><p>${t}</p><p><a href="${VOLVER.replace(/"/g, '&quot;')}" style="color:inherit">Volver a la plataforma</a></p>`);
  }
  function cuerpo(req) {
    if (req.body && typeof req.body === 'object') return Promise.resolve(req.body);   // ya leído por express.json()
    return new Promise((ok, mal) => {
      let b = ''; req.on('data', c => { b += c; if (b.length > 1e5) { mal(err(413, 'demasiado largo')); req.destroy(); } });
      req.on('end', () => { try { const j = b ? JSON.parse(b) : {}; ok(j && typeof j === 'object' ? j : {}); } catch { mal(err(400, 'cuerpo no válido')); } });
      req.on('error', mal);
    });
  }
  // Devuelve true si la petición era del calendario (y ya está contestada); false si no, para que siga su camino.
  async function manejar(req, res) {
    let url; try { url = new URL(req.originalUrl || req.url, 'http://x'); } catch { return false; }
    const ruta = url.pathname.replace(/\/$/, '');
    if (ruta !== RUTA && !ruta.startsWith(RUTA + '/')) return false;
    const sub = ruta.slice(RUTA.length), get = req.method === 'GET', post = req.method === 'POST', pagina = get && (sub === '/conectar' || sub === '/vuelta');
    try {
      // La dirección tiene que ser una de las nuestras; de ahí sale también la vuelta de Google.
      const base = BASES.find(b => new URL(b).host === String(req.headers.host || '').toLowerCase());
      if (!base) throw err(403, 'Esta dirección no está en la lista «urls» del calendario');
      if (!get && !BASES.includes(req.headers.origin || '')) throw err(403, 'origen no admitido');
      const correo = String((await opciones.usuario(req)) || '').trim().toLowerCase();
      if (!correo) throw err(401, 'No hay sesión.');
      if (get && sub === '/estado') { const p = permiso(correo); responder(res, 200, { correo, configurado: !!cliente(), conectado: !!p, cuenta: p ? p.cuenta : null }); }
      else if (FIJO && /^\/(conectar|vuelta|desconectar)$/.test(sub)) throw err(404, 'Este calendario usa el permiso de otra herramienta: se conecta y se quita desde ella.');
      else if (get && sub === '/conectar') irA(res, conectar(correo, base));
      else if (get && sub === '/vuelta') { await vuelta(correo, base, url.searchParams); irA(res, VOLVER); }
      else if (get && sub === '/lista') responder(res, 200, { calendarios: await calendarios(correo), fijo: !!FIJO });
      else if (get && sub === '') responder(res, 200, await leer(correo, { dia: url.searchParams.get('dia'), vista: url.searchParams.get('vista'), cals: url.searchParams.get('cals') }));
      else if (post && sub === '/cambiar') responder(res, 200, await cambiar(correo, await cuerpo(req)));
      else if (post && sub === '/desconectar') { olvidar(correo); responder(res, 200, { ok: true }); }
      else responder(res, 404, { error: 'no existe' });
    } catch (e) {
      if (!e.status) console.error('calendario:', e.message);
      if (res.headersSent) { try { res.end(); } catch {} }
      else if (pagina) aviso(res, e.status || 500, e.status ? e.message : 'Algo ha fallado en el servidor.');
      else responder(res, e.status || 500, Object.assign({ error: e.status ? e.message : 'error interno' }, e.extra));
    }
    return true;
  }
  return { manejar, leer, cambiar, carpeta: CARPETA };
}

// El de la plataforma: una sola persona, en su ordenador. `google` (JSON con autorizar, token y api) es solo para las pruebas.
export function calendarioDePlataforma({ carpeta, puerto, google, fijo }) {
  const f = path.join(carpeta, 'google-calendario.json');
  const c = crearCalendario({
    usuario: () => 'yo@local', mismaCuenta: false, volverA: '/#calendario',
    urls: ['http://localhost:' + puerto, 'http://127.0.0.1:' + puerto],
    zona: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Madrid',
    carpeta: path.join(carpeta, 'calendario'),
    cliente: () => { try { const j = JSON.parse(fs.readFileSync(f, 'utf8')), g = j.web || j.installed || j; return { id: g.id || g.client_id, secreto: g.secreto || g.client_secret }; } catch { return null; } },
    google: google ? JSON.parse(google) : undefined, fijo
  });
  return { ...c, leer: q => c.leer('yo@local', q), cambiar: b => c.cambiar('yo@local', b) };   // sin web de por medio, para mcp.mjs
}
