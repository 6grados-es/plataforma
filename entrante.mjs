// entrante.mjs — hace que los mensajes lleguen SOLOS al Buzón, sin pulsar nada y sin gastar un Claude.
// Solo lee: no contesta, no propone respuesta, no marca como
// leído ni etiqueta nada. Si tienes una pasada de tu IA que propone respuestas, la sigue poniendo ella.
//   WhatsApp  la base de la app de WhatsApp de este Mac (whatsapp_local.py --entrantes). Se mira en cuanto esa base cambia; con la app
//             cerrada no entra nada, y el Buzón lo dice.
//   Correo    las cuentas de Gmail de `entrante.json`, por la API, cada 2 minutos. Solo se bajan los hilos que han cambiado.
// Configuración, en la carpeta del buzón (~/.6grados/buzon/entrante.json). Sin ese archivo no se mira nada:
//   { "whatsapp": true, "dias": 7, "grupos": "<tabla .md con Grupo, Teléfono y Correo, opcional>",
//     "correo": [ { "cuenta": "personal", "permiso": "<lo que guarda permiso-gmail.mjs>", "etiqueta": "Marta" (opcional) } ] }
//   Con `etiqueta`, de esa cuenta entran solo los hilos sin etiqueta propia o con esa (buzón compartido por varias personas).
// Lo que encuentra va a `entrante-visto.json`. bandeja.json no se toca: el Buzón junta los dos al leer (`mezclar`), así que una
// pasada que esté escribiendo nunca pisa un mensaje recién llegado, ni al revés.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const PY = process.env.PLATAFORMA_PY_WA || ['/opt/homebrew/bin/python3', '/usr/local/bin/python3', '/usr/bin/python3'].find(f => fs.existsSync(f));
const WA_DIR = process.env.PLATAFORMA_WA_DIR || path.join(os.homedir(), 'Library', 'Group Containers', 'group.net.whatsapp.WhatsApp.shared');
// Solo para las pruebas: un Google de mentira en este mismo ordenador.
const PRUEBA = /^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.PLATAFORMA_GMAIL_PRUEBA || '') ? process.env.PLATAFORMA_GMAIL_PRUEBA : '';
const GMAIL = (PRUEBA || 'https://gmail.googleapis.com') + '/gmail/v1/users/me/';
const TANDA = 40;   // hilos que se bajan de cada vez: Gmail tiene un tope por minuto
const MARGEN_PASADA = 45 * 60000;   // lo que puede tardar una pasada entre leer y escribir: lo de ese rato no se da por visto

const leer = (f, vacio) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return vacio; } };
const casa = r => String(r || '').replace(/^~(?=\/|$)/, os.homedir());
const ms = f => { const t = Date.parse(f || ''); return isNaN(t) ? 0 : t; };
const wamidDe = id => { const i = String(id || '').indexOf(':wamid.'); return i < 0 ? '' : String(id).slice(i + 1); };

// Un cierre («ok», «gracias», 👍): nadie espera respuesta a eso.
const CIERRE = /^[\s¡!¿?.,;:\-–—…]*(?:(?:ok(?:ey|ay)?|vale(?:\s+gracias)?|ok\s+gracias|(?:muchas\s+|mil\s+)?gracias(?:\s+(?:a\s+ti|de\s+nuevo|de\s+antemano|crack|máquina|tío))?|perfecto|genial|estupendo|de\s+nada|entendido|enterado|recibido|listo|hecho|igualmente|(?:un\s+)?abrazo|besos?)|[\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}\uFE0F\s]+)[\s¡!¿?.,;:\-–—…\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}\uFE0F]*$/iu;
export const soloCierre = l => l.length > 0 && l.every(m => typeof m === 'string' && m.length <= 60 && CIERRE.test(m));

