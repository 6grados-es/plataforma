// «Conectar mi IA» con el Claude Code de verdad de este ordenador (sin cuenta: conectar y comprobar la conexión no la piden).
// En GitHub corre en Windows; aquí: CLAUDE_REAL=1 node --test .github/pruebas/conectar-ia.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { montar, EJEMPLO } from './montar.mjs';

test('conectar mi IA con un Claude de verdad: lo apunta, responde y se quita', { skip: !process.env.CLAUDE_REAL }, async () => {
  const m = montar({ puerto: 4779, datos: EJEMPLO, pantallas: { tareas: true }, buzon: false });
  try { await m.arrancar();
    const e = (await m.pide('/api/mcp')).j; assert.equal(e.hay.claude, true, 'encuentra el programa');
    const r = await m.pide('/api/mcp/conectar', { con: 'claude' }); assert.equal(r.s, 200, r.j.error); assert.deepEqual(r.j.con, ['claude']);
    const f = path.join(m.casa, '.claude.json'), suyo = () => (JSON.parse(fs.readFileSync(f, 'utf8')).mcpServers || {})['mi-plataforma']; assert.equal(suyo().url, m.url + '/mcp');
    const claude = process.platform === 'win32' ? 'claude.exe' : 'claude';
    assert.match(execFileSync(claude, ['mcp', 'list'], { cwd: m.casa, env: { ...process.env, HOME: m.casa, USERPROFILE: m.casa }, encoding: 'utf8', timeout: 60000 }), /mi-plataforma.*Connected/);
    assert.ok((await m.pide('/api/mcp')).j.visto, 'ha entrado');
    assert.equal((await m.pide('/api/mcp/desconectar', {})).j.encendido, false); assert.equal(suyo(), undefined);
  } finally { await m.parar(); }
});
