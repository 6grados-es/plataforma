// Lo que solo se enciende en ajustes.json (cerebro, dia, tareas_notion, calendario_fijo, tabla, decisiones), con datos inventados:
//   node --test .github/pruebas/extras.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { googleFalso, montar, EJEMPLO } from './montar.mjs';
import { conExtras, ON, YO, hoy, id } from './extras.mjs';

test('extras: sin sus ajustes no hay nada de esto', async () => {
  const m = montar({ puerto: 4781, datos: EJEMPLO, pantallas: { tareas: true }, buzon: false }); try { await m.arrancar();
    const e = (await m.pide('/api/estado')).j; assert.equal(e.dia, false); assert.equal(e.tareas_notion, false); assert.equal(e.tabla.puede, false); assert.ok(!e.pantallas.cerebro);
    for (const r of ['/api/cerebro/fichas', '/api/cerebro/crudo?ruta=INDICE.md', '/api/dia', '/api/tareas/seguimiento', '/api/tareas/pagina?id=' + id(3)]) assert.equal((await m.pide(r)).s, 404, r);
  } finally { await m.parar(); } });

test('tareas en Notion: hoy con lo atrasado, próximos, nueva, seguimiento y la tarea por dentro', async () => {
  const m = montar({ puerto: 4782, datos: EJEMPLO, pantallas: ON, buzon: false }), { n } = conExtras(m); try { await m.arrancar();
    const nombres = l => l.map(t => t.titulo), lee = async () => (await m.pide('/api/tareas')).j, base = () => JSON.parse(fs.readFileSync(path.join(n, 'notion.json'), 'utf8'));
    let j = await lee(); assert.deepEqual(nombres(j.tareas), ['Llamar al gestor', '✔️ Pedir azulejos · 10 min', 'Preparar la visita', 'De otra base']); assert.equal(j.hechas, 1); assert.equal(j.en, 'notion');
    assert.deepEqual((await m.pide('/api/tareas/proximos')).j.dias.flatMap(d => nombres(d.tareas)), ['Seguimiento a Marta', 'Revisar el contrato']);
    const s = (await m.pide('/api/tareas/seguimiento')).j; assert.deepEqual(s.delegadas.map(t => [t.titulo, t.quien, t.aceptada]), [['Cortar los vídeos', 'Ana', false]]); assert.deepEqual(nombres(s.propias), ['Seguimiento a Marta']);
    const t = (await m.pide('/api/tareas/nueva', { titulo: '  Comprar   cola ' })).j.tarea; assert.equal(t.titulo, 'Comprar cola'); assert.equal(t.fecha, hoy());
    const c = base().paginas.at(-1); assert.equal(c.icon, '✔️'); assert.deepEqual(c.properties['ítem principal'].relation, [{ id: id(1) }]); assert.equal(c.properties.EquipoT.people[0].id, YO); assert.equal(c.properties.Bandeja.select.name, 'Bandeja');
    assert.ok(nombres((await lee()).tareas).includes('Comprar cola')); assert.equal((await lee()).tareas.filter(x => x.titulo === 'Comprar cola').length, 1);
    assert.equal((await m.pide('/api/tareas/nueva', { titulo: ' ' })).s, 400); assert.equal((await m.pide('/api/tareas/nueva', { titulo: 'x', fecha: '2026-02-31' })).s, 400);
    await m.pide('/api/tareas/cambiar', { id: t.id, accion: 'hecha' }); assert.ok(!nombres((await lee()).tareas).includes('Comprar cola'));
    let p = (await m.pide('/api/tareas/pagina?id=' + id(3))).j; assert.equal(p.mia, true); assert.deepEqual(p.bloques.map(b => b.texto[0].t), ['Medir la pared', 'Llevar el metro']);
    await m.pide('/api/tareas/bloque', { pagina: id(3), id: id(51), accion: 'marcar', valor: true }); await m.pide('/api/tareas/bloque', { pagina: id(3), id: id(52), accion: 'texto', valor: 'Llevar el nivel' }); await m.pide('/api/tareas/anadir', { pagina: id(3), texto: '[] Hacer fotos' });
    p = (await m.pide('/api/tareas/pagina?id=' + id(3))).j; assert.equal(p.bloques[0].marcado, true); assert.equal(p.bloques[1].texto[0].t, 'Llevar el nivel'); assert.equal(p.bloques[2].tipo, 'to_do');
    assert.equal((await m.pide('/api/tareas/pagina?id=' + id(8))).j.mia, false, 'la de otro se ve');
    for (const [r, b] of [['cambiar', { id: id(8), accion: 'hecha' }], ['bloque', { pagina: id(8), id: id(53), accion: 'marcar', valor: true }], ['bloque', { pagina: id(3), id: id(53), accion: 'marcar', valor: true }], ['anadir', { pagina: id(8), texto: 'x' }]]) assert.ok((await m.pide('/api/tareas/' + r, b)).s >= 400, r + ': la de otro no se toca');
    assert.equal(base().bloques.find(b => b.id === id(53)).to_do.checked, false);
    assert.ok((await m.pide('/api/tareas/pagina?id=' + id(11))).s >= 400, 'de otra base, no');
    assert.equal((await m.pide('/api/tareas/anadir', { pagina: id(3), texto: 'x' }, { headers: { 'content-type': 'application/json', origin: 'https://otra.test' } })).s, 403);
  } finally { await m.parar(); } });

