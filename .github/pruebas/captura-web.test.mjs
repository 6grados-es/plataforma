// La caja de Inicio en la web: el ordenador y la función de la web se relevan sin perder ni duplicar nada, con los cortes en el peor momento.
//   node --test .github/pruebas/captura-web.test.mjs
// Con PRUEBA_PG=<ruta de @electric-sql/pglite> usa un Postgres de verdad con web/base.sql y web/capturas.sql.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { webFalsa, aparato } from './web-falsa.mjs';
import { cierra, abre } from '../../web-cifra.mjs';
import { crearCapturas } from '../../captura.mjs';
import { crearNube, rpcCapturas } from '../../web-capturas.mjs';
import { crearEnNotion, archivarEnNotion } from '../../notion-captura.mjs';

const RAIZ = path.resolve(import.meta.dirname, '..', '..'), ENC = new TextEncoder(), DEC = new TextDecoder();
const oye = s => new Promise(k => s.listen(0, '127.0.0.1', () => k('http://127.0.0.1:' + s.address().port)));
const lee = q => new Promise(k => { let b = ''; q.on('data', x => b += x); q.on('end', () => k(b ? JSON.parse(b) : null)); });
const sha = t => createHash('sha256').update(t).digest('hex'), CLAVE = 'sk-ant-prueba-' + 'z'.repeat(30), dia = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

const pg = process.env.PRUEBA_PG && (async w => {
  const { PGlite } = await import(pathToFileURL(path.join(process.env.PRUEBA_PG, 'dist', 'index.js')).href), db = new PGlite(), sql = f => fs.readFileSync(path.join(RAIZ, 'web', f), 'utf8');
  await db.exec('create role anon; create role authenticated;');
  await db.exec(sql('base.sql').replaceAll('__CLAVE_WEB_SHA__', sha(w.clave)).replaceAll('__LLAVE_MAC_SHA__', sha(w.llave)).replaceAll('__PERSONA__', w.persona)); await db.exec(sql('capturas.sql'));
  const b = { todo: [], db }, NOMBRES = { mi_web: 'p_clave', mi_web_captura: 'p_clave', mi_web_mac: 'p_llave', mi_web_captura_mac: 'p_llave' };
  b.rpc = async (f, o) => { b.todo.push(JSON.stringify(o.p)); if (!NOMBRES[f]) throw new Error('funcion'); return (await db.query(`select public.${f}($1, $2, $3::jsonb) r`, [o[NOMBRES[f]], o.p_accion, JSON.stringify(o.p)])).rows[0].r; };
  b.envejece = ms => db.exec(`update mi_web_capturas set hasta = hasta - interval '${ms} ms', desde = desde - interval '${ms} ms', cambiada = cambiada - interval '${ms} ms'; update mi_web_puentes set visto = visto - interval '${ms} ms'`);
  return b;
});

