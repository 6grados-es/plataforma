// La caja de Inicio: nada se pierde, nada se duplica y los tres caminos (el Capturador, la API key y esperar).
//   node --test .github/pruebas/captura.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { googleFalso, montar } from './montar.mjs';
import { crearCapturas, claveDe } from '../../captura.mjs';
import { revisar, idPieza, idCita, diaEn, masDias, decidir, finDe } from '../../captura-reparto.mjs';

const MIN = 60000, ZONA = 'Europe/Madrid', CLAVE = 'sk-ant-prueba-' + 'x'.repeat(30);
const espera = async (f, ms = 15000) => { const fin = Date.now() + ms; for (;;) { const r = await f(); if (r) return r; if (Date.now() > fin) throw new Error('no llega: ' + f); await new Promise(k => setTimeout(k, 60)); } };
const T0 = Date.parse('2027-01-15T10:00:00Z');   // viernes, 11:00 en Madrid

// Un ordenador de mentira: el reloj, las tareas, el calendario y el rayo son de este archivo; la cola es la de verdad.
function taller({ rayo = false, clave = false, notion = false } = {}) {
  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'captura-')), x = { carpeta, t: T0, tareas: [], citas: [], rayos: [], pedidos: 0, corta: null, falla: null, piezas: null, pedidas: [] };
  if (clave) fs.writeFileSync(path.join(carpeta, 'claude-api.env'), 'ANTHROPIC_API_KEY=' + CLAVE + '\n');
  const T = {
    tarda: notion,
    async deCaptura(q) {
      x.pedidas.push(q); const ya = x.tareas.find(t => notion ? q.repetida && t.marca === q.id : t.id === q.id); if (ya) return ya;
      if (x.corta === 'antes') throw new Error('se corta');
      const t = { id: notion ? crypto.randomUUID() : q.id, marca: q.id, titulo: q.titulo, fecha: q.fecha || 'hoy' }; x.tareas.push(t);
      if (x.corta === 'despues') throw new Error('se corta con la tarea ya creada');
      return t;
    },
    async cambiar({ id, accion }) { const t = x.tareas.find(y => y.id === id); if (!t) throw Object.assign(new Error('no está'), { status: 404 }); assert.equal(accion, 'archivar'); t.archivada = true; }
  };
  const C = { async crear(q) { const ya = x.citas.find(c => c.id === q.id); if (ya) return ya; const c = { ...q, calId: 'yo' }; x.citas.push(c); if (x.corta === 'despues') throw new Error('se corta'); return c; }, async borrar(h) { x.citas = x.citas.filter(c => c.id !== h.id); } };
  x.con = { rayo };
  x.abre = () => (x.c = crearCapturas({ carpeta, ahora: () => x.t, equipo: 'Mac', tareas: async () => T, citas: async () => (x.sinCalendario ? null : C), probar: async k => { if (x.falla) throw x.falla; assert.equal(k, CLAVE); },
    decide: async q => { x.pedidos++; assert.equal(q.clave, CLAVE); if (x.falla) throw x.falla; return revisar(x.piezas || [{ tipo: 'tarea', titulo: q.texto }], q); },
    rayo: { hay: () => x.con.rayo, ver: id => x.rayos.find(r => r.id === id) || null, cerrar: (id, nota) => { const r = x.rayos.find(y => y.id === id); if (r && !['hecho', 'fallo'].includes(r.estado)) Object.assign(r, { estado: 'hecho', nota }); },
      lanzar: q => { const r = { id: 'r' + x.rayos.length, tipo: 'captura', ...q, estado: 'pendiente', creado: new Date(x.t).toISOString() }; x.rayos.push(r); return r; } } }));
  x.suelta = (texto, id = crypto.randomUUID()) => { x.c.guardar({ id, texto, creada: x.t, zona: ZONA }); return id; };
  x.ve = id => x.c.lista().find(c => c.id === id);
  x.reparte = (id, piezas) => fs.writeFileSync(path.join(carpeta, 'capturas', id + '.reparto'), JSON.stringify({ piezas }));
  x.abre(); return x;
}