test('cerebro: fichas, búsqueda y archivo, y nada de fuera de su carpeta', async () => {
  const m = montar({ puerto: 4783, datos: EJEMPLO, pantallas: ON, buzon: false }); conExtras(m); try { await m.arrancar();
    assert.equal((await m.pide('/api/estado')).j.pantallas.cerebro, true);
    assert.match(JSON.stringify((await m.pide('/api/cerebro/fichas')).j), /"obra"/); assert.match(JSON.stringify((await m.pide('/api/cerebro/ficha?id=obra')).j), /Se mide dos veces/); assert.match(JSON.stringify((await m.pide('/api/cerebro/buscar?q=azulejos')).j), /azulejos/);
    for (const r of ['../permiso.json', '/etc/hosts', '../.config/plataforma/ajustes.json']) for (const x of ['crudo', 'archivo']) assert.ok((await m.pide('/api/cerebro/' + x + '?ruta=' + encodeURIComponent(r)).catch(() => ({ s: 400 }))).s >= 400, r);
    // Desde un chat (mcp.mjs) se lee por la misma puerta.
    fs.writeFileSync(path.join(m.conf, 'mcp-llave'), 'a'.repeat(43)); const usa = async (name, a) => (await (await fetch(m.url + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + 'a'.repeat(43) }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: a } }) })).json()).result;
    assert.ok(JSON.parse((await usa('cerebro_buscar', { que: 'azulejos' })).content[0].text).fichas.length); assert.match((await usa('cerebro_ficha', { id: 'obra' })).content[0].text, /Se mide dos veces/); assert.ok((await usa('cerebro_ficha', { id: '../permiso' })).isError); assert.ok((await usa('cerebro_ficha', { id: 'no-existe' })).isError);
    const d = (await m.pide('/api/dia')).j; assert.equal(d.fecha, hoy()); assert.match(JSON.stringify(d), /"tipo":"pulso"/);
  } finally { await m.parar(); } });

