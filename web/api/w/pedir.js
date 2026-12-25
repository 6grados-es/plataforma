// Deja un encargo cifrado para el ordenador y espera su respuesta, también cifrada.
import { exige } from '../_sesion.js';
import { base, cuerpo, esperar, UUID } from '../_base.js';
export default async function pedir(req, res) {
  if (!(await exige(req, res))) return;
  const { id, aparato, cola, x } = cuerpo(req);
  if (!UUID.test(id || '') || !/^(ap|alta)-[a-f0-9]{16}$/.test(aparato || '') || typeof x !== 'string' || x.length < 20 || x.length > 400000) return res.status(400).json({ error: 'datos' });
  try {
    const r = await base('pedir', { id, aparato, cola: cola === true, x });
    return res.status(200).json(r.vivo ? await esperar(id, 7000) : { vivo: false, visto: r.visto, apuntada: !!r.apuntada });
  } catch { return res.status(502).json({ error: 'base' }); }
}
