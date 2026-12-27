// actualizar.mjs — pone al día la plataforma sin tocar tus datos. Lo lanza ella sola (el servidor, cada 6 horas) y también
// se puede lanzar a mano, en Mac y en Windows. No usa tu Claude: no gasta créditos.
//
//   node actualizar.mjs                    ahora, contando lo que hace
//   node actualizar.mjs --sola             lo que lanza el servidor: callado, apunta cómo ha ido en ~/.config/plataforma
//   node actualizar.mjs --carpeta <ruta>   pone al día otra carpeta (lo usa instalar.sh)
//   --solo-copiar                          cambia los archivos y no reinicia
//   node servidor.mjs actualizaciones off  apaga que se ponga al día sola («on» la enciende)
//   node servidor.mjs actualizaciones web on   además, tras cada versión, vuelve a publicar esta carpeta en tu Vercel
//
// En este orden: baja la versión publicada (solo del repositorio de 6 Grados, rama main) y comprueba sus huellas; si la tuya
// tiene cambios propios, no toca nada; arranca la nueva en una copia de ensayo; guarda una copia entera de la tuya; cambia los
// archivos del programa, reinicia y comprueba que contesta. Si no contesta, vuelve a poner la tuya y no reintenta esa versión.
// Nunca toca datos.js, cambios.json ni procesos/mis-procesos.json, y no borra ningún archivo tuyo.
// Va en un solo archivo y sin piezas propias: así se puede bajar suelto en una plataforma antigua.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import vm from 'node:vm';
import net from 'node:net';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spawn, execFileSync, execSync } from 'node:child_process';

const DIRECTO = path.basename(process.argv[1] || '') === 'actualizar.mjs';   // false cuando lo importa el servidor
const argumento = n => { const i = process.argv.indexOf(n); return DIRECTO && i > 0 ? process.argv[i + 1] : null; };
const lleva = n => DIRECTO && process.argv.includes(n);
const DIR = path.resolve(argumento('--carpeta') || path.dirname(fileURLToPath(import.meta.url)));
const PUERTO = Number(process.env.PLATAFORMA_PUERTO || 4700), WIN = process.platform === 'win32';
const SOLA = lleva('--sola'), SOLO_COPIAR = lleva('--solo-copiar');
const CONFIG = process.env.PLATAFORMA_CONFIG || path.join(os.homedir(), '.config', 'plataforma');
const APUNTE = path.join(CONFIG, 'actualizacion.json'), COPIAS = path.join(CONFIG, 'copias');
const ESTA = crypto.createHash('sha1').update(DIR.toLowerCase()).digest('hex').slice(0, 8);   // cada carpeta, su cerrojo y sus copias
const CERROJO = path.join(CONFIG, `actualizando-${ESTA}.lock`);
const REPOSITORIO = 'https://github.com/6grados-es/plataforma';   // fijo: de ningún otro sitio se baja código
const SISTEMA = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
const MIS_DATOS = ['datos.js', 'cambios.json', path.join('procesos', 'mis-procesos.json')];
const NO_SE_COPIAN = new Set([...MIS_DATOS, 'instalar.sh']);

class Para extends Error { constructor(texto, que = 'error') { super(texto); this.que = que; } }
const existe = f => fs.existsSync(f), lee = f => (existe(f) ? fs.readFileSync(f) : null);
const leeJson = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) || {}; } catch { return {}; } };
const espera = ms => new Promise(s => setTimeout(s, ms));
const ajustes = () => leeJson(path.join(CONFIG, 'ajustes.json'));
function di(t) {
  if (!SOLA) return console.log('  ' + t);
  const f = path.join(CONFIG, 'actualizar.log');
  try { if (fs.statSync(f).size > 200000) fs.rmSync(f); } catch {}
  try { fs.mkdirSync(CONFIG, { recursive: true }); fs.appendFileSync(f, new Date().toISOString().slice(0, 19).replace('T', ' ') + ' · ' + t + '\n'); } catch {}
}

