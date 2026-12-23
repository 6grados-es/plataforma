"""whatsapp_local.py — lee la base de WhatsApp del Mac (ChatStorage.sqlite, SOLO LECTURA): el texto de los mensajes que Zernio da
como «contenido no disponible», el TIPO de cada mensaje y su archivo, y los mensajes de un chat posteriores a uno dado.

Por qué: la API de WhatsApp (Zernio, en coexistencia) no entrega algunos mensajes de empresa (plantillas, botones, avisos) ni los
stickers: llegan como «unsupported». La app de WhatsApp del Mac sí los tiene. El tipo sale de ZMESSAGETYPE
(0 texto, 1 foto, 2 vídeo, 3 audio, 4 contacto, 5 ubicación, 7 enlace, 8 documento, 11 gif, 15 sticker, 19 plantilla de empresa) y el
formato, de los primeros bytes del archivo; nunca del mime ni de los metadatos.

Usos (todos escriben UNA línea JSON y solo leen; con --copiar dejan los archivos en ~/.6grados/buzon/{fotos,audios,adjuntos}/):
  python3 -I whatsapp_local.py <fecha ISO del mensaje> [teléfono] [--copiar]
      mensajes RECIBIDOS (no tuyos, no de grupos) a ±90 s de esa hora; con el teléfono, primero los de ese chat.
      {"ok", "seguro", "chats_cerca", "mensajes": [{"fecha","texto","segundos","mismo_chat","tipo","stanza","archivo","formato","mensaje"?}]}
      «seguro» = solo UN chat recibió algo a ±5 s (o el del teléfono dado): solo entonces vale. `mensaje` (con --copiar) es el
      elemento de `mensajes` de la tarjeta del buzón, listo: un texto, {"imagen"}, {"audio"}, {"adjunto","tipo","nombre"} o {"falta"}.
  python3 -I whatsapp_local.py --wamid <wamid.…> [--copiar]
      el mensaje EXACTO con ese id de Zernio (el id lleva dentro el de WhatsApp), también en chats @lid. Misma salida con seguro=true.
  python3 -I whatsapp_local.py --entrantes 7 [--carpeta <buzón>]
      cómo acaba cada chat personal de los últimos 7 días (lo usa entrante.mjs para que el Buzón se llene solo).
  python3 -I whatsapp_local.py --chat --wamid <wamid.…> [--copiar]
      lo que ha pasado en ese chat DESPUÉS de ese mensaje (el de la tarjeta), tuyo y de la otra persona:
      {"ok","ancla","idseguro","app","desconocido","despues":[{"stanza","wamid","fecha","hora","dir":"yo|otro","tipo","mensaje"}]}.
      ancla=false si ese mensaje no está en la base (o está en varios chats): no se puede decir nada. idseguro=false si el id no se
      reconstruye idéntico (entonces no hay que inventar ids). app=true si la app de WhatsApp del Mac está abierta.
"""
import base64
import json
import os
import re
import shutil
import sqlite3
import subprocess
import sys
from datetime import datetime, timezone

G = os.environ.get("PLATAFORMA_WA_DIR") or os.path.expanduser("~/Library/Group Containers/group.net.whatsapp.WhatsApp.shared")
BASE = G + "/ChatStorage.sqlite"
MEDIA = G + "/Message"
EPOCA = 978307200  # 2001-01-01, el origen de las fechas de Apple

TIPOS = {0: "texto", 1: "foto", 2: "video", 3: "audio", 4: "contacto", 5: "ubicacion", 7: "enlace", 8: "documento", 11: "gif",
         15: "sticker", 19: "plantilla"}
IGNORAR = {6, 10, 14}   # avisos del sistema y mensajes borrados: no son mensajes de nadie
CON_ARCHIVO = {"foto", "video", "audio", "documento", "gif", "sticker"}
TOPE_COPIA = 60 * 1024 * 1024


def varint(b, i):
    r = s = 0
    while i < len(b):
        c = b[i]; i += 1
        r |= (c & 0x7F) << s; s += 7
        if not c & 0x80:
            return r, i
    raise ValueError


