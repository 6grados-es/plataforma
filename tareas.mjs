// tareas.mjs — la pestaña «Tareas»: las de hoy (con las atrasadas) y las de los próximos 7 días. Sin dependencias.
//
// Dónde se guardan:
//   · en este ordenador (tareas.json, en la carpeta de configuración), sin cuentas ni nada que montar; o
//   · en tu Supabase, en la tabla `tareas` (procesos/tareas.sql), para verlas también desde otro sitio.
// Lo decides en ajustes.json con {"tareas_en": "ordenador"} o {"tareas_en": "supabase"}. Si no dices nada: tu Supabase cuando ya
// tiene esa tabla y aquí no hay tareas guardadas; si no, este ordenador. Las claves van en supabase.env, nunca en esta carpeta.
//
// Para tu IA, desde la terminal:
//   node tareas.mjs ver | anadir "Llamar al gestor" [AAAA-MM-DD] | hecha <id> | donde
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const err = (status, m) => Object.assign(new Error(m), { status });
const dia = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const hoyEs = () => dia(new Date());
const masDias = (f, n) => { const [a, m, d] = f.split('-').map(Number); return dia(new Date(a, m - 1, d + n, 12)); };
const esFecha = f => { if (typeof f !== 'string' || !FECHA.test(f)) return false; const [a, m, d] = f.split('-').map(Number); return dia(new Date(a, m - 1, d, 12)) === f; };
const titulo = t => { const x = String(t || '').replace(/\s+/g, ' ').trim(); if (!x) throw err(400, 'falta el nombre de la tarea'); return x.slice(0, 300); };