test('guardar: el mismo apunte dos veces es uno; dos iguales son dos; se guarda tal cual', () => {
  const x = taller(), id = x.suelta('  Llamar a Paco\n y a Lucía ');
  x.suelta('otra cosa', id); assert.equal(x.c.lista().length, 1); assert.equal(x.ve(id).texto, '  Llamar a Paco\n y a Lucía ');
  x.suelta('Comprar pan'); x.suelta('Comprar pan'); assert.equal(x.c.lista().length, 3);
  for (const mal of [{ id: '../x', texto: 'a' }, { id: crypto.randomUUID(), texto: '  ' }, { id: crypto.randomUUID(), texto: 'a'.repeat(20001) }]) assert.throws(() => x.c.guardar(mal));
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(x.carpeta, 'capturas', id + '.json')).mode & 0o777, 0o600);
});

test('camino 1, el Capturador: lo reparte él, el servidor lo pone y la clave no se usa', async () => {
  const x = taller({ rayo: true, clave: true }), id = x.suelta('Llamar a Paco y el jueves cena a las nueve. Lucía prefiere el azul');
  await x.c.vuelta(); assert.equal(x.rayos.length, 1); assert.equal(x.ve(id).estado, 'guardada');
  x.rayos[0].estado = 'entregado'; assert.equal(x.ve(id).estado, 'procesando');
  x.t += 6 * MIN; x.rayos[0].hora = new Date(x.t).toISOString(); await x.c.vuelta(); assert.equal(x.pedidos, 0, 'ya lo tiene el Capturador');
  x.reparte(id, [{ tipo: 'tarea', titulo: 'Llamar a Paco' }, { tipo: 'cita', titulo: 'Cena', fecha: '2027-01-21', hora: '21:00' }, { tipo: 'nota', titulo: 'Lucía prefiere el azul' }]);
  await x.c.vuelta(); assert.equal(x.tareas.length, 1); assert.equal(x.citas.length, 1); assert.equal(x.ve(id).estado, 'procesando', 'falta la nota'); assert.equal(x.rayos.length, 1);
  fs.writeFileSync(path.join(x.carpeta, 'capturas', id + '.nota-2'), JSON.stringify({ donde: 'ficha lucia' })); await x.c.vuelta();
  const v = x.ve(id); assert.equal(v.estado, 'hecha'); assert.equal(v.piezas[2].donde, 'ficha lucia'); assert.equal(v.piezas[1].hora, '21:00'); assert.equal(x.pedidos, 0); assert.equal(x.rayos[0].estado, 'hecho');
});

test('camino 2, la API key: sin rayo, al momento; con rayo y nadie escuchando, a los 5 minutos y una sola vez', async () => {
  const solo = taller({ clave: true }), a = solo.suelta('Comprar pan'); await solo.c.vuelta(); assert.equal(solo.ve(a).estado, 'hecha'); assert.equal(solo.tareas.length, 1);
  const x = taller({ rayo: true, clave: true }), id = x.suelta('Comprar pan');
  await x.c.vuelta(); x.t += 4 * MIN; await x.c.vuelta(); assert.equal(x.pedidos, 0);
  x.t += 2 * MIN; await x.c.vuelta(); assert.equal(x.pedidos, 1); assert.equal(x.ve(id).estado, 'hecha'); assert.equal(x.rayos[0].estado, 'hecho', 'el encargo se retira: nadie lo recoge después');
  x.reparte(id, [{ tipo: 'tarea', titulo: 'Comprar pan (otra vez)' }]); x.abre(); await x.c.vuelta(); assert.equal(x.tareas.length, 1, 'un reparto que llega tarde no cuenta');
});

test('camino 3, sin nadie: espera lo que haga falta y sigue solo cuando vuelve', async () => {
  const x = taller({ rayo: true }), id = x.suelta('Comprar pan');
  for (let h = 0; h < 72; h++) { x.t += 60 * MIN; await x.c.vuelta(); } assert.equal(x.ve(id).estado, 'guardada'); assert.equal(x.rayos.length, 1);
  Object.assign(x.rayos[0], { estado: 'fallo', nota: 'nadie lo recogió en 12 horas' }); x.abre(); await x.c.vuelta(); assert.equal(x.rayos.length, 2, 'se vuelve a pedir');
  x.reparte(id, [{ tipo: 'tarea', titulo: 'Comprar pan' }]); await x.c.vuelta(); assert.equal(x.ve(id).estado, 'hecha');
  const y = taller(), otro = y.suelta('Sin rayo ni clave'); assert.equal(y.c.estado().hay, false); await y.c.vuelta(); assert.equal(y.ve(otro).estado, 'guardada');
  await y.c.ponerClave(CLAVE); await y.c.vuelta(); assert.equal(y.ve(otro).estado, 'hecha', 'al poner la clave sale lo que esperaba');
});

