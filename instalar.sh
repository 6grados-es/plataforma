#!/bin/bash
# instalar.sh — baja la plataforma de 6 Grados (una web de una sola página) y la deja en una carpeta «Plataforma».
#
#   curl -fsSL https://raw.githubusercontent.com/6grados-es/plataforma/main/instalar.sh | bash
#
# Solo necesita curl y unzip. Pone «Plataforma» al lado de tu carpeta «Cerebro» si ya la tienes; si no, en Documentos.
# Nunca pisa una plataforma que ya exista (tus datos están en datos.js) y no toca ningún otro archivo tuyo.
# Al terminar escribe la ruta en la última línea: «PLATAFORMA=<ruta>».
#
# Para poner al día una plataforma que ya tienes (nuevo index.html, servidor.mjs…, sin tocar tus datos):
#   curl -fsSL https://raw.githubusercontent.com/6grados-es/plataforma/main/instalar.sh | PLATAFORMA_ACTUALIZAR=1 bash
# (si no está donde la buscaría el instalador, añade PLATAFORMA_DESTINO=<carpeta que la contiene>).
#
# Los clientes bajan siempre la rama estable (main). PLATAFORMA_RAMA=devel es solo para que el equipo pruebe lo que aún no ha salido.
set -euo pipefail
ZIP_URL="https://github.com/6grados-es/plataforma/archive/refs/heads/${PLATAFORMA_RAMA:-main}.zip"

if [ -n "${PLATAFORMA_DESTINO:-}" ]; then PADRE="$PLATAFORMA_DESTINO"
else
  PADRE="$HOME/Documents"
  for c in "$HOME/Library/Mobile Documents/com~apple~CloudDocs" "$HOME/Library/CloudStorage"/GoogleDrive-*/"Mi unidad" "$HOME/Library/CloudStorage"/GoogleDrive-*/"My Drive" "$HOME/Library/CloudStorage"/OneDrive* "$HOME/Documents" "$HOME/Documentos"; do
    [ -f "$c/Cerebro/CLAUDE.md" ] && { PADRE="$c"; break; }
  done
fi
DEST="$PADRE/Plataforma"

# Si ya hay una en ~/Plataforma (como la monta la variante publicada en Vercel), es esa.
[ -z "${PLATAFORMA_DESTINO:-}" ] && [ ! -f "$DEST/index.html" ] && [ -f "$HOME/Plataforma/index.html" ] && DEST="$HOME/Plataforma"

if [ -f "$DEST/index.html" ] && [ -z "${PLATAFORMA_ACTUALIZAR:-}" ]; then
  echo "  ✔ Ya tienes la plataforma, no la toco. (Para ponerla al día sin tocar tus datos: PLATAFORMA_ACTUALIZAR=1)"
  echo "PLATAFORMA=$DEST"; exit 0
fi

TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
curl -fsSL "$ZIP_URL" -o "$TMP/p.zip"
unzip -q "$TMP/p.zip" -d "$TMP"
ORIGEN="$(ls -d "$TMP"/*/ | head -n1)"; ORIGEN="${ORIGEN%/}"
[ -f "$ORIGEN/index.html" ] || { echo "  ✘ No encuentro la plataforma en la descarga." >&2; exit 1; }

if [ -f "$DEST/index.html" ]; then
  # Poner al día: todo lo de la plantilla, menos tus datos. datos.js, cambios.json, procesos/mis-procesos.json y lo que hayas añadido
  # no se tocan. La lista sale de la descarga: así un archivo nuevo nunca se queda sin copiar.
  for f in "$ORIGEN"/*; do
    n="$(basename "$f")"
    case "$n" in datos.js|cambios.json|instalar.sh|plantillas|procesos|marcas) continue ;; esac
    [ -f "$f" ] && cp "$f" "$DEST/$n"
  done
  mkdir -p "$DEST/procesos"
  for f in "$ORIGEN/procesos"/*; do [ "$(basename "$f")" = mis-procesos.json ] || cp "$f" "$DEST/procesos/"; done
  mkdir -p "$DEST/marcas" && cp -R "$ORIGEN/marcas"/. "$DEST/marcas"/ 2>/dev/null || true
  chmod +x "$DEST/Abrir plataforma.command" 2>/dev/null || true
  echo "  ✔ Plataforma puesta al día (tus datos siguen igual): $DEST"
  # La copia vieja del guion del rayo, si la hay, pasa a llamar al de esta carpeta.
  node "$DEST/servidor.mjs" relevar-rayo </dev/null 2>/dev/null | sed 's/^/  ✔ /' || true
  # El rayo que ya estuviera escuchando lleva el programa de antes: se cierra y tu Capturador lo vuelve a armar.
  for p in $(pgrep -f 'rayo-capturador\.mjs"? escuchar' 2>/dev/null || true); do
    case "$(ps -o command= -p "$p" 2>/dev/null || true)" in *"$DEST/rayo-capturador.mjs"*) kill "$p" 2>/dev/null && echo "  ✔ El rayo se ha puesto al día: tu Capturador lo vuelve a armar con tu siguiente mensaje." ;; esac
  done
  # La que está en marcha sigue con el programa de antes hasta que se reinicia. Solo se reinicia la que arranca sola desde esta carpeta.
  if grep -qF "<string>$DEST/servidor.mjs</string>" "$HOME/Library/LaunchAgents/es.6grados.plataforma.plist" 2>/dev/null && launchctl kickstart -k "gui/$(id -u)/es.6grados.plataforma" 2>/dev/null; then
    echo "  ✔ Reiniciada: ya está en marcha con lo nuevo."
  else
    echo "  Si la tienes abierta, ciérrala y vuelve a abrirla («Abrir plataforma»), o reinicia el ordenador."
  fi
  echo "PLATAFORMA=$DEST"; exit 0
fi
mkdir -p "$DEST"
cp -R "$ORIGEN"/. "$DEST"/
rm -rf "$DEST/instalar.sh" "$DEST/.gitignore" "$DEST/.github"
chmod +x "$DEST/Abrir plataforma.command" 2>/dev/null || true
echo "  ✔ Plataforma instalada en: $DEST"
echo "PLATAFORMA=$DEST"
