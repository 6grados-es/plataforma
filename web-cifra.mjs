// El cifrado entre el navegador y tu ordenador. Este mismo archivo lo usan los dos (el navegador, dentro de sw.js). Por la web y por la
// base solo pasa lo que sale de aquí. AES-GCM de 256 bits, comprimido antes; `de quién` va atado (AAD): un trozo cambiado de sitio no abre.
const ENC = new TextEncoder(), DEC = new TextDecoder();
export const aB64 = (u) => { let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s); };
export const deB64 = (t) => { const s = atob(t), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };
export const aUrl = (u) => aB64(u).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const deUrl = (t) => deB64(t.replace(/-/g, '+').replace(/_/g, '/'));
export const azar = (n) => crypto.getRandomValues(new Uint8Array(n));
export const llaveDe = (bytes, sacable = false) => crypto.subtle.importKey('raw', bytes, 'AES-GCM', sacable, ['encrypt', 'decrypt']);
async function pasar(u, flujo) { return new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(flujo)).arrayBuffer()); }
export async function cierra(llave, bytes, atado) {
  const iv = azar(12), c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: ENC.encode(atado) }, llave, bytes));
  const t = new Uint8Array(12 + c.length); t.set(iv); t.set(c, 12); return aB64(t);
}
export async function abre(llave, texto, atado) {
  const t = deB64(texto);
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: t.subarray(0, 12), additionalData: ENC.encode(atado) }, llave, t.subarray(12)));
}
export const atadoOrden = (aparato, id) => 'orden|' + aparato + '|' + id;
const atadoParte = (id, i, de) => 'respuesta|' + id + '|' + i + '|' + de;
export async function cierraOrden(llave, aparato, id, orden) { return cierra(llave, await pasar(ENC.encode(JSON.stringify(orden)), new CompressionStream('gzip')), atadoOrden(aparato, id)); }
export async function abreOrden(llave, aparato, id, texto) { return JSON.parse(DEC.decode(await pasar(await abre(llave, texto, atadoOrden(aparato, id)), new DecompressionStream('gzip')))); }
// Una respuesta: cabecera (estado y tipo) y cuerpo en bytes, en partes de 1,5 MB.
const PARTE = 1500000;
export async function cierraRespuesta(llave, id, cab, cuerpo) {
  const c = ENC.encode(JSON.stringify(cab)), b = cuerpo instanceof Uint8Array ? cuerpo : ENC.encode(cuerpo || ''), t = new Uint8Array(4 + c.length + b.length);
  new DataView(t.buffer).setUint32(0, c.length); t.set(c, 4); t.set(b, 4 + c.length);
  const z = await pasar(t, new CompressionStream('gzip')), de = Math.max(1, Math.ceil(z.length / PARTE)), partes = [];
  for (let i = 0; i < de; i++) partes.push(await cierra(llave, z.subarray(i * PARTE, (i + 1) * PARTE), atadoParte(id, i, de)));
  return partes;
}
export async function abreRespuesta(llave, id, partes) {
  const l = []; for (let i = 0; i < partes.length; i++) l.push(await abre(llave, partes[i], atadoParte(id, i, partes.length)));
  const z = new Uint8Array(l.reduce((n, x) => n + x.length, 0)); let k = 0; for (const x of l) { z.set(x, k); k += x.length; }
  const t = await pasar(z, new DecompressionStream('gzip')), n = new DataView(t.buffer, t.byteOffset).getUint32(0);
  return { cab: JSON.parse(DEC.decode(t.subarray(4, 4 + n))), cuerpo: t.subarray(4 + n) };
}
