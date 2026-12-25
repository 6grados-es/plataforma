// El resto de una respuesta: sigue esperando la primera parte o trae la que se pide.
import { exige } from '../_sesion.js';
import { base, cuerpo, esperar, UUID } from '../_base.js';
export default async function recoger(req, res) {
  if (!(await exige(req, res))) return;
  const { id, parte } = cuerpo(req);
  if (!UUID.test(id || '') || !Number.isInteger(parte) || parte < 0 || parte > 63) return res.status(400).json({ error: 'datos' });
  try { return res.status(200).json(parte ? await base('recoger', { id, parte }) : await esperar(id, 7000)); } catch { return res.status(502).json({ error: 'base' }); }
}