// ---------- la mezcla: bandeja de la pasada + lo que ha llegado después ----------
// `visto` = entrante-visto.json; `estado` = estado.json; `chats` = lo aprendido de cada chat (clave, nombre, grupo…).
// Regla: manda cómo está el chat AHORA. Contestado después de la tarjeta → sale. Ha escrito más → la tarjeta se pone al día. Espera
// respuesta y no está en la bandeja → tarjeta nueva, salvo que una pasada posterior ya lo mirara y decidiera que no.
export function mezclar(bandeja, visto, estado, chats = {}) {
  const b = bandeja && Array.isArray(bandeja.elementos) ? bandeja : { elementos: [] };
  if (!visto) return { bandeja: b, estado };
  const items = estado.items || {}, sale = [], porTel = new Map(), porHilo = new Map();
  for (const c of (visto.whatsapp && visto.whatsapp.chats) || []) porTel.set(c.tel, c);
  for (const [cuenta, x] of Object.entries(visto.correo || {})) for (const h of x.hilos || []) porHilo.set(cuenta + ':' + h.hilo, h);
  const hayTarjeta = new Set(), nuevoEstado = Object.assign({}, items);
  const hereda = (viejo, nuevo) => { // lo que escribiste en la tarjeta sigue con ella cuando el chat avanza
    const v = items[viejo], n = Object.assign({}, items[nuevo]); if (!v) return;
    for (const k of ['texto', 'comentario']) if (typeof v[k] === 'string' && typeof n[k] !== 'string') n[k] = v[k];
    if (Object.keys(n).length) nuevoEstado[nuevo] = n;
  };
  const enviada = id => { const e = items[id] && items[id].envio; return !!(e && ['enviando', 'enviado', 'abierto', 'fallido'].includes(e.estado)); };
  for (const x of b.elementos) {
    if (!x || !x.id) continue;
    if (x.canal === 'whatsapp' && x.telefono) {
      const tel = String(x.telefono).replace(/\D/g, ''), c = porTel.get(tel), w = wamidDe(x.id);
      hayTarjeta.add('w:' + tel);
      if (!c || !w) { sale.push(x); continue; }
      const k = c.pend.findIndex(p => p.wamid === w);
      if (!c.pend.length) { if (c.mio && ms(c.mio) > ms(x.fecha) && ms(x.fecha) && !enviada(x.id)) continue; sale.push(x); continue; }
      const ult = c.pend[c.pend.length - 1], env = items[x.id] && items[x.id].envio;
      if (env && env.estado === 'enviando') { sale.push(x); continue; }
      if (ult.wamid === w || ms(ult.fecha) <= ms(x.fecha)) { sale.push(x); continue; }
      const sigue = k >= 0, id = x.clave + ':' + ult.wamid;   // sigue = no has contestado desde esa tarjeta
      const n = Object.assign({}, x, { id, fecha: ult.fecha, tipo: x.tipo === 'noresponder' && !soloCierre(c.pend.slice(k + 1).map(p => p.mensaje)) ? 'mensaje' : x.tipo,
        mensajes: (sigue ? x.mensajes || [] : []).concat(c.pend.slice(sigue ? k + 1 : 0).map(p => p.mensaje)), entrante: true });
      n.nota = sigue && x.respuesta ? 'Ha escrito más. La respuesta propuesta es la de antes: la próxima pasada la rehace.' : 'Acaba de llegar.';
      if (!sigue) delete n.respuesta; else hereda(x.id, id);
      sale.push(n); continue;
    }
    if (x.canal === 'correo') {
      const p = String(x.id).split(':'), h = porHilo.get(p[1] + ':' + p[2]);
      hayTarjeta.add('c:' + p[1] + ':' + p[2]);
      if (!h || h.msg === p[3] || ms(h.fecha) <= ms(x.fecha)) { sale.push(x); continue; }
      if (h.mio) { if (enviada(x.id)) sale.push(x); continue; }
      const id = ['correo', p[1], p[2], h.msg].join(':'); hereda(x.id, id);
      sale.push(Object.assign({}, x, { id, fecha: h.fecha, asunto: h.asunto, para: h.para || x.para, mensajes: [h.texto], entrante: true,
        nota: x.respuesta ? 'Ha escrito más. La respuesta propuesta es la de antes: la próxima pasada la rehace.' : 'Acaba de llegar.' }));
      continue;
    }
    sale.push(x);
  }
  const mirada = ms(b.actualizado) - MARGEN_PASADA, nuevos = [];
  for (const [tel, c] of porTel) {
    if (hayTarjeta.has('w:' + tel) || !c.pend.length) continue;
    const ult = c.pend[c.pend.length - 1]; if (ms(ult.fecha) <= mirada) continue;
    const y = chats['w:' + tel] || {}, clave = y.clave || 'whatsapp:tel-' + tel, mensajes = c.pend.map(p => p.mensaje);
    nuevos.push(Object.assign({ id: clave + ':' + ult.wamid, clave, canal: 'whatsapp', cuenta: 'personal', grupo: y.grupo || c.grupo || 'Sin clasificar',
      tipo: soloCierre(mensajes) ? 'noresponder' : 'mensaje', titulo: y.titulo || c.nombre || '+' + tel, telefono: tel, fecha: ult.fecha, mensajes, entrante: true,
      nota: 'Acaba de llegar.' }, y.conversacion ? { conversacion: y.conversacion } : {}, y.cuentaZernio ? { cuentaZernio: y.cuentaZernio } : {}));
  }
  for (const [k, h] of porHilo) {
    if (hayTarjeta.has('c:' + k) || h.mio || ms(h.fecha) <= mirada) continue;
    const cuenta = k.slice(0, k.indexOf(':')), clave = 'correo:' + cuenta + ':' + h.para, y = chats['c:' + clave] || {};
    nuevos.push({ id: ['correo', cuenta, h.hilo, h.msg].join(':'), clave, canal: 'correo', cuenta, grupo: y.grupo || h.grupo || 'Sin clasificar', tipo: h.automatico ? 'otra' : 'mensaje',
      titulo: y.titulo || h.nombre || h.para, correo: visto.correo[cuenta].direccion || '', para: h.para, asunto: h.asunto, fecha: h.fecha, mensajes: [h.texto], entrante: true,
      enlace: 'https://mail.google.com/mail/?authuser=' + encodeURIComponent(visto.correo[cuenta].direccion || '') + '#all/' + h.hilo,
      nota: h.automatico ? 'Correo automático o boletín.' : 'Acaba de llegar.' });
  }
  // Un mensaje es el mismo aunque la pasada le ponga la conversación de Zernio y la llegada automática el teléfono: lo que hiciste con él se conserva.
  const porWamid = new Map(); for (const id of Object.keys(items)) { const w = wamidDe(id); if (w) porWamid.set(w, id); }
  const ignorados = Object.assign({}, estado.ignorados), lista = nuevos.sort((a, z) => ms(z.fecha) - ms(a.fecha)).concat(sale);
  for (const x of lista) {
    const w = wamidDe(x.id), otro = w && porWamid.get(w);
    if (otro && otro !== x.id && !items[x.id]) nuevoEstado[x.id] = Object.assign({}, items[otro], nuevoEstado[x.id]);
    const t = x.telefono && 'whatsapp:tel-' + String(x.telefono).replace(/\D/g, '');
    if (t && ignorados[t] && !ignorados[x.clave]) ignorados[x.clave] = ignorados[t];
  }
  return { bandeja: Object.assign({}, b, { elementos: lista }), estado: Object.assign({}, estado, { items: nuevoEstado, ignorados }) };
}

