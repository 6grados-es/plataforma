// Repartir en la web lo que sueltas en la caja de Inicio, con tu ordenador apagado. Usa tu API key de Claude y tu clave de Notion, que
// están ocultas en este proyecto (WEB_CLAUDE, WEB_NOTION): las pone tu ordenador al guardar la API key en «Configuración».
// Aquí solo se crean y se archivan tareas tuyas. Las citas y las notas esperan a tu ordenador. Nada envía, paga ni borra.
import { base } from './_base.js';
import { decidir, diaEn } from './_captura-reparto.js';
import { crearEnNotion, archivarEnNotion } from './_notion-captura.js';
import { cierra, abre, llaveDe, deUrl } from './_cifra.js';

const prueba = k => (process.env.VERCEL ? '' : process.env[k] || '');   // las direcciones de prueba, solo fuera de Vercel
const claude = () => process.env.WEB_CLAUDE || '';
function notion() { try { const n = JSON.parse(process.env.WEB_NOTION || ''); return n.clave && n.base && n.persona ? n : null; } catch { return null; } }
export const hayClave = () => !!(claude() && notion());
async function llave() { const m = /^(ap-[a-f0-9]{16})\.([\w-]{43})$/.exec(process.env.WEB_LLAVE || ''); if (!m) throw new Error('llave'); return { id: m[1], k: await llaveDe(deUrl(m[2])) }; }
const llama = n => async (metodo, ruta, cuerpo) => {
  let r; try { r = await fetch((prueba('WEB_PRUEBA_NOTION') || 'https://api.notion.com/v1') + ruta, { method: metodo, headers: { Authorization: 'Bearer ' + n.clave, 'Notion-Version': '2025-09-03', 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo), signal: AbortSignal.timeout(15000) }); }
  catch { throw Object.assign(new Error('Notion no responde ahora mismo.'), { espera: true }); }
  if (r.ok) return r.json();
  throw Object.assign(new Error(r.status === 401 || r.status === 403 ? 'Notion no acepta tu clave.' : r.status === 404 ? 'Notion no encuentra esa tarea.' : 'Notion no lo ha aceptado (' + r.status + ').'), { status: r.status, espera: r.status === 429 || r.status >= 500 });
};
const TXT = new TextDecoder(), ENC = new TextEncoder();

// Hasta que no quede ninguna que pueda hacer, o se acabe el tiempo. Devuelve cuántas ha tocado.
export async function repartir(ms = 40000) {
  const n = notion(); if (!n) return 0;
  const { id: ap, k } = await llave(), fin = Date.now() + ms; let hechas = 0;
  while (Date.now() < fin) {
    const turno = crypto.randomUUID(), { fila } = await base('tomar', { llave: ap, turno, decide: !!claude() }, 'mi_web_captura'); if (!fila) break;
    hechas++; await una(fila, turno, k, n);
  }
  return hechas;
}
async function una(f, turno, k, n) {
  const at = c => 'captura|' + f.id + '|' + c, sale = async (c, v) => cierra(k, ENC.encode(JSON.stringify(v)), at(c)), entra = async (c, v) => (v ? JSON.parse(TXT.decode(await abre(k, v, at(c)))) : null);
  const marca = p => base('marcar', { id: f.id, turno, quitar: f.quitar, ...p }, 'mi_web_captura'), N = llama(n);
  let hechos = {};
  try {
    const x = await entra('x', f.x); x.creada = Math.min(x.creada, new Date(f.creada).getTime());   // el reloj del móvil puede ir adelantado
    let plan = await entra('plan', f.plan); hechos = await entra('hechos', f.hechos) || {};
    const crea = i => crearEnNotion(N, n, { titulo: plan.piezas[i].titulo, fecha: plan.piezas[i].fecha || diaEn(x.zona, Date.now()), creada: x.creada, repetida: f.tocada, salvo: Object.values(hechos).map(h => h.id),
      detalle: plan.piezas.length === 1 && x.texto.trim().length > plan.piezas[i].titulo.length + 40 ? x.texto : '' }).then(t => ({ tipo: 'tarea', ...t }));
    const guarda = async mas => marca({ hechos: await sale('hechos', hechos), ...mas });
    if (f.quitar) {
      let falta = false;
      for (let i = 0; plan && i < plan.piezas.length; i++) {
        const p = plan.piezas[i]; let h = hechos[i];
        if (!h && p.tipo === 'tarea' && f.tocada) h = hechos[i] = await crea(i);   // pudo quedarse a medias: se localiza para retirarla
        if (!h || h.quitado || h.tipo === 'nota') continue;
        if (h.tipo !== 'tarea') { falta = true; continue; }
        try { await archivarEnNotion(N, h.id); } catch (e) { if (e.status !== 404) throw e; }
        h.quitado = true; await guarda({});
      }
      return await guarda(falta ? { toca: 'mac', suelta: true } : { estado: 'quitada', suelta: true });
    }
    if (!plan) {
      plan = { piezas: await decidir({ clave: claude(), texto: x.texto, creada: x.creada, zona: x.zona }, prueba('WEB_PRUEBA_CLAUDE') ? { url: prueba('WEB_PRUEBA_CLAUDE') } : undefined), por: 'clave', en: Date.now() };
      plan = await entra('plan', (await marca({ plan: await sale('plan', plan) })).fila.plan);
    }
    let falta = false;
    for (let i = 0; i < plan.piezas.length; i++) {
      if (hechos[i]) continue;
      if (plan.piezas[i].tipo !== 'tarea') { falta = true; continue; }
      hechos[i] = await crea(i); await guarda({});
    }
    await guarda(falta ? { toca: 'mac', suelta: true } : { estado: 'hecha', suelta: true });
  } catch (e) {
    if (e.message === 'base' || e.message === 'turno') return;   // sin base no se puede contar: el turno caduca y sigue otro
    // Si no se sabe si la tarea llegó a crearse, se deja un minuto para que Notion la enseñe.
    const nota = await sale('nota', String(e.message).slice(0, 200)).catch(() => null), para = !e.espera;
    await marca({ nota, parada: para, espera: 70, suelta: true, hechos: await sale('hechos', hechos) }).catch(() => {});
  }
}
