// actualizar.mjs: con versiones antiguas de verdad (sacadas del historial). Lo que reinicia, solo en el Windows prestado de GitHub.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { version, ROTA_DE_VERDAD } from './version.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..'), PUERTO = 4796, WIN = process.platform === 'win32';
const git = (...a) => execFileSync('git', a, { cwd: RAIZ, maxBuffer: 1e8 });
const base = fs.mkdtempSync(path.join(os.homedir(), WIN ? 'María José ' : '.prueba-actualizar-'));
test.after(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 }));
const MIO = 'window.PLATAFORMA = {"marca":{"nombre":"Señora Peña"},"skills":[],"desbloqueado":{"skills":true}};\n';
function vieja(commit, nombre) {
  const d = path.join(base, nombre, 'Plataforma'); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'v.tar'), git('archive', commit)); execFileSync(WIN ? 'C:\\Windows\\System32\\tar.exe' : 'tar', ['-xf', 'v.tar'], { cwd: d }); fs.rmSync(path.join(d, 'v.tar'));
  fs.writeFileSync(path.join(d, 'datos.js'), MIO); fs.writeFileSync(path.join(d, 'cambios.json'), '[]'); fs.writeFileSync(path.join(d, 'lo-mio.txt'), 'mío');
  fs.mkdirSync(path.join(d, 'procesos'), { recursive: true }); fs.writeFileSync(path.join(d, 'procesos', 'mis-procesos.json'), '[]');
  fs.copyFileSync(path.join(RAIZ, 'actualizar.mjs'), path.join(d, 'actualizar.mjs')); return d;
}
const corre = (d, args = [], env = {}) => new Promise(ok => { const p = spawn(process.execPath, [path.join(d, 'actualizar.mjs'), ...args], { cwd: base, env: { ...process.env, PLATAFORMA_ORIGEN: RAIZ, PLATAFORMA_PUERTO: String(PUERTO), PLATAFORMA_CONFIG: path.join(base, 'config'), ...env } });
  let t = ''; p.stdout.on('data', x => t += x); p.stderr.on('data', x => t += x); p.on('close', c => ok([c, t])); });
const foto = d => Object.fromEntries(fs.readdirSync(d, { recursive: true }).filter(f => fs.statSync(path.join(d, f)).isFile()).sort().map(f => [f, fs.readFileSync(path.join(d, f)).toString('base64')]));
const alLado = d => fs.readdirSync(path.dirname(d)).filter(n => n !== 'Plataforma');
const copias = () => { try { return fs.readdirSync(path.join(base, 'config', 'copias')); } catch { return []; } };
const misDatos = d => { assert.equal(fs.readFileSync(path.join(d, 'datos.js'), 'utf8'), MIO); assert.ok(fs.existsSync(path.join(d, 'lo-mio.txt'))); assert.equal(fs.readFileSync(path.join(d, 'procesos', 'mis-procesos.json'), 'utf8'), '[]'); };
const nueva = d => assert.equal(fs.readFileSync(path.join(d, 'servidor.mjs'), 'utf8'), fs.readFileSync(path.join(RAIZ, 'servidor.mjs'), 'utf8'));

