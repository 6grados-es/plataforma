# «Quién puede entrar»: que te ayude alguien con tus tareas

El cliente da y quita el acceso desde su plataforma. Quien ayuda entra con **su** Google en una página que no es del
cliente, elige de quién quiere ver las tareas y apunta nuevas. Ve las tareas y sus notas; no las cambia ni las borra, y
no ve ninguna otra tabla. Las tareas no salen del Supabase del cliente.

## Una vez, quien ayuda (6 Grados)
1. En Google Cloud › Credenciales, un «ID de cliente de OAuth» de tipo **aplicación web**, con la dirección de la página
   como **origen autorizado de JavaScript**. Sin URIs de redirección. Ese identificador no es un secreto.
2. Publicar `pagina/` (con el identificador en `config.js`) en una dirección de 6 Grados.

## En cada cliente, su Claude
1. Sus tareas en su Supabase (`procesos/tareas.sql` y `tareas_en: "supabase"`).
2. Lanzar `procesos/ayuda.sql`. Si se para, dice qué tabla o vista lee cualquiera: hay que cerrarla antes.
3. En Supabase › Authentication › Providers › Google: activarlo y poner en **Client IDs** el identificador de arriba.
   No hace falta secreto ni crear nada en Google Cloud.
4. `~/.config/plataforma/ayuda.json`:
   `{ "nombre": "…", "correo": "…", "cliente": "…", "pagina": "https://…", "publica": "sb_publishable_…" }`
   (`publica` es la clave pública del proyecto; la secreta se queda en `supabase.env`).
5. El cliente recarga la plataforma, pulsa **Quién puede entrar**, lee y dice que sí. Ese clic es suyo.
6. Le manda a quien ayuda el enlace que sale (no lleva ninguna clave).

## Lo que no cubre
- Solo cierra las tablas y vistas que existan al lanzarlo: **vuelve a lanzar `procesos/ayuda.sql` si creas tablas nuevas**.
- No mira Storage ni las funciones (RPC) que pueda llamar cualquier sesión.
- Si quien ayuda ya tenía usuario en ese proyecto, conserva lo que tuviera: solo se le suman las tareas.
- Quitar el acceso no borra ningún usuario.

## Sin probar
Contra un Supabase y un Google de verdad. Los permisos están probados en un Postgres local, y el flujo entero con un
Supabase y un Google de mentira.
