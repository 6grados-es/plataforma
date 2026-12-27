// servidor.mjs — el puente de la plataforma. Dos cosas en un solo proceso:
//  1. Puente local: sirve la carpeta en http://localhost:4700 y deja que la web cambie cosas
//     (encender o apagar una skill de verdad, guardar datos.js, apuntar en cambios.json lo que solo puede hacer Claude).
//  2. Puente web (usarla desde el móvil): DESACTIVADO (`PUENTE_WEB_ACTIVO`, abajo). No se conecta a nada, ni
//     aunque quede una llave de antes, y no hay forma de encenderlo desde la web ni desde la terminal.
//
//   node servidor.mjs                  arranca (o doble clic en «Abrir plataforma»)
//   node servidor.mjs pantallas        qué pestañas hay; «pantallas tareas on» la enciende y «pantallas tareas off» la apaga
//   node servidor.mjs conectar-ia      tu IA (claude o codex) lee y apunta en la plataforma desde cualquier chat; «desconectar-ia», lo contrario
//   node servidor.mjs desemparejar     borra la llave del puente web, si quedó una de antes
//   node servidor.mjs arranque         que arranque solo al encender el ordenador y siga siempre en marcha (Mac y Windows)
//   node servidor.mjs quitar-arranque  lo contrario
//   node servidor.mjs actualizaciones  cómo va el ponerse al día sola; «off» lo apaga, «on» lo enciende, «ahora» lo hace ya;
//                                      «web on» vuelve a publicar además en tu Vercel (solo si tu web es esta carpeta)
// Sin dependencias. Solo escucha en este ordenador.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawn, execFile, execFileSync } from 'node:child_process';
import { inventario as rutinasReales, mirarWindows, fallos as rutinasFallos } from './rutinas-reales.mjs';
import { estadoPantallas, encendida, ordenPantallas } from './pantallas.mjs';
import { crearMcp } from './mcp.mjs';
import { armarActualizador, estadoActualizacion } from './actualizar.mjs';   // se pone al día sola