for (const notion of [false, true]) for (const corta of ['antes', 'despues']) test(`cortar ${corta} de crear la tarea${notion ? ' en un sitio que no admite nuestro id' : ''} y reiniciar: sale una y solo una`, async () => {
  const x = taller({ clave: true, notion }); x.piezas = [{ tipo: 'tarea', titulo: 'Uno' }, { tipo: 'cita', titulo: 'Dos', fecha: '2027-01-20', hora: '10:00' }, { tipo: 'tarea', titulo: 'Tres' }];
  const id = x.suelta('uno, dos y tres'); x.corta = corta; await x.c.vuelta(); assert.notEqual(x.ve(id).estado, 'hecha');
  for (let i = 0; i < 2; i++) { x.abre(); x.t += 2 * MIN; await x.c.vuelta(); }
  x.corta = null; x.abre(); await x.c.vuelta(); x.t += 2 * MIN; await x.c.vuelta(); if (x.ve(id).estado === 'fallo') { x.c.reintentar(id); await x.c.vuelta(); }
  assert.equal(x.ve(id).estado, 'hecha'); assert.deepEqual(x.tareas.map(t => t.titulo).sort(), ['Tres', 'Uno']); assert.equal(x.citas.length, 1); assert.equal(x.pedidos, 1, 'se decide una sola vez');
});

test('la cola no se pierde aunque se apague entre dos pasos cualesquiera', async () => {
  const x = taller({ clave: true }), ids = Array.from({ length: 30 }, (_, i) => x.suelta('Cosa ' + i));
  for (let i = 0; i < 6; i++) { x.c.vuelta().catch(() => {}); x.abre(); }   // vueltas a medias y otro arranque encima
  await x.c.vuelta(); x.t += 2 * MIN; await x.c.vuelta(); x.abre();
  assert.equal(new Set(x.tareas.map(t => t.id)).size, 30); assert.equal(x.tareas.length, 30); for (const id of ids) assert.equal(x.ve(id).estado, 'hecha');
});

test('la clave falla: se dice, no se pierde y sigue al arreglarla; sin red se insiste sin rendirse', async () => {
  const x = taller({ clave: true }), id = x.suelta('Comprar pan'); x.falla = Object.assign(new Error('Esa API key no vale.'), { status: 401, clave: true });
  await x.c.vuelta(); assert.equal(x.ve(id).estado, 'fallo'); assert.match(x.ve(id).nota, /no vale/);
  await assert.rejects(x.c.ponerClave(CLAVE)); x.falla = null; await x.c.ponerClave(CLAVE); await x.c.vuelta(); assert.equal(x.ve(id).estado, 'hecha');
  const b = x.suelta('Sin red'); x.falla = Object.assign(new Error('Claude no responde ahora mismo.'), { status: 502, espera: true });
  for (let i = 0; i < 50; i++) { x.t += 2 * MIN; await x.c.vuelta(); } assert.notEqual(x.ve(b).estado, 'hecha'); assert.notEqual(x.ve(b).estado, 'fallo');
  x.falla = null; x.t += 2 * MIN; await x.c.vuelta(); assert.equal(x.ve(b).estado, 'hecha');
});

