# plataforma

> **No es la web de clientes.** Esta es la plataforma que cada cliente **se baja y tiene en su ordenador** (http://localhost:4700) y que rellena su Claude. La web de clientes (https://clientes.6grados.es) es otra cosa y vive en `6grados-es/6g-plataforma`, privado.

Web de una sola página, en blanco y negro con el sistema de diseño de 6 Grados, que enseña lo que el cliente va montando. Diez pestañas: **Inicio, Tareas, Calendario, Mis procesos, Buzón, Decisiones, Conectores, Skills, Rutinas** y **Apps**. Cuáles tiene cada cliente se decide por configuración, en un solo sitio (`pantallas` de `datos.js`): `node servidor.mjs pantallas` las enseña y `node servidor.mjs pantallas tareas calendario on` las enciende. Qué necesita cada una, en `INSTRUCCIONES.md`. Conectores, Skills, Rutinas y Apps nacen con candado y se desbloquean con su prompt (el cliente lo copia en Recursos de su plataforma: https://clientes.6grados.es/#/recursos; el equipo los gestiona en https://clientes.6grados.es/#/prompts).

- Instalar: `curl -fsSL https://raw.githubusercontent.com/6grados-es/plataforma/main/instalar.sh | bash`
- Instalar en Windows: descarga https://github.com/6grados-es/plataforma/archive/refs/heads/main.zip, descomprímelo y copia la carpeta «plataforma-main» entera a Documentos con el nombre «Plataforma» (si ya existe una, no la pises).
- Abrir: doble clic en «Abrir plataforma» (arranca `servidor.mjs`, el puente local, en http://localhost:4700). Con el puente se lanzan tareas y skills con el rayo (si está encendido), se pausan y reprograman rutinas y se quitan apps y artefactos; lo que solo puede hacer Claude queda en `cambios.json` hasta que lo aplica.
- Publicada en internet: solo para mirar. Los botones actúan solo en el ordenador donde está instalada.
- Poner al día una instalada sin tocar sus datos: `curl -fsSL https://raw.githubusercontent.com/6grados-es/plataforma/main/instalar.sh | PLATAFORMA_ACTUALIZAR=1 bash`.
- Apuntar en el panel las skills que ya están en el ordenador (y abrir Apps) sin gastar créditos: `node poner-al-dia.mjs`; las opciones, al principio del archivo. Solo añade. Probado en Mac; en Windows, sin probar.
- Un CRM de clientes ya hecho, para publicarlo aparte: `plantillas/crm/LEEME.md`.
- Qué rellena Claude y cómo: `INSTRUCCIONES.md`. Los datos: `datos.js`. El diseño: `index.html` (no se toca).
- Vista previa: `?desbloqueado=conectores,skills`, `?tema=oscuro`, `?pestana=apps&artefactos=1`.
- Este repositorio es público: en `datos.js` solo va la plantilla vacía, y nunca se suben claves, datos ni nombres de clientes. Hasta el 12-dic-2026 vivía en `6g-skills/plataforma`; allí queda un desvío para los prompts ya enviados.

## Probarla

`node --test .github/pruebas/*.test.mjs` monta una plataforma con datos inventados en una carpeta temporal (también un Google de mentira) y prueba cada pestaña encendida y apagada. No toca nada del ordenador.

## Puente web: desactivado

Servía para dar órdenes al ordenador desde el móvil, a través de un servidor de 6 Grados. Está desactivado desde el 14-dic-2026 (`PUENTE_WEB_ACTIVO = false` en `servidor.mjs` y en `index.html`): la plataforma no se conecta a ningún servidor de 6 Grados, no hay botón ni orden para encenderlo y una llave de antes no hace nada. Para borrarla: `node servidor.mjs desemparejar`.

- Para que arranque sola al encender el ordenador: `node servidor.mjs arranque`.

## También en la web (`web.mjs`, apagado de serie)

La misma página, publicada en una dirección propia. Con este ordenador encendido, le pide los datos en el momento; apagado, enseña la última copia que dejó. Se enciende con `web` en `ajustes.json` (`{ "direccion": "https://…", "privado": ["…"] }`) y con la llave de la base en `web/llave.json`, en la misma carpeta de ajustes.

- Entra una sola persona (`WEB_PERSONA`), con la puerta única de 6 Grados, y se comprueba en cada petición. No hay que emparejar nada.
- Todo va cifrado (`web-cifra.mjs`) con una llave que tienen este ordenador y la web publicada (`WEB_LLAVE`), que se la da al navegador de quien ha entrado. La base solo ve y guarda texto cifrado. Quien pueda publicar en ese proyecto de Vercel podría hacerse con ella: es la misma confianza que la puerta.
- La copia lleva lo que se puede ver (`COPIADAS`, en `web-cifra.mjs`), se escribe solo cuando cambia y se borra a los tres días si deja de copiarse. No lleva el Cerebro, ni fotos, audios o documentos, ni nada que case con `privado`.
- Desde la web solo se puede pedir lo que está en `LEE` y `HACE`, en `web.mjs`. De fábrica, lo que escribes en una tarea se queda en la tarea, ningún texto libre va como encargo a la IA y del Cerebro salen solo las fichas, con el ordenador encendido.
- Con `"abierto": true` en `web`, además, todo lo que se hace en tu ordenador (`LEE_ABIERTA` y `HACE_ABIERTA`): «Enviar a IA», comentarios, mensajes nuevos, crear rutinas, condiciones y secuencias, y las fuentes y los resultados del Cerebro. Solo se queda fuera conectar Google Calendar. Lo decide el dueño sabiendo lo que implica: quien entre con su cuenta, o pueda publicar en ese proyecto de Vercel, podrá dar órdenes escritas a su IA y escribir en su nombre. De lo que se cambia solo viaja la diferencia, así que lo de `privado`, que la web no ve, no se pierde. En un PDF, una imagen o un audio lo privado solo se reconoce por el nombre.
- Con el ordenador apagado, lo que se puede apuntar espera 24 horas. Un mensaje no espera nunca.
- La caja de Inicio en la web: necesita también `web/capturas.sql` en la base y la web abierta. Lo que sueltas queda cifrado y lo reparte uno solo a la vez, este ordenador o la función de la web con tu API key (`web-capturas.mjs`, `web/api/_captura.js`). La API key y la clave de Notion llegan solas a tu Vercel, ocultas, al guardar la API key en «Configuración»; hace falta `web.vercel` en `ajustes.json`: `{ "proyecto", "equipo", "claves": "<archivo con VERCEL_TOKEN=>" }`. Apagado el ordenador se crean solo tareas; las citas y las notas esperan a que vuelva.
- Publicarla: `web/base.sql` en la base, `node web.mjs llave`, `node web/montar.mjs <carpeta>` y subir esa carpeta con las variables `WEB_DIRECCION`, `WEB_PERSONA`, `WEB_SESION`, `WEB_LLAVE`, `WEB_DB_URL`, `WEB_DB_ANON` y `WEB_DB_CLAVE`. Pruebas: `node --test .github/pruebas/web.test.mjs .github/pruebas/web-abierta.test.mjs`.

## Dos ramas (equipo de 6 Grados)

- `main` es la **estable**: lo que baja cada cliente (instalador, zip y `git clone`). Nunca se trabaja directamente en ella.
- `devel` es la de **trabajo**: todo cambio entra aquí primero y no le llega a ningún cliente.
- Probar `devel` en una carpeta aparte, nunca en la de un cliente: `curl -fsSL https://raw.githubusercontent.com/6grados-es/plataforma/devel/instalar.sh | PLATAFORMA_RAMA=devel PLATAFORMA_DESTINO=<carpeta de prueba> bash`
- Pasar a estable todo lo de `devel`, ya probado: `git push origin devel:main` (si GitHub lo rechaza, en `main` hay algo que falta en `devel`: `git merge origin/main` y otra vez; nunca se fuerza).
- Pasar solo una parte, o un arreglo urgente: `git worktree add ../plataforma-estable main`, ahí `git cherry-pick <commit>` y `git push origin main`; después, en `devel`, `git merge origin/main`.
