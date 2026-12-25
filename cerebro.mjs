// cerebro.mjs — la pestaña «Cerebro» de la plataforma: lee el cerebro de este ordenador. SOLO LECTURA.
//
// Lo usa servidor.mjs: nada de esto se guarda en la carpeta de la plataforma (que se publica). El texto del cerebro va de este ordenador a esta
// misma web en localhost y, si está encendida la web (web.mjs), cifrado al navegador de su dueño: las fichas o, con `abierto`, todo.
//
//   GET /api/cerebro/fichas               todas las fichas (las principales, con sus partes)
//   GET /api/cerebro/ficha?id=oferta      una ficha: título, frase, «También», secciones y enlaces ya resueltos
//   GET /api/cerebro/archivo?ruta=…       el texto de un .md o .json de fuentes/ o resultados/ (o INDICE.md)
//   GET /api/cerebro/buscar?q=…           busca en fichas, resultados y fuentes (por nombre, título y contenido)
//   GET /api/cerebro/historial?ruta=…     los cambios (commits de git) de un .md o .json, del más nuevo al más viejo
//   GET /api/cerebro/version?ruta=&v=…    cómo quedó en un cambio y qué líneas entraron, salieron o cambiaron
//   GET /api/cerebro/zonas                cuántos archivos hay en resultados/ y fuentes/, por carpeta
//   GET /api/cerebro/carpeta?ruta=…       lo que hay en una carpeta de resultados/ o fuentes/ (lo más nuevo primero)
//   GET /api/cerebro/uso                  cuántas veces ha abierto Claude cada ficha (registro ~/.claude/cerebro-lecturas.tsv)
//   GET /api/cerebro/crudo?ruta=…         un archivo tal cual (HTML, PDF, imagen), aislado con CSP sandbox
//
// Dónde está el cerebro lo decide solo este servidor (nunca el navegador ni datos.js): PLATAFORMA_CEREBRO, o la carpeta
// que contiene a la plataforma, o una carpeta «Cerebro»/«cerebro» al lado. Una carpeta es un cerebro si tiene fichas/.
// Git se lanza sin shell, con la lista de argumentos y GIT_OPTIONAL_LOCKS=0: solo órdenes que leen (log, diff, cat-file).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

const PERMITIDOS = ['fichas', 'resultados', 'fuentes', 'INDICE.md'];
const TEXTO_TOPE = 2 * 1024 * 1024;
const ID_FICHA = /^[a-z0-9][a-z0-9-]*$/;
const ES_FICHA = /^(?:fichas|fuentes\/fichas-archivadas)\/[a-z0-9][a-z0-9-]*\.md$/;
const RE_WIKI = /\[\[([^\]\n]+)\]\]/g;
const RE_RUTA_SUELTA = /\b((?:fichas|resultados|fuentes)\/[\w./-]*\w)/g;
const COLACION = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });
const CRUDOS = { '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.pdf': 'application/pdf', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/plain; charset=utf-8', '.mp4': 'video/mp4', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4' };
const AUTO = /^Sincronizaci[oó]n autom[aá]tica/i;

class Fallo extends Error { constructor(estado, mensaje) { super(mensaje); this.status = estado; } }

// ---------- dónde está ----------
function esCerebro(d) { try { return fs.statSync(path.join(d, 'fichas')).isDirectory(); } catch { return false; } }
export function buscarRaiz(dirPlataforma) {
  if (process.env.PLATAFORMA_CEREBRO) return esCerebro(process.env.PLATAFORMA_CEREBRO) ? fs.realpathSync(process.env.PLATAFORMA_CEREBRO) : null;
  let d = path.dirname(dirPlataforma);
  for (let i = 0; i < 6 && d !== path.dirname(d); i++, d = path.dirname(d)) if (esCerebro(d)) return fs.realpathSync(d);
  const al = path.dirname(dirPlataforma);
  for (const n of ['Cerebro', 'cerebro']) if (esCerebro(path.join(al, n))) return fs.realpathSync(path.join(al, n));
  return null;
}

// ---------- claves: nunca salen ----------
// El cerebro no debería tener claves, pero el historial enseña también lo que se borró a propósito.
const SECRETOS = [
  /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}/g, /\bgh[pousr]_[A-Za-z0-9]{30,}/g, /\bgithub_pat_[A-Za-z0-9_]{30,}/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, /\bsb_(?:secret|publishable)_[A-Za-z0-9_-]{20,}/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g, /\bAKIA[0-9A-Z]{16}\b/g, /\bAIza[0-9A-Za-z_-]{35}\b/g, /\b(?:ntn|secret)_[A-Za-z0-9]{40,}/g,
  /\bgsk_[A-Za-z0-9]{30,}/g, /\bxai-[A-Za-z0-9]{30,}/g, /\b(?:rk|sk|pk)_(?:live|test)_[A-Za-z0-9]{20,}/g, /\bre_[A-Za-z0-9_]{25,}/g,
  /\bplat\.[a-z0-9]{12}\.[A-Za-z0-9_-]{32}\b/g, /\bvercel_[A-Za-z0-9]{20,}/g,
];
const CLAVE_EN_LINEA = /((?:contraseña|password|passwd|clave|token|api[_ -]?key|secret)\s*[:=]\s*)([^\s«»"'`,;]{8,})/gi;
function redactar(t) {
  let s = String(t ?? '');
  for (const re of SECRETOS) s = s.replace(re, '«oculto»');
  return s.replace(CLAVE_EN_LINEA, (m, a, b) => /^[a-záéíóúñ ]+$/i.test(b) ? m : a + '«oculto»');
}

// ---------- rutas: solo dentro del cerebro, en la lista blanca ----------
function confinar(raiz, rel) {
  if (typeof rel !== 'string' || !rel || rel.length > 600 || rel.includes('\0') || rel.includes('\\') || rel.startsWith('/') || rel.includes('%')) throw new Fallo(400, 'ruta no válida');
  const partes = rel.split('/').filter(Boolean);
  for (const p of partes) if (p === '..' || p.startsWith('.')) throw new Fallo(403, 'ruta no permitida');
  if (!PERMITIDOS.includes(partes[0])) throw new Fallo(403, 'ruta no permitida');
  let real;
  try { real = fs.realpathSync.native(path.join(raiz, ...partes)); } catch { throw new Fallo(404, 'no existe'); }
  if (!real.startsWith(raiz + path.sep)) throw new Fallo(403, 'queda fuera del cerebro');
  if (path.relative(raiz, real) !== partes.join(path.sep)) throw new Fallo(404, 'no existe');   // mayúsculas (APFS) y enlaces
  return { real, rel: partes.join('/') };
}
function textoDe(real) {
  const s = fs.statSync(real);
  if (!s.isFile()) throw new Fallo(404, 'no es un archivo');
  if (s.size > TEXTO_TOPE) throw new Fallo(413, 'demasiado grande para verlo aquí');
  return { texto: fs.readFileSync(real, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'), mtimeMs: s.mtimeMs };
}
const ls = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }); } catch { return []; } };
const extDe = (n) => path.extname(n).toLowerCase();
const esTexto = (n) => extDe(n) === '.md' || extDe(n) === '.json';

