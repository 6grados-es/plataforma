// La puerta de la web: nada sale sin sesión, ni la página ni la API. Solo el icono y el nombre de la app son públicos.
import { haySesion, leerPase, esSuya, crearSesion, direccion, PUERTA, SIN_SESION } from './api/_sesion.js';

const PUBLICO = ['/favicon.svg', '/favicon-32.png', '/apple-touch-icon.png', '/icono-512.png', '/manifest.webmanifest'];
const SEGURO = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' };

function pantalla(estado, titulo, texto, cookie) {
  const nonce = crypto.randomUUID().replace(/-/g, '');
  const ir = PUERTA + '?google=1&vuelve=' + encodeURIComponent('/admin/entrar?ir=' + encodeURIComponent(direccion() + '/'));
  const h = new Headers({ ...SEGURO, 'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': `default-src 'none'; img-src 'self'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'` });
  if (cookie) h.append('Set-Cookie', cookie);
  return new Response(`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Tu plataforma</title>
<link rel="icon" type="image/svg+xml" href="/favicon.svg"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><link rel="manifest" href="/manifest.webmanifest">
<style nonce="${nonce}">:root{color-scheme:light dark}body{margin:0;min-height:100dvh;display:grid;place-items:center;background:#fff;color:#111;font:16px/1.5 -apple-system,system-ui,sans-serif}main{width:min(320px,calc(100vw - 48px));text-align:center}img{width:64px;height:64px;border-radius:14px}h1{font-size:22px;margin:20px 0 6px}p{margin:0 0 24px;color:#666}a{display:block;padding:14px;border-radius:10px;background:#111;color:#fff;text-decoration:none;font-weight:600}a:focus-visible{outline:3px solid #888;outline-offset:3px}@media(prefers-color-scheme:dark){body{background:#0d0d0d;color:#f2f2f2}p{color:#a0a0a0}a{background:#f2f2f2;color:#111}}</style></head>
<body><main><img src="/favicon.svg" alt=""><h1>${titulo}</h1><p>${texto}</p><a href="${ir.replace(/&/g, '&amp;')}">Entrar con Google</a></main>
<script nonce="${nonce}">var m=/^#aparato=(alta-[a-f0-9]{16}\\.[\\w-]{43})$/.exec(location.hash);if(m){try{sessionStorage.setItem('aparato',m[1])}catch(e){}history.replaceState(null,'',location.pathname)}addEventListener('hashchange',function(){if(/^#aparato=/.test(location.hash))location.reload()})</script></body></html>`, { status: estado, headers: h });
}

export default async function puerta(req) {
  const url = new URL(req.url), lee = req.method === 'GET' || req.method === 'HEAD';
  if (lee && PUBLICO.includes(url.pathname)) return;
  if (url.pathname === '/salir') return new Response(null, { status: 303, headers: { ...SEGURO, Location: '/', 'Set-Cookie': SIN_SESION } });
  const pase = url.searchParams.get('sso6g');
  if (lee && pase !== null) {
    const d = await leerPase(pase);
    if (!d) return pantalla(401, 'Vuelve a entrar', 'El paso ha caducado.');
    if (!esSuya(d)) return pantalla(403, 'Esta plataforma no es tuya', 'Es de una sola persona. Si eres tú, entra con tu cuenta.', SIN_SESION);
    return new Response(null, { status: 303, headers: { ...SEGURO, Location: '/', 'Set-Cookie': await crearSesion() } });
  }
  if (await haySesion(req.headers.get('cookie'))) return;
  if (lee && (req.headers.get('accept') || '').includes('text/html')) return pantalla(401, 'Tu plataforma', 'Entra para ver tus cosas.');
  return new Response('{"error":"sesion"}', { status: 401, headers: { ...SEGURO, 'Content-Type': 'application/json' } });
}
