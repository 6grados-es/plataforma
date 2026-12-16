# CRM de clientes, ya hecho

Una app para llamar cada día a los clientes de una lista: a quién toca hoy, qué ha pasado y cuándo volver a llamar. Se entra con Google y solo quien esté en la lista. Está terminada: **conéctala, no la rehagas ni investigues**.

- `web/` · la app (HTML y JavaScript, sin instalar nada). Con `config.js` vacío se abre con clientes inventados.
- `base.sql` · las tablas y los permisos, para Supabase.
- `vercel.json` · cómo se publica (solo la carpeta `web/`).

Qué tiene: Para hoy (seguimientos que tocan o van atrasados), Sin contactar, Contactados (No responde, Ha cogido la llamada, Mensaje enviado), Clientes y Descartados; comentarios con su fecha, día de seguimiento, buscador e importar.

## Montarlo, en este orden

### 1. Antes de nada, que los datos no estén a la vista
Si ya hay una app publicada con los clientes, abre su dirección sin sesión y mira si se ven. Mira también si hay clientes dentro del código, de un archivo publicado o de una tabla que se lea con la clave pública. Si es así, es lo primero que se arregla:
- el repositorio, privado;
- los datos, fuera del código (pásalos a un archivo del ordenador, fuera del repositorio);
- en la tabla vieja: `alter table … enable row level security;` y fuera las políticas públicas;
- al acabar el paso 5, borra en Vercel las publicaciones antiguas (Deployments › ⋯ › Delete): su dirección sigue abierta aunque haya una nueva.

Nunca escribas ni enseñes clientes en el chat: solo cuántos hay y cómo se llaman las columnas.

### 2. La base
En el proyecto de Supabase donde estén los clientes (o en el de la app), lanza `base.sql` entero. Se puede repetir y no borra nada. Después, quién entra:
```sql
insert into public.crm_permitidos values ('correo@gmail.com') on conflict do nothing;
```
Para añadir o quitar a alguien, esa misma tabla.

### 3. La web
Copia `web/` y `vercel.json` a la raíz del repositorio de la app y quita lo viejo (queda en el historial). Rellena `web/config.js` con la dirección del proyecto de Supabase, su clave **pública** (`sb_publishable_…`), el nombre del negocio y, si lo hay, el logo. Si la app ya estaba en Vercel, publica en ese mismo proyecto para que la dirección no cambie; si no, crea un repositorio privado y un proyecto nuevo.

### 4. Entrar con Google
Los secretos los copia y los pega la persona, de Google a Supabase, nunca en el chat. Todo lo demás, tú.
1. En https://console.cloud.google.com con su cuenta: proyecto nuevo, por ejemplo «Clientes».
2. https://console.cloud.google.com/auth/overview: nombre de la app, su correo, público **Externo**. En Audiencia, «Publicar la aplicación» (En producción). No pide verificación: solo se usan el correo y el perfil.
3. https://console.cloud.google.com/auth/clients/create: tipo **Aplicación web**.
   - Orígenes autorizados de JavaScript: la dirección de la app, sin barra final.
   - URI de redirección autorizados: `https://<proyecto>.supabase.co/auth/v1/callback`
4. En Supabase, https://supabase.com/dashboard/project/_/auth/providers?provider=Google: activar Google y pegar ahí el ID de cliente y el secreto. **Lo pega la persona.**
5. En Supabase › Authentication › URL Configuration: en Site URL y en Redirect URLs, la dirección de la app con barra final.

Si Google no deja iniciar sesión en el navegador de Claude («este navegador puede no ser seguro»), la persona lo hace en su Chrome y tú le dices cada paso.

### 5. Meter los clientes
- **Si ya están en una tabla de Supabase**: mira cómo se llaman sus columnas y cambia en esta orden los nombres que van entre comillas. Si una columna no existe, se queda vacía y no falla. Repetido es el mismo teléfono con el mismo nombre; dos personas con el mismo teléfono entran las dos.
```sql
select public.crm_meter((select jsonb_agg(jsonb_build_object(
  'nombre', to_jsonb(t) ->> 'nombre', 'telefono', to_jsonb(t) ->> 'telefono', 'correo', to_jsonb(t) ->> 'correo',
  'datos', to_jsonb(t) - 'id' - 'nombre' - 'telefono' - 'correo')) from public.tabla_vieja t));
```
- **Si están en un Excel o en un archivo**: conviértelo a CSV con un guion, sin leer las filas, y que la persona lo meta en la app: Importar › elegir el archivo › comprobar las columnas › Importar.

Compara el número con el de la lista original. La tabla vieja no se borra.

### 6. Comprobarlo en la dirección publicada
1. Sin sesión, solo se ve «Entrar con Google».
2. Con la clave pública y sin sesión, `POST https://<proyecto>.supabase.co/rest/v1/rpc/crm_lista` da «permission denied», y leer `crm_clientes` también.
3. La persona entra con su cuenta, marca una llamada, pone un comentario y un día de seguimiento, recarga y sigue ahí.
4. Si tiene otra cuenta de Google, con esa no entra.

Di qué has comprobado y qué no.

## Probado
En un Mac, con una base Postgres de verdad y una entrada de Google simulada: permisos, importar, guardar y que un fallo no pierda lo escrito. Sin probar: un proyecto real de Supabase, Google de verdad y Vercel.
