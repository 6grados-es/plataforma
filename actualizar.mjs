// actualizar.mjs — pone al día una plataforma que ya tienes, sin tocar tus datos, y la deja arrancando sola (Windows).
//
//   curl.exe -fsSL -o "<tu carpeta Plataforma>\actualizar.mjs" https://raw.githubusercontent.com/6grados-es/plataforma/main/actualizar.mjs
//   node "<tu carpeta Plataforma>\actualizar.mjs"
//
// Qué hace, en este orden: baja la versión nueva, mira que la tuya no tenga cambios propios (si los tiene, para y no toca nada),
// guarda una copia entera al lado, cambia los archivos del programa, reinicia y comprueba que contesta. Si no contesta, vuelve a poner la tuya.
// Nunca toca datos.js, cambios.json ni procesos/mis-procesos.json, y no borra ningún archivo tuyo.
// En Mac se usa instalar.sh. Con --solo-copiar no reinicia nada (vale en cualquier sistema).
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spawn, execFileSync } from 'node:child_process';

const DIR = path.dirname(fileURLToPath(import.meta.url)), PADRE = path.dirname(DIR);
const PUERTO = Number(process.env.PLATAFORMA_PUERTO || 4700), WIN = process.platform === 'win32', SOLO_COPIAR = process.argv.includes('--solo-copiar');
const ZIP = `https://github.com/6grados-es/plataforma/archive/refs/heads/${process.env.PLATAFORMA_RAMA || 'main'}.zip`;
const SISTEMA = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
const di = t => console.log('  ' + t), espera = ms => new Promise(s => setTimeout(s, ms));
class Para extends Error {}
const existe = f => fs.existsSync(f), lee = f => (existe(f) ? fs.readFileSync(f) : null);
const MIS_DATOS = ['datos.js', 'cambios.json', path.join('procesos', 'mis-procesos.json')];
const NO_SE_COPIAN = new Set([...MIS_DATOS, 'instalar.sh']);

