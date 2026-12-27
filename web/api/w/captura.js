// La caja de Inicio en la web: guardar un apunte, ver cómo van, deshacer, reintentar y repartir lo que tu ordenador no puede ahora.
import { exige } from '../_sesion.js';
import { base, cuerpo, UUID } from '../_base.js';
import { repartir, hayClave } from '../_captura.js';
export default async function captura(req, res) {
  if (!(await exige(req, res))) return;
  const { que, id, llave, x } = cuerpo(req), rpc = (a, p) => base(a, p, 'mi_web_captura');
  if (!['guardar', 'lista', 'quitar', 'otra', 'repartir'].includes(que) || !['lista', 'repartir'].includes(que) && !UUID.test(id || '')) return res.status(400).json({ error: 'datos' });
  if (que === 'guardar' && (!/^ap-[a-f0-9]{16}$/.test(llave || '') || typeof x !== 'string' || x.length < 20 || x.length > 200000)) return res.status(400).json({ error: 'datos' });
  try {
    if (que === 'repartir') return res.status(200).json({ hechas: await repartir() });
    return res.status(200).json({ ...(await rpc(que, que === 'lista' ? {} : que === 'guardar' ? { id, llave, x } : { id })), clave: hayClave() });
  } catch { return res.status(502).json({ error: 'base' }); }
}
