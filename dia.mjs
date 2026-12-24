// El día de las rutinas (Rutinas › «Hoy»): lo que se ha ejecutado solo en este ordenador un día, leído de los registros de
// las rutinas: pulsos (pasada.py), bloques de trabajo y sus tareas (r-automatizar), avisos de reunión, y lo que falta hoy.
// Solo lee, nunca escribe. Viene APAGADO: solo se enciende con {"dia": {…rutas…}} en ~/.config/plataforma/ajustes.json
// Lo que cuenta sale de los registros de tus rutinas; las que no dejen esos registros no salen aquí.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

const CASA = os.homedir();
const AJUSTES = path.join(process.env.PLATAFORMA_CONFIG || path.join(CASA, '.config', 'plataforma'), 'ajustes.json');

export function diaConfig() {
  let a;
  try { a = JSON.parse(fs.readFileSync(AJUSTES, 'utf8')).dia; } catch { return null; }
  if (!a || typeof a !== 'object') return null;
  const r = (p, def) => (p || def || '').replace(/^~(?=\/)/, CASA);
  return {
    pasadaLog: r(a.pasada_log, '~/Library/Logs/pasada.log'),
    avisosLog: r(a.avisos_log, '~/Library/Logs/avisos.log'),
    avisoReunionLog: r(a.aviso_reunion_log, '~/Library/Logs/aviso-reunion.log'),
    rAutomatizar: r(a.r_automatizar),
    bloques: r(a.bloques),
    recogida: r(a.recogida, '~/.6grados/recogida'),
    pasadaPlist: r(a.pasada_plist),
    calendarioMio: a.calendario_mio || 'principal',   // el de tus reuniones, tal como lo nombra la recogida
  };
}

const leer = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
const json = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const hoyMadrid = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(new Date());
const horaMadrid = () => new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());

// Nombre corto (una o dos palabras) de cada paso de la pasada; el largo va al pasar el ratón.
const CORTO = [
  [/^recogida/, 'Recogida'], [/^reuniones recurrentes/, 'Reuniones'], [/^tareas recurrentes/, 'Tareas'],
  [/^tabla mis procesos/i, 'Procesos'], [/^calendario de clientes/, 'Calendario'], [/^contactos nuevos/, 'CRM'],
  [/^procesos de chats/, 'Chats'], [/^copia del cerebro/, 'Copia'], [/^botones de la web/, 'Clases'],
  [/^borradores de acceso/, 'Curso'], [/^por condición/, 'Condiciones'], [/^motor de tareas/, 'Motor'],
  [/^agenda de avisos/, 'Avisos'], [/^bloque /, 'Bloque'], [/^vigilante/, 'Vigilante'], [/^limpieza/, 'Limpieza'],
];
const corto = (n) => (CORTO.find(([re]) => re.test(n)) || [0, n.charAt(0).toUpperCase() + n.slice(1)])[1];

// ── Pulsos: cada pasada de pasada.py ─────────────────────────────────────────────────────────────────────────────
function pulsos(cfg, fecha) {
  const l = [];
  let p = null;
  for (const linea of leer(cfg.pasadaLog).split('\n')) {
    const m = linea.match(/^\[(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}):\d{2}\] (.*)$/);
    if (!m || m[1] !== fecha) continue;
    const [, , hora, txt] = m;
    if (txt.startsWith('▶ pasada')) {
      p = { tipo: 'pulso', hora, fin: null, arranque: /ARRANQUE/.test(txt), pasos: [], recogida: null, bloques: [] };
      l.push(p); continue;
    }
    if (!p) continue;
    if (txt.startsWith('■')) { p.fin = hora; p = null; continue; }
    const s = txt.trim().match(/^([✓✗·])\s+(.*)$/);
    if (!s) continue;
    const ok = s[1] === '✓' ? true : s[1] === '✗' ? false : null;
    let nombre = s[2], detalle = '';
    const bl = nombre.match(/^bloque (\w+)[: ]\s*(.*)$/);
    if (bl) {
      p.bloques.push({ nombre: bl[1], ok, detalle: bl[2] });
      p.pasos.push({ ok, nombre: 'Bloque', largo: 'bloque ' + bl[1], detalle: bl[2] }); continue;
    }
    const i1 = nombre.indexOf(' · '), i2 = nombre.indexOf(': ');
    const i = [i1, i2].filter((x) => x > 0).sort((a, b) => a - b)[0];
    if (i) { detalle = nombre.slice(i + (i === i1 ? 3 : 2)); nombre = nombre.slice(0, i); }
    if (/^recogida$/.test(nombre)) {
      const bien = (detalle.match(/bien: ([^·]+)/) || [])[1];
      const mal = (detalle.match(/mal: ([^·]+)/) || [])[1];
      p.recogida = {
        bien: bien ? bien.split(',').map((x) => x.trim()).filter(Boolean) : [],
        mal: mal ? mal.split(/,(?![^(]*\))/).map((x) => { const t = x.trim(); const k = t.match(/^(\S+)\s*\((.*)\)$/); return k ? { fuente: k[1], motivo: k[2] } : { fuente: t, motivo: '' }; }) : [],
        cambios: Number((detalle.match(/(\d+) cambios de calendario/) || [])[1] || 0),
      };
    }
    p.pasos.push({ ok, nombre: corto(nombre), largo: nombre, detalle: detalle.slice(0, 300) });
  }
  return l;
}

