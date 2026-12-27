// montar.mjs — una plataforma de mentira para probar: carpeta temporal, casa (HOME) temporal, datos inventados, un WhatsApp del Mac
// inventado y un Google falso (Calendar y Gmail) en este ordenador. No toca nada tuyo.
//   node .github/pruebas/montar.mjs 4799     la deja en marcha en http://localhost:4799 para mirarla
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PERMISOS = 'https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.calendarlist.readonly https://www.googleapis.com/auth/gmail.readonly';
const dia = n => { const d = new Date(Date.now() + n * 864e5); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const a = (n, h) => new Date(dia(n) + 'T' + h + ':00').toISOString();
const b64 = t => Buffer.from(t).toString('base64url');

export async function googleFalso() {
  const cal = [{ id: 'ana@ejemplo.test', summary: 'Ana', backgroundColor: '#4986e7', primary: true, accessRole: 'owner', selected: true }, { id: 'taller@ejemplo.test', summary: 'Taller', backgroundColor: '#42d692', accessRole: 'owner', selected: true },
    { id: 'fiestas@ejemplo.test', summary: 'Festivos', backgroundColor: '#f83a22', accessRole: 'reader' }];
  const ev = { 'ana@ejemplo.test': [['e1', 'Visita a una obra', 0, '09:30', '10:30'], ['e2', 'Presupuesto de la cocina', 0, '12:00', '13:00'], ['e3', 'Llamada con el proveedor', 0, '23:00', '23:30'], ['e4', 'Reunión con Marta', 1, '10:00', '11:00']],
    'taller@ejemplo.test': [['t1', 'Entrega de material', 0, '16:00', '17:00']], 'fiestas@ejemplo.test': [] };
  for (const k of Object.keys(ev)) ev[k] = ev[k].map(([id, summary, n, i, f]) => ({ id, summary, start: { dateTime: a(n, i) }, end: { dateTime: a(n, f) }, organizer: { self: true, email: k } }));
  const correo = (id, de, asunto, texto, h, extra = []) => ({ id, historyId: '1', messages: [{ id: 'm' + id, internalDate: String(Date.now() - h * 36e5), labelIds: ['INBOX'], snippet: texto.slice(0, 40), payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: de }, { name: 'Subject', value: asunto }, ...extra], body: { data: b64(texto) } } }] });
  const hilos = [correo('h1', 'Marta Ruiz <marta@ejemplo.test>', 'Duda con el presupuesto', 'Hola, Ana:\n¿Incluye el montaje?\nGracias', 3), correo('h2', 'Boletín <no-reply@ejemplo.test>', 'Novedades', 'Lo de siempre', 5, [{ name: 'List-Unsubscribe', value: '<x>' }])];
  const g = { visto: [], hilos, ev, correo };
  g.servidor = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'), p = u.pathname; let c = '';
    req.on('data', x => { c += x; }); req.on('end', () => {
      g.visto.push({ metodo: req.method, ruta: req.url, cuerpo: c });
      const da = (x, s = 200) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(s === 204 ? '' : JSON.stringify(x)); };
      if (p.endsWith('/auth')) { res.writeHead(302, { location: u.searchParams.get('redirect_uri') + '?code=c&state=' + encodeURIComponent(u.searchParams.get('state')) }); return res.end(); }
      if (p === '/token') return da({ access_token: 'x', refresh_token: 'r', expires_in: 3600, scope: PERMISOS });
      if (p.endsWith('/calendarList')) return da({ items: cal });
      const m = /\/calendars\/([^/]+)\/events(?:\/([^/]+))?$/.exec(p);
      if (m) { const l = ev[decodeURIComponent(m[1])] || [], e = l.find(x => x.id === m[2]);
        if (req.method === 'POST' && l.some(x => x.id === JSON.parse(c).id)) return da({ error: { message: 'The requested identifier already exists.' } }, 409);
        if (req.method === 'POST') { const n = Object.assign({ id: 'n' + Date.now(), organizer: { self: true } }, JSON.parse(c)); l.push(n); return da(n); }
        if (m[2] && !e) return da({ error: { message: 'no está' } }, 404);
        if (req.method === 'PATCH') return da(Object.assign(e, JSON.parse(c)));
        if (req.method === 'DELETE') { l.splice(l.indexOf(e), 1); return da(null, 204); }
        if (e) return da(e);
        const i = Date.parse(u.searchParams.get('timeMin')), f = Date.parse(u.searchParams.get('timeMax')); return da({ accessRole: (cal.find(x => x.id === decodeURIComponent(m[1])) || {}).accessRole, items: l.filter(x => Date.parse(x.start.dateTime) < f && Date.parse(x.end.dateTime) > i) }); }
      if (p.endsWith('/profile')) return da({ emailAddress: 'ana@ejemplo.test' });
      if (p.endsWith('/labels')) return da({ labels: [] });
      if (p.endsWith('/threads')) return da({ threads: hilos.map(h => ({ id: h.id, historyId: h.historyId })) });
      const t = /\/threads\/(\w+)$/.exec(p); if (t) return da(hilos.find(h => h.id === t[1]));
      da({ error: { message: 'ruta ' + p } }, 404);
    });
  });
  await new Promise(ok => g.servidor.listen(0, '127.0.0.1', ok)); g.url = 'http://127.0.0.1:' + g.servidor.address().port; return g;
}

