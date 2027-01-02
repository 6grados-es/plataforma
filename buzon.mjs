// buzon.mjs — la pestaña «Buzón»: los WhatsApp y correos que esperan respuesta. Se enciende con `pantallas.buzon` en datos.js.
// Los mensajes no viven en esta carpeta (se publica): están en ~/.6grados/buzon/ (o la de PLATAFORMA_BUZON), solo en este ordenador.
//
//   entrante.json  de dónde llegan SOLOS los mensajes (WhatsApp del Mac y Gmail; ver entrante.mjs). Sin él no se mira nada.
//   bandeja.json   (opcional) lo que prepara tu IA en una pasada: los mismos mensajes con una respuesta propuesta. Lo escribe ella,
//                  entero y de una vez. Este servidor solo lo toca para «Actualizar este chat», y nunca si entretanto llega una pasada.
//   estado.json    lo que haces tú en la web (texto editado, comentario, descartar, recibido, no me interesa).
//   fotos/, audios/, adjuntos/   los archivos de los mensajes; se sirven por su nombre, nunca por ruta.
//   actualizar.json (opcional) cómo lanzar esa pasada con «Actualizar ahora»: {"orden": [programa, …argumentos], "estado": "<json con
//                  {estado: 'en_curso', pid, desde} mientras mira>", "alDia": [programa, …argumentos] (opcional: un paso rápido que quita
//                  lo que ya has contestado)}. Sin él no sale el botón.
//   contactos.json (opcional) para «Nuevo mensaje»: {"google": [programa, …argumentos] (contactos.py con tu token), "whatsapp":
//                  "<ContactsV2.sqlite de la app de WhatsApp del Mac>", "cuentas": {"personal": "tu@gmail.com", "trabajo": "…"} (desde
//                  qué cuentas se abre Gmail), "enviarCorreo": [programa, …argumentos] y "correoDesde": "personal" (para enviar correos
//                  de esa cuenta desde aquí), "llamar": "<programa que avisa a tu móvil>"}. Los contactos se leen en memoria.
//   aprendizaje.jsonl  cada respuesta que mandas: la propuesta y la que quedó tras tus cambios, para que tu IA escriba como tú.
//
// NADA SE CONTESTA SOLO. Un WhatsApp sale únicamente cuando tú pulsas «Enviar», y solo si has conectado Zernio (la API oficial de
// WhatsApp) o un emisor propio (PLATAFORMA_EMISOR_WA). Con Zernio, este servidor lanza un Claude de un solo uso que SOLO puede mandar
// ese texto a esa conversación; si han pasado más de 24 h desde su último mensaje, WhatsApp no deja contestar por ahí y lo hace el
// emisor, si lo hay. Si no se sabe si salió, queda «sin confirmar: mira el chat» y no se repite. Un correo se envía desde aquí solo si
// has configurado "enviarCorreo"; si no, se abre en Gmail ya escrito y lo envías tú.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { spawn, execFile } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { crearEntrante } from './entrante.mjs';

const ARCHIVO_RE = { fotos: /^[A-Za-z0-9._-]{1,120}\.(jpe?g|png|webp|gif)$/i, audios: /^[A-Za-z0-9._-]{1,120}\.(opus|ogg|oga|m4a|mp3|aac)$/i,
  // adjuntos/: lo que trae adjuntos.py (PDF, vídeo, audio, foto, documentos) para verlo en la ventana del ojo.
  adjuntos: /^[A-Za-z0-9_-]{1,100}\.(pdf|mp4|mov|webm|3gp|opus|ogg|oga|m4a|mp3|aac|amr|jpe?g|png|webp|gif|docx?|xlsx?|pptx?|txt|zip|bin)$/i };
const TIPOS = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif',
  '.opus': 'audio/ogg', '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg', '.aac': 'audio/aac',
  '.amr': 'audio/amr', '.pdf': 'application/pdf', '.mp4': 'video/mp4', '.mov': 'video/mp4', '.webm': 'video/webm', '.3gp': 'video/3gpp', '.txt': 'text/plain; charset=utf-8' };
const CAMPOS = { texto: 'string', comentario: 'string', copiado: 'string', descartado: 'marca', recibido: 'marca', abierto: 'marca', responder: 'marca' };
const CLAUDE = process.env.PLATAFORMA_CLAUDE || ['/opt/homebrew/bin/claude', '/usr/local/bin/claude', path.join(os.homedir(), '.claude', 'local', 'claude')].find(f => fs.existsSync(f));
// «Actualizar este chat»: primero la base de WhatsApp del Mac (whatsapp_local.py --chat, solo lectura, ~0,2 s) y, solo si ahí no
// se puede (o hay un mensaje que no sabe leer), Zernio con un Claude rápido. Ese python necesita permiso para leer el disco.
const PY_WA = process.env.PLATAFORMA_PY_WA || ['/opt/homebrew/bin/python3', '/usr/local/bin/python3', '/usr/bin/python3'].find(f => fs.existsSync(f)) || 'python3';
const LOCAL_PY = path.join(path.dirname(fileURLToPath(import.meta.url)), 'whatsapp_local.py');
// Pasar los audios a texto en este ordenador: ffmpeg, whisper-cli y un modelo. Sin ellos, el audio se escucha y ya está.
const primero = l => l.find(f => fs.existsSync(f)) || l[0];
const WHISPER = [primero(['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg']), primero(['/opt/homebrew/bin/whisper-cli', '/usr/local/bin/whisper-cli']),
  process.env.PLATAFORMA_WHISPER || primero([path.join(os.homedir(), '.6grados', 'whisper', 'ggml-small.bin'), path.join(os.homedir(), '.cache', '6g-edicion', 'ggml-small.bin')])];
