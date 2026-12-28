// La web publicada, de mentira y en este ordenador: la misma puerta, las mismas funciones y los mismos archivos que irían a Vercel, y una
// base en memoria que hace lo que web/base.sql. Con `baseUrl` se usa otra base (una Postgres de verdad, por ejemplo).
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { deUrl, llaveDe, cierraOrden, abreRespuesta, nombreCopia, huella } from '../../web-cifra.mjs';

const TXT = new TextDecoder(), RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const sha = t => createHash('sha256').update(t).digest('hex'), oye = s => new Promise(ok => s.listen(0, '127.0.0.1', () => ok(s.address().port)));
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const lee = req => new Promise(ok => { let c = ''; req.on('data', x => { c += x; }); req.on('end', () => ok(c)); });

export function baseEnMemoria({ clave, llave, persona }) {
  const b = { visto: 0, ordenes: new Map(), copias: new Map(), escritas: 0, todo: [] }, vive = () => Date.now() - b.visto < 25000;
  // Lo que hace web/capturas.sql. La prueba captura-web.test.mjs se pasa también con el SQL de verdad (PRUEBA_PG).
  const C = b.capturas = new Map(), ya = () => Date.now(), saca = c => { const { turno, desde, cambiada, ...f } = c; return JSON.parse(JSON.stringify(f)); };
  const libre = c => c.hasta && c.hasta < ya() - 60000, MACT = 180000, WEBT = 100000;
  b.envejece = ms => { for (const c of C.values()) for (const k of ['hasta', 'desde', 'cambiada']) if (c[k]) c[k] -= ms; if (b.visto) b.visto -= ms; };
  const web = (a, p) => {
    const v = { vivo: vive(), visto: null }; let c = C.get(p.id);
    if (a === 'guardar') { if (!c) C.set(p.id, c = { id: p.id, llave: p.llave, x: p.x, plan: null, hechos: null, nota: null, estado: null, parada: false, quitar: false, otra: 0, toca: 'todos', quien: null, turno: null, hasta: null, desde: ya(), tocada: false, en_mac: false, creada: ya(), cambiada: ya() }); return { ...v, fila: saca(c) }; }
    if (a === 'lista') return { ...v, filas: [...C.values()].reverse().map(saca) };
    if (a === 'quitar' || a === 'otra') { if (!c) return { ...v, fila: null }; if (c.estado !== 'quitada') { Object.assign(c, { parada: false, nota: null, cambiada: ya() }); if (a === 'quitar') Object.assign(c, { quitar: true, estado: null, toca: 'todos', en_mac: false }); else c.otra++; } return { ...v, fila: saca(c) }; }
    if (a === 'tomar') { c = [...C.values()].find(c => c.llave === p.llave && !c.estado && !c.parada && c.toca === 'todos' && c.desde <= ya() && (!c.quien && (!v.vivo || c.cambiada < ya() - 20000) || libre(c)) && (c.plan || c.quitar || p.decide)); if (!c) return { ...v, fila: null }; const f = saca(c); f.tocada = c.tocada || !!c.quien; Object.assign(c, { quien: 'web', turno: p.turno, hasta: ya() + WEBT, tocada: true }); return { ...v, fila: f }; }
    if (a === 'marcar') { if (!c || c.quien !== 'web' || c.turno !== p.turno) throw new Error('turno'); const d = c.quitar && !p.quitar; Object.assign(c, { plan: c.plan || p.plan || null, hechos: p.hechos || c.hechos, nota: p.nota || null, estado: !d && p.estado || null, parada: !d && !!p.parada, toca: d ? 'todos' : p.toca || c.toca, cambiada: ya(), hasta: ya() + WEBT, desde: ya() + (p.espera || 0) * 1000 }); const f = saca(c); if (p.suelta) Object.assign(c, { quien: null, turno: null, hasta: null }); return { ...v, fila: f }; }
    throw new Error('accion');
  };
  const mac = (a, p) => {
    if (a === 'plan') { const c = C.get(p.id); if (!c || c.quien !== 'mac' || c.turno !== p.turno) throw new Error('turno'); c.plan = c.plan || p.plan; c.hasta = ya() + MACT; return { plan: c.plan }; }
    if (a === 'quitar') { const c = C.get(p.id), esta = !!c && c.estado !== 'quitada'; if (esta) Object.assign(c, { quitar: true, estado: null, parada: false, nota: null, toca: 'todos', en_mac: false, cambiada: ya() }); return { esta }; }
    if (a !== 'sincronizar') throw new Error('accion');
    for (const k of p.cambios) { const c = C.get(k.id); if (c && c.quien === 'mac' && c.turno === p.turno && c.otra === (k.otra || 0)) Object.assign(c, { plan: c.plan || k.plan || null, hechos: k.hechos || c.hechos, nota: k.nota || null, parada: !!k.parada, cambiada: ya(), estado: c.quitar && k.estado === 'hecha' ? null : k.estado || null }), c.estado && (c.quien = null); }
    for (const i of p.tengo) { const c = C.get(i); if (c && c.estado) c.en_mac = true; }
    for (const c of C.values()) if (!c.estado && (c.quien === 'mac' && c.turno === p.turno || !c.quien && (c.desde <= ya() || !c.tocada) || libre(c))) Object.assign(c, { tocada: c.tocada || !!c.quien && c.turno !== p.turno, quien: 'mac', turno: p.turno, hasta: ya() + MACT });
    return { filas: [...C.values()].filter(c => !c.estado ? c.quien === 'mac' && c.turno === p.turno : !c.en_mac).map(saca) };
  };
  b.rpc = (f, { p_clave, p_llave, p_accion: a, p }) => {
    b.todo.push(JSON.stringify(p));   // todo lo que ha visto la base, para comprobar que no hay nada en claro
    if (f === 'mi_web_captura') { if (p_clave !== clave || p.persona !== persona) throw new Error('clave'); return web(a, p); }
    if (f === 'mi_web_captura_mac') { if (p_llave !== llave) throw new Error('llave'); return mac(a, p); }
    if (f === 'mi_web') {
      if (p_clave !== clave || p.persona !== persona) throw new Error('clave');
      const e = { vivo: vive(), visto: b.visto ? new Date(b.visto).toISOString() : null };
      if (a === 'pedir') { if (!e.vivo && !p.cola) return e; if (!b.ordenes.has(p.id)) b.ordenes.set(p.id, { ...p, creada: Date.now(), estado: 'pendiente', partes: [] }); return { ...e, apuntada: true }; }
      if (a === 'copia') return { ...e, x: b.copias.get(p.clave) || null };
      const o = b.ordenes.get(p.id); if (!o) return { ...e, estado: 'no' }; if (o.estado !== 'hecha') return { ...e, estado: o.estado };
      const r = { ...e, estado: 'hecha', x: o.partes[p.parte], de: o.partes.length }; if (p.parte === o.partes.length - 1) b.ordenes.delete(p.id); return r;
    }
    if (p_llave !== llave) throw new Error('llave');
    if (a === 'tomar') { b.visto = Date.now(); const l = [...b.ordenes.values()].filter(o => o.estado === 'pendiente'); l.forEach(o => { o.estado = 'tomada'; }); return { ordenes: l.map(o => ({ id: o.id, aparato: o.aparato, x: o.x, edad: (Date.now() - o.creada) / 1000 })) }; }
    if (a === 'copiar') { b.copias.set(p.clave, p.x); b.escritas++; return { ok: true }; }
    if (a === 'apagar') { b.visto = Date.now() - 26000; return { ok: true }; }
    const o = b.ordenes.get(p.id); if (!o) return { ok: false }; o.partes[p.parte] = p.x; if (o.partes.filter(Boolean).length >= p.de) o.estado = 'hecha'; return { ok: true };
  };
  return b;
}

