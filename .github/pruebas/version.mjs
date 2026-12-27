// version.mjs — fabrica «la siguiente versión publicada»: lo de este repositorio con unos archivos cambiados y sus huellas puestas.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const huella = b => crypto.createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex').slice(0, 12);
// Pasa el ensayo (allí no se actualiza) y falla solo al ponerla de verdad: es lo único que obliga a volver atrás.
export const ROTA_DE_VERDAD = "if (!process.env.PLATAFORMA_SIN_ACTUALIZAR) throw new Error('rota solo de verdad');\nimport http from 'node:http';\nhttp.createServer((q, s) => s.end(JSON.stringify({ puente: true, actualizacion: {} }))).listen(Number(process.env.PLATAFORMA_PUERTO), '127.0.0.1');\n";

const publicadas = [];   // como en el repositorio: cada versión lleva también las huellas de las anteriores
export function version(base, nombre, cambios, { sinHuella = false } = {}) {
  const d = path.join(base, 'version-' + nombre);
  fs.cpSync(RAIZ, d, { recursive: true, filter: f => !/[\\/](\.git|\.github|node_modules)$/.test(f) });
  const h = JSON.parse(fs.readFileSync(path.join(d, 'huellas.json'), 'utf8'));
  for (const [f, contenido] of Object.entries(cambios)) {
    const t = typeof contenido === 'function' ? contenido(fs.readFileSync(path.join(d, f), 'utf8')) : contenido;
    fs.writeFileSync(path.join(d, f), t); if (!sinHuella) publicadas.push(huella(Buffer.from(t)));
  }
  fs.writeFileSync(path.join(d, 'huellas.json'), JSON.stringify([...h, ...publicadas]));
  return d;
}