// ── Bloques de trabajo (un Claude cada uno) y las tareas del motor ──────────────────────────────────────────────
function ejecuciones(cfg, fecha) {
  const l = [];
  for (const linea of leer(path.join(cfg.rAutomatizar, 'logs', 'ejecuciones.jsonl')).split('\n')) {
    if (!linea.includes('"' + fecha)) continue;
    try { const e = JSON.parse(linea); if ((e.inicio || '').startsWith(fecha)) l.push(e); } catch {}
  }
  return l;
}
const hhmm = (iso) => (iso || '').slice(11, 16);
const limpiarMensaje = (t) => t.split('\n').filter((x) => !/^(Warning: |Permission allow rule)/.test(x)).join('\n').trim();

function bloques(cfg, fecha, ejs) {
  const dir = path.join(cfg.rAutomatizar, 'logs', fecha);
  let archivos = [];
  try { archivos = fs.readdirSync(dir); } catch {}
  const l = [];
  for (const f of archivos) {
    const m = f.match(/^bloque-(\w+)-(\d{2})(\d{2})\.log$/);
    if (!m) continue;
    const [, nombre, hh, mm] = m;
    const pre = `bloque-${nombre}-${hh}${mm}-`;
    const tareas = archivos.filter((x) => x.startsWith(pre) && x.endsWith('.resultado.json')).sort((a, b) => parseInt(a.slice(pre.length)) - parseInt(b.slice(pre.length))).map((x) => {
      const ficha = x.slice(pre.length).replace(/^\d+-/, '').replace(/\.resultado\.json$/, '');
      const r = json(path.join(dir, x)) || {};
      const e = ejs.filter((y) => y.ficha === ficha && y.claude === 'bloque ' + nombre).pop();
      return { ficha, nombre: (e && e.nombre) || ficha, estado: e ? e.estado : (r.error ? 'fallo' : 'hecha'), resumen: String(r.resumen || '').slice(0, 600), error: r.error ? String(r.error).slice(0, 300) : '' };
    });
    let fin = '';
    try { const st = fs.statSync(path.join(dir, f)); fin = new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hour12: false }).format(st.mtime); } catch {}
    const mensaje = limpiarMensaje(leer(path.join(dir, f))).slice(0, 6000);
    l.push({ tipo: 'bloque', nombre, hora: `${hh}:${mm}`, fin, tareas, mensaje, enMarcha: !mensaje && !tareas.length });
  }
  return l;
}

// Lo que el motor ejecuta a su hora fuera de los bloques (fichas de código o de Claude).
function tareasSueltas(ejs) {
  return ejs.filter((e) => e.motivo !== 'bloque').map((e) => ({
    tipo: 'tarea', hora: hhmm(e.inicio), fin: hhmm(e.fin), ficha: e.ficha, nombre: e.nombre || e.ficha, estado: e.estado,
    error: e.error ? String(e.error).slice(0, 300) : '', motivo: e.motivo, resumen: e.resultado && e.resultado.resumen ? String(e.resultado.resumen).slice(0, 400) : '',
  }));
}