export async function webFalsa({ persona = 'ana', rpc, base } = {}) {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'web-falsa-')), 'web'), ico = fs.mkdtempSync(path.join(os.tmpdir(), 'web-icono-'));
  fs.writeFileSync(path.join(ico, 'favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>');
  for (const f of ['favicon-32.png', 'apple-touch-icon.png', 'icono-192.png', 'icono-512.png', 'icono-512-m.png']) fs.writeFileSync(path.join(ico, f), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
  const archivos = execFileSync(process.execPath, [path.join(RAIZ, 'web', 'montar.mjs'), dir, ico]).toString().trim().split('\n');
  const w = { dir, archivos, persona, clave: 'clave-' + 'c'.repeat(40), llave: 'llave-' + 'l'.repeat(40), comun: { id: 'ap-' + randomBytes(8).toString('hex'), llave: randomBytes(32).toString('base64url') } };
  w.base = base ? await base(w) : rpc ? { rpc } : baseEnMemoria(w);
  const bd = http.createServer(async (req, res) => { const b = JSON.parse((await lee(req)) || '{}'); try { const r = await w.base.rpc(req.url.split('/').pop(), b); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(r)); } catch (e) { res.writeHead(400); res.end(JSON.stringify({ message: e.message })); } });
  w.bdUrl = 'http://127.0.0.1:' + (await oye(bd));
  const par = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  w.pase = (o = {}, k = par.privateKey) => { const s = Math.floor(Date.now() / 1000), d = Buffer.from(JSON.stringify({ aud: w.url, quien: persona, iat: s, exp: s + 120, ...o })).toString('base64url'); return 'v1.' + d + '.' + sign('sha256', Buffer.from('v1.' + d), { key: k, dsaEncoding: 'ieee-p1363' }).toString('base64url'); };
  w.otraLlave = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey;
  const de = f => import(pathToFileURL(path.join(dir, f)).href), puerta = (await de('middleware.js')).default, fun = {}; for (const f of ['pedir', 'recoger', 'copia', 'llave', 'captura']) fun['/api/w/' + f] = (await de('api/w/' + f + '.js')).default;
  const cab = JSON.parse(fs.readFileSync(path.join(dir, 'vercel.json'), 'utf8')).headers;
  const s = http.createServer(async (req, res) => {
    const c = await lee(req), u = new URL(req.url, w.url), r = await puerta(new Request(u, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : c }));
    for (const x of cab) if (x.source === '/(.*)' || x.source === u.pathname) x.headers.forEach(h => res.setHeader(h.key, h.value));
    if (r) { for (const [k, v] of r.headers) if (k !== 'set-cookie') res.setHeader(k, v); const g = r.headers.getSetCookie(); if (g.length) res.setHeader('set-cookie', g); res.writeHead(r.status); return res.end(Buffer.from(await r.arrayBuffer())); }
    if (fun[u.pathname]) { req.body = c; res.status = n => { res.statusCode = n; return res; }; res.json = j => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(j)); }; return fun[u.pathname](req, res); }
    const f = path.join(dir, u.pathname === '/' ? 'index.html' : path.normalize(u.pathname));
    if (!f.startsWith(dir) || /[\\/](api|middleware\.js|vercel\.json|package\.json)/.test(f.slice(dir.length)) || !fs.existsSync(f)) { res.writeHead(404); return res.end('no'); }
    res.setHeader('content-type', TIPOS[path.extname(f)] || 'application/octet-stream'); res.end(fs.readFileSync(f));
  });
  w.puerto = await oye(s); w.url = 'http://localhost:' + w.puerto;
  Object.assign(process.env, { WEB_DIRECCION: w.url, WEB_PERSONA: persona, WEB_SESION: 's'.repeat(48), WEB_DB_URL: w.bdUrl, WEB_DB_ANON: 'anon', WEB_DB_CLAVE: w.clave, WEB_LLAVE: w.comun.id + '.' + w.comun.llave, WEB_PRUEBA_PUBLICA: JSON.stringify(par.publicKey.export({ format: 'jwk' })) });
  delete process.env.VERCEL;
  w.entrar = async () => { const r = await fetch(w.url + '/?sso6g=' + w.pase(), { redirect: 'manual' }); return (r.headers.getSetCookie()[0] || '').split(';')[0]; };
  // Deja la carpeta de ajustes de una plataforma lista para el puente.
  w.ajustar = (conf, mas = {}) => { const f = path.join(conf, 'ajustes.json'), a = JSON.parse(fs.readFileSync(f, 'utf8')); a.web = { direccion: w.url, ...mas }; fs.writeFileSync(f, JSON.stringify(a)); fs.mkdirSync(path.join(conf, 'web', 'aparatos'), { recursive: true }); fs.writeFileSync(path.join(conf, 'web', 'aparatos', w.comun.id + '.json'), JSON.stringify({ ...w.comun, nombre: 'La web', comun: true, creado: new Date().toISOString() })); fs.writeFileSync(path.join(conf, 'web', 'llave.json'), JSON.stringify({ url: w.bdUrl, anon: 'anon', llave: w.llave })); };
  w.cerrar = () => { s.close(); bd.close(); s.closeAllConnections?.(); bd.closeAllConnections?.(); };
  w.sha = sha; return w;
}

