// sola.test.mjs — una plataforma en marcha que se pone al día sola: de punta a punta, en Mac y en Windows, sin tocar la de verdad
// (carpeta, ajustes y puerto propios; nunca «servidor.mjs arranque»).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { version, ROTA_DE_VERDAD } from './version.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..'), WIN = process.platform === 'win32';
// Un puerto libre cada vez: con uno fijo, dos tandas a la vez (dos chats en el mismo ordenador) se cerraban la plataforma entre sí.
const PUERTO = await new Promise(ok => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const base = fs.mkdtempSync(path.join(os.homedir(), WIN ? 'Niño Peña ' : '.prueba-sola-'));
const conf = path.join(base, 'config'), dir = path.join(base, 'Plataforma');
const MIO = 'window.PLATAFORMA = {"marca":{"nombre":"Señora Peña"},"skills":[],"desbloqueado":{"skills":true}};\n';
const lee = f => fs.readFileSync(path.join(dir, f), 'utf8');
const env = mas => ({ ...process.env, PLATAFORMA_PUERTO: String(PUERTO), PLATAFORMA_CONFIG: conf, PLATAFORMA_ACTUALIZAR_EN: '2', PLATAFORMA_SIN_ACTUALIZAR: '', ...mas });
const estado = async () => { try { return await (await fetch(`http://127.0.0.1:${PUERTO}/api/estado`, { signal: AbortSignal.timeout(3000) })).json(); } catch { return null; } };
const hasta = async (vale, ms = 90000, que = '') => { for (const fin = Date.now() + ms; ;) { const e = await estado(); if (e && vale(e)) return e; if (Date.now() > fin) assert.fail('no llega: ' + que + ' · ' + JSON.stringify(e?.actualizacion) + '\n' + registro()); await new Promise(s => setTimeout(s, 500)); } };
const registro = () => { try { return fs.readFileSync(path.join(conf, 'actualizar.log'), 'utf8'); } catch { return ''; } };
function apagar() {
  if (WIN) return void execFileSync('powershell.exe', ['-NoProfile', '-Command', `Get-NetTCPConnection -LocalPort ${PUERTO} -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }; exit 0`]);
  try { for (const p of execFileSync(fs.existsSync('/usr/sbin/lsof') ? '/usr/sbin/lsof' : 'lsof', ['-nP', `-iTCP:${PUERTO}`, '-sTCP:LISTEN', '-t'], { encoding: 'utf8' }).trim().split('\n')) process.kill(Number(p)); } catch {}
}
async function enciende(origen, mas = {}) {
  apagar(); await new Promise(s => setTimeout(s, 800));
  spawn(process.execPath, ['servidor.mjs'], { cwd: dir, stdio: 'ignore', detached: true, env: env({ PLATAFORMA_ORIGEN: origen, ...mas }) }).unref();
  return hasta(e => e.puente, 20000, 'arrancar');
}
test.before(() => {
  version(base, 'x', {}); fs.renameSync(path.join(base, 'version-x'), dir);
  fs.writeFileSync(path.join(dir, 'datos.js'), MIO); fs.writeFileSync(path.join(dir, 'cambios.json'), '[]'); fs.writeFileSync(path.join(dir, 'lo-mio.txt'), 'mío');
  fs.mkdirSync(path.join(dir, 'procesos'), { recursive: true }); fs.writeFileSync(path.join(dir, 'procesos', 'mis-procesos.json'), '[]');
});
// Se cierra todo lo de la carpeta de prueba, no solo lo que escucha: un «--sola» suelto volvería a abrirla y estorbaría a la siguiente tanda.
test.after(async () => {
  if (fs.existsSync(dir)) execFileSync(process.execPath, ['servidor.mjs', 'actualizaciones', 'off'], { cwd: dir, env: env() });
  if (WIN) execFileSync('powershell.exe', ['-NoProfile', '-Command', `Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -like '*${path.basename(base)}*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }; exit 0`]);
  else try { execFileSync('pkill', ['-f', base]); } catch {}
  apagar(); await new Promise(s => setTimeout(s, 800)); fs.rmSync(base, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 }); });
