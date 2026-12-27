// El único camino a la base: las funciones mi_web (base.sql) y mi_web_captura (capturas.sql). Solo lleva y trae texto cifrado.
export async function base(accion, p, funcion = 'mi_web') {
  const url = process.env.WEB_DB_URL, anon = process.env.WEB_DB_ANON, clave = process.env.WEB_DB_CLAVE;
  if (!url || !anon || !clave) throw new Error('config');
  const r = await fetch(url.replace(/\/$/, '') + '/rest/v1/rpc/' + funcion, { method: 'POST', headers: { apikey: anon, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_clave: clave, p_accion: accion, p: { ...p, persona: process.env.WEB_PERSONA } }), signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error('base');
  return r.json();
}
export function cuerpo(req) { try { const b = typeof req.body === 'string' ? JSON.parse(req.body) : req.body; return b && typeof b === 'object' ? b : {}; } catch { return {}; } }
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// Espera un poco a que el ordenador conteste; si no llega, la página vuelve a preguntar.
export async function esperar(id, ms) {
  const fin = Date.now() + ms;
  for (;;) { const r = await base('recoger', { id, parte: 0 }); if (r.estado === 'hecha' || r.estado === 'no' || !r.vivo || Date.now() > fin) return r; await new Promise(k => setTimeout(k, 220)); }
}
