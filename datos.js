// Los datos de tu plataforma. Claude rellena este fichero cuando le pegas cada prompt; tú no hace falta que lo toques.
// Reglas de cómo se rellena cada apartado: INSTRUCCIONES.md (en esta misma carpeta).
window.PLATAFORMA = {
  // Marca. Por ahora blanco y negro con el sistema de diseño de 6 Grados. Para adaptarla a tu marca, pídeselo a Claude:
  // cambia el nombre, las siglas (o un logo en `logo`, una dirección https) y los colores (`acento` y `acentoTexto`).
  // `tema`: con qué tema se abre, "claro" u "oscuro"; vacío, el del ordenador. Si la persona pulsa el botón, manda lo que elija.
  marca: { nombre: "Tu plataforma", siglas: "T", subtitulo: "", logo: "", acento: "", acentoTexto: "", tema: "" },
  cliente: "",
  // La dirección de tu plataforma publicada (https://…vercel.app), si la tienes. Publicada, solo se mira.
  web: "",
  actualizado: "",
  // Cada pestaña se desbloquea cuando su prompt la rellena. Claude cambia aquí `false` por `true`.
  desbloqueado: { conectores: false, skills: false, apps: false },
  // El resto de pestañas se encienden aquí: true (sale), "bloqueada" (con candado) o false (no existe). Mejor con la orden
  // `node servidor.mjs pantallas tareas on`, que además dice cómo está cada una. También valen conectores, skills, rutinas,
  // apps y procesos: si se ponen aquí, mandan sobre `desbloqueado`.
  pantallas: { tareas: false, calendario: false, buzon: false, decisiones: false },
  // Nombre del prompt que desbloquea cada pestaña (se muestra en la pestaña bloqueada).
  prompts: {
    conectores: "Plataforma · Conectores",
    skills: "Plataforma · Skills y rutinas",
    apps: "Plataforma · Apps"
  },
  areas: {},
  conectores: [],
  skills: [],
  rutinas: [],
  // Por condición: cuando pasa algo (acaba una reunión…), qué skill se lanza y si Claude te lo propone o lo hace solo.
  condiciones: [],
  apps: [],
  // Lo que has quitado del panel (sigue existiendo; solo no se enseña). Claude no lo vuelve a añadir.
  quitadas: []
};
