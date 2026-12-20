// rutinas-reales.mjs — qué se ejecuta solo de verdad en este ordenador, comparado con lo que enseña la pestaña Rutinas.
//
// Por qué: la lista de `rutinas` de datos.js se escribía a mano y se quedaba atrás. El 2-dic la pasada del buzón llevaba
// horas lanzándose cada 2 horas y no salía en Rutinas. Pedro: «siempre mi plataforma tiene que estar actualizada… si a mí me
// pasa, puede que le pase además a los clientes». Esto no confía en acordarse: mira dónde se programan las cosas y avisa en la
// propia pestaña de lo que corre sin estar apuntado y de lo apuntado que no corre.
//
// Fuentes (solo lectura):
//  - tarea:<id>      tareas programadas de la app de Claude (~/.claude/scheduled-tasks/<id>/SKILL.md). En disco no consta si
//                    están en pausa: una carpeta que ya no se usa se pone en `rutinas_ignoradas`.
//  - launchd:<label> trabajos del Mac (~/Library/LaunchAgents) cargados y con horario (StartInterval o StartCalendarInterval)
//                    cuyo programa vive en la carpeta del usuario. Los servidores siempre encendidos (KeepAlive) no son rutinas.
//  - ficha:<nombre>  fichas de r-automatizar activas, y las que lanza por dentro otro trabajo (ajustes.json → `lanzadores`).
// Una rutina de datos.js cubre una fuente si su `tarea_id` o alguno de sus `ids` es ese id (con o sin prefijo).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const CASA = os.homedir();
const AJUSTES = path.join(CASA, '.config', 'plataforma', 'ajustes.json');

function ajustes() { try { return JSON.parse(fs.readFileSync(AJUSTES, 'utf8')).rutinas_reales || {}; } catch { return {}; } }

function tareasClaude() {
  const dir = path.join(CASA, '.claude', 'scheduled-tasks'), r = [];
  let hijos = []; try { hijos = fs.readdirSync(dir); } catch { return r; }
  for (const h of hijos) {
    const f = path.join(dir, h, 'SKILL.md'); if (!fs.existsSync(f)) continue;
    const t = fs.readFileSync(f, 'utf8'); const d = /^description:\s*(.+)$/m.exec(t);
    r.push({ id: 'tarea:' + h, nombre: h, que: d ? d[1].trim().slice(0, 200) : '', cuando: 'tarea programada de Claude' });
  }
  return r;
}

function plist(f) {
  try { return JSON.parse(execFileSync('/usr/bin/plutil', ['-convert', 'json', '-o', '-', f], { encoding: 'utf8', timeout: 5000 })); } catch { return null; }
}
function cadaTexto(s) { return s % 3600 === 0 ? `cada ${s / 3600} h` : s % 60 === 0 ? `cada ${s / 60} min` : `cada ${s} s`; }
function calTexto(c) {
  const l = Array.isArray(c) ? c : [c]; const h = [...new Set(l.map(x => x.Hour).filter(x => x != null))];
  const m = l[0] && l[0].Minute != null ? String(l[0].Minute).padStart(2, '0') : '00';
  return h.length ? (h.length > 3 ? `a las ${h[0]}:${m}…${h[h.length - 1]}:${m} (${h.length} veces al día)` : 'a las ' + h.map(x => x + ':' + m).join(', ')) : 'con calendario';
}
function launchd() {
  if (process.platform !== 'darwin') return [];
  const dir = path.join(CASA, 'Library', 'LaunchAgents'), r = [];
  let cargados = ''; try { cargados = execFileSync('/bin/launchctl', ['list'], { encoding: 'utf8', timeout: 5000 }); } catch {}
  let hijos = []; try { hijos = fs.readdirSync(dir).filter(x => x.endsWith('.plist')); } catch { return r; }
  for (const h of hijos) {
    const p = plist(path.join(dir, h)); if (!p || !p.Label) continue;
    if (!p.StartInterval && !p.StartCalendarInterval) continue;                       // servidores y agentes sin horario
    const prog = [].concat(p.ProgramArguments || p.Program || []).join(' ');
    if (!prog.includes(CASA) || /^com\.(google|adobe|microsoft|apple|dropbox|zoom)\./i.test(p.Label)) continue;                                                // de programas de otros (Google, Adobe…)
    if (!new RegExp('\\s' + p.Label.replace(/[.]/g, '\\.') + '$', 'm').test(cargados)) continue; // no cargado: no corre
    r.push({ id: 'launchd:' + p.Label, nombre: p.Label, que: prog.split('/').slice(-2).join('/').slice(0, 120),
      cuando: p.StartInterval ? cadaTexto(p.StartInterval) : calTexto(p.StartCalendarInterval) });
  }
  return r;
}

