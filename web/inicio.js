// Lo que se ve la primera vez en un dispositivo: lo empareja con tu ordenador y abre la plataforma.
import { azar, aUrl, deUrl, llaveDe, cierraOrden, abreRespuesta } from './cifra.js';
const $ = i => document.getElementById(i), di = (t, p, boton, a = '/') => { $('t').textContent = t; $('p').textContent = p || ''; $('b').hidden = !boton; if (boton) { $('b').textContent = boton; $('b').onclick = () => location.replace(a); } };
const bd = new Promise((ok, mal) => { const r = indexedDB.open('plataforma', 1); r.onupgradeneeded = () => r.result.createObjectStore('c'); r.onsuccess = () => ok(r.result); r.onerror = () => mal(r.error); });
const cosa = async (modo, f) => { const t = (await bd).transaction('c', modo), r = f(t.objectStore('c')); return new Promise((ok, mal) => { t.oncomplete = () => ok(r.result); t.onerror = () => mal(t.error); }); };
const motor = async (que, b) => { const r = await fetch('/api/w/' + que, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); if (r.status === 401) { location.replace('/'); await new Promise(() => {}); } if (!r.ok) throw new Error('motor'); return r.json(); };
function aparato() {
  const u = navigator.userAgent, s = /iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) ? 'iPad' : /Android/.test(u) ? 'Android' : /Mac/.test(u) ? 'Mac' : /Windows/.test(u) ? 'Windows' : 'Dispositivo';
  return (/Edg\//.test(u) ? 'Edge' : /Firefox\//.test(u) ? 'Firefox' : /Chrome\//.test(u) ? 'Chrome' : /Safari\//.test(u) ? 'Safari' : 'Navegador') + ' en ' + s;
}
async function emparejar(codigo) {
  const [alta, secreto] = codigo.split('.'), id = crypto.randomUUID(), bytes = azar(32);
  di('Emparejando este dispositivo…', 'Tu Mac tiene que estar encendido.');
  let v = await motor('pedir', { id, aparato: alta, cola: false, x: await cierraOrden(await llaveDe(deUrl(secreto)), alta, id, { m: 'ALTA', t: Date.now(), c: { llave: aUrl(bytes), nombre: aparato() } }) });
  for (const hasta = Date.now() + 40000; v.vivo && v.estado !== 'hecha' && Date.now() < hasta;) v = await motor('recoger', { id, parte: 0 });
  if (v.estado !== 'hecha') return di(v.vivo ? 'Tu Mac no ha contestado' : 'Tu Mac está apagado', 'Enciéndelo, pide otro código en tu plataforma y vuelve a leerlo.');
  if (v.x === 'no') return di('Ese código ya no vale', 'Vale una vez y diez minutos. En tu Mac, abre Configuración y pide otro.');
  const llave = await llaveDe(bytes), r = JSON.parse(new TextDecoder().decode((await abreRespuesta(llave, id, [v.x])).cuerpo));
  await cosa('readwrite', s => { s.clear(); return s.put({ id: r.id, llave }, 'aparato'); });   // la llave entra como «no se puede sacar»
  return true;
}
// En un ordenador no se apunta con la cámara: se copia el enlace. Y si es el Mac de la plataforma, no hace falta emparejar nada.
function pideEmparejar() {
  const u = navigator.userAgent, tactil = navigator.maxTouchPoints > 1, enlace = 'en tu Mac abre Configuración, pulsa «Abrir en otro dispositivo», copia el enlace y ábrelo aquí.';
  if (/Macintosh/.test(u) && !tactil) return di('¿Estás en tu Mac?', 'Si es el de tu plataforma, ábrela aquí mismo, sin emparejar nada. Si es otro ordenador, ' + enlace, 'Abrirla en este Mac', 'http://localhost:4700/');
  if (/Windows|X11|CrOS/.test(u) && !/Android/.test(u)) return di('Empareja este ordenador', 'Para abrirla aquí, ' + enlace);
  return di('Empareja este dispositivo', 'Abre tu plataforma en el Mac, entra en Configuración, pulsa «Abrir en otro dispositivo» y apunta con la cámara al código.');
}
async function empezar() {
  if (!('serviceWorker' in navigator) || !window.CompressionStream) return di('Este navegador no vale', 'Actualízalo o ábrela con Chrome o Safari al día.');
  const m = /^#aparato=(alta-[a-f0-9]{16}\.[\w-]{43})$/.exec(location.hash); let codigo = m ? m[1] : null;
  try { codigo = codigo || sessionStorage.getItem('aparato'); sessionStorage.removeItem('aparato'); } catch {}
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  if (codigo && (await emparejar(codigo)) !== true) return;
  const sin = new URLSearchParams(location.search).get('sin');
  if (!(await cosa('readonly', s => s.get('aparato')))) return pideEmparejar();
  if (sin && !codigo) return di(sin === 'apagado' ? 'Tu Mac está apagado' : sin === 'quitado' ? 'Este dispositivo ya no está emparejado' : 'Tu Mac no contesta', sin === 'quitado' ? 'En tu Mac, abre Configuración y léelo otra vez.' : 'En este dispositivo aún no hay nada guardado para enseñarte. Enciéndelo y vuelve a intentarlo.', 'Reintentar');
  await navigator.serviceWorker.register('/sw.js'); await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller) await new Promise(k => { navigator.serviceWorker.addEventListener('controllerchange', k, { once: true }); setTimeout(k, 3000); });
  if (!navigator.serviceWorker.controller) return di('Casi está', 'Vuelve a abrirla.', 'Abrir');
  location.replace('/');
}
addEventListener('hashchange', () => { if (/^#aparato=/.test(location.hash)) location.reload(); });   // el enlace abierto en esta misma pestaña no la recarga
empezar().catch(() => di('No se ha podido abrir', 'Comprueba tu conexión.', 'Reintentar'));
