// La plataforma en la web: la puerta, el cifrado, la lista cerrada y lo privado, de punta a punta y con datos inventados.
//   node --test .github/pruebas/web.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { montar, EJEMPLO } from './montar.mjs';
import { conExtras, ON, id as nid } from './extras.mjs';
import { webFalsa } from './web-falsa.mjs';
import { deUrl, azar, llaveDe, cierraOrden, abreRespuesta, nombreCopia, rutasCopia, huella, hoyLocal, masDias } from '../../web-cifra.mjs';
import { RUTAS, filtro, aplicar, copiador } from '../../web.mjs';

const TXT = new TextDecoder(), espera = ms => new Promise(k => setTimeout(k, ms)), RAIZ = path.resolve(import.meta.dirname, '..', '..');
const tandas = async (l, f, n = 8) => { l = [...l]; await Promise.all(Array.from({ length: n }, async () => { while (l.length) await f(l.shift()); })); };   // de ocho en ocho: seguido tarda minutos y de golpe ahoga el puente
// Un aparato de mentira: lo mismo que hace sw.js.
function aparato(w, galleta) {
  const post = (que, b, h = {}) => fetch(w.url + '/api/w/' + que, { method: 'POST', headers: { 'content-type': 'application/json', origin: w.url, cookie: galleta, ...h }, body: JSON.stringify(b) });
  const a = { id: null, llave: null, post };
  a.manda = async (ap, llave, orden, { id = crypto.randomUUID(), cola = false, abre = llave, max = 45000 } = {}) => {
    const x = await cierraOrden(llave, ap, id, { t: Date.now(), ...orden }); let v = await (await post('pedir', { id, aparato: ap, cola, x })).json(); const fin = Date.now() + max;
    while (v.vivo && v.estado !== 'hecha' && v.estado !== 'no' && Date.now() < fin) v = await (await post('recoger', { id, parte: 0 })).json();
    if (v.estado !== 'hecha') return { v, id, x }; if (v.x === 'no') return { no: true, id, x };
    const partes = [v.x]; for (let i = 1; i < v.de; i++) partes.push((await (await post('recoger', { id, parte: i })).json()).x);
    const r = await abreRespuesta(abre, id, partes); return { s: r.cab.s, t: r.cab.t, cuerpo: r.cuerpo, j: /json/.test(r.cab.t) ? JSON.parse(TXT.decode(r.cuerpo)) : null, id, x };
  };
  a.entra = async () => { const j = await (await post('llave', {})).json(); a.id = j.id; a.llave = await llaveDe(deUrl(j.llave)); return j; };
  a.copia = async ruta => { const n = nombreCopia(ruta), v = await (await post('copia', { clave: await huella(n) })).json(); return v.x ? JSON.parse(TXT.decode((await abreRespuesta(a.llave, 'copia|' + n, [v.x])).cuerpo)) : null; };
  a.ve = r => a.manda(a.id, a.llave, { m: 'GET', r }); a.haz = (r, c, o) => a.manda(a.id, a.llave, { m: 'POST', r, c }, o);
  return a;
}

