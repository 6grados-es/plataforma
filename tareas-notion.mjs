// tareas-notion.mjs — la pestaña «Tareas» cuando las tareas viven en una base de Notion. Habla con la web igual que tareas.mjs
// (leer, proximos, nueva, cambiar) y añade dos cosas: «Seguimiento», lo que has delegado y sigue sin hacer, y abrir una tarea por
// dentro sin salir de aquí. Se enciende en ajustes.json, que es donde van también los datos de cada uno:
//   "tareas_notion": { "cliente": "<ruta de notion-rest.js>", "base": "<id del data source>", "persona": "<tu id de Notion>",
//                      "nombres": { "<id de otra persona>": "Ana" } }
// La clave de Notion la lee ese cliente de su sitio: ni está aquí ni llega al navegador.
// La base necesita: Nombre, Fecha, EquipoT (personas), Bandeja (select), Archivado (casilla), Estado de tarea, Orden e ítem principal.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { crearEnNotion } from './notion-captura.mjs';

const err = (status, m) => Object.assign(new Error(m), { status });

export function crearTareas(conf = {}) {
  for (const k of ['cliente', 'base', 'persona']) if (!conf[k]) throw err(500, 'falta «' + k + '» en tareas_notion, en ajustes.json');
  const notion = createRequire(import.meta.url)(conf.cliente), DS = conf.base, YO = conf.persona, NOMBRES = conf.nombres || {};
  const T = p => notion.prop.title(p, 'Nombre');
  const fechaDe = p => (p.properties.Fecha?.date?.start || '').slice(0, 10) || null;
  const norm = t => String(t || '').normalize('NFC').replace(/[\p{Extended_Pictographic}‍︎️⃣]/gu, '').replace(/\s+/g, ' ').trim().toLowerCase();
  const esBloque = p => norm(T(p)) === 'tareas varias';
  const enlace = p => p.url || `https://www.notion.so/${String(p.id).replace(/-/g, '')}`;
  const hoy = () => execSync('TZ=Europe/Madrid date +%Y-%m-%d').toString().trim();
  const cacheBloque = new Map();   // id de un padre → ¿es un «Tareas varias»?
  async function padreEsVarias(id) {
    if (!cacheBloque.has(id)) cacheBloque.set(id, await notion.getPage(id).then(esBloque).catch(() => false));
    return cacheBloque.get(id);
  }

  // Recién apuntadas desde aquí: Notion tarda unos segundos en devolverlas al filtrar; mientras, se añaden a la lista.
  const recientes = new Map();
  function conRecientes(filas, vale) {
    for (const [id, r] of recientes) {
      if (Date.now() - r.en > 60000 || filas.some(p => p.id === id)) recientes.delete(id);
      else if (vale(r.t.fecha)) filas = filas.concat({ reciente: r.t });
    }
    return filas;
  }
  // «Hoy», con lo atrasado dentro.
  async function leer(fecha) {
    const h = hoy(), dia = /^\d{4}-\d{2}-\d{2}$/.test(fecha || '') ? fecha : h;
    const filas = await notion.queryAll(DS, { filter: { and: [
      { property: 'EquipoT', people: { contains: YO } },
      { property: 'Bandeja', select: { equals: 'Bandeja' } },
      { property: 'Fecha', date: dia === h ? { on_or_before: dia } : { equals: dia } },
      { property: 'Archivado', checkbox: { equals: false } },
      { property: 'Estado de tarea', status: { does_not_equal: 'Completada' } },
    ] } });
    for (const p of filas) if (esBloque(p)) cacheBloque.set(p.id, true);
    const vivas = filas.filter(p => !esBloque(p) && notion.prop.status(p, 'Estado de tarea') !== 'Completada');
    const varias = [], bloques = [];
    const fila = p => ({ id: p.id, titulo: T(p), fecha: fechaDe(p), url: enlace(p), orden: p.properties.Orden?.number ?? null });
    for (const p of vivas) {
      const padres = notion.prop.relation(p, 'ítem principal');
      let es = false;
      for (const id of padres) if (await padreEsVarias(id)) { es = true; break; }
      (es ? varias : bloques).push(fila(p));
    }
    for (const p of conRecientes(vivas, f => f <= dia && dia === h).filter(x => x.reciente)) varias.push(p.reciente);
    // Por `Orden`; las que no tienen, al final por orden alfabético.
    const orden = (a, b) => (a.orden === null) - (b.orden === null) || (a.orden ?? 0) - (b.orden ?? 0) || a.titulo.localeCompare(b.titulo, 'es');
    // Cuántas lleva hechas ese día. Las hechas se archivan.
    let hechas = null;
    try {
      const h = await notion.queryAll(DS, { filter: { and: [
        { property: 'EquipoT', people: { contains: YO } },
        { property: 'Fecha', date: { equals: dia } },
        { property: 'Estado de tarea', status: { equals: 'Completada' } },
      ] } });
      hechas = h.filter(p => !esBloque(p)).length;
    } catch { /* si falla, no se enseña la cuenta */ }
    // Lo atrasado, primero (lo más antiguo, arriba); después las varias y los bloques de hoy.
    const porFecha = (a, b) => String(a.fecha).localeCompare(String(b.fecha));
    return { fecha: dia, hoy: h, hechas, en: 'notion', tareas: varias.sort(orden).concat(bloques.sort(orden)).sort(porFecha) };
  }

  // «Próximos 7 días»: de mañana a dentro de 7 días, agrupadas por día como una vista de Notion agrupada por fecha.
  async function proximos() {
    const h = hoy(), mas = n => { const d = new Date(h + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
    const filas = await notion.queryAll(DS, { filter: { and: [
      { property: 'EquipoT', people: { contains: YO } },
      { property: 'Bandeja', select: { equals: 'Bandeja' } },
      { property: 'Fecha', date: { on_or_after: mas(1) } },
      { property: 'Fecha', date: { on_or_before: mas(7) } },
      { property: 'Archivado', checkbox: { equals: false } },
      { property: 'Estado de tarea', status: { does_not_equal: 'Completada' } },
    ] } });
    const dias = [];
    for (let i = 1; i <= 7; i++) dias.push({ fecha: mas(i), tareas: [] });
    const porDia = new Map(dias.map(d => [d.fecha, d.tareas]));
    for (const p of filas) {
      if (esBloque(p)) continue;
      const l = porDia.get(fechaDe(p)); if (!l) continue;
      l.push({ id: p.id, titulo: T(p), fecha: fechaDe(p), url: enlace(p), orden: p.properties.Orden?.number ?? null });
    }
    const orden = (a, b) => (a.orden === null) - (b.orden === null) || (a.orden ?? 0) - (b.orden ?? 0) || a.titulo.localeCompare(b.titulo, 'es');
    for (const d of dias) for (const p of conRecientes(filas, f => f === d.fecha).filter(x => x.reciente)) d.tareas.push(p.reciente);
    dias.forEach(d => d.tareas.sort(orden));
    return { hoy: h, dias };
  }

  // «Seguimiento»: lo delegado que aún no está hecho y tus propias tareas «Seguimiento a…». Delegada = de otra persona
  // (`EquipoT`), creada por ti o por tu integración de Notion. Solo se mira: las de otros no se tocan.
  let segCache = null;
  async function seguimiento() {
    if (segCache && Date.now() - segCache.en < 45000) return segCache.j;
    const yoBot = segCache?.bot || (await notion._call('GET', '/users/me')).id;
    const vivas = [{ property: 'Archivado', checkbox: { equals: false } }, { property: 'Estado de tarea', status: { does_not_equal: 'Completada' } }];
    const [otras, mias] = await Promise.all([
      notion.queryAll(DS, { filter: { and: [{ property: 'EquipoT', people: { does_not_contain: YO } }, { property: 'EquipoT', people: { is_not_empty: true } }, ...vivas] } }),
      notion.queryAll(DS, { filter: { and: [{ property: 'EquipoT', people: { contains: YO } }, { property: 'Nombre', title: { contains: 'eguimiento' } }, ...vivas] } }),
    ]);
    const fila = (p, quien) => ({ id: p.id, titulo: T(p), fecha: fechaDe(p), url: enlace(p), quien, mia: notion.prop.people(p, 'EquipoT').includes(YO),
      aceptada: (p.properties.Bandeja?.select?.name || '') === 'Bandeja', estado: notion.prop.status(p, 'Estado de tarea') || 'Pendiente', creada: (p.created_time || '').slice(0, 10) });
    const delegadas = otras.filter(p => [YO, yoBot].includes(p.created_by?.id) && !esBloque(p))
      .map(p => { const g = p.properties.EquipoT.people[0] || {}; return fila(p, NOMBRES[g.id] || (g.name || '').split(' ')[0] || 'Otra persona'); });
    const propias = mias.filter(p => /^\P{L}*seguimiento (?:a|con|de) /iu.test(T(p)))
      .map(p => fila(p, ((T(p).match(/seguimiento (?:a|con|de) ([\p{L}]+)/iu) || [])[1]) || 'Tú'));
    const orden = (a, b) => (a.fecha || '9999') .localeCompare(b.fecha || '9999') || a.titulo.localeCompare(b.titulo, 'es');
    const j = { hoy: hoy(), propias: propias.sort(orden), delegadas: delegadas.sort(orden) };
    segCache = { en: Date.now(), j, bot: yoBot };
    return j;
  }

  // Solo se tocan tus tareas de esa base; de la web llegan el id y el valor, nada más.
  async function tareaDeLaBase(id) {
    if (!/^[0-9a-f-]{32,36}$/i.test(id || '')) throw new Error('id no válido');
    const p = await notion.getPage(id);
    const ds = p.parent?.data_source_id || '';
    if (ds.replace(/-/g, '') !== DS.replace(/-/g, '')) throw new Error('esa página no es de tu base de tareas');
    return p;
  }
  // Mirar, cualquier tarea de la base (un enlace puede llevar a la de otro); cambiar, solo las tuyas.
  async function tareaMia(id) {
    const p = await tareaDeLaBase(id);
    if (!notion.prop.people(p, 'EquipoT').includes(YO)) throw new Error('no es una tarea tuya');
    return p;
  }

  // La del rayo (⚡ de cada tarea): tuya y todavía viva. El nombre se lee aquí, no llega de la web.
  async function una(id) {
    const p = await tareaMia(id);
    if (p.archived || p.in_trash || p.properties.Archivado?.checkbox || notion.prop.status(p, 'Estado de tarea') === 'Completada') throw err(404, 'esa tarea ya no está');
    return { id: p.id, titulo: T(p), fecha: fechaDe(p) };
  }

  // ---- La página de una tarea, para verla y tocarla dentro de la plataforma ----
  const EDITABLES = ['paragraph', 'heading_1', 'heading_2', 'heading_3', 'to_do', 'bulleted_list_item', 'numbered_list_item', 'toggle', 'quote', 'callout'];
  const trozo = t => ({ t: t.plain_text, href: t.href || null, b: !!t.annotations?.bold, i: !!t.annotations?.italic, s: !!t.annotations?.strikethrough, c: !!t.annotations?.code });
  async function bloques(id, nivel = 0) {
    const lista = await notion.getBlockChildren(id);
    const out = [];
    for (const b of lista) {
      const nodo = b[b.type] || {};
      const rt = nodo.rich_text || [];
      const x = { id: b.id, tipo: b.type, texto: rt.map(trozo),
        // Se edita solo si el texto es liso (sin enlaces, menciones ni formato): así guardar no le quita nada.
        editable: EDITABLES.includes(b.type) && rt.every(t => t.type === 'text' && !t.href && !Object.entries(t.annotations || {}).some(([k, v]) => k !== 'color' && v)) };
      if (b.type === 'to_do') x.marcado = !!nodo.checked;
      if (b.type === 'child_page') x.texto = [{ t: nodo.title || 'Página' }];
      if (b.type === 'image') x.src = nodo.file?.url || nodo.external?.url || null;
      if (b.type === 'bookmark' || b.type === 'link_preview' || b.type === 'embed') x.texto = [{ t: nodo.url, href: nodo.url }];
      if (b.has_children && nivel < 3 && b.type !== 'child_page' && b.type !== 'child_database') x.hijos = await bloques(b.id, nivel + 1);
      out.push(x);
    }
    return out;
  }
  async function pagina(id) {
    const p = await tareaDeLaBase(id);
    // `mia`: si es tuya se puede tocar; la de otro (Seguimiento) solo se lee.
    return { id: p.id, titulo: T(p), fecha: fechaDe(p), url: enlace(p), mia: notion.prop.people(p, 'EquipoT').includes(YO), bloques: await bloques(p.id) };
  }
  // Un bloque se toca solo si cuelga (hasta 4 niveles) de una tarea tuya.
  async function deLaTarea(bloqueId, paginaId) {
    await tareaMia(paginaId);
    let b = await notion._call('GET', `/blocks/${notion.normId(bloqueId)}`);
    const blk = b;
    for (let i = 0; i < 5; i++) {
      const par = b.parent || {};
      const pid = par.page_id || par.block_id;
      if (!pid) break;
      if (notion.normId(pid) === notion.normId(paginaId)) return blk;
      if (par.page_id) break;
      b = await notion._call('GET', `/blocks/${notion.normId(pid)}`);
    }
    throw new Error('ese bloque no es de esta tarea');
  }
  const rich = t => [{ type: 'text', text: { content: String(t).slice(0, 2000) } }];
  async function bloque({ pagina: pid, id, accion, valor } = {}) {
    if (!/^[0-9a-f-]{32,36}$/i.test(id || '')) throw new Error('id no válido');
    const b = await deLaTarea(id, pid);
    if (accion === 'marcar') {
      if (b.type !== 'to_do') throw new Error('no es una casilla');
      await notion._call('PATCH', `/blocks/${notion.normId(id)}`, { to_do: { checked: !!valor } });
    } else if (accion === 'texto') {
      if (!EDITABLES.includes(b.type)) throw new Error('ese bloque no se edita');
      await notion._call('PATCH', `/blocks/${notion.normId(id)}`, { [b.type]: { rich_text: rich(valor || '') } });
    } else throw new Error('acción no válida');
    return { ok: true };
  }
  // Escribir una línea nueva al final, con la nomenclatura de Notion: «[] » casilla, «- » viñeta, «# »/«## » título.
  async function anadir({ pagina: pid, texto } = {}) {
    await tareaMia(pid);
    let t = String(texto || '').trim(), tipo = 'paragraph', extra = {};
    if (!t) throw new Error('vacío');
    let m;
    if ((m = t.match(/^\[ ?\]\s+(.*)$/))) { tipo = 'to_do'; t = m[1]; extra = { checked: false }; }
    else if ((m = t.match(/^[-*]\s+(.*)$/))) { tipo = 'bulleted_list_item'; t = m[1]; }
    else if ((m = t.match(/^##\s+(.*)$/))) { tipo = 'heading_2'; t = m[1]; }
    else if ((m = t.match(/^#\s+(.*)$/))) { tipo = 'heading_1'; t = m[1]; }
    const r = await notion.appendBlocks(pid, [{ object: 'block', type: tipo, [tipo]: { rich_text: rich(t), ...extra } }]);
    return { ok: true, id: r.results?.[0]?.id || null };
  }

  // «Nueva tarea»: en tu bandeja y, si ese día hay un bloque «Tareas varias», dentro de él.
  async function nueva({ titulo, fecha } = {}) {
    const t = String(titulo || '').replace(/\s+/g, ' ').trim().slice(0, 300), f = fecha || hoy();
    if (!t) throw err(400, 'falta el nombre de la tarea');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f) || Number.isNaN(Date.parse(f)) || new Date(f + 'T12:00:00Z').toISOString().slice(0, 10) !== f) throw err(400, 'fecha no válida');
    const deEseDia = await notion.queryAll(DS, { filter: { and: [{ property: 'EquipoT', people: { contains: YO } }, { property: 'Fecha', date: { equals: f } },
      { property: 'Nombre', title: { contains: 'Tareas varias' } }, { property: 'Archivado', checkbox: { equals: false } }] } });
    const varias0 = deEseDia.find(esBloque);
    if (varias0) cacheBloque.set(varias0.id, true);
    const p = await notion.createPage({ type: 'data_source_id', data_source_id: DS }, {
      Nombre: { title: [{ text: { content: t } }] }, EquipoT: { people: [{ id: YO }] }, Bandeja: { select: { name: 'Bandeja' } }, Fecha: { date: { start: f } },
      ...(varias0 ? { 'ítem principal': { relation: [{ id: varias0.id }] } } : {}) }, undefined, { icon: '✔️' });
    const tarea = { id: p.id, titulo: t, fecha: f, url: enlace(p), orden: null };
    recientes.set(p.id, { en: Date.now(), t: tarea });
    return { tarea };
  }

  // Lo que sale de la caja de Inicio (captura.mjs). Notion pone su id y tarda en enseñarla: si pudo quedarse a medias, antes se busca.
  async function deCaptura(q) {
    try {
      const t = await crearEnNotion(notion._call, { base: notion.normId(DS), persona: YO }, { ...q, fecha: q.fecha || hoy() });
      recientes.set(t.id, { en: Date.now(), t: { ...t, orden: null } }); return t;
    } catch (e) { if (!e.creando || e.status >= 400 && e.status < 500) e.limpio = true; throw e; }   // seguro que no se creó: se reintenta sin esperar
  }

  async function cambiar({ id, accion, valor } = {}) {
    recientes.delete(id);
    const p = await tareaMia(id);
    let props;
    if (accion === 'nombre') {
      const t = String(valor || '').trim();
      if (!t || t.length > 500) throw new Error('nombre vacío');
      props = { Nombre: { title: [{ text: { content: t } }] } };
    } else if (accion === 'fecha') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(valor || '')) throw new Error('fecha no válida');
      props = { Fecha: { date: { start: valor } } };
    } else if (accion === 'archivar' || accion === 'desarchivar') {   // la ✕: quitarla
      props = { Archivado: { checkbox: accion === 'archivar' } };
    } else if (accion === 'hecha' || accion === 'deshacer-hecha') {   // la casilla: hecha = Completada + archivada
      const h = accion === 'hecha';
      props = { 'Estado de tarea': { status: { name: h ? 'Completada' : 'Pendiente' } }, Archivado: { checkbox: h } };
    } else throw new Error('acción no válida');
    await notion.updatePage(id, props);
    return { ok: true };
  }

  return { tarda: true, deCaptura, leer, proximos, nueva, seguimiento, cambiar, pagina, bloque, anadir, una };
}
