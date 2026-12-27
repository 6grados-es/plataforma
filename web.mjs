// web.mjs — tu plataforma, también en la web. La página publicada es la misma. Con este ordenador encendido, los datos se le piden en el
// momento; apagado, se ve la copia que va dejando. Todo va cifrado (web-cifra.mjs) con una llave que tienen este ordenador y la web
// publicada, que se la da solo a quien ha entrado con su cuenta. La base solo ve y guarda texto cifrado.
//   node web.mjs puente            recoge lo que pides desde la web y lo hace aquí (lo lanza «arranque»; solo sale, no abre ningún puerto)
//   node web.mjs arranque          que siga siempre en marcha (Mac) · node web.mjs quitar-arranque
//   node web.mjs llave             hace la llave de la web, o la cambia por otra (WEB_LLAVE, README) · node web.mjs estado
// Se enciende con `web` en ajustes.json: { "direccion": "https://…", "privado": ["palabra", …] }. La llave de la base va en
// web/llave.json, en la misma carpeta de ajustes y solo para tu usuario.
// De la web nunca llega una orden de terminal: solo lo de LEE y HACE, con sus campos. De fábrica tampoco llega texto escrito para tu IA ni se
// crea nada: eso (LEE_ABIERTA, HACE_ABIERTA) solo con "abierto": true en `web`, que lo decide su dueño: quien entre con su cuenta podrá
// dar órdenes escritas a su IA y escribir en su nombre.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { azar, aUrl, deUrl, llaveDe, abreOrden, cierraRespuesta, nombreCopia, rutasCopia, huella, hoyLocal, masDias } from './web-cifra.mjs';

const CONFIG = process.env.PLATAFORMA_CONFIG || path.join(os.homedir(), '.config', 'plataforma');
const CASA = path.join(CONFIG, 'web'), APARATOS = path.join(CASA, 'aparatos'), VISTAS = path.join(CASA, 'vistas.json'), VIVO = path.join(CASA, 'vivo');
const LOCAL = 'http://localhost:' + Number(process.env.PLATAFORMA_PUERTO || 4700);
const err = (s, m) => Object.assign(new Error(m), { status: s });
const lee = (f, v = null) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return v; } };
const pon = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 }); const t = f + '.' + process.pid + '.tmp'; fs.writeFileSync(t, JSON.stringify(v), { mode: 0o600 }); fs.renameSync(t, f); };
const lista = d => { try { return fs.readdirSync(d).filter(n => /^[a-z0-9-]{6,40}\.json$/.test(n)); } catch { return []; } };
const idNuevo = p => p + Buffer.from(azar(8)).toString('hex');
export const ajustesWeb = () => { const w = (lee(path.join(CONFIG, 'ajustes.json'), {}) || {}).web; return w && /^https:\/\/[^/]+$/.test(w.direccion || '') || w && process.env.PLATAFORMA_WEB_PRUEBA ? w : null; };

// ---------- las llaves ----------
// La de la web (`comun`): la misma para cualquier navegador que haya entrado con su cuenta. Las demás son de cuando se emparejaba.
export const aparatos = () => lista(APARATOS).map(n => lee(path.join(APARATOS, n))).filter(Boolean);
export const llaveComun = () => aparatos().find(a => a.comun) || null;
export function llaveNueva() {   // cambia la de la web: la de antes deja de valer
  const a = { id: idNuevo('ap-'), nombre: 'La web', comun: true, llave: aUrl(azar(32)), creado: new Date().toISOString() };
  // La de antes se aparta: ya no abre la web, pero hace falta para leer lo que se soltó en la caja de Inicio y sigue sin recoger.
  for (const x of aparatos()) if (x.comun) { pon(path.join(CASA, 'llaves-viejas', x.id + '.json'), x); fs.rmSync(path.join(APARATOS, x.id + '.json'), { force: true }); }
  pon(path.join(APARATOS, a.id + '.json'), a); return a;
}
export function enlaceWeb() {
  const w = ajustesWeb(); if (!w) throw err(404, 'la web está apagada en este ordenador');
  const q = createRequire(import.meta.url)('./web-qr.cjs')(0, 'M'); q.addData(w.direccion); q.make();
  return { enlace: w.direccion, qr: q.createSvgTag({ cellSize: 5, margin: 2, scalable: true }) };
}
export const enMarcha = () => { try { return Date.now() - fs.statSync(VIVO).mtimeMs < 45000; } catch { return false; } };

