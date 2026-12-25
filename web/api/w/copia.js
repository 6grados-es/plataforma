// La última copia que dejó el ordenador de una de sus lecturas, cifrada.
import { exige } from '../_sesion.js';
import { base, cuerpo } from '../_base.js';
export default async function copia(req, res) {
  if (!(await exige(req, res))) return;
  const { clave } = cuerpo(req); if (!/^[0-9a-f]{64}$/.test(clave || '')) return res.status(400).json({ error: 'datos' });
  try { return res.status(200).json(await base('copia', { clave })); } catch { return res.status(502).json({ error: 'base' }); }
}
