// La primera vez en un navegador: pide la llave (ya has entrado con tu cuenta), la guarda y abre la plataforma.
import { deUrl, llaveDe } from './cifra.js';
const $ = i => document.getElementById(i), di = (t, p, boton) => { $('t').textContent = t; $('p').textContent = p || ''; $('b').hidden = !boton; if (boton) $('b').textContent = boton; };
$('b').onclick = () => location.replace('/');
const bd = new Promise((ok, mal) => { const r = indexedDB.open('plataforma', 1); r.onupgradeneeded = () => r.result.createObjectStore('c'); r.onsuccess = () => ok(r.result); r.onerror = () => mal(r.error); });
const cosa = async (modo, f) => { const t = (await bd).transaction('c', modo), r = f(t.objectStore('c')); return new Promise((ok, mal) => { t.oncomplete = () => ok(r.result); t.onerror = () => mal(t.error); }); };
const SIN = { apagado: ['Tu Mac está apagado', 'Y todavía no ha dejado ninguna copia que enseñarte. Enciéndelo y vuelve a intentarlo.'], quitado: ['Vuelve a entrar', 'Tu Mac no reconoce esta sesión.'] };
async function empezar() {
  if (!('serviceWorker' in navigator) || !window.CompressionStream) return di('Este navegador no vale', 'Actualízalo o ábrela con Chrome o Safari al día.');
  const sin = new URLSearchParams(location.search).get('sin'); if (location.search || location.hash) history.replaceState(null, '', '/');
  if (sin) return di(...(SIN[sin] || ['Tu Mac no contesta', 'Vuelve a intentarlo en un momento.']), 'Reintentar');
  const ap = await cosa('readonly', s => s.get('aparato'));
  if (!ap || !ap.comun) {
    const r = await fetch('/api/w/llave', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }); if (r.status === 401) return location.replace('/'); if (!r.ok) throw new Error('llave');
    const j = await r.json(), llave = await llaveDe(deUrl(j.llave)); await cosa('readwrite', s => { s.clear(); return s.put({ id: j.id, llave, comun: true }, 'aparato'); });   // entra como «no se puede sacar»
  }
  await navigator.serviceWorker.register('/sw.js'); await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller) await new Promise(k => { navigator.serviceWorker.addEventListener('controllerchange', k, { once: true }); setTimeout(k, 3000); });
  if (!navigator.serviceWorker.controller) return di('Casi está', 'Vuelve a abrirla.', 'Abrir');
  location.replace('/');
}
empezar().catch(() => di('No se ha podido abrir', 'Comprueba tu conexión.', 'Reintentar'));