// ---------- lo que se puede pedir ----------
const TXT = (max, min = 0) => v => typeof v === 'string' && v.length >= min && v.length <= max && !v.includes('\0');
const RE = re => v => typeof v === 'string' && re.test(v);
const UNO = (...l) => v => l.includes(v);
const SI_NO = v => typeof v === 'boolean';
const FECHA = RE(/^\d{4}-\d{2}-\d{2}$/), IDN = RE(/^[0-9a-f-]{32,36}$/i), CLAVE = TXT(400, 1), NOMBRE = RE(/^[\w:.-]{1,80}$/);
const IDS = v => Array.isArray(v) && v.length <= 60 && v.every(CLAVE);
// Solo pasan los campos de la lista y con su forma; `?` delante: puede faltar. Un campo de más es un error, no se ignora.
function campos(b, forma) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw err(400, 'petición no válida');
  const r = {}; for (const [k, vale] of Object.entries(forma)) { const n = k.replace('?', ''); if (b[n] === undefined || b[n] === null && k[0] === '?') { if (k[0] === '?') continue; throw err(400, 'falta «' + n + '»'); } if (!vale(b[n])) throw err(400, '«' + n + '» no vale'); r[n] = b[n]; }
  for (const k of Object.keys(b)) if (!(k in forma) && !('?' + k in forma) && b[k] !== undefined && b[k] !== null) throw err(403, 'desde la web no se puede cambiar «' + k + '»: hazlo en tu ordenador');
  return r;
}
// Las que se miran: ruta → parámetros que admite.
const LEE = {
  '/api/estado': {}, '/api/datos': {}, '/api/dia': { '?fecha': FECHA }, '/api/rutinas-reales': {}, '/api/rutinas-fallos': {}, '/api/rayo': {}, '/api/propuestas': {},
  '/api/tareas': { '?fecha': FECHA }, '/api/tareas/proximos': {}, '/api/tareas/seguimiento': {}, '/api/tareas/pagina': { id: IDN },
  '/api/calendario': { '?dia': FECHA, '?vista': UNO('dia', 'semana'), '?cals': TXT(3000) }, '/api/calendario/lista': {}, '/api/calendario/estado': {},
  '/api/decisiones': {}, '/api/buzon': {}, '/api/buzon/contactos': { '?q': TXT(120) },
  '/api/buzon/foto': { f: TXT(300, 1) }, '/api/buzon/audio': { f: TXT(300, 1) }, '/api/buzon/adjunto': { f: TXT(300, 1), '?bajar': UNO('1') },
  // Del cerebro, solo las fichas: ni fuentes ni resultados (son transcripciones, correos y páginas enteras).
  '/api/cerebro/fichas': {}, '/api/cerebro/ficha': { id: RE(/^[\w-]{1,120}$/) }, '/api/cerebro/buscar': { '?q': TXT(200) }, '/api/cerebro/uso': {},
  '/api/cerebro/historial': { ruta: RE(/^fichas\/[\w-]{1,120}\.md$/) }, '/api/cerebro/version': { ruta: RE(/^fichas\/[\w-]{1,120}\.md$/), v: RE(/^[0-9a-f]{7,40}$/) },
};
// Las que hacen algo: ruta → { forma, cola }. `cola`: con el ordenador apagado espera (24 h). No espera nada que pueda acabar en un
// mensaje a alguien y salir horas después: ni enviar, ni el sí a una propuesta, ni el rayo de un paso de un proceso.
const HACE = {
  // Lo que se escribe en una tarea va a tu Notion y se queda ahí: no lanza nada.
  '/api/tareas/nueva': { cola: true, forma: { titulo: TXT(300, 1), '?fecha': FECHA } },
  '/api/tareas/cambiar': { cola: true, forma: b => b && b.accion === 'fecha' ? { id: IDN, accion: UNO('fecha'), valor: FECHA } : b && b.accion === 'nombre' ? { id: IDN, accion: UNO('nombre'), valor: TXT(500, 1) } : { id: IDN, accion: UNO('hecha', 'deshacer-hecha', 'archivar', 'desarchivar') } },
  '/api/tareas/bloque': { forma: b => ({ pagina: IDN, id: IDN, accion: UNO('marcar', 'texto'), valor: b && b.accion === 'texto' ? TXT(2000) : SI_NO }) },
  '/api/tareas/anadir': { forma: { pagina: IDN, texto: TXT(2000, 1) } },
  '/api/calendario/cambiar': { forma: b => ({ accion: UNO('crear', 'mover', 'renombrar', 'borrar'), ...(b && b.accion === 'crear' ? {} : { id: RE(/^[\w-]{1,1100}$/) }), '?calId': TXT(300, 1), '?titulo': TXT(500, 1), '?inicio': TXT(40, 10), '?fin': TXT(40, 10) }) },
  '/api/buzon': { forma: b => b && b.ignorar !== undefined ? { ignorar: TXT(300, 1), '?titulo': TXT(200) } : b && b.quitarIgnorado !== undefined ? { quitarIgnorado: TXT(300, 1) } : { id: CLAVE, cambios: c => { campos(c, { '?texto': TXT(20000), '?descartado': SI_NO, '?recibido': SI_NO, '?abierto': SI_NO, '?responder': SI_NO }); return true; } } },
  '/api/buzon/enviar': { mensaje: true, forma: { id: CLAVE, texto: TXT(20000, 1) } },
  '/api/buzon/refrescar': { forma: { id: CLAVE } }, '/api/buzon/actualizar': { forma: {} },
  '/api/decisiones/responder': { cola: true, forma: { id: NOMBRE, elegidas: IDS } },   // el comentario no: es texto que lee tu IA
  '/api/decisiones/descartar': { cola: true, forma: { id: NOMBRE, '?deshacer': SI_NO } },
  '/api/decisiones/entregar': { forma: { ids: IDS, '?volver': SI_NO } },
  '/api/propuestas/ejecutar': { forma: { id: CLAVE } }, '/api/propuestas/hecha': { cola: true, forma: { id: CLAVE, '?deshacer': SI_NO } },
  '/api/rayo': { cola: b => !!b && b.proceso === undefined, forma: b => b && b.skill !== undefined ? { skill: NOMBRE } : b && b.arreglo !== undefined ? { arreglo: NOMBRE } : { proceso: CLAVE, instancia: CLAVE, paso: CLAVE } },
  '/api/capturas/mira': { forma: {} },   // «mira la caja de Inicio»: el apunte no va aquí, va cifrado a la base (web/capturas.sql)
  '/api/skill': { cola: true, forma: { nombre: NOMBRE, activada: SI_NO } },
  '/api/tabla': { forma: {} },
  '/api/web/cambios': { cola: true, forma: { cambios: v => Array.isArray(v) && v.length > 0 && v.length <= 60 } },
};
// Con "abierto": true, además, todo lo que se hace en tu ordenador menos conectar Google Calendar, que vuelve a esta dirección local.
const DEL_CEREBRO = RE(/^(?:fichas|resultados|fuentes)\/[^\0]{1,400}$/), CARPETA = RE(/^(?:resultados|fuentes)(?:\/[^\0]{1,400})?$/);
const LEE_ABIERTA = {
  '/api/cerebro/zonas': {}, '/api/cerebro/carpeta': { ruta: CARPETA }, '/api/cerebro/archivo': { ruta: v => v === 'INDICE.md' || DEL_CEREBRO(v) }, '/api/cerebro/crudo': { ruta: DEL_CEREBRO },
  '/api/cerebro/buscar': { '?q': TXT(200), '?solo': UNO('fichas') }, '/api/cerebro/historial': { ruta: DEL_CEREBRO }, '/api/cerebro/version': { ruta: DEL_CEREBRO, v: RE(/^[0-9a-f]{7,40}$/) },
  '/api/mcp': {}, '/api/capturas': {},
};
const plano = v => !!v && typeof v === 'object' && !Array.isArray(v);
const HACE_ABIERTA = {
  // El rayo de una tarea solo con la web abierta: su nombre es texto escrito a mano y con él se le manda una orden a la IA. Tampoco espera.
  '/api/rayo': { cola: b => !!b && b.proceso === undefined && b.tarea === undefined && b.texto === undefined, forma: b => b && b.texto !== undefined ? { texto: TXT(60000, 1), '?titulo': TXT(200), '?de': RE(/^[\w:. -]{1,120}$/) } : b && b.tarea !== undefined ? { tarea: IDN } : b && b.skill !== undefined ? { skill: NOMBRE, '?pide': TXT(2000) } : HACE['/api/rayo'].forma(b) },
  '/api/decisiones/responder': { cola: true, forma: { id: NOMBRE, '?elegidas': IDS, '?comentario': TXT(4000) } },
  '/api/buzon': { forma: b => b && b.id !== undefined ? { id: CLAVE, cambios: c => { campos(c, { '?texto': TXT(20000), '?comentario': TXT(20000), '?copiado': TXT(20000), '?descartado': SI_NO, '?recibido': SI_NO, '?abierto': SI_NO, '?responder': SI_NO }); return true; } } : HACE['/api/buzon'].forma(b) },
  '/api/buzon/nuevo': { mensaje: true, forma: b => b && b.canal !== undefined ? { canal: UNO('correo'), correo: TXT(300, 3), '?nombre': TXT(200), '?asunto': TXT(300), texto: TXT(20000, 1) } : { telefono: TXT(40, 5), '?nombre': TXT(200), texto: TXT(20000, 1) } },
  '/api/buzon/llamar': { forma: { telefono: TXT(40, 5), '?nombre': TXT(200) } },
  '/api/propuestas/comentario': { cola: true, forma: { id: CLAVE, texto: TXT(2000) } },
  '/api/cambio': { cola: true, forma: { cambio: v => plano(v) && RE(/^[a-z-]{3,40}$/)(v.que) && JSON.stringify(v).length < 20000 } },
  '/api/abrir': { forma: { nombre: TXT(200, 1) } },
  '/api/capturas/quitar': { forma: { id: IDN } }, '/api/capturas/reintentar': { forma: { id: IDN } },   // las que nacieron en el ordenador
  '/api/mcp/conectar': { forma: { con: UNO('claude', 'codex') } }, '/api/mcp/desconectar': { forma: {} },
};
const lista_ = (de, mas, ab) => r => ab && Object.hasOwn(mas, r) ? mas[r] : Object.hasOwn(de, r) ? de[r] : null;
const enCola = (h, b) => typeof h.cola === 'function' ? h.cola(b) : !!h.cola;
const conCola = o => Object.keys(o).filter(r => o[r].cola);
export const COLA = [...new Set([...conCola(HACE), ...conCola(HACE_ABIERTA)])], RUTAS = { lee: Object.keys(LEE), hace: Object.keys(HACE), leeAbierta: Object.keys(LEE_ABIERTA), haceAbierta: Object.keys(HACE_ABIERTA) };

