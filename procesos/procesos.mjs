#!/usr/bin/env node
// «Mis procesos» de la plataforma: los procesos (procesos.json, formato de procesos.schema.json) y su estado
// (tabla procesos_casos de tu Supabase, estado.sql). Va dentro de la carpeta de la plataforma: Plataforma/procesos/.
//
//   node procesos/procesos.mjs validar <procesos.json | datos.js>   comprueba el formato; sale con 1 si algo falla
//   node procesos/procesos.mjs instalar <procesos.json>             valida y pone esos procesos en datos.js
//   node procesos/procesos.mjs importar                             una vez, con la tabla creada: sube los casos de datos.js y activa Supabase
//   node procesos/procesos.mjs sincronizar                          trae de Supabase el estado de cada caso a datos.js (lo hace la plataforma cada minuto)
//   node procesos/procesos.mjs caso <proceso> <referencia> [opciones] crea o cambia un caso en Supabase y sincroniza
//       --nombre "Exp. 395"   --desde 2026-12-12   --notas "…"   --cerrar
//       --hecho <paso>        lo marca hecho (en un proceso secuencial, también los de antes) y pone en marcha el siguiente
//       --listo <paso>        lo que llama la skill al acabar: si el paso lo revisa la persona (lo_revisa), queda «por revisar»; si no, es --hecho
//       --paso <paso> --estado hecho|por-revisar|en-marcha|pendiente
//       --vence <paso>=<fecha ISO>
//   node procesos/procesos.mjs ver [proceso]                       lista los casos de Supabase y su paso actual
//
// Las claves de Supabase viven solo en este ordenador: <carpeta de configuración>/supabase.env, con SUPABASE_URL y
// SUPABASE_CLAVE (la secreta, service_role). La carpeta es PLATAFORMA_CONFIG o ~/.config/plataforma
// (%USERPROFILE%\.config\plataforma en Windows). Nunca en datos.js, en el navegador ni en GitHub.
// En los procesos de pasos numerados, Supabase manda: «sincronizar» pisa las ejecuciones de datos.js con lo que haya allí.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const DATOS = process.env.PLATAFORMA_DATOS || path.join(AQUI, '..', 'datos.js');
const CONFIG = process.env.PLATAFORMA_CONFIG || path.join(os.homedir(), '.config', 'plataforma');
const ESTADOS = ['hecho', 'por-revisar', 'en-marcha', 'pendiente'];

// ---------- datos.js (JavaScript con comentarios, no JSON; se escribe igual que servidor.mjs) ----------
function leerJs(ruta) {
  const caja = { window: {} };
  vm.runInNewContext(fs.readFileSync(ruta, 'utf8'), caja, { timeout: 1000 });
  if (!caja.window.PLATAFORMA) throw new Error(ruta + ' no define window.PLATAFORMA');
  return JSON.parse(JSON.stringify(caja.window.PLATAFORMA));
}
function escribirDatos(d) {
  const cab = '// Los datos de tu plataforma. Los rellena Claude (reglas en INSTRUCCIONES.md) y los cambia la propia web.\n';
  const tmp = DATOS + '.tmp';
  fs.writeFileSync(tmp, cab + 'window.PLATAFORMA = ' + JSON.stringify(d, null, 1) + ';\n');
  fs.renameSync(tmp, DATOS);
}
function leerProcesos(ruta) {
  if (/\.js$/i.test(ruta)) return { version: 1, procesos: (leerJs(ruta).procesos || []).map(p => { const q = { ...p }; delete q.ejecuciones; return q; }) };
  return JSON.parse(fs.readFileSync(ruta, 'utf8'));
}