// Los archivos del programa: la lista sale de la descarga, así uno nuevo nunca se queda sin copiar.
function delPrograma(origen) {
  return ['', 'procesos'].flatMap(d => (existe(path.join(origen, d)) ? fs.readdirSync(path.join(origen, d)).map(n => path.join(d, n)) : []))
    .filter(f => !path.basename(f).startsWith('.') && !NO_SE_COPIAN.has(f) && fs.statSync(path.join(origen, f)).isFile());
}
// Un archivo que no coincide con ninguna versión publicada lo ha cambiado alguien en este ordenador (huellas.json: las de todas las versiones).
const huella = b => crypto.createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex').slice(0, 12);
function retocados(origen, archivos) {
  const publicadas = new Set(JSON.parse(fs.readFileSync(path.join(origen, 'huellas.json'), 'utf8')));
  return archivos.filter(f => {
    if (f === 'huellas.json') return false;   // la lista no puede llevar su propia huella
    const mio = lee(path.join(DIR, f)); if (!mio || mio.equals(fs.readFileSync(path.join(origen, f)))) return false;
    const sinCR = Buffer.from(mio.toString('latin1').replace(/\r\n/g, '\n'), 'latin1');
    return !publicadas.has(huella(mio)) && !publicadas.has(huella(sinCR));
  });
}
// A mano y no con fs.cpSync: en Windows, con Node 22 y tildes en la ruta, cpSync cierra el programa de golpe.
function copiar(de, a) {
  fs.mkdirSync(a, { recursive: true });
  for (const e of fs.readdirSync(de, { withFileTypes: true })) { const x = path.join(de, e.name), y = path.join(a, e.name); if (e.isDirectory()) copiar(x, y); else if (e.isFile()) fs.copyFileSync(x, y); }
}
async function bajar(destino) {
  fs.mkdirSync(destino);
  const r = await fetch(ZIP).catch(() => null);
  if (!r?.ok) throw new Para('No he podido bajar la versión nueva' + (r ? ` (GitHub contesta ${r.status})` : ': mira la conexión a internet') + '. No he cambiado nada.');
  fs.writeFileSync(path.join(destino, 'p.zip'), Buffer.from(await r.arrayBuffer()));
  execFileSync(WIN ? path.join(SISTEMA, 'tar.exe') : 'tar', ['-xf', 'p.zip'], { cwd: destino, windowsHide: true });   // rutas relativas: valen tildes y espacios
  return path.join(destino, fs.readdirSync(destino).find(n => existe(path.join(destino, n, 'index.html'))) || '');
}
async function estado() { try { return await (await fetch(`http://127.0.0.1:${PUERTO}/api/estado`, { signal: AbortSignal.timeout(5000) })).json(); } catch { return null; } }
const igual = (a, b) => path.resolve(String(a || '').replace(/^~(?=[\\/]|$)/, os.homedir())).toLowerCase() === path.resolve(b).toLowerCase();
function powershell(orden) {
  return execFileSync(path.join(SISTEMA, 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', "$ProgressPreference='SilentlyContinue'; " + orden],
    { encoding: 'utf8', timeout: 60000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
}
// Quién ocupa el puerto. Solo se cierra si es «node … servidor.mjs» y dice que sirve esta carpeta.
function elDelPuerto() {
  const t = powershell(`$c=Get-NetTCPConnection -LocalPort ${PUERTO} -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1; if ($c) { $p=Get-CimInstance Win32_Process -Filter ('ProcessId='+$c.OwningProcess); [string]$c.OwningProcess+'|'+$p.CommandLine }; exit 0`);   // sin el exit, un puerto libre cuenta como error
  const [pid, ...resto] = t.split('|'); return t ? { pid: Number(pid), orden: resto.join('|') } : null;
}
async function mirarPuerto() {
  const p = elDelPuerto(); if (!p) return null;
  const e = await estado();
  if (!/servidor\.mjs/.test(p.orden) || !igual(e?.carpeta, DIR)) throw new Para(`El puerto ${PUERTO} lo usa otra cosa (${p.orden.slice(0, 120) || 'proceso ' + p.pid}). No la cierro y no he cambiado nada.`);
  return p;
}
async function cerrar(p) {
  try { process.kill(p.pid); } catch (e) { if (e.code !== 'ESRCH') throw new Error('Windows no me deja cerrar la plataforma que está abierta'); }
  for (let i = 0; i < 40; i++) { if (elDelPuerto()?.pid !== p.pid) return; await espera(250); }
  throw new Error('la plataforma de antes no se cierra');
}
async function abierta(ms) { for (const fin = Date.now() + ms; ;) { if (igual((await estado())?.carpeta ?? '\0', DIR)) return true; if (Date.now() > fin) return false; await espera(500); } }
function abrir() { spawn(process.execPath, [path.join(DIR, 'servidor.mjs')], { cwd: DIR, detached: true, stdio: 'ignore', windowsHide: true }).unref(); }

async function principal() {
  if (!existe(path.join(DIR, 'datos.js')) || !existe(path.join(DIR, 'servidor.mjs'))) throw new Para('Este archivo tiene que estar dentro de tu carpeta «Plataforma» (la que tiene datos.js y servidor.mjs). No he cambiado nada.');
  if (!WIN && !SOLO_COPIAR) throw new Para('En Mac se pone al día con instalar.sh (la orden está en README.md). No he cambiado nada.');
  const f = new Date(), dos = n => String(n).padStart(2, '0'), sello = `${f.getFullYear()}-${dos(f.getMonth() + 1)}-${dos(f.getDate())}-${dos(f.getHours())}${dos(f.getMinutes())}${dos(f.getSeconds())}`;
  const bajada = path.join(PADRE, path.basename(DIR) + '-descarga-' + sello), copia = path.join(PADRE, path.basename(DIR) + '-copia-' + sello);
  try {
    const origen = process.env.PLATAFORMA_ORIGEN || await bajar(bajada);
    if (!existe(path.join(origen, 'servidor.mjs')) || !existe(path.join(origen, 'huellas.json'))) throw new Para('La descarga no está completa. No he cambiado nada.');
    const archivos = delPrograma(origen), propios = retocados(origen, archivos);
    if (propios.length) throw new Para(`Tu plataforma tiene cambios propios y no los piso: ${propios.join(', ')}. No he cambiado nada.`);
    const antes = SOLO_COPIAR ? null : await mirarPuerto();

    copiar(DIR, copia);
    di('Copia de cómo estaba: ' + copia);
    const datos = MIS_DATOS.map(d => lee(path.join(DIR, d))), nuevos = archivos.filter(a => !existe(path.join(DIR, a)));
    const volver = () => { for (const a of archivos) { const o = path.join(copia, a), d = path.join(DIR, a); if (nuevos.includes(a)) { if (a !== 'actualizar.mjs') fs.rmSync(d, { force: true }); } else fs.copyFileSync(o, d); } };
    try {
      fs.mkdirSync(path.join(DIR, 'procesos'), { recursive: true });
      for (const a of archivos) fs.copyFileSync(path.join(origen, a), path.join(DIR, a));
      MIS_DATOS.forEach((d, i) => { const y = lee(path.join(DIR, d)); if (datos[i] ? !y?.equals(datos[i]) : y) di(`Ojo: ${d} ha cambiado mientras copiaba (la plataforma estaba abierta). El de antes está en la copia.`); });
      // La copia vieja del guion del rayo, si la hay, pasa a llamar al de esta carpeta.
      try { const r = execFileSync(process.execPath, [path.join(DIR, 'servidor.mjs'), 'relevar-rayo'], { cwd: DIR, encoding: 'utf8', timeout: 240000, windowsHide: true }).trim(); if (r) di(r); } catch {}
      if (SOLO_COPIAR) return di('✔ Archivos al día (no he reiniciado nada). Tus datos, igual.');
      // El rayo que ya estuviera escuchando lleva el programa de antes: se cierra y el Capturador lo vuelve a armar.
      try { powershell("Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -like '*rayo-capturador.mjs*escuchar*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }; exit 0"); } catch {}
      if (antes) await cerrar(antes);
      let solo = true;
      try { execFileSync(process.execPath, [path.join(DIR, 'servidor.mjs'), 'arranque'], { cwd: DIR, encoding: 'utf8', timeout: 180000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); }
      catch (e) { solo = false; di(String(e.stderr || e.message).trim().split('\n')[0].trim()); if (!await abierta(0)) abrir(); }
      if (!await abierta(30000)) throw new Error('la versión nueva no contesta');
      di(solo ? `✔ Plataforma al día y en marcha en http://localhost:${PUERTO}. Arranca sola al entrar en Windows. Tus datos, igual.`
        : `✔ Plataforma al día y en marcha en http://localhost:${PUERTO}. Tus datos, igual. ✘ Pero Windows no me ha dejado ponerle el arranque: si antes ya arrancaba sola, seguirá igual; si no, hay que abrirla a mano.`);
      if (!solo) process.exitCode = 3;
    } catch (e) {
      volver();
      let como = '';
      if (antes) { if (!await abierta(0)) abrir(); como = await abierta(30000) ? ' y vuelve a estar en marcha' : ', pero no contesta: reinicia el ordenador'; }
      throw new Para(`No ha salido (${e.message}). He vuelto a poner la versión que tenías${como}.`);
    }
  } finally { fs.rmSync(bajada, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
}
principal().catch(e => { console.error('  ✘ ' + (e instanceof Para ? e.message : 'Ha fallado antes de cambiar nada: ' + e.message)); process.exitCode = e instanceof Para && /cambios propios/.test(e.message) ? 2 : 1; });
