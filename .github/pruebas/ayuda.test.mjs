// «Quién puede entrar»: dar y quitar el acceso (con un Supabase de mentira) y lo que la base deja hacer a quien ayuda.
// La parte de la base necesita un Postgres: PGLITE=<carpeta de @electric-sql/pglite> node --test … (sin él, se salta).
import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ajustesAyuda, estado, dar, quitar } from '../../ayuda.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SECRETA = 'secreta-de-prueba';
const puertoLibre = () => new Promise((ok) => { const s = http.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });

async function supabaseFalso({ tabla = true } = {}) {
  const g = { filas: [], usuarios: [], visto: [] };
  g.s = http.createServer((req, res) => {
    let c = ''; req.on('data', (x) => { c += x; }); req.on('end', () => {
      const u = new URL(req.url, 'http://x'), b = c ? JSON.parse(c) : null; g.visto.push(req.method + ' ' + u.pathname);
      const da = (x, e = 200) => { res.writeHead(e, { 'content-type': 'application/json' }); res.end(e === 204 ? '' : JSON.stringify(x)); };
      if (req.headers.apikey !== SECRETA) return da({}, 401);
      if (u.pathname === '/rest/v1/ayudantes') {
        if (!tabla) return da({ code: 'PGRST205' }, 404);
        if (req.method === 'GET') return da(g.filas);
        if (req.method === 'POST' && g.falla) { g.falla = false; return da({ message: 'rota' }, 500); }
        if (req.method === 'POST') { const antes = g.filas.find((f) => f.correo === b.correo); if (antes) Object.assign(antes, b); else g.filas.push({ solo_ayuda: false, quitado: null, ...b }); return da([b], 201); }
        if (req.method === 'PATCH') { for (const f of g.filas) if (f.correo === u.searchParams.get('correo').slice(3)) Object.assign(f, b); return da(null, 204); }
      }
      if (u.pathname === '/rest/v1/tareas') return da([]);
      if (u.pathname === '/auth/v1/admin/users' && req.method === 'POST') {
        if (g.usuarios.some((x) => x.email === b.email)) return da({ error_code: 'email_exists' }, 422);
        const n = { id: 'u' + (g.usuarios.length + 1), email: b.email }; g.usuarios.push(n); return da(n);
      }
      if (u.pathname.startsWith('/auth/v1/admin/users/') && req.method === 'DELETE') { g.usuarios = g.usuarios.filter((x) => x.id !== u.pathname.split('/').pop()); return da({}); }
      da({}, 404);
    });
  });
  await new Promise((ok) => g.s.listen(0, '127.0.0.1', ok)); g.url = 'http://127.0.0.1:' + g.s.address().port; return g;
}
function carpetaCon(url, mas = {}) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ayuda-'));
  fs.writeFileSync(path.join(d, 'supabase.env'), `SUPABASE_URL=${url}\nSUPABASE_CLAVE=${SECRETA}\n`);
  fs.writeFileSync(path.join(d, 'ayuda.json'), JSON.stringify({ nombre: 'Quien Ayuda', correo: 'Ayuda@Ejemplo.test', cliente: 'Ana', pagina: 'https://ayuda.ejemplo.test/', publica: 'sb_publishable_de_prueba', ...mas }));
  fs.writeFileSync(path.join(d, 'ajustes.json'), JSON.stringify({ tareas_en: 'supabase' }));
  return d;
}

test('sin tu sí no entra nadie; con él, sí; al quitarlo deja de verse y no se borra nada', async () => {
  const g = await supabaseFalso(), d = carpetaCon(g.url);
  assert.equal((await estado(d)).desde, null);
  await assert.rejects(dar(d, { tareasEn: 'supabase' }), /Falta tu sí/);
  await assert.rejects(dar(d, { entendido: true, tareasEn: 'ordenador' }), /solo en este ordenador/);
  assert.equal(g.filas.length + g.usuarios.length, 0);
  const r = await dar(d, { entendido: true, tareasEn: 'supabase' });
  assert.equal(r.correo, 'ayuda@ejemplo.test');
  assert.deepEqual(g.filas.map((f) => [f.correo, f.solo_ayuda, f.quitado]), [['ayuda@ejemplo.test', true, null]]);
  const enlace = JSON.parse(Buffer.from(r.enlace.split('#alta=')[1], 'base64url'));
  assert.deepEqual(enlace, { n: 'Ana', u: g.url, k: 'sb_publishable_de_prueba' });
  assert.ok(!JSON.stringify(r).includes(SECRETA), 'la clave secreta no sale');
  assert.equal((await quitar(d)).enlace, null);
  assert.ok(g.filas[0].quitado);
  assert.equal(g.usuarios.length, 1);
  await dar(d, { entendido: true, tareasEn: 'supabase' });   // otra vez: el usuario ya está y sigue cercado
  assert.deepEqual(g.filas.map((f) => [f.solo_ayuda, f.quitado]), [[true, null]]);
  g.s.close();
});