// Windows no deja renombrar encima de un archivo que otro está leyendo (o que retiene el antivirus): se insiste un momento.
const OCUPADO = ['EPERM', 'EACCES', 'EBUSY'];
function renombrar(de, a) {
  for (let i = 0; ; i++) try { return fs.renameSync(de, a); }
  catch (e) { if (i > 30 || !OCUPADO.includes(e.code)) throw e; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100); }
}

// ---------- lo apuntado y el interruptor (lo usa también el servidor) ----------
const apuntado = () => leeJson(APUNTE)[DIR] || {};
function apunta(cambios) {
  const todo = leeJson(APUNTE); todo[DIR] = { ...todo[DIR], ...cambios };
  fs.mkdirSync(CONFIG, { recursive: true }); const tmp = `${APUNTE}.${process.pid}`; fs.writeFileSync(tmp, JSON.stringify(todo, null, 1)); renombrar(tmp, APUNTE);
}
function leerDatos() { const caja = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(DIR, 'datos.js'), 'utf8'), caja, { timeout: 1000 }); return caja.window.PLATAFORMA; }
// Por qué no se pone al día sola (o null si sí). Una carpeta con git es la de quien la programa: no se toca nunca.
export function apagada() {
  if (process.env.PLATAFORMA_SIN_ACTUALIZAR) return 'apagada en esta ejecución';
  if (existe(path.join(DIR, '.git'))) return 'es una carpeta de trabajo (git)';
  if (ajustes().actualizaciones === false) return 'apagada';
  try { if ((leerDatos().rutinas || []).some(r => r.id === 'actualizaciones' && r.activa === false)) return 'apagada en Rutinas'; } catch {}
  return null;
}
export function estadoActualizacion() {
  const a = apuntado(), no = apagada();
  return { encendida: !no, motivo: no, web_tambien: publicaWeb(), web: a.web || null, mirado: a.mirado || null, resultado: a.resultado || null, texto: a.texto || null, puesta: a.puesta || null };
}
// El servidor la lanza aparte (así sigue viva cuando lo reinicia): a los 2 minutos de arrancar y después cada 6 horas. Las horas
// se miran en el reloj, no con un temporizador de 6 h (con el portátil dormido no cuentan). Sin internet, a la media hora.
export function armarActualizador(puerto) {
  const cada = Number(process.env.PLATAFORMA_ACTUALIZAR_CADA || 6 * 3600) * 1000;
  let ultima = 0;
  const lanzar = () => {
    ultima = Date.now();
    if (apagada()) return;
    const certificados = process.allowedNodeEnvironmentFlags.has('--use-system-ca') ? ['--use-system-ca'] : [];   // antivirus que revisan HTTPS
    spawn(process.execPath, [...certificados, path.join(DIR, 'actualizar.mjs'), '--sola'], { cwd: DIR, detached: true, stdio: 'ignore', windowsHide: true, env: { ...process.env, PLATAFORMA_PUERTO: String(puerto) } })
      .on('error', () => {}).unref();
  };
  setTimeout(lanzar, Number(process.env.PLATAFORMA_ACTUALIZAR_EN || 120) * 1000).unref();
  setInterval(() => { if (ultima && Date.now() - ultima >= (apuntado().resultado === 'sin-descarga' ? Math.min(cada, 1800000) : cada)) lanzar(); }, Math.min(cada, 300000)).unref();
}

// ---------- la versión nueva ----------
// Los archivos del programa: la lista sale de la descarga, así uno nuevo nunca se queda sin copiar.
function delPrograma(origen) {
  return ['', 'procesos'].flatMap(d => (existe(path.join(origen, d)) ? fs.readdirSync(path.join(origen, d)).map(n => path.join(d, n)) : []))
    .filter(f => !path.basename(f).startsWith('.') && !NO_SE_COPIAN.has(f) && fs.statSync(path.join(origen, f)).isFile());
}
// huellas.json: la huella de cada archivo en todas las versiones publicadas.
const sinCR = b => Buffer.from(b.toString('latin1').replace(/\r\n/g, '\n'), 'latin1');
const huella = b => crypto.createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex').slice(0, 12);
const publicada = (b, lista) => lista.has(huella(b)) || lista.has(huella(sinCR(b)));
const huellasDe = origen => new Set(JSON.parse(fs.readFileSync(path.join(origen, 'huellas.json'), 'utf8')));