test('calendario con el permiso de otra herramienta: se lee y se crea, y desde aquí no se conecta ni se quita', async () => {
  const g = await googleFalso(), m = montar({ google: g, puerto: 4784, datos: EJEMPLO, pantallas: ON, buzon: false }); conExtras(m, g); const permiso = path.join(m.casa, 'permiso.json'), antes = fs.readFileSync(permiso, 'utf8'); try { await m.arrancar();
    assert.equal((await m.pide('/api/calendario/estado')).j.conectado, true);
    const l = (await m.pide('/api/calendario/lista')).j; assert.equal(l.fijo, true); assert.deepEqual(l.calendarios.map(c => [c.nombre, c.marcado, c.principal]), [['Personal', true, true], ['Taller', false, false]]);
    assert.equal((await m.pide('/api/calendario')).j.eventos.length, 3); assert.ok(!g.visto.some(x => /calendarList/.test(x.ruta)), 'no se pide la lista');
    const c = (await m.pide('/api/calendario/cambiar', { accion: 'crear', titulo: 'Medir la terraza', inicio: hoy() + 'T18:00:00+01:00', fin: hoy() + 'T18:30:00+01:00' })).j.evento; assert.equal(c.titulo, 'Medir la terraza'); assert.equal(c.calId, 'ana@ejemplo.test');
    assert.ok(g.visto.some(x => x.metodo === 'POST' && /\/events\?sendUpdates=none/.test(x.ruta)), 'sin avisar a nadie');
    assert.equal((await m.pide('/api/calendario/cambiar', { accion: 'mover', id: c.id, calId: c.calId, inicio: hoy() + 'T19:00:00+01:00', fin: hoy() + 'T19:30:00+01:00' })).s, 200); assert.equal((await m.pide('/api/calendario/cambiar', { accion: 'borrar', id: c.id, calId: c.calId })).s, 200); assert.equal((await m.pide('/api/calendario')).j.eventos.length, 3);
    for (const [r, b] of [['conectar'], ['vuelta?code=c'], ['desconectar', {}]]) assert.equal((await m.pide('/api/calendario/' + r, b)).s, 404, r);
    assert.equal(fs.readFileSync(permiso, 'utf8'), antes); assert.ok(!fs.existsSync(path.join(m.conf, 'calendario')));
  } finally { await m.parar(); g.servidor.close(); } });

test('tabla y decisiones propias: el guion solo cambia las filas, y se usa tu módulo', async () => {
  const m = montar({ puerto: 4785, datos: EJEMPLO, pantallas: ON, buzon: false }), { a } = conExtras(m), guion = path.join(m.casa, 'tabla.mjs'), dec = path.join(m.casa, 'dec.mjs');
  fs.writeFileSync(guion, "// --sin-cobros\nimport fs from 'node:fs'; const f = process.env.PLATAFORMA_DATOS, w = {}; new Function('window', fs.readFileSync(f, 'utf8'))(w); const D = w.PLATAFORMA; D.cliente = 'NO'; const p = D.procesos.find(x => x.ejecuciones); p.ejecuciones.push({ id: 'nuevo', nombre: 'Nuevo', pasos: {} }); await new Promise(ok => setTimeout(ok, 1200)); fs.writeFileSync(f, 'window.PLATAFORMA = ' + JSON.stringify(D) + ';\\n');");
  fs.writeFileSync(dec, "let l = [{ id: 'mia', titulo: 'Mía', opciones: [{ id: 'a', texto: 'Sí' }], elegidas: [], estado: 'pendiente' }]; export const leer = () => l; export const responder = b => { l[0].elegidas = b.elegidas; return l; }; export const descartar = () => { l[0].estado = 'descartada'; return l; }; export const tarea = async () => { throw new Error('sin red'); };");
  const datos = () => { const v = {}; new Function('window', fs.readFileSync(path.join(m.dir, 'datos.js'), 'utf8'))(v); return v.PLATAFORMA; };
  const d0 = datos(); d0.procesos[0].ejecuciones = d0.procesos[0].ejecuciones || [{ id: 'e1', nombre: 'Paco', pasos: {} }]; d0.procesos[0].ejecuciones.push({ id: 'fuera', nombre: 'Se quita', pasos: {} }); d0.procesos.push({ id: 'cobros', nombre: 'Cobros', fases: [], ejecuciones: [{ id: 'c1', nombre: 'Uno', pasos: {} }, { id: 'c2', nombre: 'Dos', pasos: {} }] }); const n = d0.procesos[0].ejecuciones.length; fs.writeFileSync(path.join(m.dir, 'datos.js'), 'window.PLATAFORMA = ' + JSON.stringify(d0) + ';\n');
  fs.writeFileSync(path.join(m.conf, 'ajustes.json'), JSON.stringify({ ...a, tabla: guion, decisiones: dec })); try { await m.arrancar();
    assert.equal((await m.pide('/api/estado')).j.tabla.puede, true); await m.pide('/api/tabla', {});
    const dv = datos(); dv.procesos[0].ejecuciones = dv.procesos[0].ejecuciones.filter(e => e.id !== 'fuera'); dv.procesos.at(-1).ejecuciones = [{ id: 'c2', nombre: 'Dos, cobrado', pasos: {} }]; fs.writeFileSync(path.join(m.dir, 'datos.js'), 'window.PLATAFORMA = ' + JSON.stringify(dv) + ';\n');   // esto pasa mientras el guion corre
    for (let i = 0; i < 100 && (await m.pide('/api/estado')).j.tabla.en_marcha; i++) await new Promise(ok => setTimeout(ok, 100));
    assert.equal((await m.pide('/api/estado')).j.tabla.error, null); assert.equal(datos().procesos[0].ejecuciones.length, n, 'entra la nueva y no vuelve la quitada'); assert.ok(!datos().procesos[0].ejecuciones.some(e => e.id === 'fuera')); assert.deepEqual(datos().procesos.at(-1).ejecuciones, [{ id: 'c2', nombre: 'Dos, cobrado', pasos: {} }], 'lo de otro proceso no se toca'); assert.equal(datos().cliente, EJEMPLO.cliente);
    assert.match(JSON.stringify((await m.pide('/api/decisiones')).j), /Mía/);
    assert.deepEqual((await m.pide('/api/decisiones/responder', { id: 'mia', elegidas: ['a'] })).j.lista[0].elegidas, ['a']);
    const x = await m.pide('/api/decisiones/descartar', { id: 'mia' }); assert.equal(x.s, 200); assert.equal(x.j.lista[0].estado, 'descartada', 'aunque falle lo que va por detrás');
  } finally { await m.parar(); } });