// ---------- lo privado: no sale en la web ----------
// `privado` de ajustes.json: trozos de expresión regular. Lo que casa se quita antes de cifrar: la fila de una lista, la línea de una ficha.
export function filtro(palabras) {
  const l = (Array.isArray(palabras) ? palabras : []).filter(x => typeof x === 'string' && x); if (!l.length) return { mal: () => false, limpia: v => v };
  const re = new RegExp(l.map(x => '(?:' + x + ')').join('|'), 'iu'), mal = v => typeof v === 'string' && re.test(v.normalize('NFC'));
  const suyo = o => Object.values(o).some(v => mal(v) || Array.isArray(v) && v.length < 20 && v.every(x => typeof x === 'string') && v.some(mal));
  const limpia = v => typeof v === 'string' ? (mal(v) ? '' : v)
    : Array.isArray(v) ? v.filter(x => !(mal(x) || Array.isArray(x) && x.some(mal) || x && typeof x === 'object' && !Array.isArray(x) && suyo(x))).map(limpia)
      : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k]) => !mal(k)).map(([k, x]) => [k, limpia(x)])) : v;
  return { mal, limpia };
}
const PRIVADO = 'Privado';
function recorta(ruta, j, F, abierto = false) {
  if (ruta === '/api/buzon' || ruta === '/api/buzon/contactos') return j;              // sus mensajes son suyos: van cifrados y no se tocan
  if (ruta === '/api/calendario') {                                                    // una cita privada se ve como hueco ocupado, sin decir qué es
    const tapa = v => Array.isArray(v) ? v.map(tapa) : v && typeof v === 'object' ? (F.mal(v.titulo) ? { id: v.id, calId: v.calId, cals: v.cals, inicio: v.inicio, fin: v.fin, todoElDia: v.todoElDia, color: v.color, invitados: 0, titulo: PRIVADO, editable: false } : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'descripcion' || k === 'lugar' ? F.limpia(x) : tapa(x)]))) : v;
    return tapa(j);
  }
  if (ruta === '/api/estado') { const { remoto, web, captura, ...e } = j; return { ...F.limpia(e), ...(abierto && captura ? { captura } : {}), pantallas: j.pantallas, ...(abierto ? { web: { abierto } } : {}), buzon: j.buzon ? { ...j.buzon, llamar: abierto && !!j.buzon.llamar } : null }; }
  if (!abierto && j && j.enlaces) for (const x of Object.values(j.enlaces)) if (x && x.ruta) x.abre = false;   // fuentes y resultados se nombran, pero no se abren
  if (!abierto && ruta === '/api/cerebro/buscar') return F.limpia({ ...j, resultados: [], fuentes: [] });
  if (ruta === '/api/cerebro/archivo') return { ...F.limpia({ ...j, texto: null }), texto: String(j.texto || '').split('\n').filter(l => !F.mal(l)).join('\n') };   // línea a línea
  return F.limpia(j);
}

