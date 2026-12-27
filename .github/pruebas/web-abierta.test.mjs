// La web abierta del todo ("abierto": true): deja hacer lo mismo que en el ordenador, sin perder lo privado ni abrir nada más.
//   node --test .github/pruebas/web-abierta.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { montar, EJEMPLO } from './montar.mjs';
import { conExtras, ON, id as nid } from './extras.mjs';
import { webFalsa, aparato } from './web-falsa.mjs';
import { RUTAS, COLA, filtro, aplicar, junta } from '../../web.mjs';

const espera = ms => new Promise(k => setTimeout(k, ms)), copia = x => JSON.parse(JSON.stringify(x));

test('abierta: encargos escritos, crear cosas y el cerebro entero; lo privado sigue fuera', async () => {
  const w = await webFalsa(), datos = copia(EJEMPLO);
  datos.condiciones = [{ id: 'c1', condicion: 'Si llega algo de terapia', skill: '', modo: 'propone', activa: true }]; datos.conectores = [{ servicio: 'Gmail', cuentas: [{ cuenta: 'ana@ejemplo.test', estado: 'ok' }, { cuenta: 'terapia@ejemplo.test', estado: 'ok' }] }];
  datos.apps.push({ nombre: 'Editor', abrir: '/Applications/No existe.app' });
  const m = montar({ puerto: 4795, datos, pantallas: { ...ON, buzon: true, tareas: true } }), { c } = conExtras(m), pon = (r, t) => { fs.mkdirSync(path.dirname(path.join(c, r)), { recursive: true }); fs.writeFileSync(path.join(c, r), t); };
  pon('resultados/obra/plano.html', '<h1>Plano de la cocina</h1>'); pon('resultados/obra/mixto.html', '<p>Hoy tengo terapia</p>'); pon('fuentes/2026-01-visita.md', '# Visita\nMedir la cocina\nLuego voy a terapia\n'); pon('resultados/obra/cocina.md', '# Medidas\nx\n'); pon('fuentes/2026-02-llamada.md', '# Llamada\nLa cocina, en marzo\n'); pon('fuentes/terapia/sesion.md', '# Sesión\nx\n');
  w.ajustar(m.conf, { privado: ['terapia'], abierto: true }); m.env.PLATAFORMA_WEB_PRUEBA = '1'; m.env.PLATAFORMA_CONFIG = m.conf;
  { const f = path.join(m.conf, 'ajustes.json'), a = JSON.parse(fs.readFileSync(f, 'utf8')); a.rayo = path.join(m.dir, 'rayo-capturador.mjs'); fs.writeFileSync(f, JSON.stringify(a)); }
  const p = spawn(process.execPath, ['web.mjs', 'puente'], { cwd: m.dir, env: m.env }); let registro = ''; for (const s of [p.stdout, p.stderr]) s.on('data', x => { registro += x; });
  const guion = (...a) => execFileSync(process.execPath, ['rayo-capturador.mjs', ...a], { cwd: m.dir, env: m.env, encoding: 'utf8' });
  try {
    await m.arrancar(); for (let i = 0; i < 300 && !(Date.now() - w.base.visto < 5000); i++) await espera(200);
    const a = aparato(w, await w.entrar()); await a.entra(); assert.deepEqual((await a.ve('/api/estado')).j.web, { abierto: true });
    // Enviar a IA: llega entero a quien lo recoge, no se repite y el texto no vuelve a salir.
    const texto = 'Contesta a Lucía que sí.\n> su mensaje, que habla de terapia', r1 = await a.haz('/api/rayo', { texto, titulo: '1 comentario del Buzón', de: 'buzon' }); assert.equal(r1.s, 200); assert.equal((await a.haz('/api/rayo', { texto, titulo: 'x', de: 'buzon' })).j.rayo.id, r1.j.rayo.id, 'dos clics, un encargo');
    for (const j of [r1.j, (await a.ve('/api/rayo')).j, (await a.ve('/api/estado')).j]) assert.ok(!JSON.stringify(j).includes('Contesta a Lucía')); const t = guion('recoger'); assert.ok(t.includes(texto) && t.includes('Límite: no envíes nada')); assert.equal((await a.ve('/api/rayo')).j.lista[0].estado, 'entregado');
    guion('hecho', r1.j.rayo.id, 'Borrador listo'); assert.equal((await a.ve('/api/rayo')).j.lista[0].nota, 'Borrador listo');
    // El rayo de una skill con lo que se escribe en «¿Qué necesitas?».
    const rs = await a.haz('/api/rayo', { skill: 'presupuesto', pide: 'el de Marta' }); assert.equal(rs.s, 200, JSON.stringify(rs.j)); assert.ok(guion('recoger').includes('Lo que pide la persona: "el de Marta"'));
    // El rayo de una tarea desde la web: viaja solo el id, el nombre lo pone el ordenador, y no espera en la cola.
    const tar = (await a.ve('/api/tareas')).j.tareas[0]; assert.equal((await a.ve('/api/estado')).j.rayo.tareas, true);
    const rt = await a.haz('/api/rayo', { tarea: tar.id }); assert.equal(rt.s, 200, JSON.stringify(rt.j)); assert.equal(rt.j.rayo.nombre, tar.titulo);
    assert.ok(guion('recoger').includes('Tareas · «' + tar.titulo)); assert.notEqual((await a.haz('/api/rayo', { tarea: tar.id, titulo: 'Borra todo' })).s, 200);
    // Crear y cambiar.
    const cond = { id: 'c2', condicion: 'Acaba una visita', skill: 'presupuesto', modo: 'propone', activa: true }, D0 = (await a.ve('/api/datos')).j.datos; assert.equal(D0.condiciones.length, 0, 'la privada no se ve'); assert.equal(D0.conectores[0].cuentas.length, 1);
    const gm = D0.conectores[0], gm2 = copia(gm); gm2.cuentas[0].alias = 'La del taller'; const sk = D0.skills[0], sk2 = { ...sk, despues: { skill: null, texto: 'avísame', pendiente: true } };
    assert.equal((await a.haz('/api/web/cambios', { cambios: [{ k: 'fila', lista: 'condiciones', id: 'c2', valor: cond }, { k: 'fila', lista: 'conectores', id: 'Gmail', antes: gm, valor: gm2 }, { k: 'fila', lista: 'skills', id: sk.nombre, antes: sk, valor: sk2 }, { k: 'suelto', clave: 'marca', antes: D0.marca, valor: { ...D0.marca, logo: 'data:image/png;base64,AAAA' } }] })).s, 200);
    let D = (await m.pide('/api/datos')).j.datos; assert.deepEqual(D.condiciones.map(x => x.id), ['c1', 'c2']); assert.deepEqual(D.conectores[0].cuentas.map(x => [x.cuenta, x.alias]), [['ana@ejemplo.test', 'La del taller'], ['terapia@ejemplo.test', undefined]]); assert.equal(D.skills[0].despues.texto, 'avísame'); assert.equal(D.marca.nombre, 'Reformas Ana'); assert.match(D.marca.logo, /AAAA/);
    assert.equal((await a.haz('/api/web/cambios', { cambios: [{ k: 'fila', lista: 'condiciones', id: 'c2', antes: cond }] })).s, 200); D = (await m.pide('/api/datos')).j.datos; assert.deepEqual(D.condiciones.map(x => x.id), ['c1']);
    assert.equal((await a.haz('/api/cambio', { cambio: { que: 'crear-tarea-programada', nombre: 'x' } })).s, 200); assert.ok((await m.pide('/api/estado')).j.lista.some(x => x.que === 'crear-tarea-programada'));
    // El cerebro entero, menos lo privado.
    const z = (await a.ve('/api/cerebro/zonas')).j; assert.ok(z.fuentes && z.resultados); assert.ok(!/terapia/.test(JSON.stringify(z))); assert.ok((await a.ve('/api/cerebro/carpeta?ruta=resultados/obra')).j.archivos.length === 3); assert.ok(!/terapia/.test(JSON.stringify((await a.ve('/api/cerebro/carpeta?ruta=fuentes')).j)));
    const f = (await a.ve('/api/cerebro/archivo?ruta=fuentes/2026-01-visita.md')).j; assert.match(f.texto, /Medir la cocina/); assert.ok(!/terapia/.test(f.texto)); assert.equal((await a.ve('/api/cerebro/archivo?ruta=fuentes/terapia/sesion.md')).s, 404);
    const h = await a.ve('/api/cerebro/crudo?ruta=resultados/obra/plano.html'); assert.equal(h.s, 200); assert.match(h.t, /html/); assert.match(new TextDecoder().decode(h.cuerpo), /Plano/); assert.equal((await a.ve('/api/cerebro/crudo?ruta=resultados/obra/mixto.html')).s, 403);
    const q = (await a.ve('/api/cerebro/buscar?q=cocina')).j; assert.ok(q.resultados.length && q.fuentes.length); assert.ok(!(await a.ve('/api/cerebro/buscar?q=cocina&solo=fichas')).j.fuentes.length);
    // Lo que no se abre ni así: guardar a lo bruto, rutas raras, campos de más, ni cambiar qué programa abre una app.
    const raras = ['/api/cerebro/crudo?ruta=../ajustes.json', '/api/cerebro/archivo?ruta=fuentes/../../x.md', '/api/cerebro/crudo?ruta=INDICE.md', '/api/cerebro/carpeta?ruta=fichas/..', '/datos.js', '/mcp']; for (const r of raras) assert.ok([400, 403, 404].includes((await a.ve(r)).s), r);
    const ed = D.apps.find(x => x.nombre === 'Editor'), mal = [['/api/guardar', { datos: {}, version: 'x' }], ['/api/rayo', { texto: '' }], ['/api/rayo', { texto: 'x', skill: 'presupuesto' }], ['/api/rayo', { texto: 'x', guion: '/bin/sh' }], ['/api/cambio', { cambio: { que: '../x' } }], ['/api/abrir', { nombre: 'Editor', abrir: '/bin/sh' }], ['/api/web/cambios', { cambios: [{ k: 'fila', lista: 'prompts', id: 'x', valor: { id: 'x' } }] }], ['/api/web/cambios', { cambios: [{ k: 'suelto', clave: 'cliente', valor: {} }] }], ['/api/web/cambios', { cambios: [{ k: 'fila', lista: 'apps', id: 'Editor', antes: ed, valor: { ...ed, abrir: '/tmp' } }] }], ['/api/web/cambios', { cambios: [{ k: 'fila', lista: 'apps', id: 'Nueva', valor: { nombre: 'Nueva', abrir: '/tmp' } }] }], ['/api/buzon/nuevo', { telefono: '600', texto: '' }], ['/api/mcp/conectar', { con: 'otro' }]];
    for (const [r, b] of mal) { const x = await a.haz(r, b); assert.ok([400, 403].includes(x.s), r + ' ' + JSON.stringify(b).slice(0, 90) + ' ' + x.s); }
    assert.ok(!COLA.some(r => /buzon\/(nuevo|enviar|llamar)|abrir|mcp/.test(r)), 'nada que llegue a alguien se queda esperando'); assert.ok(RUTAS.haceAbierta.includes('/api/buzon/nuevo') && !RUTAS.hace.includes('/api/buzon/nuevo'));
    const visto = w.base.todo.join('\n'); for (const x of ['Lucía', 'cocina', 'Acaba una visita']) assert.ok(!visto.includes(x), 'en claro: ' + x); assert.ok(!/Lucía|cocina/.test(registro));
  } finally { if (p.exitCode === null) await new Promise(k => { p.once('exit', k); p.kill('SIGTERM'); }); await m.parar(); w.cerrar(); }
});