// Un mundo entero: la web, un Notion que tarda en enseñar lo nuevo, un Claude, un calendario y el ordenador, que se enciende y se apaga.
async function mundo({ conClave = true } = {}) {
  const w = await webFalsa(pg ? { base: pg } : {}), N = { paginas: [], corta: 0, tarda: 0 }, z = { w, N, citas: [], desfase: 0, reloj: 0, veces: 0, sinSaldo: false };
  const s = http.createServer(async (q, r) => {
    const b = await lee(q), da = (j, e = 200) => { r.writeHead(e, { 'content-type': 'application/json' }); r.end(JSON.stringify(j)); }, t = Date.now() + z.desfase;
    if (q.headers.authorization !== 'Bearer clave-notion') return da({}, 401);
    if (q.url.endsWith('/query')) return da({ results: N.paginas.filter(p => t - p.en >= N.tarda).filter(p => b.filter.and.every(f => f.people ? true : f.title ? (f.title.equals !== undefined ? p.nombre === f.title.equals : p.nombre.includes(f.title.contains)) : f.timestamp ? Math.floor(p.en / 60000) * 60000 >= Date.parse(f.created_time.on_or_after) : f.date ? p.fecha === f.date.equals : f.checkbox ? !p.archivada : true)).map(p => ({ id: p.id, url: p.url, properties: { Nombre: { title: [{ plain_text: p.nombre }] }, Fecha: { date: { start: p.fecha } } } })) });
    if (q.method === 'PATCH') { const p = N.paginas.find(p => q.url.endsWith(p.id)); if (!p) return da({}, 404); p.archivada = b.properties.Archivado.checkbox; return da(p); }
    const p = { id: crypto.randomUUID(), url: 'https://www.notion.so/x', nombre: b.properties.Nombre.title[0].text.content, fecha: b.properties.Fecha.date.start, en: t, archivada: false, dentro: b.children }; N.paginas.push(p);
    if (N.corta) { N.corta--; return q.socket.destroy(); }   // se creó, pero la respuesta no llegó
    da(p);
  }), c = http.createServer(async (q, r) => {
    const b = await lee(q), t = /<apunte>\n([\s\S]*)\n<\/apunte>/.exec(b.messages[0].content)[1]; z.veces++; assert.equal(q.headers['x-api-key'], CLAVE);
    if (z.sinSaldo) { r.writeHead(400, { 'content-type': 'application/json' }); return r.end('{"error":{"message":"Your credit balance is too low"}}'); }
    r.writeHead(200, { 'content-type': 'application/json' }); r.end(JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ piezas: t.split(' y ').map(x => ({ tipo: /cena/.test(x) ? 'cita' : /idea/.test(x) ? 'nota' : 'tarea', titulo: x, fecha: /cena/.test(x) ? dia(5) : null, hora: /cena/.test(x) ? '21:00' : null, hasta: null })) }) }] }));
  });
  Object.assign(process.env, { WEB_PRUEBA_NOTION: await oye(s), WEB_PRUEBA_CLAUDE: await oye(c), WEB_CLAUDE: conClave ? CLAVE : '', WEB_NOTION: conClave ? JSON.stringify({ clave: 'clave-notion', base: 'b', persona: 'p' }) : '' });
  const a = aparato(w, await w.entrar()); await a.entra(); const at = (id, c) => 'captura|' + id + '|' + c;
  const conf = fs.mkdtempSync(path.join(os.tmpdir(), 'captura-web-')); fs.writeFileSync(path.join(conf, 'ajustes.json'), '{}'); w.ajustar(conf, { abierto: true });
  const casa = path.join(conf, 'web'); if (!fs.existsSync(path.join(casa, 'llave.json'))) fs.writeFileSync(path.join(casa, 'llave.json'), JSON.stringify({ url: w.bdUrl, anon: 'anon', llave: w.llave }));
  z.conf = conf; z.a = a;
  z.post = async b => (await a.post('captura', b)).json();
  z.suelta = async (texto, id = crypto.randomUUID()) => { const r = await z.post({ que: 'guardar', id, llave: a.id, x: await cierra(a.llave, ENC.encode(JSON.stringify({ texto, creada: Date.now() + z.desfase + z.reloj, zona: 'Europe/Madrid' })), at(id, 'x')) }); assert.equal(r.fila.id, id); return id; };
  z.reparte = () => z.post({ que: 'repartir' });
  z.fila = async id => { const f = (await z.post({ que: 'lista' })).filas.find(f => f.id === id), o = async c => (f[c] ? JSON.parse(DEC.decode(await abre(a.llave, f[c], at(id, c)))) : null); return { ...f, plan: await o('plan'), hechos: await o('hechos'), nota: await o('nota') }; };
  z.pasa = async ms => { z.desfase += ms; await w.base.envejece(ms); };
  const llama = async (m, r, b) => { const x = await fetch(process.env.WEB_PRUEBA_NOTION + r, { method: m, headers: { authorization: 'Bearer clave-notion' }, body: JSON.stringify(b) }); if (!x.ok) throw Object.assign(new Error('Notion'), { status: x.status }); return x.json(); };
  // El ordenador: el mismo captura.mjs, con su Capturador (que contesta lo que se le diga) y su calendario.
  z.mac = ({ reparto = null, rpc } = {}) => {
    const real = rpcCapturas(casa), nube = crearNube({ casa, rpc: rpc ? rpc(real) : real, ajustes: () => ({}), ahora: () => Date.now() + z.desfase, cada: 0 }), rayos = [];
    const T = { tarda: true, deCaptura: q => crearEnNotion(llama, { base: 'b', persona: 'p' }, { ...q, fecha: q.fecha || dia(0) }), cambiar: ({ id }) => archivarEnNotion(llama, id) };
    const m = crearCapturas({ carpeta: conf, nube, ahora: () => Date.now() + z.desfase, tareas: async () => T, decide: async () => { throw new Error('no toca'); },
      citas: async () => ({ crear: async e => { const ya = z.citas.find(x => x.id === e.id); if (ya) return ya; z.citas.push(e); return e; }, borrar: async h => { z.citas.find(x => x.id === h.id).borrada = true; } }),
      rayo: { hay: () => true, ver: id => rayos.find(r => r.id === id) || null, cerrar: () => {}, lanzar({ captura }) { const r = { id: 'r' + rayos.length, captura, estado: 'pendiente', creado: new Date().toISOString() }; rayos.push(r); if (reparto) fs.writeFileSync(path.join(conf, 'capturas', captura + '.reparto'), JSON.stringify({ piezas: reparto })); return r; } } });
    m.varias = async (n = 5) => { for (let i = 0; i < n; i++) await m.vuelta(); }; m.nube = nube; m.rayos = rayos; return m;
  };
  z.vivas = t => N.paginas.filter(p => p.nombre === t && !p.archivada).length;
  z.fin = () => { for (const k of ['WEB_CLAUDE', 'WEB_NOTION', 'WEB_PRUEBA_NOTION', 'WEB_PRUEBA_CLAUDE']) delete process.env[k]; s.close(); c.close(); s.closeAllConnections(); c.closeAllConnections(); w.cerrar(); fs.rmSync(conf, { recursive: true, force: true }); if (w.base.db) return w.base.db.close(); };
  return z;
}
const con = (nombre, f, o) => test(nombre, async () => { const z = await mundo(o); try { await f(z); } finally { await z.fin(); } });