test('si no se guarda el acceso, se deshace el usuario recién creado y al reintentar queda cercado', async () => {
  const g = await supabaseFalso(), d = carpetaCon(g.url);
  g.falla = true;
  await assert.rejects(dar(d, { entendido: true, tareasEn: 'supabase' }), /al darle acceso/);
  assert.equal(g.usuarios.length, 0);
  await dar(d, { entendido: true, tareasEn: 'supabase' });
  assert.deepEqual(g.filas.map((f) => f.solo_ayuda), [true]);
  g.s.close();
});

test('un usuario que ya existía ni se cerca ni se borra', async () => {
  const g = await supabaseFalso(), d = carpetaCon(g.url);
  g.usuarios.push({ id: 'de-antes', email: 'ayuda@ejemplo.test' });
  await dar(d, { entendido: true, tareasEn: 'supabase' });
  assert.equal(g.filas[0].solo_ayuda, false);
  await quitar(d);
  assert.deepEqual(g.usuarios.map((x) => x.id), ['de-antes']);
  assert.ok(!g.visto.some((v) => v.startsWith('DELETE')), 'no se borra nada');
  g.s.close();
});

test('no deja mandar la clave secreta, ni darte acceso a ti, ni seguir sin la tabla', async () => {
  const g = await supabaseFalso({ tabla: false });
  assert.equal(ajustesAyuda(carpetaCon(g.url, { publica: 'sb_secret_x' })), null);
  assert.equal(ajustesAyuda(carpetaCon(g.url, { publica: 'eyJ.' + Buffer.from('{"role":"service_role"}').toString('base64url') + '.x' })), null);
  assert.equal(ajustesAyuda(carpetaCon(g.url, { pagina: 'http://ayuda.ejemplo.test' })), null);
  const d = carpetaCon(g.url);
  fs.writeFileSync(path.join(d, 'movil.json'), JSON.stringify({ correo: 'ayuda@ejemplo.test' }));
  await assert.rejects(dar(d, { entendido: true, tareasEn: 'supabase' }), /es el tuyo/);
  fs.rmSync(path.join(d, 'movil.json'));
  await assert.rejects(dar(d, { entendido: true, tareasEn: 'supabase' }), /ayuda\.sql/);
  assert.equal(g.usuarios.length, 0, 'sin tabla no se crea ningún usuario');
  g.s.close();
});

test('el servidor solo deja dar y quitar desde su propia página', async () => {
  const g = await supabaseFalso(), d = carpetaCon(g.url), casa = fs.mkdtempSync(path.join(os.tmpdir(), 'casa-')), puerto = await puertoLibre();
  const copia = fs.mkdtempSync(path.join(os.tmpdir(), 'plat-'));
  for (const x of fs.readdirSync(RAIZ)) if (/\.(mjs|html|js|json)$/.test(x)) fs.copyFileSync(path.join(RAIZ, x), path.join(copia, x));
  const datos = fs.readFileSync(path.join(copia, 'datos.js'), 'utf8');
  const ventana = {}; new Function('window', datos)(ventana); ventana.PLATAFORMA.pantallas = { ...ventana.PLATAFORMA.pantallas, tareas: true };
  fs.writeFileSync(path.join(copia, 'datos.js'), 'window.PLATAFORMA = ' + JSON.stringify(ventana.PLATAFORMA) + ';\n');
  const p = spawn(process.execPath, ['servidor.mjs'], { cwd: copia, stdio: 'ignore', env: { ...process.env, HOME: casa, USERPROFILE: casa, PLATAFORMA_CONFIG: d, PLATAFORMA_PUERTO: String(puerto), PLATAFORMA_SIN_ACTUALIZAR: '1' } });
  const base = 'http://localhost:' + puerto;
  try {
    for (let i = 0; i < 100; i++) { try { await fetch(base + '/api/estado'); break; } catch { await new Promise((ok) => setTimeout(ok, 100)); } }
    assert.equal((await (await fetch(base + '/api/estado')).json()).remoto.ayuda, true);
    const pide = (ruta, cabeceras) => fetch(base + ruta, { method: 'POST', headers: cabeceras, body: '{"entendido":true}' });
    for (const r of ['/api/ayuda/dar', '/api/ayuda/quitar']) { assert.equal((await pide(r, {})).status, 403); assert.equal((await pide(r, { origin: 'https://otra.example' })).status, 403); }
    assert.equal(g.filas.length, 0);
    const si = await pide('/api/ayuda/dar', { origin: base });
    assert.equal(si.status, 200, await si.clone().text());
    assert.equal(g.filas.length, 1);
    assert.equal((await pide('/api/ayuda/quitar', { origin: base })).status, 200);
    assert.ok(g.filas[0].quitado);
  } finally { p.kill(); g.s.close(); }
});

