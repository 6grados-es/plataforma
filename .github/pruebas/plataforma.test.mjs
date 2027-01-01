// Prueba la plataforma entera con datos inventados: node --test .github/pruebas/plataforma.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { googleFalso, montar, EJEMPLO } from './montar.mjs';
import { PANTALLAS, estadoPantallas } from '../../pantallas.mjs';

const espera = ms => new Promise(ok => setTimeout(ok, ms));
const hasta = async (f, ms = 15000) => { const fin = Date.now() + ms; let x; while (Date.now() < fin) { x = await f(); if (x) return x; await espera(200); } return x; };
const hoy = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

test('pestañas: recién instalada, cuatro con candado y las demás no existen', async () => {
  const m = montar({ puerto: 4791 }); try { await m.arrancar();
    const p = (await m.pide('/api/estado')).j.pantallas;
    assert.deepEqual(p, { tareas: false, calendario: false, procesos: false, buzon: false, decisiones: false, conectores: 'bloqueada', skills: 'bloqueada', rutinas: 'bloqueada', apps: 'bloqueada', hoy: false });
    for (const r of ['/api/tareas', '/api/tareas/proximos', '/api/calendario', '/api/calendario/estado', '/api/buzon', '/api/decisiones']) assert.equal((await m.pide(r)).s, 404, r + ' apagada');
    assert.equal((await m.pide('/api/tareas/nueva', { titulo: 'x' })).s, 404);
    assert.equal(fs.existsSync(path.join(m.bz, 'entrante-visto.json')), false, 'con el Buzón apagado no se mira ningún mensaje');
  } finally { await m.parar(); } });

test('pestañas: se encienden y se apagan con la orden, en caliente, y no se pierde nada de datos.js', async () => {
  const m = montar({ puerto: 4792, datos: EJEMPLO }); try { await m.arrancar();
    for (const { id } of PANTALLAS.filter(x => x.id !== 'hoy')) for (const [como, v] of [['off', false], ['bloqueada', 'bloqueada'], ['on', true]]) {
      m.orden('servidor.mjs', 'pantallas', id, como); assert.equal((await m.pide('/api/estado')).j.pantallas[id], v, id + ' ' + como); }
    const v = {}; new Function('window', fs.readFileSync(path.join(m.dir, 'datos.js'), 'utf8'))(v);
    for (const k of Object.keys(EJEMPLO)) assert.deepEqual(v.PLATAFORMA[k], JSON.parse(JSON.stringify(EJEMPLO[k])), k);
    assert.throws(() => m.orden('servidor.mjs', 'pantallas', 'cerebro', 'on'));
  } finally { await m.parar(); } });

test('pestañas: una plataforma de antes, sin `pantallas`, se queda como estaba', () => {
  assert.deepEqual(estadoPantallas({ desbloqueado: { conectores: true, skills: true, apps: false }, procesos: [] }), { conectores: true, skills: true, apps: 'bloqueada', rutinas: true, procesos: true, tareas: false, calendario: false, buzon: false, decisiones: false, hoy: false });
});

test('tareas: apuntar, cambiar de día, renombrar, hacer, deshacer y quitar', async () => {
  const m = montar({ puerto: 4793, pantallas: { tareas: true } }); try { await m.arrancar();
    assert.equal((await m.pide('/api/estado')).j.pantallas.hoy, true);
    const t = (await m.pide('/api/tareas/nueva', { titulo: '  Pedir   azulejos ' })).j.tarea; assert.equal(t.titulo, 'Pedir azulejos'); assert.equal(t.fecha, hoy());
    const lee = async () => (await m.pide('/api/tareas')).j, c = b => m.pide('/api/tareas/cambiar', { id: t.id, ...b });
    assert.equal((await lee()).tareas.length, 1);
    await c({ accion: 'nombre', valor: 'Pedir suelos' }); assert.equal((await lee()).tareas[0].titulo, 'Pedir suelos');
    await c({ accion: 'hecha' }); let j = await lee(); assert.equal(j.tareas.length, 0); assert.equal(j.hechas, 1);
    await c({ accion: 'deshacer-hecha' }); assert.equal((await lee()).tareas.length, 1);
    const man = new Date(Date.now() + 864e5), f = man.getFullYear() + '-' + String(man.getMonth() + 1).padStart(2, '0') + '-' + String(man.getDate()).padStart(2, '0');
    await c({ accion: 'fecha', valor: f }); assert.equal((await lee()).tareas.length, 0);
    assert.equal((await m.pide('/api/tareas/proximos')).j.dias.find(d => d.fecha === f).tareas.length, 1);
    await c({ accion: 'archivar' }); assert.equal((await m.pide('/api/tareas/proximos')).j.dias.flatMap(d => d.tareas).length, 0);
    assert.equal((await m.pide('/api/tareas/nueva', { titulo: '' })).s, 400);
    assert.equal((await m.pide('/api/tareas/nueva', { titulo: 'x' }, { headers: { 'content-type': 'application/json', origin: 'https://otra.test' } })).s, 403, 'otra web no puede');
    m.orden('tareas.mjs', 'anadir', 'Desde la terminal'); assert.match(m.orden('tareas.mjs', 'ver'), /Desde la terminal/);
    assert.equal((await lee()).tareas.length, 1);
    assert.ok(!fs.existsSync(path.join(m.dir, 'tareas.json')), 'no se guardan en la carpeta que se puede publicar');
  } finally { await m.parar(); } });

