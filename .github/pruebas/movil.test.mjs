// «Abrir en el móvil»: el pase de un solo uso de tu web propia. Con un Supabase de mentira en este ordenador.
import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ajustesMovil, entrar, qr } from '../../movil.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PASE = 'a'.repeat(56);

async function supabaseFalso() {
  const visto = [];
  const s = http.createServer((req, res) => {
    let c = ''; req.on('data', (x) => { c += x; }); req.on('end', () => {
      visto.push({ ruta: req.url, clave: req.headers.apikey, cuerpo: c && JSON.parse(c) });
      const da = (x, e = 200) => { res.writeHead(e, { 'content-type': 'application/json' }); res.end(JSON.stringify(x)); };
      if (req.url === '/auth/v1/admin/users') return da({ error_code: 'email_exists', msg: 'A user with this email address has already been registered' }, 422);
      if (req.url === '/auth/v1/admin/generate_link') return da({ hashed_token: PASE, email_otp: '123456' });
      da({}, 404);
    });
  });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  return { s, visto, url: 'http://127.0.0.1:' + s.address().port };
}
const puertoLibre = () => new Promise((ok) => { const s = http.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
const carpetaCon = (url, web = 'https://panel-ana.vercel.app') => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'movil-'));
  if (url) fs.writeFileSync(path.join(d, 'supabase.env'), `SUPABASE_URL=${url}\nSUPABASE_CLAVE=secreta-de-prueba\n`);
  if (web) fs.writeFileSync(path.join(d, 'movil.json'), JSON.stringify({ web, correo: 'Ana@Ejemplo.test' }));
  return d;
};

test('el pase sale de tu Supabase y la clave no sale del ordenador', async () => {
  const f = await supabaseFalso(), d = carpetaCon(f.url);
  const r = await entrar(d);
  assert.equal(r.enlace, 'https://panel-ana.vercel.app/#entra=' + PASE);
  assert.equal(r.codigo, '123456');
  assert.match(r.svg, /^<svg /);
  assert.ok(!JSON.stringify(r).includes('secreta-de-prueba'));
  assert.deepEqual(f.visto.map((v) => v.ruta), ['/auth/v1/admin/users', '/auth/v1/admin/generate_link']);
  assert.equal(f.visto[1].cuerpo.email, 'ana@ejemplo.test');
  f.s.close();
});

test('sin web, o con una que no es https, no hay botón ni pase', async () => {
  assert.equal(ajustesMovil(carpetaCon('http://127.0.0.1:1', '')), null);
  assert.equal(ajustesMovil(carpetaCon('http://127.0.0.1:1', 'http://panel-ana.vercel.app')), null);
  assert.equal(ajustesMovil(carpetaCon('', 'https://panel-ana.vercel.app')), null);
  await assert.rejects(entrar(carpetaCon('', '')), /Falta tu web/);
  assert.throws(() => qr('x'.repeat(135)), /demasiado larga/);
});

test('el servidor solo da el pase a su propia página, con un POST', async () => {
  const f = await supabaseFalso(), d = carpetaCon(f.url), casa = fs.mkdtempSync(path.join(os.tmpdir(), 'casa-')), puerto = await puertoLibre();
  const copia = fs.mkdtempSync(path.join(os.tmpdir(), 'plat-'));
  for (const x of fs.readdirSync(RAIZ)) if (/\.(mjs|html|js|json)$/.test(x)) fs.copyFileSync(path.join(RAIZ, x), path.join(copia, x));
  const p = spawn(process.execPath, ['servidor.mjs'], { cwd: copia, stdio: 'ignore', env: { ...process.env, HOME: casa, USERPROFILE: casa, PLATAFORMA_CONFIG: d, PLATAFORMA_PUERTO: String(puerto), PLATAFORMA_SIN_ACTUALIZAR: '1' } });
  const base = 'http://localhost:' + puerto;
  try {
    for (let i = 0; i < 100; i++) { try { await fetch(base + '/api/estado'); break; } catch { await new Promise((ok) => setTimeout(ok, 100)); } }
    assert.equal((await (await fetch(base + '/api/estado')).json()).remoto.movil, true);
    const pide = (cabeceras, method = 'POST') => fetch(base + '/api/movil/entrar', { method, headers: cabeceras, body: method === 'POST' ? '{}' : undefined });
    assert.equal((await pide({})).status, 403);
    assert.equal((await pide({ origin: 'https://otra.example' })).status, 403);
    assert.equal((await pide({}, 'GET')).status, 404);
    const r = await pide({ origin: base });
    assert.equal(r.status, 200);
    assert.ok((await r.json()).enlace.endsWith(PASE));
  } finally { p.kill(); f.s.close(); }
});