def textos(b, prof=0, out=None):
    """Los textos legibles de un protobuf sin conocer su esquema (los campos de longitud que son UTF-8 con letras)."""
    out = [] if out is None else out
    i = 0
    try:
        while i < len(b):
            k, i = varint(b, i)
            t = k & 7
            if t == 0:
                _, i = varint(b, i)
            elif t == 1:
                i += 8
            elif t == 5:
                i += 4
            elif t == 2:
                n, i = varint(b, i)
                trozo = b[i:i + n]; i += n
                hijo = len(out)
                if prof < 6 and n > 1:
                    textos(trozo, prof + 1, out)
                if len(out) == hijo:
                    try:
                        s = trozo.decode("utf-8")
                        if len(s) >= 2 and re.search(r"[A-Za-zÁÉÍÓÚáéíóúÑñ]{2}", s) and sum(ch.isprintable() or ch in "\n\t" for ch in s) / len(s) > 0.95 \
                                and not re.fullmatch(r"[A-Za-z0-9+/=_-]{20,}", s) and not s.startswith(("http://", "https://")) or s.startswith(("http://", "https://")):
                            out.append(s)
                    except UnicodeDecodeError:
                        pass
            else:
                break
    except (ValueError, IndexError):
        pass
    return out


# ── El id de Zernio (wamid.…) lleva dentro el teléfono y el id de WhatsApp del mensaje (ZSTANZAID) ────────────────
WAMID_RE = re.compile(rb"\x1c\x18(.)(\d+)\x15\x02\x00\x12\x18(.)([0-9A-Za-z]+)\x00$", re.S)


def parse_wamid(w):
    """→ (teléfono, stanza) si el id tiene la forma conocida y se reconstruye idéntico; si no, None."""
    try:
        b = str(w).split(".", 1)[-1].replace("-", "+").replace("_", "/")
        raw = base64.b64decode(b + "=" * (-len(b) % 4))
    except Exception:  # noqa: BLE001
        return None
    m = WAMID_RE.match(raw)
    if not m or m.group(1)[0] != len(m.group(2)) or m.group(3)[0] != len(m.group(4)):
        return None
    tel, st = m.group(2).decode(), m.group(4).decode()
    return (tel, st) if make_wamid(tel, st) == w else None


def make_wamid(tel, st):
    raw = b"\x1c\x18" + bytes([len(tel)]) + tel.encode() + b"\x15\x02\x00\x12\x18" + bytes([len(st)]) + st.encode() + b"\x00"
    return "wamid." + base64.b64encode(raw).decode()


def tokens_wamid(w):
    """Los trozos que podrían ser el id de WhatsApp, aunque el id no tenga la forma conocida."""
    try:
        b = str(w).split(".", 1)[-1].replace("-", "+").replace("_", "/")
        raw = base64.b64decode(b + "=" * (-len(b) % 4)).decode("latin1")
    except Exception:  # noqa: BLE001
        return []
    return re.findall(r"[0-9A-Za-z]{16,}", raw)


# ── Archivos: el formato sale de los primeros bytes, nunca del mime que dicen los metadatos ──────────────────────
def formato(ruta):
    try:
        with open(ruta, "rb") as f:
            h = f.read(16)
    except OSError:
        return None
    if h[:4] == b"RIFF" and h[8:12] == b"WEBP": return "webp"
    if h[:8] == b"\x89PNG\r\n\x1a\n": return "png"
    if h[:3] == b"GIF": return "gif"
    if h[:3] == b"\xff\xd8\xff": return "jpg"
    if h[:4] == b"OggS": return "opus"
    if h[4:8] == b"ftyp": return "mp4" if h[8:12] not in (b"M4A ", b"M4B ") else "m4a"
    if h[:3] == b"ID3" or h[:2] in (b"\xff\xfb", b"\xff\xf3", b"\xff\xf2"): return "mp3"
    if h[:4] == b"%PDF": return "pdf"
    if h[:4] == b"PK\x03\x04": return "zip"
    if h[:4] == b"\x1aE\xdf\xa3": return "webm"
    return "otro"