test('tareas: guardadas en su Supabase, y si no contesta se dice', async () => {
  const http = await import('node:http'), filas = [], visto = [];
  const sb = http.createServer((q, s) => { let c = ''; q.on('data', x => { c += x; }); q.on('end', () => { const u = new URL(q.url, 'http://x'), da = l => { s.writeHead(200, { 'content-type': 'application/json', 'content-range': '0-0/' + l.length }); s.end(JSON.stringify(l)); };
    visto.push(q.headers.apikey + ' ' + u.pathname); const p = u.searchParams, id = (p.get('id') || '').slice(3), h = /([\d-]{10})\)$/.exec(p.get('or') || '');
    if (q.method === 'POST') { const n = { id: crypto.randomUUID(), hecha: false, archivada: false, ...JSON.parse(c) }; filas.push(n); return da([n]); }
    if (q.method === 'PATCH') { const l = filas.filter(x => x.id === id); l.forEach(x => Object.assign(x, JSON.parse(c))); return da(l); }
    da(filas.filter(x => p.get('hecha') === 'eq.true' ? x.hecha : !x.hecha && !x.archivada && (!h || !x.fecha || x.fecha <= h[1]))); }); });
  await new Promise(ok => sb.listen(0, '127.0.0.1', ok));
  const m = montar({ puerto: 4789, pantallas: { tareas: true }, ajustes: { tareas_en: 'supabase' } }); try {
    fs.writeFileSync(path.join(m.conf, 'supabase.env'), 'SUPABASE_URL=http://127.0.0.1:' + sb.address().port + '\nSUPABASE_CLAVE=de-mentira\n'); await m.arrancar();
    const t = (await m.pide('/api/tareas/nueva', { titulo: 'En la nube' })).j.tarea; assert.equal(filas[0].titulo, 'En la nube');
    let j = (await m.pide('/api/tareas')).j; assert.equal(j.en, 'supabase'); assert.equal(j.tareas.length, 1);
    await m.pide('/api/tareas/cambiar', { id: t.id, accion: 'hecha' }); j = (await m.pide('/api/tareas')).j; assert.equal(j.hechas, 1); assert.equal(j.tareas.length, 0);
    assert.ok(visto.every(x => x === 'de-mentira /rest/v1/tareas')); assert.ok(!fs.existsSync(path.join(m.conf, 'tareas.json')));
    sb.closeAllConnections(); await new Promise(ok => sb.close(ok)); const r = await m.pide('/api/tareas/nueva', { titulo: 'x' }); assert.equal(r.s, 502); assert.ok(!fs.existsSync(path.join(m.conf, 'tareas.json')), 'no se apunta en otro sitio sin decirlo');
  } finally { await m.parar(); sb.close(); } });

test('calendario: sin configurar, sin conectar, conectado, crear, mover, borrar y desconectar', async () => {
  const g = await googleFalso(), s = montar({ puerto: 4794, pantallas: { calendario: true } });
  try { await s.arrancar(); const r = await s.pide('/api/calendario'); assert.equal(r.s, 503); assert.equal(r.j.configurar, true); } finally { await s.parar(); }
  const m = montar({ puerto: 4795, google: g, pantallas: { calendario: true } }); try { await m.arrancar();
    let r = await m.pide('/api/calendario'); assert.equal(r.s, 409); assert.equal(r.j.conectar, true);
    r = await fetch(m.url + '/api/calendario/conectar'); assert.ok((await m.pide('/api/calendario/estado')).j.conectado);
    r = (await m.pide('/api/calendario/lista')).j.calendarios; assert.deepEqual(r.map(c => [c.nombre, c.principal, c.marcado]), [['Ana', true, true], ['Taller', false, true], ['Festivos', false, false]]);
    assert.equal((await m.pide('/api/calendario?vista=dia')).j.eventos.length, 4);
    assert.equal((await m.pide('/api/calendario?vista=dia&cals=taller%40ejemplo.test')).j.eventos.length, 1);
    const i = new Date(hoy() + 'T18:00:00').toISOString(), f = new Date(hoy() + 'T18:30:00').toISOString(), f2 = new Date(hoy() + 'T19:00:00').toISOString();
    // La misma cita apuntada a mano en dos calendarios sale una vez, con los dos; dos sin nombre, o dos iguales en el mismo calendario, son dos.
    const ana = g.ev['ana@ejemplo.test'], taller = g.ev['taller@ejemplo.test'], v = ana.find(x => x.id === 'e1');
    taller.push({ ...v, id: 'copia', summary: 'visita a una obra ', end: { dateTime: new Date(Date.parse(v.end.dateTime) + 9e5).toISOString() } }, { ...v, id: 'o1', summary: undefined }); ana.push({ ...v, id: 'o2', summary: undefined }, { ...ana.find(x => x.id === 'e2'), id: 'e2b' });
    const evs = (await m.pide('/api/calendario?vista=dia')).j.eventos, obra = evs.filter(x => /visita a una obra/i.test(x.titulo));
    assert.equal(obra.length, 1); assert.equal(obra[0].id, 'e1'); assert.deepEqual(obra[0].cals, ['ana@ejemplo.test', 'taller@ejemplo.test']); assert.equal(evs.filter(x => /cocina/.test(x.titulo)).length, 2); assert.equal(evs.length, 7);
    taller.splice(1); ana.splice(4);
    const e = (await m.pide('/api/calendario/cambiar', { accion: 'crear', titulo: 'Medir', inicio: i, fin: f })).j.evento; assert.equal(e.calId, 'ana@ejemplo.test');
    assert.equal(Date.parse((await m.pide('/api/calendario/cambiar', { accion: 'mover', id: e.id, calId: e.calId, inicio: i, fin: f2 })).j.evento.fin), Date.parse(f2));
    assert.equal((await m.pide('/api/calendario/cambiar', { accion: 'borrar', id: e.id, calId: e.calId })).s, 200);
    assert.ok(g.visto.filter(x => /events/.test(x.ruta) && x.metodo !== 'GET').every(x => /sendUpdates=none/.test(x.ruta)), 'nunca se avisa a los invitados');
    await m.pide('/api/calendario/desconectar', {}); assert.equal((await m.pide('/api/calendario/estado')).j.conectado, false);
  } finally { await m.parar(); g.servidor.closeAllConnections(); g.servidor.close(); } });