// ---------- cambios en datos.js: por identificador, uno a uno ----------
const ESTADOS = ['en-marcha', 'por-revisar', 'hecho'], PESTANAS = /^(hoy|tareas|calendario|buzon|decisiones|rutinas|procesos|skills|apps|conectores|cerebro)$/;
// Con la web abierta se cambia cualquier fila de estas listas. Llega cómo estaba en la web y cómo queda, y aquí solo se toca esa diferencia:
// así no se pisa lo que haya cambiado mientras ni se pierde lo privado, que la web no ha visto.
const FILAS = ['rutinas', 'condiciones', 'skills', 'apps', 'quitadas', 'conectores', 'procesos', 'comentarios_procesos'], SUELTOS = ['marca', 'aplazados', 'areas', 'menu', 'visibles'];
export const claveFila = x => plano(x) ? x.id || x.nombre || x.servicio || x.cuenta || x.alias || null : null;
const igual = (a, b) => a === b || !!a && !!b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b) && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(k => igual(a[k], b[k]));
const conClave = l => l.every(claveFila) && new Set(l.map(claveFila)).size === l.length;
export function junta(real, antes, nuevo, F = filtro([])) {
  if (igual(antes, nuevo)) return real;
  if (plano(real) && plano(antes) && plano(nuevo)) {
    const r = { ...real };
    for (const k of new Set([...Object.keys(antes), ...Object.keys(nuevo)])) {
      if (['__proto__', 'constructor', 'prototype'].includes(k) || igual(antes[k], nuevo[k])) continue;
      if (k === 'abrir') throw err(403, 'qué programa abre una app se cambia en tu ordenador');
      if (nuevo[k] === undefined) delete r[k]; else r[k] = junta(real[k], antes[k], nuevo[k], F);
    }
    return r;
  }
  if (Array.isArray(real) && Array.isArray(nuevo)) {
    const a = Array.isArray(antes) ? antes : [];
    if (real.length && [real, a, nuevo].every(conClave)) {
      const de = (l, k) => l.find(x => claveFila(x) === k), ks = nuevo.map(claveFila), r = real.filter(x => !de(a, claveFila(x)) || ks.includes(claveFila(x))).map(x => { const k = claveFila(x), v = de(nuevo, k); return v ? junta(x, de(a, k) || x, v, F) : x; });
      for (const x of nuevo) if (!de(real, claveFila(x)) && !de(a, claveFila(x))) r.push(x);
      const van = l => l.map(claveFila).filter(k => de(a, k) && de(nuevo, k) && de(r, k)), orden = van(nuevo);   // y si las has cambiado de orden, también
      if (!igual(orden, van(a))) { let i = 0; return r.map(x => orden.includes(claveFila(x)) ? de(r, orden[i++]) : x); }
      return r;
    }
    return nuevo.concat(real.filter(x => !F.limpia([x]).length));
  }
  return nuevo;
}
export function aplicar(D, est, cambios, { abierto = false, F = filtro([]) } = {}) {
  const avisos = [], de = (l, f, que) => { const x = (l || []).find(f); if (!x) throw err(404, 'ya no encuentro ' + que); return x; };
  for (const c of cambios) {
    const k = c && c.k;
    if (k === 'rutina') {
      const o = campos(c, { k: UNO('rutina'), id: CLAVE, '?activa': SI_NO, '?modo': UNO('propone', 'automatico') }), r = de(D.rutinas, x => x.id === o.id, 'esa rutina');
      if (o.activa !== undefined && !!r.activa !== o.activa) {
        r.activa = o.activa;
        if ((est.obedecen || []).includes(r.id)) delete r.pendiente;
        else { r.pendiente = r.pendiente || 'cambiar'; avisos.push({ que: o.activa ? 'activar-tarea' : 'pausar-tarea', rutina: r.id, nombre: r.nombre, tarea_id: r.tarea_id || null }); }
      }
      if (o.modo) { if (o.modo === 'propone') r.modo = 'propone'; else delete r.modo; if (!Array.isArray(est.proponen)) { r.pendiente = r.pendiente || 'cambiar'; avisos.push({ que: 'modo-tarea', rutina: r.id, nombre: r.nombre, tarea_id: r.tarea_id || null, modo: o.modo }); } }
    } else if (k === 'condicion') {
      const o = campos(c, { k: UNO('condicion'), id: CLAVE, '?activa': SI_NO, '?modo': UNO('propone', 'automatico') }), r = de(D.condiciones, x => x.id === o.id, 'esa condición');
      if (o.activa !== undefined) r.activa = o.activa; if (o.modo) r.modo = o.modo;
    } else if (k === 'aplazar') {
      const o = campos(c, { k: UNO('aplazar'), clave: TXT(500, 3), '?dia': FECHA }), [p, e = ''] = o.clave.split('|');
      D.aplazados = D.aplazados || {};
      if (o.dia && !e.startsWith('pp-')) de(de(D.procesos, x => x.id === p, 'ese proceso').ejecuciones, x => String(x.id || x.nombre) === e, 'ese caso'); if (o.dia) D.aplazados[o.clave] = o.dia; else delete D.aplazados[o.clave];
    } else if (k === 'paso') {
      const o = campos(c, { k: UNO('paso'), proceso: CLAVE, caso: CLAVE, paso: CLAVE, '?estado': UNO(...ESTADOS), '?mano': v => Number.isInteger(v) && v >= -1 && v < 500 });
      const p = de(D.procesos, x => x.id === o.proceso, 'ese proceso'), e = de(p.ejecuciones, x => String(x.id || x.nombre) === o.caso, 'ese caso');
      if (p.sincronizado) throw err(403, 'eso lo marcan tu app y tus skills');
      de((p.fases || []).flatMap(f => f.pasos || []), x => x.id === o.paso, 'ese paso');
      e.pasos = e.pasos || {}; if (o.estado) e.pasos[o.paso] = o.estado; else delete e.pasos[o.paso]; if (o.mano !== undefined) e.mano = o.mano;
    } else if (k === 'siguiente') {
      const o = campos(c, { k: UNO('siguiente'), proceso: CLAVE, caso: CLAVE, hecho: SI_NO }), p = de(D.procesos, x => x.id === o.proceso, 'ese proceso'), e = de(p.ejecuciones, x => String(x.id || x.nombre) === o.caso, 'ese caso');
      if (!e.siguiente) throw err(404, 'ya no toca eso'); if (o.hecho) e.siguiente.hecho = true; else delete e.siguiente.hecho;
    } else if (k === 'app') {
      const o = campos(c, { k: UNO('app'), nombre: TXT(200, 1), '?url': TXT(2000), dentro: SI_NO }), es = x => x && x.nombre === o.nombre && (x.url || null) === (o.url || null);
      D.apps = D.apps || []; D.quitadas = D.quitadas || [];
      if (!o.dentro) { const i = D.apps.findIndex(es); if (i < 0) throw err(404, 'ya no encuentro esa app'); const a = D.apps.splice(i, 1)[0]; D.quitadas.push({ nombre: a.nombre, url: a.url || null, tipo: a.tipo || null, fecha: new Date().toISOString().slice(0, 10), app: a }); }
      else { const i = D.quitadas.findIndex(q => es(q) && q.app); if (i < 0) throw err(404, 'esa app se devuelve desde tu ordenador'); D.apps.push(D.quitadas.splice(i, 1)[0].app); }
    } else if (k === 'menu') {
      if (c.menu === null) { delete D.menu; continue; }
      const s = c.menu && c.menu.secciones; if (!Array.isArray(s) || !s.length || s.length > 12) throw err(400, 'menú no válido');
      D.menu = { secciones: s.map(x => { const o = campos(x, { id: RE(/^[\w-]{1,40}$/), '?nombre': TXT(40), items: v => Array.isArray(v) && v.length < 20 && v.every(i => PESTANAS.test(i)) }); return o; }) };
    } else if (k === 'visibles') {
      if (!c.visibles || typeof c.visibles !== 'object') throw err(400, 'no vale'); D.visibles = Object.fromEntries(Object.entries(c.visibles).filter(([i, v]) => PESTANAS.test(i) && typeof v === 'boolean'));
    } else if (abierto && k === 'fila') {
      const FILA = v => plano(v) && !!claveFila(v), o = campos(c, { k: UNO('fila'), lista: UNO(...FILAS), id: CLAVE, '?antes': FILA, '?valor': FILA }), l = D[o.lista] = D[o.lista] || [], i = l.findIndex(x => claveFila(x) === o.id);
      if (o.valor && claveFila(o.valor) !== o.id || o.antes && claveFila(o.antes) !== o.id) throw err(400, 'fila no válida');
      if (!o.antes && o.valor) { if (o.valor.abrir) throw err(403, 'qué programa abre una app se cambia en tu ordenador'); if (i >= 0) throw err(409, 'eso ya está'); l.push(o.valor); }
      else if (i < 0) throw err(404, 'eso ya no está en tu plataforma');
      else if (!o.valor) l.splice(i, 1); else l[i] = junta(l[i], o.antes, o.valor, F);
    } else if (abierto && k === 'suelto') {
      const o = campos(c, { k: UNO('suelto'), clave: UNO(...SUELTOS), '?antes': plano, '?valor': plano });
      if (!o.valor) delete D[o.clave]; else D[o.clave] = o.antes && D[o.clave] ? junta(D[o.clave], o.antes, o.valor, F) : o.valor;
    } else throw err(403, 'eso se cambia en tu ordenador');
  }
  return avisos;
}