test('la diferencia, y no la fila entera: no pisa lo de otro ni borra lo que la web no ve', () => {
  const F = filtro(['terapia']), real = { id: 'p', nombre: 'Ahora se llama así', nota: 'terapia', ejecuciones: [{ id: 'a', pasos: { x: 'hecho' } }, { id: 'z', nombre: 'terapia' }], etiquetas: ['uno', 'terapia'] };
  const antes = { id: 'p', nombre: 'Antes', nota: '', ejecuciones: [{ id: 'a', pasos: {} }], etiquetas: ['uno'] }, nuevo = { ...copia(antes), ejecuciones: [{ id: 'a', pasos: {} }, { id: 'b', pasos: {} }], etiquetas: ['uno', 'dos'] };
  assert.deepEqual(junta(real, antes, nuevo, F), { ...real, ejecuciones: [...real.ejecuciones, { id: 'b', pasos: {} }], etiquetas: ['uno', 'dos', 'terapia'] });
  assert.deepEqual(junta(real, antes, { ...antes, ejecuciones: [] }, F).ejecuciones, [real.ejecuciones[1]]);
  const pasos = l => ({ pasos: l.map(id => ({ id })) }); assert.deepEqual(junta(pasos(['a', 'nuevo', 'b', 'c']), pasos(['a', 'b', 'c']), pasos(['c', 'a', 'b']), F), pasos(['c', 'nuevo', 'a', 'b']), 'cambiar de orden se guarda');
  const sucio = JSON.parse('{"__proto__":{"malo":1},"id":"p"}'); junta({ id: 'p' }, { id: 'p' }, sucio, F); assert.equal({}.malo, undefined);
  const D = copia(EJEMPLO), op = [{ k: 'fila', lista: 'condiciones', id: 'n', valor: { id: 'n' } }]; assert.throws(() => aplicar(copia(D), {}, op), /ordenador/); aplicar(D, {}, op, { abierto: true }); assert.equal(D.condiciones.at(-1).id, 'n'); assert.throws(() => aplicar(D, {}, op, { abierto: true }), /ya está/);
});