const DIR = path.dirname(fileURLToPath(import.meta.url));
const PUERTO = Number(process.env.PLATAFORMA_PUERTO || 4700);
const DATOS = path.join(DIR, 'datos.js');
const CAMBIOS = path.join(DIR, 'cambios.json');
const PUENTE_WEB_ACTIVO = false;
const PUENTE_WEB = (process.env.PLATAFORMA_PUENTE || 'https://plataforma-puente.vercel.app').replace(/\/$/, '');
// La llave y el registro van fuera de la carpeta (la carpeta se publica en Vercel).
const CONFIG = process.env.PLATAFORMA_CONFIG || path.join(os.homedir(), '.config', 'plataforma');
const LLAVE = path.join(CONFIG, 'llave');
const AJUSTES = path.join(CONFIG, 'ajustes.json');
function ajustes() { try { return JSON.parse(fs.readFileSync(AJUSTES, 'utf8')) || {}; } catch { return {}; } }
// Qué pestañas tiene esta plataforma: se encienden y se apagan en un solo sitio, `pantallas` de datos.js (ver pantallas.mjs).
let cachePantallas = { v: '', a: '', r: {} };
function pantallas() {
  const v = version(), a = JSON.stringify(ajustes());
  if (cachePantallas.v !== v || cachePantallas.a !== a) { let r = {}; try { r = estadoPantallas(leerDatos(), ajustes()); } catch {} cachePantallas = { v, a, r }; }
  return cachePantallas.r;
}
const abierta = id => encendida(pantallas(), id);
// «Buzón»: los WhatsApp y correos por responder. Solo en esta web local, nunca por el puente web. Los mensajes viven fuera de
// esta carpeta (~/.6grados/buzon/, ver buzon.mjs) y entran solos (entrante.mjs). Nada se contesta solo: se envía con tu clic.
// El interruptor de Rutinas vale también para la llegada automática: con la rutina «buzon» apagada no se lee nada.
function rutinaEncendida(id) { try { const r = (leerDatos().rutinas || []).find(x => x.id === id); return !r || r.activa !== false; } catch { return true; } }
let buzon = null;
async function elBuzon() {
  if (!abierta('buzon')) return null;
  if (!buzon) { const { crearBuzon } = await import('./buzon.mjs'); buzon = crearBuzon(undefined, { encendido: () => abierta('buzon') && rutinaEncendida('buzon') }); buzon.arrancar(); }
  return buzon;
}
// «Tareas»: en un archivo de este ordenador o, si lo dices en ajustes.json, en tu Supabase (tareas.mjs).
let tareas = null;
async function lasTareas() {
  if (!abierta('tareas')) return null;
  if (!tareas) { const m = await import('./tareas.mjs'); tareas = m.crearTareas({ carpeta: CONFIG, ajustes }); }
  return tareas;
}
// «Calendario»: tu Google Calendar (calendario.mjs). El permiso se guarda en este ordenador, fuera de esta carpeta.
let calendario = null;
async function elCalendario() {
  if (!abierta('calendario')) return null;
  if (!calendario) { const m = await import('./calendario.mjs'); calendario = m.calendarioDePlataforma({ carpeta: CONFIG, puerto: PUERTO, google: process.env.PLATAFORMA_GOOGLE_PRUEBA }); }
  return calendario;
}
// «Decisiones»: lo que tus rutinas dejan para que decidas (decisiones.mjs).
let decisiones = null;
async function lasDecisiones() {
  if (!abierta('decisiones')) return null;
  return decisiones || (decisiones = await import('./decisiones.mjs'));
}
// «Conectar mi IA»: tu plataforma como conector de Claude o Codex (mcp.mjs, con lo que puede hacer y lo que no). Apagado hasta que se conecta.
const mcp = crearMcp({ carpeta: CONFIG, puerto: PUERTO, piezas: { abierta, tareas: lasTareas, calendario: elCalendario, buzon: elBuzon, decisiones: lasDecisiones, datos: leerDatos, fallos: () => rutinasFallos(leerDatos()) } });
// El rayo de «Qué toca ahora»: un paso con skill o guion se manda a Claude para que lo haga ya. Viene APAGADO: solo se
// enciende con {"rayo": "<ruta del guion que lo recoge>"} en ajustes.json (en los clientes, `rayo-capturador.mjs` de esta
// carpeta: se lo deja a su chat Capturador). El paso se busca aquí en datos.js: de la web solo llegan los ids, nunca qué
// ejecutar. La pestaña Skills usa el mismo rayo con `{ skill: "<nombre>" }`: la skill tiene que estar en datos.js. Y cada tarea,
// con `{ tarea: "<id>" }`: el nombre se lee aquí de tus tareas.
const RAYOS = path.join(CONFIG, 'rayos.json');
function rayoGuion() {
  try { const r = JSON.parse(fs.readFileSync(AJUSTES, 'utf8')).rayo; return typeof r === 'string' && fs.existsSync(r) ? r : null; } catch { return null; }
}
// El prompt del rayo dejaba una copia del guion en la carpeta de ajustes y ninguna puesta al día la tocaba: su Capturador seguía con la
// vieja. Al arrancar, esa copia pasa a llamar al guion de esta carpeta (la vieja queda al lado, en `.antes`) y se cierra su escucha.
const COPIA_VIEJA = '// El rayo de tu plataforma: lo que pulsas llega a tu chat Capturador', RELEVO = '// Relevo del rayo:';
function relevarRayo() {
  const g = path.join(CONFIG, 'rayo-capturador.mjs'), mio = path.join(DIR, 'rayo-capturador.mjs');
  if (!fs.existsSync(g) || !fs.existsSync(mio) || path.resolve(CONFIG) === path.resolve(DIR)) return;
  const texto = fs.readFileSync(g, 'utf8'), vieja = texto.startsWith(COPIA_VIEJA);
  const apunta = texto.startsWith(RELEVO) && (texto.match(/await import\("(.+)"\)/) || [])[1];   // un relevo a una carpeta que ya no está se rehace
  if (!vieja && !(apunta && !fs.existsSync(fileURLToPath(apunta)))) return;
  if (vieja) fs.writeFileSync(g + '.antes', texto);
  fs.writeFileSync(g, RELEVO + ' este archivo solo llama al guion de tu carpeta Plataforma, que se pone al día con ella.\nawait import(' + JSON.stringify(pathToFileURL(mio).href) + ');\n');
  console.log('El rayo se ha puesto al día. Dile a tu Capturador «arma el rayo» para que vuelva a escuchar.');
  if (vieja) cerrarEscuchas(g).catch((e) => console.log('No he podido cerrar la escucha vieja del rayo (' + e.message.split('\n')[0].slice(0, 120) + '): cierra ese chat y ábrelo de nuevo.'));
}
// La escucha vieja se busca por su orden (su «siguiente» pisa el archivo donde apunta el número); el número apuntado, de respaldo.
// Sin parar el servidor: en Windows la consulta de procesos tarda decenas de segundos.
async function cerrarEscuchas(g) {
  const win = process.platform === 'win32', llano = (t) => (win ? String(t).replace(/\\/g, '/').toLowerCase() : String(t));
  const [programa, args] = win
    ? ['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | ForEach-Object { '{0} {1}' -f $_.ProcessId, $_.CommandLine }"]]
    : ['ps', ['-axo', 'pid=,command=']];
  const lista = await new Promise((ok, mal) => execFile(programa, args, { encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024, timeout: 180000 }, (e, salida) => (e ? mal(e) : ok(salida))));
  let apuntado = 0; try { apuntado = Number(JSON.parse(fs.readFileSync(path.join(CONFIG, 'rayo-vivo.json'), 'utf8')).pid) || 0; } catch {}
  for (const linea of lista.split(/\r?\n/)) {
    const [, pid, orden] = /^\s*(\d+)\s+(.*)$/.exec(linea) || [];
    if (!pid || Number(pid) === process.pid || !/rayo-capturador\.mjs["']?\s+escuchar/.test(orden)) continue;
    if (llano(orden).includes(llano(path.join(DIR, 'rayo-capturador.mjs')))) continue;   // esa ya es la nueva
    const suya = llano(orden).includes(llano(g)) || Number(pid) === apuntado || /(^|\s)["']?rayo-capturador\.mjs["']?\s+escuchar/.test(orden);
    if (suya) try { process.kill(Number(pid)); } catch {}
  }
}
function leerRayos() { try { return JSON.parse(fs.readFileSync(RAYOS, 'utf8')); } catch { return []; } }
// `tareas: true`: este servidor ya sabe mandar tareas (tras ponerse al día, uno sin reiniciar no lo dice y la web avisa).
function estadoRayo() { return rayoGuion() ? { encendido: true, tareas: true, lista: leerRayos().slice(-60).map(({ fallo, ...r }) => r) } : { encendido: false, tareas: true, lista: [] }; }
// El rayo de la pestaña Skills: de la web solo llega el nombre de la skill; tiene que estar en datos.js y no estar retirada ni por hacer.
function guardarRayo(r) {
  const nueva = leerRayos().concat([r]).slice(-200);
  fs.mkdirSync(CONFIG, { recursive: true }); fs.writeFileSync(RAYOS + '.tmp', JSON.stringify(nueva, null, 1)); fs.renameSync(RAYOS + '.tmp', RAYOS);
}
function lanzarRayoSkill(nombre, guion, pide) {
  if (pide !== undefined && (typeof pide !== 'string' || pide.length > 2000)) throw Object.assign(new Error('lo que pides es demasiado largo'), { status: 400 });
  const dicho = String(pide || '').trim();   // lo que la persona ha escrito en «¿Qué necesitas?»
  if (typeof nombre !== 'string' || !/^[\w:.-]{1,80}$/.test(nombre)) throw Object.assign(new Error('nombre de skill no válido'), { status: 400 });
  const s = (leerDatos().skills || []).find(x => x.nombre === nombre);
  if (!s) throw Object.assign(new Error('no encuentro esa skill'), { status: 404 });
  if (s.estado === 'retirada' || s.estado === 'por-hacer') throw Object.assign(new Error('esa skill no se puede lanzar'), { status: 400 });
  const ahora = Date.now();
  const vivo = leerRayos().find(r => r.tipo === 'skill' && r.skill === nombre && ((['pendiente', 'entregado'].includes(r.estado) && ahora - Date.parse(r.creado) < 30 * 60000) || (r.estado === 'en marcha' && ahora - Date.parse(r.hora || r.creado) < 3 * 3600000)));
  if (vivo) return vivo;
  const r = { id: ahora.toString(36) + Math.random().toString(36).slice(2, 6), tipo: 'skill', proceso: null, skill: nombre, script: null,
    nombre: s.titulo || nombre, sub: 'Skills', paso: 'Lanza la skill /' + nombre + ' ahora', ...(dicho ? { pide: dicho } : {}), estado: 'pendiente', creado: new Date(ahora).toISOString() };
  guardarRayo(r);
  spawn(process.execPath, [guion, 'lanzar', r.id], { detached: true, stdio: 'ignore' }).unref();
  return r;
}
// El martillo de una rutina que ha fallado: de la web solo llega el id de su ficha; el nombre, el error y la causa los pone
// este ordenador, y solo vale si esa rutina está fallando ahora mismo.
function lanzarRayoArreglo(ficha, guion) {
  if (typeof ficha !== 'string' || !/^[\w:.-]{1,80}$/.test(ficha)) throw Object.assign(new Error('rutina no válida'), { status: 400 });
  const f = rutinasFallos(leerDatos()).lista.find(x => x.ficha === ficha);
  if (!f) throw Object.assign(new Error('esa rutina ya no está fallando'), { status: 404 });
  const ahora = Date.now(), fallo = f.hora ? Date.parse(f.hora) : 0;
  const vivo = leerRayos().find(r => r.tipo === 'arreglo' && r.ficha === ficha && Date.parse(r.creado) >= fallo && ((['pendiente', 'entregado'].includes(r.estado) && ahora - Date.parse(r.creado) < 30 * 60000) || (r.estado === 'en marcha' && ahora - Date.parse(r.hora || r.creado) < 3 * 3600000)));
  if (vivo) return vivo;
  const r = { id: ahora.toString(36) + Math.random().toString(36).slice(2, 6), tipo: 'arreglo', proceso: null, skill: null, script: null, ficha, nombre: f.nombre, sub: 'Rutinas',
    paso: 'Mira por qué ha fallado y arréglala', fallo: { hora: f.hora, error: f.error, causa: f.causa, arreglo: f.arreglo, log: f.log }, estado: 'pendiente', creado: new Date(ahora).toISOString() };
  guardarRayo(r);
  spawn(process.execPath, [guion, 'lanzar', r.id], { detached: true, stdio: 'ignore' }).unref();
  return r;
}
// El rayo de una tarea (pestaña Tareas e Inicio).
async function lanzarRayoTarea(id, guion) {
  const tareas = await lasTareas();
  if (!tareas) throw Object.assign(new Error('la pestaña Tareas está apagada en este ordenador'), { status: 404 });
  const t = await tareas.una(id);
  const ahora = Date.now();
  const vivo = leerRayos().find(r => r.tipo === 'tarea' && r.tarea === t.id && ((['pendiente', 'entregado'].includes(r.estado) && ahora - Date.parse(r.creado) < 30 * 60000) || (r.estado === 'en marcha' && ahora - Date.parse(r.hora || r.creado) < 3 * 3600000)));
  if (vivo) return vivo;
  const r = { id: ahora.toString(36) + Math.random().toString(36).slice(2, 6), tipo: 'tarea', proceso: null, skill: null, script: null, tarea: t.id,
    nombre: t.titulo, sub: 'Tareas', paso: 'Haz la tarea', estado: 'pendiente', creado: new Date(ahora).toISOString() };
  guardarRayo(r);
  spawn(process.execPath, [guion, 'lanzar', r.id], { detached: true, stdio: 'ignore' }).unref();
  return r;
}
function lanzarRayo({ proceso, instancia, paso, skill, arreglo, tarea, pide }) {
  const guion = rayoGuion();
  if (!guion) throw Object.assign(new Error('el rayo está apagado en este ordenador'), { status: 404 });
  if (tarea !== undefined) return lanzarRayoTarea(tarea, guion);
  if (skill !== undefined) return lanzarRayoSkill(skill, guion, pide);
  if (arreglo !== undefined) return lanzarRayoArreglo(arreglo, guion);
  const p = (leerDatos().procesos || []).find(x => x.id === proceso);
  const e = p && (p.ejecuciones || []).find(x => (x.id || x.nombre) === instancia);
  const z = p && (p.fases || []).flatMap(f => f.pasos || []).find(x => x.id === paso);
  if (!e || !z) throw Object.assign(new Error('no encuentro ese paso'), { status: 404 });
  if (!(z.skill || z.script) || z.quien === 'yo') throw Object.assign(new Error('ese paso lo haces tú: márcalo como hecho'), { status: 400 });
  const lista = leerRayos(), ahora = Date.now();
  const vivo = lista.find(r => r.proceso === proceso && r.instancia === instancia && r.paso_id === paso && ((['pendiente', 'entregado'].includes(r.estado) && ahora - Date.parse(r.creado) < 30 * 60000) || (r.estado === 'en marcha' && ahora - Date.parse(r.hora || r.creado) < 3 * 3600000)));
  if (vivo) return vivo;
  const r = { id: ahora.toString(36) + Math.random().toString(36).slice(2, 6), proceso, instancia, ciclo: e.ciclo || null, paso_id: paso, nombre: e.nombre,
    sub: p.nombre + (e.sub ? ' · ' + e.sub : ''), paso: z.texto, skill: z.skill || null, script: z.script || null,
    vence: (e.vence || {})[paso] || null, falta: (e.falta || {})[paso] || null, enlace: e.url || null,
    estado: 'pendiente', creado: new Date(ahora).toISOString() };
  guardarRayo(r);
  spawn(process.execPath, [guion, 'lanzar', r.id], { detached: true, stdio: 'ignore' }).unref();
  return r;
}
// La caja de Inicio (captura.mjs): lo que sueltas se guarda y se reparte solo. Hay caja si está la pestaña Tareas y hay quien reparta: el
// rayo o tu API key de Claude. Los encargos que manda a tu Capturador van por el rayo, y llevan solo el id del apunte.
let capturas = null;
async function lasCapturas() {
  if (!abierta('tareas')) return null;
  if (capturas) return capturas;
  const { crearCapturas } = await import('./captura.mjs');
  if (capturas) return capturas;
  const cambiaRayo = (id, c) => { const l = leerRayos(), r = l.find(x => x.id === id); if (!r || ['hecho', 'fallo'].includes(r.estado)) return; Object.assign(r, c, { hora: new Date().toISOString() }); fs.writeFileSync(RAYOS + '.tmp', JSON.stringify(l, null, 1)); fs.renameSync(RAYOS + '.tmp', RAYOS); };
  const prueba = process.env.PLATAFORMA_CLAUDE_PRUEBA ? { url: process.env.PLATAFORMA_CLAUDE_PRUEBA } : undefined, reparto = await import('./captura-reparto.mjs');
  capturas = crearCapturas({
    carpeta: CONFIG, tareas: lasTareas,
    decide: q => reparto.decidir(q, prueba), probar: k => reparto.probarClave(k, prueba),
    citas: async () => { const c = await elCalendario(); return c && { crear: ({ id, ...b }) => c.cambiar({ accion: 'crear', ...b, idPropio: id }).then(r => r.evento), borrar: h => c.cambiar({ accion: 'borrar', id: h.id, calId: h.cal, sinInvitados: true }) }; },
    rayo: {
      hay: () => !!rayoGuion(), ver: id => leerRayos().find(r => r.id === id) || null, cerrar: (id, nota) => cambiaRayo(id, { estado: 'hecho', nota }),
      lanzar({ captura, notas }) {
        const ahora = Date.now(), r = { id: ahora.toString(36) + Math.random().toString(36).slice(2, 6), tipo: 'captura', captura, proceso: null, skill: null, script: null, nombre: 'Lo que has soltado', sub: 'Inicio', paso: notas ? 'Guárdalo en su sitio' : 'Repártelo', estado: 'pendiente', creado: new Date(ahora).toISOString() };
        guardarRayo(r); spawn(process.execPath, [rayoGuion(), 'lanzar', r.id], { detached: true, stdio: 'ignore' }).unref(); return r;
      }
    }
  });
  capturas.arrancar(Number(process.env.PLATAFORMA_CAPTURA_CADA) || 3000);
  return capturas;
}
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.md': 'text/markdown; charset=utf-8', '.css': 'text/css; charset=utf-8' };

// ---------- datos.js ----------
// datos.js es JavaScript (con comentarios), no JSON: se evalúa aparte, sin acceso a nada.
let cacheReales = null;
function leerDatos(ruta = DATOS) {
  const caja = { window: {} };
  vm.runInNewContext(fs.readFileSync(ruta, 'utf8'), caja, { timeout: 1000 });
  const d = caja.window.PLATAFORMA;
  if (!d || typeof d !== 'object') throw new Error('datos.js no define window.PLATAFORMA');
  return JSON.parse(JSON.stringify(d));
}
function escribirDatos(d) {
  const cab = '// Los datos de tu plataforma. Los rellena Claude (reglas en INSTRUCCIONES.md) y los cambia la propia web.\n';
  const tmp = DATOS + '.tmp';
  fs.writeFileSync(tmp, cab + 'window.PLATAFORMA = ' + JSON.stringify(d, null, 1) + ';\n');
  fs.renameSync(tmp, DATOS);
  return version();
}
// La versión de datos.js: si cambió desde que la web lo leyó, la web no puede guardar encima (pisaría lo que ha hecho
// Claude o lo que se ha pedido desde el móvil). La web recarga los datos y vuelve a intentarlo.
function version() { try { const s = fs.statSync(DATOS); return s.mtimeMs.toFixed(0) + '-' + s.size; } catch { return '0'; } }
// Del programa que está en marcha (no del disco en cada momento): la pestaña abierta se recarga cuando ya contesta la versión nueva.
const PROGRAMA = (() => { try { const s = fs.statSync(path.join(DIR, 'index.html')); return s.mtimeMs.toFixed(0) + '-' + s.size; } catch { return ''; } })();
function leerCambios() { try { return JSON.parse(fs.readFileSync(CAMBIOS, 'utf8')); } catch { return []; } }
function apuntarCambio(cambio) {
  const lista = leerCambios();
  lista.push({ ...cambio, fecha: new Date().toISOString(), hecho: false });
  fs.writeFileSync(CAMBIOS, JSON.stringify(lista, null, 1));
  return lista.filter(c => !c.hecho);
}

// Solo se mueven carpetas de skills: …/.claude/skills/<nombre> ⇄ …/.claude/skills-desactivadas/<nombre>, dentro de tu carpeta personal.
function moverSkill(ruta, activar) {
  const r = path.resolve(String(ruta || '').replace(/^~(?=[/\\]|$)/, os.homedir()));
  const m = r.replace(/\\/g, '/').match(/^(.*\/\.claude)\/skills(?:-desactivadas)?\/([^/]+)$/);
  if (!m || !r.startsWith(os.homedir() + path.sep)) throw new Error('Ruta de skill no válida');
  const [, base, nombre] = m;
  const activa = path.join(base, 'skills', nombre), apagada = path.join(base, 'skills-desactivadas', nombre);
  const desde = activar ? apagada : activa, hasta = activar ? activa : apagada;
  if (fs.existsSync(hasta)) return hasta;                       // ya está donde toca
  if (!fs.existsSync(desde)) throw new Error('No encuentro la skill en ' + desde);
  fs.mkdirSync(path.dirname(hasta), { recursive: true });
  fs.renameSync(desde, hasta);
  return hasta;
}
const corta = r => r.replace(os.homedir(), '~');
// Las rutinas que este ordenador deja de lanzar él solo cuando las apagas (la lista la escribe su pasada). Esas no quedan «Por aplicar».
const OBEDECE = process.env.PLATAFORMA_OBEDECE || path.join(os.homedir(), '.6grados', 'rutinas', 'obedece.json');
const proponen = () => { try { const l = JSON.parse(fs.readFileSync(OBEDECE, 'utf8')).proponen; return Array.isArray(l) ? l.filter(x => typeof x === 'string') : null; } catch { return null; } };   // null: aquí nadie lo respeta solo; lo aplica Claude
const obedecen = () => { try { const l = JSON.parse(fs.readFileSync(OBEDECE, 'utf8')).rutinas; return Array.isArray(l) ? l.filter(x => typeof x === 'string') : []; } catch { return []; } };

// ---------- las acciones (las mismas para la web local y para las órdenes que llegan del puente web) ----------
function hacerSkill(nombre, activada) {
  const d = leerDatos(); const s = (d.skills || []).find(x => x.nombre === nombre);
  if (!s) { const e = new Error('no existe esa skill'); e.status = 404; throw e; }
  if (s.ruta) s.ruta = corta(moverSkill(s.ruta, !!activada));
  s.activada = !!activada;
  return { ruta: s.ruta || null, movida: !!s.ruta, version: escribirDatos(d) };
}
// Pausar o activar una rutina: `activa` en datos.js manda al momento (cada rutina «en tu ordenador» empieza con el PASO 0,
// que lo lee); además queda apuntado para que Claude pause o active también la tarea programada.
function hacerRutina(id, activa) {
  const d = leerDatos(); const r = (d.rutinas || []).find(x => x.id === id);
  if (!r) { const e = new Error('no existe esa rutina'); e.status = 404; throw e; }
  if (r.activa === !!activa) return { version: version() };
  const sola = obedecen().includes(r.id);
  r.activa = !!activa; if (sola) delete r.pendiente; else r.pendiente = r.pendiente || 'cambiar';
  const v = escribirDatos(d);
  if (!sola) apuntarCambio({ que: activa ? 'activar-tarea' : 'pausar-tarea', rutina: r.id, nombre: r.nombre, tarea_id: r.tarea_id || null });
  return { version: v };
}
function hacerQuitarApp(nombre, url) {
  const d = leerDatos(); d.apps = d.apps || []; d.quitadas = d.quitadas || [];
  const i = d.apps.findIndex(a => a.nombre === nombre && (!url || a.url === url));
  if (i < 0) return { version: version() };                       // ya no está
  const [a] = d.apps.splice(i, 1);
  d.quitadas.push({ nombre: a.nombre, url: a.url || null, tipo: a.tipo || null, fecha: new Date().toISOString().slice(0, 10), app: a });
  return { version: escribirDatos(d) };
}
function hacerRestaurarApp(nombre, url) {
  const d = leerDatos(); d.apps = d.apps || []; d.quitadas = d.quitadas || [];
  const k = d.quitadas.findIndex(q => q.nombre === nombre && (!url || q.url === url));
  if (k < 0) return { version: version() };
  const [q] = d.quitadas.splice(k, 1);
  if (!d.apps.some(a => a.nombre === q.nombre)) d.apps.push(q.app || { nombre: q.nombre, url: q.url || undefined, tipo: q.tipo || undefined });
  return { version: escribirDatos(d) };
}

// ---------- puente local (http://localhost:4700) ----------
function cuerpo(req) {
  return new Promise((ok, mal) => {
    let b = ''; req.on('data', c => { b += c; if (b.length > 5e6) req.destroy(); });
    req.on('end', () => { try { ok(b ? JSON.parse(b) : {}); } catch (e) { mal(e); } });
  });
}
function json(res, code, obj) { res.writeHead(code, { 'Content-Type': TIPOS['.json'], 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); }
function estadoRemoto() {
  const r = { emparejado: !!leerLlave(), conectado: remoto.ok && Date.now() - remoto.ok < 120000, error: remoto.error || null };
  try { r.web = (PUENTE_WEB_ACTIVO && leerDatos().web) || null; } catch {}   // sin `web`, la página no enseña «Abrir en el móvil»
  r.movil = ['movil.json', 'supabase.env'].every((f) => fs.existsSync(path.join(CONFIG, f)));   // tu web propia del móvil: botón con QR
  r.ayuda = ['ayuda.json', 'supabase.env'].every((f) => fs.existsSync(path.join(CONFIG, f)));   // «Quién puede entrar»
  return r;
}

// «Mis procesos» con su estado en Supabase: si están procesos/procesos.mjs y las claves (supabase.env), trae el estado de
// cada caso a datos.js al arrancar y cada minuto. La web ya se recarga sola cuando datos.js cambia.
function arrancarProcesos() {
  const guion = path.join(DIR, 'procesos', 'procesos.mjs');
  if (!fs.existsSync(guion) || !fs.existsSync(path.join(CONFIG, 'supabase.env'))) return;
  let enMarcha = false;
  const una = () => {
    if (enMarcha) return; enMarcha = true;
    const h = spawn(process.execPath, [guion, 'sincronizar', '--callado'], { cwd: DIR, env: { ...process.env, PLATAFORMA_CONFIG: CONFIG }, stdio: ['ignore', 'ignore', 'pipe'] });
    let err = ''; h.stderr.on('data', d => { err += d; });
    const t = setTimeout(() => h.kill(), 20000);
    h.on('close', c => { clearTimeout(t); enMarcha = false; if (c) console.log('  «Mis procesos»: no se pudo traer el estado de Supabase. ' + err.trim().slice(0, 200)); });
  };
  una(); setInterval(una, 60000);
  console.log('«Mis procesos»: el estado de cada caso se trae de tu Supabase cada minuto.');
}

// Encender o apagar el puente web solo se puede desde esta misma web: el navegador manda siempre `Origin` en un POST, y tiene
// que ser el de este servidor, con su puerto. Protege de otras webs abiertas en el navegador y de llamadas sueltas por descuido;
// no de un programa que ya corra aquí con tus permisos: ese puede poner la cabecera que quiera o lanzar `emparejar`.
function esEstaWeb(req) { return ['http://localhost:' + PUERTO, 'http://127.0.0.1:' + PUERTO].includes(req.headers.origin || ''); }
// La dirección de la plataforma publicada (`web` en datos.js), o null. Sin ella el puente web no sirve de nada y no se enciende.
function webPublicada() {
  const web = String(leerDatos().web || '').replace(/[#?].*$/, '').replace(/\/$/, '');
  return /^https:\/\/[^/]/.test(web) ? web : null;
}
const DESACTIVADO = 'El puente web está desactivado: la plataforma se usa en este ordenador.';
const FALTA_WEB = 'Falta la dirección de tu plataforma publicada (`web` en datos.js).';

// ---------- Decisiones ----------
async function decisionesApi(req, res, url) {
  const d = await lasDecisiones();
  if (!d) return json(res, 404, { error: 'la pestaña Decisiones está apagada' });
  if (req.method === 'GET' && url.pathname === '/api/decisiones') return json(res, 200, { lista: d.leer() });
  if (req.method === 'GET' && url.pathname.startsWith('/api/decisiones/img/')) {   // las imágenes del «Ver más»
    const r = d.rutaImagen(decodeURIComponent(url.pathname.slice('/api/decisiones/img/'.length)));
    if (!r) return json(res, 404, { error: 'no existe' });
    const tipo = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml' }[path.extname(r).toLowerCase()];
    res.writeHead(200, { 'Content-Type': tipo, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', ...(tipo === 'image/svg+xml' ? { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'" } : {}) });
    return fs.createReadStream(r).pipe(res);
  }
  const que = { '/api/decisiones/responder': 'responder', '/api/decisiones/descartar': 'descartar', '/api/decisiones/entregar': 'entregar' }[url.pathname];
  if (req.method !== 'POST' || !que) return json(res, 404, { error: 'no existe' });
  if (!esEstaWeb(req)) return json(res, 403, { error: 'origen' });
  try { return json(res, 200, { ok: true, lista: d[que](await cuerpo(req)) }); }
  catch (e) { return json(res, 400, { error: e.message }); }
}

// ¿Está Claude sin sesión en este ordenador? Lo dicen los registros de las rutinas de este ordenador:
// cuenta si el último «Claude sin sesión» es posterior al último bloque lanzado. Solo con el ajuste "dia".
let cacheSinClaude = { en: 0, v: null };
function claudeSinSesion() {
  if (Date.now() - cacheSinClaude.en < 30000) return cacheSinClaude.v;
  let v = null;
  try {
    const r = JSON.parse(fs.readFileSync(AJUSTES, 'utf8')).dia;
    if (r) {
      const t = fs.readFileSync(String(r.pasada_log || '~/Library/Logs/pasada.log').replace(/^~(?=\/)/, os.homedir()), 'utf8');
      let ult = '';
      for (const x of t.matchAll(/^\[(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}):\d{2}\]\s+(✗ Claude sin sesión|✓ bloque \S+ lanzado)/gm)) { v = x[3][0] === '✗' ? { dia: x[1], hora: x[2] } : null; ult = x[1] + 'T' + x[2]; }
      // La sesión también puede caducar con el bloque ya lanzado: lo dice el fallo de la rutina.
      const f = rutinasFallos(leerDatos()).lista.find(y => y.clave === 'sin-sesion' && y.hora);
      if (f && String(f.hora).slice(0, 16) >= ult) v = { dia: String(f.hora).slice(0, 10), hora: String(f.hora).slice(11, 16) };
    }
  } catch {}
  cacheSinClaude = { en: Date.now(), v };
  return v;
}

let ultimoCambio = 0;   // para no reiniciar mientras la estás usando (actualizar.mjs)
const servidor = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'POST') ultimoCambio = Date.now();
  if (url.pathname === '/mcp') return mcp.manejar(req, res).catch(e => { console.error('mcp:', e.message); if (!res.headersSent) res.writeHead(500); res.end(); });
  // Solo esta misma web: el Host tiene que ser localhost (frena el «DNS rebinding») y, si no es GET, el origen también.
  if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '')) return json(res, 403, { error: 'host' });
  if (req.method !== 'GET') {
    const origen = req.headers.origin || '';
    if (origen && !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origen)) return json(res, 403, { error: 'origen' });
  }
  try {
    if (url.pathname === '/api/estado') {
      const lista = leerCambios().filter(c => !c.hecho);
      let cp = null; try { const c = await lasCapturas(); cp = c ? c.estado() : null; } catch {}
      let bz = null; try { const b = await elBuzon(); bz = b ? b.resumen() : null; } catch {}
      return json(res, 200, { puente: true, obedecen: obedecen(), proponen: proponen(), cambios: lista.length, lista, carpeta: corta(DIR), version: version(), remoto: estadoRemoto(), pantallas: pantallas(), buzon: bz, captura: cp, rayo: estadoRayo(), sin_claude: claudeSinSesion(), programa: PROGRAMA, pid: process.pid, inactiva: Math.round((Date.now() - ultimoCambio) / 1000), actualizacion: estadoActualizacion() });
    }
    if (url.pathname === '/api/buzon' || url.pathname === '/api/buzon/foto' || url.pathname === '/api/buzon/audio' || url.pathname === '/api/buzon/adjunto' || url.pathname === '/api/buzon/enviar' || url.pathname === '/api/buzon/refrescar' || url.pathname === '/api/buzon/actualizar' || url.pathname === '/api/buzon/contactos' || url.pathname === '/api/buzon/nuevo' || url.pathname === '/api/buzon/llamar') {
      const b = await elBuzon();
      if (!b) return json(res, 404, { error: 'la pestaña Buzón está apagada en este ordenador' });
      if (req.method === 'GET' && url.pathname === '/api/buzon') return json(res, 200, b.leer());
      if (req.method === 'POST' && url.pathname === '/api/buzon') return json(res, 200, b.cambiar(await cuerpo(req)));
      // Enviar un WhatsApp de la bandeja: solo con el clic de esta web (mismo origen), solo a esa conversación y solo por Zernio.
      if (req.method === 'POST' && url.pathname === '/api/buzon/enviar') {
        if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(req.headers.origin || '')) return json(res, 403, { error: 'origen' });
        return json(res, 200, b.enviar(await cuerpo(req)));
      }
      if (url.pathname === '/api/buzon/llamar') {
        if (req.method !== 'POST') return json(res, 405, { error: 'método' });
        if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(req.headers.origin || '')) return json(res, 403, { error: 'origen' });
        return json(res, 200, await b.llamar(await cuerpo(req)));
      }
      // «Nuevo mensaje»: buscar contactos (solo esta web) y mandar un WhatsApp nuevo (solo con el clic de esta web).
      if (url.pathname === '/api/buzon/contactos' || url.pathname === '/api/buzon/nuevo') {
        if (req.method === 'GET' && url.pathname === '/api/buzon/contactos') {
          const sec = req.headers['sec-fetch-site'];
          if (sec && sec !== 'same-origin' && sec !== 'none') return json(res, 403, { error: 'origen' });
          return json(res, 200, await b.contactos(url.searchParams.get('q') || ''));
        }
        if (req.method === 'POST' && url.pathname === '/api/buzon/nuevo') {
          if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(req.headers.origin || '')) return json(res, 403, { error: 'origen' });
          return json(res, 200, b.nuevo(await cuerpo(req)));
        }
        return json(res, 405, { error: 'método' });
      }
      // «Actualizar este chat»: mira solo esa conversación; solo con el clic de esta web.
      if (req.method === 'POST' && url.pathname === '/api/buzon/refrescar') {
        if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(req.headers.origin || '')) return json(res, 403, { error: 'origen' });
        return json(res, 200, await b.refrescar(await cuerpo(req)));
      }
      // «Actualizar ahora»: igual que enviar, solo con el clic de esta web.
      if (req.method === 'POST' && url.pathname === '/api/buzon/actualizar') {
        if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(req.headers.origin || '')) return json(res, 403, { error: 'origen' });
        return json(res, 200, await b.actualizar());
      }
      if (req.method === 'GET' && url.pathname !== '/api/buzon/enviar' && url.pathname !== '/api/buzon/refrescar' && url.pathname !== '/api/buzon/actualizar' && url.pathname !== '/api/buzon/llamar') {
        const clase = url.pathname === '/api/buzon/audio' ? 'audios' : url.pathname === '/api/buzon/adjunto' ? 'adjuntos' : 'fotos';
        const f = b.archivo(clase, url.searchParams.get('f') || '');
        const cab = { 'Content-Type': f.tipo, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=3600', 'Accept-Ranges': 'bytes' };
        // Los vídeos y audios piden trozos (Range) para poder saltar a un punto; el resto va entero.
        const rango = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
        if (rango && (rango[1] || rango[2])) {
          let ini = rango[1] ? +rango[1] : Math.max(0, f.peso - +rango[2]), fin = rango[1] && rango[2] ? Math.min(+rango[2], f.peso - 1) : f.peso - 1;
          if (ini > fin || ini >= f.peso) { res.writeHead(416, { 'Content-Range': 'bytes */' + f.peso }); return res.end(); }
          res.writeHead(206, Object.assign(cab, { 'Content-Range': `bytes ${ini}-${fin}/${f.peso}`, 'Content-Length': fin - ini + 1 }));
          return fs.createReadStream(f.real, { start: ini, end: fin }).pipe(res);
        }
        if (clase === 'adjuntos' && url.searchParams.get('bajar') === '1') cab['Content-Disposition'] = 'attachment';
        res.writeHead(200, Object.assign(cab, { 'Content-Length': f.peso }));
        return fs.createReadStream(f.real).pipe(res);
      }
      return json(res, 404, { error: 'no existe' });
    }
    // «Calendario»: conectar tu cuenta, leer los calendarios y los eventos de un día o semana; crear, mover, estirar, renombrar y borrar (sin avisos).
    if (url.pathname.startsWith('/api/calendario')) {
      const c = await elCalendario();
      if (!c) return json(res, 404, { error: 'la pestaña Calendario está apagada en este ordenador' });
      if (await c.manejar(req, res)) return;
      return json(res, 404, { error: 'no existe' });
    }
    if (url.pathname.startsWith('/api/decisiones')) return await decisionesApi(req, res, url);
    if (url.pathname === '/api/capturas' || url.pathname.startsWith('/api/capturas/')) {
      const c = await lasCapturas();
      if (!c) return json(res, 404, { error: 'la pestaña Tareas está apagada en este ordenador' });
      if (req.method === 'GET' && url.pathname === '/api/capturas') return json(res, 200, { ...c.estado(), lista: c.lista() });
      if (req.method !== 'POST') return json(res, 404, { error: 'no existe' });
      if (!esEstaWeb(req)) return json(res, 403, { error: 'origen' });   // lo que se escribe aquí le llega a Claude: solo desde esta web
      const b = await cuerpo(req);
      if (url.pathname === '/api/capturas') return json(res, 200, { captura: c.guardar(b) });
      if (url.pathname === '/api/capturas/quitar') return json(res, 200, { captura: c.quitar(b.id) });
      if (url.pathname === '/api/capturas/reintentar') return json(res, 200, { captura: c.reintentar(b.id) });
      if (url.pathname === '/api/capturas/clave') return json(res, 200, b.quitar ? await c.quitarClave() : await c.ponerClave(b.clave));
      return json(res, 404, { error: 'no existe' });
    }
    if (url.pathname === '/api/tareas' || url.pathname.startsWith('/api/tareas/')) {
      const t = await lasTareas();
      if (!t) return json(res, 404, { error: 'la pestaña Tareas está apagada en este ordenador' });
      if (req.method === 'GET' && url.pathname === '/api/tareas') return json(res, 200, await t.leer(url.searchParams.get('fecha') || ''));
      if (req.method === 'GET' && url.pathname === '/api/tareas/proximos') return json(res, 200, await t.proximos());
      if (req.method === 'POST' && url.pathname === '/api/tareas/nueva') return json(res, 200, await t.nueva(await cuerpo(req)));
      if (req.method === 'POST' && url.pathname === '/api/tareas/cambiar') return json(res, 200, await t.cambiar(await cuerpo(req)));
      return json(res, 404, { error: 'no existe' });
    }
    // Lo que se ejecuta solo de verdad frente a la pestaña Rutinas (rutinas-reales.mjs). La web avisa si no cuadra.
    if (url.pathname === '/api/rutinas-reales') {
      if (!cacheReales || Date.now() - cacheReales.en > 60000) { await mirarWindows(); cacheReales = { en: Date.now(), r: rutinasReales(leerDatos()) }; }
      return json(res, 200, cacheReales.r);
    }
    // Rutinas que han fallado, con su causa: la web las pinta en rojo en la propia rutina, no como tarea.
    if (req.method === 'GET' && url.pathname === '/api/rutinas-fallos') return json(res, 200, rutinasFallos(leerDatos()));
    if (req.method === 'GET' && url.pathname === '/api/mcp') return json(res, 200, mcp.estado());
    if (req.method === 'POST' && (url.pathname === '/api/mcp/conectar' || url.pathname === '/api/mcp/desconectar')) {
      if (!esEstaWeb(req)) return json(res, 403, { error: 'origen' });
      const { con } = await cuerpo(req);
      return json(res, 200, url.pathname.endsWith('/desconectar') ? await mcp.desconectar() : await mcp.conectar(con));
    }
    if (url.pathname === '/api/datos') return json(res, 200, { datos: leerDatos(), version: version() });
    if (req.method === 'POST' && url.pathname === '/api/guardar') {
      const { datos, version: suya } = await cuerpo(req);
      if (!datos || typeof datos !== 'object') return json(res, 400, { error: 'faltan datos' });
      if (suya && suya !== version()) return json(res, 409, { error: 'datos.js ha cambiado: recarga', version: version() });
      return json(res, 200, { ok: true, version: escribirDatos(datos) });
    }
    if (req.method === 'POST' && url.pathname === '/api/skill') {
      const { nombre, activada } = await cuerpo(req);
      return json(res, 200, { ok: true, ...hacerSkill(nombre, activada) });
    }
    if (req.method === 'POST' && url.pathname === '/api/cambio') {
      const { cambio } = await cuerpo(req);
      if (!cambio || !cambio.que) return json(res, 400, { error: 'falta el cambio' });
      const pend = apuntarCambio(cambio);
      return json(res, 200, { ok: true, pendientes: pend.length, lista: pend });
    }
    // El enlace para abrir la plataforma publicada en el móvil, ya emparejada (la llave va en el «#», que no sale del navegador).
    // Nada se crea ni se enciende hasta comprobar, por este orden: que lo pide esta web, que hay `web` y, si el puente está
    // apagado, que la persona ha dicho que sí a encenderlo (`encender: true`, el botón del aviso).
    // «Quién puede entrar»: dar y quitar el acceso, solo desde esta misma página (ni el MCP ni otra web).
    if (url.pathname.startsWith('/api/ayuda')) {
      if (req.method === 'POST' && !esEstaWeb(req)) return json(res, 403, { error: 'origen' });
      try {
        const A = await import('./ayuda.mjs');
        if (req.method === 'GET' && url.pathname === '/api/ayuda') return json(res, 200, await A.estado(CONFIG));
        if (req.method === 'POST' && url.pathname === '/api/ayuda/quitar') return json(res, 200, await A.quitar(CONFIG));
        if (req.method === 'POST' && url.pathname === '/api/ayuda/dar') {
          const t = await lasTareas();
          return json(res, 200, await A.dar(CONFIG, { entendido: (await cuerpo(req)).entendido, tareasEn: t ? (await t.leer()).en : '' }));
        }
        return json(res, 404, { error: 'no existe' });
      } catch (e) { return json(res, e.code >= 400 && e.code < 600 ? e.code : 500, { error: e.message }); }
    }
    // El pase para entrar en tu web desde el móvil: solo lo pide esta misma página, con un POST, y no se apunta en ningún sitio.
    if (req.method === 'POST' && url.pathname === '/api/movil/entrar') {
      if (!esEstaWeb(req)) return json(res, 403, { error: 'origen' });
      try { return json(res, 200, await (await import('./movil.mjs')).entrar(CONFIG)); }
      catch (e) { return json(res, e.code >= 400 && e.code < 600 ? e.code : 500, { error: e.message }); }
    }
    if (req.method === 'POST' && url.pathname === '/api/emparejar') {
      if (!esEstaWeb(req)) return json(res, 403, { error: 'origen' });
      if (!PUENTE_WEB_ACTIVO) return json(res, 410, { error: DESACTIVADO });
      const { encender } = await cuerpo(req);
      const web = webPublicada();
      if (!web) return json(res, 400, { error: FALTA_WEB });
      if (!leerLlave() && encender !== true) return json(res, 409, { error: 'El puente web está apagado: recarga la página y enciéndelo desde «Abrir en el móvil».' });
      const llave = await asegurarLlave();
      arrancarRemoto();
      return json(res, 200, { enlace: web + '/#llave=' + llave, remoto: estadoRemoto() });
    }
    if (req.method === 'POST' && url.pathname === '/api/desemparejar') {
      if (!esEstaWeb(req)) return json(res, 403, { error: 'origen' });
      const vaciado = await apagarRemoto();
      return json(res, 200, { ok: true, vaciado, remoto: estadoRemoto() });
    }
    // Abrir una app de escritorio o una carpeta de la lista (solo las que están en datos.js, solo carpetas o apps, solo en tu ordenador).
    if (req.method === 'POST' && url.pathname === '/api/abrir') {
      const { nombre } = await cuerpo(req);
      const a = (leerDatos().apps || []).find(x => x.nombre === nombre);
      if (!a || !a.abrir) return json(res, 404, { error: 'esa app no tiene dónde abrirse' });
      const r = path.resolve(String(a.abrir).replace(/^~(?=\/|$)/, os.homedir()));
      const permitida = r.startsWith(os.homedir() + path.sep) || r.startsWith('/Applications/') || /^[A-Z]:\\Program Files/i.test(r);
      if (!permitida || !fs.existsSync(r)) return json(res, 404, { error: 'No encuentro ' + a.abrir });
      const esCarpeta = fs.statSync(r).isDirectory();                      // en Mac, una .app también es carpeta
      if (!esCarpeta && !(process.platform === 'win32' && /\.(exe|lnk)$/i.test(r))) return json(res, 403, { error: 'solo se abren apps y carpetas' });
      const [cmd, args] = process.platform === 'darwin' ? ['open', [r]] : process.platform === 'win32' ? ['explorer', [r]] : ['xdg-open', [r]];
      spawn(cmd, args, { detached: true, stdio: 'ignore' }).unref();
      return json(res, 200, { ok: true });
    }
    if (req.method === 'GET' && url.pathname === '/api/rayo') return json(res, 200, estadoRayo());   // la fila lo mira cada 3 s mientras hay uno vivo
    if (req.method === 'POST' && url.pathname === '/api/rayo') {
      const pedido = await cuerpo(req);
      // Lo que se escribe en «¿Qué necesitas?» le llega a Claude: solo desde esta misma web.
      if (pedido.pide !== undefined && !esEstaWeb(req)) return json(res, 403, { error: 'origen' });
      const r = await lanzarRayo(pedido);
      return json(res, 200, { ok: true, rayo: r, ...estadoRayo() });
    }
    if (req.method !== 'GET') return json(res, 404, { error: 'no existe' });
    // Ficheros de la carpeta
    let f = path.normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
    if (f === '/' || f === path.sep) f = '/index.html';
    const ruta = path.join(DIR, f);
    if (!ruta.startsWith(DIR) || !fs.existsSync(ruta) || fs.statSync(ruta).isDirectory()) { res.writeHead(404); return res.end('No existe'); }
    res.writeHead(200, { 'Content-Type': TIPOS[path.extname(ruta)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(fs.readFileSync(ruta));   // de golpe: con un flujo, quien pide y no lee deja el archivo abierto y en Windows no se puede actualizar
  } catch (e) { json(res, e.status || 500, { error: e.message, ...(e.no_vale ? { no_vale: true } : {}) }); }
});

// ---------- puente web: este ordenador pregunta al puente de 6 Grados ----------
function leerLlave() { return PUENTE_WEB_ACTIVO ? llaveGuardada() : null; }
function llaveGuardada() { try { const l = fs.readFileSync(LLAVE, 'utf8').trim(); return /^plat\.[a-z0-9]{12}\.[A-Za-z0-9_-]{32}$/.test(l) ? l : null; } catch { return null; } }
async function asegurarLlave() {
  if (!PUENTE_WEB_ACTIVO) throw new Error(DESACTIVADO);
  const ya = leerLlave(); if (ya) return ya;
  const r = await fetch(PUENTE_WEB + '/api/alta', { method: 'POST' });
  const j = await r.json();
  if (!r.ok || !j.llave) throw new Error('El puente de 6 Grados no da la llave: ' + (j.error || r.status));
  fs.mkdirSync(CONFIG, { recursive: true, mode: 0o700 });
  fs.writeFileSync(LLAVE, j.llave + '\n', { mode: 0o600 });
  return j.llave;
}
// Apagar: sin llave no hay puente. Primero se borra la llave (apaga aunque no haya internet) y después se vacía en el puente
// lo último que se envió. Devuelve false si no se ha podido vaciar (sin internet).
async function apagarRemoto() {
  const llave = llaveGuardada();
  fs.rmSync(LLAVE, { force: true });
  clearTimeout(remoto.temporizador);
  const enCurso = remoto.curso; remoto.enMarcha = false;
  if (enCurso) await enCurso;                                  // que una vuelta a medias no vuelva a enviar nada después
  Object.assign(remoto, { ok: 0, error: null });
  return llave && PUENTE_WEB_ACTIVO ? vaciarPuente(llave) : true;
}
async function vaciarPuente(llave) {
  try {
    const r = await fetch(PUENTE_WEB + '/api/agente', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Plataforma-Llave': llave },
      body: JSON.stringify({ estado: {}, resultados: [] }), signal: AbortSignal.timeout(10000)
    });
    return r.ok;
  } catch { return false; }
}
// Todo lo que sale de este ordenador por el puente web está aquí (y el resultado de cada orden, en `vuelta`). Si añades algo,
// dilo también en README.md («Puente web») y en el aviso de encender de index.html.
function estadoVivo() {
  const d = leerDatos();
  const cambios = leerCambios().filter(c => !c.hecho).slice(-30);
  return {
    skills: Object.fromEntries((d.skills || []).map(s => [s.nombre, !!s.activada])),
    rutinas: Object.fromEntries((d.rutinas || []).filter(r => r.id).map(r => [r.id, { activa: r.activa !== false, pendiente: r.pendiente || null }])),
    quitadas: (d.quitadas || []).map(q => ({ nombre: q.nombre, url: q.url || null })),
    cambios, carpeta: corta(DIR), version: version()
  };
}
const remoto = { ok: 0, error: null, enMarcha: false, resultados: [], hash: '', enviadoEn: 0, temporizador: null, curso: null, llave: null };
function ejecutarOrden(o) {
  const d = o.datos || {};
  if (o.tipo === 'skill') return hacerSkill(String(d.nombre), d.activada === true);
  if (o.tipo === 'rutina') return hacerRutina(String(d.id), d.activa === true);
  if (o.tipo === 'quitar-app') return hacerQuitarApp(String(d.nombre), d.url ? String(d.url) : null);
  if (o.tipo === 'restaurar-app') return hacerRestaurarApp(String(d.nombre), d.url ? String(d.url) : null);
  throw new Error('orden desconocida');
}
async function vuelta() {
  const llave = leerLlave();
  if (!llave) return 0;
  if (llave !== remoto.llave) Object.assign(remoto, { llave, hash: '', enviadoEn: 0, resultados: [] });   // llave nueva: se empieza de cero
  let espera = 30000, enviado = false;
  try {
    let estado = null;
    try {
      const e = estadoVivo(), h = crypto.createHash('sha1').update(JSON.stringify(e)).digest('hex');
      if (h !== remoto.hash || Date.now() - remoto.enviadoEn > 600000) { estado = e; remoto.hashNuevo = h; }
    } catch (e) { remoto.error = 'datos.js: ' + e.message; }
    const resultados = remoto.resultados; remoto.resultados = [];
    enviado = !!estado;
    const r = await fetch(PUENTE_WEB + '/api/agente', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Plataforma-Llave': llave },
      body: JSON.stringify({ estado, resultados, version: 'plataforma-1' }), signal: AbortSignal.timeout(15000)
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { remoto.resultados = resultados.concat(remoto.resultados); throw new Error(j.error || 'puente ' + r.status); }
    if (estado) { remoto.hash = remoto.hashNuevo; remoto.enviadoEn = Date.now(); }
    remoto.ok = Date.now(); remoto.error = null;
    for (const o of j.ordenes || []) {
      if (leerLlave() !== llave) break;                        // lo han apagado mientras tanto: no se hace nada más
      try { ejecutarOrden(o); remoto.resultados.push({ id: o.id, ok: true }); log('hecho: ' + o.tipo + ' ' + JSON.stringify(o.datos)); }
      catch (e) { remoto.resultados.push({ id: o.id, ok: false, nota: corta(e.message) }); log('falló: ' + o.tipo + ' · ' + e.message); }
    }
    espera = (j.ordenes || []).length ? 300 : j.rapido ? 3000 : 30000;   // tras una orden, contesta enseguida
  } catch (e) {
    remoto.error = e.message; espera = 30000;
  }
  if (leerLlave() !== llave) {                                 // apagado (o con otra llave) a mitad de esta vuelta
    if (enviado) await vaciarPuente(llave);
    return 0;
  }
  return espera;
}
// Una vuelta detrás de otra, nunca dos a la vez. `vuelta` devuelve cuánto esperar hasta la siguiente, o 0 si se ha apagado.
function darVuelta() {
  remoto.curso = vuelta().then(espera => {
    remoto.curso = null;
    if (espera && remoto.enMarcha) { remoto.temporizador = setTimeout(darVuelta, espera); return; }
    remoto.enMarcha = false; arrancarRemoto();                 // solo sigue si entretanto se ha vuelto a encender
  });
}
function arrancarRemoto() {
  if (remoto.enMarcha || remoto.curso || !leerLlave()) return;
  remoto.enMarcha = true; darVuelta();
}
function log(t) { console.log(new Date().toISOString().slice(0, 19).replace('T', ' ') + ' · ' + t); }

// ---------- arrancar solo al encender (Mac: LaunchAgent; Windows: tarea programada al iniciar sesión) ----------
const ETIQUETA = 'es.6grados.plataforma';
const PLIST = path.join(os.homedir(), 'Library', 'LaunchAgents', ETIQUETA + '.plist');
// El nombre del servicio es uno por usuario del Mac: una copia de prueba (otro HOME) no puede apagar la de verdad.
function deOtraCarpeta() {
  let t = ''; try { t = execFileSync('launchctl', ['print', `gui/${process.getuid()}/${ETIQUETA}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return false; }
  const p = (/^\s*path = (.+)$/m.exec(t) || [])[1];
  if (!p || p.trim() === PLIST) return false;
  console.error('  ✘ Ya hay una plataforma que arranca sola desde otra carpeta de usuario. No la toco.'); process.exitCode = 1; return true;
}
// ¿Contesta la web de esta carpeta?
async function contesta(ms = 0) {
  for (const fin = Date.now() + ms; ;) {
    try { const j = await (await fetch(`http://127.0.0.1:${PUERTO}/api/estado`, { signal: AbortSignal.timeout(5000) })).json(); if (j.puente && j.carpeta === corta(DIR)) return true; } catch {}
    if (Date.now() >= fin) return false;
    await new Promise(s => setTimeout(s, 500));
  }
}
// Windows: tarea al iniciar sesión, sin ventana. Con Register-ScheduledTask y no con schtasks /TR, que cambia las comillas (con Node en
// «C:\Program Files» la tarea quedaba puesta y no lanzaba nada) y no admite más de 261 letras. Las rutas viajan en una variable: así valen tildes y comillas.
async function arranqueWindows(node, script) {
  const q = s => "'" + String(s).replace(/['‘’]/g, '$&$&') + "'", ps = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const env = ['PLATAFORMA_PUERTO', 'PLATAFORMA_CONFIG', 'PLATAFORMA_PUENTE'].filter(k => process.env[k]).map(k => `$env:${k}=${q(process.env[k])}; `).join('');
  const accion = `-NoProfile -WindowStyle Hidden -Command "${env}Start-Process -WindowStyle Hidden -FilePath ${q(node)} -ArgumentList '\\"${q(script).slice(1, -1)}\\"' -WorkingDirectory ${q(DIR)}"`;
  const crear = "$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; $u=$env:USERDOMAIN+'\\'+$env:USERNAME; " +
    "try { Register-ScheduledTask -Force -TaskName 'Plataforma 6 Grados' -Action (New-ScheduledTaskAction -Execute $env:PF_PS -Argument $env:PF_ACCION) -Trigger (New-ScheduledTaskTrigger -AtLogOn -User $u) " +
    "-Principal (New-ScheduledTaskPrincipal -UserId $u -LogonType Interactive -RunLevel Limited) " +
    "-Settings (New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Seconds 0)) | Out-Null } catch { [Console]::Error.WriteLine($_.Exception.Message); exit 1 }";
  try { execFileSync(ps, ['-NoProfile', '-NonInteractive', '-Command', crear], { env: { ...process.env, PF_PS: ps, PF_ACCION: accion }, encoding: 'utf8', timeout: 60000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); }
  catch (e) { console.error('  ✘ Windows no me ha dejado poner la tarea de arranque: ' + (String(e.stderr || '').trim().split('\n')[0] || e.message.split('\n')[0]).slice(0, 300)); process.exitCode = 1; return; }
  // Se lanza la misma orden que ha quedado en la tarea: el «✔» es de haberla visto funcionar.
  if (!await contesta()) { try { execFileSync(ps, [accion], { windowsVerbatimArguments: true, windowsHide: true, stdio: 'ignore', timeout: 60000 }); } catch {} }
  if (await contesta(30000)) return console.log('  ✔ En marcha, y arranca sola al entrar en Windows (tarea «Plataforma 6 Grados»).');
  console.error(`  ✘ La tarea está puesta, pero la plataforma no contesta en http://localhost:${PUERTO}. Mira si otro programa usa ese puerto y arráncala con: node servidor.mjs`); process.exitCode = 1;
}
function arranque() {
  const node = process.execPath, script = fileURLToPath(import.meta.url);
  if (process.platform === 'darwin') {
    if (deOtraCarpeta()) return;
    fs.mkdirSync(path.dirname(PLIST), { recursive: true });
    fs.mkdirSync(CONFIG, { recursive: true, mode: 0o700 });
    const x = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const env = Object.entries({ PLATAFORMA_PUERTO: String(PUERTO), ...(process.env.PLATAFORMA_CONFIG ? { PLATAFORMA_CONFIG: CONFIG } : {}), ...(process.env.PLATAFORMA_PUENTE ? { PLATAFORMA_PUENTE: PUENTE_WEB } : {}) })
      .map(([k, v]) => `<key>${k}</key><string>${x(v)}</string>`).join('');
    fs.writeFileSync(PLIST, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${ETIQUETA}</string>
<key>ProgramArguments</key><array><string>${x(node)}</string><string>${x(script)}</string></array>
<key>WorkingDirectory</key><string>${x(DIR)}</string>
<key>EnvironmentVariables</key><dict>${env}</dict>
<key>RunAtLoad</key><true/>
<key>KeepAlive</key><true/>
<key>ThrottleInterval</key><integer>20</integer>
<key>StandardOutPath</key><string>${x(path.join(CONFIG, 'registro.log'))}</string>
<key>StandardErrorPath</key><string>${x(path.join(CONFIG, 'registro.log'))}</string>
</dict></plist>
`);
    const uid = process.getuid();
    try { execFileSync('launchctl', ['bootout', `gui/${uid}/${ETIQUETA}`], { stdio: 'ignore' }); } catch {}
    execFileSync('launchctl', ['bootstrap', `gui/${uid}`, PLIST]);
    console.log('  ✔ Arranca sola al encender el Mac y sigue siempre en marcha (' + ETIQUETA + '). Registro: ' + corta(path.join(CONFIG, 'registro.log')));
  } else if (process.platform === 'win32') {
    return arranqueWindows(node, script);
  } else console.log('  En Linux, añade «node ' + script + '» a tu inicio de sesión.');
}
function quitarArranque() {
  if (process.platform === 'darwin') {
    if (deOtraCarpeta()) return;
    try { execFileSync('launchctl', ['bootout', `gui/${process.getuid()}/${ETIQUETA}`], { stdio: 'ignore' }); } catch {}
    try { fs.unlinkSync(PLIST); } catch {}
  } else if (process.platform === 'win32') { try { execFileSync('schtasks', ['/Delete', '/F', '/TN', 'Plataforma 6 Grados']); } catch {} }
  console.log('  ✔ Ya no arranca sola.');
}

// ---------- arranque ----------
const orden = process.argv[2];
if (orden === 'emparejar') {
  if (!PUENTE_WEB_ACTIVO) { console.error('  ✘ ' + DESACTIVADO); process.exit(1); }
  if (!leerLlave() && !webPublicada()) { console.error('  ✘ ' + FALTA_WEB + ' No he encendido nada.'); process.exit(1); }
  asegurarLlave().then(() => { console.log('  ✔ Este ordenador ya tiene su llave (' + corta(LLAVE) + '). Abre http://localhost:' + PUERTO + ' y pulsa «Abrir en el móvil».');
    console.log('    Puente web encendido: qué envía y qué acepta, en README.md. Para apagarlo: node servidor.mjs desemparejar'); })
    .catch(e => { console.error('  ✘ ' + e.message); process.exit(1); });
} else if (orden === 'desemparejar') {
  apagarRemoto().then(v => { console.log('  ✔ Puente web apagado y llave borrada: este ordenador ya no envía ni recibe nada por él.' + (v ? '' : '\n    Sin conexión no he podido vaciar lo último que se envió al puente.')); });
} else if (orden === 'pantallas') {
  try { console.log(ordenPantallas({ leer: leerDatos, escribir: escribirDatos, ajustes: ajustes(), args: process.argv.slice(3) })); }
  catch (e) { console.error('  ✘ ' + e.message); process.exit(1); }
} else if (orden === 'conectar-ia' || orden === 'desconectar-ia') {
  (orden === 'conectar-ia' ? mcp.conectar(process.argv[3] || 'claude') : mcp.desconectar())
    .then(e => console.log(e.encendido ? '  ✔ Conectada a ' + e.con.join(' y ') + '. Abre un chat nuevo y pregunta: «¿Qué tengo hoy?»' : '  ✔ Desconectada: tu IA ya no entra en la plataforma.'))
    .catch(e => { console.error('  ✘ ' + e.message); process.exit(1); });
} else if (orden === 'actualizaciones') {
  const que = process.argv[3];
  if (que === 'ahora') spawn(process.execPath, [path.join(DIR, 'actualizar.mjs')], { cwd: DIR, stdio: 'inherit' }).on('close', c => process.exit(c));
  else {
    const web = que === 'web' ? process.argv[4] : null;
    if (que === 'on' || que === 'off' || web === 'on' || web === 'off') {
      if (web === 'on' && !fs.existsSync(path.join(DIR, '.vercel', 'project.json'))) { console.error('  ✘ Esta carpeta no está publicada en Vercel (no tiene .vercel/project.json): no lo enciendo.'); process.exit(1); }
      let a = {}; try { a = JSON.parse(fs.readFileSync(AJUSTES, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') { console.error('  ✘ No entiendo ' + corta(AJUSTES) + ': no lo toco.'); process.exit(1); } }
      if (web) { if (web === 'on') a.actualizar_web = true; else delete a.actualizar_web; }
      else if (que === 'off') a.actualizaciones = false; else delete a.actualizaciones;
      fs.mkdirSync(CONFIG, { recursive: true }); fs.writeFileSync(AJUSTES, JSON.stringify(a, null, 1));
    }
    const e = estadoActualizacion();
    console.log((e.encendida ? '  ✔ Se pone al día sola (a los 2 minutos de arrancar y cada 6 horas).' : '  ○ No se pone al día sola: ' + e.motivo + '.') + (e.web_tambien ? '\n    Y vuelve a publicar tu web de Vercel.' : '') + (e.mirado ? '\n    Última mirada: ' + e.mirado.slice(0, 16).replace('T', ' ') + (e.texto ? ' · ' + e.texto : '') : ''));
  }
} else if (orden === 'arranque') { arranque(); }
else if (orden === 'relevar-rayo') { relevarRayo(); }   // lo llaman instalar.sh y actualizar.mjs, esté o no en marcha
else if (orden === 'quitar-arranque') { quitarArranque(); }
else {
  servidor.listen(PUERTO, '127.0.0.1', () => {
    console.log(`Tu plataforma: http://localhost:${PUERTO}  (cierra esta ventana para apagarla)`);
    try { relevarRayo(); } catch (e) { console.log('No he podido poner al día la copia del rayo: ' + e.message); }
    if (PUENTE_WEB_ACTIVO) console.log(leerLlave() ? 'Puente web encendido: lo que pidas desde la web publicada (o el móvil) se hace en este ordenador.'
      : 'Puente web apagado: no se conecta con el móvil ni con la web publicada.');
    arrancarRemoto();
    arrancarProcesos();
    armarActualizador(PUERTO);
    lasCapturas().catch(e => console.log('No he podido abrir la caja de Inicio: ' + e.message));   // lo que quedó a medias, sigue
    elBuzon().catch(() => {});   // los mensajes entran solos aunque no tengas la web abierta
  });
  servidor.on('error', e => {
    if (e.code === 'EADDRINUSE') { console.log(`Ya estaba abierta en http://localhost:${PUERTO}`); process.exit(0); }
    throw e;
  });
}