const misDatos = () => { assert.equal(lee('datos.js'), MIO); assert.equal(lee('cambios.json'), '[]'); assert.equal(lee('lo-mio.txt'), 'mío'); assert.equal(lee(path.join('procesos', 'mis-procesos.json')), '[]'); };

test('se pone al día sola, con tus datos igual', async () => {
  const nueva = version(base, 'dos', { 'index.html': t => t + '<!-- versión dos -->\n' });
  const antes = await enciende(nueva);
  const e = await hasta(e => e.pid !== antes.pid && e.actualizacion.resultado === 'puesta' && e.actualizacion.mirado, 90000, 'la versión dos');
  assert.match(lee('index.html'), /versión dos/); misDatos(); assert.ok(e.actualizacion.puesta.copia.startsWith(path.join(conf, 'copias')));
  assert.equal(fs.readdirSync(base).filter(n => n.startsWith('Plataforma')).length, 1, 'nada suelto al lado');
  assert.ok(!fs.readdirSync(dir).some(n => n.endsWith('.nuevo')));
});
test('una versión que no arranca no llega a ponerse, y no se reintenta', async () => {
  const antes = lee('servidor.mjs'), e0 = await enciende(version(base, 'rota', { 'servidor.mjs': 'throw new Error("rota")\n' }));
  await hasta(e => e.actualizacion.texto?.includes('no arranca'), 90000, 'el aviso');
  assert.equal(lee('servidor.mjs'), antes); assert.equal((await estado()).pid, e0.pid, 'ni se reinicia'); misDatos();
  await enciende(path.join(base, 'version-rota')); await hasta(e => e.actualizacion.resultado === 'saltada', 90000, 'que la salte');
});
test('una que solo falla ya puesta vuelve a la anterior y sigue contestando', async () => {
  const antes = lee('servidor.mjs'), e0 = await enciende(version(base, 'tres', { 'servidor.mjs': ROTA_DE_VERDAD }));
  const e = await hasta(e => e.actualizacion?.resultado === 'vuelta' && e.pid !== e0.pid, 150000, 'volver');
  assert.equal(lee('servidor.mjs'), antes); assert.match(e.actualizacion.texto, /vuelve a estar en marcha/); misDatos();
});
test('con cambios propios no se toca, y apagada tampoco', async () => {
  fs.appendFileSync(path.join(dir, 'index.html'), '<!-- mi pestaña -->\n'); const mio = lee('index.html');
  await enciende(version(base, 'cuatro', { 'index.html': t => t + '<!-- versión cuatro -->\n' }));
  await hasta(e => e.actualizacion.resultado === 'propios', 90000, 'los cambios propios'); assert.equal(lee('index.html'), mio);
  execFileSync(process.execPath, ['servidor.mjs', 'actualizaciones', 'off'], { cwd: dir, env: env() });
  const e = await enciende(path.join(base, 'version-cuatro')); assert.equal(e.actualizacion.encendida, false); assert.equal(e.actualizacion.motivo, 'apagada');
});
test('una publicada a medias (archivo sin huella) o en pausa no se pone', async () => {
  execFileSync(process.execPath, ['servidor.mjs', 'actualizaciones', 'on'], { cwd: dir, env: env() });
  fs.copyFileSync(path.join(base, 'version-dos', 'index.html'), path.join(dir, 'index.html')); const mio = lee('index.html');
  await enciende(version(base, 'cinco', { 'index.html': t => t + '<!-- sin huella -->\n' }, { sinHuella: true }));
  await hasta(e => e.actualizacion.texto?.includes('huellas'), 90000, 'las huellas'); assert.equal(lee('index.html'), mio);
  await enciende(version(base, 'seis', { 'index.html': t => t + '<!-- seis -->\n', 'actualizaciones.json': '{"pausa": true}\n' }));
  await hasta(e => e.actualizacion.resultado === 'pausa', 90000, 'la pausa'); assert.equal(lee('index.html'), mio);
});
test('lo publicado con la plataforma ya en marcha también llega, sin reiniciar nada; el rayo sigue escuchando si no cambia', async (t) => {
  const escucha = spawn(process.execPath, [path.join(dir, 'rayo-capturador.mjs'), 'escuchar'], { cwd: dir, stdio: 'ignore', env: env() }), sigue = () => escucha.exitCode === null && escucha.signalCode === null;
  t.after(() => escucha.kill());
  const origen = version(base, 'nueve', { 'index.html': t => t + '<!-- nueve -->\n' });
  await enciende(origen, { PLATAFORMA_ACTUALIZAR_CADA: '5' });
  const e = await hasta(e => e.actualizacion.resultado === 'puesta' && lee('index.html').includes('<!-- nueve -->'), 90000, 'la primera mirada');
  const diez = version(base, 'diez', { 'index.html': t => t + '<!-- diez -->\n' });   // sin cpSync: en Windows, con tildes, cierra Node
  await fetch(`http://127.0.0.1:${PUERTO}/`);   // alguien pide la web y no la lee: no puede dejar el archivo cogido (en Windows impedía actualizar)
  for (const f of ['huellas.json', 'index.html']) fs.copyFileSync(path.join(diez, f), path.join(origen, f));
  // «puesta.cuando» solo cambia cuando la puesta al día ha quedado hecha: «resultado» puede ser aún el de la anterior.
  const e2 = await hasta(f => f.pid !== e.pid && f.actualizacion.puesta.cuando !== e.actualizacion.puesta.cuando, 120000, 'la tanda periódica'); assert.match(lee('index.html'), /<!-- diez -->/); misDatos();
  assert.ok(sigue(), 'el guion del rayo no ha cambiado: sigue escuchando');
  const once = version(base, 'once', { 'rayo-capturador.mjs': s => s + '// once\n' });
  for (const f of ['huellas.json', 'rayo-capturador.mjs']) fs.copyFileSync(path.join(once, f), path.join(origen, f));
  await hasta(f => f.pid !== e2.pid && f.actualizacion.puesta.cuando !== e2.actualizacion.puesta.cuando, 120000, 'el rayo nuevo'); assert.match(lee('rayo-capturador.mjs'), /\/\/ once/);
  for (let i = 0; i < 40 && sigue(); i++) await new Promise(s => setTimeout(s, 500));
  assert.ok(!sigue(), 'con el guion nuevo, la escucha de antes se cierra');
});
test('la web de Vercel solo se vuelve a publicar si se enciende', { skip: WIN }, async () => {
  fs.copyFileSync(path.join(base, 'version-dos', 'index.html'), path.join(dir, 'index.html'));
  const falso = path.join(base, 'vercel'), visto = path.join(base, 'publicado.txt');
  fs.writeFileSync(falso, `#!/bin/sh\necho "$PWD $*" >> "${visto}"\n`, { mode: 0o755 });
  fs.mkdirSync(path.join(dir, '.vercel')); fs.writeFileSync(path.join(dir, '.vercel', 'project.json'), '{}');
  const pon = async (nombre) => { await enciende(version(base, nombre, { 'index.html': t => t + `<!-- ${nombre} -->\n` })); await hasta(e => e.actualizacion.resultado === 'puesta' && lee('index.html').includes(nombre), 90000, nombre); await new Promise(s => setTimeout(s, 3000)); };
  process.env.PLATAFORMA_VERCEL = falso;
  await pon('siete'); assert.ok(!fs.existsSync(visto), 'apagado: no publica');
  execFileSync(process.execPath, ['servidor.mjs', 'actualizaciones', 'web', 'on'], { cwd: dir, env: env() });
  await pon('ocho'); assert.match(fs.readFileSync(visto, 'utf8'), /Plataforma deploy --prod --yes/);
});
test('mirar la web no cuenta como usarla: solo lo que guardas aplaza la actualización', async () => {
  await enciende(path.join(base, 'version-dos'));
  const a = await estado(); assert.ok(a.inactiva > 1000, 'recién arrancada, nadie la usa');
  await fetch(`http://127.0.0.1:${PUERTO}/api/cambio`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cambio: { que: 'prueba' } }) });
  assert.ok((await estado()).inactiva < 5);
});
