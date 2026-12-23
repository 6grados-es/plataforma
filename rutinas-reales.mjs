// rutinas-reales.mjs — qué se ejecuta solo de verdad en este ordenador, comparado con lo que enseña la pestaña Rutinas.
//
// Por qué: una lista escrita a mano se queda atrás. Esto no confía en acordarse: mira dónde se programan las cosas y avisa en la
// propia pestaña de lo que corre sin estar apuntado y de lo apuntado que no corre.
//
// Fuentes (solo lectura):
//  - tarea:<id>      tareas programadas de la app de Claude (~/.claude/scheduled-tasks/<id>/SKILL.md). En disco no consta si
//                    están en pausa: una carpeta que ya no se usa se pone en `rutinas_ignoradas`.
//  - launchd:<label> trabajos del Mac (~/Library/LaunchAgents) cargados y con horario (StartInterval o StartCalendarInterval)
//                    cuyo programa vive en la carpeta del usuario. Los servidores siempre encendidos (KeepAlive) no son rutinas.
//  - windows:<nombre> tareas del Programador de tareas de Windows activas y con horario. Fuera las de Windows y de otros programas
//                    (OneDrive, Google…), las que solo arrancan algo al iniciar sesión (como KeepAlive) y las de una vez ya pasadas.
//  - ficha:<nombre>  fichas de r-automatizar activas, y las que lanza por dentro otro trabajo (ajustes.json → `lanzadores`).
// Una rutina de datos.js cubre una fuente si su `tarea_id` o alguno de sus `ids` es ese id (con o sin prefijo).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const CASA = os.homedir();
const AJUSTES = path.join(process.env.PLATAFORMA_CONFIG || path.join(CASA, '.config', 'plataforma'), 'ajustes.json');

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