// Un aparato de mentira: lo mismo que hace sw.js.
export function aparato(w, galleta) {
  const post = (que, b, h = {}) => fetch(w.url + '/api/w/' + que, { method: 'POST', headers: { 'content-type': 'application/json', origin: w.url, cookie: galleta, ...h }, body: JSON.stringify(b) });
  const a = { id: null, llave: null, post };
  a.manda = async (ap, llave, orden, { id = crypto.randomUUID(), cola = false, abre = llave, max = 45000 } = {}) => {
    const x = await cierraOrden(llave, ap, id, { t: Date.now(), ...orden }); let v = await (await post('pedir', { id, aparato: ap, cola, x })).json(); const fin = Date.now() + max;
    while (v.vivo && v.estado !== 'hecha' && v.estado !== 'no' && Date.now() < fin) v = await (await post('recoger', { id, parte: 0 })).json();
    if (v.estado !== 'hecha') return { v, id, x }; if (v.x === 'no') return { no: true, id, x };
    const partes = [v.x]; for (let i = 1; i < v.de; i++) partes.push((await (await post('recoger', { id, parte: i })).json()).x);
    const r = await abreRespuesta(abre, id, partes); return { s: r.cab.s, t: r.cab.t, cuerpo: r.cuerpo, j: /json/.test(r.cab.t) ? JSON.parse(TXT.decode(r.cuerpo)) : null, id, x };
  };
  a.entra = async () => { const j = await (await post('llave', {})).json(); a.id = j.id; a.llave = await llaveDe(deUrl(j.llave)); return j; };
  a.copia = async ruta => { const n = nombreCopia(ruta), v = await (await post('copia', { clave: await huella(n) })).json(); return v.x ? JSON.parse(TXT.decode((await abreRespuesta(a.llave, 'copia|' + n, [v.x])).cuerpo)) : null; };
  a.ve = r => a.manda(a.id, a.llave, { m: 'GET', r }); a.haz = (r, c, o) => a.manda(a.id, a.llave, { m: 'POST', r, c }, o);
  return a;
}
