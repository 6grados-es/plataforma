// notion-captura.mjs — lo que sale de la caja de Inicio, en tu base de tareas de Notion. Lo usan tareas-notion.mjs, en tu ordenador, y la
// función de tu web (con tu ordenador apagado). `llama(método, ruta, cuerpo)` habla con Notion; aquí no hay ninguna clave.
// Notion pone sus propios ids y tarda unos segundos en enseñar lo recién creado. Por eso, si pudo haberse creado ya (`repetida`), antes de
// crearla se busca: tuya, con ese nombre y creada después de que lo apuntaras (Notion redondea esa hora al minuto). Quien llama deja pasar un minuto antes de repetir.
const limpio = t => String(t || '').normalize('NFC').replace(/\s+/g, ' ').trim();
const nombre = p => (p.properties?.Nombre?.title || []).map(t => t.plain_text ?? t.text?.content ?? '').join('');
const enlace = p => p.url || 'https://www.notion.so/' + String(p.id).replace(/-/g, '');
const trozos = t => { const r = []; for (let i = 0; i < t.length && r.length < 90; i += 1900) r.push({ type: 'text', text: { content: t.slice(i, i + 1900) } }); return r; };

export async function crearEnNotion(llama, { base, persona }, { titulo, fecha, creada, repetida, detalle, salvo = [] }) {
  const t = limpio(titulo).slice(0, 300), mia = { property: 'EquipoT', people: { contains: persona } }, busca = and => llama('POST', `/data_sources/${base}/query`, { filter: { and }, page_size: 50 }).then(r => r.results || []);
  if (repetida) {
    const ya = (await busca([mia, { property: 'Nombre', title: { equals: t } }, { timestamp: 'created_time', created_time: { on_or_after: new Date(creada - 120000).toISOString() } }])).find(p => !salvo.includes(p.id) && limpio(nombre(p)) === t);
    if (ya) return { id: ya.id, titulo: t, fecha: (ya.properties?.Fecha?.date?.start || fecha).slice(0, 10), url: enlace(ya) };
  }
  // Si ese día hay un bloque «Tareas varias», dentro de él: como al apuntarla en la pestaña Tareas.
  const varias = (await busca([mia, { property: 'Fecha', date: { equals: fecha } }, { property: 'Nombre', title: { contains: 'Tareas varias' } }, { property: 'Archivado', checkbox: { equals: false } }]))
    .find(p => limpio(nombre(p).replace(/[\p{Extended_Pictographic}\u200d\ufe0e\ufe0f\u20e3]/gu, '')).toLowerCase() === 'tareas varias');
  let p; try {
    p = await llama('POST', '/pages', { parent: { type: 'data_source_id', data_source_id: base }, icon: { type: 'emoji', emoji: '✔️' },
      properties: { Nombre: { title: [{ text: { content: t } }] }, EquipoT: { people: [{ id: persona }] }, Bandeja: { select: { name: 'Bandeja' } }, Fecha: { date: { start: fecha } }, ...(varias ? { 'ítem principal': { relation: [{ id: varias.id }] } } : {}) },
      ...(detalle ? { children: [{ object: 'block', type: 'paragraph', paragraph: { rich_text: trozos(detalle) } }] } : {}) });
  } catch (e) { e.creando = true; throw e; }   // no se sabe si llegó a crearse
  return { id: p.id, titulo: t, fecha, url: enlace(p) };
}
export const archivarEnNotion = (llama, id) => llama('PATCH', '/pages/' + id, { properties: { Archivado: { checkbox: true } } });
