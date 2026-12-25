// Le CV est colle a la fin de Regles.txt, apres le bareme : une coupe trop
// courte envoyait a l'IA un bareme sans CV (six endroits, corriges le 25/12/2026).
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
let ko = 0;
for (const d of ['scripts', 'launcher', 'config']) for (const f of fs.readdirSync(path.join(ROOT, d)).filter((x) => /\.(js|html)$/.test(x) && !/\.test\./.test(x))) {
  const t = fs.readFileSync(path.join(ROOT, d, f), 'utf8');
  for (const m of t.matchAll(/regles(?:\s*\|\|\s*''\))?\.(?:slice|substring)\(0,\s*(\d+)\)/g)) {
    if (Number(m[1]) < 12000) { ko++; console.log('RATE  ' + d + '/' + f + ' coupe les regles a ' + m[1] + ' caracteres : le CV risque de sauter'); }
  }
}
if (!ko) console.log('ok    aucune consigne ne coupe le CV');
process.exit(ko ? 1 : 0);