// ---------- hacer una petición aquí ----------
async function local(metodo, ruta, cuerpo) {
  let r; try { r = await fetch(LOCAL + ruta, { method: metodo, headers: { 'Content-Type': 'application/json', Origin: LOCAL }, body: cuerpo ? JSON.stringify(cuerpo) : undefined, signal: AbortSignal.timeout(50000), redirect: 'manual' }); }
  catch { throw err(503, 'Tu ordenador está encendido, pero la plataforma no contesta en él.'); }
  return r;
}
const TOPE = 20 * 1024 * 1024;
const enJson = (s, j) => ({ cab: { s, t: 'application/json; charset=utf-8' }, cuerpo: JSON.stringify(j) });
let turno = Promise.resolve();   // lo que cambia algo va de uno en uno y en orden
export async function tratar({ m, r, c }, { edad = 0, F = filtro([]), abierto = false } = {}) {
  const u = new URL(String(r || ''), 'http://x'), ruta = u.pathname; if (u.origin !== 'http://x') throw err(400, 'ruta no válida');
  if (m === 'GET') {
    const img = /^\/api\/decisiones\/img\/[a-z0-9][a-z0-9-]*\.(png|jpe?g|webp|gif)$/i.test(ruta), forma = img ? {} : lista_(LEE, LEE_ABIERTA, abierto)(ruta);
    if (!forma) throw err(403, 'Eso solo se ve en tu ordenador.');
    const q = campos(Object.fromEntries(u.searchParams), forma);
    if (ruta === '/api/cerebro/ficha' && F.mal(q.id) || q.ruta && F.mal(q.ruta) || ruta === '/api/cerebro/buscar' && F.mal(q.q)) throw err(404, 'no existe');
    if (ruta === '/api/cerebro/buscar' && !abierto) q.solo = 'fichas';                             // el resto no sale, y leerlo entero para el panel un rato
    const s = new URLSearchParams(q).toString(), x = await local('GET', ruta + (s ? '?' + s : '')), tipo = x.headers.get('content-type') || '';
    if (/json/.test(tipo)) {
      const j = await x.json();
      if (/^\/api\/cerebro\/(ficha|archivo)$/.test(ruta) && x.ok && F.mal([j.titulo, j.frase].concat(j.tambien || []).join(' '))) throw err(404, 'no existe');
      return enJson(x.status, x.ok ? recorta(ruta, j, F, abierto) : { error: String(j.error || 'no se ha podido') });
    }
    const pagina = ruta === '/api/cerebro/crudo';
    if (pagina && !x.ok) throw err(x.status, 'no se ha podido abrir');
    if (!pagina && (!x.ok || !/^(image\/(png|jpeg|webp|gif)|audio\/|video\/|application\/(pdf|ogg|octet-stream|zip|msword|vnd\.)|text\/(plain|csv))/.test(tipo))) throw err(x.ok ? 403 : x.status, 'no se ha podido abrir aquí');
    if (Number(x.headers.get('content-length') || 0) > TOPE) throw err(413, 'Pesa demasiado para la web: ábrelo en tu ordenador.');
    const cuerpo = new Uint8Array(await x.arrayBuffer());
    if (pagina && /^text\/|svg/.test(tipo) && F.mal(new TextDecoder().decode(cuerpo).replace(/data:[\w/+.-]+;base64,[A-Za-z0-9+/=]+/g, ''))) throw err(403, 'Tiene algo de lo que has marcado como privado: ábrelo en tu ordenador.');
    return { cab: { s: 200, t: tipo, ...(pagina ? { a: 1 } : {}), ...(x.headers.get('content-disposition') ? { d: 'attachment' } : {}) }, cuerpo };   // `a`: se abre aislada (sw.js)
  }
  const h = m === 'POST' ? lista_(HACE, HACE_ABIERTA, abierto)(ruta) : null;
  if (!h || u.search) throw err(403, 'Eso se hace en tu ordenador.');
  if (edad > (enCola(h, c) ? 86400 : 60)) throw err(410, h.mensaje ? 'Ha tardado demasiado en llegar: el mensaje NO se ha enviado.' : 'Ha tardado demasiado en llegar y no se ha hecho.');
  const b = campos(c || {}, typeof h.forma === 'function' ? h.forma(c) : h.forma);
  if (ruta === '/api/rayo' && b.texto === undefined && Object.entries(b).some(([k, v]) => k !== 'pide' && F.mal(v))) throw err(404, 'no lo encuentro');
  if (ruta === '/api/calendario/cambiar' && b.titulo === PRIVADO) throw err(403, 'esa cita se cambia en tu ordenador');
  const va = turno.then(async () => {
    if (ruta !== '/api/web/cambios') { const x = await local('POST', ruta, b), j = await x.json().catch(() => ({})); return enJson(x.status, x.ok ? recorta(ruta, j, F, abierto) : { error: String(j.error || 'no se ha podido') }); }
    for (let i = 0; i < 4; i++) {
      const est = await (await local('GET', '/api/estado')).json(), { datos, version } = await (await local('GET', '/api/datos')).json(), avisos = aplicar(datos, est, b.cambios, { abierto, F });
      const x = await local('POST', '/api/guardar', { datos, version }), j = await x.json(); if (x.status === 409) continue;
      if (!x.ok) throw err(x.status, String(j.error || 'no se ha podido guardar'));
      for (const cambio of avisos) await local('POST', '/api/cambio', { cambio });
      return enJson(200, { ok: true, version: j.version });
    }
    throw err(409, 'Tu plataforma estaba cambiando justo ahora. Vuelve a hacerlo.');
  });
  turno = va.catch(() => {}); return va;
}

