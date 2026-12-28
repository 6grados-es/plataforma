// Prepara la carpeta que se publica: la misma página de la plataforma, sin ningún dato. Solo entran los archivos de esta lista.
//   node web/montar.mjs <carpeta de salida, nueva> [carpeta con favicon.svg, favicon-32.png y apple-touch-icon.png]
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { COLA } from '../web.mjs';

const WEB = path.dirname(fileURLToPath(import.meta.url)), RAIZ = path.join(WEB, '..'), [salida, iconos] = process.argv.slice(2);
if (!salida || fs.existsSync(salida)) { console.error('Dime una carpeta de salida que no exista.'); process.exit(1); }
const lee = (...p) => fs.readFileSync(path.join(...p), 'utf8'), pon = (n, t) => { const f = path.join(salida, n); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); };
const una = (s, a, b) => { if (s.split(a).length !== 2) throw new Error('no sale una vez: ' + a.slice(0, 60)); return s.replace(a, () => b); };

const CABEZA = '<link rel="icon" type="image/svg+xml" href="/favicon.svg"><link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><link rel="manifest" href="/manifest.webmanifest"><meta name="theme-color" content="#111111">';
const app = lee(RAIZ, 'index.html').replace(/<!--6g-icono-->[\s\S]*?<!--\/6g-icono-->/, () => CABEZA);
if (!app.includes(CABEZA) || app.split('<script src="datos.js"></script>').length !== 2) throw new Error('la página ha cambiado: revisa el icono y datos.js');
const huellas = [...app.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => "'sha256-" + createHash('sha256').update(m[1]).digest('base64') + "'").join(' ');
const FUENTES = "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com data:; ", FIN = "object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const CSP = { '/app.html': `default-src 'none'; script-src 'self' ${huellas}; ${FUENTES}img-src 'self' data: blob: https:; media-src 'self' blob:; connect-src 'self'; worker-src 'self'; manifest-src 'self'; frame-src 'self'; ${FIN}`,
  '/': `default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; ${FIN}` };
const cifra = lee(RAIZ, 'web-cifra.mjs');
const vercel = JSON.parse(lee(WEB, 'vercel.json'));
for (const [source, value] of Object.entries(CSP)) vercel.headers.push({ source, headers: [{ key: 'Content-Security-Policy', value }] });

pon('app.html', app); pon('index.html', lee(WEB, 'inicio.html')); pon('inicio.js', lee(WEB, 'inicio.js')); pon('cifra.js', cifra);
pon('sw.js', una(una(lee(WEB, 'sw.js'), '/*CIFRA*/', cifra.replace(/^export /gm, '')), '/*COLA*/[]', JSON.stringify(COLA)));
pon('middleware.js', lee(WEB, 'middleware.js')); for (const f of ['_sesion.js', '_base.js', 'w/pedir.js', 'w/recoger.js', 'w/copia.js', 'w/llave.js', '_captura.js', 'w/captura.js']) pon('api/' + f, lee(WEB, 'api', f));
pon('api/_cifra.js', cifra); for (const f of ['captura-reparto', 'notion-captura']) pon('api/_' + f + '.js', lee(RAIZ, f + '.mjs'));
pon('vercel.json', JSON.stringify(vercel, null, 2)); pon('package.json', JSON.stringify({ private: true, type: 'module', engines: { node: '22.x' } }));
// Los tamaños de Android son opcionales: el «m» llena el círculo del móvil, sin cerco blanco.
const deIconos = iconos || path.join(WEB, 'icono'), grandes = [['icono-192.png', '192x192', 'any'], ['icono-512.png', '512x512', 'any'], ['icono-512-m.png', '512x512', 'maskable']]
  .filter(([f]) => fs.existsSync(path.join(deIconos, f))).map(([f, sizes, purpose]) => ({ src: '/' + f, sizes, type: 'image/png', purpose }));
pon('manifest.webmanifest', JSON.stringify({ name: 'Mi plataforma', short_name: 'Plataforma', start_url: '/', display: 'standalone', background_color: '#ffffff', theme_color: '#111111', lang: 'es',
  icons: [{ src: '/favicon.svg', sizes: 'any', type: 'image/svg+xml' }, { src: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }, ...grandes] }));
for (const f of ['favicon.svg', 'favicon-32.png', 'apple-touch-icon.png', ...grandes.map(g => g.src.slice(1))]) fs.copyFileSync(path.join(deIconos, f), path.join(salida, f));
console.log(fs.readdirSync(salida, { recursive: true }).filter(f => fs.statSync(path.join(salida, f)).isFile()).sort().join('\n'));