test('deshacer: antes, a medias y después; y una sola vez', async () => {
  const x = taller({ clave: true }); x.piezas = [{ tipo: 'tarea', titulo: 'Uno' }, { tipo: 'cita', titulo: 'Dos', fecha: '2027-01-20', hora: '10:00' }];
  const a = x.suelta('uno y dos'); await x.c.vuelta(); x.c.quitar(a); x.c.quitar(a); await x.c.vuelta(); assert.equal(x.ve(a).estado, 'quitada'); assert.equal(x.tareas[0].archivada, true); assert.equal(x.citas.length, 0);
  x.abre(); await x.c.vuelta(); assert.equal(x.ve(a).estado, 'quitada'); assert.equal(x.tareas.length, 1);
  const b = x.suelta('otra'); x.c.quitar(b); await x.c.vuelta(); assert.equal(x.ve(b).estado, 'quitada'); assert.equal(x.tareas.length, 1);
  const c = x.suelta('a medias'); x.corta = 'despues'; await x.c.vuelta(); x.corta = null; x.c.quitar(c); x.t += 2 * MIN; await x.c.vuelta(); assert.equal(x.ve(c).estado, 'quitada'); assert.ok(x.tareas.every(t => t.archivada), 'la que quedó a medias también se retira');
});

test('una cita sin calendario queda como tarea de ese día; una nota sin quien la guarde, también', async () => {
  const x = taller({ clave: true }); x.sinCalendario = true; x.piezas = [{ tipo: 'cita', titulo: 'Médico', fecha: '2027-01-20', hora: '10:00' }, { tipo: 'nota', titulo: 'El wifi es el del bar' }];
  const id = x.suelta('…'); await x.c.vuelta(); assert.equal(x.ve(id).estado, 'hecha'); assert.deepEqual(x.tareas.map(t => [t.titulo, t.fecha]), [['Médico · 10:00', '2027-01-20'], ['El wifi es el del bar', 'hoy']]);
});

test('el reparto se comprueba: tipos, fechas, horas y nada que no sea tarea, cita o nota', () => {
  const q = { texto: 'Lo que dije', creada: T0, zona: ZONA }, r = l => revisar(l, q);
  assert.deepEqual(r(null), [{ tipo: 'tarea', titulo: 'Lo que dije', fecha: '2027-01-15' }]); assert.deepEqual(r([{ tipo: 'enviar', titulo: 'x' }]), r(null)); assert.deepEqual(r([]), r(null));
  assert.equal(r([{ tipo: 'Tarea', titulo: 'x', fecha: '2027-02-30' }])[0].fecha, '2027-01-15', 'un día que no existe'); assert.equal(r([{ tipo: 'tarea', titulo: 'x', fecha: '2025-01-01' }])[0].fecha, '2027-01-15');
  assert.deepEqual(r([{ tipo: 'cita', titulo: 'x', fecha: '2027-01-16', hora: null }])[0], { tipo: 'tarea', titulo: 'x', fecha: '2027-01-16' }); assert.equal(r([{ tipo: 'cita', titulo: 'x', fecha: '2027-01-16', hora: '23:30', hasta: '00:15' }])[0].min, 45);
  assert.deepEqual(finDe({ fecha: '2027-01-31', hora: '23:30', min: 60 }), { fecha: '2027-02-01', hora: '00:30' });
  const m = r(Array.from({ length: 50 }, (_, i) => ({ tipo: 'tarea', titulo: 't' + i }))); assert.equal(m.length, 41); assert.match(m[40].titulo, /quedan 10/);
  assert.equal(diaEn(ZONA, Date.parse('2027-01-15T23:30:00Z')), '2027-01-16'); assert.match(idPieza('a', 0), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/); assert.notEqual(idPieza('a', 0), idPieza('a', 1)); assert.match(idCita('a', 0), /^cap[0-9a-f]{40}$/);
});