// ---------- una orden cifrada ----------
const DESFASE = 5 * 60000;   // lo que puede ir adelantado o atrasado el reloj del dispositivo
export async function atender(o, op = {}) {
  if (!/^ap-[a-f0-9]{16}$/.test(o.aparato) || !/^[0-9a-f-]{36}$/.test(o.id || '')) return null;
  const f = path.join(APARATOS, o.aparato + '.json'), a = lee(f); if (!a) return null;     // una llave que ya no vale: no se contesta
  let x, llave; try { llave = await llaveDe(deUrl(a.llave)); x = await abreOrden(llave, o.aparato, o.id, o.x); } catch { return null; }   // no abre: no es suya
  const aj = ajustesWeb() || {}, F = op.F || filtro(aj.privado);
  if (!(Date.parse(a.visto) > Date.now() - 3600000)) pon(f, { ...a, visto: new Date().toISOString() });
  let r;
  try {
    const edad = Math.max(Number(o.edad) || 0, (Date.now() - Number(x.t) - DESFASE) / 1000);
    if (!Number.isFinite(edad) || Number(x.t) > Date.now() + DESFASE) throw err(400, 'El reloj de este dispositivo no va en hora.');
    if (x.m === 'GET' && edad > 90) return null;
    if (x.m !== 'GET') {                                                               // cada encargo, una sola vez, aunque vuelva a llegar
      const v = lee(VISTAS, {}) || {}; for (const k of Object.keys(v)) if (v[k].t < Date.now() - 3 * 864e5) delete v[k];
      if (v[o.id]) return cierraRespuesta(llave, o.id, { s: v[o.id].s ? 200 : 409, t: 'application/json' }, JSON.stringify(v[o.id].s ? { ok: true, repetida: true } : { error: 'Se cortó a medias: míralo antes de repetirlo.' }));
      v[o.id] = { t: Date.now() }; pon(VISTAS, v);
    }
    r = await tratar(x, { edad, F, abierto: aj.abierto === true });
    if (x.m === 'GET') calendariosDe(x.r); else if (op.cambio) op.cambio();
    if (x.m !== 'GET') { const v = lee(VISTAS, {}) || {}; v[o.id] = { t: Date.now(), s: r.cab.s }; pon(VISTAS, v); }
  } catch (e) { r = enJson(e.status || 500, { error: e.status ? e.message : 'No se ha podido hacer.' }); if (!e.status) console.error(new Date().toISOString(), 'error', e.message); }
  if (op.dice) op.dice(new Date().toISOString().slice(0, 19), x.m, String(x.r).split('?')[0].slice(0, 60), r.cab.s);   // ni parámetros ni contenido
  return cierraRespuesta(llave, o.id, r.cab, r.cuerpo);
}

