// poner-al-dia.mjs — apunta en tu plataforma lo que ya tienes en el ordenador, sin gastar créditos de Claude.
//
//   node poner-al-dia.mjs                              añade a la pestaña Skills las skills de ~/.claude/skills que falten
//   node poner-al-dia.mjs --apps                       además, abre la pestaña Apps (con tu plataforma de clientes la primera)
//   node poner-al-dia.mjs --app "Nombre|dirección|para qué sirve"     añade una app (se puede repetir; abre la pestaña)
//   node poner-al-dia.mjs --analisis                   además, instala la skill de análisis sistémico y su regla
//   --carpeta <ruta>                                   si la plataforma no está en Documentos
//
// Solo añade: no borra ni cambia nada de lo que ya hay, se puede repetir, y antes de escribir guarda una copia de datos.js.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';

const casa = os.homedir();
const args = process.argv.slice(2);
const tiene = n => args.includes(n);
const valores = n => args.flatMap((a, i) => (a === n && args[i + 1] ? [args[i + 1]] : []));
const di = t => console.log('  ' + t);

const documentos = [process.env.OneDrive, casa].filter(Boolean).flatMap(b => [path.join(b, 'Documents'), path.join(b, 'Documentos')]);
const nubes = [path.join(casa, 'Library/Mobile Documents/com~apple~CloudDocs'), process.env.OneDrive, casa].filter(Boolean);
const busca = (nombre, fichero) => [...documentos, ...nubes].map(b => path.join(b, nombre)).find(c => fs.existsSync(path.join(c, fichero)));

const carpeta = valores('--carpeta')[0] || busca('Plataforma', 'datos.js');
if (!carpeta || !fs.existsSync(path.join(carpeta, 'datos.js'))) {
  console.error('No encuentro la carpeta «Plataforma». Repite la orden añadiendo al final: --carpeta "ruta de la carpeta"');
  process.exit(1);
}
const DATOS = path.join(carpeta, 'datos.js');
const SKILLS = path.join(casa, '.claude', 'skills');

// ---------- análisis sistémico ----------
if (tiene('--analisis')) {
  const r = await fetch('https://raw.githubusercontent.com/6grados-es/6g-skills/main/analisis-sistemico/SKILL.md');
  const texto = r.ok ? await r.text() : '';
  if (!/^---\r?\n[\s\S]*name: analisis-sistemico/.test(texto)) { console.error('No he podido bajar la skill de análisis sistémico. No he cambiado nada.'); process.exit(1); }
  fs.mkdirSync(path.join(SKILLS, 'analisis-sistemico'), { recursive: true });
  fs.writeFileSync(path.join(SKILLS, 'analisis-sistemico', 'SKILL.md'), texto);
  const alLado = path.join(path.dirname(path.resolve(carpeta)), 'Cerebro');
  const cerebro = fs.existsSync(path.join(alLado, 'CLAUDE.md')) ? alLado : busca('Cerebro', 'CLAUDE.md');
  const reglas = cerebro ? path.join(cerebro, 'CLAUDE.md') : path.join(casa, '.claude', 'CLAUDE.md');
  const antes = fs.existsSync(reglas) ? fs.readFileSync(reglas, 'utf8') : '';
  if (!antes.includes('analisis-sistemico')) {
    fs.mkdirSync(path.dirname(reglas), { recursive: true });
    fs.appendFileSync(reglas, (antes && !antes.endsWith('\n') ? '\n' : '') +
      '\n- Regla: cada vez que me equivoque o el usuario diga «otra vez lo mismo», uso la skill analisis-sistemico: busco por qué ha pasado, lo arreglo de raíz en el cerebro y lo digo en una línea «Anotado en…».\n');
  }
  di('Análisis sistémico: instalada, con su regla en ' + reglas);
}

// ---------- datos.js (se lee y se escribe igual que servidor.mjs) ----------
const caja = { window: {} };
vm.runInNewContext(fs.readFileSync(DATOS, 'utf8'), caja, { timeout: 1000 });
if (!caja.window.PLATAFORMA) { console.error('datos.js no se entiende. No he cambiado nada.'); process.exit(1); }
const d = JSON.parse(JSON.stringify(caja.window.PLATAFORMA));
const eran = JSON.stringify(d);
for (const k of ['skills', 'apps', 'quitadas']) d[k] = Array.isArray(d[k]) ? d[k] : [];
d.desbloqueado = d.desbloqueado || {}; d.areas = d.areas || {};