// ---------- validar (las reglas de procesos.schema.json, sin dependencias) ----------
const CAMPOS_PROC = ['id', 'nombre', 'para', 'figura', 'secuencial', 'unidad', 'prefijo_unidad', 'ejemplo_unidad', 'entran_solos', 'fases', 'ejecuciones'];
const CAMPOS_PASO = ['id', 'n', 'texto', 'tipo', 'quien', 'activador', 'lo_activa', 'lo_revisa', 'revision', 'skill', 'script', 'app', 'por_crear', 'se_sabe', 'subpasos', 'vuelta', 'persona', 'fuera', 'act', 'con', 'fl'];
const ID = /^[a-z0-9][a-z0-9-]*$/;
const ACTS = ['hora', 'condicion', 'secuencial', 'mano'];
const FLECOS = ['si', 'espera'];
const DESTINOS = ['paso', 'fin', 'proc', 'accion'];
const lleno = t => typeof t === 'string' && t.trim().length > 0;
// Nomenclatura de procesos (22-dic-2026): subpasos, activador estructurado, conectores y flecos de un paso. Devuelve los fallos.
// «Vuelve al paso N» y «Tras el paso N» apuntan a un paso que existe en la misma fase o en la primera: la misma regla que usa la vista (index.html).
function validarNomenclatura(p, fa, x, d) {
  const f = [], existe = n => [fa, p.fases[0]].some(z => (z.pasos || []).some(q => String(q.n) === String(n)));
  if (x.persona !== undefined && !lleno(x.persona)) f.push(`${d}: persona tiene que ser el nombre de una persona`);
  if (x.fuera !== undefined && (x.fuera !== true || x.tipo !== 'persona')) f.push(`${d}: fuera solo vale como true y en un paso de la persona`);
  if (x.con !== undefined && (!Array.isArray(x.con) || x.con.some(c => !lleno(c)))) f.push(`${d}: con (conectores) tiene que ser una lista de nombres`);
  if (Array.isArray(x.subpasos)) x.subpasos.forEach((s, k) => {
    if (typeof s === 'string') { if (!lleno(s)) f.push(`${d}: el subpaso ${x.n}.${k + 1} está vacío`); }
    else if (!s || typeof s !== 'object' || !lleno(s.t) || (s.q !== undefined && !lleno(s.q)) || Object.keys(s).some(c => !['t', 'q'].includes(c))) f.push(`${d}: el subpaso ${x.n}.${k + 1} tiene que ser un texto o { t, q }`);
  });
  else if (x.subpasos !== undefined) f.push(`${d}: subpasos tiene que ser una lista`);
  if (x.act !== undefined) {
    const a = x.act;
    if (!a || typeof a !== 'object' || !ACTS.includes(a.k)) f.push(`${d}: act.k tiene que ser hora, condicion, secuencial o mano`);
    else {
      if (a.k === 'hora' && !(lleno(a.dias) && lleno(a.hora))) f.push(`${d}: un activador por hora lleva dias y hora («Lunes a viernes», «9:00»)`);
      if (a.k === 'condicion' && !lleno(a.c)) f.push(`${d}: un activador por condición lleva c (la condición: «Acaba una sesión»)`);
      if (a.k === 'secuencial') {
        if (a.paso !== undefined && !existe(a.paso)) f.push(`${d}: act.paso «${a.paso}» no es un paso de este proceso`);
        if (a.paso === undefined && !lleno(a.tras)) f.push(`${d}: un activador secuencial lleva paso (su número) o tras (un texto, si viene de otro proceso)`);
      }
      if (a.quien !== undefined && !lleno(a.quien)) f.push(`${d}: act.quien tiene que ser un nombre`);
      if (x.tipo === 'persona' && (a.k === 'hora' || a.k === 'condicion')) f.push(`${d}: un paso de la persona no arranca por hora ni por condición (eso lo hace una automatización): usa act.k "mano" o "secuencial"`);
    }
  }
  if (x.fl !== undefined) {
    if (!Array.isArray(x.fl)) f.push(`${d}: fl (flecos) tiene que ser una lista`);
    else x.fl.forEach((e, k) => {
      const dd = `${d}, fleco ${x.n}${'abcdefghijklmnopqrstuvwxyz'[k] || k + 1}`;
      if (!e || typeof e !== 'object') return f.push(`${dd}: tiene que ser { k, c, va }`);
      for (const c of Object.keys(e)) if (!['k', 'c', 'va'].includes(c)) f.push(`${dd}: campo desconocido «${c}»`);
      if (!FLECOS.includes(e.k)) f.push(`${dd}: k tiene que ser "si" o "espera"`);
      if (!lleno(e.c)) f.push(`${dd}: falta c (cuándo pasa: «Si falta un dato», «24 h sin respuesta»)`);
      const v = e.va;
      if (!Array.isArray(v) || !DESTINOS.includes(v[0])) return f.push(`${dd}: va tiene que ser ["paso", N], ["fin", texto], ["proc", nombre] o ["accion", texto]`);
      if (v[0] === 'paso') { if (!existe(v[1])) f.push(`${dd}: vuelve al paso «${v[1]}», que no existe en este proceso`); if (v[2] !== undefined && !lleno(v[2])) f.push(`${dd}: el texto de «vuelve al paso» está vacío`); }
      else if (!lleno(v[1])) f.push(`${dd}: va ${v[0]} necesita su texto`);
    });
  }
  return f;
}
function validar(doc) {
  const f = [];
  if (!doc || typeof doc !== 'object') return ['no es un objeto'];
  if (doc.version !== 1) f.push('falta "version": 1');
  if (!Array.isArray(doc.procesos) || !doc.procesos.length) { f.push('falta la lista "procesos"'); return f; }
  const ids = new Set();
  for (const p of doc.procesos) {
    const dp = `proceso «${p.nombre || p.id}»`;
    for (const k of Object.keys(p)) if (!CAMPOS_PROC.includes(k)) f.push(`${dp}: campo desconocido «${k}»`);
    if (!ID.test(p.id || '')) f.push(`${dp}: id vacío o con mayúsculas, espacios o tildes`);
    if (ids.has(p.id)) f.push(`${dp}: id repetido`); ids.add(p.id);
    if (!p.nombre) f.push(`${dp}: falta nombre`);
    if (!Array.isArray(p.fases) || !p.fases.length) { f.push(`${dp}: sin fases`); continue; }
    const pasoIds = new Set();
    p.fases.forEach((fa, i) => {
      if (!fa.titulo) f.push(`${dp}: la fase ${i + 1} no tiene título`);
      (fa.pasos || []).forEach((x, j) => {
        const d = `${dp}, «${fa.titulo}», paso ${x.n || j + 1} «${x.texto || ''}»`;
        for (const k of Object.keys(x)) if (!CAMPOS_PASO.includes(k)) f.push(`${d}: campo desconocido «${k}»`);
        if (!ID.test(x.id || '')) f.push(`${d}: id vacío o mal escrito`);
        else if (pasoIds.has(x.id)) f.push(`${d}: id repetido (${x.id})`); else pasoIds.add(x.id);
        // La primera fase cuenta desde 1; una rama sigue desde donde se separa, pero sin saltos.
        const ini = i === 0 ? 1 : Number((fa.pasos[0] || {}).n) || 1;
        if (String(x.n) !== String(ini + j)) f.push(`${d}: n tendría que ser "${ini + j}"`);
        if (!x.texto) f.push(`${d}: falta texto`);
        if (!x.activador && !x.act) f.push(`${d}: falta activador (qué lo pone en marcha)`);
        if (x.lo_activa !== undefined && !['yo', 'solo'].includes(x.lo_activa)) f.push(`${d}: lo_activa tiene que ser "yo" (lo lanza la persona) o "solo" (arranca sin ella)`);
        if (x.lo_revisa !== undefined && x.lo_revisa !== 'yo') f.push(`${d}: lo_revisa solo puede ser "yo" (lo revisa la persona al acabar); si nadie lo revisa, no se pone`);
        if (x.revision !== undefined && x.lo_revisa !== 'yo') f.push(`${d}: revision necesita lo_revisa "yo"`);
        if (x.lo_revisa === 'yo' && !x.revision) f.push(`${d}: falta revision (qué hace la persona al revisarlo)`);
        if (x.tipo === 'skill') {
          if (x.quien !== 'claude') f.push(`${d}: una skill va con quien "claude"`);
          if (!ID.test(x.skill || '')) f.push(`${d}: falta el nombre de la skill (minúsculas y guiones)`);
          if (!Array.isArray(x.subpasos) || !x.subpasos.length) f.push(`${d}: una skill lleva sus subpasos`);
        } else if (x.tipo === 'script' || x.tipo === 'app') {
          if (x.quien !== 'claude') f.push(`${d}: un ${x.tipo} va con quien "claude" (es automático)`);
          if (!lleno(x[x.tipo])) f.push(`${d}: falta el nombre del ${x.tipo} en «${x.tipo}»`);
        } else if (x.tipo === 'persona') {
          if (x.quien !== 'yo') f.push(`${d}: un paso de la persona va con quien "yo"`);
          if (x.skill || x.script || x.app) f.push(`${d}: un paso de la persona no lleva skill, script ni app`);
          if (x.lo_revisa) f.push(`${d}: un paso de la persona no lleva lo_revisa (es solo para los de Claude)`);
          if (x.lo_activa) f.push(`${d}: un paso de la persona no lleva lo_activa (es solo para los de Claude)`);
        } else f.push(`${d}: tipo tiene que ser "skill", "script", "app" o "persona"`);
        f.push(...validarNomenclatura(p, fa, x, d));
      });
      if (!(fa.pasos || []).length) f.push(`${dp}: la fase «${fa.titulo}» no tiene pasos`);
    });
  }
  return f;
}

