# plataforma

> **No es la web de clientes.** Esta es la plataforma que cada cliente **se baja y tiene en su ordenador** (http://localhost:4700) y que rellena su Claude. La web de clientes (https://clientes.6grados.es) es otra cosa y vive en `6grados-es/6g-plataforma`, privado.

Web de una sola página, en blanco y negro con el sistema de diseño de 6 Grados, que enseña lo que el cliente va montando: **Conectores**, **Skills y rutinas** y **Apps**. Cada pestaña se desbloquea con su prompt (el cliente lo copia en Recursos de su plataforma: https://clientes.6grados.es/#/recursos; el equipo los gestiona en https://clientes.6grados.es/#/prompts).

- Instalar: `curl -fsSL https://raw.githubusercontent.com/6grados-es/plataforma/main/instalar.sh | bash`
- Instalar en Windows: descarga https://github.com/6grados-es/plataforma/archive/refs/heads/main.zip, descomprímelo y copia la carpeta «plataforma-main» entera a Documentos con el nombre «Plataforma» (si ya existe una, no la pises).
- Abrir: doble clic en «Abrir plataforma» (arranca `servidor.mjs`, el puente local, en http://localhost:4700). Con el puente se encienden y apagan skills de verdad, se pausan y reprograman rutinas y se quitan apps y artefactos; lo que solo puede hacer Claude queda en `cambios.json` hasta que lo aplica.
- Publicada y desde el móvil: con `node servidor.mjs emparejar` y `node servidor.mjs arranque` el puente queda siempre en marcha y conectado al puente web de 6 Grados (https://plataforma-puente.vercel.app; su código, en el repositorio privado `6grados-es/plataforma-puente`). En la plataforma, «Abrir en el móvil» da un QR: desde ahí se encienden y apagan skills, se pausan rutinas y se quitan apps, y se hace en el ordenador en segundos. Si el ordenador está apagado, la web lo dice.
- Poner al día una instalada sin tocar sus datos: `curl -fsSL https://raw.githubusercontent.com/6grados-es/plataforma/main/instalar.sh | PLATAFORMA_ACTUALIZAR=1 bash`.
- Qué rellena Claude y cómo: `INSTRUCCIONES.md`. Los datos: `datos.js`. El diseño: `index.html` (no se toca).
- Vista previa: `?desbloqueado=conectores,skills`, `?tema=oscuro`, `?pestana=apps&artefactos=1`.
- Este repositorio es público: en `datos.js` solo va la plantilla vacía, y nunca se suben claves, datos ni nombres de clientes. Hasta el 12-dic-2026 vivía en `6g-skills/plataforma`; allí queda un desvío para los prompts ya enviados.

## Dos ramas (equipo de 6 Grados)

- `main` es la **estable**: lo que baja cada cliente (instalador, zip y `git clone`). Nunca se trabaja directamente en ella.
- `mejoras` es la de **trabajo**: todo cambio entra aquí primero y no le llega a ningún cliente.
- Probar `mejoras` en una carpeta aparte, nunca en la de un cliente: `curl -fsSL https://raw.githubusercontent.com/6grados-es/plataforma/mejoras/instalar.sh | PLATAFORMA_RAMA=mejoras PLATAFORMA_DESTINO=<carpeta de prueba> bash`
- Pasar a estable todo lo de `mejoras`, ya probado: `git push origin mejoras:main` (si GitHub lo rechaza, en `main` hay algo que falta en `mejoras`: `git merge origin/main` y otra vez; nunca se fuerza).
- Pasar solo una parte, o un arreglo urgente: `git worktree add ../plataforma-estable main`, ahí `git cherry-pick <commit>` y `git push origin main`; después, en `mejoras`, `git merge origin/main`.