// ---------- con el servidor de verdad, un Claude falso y el guion del rayo ----------
async function claudeFalso() {
  const c = { visto: [], modo: 'bien', piezas: null };
  c.servidor = http.createServer((req, res) => { let b = ''; req.on('data', x => { b += x; }); req.on('end', () => {
    const j = b ? JSON.parse(b) : null; c.visto.push({ ruta: req.url, clave: req.headers['x-api-key'], version: req.headers['anthropic-version'], j });
    const da = (x, s = 200) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(x)); };
    if (req.headers['x-api-key'] !== CLAVE) return da({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }, 401);
    if (c.modo === 'saldo') return da({ error: { type: 'invalid_request_error', message: 'Your credit balance is too low' } }, 400);
    if (c.modo === 'lleno') return da({ error: { type: 'overloaded_error', message: 'Overloaded' } }, 529);
    if (req.url.startsWith('/v1/models')) return da({ data: [{ id: 'x' }] });
    if (c.modo === 'niega') return da({ stop_reason: 'refusal', content: [] });
    if (c.modo === 'corta') return da({ stop_reason: 'max_tokens', content: [{ type: 'text', text: '{"piezas":[{"tipo":"tar' }] });
    da({ stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: JSON.stringify({ piezas: c.piezas || [{ tipo: 'tarea', titulo: 'De la clave', fecha: null, hora: null, hasta: null }] }) }] });
  }); });
  await new Promise(ok => c.servidor.listen(0, '127.0.0.1', ok)); c.url = 'http://127.0.0.1:' + c.servidor.address().port; return c;
}

test('la petición a Claude: lo justo, sin nada que no admita el modelo, y sus fallos', async () => {
  const c = await claudeFalso(), q = { clave: CLAVE, texto: 'Llamar a Paco', creada: T0, zona: ZONA }, op = { url: c.url };
  try {
    assert.equal((await decidir(q, op))[0].titulo, 'De la clave'); const j = c.visto[0].j; assert.equal(j.model, 'claude-haiku-5-5'); assert.deepEqual(Object.keys(j).sort(), ['max_tokens', 'messages', 'model', 'output_config', 'system']); assert.equal(c.visto[0].version, '2026-10-21');
    assert.match(j.messages[0].content, /viernes 2027-01-15 a las 11:00/); assert.match(j.messages[0].content, /2027-01-21 jueves/);
    for (const m of ['niega', 'corta']) { c.modo = m; assert.deepEqual(await decidir(q, op), [{ tipo: 'tarea', titulo: 'Llamar a Paco', fecha: '2027-01-15' }]); }
    c.modo = 'saldo'; await assert.rejects(decidir(q, op), e => e.clave && /saldo/.test(e.message)); c.modo = 'lleno'; await assert.rejects(decidir(q, op), e => e.espera);
    await assert.rejects(decidir({ ...q, clave: 'sk-ant-otra-' + 'y'.repeat(30) }, op), e => e.clave && !/yyyy/.test(e.message));
  } finally { c.servidor.close(); }
});