// ---------- «por crear»: lo dice el disco, no la memoria de quien escribe el proceso ----------
// Una skill existe si está su SKILL.md en las carpetas de skills de la persona, en un plugin o en la `ruta` de la pestaña Skills.
// PLATAFORMA_SKILLS: más carpetas de skills, separadas como en el PATH (p. ej. las de un proyecto).
const casa = r => String(r || '').replace(/^~(?=[\\/]|$)/, os.homedir()).replace(/%USERPROFILE%/i, os.homedir());
const hijas = c => { try { return fs.readdirSync(c, { withFileTypes: true }).filter(x => !x.isFile() && !x.name.startsWith('.')).map(x => path.join(c, x.name)); } catch { return []; } };
function buscadorDeSkills(d) {
  const claude = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  const propias = [path.join(claude, 'skills'), ...(process.env.PLATAFORMA_SKILLS || '').split(path.delimiter).filter(Boolean).map(casa)];
  for (const s of d.skills || []) if (s.ruta) propias.push(path.dirname(casa(s.ruta).replace(/[\\/]SKILL\.md$/i, '')));
  let deplugins = null;
  const plugins = () => {
    if (deplugins) return deplugins;
    let nivel = [path.join(claude, 'plugins')]; deplugins = [];
    for (let i = 0; i < 6; i++) { nivel = nivel.flatMap(hijas).filter(x => !/node_modules$/.test(x)); deplugins.push(...nivel.filter(x => path.basename(x) === 'skills')); nivel = nivel.filter(x => path.basename(x) !== 'skills'); }
    return deplugins;
  };
  const esta = (c, n) => fs.existsSync(path.join(c, n, 'SKILL.md'));
  return n => propias.some(c => esta(c, n)) || plugins().some(c => esta(c, n));
}
// Pone `por_crear` en las que faltan y lo quita de las que ya están. Devuelve las que faltan y si ha cambiado algo.
function ponerPorCrear(procesos, d) {
  const existe = buscadorDeSkills(d), faltan = new Set(); let cambia = false;
  for (const p of procesos) for (const x of pasosEnOrden(p)) {
    if (x.tipo !== 'skill' || !x.skill) continue;
    const falta = !existe(x.skill); if (falta) faltan.add(x.skill);
    if (falta && !x.por_crear) { x.por_crear = true; cambia = true; }
    if (!falta && x.por_crear) { delete x.por_crear; cambia = true; }
  }
  return { faltan: [...faltan], cambia };
}