def archivo_local(ruta_rel):
    """Ruta absoluta del archivo del mensaje en la base de WhatsApp del Mac, si está en el disco y dentro de su carpeta."""
    if not ruta_rel:
        return None
    ruta = os.path.realpath(os.path.join(MEDIA, ruta_rel))
    if not ruta.startswith(os.path.realpath(MEDIA) + os.sep) or not os.path.isfile(ruta):
        return None
    return ruta


def copiar(origen, carpeta, clase, nombre):
    """Copia a <carpeta>/<clase>/<nombre> (si no está ya) y devuelve el nombre; None si no se puede."""
    try:
        if os.path.getsize(origen) > TOPE_COPIA:
            return None
        destino_dir = os.path.join(carpeta, clase)
        os.makedirs(destino_dir, mode=0o700, exist_ok=True)
        destino = os.path.join(destino_dir, nombre)
        if not (os.path.exists(destino) and os.path.getsize(destino) == os.path.getsize(origen)):
            tmp = destino + ".tmp"
            shutil.copyfile(origen, tmp)
            os.replace(tmp, destino)
        return nombre
    except OSError:
        return None


SELECT = ("select m.Z_PK, m.ZMESSAGEDATE, m.ZISFROMME, m.ZMESSAGETYPE, m.ZSTANZAID, m.ZTEXT, i.ZMEDIALOCALPATH, i.ZTITLE, i.ZVCARDNAME, "
          "i.ZMETADATA, s.ZCONTACTJID, s.Z_PK from ZWAMESSAGE m join ZWACHATSESSION s on s.Z_PK = m.ZCHATSESSION "
          "left join ZWAMEDIAITEM i on i.Z_PK = m.ZMEDIAITEM ")


def describir(f, carpeta=None):
    """Una fila de la base → {stanza, fecha, hora, dir, tipo, codigo, texto, archivo, formato, mensaje}. Con `carpeta`, copia el
    archivo al buzón y `mensaje` es el elemento de `mensajes` de la tarjeta (nunca «audio» por un mime raro: manda el tipo)."""
    pk, fecha, mio, cod, stanza, ztext, ruta, titulo, vnombre, meta, jid, ses = f
    tipo = TIPOS.get(cod, "otro")
    dt = datetime.fromtimestamp(fecha + EPOCA, timezone.utc).astimezone()
    d = {"stanza": stanza or "", "fecha": dt.isoformat(timespec="seconds"), "hora": dt.strftime("%H:%M"), "dir": "yo" if mio else "otro",
         "tipo": tipo, "codigo": cod, "texto": "", "archivo": None, "formato": None}
    ztext = (ztext or "").strip()
    if tipo in CON_ARCHIVO:
        d["texto"] = ztext   # el pie de la foto o del vídeo; nunca los metadatos
        d["archivo"] = archivo_local(ruta)
        d["formato"] = formato(d["archivo"]) if d["archivo"] else None
    elif tipo in ("texto", "enlace"):
        d["texto"] = ztext or "\n".join(dict.fromkeys(x.strip() for x in (textos(meta) if meta else []) if x.strip()))[:3000]
    elif tipo == "plantilla":
        partes = [x for x in [ztext, (titulo or "").strip()] if x] or (textos(meta) if meta else [])
        d["texto"] = "\n".join(dict.fromkeys(x.strip() for x in partes if x.strip()))[:3000]
    elif tipo == "contacto":
        d["texto"] = (vnombre or titulo or "").strip()
    d["mensaje"] = mensaje(d, carpeta, titulo) if carpeta else None
    return d