// --- Windows ---
// Sin comillas dobles (la orden viaja entera en -Command) y con lo que no es ASCII escapado, para que una «ñ» no dependa de la
// página de códigos del ordenador. Solo lee. Devuelve nombre, acción y horario en crudo; lo demás lo decide tareasWindows().
const ORDEN_WINDOWS = String.raw`$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue';
$l=@(Get-ScheduledTask | Where-Object { $_.TaskPath -notlike '\Microsoft\*' -and $_.State -ne 'Disabled' } | ForEach-Object {
  [pscustomobject]@{ nombre=$_.TaskName; carpeta=$_.TaskPath; que=$_.Description;
    acciones=@($_.Actions | ForEach-Object { [pscustomobject]@{ programa=$_.Execute; argumentos=$_.Arguments; carpeta=$_.WorkingDirectory } });
    horarios=@($_.Triggers | Where-Object { $_ } | ForEach-Object { [pscustomobject]@{ tipo=$_.CimClass.CimClassName; activo=$_.Enabled; desde=$_.StartBoundary;
      hasta=$_.EndBoundary; cada=$_.Repetition.Interval; dias=$_.DaysInterval; semanas=$_.WeeksInterval; semana=$_.DaysOfWeek } }) } });
$j=ConvertTo-Json -InputObject $l -Depth 5 -Compress;
[regex]::Replace($j,'[^\x00-\x7F]',{ param($m) '\u{0:x4}' -f [int][char]$m.Value })`.replace(/\n\s*/g, ' ');
let windows = { tareas: [], fallo: '' };
// Aparte y sin bloquear: PowerShell tarda un par de segundos y el servidor tiene que seguir contestando. Se llama antes de inventario().
export function mirarWindows() {
  if (process.platform !== 'win32') return Promise.resolve();
  const ps = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return new Promise(listo => execFile(ps, ['-NoProfile', '-NonInteractive', '-Command', ORDEN_WINDOWS],
    { encoding: 'utf8', timeout: 30000, windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (e, salida) => {
      try { if (e) throw e; windows = { tareas: tareasWindows(JSON.parse(salida || '[]'), CASA), fallo: '' }; }
      catch (x) { windows = { tareas: [], fallo: 'No he podido leer las tareas programadas de Windows: ' + (x.killed ? 'ha tardado más de 30 s' : String(x.message).split('\n').pop().slice(0, 200)) }; }
      listo();
    }));
}
const INTERPRETES = /^(node|npx|python[w\d.]*|py|pyw|powershell|pwsh|wscript|cscript|cmd|conhost|bash|sh|wsl|autohotkey\w*|claude)(\.exe|\.cmd)?$/i;
function segundosIso(t) {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(t || '');
  return m ? (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0) : 0;
}
function horarioWindows(h, ahora) {
  if (h.activo === false || (h.hasta && new Date(h.hasta) < ahora)) return '';
  const cada = segundosIso(h.cada); if (cada) return cadaTexto(cada);                       // también «al iniciar sesión y cada 2 h»
  const f = h.desde ? new Date(h.desde) : null;                                             // sin zona, es la hora del ordenador
  const a = f && !isNaN(f) ? ` a las ${f.getHours()}:${String(f.getMinutes()).padStart(2, '0')}` : '';
  const tipo = String(h.tipo || '').replace(/^MSFT_Task|Trigger$/g, '');
  if (tipo === 'Daily') return (h.dias > 1 ? `cada ${h.dias} días` : 'cada día') + a;
  if (tipo === 'Weekly') {
    const d = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'].filter((_, i) => h.semana & (1 << i));
    return (h.semanas > 1 ? `cada ${h.semanas} semanas, ` : '') + (d.length === 7 ? 'cada día' : d.join(', ') || 'cada semana') + a;
  }
  if (tipo === 'Time') return f && f > ahora ? `una vez, el ${f.getDate()}/${f.getMonth() + 1}` + a : '';
  return tipo === '' ? 'cada mes' + a : '';                                                 // las mensuales llegan sin tipo propio
}
export function tareasWindows(crudas, casa, ahora = new Date()) {
  const r = [], enCasa = new RegExp('%(userprofile|homepath|localappdata|appdata)%|\\$env:(userprofile|localappdata|appdata)|' + casa.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&') + '(?![^\\\\/"\'])', 'i');
  for (const t of crudas) {
    const suya = (t.acciones || []).find(x => {
      const prog = String(x.programa || '').replace(/"/g, ''); if (!prog) return false;
      const resto = [x.argumentos, x.carpeta].filter(Boolean).join(' '), base = path.win32.basename(prog);
      if (INTERPRETES.test(base) || /\.(bat|cmd|ps1|vbs|js|ahk)$/i.test(base)) {
        // Un guion: es de la persona salvo que viva con los programas instalados.
        const guion = INTERPRETES.test(base) ? resto : prog + ' ' + resto;
        return enCasa.test(guion) || !/\\(windows|program files( \(x86\))?|programdata)\\|%(windir|systemroot|programfiles(\(x86\))?|programdata)%/i.test(guion);
      }
      return enCasa.test(prog) && !/\\appdata\\|%(local)?appdata%/i.test(prog);            // un programa instalado (OneDrive, Zoom…) no es una rutina
    });
    if (!suya) continue;
    const cuando = [...new Set((t.horarios || []).map(h => horarioWindows(h, ahora)).filter(Boolean))].join(' y ');
    if (!cuando) continue;                                                                  // solo arranca al iniciar sesión, o ya pasó
    const guion = (String(suya.argumentos || '').match(/[^\\/"']+\.(mjs|js|py|ps1|vbs|bat|cmd|ahk|sh)\b/i) || [])[0] || path.win32.basename(String(suya.programa).replace(/"/g, ''));
    r.push({ id: 'windows:' + (String(t.carpeta || '') + t.nombre).replace(/^\\+/, ''), nombre: t.nombre, que: String(t.que || guion).trim().slice(0, 200), cuando });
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
  const reales = [...tareasClaude(), ...launchd(), ...windows.tareas, ...fichasAutomatizar(a)];
  const sinPrefijo = id => String(id || '').replace(/^(tarea|launchd|windows|ficha):/, '');
  const ignoradas = new Set((datos.rutinas_ignoradas || []).map(x => typeof x === 'string' ? x : x.id));
  const rutinas = datos.rutinas || [];
  const cubre = (r, id) => [r.tarea_id, ...(r.ids || [])].filter(Boolean).some(x => x === id || x === sinPrefijo(id));
  const sinApuntar = reales.filter(x => !ignoradas.has(x.id) && !rutinas.some(r => cubre(r, x.id)));
  // Apuntadas «en tu ordenador» con id que ya no corre en ningún sitio.
  const idsReales = new Set(reales.map(x => x.id));
  // Si Windows no ha contestado no se sabe qué corre: mejor callar que dar por paradas las que sí van.
  const noCorren = windows.fallo ? [] : rutinas.filter(r => r.activa !== false && r.donde !== 'en la nube' && (r.tarea_id || (r.ids || []).length))
    .filter(r => ![r.tarea_id, ...(r.ids || [])].filter(Boolean).some(x => idsReales.has(x) || [...idsReales].some(y => sinPrefijo(y) === x)))
    .map(r => ({ id: r.id, nombre: r.nombre, tarea_id: r.tarea_id || (r.ids || [])[0] }));
  return { mirado: new Date().toISOString(), total: reales.length, sinApuntar, noCorren, ...(windows.fallo ? { fallo: windows.fallo } : {}) };
}

// Fallos de las rutinas, con su causa, para enseñarlos en Rutinas. Solo si este ordenador usa el motor `r-automatizar`
// ({"rutinas_reales": {"r_automatizar": "<carpeta>"}} en ajustes.json); sin él, la lista sale vacía.
// Lee el estado de cada ficha de r-automatizar (`estado/<ficha>.json`): las que están en «fallo», con su hora, su error y el
// análisis que deja el motor (analizar_fallo.py). Se quita solo cuando la rutina vuelve a ir bien. Solo lectura y solo local:
// nunca va a datos.js (se publica) porque el error puede llevar datos de tus clientes.
const DIAS_FALLO = 14;   // un fallo más viejo de una ficha que ya no corre no se enseña
export function fallos(datos) {
  const a = ajustes(), dir = a.r_automatizar;
  const sinCupo = (() => { try { const j = JSON.parse(fs.readFileSync(path.join(CASA, '.6grados', 'rutinas', 'sin-cupo.json'), 'utf8')); return new Date(j.hasta) > new Date() ? j.hasta : null; } catch { return null; } })();
  if (!dir) return { mirado: new Date().toISOString(), lista: [], sinCupo };
  const lista = [], rutinas = (datos && datos.rutinas) || [];
  const norm = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  let hijos = []; try { hijos = fs.readdirSync(path.join(dir, 'estado')).filter(x => x.endsWith('.json') && !x.startsWith('_')); } catch {}
  for (const h of hijos) {
    let e; try { e = JSON.parse(fs.readFileSync(path.join(dir, 'estado', h), 'utf8')); } catch { continue; }
    if (e.estado !== 'fallo') continue;
    const ficha = h.slice(0, -5);
    let t = ''; try { t = fs.readFileSync(path.join(dir, 'fichas', ficha + '.md'), 'utf8'); } catch {}
    const nombre = (/^nombre:\s*"?(.+?)"?\s*$/m.exec(t) || [])[1] || ficha;
    const activa = /^activa:\s*true/m.test(t) || /^en_bloque:\s*true/m.test(t);
    if (!activa && e.hora && Date.now() - new Date(e.hora).getTime() > DIAS_FALLO * 864e5) continue;
    const suyas = rutinas.filter(r => [r.id, r.tarea_id, ...(r.ids || [])].includes(ficha) || norm(r.nombre) === norm(nombre)).map(r => r.id);
    const an = e.analisis || {};
    lista.push({ ficha, nombre, hora: e.hora || null, error: String(e.error || '').slice(0, 400), log: e.log_fallo || null, rutinas: suyas,
      causa: an.causa || ('Error: ' + String(e.error || '').slice(0, 240)), arreglo: an.arreglo || '', seguro: !!an.seguro,
      de_claude: !!an.de_claude, clave: an.clave || 'desconocido', hasta: an.hasta || null, origen: an.origen || 'reglas' });
  }
  lista.sort((x, y) => String(y.hora).localeCompare(String(x.hora)));
  return { mirado: new Date().toISOString(), lista, sinCupo };
}

// Uso en la terminal: node rutinas-reales.mjs [carpeta de datos.js] → lo mismo en JSON (solo nombres e ids).
if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) {
  const carpeta = process.argv[2] || path.dirname(fileURLToPath(import.meta.url));
  const caja = { window: {} };
  (await import('node:vm')).runInNewContext(fs.readFileSync(path.join(carpeta, 'datos.js'), 'utf8'), caja, { timeout: 1000 });
  const datos = caja.window.PLATAFORMA;
  await mirarWindows();
  console.log(JSON.stringify(inventario(datos), null, 1));
}
