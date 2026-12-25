# plataforma

> **No es la web de clientes.** Esta es la plataforma que cada cliente **se baja y tiene en su ordenador** (http://localhost:4700) y que rellena su Claude. La web de clientes (https://clientes.6grados.es) es otra cosa y vive en `6grados-es/6g-plataforma`, privado.

Web de una sola página, en blanco y negro con el sistema de diseño de 6 Grados, que enseña lo que el cliente va montando. Diez pestañas: **Inicio, Tareas, Calendario, Mis procesos, Buzón, Decisiones, Conectores, Skills, Rutinas** y **Apps**. Cuáles tiene cada cliente se decide por configuración, en un solo sitio (`pantallas` de `datos.js`): `node servidor.mjs pantallas` las enseña y `node servidor.mjs pantallas tareas calendario on` las enciende. Qué necesita cada una, en `INSTRUCCIONES.md`. Conectores, Skills, Rutinas y Apps nacen con candado y se desbloquean con su prompt (el cliente lo copia en Recursos de su plataforma: https://clientes.6grados.es/#/recursos; el equipo los gestiona en https://clientes.6grados.es/#/prompts).

- Instalar: `curl -fsSL https://raw.githubusercontent.com/6grados-es/plataforma/main/instalar.sh | bash`
- Instalar en Windows: descarga https://github.com/6grados-es/plataforma/archive/refs/heads/main.zip, descomprímelo y copia la carpeta «plataforma-main» entera a Documentos con el nombre «Plataforma» (si ya existe una, no la pises).
- Abrir: doble clic en «Abrir plataforma» (arranca `servidor.mjs`, el puente local, en http://localhost:4700). Con el puente se lanzan skills con el rayo (si está encendido), se pausan y reprograman rutinas y se quitan apps y artefactos; lo que solo puede hacer Claude queda en `cambios.json` hasta que lo aplica.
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

La misma página, publicada en una dirección propia, que pide los datos a este ordenador en el momento. Se enciende con `web` en `ajustes.json` (`{ "direccion": "https://…", "privado": ["…"] }`) y con la llave de la base en `web/llave.json`, en la misma carpeta de ajustes.

- Entra una sola persona (`WEB_PERSONA`), con la puerta única de 6 Grados, y se comprueba en cada petición. Además, cada dispositivo se empareja con un código de un solo uso: Configuración › «Abrir en otro dispositivo».
- Todo viaja cifrado entre el dispositivo y el ordenador (`web-cifra.mjs`). La web y la base no tienen la llave y no guardan nada en claro.
- Desde la web solo se puede pedir lo que está en `LEE` y `HACE`, en `web.mjs`. Ningún texto libre acaba en un encargo a la IA. Del cerebro salen las fichas, no las fuentes ni los resultados. Lo que casa con `privado` no sale.
- Con el ordenador apagado se ve lo último visto en ese dispositivo, y lo que se puede apuntar espera 24 horas. Un mensaje no espera nunca.
- Publicarla: `web/base.sql` en la base, `node web/montar.mjs <carpeta>` y subir esa carpeta con las variables `WEB_DIRECCION`, `WEB_PERSONA`, `WEB_SESION`, `WEB_DB_URL`, `WEB_DB_ANON` y `WEB_DB_CLAVE`. Prueba: `node --test .github/pruebas/web.test.mjs`.

## Dos ramas (equipo de 6 Grados)

- `main` es la **estable**: lo que baja cada cliente (instalador, zip y `git clone`). Nunca se trabaja directamente en ella.
- `devel` es la de **trabajo**: todo cambio entra aquí primero y no le llega a ningún cliente.
- Probar `devel` en una carpeta aparte, nunca en la de un cliente: `curl -fsSL https://raw.githubusercontent.com/6grados-es/plataforma/devel/instalar.sh | PLATAFORMA_RAMA=devel PLATAFORMA_DESTINO=<carpeta de prueba> bash`
- Pasar a estable todo lo de `devel`, ya probado: `git push origin devel:main` (si GitHub lo rechaza, en `main` hay algo que falta en `devel`: `git merge origin/main` y otra vez; nunca se fuerza).
- Pasar solo una parte, o un arreglo urgente: `git worktree add ../plataforma-estable main`, ahí `git cherry-pick <commit>` y `git push origin main`; después, en `devel`, `git merge origin/main`.