async function bajar(destino) {
  const rama = [process.env.PLATAFORMA_RAMA, ajustes().actualizaciones_rama].includes('devel') ? 'devel' : 'main';   // devel: solo para probar
  const r = await fetch(`${REPOSITORIO}/archive/refs/heads/${rama}.zip`, { signal: AbortSignal.timeout(120000) }).catch(() => null);
  if (!r?.ok) throw new Para('No he podido bajar la versión nueva' + (r ? ` (GitHub contesta ${r.status})` : ': mira la conexión a internet') + '. No he cambiado nada.', 'sin-descarga');
  fs.writeFileSync(path.join(destino, 'p.zip'), Buffer.from(await r.arrayBuffer()));
  execFileSync(WIN ? path.join(SISTEMA, 'tar.exe') : 'tar', ['-xf', 'p.zip'], { cwd: destino, windowsHide: true });   // rutas relativas: valen tildes y espacios
  return path.join(destino, fs.readdirSync(destino).find(n => existe(path.join(destino, n, 'index.html'))) || '');
}
// Cada archivo de la descarga tiene que estar en su propia lista de huellas: si no, está a medias o mal publicada.
function revisar(origen) {
  if (!['servidor.mjs', 'actualizar.mjs', 'huellas.json'].every(f => existe(path.join(origen, f)))) throw new Para('La descarga no está completa. No he cambiado nada.');
  const archivos = delPrograma(origen), lista = huellasDe(origen);
  const sin = archivos.filter(f => f !== 'huellas.json' && !publicada(fs.readFileSync(path.join(origen, f)), lista));
  if (sin.length) throw new Para(`La versión publicada no cuadra con sus huellas (${sin.join(', ')}). No he cambiado nada.`);
  return archivos;
}
// El icono de cada uno va en index.html entre las marcas 6g-icono (solo etiquetas <link>): no cuenta como cambio propio y se
// conserva al ponerse al día. Cualquier otra cosa ahí dentro sí es un cambio propio.
const ICONO = /<!--6g-icono-->([\s\S]*?)<!--\/6g-icono-->/, SOLO_LINKS = /^(\s*<link\b(?:[^<>"']|"[^"]*"|'[^']*')*>)*\s*$/;
const marcas = t => `<!--6g-icono-->${t}<!--/6g-icono-->`;
// El trozo de tu icono si tu index.html es una versión publicada con otro icono; si no, null.
function iconoPropio(b, lista) {
  if (!b || publicada(b, lista)) return null;
  const t = sinCR(b).toString('latin1'), m = ICONO.exec(t);
  return m && SOLO_LINKS.test(m[1]) && lista.has(huella(Buffer.from(t.replace(ICONO, () => marcas('')), 'latin1'))) ? m[1] : null;
}
// Lo que se va a poner lleva tu icono: en una copia aparte, que la descarga no se toca.
function conTuIcono(origen, archivos, bajada) {
  const icono = iconoPropio(lee(path.join(DIR, 'index.html')), huellasDe(origen));
  if (icono === null) return origen;
  const d = path.join(bajada, 'con-tu-icono');
  for (const f of new Set([...archivos, 'huellas.json'])) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.copyFileSync(path.join(origen, f), path.join(d, f)); }
  const i = path.join(d, 'index.html');
  fs.writeFileSync(i, Buffer.from(fs.readFileSync(i).toString('latin1').replace(ICONO, () => marcas(icono)), 'latin1'));
  return d;
}
// Un archivo que no coincide con ninguna versión publicada lo ha cambiado alguien en este ordenador.
function retocados(origen, archivos) {
  const lista = huellasDe(origen);
  return archivos.filter(f => {
    if (f === 'huellas.json') return false;   // la lista no puede llevar su propia huella
    const mio = lee(path.join(DIR, f));
    return !!mio && !mio.equals(fs.readFileSync(path.join(origen, f))) && !publicada(mio, lista) && !(f === 'index.html' && iconoPropio(mio, lista) !== null);
  });
}
// A mano y no con fs.cpSync: en Windows, con Node 22 y tildes en la ruta, cpSync cierra el programa de golpe.
function copiar(de, a) {
  fs.mkdirSync(a, { recursive: true });
  for (const e of fs.readdirSync(de, { withFileTypes: true })) { const x = path.join(de, e.name), y = path.join(a, e.name); if (e.isDirectory()) copiar(x, y); else if (e.isFile()) fs.copyFileSync(x, y); }
}
const borrar = d => { try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {} };

// ---------- ¿contesta? ----------
async function pide(puerto, ruta) { try { return await fetch(`http://127.0.0.1:${puerto}${ruta}`, { signal: AbortSignal.timeout(5000) }); } catch { return null; } }
async function estado(puerto = PUERTO) { try { return await (await pide(puerto, '/api/estado')).json(); } catch { return null; } }
// Espera a que una plataforma cumpla `vale` y sirva la página y, si tus datos se leen, también los datos.
// Se lee la respuesta entera: dejarla a medias deja al servidor con el archivo abierto.
async function entera(puerto, ruta) { try { const r = await pide(puerto, ruta); await r.arrayBuffer(); return r.ok; } catch { return false; } }
async function sirve(puerto, vale, ms, muerta = () => false) {
  let conDatos = true; try { leerDatos(); } catch { conDatos = false; }
  for (const fin = Date.now() + ms; ;) {
    const e = await estado(puerto);
    if (e && vale(e) && await entera(puerto, '/') && (!conDatos || await entera(puerto, '/api/datos'))) return true;
    if (muerta() || Date.now() > fin) return false;
    await espera(500);
  }
}
const puertoLibre = () => new Promise(ok => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
// Antes de tocar nada: la versión nueva, con tus datos, arrancada en una carpeta temporal que hace de ordenador.
async function ensayo(origen, archivos) {
  for (const f of archivos.filter(f => f.endsWith('.mjs'))) execFileSync(process.execPath, ['--check', path.join(origen, f)], { stdio: 'pipe', windowsHide: true });
  execFileSync(process.execPath, [path.join(origen, 'actualizar.mjs'), '--comprobar'], { stdio: 'pipe', windowsHide: true, timeout: 30000 });
  const casa = fs.mkdtempSync(path.join(os.tmpdir(), 'plataforma-ensayo-')), d = path.join(casa, 'Plataforma');
  try {
    copiar(DIR, d);
    for (const f of archivos) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.copyFileSync(path.join(origen, f), path.join(d, f)); }
    const puerto = await puertoLibre();
    const env = { ...process.env, HOME: casa, USERPROFILE: casa, PLATAFORMA_CONFIG: path.join(casa, 'config'), PLATAFORMA_PUERTO: String(puerto), PLATAFORMA_SIN_ACTUALIZAR: '1', SIN_ABRIR: '1', PLATAFORMA_WA_DIR: path.join(casa, 'wa'), PLATAFORMA_CLAUDE: path.join(casa, 'no-hay') };
    const h = spawn(process.execPath, ['servidor.mjs'], { cwd: d, env, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    let fallo = ''; h.stderr.on('data', x => { fallo += x; });
    const fin = new Promise(ok => h.on('close', ok));
    try {
      if (!await sirve(puerto, e => e.puente && e.actualizacion, 30000, () => h.exitCode !== null)) throw new Error((fallo.match(/^\w*Error.*$/m) || ['no contesta'])[0].slice(0, 200));
    } finally { h.kill(); await fin; }
  } finally { borrar(casa); }
}

// ---------- reiniciar ----------
const igual = (a, b) => path.resolve(String(a || '').replace(/^~(?=[\\/]|$)/, os.homedir())).toLowerCase() === path.resolve(b).toLowerCase();
function powershell(orden) {
  return execFileSync(path.join(SISTEMA, 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', "$ProgressPreference='SilentlyContinue'; " + orden],
    { encoding: 'utf8', timeout: 60000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
}
const corre = (bin, args) => { try { return execFileSync(bin, args, { encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } };
// Quién ocupa el puerto.
function elDelPuerto() {
  if (WIN) {
    const t = powershell(`$c=Get-NetTCPConnection -LocalPort ${PUERTO} -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1; if ($c) { $p=Get-CimInstance Win32_Process -Filter ('ProcessId='+$c.OwningProcess); [string]$c.OwningProcess+'|'+$p.CommandLine }; exit 0`);   // sin el exit, un puerto libre cuenta como error
    const [pid, ...resto] = t.split('|'); return t ? { pid: Number(pid), orden: resto.join('|') } : null;
  }
  const pid = corre(existe('/usr/sbin/lsof') ? '/usr/sbin/lsof' : 'lsof', ['-nP', `-iTCP:${PUERTO}`, '-sTCP:LISTEN', '-t']).split('\n')[0];
  if (!pid) return null;
  const [, ppid, orden] = /^\s*(\d+)\s+(.*)$/.exec(corre('/bin/ps', ['-o', 'ppid=,command=', '-p', pid])) || [];
  return { pid: Number(pid), ppid: Number(ppid), orden: orden || '' };
}
// La de esta carpeta, si está abierta. Solo se cierra si es «node … servidor.mjs» y dice que sirve esta carpeta.
// Otra plataforma en el puerto no se toca (`ajena`); otra cosa que no sea una plataforma lo para todo.
async function mirarPuerto() {
  const p = elDelPuerto(); if (!p) return null;
  const e = await estado();
  if (/servidor\.mjs/.test(p.orden) && e?.puente && e.carpeta) return igual(e.carpeta, DIR) ? p : { ajena: true };
  throw new Para(`El puerto ${PUERTO} lo usa otra cosa (${p.orden.slice(0, 120) || 'proceso ' + p.pid}). No la cierro y no he cambiado nada.`);
}
async function cerrar(p) {
  try { process.kill(p.pid); } catch (e) { if (e.code !== 'ESRCH') throw new Error('no me dejan cerrar la plataforma que está abierta'); }
  for (let i = 0; i < 60; i++) { if (elDelPuerto()?.pid !== p.pid) return; await espera(250); }
  throw new Error('la plataforma de antes no se cierra');
}
function abrir() {
  fs.mkdirSync(CONFIG, { recursive: true });
  const registro = fs.openSync(path.join(CONFIG, 'registro.log'), 'a');
  spawn(process.execPath, [path.join(DIR, 'servidor.mjs')], { cwd: DIR, detached: true, stdio: ['ignore', registro, registro], windowsHide: true }).unref();
  fs.closeSync(registro);
}
// Si la arrancaba el sistema (en Mac, launchd la vuelve a abrir solo en menos de 20 s), se le espera; si no, se abre aquí.
async function volverAAbrir(antes) {
  if (!WIN && antes.ppid === 1) for (let i = 0; i < 50 && !elDelPuerto(); i++) await espera(500);
  if (!elDelPuerto()) abrir();
}
// Si el guion del rayo cambia, el que esté escuchando lleva el de antes: se cierra y el Capturador lo vuelve a armar. Si no cambia,
// se deja escuchando (cerrarlo dejaría el rayo sin llegar hasta que alguien escriba).
function cerrarRayo() {
  try {
    if (WIN) return powershell("Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -like '*rayo-capturador.mjs*escuchar*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }; exit 0");
    for (const p of corre('pgrep', ['-f', 'rayo-capturador\\.mjs"? escuchar']).split('\n').filter(Boolean)) if (corre('/bin/ps', ['-o', 'command=', '-p', p]).includes(path.join(DIR, 'rayo-capturador.mjs'))) process.kill(Number(p));
  } catch {}
}

// ---------- la web publicada en Vercel ----------
// Apagado salvo que se encienda («actualizaciones web on»): solo vale cuando la web ES esta carpeta publicada con la orden
// «vercel» (y protegida). En una web que es una copia sin datos.js, publicar la carpeta enseñaría los datos.
const publicaWeb = () => ajustes().actualizar_web === true && existe(path.join(DIR, '.vercel', 'project.json'));
function publicarWeb() {
  if (!publicaWeb()) return;
  const casa = os.homedir(), sitios = [path.dirname(process.execPath), ...String(process.env.PATH || '').split(path.delimiter), '/opt/homebrew/bin', '/usr/local/bin', path.join(casa, '.npm-global', 'bin'), path.join(casa, '.local', 'bin'), path.join(process.env.APPDATA || casa, 'npm')];
  const exe = process.env.PLATAFORMA_VERCEL || sitios.filter(Boolean).map(d => path.join(d, WIN ? 'vercel.cmd' : 'vercel')).find(existe);
  let error = exe ? null : 'no encuentro la orden «vercel» en este ordenador';
  if (exe) {
    const env = { ...process.env, PATH: [path.dirname(process.execPath), path.dirname(exe), process.env.PATH].join(path.delimiter) };
    const como = { cwd: DIR, env, timeout: 600000, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true };
    try { if (WIN) execSync(`"${exe}" deploy --prod --yes`, como); else execFileSync(exe, ['deploy', '--prod', '--yes'], como); }
    catch (e) { error = String(e.stderr || e.message).trim().split('\n').pop().slice(0, 200); }
  }
  apunta({ web: { ok: !error, error, cuando: new Date().toISOString() }, web_pendiente: !!error });
  di(error ? `✘ La web de Vercel no se ha podido volver a publicar: ${error}` : '✔ La web de Vercel, publicada con la versión nueva.');
}

// ---------- poner al día ----------
// Una sola a la vez. Un cerrojo de un proceso que ya no existe no cuenta.
function cerrojo() {
  fs.mkdirSync(CONFIG, { recursive: true });
  for (let i = 0; i < 2; i++) {
    try { fs.writeFileSync(CERROJO, String(process.pid), { flag: 'wx' }); return true; }
    catch (e) {
      if (e.code !== 'EEXIST') throw e;
      try { process.kill(Number(fs.readFileSync(CERROJO, 'utf8')), 0); if (Date.now() - fs.statSync(CERROJO).mtimeMs < 3600000) return false; } catch {}
      fs.rmSync(CERROJO, { force: true });
    }
  }
  return false;
}
// Devuelve los archivos a como estaban en la copia. actualizar.mjs se queda: sin él no habría forma de volver a intentarlo.
function volverArchivos({ copia, archivos, nuevos }) {
  for (const a of archivos) { const d = path.join(DIR, a); if (!nuevos.includes(a)) fs.copyFileSync(path.join(copia, a), d); else if (a !== 'actualizar.mjs') fs.rmSync(d, { force: true }); }
}
// Si se apagó el ordenador a mitad de un cambio, se deshace.
function recuperar() {
  const c = apuntado().cambiando; if (!c) return false;
  const hay = existe(c.copia); if (hay) { volverArchivos(c); di('El cambio anterior se quedó a medias: he vuelto a poner lo que tenías.'); }
  apunta({ cambiando: null }); return hay;
}
function guardarCopia() {
  const nombre = `${path.basename(DIR)}-${ESTA}`, sello = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14), copia = path.join(COPIAS, `${nombre}-${sello}-${process.pid}`);
  copiar(DIR, copia);
  for (const vieja of fs.readdirSync(COPIAS).filter(n => n.startsWith(nombre + '-')).sort().slice(0, -3)) borrar(path.join(COPIAS, vieja));
  return copia;
}
// Archivo a archivo y de golpe cada uno (copiar al lado y renombrar); servidor.mjs, el último.
function poner(origen, archivos) {
  for (const a of [...archivos].sort((x, y) => (x === 'servidor.mjs') - (y === 'servidor.mjs'))) {
    const d = path.join(DIR, a), t = d + '.nuevo';
    fs.mkdirSync(path.dirname(d), { recursive: true }); fs.copyFileSync(path.join(origen, a), t);
    // Si algo tiene abierto el de antes (antivirus, un editor, una plataforma vieja), Windows no deja cambiarlo por otro, pero sí escribir encima.
    try { renombrar(t, d); } catch (e) { if (!OCUPADO.includes(e.code)) throw e; fs.copyFileSync(t, d); fs.rmSync(t, { force: true }); }
  }
  if (!WIN) try { fs.chmodSync(path.join(DIR, 'Abrir plataforma.command'), 0o755); } catch {}
}

async function principal() {
  if (!existe(path.join(DIR, 'datos.js')) || !existe(path.join(DIR, 'servidor.mjs'))) throw new Para('Este archivo tiene que estar dentro de tu carpeta «Plataforma» (la que tiene datos.js y servidor.mjs). No he cambiado nada.');
  if (SOLA && apagada()) return;
  if (!cerrojo()) throw new Para('Ya se está actualizando. Prueba dentro de un rato.', 'ocupada');
  const bajada = fs.mkdtempSync(path.join(os.tmpdir(), 'plataforma-descarga-'));
  try {
    const recuperada = recuperar();
    let origen = process.env.PLATAFORMA_ORIGEN || await bajar(bajada);
    const archivos = revisar(origen);
    origen = conTuIcono(origen, archivos, bajada);
    const pausa = leeJson(path.join(origen, 'actualizaciones.json'));
    if (SOLA && pausa.pausa) throw new Para('6 Grados ha puesto las actualizaciones en pausa' + (pausa.motivo ? ': ' + pausa.motivo : '.'), 'pausa');
    const cambian = archivos.filter(f => { const mio = lee(path.join(DIR, f)); return f !== 'huellas.json' && (!mio || !sinCR(mio).equals(sinCR(fs.readFileSync(path.join(origen, f))))); });
    if (SOLA && !cambian.length) {
      if (recuperada) { const p = await mirarPuerto(); if (p) { await cerrar(p); await volverAAbrir(p); } }
      if (apuntado().web_pendiente) publicarWeb();
      return apunta({ resultado: 'al-dia', texto: null });
    }
    const propios = retocados(origen, archivos);
    if (propios.length) throw new Para(`Tu plataforma tiene cambios propios y no los piso: ${propios.join(', ')}. No he cambiado nada.`, 'propios');
    const version = huella(Buffer.from(archivos.map(f => f + huella(fs.readFileSync(path.join(origen, f)))).join()));
    const saltar = apuntado().saltar || [];
    if (SOLA && saltar.includes(version)) return apunta({ resultado: 'saltada', texto: 'La última versión no arrancó aquí: se espera a la siguiente.' });
    try { await ensayo(origen, archivos); }
    catch (e) { apunta({ saltar: [...saltar, version].slice(-20) }); throw new Para(`La versión nueva no arranca en este ordenador (${e.message}). No he cambiado nada.`); }
    // Si lo estás usando (has guardado algo hace menos de 2 minutos), se espera.
    if (SOLA) for (let i = 0; (await estado())?.inactiva < 120; i++) { if (i >= 10) return apunta({ resultado: 'ocupada', texto: 'La estabas usando: se pondrá en el siguiente intento.' }); await espera(60000); }
    const visto = SOLO_COPIAR ? null : await mirarPuerto(), antes = visto?.ajena ? null : visto;
    const sinReiniciar = SOLO_COPIAR || !!visto?.ajena;

    const copia = guardarCopia();
    di('Copia de cómo estaba: ' + copia);
    const datos = MIS_DATOS.map(d => lee(path.join(DIR, d)));
    const lista = [...cambian, 'huellas.json'], cambio = { copia, archivos: lista, nuevos: lista.filter(a => !existe(path.join(DIR, a))) };
    apunta({ cambiando: cambio });
    let solo = true;
    try {
      poner(origen, lista);
      MIS_DATOS.forEach((d, i) => { const y = lee(path.join(DIR, d)); if (datos[i] ? !y?.equals(datos[i]) : y) di(`Ojo: ${d} ha cambiado mientras copiaba (la plataforma estaba abierta). El de antes está en la copia.`); });
      const nueva = e => igual(e.carpeta, DIR) && e.pid !== antes?.pid && e.actualizacion;
      if (!sinReiniciar) {
        if (cambian.includes('rayo-capturador.mjs')) cerrarRayo();
        if (WIN && !SOLA) {   // a mano, en Windows, se deja además arrancando sola
          if (antes) await cerrar(antes);
          try { execFileSync(process.execPath, [path.join(DIR, 'servidor.mjs'), 'arranque'], { cwd: DIR, encoding: 'utf8', timeout: 180000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); }
          catch (e) { solo = false; di(String(e.stderr || e.message).trim().split('\n')[0].trim()); if (!await estado()) abrir(); }
        } else if (antes) { await cerrar(antes); await volverAAbrir(antes); }
        if ((antes || (WIN && !SOLA)) && !await sirve(PUERTO, nueva, 45000)) throw new Error('la versión nueva no contesta');
      }
      apunta({ cambiando: null });
      // La copia vieja del guion del rayo, si la hay, pasa a llamar al de esta carpeta.
      try { const r = execFileSync(process.execPath, [path.join(DIR, 'servidor.mjs'), 'relevar-rayo'], { cwd: DIR, encoding: 'utf8', timeout: 240000, windowsHide: true }).trim(); if (r) di(r); } catch {}
    } catch (e) {
      volverArchivos(cambio); apunta({ cambiando: null, saltar: [...OCUPADO, 'ENOSPC'].includes(e.code) ? saltar : [...saltar, version].slice(-20) });   // un archivo ocupado o el disco lleno no son culpa de la versión
      let como = '';
      if (antes) {
        const ahora = elDelPuerto(); if (ahora) await cerrar(ahora).catch(() => {});
        await volverAAbrir(antes); como = await sirve(PUERTO, x => igual(x.carpeta, DIR), 45000) ? ' y vuelve a estar en marcha' : ', pero no contesta: reinicia el ordenador';
      }
      throw new Para(`No ha salido (${e.message}). He vuelto a poner la versión que tenías${como}.`, 'vuelta');
    }
    apunta({ resultado: 'puesta', texto: null, puesta: { cuando: new Date().toISOString(), archivos: cambian, copia } });
    if (sinReiniciar) { di(visto?.ajena ? `✔ Archivos al día. No he reiniciado nada: en el puerto ${PUERTO} está la plataforma de otra carpeta. Tus datos, igual.` : '✔ Archivos al día (no he reiniciado nada). Tus datos, igual.'); return; }
    const desde = apagada() ? '' : ' Desde ahora se pone al día sola.';
    if (WIN && !SOLA) {
      di(solo ? `✔ Plataforma al día y en marcha en http://localhost:${PUERTO}. Arranca sola al entrar en Windows. Tus datos, igual.${desde}`
        : `✔ Plataforma al día y en marcha en http://localhost:${PUERTO}. Tus datos, igual. ✘ Pero Windows no me ha dejado ponerle el arranque: si antes ya arrancaba sola, seguirá igual; si no, hay que abrirla a mano.`);
      if (!solo) process.exitCode = 3;
    } else di(antes ? `✔ Plataforma al día y en marcha en http://localhost:${PUERTO}. Tus datos, igual.${desde}` : `✔ Plataforma al día. Tus datos, igual. Ábrela con «Abrir plataforma».${desde}`);
    if (cambian.length || apuntado().web_pendiente) publicarWeb();
  } finally { borrar(bajada); fs.rmSync(CERROJO, { force: true }); }
}

if (DIRECTO && !lleva('--comprobar')) principal().catch(e => {
  const texto = e instanceof Para ? e.message : 'Ha fallado antes de cambiar nada: ' + e.message;
  if (SOLA) { di('✘ ' + texto); if (e.que !== 'ocupada') try { apunta({ resultado: e.que || 'error', texto }); } catch {} }
  else console.error('  ✘ ' + texto);
  process.exitCode = e.que === 'propios' ? 2 : 1;
}).finally(() => { if (SOLA && !apagada()) try { apunta({ mirado: new Date().toISOString() }); } catch {} });