// ---------- fichas ----------
const destinoWiki = (x) => x.split('|')[0].split('#')[0].trim();
function limpiarFrase(f) {
  return f.replace(/\s*\(partes? de \[\[[^\]]+\]\]\)/gi, '').replace(/;\s*parte de \[\[[^\]]+\]\](\.?)\s*$/i, '$1')
    .replace(/\[\[([^\]|#\n]+)[^\]\n]*\]\]/g, '$1').trim();
}
// «- texto [[fuente]] (creo) · nov-26» -> { texto, etiqueta, creo, mes, refs }
function analizarLinea(bruto) {
  let texto = bruto.trim(), mes = null, creo = false, refs = [], etiqueta = null;
  const m = texto.match(/\s+·\s+([a-zñ]{3}-\d{2})\s*$/i);
  if (m) { mes = m[1].toLowerCase(); texto = texto.slice(0, m.index).trim(); }
  if (/\(creo\)/i.test(texto)) { creo = true; texto = texto.replace(/\s*\(creo\)/gi, '').replace(/\s{2,}/g, ' ').trim(); }
  const f = texto.match(/^([\s\S]*?\S)((?:\s*\[\[(?:fuentes|resultados)\/[^\]\n]+\]\])+)\s*$/);
  if (f) { refs = [...f[2].matchAll(RE_WIKI)].map((x) => destinoWiki(x[1])); texto = f[1].trim(); }
  const e = texto.match(/^(Falta|Esperando a):\s*(\S[\s\S]*)$/);
  if (e) { etiqueta = e[1]; texto = e[2]; }
  return { texto, etiqueta, creo, mes, refs, detalle: null, parrafo: false };
}
function lineasDeSeccion(crudas) {
  const out = []; let ult = null;
  for (const raw of crudas) {
    if (!raw.trim()) continue;
    if (/^- /.test(raw)) { ult = analizarLinea(raw.slice(2)); out.push(ult); continue; }
    if (/^\s/.test(raw) && ult && !ult.parrafo) { ult.detalle = ult.detalle ? ult.detalle + '\n' + raw.trim() : raw.trim(); continue; }
    out.push({ texto: '', etiqueta: null, creo: false, mes: null, refs: [], detalle: raw.trim(), parrafo: true }); ult = null;
  }
  return out;
}
function parsearFicha(id, bruto, mtimeMs) {
  const lineas = bruto.split('\n');
  let i = 0;
  while (i < lineas.length && !lineas[i].trim()) i++;
  let titulo = id;
  if (/^#\s+/.test(lineas[i] || '')) { titulo = lineas[i].replace(/^#\s+/, '').trim() || id; i++; }
  let frase = '', tambien = [];
  for (; i < lineas.length && !/^##\s/.test(lineas[i]); i++) {
    const l = lineas[i].trim(); if (!l) continue;
    const t = l.match(/^También:\s*(.*)$/);
    if (t) tambien = t[1].split(',').map((s) => s.trim()).filter(Boolean); else if (!frase) frase = l;
  }
  const secciones = []; let actual = null;
  for (; i < lineas.length; i++) {
    const h = lineas[i].match(/^##\s+(.+?)\s*$/);
    if (h) { actual = { titulo: h[1], crudas: [] }; secciones.push(actual); } else if (actual) actual.crudas.push(lineas[i]);
  }
  const padre = (frase.match(/parte de \[\[([^\]|#\n]+)/i) || [])[1]?.trim() || null;
  return { id, titulo, frase: limpiarFrase(frase), tambien, padre, secciones: secciones.map((s) => ({ titulo: s.titulo, lineas: lineasDeSeccion(s.crudas) })), bruto, mtimeMs };
}

export function crearCerebro(RAIZ) {
  // Índice de fichas, rehecho solo si cambia alguna (por fecha y tamaño).
  let memo = null;
  function indice() {
    const firma = ls(path.join(RAIZ, 'fichas')).filter((d) => d.isFile() && d.name.endsWith('.md') && !d.name.startsWith('.'))
      .map((d) => { try { const s = fs.statSync(path.join(RAIZ, 'fichas', d.name)); return d.name + ':' + s.mtimeMs + ':' + s.size; } catch { return d.name; } }).join('|');
    if (memo && memo.firma === firma) return memo;
    const mapa = new Map();
    for (const d of ls(path.join(RAIZ, 'fichas'))) {
      if (!d.isFile() || !d.name.endsWith('.md') || d.name.startsWith('.')) continue;
      const id = d.name.slice(0, -3); if (!ID_FICHA.test(id)) continue;
      try { const { texto, mtimeMs } = textoDe(path.join(RAIZ, 'fichas', d.name)); mapa.set(id, parsearFicha(id, texto, mtimeMs)); } catch {}
    }
    // De quién es parte cada una: su marca «parte de [[x]]»; si no, el nombre (<principal>-<subtema>).
    const padre = new Map();
    for (const [id, f] of mapa) {
      let p = f.padre && f.padre !== id && mapa.has(f.padre) ? f.padre : null;
      if (!p) for (const c of mapa.keys()) if (c !== id && id.startsWith(c + '-') && (!p || c.length > p.length)) p = c;
      if (p) padre.set(id, p);
    }
    const raiz = (id) => { const v = new Set([id]); let x = id; while (padre.has(x) && !v.has(padre.get(x))) { x = padre.get(x); v.add(x); } return padre.has(x) ? id : x; };
    const partes = new Map(), principales = [];
    for (const id of mapa.keys()) { const r = raiz(id); if (r === id) principales.push(id); else { if (!partes.has(r)) partes.set(r, []); partes.get(r).push(id); } }
    const porTitulo = (a, b) => COLACION.compare(mapa.get(a).titulo, mapa.get(b).titulo);
    principales.sort(porTitulo); for (const l of partes.values()) l.sort(porTitulo);
    memo = { firma, mapa, partes, principales, raiz };
    return memo;
  }
  const fila = (idx, id) => ({ id, titulo: idx.mapa.get(id).titulo, frase: idx.mapa.get(id).frase });

  // Un [[destino]] o una ruta del cerebro -> { tipo: 'ficha', id, titulo } | { tipo: 'archivo', ruta, abre } | null
  function destino(d, idx) {
    const t = String(d || '').trim().replace(/\/+$/, '');
    if (!t || t.length > 400 || /\.\.|\0|\\/.test(t)) return null;
    const sinMd = t.replace(/\.md$/i, '');
    if (!t.includes('/') || t.startsWith('fichas/')) {
      const id = t.startsWith('fichas/') ? sinMd.slice(7) : sinMd;
      if (idx.mapa.has(id)) return { tipo: 'ficha', id, titulo: idx.mapa.get(id).titulo };
      if (!t.includes('/')) return null;
    }
    if (!/^(?:fuentes|resultados)\//.test(t)) return null;
    for (const c of [t, t + '.md']) {
      try { const { real, rel } = confinar(RAIZ, c); if (fs.statSync(real).isFile()) return { tipo: 'archivo', ruta: rel, abre: esTexto(rel) }; } catch {}
    }
    return null;
  }
  function enlaces(texto, idx) {
    const out = {}; let n = 0;
    for (const m of texto.matchAll(RE_WIKI)) { const d = destinoWiki(m[1]); if (d && !(d in out) && n++ < 600) out[d] = destino(d, idx); }
    for (const m of texto.matchAll(RE_RUTA_SUELTA)) { const d = m[1]; if (!(d in out) && n++ < 900) out[d] = destino(d, idx); }
    return out;
  }

  function fichas() {
    const idx = indice();
    return {
      total: idx.mapa.size, principales: idx.principales.length,
      fichas: idx.principales.map((id) => ({ ...fila(idx, id), mtime: new Date(idx.mapa.get(id).mtimeMs).toISOString(), partes: (idx.partes.get(id) || []).map((p) => fila(idx, p)) })),
    };
  }
  function ficha(id) {
    if (typeof id !== 'string' || !ID_FICHA.test(id)) throw new Fallo(400, 'ficha no válida');
    const idx = indice(); const f = idx.mapa.get(id);
    if (!f) throw new Fallo(404, 'no existe esa ficha');
    const r = idx.raiz(id);
    return {
      id, titulo: redactar(f.titulo), frase: redactar(f.frase), tambien: f.tambien.map(redactar), mtime: new Date(f.mtimeMs).toISOString(),
      principal: r !== id ? fila(idx, r) : null, partes: (idx.partes.get(id) || []).map((p) => fila(idx, p)),
      secciones: JSON.parse(redactar(JSON.stringify(f.secciones))), enlaces: enlaces(f.bruto, idx),
    };
  }
  function archivo(ruta) {
    const { real, rel } = confinar(RAIZ, String(ruta || ''));
    if (rel.startsWith('fichas/')) throw new Fallo(400, 'las fichas se abren como ficha');
    if (!esTexto(rel)) throw new Fallo(415, 'aquí solo se leen los .md y los .json');
    const { texto, mtimeMs } = textoDe(real);
    const limpio = redactar(texto);
    return { ruta: rel, nombre: path.basename(rel), titulo: tituloDe(limpio) || path.basename(rel), mtime: new Date(mtimeMs).toISOString(), texto: limpio, enlaces: enlaces(limpio, indice()) };
  }

  // ---------- búsqueda ----------
  const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const memoTexto = new Map();   // rel -> { mtimeMs, n (texto normalizado), titulo }
  function archivos(base, max = 8000) {
    const out = [], pila = [base];
    while (pila.length && out.length < max) {
      const rel = pila.pop();
      for (const d of ls(path.join(RAIZ, rel))) {
        if (d.name.startsWith('.')) continue;
        const r = rel + '/' + d.name;
        if (d.isDirectory()) pila.push(r); else if (d.isFile()) out.push(r);
      }
    }
    return out;
  }
  function leido(rel) {
    let s; try { s = fs.statSync(path.join(RAIZ, rel)); } catch { return null; }
    const m = memoTexto.get(rel);
    if (m && m.mtimeMs === s.mtimeMs) return m;
    let texto = '';
    if (esTexto(rel) && s.size <= TEXTO_TOPE) { try { texto = fs.readFileSync(path.join(RAIZ, rel), 'utf8'); } catch {} }
    const x = { mtimeMs: s.mtimeMs, texto, n: norm(texto), titulo: tituloDe(texto) };
    memoTexto.set(rel, x);
    return x;
  }
  function recorte(texto, ntexto, tokens) {
    let i = -1; for (const t of tokens) { const k = ntexto.indexOf(t); if (k >= 0 && (i < 0 || k < i)) i = k; }
    if (i < 0) return '';
    const desde = Math.max(0, i - 60);
    return redactar((desde ? '…' : '') + texto.slice(desde, desde + 170).replace(/\s+/g, ' ').trim() + '…');
  }
  function buscar(q, soloFichas) {   // `soloFichas`: lo que pide la web (web.mjs), sin leer fuentes ni resultados
    const nq = norm(q).trim();
    const tokens = nq.split(/\s+/).filter((t) => t.length >= 2).slice(0, 8);
    if (!tokens.length) return { q, fichas: [], resultados: [], fuentes: [] };
    const todos = (campo) => tokens.every((t) => campo.includes(t));
    const idx = indice();
    const fs_ = [];
    for (const [id, f] of idx.mapa) {
      const nb = norm(f.bruto), nt = norm(f.titulo + ' ' + id + ' ' + f.tambien.join(' '));
      let p = 0;
      if (nt.includes(nq)) p += 100; else if (todos(nt)) p += 70;
      if (todos(norm(f.frase))) p += 30;
      if (todos(nb)) p += 20;
      if (!p) continue;
      fs_.push({ id, titulo: f.titulo, frase: f.frase, parte: idx.raiz(id) !== id ? idx.mapa.get(idx.raiz(id)).titulo : null, p, recorte: nt.includes(tokens[0]) ? '' : recorte(f.bruto, nb, tokens) });
    }
    const zona = (base, pesos) => {
      const out = [];
      for (const rel of archivos(base)) {
        const nombre = norm(path.basename(rel)), x = leido(rel); if (!x) continue;
        let p = 0;
        if (todos(nombre)) p += pesos[0];
        if (x.titulo && todos(norm(x.titulo))) p += pesos[1];
        const enTexto = x.n && todos(x.n);
        if (enTexto) p += pesos[2];
        if (!p) continue;
        out.push({ ruta: rel, nombre: path.basename(rel), titulo: x.titulo ? redactar(x.titulo) : null, abre: esTexto(rel), p, mtimeMs: x.mtimeMs, recorte: enTexto && !todos(nombre) ? recorte(x.texto, x.n, tokens) : '' });
      }
      return out.sort((a, b) => b.p - a.p || b.mtimeMs - a.mtimeMs).slice(0, 40).map(({ mtimeMs, p, ...r }) => r);
    };
    return {
      q,
      fichas: fs_.sort((a, b) => b.p - a.p || COLACION.compare(a.titulo, b.titulo)).slice(0, 40).map(({ p, ...r }) => r),
      resultados: soloFichas ? [] : zona('resultados', [85, 60, 25]),
      fuentes: soloFichas ? [] : zona('fuentes', [50, 40, 15]),
    };
  }

  // ---------- historial (git) ----------
  const GIT_ENV = { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', GIT_PAGER: 'cat' };
  const GIT_BASE = ['-C', RAIZ, '-c', 'core.quotepath=false', '--no-pager'];
  let hayGit = null;
  function git(args) {
    return new Promise((ok, mal) => {
      execFile('git', [...GIT_BASE, ...args], { env: GIT_ENV, timeout: 15000, killSignal: 'SIGKILL', maxBuffer: 64 * 1024 * 1024 }, (err, salida) => {
        if (err && err.killed) return mal(new Fallo(504, 'git ha tardado demasiado'));
        if (err && err.code !== 1) return mal(new Fallo(500, err.code === 'ENOENT' ? 'falta git en este ordenador' : 'git no ha podido leer el historial'));
        ok(String(salida || ''));
      });
    });
  }
  async function conGit() {
    if (hayGit === null) { try { hayGit = (await git(['rev-parse', '--is-inside-work-tree'])).trim() === 'true'; } catch { hayGit = false; } }
    if (!hayGit) throw new Fallo(404, 'tu cerebro no guarda su historia (no es un repositorio de git)');
  }
  function rutaTexto(entrada) {
    const { rel } = confinar(RAIZ, String(entrada || '').replace(/\/+$/, ''));
    if (!esTexto(rel)) throw new Fallo(415, 'solo tienen historial los .md y los .json');
    return rel;
  }
  function leerLog(salida) {
    const cambios = [];
    for (const reg of salida.split('\x1e')) {
      const lineas = reg.split('\n'); const cab = lineas.shift();
      if (!cab || !cab.includes('\x1f')) continue;
      const [hash, fecha, ...asunto] = cab.split('\x1f');
      if (!/^[0-9a-f]{40}$/.test(hash)) continue;
      let raw = null, mas = 0, menos = 0, binario = false, numeros = false;
      for (const l of lineas) {
        if (!raw && l.startsWith(':')) { const [meta, ...rutas] = l.split('\t'); const m = meta.split(' '); raw = { antes: m[2], despues: m[3], estado: (m[4] || 'M')[0], rutas }; }
        else if (raw && !numeros && /^(\d+|-)\t(\d+|-)\t/.test(l)) { const [a, q] = l.split('\t'); numeros = true; if (a === '-') binario = true; else { mas = +a; menos = +q; } }
      }
      if (!raw) continue;
      const blob = (b) => /^[0-9a-f]{40}$/.test(b) && !/^0+$/.test(b) ? b : null;
      const msg = asunto.join('\x1f').trim();
      cambios.push({ hash, v: hash.slice(0, 12), fecha, mensaje: redactar(msg), auto: AUTO.test(msg), estado: raw.estado,
        ruta: raw.estado === 'R' || raw.estado === 'C' ? raw.rutas[1] : raw.rutas[0], movidoDe: raw.estado === 'R' ? raw.rutas[0] : null,
        mas, menos, binario, antes: blob(raw.antes), despues: blob(raw.despues) });
    }
    return cambios;
  }
  const memoHist = new Map();
  async function cambiosDe(rel) {
    await conGit();
    const m = memoHist.get(rel);
    if (m && Date.now() - m.t < 15000) return m.cambios;
    const cambios = leerLog(await git(['log', '--follow', '-M', '--no-merges', '--no-abbrev', '--no-color', '--no-ext-diff', '--no-textconv',
      '--format=%x1e%H%x1f%aI%x1f%s', '--raw', '--numstat', '--', rel]));
    memoHist.set(rel, { t: Date.now(), cambios });
    if (memoHist.size > 200) memoHist.delete(memoHist.keys().next().value);
    return cambios;
  }
  async function historial(entrada) {
    const rel = rutaTexto(entrada);
    const cambios = await cambiosDe(rel);
    let titulo = path.basename(rel);
    if (cambios[0]?.despues) { const t = tituloDe(await git(['cat-file', 'blob', cambios[0].despues])); if (t) titulo = redactar(t); }
    return { ruta: rel, nombre: path.basename(rel), esFicha: ES_FICHA.test(rel), titulo, total: cambios.length,
      cambios: cambios.map(({ v, fecha, mensaje, auto, estado, ruta, movidoDe, mas, menos, binario }) => ({ v, fecha, mensaje, auto, estado, ruta, movidoDe, mas, menos, binario })) };
  }
  async function lineasBlob(b) {
    if (!b) return [];
    const l = (await git(['cat-file', 'blob', b])).replace(/\r\n?/g, '\n').split('\n');
    if (l.length && l[l.length - 1] === '') l.pop();
    return l;
  }
  async function mezclar(antes, despues) {
    if (!antes) return (await lineasBlob(despues)).map((t) => ({ t, e: '=' }));
    if (!despues) return (await lineasBlob(antes)).map((t) => ({ t, e: '-' }));
    const salida = await git(['diff', '--no-ext-diff', '--no-textconv', '--no-color', '--no-renames', '-U1000000', antes, despues]);
    if (!salida.trim()) return (await lineasBlob(despues)).map((t) => ({ t, e: '=' }));
    const out = []; let dentro = false;
    for (const l of salida.split('\n')) {
      if (!dentro) { if (l.startsWith('@@')) dentro = true; continue; }
      if (l.startsWith('@@') || l.startsWith('\\')) continue;
      const c = l[0];
      if (c === '+' || c === '-' || c === ' ') out.push({ t: l.slice(1), e: c === ' ' ? '=' : c });
    }
    if (out.length && out[out.length - 1].t === '' && out[out.length - 1].e === '=') out.pop();
    return out;
  }
  const memoVer = new Map();
  async function version(entrada, ventrada) {
    const rel = rutaTexto(entrada);
    const v = String(ventrada || '').toLowerCase();
    if (!/^[0-9a-f]{7,40}$/.test(v)) throw new Fallo(400, 'cambio no válido');
    const cambios = await cambiosDe(rel);
    const i = cambios.findIndex((c) => c.hash.startsWith(v));
    if (i < 0) throw new Fallo(404, 'ese cambio no es de este archivo');
    const c = cambios[i], clave = rel + '|' + c.hash;
    if (memoVer.has(clave)) return memoVer.get(clave);
    const base = { ruta: rel, v: c.v, n: cambios.length - i, total: cambios.length, fecha: c.fecha, mensaje: c.mensaje, auto: c.auto,
      estado: c.estado, movidoDe: c.movidoDe, mas: c.mas, menos: c.menos, primera: i === cambios.length - 1, ultima: i === 0, borrada: !c.despues,
      anterior: cambios[i + 1]?.v || null, siguiente: cambios[i - 1]?.v || null };
    let res;
    if (c.binario) res = { ...base, binario: true, ficha: null, lineas: [], enlaces: {} };
    else {
      let lineas = await mezclar(c.antes, c.despues);
      const recortado = lineas.length > 20000; if (recortado) lineas = lineas.slice(0, 20000);
      lineas = lineas.map((l) => ({ t: redactar(l.t), e: l.e }));
      const esFicha = ES_FICHA.test(rel);
      res = { ...base, binario: false, recortado, ficha: esFicha ? fichaMarcada(lineas) : null, lineas: esFicha ? [] : lineas, enlaces: enlaces(lineas.map((l) => l.t).join('\n'), indice()) };
    }
    memoVer.set(clave, res);
    if (memoVer.size > 300) memoVer.delete(memoVer.keys().next().value);
    return res;
  }

  // ---------- resultados y fuentes: carpetas ----------
  const ZONAS = ['resultados', 'fuentes'];
  let memoZonas = null;
  function zonas() {
    if (memoZonas && Date.now() - memoZonas.t < 10000) return memoZonas.v;
    const v = {};
    for (const z of ZONAS) {
      const carpetas = []; let sueltos = 0, total = 0, ultimo = 0;
      for (const d of ls(path.join(RAIZ, z))) {
        if (d.name.startsWith('.')) continue;
        if (d.isDirectory()) {
          const lista = archivos(z + '/' + d.name);
          let m = 0; for (const f of lista) { try { m = Math.max(m, fs.statSync(path.join(RAIZ, f)).mtimeMs); } catch {} }
          carpetas.push({ nombre: d.name, ruta: z + '/' + d.name, n: lista.length });
          total += lista.length; ultimo = Math.max(ultimo, m);
        } else if (d.isFile()) {
          sueltos++; total++;
          try { ultimo = Math.max(ultimo, fs.statSync(path.join(RAIZ, z, d.name)).mtimeMs); } catch {}
        }
      }
      carpetas.sort((a, b) => b.n - a.n || COLACION.compare(a.nombre, b.nombre));
      v[z] = { total, sueltos, carpetas, mtime: ultimo ? new Date(ultimo).toISOString() : null };
    }
    let mi = 0; try { mi = fs.statSync(path.join(RAIZ, 'INDICE.md')).mtimeMs; } catch {}
    v.indice = mi ? new Date(mi).toISOString() : null;
    memoZonas = { t: Date.now(), v };
    return v;
  }
  function carpeta(ruta) {
    const { real, rel } = confinar(RAIZ, String(ruta || ''));
    if (!ZONAS.includes(rel.split('/')[0])) throw new Fallo(403, 'solo resultados y fuentes');
    if (!fs.statSync(real).isDirectory()) throw new Fallo(404, 'no es una carpeta');
    const carpetas = [], lista = [];
    for (const d of ls(real)) {
      if (d.name.startsWith('.')) continue;
      const r = rel + '/' + d.name;
      if (d.isDirectory()) carpetas.push({ nombre: d.name, ruta: r, n: archivos(r).length });
      else if (d.isFile()) {
        let st; try { st = fs.statSync(path.join(real, d.name)); } catch { continue; }
        const t = esTexto(d.name) ? (leido(r)?.titulo || '') : '';
        lista.push({ nombre: d.name, ruta: r, titulo: redactar(t), mtime: new Date(st.mtimeMs).toISOString(), texto: esTexto(d.name), abre: CRUDOS[extDe(d.name)] ? true : false, peso: st.size });
      }
    }
    carpetas.sort((a, b) => COLACION.compare(a.nombre, b.nombre));
    lista.sort((a, b) => b.mtime.localeCompare(a.mtime) || COLACION.compare(a.nombre, b.nombre));
    return { ruta: rel, carpetas, archivos: lista };
  }
  // ---------- uso: cuántas veces se abre cada ficha ----------
  // El registro lo escribe el gancho de lecturas del cerebro (una línea por Read de una ficha: fecha, ficha, chat).
  const LECTURAS = process.env.PLATAFORMA_LECTURAS || path.join(os.homedir(), '.claude', 'cerebro-lecturas.tsv');
  const HIGIENE = process.env.PLATAFORMA_HIGIENE || path.join(os.homedir(), '.claude', 'cerebro-higiene.json');
  const DIAS_MAPA = 28;
  let memoUso = null;
  async function uso() {
    let st = null; try { st = fs.statSync(LECTURAS); } catch {}
    const idx = indice();
    let sh = null; try { sh = fs.statSync(HIGIENE); } catch {}
    const firma = (st ? st.mtimeMs + ':' + st.size : 'no') + '|' + idx.mapa.size + '|' + (sh ? sh.mtimeMs : 'no');
    if (memoUso && memoUso.firma === firma && Date.now() - memoUso.t < 30000) return memoUso.v;
    const dia = (d) => { const x = new Date(d); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
    const filas = []; let desde = null, hasta = null;
    if (st) {
      for (const l of fs.readFileSync(LECTURAS, 'utf8').split('\n')) {
        const [t, id, chat] = l.split('\t');
        if (!t || !id || !idx.mapa.has(id)) continue;
        const ms = Date.parse(t); if (isNaN(ms)) continue;
        filas.push([t, id, chat, ms]); if (!desde || t < desde) desde = t; if (!hasta || t > hasta) hasta = t;
      }
    }
    // El mapa empieza el primer día con registro (como mucho, los últimos DIAS_MAPA días).
    const hoy0 = new Date(); hoy0.setHours(0, 0, 0, 0);
    const n = desde ? Math.min(DIAS_MAPA, Math.max(1, Math.round((hoy0 - new Date(new Date(desde).setHours(0, 0, 0, 0))) / 864e5) + 1)) : 14;
    const dias = []; for (let i = n - 1; i >= 0; i--) dias.push(dia(hoy0.getTime() - i * 864e5 + 432e5));
    const pos = new Map(dias.map((d, i) => [d, i]));
    // Escrituras: cada commit que toca la ficha (git), desde el mismo primer día del mapa.
    const escr = new Map(); let hayEscr = false;
    try {
      await conGit(); hayEscr = true;
      const salida = await git(['log', '--no-merges', '--since=' + dias[0] + 'T00:00:00', '--format=%x01%aI', '--name-only', '--', 'fichas']);
      for (const bloque of salida.split('\x01')) {
        const [cab, ...rutas] = bloque.split('\n'); const ms = Date.parse(cab); if (isNaN(ms)) continue;
        for (const ru of rutas) {
          const m = /^fichas\/([a-z0-9][a-z0-9-]*)\.md$/.exec(ru.trim()); if (!m || !idx.mapa.has(m[1])) continue;
          let e = escr.get(m[1]); if (!e) escr.set(m[1], e = { total: 0, ultimo: '', porDia: new Array(n).fill(0) });
          e.total++; const iso = new Date(ms).toISOString(); if (iso > e.ultimo) e.ultimo = iso;
          const k = pos.get(dia(ms)); if (k !== undefined) e.porDia[k]++;
        }
      }
    } catch { /* sin git: solo lecturas */ }
    // Un chat cuenta una sola lectura por ficha y día: una skill que relee la misma ficha no infla el ranking.
    const cuenta = new Map(), vistas = new Set(); let lineas = 0;
    for (const [t, id, chat, ms] of filas) {
      const clave = id + '|' + (chat || t) + '|' + dia(ms); if (vistas.has(clave)) continue; vistas.add(clave); lineas++;
      let c = cuenta.get(id); if (!c) cuenta.set(id, c = { total: 0, chats: new Set(), ultimo: '', porDia: new Array(n).fill(0) });
      c.total++; if (chat) c.chats.add(chat); if (t > c.ultimo) c.ultimo = t;
      const k = pos.get(dia(ms)); if (k !== undefined) c.porDia[k]++;
    }
    // Las que CLAUDE.md carga con @fichas/x.md entran en cada chat sin abrirse: no se cuentan como poco usadas.
    // Limpieza: la nota de higiene-fichas.py (--json), si el cerebro la tiene. 0 = limpia.
    let hig = null; try { hig = JSON.parse(fs.readFileSync(HIGIENE, 'utf8')); } catch {}
    let siempre = new Set(); try { siempre = new Set([...fs.readFileSync(path.join(RAIZ, 'CLAUDE.md'), 'utf8').matchAll(/@fichas\/([a-z0-9-]+)\.md/g)].map((m) => m[1])); } catch {}
    const fichas = [...idx.mapa.keys()].map((id) => {
      const c = cuenta.get(id), r = idx.raiz(id);
      const e = escr.get(id);
      return { id, siempre: siempre.has(id), cambios: e ? e.total : 0, ultimoCambio: e ? e.ultimo : null, porDiaCambios: e ? e.porDia : new Array(n).fill(0), titulo: idx.mapa.get(id).titulo, parteDe: r !== id ? idx.mapa.get(r).titulo : null,
        total: c ? c.total : 0, chats: c ? c.chats.size : 0, ultimo: c ? c.ultimo : null, porDia: c ? c.porDia : new Array(n).fill(0),
        limpieza: hig && hig.fichas && hig.fichas[id] ? hig.fichas[id] : null };
    });
    fichas.sort((a, b) => (b.siempre - a.siempre) || b.total - a.total || b.chats - a.chats || COLACION.compare(a.titulo, b.titulo));
    const v = { hay: !!st, hayEscr, desde, hasta, lecturas: lineas, higiene: hig ? hig.fecha : null, cambios: [...escr.values()].reduce((a, e) => a + e.total, 0), dias, fichas };
    memoUso = { firma, v, t: Date.now() };
    return v;
  }
  // Un archivo tal cual, para abrirlo en otra pestaña. Lo sirve servidor.mjs con «Content-Security-Policy: sandbox»:
  // la página abierta no puede llamar a esta web ni leer nada de ella.
  function crudo(ruta) {
    const { real, rel } = confinar(RAIZ, String(ruta || ''));
    if (!ZONAS.includes(rel.split('/')[0])) throw new Fallo(403, 'solo resultados y fuentes');
    const tipo = CRUDOS[extDe(rel)];
    if (!tipo) throw new Fallo(415, 'este tipo de archivo no se abre aquí');
    const st = fs.statSync(real);
    if (!st.isFile()) throw new Fallo(404, 'no es un archivo');
    if (st.size > 60 * 1024 * 1024) throw new Fallo(413, 'demasiado grande');
    return { real, tipo, peso: st.size };
  }

  return {
    raiz: RAIZ,
    // Leer por adelantado resultados y fuentes (la primera búsqueda los necesita todos; después, solo lo que cambia), dejando sitio a lo que se pida.
    async calentar() { let n = 0; for (const z of ZONAS) for (const rel of archivos(z)) { try { leido(rel); } catch {} if (++n % 20 === 0) await new Promise((k) => setImmediate(k)); } },
    crudo,
    resumen() { const idx = indice(); return { hay: true, fichas: idx.mapa.size }; },
    // Responde a /api/cerebro/…: devuelve la respuesta o null si la ruta no es de aquí.
    async responder(url) {
      const p = (n) => url.searchParams.get(n) ?? '';
      switch (url.pathname) {
        case '/api/cerebro/fichas': return fichas();
        case '/api/cerebro/ficha': return ficha(p('id'));
        case '/api/cerebro/archivo': return archivo(p('ruta'));
        case '/api/cerebro/buscar': return buscar(p('q').slice(0, 200), p('solo') === 'fichas');
        case '/api/cerebro/historial': return historial(p('ruta'));
        case '/api/cerebro/version': return version(p('ruta'), p('v'));
        case '/api/cerebro/zonas': return zonas();
        case '/api/cerebro/uso': return uso();
        case '/api/cerebro/carpeta': return carpeta(p('ruta'));
        default: throw new Fallo(404, 'no existe');
      }
    },
  };
}

// Lo que recorre miles de archivos (carpetas, buscar en todo, el uso) va en un hilo aparte: hecho aquí, la plataforma entera se quedaba parada
// mientras tanto. Lo demás es rápido y se contesta en el momento.
const LENTAS = new Set(['/api/cerebro/zonas', '/api/cerebro/carpeta', '/api/cerebro/buscar', '/api/cerebro/uso']);
export function cerebroAparte(RAIZ) {
  const aqui = crearCerebro(RAIZ), espera = new Map(); let hilo = null, n = 0;
  const cae = () => { hilo = null; for (const e of espera.values()) e.mal(new Fallo(500, 'no se ha podido leer el cerebro')); espera.clear(); };
  const enHilo = () => {
    if (hilo) return hilo;
    const w = hilo = new Worker(new URL(import.meta.url), { workerData: { cerebro: RAIZ } }); w.unref();
    w.on('message', ({ id, v, error, estado }) => { const e = espera.get(id); if (!e) return; espera.delete(id); if (error) e.mal(new Fallo(estado || 500, error)); else e.ok(v); });
    w.on('error', () => { if (hilo === w) cae(); }); w.on('exit', () => { if (hilo === w) cae(); });
    return w;
  };
  setTimeout(enHilo, 3000).unref?.();
  return { ...aqui, async responder(url) {
    if (!LENTAS.has(url.pathname) || url.searchParams.get('solo') === 'fichas') return aqui.responder(url);
    return new Promise((ok, mal) => { const id = ++n; espera.set(id, { ok, mal }); enHilo().postMessage({ id, url: url.pathname + url.search }); });
  } };
}
function tituloDe(texto) {
  const m = String(texto || '').match(/^#\s+(.+)$/m) || String(texto || '').match(/"titulo"\s*:\s*"([^"]{1,200})"/);
  return m ? m[1].trim() : null;
}

// Una ficha con sus marcas: cabecera y secciones; cada línea con su estado ('=', '+', '-' o '~' si solo cambió su detalle).
function fichaMarcada(lineas) {
  const cabecera = [], secciones = []; let actual = null, ult = null;
  for (const { t, e } of lineas) {
    if (!actual && /^#\s+/.test(t)) { if (e !== '=') cabecera.push({ texto: t.replace(/^#\s+/, '').trim(), estado: e, tipo: 'titulo' }); continue; }
    const h = t.match(/^##\s+(.+?)\s*$/);
    if (h) { actual = { titulo: h[1], estado: e, lineas: [] }; secciones.push(actual); ult = null; continue; }
    if (!t.trim()) continue;
    if (!actual) { const tm = t.trim().match(/^También:\s*(.*)$/); cabecera.push(tm ? { texto: tm[1], estado: e, tipo: 'tambien' } : { texto: t.trim(), estado: e, tipo: 'frase' }); continue; }
    if (/^- /.test(t)) { ult = { ...analizarLinea(t.slice(2)), estado: e, bruto: t.slice(2) }; actual.lineas.push(ult); continue; }
    if (/^\s/.test(t) && ult && !ult.parrafo) { ult.detalle = ult.detalle ? ult.detalle + '\n' + t.trim() : t.trim(); if (e !== ult.estado && ult.estado === '=') ult.estado = '~'; continue; }
    actual.lineas.push({ texto: '', etiqueta: null, creo: false, mes: null, refs: [], detalle: t.trim(), parrafo: true, estado: e }); ult = null;
  }
  for (const s of secciones) { emparejar(s.lineas); for (const l of s.lineas) delete l.bruto; }
  return { cabecera, secciones };
}
// Una línea reescrita sale como quitada + nueva; si se parecen, la nueva dice qué trozos cambiaron.
function trozosCambiados(viejo, nuevo) {
  const partir = (x) => x.split(/(\s+|[.,;:()«»"“”¿?¡!\[\]·])/).filter(Boolean);
  const a = partir(viejo), b = partir(nuevo), n = a.length, m = b.length;
  if (!n || !m || n * m > 400000) return null;
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const palabras = (xs) => xs.filter((x) => x.trim()).length;
  let i = 0, j = 0, c = 0;
  while (i < n && j < m) { if (a[i] === b[j]) { if (a[i].trim()) c++; i++; j++; } else if (dp[i + 1][j] >= dp[i][j + 1]) i++; else j++; }
  if (3 * c < Math.max(palabras(a), palabras(b))) return null;
  const pasos = []; i = 0; j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) { pasos.push(['=', a[i]]); i++; j++; }
    else if (j < m && (i >= n || dp[i][j + 1] >= dp[i + 1][j])) pasos.push(['+', b[j++]]);
    else pasos.push(['-', a[i++]]);
  }
  const corto = (s) => (s.length > 90 ? s.slice(0, 87) + '…' : s);
  const trozos = []; let antes = [], despues = [], hueco = [], abierto = false;
  const cerrar = () => { const x = antes.join('').trim(), y = despues.join('').trim(); if ((x + y).replace(/[\s.,;:()«»"“”¿?¡!\[\]·-]/g, '')) trozos.push({ antes: corto(x), despues: corto(y) }); antes = []; despues = []; hueco = []; abierto = false; };
  for (const [t, x] of pasos) {
    if (t === '=') { if (!abierto) continue; hueco.push(x); if (hueco.filter((h) => h.trim()).length > 3) cerrar(); continue; }
    if (abierto && hueco.length) { antes.push(...hueco); despues.push(...hueco); }
    hueco = []; abierto = true; (t === '-' ? antes : despues).push(x);
  }
  if (abierto) cerrar();
  return trozos.length ? trozos : null;
}
function emparejar(lineas) {
  for (let i = 0; i < lineas.length; i++) {
    if (lineas[i].estado !== '-') continue;
    let f = i; while (f < lineas.length && lineas[f].estado === '-') f++;
    let g = f; while (g < lineas.length && lineas[g].estado === '+') g++;
    for (let k = 0; k < Math.min(f - i, g - f); k++) {
      const viejo = lineas[i + k], nuevo = lineas[f + k];
      if (viejo.parrafo || nuevo.parrafo) continue;
      const t = trozosCambiados(viejo.bruto, nuevo.bruto);
      if (t) nuevo.cambio = t.slice(0, 4).concat(t.length > 4 ? [{ mas: t.length - 4 }] : []);
    }
    i = g - 1;
  }
}

if (!isMainThread && workerData && workerData.cerebro) {
  const c = crearCerebro(workerData.cerebro);
  parentPort.on('message', async ({ id, url }) => { try { parentPort.postMessage({ id, v: await c.responder(new URL('http://x' + url)) }); } catch (e) { parentPort.postMessage({ id, error: e.message, estado: e.status }); } });
  setTimeout(() => c.calentar().catch(() => {}), 1000);
}
