// web-capturas.mjs — la caja de Inicio en tu web, vista desde tu ordenador. Lo que sueltas en el móvil queda cifrado en la base (web/
// capturas.sql) y lo reparte uno solo a la vez: este ordenador si está encendido; la función de la web, con tu API key, si no.
// Lo usa captura.mjs como `nube`. Solo con la web abierta («abierto» en ajustes.json): lo que se escribe ahí le llega a tu Capturador.
// La API key que pones en «Configuración» se deja también, oculta, en tu proyecto de Vercel, con tu clave de Notion si tus tareas viven
// allí. Para eso hace falta `web.vercel` en ajustes.json: { "proyecto": "prj_…", "equipo": "team_…", "claves": "<archivo con VERCEL_TOKEN=…>" }.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { cierra, abre, llaveDe, deUrl } from './web-cifra.mjs';

const ENC = new TextEncoder(), DEC = new TextDecoder(), TURNO = 3 * 60000;
const lee = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const env = (f, k) => { try { return (fs.readFileSync(f.replace(/^~(?=\/)/, os.homedir()), 'utf8').match(new RegExp('^\\s*(?:export\\s+)?' + k + '\\s*=\\s*["\']?([^"\'\\s]+)', 'm')) || [])[1] || null; } catch { return null; } };
export function rpcCapturas(casa) {
  const b = lee(path.join(casa, 'llave.json')); if (!b || !b.url || !b.anon || !b.llave) return null;
  return async (accion, p) => { const r = await fetch(b.url.replace(/\/$/, '') + '/rest/v1/rpc/mi_web_captura_mac', { method: 'POST', headers: { apikey: b.anon, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_llave: b.llave, p_accion: accion, p: p || {} }), signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error('base ' + r.status); return r.json(); };
}

export function crearNube({ casa, rpc = rpcCapturas(casa), ajustes, ahora = Date.now, cada = 20000, api = 'https://api.vercel.com' }) {
  if (!rpc) return null;
  // El turno se guarda: al reiniciar, este ordenador sigue siendo el mismo y no espera a que caduque lo que ya tenía.
  const fTurno = path.join(casa, 'turno'); let turno; try { turno = fs.readFileSync(fTurno, 'utf8').trim(); } catch { turno = randomUUID(); fs.writeFileSync(fTurno, turno, { mode: 0o600 }); }
  // Con qué abrir: la llave de la web y, si la cambiaste, las de antes (llaves-viejas), que solo sirven para lo que se cerró con ellas.
  const llaves = new Map();
  async function llave(id) { if (!llaves.has(id)) { const a = /^ap-[a-f0-9]{16}$/.test(id) && (lee(path.join(casa, 'aparatos', id + '.json')) || lee(path.join(casa, 'llaves-viejas', id + '.json'))); if (!a) return null; llaves.set(id, await llaveDe(deUrl(a.llave))); } return llaves.get(id); }
  const at = (id, c) => 'captura|' + id + '|' + c;
  const sale = async (c, campo, v) => cierra(await llave(c.llaveWeb), ENC.encode(JSON.stringify(v)), at(c.id, campo));
  const entra1 = async (f, campo) => (f[campo] ? JSON.parse(DEC.decode(await abre(await llave(f.llave), f[campo], at(f.id, campo)))) : null);
  const mias = new Map(), subidas = new Map(), tengo = new Set(); let ultima = 0, prisa = true;

  async function sincronizar({ vivas, hechas, entra, une }) {
    const cambiadas = [...vivas.values(), ...hechas.values()].filter(c => c.nube && mias.has(c.id) && subidas.get(c.id) !== c.version);
    const alguna = [...vivas.values()].some(c => c.nube);
    if (!prisa && !cambiadas.length && !tengo.size && ahora() - ultima < (alguna ? Math.min(5000, cada) : cada)) return;
    const t = ahora(), van = cambiadas.map(c => [c.id, c.version]), conto = [...tengo], cambios = [];
    for (const c of cambiadas) cambios.push({ id: c.id, otra: c.otra || 0, estado: c.estado || null, parada: !!(c.mal && (c.mal.para || c.mal.clave)), nota: c.mal ? await sale(c, 'nota', c.mal.msg) : null, ...(c.plan ? { plan: await sale(c, 'plan', c.plan) } : {}), ...(Object.keys(c.hechos).length ? { hechos: await sale(c, 'hechos', c.hechos) } : {}) });
    const { filas } = await rpc('sincronizar', { turno, cambios, tengo: conto });
    prisa = false; ultima = ahora(); for (const [id, v] of van) subidas.set(id, v); conto.forEach(id => tengo.delete(id));
    const ahoraMias = new Map();
    for (const f of filas) {
      try {
        if (!(await llave(f.llave))) { console.error('captura: no tengo la llave de un apunte de la web'); continue; }
        const lo = { plan: await entra1(f, 'plan'), hechos: await entra1(f, 'hechos'), quitar: f.quitar, estado: f.estado, otra: f.otra, heredada: f.tocada };
        if (!vivas.has(f.id) && !hechas.has(f.id)) { const x = await entra1(f, 'x'); entra({ id: f.id, texto: x.texto, creada: Math.min(x.creada, new Date(f.creada).getTime()), zona: x.zona, llaveWeb: f.llave }); }
        if (f.estado) { une(f.id, lo); tengo.add(f.id); prisa = true; continue; }
        // Aquí ya está acabada y allí todavía no lo saben: se cuenta en la vuelta siguiente.
        if (hechas.has(f.id) && !f.quitar) { subidas.delete(f.id); prisa = true; } else une(f.id, lo);
        ahoraMias.set(f.id, t + TURNO - 30000);
      } catch (e) { console.error('captura: no puedo abrir un apunte de la web:', e.message); }
    }
    mias.clear(); for (const [id, h] of ahoraMias) mias.set(id, h);
  }
  const mia = id => (mias.get(id) || 0) > ahora();
  async function fijar(c, plan) {
    if (!mia(c.id)) throw Object.assign(new Error('Ahora lo tiene la web.'), { espera: true, status: 409 });
    let r; try { r = await rpc('plan', { id: c.id, turno, plan: await sale(c, 'plan', plan) }); } catch { throw Object.assign(new Error('Sin conexión con tu web.'), { espera: true, status: 503 }); }
    return entra1({ id: c.id, llave: c.llaveWeb, plan: r.plan }, 'plan');
  }
  // Deshacer desde aquí algo que nació en la web: se dice allí, y desde ese momento es de quien tenga el turno. `false`: allí ya no está.
  const quitar = async id => { const r = await rpc('quitar', { id }); prisa = true; return r.esta; };

  // ---------- la API key, oculta en tu Vercel ----------
  async function clave(k) {
    const v = ((ajustes() || {}).web || {}).vercel, token = v && env(String(v.claves || ''), 'VERCEL_TOKEN');
    if (!v || !token) return k ? 'API key guardada en tu ordenador. En la web no: falta «web.vercel» en ajustes.json.' : 'API key quitada de tu ordenador.';
    const q = (ruta, metodo = 'GET', cuerpo) => fetch(api + ruta + (ruta.includes('?') ? '&' : '?') + 'teamId=' + encodeURIComponent(v.equipo), { method: metodo, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: cuerpo ? JSON.stringify(cuerpo) : undefined, signal: AbortSignal.timeout(20000) })
      .then(async r => { if (!r.ok) throw new Error('Vercel ' + r.status); return r.status === 204 ? {} : r.json().catch(() => ({})); });
    const P = '/projects/' + encodeURIComponent(v.proyecto);
    try {
      if (k) {
        const n = (ajustes() || {}).tareas_notion, t = n && (process.env.NOTION_TOKEN || env('~/.config/notion/credentials', 'NOTION_TOKEN')), pon = [{ key: 'WEB_CLAUDE', value: k }];
        if (t) pon.push({ key: 'WEB_NOTION', value: JSON.stringify({ clave: t, base: n.base, persona: n.persona }) });
        for (const x of pon) await q('/v10' + P + '/env?upsert=true', 'POST', { ...x, type: 'sensitive', target: ['production'] });
      } else for (const e of (await q('/v10' + P + '/env')).envs || []) if (['WEB_CLAUDE', 'WEB_NOTION'].includes(e.key)) await q('/v9' + P + '/env/' + e.id, 'DELETE');
      // Las funciones leen las claves al publicarse: se vuelve a publicar lo mismo que hay.
      const d = ((await q('/v6/deployments?projectId=' + encodeURIComponent(v.proyecto) + '&target=production&state=READY&limit=1')).deployments || [])[0]; if (!d) throw new Error('sin publicación');
      await q('/v13/deployments?forceNew=1', 'POST', { name: d.name, deploymentId: d.uid, target: 'production' });
      return k ? 'API key guardada. En la web, en un minuto.' : 'API key quitada. En la web, en un minuto.';
    } catch (e) { console.error('captura: Vercel no lo ha aceptado:', e.message); return k ? 'Guardada en tu ordenador, pero en la web no se ha podido. Guárdala otra vez.' : 'Quitada de tu ordenador, pero en la web no se ha podido. Quítala otra vez.'; }
  }
  return { sincronizar, mia, fijar, quitar, clave, mira: () => { prisa = true; } };
}
