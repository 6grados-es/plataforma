#!/usr/bin/env node
// decisiones.mjs — la pestaña «Decisiones»: lo que tus rutinas dejan para que decidas, con opciones para marcar.
// Se enciende con `pantallas.decisiones` en datos.js. Lo escriben solo las RUTINAS: un chat pregunta en su chat.
//
// Órdenes (para tu IA; `node decisiones.mjs …` en esta carpeta):
//   anadir --rutina <id> <fichero.json|->   añade decisiones (una o una lista); <id> es el de una rutina de datos.js. Sin
//                             --rutina no entra ninguna nueva; para completar una que ya existe no hace falta.
//   ver [--todas]             por decidir [ ] y en manos de tu IA [~] (con --todas, también las cerradas [x] y [-])
//   en-ello <id> ["nota"]     ya está contestada y tu IA está con ella: sale de pendientes
//   una <id>                  el detalle, con lo que hay que hacer con cada opción (`haz`)
//   tomada <id> "qué se hizo" la marca como tomada (después de ejecutarla)
//   reabrir <id> | quitar <id>   (reabrir también vale para una descartada con la X)
// Estados: pendiente → en ello (pulsaste «Copiar para tu IA») → tomada | descartada (la X).
//
// Una decisión: { "id": "corto-y-unico", "titulo": "…", "contexto": "una o dos frases", "varias": false,
//   "enlaces": [{ "texto": "Propuesta", "url": "https://…" }],
//   "opciones": [{ "id": "a", "texto": "…", "haz": "qué hace tu IA si la eliges",
//                  "recomendada": true, "porque": "…", "sola": true (en «varias», quita las demás) }],
//   Opciones, las que hagan falta (dos o más). No pongas «Otra»: la tarjeta acaba siempre en una caja para escribir otra respuesta.
//   Lo que hace falta para decidir va DENTRO de la tarjeta: título, «contexto» y una opción por línea.
//   "detalle": [{ "titulo": "…" } | { "texto": "…" } | { "lista": ["…"] } | { "img": "/ruta/local.png|https://…", "pie": "…" }]
//              se despliega con «Ver más»; las imágenes se ven ahí y se amplían al pincharlas. Una ruta local se copia a
//              ~/.6grados/decisiones/img/ y se sirve desde la plataforma.
//   Al actualizar una que ya existe basta con mandar lo que cambia (id + campos): lo demás se queda.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const F = process.env.DECISIONES_FILE || path.join(os.homedir(), '.6grados', 'decisiones', 'decisiones.json');
const DIR = path.dirname(fileURLToPath(import.meta.url));
const ENLACE = 'http://localhost:' + (process.env.PLATAFORMA_PUERTO || 4700) + '/#decisiones';
const ahora = () => new Date().toISOString();

export function leer() {
  let t = '';
  try { t = fs.readFileSync(F, 'utf8').trim(); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  return t ? JSON.parse(t) : [];
}
function guardar(l) {
  fs.mkdirSync(path.dirname(F), { recursive: true });
  const tmp = F + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(l, null, 1));
  fs.renameSync(tmp, F);
}
// Pendiente = por decidir: ni tomada, ni descartada (la X), ni ya contestada y en manos de tu IA.
export const enEllo = (d) => d.estado === 'en ello';
export const pendiente = (d) => d.estado !== 'tomada' && d.estado !== 'descartada' && !enEllo(d);
const buscar = (l, id) => { const x = l.find((y) => y.id === id); if (!x) throw new Error('No hay ninguna decisión «' + id + '»'); return x; };

// Lo que cambias en la web: sus marcas y su comentario. Se guarda en cada clic.
export function responder({ id, elegidas, comentario }) {
  const l = leer(), d = buscar(l, id);
  if (!pendiente(d)) throw new Error('Esa decisión ya está ' + (enEllo(d) ? 'en manos de tu IA' : d.estado));
  if (Array.isArray(elegidas)) {
    const validas = d.opciones.map((o) => o.id);
    d.elegidas = elegidas.filter((x) => validas.includes(x));
    if (!d.varias) d.elegidas = d.elegidas.slice(0, 1);
  }
  if (typeof comentario === 'string') d.comentario = comentario.slice(0, 4000);
  d.respondida = ahora();
  guardar(l);
  return l;
}