// Claude de un solo uso para leer Zernio: haiku, sin los ajustes de usuario (ganchos, plugins) y sin guardar la sesión.
const CLAUDE_RAPIDO = ['--model', 'haiku', '--setting-sources', 'project,local', '--disable-slash-commands', '--no-session-persistence'];
// Para mandar: lo mismo, pero con el modelo de siempre (no se arriesga una errata en un texto que has escrito tú).
const CLAUDE_LIGERO = ['--setting-sources', 'project,local', '--disable-slash-commands', '--no-session-persistence'];
// Zernio, v1 o v2 de su API. El conector de siempre (mcp.zernio.com/mcp) pasa a servir la v2 el 7-mar-2027, con otros
// nombres de herramienta y de argumentos. Qué versión toca lo dice ~/.6grados/zernio.json ({"version": 2, "prefijo":
// "mcp__claude_ai_Zernio_v2__"}); sin ese archivo, v1 como siempre. Se lee en cada llamada (no hace falta reiniciar) y nunca se
// prueba una versión y luego la otra: un envío podría salir dos veces.
const ZERNIO_CONF = process.env.PLATAFORMA_ZERNIO || path.join(os.homedir(), '.6grados', 'zernio.json');
function zernio() {
  let c = {};
  try { c = JSON.parse(fs.readFileSync(ZERNIO_CONF, 'utf8')) || {}; } catch {}
  const pre = /^mcp__[A-Za-z0-9_-]+__$/.test(c.prefijo || '') ? c.prefijo : 'mcp__claude_ai_Zernio__';
  const v2 = Number(c.version) === 2;
  const n = v2 ? { leer: 'list_conversation_messages', enviar: 'send_message', listar: 'list_conversations', plantilla: 'send_message' }
    : { leer: 'messages_get_inbox_conversation_messages', enviar: 'messages_send_inbox_message', listar: 'messages_list_inbox_conversations', plantilla: 'call_tool' };
  const t = Object.fromEntries(Object.entries(n).map(([k, x]) => [k, pre + x]));   // el nombre entero, para --allowedTools
  // La v2 no admite la cuenta al leer ni al contestar (con las dos cosas da error 400), y solo da la fuente del mensaje
  // (coexistence_history = historial importado) si se le pide include=metadata.
  return v2 ? {
    v2, n, t,
    cargarLeer: `1. Carga con ToolSearch la herramienta de Zernio que lee mensajes (consulta exacta: «select:${t.leer}»).`,
    cargarEnviar: (nuevo, soloLeer) => `1. Carga con ToolSearch las herramientas de Zernio (consulta exacta: «select:${(soloLeer ? [t.leer] : [t.enviar, t.leer]).concat(nuevo ? [t.listar] : []).join(',')}»).`,
    leer: (conv, cuenta, lim) => `${n.leer} con conversationId "${conv}", sort "sent-desc", include "metadata" y limit ${lim}, sin accountId (los mensajes vienen en «data»; si «message» es null, el texto es vacío)`
  } : {
    v2, n, t,
    cargarLeer: '1. Carga con ToolSearch la herramienta de Zernio que lee mensajes (busca «zernio conversation messages»).',
    cargarEnviar: nuevo => '1. Carga con ToolSearch las herramientas de Zernio (busca «zernio send inbox message», «zernio conversation messages»' + (nuevo ? ' y «zernio list inbox conversations»' : '') + ').',
    leer: (conv, cuenta, lim) => `${n.leer} con conversation_id "${conv}", account_id "${cuenta}", sort_order "desc" y limit ${lim}`
  };
}
// Fuera de las 24 h solo vale una plantilla aprobada por Meta con dos huecos ({{1}} el nombre, {{2}} el texto). Solo si tienes una.
const PLANTILLA = /^[a-z0-9_]{1,80}$/.test(process.env.BUZON_PLANTILLA || '') ? process.env.BUZON_PLANTILLA : '';
// El emisor sin ventana (personas por número y grupos). Sin él, todo va por Zernio.
const EMISOR = process.env.PLATAFORMA_EMISOR_WA || path.join(os.homedir(), '.claude', 'skills', 'whatsapp', 'scripts', 'enviar-grupo.mjs');
// Las variables de una plantilla no admiten saltos de línea: los párrafos se unen con una coma (o un espacio si ya hay
// puntuación). El saludo ya lo pone la plantilla, así que un «Hola Ana,» del principio se quita.
function textoPlantilla(texto) {
  let t = String(texto || '').trim().replace(/[ \t]*\n+[ \t]*/g, (m, i, todo) => /[.,;:?!]$/.test(todo.slice(0, i)) ? ' ' : /^\p{Lu}/u.test(todo.slice(i + m.length)) ? '. ' : ', ');
  const saludo = t.match(/^(hola|buenas)\b[^,.!?\n]{0,30}[,.!]?\s*/i);
  if (saludo && saludo[0].length < t.length) t = t.slice(saludo[0].length);
  return (t.charAt(0).toUpperCase() + t.slice(1)).replace(/\s{2,}/g, ' ').slice(0, 1000);
}
// El {{1}} de la plantilla: el nombre de pila de la tarjeta («Marta Ruiz (trabajo)» → «Marta»).
function nombrePila(n) {
  const w = String(n || '').replace(/\(.*?\)/g, ' ').replace(/[^\p{L}\s'-]/gu, ' ').trim().split(/\s+/)[0] || '';
  return w ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : '';
}

// Lo que el globo rojo del menú cuenta: lo que sale como tarjeta por responder (la misma cuenta que «Todos» en la web).
export function porResponder(x, e) {
  if (!x || !x.id || x.tipo === 'otra') return false;
  if (x.clave && e.ignorados[x.clave]) return false;
  const it = e.items[x.id] || {};
  if (it.descartado || it.recibido || (it.envio && ['enviando', 'enviado', 'abierto'].includes(it.envio.estado))) return false;
  return x.tipo !== 'noresponder' || !!it.responder;
}

function err(status, msg) { return Object.assign(new Error(msg), { status }); }

// ---------- «hoy», «ayer» y «Mirado a las…» se calculan al leer, desde la fecha real ----------
// Una pasada deja esos textos ya escritos («hoy» es el día en que corrió): se rehacen en cada lectura con `fecha` (ISO) si la tarjeta la
// trae y, si no, entendiendo el texto respecto a `actualizado` (el momento en que la pasada lo escribió).
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const SEMANA = 'lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo';
function enMadrid(t) {
  const d = new Date(t); if (isNaN(d)) return null;
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(d).map(x => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, hm: p.hour + ':' + p.minute };
}
const numDia = o => Math.round(Date.UTC(o.y, o.m - 1, o.d) / 86400000);
function sumarDias(o, n) { const t = new Date(Date.UTC(o.y, o.m - 1, o.d + n)); return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() }; }
function diaTexto(o, hoy) {
  const n = numDia(hoy) - numDia(o);
  if (n === 0) return 'hoy';
  if (n === 1) return 'ayer';
  return 'el ' + o.d + ' de ' + MESES[o.m - 1] + (o.y !== hoy.y ? ' de ' + o.y : '');
}
// «Escribió hoy a las 09:30» / «Llegó el 8 de dic a las 16:51» / «Escribió el sábado 28 a las 19:53» → { pre, dia: {y,m,d}, hm } respecto a `base`.
function entenderCuando(txt, base) {
  const m = String(txt || '').match(new RegExp('^(.*?)\\b(hoy|ayer|el (?:(\\d{1,2}) de ([a-záéíóúñ]+)|(?:' + SEMANA + '),? ?(\\d{1,2})))\\s+a las (\\d{1,2}):(\\d{2})', 'i'));
  if (!m || !base) return null;
  const pal = m[2].toLowerCase();
  let dia;
  if (pal === 'hoy') dia = { y: base.y, m: base.m, d: base.d };
  else if (pal === 'ayer') dia = sumarDias(base, -1);
  else if (m[3]) {
    const mes = MESES.indexOf(m[4].toLowerCase().slice(0, 3)) + 1; if (!mes) return null;
    dia = { y: base.y, m: mes, d: +m[3] };
    if (numDia(dia) > numDia(base)) dia.y -= 1;
  } else {
    dia = { y: base.y, m: base.m, d: +m[5] };
    if (numDia(dia) > numDia(base)) { dia.m -= 1; if (dia.m < 1) { dia.m = 12; dia.y -= 1; } }
  }
  return { pre: m[1], dia, hm: String(m[6]).padStart(2, '0') + ':' + m[7] };
}
// La bandeja tal como se enseña: `cuando` de cada tarjeta y `hora` («Mirado a las…») respecto a hoy. No toca lo que hay en disco.
function pintarFechas(b, ahora = Date.now()) {
  if (!b || !Array.isArray(b.elementos)) return b;
  const hoy = enMadrid(ahora), base = b.actualizado ? enMadrid(b.actualizado) : null;
  if (!hoy) return b;
  if (base) {
    const n = numDia(hoy) - numDia(base);
    if (n === 1) b.hora = base.hm + ' de ayer';
    else if (n > 1) b.hora = base.hm + ' del ' + base.d + ' de ' + MESES[base.m - 1] + (base.y !== hoy.y ? ' de ' + base.y : '');
    else if (!b.hora) b.hora = base.hm;
  }
  for (const x of b.elementos) {
    if (!x || typeof x !== 'object') continue;
    const f = x.fecha ? enMadrid(x.fecha) : null;
    const v = entenderCuando(x.cuando, base);
    if (f) x.cuando = (v ? v.pre : x.canal === 'correo' ? 'Llegó ' : 'Escribió ') + diaTexto(f, hoy) + ' a las ' + f.hm;
    else if (v) x.cuando = v.pre + diaTexto(v.dia, hoy) + ' a las ' + v.hm;
  }
  return b;
}

export function crearBuzon(dir, opciones = {}) {
  const carpeta = dir || process.env.PLATAFORMA_BUZON || path.join(os.homedir(), '.6grados', 'buzon');
  const BANDEJA = path.join(carpeta, 'bandeja.json');
  const ESTADO = path.join(carpeta, 'estado.json');
  const ACTUALIZAR = path.join(carpeta, 'actualizar.json');
  const CONTACTOS = path.join(carpeta, 'contactos.json');
  const APRENDIZAJE = path.join(carpeta, 'aprendizaje.jsonl');
  let agenda = { lista: [], cuando: 0, cargando: null, error: null };
  const TEXTOS = path.join(carpeta, 'audios-texto.json'), textos = leer(TEXTOS, {});
  let transcribiendo = false;
  const entrante = crearEntrante(carpeta, { encendido: opciones.encendido, alCambiar: () => { transcribirLlegados().catch(() => {}); } });
  let lanzadaEn = 0;   // entre el clic y que la pasada apunte su pid ya se cuenta como «mirando»

  function leer(f, vacio) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return vacio; } }
  function mtime(f) { try { return fs.statSync(f).mtimeMs; } catch { return 0; } }
  function leerEstado() {
    const e = leer(ESTADO, {});
    return { cambio: e.cambio || 0, items: e.items && typeof e.items === 'object' ? e.items : {}, ignorados: e.ignorados && typeof e.ignorados === 'object' ? e.ignorados : {} };
  }
  function escribirEstado(e) {
    fs.mkdirSync(carpeta, { recursive: true, mode: 0o700 });
    e.cambio = Date.now();
    const tmp = ESTADO + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(e, null, 1), { mode: 0o600 });
    fs.renameSync(tmp, ESTADO);
    return e;
  }
  // La versión cambia cuando llega una pasada nueva o cuando cambia el estado (desde esta web o desde otra pestaña).
  function comoActualizar() {
    const a = leer(ACTUALIZAR, null);
    return a && Array.isArray(a.orden) && a.orden.length && a.orden.every(x => typeof x === 'string') ? a : null;
  }
  // `alDia` (opcional, en actualizar.json): [programa, …argumentos] del paso sin modelo que quita lo ya contestado. Devuelve su
  // última línea JSON ({ ok, quitadas, … }) o { ok: false, error }; nunca rompe el botón.
  function lanzarAlDia() {
    const a = leer(ACTUALIZAR, null), o = a && a.alDia;
    if (!Array.isArray(o) || !o.length || !o.every(x => typeof x === 'string')) return Promise.resolve(null);
    return new Promise(ok => execFile(o[0], o.slice(1), { timeout: 100000, maxBuffer: 5 * 1024 * 1024 }, (e, out) => {
      try { ok(JSON.parse(String(out || '').trim().split('\n').pop())); } catch { ok({ ok: false, error: e ? 'no ha contestado' : 'respuesta rara' }); }
    }));
  }
  // { desde } si la pasada está mirando ahora (la lance el botón o la de cada hora); null si no.
  function mirando() {
    const a = comoActualizar(); if (!a) return null;
    const e = a.estado ? leer(a.estado, {}) : {};
    if (e.estado === 'en_curso' && Number.isInteger(e.pid) && vivo(e.pid)) return { desde: e.desde || null };
    if (Date.now() - lanzadaEn < 90000) return { desde: new Date(lanzadaEn).toISOString() };
    return null;
  }
  // ---------- contactos para «Nuevo mensaje»: Google + WhatsApp del Mac + quien te ha escrito al correo ----------
  function sinTildes(t) { return String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
  function telNorm(t) { let d = String(t || '').replace(/\D/g, ''); if (d.startsWith('00')) d = d.slice(2); if (d.length === 9 && /^[6789]/.test(d)) d = '34' + d; return d.length >= 8 && d.length <= 15 ? d : ''; }
  function ejecutar(orden) {
    return new Promise(ok => execFile(orden[0], orden.slice(1), { timeout: 60000, maxBuffer: 50 * 1024 * 1024 }, (e, out) => {
      try { ok(JSON.parse(String(out || '').trim().split('\n').pop())); } catch { ok({ ok: false, error: e ? 'no ha contestado' : 'respuesta rara' }); }
    }));
  }
  async function cargarAgenda() {
    const conf = leer(CONTACTOS, {}), porTel = new Map(), lista = [], errores = [];
    const meter = (nombre, tels, correos, fuente) => {
      tels = [...new Set((tels || []).map(telNorm).filter(Boolean))]; correos = [...new Set((correos || []).map(c => String(c).trim().toLowerCase()).filter(c => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c)))];
      let c = tels.map(t => porTel.get(t)).find(Boolean) || (correos.length ? lista.find(x => x.correos.some(m => correos.includes(m))) : null);
      if (!c) { c = { nombre: String(nombre || '').trim(), telefonos: [], correos: [], fuentes: [] }; lista.push(c); }
      if (!c.nombre && nombre) c.nombre = String(nombre).trim();
      tels.forEach(t => { if (!c.telefonos.includes(t)) c.telefonos.push(t); porTel.set(t, c); });
      correos.forEach(m => { if (!c.correos.includes(m)) c.correos.push(m); });
      if (!c.fuentes.includes(fuente)) c.fuentes.push(fuente);
    };
    if (Array.isArray(conf.google) && conf.google.every(x => typeof x === 'string')) {
      const r = await ejecutar(conf.google);
      if (r.ok) (r.contactos || []).forEach(c => meter(c.nombre, c.telefonos, c.correos, 'Google')); else errores.push('Google: ' + (r.error || 'error'));
    }
    if (typeof conf.whatsapp === 'string' && fs.existsSync(conf.whatsapp)) {
      const r = await new Promise(ok => execFile('/usr/bin/sqlite3', ['-readonly', '-json', conf.whatsapp, 'select ZFULLNAME as n, ZPHONENUMBER as t from ZWAADDRESSBOOKCONTACT where ZPHONENUMBER is not null'], { timeout: 20000, maxBuffer: 20 * 1024 * 1024 },
        (e, out) => { try { ok(JSON.parse(String(out || '[]') || '[]')); } catch { ok(null); } }));
      if (r) r.forEach(c => meter(c.n, [c.t], [], 'WhatsApp')); else errores.push('WhatsApp: no he podido leer su agenda');
    }
    const b = juntado().bandeja;
    (b.elementos || []).forEach(x => { if (x && x.canal === 'correo' && x.para) meter(x.titulo, [], [x.para], 'Correo'); else if (x && x.canal === 'whatsapp' && x.telefono) meter(x.titulo, [x.telefono], [], 'WhatsApp'); });
    lista.forEach(c => { c.clave = sinTildes(c.nombre + ' ' + c.correos.join(' ')); });
    agenda = { lista, cuando: Date.now(), cargando: null, error: errores.join(' · ') || null };
  }
  function asegurarAgenda() {
    if (agenda.cargando) return agenda.cargando;
    if (agenda.lista.length && Date.now() - agenda.cuando < 30 * 60000) return Promise.resolve();
    agenda.cargando = cargarAgenda().catch(e => { agenda.cargando = null; agenda.error = String(e.message || e); });
    return agenda.cargando;
  }
  function conf() { return leer(CONTACTOS, {}); }
  function correoDirecto() { const c = conf().enviarCorreo; return Array.isArray(c) && c.length > 0 && c.every(v => typeof v === 'string') && fs.existsSync(c[0]); }
  // Otras cuentas desde las que también se contesta ("enviarCorreoDe": {"<cuenta>": ["programa", "guion"]} en contactos.json): cada una con su
  // programa. Sin él (o si ya no está en el ordenador), esa cuenta se abre en Gmail. "correoEmpresa": las cuentas que son de la empresa.
  function programaCorreo(cuenta) {
    if (cuenta === (conf().correoDesde || 'personal')) return correoDirecto() ? conf().enviarCorreo : null;
    const c = (conf().enviarCorreoDe || {})[cuenta];
    return Array.isArray(c) && c.length > 0 && c.every(v => typeof v === 'string') && c.filter(v => v.startsWith('/')).every(v => fs.existsSync(v)) ? c : null;
  }
  function correoCuentas() { return Object.keys(conf().enviarCorreoDe || {}).filter(c => c !== (conf().correoDesde || 'personal') && programaCorreo(c)); }
  function correoEmpresa() { const l = conf().correoEmpresa; return Array.isArray(l) ? l.filter(v => typeof v === 'string') : []; }
  function comoLlamar() { const c = conf().llamar; return typeof c === 'string' && fs.existsSync(c) ? c : null; }
  function comoAdb() { const c = conf().adb; return typeof c === 'string' && fs.existsSync(c) ? c : null; }
  // Desde aquí no se adjuntan archivos: un correo que anuncia un adjunto no sale (vuelve con el error).
  const ANUNCIA_ADJUNTO = /adjunt|attach|\b(te|os|le|les) (paso|mando|env[ií]o|dejo) (la|el|las|los|una|un) (captura|foto|imagen|archivo|fichero|pdf|documento|factura|entrada|justificante)/i;
  function sinAdjuntoPrometido(texto) { if (ANUNCIA_ADJUNTO.test(texto)) throw err(400, 'el texto dice que lleva un adjunto y desde aquí no se pueden adjuntar archivos: ábrelo en Gmail o pídeselo a tu IA'); }
  // Grupos a los que un correo nunca sale directo: se abre en Gmail y lo envías tú ("correoNo": ["Clientes"] en contactos.json).
  function correoNo() { const l = conf().correoNo; return Array.isArray(l) ? l : []; }
  function puedeCorreo(x) { const suya = x && x.cuenta === (conf().correoDesde || 'personal'); return x && x.canal === 'correo' && !!programaCorreo(x.cuenta) && !(suya && correoNo().includes(x.grupo)) && /^[^@\s<>",;]+@[^@\s<>",;]+\.[^@\s<>",;]+$/.test(x.para || ''); }
  // Lo que haces con cada mensaje, para que la pasada aprenda: «enviado»/«abierto» (lo que Claude propuso y lo que quedó tras tus
  // cambios), «no-interesa», «descartado» y «de-acuerdo» (un «No respondería» que confirmas). Una línea por mensaje y acción.
  function aprender(x, final, como) {
    const respuesta = como === 'enviado' || como === 'abierto';
    if (!x || (respuesta && (!x.respuesta || typeof final !== 'string' || !final.trim()))) return;
    try {
      const marca = x.id + '|' + como;
      const ya = fs.existsSync(APRENDIZAJE) ? fs.readFileSync(APRENDIZAJE, 'utf8') : '';
      if (ya.includes('"marca":' + JSON.stringify(marca) + ',')) return;
      const ult = (x.mensajes || []).map(m => typeof m === 'string' ? m : (m && m.texto) || '').filter(Boolean).pop() || '';
      const l = { marca, id: x.id, fecha: new Date().toISOString(), como, canal: x.canal, cuenta: x.cuenta || '', grupo: x.grupo || '', tipo: x.tipo || '',
        titulo: String(x.titulo || '').slice(0, 120), clave: x.clave || '', nota: String(x.nota || '').slice(0, 300), ultimo: ult.slice(0, 600) };
      if (respuesta) Object.assign(l, { propuesta: x.respuesta, final: final.trim(), cambiada: final.trim() !== String(x.respuesta).trim() });
      fs.appendFileSync(APRENDIZAJE, JSON.stringify(l) + '\n', { mode: 0o600 });
    } catch {}
  }
  function lanzarCorreo(datos, id, cuenta) {
    const c = programaCorreo(cuenta || conf().correoDesde || 'personal');
    if (!c) return ponerEnvio(id, { estado: 'fallido', motivo: 'el envío de esa cuenta no está configurado' });
    activos.add(id);
    const p = spawn(c[0], c.slice(1), { cwd: carpeta, stdio: ['pipe', 'pipe', 'pipe'] });
    let salida = '';
    p.stdout.on('data', d => { salida += d; }); p.stderr.on('data', d => { salida += d; });
    const tope = setTimeout(() => { try { p.kill('SIGKILL'); } catch {} }, 90000);
    p.on('error', () => { clearTimeout(tope); activos.delete(id); ponerEnvio(id, { estado: 'fallido', motivo: 'no he podido lanzar el envío del correo' }); });
    p.on('close', () => {
      clearTimeout(tope); activos.delete(id);
      let r = null; for (const m of salida.match(/\{[^{}]*"ok"[^{}]*\}/g) || []) { try { r = JSON.parse(m); } catch {} }
      if (r && r.ok) ponerEnvio(id, { estado: 'enviado', detalle: 'Gmail' });
      else ponerEnvio(id, { estado: 'fallido', motivo: String((r && r.error) || 'el correo no ha salido').slice(0, 200) });
    });
    p.stdin.end(JSON.stringify(datos));
  }
  function vivo(pid) { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } }
  function version() { return Math.round(mtime(BANDEJA)) + '.' + Math.round(mtime(ESTADO)) + (entrante.version() ? '.' + entrante.version() : ''); }
  // Lo que enseña la web: la bandeja de la pasada con lo que ha llegado solo después (entrante.mjs). bandeja.json no se toca.
  function juntado() {
    const j = entrante.juntar(leer(BANDEJA, null) || { elementos: [] }, leerEstado());
    for (const x of j.bandeja.elementos || []) if (x && x.entrante) x.mensajes = (x.mensajes || []).map(m => m && m.audio && !m.texto && textos[m.audio] ? Object.assign({}, m, { texto: textos[m.audio] }) : m);
    return j;
  }
  function estadoWeb() { return juntado().estado; }
  // Los audios recién llegados se transcriben en este ordenador, de uno en uno.
  async function transcribirLlegados() {
    if (transcribiendo || !WHISPER.every(f => fs.existsSync(f))) return;
    transcribiendo = true;
    try {
      const faltan = []; for (const x of juntado().bandeja.elementos) if (x.entrante) for (const m of x.mensajes || []) if (m && m.audio && !m.texto && !(m.audio in textos)) faltan.push(m.audio);
      for (const a of faltan.slice(0, 20)) {
        const f = path.join(carpeta, 'audios', a); if (!ARCHIVO_RE.audios.test(a) || !fs.existsSync(f)) continue;
        textos[a] = await transcribir(f);
        const tmp = TEXTOS + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(textos), { mode: 0o600 }); fs.renameSync(tmp, TEXTOS);
      }
    } finally { transcribiendo = false; }
  }

  // ---------- envíos de WhatsApp : lo que va aquí se declara ANTES del return de abajo; las funciones, después ----------
  const VENTANA_ZERNIO_MS = 23 * 3600000;
  const ENVIOS_WA = process.env.PLATAFORMA_ENVIOS_WA || path.join(os.homedir(), '.whatsapp-skill', 'envios.jsonl');
  const REINTENTO_MS = Number(process.env.BUZON_REINTENTO_MS) || 30000;
  const activos = new Set();            // ids con un envío en marcha en ESTE proceso (la web no deja pulsar dos veces mientras tanto)
  let colaEmisor = Promise.resolve();   // el emisor sin ventana solo admite una sesión de WhatsApp: de uno en uno
  const norm = t => String(t || '').replace(/\s+/g, ' ').trim();
  const hTexto = t => crypto.createHash('sha256').update(String(t).replace(/\s+$/, '')).digest('hex').slice(0, 16);   // la huella de enviar-grupo.mjs
  const dormir = ms => new Promise(ok => setTimeout(ok, ms));
  // Con el Mac cargado (carga media alta) todo tarda más: los topes se alargan hasta el triple.
  const tope = ms => Math.round((Number(process.env.BUZON_TOPE_MS) || ms) * Math.min(3, Math.max(1, os.loadavg()[0] / 30)));
  // El texto de un mensaje de `despues` de whatsapp_local.py (un texto, o un objeto con .texto).
  const textoDe = m => typeof m === 'string' ? m : (m && typeof m.texto === 'string' ? m.texto : '');
  let recuperando = false;
  setTimeout(recuperarColgados, 1500).unref();
  setInterval(recuperarColgados, Number(process.env.BUZON_RECUPERA_MS) || 60000).unref();

  return {
    carpeta,
    arrancar() { entrante.arrancar(); transcribirLlegados().catch(() => {}); },
    resumen() {
      const { bandeja: b, estado: e } = juntado(), lista = b.elementos || [];
      return { hay: true, carpeta: carpeta.replace(os.homedir(), '~').split(path.sep).join('/'), version: version(), total: lista.length, pendientes: lista.filter(x => porResponder(x, e)).length,
        actualizar: !!comoActualizar(), mirando: mirando(), llegada: entrante.salud(), hora: (b && pintarFechas({ hora: b.hora, actualizado: b.actualizado, elementos: [] }).hora) || null, correoDirecto: correoDirecto(), correoCuentas: correoCuentas(), correoEmpresa: correoEmpresa(), correoNo: correoNo(), correoDesde: conf().correoDesde || 'personal', enviaWa: (!!CLAUDE && fs.existsSync(ZERNIO_CONF)) || fs.existsSync(EMISOR), llamar: !!(comoLlamar() || comoAdb()) };
    },
    leer() {
      return todo();
    },
    // Un cambio cerrado: { id, cambios: { texto | comentario | descartado | recibido | abierto } } o { ignorar | quitarIgnorado }.
    cambiar(c) {
      const e = leerEstado();
      if (c && typeof c.ignorar === 'string') {
        const clave = c.ignorar.slice(0, 300);
        if (!clave) throw err(400, 'falta qué ignorar');
        e.ignorados[clave] = { titulo: String(c.titulo || '').slice(0, 200), fecha: new Date().toISOString() };
        const x = juntado().bandeja.elementos.find(y => y && y.clave === clave); if (x) aprender(x, '', 'no-interesa');
      } else if (c && typeof c.quitarIgnorado === 'string') {
        delete e.ignorados[c.quitarIgnorado];
      } else {
        const id = c && typeof c.id === 'string' ? c.id.slice(0, 400) : '';
        if (!id || !c.cambios || typeof c.cambios !== 'object') throw err(400, 'falta el cambio');
        const it = Object.assign({}, estadoWeb().items[id]);
        for (const [k, v] of Object.entries(c.cambios)) {
          if (!CAMPOS[k]) continue;
          // El guardado de la caja de texto (700 ms) puede llegar DESPUÉS de pulsar Enviar y pisar el texto que se manda: mientras se
          // envía, el texto vale el que se pulsó (va dentro de `envio.texto`).
          if (k === 'texto' && it.envio && it.envio.estado === 'enviando') continue;
          if (CAMPOS[k] === 'string') { if (typeof v === 'string') it[k] = v.slice(0, 20000); }
          else if (v) it[k] = new Date().toISOString(); else delete it[k];
        }
        it.visto = new Date().toISOString();
        e.items[id] = it;
        const x = (c.cambios.abierto || c.cambios.descartado || c.cambios.recibido) ? juntado().bandeja.elementos.find(y => y && y.id === id) : null;
        if (x && c.cambios.abierto) aprender(x, typeof it.texto === 'string' ? it.texto : x.respuesta, 'abierto');
        if (x && c.cambios.descartado) aprender(x, '', 'descartado');
        if (x && c.cambios.recibido && x.tipo === 'noresponder') aprender(x, '', 'de-acuerdo');
      }
      escribirEstado(e);
      return { ok: true, estado: estadoWeb(), version: version() };
    },
    archivo(clase, nombre) {
      if (!ARCHIVO_RE[clase] || !ARCHIVO_RE[clase].test(nombre || '')) throw err(404, 'no existe');
      const dir = path.join(carpeta, clase), real = path.join(dir, nombre);
      if (path.dirname(real) !== dir || !fs.existsSync(real)) throw err(404, 'no existe');
      return { real, tipo: TIPOS[path.extname(nombre).toLowerCase()] || 'application/octet-stream', peso: fs.statSync(real).size };
    },
    // «Actualizar ahora»: lanza la pasada (la misma de cada hora) si no está ya mirando. Vuelve enseguida; la bandeja nueva
    // llega sola cuando la pasada acaba (unos minutos).
    // Lo primero es `alDia` de actualizar.json, si lo hay: en segundos quita lo que ya has contestado; después sale la pasada.
    async actualizar() {
      const a = comoActualizar();
      if (!a) throw err(404, 'este ordenador no sabe lanzar la pasada');
      const yaMirando = mirando();
      const alDia = await lanzarAlDia();
      if (yaMirando) return { ok: true, mirando: yaMirando, alDia };
      lanzadaEn = Date.now();
      return new Promise((ok, mal) => execFile(a.orden[0], a.orden.slice(1), { timeout: 60000 }, (e, out, errOut) => {
        const txt = String(out || '') + String(errOut || '');
        if (e && !/ya se est/i.test(txt)) { lanzadaEn = 0; return mal(err(500, 'no he podido lanzar la pasada')); }
        ok({ ok: true, mirando: mirando(), alDia });
      }));
    },
    // Buscar a quién escribir: por nombre («marta» da todas las Martas), teléfono o correo. Hasta 30, primero los que empiezan así.
    async contactos(q) {
      q = String(q || '').trim().slice(0, 80);
      const cc = leer(CONTACTOS, {}).cuentas, cuentas = {};
      if (cc && typeof cc === 'object') for (const k of Object.keys(cc).filter(k => /^[a-z0-9 áéíóúñ_-]{1,30}$/i.test(k)).slice(0, 6)) if (/^[^@\s]+@[^@\s]+$/.test(cc[k] || '')) cuentas[k] = cc[k];
      if (q.length < 2) return { contactos: [], total: agenda.lista.length, cuentas };
      await asegurarAgenda();
      const n = sinTildes(q), dig = q.replace(/\D/g, ''), esTel = /^[+\d\s().-]+$/.test(q) && dig.length >= 3, partes = n.split(/\s+/).filter(Boolean);
      const r = [];
      for (const c of agenda.lista) {
        let p = -1;
        if (esTel) { if (c.telefonos.some(t => t.includes(dig))) p = c.telefonos.some(t => t.endsWith(dig)) ? 1 : 2; }
        else if (partes.every(w => c.clave.includes(w))) p = c.clave.split(/[\s@._-]+/).some(w => w.startsWith(partes[0])) ? (sinTildes(c.nombre).startsWith(n) ? 0 : 1) : 2;
        if (p >= 0) r.push([p, c]);
      }
      r.sort((a, b) => a[0] - b[0] || a[1].nombre.localeCompare(b[1].nombre, 'es'));
      return { contactos: r.slice(0, 30).map(([, c]) => ({ nombre: c.nombre, telefonos: c.telefonos, correos: c.correos, fuentes: c.fuentes })), total: r.length, aviso: agenda.error, cuentas };
    },
    // «Llamar»: si tienes un móvil Android conectado por depuración ("adb" en contactos.json), llama él; si no, tu programa de avisos.
    async llamar(c) {
      const tel = telNorm(c && c.telefono), cmd = comoLlamar(), adb = comoAdb();
      if (!cmd && !adb) throw err(400, 'llamar no está configurado en este ordenador');
      if (!tel) throw err(400, 'ese número no parece un teléfono');
      const corre = (bin, args, t) => new Promise(ok => execFile(bin, args, { timeout: t }, (e, so) => ok(e ? null : String(so || ''))));
      if (adb) {
        const lista = await corre(adb, ['devices'], 8000);
        if (lista && /\tdevice\b/.test(lista)) {
          await corre(adb, ['shell', 'input', 'keyevent', 'KEYCODE_WAKEUP'], 8000);
          const r = await corre(adb, ['shell', 'am', 'start', '-a', 'android.intent.action.CALL', '-d', 'tel:+' + tel], 10000);
          if (r !== null && !/Error|Exception/.test(r)) return { ok: true, como: 'movil' };
        }
      }
      if (!cmd) throw err(502, 'el móvil no está conectado al Mac (activa la depuración inalámbrica)');
      const nombre = String((c && c.nombre) || '').replace(/[\r\n]/g, ' ').trim().slice(0, 80);
      return new Promise((ok, mal) => execFile(cmd, ['📞 Llamar a ' + (nombre || '+' + tel), 'Pulsa para llamar a +' + tel, '--tel', '+' + tel, '--url', 'tel:+' + tel, '--prioridad', 'alta'], { timeout: 20000 },
        e => e ? mal(err(502, 'no ha llegado al móvil (' + String(e.message || '').split('\n')[0].slice(0, 80) + ')')) : ok({ ok: true, como: 'aviso' })));
    },
    // Un WhatsApp nuevo (no es respuesta a nada de la bandeja): Zernio, en la conversación con ese número; si no la hay o han
    // pasado más de 24 h, con la plantilla. Queda en estado.items con id «nuevo:…» para seguir cómo va.
    nuevo(c) {
      if (c && c.canal === 'correo') {
        const para = String(c.correo || '').trim().toLowerCase(), texto = String(c.texto || '').trim(), asunto = String(c.asunto || '').trim().slice(0, 300);
        if (!correoDirecto()) throw err(400, 'el envío de correo no está configurado en este ordenador');
        if (!/^[^@\s<>",;]+@[^@\s<>",;]+\.[^@\s<>",;]+$/.test(para)) throw err(400, 'esa dirección no parece un correo');
        if (!texto) throw err(400, 'el texto está vacío');
        if (texto.length > 20000) throw err(400, 'el texto es demasiado largo');
        sinAdjuntoPrometido(texto);
        const id = 'nuevo:correo:' + para + ':' + Date.now(), e = leerEstado();
        e.items[id] = { nuevo: { canal: 'correo', correo: para, nombre: String(c.nombre || '').slice(0, 120) }, texto, envio: { estado: 'enviando', fecha: new Date().toISOString(), texto } };
        escribirEstado(e);
        lanzarCorreo({ para, asunto, texto }, id);
        return { ok: true, id, estado: estadoWeb(), version: version() };
      }
      const tel = telNorm(c && c.telefono), texto = String((c && c.texto) || '').trim();
      if (!tel) throw err(400, 'ese número no parece un teléfono');
      if (!texto) throw err(400, 'el texto está vacío');
      if (texto.length > 4000) throw err(400, 'el texto es demasiado largo');
      if (!CLAUDE && !fs.existsSync(EMISOR)) throw err(500, 'no encuentro ni el emisor de WhatsApp ni Claude en este ordenador');
      const b = juntado().bandeja;
      const cuenta = ((b.elementos || []).find(x => x && /^[A-Za-z0-9_-]{6,80}$/.test(x.cuentaZernio || '')) || {}).cuentaZernio || '';
      const id = 'nuevo:whatsapp:' + tel + ':' + Date.now();
      const e = leerEstado();
      e.items[id] = { nuevo: { canal: 'whatsapp', telefono: tel, nombre: String(c.nombre || '').slice(0, 120) }, texto, envio: { estado: 'enviando', fecha: new Date().toISOString(), texto } };
      escribirEstado(e);
      lanzarEnvio({ telefono: tel, conversacion: '', cuentaZernio: cuenta, nuevo: true, titulo: String(c.nombre || '') }, texto, id, {});
      return { ok: true, id, estado: estadoWeb(), version: version() };
    },
    // Enviar un WhatsApp de la bandeja por Zernio. Solo a la conversación de ese elemento; el texto es el que has escrito tú.
    enviar(c, opciones = {}) {
      const id = c && typeof c.id === 'string' ? c.id : '';
      const b = juntado().bandeja;
      const x = (b.elementos || []).find(e => e && e.id === id);
      const esCorreo = !!x && x.canal === 'correo';
      if (esCorreo ? !puedeCorreo(x) : (!x || x.canal !== 'whatsapp' || !/^[A-Za-z0-9_-]{6,80}$/.test(x.conversacion || '') || !/^[A-Za-z0-9_-]{6,80}$/.test(x.cuentaZernio || '')))
        throw err(404, 'ese mensaje no se puede enviar desde aquí');
      const texto = String(c.texto || '').trim();
      if (!texto) throw err(400, 'el texto está vacío');
      if (texto.length > (esCorreo ? 20000 : 4000)) throw err(400, 'el texto es demasiado largo');
      if (!esCorreo && !CLAUDE && !fs.existsSync(EMISOR)) throw err(500, 'no encuentro ni el emisor de WhatsApp ni Claude en este ordenador');
      if (esCorreo) sinAdjuntoPrometido(texto);
      const e = leerEstado(), it = Object.assign({}, estadoWeb().items[id]);
      const previo = it.envio;
      // Un envío en curso no se repite (por envíos vivos, no solo por reloj: con cola y carga uno puede tardar más de 15 min).
      if (previo && (previo.estado === 'enviado' || (previo.estado === 'enviando' && (activos.has(id) || Date.now() - Date.parse(previo.fecha) < 15 * 60000))))
        return { ok: true, envio: previo, estado: estadoWeb(), version: version() };
      it.texto = texto; it.envio = { estado: 'enviando', fecha: new Date().toISOString(), texto };
      e.items[id] = it; escribirEstado(e);
      if (!opciones.soloLeer) aprender(x, texto, 'enviado');
      if (esCorreo) lanzarCorreo({ para: x.para, asunto: x.asunto || '', texto, hilo: (String(id).split(':')[2] || '').replace(/[^A-Za-z0-9]/g, '') }, id, x.cuenta);
      else lanzarEnvio(x, texto, id, opciones);
      return { ok: true, envio: it.envio, estado: estadoWeb(), version: version() };
    },
    // «Actualizar este chat»: mira solo esa conversación y pone al día su tarjeta, sin esperar a la pasada. Orden:
    //  1. La base de WhatsApp del Mac (solo lectura, ~0,2 s): lo posterior al mensaje de la tarjeta, con su tipo y su archivo
    //     (fotos, audios, stickers…). El POST ya vuelve con la bandeja al día.
    //  2. Si ahí no se puede (el mensaje de la tarjeta no está, el id no se reconstruye idéntico, hay un mensaje de un tipo que no
    //     sé leer o la base no contesta): Zernio con un Claude rápido (~20 s), por detrás; la web lo vigila como antes.
    //  3. Si la base dice «nada nuevo» y la app de WhatsApp del Mac está cerrada (la base podría ir atrasada), Zernio lo comprueba
    //     por detrás, sin hacerte esperar.
    async refrescar(c) {
      const id = c && typeof c.id === 'string' ? c.id : '';
      const x = juntado().bandeja.elementos.find(e => e && e.id === id);
      if (x && x.canal === 'whatsapp' && entrante.leeWhatsapp()) {
        await entrante.whatsapp();
        const y = juntado().bandeja.elementos.find(z => z && z.clave === x.clave), fecha = new Date().toISOString();
        if (y && y.id !== id) { ponerRefresco(id, { estado: 'hecho', nuevo: y.id }); ponerRefresco(y.id, { estado: 'hecho' }); }
        else ponerRefresco(id, { estado: y ? 'igual' : 'contestado', fecha });
        return Object.assign({ ok: true }, todo());
      }
      if (!x || x.canal !== 'whatsapp' || !/^[A-Za-z0-9_-]{6,80}$/.test(x.conversacion || '') || !/^[A-Za-z0-9_-]{6,80}$/.test(x.cuentaZernio || ''))
        throw err(404, 'ese chat no se puede actualizar desde aquí');
      if (mirando()) throw err(409, 'la pasada está mirando todo ahora mismo: en unos minutos sale al día');
      const e = leerEstado(), it = Object.assign({}, e.items[id]), ref = it.refresco;
      if (ref && (ref.estado === 'mirando' || ref.verificando) && Date.now() - Date.parse(ref.fecha) < 3 * 60000) return Object.assign({ ok: true }, todo());
      it.refresco = { estado: 'mirando', fecha: new Date().toISOString() };
      e.items[id] = it; escribirEstado(e);
      const antes = mtime(BANDEJA);
      const r = await leerLocal(x, id);
      const v = r && r.ok && r.ancla && r.idseguro && !r.desconocido ? aplicarLocal(x, id, antes, r) : null;
      if (v === 'igual' && r.app === false && CLAUDE) {
        ponerRefresco(id, { estado: 'igual', verificando: true });
        lanzarRefresco(x, id, antes);
      } else if (!v) {
        if (!CLAUDE) ponerRefresco(id, { estado: 'fallido', motivo: 'no he podido leer tu WhatsApp del Mac y no encuentro Claude para mirar Zernio' });
        else lanzarRefresco(x, id, antes);
      }
      return Object.assign({ ok: true }, todo());
    }
  };

  // La bandeja, el estado y la versión tal como los lee la web (lo que devuelve «Actualizar este chat» para pintar ya).
  function todo() { const j = juntado(); return { bandeja: pintarFechas(j.bandeja), estado: j.estado, llegada: entrante.salud(), version: version() }; }
  // Lo posterior al mensaje de la tarjeta en la base de WhatsApp del Mac (whatsapp_local.py --chat). null si no contesta a tiempo.
  function leerLocal(x, id) {
    const w = x.clave && id.startsWith(x.clave + ':') ? id.slice(x.clave.length + 1) : '';
    if (!/^wamid\./.test(w) || !fs.existsSync(LOCAL_PY)) return Promise.resolve(null);
    return new Promise(ok => execFile(PY_WA, ['-I', LOCAL_PY, '--chat', '--wamid', w, '--carpeta', carpeta], { timeout: 6000, maxBuffer: 8 * 1024 * 1024 },
      (e, out) => { try { ok(JSON.parse(String(out || '').trim().split('\n').pop())); } catch { ok(null); } }));
  }
  // Pone al día la tarjeta con lo que dice la base local. 'igual' | 'contestado' | 'hecho' | 'pasada', o null si no se puede decir
  // (entonces se pregunta a Zernio). Lo posterior a lo último que has mandado tú sustituye a lo que había; si no has contestado,
  // lo nuevo se añade a lo que ya enseña la tarjeta.
  function aplicarLocal(x, id, antes, r) {
    const des = Array.isArray(r.despues) ? r.despues : [];
    let ult = -1; des.forEach((d, i) => { if (d && d.dir === 'yo') ult = i; });
    const pend = des.slice(ult + 1).filter(d => d && d.dir === 'otro');
    if (!pend.length) { const estado = ult >= 0 ? 'contestado' : 'igual'; ponerRefresco(id, { estado }); return estado; }
    if (!pend.every(d => typeof d.wamid === 'string' && d.wamid && d.mensaje && !isNaN(Date.parse(d.fecha)))) return null;
    const ultimo = pend[pend.length - 1];
    // Si la tarjeta se quedó con el id de un mensaje que no era el último (varios audios seguidos) y ya trae los de después, un archivo
    // del mismo tamaño que otro de la tarjeta es el mismo mensaje: no se añade otra vez (el id sí pasa al último).
    const tamanos = new Set();
    for (const m of (ult < 0 ? (x.mensajes || []) : [])) { const t = tamanoFichero(m); if (t) tamanos.add(t); }
    const nuevos = pend.map(d => d.mensaje).filter(m => { const t = tamanoFichero(m); return !t || !tamanos.has(t); });
    const mensajes = (ult < 0 ? (x.mensajes || []) : []).concat(nuevos);
    const nuevoId = x.clave + ':' + ultimo.wamid;
    const v = escribirTarjeta(x, id, antes, nuevoId, mensajes, ultimo.fecha, 'desde tu WhatsApp del Mac');
    if (v === 'hecho') transcribirAudios(nuevoId, mensajes);
    return v;
  }
  function tamanoFichero(m) {
    if (!m || typeof m !== 'object') return 0;
    const f = m.audio ? ['audios', m.audio] : m.imagen ? ['fotos', m.imagen] : m.adjunto ? ['adjuntos', m.adjunto] : null;
    if (!f || /[\\/]/.test(String(f[1]))) return 0;
    try { return fs.statSync(path.join(carpeta, f[0], String(f[1]))).size; } catch { return 0; }
  }
  // Lo único que escribe en bandeja.json: solo esa tarjeta, entera y con .tmp + rename, y nunca si ha llegado otra pasada mientras
  // miraba (cambia el mtime o hay una bandeja.json.tmp reciente) ni si la tarjeta ya no está.
  function escribirTarjeta(x, id, antes, nuevoId, mensajes, fechaIso, desde) {
    const b = leer(BANDEJA, null);
    const k = b && Array.isArray(b.elementos) ? b.elementos.findIndex(e => e && e.id === id) : -1;
    if (mtime(BANDEJA) !== antes || k < 0 || Date.now() - mtime(BANDEJA + '.tmp') < 120000) { ponerRefresco(id, { estado: 'pasada' }); return 'pasada'; }
    const hora = new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' });
    b.elementos[k] = Object.assign({}, b.elementos[k], { id: nuevoId, cuando: cuandoTexto(fechaIso), fecha: new Date(fechaIso).toISOString(), mensajes,
      nota: `Actualizado solo este chat a las ${hora}${desde ? ' (' + desde + ')' : ''}. La respuesta propuesta es la de antes: la próxima pasada la rehace.` });
    const tmp = BANDEJA + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(b, null, 1), { mode: 0o600 });
    fs.renameSync(tmp, BANDEJA);
    // Lo que escribiste en la tarjeta (respuesta editada, comentario para Claude) sigue con ella.
    const e = leerEstado(), viejo = e.items[id] || {}, nuevo = Object.assign({}, e.items[nuevoId]);
    for (const c of ['texto', 'comentario']) if (typeof viejo[c] === 'string' && typeof nuevo[c] !== 'string') nuevo[c] = viejo[c];
    nuevo.refresco = { estado: 'hecho', fecha: new Date().toISOString() };
    e.items[nuevoId] = nuevo; e.items[id] = Object.assign({}, viejo, { refresco: { estado: 'hecho', nuevo: nuevoId, fecha: new Date().toISOString() } });
    escribirEstado(e);
    return 'hecho';
  }
  async function transcribir(f) {
    const wav = path.join(os.tmpdir(), 'buzon-' + crypto.randomBytes(6).toString('hex') + '.wav');
    const texto = await new Promise(ok => execFile(WHISPER[0], ['-y', '-loglevel', 'error', '-i', f, '-ar', '16000', '-ac', '1', wav], { timeout: 60000 }, e1 => {
      if (e1) return ok('');
      execFile(WHISPER[1], ['-m', WHISPER[2], '-l', 'es', '-nt', '-np', '-f', wav], { timeout: 120000, maxBuffer: 5 * 1024 * 1024 }, (e2, out) => ok(e2 ? '' : String(out || '').replace(/\s+/g, ' ').trim()));
    }));
    try { fs.unlinkSync(wav); } catch {}
    return texto;
  }
  // Los audios nuevos que trae la base local llegan sin transcripción: se transcriben en el Mac (whisper.cpp, sin servicios de
  // fuera) por detrás y se ponen en su sitio de la tarjeta, con las mismas precauciones. Si algo falla, queda el audio sin texto.
  async function transcribirAudios(id, mensajes) {
    if (!WHISPER.every(f => fs.existsSync(f))) return;
    for (const m of mensajes) {
      if (!m || typeof m !== 'object' || !m.audio || m.texto) continue;
      const f = path.join(carpeta, 'audios', m.audio);
      if (!ARCHIVO_RE.audios.test(m.audio) || !fs.existsSync(f)) continue;
      const texto = await transcribir(f);
      if (!texto) continue;
      const b = leer(BANDEJA, null), k = b && Array.isArray(b.elementos) ? b.elementos.findIndex(e => e && e.id === id) : -1;
      const mm = k >= 0 && Array.isArray(b.elementos[k].mensajes) ? b.elementos[k].mensajes.find(y => y && typeof y === 'object' && y.audio === m.audio) : null;
      if (!mm || mm.texto || Date.now() - mtime(BANDEJA + '.tmp') < 120000) continue;
      mm.texto = texto;
      const tmp = BANDEJA + '.' + process.pid + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(b, null, 1), { mode: 0o600 });
      fs.renameSync(tmp, BANDEJA);
    }
  }

  function ponerRefresco(id, r) {
    const e = leerEstado(); e.items[id] = Object.assign({}, e.items[id], { refresco: Object.assign({ fecha: new Date().toISOString() }, r) });
    escribirEstado(e);
  }
  // «Escribió hoy a las 19:53» / «Escribió ayer…» / «Escribió el sábado 28…», como la pasada.
  function cuandoTexto(iso) {
    const d = new Date(iso); if (isNaN(d)) return '';
    const hm = d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' });
    const dia = t => new Date(t).toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid' });
    if (dia(d) === dia(Date.now())) return 'Escribió hoy a las ' + hm;
    if (dia(d) === dia(Date.now() - 86400000)) return 'Escribió ayer a las ' + hm;
    return 'Escribió el ' + d.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', timeZone: 'Europe/Madrid' }) + ' a las ' + hm;
  }
  // Un mensaje de Zernio tal como lo pinta la tarjeta. Los adjuntos quedan como «aún no lo he podido bajar»: los baja la pasada.
  function comoTarjeta(m) {
    const out = [], adj = Array.isArray(m.adjuntos) ? m.adjuntos : [];
    for (const a of adj) {
      const t = String(a && a.type || '').toLowerCase(), n = String(a && a.name || '').slice(0, 120);
      const tipo = t === 'image' ? 'foto' : t === 'video' ? 'video' : t === 'audio' ? 'audio' : /\.pdf$/i.test(n) ? 'pdf' : 'documento';
      out.push({ falta: true, tipo, nombre: n || { foto: 'Foto', video: 'Vídeo', audio: 'Audio', pdf: 'PDF', documento: 'Documento' }[tipo] });
    }
    const t = typeof m.texto === 'string' ? m.texto.slice(0, 4000) : '';
    if (t) out.push(t);
    if (!out.length) out.push('[mensaje que WhatsApp no deja leer]');
    return out;
  }
  // Lee esa conversación con un Claude de un solo uso que SOLO puede leer Zernio (no enviar) y pone al día solo esa tarjeta de
  // la bandeja. La respuesta propuesta no se toca (la rehace la pasada, que sabe cómo escribes). Si entretanto llega una
  // pasada, no escribe nada: la pasada ya trae lo último.
  function lanzarRefresco(x, id, antes) {
    const z = zernio();
    const prompt = [
      'Lee una conversación de WhatsApp en Zernio y devuélvela tal cual. No hagas nada más, no envíes nada y no preguntes nada.',
      z.cargarLeer,
      `2. Llama a ${z.leer(x.conversacion, x.cuentaZernio, 15)}.`,
      '3. Termina con una sola línea y nada detrás: <<<CHAT {"mensajes":[…]} CHAT>>>, donde cada mensaje es {"id":"<id>","direccion":"<direction>","fecha":"<createdAt>","texto":"<message, literal y entero>","fuente":"<metadata.source o vacío>","adjuntos":[{"type":"<type>","id":"<id>","name":"<name o vacío>"}]}, en el mismo orden. Si la herramienta da error: <<<CHAT {"error":"<el error, corto>"} CHAT>>>.'
    ].join('\n');
    const herramientas = ['ToolSearch', z.t.leer];
    const p = spawn(CLAUDE, ['-p', prompt, '--output-format', 'text', '--max-turns', '6', '--allowedTools', ...herramientas, ...CLAUDE_RAPIDO],
      { cwd: carpeta, env: { ...process.env, PLATAFORMA_ENVIO: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let salida = '';
    p.stdout.on('data', d => { salida += d; if (salida.length > 4e5) salida = salida.slice(-2e5); });
    p.stderr.on('data', () => {});
    const tope = setTimeout(() => { try { p.kill('SIGKILL'); } catch {} }, 3 * 60000);
    p.on('close', async () => {
      clearTimeout(tope);
      let r = null;
      const m = salida.match(/<<<CHAT\s*([\s\S]*?)\s*CHAT>>>/g);
      if (m) { try { r = JSON.parse(m[m.length - 1].replace(/^<<<CHAT\s*/, '').replace(/\s*CHAT>>>$/, '')); } catch { r = null; } }
      if (!r || !Array.isArray(r.mensajes)) return ponerRefresco(id, { estado: 'fallido', motivo: String((r && r.error) || 'Zernio no ha contestado').slice(0, 160) });
      const lista = r.mensajes.filter(y => y && typeof y.id === 'string' && !isNaN(Date.parse(y.fecha)))
        .sort((a, b) => Date.parse(a.fecha) - Date.parse(b.fecha));
      // Por responder = lo que te han escrito después de tu último mensaje (como la pasada).
      let ult = -1; lista.forEach((y, i) => { if (y.direccion === 'outgoing') ult = i; });
      const pend = lista.slice(ult + 1).filter(y => y.direccion === 'incoming' && y.fuente !== 'coexistence_history');
      if (!pend.length) return ponerRefresco(id, { estado: 'contestado' });
      const ultimoAntes = id.slice(String(x.clave || '').length + 1), nuevoId = x.clave + ':' + pend[pend.length - 1].id;
      if (nuevoId === id) return ponerRefresco(id, { estado: 'igual' });
      const i0 = pend.findIndex(y => y.id === ultimoAntes);
      const nuevos = i0 >= 0 ? pend.slice(i0 + 1) : pend;
      // Lo que Zernio no entrega («[Unsupported message]»: stickers, plantillas), entrega sin nada o trae con archivo (fotos, audios, PDF), se
      // mira por su id exacto en la base de WhatsApp del Mac, que sabe su tipo y tiene el archivo; si no está ahí, queda como siempre.
      const mensajes = i0 >= 0 ? (x.mensajes || []).slice() : [];
      for (const y of nuevos) {
        const conArchivo = Array.isArray(y.adjuntos) && y.adjuntos.length > 0;
        const sinLeer = !conArchivo && (!y.texto || /^\[unsupported message\]$/i.test(String(y.texto).trim()));
        const loc = conArchivo || sinLeer ? await leerExacto(y.id) : null;
        mensajes.push(...(loc ? [loc] : comoTarjeta(y)));
      }
      const v = escribirTarjeta(x, id, antes, nuevoId, mensajes, pend[pend.length - 1].fecha, 'con Zernio');
      if (v === 'hecho') transcribirAudios(nuevoId, mensajes);
    });
  }
  // El mensaje con ese id de Zernio, ya como lo pinta la tarjeta, sacado de la base de WhatsApp del Mac (null si no está o no es seguro).
  function leerExacto(wamid) {
    if (!/^wamid\./.test(String(wamid || '')) || !fs.existsSync(LOCAL_PY)) return Promise.resolve(null);
    return new Promise(ok => execFile(PY_WA, ['-I', LOCAL_PY, '--wamid', String(wamid), '--copiar', '--carpeta', carpeta], { timeout: 6000, maxBuffer: 8 * 1024 * 1024 },
      (e, out) => { try { const r = JSON.parse(String(out || '').trim().split('\n').pop()); ok(r && r.seguro && r.mensajes && r.mensajes[0] && r.mensajes[0].mensaje || null); } catch { ok(null); } }));
  }
  // ---------- Enviar un WhatsApp ----------
  //  1. Sin modelo se decide si Zernio puede: si esa persona escribió hace menos de 23 h (la más reciente entre la base local y la
  //     fecha de la tarjeta), Zernio con un Claude ligero; si no (o si Zernio dice que no puede), el emisor sin ventana, directo.
  //  2. Si Zernio no contesta, antes de nada se comprueba si el texto salió (registro del emisor, base local y la conversación en
  //     Zernio): si salió, «enviado»; si consta que no, emisor; si no se puede saber, «sin confirmar: mira el chat» y no se repite.
  //  3. El emisor solo admite una sesión: los envíos salen de uno en uno (cola) y con tiempos largos para un Mac cargado.
  //  4. Si el servidor se reinicia con un envío «enviando», al arrancar se resuelve (recuperarColgados).
  //  5. El texto que se intentó mandar va dentro de `envio.texto`: un guardado tardío de la caja (el de 700 ms) ya no puede cambiarlo
  //     mientras se envía, y si falla, la tarjeta enseña qué se intentó.
  // La base local (whatsapp_local.py) solo vale para un SÍ: con la app del Mac cerrada está parada y no ve lo que salió.
  // Mismo texto, o uno que empieza igual (un Claude puede cambiar un acento al repetirlo): para reconocer lo que salió.
  function parecido(a, b) {
    a = norm(a); b = norm(b);
    if (!a || !b) return false;
    if (a === b) return true;
    const n = Math.min(a.length, b.length); let i = 0; while (i < n && a[i] === b[i]) i++;
    return n >= 12 && i >= Math.min(40, Math.floor(n * 0.85));
  }
  function nota(id, via, dato) {
    try { fs.appendFileSync(path.join(carpeta, 'envios.log'), JSON.stringify(Object.assign({ fecha: new Date().toISOString(), id: String(id).slice(0, 90), via }, dato)) + '\n', { mode: 0o600 }); } catch {}
  }
  function ponerEnvio(id, envio) {
    const e = leerEstado(), it = Object.assign({}, e.items[id]), previo = it.envio || {};
    it.envio = Object.assign({ fecha: new Date().toISOString() }, previo.texto ? { texto: previo.texto } : {}, envio);
    e.items[id] = it; escribirEstado(e);
  }

  // Hasta cuándo puede ir por Zernio. { dentro: true | false | null (no se sabe), ultimo }.
  async function ventanaZernio(x, id) {
    const cand = [], f = Date.parse(x.fecha); if (!isNaN(f)) cand.push(f);
    if (!x.nuevo) {
      const r = await leerLocal(x, id);
      if (r && r.ok && r.ancla) for (const d of (r.despues || [])) if (d && d.dir === 'otro') { const t = Date.parse(d.fecha); if (!isNaN(t)) cand.push(t); }
    }
    if (!cand.length) return { dentro: null, ultimo: null };
    const ultimo = Math.max(...cand);   // la base puede ir parada (app cerrada): vale la más reciente de las dos fuentes
    return { dentro: Date.now() - ultimo < VENTANA_ZERNIO_MS, ultimo };
  }

  // Un Claude de un solo uso que manda el texto por Zernio (ligero: sin ganchos ni complementos). Resuelve con la respuesta que
  // dio ({estado:'enviado'|'prueba'|'fallido', …}) o {estado:'mudo'} si no contestó a tiempo.
  function correrZernio(x, texto, id, soloLeer) {
    const z = zernio();
    const clave = crypto.createHash('sha256').update(id + '\n' + texto).digest('hex').slice(0, 32);   // la misma en cada intento: Zernio no manda dos veces
    const elTexto = 'exactamente el texto que va entre las marcas <<<TEXTO y TEXTO>>> (sin las marcas y sin cambiar nada: ni una coma ni una errata)';
    const enV2 = conv => `2. Llama UNA sola vez a send_message con conversationId ${conv}, SIN accountId (los dos juntos dan error), idempotencyKey "${clave}" y message = ${elTexto}. Si da error, no la repitas.`;
    const paso2 = soloLeer
      ? `2. NO envíes nada (es una prueba): no llames a ${z.n.enviar}.`
      : z.v2 ? enV2(`"${x.conversacion}"`)
      : `2. Llama a messages_send_inbox_message con conversation_id "${x.conversacion}", account_id "${x.cuentaZernio}", idempotency_key "${clave}" y message = exactamente el texto que va entre las marcas <<<TEXTO y TEXTO>>> (sin las marcas y sin cambiar nada: ni una coma ni una errata).`;
    const buscar = x.nuevo
      ? z.v2 ? `1b. Busca la conversación de WhatsApp con el número ${x.telefono}: list_conversations con platform «whatsapp»${x.cuentaZernio ? `, accountId "${x.cuentaZernio}"` : ''} y limit 100 (y las páginas siguientes con cursor = pagination.nextCursor si hace falta); vale la que tenga ese número como participante (participantId, sin el +). Usa su id en los pasos 2 y 3. Si no hay ninguna, no llames a send_message: termina con {"estado":"fallido","motivo":"sin conversación"}.`
      : `1b. Busca la conversación de WhatsApp con el número ${x.telefono}: messages_list_inbox_conversations con platform «whatsapp»${x.cuentaZernio ? `, account_id "${x.cuentaZernio}"` : ''} y limit 100 (y las páginas siguientes si hace falta); vale la que tenga ese número como participante (participantId o teléfono, sin el +). Usa su id y su accountId en los pasos 2 y 3. Si no hay ninguna, no llames a messages_send_inbox_message: termina con {"estado":"fallido","motivo":"sin conversación"}.`
      : '';
    const paso2n = x.nuevo && !soloLeer
      ? z.v2 ? enV2('= el id de esa conversación')
      : `2. Llama a messages_send_inbox_message con el conversation_id y el account_id de esa conversación, idempotency_key "${clave}" y message = exactamente el texto que va entre las marcas <<<TEXTO y TEXTO>>> (sin las marcas y sin cambiar nada: ni una coma ni una errata).`
      : paso2;
    const num = String(x.telefono || '').replace(/\D/g, ''), pila = nombrePila(x.titulo);
    const cuentaPl = x.cuentaZernio ? `"${x.cuentaZernio}"` : 'el accountId de la cuenta de WhatsApp que salió en el paso 1b';
    // Fuera de las 24 h lo manda el emisor; la plantilla, solo si has puesto la tuya en BUZON_PLANTILLA.
    const paso2b = soloLeer || !num || !pila || !PLANTILLA ? ''
      : z.v2 ? `2b. Solo si el paso 2 dio error porque han pasado más de 24 h (131047, «re-engagement», «24 hour», «outside the window») o si no había conversación: envíalo con la plantilla, con send_message SIN conversationId: accountId ${cuentaPl}, to "+${num}", idempotencyKey "${clave}-p" y template {"name": "${PLANTILLA}", "language": "es", "components": [{"type": "body", "parameters": [{"type": "text", "text": ${JSON.stringify(pila)}}, {"type": "text", "text": <el texto que va entre las marcas <<<LINEA y LINEA>>>, sin las marcas y sin cambiar nada>}]}]}. Si la plantilla no está aprobada o da error, termina con {"estado":"fallido","motivo":"<el error, corto y en español>"}. Si sale bien, en el paso 3 lee la conversación que te devuelve (conversationId).`
      : `2b. Solo si el paso 2 dio error porque han pasado más de 24 h (131047, «re-engagement», «24 hour», «outside the window») o si no había conversación: envíalo con la plantilla. Usa ToolSearch para cargar «zernio call_tool» y llama a call_tool con name "messages_create_inbox_conversation" y arguments {"account_id": ${cuentaPl}, "participant_id": "${num}", "template_name": "${PLANTILLA}", "template_language": "es", "template_params": [${JSON.stringify(pila)}, <el texto que va entre las marcas <<<LINEA y LINEA>>>, sin las marcas y sin cambiar nada>]}. Con call_tool no llames a ninguna otra herramienta. Si la plantilla no está aprobada o da error, termina con {"estado":"fallido","motivo":"<el error, corto y en español>"}. Si sale bien, en el paso 3 lee la conversación que te devuelve.`;
    const prompt = [
      'Envía un WhatsApp por Zernio y di cómo ha ido. No hagas nada más y no preguntes nada.',
      z.cargarEnviar(x.nuevo, soloLeer),
      buscar, paso2n, paso2b || (soloLeer ? '' : '2b. Si el paso 2 da error porque han pasado más de 24 h (131047, «re-engagement», «24 hour», «outside the window»), no intentes nada más: termina con {"estado":"fallido","motivo":"fuera de 24 h"}.'),
      z.v2 ? `3. Lee la conversación (list_conversation_messages, conversationId ${x.nuevo ? '= el id de esa conversación' : `"${x.conversacion}"`}, sort "sent-desc", limit 5, sin accountId) y mira el deliveryStatus de tu mensaje; si sale «pending», «queued» o «sent», vuelve a leerla, hasta 3 veces.`
        : x.nuevo ? '3. Lee esa conversación (messages_get_inbox_conversation_messages, sort_order desc, limit 5) y mira el deliveryStatus de tu mensaje; si sale «pending» o «sent», vuelve a leerla, hasta 3 veces.'
        : `3. Lee la conversación (messages_get_inbox_conversation_messages, conversation_id "${x.conversacion}", account_id "${x.cuentaZernio}", sort_order desc, limit 5) y mira el deliveryStatus de tu mensaje; si sale «pending» o «sent», vuelve a leerla, hasta 3 veces.`,
      '4. Termina con una sola línea JSON y nada detrás: {"estado":"enviado","detalle":"<deliveryStatus>"} si salió sent, delivered o read; {"estado":"fallido","motivo":"<el error, corto y en español>"} si no.' + (soloLeer ? ' En esta prueba, {"estado":"prueba","detalle":"<deliveryStatus del último mensaje>"}.' : ''),
      '<<<TEXTO', texto, 'TEXTO>>>',
      paso2b ? '<<<LINEA' : '', paso2b ? textoPlantilla(texto) : '', paso2b ? 'LINEA>>>' : ''
    ].filter(Boolean).join('\n');
    const herramientas = ['ToolSearch'].concat(soloLeer ? [] : [z.t.enviar], [z.t.leer], x.nuevo ? [z.t.listar] : [], paso2b ? [z.t.plantilla] : []);
    return new Promise(ok => {
      let salida = '', fin = false;
      const p = spawn(CLAUDE, ['-p', prompt, '--output-format', 'text', '--max-turns', x.nuevo ? '20' : '12', '--allowedTools', ...herramientas, ...CLAUDE_LIGERO],
        { cwd: carpeta, env: { ...process.env, PLATAFORMA_ENVIO: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
      const cierra = r => { if (fin) return; fin = true; clearTimeout(t); ok(r); };
      p.stdout.on('data', d => { salida += d; if (salida.length > 2e5) salida = salida.slice(-1e5); });
      p.stderr.on('data', d => { salida += d; if (salida.length > 2e5) salida = salida.slice(-1e5); });
      const t = setTimeout(() => { try { p.kill('SIGKILL'); } catch {} }, tope(120000));
      p.on('error', () => cierra({ estado: 'mudo' }));
      p.on('close', () => {
        let r = null;
        for (const m of salida.match(/\{[^{}]*"estado"[^{}]*\}/g) || []) { try { r = JSON.parse(m); } catch {} }
        cierra(r && ['enviado', 'prueba', 'fallido'].includes(r.estado) ? r : { estado: 'mudo' });
      });
    });
  }

  // ¿Salió ya ese texto en esa conversación? Registro del emisor → base local (solo un SÍ) → conversación en Zernio (lectura).
  // { si: true, via, detalle } | { si: false } (consta que no) | { si: null } (no se puede saber: nunca se repite).
  async function seHaEnviado(ctx) {
    const { x, id, texto, desde } = ctx, num = telNorm(x.telefono);
    const reg = enRegistro(num, hTexto(texto), desde);
    if (reg) return { si: true, via: 'whatsapp', detalle: reg.ack >= 2 ? 'entregado' : 'enviado' };
    if (!x.nuevo) {
      const r = await leerLocal(x, id);
      if (r && r.ok && r.ancla && (r.despues || []).some(d => d && d.dir === 'yo' && Date.parse(d.fecha) >= desde - 60000 && parecido(textoDe(d.mensaje), texto)))
        return { si: true, via: 'whatsapp', detalle: 'comprobado en tu WhatsApp del Mac' };
    }
    const z = await mirarZernio(x, texto, desde);
    if (z === 'si') return { si: true, via: 'zernio', detalle: 'comprobado en Zernio' };
    if (z === 'no') return { si: false };
    return { si: null };
  }
  function enRegistro(num, huella, desde) {
    try {
      for (const l of fs.readFileSync(ENVIOS_WA, 'utf8').split('\n').reverse()) {
        if (!l.trim()) continue;
        let r; try { r = JSON.parse(l); } catch { continue; }
        if (r && r.hTexto === huella && r.ack >= 1 && Date.parse(r.fecha) >= desde - 60000 && (!num || String(r.titulo || '').replace(/\D/g, '').includes(num))) return r;
      }
    } catch {}
    return null;
  }
  // Lee la conversación en Zernio (un Claude rápido que solo puede leer): 'si' | 'no' | null (no contestó o no hay conversación que mirar).
  // Un mensaje saliente posterior al intento, que no ha fallado y se parece al texto (empieza igual) = salió; si no hay ninguno así, no salió.
  function mirarZernio(x, texto, desde) {
    if (x.nuevo || !/^[A-Za-z0-9_-]{6,80}$/.test(x.conversacion || '') || !/^[A-Za-z0-9_-]{6,80}$/.test(x.cuentaZernio || '') || !CLAUDE) return Promise.resolve(null);
    const z = zernio();
    const prompt = [
      'Lee una conversación de WhatsApp en Zernio y devuélvela tal cual. No hagas nada más, no envíes nada y no preguntes nada.',
      z.cargarLeer,
      `2. Llama a ${z.leer(x.conversacion, x.cuentaZernio, 8)}.`,
      '3. Termina con una sola línea y nada detrás: <<<CHAT {"mensajes":[…]} CHAT>>>, donde cada mensaje es {"direccion":"<direction>","fecha":"<createdAt>","entrega":"<deliveryStatus>","texto":"<message, literal y entero>"}, en el mismo orden. Si la herramienta da error: <<<CHAT {"error":"<el error, corto>"} CHAT>>>.'
    ].join('\n');
    const herramientas = ['ToolSearch', z.t.leer];
    return new Promise(ok => {
      let salida = '', fin = false;
      const p = spawn(CLAUDE, ['-p', prompt, '--output-format', 'text', '--max-turns', '6', '--allowedTools', ...herramientas, ...CLAUDE_RAPIDO],
        { cwd: carpeta, env: { ...process.env, PLATAFORMA_ENVIO: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
      const cierra = r => { if (fin) return; fin = true; clearTimeout(t); ok(r); };
      p.stdout.on('data', d => { salida += d; if (salida.length > 4e5) salida = salida.slice(-2e5); });
      p.stderr.on('data', () => {});
      const t = setTimeout(() => { try { p.kill('SIGKILL'); } catch {} }, tope(90000));
      p.on('error', () => cierra(null));
      p.on('close', () => {
        let r = null;
        const m = salida.match(/<<<CHAT\s*([\s\S]*?)\s*CHAT>>>/g);
        if (m) { try { r = JSON.parse(m[m.length - 1].replace(/^<<<CHAT\s*/, '').replace(/\s*CHAT>>>$/, '')); } catch { r = null; } }
        if (!r || !Array.isArray(r.mensajes)) return cierra(null);
        const salientes = r.mensajes.filter(y => y && y.direccion === 'outgoing' && Date.parse(y.fecha) >= desde - 60000 && !/fail/i.test(String(y.entrega || '')));
        cierra(salientes.some(y => parecido(y.texto, texto)) ? 'si' : 'no');
      });
    });
  }

  // Envío con el emisor sin ventana: una vez, sin matar nunca el proceso (corrompe la sesión; tiene sus propios topes, que aquí se
  // alargan para un Mac cargado). Salidas: 0 enviado · 8 ya había salido igual (6 h) · 5 salió sin confirmar · 6 sin WhatsApp ·
  // 12 sesión ocupada · 10 pide QR · 4 la página no quedó usable (no salió nada) · 3 tiempo global y 1 error (pudo salir algo).
  function correrEmisor(num, texto) {
    return new Promise(ok => {
      const tmp = path.join(os.tmpdir(), 'buzon-wa-' + crypto.randomBytes(6).toString('hex') + '.txt');
      try { fs.writeFileSync(tmp, texto, { mode: 0o600 }); } catch (e) { return ok({ code: null, salida: String(e.message || e), ack: 0 }); }
      const env = { ...process.env, ESPERA_MAX: process.env.ESPERA_MAX || '600000', TIMEOUT_MS: process.env.TIMEOUT_MS || '1200000' };
      const p = spawn(process.execPath, [EMISOR, '+' + num, '--texto', tmp], { cwd: path.dirname(EMISOR), env, stdio: ['ignore', 'pipe', 'pipe'] });
      let salida = '';
      p.stdout.on('data', d => { salida += d; if (salida.length > 1e5) salida = salida.slice(-5e4); });
      p.stderr.on('data', d => { salida += d; if (salida.length > 1e5) salida = salida.slice(-5e4); });
      p.on('error', e => { try { fs.unlinkSync(tmp); } catch {} ok({ code: null, salida: String(e.message || e), ack: 0 }); });
      p.on('close', code => { try { fs.unlinkSync(tmp); } catch {} ok({ code, salida, ack: Number((salida.match(/ack (\d)/) || [])[1] || 0) }); });
    });
  }
  // En cola: de uno en uno. 12 (sesión ocupada, la tiene otro) se reintenta hasta ~10 min; 4 (página sin arrancar, no salió nada), 2 veces.
  function enEmisor(num, texto) {
    const turno = colaEmisor.then(async () => {
      for (let intento = 1; ; intento++) {
        const r = await correrEmisor(num, texto);
        if ((r.code === 12 && intento < 20) || (r.code === 4 && intento < 3)) { await dormir(REINTENTO_MS * (r.code === 4 ? 1.5 : 1)); continue; }
        return r;
      }
    });
    colaEmisor = turno.catch(() => {});
    return turno;
  }

  async function procesarEnvio(x, texto, id, opciones) {
    const soloLeer = !!opciones.soloLeer, num = telNorm(x.telefono);
    const desde = Date.parse(((leerEstado().items[id] || {}).envio || {}).fecha) || Date.now();
    const ctx = { x, id, texto, desde };
    const fin = (envio, dato) => { ponerEnvio(id, envio); nota(id, envio.via || '-', Object.assign({ estado: envio.estado, detalle: envio.detalle || envio.motivo || '', ms: Date.now() - desde }, dato)); };
    if (soloLeer) {
      const r = await correrZernio(x, texto, id, true);
      return r.estado === 'prueba' ? fin({ estado: 'prueba', detalle: String(r.detalle || '').slice(0, 60), via: 'zernio' }) : fin({ estado: 'fallido', motivo: String(r.motivo || 'Zernio no ha contestado').slice(0, 200) });
    }
    let motivoZ = '';
    const v = await ventanaZernio(x, id);
    nota(id, 'decide', { dentro: v.dentro, ultimo: v.ultimo ? new Date(v.ultimo).toISOString() : null });
    if (v.dentro !== false && CLAUDE) {
      const r = await correrZernio(x, texto, id, false);
      if (r.estado === 'enviado') return fin({ estado: 'enviado', detalle: String(r.detalle || '').slice(0, 60), via: 'zernio' });
      if (r.estado === 'fallido') motivoZ = String(r.motivo || 'Zernio no ha podido').slice(0, 120);
      else {
        // Zernio no ha contestado: puede haber salido. Se mira antes de hacer nada más.
        const c = await seHaEnviado(ctx);
        if (c.si) return fin({ estado: 'enviado', detalle: c.detalle, via: c.via }, { tras: 'zernio mudo' });
        if (c.si === null) return fin({ estado: 'fallido', motivo: 'sin confirmar: Zernio no ha contestado y no he podido ver si salió; mira el chat antes de repetir' }, { tras: 'zernio mudo' });
        motivoZ = 'no ha contestado y consta que no salió';
      }
    } else if (v.dentro === false) motivoZ = 'han pasado más de 23 h desde su último mensaje';
    if (!num || !fs.existsSync(EMISOR)) return fin({ estado: 'fallido', motivo: motivoZ ? 'Zernio no puede (' + motivoZ + ') y este ordenador no tiene el emisor de WhatsApp' : 'no tengo cómo enviarlo desde aquí' });
    const r = await enEmisor(num, texto);
    nota(id, 'emisor', { code: r.code, ack: r.ack, cola: String(r.salida || '').trim().split('\n').slice(-2).join(' | ').replace(/\s+/g, ' ').slice(0, 240) });
    const dec = ' (' + (motivoZ ? 'Zernio: ' + motivoZ + '; ' : '') + 'emisor: código ' + r.code + ')';
    if (r.code === 0) return fin({ estado: 'enviado', detalle: r.ack >= 2 ? 'entregado' : 'enviado', via: 'whatsapp' });
    if (r.code === 8) return fin({ estado: 'enviado', detalle: 'ya había salido', via: 'whatsapp' });
    if (r.code === 6) return fin({ estado: 'fallido', motivo: 'ese número no tiene WhatsApp' });
    if (r.code === 10) return fin({ estado: 'fallido', motivo: 'tu WhatsApp sin ventana pide volver a vincularse (QR): no ha salido nada' });
    if (r.code === 4 || r.code === 11 || r.code === 2 || r.code === 7 || r.code === 12)
      return fin({ estado: 'fallido', motivo: (r.code === 12 ? 'la sesión de WhatsApp estuvo ocupada más de 10 min' : 'WhatsApp no arrancó a tiempo (el Mac va muy cargado)') + ': no ha salido nada, vuelve a pulsar Enviar' + dec });
    // 5, 3, 1 o sin código: puede haber salido algo. Se comprueba, nunca se repite a ciegas.
    const c = await seHaEnviado(ctx);
    if (c.si) return fin({ estado: 'enviado', detalle: c.detalle, via: c.via }, { tras: 'emisor ' + r.code });
    if (c.si === false) return fin({ estado: 'fallido', motivo: 'no ha salido nada' + dec });
    return fin({ estado: 'fallido', motivo: 'sin confirmar: mira el chat antes de repetir' + dec });
  }
  function lanzarEnvio(x, texto, id, opciones = {}) {
    activos.add(id);
    procesarEnvio(x, texto, id, opciones)
      .catch(e => { try { ponerEnvio(id, { estado: 'fallido', motivo: 'error al enviar (' + String((e && e.message) || e).slice(0, 100) + '): mira el chat antes de repetir' }); } catch {} })
      .finally(() => activos.delete(id));
  }

  // Si el servidor se reinicia con un envío «enviando», el trabajo se pierde y la tarjeta se quedaría así para siempre. Aquí se
  // resuelve: si aún vive un emisor o un Claude de envío (huérfano) se espera; si no, se comprueba si salió y se dice la verdad.
  function hijosVivos() {
    return new Promise(ok => execFile('/bin/ps', ['-axo', 'command'], { timeout: 8000, maxBuffer: 8 * 1024 * 1024 }, (e, out) => {
      const base = path.basename(EMISOR).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      ok(!e && new RegExp(base + '|Envía un WhatsApp por Zernio').test(String(out || '')));
    }));
  }
  async function recuperarColgados() {
    if (recuperando) return;
    recuperando = true;
    try {
      const todos = leerEstado().items;
      for (const id of Object.keys(todos)) {
        const it0 = todos[id], v = it0 && it0.envio;
        if (!v || v.estado !== 'enviando' || activos.has(id)) continue;
        if (/^(correo:|nuevo:correo:)/.test(id)) {
          if (Date.now() - Date.parse(v.fecha) > 3 * 60000) ponerEnvio(id, { estado: 'fallido', motivo: 'sin confirmar: el servidor se reinició mientras se enviaba; mira tus enviados de Gmail antes de repetir' });
          continue;
        }
        if (await hijosVivos()) continue;
        const it = leerEstado().items[id];
        if (!it || !it.envio || it.envio.estado !== 'enviando' || activos.has(id)) continue;
        const texto = it.envio.texto || it.texto || '';
        const b = juntado().bandeja.elementos.find(y => y && y.id === id);
        const x = b || (it.nuevo && it.nuevo.canal === 'whatsapp' ? { nuevo: true, telefono: it.nuevo.telefono, conversacion: '', cuentaZernio: '' } : null);
        if (!x || !texto) { ponerEnvio(id, { estado: 'fallido', motivo: 'sin confirmar: el servidor se reinició mientras se enviaba; mira el chat antes de repetir' }); continue; }
        activos.add(id);
        try {
          const c = await seHaEnviado({ x, id, texto, desde: Date.parse(it.envio.fecha) || Date.now() });
          nota(id, 'recupera', { si: c.si });
          if (c.si) ponerEnvio(id, { estado: 'enviado', detalle: c.detalle, via: c.via });
          else if (c.si === false) ponerEnvio(id, { estado: 'fallido', motivo: 'el servidor se reinició mientras se enviaba y no salió nada: vuelve a pulsar Enviar' });
          else ponerEnvio(id, { estado: 'fallido', motivo: 'sin confirmar: el servidor se reinició mientras se enviaba; mira el chat antes de repetir' });
        } finally { activos.delete(id); }
      }
    } catch {} finally { recuperando = false; }
  }
}