// ---------- Supabase (REST con la clave secreta, solo desde este ordenador) ----------
function claves() {
  const r = path.join(CONFIG, 'supabase.env');
  if (!fs.existsSync(r)) throw new Error('Falta ' + r + ' (SUPABASE_URL y SUPABASE_CLAVE). Lo crea el prompt de «Mis procesos».');
  const e = {};
  for (const l of fs.readFileSync(r, 'utf8').split(/\r?\n/)) { const m = l.match(/^\s*([A-Z_]+)\s*=\s*"?([^"]*)"?\s*$/); if (m) e[m[1]] = m[2]; }
  if (!e.SUPABASE_URL || !e.SUPABASE_CLAVE) throw new Error(r + ' no tiene SUPABASE_URL y SUPABASE_CLAVE');
  return { url: e.SUPABASE_URL.replace(/\/$/, ''), clave: e.SUPABASE_CLAVE };
}
async function sb(metodo, ruta, cuerpo, extra = {}) {
  const { url, clave } = claves();
  const r = await fetch(url + '/rest/v1/' + ruta, {
    method: metodo,
    headers: { apikey: clave, Authorization: 'Bearer ' + clave, 'Content-Type': 'application/json', ...extra },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined
  });
  const t = await r.text();
  if (!r.ok) throw new Error(`Supabase ${r.status}: ${t.slice(0, 300)}`);
  return t ? JSON.parse(t) : null;
}
const casosDe = (proc) => sb('GET', 'procesos_casos?select=*&cerrado=eq.false' + (proc ? '&proceso=eq.' + encodeURIComponent(proc) : '') + '&order=desde.asc');