const CHAT = `
import sqlite3, sys, time
d = sqlite3.connect(sys.argv[1]); d.execute("pragma journal_mode=wal"); e = 978307200; t = time.time() - e
d.executescript("""create table ZWAMESSAGE (Z_PK integer primary key, ZMESSAGEDATE real, ZISFROMME int, ZMESSAGETYPE int, ZSTANZAID text, ZTEXT text, ZCHATSESSION int, ZMEDIAITEM int);
create table ZWACHATSESSION (Z_PK integer primary key, ZCONTACTJID text, ZCONTACTIDENTIFIER text, ZPARTNERNAME text, ZARCHIVED int, ZREMOVED int, ZSESSIONTYPE int, ZLASTMESSAGEDATE real);
create table ZWAMEDIAITEM (Z_PK integer primary key, ZMEDIALOCALPATH text, ZTITLE text, ZVCARDNAME text, ZMETADATA blob);""")
for i, (tel, nom, ms) in enumerate([("34600000001", "Lucía Prueba", [(1, "Mañana te digo", 9000), (0, "¿Te viene bien el jueves para medir?", 600)]), ("34600000002", "Paco Ejemplo", [(0, "¿Ya está?", 9000), (1, "Sí, hecho", 300)])], 1):
    d.execute("insert into ZWACHATSESSION values (?,?,?,?,0,0,0,?)", (i, tel + "@s.whatsapp.net", None, nom, t))
    for j, (mio, txt, hace) in enumerate(ms): d.execute("insert into ZWAMESSAGE values (?,?,?,0,?,?,?,null)", (i * 10 + j, t - hace, mio, "3EB0AAAA%d%d" % (i, j), txt, i))
d.commit()
`;

// Baja a una carpeta temporal lo mismo que bajaría un cliente, con datos inventados.
export function montar({ google, puerto, pantallas = {}, datos = {}, ajustes = {}, buzon = true } = {}) {
  const casa = fs.mkdtempSync(path.join(os.tmpdir(), 'plataforma-prueba-')), dir = path.join(casa, 'Plataforma'), conf = path.join(casa, '.config', 'plataforma'), bz = path.join(casa, '.6grados', 'buzon'), wa = path.join(casa, 'wa');
  fs.cpSync(RAIZ, dir, { recursive: true, filter: f => !/\/(\.git|\.github|node_modules)$/.test(f.replace(/\\/g, '/')) });
  for (const d of [conf, bz, wa]) fs.mkdirSync(d, { recursive: true });
  const ventana = {}; new Function('window', fs.readFileSync(path.join(dir, 'datos.js'), 'utf8'))(ventana);
  const D = Object.assign(ventana.PLATAFORMA, datos); D.pantallas = Object.assign({}, D.pantallas, pantallas);
  fs.writeFileSync(path.join(dir, 'datos.js'), 'window.PLATAFORMA = ' + JSON.stringify(D, null, 2) + ';\n');
  fs.writeFileSync(path.join(conf, 'ajustes.json'), JSON.stringify(ajustes));
  if (google) fs.writeFileSync(path.join(conf, 'google-calendario.json'), JSON.stringify({ web: { client_id: 'id-de-prueba', client_secret: 'de-mentira' } }));
  let conWa = false;
  if (buzon) {
    try { execFileSync('python3', ['-c', CHAT, path.join(wa, 'ChatStorage.sqlite')]); conWa = true; } catch {}
    fs.writeFileSync(path.join(bz, 'g.json'), JSON.stringify({ client_id: 'i', client_secret: 's', refresh_token: 'r' }));
    fs.writeFileSync(path.join(bz, 'entrante.json'), JSON.stringify({ whatsapp: conWa, dias: 7, correo: google ? [{ cuenta: 'personal', permiso: path.join(bz, 'g.json') }] : [] }));
  }
  const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot || '', TMPDIR: process.env.TMPDIR || '', HOME: casa, USERPROFILE: casa, PLATAFORMA_PUERTO: String(puerto), PLATAFORMA_WA_DIR: wa, SIN_ABRIR: '1', PLATAFORMA_CLAUDE: path.join(casa, 'no-hay'),
    ...(google ? { PLATAFORMA_GMAIL_PRUEBA: google.url, PLATAFORMA_GOOGLE_PRUEBA: JSON.stringify({ autorizar: google.url + '/auth', token: google.url + '/token', api: google.url }) } : {}) };
  const orden = (guion, ...args) => execFileSync(process.execPath, [guion, ...args], { cwd: dir, env, encoding: 'utf8' });
  const url = 'http://localhost:' + puerto; let proceso = null, registro = '';
  const arrancar = async () => {
    proceso = spawn(process.execPath, ['servidor.mjs'], { cwd: dir, env, stdio: ['ignore', 'pipe', 'pipe'] });
    proceso.stdout.on('data', x => { registro += x; }); proceso.stderr.on('data', x => { registro += x; });
    for (let i = 0; i < 300 && proceso.exitCode === null; i++) { try { if ((await fetch(url + '/api/estado')).ok) { await new Promise(ok => setTimeout(ok, 50)); if (proceso.exitCode === null) return; } } catch {} await new Promise(ok => setTimeout(ok, 100)); }
    throw new Error('no arranca (¿hay otro programa en el puerto ' + puerto + '?): ' + registro);
  };
  const pide = async (ruta, cuerpo, mas = {}) => { const r = await fetch(url + ruta, Object.assign(cuerpo ? { method: 'POST', headers: { 'content-type': 'application/json', origin: url }, body: JSON.stringify(cuerpo) } : {}, mas)); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { s: r.status, j, r }; };
  return { casa, dir, conf, bz, wa, env, url, orden, arrancar, pide, conWa, registro: () => registro, matar: async () => { proceso.kill('SIGKILL'); await new Promise(ok => proceso.once('exit', ok)); }, parar: async () => { if (proceso && proceso.exitCode === null && proceso.signalCode === null) { proceso.kill(); await new Promise(ok => proceso.once('exit', ok)); } fs.rmSync(casa, { recursive: true, force: true }); } };
}

