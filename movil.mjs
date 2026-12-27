// movil.mjs — «Abrir en el móvil»: el QR de un solo uso para entrar en tu web (la que monta el prompt 14.8 en TUS cuentas).
// En la carpeta de configuración hacen falta supabase.env (SUPABASE_URL y SUPABASE_CLAVE, la secreta) y movil.json:
//   { "web": "https://panel-tu-nombre.vercel.app", "correo": "tu@correo.com" }
// La clave no sale de aquí: a la página solo llegan el enlace y el código, que valen una vez. El QR se dibuja en este ordenador.
import fs from 'node:fs';
import path from 'node:path';

const fallo = (code, message) => Object.assign(new Error(message), { code });

export function ajustesMovil(carpeta) {
  let web = '', correo = '', env = '';
  try { ({ web, correo } = JSON.parse(fs.readFileSync(path.join(carpeta, 'movil.json'), 'utf8').replace(/^\uFEFF/, ''))); env = fs.readFileSync(path.join(carpeta, 'supabase.env'), 'utf8'); } catch { return null; }
  const e = {};
  for (const l of env.split(/\r?\n/)) { const m = l.match(/^\s*([A-Z_]+)\s*=\s*"?([^"]*)"?\s*$/); if (m) e[m[1]] = m[2].trim(); }
  // la web lleva el pase detrás de la «#»: solo https (o este ordenador, para probar)
  if (!e.SUPABASE_URL || !e.SUPABASE_CLAVE || !/^(https:\/\/[^\s#?]+|http:\/\/(localhost|127\.0\.0\.1):\d+)$/.test(web || '') || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo || '')) return null;
  return { web: web.replace(/\/+$/, ''), correo: correo.toLowerCase(), url: e.SUPABASE_URL.replace(/\/$/, ''), clave: e.SUPABASE_CLAVE };
}

async function auth(a, ruta, cuerpo) {
  let r;
  try {
    r = await fetch(a.url + '/auth/v1/' + ruta, { method: 'POST', signal: AbortSignal.timeout(12000), body: JSON.stringify(cuerpo),
      headers: { apikey: a.clave, Authorization: 'Bearer ' + a.clave, 'Content-Type': 'application/json' } });
  } catch { throw fallo(502, 'tu Supabase no responde'); }
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok, estado: r.status, j };
}

export async function entrar(carpeta) {
  const a = ajustesMovil(carpeta);
  if (!a) throw fallo(400, 'Falta tu web del móvil: pide a Claude que la monte (prompt «En tu Vercel y desde el móvil»).');
  // tu usuario: se crea la primera vez (con los registros cerrados, solo puede crearlo tu clave); si ya está, sigue
  const u = await auth(a, 'admin/users', { email: a.correo, email_confirm: true });
  if (!u.ok && u.estado !== 422 && !/exist|registered/i.test(JSON.stringify(u.j))) throw fallo(502, 'Supabase ' + u.estado + ' al preparar tu usuario');
  const l = await auth(a, 'admin/generate_link', { type: 'magiclink', email: a.correo });
  const pase = l.j.hashed_token || l.j.properties?.hashed_token, codigo = l.j.email_otp || l.j.properties?.email_otp;
  if (!l.ok || !/^[\w-]{16,100}$/.test(pase || '')) throw fallo(502, 'Supabase ' + l.estado + ' al pedir el pase');
  const enlace = a.web + '/#entra=' + pase;
  return { web: a.web, enlace, codigo: String(codigo || ''), svg: qrSvg(qr(enlace)) };
}

// ======== el QR: bytes, corrección baja, versiones 1 a 6 (hasta 134 letras). Sin programas de fuera.
const QR = [[19, 7, 1], [34, 10, 1], [55, 15, 1], [80, 20, 1], [108, 26, 1], [136, 18, 2]];   // datos, corrección por bloque, bloques
export function qr(texto) {
  const b = [...Buffer.from(texto, 'utf8')], k = QR.findIndex(([n]) => b.length <= n - 2);
  if (k < 0) throw fallo(400, 'La dirección de tu web es demasiado larga para el código.');
  const [datos, corr, bloques] = QR[k];
  let bits = '0100' + b.length.toString(2).padStart(8, '0') + b.map((x) => x.toString(2).padStart(8, '0')).join('');
  bits += '0'.repeat(Math.min(4, datos * 8 - bits.length)); bits += '0'.repeat((8 - (bits.length % 8)) % 8);
  const D = bits.match(/.{8}/g).map((x) => parseInt(x, 2)); for (let i = 0; D.length < datos; i++) D.push(i % 2 ? 0x11 : 0xec);
  const exp = [], log = []; for (let i = 0, x = 1; i < 255; i++) { exp[i] = x; log[x] = i; x <<= 1; if (x > 255) x ^= 0x11d; }
  const por = (a, c) => (a && c ? exp[(log[a] + log[c]) % 255] : 0);
  let g = [1]; for (let i = 0; i < corr; i++) { const n = Array(g.length + 1).fill(0); g.forEach((c, j) => { n[j] ^= c; n[j + 1] ^= por(c, exp[i]); }); g = n; }
  const resto = (trozo) => { const r = Array(corr).fill(0); for (const x of trozo) { const f = x ^ r.shift(); r.push(0); for (let j = 0; j < r.length; j++) r[j] ^= por(g[j + 1], f); } return r; };
  // con dos bloques, los datos y la corrección van alternados
  const partes = Array.from({ length: bloques }, (_, i) => D.slice(i * datos / bloques, (i + 1) * datos / bloques)), correcciones = partes.map(resto);
  const alterna = (l) => l[0].flatMap((_, i) => l.map((x) => x[i]));
  const N = 21 + 4 * k, M = Array.from({ length: N }, () => Array(N).fill(null)), pon = (x, y, v) => { if (x >= 0 && y >= 0 && x < N && y < N) M[y][x] = v ? 1 : 0; };
  for (const [cx, cy] of [[3, 3], [N - 4, 3], [3, N - 4]]) for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) { const d = Math.max(Math.abs(x), Math.abs(y)); pon(cx + x, cy + y, d !== 2 && d !== 4); }
  for (let i = 8; i < N - 8; i++) { pon(i, 6, !(i % 2)); pon(6, i, !(i % 2)); }
  if (k) for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) pon(N - 7 + x, N - 7 + y, Math.max(Math.abs(x), Math.abs(y)) !== 1);
  const F = 0x77c4, f = (i) => (F >> i) & 1;   // corrección baja, máscara 0
  for (let i = 0; i <= 5; i++) pon(8, i, f(i));
  pon(8, 7, f(6)); pon(8, 8, f(7)); pon(7, 8, f(8)); for (let i = 9; i < 15; i++) pon(14 - i, 8, f(i));
  for (let i = 0; i < 8; i++) pon(N - 1 - i, 8, f(i)); for (let i = 8; i < 15; i++) pon(8, N - 15 + i, f(i)); pon(8, N - 8, 1);
  const todo = [...alterna(partes), ...alterna(correcciones)].map((x) => x.toString(2).padStart(8, '0')).join(''); let i = 0;
  for (let der = N - 1; der >= 1; der -= 2) { if (der === 6) der = 5; for (let s = 0; s < N; s++) for (let j = 0; j < 2; j++) { const x = der - j, y = (der + 1) & 2 ? s : N - 1 - s; if (M[y][x] === null) M[y][x] = +(todo[i++] || 0) ^ +((x + y) % 2 === 0); } }
  return M;
}
export const qrSvg = (M) => { const n = M.length + 8; return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + n + ' ' + n + '" shape-rendering="crispEdges"><rect width="' + n + '" height="' + n + '" fill="#fff"/><path fill="#000" d="' + M.flatMap((l, y) => l.map((v, x) => (v ? 'M' + (x + 4) + ' ' + (y + 4) + 'h1v1h-1z' : ''))).join('') + '"/></svg>'; };