test('icono: el de ajustes.json, y sin él o si falta un archivo, el de la web', async () => {
  const m = montar({ puerto: 4786, datos: EJEMPLO, pantallas: ON, buzon: false }); try { await m.arrancar();
    const web = async () => (await (await fetch('http://localhost:4786/')).text()), suyo = fs.readFileSync(path.join(m.dir, 'index.html'), 'utf8');
    assert.equal(await web(), suyo);
    const aj = path.join(m.conf, 'ajustes.json'), antes = fs.existsSync(aj) ? JSON.parse(fs.readFileSync(aj, 'utf8')) : {}, dir = path.join(m.casa, 'icono'); fs.mkdirSync(dir);
    fs.writeFileSync(aj, JSON.stringify({ ...antes, icono: dir })); assert.equal(await web(), suyo, 'sin archivos, el de la web');
    for (const f of ['favicon.svg', 'favicon-32.png', 'apple-touch-icon.png']) fs.writeFileSync(path.join(dir, f), 'mi ' + f);
    const h = await web(), sin = t => t.replace(/<!--6g-icono-->[\s\S]*?<!--\/6g-icono-->/, '');
    assert.deepEqual([...h.matchAll(/<link rel="[a-z-]*icon"[^>]*base64,([^"]+)"/g)].map(x => Buffer.from(x[1], 'base64').toString()), ['mi favicon.svg', 'mi favicon-32.png', 'mi apple-touch-icon.png']);
    assert.equal(sin(h), sin(suyo), 'lo demás no cambia');
  } finally { await m.parar(); } });

test('una rutina que junta varias: la decisión de un paso vale y sale con su nombre', async () => {
  const { execFileSync } = await import('node:child_process'), os = await import('node:os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pasos-')), datos = path.join(dir, 'datos.js'), dec = path.join(dir, 'decisiones.json');
  const guion = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..', 'decisiones.mjs');
  fs.writeFileSync(datos, 'window.PLATAFORMA = ' + JSON.stringify({ rutinas: [{ id: 'taller', nombre: 'El taller', pasos: [{ id: 'pedidos', nombre: 'Mirar los pedidos', ids: ['pedidos-viejos'] }] }] }) + ';');
  const anade = r => execFileSync('node', [guion, 'anadir', '--rutina', r, '-'], { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], input: JSON.stringify({ id: 'd-' + r, titulo: '¿Lo pido?', contexto: 'Falta material', opciones: [{ id: 'a', texto: 'Sí', recomendada: true, porque: 'hace falta' }, { id: 'b', texto: 'No' }] }), env: { ...process.env, PLATAFORMA_DATOS: datos, DECISIONES_FILE: dec } });
  for (const r of ['taller', 'pedidos', 'pedidos-viejos']) anade(r);
  assert.match(fs.readFileSync(dec, 'utf8'), /d-pedidos-viejos/); assert.throws(() => anade('otra'));
  fs.rmSync(dir, { recursive: true });
});