function pasosEnOrden(p) { return (p.fases || []).flatMap(f => f.pasos || []); }
// Un caso recorre el camino principal (la primera fase) y, si la hay, la rama que ha tomado (la que tiene algún paso tocado).
function pasosDelCaso(p, c) {
  const fs = p.fases || [], ps = c.pasos || {};
  const tocada = fs.slice(1).find(f => (f.pasos || []).some(x => ps[x.id]));
  return (fs[0].pasos || []).concat(tocada ? tocada.pasos || [] : []);
}
function pasoActual(p, c) {
  const ps = c.pasos || {}, fs = p.fases || [];
  const z = pasosDelCaso(p, c).find(x => ps[x.id] !== 'hecho');
  if (z) return z;
  // Hecho el camino principal y sin rama tomada: toca elegir.
  if (fs.length > 1 && !fs.slice(1).some(f => (f.pasos || []).some(x => ps[x.id]))) return { n: '', texto: 'Elegir: ' + fs.slice(1).map(f => f.titulo).join(' o ') };
  return null;
}
const conPasos = p => pasosEnOrden(p).some(x => x.tipo);
const comoEjecucion = (p, c) => {
  const uni = p.unidad || 'caso';
  return { id: c.id, nombre: c.nombre || (p.prefijo_unidad || '') + c.referencia, tipo: uni, sub: uni.charAt(0).toUpperCase() + uni.slice(1), desde: c.desde, pasos: c.pasos || {}, vence: c.vence || {} };
};

// Solo con `procesos_estado: "supabase"` en datos.js (lo pone «importar», cuando la tabla ya existe): sin eso no toca nada,
// para no borrar los casos escritos a mano ni dar error cada minuto a quien tiene supabase.env solo para Tareas.
async function sincronizar({ callado } = {}) {
  const d0 = leerJs(DATOS);
  if (ponerPorCrear((d0.procesos || []).filter(conPasos), d0).cambia) escribirDatos(d0);
  if (leerJs(DATOS).procesos_estado !== 'supabase') { if (!callado) console.log('«Mis procesos» aún no va con Supabase: lanza «importar» primero.'); return; }
  const casos = await casosDe();          // primero Supabase; después datos.js, para no pisar lo que se guarde mientras
  const d = leerJs(DATOS);
  let n = 0, cambia = false;
  for (const p of d.procesos || []) {
    if (!conPasos(p)) continue;            // los procesos de antes no se tocan
    const nuevas = casos.filter(c => c.proceso === p.id).map(c => comoEjecucion(p, c));
    if (JSON.stringify(nuevas) !== JSON.stringify(p.ejecuciones || []) || !p.sincronizado) { p.ejecuciones = nuevas; p.sincronizado = true; cambia = true; }
    n += nuevas.length;
  }
  if (cambia) escribirDatos(d);            // si no cambia nada, datos.js no se toca y la web no se recarga
  if (!callado) console.log(`✓ ${n} caso(s) en Supabase` + (cambia ? '; datos.js al día' : '; datos.js ya estaba al día'));
}