test('huellas.json está al día (si no: node .github/huellas.mjs)', () => {
  const antes = fs.readFileSync(path.join(RAIZ, 'huellas.json'), 'utf8').trim(), h = new Set(JSON.parse(antes));
  for (const l of git('ls-tree', '-r', 'HEAD').toString().trim().split('\n')) { const [m, f] = l.split('\t'); if (/^(procesos\/)?[^./][^/]*$/.test(f) && !/^(datos\.js|instalar\.sh|huellas\.json)$/.test(f)) assert.ok(h.has(m.split(' ')[2].slice(0, 12)), f); }
});
test('todas las versiones publicadas se ponen al día sin tocar los datos', async () => {
  const todas = git('log', '--first-parent', '--format=%h', 'HEAD', '--', 'servidor.mjs').toString().trim().split('\n'), paso = Math.ceil(todas.length / 8);
  await Promise.all(todas.filter((_, i) => i % paso === 0).map(async c => { const d = vieja(c, 'v-' + c), [cod, t] = await corre(d, ['--solo-copiar']); assert.equal(cod, 0, c + ' ' + t); misDatos(d); nueva(d); assert.deepEqual(alLado(d), [], 'al lado no queda nada'); }));
  assert.ok(copias().length, 'la copia de antes, en la carpeta de ajustes');
});
test('la segunda puesta al día también entra', async () => {
  const d = vieja('c8f368c', 'dos-veces'); assert.equal((await corre(d, ['--solo-copiar']))[0], 0); fs.writeFileSync(path.join(d, 'huellas.json'), '["de una versión anterior"]'); await new Promise(s => setTimeout(s, 1100));
  const [cod, t] = await corre(d, ['--solo-copiar']); assert.equal(cod, 0, t); misDatos(d); nueva(d);
});
test('un cambio a medias (se apagó el ordenador) se deshace antes de seguir', async () => {
  const d = vieja('c8f368c', 'apagon'), copia = path.join(base, 'copia-apagon'); fs.mkdirSync(copia, { recursive: true }); fs.copyFileSync(path.join(d, 'index.html'), path.join(copia, 'index.html'));
  fs.writeFileSync(path.join(d, 'index.html'), 'a medio escribir'); fs.writeFileSync(path.join(d, 'pieza-nueva.mjs'), 'a medias');
  fs.mkdirSync(path.join(base, 'config'), { recursive: true });
  const f = path.join(base, 'config', 'actualizacion.json'), t0 = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {};
  fs.writeFileSync(f, JSON.stringify({ ...t0, [d]: { cambiando: { copia, archivos: ['index.html', 'pieza-nueva.mjs'], nuevos: ['pieza-nueva.mjs'] } } }));
  const [cod, t] = await corre(d, ['--solo-copiar']); assert.equal(cod, 0, t); assert.match(t, /se quedó a medias/); misDatos(d); nueva(d);
  assert.equal(fs.readFileSync(path.join(d, 'index.html'), 'utf8').replace(/\r/g, ''), fs.readFileSync(path.join(RAIZ, 'index.html'), 'utf8').replace(/\r/g, ''));
  assert.ok(!fs.existsSync(path.join(d, 'pieza-nueva.mjs'))); assert.equal(JSON.parse(fs.readFileSync(f, 'utf8'))[d].cambiando, null);
});
test('tu icono sigue siendo tuyo, te sigues actualizando y el rayo de la carpeta de ajustes pasa al nuevo', async () => {
  const d = vieja('022d609', 'icono'), conf = path.join(base, 'config-icono'), env = { PLATAFORMA_CONFIG: conf };
  const MARCAS = /<!--6g-icono-->[\s\S]*?<!--\/6g-icono-->/, mio = '<!--6g-icono--><link rel="icon" href="data:image/svg+xml,<svg>mi cohete</svg>"><!--/6g-icono-->';
  const lee = f => fs.readFileSync(f, 'utf8').replace(/\r/g, ''), indice = () => lee(path.join(d, 'index.html')), sin = t => t.replace(MARCAS, '');
  fs.writeFileSync(path.join(d, 'index.html'), indice().replace(MARCAS, () => mio));
  const copia = path.join(conf, 'rayo-capturador.mjs'); fs.mkdirSync(conf, { recursive: true }); fs.writeFileSync(copia, '// El rayo de tu plataforma: lo que pulsas llega a tu chat Capturador\n');
  const [cod, t] = await corre(d, ['--solo-copiar'], env); assert.equal(cod, 0, t); misDatos(d); nueva(d);
  assert.ok(indice().includes(mio), 'el icono de la persona'); assert.equal(sin(indice()), sin(lee(path.join(RAIZ, 'index.html'))), 'lo demás, lo nuevo');
  assert.match(fs.readFileSync(copia, 'utf8'), /^\/\/ Relevo del rayo:/);
  const [c2, t2] = await corre(d, ['--sola', '--solo-copiar'], env); assert.equal(c2, 0, t2);
  assert.equal(JSON.parse(fs.readFileSync(path.join(conf, 'actualizacion.json'), 'utf8'))[d].resultado, 'al-dia', 'no se vuelve a poner cada vez por el icono');
  const v = version(base, 'icono-2', { 'index.html': x => x + '<!-- otra más -->\n' });
  const [c3, t3] = await corre(d, ['--solo-copiar'], { ...env, PLATAFORMA_ORIGEN: v }); assert.equal(c3, 0, t3); assert.ok(indice().includes(mio) && indice().includes('otra más'));
});
test('con algo que no es un icono entre las marcas, cuenta como retocada', async () => {
  const d = vieja('022d609', 'no-icono'), i = path.join(d, 'index.html');
  fs.writeFileSync(i, fs.readFileSync(i, 'utf8').replace('<!--/6g-icono-->', '<script>mio()</script><!--/6g-icono-->')); const antes = foto(d);
  const [cod, t] = await corre(d, ['--solo-copiar']); assert.equal(cod, 2, t); assert.deepEqual(foto(d), antes);
});
test('una retocada no se toca', async () => {
  const d = vieja('c8f368c', 'retocada'); fs.appendFileSync(path.join(d, 'index.html'), '<!-- mi pestaña -->'); const antes = foto(d);
  const [cod, t] = await corre(d, ['--solo-copiar']); assert.equal(cod, 2); assert.match(t, /cambios propios.*index\.html/); assert.deepEqual(foto(d), antes); assert.deepEqual(alLado(d), []);
});

