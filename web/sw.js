// Vive en tu navegador. La página pide sus datos como en tu ordenador; esto los cifra, los pide al ordenador y abre lo que vuelve.
// Si el ordenador está apagado, enseña la copia que dejó. La llave llega al entrar con tu cuenta y no se puede sacar del navegador.
/*CIFRA*/
const COLA = new Set(/*COLA*/[]);
// Lo último visto de esto se queda en el dispositivo, cifrado, para abrir al momento. El Buzón y el Cerebro, no.
const GUARDA = /^\/api\/(datos|estado|dia|capturas|tareas|tareas\/proximos|tareas\/seguimiento|calendario|calendario\/lista|decisiones|propuestas|rutinas-reales|rutinas-fallos)$/;
const APAGADO = 'Tu Mac está apagado o sin conexión.';

let bd = null;
const abreBd = () => bd || (bd = new Promise((ok, mal) => { const r = indexedDB.open('plataforma', 1); r.onupgradeneeded = () => r.result.createObjectStore('c'); r.onsuccess = () => ok(r.result); r.onerror = () => { bd = null; mal(r.error); }; }));
const cosa = async (modo, f) => { const t = (await abreBd()).transaction('c', modo), r = f(t.objectStore('c')); return new Promise((ok, mal) => { t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => mal(t.error); }); };
const lee = k => cosa('readonly', s => s.get(k)), pon = (k, v) => cosa('readwrite', s => s.put(v, k));
const guarda = async (ap, ruta, j) => pon('visto:' + ruta, { t: Date.now(), x: await cierra(ap.llave, new TextEncoder().encode(JSON.stringify(j)), 'visto|' + ruta) });
async function visto(ap, ruta) { try { const v = await lee('visto:' + ruta); return v ? { t: v.t, j: JSON.parse(new TextDecoder().decode(await abre(ap.llave, v.x, 'visto|' + ruta))) } : null; } catch { return null; } }

// La llave de la web: se pide una vez, con la sesión, y se queda. Si el ordenador la ha cambiado, se vuelve a pedir.
let pidiendo = null;
async function miLlave(otra) {
  const ap = await lee('aparato'); if (ap && ap.comun && !otra) return ap;
  pidiendo = pidiendo || motor('llave', {}).then(async j => {
    const n = { id: j.id, llave: await llaveDe(deUrl(j.llave)), comun: true };
    if (!ap || ap.id !== n.id) await cosa('readwrite', s => { s.clear(); return s.put(n, 'aparato'); });
    return n;
  }).finally(() => { pidiendo = null; });
  return pidiendo.catch(e => { if (ap) return ap; throw e; });
}
async function copia(ap, ruta) {
  const nombre = nombreCopia(ruta); if (!nombre) return null;
  try {
    const v = await motor('copia', { clave: await huella(nombre) }); if (!v.x) return null;
    const { cab, cuerpo } = await abreRespuesta(ap.llave, 'copia|' + nombre, [v.x]);
    return { t: Math.max(cab.de, Date.parse(v.visto) || 0), j: JSON.parse(new TextDecoder().decode(cuerpo)) };   // hasta que se apagó, seguía igual
  } catch { return null; }
}

