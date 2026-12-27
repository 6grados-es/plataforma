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
  # Poner al día. Con Node lo hace actualizar.mjs: para si has cambiado algo del programa, guarda una copia entera, reinicia y,
  # si no contesta, vuelve a la tuya. datos.js, cambios.json, procesos/mis-procesos.json y lo que hayas añadido no se tocan.
  NODE="$(command -v node || true)"
  for c in /opt/homebrew/bin/node /usr/local/bin/node; do [ -n "$NODE" ] || { [ -x "$c" ] && NODE="$c"; } || true; done
  if [ -n "$NODE" ] && "$NODE" -e 'process.exit(typeof fetch === "function" ? 0 : 1)' 2>/dev/null; then
    PLATAFORMA_ORIGEN="$ORIGEN" "$NODE" "$ORIGEN/actualizar.mjs" --carpeta "$DEST" </dev/null || exit $?
  else
    # Sin Node no hay nada en marcha que reiniciar: se copian los archivos, sin pisar los que hayas cambiado tú.
    propios=""
    for f in "$ORIGEN"/* "$ORIGEN"/procesos/*; do
      r="${f#"$ORIGEN"/}"
      case "$r" in datos.js|cambios.json|instalar.sh|huellas.json|procesos/mis-procesos.json) continue ;; esac
      [ -f "$f" ] && [ -f "$DEST/$r" ] && ! cmp -s "$f" "$DEST/$r" || continue
      h="$({ printf 'blob %s\0' "$(wc -c < "$DEST/$r" | tr -d ' ')"; cat "$DEST/$r"; } | shasum | cut -c1-12)"
      grep -qF "\"$h\"" "$ORIGEN/huellas.json" || propios="$propios $r"
    done
    if [ -n "$propios" ]; then echo "  ✘ Tu plataforma tiene cambios propios y no los piso:$propios. No he cambiado nada." >&2; exit 2; fi
    COPIA="$HOME/.config/plataforma/copias/$(basename "$DEST")-$(date +%Y%m%d%H%M%S)"
    mkdir -p "$COPIA" && cp -R "$DEST"/. "$COPIA"/
    mkdir -p "$DEST/procesos"
    for f in "$ORIGEN"/* "$ORIGEN"/procesos/*; do
      r="${f#"$ORIGEN"/}"
      case "$r" in datos.js|cambios.json|instalar.sh|procesos/mis-procesos.json) continue ;; esac
      [ -f "$f" ] && cp "$f" "$DEST/$r"
    done
    chmod +x "$DEST/Abrir plataforma.command" 2>/dev/null || true
    echo "  ✔ Plataforma puesta al día (tus datos siguen igual): $DEST"
  fi
  mkdir -p "$DEST/marcas" && cp -Rn "$ORIGEN/marcas"/. "$DEST/marcas"/ 2>/dev/null || true
  echo "PLATAFORMA=$DEST"; exit 0
fi
mkdir -p "$DEST"
cp -R "$ORIGEN"/. "$DEST"/
rm -rf "$DEST/instalar.sh" "$DEST/.gitignore" "$DEST/.github"
chmod +x "$DEST/Abrir plataforma.command" 2>/dev/null || true
echo "  ✔ Plataforma instalada en: $DEST"
echo "PLATAFORMA=$DEST"
