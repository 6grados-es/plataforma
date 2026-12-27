// Una casa de prueba con todo lo que se enciende en ajustes.json: un Notion de mentira, un cerebro con dos fichas y un registro de rutinas.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export const ON = { tareas: true, calendario: true, decisiones: true, procesos: true };
export const YO = '11111111-1111-1111-1111-111111111111', ANA = '22222222-2222-2222-2222-222222222222', BASE = '33333333-3333-3333-3333-333333333333';
export const hoy = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date());
const mas = n => { const d = new Date(hoy() + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const id = n => '00000000-0000-0000-0000-' + String(n).padStart(12, '0');

// Un Notion de mentira, con lo justo de notion-rest.js: guarda en un JSON y entiende los filtros que usa tareas-notion.mjs.
export const NOTION = `
const fs = require('fs'), F = __dirname + '/notion.json';
const lee = () => JSON.parse(fs.readFileSync(F, 'utf8')), pon = d => fs.writeFileSync(F, JSON.stringify(d, null, 1));
const P = (p, n) => (p.properties || {})[n] || {};
const prop = { title: (p, n) => (P(p, n).title || []).map(t => t.plain_text ?? t.text.content).join(''), people: (p, n) => (P(p, n).people || []).map(x => x.id),
  status: (p, n) => P(p, n).status?.name || '', relation: (p, n) => (P(p, n).relation || []).map(x => x.id) };
const pasa = (p, f) => { if (f.and) return f.and.every(x => pasa(p, x)); const n = f.property, d = (P(p, n).date?.start || '').slice(0, 10);
  if (f.people) { const l = prop.people(p, n); return f.people.contains ? l.includes(f.people.contains) : f.people.does_not_contain ? !l.includes(f.people.does_not_contain) : l.length > 0; }
  if (f.select) return P(p, n).select?.name === f.select.equals;
  if (f.checkbox) return !!P(p, n).checkbox === f.checkbox.equals;
  if (f.status) return f.status.equals ? prop.status(p, n) === f.status.equals : prop.status(p, n) !== f.status.does_not_equal;
  if (f.timestamp) return Date.parse(p.created_time) >= Date.parse(f.created_time.on_or_after);
  if (f.title) return f.title.equals !== undefined ? prop.title(p, n) === f.title.equals : prop.title(p, n).includes(f.title.contains);
  if (f.date) return !!d && (!f.date.equals || d === f.date.equals) && (!f.date.on_or_before || d <= f.date.on_or_before) && (!f.date.on_or_after || d >= f.date.on_or_after);
  throw new Error('filtro ' + JSON.stringify(f)); };
const normId = x => String(x).replace(/-/g, '');
const pagina = i => { const p = lee().paginas.find(x => normId(x.id) === normId(i)); if (!p) throw new Error('no está'); return p; };
module.exports = { prop, normId, getPage: async i => pagina(i), queryAll: async (ds, o) => { if (lee().caido) throw new Error('Notion no responde'); return lee().paginas.filter(p => pasa(p, o.filter)); },
  getBlockChildren: async i => lee().bloques.filter(b => normId(b.parent.page_id || b.parent.block_id) === normId(i)),
  appendBlocks: async (i, l) => { const d = lee(), r = l.map((b, k) => ({ ...b, id: '99999999-0000-0000-0000-' + String(d.bloques.length + k).padStart(12, '0'), parent: { page_id: i }, has_children: false })); r.forEach(b => b[b.type].rich_text.forEach(t => { t.plain_text = t.text.content; })); d.bloques.push(...r); pon(d); return { results: r }; },
  createPage: async (parent, properties, hijos, o) => { const d = lee(), p = { id: '88888888-0000-0000-0000-' + String(d.paginas.length).padStart(12, '0'), url: 'https://www.notion.so/nueva', parent, properties: { Archivado: { checkbox: false }, 'Estado de tarea': { status: { name: 'Pendiente' } }, ...properties }, icon: o.icon, created_by: { id: 'bot' }, created_time: new Date().toISOString() }; d.paginas.push(p); pon(d); return p; },
  updatePage: async (i, props) => { const d = lee(), p = d.paginas.find(x => normId(x.id) === normId(i)); Object.assign(p.properties, props); pon(d); return p; },
  _call: async (m, r, c) => { if (r === '/users/me') return { id: 'bot' };
    if (/^\\/data_sources\\/.*\\/query$/.test(r)) return { results: await module.exports.queryAll(null, c) }; if (m === 'POST' && r === '/pages') { const p = await module.exports.createPage(c.parent, c.properties, c.children, { icon: c.icon }), d = lee(); d.paginas.find(x => x.id === p.id).created_time = new Date().toISOString(); pon(d); return p; } if (m === 'PATCH' && r.startsWith('/pages/')) return module.exports.updatePage(r.slice(7), c.properties);
    const i = r.split('/').pop(), d = lee(), b = d.bloques.find(x => normId(x.id) === normId(i)); if (!b) throw new Error('no está'); if (m === 'PATCH') { for (const k of Object.keys(c)) Object.assign(b[k], c[k]); (b[b.type].rich_text || []).forEach(t => { t.plain_text = t.plain_text && !t.text ? t.plain_text : t.text.content; t.type = 'text'; }); pon(d); } return b; } };
`;
const tarea = (n, titulo, fecha, o = {}) => ({ id: id(n), url: 'https://www.notion.so/' + id(n).replace(/-/g, ''), parent: { data_source_id: o.base || BASE }, created_by: { id: o.creada || 'bot' }, created_time: '2026-01-01T00:00:00Z',
  properties: { Nombre: { title: [{ plain_text: titulo, text: { content: titulo } }] }, Fecha: { date: fecha ? { start: fecha } : null }, EquipoT: { people: [{ id: o.de || YO }] }, Bandeja: { select: o.bandeja === null ? null : { name: 'Bandeja' } },
    Archivado: { checkbox: false }, 'Estado de tarea': { status: { name: o.estado || 'Pendiente' } }, Orden: { number: o.orden ?? null }, 'ítem principal': { relation: o.padre ? [{ id: id(o.padre) }] : [] } } });
const bloque = (n, tipo, texto, en, mas_ = {}) => ({ id: id(n), type: tipo, has_children: false, parent: { page_id: id(en) }, [tipo]: { rich_text: [{ type: 'text', plain_text: texto, text: { content: texto }, annotations: {} }], ...mas_ } });

export function conExtras(m, google) {   // deja la configuración entera en la casa temporal de montar()
  const n = path.join(m.casa, 'notion'); fs.mkdirSync(n); fs.writeFileSync(path.join(n, 'notion-rest.js'), NOTION);
  fs.writeFileSync(path.join(n, 'notion.json'), JSON.stringify({ paginas: [
    tarea(1, '🥷 Tareas varias', hoy()), tarea(2, '✔️ Pedir azulejos · 10 min', hoy(), { padre: 1, orden: 2 }), tarea(3, 'Preparar la visita', hoy(), { orden: 1 }), tarea(4, 'Llamar al gestor', mas(-3)), tarea(5, 'Revisar el contrato', mas(2)),
    tarea(6, 'Sin día', null), tarea(7, 'Ya hecha', hoy(), { estado: 'Completada' }), tarea(8, 'Cortar los vídeos', mas(-1), { de: ANA, bandeja: null }), tarea(9, 'De otro a otro', hoy(), { de: ANA, creada: ANA }), tarea(10, 'Seguimiento a Marta', mas(1)), tarea(11, 'De otra base', hoy(), { base: id(77) })],
  bloques: [bloque(51, 'to_do', 'Medir la pared', 3, { checked: false }), bloque(52, 'paragraph', 'Llevar el metro', 3), bloque(53, 'to_do', 'De otra', 8, { checked: false })] }));
  const c = path.join(m.casa, 'Cerebro'); fs.mkdirSync(path.join(c, 'fichas'), { recursive: true }); for (const d of ['resultados', 'fuentes']) fs.mkdirSync(path.join(c, d));
  fs.writeFileSync(path.join(c, 'fichas', 'obra.md'), '# Obra\nLa reforma de la cocina y sus plazos.\nTambién: cocina\n\n## Ahora\n- Empezada el lunes · ene-26\n\n## Cómo se hace\n- Se mide dos veces · ene-26\n\n## Lo que sé\n- Proveedor: [[azulejos]] · ene-26\n');
  fs.writeFileSync(path.join(c, 'fichas', 'azulejos.md'), '# Azulejos\nDónde se compran.\n\n## Ahora\n\n## Cómo se hace\n\n## Lo que sé\n- Tardan una semana · ene-26\n');
  fs.writeFileSync(path.join(c, 'INDICE.md'), '## Obras\n- [[obra]] — La reforma\n- [[azulejos]] — Dónde se compran\n');
  const g = (...a) => execFileSync('git', ['-C', c, '-c', 'user.name=Ana', '-c', 'user.email=ana@ejemplo.test', '-c', 'commit.gpgsign=false', ...a], { stdio: 'ignore' }); g('init', '-q'); g('add', '-A'); g('commit', '-q', '-m', 'Primera ficha');
  fs.writeFileSync(path.join(m.casa, 'pasada.log'), `[${hoy()} 00:01:00] ▶ pasada\n[${hoy()} 00:01:05]   ✓ recogida\n[${hoy()} 00:02:00] ■ fin\n`);
  fs.writeFileSync(path.join(m.casa, 'permiso.json'), JSON.stringify({ client_id: 'i', client_secret: 's', refresh_token: 'r' }));
  const a = { cerebro: true, tareas: true, calendario: true, revisar: true, dia: { pasada_log: path.join(m.casa, 'pasada.log'), avisos_log: path.join(m.casa, 'no'), aviso_reunion_log: path.join(m.casa, 'no'), r_automatizar: path.join(m.casa, 'no'), recogida: path.join(m.casa, 'no') },
    tareas_notion: { cliente: path.join(n, 'notion-rest.js'), base: BASE, persona: YO, nombres: { [ANA]: 'Ana' } } };
  if (google) a.calendario_fijo = { permiso: path.join(m.casa, 'permiso.json'), cuenta: 'ana@ejemplo.test', calendarios: [{ id: 'ana@ejemplo.test', nombre: 'Personal', color: '#4285f4', principal: true, marcado: true }, { id: 'taller@ejemplo.test', nombre: 'Taller', color: '#0b8043' }] };
  fs.writeFileSync(path.join(m.conf, 'ajustes.json'), JSON.stringify(a)); return { n, c, a };
}