export const EJEMPLO = {
  marca: { nombre: 'Reformas Ana', siglas: 'RA', subtitulo: '', logo: '', acento: '', acentoTexto: '', tema: '' }, cliente: 'Ana', desbloqueado: { conectores: true, skills: true, apps: true },
  areas: { Clientes: '🤝' }, conectores: [{ servicio: 'Gmail', logo: 'gmail', para: 'Leer y preparar correos', cuentas: [{ cuenta: 'Personal', tipo: 'Conector', estado: 'ok', donde: 'claude' }] }],
  skills: [{ nombre: 'presupuesto', titulo: 'Hacer un presupuesto', area: 'Clientes', icono: '🧾', para: 'Prepara el presupuesto con tus precios', palabras: 'hazme el presupuesto de…', estado: 'lista' }],
  rutinas: [{ id: 'cobros', nombre: 'Revisar cobros', que: 'Mira qué facturas siguen sin cobrar', activa: true, disparador: { tipo: 'hora', texto: 'Cada lunes a las 9:00', horarios: [{ frecuencia: 'hora', dias: [1], hora: '09:00' }], crons: ['0 9 * * 1'] }, donde: 'en tu ordenador' }],
  apps: [{ nombre: 'Tarifas', figura: 'euro', para: 'Tus precios', tipo: 'web', url: 'https://ejemplo.test' }],
  procesos: [{ id: 'reforma', nombre: 'Una reforma', para: 'De la visita a la entrega', figura: 'casa', secuencial: true, fases: [{ titulo: 'Antes', pasos: [{ id: 'visita', texto: 'Visitar la obra', quien: 'yo' }, { id: 'presu', texto: 'Enviar el presupuesto', quien: 'claude-ok', skill: 'presupuesto' }] }], ejecuciones: [{ id: 'c1', nombre: 'Cocina de Marta', tipo: 'cliente', desde: dia(-3), pasos: { visita: 'hecho' }, vence: { presu: a(0, '08:00') } }] }]
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const g = await googleFalso(), puerto = Number(process.argv[2] || 4799);
  const m = montar({ google: g, puerto, datos: EJEMPLO, pantallas: { tareas: true, calendario: true, buzon: true, decisiones: true } });
  m.orden('tareas.mjs', 'anadir', 'Pedir azulejos', dia(-1)); m.orden('tareas.mjs', 'anadir', 'Llamar al fontanero · 10 min'); m.orden('tareas.mjs', 'anadir', 'Preparar la visita del jueves', dia(2));
  const f = path.join(m.casa, 'd.json'); fs.writeFileSync(f, JSON.stringify([{ id: 'cobro-1', titulo: '¿Reclamo la factura de Paco?', contexto: 'Venció hace 8 días.', opciones: [{ id: 'a', texto: 'Sí, con un recordatorio amable', haz: 'dejar el borrador', recomendada: true, porque: 'es la primera vez' }, { id: 'b', texto: 'Espero una semana', haz: 'nada' }] }]));
  m.orden('decisiones.mjs', 'anadir', '--rutina', 'cobros', f);
  await m.arrancar(); console.log('En marcha: ' + m.url + ' · ' + m.dir);
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, async () => { await m.parar(); process.exit(0); });
}