function fichasAutomatizar(a) {
  const dir = a.r_automatizar; if (!dir) return [];
  const r = [], fichas = path.join(dir, 'fichas');
  let hijos = []; try { hijos = fs.readdirSync(fichas).filter(x => x.endsWith('.md') && !x.startsWith('_')); } catch { return r; }
  // Las que lanza otro trabajo por dentro (p. ej. procesos-clientes.mjs con `fichas_cli.py ejecutar <ficha>`).
  const dentro = new Map();
  for (const l of a.lanzadores || []) {
    try { const t = fs.readFileSync(l.archivo, 'utf8'); for (const m of t.matchAll(/'ejecutar',\s*'([a-z0-9-]+)'/g)) dentro.set(m[1], l.nombre || path.basename(l.archivo)); } catch {}
  }
  for (const h of hijos) {
    const n = h.slice(0, -3), t = fs.readFileSync(path.join(fichas, h), 'utf8');
    const activa = /^activa:\s*true/m.test(t), nombre = (/^nombre:\s*"?(.+?)"?\s*$/m.exec(t) || [])[1] || n;
    const cuando = (/^cuando:\s*(.+)$/m.exec(t) || [])[1] || '';
    if (activa) r.push({ id: 'ficha:' + n, nombre, que: 'ficha de r-automatizar', cuando: cuando.replace(/\s+#.*$/, '') });
    else if (dentro.has(n)) r.push({ id: 'ficha:' + n, nombre, que: 'la lanza ' + dentro.get(n), cuando: 'cuando la lanza ' + dentro.get(n) });
  }
  return r;
}

export function inventario(datos) {
  const a = ajustes();
  const reales = [...tareasClaude(), ...launchd(), ...fichasAutomatizar(a)];
  const sinPrefijo = id => String(id || '').replace(/^(tarea|launchd|ficha):/, '');
  const ignoradas = new Set((datos.rutinas_ignoradas || []).map(x => typeof x === 'string' ? x : x.id));
  const rutinas = datos.rutinas || [];
  const cubre = (r, id) => [r.tarea_id, ...(r.ids || [])].filter(Boolean).some(x => x === id || x === sinPrefijo(id));
  const sinApuntar = reales.filter(x => !ignoradas.has(x.id) && !rutinas.some(r => cubre(r, x.id)));
  // Apuntadas «en tu ordenador» con id que ya no corre en ningún sitio.
  const idsReales = new Set(reales.map(x => x.id));
  const noCorren = rutinas.filter(r => r.activa !== false && r.donde !== 'en la nube' && (r.tarea_id || (r.ids || []).length))
    .filter(r => ![r.tarea_id, ...(r.ids || [])].filter(Boolean).some(x => idsReales.has(x) || [...idsReales].some(y => sinPrefijo(y) === x)))
    .map(r => ({ id: r.id, nombre: r.nombre, tarea_id: r.tarea_id || (r.ids || [])[0] }));
  return { mirado: new Date().toISOString(), total: reales.length, sinApuntar, noCorren };
}

// Uso en la terminal: node rutinas-reales.mjs [carpeta de datos.js] → lo mismo en JSON (solo nombres e ids).
if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) {
  const carpeta = process.argv[2] || path.dirname(fileURLToPath(import.meta.url));
  const caja = { window: {} };
  (await import('node:vm')).runInNewContext(fs.readFileSync(path.join(carpeta, 'datos.js'), 'utf8'), caja, { timeout: 1000 });
  const datos = caja.window.PLATAFORMA;
  console.log(JSON.stringify(inventario(datos), null, 1));
}
