"""adjuntos.py — trae al buzón el archivo de un adjunto de WhatsApp (PDF, vídeo, audio, foto, documento) para verlo en la plataforma.

Por qué: Zernio dice qué adjunto es y cuánto pesa, pero no da el archivo (solo el texto de un PDF o nada de un vídeo).
El archivo sí está en la app de WhatsApp del Mac o en tu móvil Android (por depuración, `adb`). Se busca por su tamaño exacto,
que es único en la práctica.

Uso: python3 -I adjuntos.py <media_id> <bytes> <mimeType> [nombre]
  <bytes> es el tamaño que da `whatsapp_get_whats_app_media` («video/mp4, 15,657,438 bytes»): vale con o sin comas.
Escribe una línea JSON: {"ok": true, "archivo": "<media_id>.<ext>", "de": "mac"|"movil"|"ya"} o {"ok": false, "motivo": ...}.
Copia a ~/.6grados/buzon/adjuntos/. Solo lee el Mac y el móvil; no enseña nunca el contenido.
"""
import json
import os
import re
import shutil
import subprocess
import sys

DESTINO = os.path.expanduser("~/.6grados/buzon/adjuntos")
MAC = os.path.expanduser("~/Library/Group Containers/group.net.whatsapp.WhatsApp.shared/Message")
MOVIL = ["/sdcard/Android/media/com.whatsapp.w4b/WhatsApp Business/Media",
         "/sdcard/Android/media/com.whatsapp/WhatsApp/Media"]
EXT = {"application/pdf": "pdf", "video/mp4": "mp4", "video/quicktime": "mov", "video/3gpp": "3gp", "video/webm": "webm",
       "audio/ogg": "opus", "audio/opus": "opus", "audio/mpeg": "mp3", "audio/mp4": "m4a", "audio/aac": "aac", "audio/amr": "amr",
       "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif",
       "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx", "application/msword": "doc",
       "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx", "application/vnd.ms-excel": "xls",
       "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx", "text/plain": "txt",
       "application/zip": "zip"}


def adb():
    for c in ("/opt/homebrew/bin/adb", shutil.which("adb") or ""):
        if c and os.path.exists(c):
            return c
    return None


def salir(o):
    print(json.dumps(o, ensure_ascii=False))
    sys.exit(0)


def main():
    if len(sys.argv) < 4:
        salir({"ok": False, "motivo": "uso: adjuntos.py <media_id> <bytes> <mimeType> [nombre]"})
    mid, peso, mime = sys.argv[1], sys.argv[2], sys.argv[3].split(";")[0].strip().lower()
    nombre = sys.argv[4] if len(sys.argv) > 4 else ""
    if not re.fullmatch(r"[A-Za-z0-9_-]{4,80}", mid):
        salir({"ok": False, "motivo": "media_id raro"})
    peso = int(re.sub(r"[^0-9]", "", peso) or 0)
    if peso <= 0:
        salir({"ok": False, "motivo": "sin tamaño"})
    ext = EXT.get(mime) or (os.path.splitext(nombre)[1][1:].lower() if re.search(r"\.[A-Za-z0-9]{2,5}$", nombre) else "") or "bin"
    os.makedirs(DESTINO, exist_ok=True)
    final = os.path.join(DESTINO, f"{mid}.{ext}")
    if os.path.exists(final) and os.path.getsize(final) == peso:
        salir({"ok": True, "archivo": os.path.basename(final), "de": "ya"})
    tmp = final + ".tmp"

    # 1) La app de WhatsApp del Mac.
    if os.path.isdir(MAC):
        for raiz, _, archivos in os.walk(MAC):
            for a in archivos:
                p = os.path.join(raiz, a)
                try:
                    if os.path.getsize(p) == peso:
                        shutil.copyfile(p, tmp); os.replace(tmp, final)
                        salir({"ok": True, "archivo": os.path.basename(final), "de": "mac"})
                except OSError:
                    pass

    # 2) El móvil por depuración (solo si está conectado).
    a = adb()
    if a:
        try:
            lista = subprocess.run([a, "devices"], capture_output=True, text=True, timeout=10).stdout
        except Exception:
            lista = ""
        if re.search(r"\tdevice\b", lista):
            for base in MOVIL:
                # find por tamaño exacto en bytes («c» = bytes); sin enseñar nombres.
                orden = f"find '{base}' -type f -size {peso}c 2>/dev/null | head -1"
                try:
                    r = subprocess.run([a, "shell", orden], capture_output=True, text=True, timeout=40).stdout.strip()
                except Exception:
                    r = ""
                if r:
                    try:
                        subprocess.run([a, "pull", r, tmp], capture_output=True, timeout=180)
                        if os.path.exists(tmp) and os.path.getsize(tmp) == peso:
                            os.replace(tmp, final)
                            salir({"ok": True, "archivo": os.path.basename(final), "de": "movil"})
                    except Exception:
                        pass
                    if os.path.exists(tmp):
                        os.remove(tmp)
    salir({"ok": False, "motivo": "no está ni en el WhatsApp del Mac ni en el móvil (aún no se ha descargado)"})


if __name__ == "__main__":
    main()