const falla = (tipo, m, s) => Object.assign(new Error(m), { tipo, status: s || 503 });
async function dice(m) { for (const c of await self.clients.matchAll({ type: 'window' })) c.postMessage(m); }
async function motor(que, b) {
  for (let i = 0; ; i++) {
    let r; try { r = await fetch('/api/w/' + que, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b), cache: 'no-store' }); }
    catch { if (i < 2) { await new Promise(k => setTimeout(k, 600 * (i + 1))); continue; } throw falla('red', 'Sin conexión a internet.'); }
    if (r.status === 401) { dice({ que: 'sesion' }); throw falla('sesion', 'Tienes que volver a entrar.', 401); }
    if (r.status >= 500 && i < 2) { await new Promise(k => setTimeout(k, 600 * (i + 1))); continue; }   // el mismo id: el ordenador no lo hace dos veces
    if (!r.ok) throw falla('motor', 'La web no responde ahora mismo.');
    return r.json();
  }
}
async function alMac(ap, m, r, c, seg) {
  const id = crypto.randomUUID(), cola = m === 'POST' && COLA.has(r) && !(r === '/api/rayo' && c && (c.proceso !== undefined || c.texto !== undefined)), hasta = Date.now() + (m === 'GET' ? 45000 : 60000);
  let v = await motor('pedir', { id, aparato: ap.id, cola, x: await cierraOrden(ap.llave, ap.id, id, { m, r, c, t: Date.now() }) });
  while (v.vivo && v.estado !== 'hecha' && v.estado !== 'no' && Date.now() < hasta) v = await motor('recoger', { id, parte: 0 });
  if (v.estado === 'hecha') {
    if (v.x === 'no') { const n = seg ? null : await miLlave(true).catch(() => null); if (n && n.id !== ap.id) return alMac(n, m, r, c, true); dice({ que: 'quitado' }); throw falla('quitado', 'Tu Mac no reconoce esta sesión: vuelve a entrar.', 403); }
    const partes = [v.x]; for (let i = 1; i < v.de; i++) partes.push((await motor('recoger', { id, parte: i })).x);
    dice({ que: 'mac', encendido: true }); return abreRespuesta(ap.llave, id, partes);
  }
  if (cola) { await pon('apuntadas', ((await lee('apuntadas')) || 0) + 1); dice({ que: 'mac', encendido: false, visto: v.visto, apuntadas: await lee('apuntadas') }); return { enCola: true }; }
  if (!v.vivo) { dice({ que: 'mac', encendido: false, visto: v.visto, apuntadas: await lee('apuntadas') }); throw falla('apagado', m === 'GET' ? APAGADO : APAGADO + ' No se ha hecho.'); }
  throw falla('lento', m === 'GET' ? 'Tu Mac tarda en contestar.' : 'Tu Mac no ha contestado: comprueba si se ha hecho antes de repetirlo.', 504);
}
const json = (j, s = 200) => new Response(JSON.stringify(j), { status: s, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const nota = m => new Response(String(m || 'No se ha podido abrir.'), { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });   // en su propia pestaña
const enCurso = new Map();
async function api(req, u) {
  let ap; try { ap = await miLlave(); } catch (e) { return json({ error: e.message, web: e.tipo }, e.status || 500); }
  const ruta = u.pathname + u.search;
  if (req.method === 'GET') {
    let p = enCurso.get(ruta); if (!p) { p = alMac(ap, 'GET', ruta).finally(() => enCurso.delete(ruta)); enCurso.set(ruta, p); }
    try {
      const { cab, cuerpo } = await p;
      if (!/json/.test(cab.t)) return archivo(req, cab, cuerpo);
      const txt = new TextDecoder().decode(cuerpo);
      if (req.mode === 'navigate' && cab.s !== 200) return nota(JSON.parse(txt).error);
      if (cab.s === 200 && GUARDA.test(u.pathname)) await guarda(ap, ruta, JSON.parse(txt)).catch(() => {});
      return new Response(txt, { status: cab.s, headers: { 'Content-Type': cab.t, 'Cache-Control': 'no-store' } });
    } catch (e) {
      const v = e.tipo === 'sesion' || e.tipo === 'quitado' ? null : (e.tipo !== 'red' && await copia(ap, ruta)) || (GUARDA.test(u.pathname) ? await visto(ap, ruta) : null);
      if (v) { dice({ que: 'guardado', de: v.t }); return json(v.j); }
      if (req.mode === 'navigate') return nota(e.message);
      return json({ error: e.message, web: e.tipo }, e.status || 500);
    }
  }
  try {
    const r = await alMac(ap, req.method, ruta, await req.json().catch(() => ({})));
    if (!r.enCola) return new Response(r.cuerpo, { status: r.cab.s, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
    const est = ((await visto(ap, '/api/estado')) || {}).j || {}, pp = ((await visto(ap, '/api/propuestas')) || {}).j || {};
    return json({ ok: true, enCola: true, ...(u.pathname === '/api/rayo' ? est.rayo : u.pathname.startsWith('/api/propuestas/') ? { lista: pp.lista || [] } : {}) });
  } catch (e) { return json({ error: e.message, web: e.tipo }, e.status || 500); }
}
// La caja de Inicio. Lo que sueltas se cierra aquí y se guarda en la base antes de nada; después se avisa a tu Mac o, si está apagado, a la
// función que lo reparte con tu API key. Lo que nació en tu Mac sale de su copia.
let repartiendo = 0, delMac = { t: 0, l: [] };
const atado = (id, c) => 'captura|' + id + '|' + c, abreJ = async (ap, id, c, x) => (x ? JSON.parse(new TextDecoder().decode(await abre(ap.llave, x, atado(id, c)))) : null);
async function apunte(ap, f, v) {
  try {
    const x = await abreJ(ap, f.id, 'x', f.x), plan = await abreJ(ap, f.id, 'plan', f.plan), hechos = await abreJ(ap, f.id, 'hechos', f.hechos) || {}, nota = await abreJ(ap, f.id, 'nota', f.nota);
    return { id: f.id, texto: x.texto, creada: x.creada, estado: f.estado || (f.quitar ? 'quitando' : f.parada ? 'fallo' : plan || f.quien ? 'procesando' : 'guardada'), nota: f.parada && nota || '',
      espera: !f.estado && !f.parada && !v.vivo && (f.toca === 'mac' || !v.clave),
      piezas: ((plan || {}).piezas || []).map((p, i) => (hechos[i] ? { ...hechos[i], hecha: true } : { tipo: p.tipo, titulo: p.titulo, fecha: p.fecha || null, hora: p.hora || null })) };
  } catch { return null; }   // cerrado con una llave de antes: lo recoge tu Mac
}
const pide = b => motor('captura', b);
function reparte(ev, ya) { if (!ya && Date.now() - repartiendo < 10000) return; repartiendo = Date.now(); ev.waitUntil(pide({ que: 'repartir' }).catch(() => {})); }   // sigue aunque cierres la página
async function capturas(ev, ruta) {
  let ap; try { ap = await miLlave(); } catch (e) { return json({ error: e.message, web: e.tipo }, e.status || 500); }
  const mac = (r, c) => alMac(ap, 'POST', r, c).then(x => new Response(x.cuerpo, { status: x.cab.s, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } }));
  try {
    if (ev.request.method === 'GET') {
      const v = await pide({ que: 'lista' }), l = (await Promise.all(v.filas.map(f => apunte(ap, f, v)))).filter(Boolean), est = ((await visto(ap, '/api/estado')) || {}).j || {};
      if (Date.now() - delMac.t > 60000) { const c = await copia(ap, '/api/capturas'); delMac = { t: Date.now(), l: c ? c.j.lista || [] : [] }; }
      if (v.clave && v.filas.some(f => !f.estado && !f.parada && f.toca === 'todos' && !(v.vivo && f.quien === 'mac'))) reparte(ev);
      const j = { ...(est.captura || {}), clave: v.clave, lista: l.concat(delMac.l.filter(c => !l.some(x => x.id === c.id))).sort((a, b) => b.creada - a.creada) };
      await guarda(ap, '/api/capturas', j).catch(() => {}); return json(j);
    }
    const b = await ev.request.json().catch(() => ({}));
    if (ruta === '/api/capturas') {
      if (typeof b.texto !== 'string' || !b.texto.trim() || b.texto.length > 20000) return json({ error: 'es demasiado largo: suéltalo en dos veces', no_vale: true }, 400);
      const v = await pide({ que: 'guardar', id: b.id, llave: ap.id, x: await cierra(ap.llave, new TextEncoder().encode(JSON.stringify({ texto: b.texto, creada: b.creada, zona: b.zona })), atado(b.id, 'x')) });
      if (v.vivo) ev.waitUntil(alMac(ap, 'POST', '/api/capturas/mira', {}).catch(() => {})); else if (v.clave) reparte(ev, true);
      return json({ captura: await apunte(ap, v.fila, v) });
    }
    if (ruta === '/api/capturas/quitar' || ruta === '/api/capturas/reintentar') {
      const v = await pide({ que: ruta.endsWith('quitar') ? 'quitar' : 'otra', id: b.id }); if (!v.fila) { delMac.t = 0; return await mac(ruta, { id: b.id }); }
      if (v.vivo) ev.waitUntil(alMac(ap, 'POST', '/api/capturas/mira', {}).catch(() => {})); else if (v.fila.toca === 'todos') reparte(ev, true);
      return json({ captura: await apunte(ap, v.fila, v) });
    }
    return json({ error: 'La API key se pone en tu ordenador.' }, 403);
  } catch (e) {
    const v = ev.request.method === 'GET' && e.tipo !== 'sesion' && e.tipo !== 'quitado' ? await visto(ap, '/api/capturas') : null; if (v) return json({ ...v.j, sin: true });
    return json({ error: e.message, web: e.tipo }, e.status || 500);
  }
}
// Fotos, audios y documentos. Safari pide los audios a trozos: se le dan.
function archivo(req, cab, b) {
  const h = { 'Content-Type': cab.t, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'bytes', 'Content-Security-Policy': "default-src 'none'; sandbox" };
  if (cab.d) h['Content-Disposition'] = 'attachment';
  // Un archivo del cerebro se abre en su pestaña, aislado como en tu ordenador: su código no puede leer nada de aquí ni pedir nada en tu nombre.
  if (cab.a) { h['Content-Security-Policy'] = 'sandbox allow-scripts allow-popups'; h['Referrer-Policy'] = 'no-referrer'; if (cab.t === 'application/pdf') delete h['Content-Security-Policy']; }
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') || '');
  if (!m || (!m[1] && !m[2])) return new Response(b, { status: cab.s, headers: h });
  const n = b.length, i = m[1] ? Number(m[1]) : Math.max(0, n - Number(m[2])), f = m[1] && m[2] ? Math.min(n - 1, Number(m[2])) : n - 1;
  if (i > f || i >= n) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + n } });
  return new Response(b.slice(i, f + 1), { status: 206, headers: { ...h, 'Content-Range': `bytes ${i}-${f}/${n}` } });
}
// datos.js: al momento con lo último visto; la página pregunta después y, si ha cambiado, se pone al día sola.
async function datos() {
  const js = (j, de) => new Response('window.PLATAFORMA=' + JSON.stringify(j.datos) + ';window.PLATAFORMA_WEB=' + JSON.stringify({ version: j.version, de }) + ';', { headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' } });
  let ap = null, porque = 'llave'; try { ap = await miLlave(); } catch (e) { porque = e.tipo || 'llave'; }
  if (ap) {
    const v = await visto(ap, '/api/datos') || await copia(ap, '/api/datos'); if (v) return js(v.j, v.t);
    try { const { cab, cuerpo } = await alMac(ap, 'GET', '/api/datos'); if (cab.s === 200) { const j = JSON.parse(new TextDecoder().decode(cuerpo)); await guarda(ap, '/api/datos', j); return js(j, Date.now()); } porque = 'error'; }
    catch (e) { porque = e.tipo || 'error'; }
  }
  return new Response('document.documentElement.style.display="none";location.replace("/?sin=' + encodeURIComponent(porque) + '");', { headers: { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' } });
}
async function portada(req) {
  if (await lee('aparato')) { const r = await fetch('/app.html', { cache: 'no-store' }).catch(() => null); if (r && r.ok) return new Response(r.body, { status: 200, headers: r.headers }); }
  return fetch(req);   // sin sesión contesta la puerta; la primera vez, la página que lo prepara
}
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('message', e => {
  if (e.data === 'recogidas') e.waitUntil(pon('apuntadas', 0));
  if (e.data === 'salir') e.waitUntil(cosa('readwrite', s => s.clear()));   // al salir no se queda nada: ni lo visto ni la llave
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (u.origin !== self.location.origin || u.pathname.startsWith('/api/w/')) return;
  if (u.pathname === '/datos.js') return e.respondWith(datos());
  if (u.pathname === '/api/capturas' || u.pathname.startsWith('/api/capturas/')) return e.respondWith(capturas(e, u.pathname));
  if (u.pathname.startsWith('/api/')) return e.respondWith(api(e.request, u));
  if (e.request.mode === 'navigate' && e.request.method === 'GET' && u.pathname === '/' && !u.searchParams.has('sso6g') && !u.searchParams.has('sin')) return e.respondWith(portada(e.request));
});