con('ordenador apagado y con API key: las tareas entran ya; la cita espera y se pone sola al volver', async z => {
  const id = await z.suelta('llamar al gestor y cena con Ana'); await z.reparte(); let f = await z.fila(id);
  assert.equal(z.vivas('llamar al gestor'), 1); assert.equal(f.toca, 'mac'); assert.equal(f.estado, null); assert.equal(z.citas.length, 0);
  await z.reparte(); await z.reparte(); assert.equal(z.veces, 1, 'no se vuelve a pagar'); assert.equal(z.N.paginas.length, 1);
  const m = z.mac(); await m.varias(); f = await z.fila(id); assert.equal(f.estado, 'hecha'); assert.equal(z.citas.length, 1); assert.equal(z.N.paginas.length, 1); assert.equal(m.rayos.length, 0, 'ya estaba repartido');
  assert.equal(m.lista().find(c => c.id === id).estado, 'hecha'); assert.equal(f.en_mac || (await z.fila(id)).en_mac, true);
  assert.ok(z.w.base.todo.length > 5); for (const t of ['gestor', 'Ana', CLAVE, 'clave-notion']) assert.ok(!z.w.base.todo.join('\n').includes(t), 'en claro en la base: ' + t);
});
con('apagado y sin API key: espera lo que haga falta y lo reparte su Capturador al volver', async z => {
  const id = await z.suelta('comprar pan'); await z.reparte(); await z.pasa(5 * 864e5); await z.reparte(); let f = await z.fila(id); assert.equal(f.estado, null); assert.equal(f.quien, null); assert.equal(z.N.paginas.length, 0);
  const m = z.mac({ reparto: [{ tipo: 'tarea', titulo: 'Comprar pan' }] }); await m.varias(); f = await z.fila(id); assert.equal(f.estado, 'hecha'); assert.equal(f.plan.por, 'capturador'); assert.equal(z.vivas('Comprar pan'), 1);
}, { conClave: false });
con('mandado diez veces, repartido por diez a la vez y con el ordenador en medio: una sola tarea', async z => {
  const id = crypto.randomUUID(); await Promise.all(Array.from({ length: 10 }, () => z.suelta('mirar el seguro', id))); const m = z.mac({ reparto: [{ tipo: 'tarea', titulo: 'mirar el seguro' }] });
  await Promise.all([...Array.from({ length: 10 }, () => z.reparte()), m.varias(3), m.varias(3)]); await m.varias(); assert.equal(z.N.paginas.length, 1); assert.equal((await z.fila(id)).estado, 'hecha');
});
con('la web crea la tarea y se corta antes de apuntarlo: el ordenador la encuentra, no la repite', async z => {
  const real = z.w.base.rpc; let mata = false; z.w.base.rpc = (f, o) => { if (mata && f === 'mi_web_captura' && o.p_accion === 'marcar') throw new Error('se corta'); return real(f, o); };
  const id = await z.suelta('pagar el IVA'); let n = 0; z.w.base.rpc = (f, o) => { if (f === 'mi_web_captura' && o.p_accion === 'marcar' && ++n > 1) throw new Error('se corta'); return real(f, o); };
  await z.reparte(); assert.equal(z.N.paginas.length, 1); z.w.base.rpc = real; assert.equal((await z.fila(id)).hechos, null);
  const m = z.mac(); await m.varias(); assert.equal(z.N.paginas.length, 1, 'el turno es de la web todavía'); assert.equal((await z.fila(id)).quien, 'web');
  await z.pasa(170000); await m.varias(); await z.pasa(61000); await m.varias(); assert.equal((await z.fila(id)).estado, 'hecha'); assert.equal(z.N.paginas.length, 1);
});
con('el ordenador la crea y se apaga antes de contarlo: la web la encuentra, no la repite', async z => {
  const id = await z.suelta('renovar el dominio'); let corta = false; const m = z.mac({ reparto: [{ tipo: 'tarea', titulo: 'renovar el dominio' }], rpc: real => async (a, p) => { if (corta) throw new Error('sin red'); return real(a, p); } });
  await m.vuelta(); await m.vuelta().catch(() => {}); corta = true; for (let i = 0; i < 3; i++) await m.vuelta(); assert.equal(z.N.paginas.length, 1); assert.notEqual((await z.fila(id)).estado, 'hecha');
  await z.reparte(); assert.equal((await z.fila(id)).quien, 'mac'); await z.pasa(250000); await z.reparte(); assert.equal((await z.fila(id)).estado, 'hecha'); assert.equal(z.N.paginas.length, 1);
  corta = false; await m.varias(); assert.equal(m.lista()[0].estado, 'hecha'); assert.equal(z.N.paginas.length, 1);
});
con('Notion la crea y no contesta: se deja un minuto, se busca y no se repite, aunque tarde en enseñarla', async z => {
  z.N.corta = 1; z.N.tarda = 40000; const id = await z.suelta('pedir cita en el taller'); await z.reparte(); let f = await z.fila(id); assert.equal(f.estado, null); assert.equal(f.parada, false); assert.equal(z.N.paginas.length, 1);
  await z.reparte(); assert.equal(z.N.paginas.length, 1, 'no insiste al momento'); await z.pasa(71000); await z.reparte(); f = await z.fila(id); assert.equal(f.estado, 'hecha'); assert.equal(z.N.paginas.length, 1); assert.equal(f.hechos[0].id, z.N.paginas[0].id);
});
con('dos cosas con el mismo nombre en un apunte, con un corte en medio, son dos', async z => {
  z.N.corta = 1; const id = await z.suelta('llamar a Marta y llamar a Marta'); await z.reparte(); await z.pasa(71000); await z.reparte(); assert.equal((await z.fila(id)).estado, 'hecha'); assert.equal(z.vivas('llamar a Marta'), 2);
});
con('deshacer con el ordenador apagado: la tarea se retira ya y la cita cuando vuelva; y desde el ordenador, lo mismo', async z => {
  const m = z.mac(), id = await z.suelta('revisar el contrato y cena con Luis'); await m.varias(1); await z.pasa(400000); await z.reparte(); await m.varias(); assert.equal((await z.fila(id)).estado, 'hecha'); assert.equal(z.citas.length, 1);
  await z.pasa(30000); await z.post({ que: 'quitar', id }); await z.reparte(); assert.equal(z.vivas('revisar el contrato'), 0); let f = await z.fila(id); assert.equal(f.estado, null); assert.equal(f.toca, 'mac'); assert.ok(!z.citas[0].borrada);
  await m.varias(); assert.equal((await z.fila(id)).estado, 'quitada'); assert.equal(z.citas[0].borrada, true); assert.equal(m.lista().find(c => c.id === id).estado, 'quitada');
  const b = await z.suelta('comprar tinta'); await z.reparte(); await m.varias(); m.quitar(b); await new Promise(k => setTimeout(k, 200)); await m.varias(); assert.equal(z.vivas('comprar tinta'), 0); assert.equal((await z.fila(b)).estado, 'quitada');
});
con('deshacer justo mientras la web la reparte: no se pierde, y la tarea no se queda', async z => {
  const real = z.w.base.rpc, id = await z.suelta('vender la moto'); let n = 0;
  z.w.base.rpc = async (f, o) => { if (f === 'mi_web_captura' && o.p_accion === 'marcar' && ++n === 2) await z.post({ que: 'quitar', id }); return real(f, o); };   // con la tarea ya creada
  await z.reparte(); z.w.base.rpc = real; assert.equal(z.N.paginas.length, 1); await z.pasa(30000); await z.reparte(); assert.equal((await z.fila(id)).estado, 'quitada'); assert.equal(z.vivas('vender la moto'), 0);
});
con('con el reloj del móvil adelantado diez minutos, un corte tampoco la repite', async z => {
  z.reloj = 600000; z.N.corta = 1; const id = await z.suelta('sacar al perro'); await z.reparte(); await z.pasa(71000); await z.reparte(); assert.equal((await z.fila(id)).estado, 'hecha'); assert.equal(z.N.paginas.length, 1);
});
con('sin saldo se para y se dice, sin gastar más; «Reintentar» lo arregla', async z => {
  z.sinSaldo = true; const id = await z.suelta('mirar vuelos'); await z.reparte(); await z.reparte(); let f = await z.fila(id); assert.equal(f.parada, true); assert.match(f.nota, /saldo/); assert.equal(z.veces, 1); assert.equal(f.estado, null);
  z.sinSaldo = false; await z.post({ que: 'otra', id }); await z.pasa(71000); await z.reparte(); f = await z.fila(id); assert.equal(f.estado, 'hecha'); assert.equal(f.parada, false);
});
con('con la llave de la web cambiada, lo que quedó sin recoger no se pierde', async z => {
  const id = await z.suelta('devolver el libro'), ap = path.join(z.conf, 'web', 'aparatos', z.a.id + '.json'); fs.mkdirSync(path.join(z.conf, 'web', 'llaves-viejas')); fs.renameSync(ap, path.join(z.conf, 'web', 'llaves-viejas', z.a.id + '.json'));
  const m = z.mac({ reparto: [{ tipo: 'tarea', titulo: 'devolver el libro' }] }); await m.varias(); assert.equal((await z.fila(id)).estado, 'hecha'); assert.equal(z.vivas('devolver el libro'), 1);
}, { conClave: false });
con('la función: nada raro pasa, y lo de otra persona no existe', async z => {
  const id = await z.suelta('hola'); for (const b of [{}, { que: 'borrar', id }, { que: 'guardar', id: 'x', llave: z.a.id, x: 'x'.repeat(30) }, { que: 'guardar', id, llave: 'ap-1', x: 'x'.repeat(30) }, { que: 'quitar', id: "' or 1=1" }]) assert.equal((await z.a.post('captura', b)).status, 400, JSON.stringify(b));
  assert.equal((await z.a.post('captura', { que: 'lista' }, { origin: 'https://otra.test' })).status, 403); assert.equal((await z.a.post('captura', { que: 'lista' }, { cookie: '' })).status, 401);
  assert.equal((await z.post({ que: 'quitar', id: crypto.randomUUID() })).fila, null); const t = JSON.stringify(await z.post({ que: 'lista' })); assert.ok(!t.includes(CLAVE) && !/clave-notion|"turno"|"persona"/.test(t));
  await assert.rejects(async () => { await z.w.base.rpc('mi_web_captura', { p_clave: 'otra', p_accion: 'lista', p: { persona: 'ana' } }); }); await assert.rejects(async () => { await z.w.base.rpc('mi_web_captura_mac', { p_llave: 'otra', p_accion: 'sincronizar', p: { turno: id } }); });
});
test('la API key llega oculta a Vercel, se vuelve a publicar lo mismo y no sale en ningún aviso', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'captura-vercel-')), vistas = []; let caido = false; fs.writeFileSync(path.join(dir, 'claves.env'), 'export VERCEL_TOKEN="tk-prueba"\n');
  const s = http.createServer(async (q, r) => { const b = await lee(q); vistas.push([q.method, q.url, b]); assert.equal(q.headers.authorization, 'Bearer tk-prueba'); r.writeHead(caido ? 500 : 200, { 'content-type': 'application/json' }); r.end(JSON.stringify(/v6/.test(q.url) ? { deployments: [{ uid: 'dpl_1', name: 'mi-web' }] } : /env\?/.test(q.url) && q.method === 'GET' ? { envs: [{ id: 'e1', key: 'WEB_CLAUDE' }, { id: 'e2', key: 'WEB_NOTION' }, { id: 'e3', key: 'WEB_SESION' }] } : {})); }), api = await oye(s);
  process.env.NOTION_TOKEN = 'clave-notion';
  try {
    const n = crearNube({ casa: dir, rpc: async () => ({ filas: [] }), api, ajustes: () => ({ web: { vercel: { proyecto: 'prj_1', equipo: 'team_1', claves: path.join(dir, 'claves.env') } }, tareas_notion: { base: 'b', persona: 'p' } }) });
    const aviso = await n.clave(CLAVE); assert.match(aviso, /en un minuto/); assert.ok(!aviso.includes(CLAVE)); const e = vistas.filter(v => /env/.test(v[1])); assert.deepEqual(e.map(v => [v[2].key, v[2].type]), [['WEB_CLAUDE', 'sensitive'], ['WEB_NOTION', 'sensitive']]); assert.ok(vistas.every(v => /teamId=team_1/.test(v[1]) && !v[1].includes(CLAVE))); assert.equal(vistas.at(-1)[2].deploymentId, 'dpl_1');
    vistas.length = 0; await n.clave(null); assert.deepEqual(vistas.filter(v => v[0] === 'DELETE').map(v => v[1].split('?')[0]), ['/v9/projects/prj_1/env/e1', '/v9/projects/prj_1/env/e2'], 'solo las suyas');
    caido = true; assert.match(await n.clave(CLAVE), /no se ha podido/);
    assert.match(await crearNube({ casa: dir, rpc: async () => ({}), ajustes: () => ({ web: {} }) }).clave(CLAVE), /web\.vercel/);
  } finally { delete process.env.NOTION_TOKEN; s.close(); s.closeAllConnections(); fs.rmSync(dir, { recursive: true, force: true }); }
});