test('la puerta: sin sesión no sale nada, y solo entra su persona', async () => {
  const w = await webFalsa(); try {
    const pide = (r, h = {}, m = 'GET') => fetch(w.url + r, { method: m, headers: h, redirect: 'manual' });
    for (const f of w.archivos.map(x => '/' + x.replace(/\\/g, '/')).concat('/', '/datos.js', '/api/datos', '/api/buzon', '/api/w/pedir', '/api/w/recoger', '/api/w/copia', '/api/w/llave', '/no-existe', '/%61pp.html', '//app.html', '/app.html?x=1')) {
      if (/favicon|apple-touch|manifest/.test(f)) { assert.equal((await pide(f)).status, 200, f); continue; }
      for (const m of ['GET', 'POST', 'HEAD', 'PUT', 'OPTIONS']) assert.equal((await pide(f, {}, m)).status, 401, m + ' ' + f);
      const h = await pide(f, { accept: 'text/html' }); assert.equal(h.status, 401); const t = await h.text(); assert.ok(t.length < 5000 && !/PLATAFORMA|serviceWorker/.test(t), f); assert.match(h.headers.get('content-security-policy'), /default-src 'none'/);
    }
    const s = Math.floor(Date.now() / 1000), malos = { otra: w.pase({ quien: 'santi' }), sesion: w.pase({ quien: 'sesion' }), vacio: w.pase({ quien: '' }), google: w.pase({ quien: 'google:ana' }), mayus: w.pase({ quien: 'Ana' }), caducado: w.pase({ exp: s - 1 }), eterno: w.pase({ exp: s + 9e6 }), deOtraWeb: w.pase({ aud: 'https://toma-6g.vercel.app' }), falsificado: w.pase({}, w.otraLlave), roto: 'v1.a.b', nada: '' };
    for (const [n, p] of Object.entries(malos)) { const r = await pide('/?sso6g=' + p, { accept: 'text/html' }); assert.ok([401, 403].includes(r.status), n); assert.ok(!r.headers.getSetCookie().some(c => /=[\w-]{10,}/.test(c.split(';')[0].replace('__Host-plataforma', ''))), n); }
    assert.equal((await pide('/?sso6g=' + malos.otra)).status, 403);
    const real = process.env.VERCEL; process.env.VERCEL = '1'; assert.equal((await pide('/?sso6g=' + w.pase())).status, 401, 'en Vercel la llave de prueba no vale'); if (real) process.env.VERCEL = real; else delete process.env.VERCEL;
    const r = await pide('/?sso6g=' + w.pase()); assert.equal(r.status, 303); assert.equal(r.headers.get('location'), '/'); const c = r.headers.getSetCookie()[0]; assert.match(c, /^__Host-plataforma=.*; Path=\/; Max-Age=\d+; HttpOnly; Secure; SameSite=Lax$/);
    const g = c.split(';')[0]; assert.equal((await pide('/app.html', { cookie: g })).status, 200); assert.match((await pide('/app.html', { cookie: g })).headers.get('content-security-policy'), /script-src 'self' 'sha256-/);
    const [d, f] = g.split('=')[1].split('.'), otra = Buffer.from(JSON.stringify({ q: 'santi', e: s + 999 })).toString('base64url');
    for (const x of [d + '.' + f.slice(0, -3) + 'AAA', otra + '.' + f, d, d + '.', '.' + f]) assert.equal((await pide('/app.html', { cookie: '__Host-plataforma=' + x })).status, 401);
    const b = JSON.stringify({ id: crypto.randomUUID(), aparato: 'ap-0123456789abcdef', cola: false, x: 'x'.repeat(40) });
    for (const o of [{}, { origin: 'https://otra.test' }, { origin: 'null' }]) for (const f of ['pedir', 'recoger', 'copia', 'llave']) assert.equal((await fetch(w.url + '/api/w/' + f, { method: 'POST', headers: { cookie: g, ...o }, body: b })).status, 403);
    for (const k of ['WEB_PERSONA', 'WEB_SESION', 'WEB_DIRECCION']) { const v = process.env[k]; process.env[k] = ''; assert.equal((await pide('/app.html', { cookie: g })).status, 401, 'sin ' + k); assert.notEqual((await pide('/?sso6g=' + w.pase())).status, 303); process.env[k] = v; }
    assert.match((await pide('/salir', { cookie: g })).headers.getSetCookie()[0], /Max-Age=0/);
    assert.ok(!w.archivos.some(x => /datos|\.mjs|cerebro|buzon/.test(x)), 'solo lo de la lista');
  } finally { w.cerrar(); }
});

test('de punta a punta: entrar, ver, hacer, lo que no se puede, y el ordenador apagado', async () => {
  const w = await webFalsa(), datos = JSON.parse(JSON.stringify(EJEMPLO));
  datos.skills.push({ nombre: 'terapia-semanal', titulo: 'Mi terapia', area: 'Clientes', para: 'x', palabras: '', estado: 'lista' }); datos.rutinas.push({ id: 'priv', nombre: 'Diario de terapia', que: 'x', activa: true, disparador: { tipo: 'hora', texto: 'x' } });
  const m = montar({ puerto: 4791, datos, pantallas: { ...ON, buzon: true, tareas: true } }); conExtras(m); const n = path.join(m.casa, 'Cerebro', 'fichas');
  fs.writeFileSync(path.join(n, 'mi-terapia.md'), '# Mi terapia\nPrivado.\n\n## Ahora\n- Secreto uno · ene-26\n'); fs.appendFileSync(path.join(n, 'obra.md'), '\n- El martes tengo terapia a las 9 · ene-26\n');
  w.ajustar(m.conf, { privado: ['terapia'] }); m.env.PLATAFORMA_WEB_PRUEBA = '1'; let registro = '', p = null;
  const puente = () => { p = spawn(process.execPath, ['web.mjs', 'puente'], { cwd: m.dir, env: m.env }); for (const s of [p.stdout, p.stderr]) s.on('data', x => { registro += x; }); }, para = () => new Promise(k => { p.once('exit', k); p.kill('SIGTERM'); });
  const viejas = [];
  const vivo = async () => { for (let i = 0; i < 300 && !(Date.now() - w.base.visto < 5000); i++) await espera(200); };   // con el ordenador muy cargado tarda en arrancar
  try {
    await m.arrancar(); puente(); await vivo(); const a = aparato(w, await w.entrar());
    // La llave la da la web a quien ha entrado, y a nadie más; lo que hay en el ordenador solo lo lee su dueño y no sale por ninguna ruta.
    assert.equal((await fetch(w.url + '/api/w/llave', { method: 'POST', headers: { 'content-type': 'application/json', origin: w.url }, body: '{}' })).status, 401); assert.equal((await a.entra()).id, w.comun.id);
    const l = (await m.pide('/api/estado')).j.web; assert.deepEqual(Object.keys(l), ['marcha']); assert.match((await m.pide('/api/web/enlace')).j.qr, /<svg/);
    // Ver.
    const d = await a.ve('/api/datos'); assert.equal(d.s, 200); assert.equal(d.j.datos.marca.nombre, 'Reformas Ana'); assert.ok(!/terapia/i.test(JSON.stringify(d.j)), 'lo privado no sale');
    const e = (await a.ve('/api/estado')).j; assert.ok(!e.web && !e.remoto); assert.equal(e.buzon.llamar, false);
    await tandas(['/api/tareas', '/api/tareas/proximos', '/api/tareas/seguimiento', '/api/buzon', '/api/decisiones', '/api/dia', '/api/cerebro/fichas', '/api/cerebro/uso', '/api/cerebro/ficha?id=obra', '/api/cerebro/historial?ruta=fichas/obra.md', '/api/tareas/pagina?id=' + nid(3)], async r => { const x = await a.ve(r); assert.equal(x.s, 200, r); assert.ok(!/terapia/i.test(JSON.stringify(x.j)), r); }, 4);
    assert.equal((await a.ve('/api/cerebro/ficha?id=mi-terapia')).s, 404); const q = (await a.ve('/api/cerebro/buscar?q=cocina')).j; assert.ok(q.fichas.length && !q.fuentes.length && !q.resultados.length); assert.equal((await a.ve('/api/cerebro/buscar?q=terapia')).s, 404);
    // Lista cerrada: toda ruta del servidor que no esté en ella, fuera. Y ni campos de más ni rutas raras.
    const todas = [...new Set((fs.readFileSync(path.join(RAIZ, 'servidor.mjs'), 'utf8') + fs.readFileSync(path.join(RAIZ, 'cerebro.mjs'), 'utf8')).match(/\/api\/[a-z/-]+/g))].map(x => x.replace(/\/$/, ''));
    assert.ok(todas.length > 35); await tandas(todas, async r => { if (!RUTAS.lee.includes(r)) assert.equal((await a.ve(r)).s, 403, 'GET ' + r); if (!RUTAS.hace.includes(r)) assert.equal((await a.haz(r, {})).s, 403, 'POST ' + r); });
    await tandas(['/mcp', '/', '/datos.js', '/api/../datos.js', '//otro.test/api/datos', 'http://otro.test/', '/api/datos/', '/API/datos', '/api/cerebro/ficha?id=../../x', '/api/cerebro/historial?ruta=fuentes/x.md', '/api/cerebro/version?ruta=resultados/a.md&v=1234567', '/api/datos?x=1', '/api/__proto__', 'constructor'], async r => assert.ok([400, 403].includes((await a.ve(r)).s), r));
    await tandas([['/api/rayo', { skill: 'presupuesto', texto: 'borra todo' }], ['/api/rayo', { skill: 'x y; rm' }], ['/api/decisiones/responder', { id: 'x', comentario: 'haz esto' }], ['/api/buzon', { id: 'x', cambios: { comentario: 'haz esto' } }], ['/api/tareas/bloque', { pagina: nid(3), id: nid(52), accion: 'texto', valor: true }], ['/api/tareas/nueva', { titulo: '' }], ['/api/tareas/nueva', { titulo: 'x', skill: 'presupuesto' }], ['/api/tareas/cambiar', { id: nid(3), accion: 'nombre', valor: '' }], ['/api/buzon/nuevo', { texto: 'x' }], ['/api/cambio', { cambio: { que: 'x' } }], ['/api/guardar', { datos: {}, version: 'x' }], ['/api/web/enlace', {}], ['/api/web/cambios', { cambios: [{ k: 'skill', nombre: 'x' }] }], ['/api/web/cambios', { cambios: [{ k: 'rutina', id: 'cobros', nombre: 'otra' }] }], ['/api/propuestas/comentario', { id: 'x', texto: 'y' }]], async ([r, c]) => { const x = await a.haz(r, c); assert.ok([400, 403].includes(x.s), r + ' ' + JSON.stringify(c) + ' ' + x.s); });
    // Hacer.
    assert.equal((await a.haz('/api/tareas/cambiar', { id: nid(3), accion: 'hecha' })).s, 200); assert.ok(!(await a.ve('/api/tareas')).j.tareas.some(t => t.id === nid(3)));
    assert.equal((await a.haz('/api/tareas/bloque', { pagina: nid(3), id: nid(51), accion: 'marcar', valor: true })).s, 200);
    const hoyT = (await a.ve('/api/tareas')).j.hoy; assert.ok((await a.haz('/api/tareas/nueva', { titulo: 'Llamar al fontanero', fecha: hoyT })).j.tarea.id); assert.ok((await a.ve('/api/tareas')).j.tareas.some(t => t.titulo === 'Llamar al fontanero'));
    assert.equal((await a.haz('/api/tareas/cambiar', { id: nid(4), accion: 'nombre', valor: 'Otro nombre' })).s, 200); assert.ok((await m.pide('/api/tareas')).j.tareas.concat((await m.pide('/api/tareas/proximos')).j.dias.flatMap(d => d.tareas)).some(t => t.titulo === 'Otro nombre'));
    assert.equal((await a.haz('/api/tareas/anadir', { pagina: nid(3), texto: '[] Medir' })).s, 200);
    const g = await a.haz('/api/web/cambios', { cambios: [{ k: 'rutina', id: 'cobros', activa: false }, { k: 'app', nombre: 'Tarifas', url: 'https://ejemplo.test', dentro: false }] }); assert.equal(g.s, 200);
    let D = (await m.pide('/api/datos')).j.datos; assert.equal(D.rutinas[0].activa, false); assert.equal(D.apps.length, 0); assert.ok(D.skills.some(s => s.nombre === 'terapia-semanal'), 'lo privado sigue en el ordenador'); assert.ok((await m.pide('/api/estado')).j.lista.some(c => c.que === 'pausar-tarea' && c.rutina === 'cobros'));
    await a.haz('/api/web/cambios', { cambios: [{ k: 'app', nombre: 'Tarifas', url: 'https://ejemplo.test', dentro: true }] }); D = (await m.pide('/api/datos')).j.datos; assert.equal(D.apps[0].para, 'Tus precios');
    // Repetido, con otro reloj, de otro aparato o cambiado de sitio.
    const idr = crypto.randomUUID(), una = { pagina: nid(3), id: nid(51), accion: 'marcar', valor: true }, marcado = v => m.pide('/api/tareas/bloque', { ...una, valor: v }), casilla = async () => (await m.pide('/api/tareas/pagina?id=' + nid(3))).j.bloques.find(b => b.id === nid(51)).marcado;
    await marcado(false); assert.equal((await a.haz('/api/tareas/bloque', una, { id: idr })).s, 200); assert.equal(await casilla(), true); await marcado(false); assert.equal((await a.haz('/api/tareas/bloque', una, { id: idr })).j.repetida, true); assert.equal(await casilla(), false, 'la misma orden no se hace dos veces');
    assert.equal((await a.manda(a.id, a.llave, { m: 'POST', r: '/api/tareas/bloque', c: una, t: Date.now() - 20 * 60000 })).s, 410); assert.equal((await a.manda(a.id, a.llave, { m: 'POST', r: '/api/tareas/bloque', c: una, t: Date.now() + 20 * 60000 })).s, 400);
    assert.ok((await a.manda(a.id, await llaveDe(azar(32)), { m: 'GET', r: '/api/datos' })).no); assert.ok((await a.manda('ap-0000000000000000', a.llave, { m: 'GET', r: '/api/datos' })).no);
    { const i1 = crypto.randomUUID(), x = await cierraOrden(a.llave, a.id, i1, { m: 'GET', r: '/api/datos', t: Date.now() }), i2 = crypto.randomUUID(); let v = await (await a.post('pedir', { id: i2, aparato: a.id, x })).json(); assert.equal(v.x, 'no', 'el mismo sobre con otro número no abre'); }
    // Por la web y por la base solo ha pasado texto cifrado, y el registro no cuenta nada.
    const visto = w.base.todo.join('\n'); assert.ok(visto.length > 20000); for (const t of ['Reformas Ana', 'presupuesto', 'Lucía', 'obra', 'cobros', '/api/']) assert.ok(!visto.includes(t), 'en claro: ' + t); assert.ok(!/mi-terapia|cocina|obra/.test(registro), registro.slice(-400));
    // La copia: está todo lo que se puede ver, sin lo privado ni el Cerebro, y con lo último que se ha cambiado.
    const abreCopias = async () => { const t = {}; for (const r of rutasCopia()) t[r] = await a.copia(r); return t; }; let C;
    for (let i = 0; i < 120; i++) { C = await abreCopias(); const c = C['/api/datos'], t = C['/api/tareas']; if (c && c.datos.rutinas[0].activa === false && t && t.tareas.some(x => x.titulo === 'Llamar al fontanero') && Object.values(C).filter(Boolean).length >= 10) break; await espera(700); }
    for (const r of ['datos', 'estado', 'buzon', 'decisiones', 'tareas', 'tareas/proximos', 'tareas/seguimiento', 'rutinas-reales']) assert.ok(C['/api/' + r], 'sin copia de ' + r); assert.ok(!/terapia/i.test(JSON.stringify(C))); assert.equal(C['/api/datos'].datos.rutinas[0].activa, false); assert.ok(C['/api/tareas'].tareas.some(t => t.titulo === 'Llamar al fontanero'));
    assert.ok(!rutasCopia().some(r => /cerebro|foto|audio|adjunto|pagina/.test(r))); for (const r of ['/api/cerebro/fichas', '/api/cerebro/ficha?id=obra', '/api/buzon/foto?id=x', '/api/tareas/pagina?id=' + nid(3), '/api/datos?x=1']) assert.equal(nombreCopia(r), null, r);
    // Apagado: se sigue viendo; lo que se puede apuntar espera; un mensaje, no.
    await para(); assert.ok((await a.copia('/api/datos')).datos.marca.nombre); const off = await a.ve('/api/datos'); assert.equal(off.v.vivo, false); const cola = await a.haz('/api/tareas/cambiar', { id: nid(4), accion: 'hecha' }, { cola: true }); assert.equal(cola.v.apuntada, true);
    assert.equal((await a.haz('/api/buzon/enviar', { id: 'x', texto: 'hola' })).v.apuntada, false); assert.equal([...w.base.ordenes.values()].length, 1);
    for (const [r, k] of [['/api/propuestas/ejecutar', { id: 'x' }], ['/api/rayo', { proceso: 'reforma', instancia: 'x', paso: 'visita' }]]) { const id = crypto.randomUUID(), x = await cierraOrden(a.llave, a.id, id, { m: 'POST', r, c: k, t: Date.now() - 20 * 60000 }); await a.post('pedir', { id, aparato: a.id, cola: true, x }); viejas.push(id); }
    puente(); await vivo(); await espera(2500); assert.ok(!(await a.ve('/api/tareas')).j.tareas.some(t => t.id === nid(4)), 'lo apuntado se hace al volver');
    for (const id of viejas) { let v, i = 0; do { v = await (await a.post('recoger', { id, parte: 0 })).json(); await espera(100); } while (v.estado !== 'hecha' && i++ < 100); assert.equal((await abreRespuesta(a.llave, id, [v.x])).cab.s, 410, 'aunque se apunte, lo que puede acabar en un mensaje no sale horas después'); }
    // Llave nueva: la de antes deja de valer.
    m.orden('web.mjs', 'llave'); assert.ok((await a.ve('/api/datos')).no); const nueva = fs.readdirSync(path.join(m.conf, 'web', 'aparatos')); assert.equal(nueva.length, 1); assert.equal(fs.statSync(path.join(m.conf, 'web', 'aparatos', nueva[0])).mode & 0o77, 0);
  } finally { if (p && p.exitCode === null) await para(); await m.parar(); w.cerrar(); }
});

test('sin el ajuste no hay web, y el filtro y los cambios aguantan', async () => {
  const m = montar({ puerto: 4792, datos: EJEMPLO, buzon: false }); try { await m.arrancar(); assert.ok(!('web' in (await m.pide('/api/estado')).j)); assert.equal((await m.pide('/api/web/enlace')).s, 404); assert.throws(() => m.orden('web.mjs', 'puente')); } finally { await m.parar(); }
  const F = filtro(['terapia', '\\bsalud\\b(?! en tu mesa)']); assert.deepEqual(F.limpia({ l: [{ t: 'Terapia' }, { t: 'Salud en tu mesa' }, { t: 'Mi salud' }, 'terapia', 'ok'], x: 'La salud', y: { id: 1 } }), { l: [{ t: 'Salud en tu mesa' }, 'ok'], x: '', y: { id: 1 } });
  assert.equal(nombreCopia('/api/calendario?vista=semana&dia=2026-12-27'), nombreCopia('/api/calendario?dia=2026-12-21&vista=semana&cals=a')); assert.equal(nombreCopia('/api/calendario?vista=dia'), nombreCopia('/api/calendario?vista=dia&dia=' + hoyLocal())); assert.equal(masDias('2026-12-31', 1), '2027-01-01'); assert.equal(typeof copiador(() => {}).pasada, 'function');
  const D = JSON.parse(JSON.stringify(EJEMPLO)); assert.throws(() => aplicar(D, {}, [{ k: 'menu', menu: { secciones: [{ id: 'a', items: ['otra'] }] } }])); assert.throws(() => aplicar(D, {}, [{ k: '__proto__' }]));
  aplicar(D, {}, [{ k: 'menu', menu: { secciones: [{ id: 'a', nombre: 'Uno', items: ['tareas', 'hoy'] }] } }]); assert.equal(D.menu.secciones[0].items.length, 2); aplicar(D, {}, [{ k: 'menu', menu: null }]); assert.ok(!D.menu);
});