// Las de 6 Grados llevan su texto corto; las demás, el de su propio SKILL.md.
const CONOCIDAS = {
  'mockup-ascii': { titulo: 'Bocetos en ASCII', area: 'Diseño', icono: '✏️', para: 'Dibuja en el chat cómo quedaría una web, una historia o un cartel antes de hacerlo', palabras: 'hazme un boceto de…' },
  'analisis-sistemico': { titulo: 'Que un error no se repita', area: 'Orden', icono: '🔧', para: 'Cuando Claude se equivoca, busca por qué y lo deja arreglado en tu cerebro', palabras: 'otra vez lo mismo' },
  whatsapp: { titulo: 'Leer tu WhatsApp', area: 'Mensajes', icono: '💬', para: 'Lee un chat, busca, baja archivos y deja mensajes escritos', palabras: 'qué WhatsApp tengo sin contestar' },
};
const AREAS = { 'Diseño': '🎨', Orden: '🗂️', Mensajes: '💬', Otras: '🧩' };
function leerSkill(nombre) {
  const t = fs.readFileSync(path.join(SKILLS, nombre, 'SKILL.md'), 'utf8').replace(/^﻿/, '').replace(/\r/g, '');
  const cab = (t.match(/^---\n([\s\S]*?)\n---/) || [])[1] || '';
  const m = cab.match(/^description:[ \t]*(?:[>|][+-]?[ \t]*\n((?:[ \t]+.*\n?)+)|(.*))$/m);
  const desc = (m ? m[1] || m[2] : '').replace(/\s+/g, ' ').trim().replace(/^(["'])([\s\S]*)\1$/, '$2');
  const frase = desc.split(/(?<=[.!?])\s/)[0] || '';
  return frase.length > 140 ? frase.slice(0, 137).replace(/\s+\S*$/, '') + '…' : frase.replace(/\.$/, '');
}
const puestas = [];
const carpetas = fs.existsSync(SKILLS) ? fs.readdirSync(SKILLS).filter(n => fs.existsSync(path.join(SKILLS, n, 'SKILL.md'))).sort() : [];
for (const n of carpetas) {
  const ruta = '~/.claude/skills/' + n;
  if (d.skills.some(s => s.nombre === n || String(s.ruta || '').replace(/\\/g, '/').endsWith('/skills/' + n))) continue;
  const c = CONOCIDAS[n] || { titulo: (n[0].toUpperCase() + n.slice(1)).replace(/[-_]/g, ' '), area: 'Otras', icono: '🧩', para: leerSkill(n), palabras: '' };
  if (!d.areas[c.area]) d.areas[c.area] = AREAS[c.area];
  d.skills.push({ nombre: n, ...c, barra: '/' + n, activada: true, programada: null, estado: 'lista', llama_a: [], ruta });
  puestas.push(c.titulo);
}
if (d.skills.length) d.desbloqueado.skills = true;
di(puestas.length ? 'Skills añadidas: ' + puestas.join(', ') : 'Skills: no faltaba ninguna');

// ---------- apps ----------
const nuevas = valores('--app').map(t => t.split('|').map(x => x.trim()));
if (tiene('--apps') || nuevas.length) {
  const CLIENTES = 'https://clientes.6grados.es';
  const sinBarra = u => String(u || '').replace(/\/$/, '');
  const quitada = u => d.quitadas.some(q => sinBarra(q.url) === sinBarra(u));
  if (!d.apps.some(a => sinBarra(a.url).startsWith(CLIENTES)) && !quitada(CLIENTES)) {
    d.apps.unshift({ nombre: 'Tu plataforma de 6 Grados', figura: 'birrete', para: 'Tus sesiones, tus recursos y tus próximos pasos', tipo: 'web', url: CLIENTES, estado: 'lista' });
  }
  for (const [nombre, donde, para] of nuevas) {
    if (!nombre || !donde) { di('No añado «' + (nombre || donde || '') + '»: falta el nombre o la dirección'); continue; }
    if (d.apps.some(a => a.nombre === nombre || sinBarra(a.url || a.abrir) === sinBarra(donde))) continue;
    const web = /^https?:\/\//i.test(donde);
    d.apps.push({ nombre, figura: 'app', para: para || '', tipo: web ? 'web' : 'app de escritorio', [web ? 'url' : 'abrir']: donde, estado: 'lista' });
  }
  d.desbloqueado.apps = true;
  if (d.visibles && d.visibles.apps === false) di('La pestaña Apps está escondida en «Configuración»: enciéndela ahí');
  di('Apps: ' + d.apps.filter(a => a.tipo !== 'artefacto').map(a => a.nombre).join(', '));
}

if (JSON.stringify(d) === eran) { di('Tu plataforma ya estaba al día. No he cambiado nada.'); }
else {
  const f = new Date(), dos = n => String(n).padStart(2, '0');
  d.actualizado = dos(f.getDate()) + '-' + dos(f.getMonth() + 1) + '-' + f.getFullYear();
  const copia = DATOS + '.copia-' + f.toISOString().replace(/\D/g, '').slice(0, 14);
  fs.copyFileSync(DATOS, copia);
  fs.writeFileSync(DATOS + '.tmp', '// Los datos de tu plataforma. Los rellena Claude (reglas en INSTRUCCIONES.md) y los cambia la propia web.\nwindow.PLATAFORMA = ' + JSON.stringify(d, null, 1) + ';\n');
  fs.renameSync(DATOS + '.tmp', DATOS);
  di('Hecho. Recarga la página de tu plataforma (http://localhost:4700) para verlo.');
}
