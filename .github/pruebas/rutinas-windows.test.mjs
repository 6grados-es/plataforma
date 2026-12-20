// Prueba la lectura del Programador de tareas de Windows (rutinas-reales.mjs): node --test .github/pruebas/rutinas-windows.test.mjs
// La primera parte corre en cualquier ordenador. La segunda crea y borra tareas: solo en el Windows prestado de GitHub (CI).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tareasWindows } from '../../rutinas-reales.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CASA = 'C:\\Users\\Ana', AHORA = new Date('2026-12-20T12:00:00');
const diaria = { tipo: 'MSFT_TaskDailyTrigger', activo: true, desde: '2026-12-01T09:05:00', dias: 1 };
const tarea = (nombre, programa, argumentos, horarios, carpeta) => ({ nombre, carpeta: '\\', acciones: [{ programa, argumentos, carpeta }], horarios: [].concat(horarios) });
const nombres = l => tareasWindows(l, CASA, AHORA).map(x => x.nombre);

test('salen los guiones de la persona, con su horario', () => {
  const r = tareasWindows([
    tarea('Copia', 'C:\\Program Files\\nodejs\\node.exe', '"C:\\Users\\Ana\\copias\\copia.mjs"', diaria),
    tarea('Cada dos horas', 'powershell.exe', '-File %USERPROFILE%\\b.ps1', { tipo: 'MSFT_TaskLogonTrigger', activo: true, cada: 'PT2H' }),
    tarea('Semanal', 'wscript.exe', 'a.vbs', { tipo: 'MSFT_TaskWeeklyTrigger', activo: true, desde: '2026-12-01T18:00:00', semanas: 1, semana: 2 | 32 }, CASA + '\\x'),
    tarea('Mensual', 'D:\\guiones\\cierre.bat', null, { tipo: 'MSFT_TaskTrigger', activo: true, desde: '2026-12-01T08:00:00' }),
    tarea('Oculta', 'conhost.exe', '--headless "C:\\Program Files\\nodejs\\node.exe" C:\\Users\\Ana\\c.mjs', diaria),
  ], CASA, AHORA);
  assert.deepEqual(r.map(x => [x.id, x.cuando]), [['windows:Copia', 'cada día a las 9:05'], ['windows:Cada dos horas', 'cada 2 h'],
    ['windows:Semanal', 'lunes, viernes a las 18:00'], ['windows:Mensual', 'cada mes a las 8:00'], ['windows:Oculta', 'cada día a las 9:05']]);
  assert.equal(r[0].que, 'copia.mjs');
});

test('no salen las de otros programas, las de solo arrancar ni las ya pasadas', () => {
  assert.deepEqual(nombres([
    tarea('OneDrive', '%localappdata%\\Microsoft\\OneDrive\\OneDriveStandaloneUpdater.exe', null, diaria),
    tarea('Zoom', 'C:\\Users\\Ana\\AppData\\Roaming\\Zoom\\zoom.exe', null, diaria),
    tarea('Google', 'C:\\Program Files (x86)\\Google\\updater.exe', '--wake', diaria),
    tarea('De un programa', 'powershell.exe', '-File "C:\\Program Files\\Marca\\x.ps1"', diaria),
    tarea('Plataforma 6 Grados', 'wscript.exe', CASA + '\\p.vbs', { tipo: 'MSFT_TaskLogonTrigger', activo: true }),
    tarea('Ya pasó', 'node', CASA + '\\a.mjs', { tipo: 'MSFT_TaskTimeTrigger', activo: true, desde: '2026-12-01T09:00:00' }),
    tarea('Caducada', 'node', CASA + '\\a.mjs', { ...diaria, hasta: '2026-12-02T00:00:00' }),
    tarea('Horario apagado', 'node', CASA + '\\a.mjs', { ...diaria, activo: false }),
    tarea('De Anabel', 'powershell.exe', '-File C:\\Users\\Anabel\\..\\..\\Windows\\x.ps1', diaria),
    { nombre: 'Sin acción', carpeta: '\\', acciones: [], horarios: [diaria] },
  ]), []);
});