test('en la base, quien ayuda solo ve y apunta tareas, y al quitarlo se acaba', { skip: !process.env.PGLITE && 'sin PGLITE' }, async () => {
  const { PGlite } = await import(pathToFileURL(path.join(process.env.PGLITE, 'dist', 'index.js')));
  const db = new PGlite();
  const leeSql = (f) => fs.readFileSync(path.join(RAIZ, f), 'utf8');
  await db.exec(`create role anon; create role authenticated; grant usage on schema public to anon, authenticated;
    create schema auth; grant usage on schema auth to anon, authenticated;
    create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
    alter default privileges in schema public grant all on tables to anon, authenticated;`);
  await db.exec(leeSql('procesos/tareas.sql'));
  // como deja el prompt de la web: tablas solo del dueño, y una con una política demasiado generosa
  await db.exec(`create table public.panel (dato text); alter table public.panel enable row level security;
    create policy duenio on public.panel for all to authenticated using (auth.jwt() ->> 'email' = 'ana@ejemplo.test');
    create table public.ordenes (texto text); alter table public.ordenes enable row level security;
    create policy cualquiera on public.ordenes for all to authenticated using (true) with check (true);
    create policy duenio on public.tareas for all to authenticated using (auth.jwt() ->> 'email' = 'ana@ejemplo.test') with check (auth.jwt() ->> 'email' = 'ana@ejemplo.test');
    insert into public.panel values ('del panel'); insert into public.ordenes values ('una orden');
    insert into public.tareas (titulo, archivada) values ('una tarea', false), ('quitada', true);`);
  await db.exec(leeSql('procesos/ayuda.sql')); await db.exec(leeSql('procesos/ayuda.sql'));
  await db.exec("insert into public.ayudantes (correo, nombre, solo_ayuda) values ('ayuda@ejemplo.test', 'Quien Ayuda', true)");
  const como = async (correo, sql) => {
    await db.exec(`set role authenticated; set request.jwt.claims = '${JSON.stringify({ email: correo })}'`);
    try { return await db.query(sql); } finally { await db.exec('reset role; reset request.jwt.claims'); }
  };
  const titulos = async (correo) => (await como(correo, 'select titulo from public.tareas order by titulo')).rows.map((f) => f.titulo);
  const AY = 'Ayuda@ejemplo.test';
  assert.deepEqual(await titulos(AY), ['una tarea']);
  await como(AY, "insert into public.tareas (titulo, fecha) values ('apuntada por quien ayuda', '2026-12-28')");
  assert.deepEqual(await titulos(AY), ['apuntada por quien ayuda · de Quien Ayuda', 'una tarea']);
  await assert.rejects(como(AY, "insert into public.tareas (titulo) values (repeat('x', 401))"), /row-level security/);
  assert.equal((await como(AY, "update public.tareas set titulo = 'cambiada'")).affectedRows, 0);
  assert.equal((await como(AY, 'delete from public.tareas')).affectedRows, 0);
  await assert.rejects(como(AY, "insert into public.tareas (titulo, hecha) values ('x', true)"), /row-level security/);
  assert.equal((await como(AY, 'select * from public.panel')).rows.length, 0);
  assert.equal((await como(AY, 'select * from public.ordenes')).rows.length, 0, 'ni con una política generosa: ordenes es lo que ejecuta su Claude');
  await assert.rejects(como(AY, "insert into public.ordenes values ('haz esto')"), /row-level security/);
  await assert.rejects(como(AY, 'select * from public.ayudantes'), /permission denied/);
  await assert.rejects(como(AY, "insert into public.ayudantes (correo) values ('otro@ejemplo.test')"), /permission denied/);
  assert.deepEqual(await titulos('nadie@ejemplo.test'), []);
  await assert.rejects(como('nadie@ejemplo.test', "insert into public.tareas (titulo) values ('x')"), /row-level security/);
  assert.equal((await como('ana@ejemplo.test', 'select * from public.panel')).rows.length, 1, 'la dueña sigue igual');
  assert.equal((await titulos('ana@ejemplo.test')).length, 3);
  // quitar: la misma sesión, sin volver a entrar, deja de ver y de apuntar
  await db.exec('update public.ayudantes set quitado = now()');
  assert.deepEqual(await titulos(AY), []);
  await assert.rejects(como(AY, "insert into public.tareas (titulo) values ('x')"), /row-level security/);
  assert.equal((await como(AY, 'select * from public.ordenes')).rows.length, 0, 'ya quitado, el usuario creado para ayudar sigue fuera');
  assert.equal((await como(AY, "update public.tareas set titulo = 'x'")).affectedRows, 0);
  // quien ya tenía usuario conserva lo suyo y solo gana las tareas
  await db.exec("insert into public.ayudantes (correo, nombre) values ('equipo@ejemplo.test', 'Equipo')");
  assert.equal((await como('equipo@ejemplo.test', 'select * from public.ordenes')).rows.length, 1);
  assert.equal((await titulos('equipo@ejemplo.test')).length, 2);
  // si algo lo lee cualquiera, se para
  await db.exec('create table public.suelta (x int)');
  await assert.rejects(db.exec(leeSql('procesos/ayuda.sql')), /«suelta» no tiene RLS/);
  await db.exec('drop table public.suelta; create view public.hueco as select * from public.panel');
  await assert.rejects(db.exec(leeSql('procesos/ayuda.sql')), /«hueco» se salta/);
});
