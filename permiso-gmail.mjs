#!/usr/bin/env node
// permiso-gmail.mjs — da permiso al Buzón para LEER un Gmail (solo leer: ni enviar, ni borrar, ni marcar). Sin dependencias.
//
//   node permiso-gmail.mjs personal        abre Google, das permiso con esa cuenta y queda en entrante.json como «personal»
//   node permiso-gmail.mjs trabajo         otra cuenta, con otro nombre
//
// Usa el mismo cliente OAuth de Google que el Calendario (~/.config/plataforma/google-calendario.json), con «Gmail API» activada y
// esta dirección de vuelta añadida: http://localhost:4701/vuelta
// El permiso se guarda en ~/.6grados/buzon/ (solo lo lee tu usuario). La clave no se enseña nunca.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';

const CONFIG = process.env.PLATAFORMA_CONFIG || path.join(os.homedir(), '.config', 'plataforma');
const BUZON = process.env.PLATAFORMA_BUZON || path.join(os.homedir(), '.6grados', 'buzon');
const PRUEBA = /^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.PLATAFORMA_GMAIL_PRUEBA || '') ? process.env.PLATAFORMA_GMAIL_PRUEBA : '';
const PUERTO = 4701, VUELTA = 'http://localhost:' + PUERTO + '/vuelta', PERMISO = 'https://www.googleapis.com/auth/gmail.readonly';
const leer = (f, vacio) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return vacio; throw new Error(f + ' está mal escrito'); } };
const escribir = (f, x) => { fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 }); const t = f + '.' + process.pid + '.tmp'; fs.writeFileSync(t, JSON.stringify(x, null, 2) + '\n', { mode: 0o600 }); fs.renameSync(t, f); };
const salir = m => { console.error('  ✘ ' + m); process.exit(1); };

const cuenta = String(process.argv[2] || '').toLowerCase();
if (!/^[a-z0-9_-]{1,30}$/.test(cuenta)) salir('Dime qué cuenta es, en una palabra: node permiso-gmail.mjs personal');
let c; try { c = leer(path.join(CONFIG, 'google-calendario.json'), null); } catch (e) { salir(e.message); }
c = c && (c.web || c.installed || c);
const id = c && (c.id || c.client_id), secreto = c && (c.secreto || c.client_secret);
if (!id || !secreto) salir('Falta el cliente de Google en ' + path.join(CONFIG, 'google-calendario.json') + ' (INSTRUCCIONES.md, «Conectar Google»)');

const estado = crypto.randomBytes(24).toString('hex'), prueba = crypto.randomBytes(48).toString('base64url');
const url = (PRUEBA || 'https://accounts.google.com') + '/o/oauth2/v2/auth?' + new URLSearchParams({ client_id: id, redirect_uri: VUELTA, response_type: 'code', scope: PERMISO, access_type: 'offline',
  prompt: 'consent select_account', state: estado, code_challenge: crypto.createHash('sha256').update(prueba).digest('base64url'), code_challenge_method: 'S256' });

const fin = (res, bien, texto) => {
  res.writeHead(bien ? 200 : 400, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'" });
  res.end('<!doctype html><meta charset="utf-8"><title>Buzón</title><body style="font:18px system-ui;padding:48px;max-width:32em">' + texto);
  console.log((bien ? '  ✔ ' : '  ✘ ') + texto); servidor.close(); servidor.closeAllConnections?.(); process.exitCode = bien ? 0 : 1; clearTimeout(tope);
};
const servidor = http.createServer(async (req, res) => {
  const u = new URL(req.url, VUELTA);
  if (u.pathname !== '/vuelta' || req.method !== 'GET') { res.writeHead(404); return res.end(); }
  if (u.searchParams.get('state') !== estado) { res.writeHead(403); return res.end(); }   // no la pedimos nosotros
  if (!u.searchParams.get('code')) return fin(res, false, 'No has dado permiso. No se ha guardado nada.');
  try {
    const r = await fetch((PRUEBA || 'https://oauth2.googleapis.com') + '/token', { method: 'POST', signal: AbortSignal.timeout(20000),
      body: new URLSearchParams({ grant_type: 'authorization_code', code: u.searchParams.get('code'), redirect_uri: VUELTA, client_id: id, client_secret: secreto, code_verifier: prueba }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.refresh_token) return fin(res, false, 'Google no ha dado el permiso. Vuelve a intentarlo.');
    if (!String(j.scope || '').split(' ').includes(PERMISO)) return fin(res, false, 'Falta marcar la casilla de leer el correo. Vuelve a intentarlo.');
    const f = path.join(BUZON, 'gmail-' + cuenta + '.json'), conf = path.join(BUZON, 'entrante.json'), e = leer(conf, {});
    escribir(f, { client_id: id, client_secret: secreto, refresh_token: j.refresh_token });
    const antes = (Array.isArray(e.correo) ? e.correo : []), viejo = antes.find(x => x.cuenta === cuenta) || {};
    e.correo = antes.filter(x => x.cuenta !== cuenta).concat([Object.assign({}, viejo, { cuenta, permiso: f })]);
    escribir(conf, e);
    fin(res, true, 'Conectado. Ya puedes cerrar esta ventana: el correo llegará solo al Buzón en un par de minutos.');
  } catch (e) { fin(res, false, 'No se ha podido guardar el permiso: ' + String(e.message).slice(0, 120).replace(/[<>&]/g, '')); }
});
const tope = setTimeout(() => { console.error('  ✘ Han pasado 10 minutos sin respuesta de Google. No se ha guardado nada.'); process.exit(1); }, 600000);
servidor.on('error', () => salir('El puerto ' + PUERTO + ' está ocupado: cierra lo que lo use y vuelve a probar'));
servidor.listen(PUERTO, 'localhost', () => {
  console.log('  Entra con la cuenta «' + cuenta + '» y da permiso. Si no se abre sola, abre esta dirección:\n  ' + url);
  if (PRUEBA || process.env.SIN_ABRIR) return;
  const o = process.platform === 'darwin' ? ['open', [url]] : process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]] : ['xdg-open', [url]];
  spawn(o[0], o[1], { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
});