// Una vez: sube a Supabase los casos que ya hubiera en datos.js y desde ahí el estado vive allí.
async function importar() {
  const d = leerJs(DATOS);
  await sb('GET', 'procesos_casos?select=id&limit=1');   // si la tabla no existe, para aquí con el error
  let n = 0;
  for (const p of d.procesos || []) {
    if (!conPasos(p)) continue;
    for (const e of p.ejecuciones || []) {
      const ref = String(e.nombre || '').replace(p.prefijo_unidad || '\u0000', '').trim() || e.id;
      await sb('POST', 'procesos_casos?on_conflict=proceso,referencia', { proceso: p.id, referencia: ref, nombre: e.nombre, desde: e.desde || undefined, pasos: e.pasos || {}, vence: e.vence || {} }, { Prefer: 'resolution=merge-duplicates,return=minimal' });
      n++;
    }
  }
  d.procesos_estado = 'supabase';
  escribirDatos(d);
  console.log(`✓ ${n} caso(s) subidos a Supabase; desde ahora «Mis procesos» lee el estado de allí`);
  await sincronizar();
}

async function caso(proc, ref, op) {
  const d = leerJs(DATOS);
  const p = (d.procesos || []).find(x => x.id === proc);
  if (!p) throw new Error(`No hay ningún proceso «${proc}» en datos.js`);
  const orden = pasosEnOrden(p), ids = orden.map(x => x.id);
  const previo = (await sb('GET', `procesos_casos?select=*&proceso=eq.${encodeURIComponent(proc)}&referencia=eq.${encodeURIComponent(ref)}`))[0];
  const fila = previo ? { ...previo } : { proceso: proc, referencia: ref, pasos: {}, vence: {} };
  fila.pasos = { ...(fila.pasos || {}) }; fila.vence = { ...(fila.vence || {}) };
  if (op.nombre) fila.nombre = op.nombre;
  if (op.desde) fila.desde = op.desde;
  if (op.notas) fila.notas = op.notas;
  if (op.cerrar) fila.cerrado = true;
  const comprobarPaso = (k) => { if (!ids.includes(k)) throw new Error(`El paso «${k}» no existe en «${proc}» (hay: ${ids.join(', ')})`); };
  // Claude ha acabado un paso que revisa la persona: queda a la espera de ella y no pone en marcha el siguiente.
  const porRevisar = op.listo && orden.some(x => x.id === op.listo && x.lo_revisa === 'yo');
  if (op.listo) { comprobarPaso(op.listo); op.hecho = op.listo; }
  if (op.hecho) {
    comprobarPaso(op.hecho);
    // Solo dentro de su fase: una rama no marca el camino principal.
    const fase = (p.fases || []).find(f => (f.pasos || []).some(x => x.id === op.hecho));
    const enFase = fase.pasos.map(x => x.id), i = enFase.indexOf(op.hecho);
    if (p.secuencial !== false) enFase.slice(0, i).forEach(k => { fila.pasos[k] = 'hecho'; });
    // Un paso de una rama da por hecho el camino principal entero.
    if (p.secuencial !== false && fase !== p.fases[0]) (p.fases[0].pasos || []).forEach(x => { fila.pasos[x.id] = 'hecho'; });
    fila.pasos[op.hecho] = porRevisar ? 'por-revisar' : 'hecho';
    if (!porRevisar) delete fila.vence[op.hecho];
    if (!porRevisar && enFase[i + 1] && fila.pasos[enFase[i + 1]] !== 'hecho') fila.pasos[enFase[i + 1]] = 'en-marcha';
  }
  if (op.paso) {
    comprobarPaso(op.paso);
    if (!ESTADOS.includes(op.estado)) throw new Error('--estado tiene que ser hecho, por-revisar, en-marcha o pendiente');
    if (op.estado === 'pendiente') delete fila.pasos[op.paso]; else fila.pasos[op.paso] = op.estado;
  }
  for (const v of op.vence) {
    const [k, cuando] = v.split('=');
    comprobarPaso(k);
    if (isNaN(Date.parse(cuando))) throw new Error(`--vence ${v}: la fecha no vale (usa 2026-12-15T13:00:00+01:00)`);
    fila.vence[k] = cuando;
  }
  delete fila.id; delete fila.actualizado;
  await sb('POST', 'procesos_casos?on_conflict=proceso,referencia', fila, { Prefer: 'resolution=merge-duplicates,return=minimal' });
  const actual = pasoActual(p, fila);
  console.log(`✓ ${(p.prefijo_unidad || '') + ref}: ${fila.cerrado ? 'cerrado' : actual ? (actual.n ? 'Paso ' + actual.n + ' · ' : '') + actual.texto + (fila.pasos[actual.id] === 'por-revisar' ? ' (por revisar)' : '') : 'terminado'}`);
  await sincronizar();
}

