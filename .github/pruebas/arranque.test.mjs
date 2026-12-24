// Una copia de prueba no apaga la plataforma de verdad. Con un `launchctl` falso: aquí nunca se toca el de este Mac.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('arranque: solo toca el servicio de su propia carpeta', { skip: process.platform !== 'darwin' }, () => {
  const casa = fs.mkdtempSync(path.join(os.tmpdir(), 'plataforma-prueba-')), bin = path.join(casa, 'bin'), log = path.join(casa, 'log');
  const mio = path.join(casa, 'Library/LaunchAgents/es.6grados.plataforma.plist'), web = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../servidor.mjs');
  fs.mkdirSync(bin);
  const corre = (orden, cargado) => {
    fs.writeFileSync(log, ''); fs.writeFileSync(path.join(bin, 'launchctl'), `#!/bin/sh\necho "$1" >> "${log}"\n[ "$1" = print ] && { ${cargado ? `printf '\\tpath = ${cargado}\\n'` : 'exit 113'}; }\nexit 0\n`, { mode: 0o755 });
    const r = spawnSync(process.execPath, [web, orden], { env: { ...process.env, HOME: casa, PLATAFORMA_CONFIG: path.join(casa, 'c'), PATH: bin + ':/usr/bin:/bin' }, encoding: 'utf8', timeout: 20000 });
    return [r.status, fs.readFileSync(log, 'utf8').trim().split('\n').join(' ')];
  };
  try {
    for (const o of ['arranque', 'quitar-arranque']) assert.deepEqual(corre(o, '/Users/otra/Library/LaunchAgents/es.6grados.plataforma.plist'), [1, 'print'], o + ' no toca la de otra carpeta');
    assert.equal(fs.existsSync(mio), false);
    assert.deepEqual(corre('arranque', ''), [0, 'print bootout bootstrap']); assert.ok(fs.existsSync(mio));
    assert.deepEqual(corre('arranque', mio), [0, 'print bootout bootstrap'], 'la suya sí se vuelve a poner');
    assert.deepEqual(corre('quitar-arranque', mio), [0, 'print bootout']); assert.equal(fs.existsSync(mio), false);
  } finally { fs.rmSync(casa, { recursive: true, force: true }); }
});