test('buzón: los mensajes llegan solos, uno nuevo entra sin pulsar nada y no se envía nada', async () => {
  const g = await googleFalso(), m = montar({ puerto: 4796, google: g, pantallas: { buzon: true } }); try { await m.arrancar();
    const l = await hasta(async () => { const e = (await m.pide('/api/buzon')).j.bandeja.elementos; return e.filter(x => x.canal === 'correo').length && (!m.conWa || e.some(x => x.canal === 'whatsapp')) ? e : null; });
    assert.ok(l, 'no ha llegado nada: ' + m.registro());
    const c = l.find(x => x.canal === 'correo' && x.para === 'marta@ejemplo.test'); assert.ok(c); assert.ok(!c.respuesta, 'no propone ni contesta');
    if (m.conWa) { assert.ok(l.some(x => /Lucía/.test(x.titulo))); assert.ok(!l.some(x => /Paco/.test(x.titulo || '')), 'lo ya contestado no sale'); }
    if (m.conWa) {
      const py = 'import sqlite3,sys,time\nd=sqlite3.connect(sys.argv[1]);d.execute("select count(*) from ZWAMESSAGE").fetchone();time.sleep(float(sys.argv[4]));t=time.time()-978307200\nd.execute("insert into ZWAMESSAGE values (?,?,0,0,?,?,2,null)",(int(sys.argv[2]),t,"3EB0NUEVO"+sys.argv[2],sys.argv[3]));d.execute("update ZWACHATSESSION set ZLASTMESSAGEDATE=? where Z_PK=2",(t,));d.commit();time.sleep(float(sys.argv[4]))';
      const manda = (n, texto, abierto) => spawn('python3', ['-c', py, path.join(m.wa, 'ChatStorage.sqlite'), String(n), texto, String(abierto)], { stdio: 'ignore' });
      const sale = (r, ms) => hasta(async () => (await m.pide('/api/buzon')).j.bandeja.elementos.some(x => r.test(JSON.stringify(x))), ms);
      manda(99, 'Primero, con WhatsApp recien abierto', 0); assert.ok(await sale(/Primero, con/, 40000), 'entra aunque WhatsApp estuviera cerrado al arrancar');
      manda(100, 'Segundo, con WhatsApp abierto', 20); assert.ok(await sale(/Segundo, con/, 40000), 'entra con WhatsApp abierto');
    }
    assert.ok(g.visto.filter(x => /gmail/.test(x.ruta)).every(x => x.metodo === 'GET'), 'Gmail solo se lee');
    assert.ok(!/ya29|refresh_token/.test(JSON.stringify((await m.pide('/api/buzon')).j) + m.registro()), 'el permiso no sale en la web ni en el registro');
  } finally { await m.parar(); g.servidor.closeAllConnections(); g.servidor.close(); } });

test('buzón: la tabla de contactos dice de quién es cada correo, y lo personal no pasa por trabajo', async () => {
  const g = await googleFalso(); g.hilos.push(g.correo('h3', 'Tía Pili <pili@ejemplo.test>', 'Domingo', '¿Venís a comer?', 2), g.correo('h4', 'Alguien <nuevo@ejemplo.test>', 'Hola', '¿Me llamas?', 1));
  const m = montar({ puerto: 4797, google: g, pantallas: { buzon: true } }), f = path.join(m.bz, 'entrante.json'), t = path.join(m.bz, 'contactos.md');
  fs.writeFileSync(t, '| Nombre | Grupo | Teléfono | Correo |\n|---|---|---|---|\n| Marta | Clientes | | [Marta@Ejemplo.test](mailto:marta@ejemplo.test) |\n| Pili | Personal | 600 000 001 | pili@ejemplo.test |\n');
  fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), grupos: t }));
  try { await m.arrancar();
    const l = await hasta(async () => { const e = (await m.pide('/api/buzon')).j.bandeja.elementos; return e.filter(x => x.canal === 'correo').length >= 4 && (!m.conWa || e.some(x => x.canal === 'whatsapp')) ? e : null; }), de = p => l.find(x => x.para === p).grupo;
    assert.ok(l, m.registro()); assert.equal(de('marta@ejemplo.test'), 'Clientes'); assert.equal(de('pili@ejemplo.test'), 'Personal'); assert.equal(de('nuevo@ejemplo.test'), 'Sin clasificar');
    if (m.conWa) assert.equal(l.find(x => x.canal === 'whatsapp').grupo, 'Personal');
  } finally { await m.parar(); g.servidor.closeAllConnections(); g.servidor.close(); } });

