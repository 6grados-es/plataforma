// Rehace huellas.json: la huella de cada archivo del programa en todas las versiones publicadas. La usa actualizar.mjs para saber si
// una plataforma tiene cambios propios. Se lanza antes de cada commit que cambie un archivo del programa: node .github/huellas.mjs
import { execFileSync } from 'node:child_process'; import fs from 'node:fs';
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1e8 });
const vale = f => /^(procesos\/)?[^./][^/]*$/.test(f) && !/^(datos\.js|cambios\.json|instalar\.sh|huellas\.json|procesos\/mis-procesos\.json)$/.test(f);
const h = new Set(fs.existsSync('huellas.json') ? JSON.parse(fs.readFileSync('huellas.json', 'utf8')) : []);
for (const l of git('log', '-m', '--no-renames', '--raw', '--abbrev=40', '--format=', 'HEAD').split('\n')) { const m = /^:\S+ \S+ \S+ ([0-9a-f]{40}) \S+\t(.+)$/.exec(l); if (m && !/^0+$/.test(m[1]) && vale(m[2])) h.add(m[1].slice(0, 12)); }
for (const f of git('ls-files', '-co', '--exclude-standard').split('\n').filter(f => f && vale(f) && fs.existsSync(f))) h.add(git('hash-object', '--no-filters', f).slice(0, 12));
fs.writeFileSync('huellas.json', JSON.stringify([...h].sort()) + '\n'); console.log(h.size + ' huellas');