test('en un Windows de verdad: lee, calla lo apuntado y el servidor lo enseña', { skip: process.platform !== 'win32' || !process.env.CI }, async () => {
  const casa = os.homedir(), guion = path.join(casa, 'guion ñ.mjs'); fs.writeFileSync(guion, '');
  const ps = o => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "$ErrorActionPreference='Stop'; " + o], { encoding: 'utf8' });
  const crear = (n, cuando, mas = '') => ps(`$a=New-ScheduledTaskAction -Execute '${process.execPath}' -Argument ([char]34+'${guion.replace('ñ', "'+[char]241+'")}'+[char]34); $t=${cuando}; Register-ScheduledTask -TaskName ('6G ${n}') -Action $a -Trigger $t ${mas} | Out-Null`);
  crear("dise'+[char]241+'o", 'New-ScheduledTaskTrigger -Daily -At 9:05');
  crear('semanal', 'New-ScheduledTaskTrigger -Weekly -DaysOfWeek Monday,Friday -At 18:00');
  crear('cada dos horas', 'New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Hours 2)');
  crear('al entrar', 'New-ScheduledTaskTrigger -AtLogOn');
  crear('apagada', 'New-ScheduledTaskTrigger -Daily -At 9:05'); ps("Disable-ScheduledTask -TaskName '6G apagada' | Out-Null");
  crear('en carpeta', 'New-ScheduledTaskTrigger -Daily -At 7:00', "-TaskPath '\\Mias\\'");
  execFileSync('schtasks', ['/Create', '/F', '/SC', 'MONTHLY', '/ST', '08:00', '/TN', '6G mensual', '/TR', `node ${path.join(casa, 'mes.mjs')}`]);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plataforma ñ-'));
  for (const f of fs.readdirSync(RAIZ)) if (!f.startsWith('.git')) fs.cpSync(path.join(RAIZ, f), path.join(dir, f), { recursive: true });
  const mirar = () => JSON.parse(execFileSync(process.execPath, ['rutinas-reales.mjs'], { cwd: dir, encoding: 'utf8' }));
  const t0 = Date.now(), j = mirar(); console.log(`tarda ${Date.now() - t0} ms`, JSON.stringify(j, null, 1));
  assert.equal(j.fallo, undefined);
  const cuando = Object.fromEntries(j.sinApuntar.map(x => [x.id, x.cuando]));
  assert.deepEqual(cuando, { 'windows:6G diseño': 'cada día a las 9:05', 'windows:6G semanal': 'lunes, viernes a las 18:00', 'windows:6G cada dos horas': 'cada 2 h',
    'windows:Mias\\6G en carpeta': 'cada día a las 7:00', 'windows:6G mensual': 'cada mes a las 8:00' });

  // Apuntadas (con y sin prefijo) dejan de avisar; una apuntada que no existe sale en «noCorren».
  const datos = path.join(dir, 'datos.js');
  fs.appendFileSync(datos, `\n;window.PLATAFORMA.rutinas=[{id:'a',nombre:'A',tarea_id:'6G diseño'},{id:'b',nombre:'B',ids:['windows:6G semanal','6G cada dos horas','6G mensual']},{id:'c',nombre:'C',tarea_id:'6G borrada'}];window.PLATAFORMA.rutinas_ignoradas=[{id:'windows:Mias\\\\6G en carpeta',motivo:'x'}];\n`);
  const k = mirar(); assert.deepEqual(k.sinApuntar, []); assert.deepEqual(k.noCorren.map(x => x.id), ['c']);

  // El servidor, tal como lo usa la pestaña Rutinas. Aquí datos.js vuelve a ser el de la plantilla.
  fs.copyFileSync(path.join(RAIZ, 'datos.js'), datos);
  const s = spawn(process.execPath, ['servidor.mjs'], { cwd: dir, stdio: 'inherit' });
  try {
    let r; for (let i = 0; i < 60 && !r; i++) { await new Promise(o => setTimeout(o, 250)); r = await fetch('http://localhost:4700/api/rutinas-reales').catch(() => null); }
    assert.equal(r?.status, 200); assert.equal((await r.json()).sinApuntar.length, 5);
  } finally { s.kill(); }
});