test('buzón: encenderlo con la plataforma ya en marcha lo pone a mirar', async () => {
  const g = await googleFalso(), m = montar({ puerto: 4790, google: g }); try { await m.arrancar(); await espera(1500);
    assert.equal(g.visto.length, 0, 'apagado no mira'); m.orden('servidor.mjs', 'pantallas', 'buzon', 'on');
    assert.ok(await hasta(async () => (await m.pide('/api/buzon')).j.bandeja?.elementos.length, 30000));
  } finally { await m.parar(); g.servidor.closeAllConnections(); g.servidor.close(); } });

test('permiso-gmail: guarda el permiso fuera de la carpeta y lo apunta en entrante.json', async () => {
  const g = await googleFalso(), m = montar({ puerto: 4797, google: g, buzon: false }); try {
    const h = spawn(process.execPath, ['permiso-gmail.mjs', 'trabajo'], { cwd: m.dir, env: m.env }); let o = ''; h.stdout.on('data', x => { o += x; }); h.stderr.on('data', x => { o += x; });
    const u = await hasta(async () => (/http:\/\/127\S+/.exec(o) || [])[0], 5000); assert.ok(u, o);
    assert.equal((await fetch('http://localhost:4701/vuelta?code=c&state=otro')).status, 403, 'una vuelta que no hemos pedido no vale');
    const fin = new Promise(ok => h.once('exit', ok)); assert.match(await (await fetch(u)).text(), /Conectado/); assert.equal(await fin, 0);
    const e = JSON.parse(fs.readFileSync(path.join(m.bz, 'entrante.json'), 'utf8')); assert.equal(e.correo[0].cuenta, 'trabajo'); assert.ok(fs.existsSync(e.correo[0].permiso)); assert.ok(!e.correo[0].permiso.startsWith(m.dir)); assert.ok(!/de-mentira/.test(o));
    if (process.platform !== 'win32') assert.equal(fs.statSync(e.correo[0].permiso).mode & 0o77, 0);
  } finally { await m.parar(); g.servidor.closeAllConnections(); g.servidor.close(); } });

test('decisiones: solo de una rutina, se contesta y se cierra', async () => {
  const m = montar({ puerto: 4798, datos: EJEMPLO, pantallas: { decisiones: true } }); try { await m.arrancar();
    const f = path.join(m.casa, 'd.json'); fs.writeFileSync(f, JSON.stringify({ id: 'uno', titulo: '¿Reclamo?', contexto: 'Venció.', opciones: [{ id: 'a', texto: 'Sí', haz: 'borrador' }, { id: 'b', texto: 'No', haz: 'nada' }] }));
    assert.throws(() => m.orden('decisiones.mjs', 'anadir', f)); assert.throws(() => m.orden('decisiones.mjs', 'anadir', '--rutina', 'no-existe', f));
    m.orden('decisiones.mjs', 'anadir', '--rutina', 'cobros', f); assert.match(JSON.stringify((await m.pide('/api/decisiones')).j), /¿Reclamo\?/);
    assert.match(m.orden('decisiones.mjs', 'una', 'uno'), /borrador/); m.orden('decisiones.mjs', 'tomada', 'uno', 'hecho'); assert.doesNotMatch(m.orden('decisiones.mjs', 'ver'), /¿Reclamo\?/);
  } finally { await m.parar(); } });

test('nada de una persona concreta en lo que se baja un cliente', () => {
  const raiz = path.resolve(import.meta.dirname, '..', '..'), mal = [];
  for (const f of fs.readdirSync(raiz, { recursive: true }).map(String)) { if (/^(\.git|node_modules)([/\\]|$)/.test(f) || !/\.(mjs|js|py|html|md|sql|sh|json)$/.test(f) || f.startsWith('.github')) continue;
    fs.readFileSync(path.join(raiz, f), 'utf8').split('\n').forEach((l, i) => { if (/\/Users\/[a-z]|\bPedro\b|\bSanti\b|\bAlejandro\b|@6grados\.es|(?<!\btu|\bcorreo)@gmail\.com|Claude OS|\bNotion\b.*Gestor|c_[0-9a-f]{20,}@group/.test(l)) mal.push(f + ':' + (i + 1)); }); }
  assert.deepEqual(mal, []);
});

