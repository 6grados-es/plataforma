// «arranque» en un Windows de verdad: la tarea queda puesta y su orden, letra por letra, deja la web en marcha. Solo en el Windows prestado de GitHub.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..'), PUERTO = 4795;
const ps = o => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '[Console]::OutputEncoding=[Text.Encoding]::UTF8; ' + o], { encoding: 'utf8' }).trim();
const viva = async (seg = 0) => { for (let i = 0; ; i++) { try { return (await (await fetch(`http://127.0.0.1:${PUERTO}/api/estado`)).json()).carpeta; } catch {} if (i >= seg) return null; await new Promise(s => setTimeout(s, 1000)); } };
const apagar = () => ps(`Get-NetTCPConnection -LocalPort ${PUERTO} -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }; exit 0`);

test('arranque en Windows', { skip: process.platform !== 'win32' || !process.env.CI }, async () => {
  const base = path.join(os.homedir(), "María José O'Neill"), web = path.join(base, 'OneDrive - Una empresa de nombre bastante largo', 'Documentos de trabajo', 'Plataforma');
  fs.mkdirSync(web, { recursive: true });
  for (const n of fs.readdirSync(RAIZ)) if (!/^\.git$/.test(n)) fs.cpSync(path.join(RAIZ, n), path.join(web, n), { recursive: true });
  // PSExecutionPolicyPreference: un Windows de casa viene con los guiones restringidos.
  const env = { ...process.env, PLATAFORMA_PUERTO: String(PUERTO), PLATAFORMA_CONFIG: path.join(base, 'config'), PSExecutionPolicyPreference: 'Restricted' };
  const corre = orden => { const r = spawnSync(process.execPath, ['servidor.mjs', orden], { cwd: web, env, encoding: 'utf8', timeout: 120000 }); return [r.status, r.stdout + r.stderr]; };
  const accion = () => ps("(Get-ScheduledTask 'Plataforma 6 Grados').Actions[0].Arguments");
  try {
    const [cod, dice] = corre('arranque'); assert.equal(cod, 0, dice); assert.match(dice, /✔ En marcha/); assert.match(await viva(), /Plataforma$/);
    const a = accion(); assert.ok(a.length > 261, 'más larga de lo que admite schtasks: ' + a.length);
    assert.equal(ps("$s=(Get-ScheduledTask 'Plataforma 6 Grados').Settings; [string]$s.DisallowStartIfOnBatteries+$s.StopIfGoingOnBatteries"), 'FalseFalse', 'también con batería');
    apagar(); assert.equal(await viva(), null);
    spawn('powershell.exe', [a], { windowsVerbatimArguments: true, stdio: 'ignore', env: { ...process.env, PSExecutionPolicyPreference: 'Restricted' } });
    assert.match(await viva(30), /Plataforma$/, 'la orden guardada en la tarea la arranca');
    assert.equal(corre('arranque')[0], 0, 'se puede repetir');
    apagar(); const otro = http.createServer((q, s) => s.end('{}')).listen(PUERTO, '127.0.0.1');
    const [c2, d2] = await new Promise(ok => { const p = spawn(process.execPath, ['servidor.mjs', 'arranque'], { cwd: web, env }); let t = ''; p.stdout.on('data', x => t += x); p.stderr.on('data', x => t += x); p.on('close', c => ok([c, t])); });
    otro.close(); assert.equal(c2, 1); assert.match(d2, /no contesta/); assert.doesNotMatch(d2, /✔/, 'no dice que va si no va');
    assert.equal(corre('quitar-arranque')[0], 0); assert.equal(ps("@(Get-ScheduledTask 'Plataforma 6 Grados' -ErrorAction SilentlyContinue).Count"), '0');
  } finally { apagar(); }
});