def mensaje(d, carpeta, titulo=None):
    t, st, hora = d["tipo"], re.sub(r"[^A-Za-z0-9_-]", "", d["stanza"])[:60] or "sin-id", d["hora"]
    pie = {"texto": d["texto"]} if d["texto"] and t in CON_ARCHIVO else {}
    arch, fmt = d["archivo"], d["formato"]
    if t in ("texto", "enlace", "plantilla"):
        return d["texto"] or "[mensaje que WhatsApp no deja leer]"
    if t == "contacto":
        return "[Contacto: " + d["texto"] + "]" if d["texto"] else "[Contacto]"
    if t == "ubicacion":
        return "[Ubicación]"
    if t == "sticker":
        # Un sticker es una imagen (quieta o animada); si el archivo no está o no es una imagen, solo «Sticker», nunca «audio».
        n = copiar(arch, carpeta, "adjuntos", st + "." + fmt) if arch and fmt in ("webp", "png", "gif", "jpg") else None
        return {"adjunto": n, "tipo": "sticker", "nombre": "Sticker", "hora": hora} if n else {"falta": True, "tipo": "sticker", "nombre": "Sticker", "hora": hora}
    if t == "foto":
        n = copiar(arch, carpeta, "fotos", st + "." + fmt) if arch and fmt in ("webp", "png", "gif", "jpg") else None
        return dict({"imagen": n, "hora": hora}, **pie) if n else dict({"falta": True, "tipo": "foto", "nombre": "Foto", "hora": hora}, **pie)
    if t == "audio":
        n = copiar(arch, carpeta, "audios", st + "." + (fmt if fmt in ("opus", "m4a", "mp3") else "opus")) if arch and fmt in ("opus", "m4a", "mp3", "mp4") else None
        return {"audio": n, "hora": hora} if n else {"falta": True, "tipo": "audio", "nombre": "Audio", "hora": hora}
    if t in ("video", "gif"):
        n = copiar(arch, carpeta, "adjuntos", st + ".mp4") if arch and fmt in ("mp4", "webm") else None
        nombre = "GIF" if t == "gif" else "Vídeo"
        return dict({"adjunto": n, "tipo": "video", "nombre": nombre, "hora": hora}, **pie) if n else dict({"falta": True, "tipo": "video", "nombre": nombre, "hora": hora}, **pie)
    if t == "documento":
        ext = fmt if fmt in ("pdf", "zip") else (os.path.splitext(arch)[1][1:].lower() if arch else "")
        ext = ext if re.fullmatch(r"docx?|xlsx?|pptx?|txt|zip|pdf", ext or "") else "bin"
        nombre = (titulo or "").strip()[:100] or ("PDF" if ext == "pdf" else "Documento")
        n = copiar(arch, carpeta, "adjuntos", st + "." + ext) if arch else None
        k = "pdf" if ext == "pdf" else "documento"
        return dict({"adjunto": n, "tipo": k, "nombre": nombre, "hora": hora}, **pie) if n else dict({"falta": True, "tipo": k, "nombre": nombre, "hora": hora}, **pie)
    return "[mensaje que WhatsApp no deja leer]"


def salir(o, codigo=0):
    print(json.dumps(o, ensure_ascii=False))
    sys.exit(codigo)


def abrir():
    try:
        return sqlite3.connect("file:" + BASE + "?mode=ro", uri=True, timeout=5)
    except sqlite3.Error as e:
        salir({"ok": False, "error": "no puedo leer el WhatsApp del Mac (" + type(e).__name__ + ")"}, 1)


def app_abierta():
    try:
        return subprocess.run(["/usr/bin/pgrep", "-x", "WhatsApp"], capture_output=True, timeout=3).returncode == 0
    except Exception:  # noqa: BLE001
        return None