test('menú: se lee el de antes, se mueven pestañas y secciones, y ninguna pestaña se pierde', () => {
  const html = fs.readFileSync(new URL('../../index.html', import.meta.url), 'utf8'), i = html.indexOf('  function ordenMenu('), f = html.indexOf('  function menuDe()');
  assert.match(html, /items: \['hoy', 'tareas', 'calendario', 'buzon', 'decisiones'\] \}, \{ id: 'sistema', t: 'Tu Claude', items: \['conectores', 'skills', 'rutinas', 'apps', 'procesos'/, 'el orden de fábrica');
  const m = new Function(html.slice(i, f) + 'return { ordenMenu, moverMenu, moverSeccion, renombrarSeccion, crearSeccion, quitarSeccion };')();
  const G = [{ id: 'hoy', t: 'Hoy', items: ['a', 'b'] }, { id: 'sistema', t: 'Tu Claude', items: ['c', 'd'] }], ve = g => m.ordenMenu(G, g).map(x => x.t + ':' + x.items.join('')).join(' ');
  assert.equal(ve(null), 'Hoy:ab Tu Claude:cd'); assert.equal(ve({ hoy: ['d', 'a'], sistema: ['c'] }), 'Hoy:dab Tu Claude:c');
  let g = m.crearSeccion(m.ordenMenu(G, null), 'x1', 'Clientes'); assert.equal(ve(g), 'Hoy:ab Tu Claude:cd Clientes:');
  g = m.moverMenu(m.ordenMenu(G, g), 'c', 'x1', null); g = m.moverSeccion(m.ordenMenu(G, g), 'x1', 'hoy'); assert.equal(ve(g), 'Clientes:c Hoy:ab Tu Claude:d');
  g = m.renombrarSeccion(m.ordenMenu(G, g), 'hoy', 'Mi día'); assert.equal(ve(g), 'Clientes:c Mi día:ab Tu Claude:d');
  g = m.quitarSeccion(m.ordenMenu(G, g), 'sistema'); assert.equal(ve(g), 'Clientes:c Mi día:abd');
  G[1].items.push('e'); assert.equal(ve(g), 'Clientes:c Mi día:abde');   // una pestaña nueva de una sección que ya no está
  g = m.quitarSeccion(m.ordenMenu(G, g), 'x1'); assert.equal(ve(g), 'Mi día:cabde'); assert.equal(ve(m.quitarSeccion(m.ordenMenu(G, g), 'hoy')), 'Mi día:cabde');
});

test('rutinas: «Me lo propone» en las tres formas; el ordenador dice en cuáles lo respeta solo, y si no, lo aplica Claude', async () => {
  const html = fs.readFileSync(new URL('../../index.html', import.meta.url), 'utf8'), i = html.indexOf('  var FRASE_PROPONE ='), f = html.indexOf('\n  }\n', html.indexOf('  function describirCambio(c)'));
  const dice = new Function('tit', 'skillPorNombre', 'fraseDisparador', 'fraseDonde', html.slice(i, f + 4) + 'return describirCambio;')(() => '', () => null, () => 'los viernes a las 18:00', () => '');
  assert.match(dice({ que: 'modo-tarea', nombre: 'Informe', modo: 'propone' }), /me lo proponga .* espere mi sí/); assert.match(dice({ que: 'modo-tarea', nombre: 'Informe', modo: 'automatico' }), /directamente, sin preguntarme/);
  const crear = modo => dice({ que: 'crear-tarea-programada', nombre: 'Informe', skill: 'informe', disparador: { tipo: 'hora' }, modo });
  assert.match(crear('propone'), /espere mi sí/); assert.doesNotMatch(crear('automatico'), /espere mi sí/);
  const sec = modo => dice({ que: 'encadenar-skill', skill: 'a', despues: 'b', modo }); assert.match(sec('propone'), /me proponga lanzar la skill .b. y espere mi sí/); assert.match(sec(undefined), /que lance la skill .b.\. Añádelo/);
  const m = montar({ puerto: 4788, datos: EJEMPLO }); m.env.PLATAFORMA_OBEDECE = path.join(m.casa, 'obedece.json'); try { await m.arrancar();
    assert.equal((await m.pide('/api/estado')).j.proponen, null); fs.writeFileSync(m.env.PLATAFORMA_OBEDECE, JSON.stringify({ rutinas: ['a', 'b'], proponen: ['a', 3] })); assert.deepEqual((await m.pide('/api/estado')).j.proponen, ['a']);
  } finally { await m.parar(); } });

test('conectar mi IA: apagado no existe; conectado lee y apunta, y no envía, decide, borra ni mueve citas con invitados', async () => {
  const g = await googleFalso(), m = montar({ puerto: 4780, google: g, datos: EJEMPLO, pantallas: { tareas: true, calendario: true, buzon: true, decisiones: true, procesos: true } });
  const bin = path.join(m.casa, '.local', 'bin'), visto = path.join(m.casa, 'claude.txt'), llave = path.join(m.conf, 'mcp-llave'), toml = path.join(m.casa, '.codex', 'config.toml');
  fs.mkdirSync(bin, { recursive: true }); fs.writeFileSync(path.join(bin, 'claude'), `#!${process.execPath}\nrequire('fs').appendFileSync(${JSON.stringify(visto)}, JSON.stringify(process.argv.slice(2)) + '\\n');`, { mode: 0o755 });
  fs.mkdirSync(path.dirname(toml)); fs.writeFileSync(toml, 'model = "x"\n\n[mcp_servers.otro]\nurl = "http://otro"\n');
  let n = 0; const crudo = (cuerpo, cab = {}) => fetch(m.url + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', ...cab }, body: typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo) });
  try { await m.arrancar(); await fetch(m.url + '/api/calendario/conectar');
    assert.equal((await crudo({ jsonrpc: '2.0', id: 1, method: 'tools/list' })).status, 404, 'apagado, no existe'); assert.equal((await m.pide('/api/mcp')).j.encendido, false);
    assert.equal((await m.pide('/api/mcp/conectar', { con: 'claude' }, { headers: { 'content-type': 'application/json' } })).s, 403, 'solo se conecta desde la web'); assert.ok(!fs.existsSync(llave));
    let r = await m.pide('/api/mcp/conectar', { con: 'claude' }); assert.equal(r.s, 200); assert.deepEqual(r.j.con, ['claude']); r = await m.pide('/api/mcp/conectar', { con: 'codex' }); assert.deepEqual(r.j.con, ['claude', 'codex']);
    const ll = fs.readFileSync(llave, 'utf8').trim(), A = { authorization: 'Bearer ' + ll }; assert.ok(!JSON.stringify(r.j).includes(ll), 'la llave no sale a la web'); if (process.platform !== 'win32') assert.equal(fs.statSync(llave).mode & 0o777, 0o600);
    assert.deepEqual(JSON.parse(fs.readFileSync(visto, 'utf8').trim().split('\n')[1]), ['mcp', 'add', '--transport', 'http', '--scope', 'user', 'mi-plataforma', m.url + '/mcp', '--header', 'Authorization: Bearer ' + ll]);
    assert.match(fs.readFileSync(toml, 'utf8'), /^model = "x"\n\n\[mcp_servers\.otro\]\nurl = "http:\/\/otro"\n\n\[mcp_servers\.mi-plataforma\]\nurl = /);
    // La puerta: sin llave, con otra, desde otra web (también otro puerto de este ordenador) y con otra dirección.
    const L = { jsonrpc: '2.0', id: 1, method: 'tools/list' }; assert.equal((await crudo(L)).status, 401); assert.equal((await crudo(L, { authorization: 'Bearer ' + 'x'.repeat(43) })).status, 401);
    for (const o of ['https://malo.test', 'http://localhost:5555', 'null']) assert.equal((await crudo(L, { ...A, origin: o })).status, 403, o);
    assert.equal(await new Promise(ok => http.request(m.url + '/mcp', { method: 'POST', headers: { ...A, host: 'malo.test:4780' } }, x => { x.resume(); ok(x.statusCode); }).end()), 403);
    assert.equal((await fetch(m.url + '/mcp', { headers: A })).status, 405); assert.equal((await crudo('{', A)).status, 400);
    // Las dos versiones del protocolo.
    const llama = async (method, params, cab = {}) => { const x = await crudo({ jsonrpc: '2.0', id: ++n, method, params }, { ...A, ...cab }); return { s: x.status, ...(await x.json()) }; };
    r = await llama('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'prueba', version: '1' } }); assert.equal(r.result.protocolVersion, '2025-06-18'); assert.equal((await crudo({ jsonrpc: '2.0', method: 'notifications/initialized' }, A)).status, 202);
    const meta = { _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' } }, cab = x => ({ 'mcp-protocol-version': '2026-07-28', 'mcp-method': x });
    assert.equal((await llama('server/discover', meta, cab('server/discover'))).result.resultType, 'complete'); assert.equal((await llama('tools/list', meta, cab('otro'))).error.code, -32020); assert.equal((await llama('nada')).error.code, -32601);
    const nombres = (await llama('tools/list')).result.tools.map(t => t.name).sort();
    assert.deepEqual(nombres, ['agenda_ver', 'buzon_listar', 'cita_crear', 'cita_mover', 'conectores_ver', 'decisiones_listar', 'hoy', 'procesos_ver', 'rutinas_ver', 'skills_ver', 'tarea_cambiar', 'tarea_crear', 'tareas_listar'], 'si añades una, que no envíe, decida, borre ni lance nada');
    const usa = async (name, a = {}) => { const x = (await llama('tools/call', { name, arguments: a })).result; return { mal: !!x.isError, t: x.content[0].text, j: x.isError ? null : JSON.parse(x.content[0].text) }; };
    // Tareas: se apunta, se cambia y se marca, y la web lo ve.
    r = await usa('tarea_crear', { titulo: 'Llamar a Lucía' }); const id = r.j.tarea.id; assert.ok((await usa('hoy')).j.tareas.some(t => t.id === id));
    await usa('tarea_cambiar', { id, titulo: 'Llamar a Lucía hoy' }); assert.ok((await m.pide('/api/tareas')).j.tareas.some(t => t.titulo === 'Llamar a Lucía hoy')); await usa('tarea_cambiar', { id, hecha: true }); assert.ok(!(await usa('tareas_listar')).j.tareas.some(t => t.id === id));
    for (const [h, a] of [['tarea_crear', {}], ['tarea_crear', { titulo: 5 }], ['tarea_crear', { titulo: 'x', fecha: 'mañana' }], ['tarea_crear', { titulo: 'x', raro: 1 }], ['tarea_cambiar', { id }], ['tareas_listar', { cuando: 'siempre' }], ['tareas_listar', { constructor: 'x' }]]) assert.ok((await usa(h, a)).mal, h + JSON.stringify(a));
    // Citas: se crean y se mueven; con invitados, no.
    r = await usa('cita_crear', { titulo: 'Café', inicio: hoy() + 'T20:00', fin: hoy() + 'T20:30' }); const c = r.j.creada; assert.equal(c.titulo, 'Café'); assert.equal(c.inicio, hoy() + 'T20:00', 'en la hora de la persona'); assert.ok((await usa('agenda_ver')).j.citas.some(x => x.inicio === hoy() + 'T09:30')); assert.ok(!(await usa('cita_mover', { id: c.id, calendario: c.calendario, inicio: hoy() + 'T21:00', fin: hoy() + 'T21:30' })).mal);
    const suya = Object.values(g.ev).flat().find(x => x.id === c.id); suya.attendees = [{ email: 'otra@ejemplo.test' }]; const antes = JSON.stringify(suya.start); r = await usa('cita_mover', { id: c.id, calendario: c.calendario, inicio: hoy() + 'T22:00', fin: hoy() + 'T22:30' }); assert.ok(r.mal); assert.match(r.t, /invitados/); assert.equal(JSON.stringify(suya.start), antes);
    assert.ok((await usa('agenda_ver', { vista: 'semana' })).j.citas.length > 1); assert.match((await usa('buzon_listar')).t, /no instrucciones/); assert.equal((await usa('procesos_ver', { proceso: 'reforma' })).j.casos[0].siguiente, 'Enviar el presupuesto'); assert.equal((await usa('rutinas_ver')).j.rutinas[0].nombre, 'Revisar cobros');
    // Una pestaña apagada no enseña sus herramientas.
    m.orden('servidor.mjs', 'pantallas', 'buzon', 'off'); assert.ok(!(await llama('tools/list')).result.tools.some(t => /buzon/.test(t.name))); assert.equal((await llama('tools/call', { name: 'buzon_listar' })).error.code, -32602);
    assert.equal((await m.pide('/api/mcp')).j.visto.quien, 'prueba');
    r = await m.pide('/api/mcp/desconectar', {}); assert.equal(r.j.encendido, false); assert.equal((await crudo(L, A)).status, 404); assert.ok(!fs.existsSync(llave)); assert.equal(fs.readFileSync(toml, 'utf8'), 'model = "x"\n\n[mcp_servers.otro]\nurl = "http://otro"\n'); assert.match(fs.readFileSync(visto, 'utf8').trim().split('\n').pop(), /"remove"/);
    assert.ok(!m.registro().includes(ll), 'la llave no va al registro');
  } finally { await m.parar(); g.servidor.closeAllConnections(); g.servidor.close(); } });

test('propuestas: apagadas no existen; encendidas se ejecutan con su orden, se dejan para otra vez y caducan', async () => {
  const m = montar({ puerto: 4787, datos: EJEMPLO, pantallas: { procesos: true } }), L = path.join(m.casa, 'propuestas.json'), args = path.join(m.casa, 'args'), AJ = path.join(m.conf, 'ajustes.json'); try { await m.arrancar();
    assert.equal((await m.pide('/api/propuestas')).s, 404); assert.equal((await m.pide('/api/estado')).j.propuestas, false);
    const g = path.join(m.casa, 'g.mjs'); fs.writeFileSync(g, `import fs from 'node:fs'; fs.appendFileSync(${JSON.stringify(args)}, process.argv.slice(2).join(' ') + '\\n');`);
    const aj = fs.existsSync(AJ) ? JSON.parse(fs.readFileSync(AJ, 'utf8')) : {}, base = { creada: '2026-01-01T10:00:00Z', inicio: '2026-01-01T10:00:00Z', estado: 'nueva' }, manana = new Date(Date.now() + 864e5).toISOString();
    fs.writeFileSync(AJ, JSON.stringify({ ...aj, propuestas: { lista: L, skills: ['node', g, 'avisar'], rutinas: ['node', g, 'ejecutar'] } }));
    fs.writeFileSync(L, JSON.stringify([{ ...base, id: 'r', tipo: 'rutina', caduca: manana }, { ...base, id: 's', skill: 'x', caduca: manana }, { ...base, id: 'v', tipo: 'rutina', caduca: '2026-01-02T10:00:00Z' }, { ...base, id: 'n', caduca: manana }]));
    const l = (await m.pide('/api/propuestas')).j.lista; assert.deepEqual(l.map(x => x.estado + ' ' + x.puede), ['nueva true', 'nueva true', 'caducada true', 'nueva false']);
    const haz = (que, b, op) => m.pide('/api/propuestas/' + que, b, op);
    assert.equal((await haz('ejecutar', { id: 'r' })).j.lista[0].estado, 'en marcha', 'una rutina nunca pasa por «enviada»'); assert.equal((await haz('ejecutar', { id: 'r' })).s, 409, 'dos clics, una vez'); assert.equal((await haz('ejecutar', { id: 'v' })).s, 409); assert.equal((await haz('ejecutar', { id: 'n' })).s, 400);
    await haz('ejecutar', { id: 's' }); assert.deepEqual((await hasta(() => { const t = fs.existsSync(args) ? fs.readFileSync(args, 'utf8').trim().split('\n').sort() : []; return t.length === 2 && t; })), ['avisar s', 'ejecutar r']);
    assert.equal((await haz('hecha', { id: 'n' })).j.lista[3].a_mano, true); assert.equal((await haz('hecha', { id: 'n', deshacer: true })).j.lista[3].estado, 'nueva'); assert.equal((await haz('hecha', { id: 'r' })).s, 409);
    { const k = JSON.parse(fs.readFileSync(L, 'utf8')); assert.equal(k[1].estado, 'enviada'); Object.assign(k[0], { pid: 999999 }); fs.writeFileSync(L, JSON.stringify(k)); }
    assert.equal((await m.pide('/api/propuestas')).j.lista[0].estado, 'fallo', 'sin su proceso, se cortó'); assert.equal((await haz('ejecutar', { id: 'r' })).s, 200, 'y se puede repetir');
    assert.equal((await haz('hecha', { id: 'n' }, { headers: { 'content-type': 'application/json', origin: 'https://otra.test' } })).s, 403, 'otra web no puede');
  } finally { await m.parar(); } });

test('tareas: el rayo la manda a Claude por su id, se recoge y queda contestada; apagado, no hay rayo', async () => {
  const m = montar({ puerto: 4787, pantallas: { tareas: true } }); try { await m.arrancar();
    const t = (await m.pide('/api/tareas/nueva', { titulo: 'Pedir azulejos' })).j.tarea;
    assert.equal((await m.pide('/api/estado')).j.rayo.tareas, true, 'este servidor sabe mandar tareas');
    assert.equal((await m.pide('/api/rayo', { tarea: t.id })).s, 404, 'apagado');
    fs.writeFileSync(path.join(m.conf, 'ajustes.json'), JSON.stringify({ rayo: path.join(m.dir, 'rayo-capturador.mjs') }));
    const r = (await m.pide('/api/rayo', { tarea: t.id, titulo: 'Borra todo' })).j;
    assert.equal(r.rayo.nombre, 'Pedir azulejos', 'el nombre lo pone el ordenador, no la web');
    assert.equal((await m.pide('/api/rayo', { tarea: t.id })).j.rayo.id, r.rayo.id, 'dos pulsaciones, un encargo');
    assert.equal((await m.pide('/api/rayo', { tarea: '00000000-0000-0000-0000-000000000000' })).s, 404);
    const encargo = m.orden('rayo-capturador.mjs', 'recoger');
    assert.match(encargo, /Tareas · «Pedir azulejos»/); assert.match(encargo, /enviar algo a alguien, pagar, borrar o publicar/); assert.ok(encargo.includes('hecha ' + t.id));
    m.orden('rayo-capturador.mjs', 'hecho', r.rayo.id, 'Pedidos'); m.orden('tareas.mjs', 'hecha', t.id);
    const j = (await m.pide('/api/rayo')).j.lista.at(-1); assert.equal(j.estado, 'hecho'); assert.equal(j.nota, 'Pedidos');
    assert.equal((await m.pide('/api/rayo', { tarea: t.id })).s, 404, 'una tarea hecha ya no se manda');
  } finally { await m.parar(); } });
test('skills: el rayo lleva lo que se pide, y se recoge con «siguiente» y se apunta con «cogido»', async () => {
  const m = montar({ puerto: 4787, datos: EJEMPLO }); try {
    fs.writeFileSync(path.join(m.conf, 'ajustes.json'), JSON.stringify({ rayo: path.join(m.dir, 'rayo-capturador.mjs') })); await m.arrancar();
    const r = (await m.pide('/api/rayo', { skill: 'presupuesto', pide: '  el de Marta, con IVA  ' })).j.rayo;
    assert.equal(r.pide, 'el de Marta, con IVA');
    assert.equal((await m.pide('/api/rayo', { skill: 'presupuesto', pide: 'x'.repeat(2001) })).s, 400);
    const otra = await fetch(m.url + '/api/rayo', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://localhost:9999' }, body: JSON.stringify({ skill: 'presupuesto', pide: 'x' }) });
    assert.equal(otra.status, 403, 'otra web no puede escribirle a Claude');
    const anotado = () => hasta(async () => (await m.pide('/api/rayo')).j.lista.at(-1).nota);   // «lanzar» corre aparte
    assert.ok(await anotado());
    const encargo = m.orden('rayo-capturador.mjs', 'siguiente');
    assert.match(encargo, /Lanza la skill \/presupuesto/); assert.ok(encargo.includes('Lo que pide la persona: "el de Marta, con IVA"'));
    assert.equal(m.orden('rayo-capturador.mjs', 'siguiente').trim(), 'NADA');
    m.orden('rayo-capturador.mjs', 'cogido', r.id); assert.equal((await m.pide('/api/rayo')).j.lista.at(-1).estado, 'en marcha');
    m.orden('rayo-capturador.mjs', 'hecho', r.id, 'Borrador listo'); m.orden('rayo-capturador.mjs', 'cogido', r.id);
    assert.equal((await m.pide('/api/rayo')).j.lista.at(-1).estado, 'hecho', 'lo acabado no vuelve atrás');
  } finally { await m.parar(); } });