async function ver(proc) {
  const d = leerJs(DATOS);
  for (const c of await casosDe(proc)) {
    const p = (d.procesos || []).find(x => x.id === c.proceso);
    const a = p ? pasoActual(p, c) : null;
    console.log(`${c.proceso} · ${c.nombre || ((p && p.prefijo_unidad) || '') + c.referencia} · ${a ? (a.n ? 'Paso ' + a.n + ' · ' : '') + a.texto + ((c.pasos || {})[a.id] === 'por-revisar' ? ' (por revisar)' : '') : 'terminado'}`);
  }
}

// ---------- órdenes ----------
const [orden, ...args] = process.argv.slice(2);
function opciones(a) {
  const o = { vence: [] };
  for (let i = 0; i < a.length; i++) {
    const k = a[i];
    if (k === '--cerrar') o.cerrar = true;
    else if (k === '--vence') o.vence.push(a[++i]);
    else if (k.startsWith('--')) o[k.slice(2)] = a[++i];
  }
  return o;
}
try {
  if (orden === 'validar' || orden === 'instalar') {
    if (!args[0]) throw new Error(`Uso: node procesos/procesos.mjs ${orden} <procesos.json>`);
    const doc = leerProcesos(args[0]);
    const f = validar(doc);
    if (f.length) { f.forEach(x => console.log('✗ ' + x)); process.exit(1); }
    if (orden === 'validar') { console.log(`✓ ${doc.procesos.length} proceso(s) en orden: ` + doc.procesos.map(p => `${p.nombre} (${pasosEnOrden(p).length} pasos)`).join(' · ')); process.exit(0); }
    const d = leerJs(DATOS);
    d.procesos = d.procesos || [];
    for (const nuevo of doc.procesos) {
      const i = d.procesos.findIndex(x => x.id === nuevo.id);
      const ejecuciones = i >= 0 ? (d.procesos[i].ejecuciones || []) : [];
      const q = { ...nuevo, ejecuciones };
      if (i >= 0) d.procesos[i] = q; else d.procesos.push(q);
    }
    const { faltan } = ponerPorCrear(d.procesos.filter(conPasos), d);
    escribirDatos(d);
    console.log(`✓ Instalados en datos.js: ${doc.procesos.map(p => p.nombre).join(' · ')}`);
    if (faltan.length) console.log(`  Con la etiqueta «por crear», porque su skill no existe: ${faltan.join(' · ')}`);
    const sinDato = doc.procesos.flatMap(p => pasosEnOrden(p).filter(x => x.tipo && !x.se_sabe).map(x => `${p.nombre} ${x.n}`));
    if (sinDato.length) console.log(`  ⚠ Sin se_sabe (de dónde se sabe que el paso está hecho): ${sinDato.join(' · ')}`);
  } else if (orden === 'sincronizar') await sincronizar({ callado: args[0] === '--callado' });
  else if (orden === 'importar') await importar();
  else if (orden === 'caso') {
    if (args.length < 2) throw new Error('Uso: node procesos/procesos.mjs caso <proceso> <referencia> [--hecho p3] …');
    await caso(args[0], args[1], opciones(args.slice(2)));
  } else if (orden === 'ver') await ver(args[0]);
  else { console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 19).map(l => l.replace(/^\/\/ ?/, '')).join('\n')); process.exit(orden ? 2 : 0); }
} catch (e) { console.error('✗ ' + e.message); process.exit(1); }