// ── Avisos de reunión ────────────────────────────────────────────────────────────────────────────────────────────
// Los eventos del calendario de ese día, juntando todas las fotos de la recogida de ese día: cada foto solo trae lo que
// queda por delante, así que la daily de las 10:30 ya no sale en la de las 18:00.
function eventosDelDia(cfg, fecha) {
  let hist = [];
  try { hist = fs.readdirSync(path.join(cfg.recogida, 'historial')).filter((x) => x.startsWith(fecha)).sort(); } catch {}
  const fotos = hist.map((x) => json(path.join(cfg.recogida, 'historial', x)));
  if (fecha === hoyMadrid()) fotos.push(json(path.join(cfg.recogida, 'ultima.json')));
  const porId = new Map();
  for (const f of fotos) for (const e of (f && f.calendario && f.calendario.eventos) || []) porId.set(e.id + '|' + e.cal, e);
  return [...porId.values()];
}
function reunionDe(cfg, eventos, fecha, hora) {
  const min = (x) => Number(x.slice(0, 2)) * 60 + Number(x.slice(3, 5));
  for (const e of eventos) {
    if (!e.ini || e.ini.length === 10 || e.estado === 'cancelled' || e.ini.slice(0, 10) !== fecha) continue;
    const d = min(e.ini.slice(11, 16)) - min(hora);   // las dos en hora de Madrid, como las da el calendario
    if (d === 5 && e.cal === cfg.calendarioMio) return { titulo: e.titulo, a: e.ini.slice(11, 16), antes: 5 };
    if (d === 15 && /^(daily|weekly)/i.test(e.titulo)) return { titulo: e.titulo, a: e.ini.slice(11, 16), antes: 15 };
  }
  return null;
}
function avisos(cfg, fecha, eventos) {
  const avisadas = [];
  for (const linea of leer(cfg.avisoReunionLog).split('\n')) {
    const m = linea.match(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}) · (.*)$/);
    if (m && m[1] === fecha) avisadas.push({ hora: m[2], texto: m[3] });
  }
  const l = [];
  let a = null;
  for (const linea of leer(cfg.avisosLog).split('\n')) {
    const m = linea.match(/^\[(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}):\d{2}\] (.*)$/);
    if (m) {
      a = null;
      if (m[1] !== fecha || !/aviso disparado/.test(m[3])) continue;
      const repaso = /repaso/.test(m[3]);
      const hora = m[2];
      const mas = (n) => new Date(Date.parse(`${fecha}T${hora}:00Z`) + n * 60000).toISOString().slice(11, 16);
      const suyas = avisadas.filter((x) => x.hora >= mas(-2) && x.hora <= mas(6)).map((x) => x.texto);
      const r = repaso ? null : reunionDe(cfg, eventos, fecha, hora);
      if (repaso && !suyas.length) continue;   // el repaso de cada pasada que no tenía nada atrasado no se enseña
      a = { tipo: 'aviso', hora, repaso, reunion: r, avisadas: suyas, fallos: [] };
      l.push(a); continue;
    }
    const f = linea.trim().match(/^✗\s+(.*)$/);
    if (a && f) a.fallos.push(f[1].slice(0, 200));
  }
  return l;
}

// ── Lo que falta hoy: pulsos, bloques y avisos aún por llegar ───────────────────────────────────────────────────
function horasDePasada(cfg) {
  try {
    const x = JSON.parse(execFileSync('plutil', ['-convert', 'json', '-o', '-', cfg.pasadaPlist], { encoding: 'utf8', timeout: 3000 }));
    return (x.StartCalendarInterval || []).map((h) => ({ dia: h.Weekday, hora: `${String(h.Hour).padStart(2, '0')}:${String(h.Minute || 0).padStart(2, '0')}` }));
  } catch { return []; }
}
function porVenir(cfg, fecha, hechos) {
  if (fecha !== hoyMadrid()) return [];
  const ahora = horaMadrid();
  const dow = new Date(fecha + 'T12:00:00Z').getUTCDay();
  const l = [];
  const vistas = new Set();
  for (const h of horasDePasada(cfg)) {
    if (h.dia !== dow || h.hora <= ahora || vistas.has(h.hora)) continue;
    vistas.add(h.hora); l.push({ tipo: 'pulso', hora: h.hora, previsto: true });
  }
  const conf = json(cfg.bloques) || {};
  const dia = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'][dow];
  const yaBloques = new Set(hechos.filter((x) => x.tipo === 'bloque').map((x) => x.nombre));
  for (const [nombre, hora] of [['tarde', '14:00'], ['noche', '20:00']]) {
    if (yaBloques.has(nombre) || hora <= ahora || !conf[nombre]) continue;
    const fichas = [].concat(conf[nombre].todos || [], conf[nombre][dia] || []);
    l.push({ tipo: 'bloque', nombre, hora, previsto: true, tareas: fichas.map((f) => ({ ficha: f, nombre: f })), despues: conf[nombre].despues || [] });
  }
  // La última agenda de avisos que dejó la pasada hoy: las horas de hoy que aún no han llegado.
  const lineas = leer(cfg.pasadaLog).split('\n').filter((x) => x.startsWith('[' + fecha) && /agenda de avisos: \d+ avisos ·/.test(x));
  if (lineas.length) {
    const dd = fecha.slice(8, 10) + '-' + fecha.slice(5, 7);
    const eventos = eventosDelDia(cfg, fecha);
    for (const m of lineas[lineas.length - 1].matchAll(/(\d{2}-\d{2}) (\d{2}:\d{2})/g)) {
      if (m[1] === dd && m[2] > ahora) l.push({ tipo: 'aviso', hora: m[2], previsto: true, reunion: reunionDe(cfg, eventos, fecha, m[2]) });
    }
  }
  return l;
}

