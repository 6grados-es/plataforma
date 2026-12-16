// Clientes inventados, para ver la app antes de conectarla. Solo se usa si config.js no tiene url.
window.CRM_PRUEBA = (() => {
  const dia = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString("sv"); };
  const antes = (n) => new Date(Date.now() - n * 864e5).toISOString();
  let id = 0;
  const c = (nombre, telefono, estado, seguimiento, dias, comentario) =>
    ({ id: ++id, nombre, telefono, correo: "", estado, seguimiento, ultimo_contacto: dias == null ? null : antes(dias), comentario: comentario || null });
  const clientes = [
    c("Ana Prueba", "600 000 001", "cogida", dia(0), 6, "Quiere que la llame cuando cobre."),
    c("Bernardo Ejemplo", "600 000 002", "no_responde", dia(-2), 4),
    c("Carla Inventada", "600 000 003", "sin_contactar", null),
    c("Diego Ejemplo", "600 000 004", "sin_contactar", null),
    c("Elena Prueba", "600 000 005", "mensaje", dia(3), 1, "Le he mandado el catálogo."),
    c("Fermín Inventado", "600 000 006", "cliente", null, 2, "Ha comprado dos."),
    c("Gloria Ejemplo", "600 000 007", "descartado", null, 9, "Se ha mudado."),
  ];
  const historial = Object.fromEntries(clientes.map((x) => [x.id, [
    ...(x.comentario ? [{ cuando: x.ultimo_contacto, tipo: "comentario", texto: x.comentario }] : []),
    ...(x.ultimo_contacto ? [{ cuando: x.ultimo_contacto, tipo: "estado", texto: x.estado }] : []),
  ]]));
  const ficha = (n) => ({ cliente: { ...clientes.find((x) => x.id === n) }, datos: { Compras: "3" }, historial: [...historial[n]] });
  return {
    crm_lista: () => clientes.map((x) => ({ ...x })),
    crm_ficha: ({ p_id }) => ficha(p_id),
    crm_apuntar: ({ p_id, p_estado, p_comentario, p_seguimiento, p_quitar_seguimiento }) => {
      const x = clientes.find((y) => y.id === p_id), h = (tipo, texto) => historial[p_id].unshift({ cuando: new Date().toISOString(), tipo, texto });
      if (p_estado) { x.estado = p_estado; h("estado", p_estado); if (["no_responde", "cogida", "mensaje"].includes(p_estado)) x.ultimo_contacto = new Date().toISOString(); if (p_estado === "descartado") x.seguimiento = null; }
      if (p_quitar_seguimiento) { x.seguimiento = null; h("seguimiento", ""); } else if (p_seguimiento) { x.seguimiento = p_seguimiento; h("seguimiento", p_seguimiento); }
      if (p_comentario) { x.comentario = p_comentario; h("comentario", p_comentario); }
      return ficha(p_id);
    },
    crm_importar: ({ p_filas }) => { p_filas.forEach((f) => { const x = c(f.nombre, f.telefono, "sin_contactar", null); clientes.push(x); historial[x.id] = []; }); return { nuevos: p_filas.length, repetidos: 0, vacios: 0 }; },
  };
})();