// Lo que se sabe de cada chat por las tarjetas que han pasado por el Buzón, para que uno que vuelve a escribir salga con su nombre y su grupo.
export function aprenderChats(chats, elementos) {
  let cambia = false;
  for (const x of elementos || []) {
    if (!x || !x.clave || x.entrante) continue;
    const k = x.canal === 'whatsapp' && x.telefono ? 'w:' + String(x.telefono).replace(/\D/g, '') : x.canal === 'correo' ? 'c:' + x.clave : ''; if (!k) continue;
    const v = { clave: x.clave, titulo: x.titulo, grupo: x.grupo };
    for (const c of ['conversacion', 'cuentaZernio']) if (x[c]) v[c] = x[c];
    const y = Object.assign({}, chats[k], v); if (/:tel-/.test(v.clave) && chats[k] && !/:tel-/.test(chats[k].clave || '')) y.clave = chats[k].clave;
    if (JSON.stringify(y) !== JSON.stringify(chats[k])) { chats[k] = y; cambia = true; }
  }
  return cambia;
}

// ---------- Gmail por la API, solo lectura ----------
const llaves = new Map();
async function llave(permiso) {
  const y = llaves.get(permiso); if (y && y.hasta > Date.now() + 60000) return y.t;
  const c = leer(casa(permiso), null); if (!c || !c.refresh_token) throw new Error('falta el permiso de Gmail');
  const r = await fetch((PRUEBA || 'https://oauth2.googleapis.com') + '/token', { method: 'POST', signal: AbortSignal.timeout(20000),
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: c.refresh_token, client_id: c.client_id, client_secret: c.client_secret }) });
  if (!r.ok) throw new Error(r.status === 400 ? 'el permiso de Gmail ha caducado' : 'Google respondió ' + r.status);
  const j = await r.json(); llaves.set(permiso, { t: j.access_token, hasta: Date.now() + j.expires_in * 1000 }); return j.access_token;
}
async function gmail(permiso, ruta) {
  const r = await fetch(GMAIL + ruta, { headers: { Authorization: 'Bearer ' + await llave(permiso) }, signal: AbortSignal.timeout(20000) });
  if (r.status === 429 || (r.status === 403 && /rateLimit|quota/i.test(await r.clone().text()))) throw Object.assign(new Error('Gmail pide ir más despacio'), { tope: true });
  if (!r.ok) throw new Error('Gmail respondió ' + r.status); return r.json();
}
const cab = (m, n) => ((m.payload && m.payload.headers || []).find(h => h.name.toLowerCase() === n) || {}).value || '';
const direccion = t => { const m = /<([^<>\s]+@[^<>\s]+)>/.exec(t) || /([^\s<>",;]+@[^\s<>",;]+)/.exec(t); return m ? m[1].toLowerCase() : ''; };
const entidades = t => t.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#(\d+);/g, (a, n) => { try { return String.fromCodePoint(+n); } catch { return ''; } }).replace(/&amp;/g, '&');
export function cuerpo(p) {
  const partes = { plano: '', html: '' };
  (function ve(x) { if (!x) return; if (x.body && x.body.data && !x.filename) { const t = Buffer.from(x.body.data, 'base64url').toString('utf8');
    if (x.mimeType === 'text/plain') partes.plano += t; else if (x.mimeType === 'text/html') partes.html += t; } (x.parts || []).forEach(ve); })(p);
  let t = partes.plano || entidades(partes.html.replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, '').replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, '\n').replace(/<[^>]+>/g, ''));
  t = t.replace(/\r/g, '').split(/\n(?:>|El .{5,120} escribió:|On .{5,120} wrote:|-{2,} ?(?:Mensaje original|Original Message|Forwarded))/)[0];
  return t.replace(/[ \t\u00a0\u200b-\u200f\u034f]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, 6000);
}
const AUTO_DE = /^(no-?reply|noreply|no-?responder|donotreply|notif|newsletter|mailer-daemon|postmaster|bounce|alerts?|updates?|marketing|billing)\b|[.+_-]no-?reply|noreply@/i;
export function hiloDe(th, mia) {
  const l = (th.messages || []).filter(m => !(m.labelIds || []).some(e => e === 'DRAFT' || e === 'TRASH' || e === 'SPAM')).sort((a, b) => a.internalDate - b.internalDate);
  const u = l[l.length - 1]; if (!u) return null;
  const de = cab(u, 'from'), et = u.labelIds || [], quien = direccion(de), resp = direccion(cab(u, 'reply-to')) || quien;
  const automatico = et.some(e => /^CATEGORY_(PROMOTIONS|SOCIAL|FORUMS|UPDATES)$/.test(e)) || AUTO_DE.test(quien) || !!cab(u, 'list-unsubscribe') || /^(bulk|list|junk|auto_reply)$/i.test(cab(u, 'precedence')) || /^auto-(generated|replied)/i.test(cab(u, 'auto-submitted'));
  return { hilo: th.id, msg: u.id, mio: et.includes('SENT') || quien === mia, fecha: new Date(+u.internalDate).toISOString(), para: resp, nombre: de.replace(/<.*/, '').replace(/^["'\s]+|["'\s]+$/g, '').slice(0, 80),
    asunto: cab(u, 'subject').slice(0, 300), automatico, texto: cuerpo(u.payload) || entidades(u.snippet || '') };
}
async function mirarCorreo(c, antes, dias) {
  if (!antes.direccion) antes.direccion = (await gmail(c.permiso, 'profile')).emailAddress.toLowerCase();
  let hilos = [], sig = '';
  do { const r = await gmail(c.permiso, 'threads?maxResults=100&q=' + encodeURIComponent('in:inbox newer_than:' + dias + 'd -category:promotions -category:social -category:forums') + (sig ? '&pageToken=' + sig : '')); hilos = hilos.concat(r.threads || []); sig = r.nextPageToken; } while (sig && hilos.length < 500);
  const de = new Map((antes.hilos || []).map(h => [h.hilo, h])), fuera = antes.fuera || {}, sale = [], fueraYa = {};
  const pide = hilos.filter(t => !(de.has(t.id) && de.get(t.id).h === t.historyId) && fuera[t.id] !== t.historyId);
  const propias = c.etiqueta && pide.length ? new Map((await gmail(c.permiso, 'labels')).labels.filter(l => l.type === 'user').map(l => [l.id, l.name])) : new Map();
  const bajados = new Map(), tanda = pide.slice(0, TANDA); let cortado = false; // vienen del más nuevo al más viejo
  for (let i = 0; i < tanda.length && !cortado; i += 5) {
    const l = await Promise.allSettled(tanda.slice(i, i + 5).map(async t => { bajados.set(t.id, await gmail(c.permiso, 'threads/' + t.id + '?format=full')); }));
    const mal = l.find(x => x.status === 'rejected'); if (mal && !mal.reason.tope) throw mal.reason; cortado = !!mal;
  }
  for (const t of hilos) {
    if (fuera[t.id] === t.historyId) { fueraYa[t.id] = t.historyId; continue; }
    const th = bajados.get(t.id); if (!th) { if (de.has(t.id)) sale.push(de.get(t.id)); continue; }
    if (c.etiqueta && (th.messages || []).some(m => (m.labelIds || []).some(e => propias.has(e) && propias.get(e).toLowerCase() !== c.etiqueta.toLowerCase()))) { fueraYa[t.id] = t.historyId; continue; }
    const h = hiloDe(th, antes.direccion); if (h) sale.push(Object.assign(h, { h: t.historyId }));
  }
  return { direccion: antes.direccion, leido: new Date().toISOString(), hilos: sale, fuera: fueraYa, faltan: pide.length - bajados.size };
}

// ---------- el que está atento ----------
export function crearEntrante(carpeta, { encendido = () => true, alCambiar = () => {} } = {}) {
  const CONF = path.join(carpeta, 'entrante.json'), VISTO = path.join(carpeta, 'entrante-visto.json'), CHATS = path.join(carpeta, 'chats.json');
  let visto = leer(VISTO, null), chats = leer(CHATS, null), timer = null, mirandoWa = false, otraVez = false, mirandoCorreo = false, gruposDe = { m: 0, t: new Map() };
  const guardar = (f, x) => { const t = f + '.' + process.pid + '.tmp'; fs.writeFileSync(t, JSON.stringify(x), { mode: 0o600 }); fs.renameSync(t, f); };
  const conf = () => leer(CONF, null);
  const NO_CUENTA = ['leido', 'faltan', 'rev', 'ultimo', 'app']; // cambian en cada lectura sin que haya nada nuevo que enseñar
  const poner = f => { const antes = JSON.stringify(visto, (k, v) => NO_CUENTA.includes(k) ? undefined : v); visto = f(visto || {}); const cambia = JSON.stringify(visto, (k, v) => NO_CUENTA.includes(k) ? undefined : v) !== antes; if (cambia) visto.rev = Date.now(); guardar(VISTO, visto); if (cambia) alCambiar(); };
  // De quién es cada contacto, por su teléfono o su correo: «| Nombre | Grupo | Teléfono | Correo |». Vale con una de las dos últimas.
  function grupos(c) {
    const f = casa(c.grupos); let m = 0; try { m = fs.statSync(f).mtimeMs; } catch { return new Map(); }
    if (m !== gruposDe.m) { const t = new Map(), l = fs.readFileSync(f, 'utf8').split('\n').filter(x => x.startsWith('|')), cabe = (l[0] || '').split('|').map(x => x.trim().toLowerCase());
      const g = cabe.indexOf('grupo'), n = cabe.findIndex(x => /^tel[eé]fono/.test(x)), k = cabe.findIndex(x => /^(correo|e-?mail)/.test(x));
      if (g > 0) for (const x of l.slice(2)) { const cel = x.split('|'), de = cel[g] || '', tel = n > 0 ? (cel[n] || '').replace(/\D/g, '') : '';
        const grupo = /clientes/i.test(de) ? 'Clientes' : /personal|familia|amig/i.test(de) ? 'Personal' : 'Trabajo';   // lo personal nunca pasa por trabajo
        if (tel.length >= 9) t.set(tel.length === 9 ? '34' + tel : tel, grupo);
        for (const d of (k > 0 && (cel[k] || '').toLowerCase().match(/[^\s<>",;|()[\]]+@[^\s<>",;|()[\]]+/g)) || []) t.set(d.replace(/^mailto:/, ''), grupo); }
      gruposDe = { m, t }; }
    return gruposDe.t;
  }
  function whatsapp() {
    const c = conf(); if (!c || !c.whatsapp || !PY || !encendido()) return Promise.resolve();
    if (mirandoWa) { otraVez = true; return Promise.resolve(); }
    mirandoWa = true;
    return new Promise(ok => execFile(PY, ['-I', path.join(AQUI, 'whatsapp_local.py'), '--entrantes', String(c.dias || 7), '--carpeta', carpeta], { timeout: 45000, maxBuffer: 30 * 1024 * 1024 }, (e, out) => {
      let r = null; try { r = JSON.parse(String(out || '').trim().split('\n').pop()); } catch {}
      if (r && r.ok) { const g = grupos(c); for (const x of r.chats) if (g.has(x.tel)) x.grupo = g.get(x.tel); }
      poner(v => Object.assign({}, v, { whatsapp: r && r.ok ? { leido: new Date().toISOString(), app: r.app, ultimo: r.ultimo, chats: r.chats } : Object.assign({}, v.whatsapp, { error: (r && r.error) || 'no he podido leer el WhatsApp del Mac' }) }));
      mirandoWa = false; if (otraVez) { otraVez = false; pronto(); } ok();
    }));
  }
  async function correo() {
    const c = conf(); if (!c || !Array.isArray(c.correo) || mirandoCorreo || !encendido()) return;
    mirandoCorreo = true;
    try { await Promise.all(c.correo.map(async x => {
      if (!x || !/^[a-z0-9_-]{1,30}$/i.test(x.cuenta || '') || !x.permiso) return;
      const antes = (visto && visto.correo && visto.correo[x.cuenta]) || {};
      let r; try { r = await mirarCorreo(x, Object.assign({}, antes), c.dias || 7); } catch (e) { r = Object.assign({}, antes, { error: /fetch|abort|timeout/i.test(String(e.name) + e.message) ? 'sin conexión' : String(e.message).slice(0, 80) }); }
      const g = grupos(c); for (const h of r.hilos || []) { if (g.has(h.para)) h.grupo = g.get(h.para); else delete h.grupo; }
      if (r.faltan && !r.error) setTimeout(correo, 60000).unref();
      poner(v => Object.assign({}, v, { correo: Object.assign({}, v.correo, { [x.cuenta]: r }) }));
    })); } finally { mirandoCorreo = false; }
  }
  let ultimaWa = 0, ojo = null, ojoDe = 0;
  // WhatsApp escribe a rachas: se espera a que pare y nunca se lee más de una vez cada 10 segundos.
  function pronto() { if (timer) return; timer = setTimeout(() => { timer = null; ultimaWa = Date.now(); whatsapp(); }, Math.max(2000, ultimaWa + 10000 - Date.now())); timer.unref(); }
  // El aviso del sistema de que la base de WhatsApp ha cambiado. Se vigila el archivo donde escribe (la carpeta no avisa) y, si
  // WhatsApp lo ha hecho de nuevo, se vuelve a poner.
  function vigilar() {
    const c = conf(); if (!c || !c.whatsapp) return;
    const f = path.join(WA_DIR, 'ChatStorage.sqlite-wal'); let ino = 0; try { ino = fs.statSync(f).ino; } catch {}
    if (ojo && ino === ojoDe) return;
    if (ojo) { try { ojo.close(); } catch {} ojo = null; }
    if (!ino) return;
    try { ojo = fs.watch(f, e => { pronto(); if (e === 'rename') setTimeout(vigilar, 3000).unref(); }); ojoDe = ino; ojo.unref(); ojo.on('error', () => { try { ojo.close(); } catch {} ojo = null; }); } catch { ojo = null; }
  }
  // Cada 15 segundos, sin leer nada, si ha cambiado algo que el aviso del sistema no cuenta: se ha encendido el Buzón, se ha conectado
  // una cuenta, o WhatsApp estaba cerrado (entonces no existe el archivo que se vigila) y se ha abierto.
  let huellas = null;
  function repasar() {
    const fecha = f => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } }, wal = fs.existsSync(path.join(WA_DIR, 'ChatStorage.sqlite-wal'));
    const h = { conf: encendido() + ' ' + fecha(CONF), wa: wal ? 'abierto' : String(fecha(path.join(WA_DIR, 'ChatStorage.sqlite'))) }, antes = huellas; huellas = h;
    if (!antes) return; vigilar();
    if (h.conf !== antes.conf) { pronto(); correo(); } else if (h.wa !== antes.wa) pronto();
  }
  return {
    arrancar() { vigilar(); repasar(); whatsapp(); correo(); setInterval(repasar, 15000).unref(); setInterval(() => { vigilar(); correo(); }, 120000).unref(); setInterval(whatsapp, 300000).unref(); },
    mirar: () => Promise.all([whatsapp(), correo()]),
    // Lo que ve la web: la bandeja y el estado ya mezclados.
    juntar(bandeja, estado) {
      const c = conf(); if (!c) return { bandeja, estado };
      if (!chats) { chats = {}; try { const d = path.join(carpeta, 'copias'); for (const f of fs.readdirSync(d).filter(x => x.endsWith('.json')).sort()) aprenderChats(chats, (leer(path.join(d, f), {}) || {}).elementos); } catch {} aprenderChats(chats, bandeja && bandeja.elementos); try { guardar(CHATS, chats); } catch {} }
      else if (aprenderChats(chats, bandeja && bandeja.elementos)) try { guardar(CHATS, chats); } catch {}
      return mezclar(bandeja, visto, estado, chats);
    },
    version: () => (conf() && visto && visto.rev) || 0,
    leeWhatsapp: () => { const c = conf(), w = visto && visto.whatsapp; return !!(c && c.whatsapp && PY && encendido() && !(w && (w.error || w.app === false))); },
    whatsapp,
    // Cuándo se leyó de verdad cada sitio, para decirlo en la pestaña.
    salud() {
      const c = conf(); if (!c) return null; const v = visto || {}, l = [];
      if (c.whatsapp) { const w = v.whatsapp || {}; l.push({ que: 'WhatsApp', leido: w.leido || null, error: w.error || (w.app === false ? 'la app de WhatsApp de este ordenador está cerrada: ábrela para que entren' : null) }); }
      for (const x of c.correo || []) { const w = (v.correo || {})[x.cuenta] || {}; l.push({ que: w.direccion || x.cuenta, leido: w.leido || null, error: w.error || null }); }
      return encendido() ? { atento: true, sitios: l } : { atento: false, sitios: l };
    }
  };
}
