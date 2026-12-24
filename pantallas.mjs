// pantallas.mjs — qué pestañas tiene esta plataforma. Se decide en un solo sitio: `pantallas`, en datos.js.
//
//   pantallas: { tareas: true, calendario: true, buzon: false, conectores: "bloqueada", … }
//     true         sale en el menú y se usa
//     "bloqueada"  sale en el menú con un candado
//     false        no existe: ni sale en el menú ni arranca nada por detrás
//
// En la terminal:
//   node servidor.mjs pantallas                      cómo está cada una
//   node servidor.mjs pantallas tareas on            la enciende     (también varias: tareas calendario on)
//   node servidor.mjs pantallas buzon off            la apaga
//   node servidor.mjs pantallas skills bloqueada     la deja con candado
//
// Una pestaña que no esté en `pantallas` se comporta como en las versiones de antes: Conectores, Skills, Rutinas y Apps salen
// con candado hasta que `desbloqueado` las abre; Mis procesos sale si hay `procesos`; las demás, apagadas.
export const PANTALLAS = [
  { id: 'hoy', nombre: 'Inicio', que: 'el día en una pantalla; sale sola con Tareas o Calendario' },
  { id: 'tareas', nombre: 'Tareas', que: 'hoy y los próximos 7 días' },
  { id: 'calendario', nombre: 'Calendario', que: 'tu Google Calendar' },
  { id: 'procesos', nombre: 'Mis procesos', que: 'qué toca ahora en cada caso' },
  { id: 'buzon', nombre: 'Buzón', que: 'los WhatsApp y correos que esperan respuesta' },
  { id: 'decisiones', nombre: 'Decisiones', que: 'lo que tus rutinas dejan para que decidas' },
  { id: 'conectores', nombre: 'Conectores', que: 'lo que tu IA puede usar por ti' },
  { id: 'skills', nombre: 'Skills', que: 'lo que tu IA sabe hacer' },
  { id: 'rutinas', nombre: 'Rutinas', que: 'lo que se lanza solo' },
  { id: 'apps', nombre: 'Apps', que: 'tus herramientas con pantalla' }
];
const IDS = PANTALLAS.map(p => p.id);
const VALE = v => v === true || v === false || v === 'bloqueada';

// Cómo está cada pestaña: { tareas: true, buzon: false, skills: 'bloqueada', … }
export function estadoPantallas(datos = {}, ajustes = {}) {
  const P = datos.pantallas && typeof datos.pantallas === 'object' ? datos.pantallas : {}, des = datos.desbloqueado || {};
  const abre = v => v ? true : 'bloqueada';
  const antes = {
    conectores: abre(des.conectores), skills: abre(des.skills), apps: abre(des.apps), rutinas: abre(des.rutinas === undefined ? des.skills : des.rutinas),
    procesos: Array.isArray(datos.procesos), tareas: des.tareas === true || ajustes.tareas === true, calendario: ajustes.calendario === true,
    buzon: ajustes.buzon === true, decisiones: ajustes.revisar === true
  };
  const r = {};
  for (const id of IDS) if (id !== 'hoy') r[id] = VALE(P[id]) ? P[id] : antes[id];
  if (r.procesos === true && !Array.isArray(datos.procesos)) r.procesos = 'bloqueada';
  if (ajustes.cerebro === true) r.cerebro = true;   // no está en la lista de arriba: solo existe para quien la enciende en ajustes.json
  r.hoy = P.hoy === false ? false : r.tareas === true || r.calendario === true;
  return r;
}
export const encendida = (estado, id) => !!estado && estado[id] === true;

const LETRA = { true: '✔ encendida ', bloqueada: '🔒 bloqueada', false: '· apagada   ' };
export function ordenPantallas({ leer, escribir, ajustes, args }) {
  const d = leer();
  if (args.length) {
    const como = { on: true, si: true, 'sí': true, off: false, no: false, bloqueada: 'bloqueada' }[String(args[args.length - 1]).toLowerCase()];
    const cuales = args.slice(0, -1).map(x => x.toLowerCase());
    if (como === undefined || !cuales.length) throw new Error('Se escribe así: node servidor.mjs pantallas tareas on   (on, off o bloqueada)');
    const mal = cuales.filter(x => !IDS.includes(x));
    if (mal.length) throw new Error('No existe la pestaña «' + mal.join('», «') + '». Hay estas: ' + IDS.join(', '));
    d.pantallas = Object.assign({}, d.pantallas);
    for (const id of cuales) {
      d.pantallas[id] = como;
      if (id === 'procesos' && como === true && !Array.isArray(d.procesos)) d.procesos = [];
    }
    escribir(d);
  }
  const e = estadoPantallas(d, ajustes);
  return PANTALLAS.map(p => '  ' + LETRA[e[p.id]] + '  ' + p.id.padEnd(11) + p.nombre + ': ' + p.que).join('\n') + (args.length ? '\n  La web lo recoge sola en unos segundos.' : '');
}
