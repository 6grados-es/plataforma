// La llave con la que este navegador habla con el ordenador. Solo se da con la sesión: quien ha entrado con su cuenta por la puerta.
import { exige } from '../_sesion.js';
export default async function llave(req, res) {
  if (!(await exige(req, res))) return;
  const m = /^(ap-[a-f0-9]{16})\.([\w-]{43})$/.exec(process.env.WEB_LLAVE || '');
  return m ? res.status(200).json({ id: m[1], llave: m[2] }) : res.status(503).json({ error: 'llave' });
}