export function diaDeRutinas(cfg, fecha) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha || '')) fecha = hoyMadrid();
  const ejs = ejecuciones(cfg, fecha);
  const ps0 = pulsos(cfg, fecha);
  // Las tareas que el motor corre dentro de una pasada van con su pulso; las demás, sueltas en la línea del día.
  const sueltas = [];
  for (const t of tareasSueltas(ejs)) {
    const p = ps0.find((x) => t.hora >= x.hora && t.hora <= (x.fin || x.hora).replace(/(\d\d)$/, (m) => String(Math.min(59, +m + 3)).padStart(2, '0')));
    if (p) (p.tareas = p.tareas || []).push(t); else sueltas.push(t);
  }
  const hechos = [...ps0, ...bloques(cfg, fecha, ejs), ...sueltas, ...avisos(cfg, fecha, eventosDelDia(cfg, fecha))];
  const orden = { pulso: 0, bloque: 1, tarea: 2, aviso: 3 };
  const porHora = (a, b) => a.hora.localeCompare(b.hora) || orden[a.tipo] - orden[b.tipo];
  hechos.sort(porHora);
  const proximos = porVenir(cfg, fecha, hechos).sort(porHora);
  // Los días con algo: las flechas van del primero a hoy, de uno en uno. Cuenta cualquier registro (pasadas, tareas del motor,
  // bloques y avisos), no solo las pasadas; hoy entra siempre (el 12-dic, sábado sin pasadas, las flechas salían apagadas).
  const conAlgo = new Set((leer(cfg.pasadaLog).match(/^\[(\d{4}-\d{2}-\d{2}) \d{2}:\d{2}:\d{2}\] ▶ pasada/gm) || []).map((x) => x.slice(1, 11)));
  for (const x of leer(path.join(cfg.rAutomatizar, 'logs', 'ejecuciones.jsonl')).matchAll(/"inicio":\s*"(\d{4}-\d{2}-\d{2})/g)) conAlgo.add(x[1]);
  try { for (const x of fs.readdirSync(path.join(cfg.rAutomatizar, 'logs'))) if (/^\d{4}-\d{2}-\d{2}$/.test(x)) conAlgo.add(x); } catch {}
  for (const x of leer(cfg.avisosLog).matchAll(/^\[(\d{4}-\d{2}-\d{2}) [\d:]+\].*aviso disparado/gm)) conAlgo.add(x[1]);
  conAlgo.add(hoyMadrid());
  const dias = [...conAlgo].filter((x) => x <= hoyMadrid()).sort();
  const ps = hechos.filter((x) => x.tipo === 'pulso');
  const todas = [...sueltas, ...ps.flatMap((x) => x.tareas || []), ...hechos.filter((x) => x.tipo === 'bloque').flatMap((x) => x.tareas)];
  return {
    fecha, hoy: hoyMadrid(), ahora: horaMadrid(), dias,
    resumen: {
      pulsos: ps.length, pulsosFallo: ps.filter((x) => x.pasos.some((y) => y.ok === false) || (x.tareas || []).some((t) => t.estado === 'fallo')).length,
      bloques: hechos.filter((x) => x.tipo === 'bloque').length, bloquesPrevistos: proximos.filter((x) => x.tipo === 'bloque').length,
      tareas: todas.length, tareasFallo: todas.filter((t) => t.estado === 'fallo').length,
      avisos: hechos.filter((x) => x.tipo === 'aviso').length, avisosFallo: hechos.filter((x) => x.tipo === 'aviso' && x.fallos.length).length,
    },
    hechos, proximos,
  };
}