// ---------- la copia, para verla con el ordenador apagado ----------
// Las mismas lecturas de LEE, con lo privado ya quitado (aquí también del Buzón, porque esto se queda guardado). Ni el Cerebro, ni fotos,
// ni audios, ni documentos. Solo se escribe lo que ha cambiado. Lo de este ordenador se mira cada 2 minutos; lo que pide a Notion o a
// Google, cada 5; y todo, poco después de cambiar algo desde la web.
let cals = '';   // los calendarios que marcaste en la página: la copia trae los mismos
function calendariosDe(r) { const u = new URL(String(r), 'http://x'); if (u.pathname === '/api/calendario') cals = u.searchParams.get('cals') || ''; }
const DE_FUERA = /^\/api\/(dia|tareas|calendario)/;
export function copiador(rpc, op = {}) {
  const hechas = new Map(), toca = new Map(); let vez = Promise.resolve(), antes = null;
  async function una(ruta, a, F) {
    const nombre = nombreCopia(ruta), r = await tratar({ m: 'GET', r: ruta }, { F, abierto: (ajustesWeb() || {}).abierto === true }); if (!nombre || r.cab.s !== 200 || !/json/.test(r.cab.t)) return;
    let j = JSON.parse(r.cuerpo); if (ruta === '/api/buzon') j = F.limpia(j);
    const { ahora, ...igual } = j, h = await huella(a.id + JSON.stringify(igual)), v = hechas.get(nombre); if (v && v.h === h && v.t > Date.now() - 12 * 3600000) return;
    const partes = await cierraRespuesta(await llaveDe(deUrl(a.llave)), 'copia|' + nombre, { ...r.cab, de: Date.now() }, JSON.stringify(j)); if (partes.length !== 1) return;
    await rpc('copiar', { clave: await huella(nombre), x: partes[0] }); hechas.set(nombre, { h, t: Date.now() });
  }
  const pasada = async () => {
    const a = llaveComun(); if (!a) return; if (antes !== a.id) { antes = a.id; hechas.clear(); toca.clear(); }
    const hoy = hoyLocal(), q = cals ? '&cals=' + encodeURIComponent(cals) : '', F = op.F || filtro((ajustesWeb() || {}).privado);
    const rutas = [...rutasCopia(), ...[hoy, masDias(hoy, 1)].map(d => '/api/calendario?vista=dia&dia=' + d + q), ...[hoy, masDias(hoy, 7)].map(d => '/api/calendario?vista=semana&dia=' + d + q)];
    for (const r of rutas) { if ((toca.get(r) || 0) > Date.now()) continue; toca.set(r, Date.now() + (DE_FUERA.test(r) ? 300000 : 120000)); try { await una(r, a, F); } catch (e) { if (!e.status) console.error(new Date().toISOString().slice(0, 19), 'sin copiar:', e.message); } }
  };
  return { pasada: () => (vez = vez.then(pasada, pasada)), pronto: () => toca.clear() };
}

