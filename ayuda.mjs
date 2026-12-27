// ayuda.mjs — «Quién puede entrar»: tú dejas (y quitas) que quien te ayuda vea tus tareas y te apunte nuevas, con su
// propio Google y desde su propia página. Los permisos los pone tu Supabase (procesos/ayuda.sql).
// En la carpeta de configuración: supabase.env (SUPABASE_URL y SUPABASE_CLAVE, la secreta) y ayuda.json:
//   { "nombre": "…", "correo": "quien.te.ayuda@…", "cliente": "tu nombre", "pagina": "https://…", "publica": "sb_publishable_…" }
// Este módulo solo escribe quién entra. Nada tuyo sale de tu Supabase: el enlace que se le manda no lleva ninguna clave.
import fs from 'node:fs';
import path from 'node:path';

const fallo = (code, message) => Object.assign(new Error(message), { code });
const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DIRECCION = /^(https:\/\/[^\s#?]+|http:\/\/(localhost|127\.0\.0\.1):\d+(\/[^\s#?]*)?)$/;
const json = (r) => { try { return JSON.parse(fs.readFileSync(r, 'utf8').replace(/^\uFEFF/, '')); } catch { return {}; } };

export function ajustesAyuda(carpeta) {
  const a = json(path.join(carpeta, 'ayuda.json'));
  let env = ''; try { env = fs.readFileSync(path.join(carpeta, 'supabase.env'), 'utf8'); } catch { return null; }
  const e = {};
  for (const l of env.split(/\r?\n/)) { const m = l.match(/^\s*([A-Z_]+)\s*=\s*"?([^"]*)"?\s*$/); if (m) e[m[1]] = m[2].trim(); }
  const correo = String(a.correo || '').toLowerCase(), publica = String(a.publica || '');
  // la clave que viaja en el enlace es la PÚBLICA: nunca la secreta
  const esPublica = /^sb_publishable_[\w-]+$/.test(publica) || (/^eyJ/.test(publica) && json64(publica.split('.')[1]).role === 'anon');
  if (!e.SUPABASE_URL || !e.SUPABASE_CLAVE || !CORREO.test(correo) || !DIRECCION.test(a.pagina || '') || !esPublica) return null;
  return { nombre: String(a.nombre || correo), correo, cliente: String(a.cliente || 'Cliente'), pagina: a.pagina.replace(/#.*$/, ''), publica,
    duenio: String(json(path.join(carpeta, 'movil.json')).correo || '').toLowerCase(), url: e.SUPABASE_URL.replace(/\/$/, ''), clave: e.SUPABASE_CLAVE };
}
function json64(t) { try { return JSON.parse(Buffer.from(t || '', 'base64url').toString('utf8')); } catch { return {}; } }

async function pide(a, metodo, ruta, cuerpo, cabeceras = {}) {
  let r;
  try {
    r = await fetch(a.url + ruta, { method: metodo, signal: AbortSignal.timeout(12000), body: cuerpo ? JSON.stringify(cuerpo) : undefined,
      headers: { apikey: a.clave, Authorization: 'Bearer ' + a.clave, 'Content-Type': 'application/json', ...cabeceras } });
  } catch { throw fallo(502, 'tu Supabase no responde'); }
  const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch {}
  return { ok: r.ok, estado: r.status, j };
}
const falta = () => fallo(400, 'Falta prepararlo: pide a Claude que lance procesos/ayuda.sql en tu Supabase.');
const sinTabla = (r) => r.estado === 404 || /PGRST205|42P01/.test(String(r.j?.code));

async function puestos(a) {
  const r = await pide(a, 'GET', '/rest/v1/ayudantes?select=correo,desde,quitado');
  if (sinTabla(r)) throw falta();
  if (!r.ok || !Array.isArray(r.j)) throw fallo(502, 'Supabase ' + r.estado + ' al mirar quién puede entrar');
  return r.j.filter((f) => !f.quitado);
}
const enlaceDe = (a) => a.pagina + '#alta=' + Buffer.from(JSON.stringify({ n: a.cliente, u: a.url, k: a.publica })).toString('base64url');
const vista = (a, fila) => ({ nombre: a.nombre, correo: a.correo, desde: fila?.desde || null, enlace: fila ? enlaceDe(a) : null });

export async function estado(carpeta) {
  const a = ajustesAyuda(carpeta);
  if (!a) throw fallo(400, 'Falta ayuda.json: pide a Claude que lo prepare.');
  return vista(a, (await puestos(a)).find((f) => f.correo === a.correo));
}

export async function dar(carpeta, { entendido, tareasEn } = {}) {
  const a = ajustesAyuda(carpeta);
  if (!a) throw fallo(400, 'Falta ayuda.json: pide a Claude que lo prepare.');
  if (entendido !== true) throw fallo(400, 'Falta tu sí.');
  if (tareasEn !== 'supabase') throw fallo(400, 'Tus tareas están solo en este ordenador. Para que otra persona las vea tienen que estar en tu Supabase: pídeselo a Claude.');
  if (a.correo === a.duenio) throw fallo(400, 'Ese correo es el tuyo.');
  await puestos(a);   // antes de crear nada: la tabla está
  // su usuario se crea aquí (con los registros cerrados no podría crearlo él al entrar con Google)
  const u = await pide(a, 'POST', '/auth/v1/admin/users', { email: a.correo, email_confirm: true });
  if (!u.ok && u.estado !== 422 && !/exist|registered/i.test(JSON.stringify(u.j))) throw fallo(502, 'Supabase ' + u.estado + ' al preparar su usuario');
  // si el usuario es nuevo, queda cercado en las tareas; si ya existía, no se le toca lo que tuviera (ni la marca de antes)
  const fila = { correo: a.correo, nombre: a.nombre, desde: new Date().toISOString(), quitado: null, ...(u.ok ? { solo_ayuda: true } : {}) };
  const r = await pide(a, 'POST', '/rest/v1/ayudantes', fila, { Prefer: 'resolution=merge-duplicates,return=representation' }).catch(() => ({ ok: false, estado: 'sin respuesta' }));
  if (!r.ok) {
    // el usuario que acabo de crear (y solo ese) se deshace: si se quedara, al reintentar pasaría por antiguo, sin cercar
    if (u.ok && u.j?.id) await pide(a, 'DELETE', '/auth/v1/admin/users/' + encodeURIComponent(u.j.id)).catch(() => {});
    throw fallo(502, 'Supabase ' + r.estado + ' al darle acceso');
  }
  return estado(carpeta);
}

// Se marca la fila (deja de ver y de apuntar al instante). No se borra ningún usuario. Vale aunque haya cambiado ayuda.json.
export async function quitar(carpeta) {
  const a = ajustesAyuda(carpeta);
  if (!a) throw fallo(400, 'Falta ayuda.json: pide a Claude que lo prepare.');
  for (const f of await puestos(a)) {
    const r = await pide(a, 'PATCH', '/rest/v1/ayudantes?correo=eq.' + encodeURIComponent(f.correo), { quitado: new Date().toISOString() });
    if (!r.ok) throw fallo(502, 'No he podido quitar el acceso (Supabase ' + r.estado + '). Sigue puesto: vuelve a intentarlo.');
  }
  return estado(carpeta);
}
