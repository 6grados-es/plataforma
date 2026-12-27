# plataforma

> **No es la web de clientes.** Esta es la plataforma que cada cliente **se baja y tiene en su ordenador** (http://localhost:4700) y que rellena su Claude. La web de clientes (https://clientes.6grados.es) es otra cosa y vive en `6grados-es/6g-plataforma`, privado.

Web de una sola página, en blanco y negro con el sistema de diseño de 6 Grados, que enseña lo que el cliente va montando. Diez pestañas: **Inicio, Tareas, Calendario, Mis procesos, Buzón, Decisiones, Conectores, Skills, Rutinas** y **Apps**. Cuáles tiene cada cliente se decide por configuración, en un solo sitio (`pantallas` de `datos.js`): `node servidor.mjs pantallas` las enseña y `node servidor.mjs pantallas tareas calendario on` las enciende. Qué necesita cada una, en `INSTRUCCIONES.md`. Conectores, Skills, Rutinas y Apps nacen con candado y se desbloquean con su prompt (el cliente lo copia en Recursos de su plataforma: https://clientes.6grados.es/#/recursos; el equipo los gestiona en https://clientes.6grados.es/#/prompts).

- Instalar: `curl -fsSL https://raw.githubusercontent.com/6grados-es/plataforma/main/instalar.sh | bash`
- Instalar en Windows: descarga https://github.com/6grados-es/plataforma/archive/refs/heads/main.zip, descomprímelo y copia la carpeta «plataforma-main» entera a Documentos con el nombre «Plataforma» (si ya existe una, no la pises).
- **Se pone al día sola** (desde la versión con `actualizar.mjs` en el servidor): a los 2 minutos de arrancar y cada 6 horas mira `main` de este repositorio; si hay versión nueva, comprueba sus huellas, la ensaya aparte, guarda una copia en `~/.config/plataforma/copias`, la pone y, si no contesta, vuelve a la anterior. No toca `datos.js`, `cambios.json` ni `procesos/mis-procesos.json`, ni una plataforma con cambios propios. `node servidor.mjs actualizaciones` dice cómo va; `actualizaciones off` la apaga. Para pararla en todos a la vez: `"pausa": true` en `actualizaciones.json` y publicarlo en `main`.
- Abrir: doble clic en «Abrir plataforma» (arranca `servidor.mjs`, el puente local, en http://localhost:4700). Con el puente se lanzan tareas y skills con el rayo (si está encendido), se pausan y reprograman rutinas y se quitan apps y artefactos; lo que solo puede hacer Claude queda en `cambios.json` hasta que lo aplica.
- Publicada en internet: solo para mirar. Los botones actúan solo en el ordenador donde está instalada.
- Poner al día una instalada sin tocar sus datos: `curl -fsSL https://raw.githubusercontent.com/6grados-es/plataforma/main/instalar.sh | PLATAFORMA_ACTUALIZAR=1 bash` (Mac). En Windows: baja `https://raw.githubusercontent.com/6grados-es/plataforma/main/actualizar.mjs` dentro de la carpeta `Plataforma` y lánzalo con `node`; guarda una copia, no toca los datos y, si hay cambios propios, para sin tocar nada.
- Apuntar en el panel las skills que ya están en el ordenador (y abrir Apps) sin gastar créditos: `node poner-al-dia.mjs`; las opciones, al principio del archivo. Solo añade. Probado en Mac; en Windows, sin probar.
- Un CRM de clientes ya hecho, para publicarlo aparte: `plantillas/crm/LEEME.md`.
- Qué rellena Claude y cómo: `INSTRUCCIONES.md`. Los datos: `datos.js`. El diseño: `index.html` (no se toca).
- Vista previa: `?desbloqueado=conectores,skills`, `?tema=oscuro`, `?pestana=apps&artefactos=1`.
- Este repositorio es público: en `datos.js` solo va la plantilla vacía, y nunca se suben claves, datos ni nombres de clientes. Hasta el 12-dic-2026 vivía en `6g-skills/plataforma`; allí queda un desvío para los prompts ya enviados.

## Probarla

`node --test .github/pruebas/*.test.mjs` monta una plataforma con datos inventados en una carpeta temporal (también un Google de mentira) y prueba cada pestaña encendida y apagada. No toca nada del ordenador.

## Abrir en el móvil (con tu propia web)

Si tienes tu web en tus cuentas y en `~/.config/plataforma` están `supabase.env` y `movil.json` (`{"web":"https://…","correo":"tu@correo"}`), sale el botón **Abrir en el móvil**: un QR de un solo uso, dibujado en tu ordenador. La clave de tu Supabase no sale de él.

## Quién puede entrar

Puedes dejar que quien te ayuda vea tus tareas y te apunte nuevas, con su Google y desde su propia página, y quitárselo cuando quieras. Las tareas tienen que estar en tu Supabase. Cómo se prepara: `plantillas/ayuda/LEEME.md`.

## Puente web de 6 Grados: desactivado

Servía para dar órdenes al ordenador desde el móvil, a través de un servidor de 6 Grados. Está desactivado desde el 14-dic-2026 (`PUENTE_WEB_ACTIVO = false` en `servidor.mjs` y en `index.html`): la plataforma no se conecta a ningún servidor de 6 Grados, no hay botón ni orden para encenderlo y una llave de antes no hace nada. Para borrarla: `node servidor.mjs desemparejar`.

- Para que arranque sola al encender el ordenador: `node servidor.mjs arranque`.

## Dos ramas (equipo de 6 Grados)

- **Publicar en `main` llega solo a los clientes** en unas horas: solo lo probado y aprobado.
- `main` es la **estable**: lo que baja cada cliente (instalador, zip y `git clone`). Nunca se trabaja directamente en ella.
- `devel` es la de **trabajo**: todo cambio entra aquí primero y no le llega a ningún cliente.
- Probar `devel` en una carpeta aparte, nunca en la de un cliente: `curl -fsSL https://raw.githubusercontent.com/6grados-es/plataforma/devel/instalar.sh | PLATAFORMA_RAMA=devel PLATAFORMA_DESTINO=<carpeta de prueba> bash`
- Pasar a estable todo lo de `devel`, ya probado: `git push origin devel:main` (si GitHub lo rechaza, en `main` hay algo que falta en `devel`: `git merge origin/main` y otra vez; nunca se fuerza).
- Pasar solo una parte, o un arreglo urgente: `git worktree add ../plataforma-estable main`, ahí `git cherry-pick <commit>` y `git push origin main`; después, en `devel`, `git merge origin/main`.