def modo_chat(wamid, carpeta, limite):
    """Lo posterior al mensaje de la tarjeta, en su chat. Solo si ese mensaje está en UN chat de la base."""
    p = parse_wamid(wamid)
    idseguro = bool(p)
    claves = [p[1]] if p else tokens_wamid(wamid)
    db = abrir()
    try:
        filas = []
        for t in claves:
            filas += db.execute(SELECT + "where m.ZSTANZAID = ?", (t,)).fetchall()
        sesiones = {f[11] for f in filas}
        if len(sesiones) != 1:
            salir({"ok": True, "ancla": False, "idseguro": idseguro, "app": app_abierta(), "motivo": "el mensaje no está (o está en varios chats)"})
        ancla = min(filas, key=lambda f: f[1])
        tope = db.execute("select max(ZMESSAGEDATE) from ZWAMESSAGE").fetchone()[0]
        despues = db.execute(SELECT + "where m.ZCHATSESSION = ? and (m.ZMESSAGEDATE > ? or (m.ZMESSAGEDATE = ? and m.Z_PK > ?)) "
                             "order by m.ZMESSAGEDATE, m.Z_PK limit ?", (ancla[11], ancla[1], ancla[1], ancla[0], limite)).fetchall()
    except sqlite3.Error as e:
        salir({"ok": False, "error": "la base de WhatsApp dio error (" + type(e).__name__ + ")"}, 1)
    res, desconocido = [], False
    for f in despues:
        cod, mio = f[3], f[2]
        if cod in IGNORAR or (mio and cod not in TIPOS):
            continue
        if cod not in TIPOS:
            desconocido = True   # un mensaje de la otra persona de un tipo que no sé leer: que lo mire Zernio
            continue
        d = describir(f, carpeta)
        if idseguro:
            d["wamid"] = make_wamid(p[0], d["stanza"])
        res.append({k: d[k] for k in ("stanza", "wamid", "fecha", "hora", "dir", "tipo", "mensaje") if k in d})
    salir({"ok": True, "ancla": True, "idseguro": idseguro, "app": app_abierta(), "desconocido": desconocido, "despues": res,
           "bd": datetime.fromtimestamp((tope or 0) + EPOCA, timezone.utc).astimezone().isoformat(timespec="seconds")})


def modo_entrantes(dias, carpeta, tope=20):
    """Cómo acaba cada chat personal (ni grupos, ni canales, ni estados) con movimiento en los últimos `dias`: si el último mensaje es
    tuyo, solo su hora; si es de la otra persona, todo lo que te ha escrito desde tu última respuesta. Sin modelo y solo lectura."""
    desde = datetime.now(timezone.utc).timestamp() - EPOCA - dias * 86400
    db = abrir()
    chats = []
    try:
        sesiones = db.execute("select Z_PK, ZCONTACTJID, ZCONTACTIDENTIFIER, ZPARTNERNAME, coalesce(ZARCHIVED,0) from ZWACHATSESSION "
                              "where ZSESSIONTYPE = 0 and coalesce(ZREMOVED,0) = 0 and ZLASTMESSAGEDATE > ?", (desde,)).fetchall()
        for ses, jid, ident, nombre, archivado in sesiones:
            tel = next((x.split("@")[0] for x in (jid, ident) if x and x.endswith("@s.whatsapp.net")), "")
            tel = re.sub(r"\D", "", tel.split(":")[0])
            if not tel:
                continue
            pend, mio = [], None
            for f in db.execute(SELECT + "where m.ZCHATSESSION = ? and m.ZMESSAGEDATE > ? order by m.ZMESSAGEDATE desc, m.Z_PK desc limit 200", (ses, desde)):
                if f[3] in IGNORAR or (f[2] and f[3] not in TIPOS):
                    continue
                if f[2]:
                    mio = f
                    break
                pend.append(f)
            if not pend and not mio:
                continue
            c = {"tel": tel, "nombre": (nombre or "").strip().strip("\u200e\u200f"), "archivado": bool(archivado), "hay": len(pend),
                 "mio": describir(mio)["fecha"] if mio else None, "pend": []}
            for f in reversed(pend[:tope]):
                d = describir(f, carpeta)
                c["pend"].append({"wamid": make_wamid(tel, d["stanza"]), "fecha": d["fecha"], "tipo": d["tipo"], "mensaje": d["mensaje"]})
            chats.append(c)
        ult = db.execute("select max(ZMESSAGEDATE) from ZWAMESSAGE").fetchone()[0]
    except sqlite3.Error as e:
        salir({"ok": False, "error": "la base de WhatsApp dio error (" + type(e).__name__ + ")"}, 1)
    salir({"ok": True, "app": app_abierta(), "chats": chats,
           "ultimo": datetime.fromtimestamp((ult or 0) + EPOCA, timezone.utc).astimezone().isoformat(timespec="seconds")})


