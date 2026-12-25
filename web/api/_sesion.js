// Quién entra. La puerta única de 6 Grados (6grados.es/admin) dice quién eres con un pase firmado; aquí se cambia por una sesión propia.
// Vale para una sola persona, WEB_PERSONA. Si falta algo de la configuración, no entra nadie.
const PUBLICA = { kty: 'EC', crv: 'P-256', x: 'MALTbD7dkqi62YoJGXij_E_gLg-CMdoju3FGmW92HsY', y: '6CIsHP9V8UqyW_kahzJz992wWbKsMpTpD7copyOs5Mc' };
export const PUERTA = 'https://6grados.es/admin/entrar';
const DIAS = 14, COOKIE = '__Host-plataforma', ENC = new TextEncoder();
const env = k => process.env[k] || '';
const dePrueba = k => (env('VERCEL') ? '' : env(k));   // la llave de prueba, solo fuera de Vercel
export const direccion = () => env('WEB_DIRECCION');
const persona = () => (/^[a-z]{2,20}$/.test(env('WEB_PERSONA')) && env('WEB_SESION').length >= 32 && /^https?:\/\/[^/]+$/.test(direccion()) ? env('WEB_PERSONA') : '');
const deB64u = s => { s = String(s || '').replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return Uint8Array.from(atob(s), c => c.charCodeAt(0)); };
const b64u = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const texto = b => new TextDecoder().decode(deB64u(b)), ahora = () => Math.floor(Date.now() / 1000);

// El pase de la puerta: firmado, sin caducar, para esta web. Devuelve a quién nombra, o null.
export async function leerPase(p) {
  try {
    const [v, datos, firma, mas] = String(p || '').split('.'); if (v !== 'v1' || !datos || !firma || mas !== undefined) return null;
    const jwk = dePrueba('WEB_PRUEBA_PUBLICA') ? JSON.parse(dePrueba('WEB_PRUEBA_PUBLICA')) : PUBLICA;
    const k = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    if (!(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, k, deB64u(firma), ENC.encode('v1.' + datos)))) return null;
    const d = JSON.parse(texto(datos));
    return d && d.aud === direccion() && d.exp > ahora() && d.exp < ahora() + 3600 ? { quien: String(d.quien || '') } : null;
  } catch { return null; }
}
export const esSuya = d => !!d && !!persona() && d.quien === persona();
const llave = usos => crypto.subtle.importKey('raw', ENC.encode(env('WEB_SESION')), { name: 'HMAC', hash: 'SHA-256' }, false, usos);
export async function crearSesion() {
  const datos = b64u(ENC.encode(JSON.stringify({ q: persona(), e: ahora() + DIAS * 86400 })));
  return COOKIE + '=' + datos + '.' + b64u(await crypto.subtle.sign('HMAC', await llave(['sign']), ENC.encode('sesion|' + datos))) + '; Path=/; Max-Age=' + DIAS * 86400 + '; HttpOnly; Secure; SameSite=Lax';
}
export const SIN_SESION = COOKIE + '=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax';
export async function haySesion(cookies) {
  try {
    if (!persona()) return false;
    const m = String(cookies || '').match(/(?:^|;\s*)__Host-plataforma=([\w-]+)\.([\w-]+)(?:;|$)/); if (!m) return false;
    if (!(await crypto.subtle.verify('HMAC', await llave(['verify']), deB64u(m[2]), ENC.encode('sesion|' + m[1])))) return false;
    const d = JSON.parse(texto(m[1])); return d.q === persona() && d.e > ahora();
  } catch { return false; }
}
// En cada función, otra vez: la sesión y que la petición salga de esta misma web.
export async function exige(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!(await haySesion(req.headers.cookie))) { res.status(401).json({ error: 'sesion' }); return false; }
  if (req.method !== 'POST' || req.headers.origin !== direccion()) { res.status(403).json({ error: 'origen' }); return false; }
  return true;
}