// «Copiar para tu IA»: las contestadas salen de pendientes al momento. «volver» las devuelve con lo que había marcado.
export function entregar({ ids, volver }) {
  const l = leer();
  for (const id of [].concat(ids || [])) {
    const d = buscar(l, id);
    if (volver) { if (enEllo(d)) { d.estado = 'pendiente'; delete d.entregada; delete d.nota; } continue; }
    if (pendiente(d) && ((d.elegidas || []).length || (d.comentario || '').trim())) { d.estado = 'en ello'; d.entregada = ahora(); }
  }
  guardar(l);
  return l;
}

// La X de la web: fuera de las pendientes, sin hacer nada. «deshacer» la devuelve.
export function descartar({ id, deshacer }) {
  const l = leer(), d = buscar(l, id);
  if (d.estado === 'tomada') throw new Error('Esa decisión ya está tomada');
  if (deshacer) { d.estado = 'pendiente'; delete d.descartada; } else { d.estado = 'descartada'; d.descartada = ahora(); }
  guardar(l);
  return l;
}

const IMG = path.join(path.dirname(F), 'img');
// Una imagen del detalle: si es un archivo de este ordenador, se copia a img/ (con su id) y se sirve por /api/decisiones/img/<nombre>.
function imagen(id, src, n) {
  if (/^(https?:|data:image\/)/i.test(src) || src.startsWith('/api/decisiones/img/')) return src;
  const ruta = src.replace(/^file:\/\//, '').replace(/^~(?=\/)/, os.homedir());
  if (!fs.existsSync(ruta)) throw new Error(id + ': no encuentro la imagen ' + src);
  const ext = (path.extname(ruta) || '.png').toLowerCase();
  if (!['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg'].includes(ext)) throw new Error(id + ': la imagen tiene que ser png, jpg, webp, gif o svg');
  const nombre = `${id}-${n}${ext}`;
  fs.mkdirSync(IMG, { recursive: true }); fs.copyFileSync(ruta, path.join(IMG, nombre));
  return '/api/decisiones/img/' + nombre;
}
export function rutaImagen(nombre) {   // para el servidor: solo nombres de img/, nunca una ruta
  if (!/^[a-z0-9][a-z0-9-]*\.(png|jpe?g|webp|gif|svg)$/i.test(nombre || '')) return null;
  const r = path.join(IMG, nombre); return fs.existsSync(r) ? r : null;
}
const CONTEXTO = ['contexto', 'camino', 'puntos', 'detalle'];
function contexto(n) {
  const x = {};
  if ('contexto' in n) x.contexto = String(n.contexto || '');
  if ('camino' in n) x.camino = [].concat(n.camino || []).map(String);
  if ('puntos' in n) x.puntos = [].concat(n.puntos || []).map((p) => ({ t: String(p.t || ''), v: String(p.v || '') }));
  if ('detalle' in n) x.detalle = [].concat(n.detalle || []).map((b, i) => b.img ? { img: imagen(n.id, String(b.img), i), pie: b.pie || '' }
    : b.lista ? { lista: [].concat(b.lista).map(String) } : b.titulo ? { titulo: String(b.titulo) } : { texto: String(b.texto || '') });
  return x;
}

// De qué rutina viene: tiene que estar en `rutinas` de datos.js.
function rutinaDe(id, n) {
  if (!id) throw new Error(n.id + ': aquí solo dejan decisiones las rutinas (anadir --rutina <id>). Un chat pregunta en su chat.');
  const caja = { window: {} };
  vm.runInNewContext(fs.readFileSync(process.env.PLATAFORMA_DATOS || path.join(DIR, 'datos.js'), 'utf8'), caja, { timeout: 1000 });
  const todas = (caja.window.PLATAFORMA || {}).rutinas || [], suya = (x) => x.id === id || (x.ids || []).includes(id);
  const r = todas.find((x) => x.id === id || x.tarea_id === id) || todas.find((x) => suya(x) || (x.pasos || []).some(suya));   // también el paso de una que junta varias
  if (!r) throw new Error(n.id + ': no hay ninguna rutina «' + id + '» en datos.js. Un chat pregunta en su chat.');
  return { id: r.id, nombre: r.nombre || r.id };
}

function anadir(nuevas, rutina) {
  const l = leer();
  for (const n of [].concat(nuevas)) {
    if (!/^[a-z0-9][a-z0-9-]{1,60}$/.test(n.id || '')) throw new Error('id no vale: ' + n.id);
    const v0 = l.find((y) => y.id === n.id);
    if (v0 && !n.opciones) {   // solo el contexto (o el título) de una que ya existe
      if (v0.estado === 'tomada') throw new Error(n.id + ': ya está tomada');
      Object.assign(v0, contexto(n), n.titulo ? { titulo: n.titulo } : {}, 'enlaces' in n ? { enlaces: n.enlaces || [] } : {});
      continue;
    }
    if (!n.titulo || !Array.isArray(n.opciones) || n.opciones.length < 2) throw new Error(n.id + ': hace falta título y al menos dos opciones');
    const ids = n.opciones.map((o) => o.id);
    if (ids.some((x) => !x) || new Set(ids).size !== ids.length) throw new Error(n.id + ': cada opción lleva un id distinto');
    const v = l.find((y) => y.id === n.id);
    if (v && v.estado === 'tomada') throw new Error(n.id + ': ya está tomada; usa otro id o «reabrir»');
    const base = { id: n.id, titulo: n.titulo, contexto: '', varias: !!n.varias, enlaces: n.enlaces || [], opciones: n.opciones, ...contexto(n) };
    const de = v && !rutina ? {} : { rutina: rutinaDe(rutina, n) };
    Object.assign(base, de);
    if (v) Object.assign(v, base, { elegidas: (v.elegidas || []).filter((x) => ids.includes(x)) });
    else l.push({ ...base, elegidas: [], comentario: '', estado: 'pendiente', creada: ahora() });
  }
  guardar(l);
}

const textoElegidas = (d) => d.opciones.filter((o) => (d.elegidas || []).includes(o.id)).map((o) => o.texto).join(' · ');

const soyElPrograma = process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
if (soyElPrograma) {
  const [orden, a, b] = process.argv.slice(2);
  try {
    if (orden === 'anadir') {
      const r = process.argv.slice(3), i = r.indexOf('--rutina'), rutina = i >= 0 ? r.splice(i, 2)[1] || '' : '', f = r[0];
      anadir(JSON.parse(fs.readFileSync(!f || f === '-' ? 0 : f, 'utf8')), rutina);
      console.log('Apuntado. Se ve en Decisiones: ' + ENLACE);
    } else if (orden === 'ver') {
      const l = leer().filter((d) => a === '--todas' || pendiente(d) || enEllo(d));
      for (const d of l) console.log(`${d.estado === 'tomada' ? '[x]' : d.estado === 'descartada' ? '[-]' : enEllo(d) ? '[~]' : '[ ]'} ${d.id} · ${d.titulo}${textoElegidas(d) ? ' → ' + textoElegidas(d) : ''}${d.comentario ? ' («' + d.comentario + '»)' : ''}`);
      console.log(l.filter(pendiente).length + ' por decidir · ' + l.filter(enEllo).length + ' las tiene tu IA' + (a === '--todas' ? ' · ' + l.filter((d) => !pendiente(d) && !enEllo(d)).length + ' cerradas' : ''));
    } else if (orden === 'una') {
      console.log(JSON.stringify(buscar(leer(), a), null, 1));
    } else if (orden === 'tomada') {
      if (!b) throw new Error('Falta decir qué se ha hecho: tomada <id> "…"');
      const l = leer(), d = buscar(l, a);
      Object.assign(d, { estado: 'tomada', tomada: ahora(), hecho: b, respuesta: textoElegidas(d) });
      guardar(l);
      console.log('Tomada: ' + d.titulo);
    } else if (orden === 'en-ello') {
      const l = leer(), d = buscar(l, a);
      if (!pendiente(d) && !enEllo(d)) throw new Error('Esa decisión ya está ' + d.estado);
      Object.assign(d, { estado: 'en ello', entregada: d.entregada || ahora() }, b ? { nota: String(b).slice(0, 200) } : {});
      guardar(l);
      console.log('En ello: ' + d.titulo);
    } else if (orden === 'reabrir') {
      const l = leer(), d = buscar(l, a);
      d.estado = 'pendiente'; delete d.tomada; delete d.hecho; delete d.respuesta; delete d.descartada; delete d.entregada; delete d.nota;
      guardar(l);
    } else if (orden === 'quitar') {
      const l = leer(); buscar(l, a);
      guardar(l.filter((d) => d.id !== a));
    } else {
      console.log('Órdenes: anadir --rutina <id> <json|-> · ver [--todas] · una <id> · en-ello <id> ["nota"] · tomada <id> "qué se hizo" · reabrir <id> · quitar <id>');
    }
  } catch (e) { console.error(e.message); process.exit(1); }
}
