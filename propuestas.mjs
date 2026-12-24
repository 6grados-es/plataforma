// Propuestas: lo que está en «Me lo propone» y espera tu sí en «Mis procesos › Qué toca ahora». Con `propuestas` en ajustes.json:
//   { "lista": "~/…/propuestas.json", "skills": ["node", "guion.mjs", "avisar"], "rutinas": ["/bin/sh", "guion.sh", "ejecutar"] }
// La lista la escriben tus guiones; aquí se lee, se comenta y se contesta. Al pulsar Ejecutar, a la orden se le añade el id.
import fs from 'node:fs';
import os from 'node:os';
import { spawn } from 'node:child_process';

const casa = r => typeof r === 'string' ? r.replace(/^~(?=\/|\\)/, os.homedir()) : r;
export function propuestas(cfg) {
  if (!cfg || typeof cfg !== 'object' || !cfg.lista) return null;
  const F = casa(cfg.lista);
  const leer = () => { try { const l = JSON.parse(fs.readFileSync(F, 'utf8') || '[]'); return Array.isArray(l) ? l : []; } catch { return []; } };
  const guardar = l => { const t = F + '.' + process.pid + '.tmp'; fs.writeFileSync(t, JSON.stringify(l, null, 1)); fs.renameSync(t, F); };
  const orden = p => { const o = p.tipo === 'rutina' ? cfg.rutinas : p.skill ? cfg.skills : null; return Array.isArray(o) && o.length ? o.map(casa) : null; };
  // La de una reunión caduca cuando empieza; la de una rutina, en su `caduca`.
  const vieja = p => p.estado === 'nueva' && (p.caduca ? Date.parse(p.caduca) < Date.now() : p.inicio > p.creada && Date.parse(p.inicio) < Date.now());
  // Una rutina en marcha tiene su proceso (`pid`). Si ya no está, se cortó: se puede repetir.
  const vive = p => { if (!p.pid) return Date.now() - Date.parse(p.en_marcha) < 60000; try { process.kill(p.pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
  const cortada = p => p.tipo === 'rutina' && p.estado === 'en marcha' && !vive(p);
  const ver = () => leer().map(p => ({ ...p, ...(cortada(p) ? { estado: 'fallo', nota: 'Se cortó a medias' } : vieja(p) ? { estado: 'caducada' } : {}), puede: !!orden(p) }));
  const mal = (s, error) => ({ s, j: { error } });
  return {
    ver,
    hacer(que, { id, texto, deshacer } = {}) {
      const l = leer(), p = l.find(x => x.id === id), ya = new Date().toISOString();
      if (!p) return mal(404, 'Esa propuesta ya no está');
      if (cortada(p)) p.estado = 'fallo';
      if (que === 'comentario') { p.comentario = String(texto || '').slice(0, 2000); p.comentada = ya; }
      else if (que === 'hecha') {   // ya lo ha hecho la persona, o esta vez no quiere: no se manda a nadie
        if (deshacer) { if (p.estado === 'ejecutada' && p.a_mano) { p.estado = 'nueva'; delete p.ejecutada; delete p.a_mano; delete p.nota; } }
        else if (p.estado === 'nueva' || p.estado === 'fallo') Object.assign(p, { estado: 'ejecutada', ejecutada: ya, a_mano: true, nota: p.tipo === 'rutina' ? 'Esta vez no' : 'Hecho por ti' });
        else return mal(409, 'La tiene Claude');
      } else if (que === 'ejecutar') {
        const o = orden(p);
        if (vieja(p) || (p.estado !== 'nueva' && p.estado !== 'fallo')) return mal(409, vieja(p) ? 'Ya ha caducado' : 'Ya se mandó');
        if (!o) return mal(400, 'Esta propuesta no tiene nada que lanzar: déjale un comentario');
        for (const k of ['nota', 'entregada', 'chat', 'chat_id', 'en_marcha', 'fallo', 'pid']) delete p[k];
        // «Enviada» es de quien recoge las skills; una rutina la hace su orden ya, así que nace en marcha.
        Object.assign(p, { enviada: ya }, p.tipo === 'rutina' ? { estado: 'en marcha', en_marcha: ya } : { estado: 'enviada' }); guardar(l);
        const h = spawn(o[0] === 'node' ? process.execPath : o[0], [...o.slice(1), p.id], { detached: true, stdio: 'ignore' });
        h.on('error', e => { const m = leer(), q = m.find(x => x.id === id); if (q) { Object.assign(q, { estado: 'fallo', fallo: new Date().toISOString(), nota: 'No ha arrancado: ' + e.code }); guardar(m); } }); h.unref();
        return { s: 200, j: { lista: ver() } };
      } else return mal(404, 'no existe');
      guardar(l); return { s: 200, j: { lista: ver() } };
    }
  };
}
