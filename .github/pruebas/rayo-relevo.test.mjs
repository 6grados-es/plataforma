// La copia vieja del guion del rayo (la que dejaba el prompt en la carpeta de ajustes) pasa a llamar al de la plataforma y su escucha
// se cierra: node --test .github/pruebas/rayo-relevo.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { montar } from './montar.mjs';

const hasta = async (f, ms = 15000) => { const fin = Date.now() + ms; let x; while (Date.now() < fin) { x = await f(); if (x) return x; await new Promise(ok => setTimeout(ok, 200)); } return x; };

test('el rayo: la copia vieja del guion pasa a llamar al de la carpeta y se cierra su escucha', async () => {
  const m = montar({ puerto: 4778, pantallas: { tareas: true } }), copia = path.join(m.conf, 'rayo-capturador.mjs'), vivo = path.join(m.conf, 'rayo-vivo.json');
  // Como la de antes: «escuchar» apunta su número y «siguiente» lo pisa.
  const vieja = "// El rayo de tu plataforma: lo que pulsas llega a tu chat Capturador, que lo hace con tu suscripción.\nimport fs from 'node:fs';\nconst v = new URL('./rayo-vivo.json', import.meta.url);\n" +
    "if (process.argv[2] === 'escuchar') { fs.writeFileSync(v, JSON.stringify({ pid: process.pid })); setInterval(() => {}, 1000); }\nelse if (process.argv[2] === 'siguiente') { fs.writeFileSync(v, JSON.stringify({ visto: new Date().toISOString() })); console.log('NADA'); }\nelse console.log('con la herramienta null');\n";
  const escuchas = [];
  const escuchaVieja = async () => {
    fs.rmSync(vivo, { force: true }); fs.writeFileSync(copia, vieja);
    const p = spawn(process.execPath, [copia, 'escuchar'], { env: m.env, stdio: 'ignore' }); escuchas.push(p);
    assert.ok(await hasta(() => fs.existsSync(vivo)), 'la escucha vieja está en marcha'); m.orden(copia, 'siguiente');
    return () => hasta(() => p.exitCode !== null || p.signalCode !== null, 200000);
  };
  const relevada = () => { assert.match(fs.readFileSync(copia, 'utf8'), /^\/\/ Relevo del rayo:/); assert.equal(fs.readFileSync(copia + '.antes', 'utf8'), vieja); };
  try {
    // ajustes ya apunta al guion de la carpeta, pero las reglas de la persona siguen usando la copia
    fs.writeFileSync(path.join(m.conf, 'ajustes.json'), JSON.stringify({ rayo: path.join(m.dir, 'rayo-capturador.mjs') }));
    let cerrada = await escuchaVieja(); m.orden('servidor.mjs', 'relevar-rayo'); relevada();   // al poner al día, con la plataforma cerrada
    assert.ok(await cerrada(), 'la escucha vieja se cierra');
    cerrada = await escuchaVieja(); await m.arrancar(); relevada();   // y también al arrancar
    assert.ok(await cerrada(), 'la escucha vieja se cierra');
    fs.rmSync(vivo, { force: true });   // nadie atento: así «lanzar» deja su nota y no se pisa con la entrega
    const t = (await m.pide('/api/tareas/nueva', { titulo: 'Pedir azulejos' })).j.tarea; await m.pide('/api/rayo', { tarea: t.id });
    assert.ok(await hasta(async () => (await m.pide('/api/rayo')).j.lista.at(-1).nota));
    const encargo = m.orden(copia, 'siguiente');   // la orden de sus reglas de siempre, con la ruta de la copia
    assert.match(encargo, /Tareas · «Pedir azulejos»/); assert.ok(encargo.includes('tareas.mjs" hecha ' + t.id)); assert.ok(!/null/.test(encargo));
    // Lo que miraban las reglas y el puente de la copia anterior: «Al empezar … cogido», el campo «cogido» y quién está atento.
    const id = (await m.pide('/api/rayo')).j.lista.at(-1).id; assert.ok(encargo.includes('cogido ' + id));
    m.orden(copia, 'cogido', id); const x = (await m.pide('/api/rayo')).j.lista.at(-1); assert.equal(x.estado, 'en marcha'); assert.equal(x.cogido, true);
    fs.rmSync(vivo, { force: true }); const nueva = spawn(process.execPath, [copia, 'escuchar'], { env: m.env, stdio: 'ignore' }); escuchas.push(nueva);
    const pidVisto = () => { try { return JSON.parse(fs.readFileSync(vivo, 'utf8')).pid; } catch { return 0; } };
    assert.ok(await hasta(() => pidVisto() === nueva.pid), 'la escucha apunta que está atenta'); m.orden(copia, 'siguiente');
    assert.equal(pidVisto(), nueva.pid, '«siguiente» no borra a quien escucha'); nueva.kill();
    fs.writeFileSync(path.join(m.conf, 'rayos.json'), JSON.stringify([{ id: 'viejo', tipo: 'skill', skill: 'presupuesto', nombre: 'x', estado: 'pendiente', creado: new Date(Date.now() - 13 * 3600000).toISOString() }]));
    assert.equal(m.orden(copia, 'siguiente').trim(), 'NADA', 'lo de hace medio día no se hace solo');
    // Un puente propio que escribe el encargo a mano mete la nota del móvil en «paso»: no se pierde.
    fs.writeFileSync(path.join(m.conf, 'rayos.json'), JSON.stringify([{ id: 'mov-1', tipo: 'skill', skill: 'presupuesto', nombre: 'x', paso: 'Nota escrita en el móvil: para el viernes', estado: 'pendiente', creado: new Date().toISOString() }]));
    assert.match(m.orden(copia, 'siguiente'), /Lo que pide la persona: "Nota escrita en el móvil: para el viernes"/);
  } finally { for (const p of escuchas) p.kill(); await m.parar(); } });
