// Contestar un correo desde cada cuenta con su propio programa, y solo desde las configuradas. Los programas son de mentira: no sale nada.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { crearBuzon } from '../../buzon.mjs';

test('buzón: cada cuenta de correo sale por su programa, y sin él se abre en Gmail', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'buzon-cuentas-')), sale = path.join(dir, 'sale.jsonl'), guion = path.join(dir, 'programa.mjs');
  fs.writeFileSync(guion, `import fs from 'node:fs'; const d = JSON.parse(fs.readFileSync(0, 'utf8')); fs.appendFileSync(${JSON.stringify(sale)}, JSON.stringify({ de: process.argv[2], ...d }) + '\\n'); console.log('{"ok": true}');`);
  const el = (id, cuenta, grupo) => ({ id: 'correo:' + cuenta + ':' + id + ':' + id, canal: 'correo', cuenta, grupo, tipo: 'mensaje', titulo: id, para: id + '@ejemplo.com', asunto: 'Hola', mensajes: ['hola'] });
  const a = el('aaaa1111', 'mia', 'Clientes'), b = el('bbbb2222', 'taller', 'Clientes'), c = el('cccc3333', 'otra', 'Trabajo'), d = el('dddd4444', 'mia', 'Trabajo');
  fs.writeFileSync(path.join(dir, 'bandeja.json'), JSON.stringify({ hora: '9:00', elementos: [a, b, c, d] }));
  const conf = x => fs.writeFileSync(path.join(dir, 'contactos.json'), JSON.stringify({ correoDesde: 'mia', correoNo: ['Clientes'], correoEmpresa: ['taller'], enviarCorreo: [process.execPath, guion, 'mia'], ...x }));
  conf({ enviarCorreoDe: { taller: [process.execPath, guion, 'taller'], otra: [process.execPath, '/no/existe.mjs'] } });
  const bz = crearBuzon(dir, { encendido: false });
  try {
    const r = bz.resumen(); assert.deepEqual([r.correoDirecto, r.correoCuentas, r.correoEmpresa], [true, ['taller'], ['taller']]);
    assert.throws(() => bz.enviar({ id: a.id, texto: 'x' }), /no se puede enviar/, 'los de clientes, de la cuenta propia, siguen sin salir');
    assert.throws(() => bz.enviar({ id: c.id, texto: 'x' }), /no se puede enviar/, 'sin su programa no sale');
    bz.enviar({ id: b.id, texto: 'del taller' }); bz.enviar({ id: d.id, texto: 'mío' });
    for (let i = 0; i < 100 && !(fs.existsSync(sale) && fs.readFileSync(sale, 'utf8').trim().split('\n').length === 2); i++) await new Promise(s => setTimeout(s, 50));
    const l = fs.readFileSync(sale, 'utf8').trim().split('\n').map(x => JSON.parse(x)).sort((p, q) => p.de.localeCompare(q.de));
    assert.deepEqual(l.map(x => [x.de, x.para, x.texto, x.hilo]), [['mia', d.para, 'mío', 'dddd4444'], ['taller', b.para, 'del taller', 'bbbb2222']]);
    conf({}); assert.deepEqual(bz.resumen().correoCuentas, []);
  } finally { await new Promise(s => setTimeout(s, 200)); fs.rmSync(dir, { recursive: true, force: true }); }
});