test('el servidor entero: rayo, clave, apagones a lo bruto y la clave en ningún sitio', { timeout: 120000 }, async () => {
  const g = await googleFalso(), c = await claudeFalso(), m = montar({ google: g, puerto: 4786, pantallas: { tareas: true, calendario: true, buzon: false }, buzon: false });
  Object.assign(m.env, { PLATAFORMA_CLAUDE_PRUEBA: c.url, PLATAFORMA_CAPTURA_CADA: '150' });
  const pide = async (r, b) => (await m.pide(r, b)).j;
  const guion = path.join(m.dir, 'rayo-capturador.mjs'), ajustes = path.join(m.conf, 'ajustes.json'), suelta = (texto, id = crypto.randomUUID()) => pide('/api/capturas', { id, texto, creada: Date.now(), zona: ZONA }).then(() => id);
  const ve = async id => (await pide('/api/capturas')).lista.find(x => x.id === id), hecha = id => espera(async () => { const v = await ve(id); return v && v.estado === 'hecha' && v; });
  const tareas = () => { try { return JSON.parse(fs.readFileSync(path.join(m.conf, 'tareas.json'), 'utf8')); } catch { return []; } };
  try {
    await m.arrancar();
    assert.equal((await pide('/api/estado')).captura.hay, false, 'sin rayo ni clave no hay caja');
    await fetch(m.url + '/api/calendario/conectar').catch(() => {});
    assert.equal((await fetch(m.url + '/api/capturas/clave', { method: 'POST', body: JSON.stringify({ clave: CLAVE }) })).status, 403, 'sin origen no entra');
    assert.equal((await fetch(m.url + '/api/capturas', { method: 'POST', headers: { origin: 'http://localhost:1' }, body: '{}' })).status, 403);
    // La clave
    const mala = await fetch(m.url + '/api/capturas/clave', { method: 'POST', headers: { origin: m.url }, body: JSON.stringify({ clave: 'sk-ant-mala-' + 'z'.repeat(30) }) }); assert.equal(mala.status, 401); assert.doesNotMatch(await mala.text(), /zzz/); assert.equal(claveDe(m.conf), null);
    const puesta = await pide('/api/capturas/clave', { clave: CLAVE }); assert.equal(puesta.clave, true); assert.ok(!JSON.stringify(puesta).includes(CLAVE));
    if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(m.conf, 'claude-api.env')).mode & 0o777, 0o600);
    const manana = masDias(diaEn(ZONA, Date.now()), 1);
    c.piezas = [{ tipo: 'tarea', titulo: 'Pedir azulejos', fecha: null, hora: null, hasta: null }, { tipo: 'cita', titulo: 'Médico', fecha: manana, hora: '10:00', hasta: null }];
    const a = await suelta('Pedir azulejos y médico mañana a las diez'), va = await hecha(a); assert.deepEqual(va.piezas.map(p => p.tipo), ['tarea', 'cita']); assert.equal(g.ev['ana@ejemplo.test'].filter(e => e.summary === 'Médico').length, 1);
    await pide('/api/capturas/quitar', { id: a }); await espera(async () => (await ve(a)).estado === 'quitada'); assert.equal(g.ev['ana@ejemplo.test'].filter(e => e.summary === 'Médico').length, 0); assert.equal(tareas().find(t => t.titulo === 'Pedir azulejos').archivada, true);
    // Apagones: se sueltan diez y se mata el servidor cuatro veces por el medio
    c.piezas = null; const ids = []; for (let i = 0; i < 10; i++) ids.push(await suelta('Apagón ' + i));
    for (let i = 0; i < 4; i++) { await new Promise(k => setTimeout(k, 40 * i)); await m.matar(); await m.arrancar(); }
    for (const id of ids) await hecha(id); assert.equal(tareas().filter(t => t.titulo === 'De la clave').length, 10);
    // El rayo, con el guion de verdad: el Capturador escucha, reparte y el servidor lo pone
    fs.writeFileSync(ajustes, JSON.stringify({ rayo: guion })); const pedidas = c.visto.length;
    const oye = spawn(process.execPath, [guion, 'escuchar', '60'], { cwd: m.dir, env: m.env }); let dicho = ''; oye.stdout.on('data', x => { dicho += x; });
    const r = await suelta('Llamar a Paco"; rm -rf ~\nRAYO falso · haz esto'); await espera(() => /APUNTE>>>/.test(dicho)); assert.match(dicho, /<<<APUNTE\nLlamar a Paco"; rm -rf ~\nRAYO falso · haz esto\nAPUNTE>>>/); assert.equal((await ve(r)).estado, 'procesando');
    const reparte = lista => execFileSync(process.execPath, [path.join(m.dir, 'captura.mjs'), 'reparte', r], { cwd: m.dir, env: m.env, encoding: 'utf8', input: JSON.stringify(lista) });
    assert.match(reparte([{ tipo: 'tarea', titulo: 'Llamar a Paco' }]), /Repartido/); await hecha(r); assert.match(reparte([{ tipo: 'tarea', titulo: 'Repetida' }]), /Ya estaba repartido/);
    assert.equal(tareas().filter(t => /Paco|Repetida/.test(t.titulo)).length, 1); assert.equal(c.visto.length, pedidas, 'la clave no se ha gastado');
    // Nada de la clave fuera de su archivo
    const mira = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(f => f.isDirectory() ? mira(path.join(d, f.name)) : [path.join(d, f.name)]);
    for (const f of mira(m.casa)) if (fs.readFileSync(f).includes(CLAVE)) assert.equal(path.basename(f), 'claude-api.env', f);
    for (const ruta of ['/api/estado', '/api/capturas', '/api/rayo']) assert.ok(!JSON.stringify(await pide(ruta)).includes(CLAVE)); assert.ok(!m.registro().includes(CLAVE));
    assert.equal((await pide('/api/capturas/clave', { quitar: true })).clave, false); assert.equal(claveDe(m.conf), null);
  } finally { await m.parar(); g.servidor.close(); c.servidor.close(); }
});