// ---------- en un archivo de este ordenador ----------
function enArchivo(archivo) {
  const leer = () => {
    let t; try { t = fs.readFileSync(archivo, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
    let l; try { l = JSON.parse(t); } catch { throw err(500, 'tareas.json está mal escrito: arréglalo antes de seguir, para no perder nada'); }   // nunca se escribe encima
    return Array.isArray(l) ? l : [];
  };
  const guardar = l => { fs.mkdirSync(path.dirname(archivo), { recursive: true, mode: 0o700 }); const tmp = archivo + '.' + process.pid + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(l, null, 1), { mode: 0o600 }); fs.renameSync(tmp, archivo); };
  return {
    async lista(hasta) { return leer().filter(t => !t.hecha && !t.archivada && (!t.fecha || t.fecha <= hasta)); },
    async una(id) { return leer().find(t => t.id === id && !t.hecha && !t.archivada) || null; },
    async hechasDesde(iso) { return leer().filter(t => t.hecha && t.hecha_en && t.hecha_en >= iso).length; },
    async crear(t) { const l = leer(), n = { id: crypto.randomUUID(), hecha: false, archivada: false, orden: null, creada: new Date().toISOString(), ...t }; l.push(n); guardar(l); return n; },
    async esta(id) { return leer().find(t => t.id === id) || null; },
    async cambiar(id, c) { const l = leer(), t = l.find(x => x.id === id); if (!t) throw err(404, 'esa tarea ya no está'); Object.assign(t, c); guardar(l); }
  };
}

// ---------- en tu Supabase ----------
function clavesSupabase(carpeta) {
  let t; try { t = fs.readFileSync(path.join(carpeta, 'supabase.env'), 'utf8'); } catch { return null; }
  const e = {};
  for (const l of t.split(/\r?\n/)) { const m = l.match(/^\s*([A-Z_]+)\s*=\s*"?([^"]*)"?\s*$/); if (m) e[m[1]] = m[2].trim(); }
  return e.SUPABASE_URL && e.SUPABASE_CLAVE ? { url: e.SUPABASE_URL.replace(/\/$/, ''), clave: e.SUPABASE_CLAVE } : null;
}
async function pedir({ url, clave }, metodo, ruta, cuerpo) {
  let r;
  try {
    r = await fetch(url + '/rest/v1/' + ruta, { method: metodo, signal: AbortSignal.timeout(12000), body: cuerpo ? JSON.stringify(cuerpo) : undefined,
      headers: { apikey: clave, Authorization: 'Bearer ' + clave, 'Content-Type': 'application/json', Prefer: 'return=representation,count=exact' } });
  } catch { throw err(502, 'tu Supabase no responde'); }
  const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch {}
  if (!r.ok) throw Object.assign(err(502, 'Supabase ' + r.status + ': ' + String((j && j.message) || 'error').slice(0, 200)), { sinTabla: r.status === 404 || /PGRST205|42P01/.test(String(j && j.code)) });
  return { filas: j || [], total: Number((r.headers.get('content-range') || '').split('/')[1]) };
}
function enSupabase(k) {
  const CAMPOS = 'id,titulo,fecha,orden,creada';
  return {
    async lista(hasta) { return (await pedir(k, 'GET', `tareas?select=${CAMPOS}&hecha=eq.false&archivada=eq.false&or=(fecha.is.null,fecha.lte.${hasta})&limit=1000`)).filas; },
    async una(id) { return (await pedir(k, 'GET', `tareas?select=${CAMPOS}&id=eq.${encodeURIComponent(id)}&hecha=eq.false&archivada=eq.false`)).filas[0] || null; },
    async hechasDesde(iso) { const r = await pedir(k, 'GET', `tareas?select=id&hecha=eq.true&hecha_en=gte.${encodeURIComponent(iso)}&limit=1`); return Number.isFinite(r.total) ? r.total : r.filas.length; },
    async crear(t) { return (await pedir(k, 'POST', 'tareas', t)).filas[0]; },
    async esta(id) { return (await pedir(k, 'GET', `tareas?select=${CAMPOS}&id=eq.${encodeURIComponent(id)}`)).filas[0] || null; },
    async cambiar(id, c) { if (!(await pedir(k, 'PATCH', 'tareas?id=eq.' + encodeURIComponent(id), c)).filas.length) throw err(404, 'esa tarea ya no está'); }
  };
}

export function crearTareas({ carpeta, ajustes = () => ({}) }) {
  const archivo = path.join(carpeta, 'tareas.json');
  let sitio = null, de = '';
  // Se decide una vez. Si tu Supabase no contesta, se dice: nunca se apunta en otro sitio sin que lo sepas.
  async function donde() {
    const pide = ajustes().tareas_en || '', k = clavesSupabase(carpeta), firma = pide + (k ? k.url : '');
    if (sitio && de === firma) return sitio;
    let nube = false;
    if (pide === 'supabase') { if (!k) throw err(500, 'falta supabase.env con SUPABASE_URL y SUPABASE_CLAVE'); nube = true; }
    else if (pide !== 'ordenador' && k && !fs.existsSync(archivo)) {
      try { await pedir(k, 'GET', 'tareas?select=id&limit=1'); nube = true; } catch (e) { if (!e.sinTabla) throw e; }
    }
    de = firma; return (sitio = Object.assign(nube ? enSupabase(k) : enArchivo(archivo), { nombre: nube ? 'supabase' : 'ordenador' }));
  }
  const orden = (a, b) => String(a.fecha || '9').localeCompare(String(b.fecha || '9')) || (a.orden ?? 1e9) - (b.orden ?? 1e9) || String(a.creada || '').localeCompare(String(b.creada || ''));
  const ver = t => ({ id: t.id, titulo: t.titulo, fecha: t.fecha || null });
  return {
    // Hoy: las de hoy, las atrasadas (la más antigua, primero) y las que no tienen fecha.
    async leer() {
      const s = await donde(), hoy = hoyEs(), [a, m, d] = hoy.split('-').map(Number), medianoche = new Date(a, m - 1, d).toISOString();
      const [l, hechas] = await Promise.all([s.lista(hoy), s.hechasDesde(medianoche)]);
      return { fecha: hoy, hoy, hechas, en: s.nombre, tareas: l.sort(orden).map(ver) };
    },
    async proximos() {
      const s = await donde(), hoy = hoyEs(), l = (await s.lista(masDias(hoy, 7))).filter(t => t.fecha && t.fecha > hoy).sort(orden);
      return { hoy, dias: Array.from({ length: 7 }, (_, i) => masDias(hoy, i + 1)).map(f => ({ fecha: f, tareas: l.filter(t => t.fecha === f).map(ver) })) };
    },
    // Una sola, por su id (el rayo: de la web solo llega el id y el nombre se lee aquí).
    async una(id) {
      if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) throw err(400, 'tarea no válida');
      const t = await (await donde()).una(id);
      if (!t) throw err(404, 'esa tarea ya no está');
      return ver(t);
    },
    async nueva({ titulo: t, fecha } = {}) {
      if (fecha && !esFecha(fecha)) throw err(400, 'fecha no válida');
      return { tarea: ver(await (await donde()).crear({ titulo: titulo(t), fecha: fecha || hoyEs() })) };
    },
    // Lo que sale de la caja de Inicio (captura.mjs) trae su propio id: pedirlo dos veces deja una sola tarea, también si ya la has hecho.
    async deCaptura({ id, titulo: t, fecha }) {
      try {
        const s = await donde(), ya = await s.esta(id); if (ya) return ver(ya);
        try { return ver(await s.crear({ id, titulo: titulo(t), fecha: esFecha(fecha) ? fecha : hoyEs() })); }
        catch (e) { const x = await s.esta(id).catch(() => null); if (x) return ver(x); throw e; }
      } catch (e) { e.limpio = true; throw e; }   // con su id no se puede duplicar: se reintenta sin esperar
    },
    async cambiar({ id, accion, valor } = {}) {
      if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) throw err(400, 'tarea no válida');
      let c;
      if (accion === 'nombre') c = { titulo: titulo(valor) };
      else if (accion === 'fecha') { if (valor !== null && !esFecha(valor)) throw err(400, 'fecha no válida'); c = { fecha: valor }; }
      else if (accion === 'archivar' || accion === 'desarchivar') c = { archivada: accion === 'archivar' };
      else if (accion === 'hecha') c = { hecha: true, hecha_en: new Date().toISOString() };
      else if (accion === 'deshacer-hecha') c = { hecha: false, hecha_en: null };
      else throw err(400, 'acción no válida');
      await (await donde()).cambiar(id, c);
      return { ok: true };
    }
  };
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  const carpeta = process.env.PLATAFORMA_CONFIG || path.join(os.homedir(), '.config', 'plataforma');
  const T = crearTareas({ carpeta, ajustes: () => { try { return JSON.parse(fs.readFileSync(path.join(carpeta, 'ajustes.json'), 'utf8')); } catch { return {}; } } });
  const [orden, a, b] = process.argv.slice(2);
  try {
    if (orden === 'ver') { const h = await T.leer(), p = await T.proximos(); for (const t of h.tareas.concat(...p.dias.map(d => d.tareas))) console.log(`${t.fecha || 'sin fecha '} · ${t.titulo} · ${t.id}`); console.log(h.tareas.length + ' para hoy · ' + h.hechas + ' hechas hoy'); }
    else if (orden === 'anadir') { const r = await T.nueva({ titulo: a, fecha: b }); console.log('Apuntada para el ' + r.tarea.fecha + ' · ' + r.tarea.id); }
    else if (orden === 'hecha') { await T.cambiar({ id: a, accion: 'hecha' }); console.log('Hecha.'); }
    else if (orden === 'donde') console.log((await T.leer()).en);
    else console.log('Órdenes: ver · anadir "título" [AAAA-MM-DD] · hecha <id> · donde');
  } catch (e) { console.error('  ✘ ' + e.message); process.exitCode = 1; }
}
