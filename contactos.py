"""contactos.py — saca tus contactos de Google (nombre, teléfonos y correos) para el buscador de «Nuevo mensaje» del buzón.

Uso: python contactos.py <token.json>
- Solo lee (People API, connections.list). El token se usa, nunca se imprime.
- Escribe una sola línea JSON: {"ok": true, "contactos": [{"nombre", "telefonos": [...], "correos": [...]}]} o {"ok": false, "error"}.
- No guarda nada en disco: la plataforma lo tiene en memoria y lo vuelve a pedir cada cierto tiempo.
"""
import json
import sys

from google.auth.transport.requests import Request
from google.oauth2.credentials import Credentials
from googleapiclient.discovery import build


def salir(d, rc=0):
    print(json.dumps(d, ensure_ascii=False))
    sys.exit(rc)


def main():
    if len(sys.argv) < 2:
        salir({"ok": False, "error": "falta el token"}, 2)
    token = sys.argv[1]
    try:
        creds = Credentials.from_authorized_user_file(token)
        if not creds.valid and creds.refresh_token:
            creds.refresh(Request())
            with open(token, "w") as f:
                f.write(creds.to_json())
        svc = build("people", "v1", credentials=creds, cache_discovery=False)
    except Exception as e:
        salir({"ok": False, "error": "el permiso de Google Contactos ha caducado o no vale (" + type(e).__name__ + ")"}, 1)
    lista, pagina = [], None
    try:
        while True:
            r = svc.people().connections().list(resourceName="people/me", pageSize=1000, pageToken=pagina,
                                                personFields="names,emailAddresses,phoneNumbers").execute()
            for p in r.get("connections", []):
                nombre = ((p.get("names") or [{}])[0].get("displayName") or "").strip()
                tels = [t.get("canonicalForm") or t.get("value") for t in p.get("phoneNumbers", []) if t.get("value")]
                correos = [c.get("value") for c in p.get("emailAddresses", []) if c.get("value")]
                if nombre or tels or correos:
                    lista.append({"nombre": nombre, "telefonos": tels, "correos": correos})
            pagina = r.get("nextPageToken")
            if not pagina:
                break
    except Exception as e:
        salir({"ok": False, "error": "Google Contactos no ha contestado (" + type(e).__name__ + ")"}, 1)
    salir({"ok": True, "contactos": lista})


if __name__ == "__main__":
    main()
