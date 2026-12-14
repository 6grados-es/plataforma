# plataforma

> **No es la web de clientes.** Esta es la plataforma que cada cliente **se baja y tiene en su ordenador** (http://localhost:4700) y que rellena su Claude. La web de clientes (https://clientes.6grados.es) es otra cosa y vive en `6grados-es/6g-plataforma`, privado.

Web de una sola página, en blanco y negro con el sistema de diseño de 6 Grados, que enseña lo que el cliente va montando: **Conectores**, **Skills y rutinas** y **Apps**. Cada pestaña se desbloquea con su prompt (el cliente lo copia en Recursos de su plataforma: https://clientes.6grados.es/#/recursos; el equipo los gestiona en https://clientes.6grados.es/#/prompts).

- Instalar: `curl -fsSL https://raw.githubusercontent.com/6grados-es/plataforma/main/instalar.sh | bash`
- Instalar en Windows: descarga https://github.com/6grados-es/plataforma/archive/refs/heads/main.zip, descomprímelo y copia la carpeta «plataforma-main» entera a Documentos con el nombre «Plataforma» (si ya existe una, no la pises).
- Abrir: doble clic en «Abrir plataforma» (arranca `servidor.mjs`, el puente local, en http://localhost:4700). Con el puente se encienden y apagan skills de verdad, se pausan y reprograman rutinas y se quitan apps y artefactos; lo que solo puede hacer Claude queda en `cambios.json` hasta que lo aplica.
- Publicada y desde el móvil: con el **puente web**, que viene apagado y solo se enciende si la persona lo pide. Qué envía, qué acepta y cómo se apaga: abajo, en «Puente web».
- Poner al día una instalada sin tocar sus datos: `curl -fsSL https://raw.githubusercontent.com/6grados-es/plataforma/main/instalar.sh | PLATAFORMA_ACTUALIZAR=1 bash`.
- Qué rellena Claude y cómo: `INSTRUCCIONES.md`. Los datos: `datos.js`. El diseño: `index.html` (no se toca).
- Vista previa: `?desbloqueado=conectores,skills`, `?tema=oscuro`, `?pestana=apps&artefactos=1`.
- Este repositorio es público: en `datos.js` solo va la plantilla vacía, y nunca se suben claves, datos ni nombres de clientes. Hasta el 12-dic-2026 vivía en `6g-skills/plataforma`; allí queda un desvío para los prompts ya enviados.

## Puente web (apagado mientras no lo enciendas)

Sirve para usar la plataforma publicada, también en el móvil, y que lo que pidas se haga en tu ordenador. Pasa por un servidor de 6 Grados (https://plataforma-puente.vercel.app). Todo lo demás de la plataforma funciona sin él.

- **Apagado**: está apagado mientras no exista la llave de este ordenador (`~/.config/plataforma/llave`). Sin llave, `servidor.mjs` no se conecta al puente: ni envía ni recibe nada. Instalar, arrancar o poner al día la plataforma no lo enciende.
- **Encender**: con la dirección de tu plataforma publicada en `web` de `datos.js`, pulsa «Abrir en el móvil» › «Encender» (o `node servidor.mjs emparejar`). Solo se acepta desde la propia web de la plataforma en este ordenador: sin la cabecera `Origin`, o con otra, responde 403. Eso frena a otras webs abiertas en tu navegador, no a un programa que ya corra en tu ordenador con tus permisos. Después, el código QR empareja el móvil. El enlace lleva la llave: quien lo tenga puede ver lo de abajo y dar esas órdenes.
- **Qué envía** (al encenderlo, cuando cambia algo y cada 10 minutos):
  - de cada skill, su nombre y si está encendida;
  - de cada rutina, su identificador, si está activa y si tiene un cambio pendiente;
  - las apps que has quitado del panel: nombre y enlace;
  - los últimos 30 cambios por aplicar (`cambios.json`), enteros: nombres, horarios y el texto que hayas escrito en ellos;
  - la ruta de la carpeta de la plataforma, con `~` en lugar de tu carpeta personal, y la fecha y el tamaño de `datos.js`;
  - el resultado de cada orden y, si falla, el motivo.
- **Qué no envía**: el contenido de tus skills, tus conectores, tus claves, tus procesos, tu cerebro ni ningún otro archivo.
- **Qué órdenes acepta**: encender o apagar una skill (mueve su carpeta entre `.claude/skills` y `.claude/skills-desactivadas`), pausar o activar una rutina, quitar una app del panel y devolverla. Solo sobre lo que ya está en `datos.js`; cualquier otra orden se rechaza. Pregunta si hay órdenes cada 30 segundos, y cada 3 mientras tienes la web abierta.
- **Apagar**: «Configuración» › «Usarla desde el móvil», o «Apagar» junto al código QR, o `node servidor.mjs desemparejar`. Borra la llave y vacía lo último que se envió. Si en ese momento no hay internet se apaga igual, pero lo último enviado se queda en el servidor. Las órdenes ya dadas (qué se pidió, cuándo y cómo salió) quedan guardadas en el servidor de 6 Grados. La llave borrada no se anula en el servidor, pero ya no hay ningún ordenador que le haga caso. Al volver a encenderlo la llave es otra y hay que leer el código de nuevo.
- Para dejarlo siempre en marcha: `node servidor.mjs arranque` (solo hace que la plataforma arranque al encender el ordenador; no enciende el puente).
- El código del servidor está en el repositorio privado `6grados-es/plataforma-puente`. Lo que sale del ordenador está todo en `servidor.mjs`, en `estadoVivo()` y `vuelta()`.

## Dos ramas (equipo de 6 Grados)

- `main` es la **estable**: lo que baja cada cliente (instalador, zip y `git clone`). Nunca se trabaja directamente en ella.
- `devel` es la de **trabajo**: todo cambio entra aquí primero y no le llega a ningún cliente.
- Probar `devel` en una carpeta aparte, nunca en la de un cliente: `curl -fsSL https://raw.githubusercontent.com/6grados-es/plataforma/devel/instalar.sh | PLATAFORMA_RAMA=devel PLATAFORMA_DESTINO=<carpeta de prueba> bash`
- Pasar a estable todo lo de `devel`, ya probado: `git push origin devel:main` (si GitHub lo rechaza, en `main` hay algo que falta en `devel`: `git merge origin/main` y otra vez; nunca se fuerza).
- Pasar solo una parte, o un arreglo urgente: `git worktree add ../plataforma-estable main`, ahí `git cherry-pick <commit>` y `git push origin main`; después, en `devel`, `git merge origin/main`.