def modo_exacto(wamid, carpeta):
    p = parse_wamid(wamid)
    claves = [p[1]] if p else tokens_wamid(wamid)
    db = abrir()
    try:
        filas = []
        for t in claves:
            filas += db.execute(SELECT + "where m.ZSTANZAID = ?", (t,)).fetchall()
    except sqlite3.Error as e:
        salir({"ok": False, "error": "la base de WhatsApp dio error (" + type(e).__name__ + ")"}, 1)
    if len({f[11] for f in filas}) != 1:
        salir({"ok": True, "seguro": False, "chats_cerca": len({f[11] for f in filas}), "mensajes": []})
    f = filas[0]
    d = describir(f, carpeta)
    d.update({"segundos": 0, "mismo_chat": True})
    salir({"ok": True, "seguro": True, "chats_cerca": 1, "mensajes": [d]})


def modo_hora(argv, carpeta):
    try:
        f = datetime.fromisoformat(argv[0].replace("Z", "+00:00"))
        if f.tzinfo is None:
            f = f.astimezone()
    except ValueError:
        salir({"ok": False, "error": "fecha rara"}, 2)
    tel = re.sub(r"\D", "", argv[1]) if len(argv) > 1 else ""
    t = f.timestamp() - EPOCA
    db = abrir()
    try:
        filas = db.execute(SELECT + "where m.ZISFROMME = 0 and s.ZCONTACTJID not like '%g.us' and s.ZCONTACTJID not like '%broadcast' "
                           "and m.ZMESSAGETYPE not in (6, 10, 14) and m.ZMESSAGEDATE between ? and ? order by abs(m.ZMESSAGEDATE - ?)", (t - 90, t + 90, t)).fetchall()
    except sqlite3.Error as e:
        salir({"ok": False, "error": "no puedo leer el WhatsApp del Mac (" + type(e).__name__ + ")"}, 1)
    cerca = {f[11] for f in filas if abs(f[1] - t) <= 5}
    res = []
    for f in filas:
        d = describir(f, carpeta)
        if not d["texto"] and d["tipo"] not in CON_ARCHIVO:
            continue
        d.update({"segundos": round(abs(f[1] - t)), "mismo_chat": bool(tel) and tel in (f[10] or "")})
        res.append(d)
    res.sort(key=lambda r: (not r["mismo_chat"], r["segundos"]))
    seguro = bool(res) and res[0]["segundos"] <= 5 and (res[0]["mismo_chat"] or len(cerca) == 1)
    salir({"ok": True, "seguro": seguro, "chats_cerca": len(cerca), "mensajes": res[:5]})


def main():
    args = sys.argv[1:]

    def opcion(nombre, tiene_valor=True):
        if nombre not in args:
            return None
        i = args.index(nombre)
        if not tiene_valor:
            args.pop(i)
            return True
        v = args[i + 1] if i + 1 < len(args) else ""
        del args[i:i + 2]
        return v

    entrantes = opcion("--entrantes")
    wamid = opcion("--wamid")
    chat = opcion("--chat", False)
    quiere_copiar = opcion("--copiar", False) or chat
    otra = opcion("--carpeta")
    limite = int(opcion("--limite") or 40)
    carpeta = (otra or os.environ.get("PLATAFORMA_BUZON") or os.path.expanduser("~/.6grados/buzon")) if quiere_copiar else None
    if entrantes:
        return modo_entrantes(int(entrantes), otra or os.environ.get("PLATAFORMA_BUZON") or os.path.expanduser("~/.6grados/buzon"))
    if chat:
        if not wamid:
            salir({"ok": False, "error": "falta --wamid"}, 2)
        return modo_chat(wamid, carpeta, limite)
    if wamid:
        return modo_exacto(wamid, carpeta)
    if not args:
        salir({"ok": False, "error": "falta la fecha"}, 2)
    return modo_hora(args, carpeta)


if __name__ == "__main__":
    main()