// ---------- el puente: pregunta hacia fuera ----------
async function puente() {
  const b = lee(path.join(CASA, 'llave.json')); if (!ajustesWeb() || !b || !b.url || !b.anon || !b.llave) { console.error('La web no está configurada en este ordenador (README, «También en la web»).'); process.exit(1); }
  const rpc = async (accion, p) => { const r = await fetch(b.url.replace(/\/$/, '') + '/rest/v1/rpc/mi_web_mac', { method: 'POST', headers: { apikey: b.anon, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_llave: b.llave, p_accion: accion, p: p || {} }), signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error('base ' + r.status); return r.json(); };
  const yo = [fileURLToPath(import.meta.url), fileURLToPath(new URL('./web-cifra.mjs', import.meta.url))], marca = () => yo.map(f => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } }).join(), era = marca();
  let ultima = 0, mal = 0, seguir = true, latido = 0, copia = Date.now() + 5000, copiando = false; const cop = copiador(rpc);
  const cambio = () => { cop.pronto(); copia = Date.now() + 4000; };   // lo que cambias se ve enseguida en la copia
  const fin = () => { seguir = false; Promise.race([rpc('apagar').catch(() => {}), new Promise(k => setTimeout(k, 2500))]).then(() => process.exit(0)); };
  process.on('SIGTERM', fin); process.on('SIGINT', fin);
  fs.mkdirSync(CASA, { recursive: true, mode: 0o700 });
  console.log(new Date().toISOString().slice(0, 19), 'puente en marcha');
  while (seguir) {
    try {
      if (Date.now() - latido > 15000) { fs.writeFileSync(VIVO, ''); latido = Date.now(); if (marca() !== era) return fin(); }   // código nuevo: sale y vuelve a entrar con él
      const { ordenes } = await rpc('tomar'); mal = 0;
      if (ordenes.length) ultima = Date.now();
      for (const o of ordenes) atender(o, { dice: console.log.bind(console), cambio }).then(async partes => { partes ||= ['no']; for (let i = 0; i < partes.length; i++) await rpc('responder', { id: o.id, parte: i, de: partes.length, x: partes[i] }); }).catch(e => console.error(new Date().toISOString().slice(0, 19), 'sin responder:', e.message));
      if (!copiando && Date.now() > copia) { copiando = true; copia = Date.now() + 30000; cop.pasada().finally(() => { copiando = false; }); }
    } catch (e) { if (!mal++ || mal % 60 === 0) console.error(new Date().toISOString().slice(0, 19), 'sin conexión con la base:', e.message); }
    await new Promise(k => setTimeout(k, mal ? Math.min(30000, 2000 * mal) : Date.now() - ultima < 120000 ? 350 : 3000));
  }
}

const ETIQUETA = 'es.6grados.plataforma-web', PLIST = path.join(os.homedir(), 'Library', 'LaunchAgents', ETIQUETA + '.plist');
function arranque(poner) {
  if (process.platform !== 'darwin') throw new Error('De momento, solo en Mac. En Windows o Linux, deja «node web.mjs puente» en marcha.');
  const uid = process.getuid(), x = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'), log = path.join(CASA, 'registro.log');
  try { execFileSync('launchctl', ['bootout', `gui/${uid}/${ETIQUETA}`], { stdio: 'ignore' }); } catch {}
  if (!poner) { fs.rmSync(PLIST, { force: true }); return console.log('  ✔ La web ya no manda nada a este ordenador.'); }
  fs.mkdirSync(CASA, { recursive: true, mode: 0o700 }); fs.mkdirSync(path.dirname(PLIST), { recursive: true });
  const env = { PLATAFORMA_PUERTO: LOCAL.split(':').pop(), ...(process.env.PLATAFORMA_CONFIG ? { PLATAFORMA_CONFIG: CONFIG } : {}) };
  fs.writeFileSync(PLIST, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>Label</key><string>${ETIQUETA}</string>
<key>ProgramArguments</key><array><string>${x(process.execPath)}</string><string>${x(fileURLToPath(import.meta.url))}</string><string>puente</string></array>
<key>EnvironmentVariables</key><dict>${Object.entries(env).map(([k, v]) => `<key>${k}</key><string>${x(v)}</string>`).join('')}</dict>
<key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>ThrottleInterval</key><integer>15</integer>
<key>StandardOutPath</key><string>${x(log)}</string><key>StandardErrorPath</key><string>${x(log)}</string></dict></plist>\n`);
  execFileSync('launchctl', ['bootstrap', `gui/${uid}`, PLIST]); console.log('  ✔ En marcha y arranca sola (' + ETIQUETA + ').');
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const que = process.argv[2];
  if (que === 'puente') await puente();
  else if (que === 'arranque' || que === 'quitar-arranque') arranque(que === 'arranque');
  else if (que === 'llave') { llaveNueva(); console.log('  ✔ Hecha. Está en ' + APARATOS + ': pon WEB_LLAVE en la web con «id.llave» y vuelve a publicarla.'); }   // no se enseña
  else if (que === 'estado') { const l = aparatos(); console.log((enMarcha() ? 'En marcha' : 'Parada') + ' · ' + l.length + ' llaves'); l.forEach(a => console.log('  ' + a.id + ' · ' + a.nombre + ' · usada ' + String(a.visto || 'nunca').slice(0, 16))); }
  else console.log('Órdenes: puente · arranque · quitar-arranque · llave · estado');
}