const ps = o => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '[Console]::OutputEncoding=[Text.Encoding]::UTF8; ' + o], { encoding: 'utf8' }).trim();
const pid = () => ps(`(Get-NetTCPConnection -LocalPort ${PUERTO} -State Listen -ErrorAction SilentlyContinue).OwningProcess`);
const apagar = () => ps(`Get-NetTCPConnection -LocalPort ${PUERTO} -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }; exit 0`);
const enciende = async d => { spawn(process.execPath, ['servidor.mjs'], { cwd: d, detached: true, stdio: 'ignore', env: { ...process.env, PLATAFORMA_PUERTO: String(PUERTO), PLATAFORMA_CONFIG: path.join(base, 'config') } }).unref(); for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${PUERTO}/api/estado`); return pid(); } catch {} await new Promise(s => setTimeout(s, 500)); } throw new Error('no arranca'); };
test('en Windows, reinicia de verdad', { skip: !WIN || !process.env.CI }, async t => {
  t.afterEach(() => { apagar(); ps("Unregister-ScheduledTask 'Plataforma 6 Grados' -Confirm:$false -ErrorAction SilentlyContinue; exit 0"); });
  await t.test('limpia, con la descarga de verdad y la vieja abierta', async () => {
    const d = vieja('c8f368c', 'limpia'), p = await enciende(d), [cod, s] = await corre(d, [], { PLATAFORMA_ORIGEN: '', PLATAFORMA_RAMA: 'devel' });
    assert.equal(cod, 0, s); assert.match(s, /✔ Plataforma al día y en marcha/); misDatos(d); const q = pid(); assert.ok(q && q !== p, 'es otro proceso');
    assert.equal((await fetch(`http://127.0.0.1:${PUERTO}/`)).status, 200); assert.equal(ps("@(Get-ScheduledTask 'Plataforma 6 Grados').Count"), '1'); assert.deepEqual(alLado(d), []);
    const doble = spawn(process.execPath, ['servidor.mjs'], { cwd: d, env: { ...process.env, PLATAFORMA_PUERTO: String(PUERTO) } }); assert.equal(await new Promise(ok => doble.on('close', ok)), 0, 'un arranque casero además no estorba'); assert.equal(pid(), q);
    const bajada = { PLATAFORMA_ORIGEN: '', PLATAFORMA_RAMA: 'devel' };   // como la primera: con la copia local, si alguien sube a devel a mitad, ya no cuadran
    const [c2, s2] = await corre(d, [], bajada); assert.equal(c2, 0, 'se puede repetir: ' + s2);
    apagar(); assert.equal(pid(), ''); const [c3, s3] = await corre(d, [], bajada); assert.equal(c3, 0, 'también con la plataforma cerrada: ' + s3); assert.ok(pid());
  });
  await t.test('si la nueva no arranca ni de ensayo, no se toca nada', async () => {
    const d = vieja('c8f368c', 'ensayo'), antes = foto(d), p = await enciende(d), [cod, s] = await corre(d, [], { PLATAFORMA_ORIGEN: version(base, 'rota', { 'servidor.mjs': 'throw new Error("rota")' }) });
    assert.equal(cod, 1); assert.match(s, /no arranca en este ordenador/); assert.deepEqual(foto(d), antes); assert.equal(pid(), p, 'sigue la de antes, sin reiniciar'); apagar();
  });
  await t.test('si solo falla ya puesta, vuelve la de antes', async () => {
    const d = vieja('c8f368c', 'vuelve'), antes = foto(d); await enciende(d); const [cod, s] = await corre(d, [], { PLATAFORMA_ORIGEN: version(base, 'rota-de-verdad', { 'servidor.mjs': ROTA_DE_VERDAD }) });
    assert.equal(cod, 1); assert.match(s, /vuelto a poner.*vuelve a estar en marcha/); assert.deepEqual(foto(d), antes); assert.ok(pid()); apagar();
  });
  await t.test('otro programa en el puerto no se cierra', async () => {
    const d = vieja('c8f368c', 'ocupado'), antes = foto(d), otro = http.createServer((q, s) => s.end('{}')).listen(PUERTO, '127.0.0.1'); const [cod, s] = await corre(d);
    assert.equal(cod, 1); assert.match(s, /lo usa otra cosa/); assert.ok(otro.listening); assert.deepEqual(foto(d), antes); assert.deepEqual(alLado(d), []); otro.close();
  });
});
