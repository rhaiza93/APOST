// Une copie jetable d'APOST dans le dossier temporaire, lancée sur un port libre
// avec des réglages vierges. Les vrais réglages ne sont ni lus ni écrits.
//   const a = await ouvrir({ avec: require('./donnees') });
//   … a.url, a.racine, a.appels(), a.consigne({…}) … await a.fermer();
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const ROOT = path.resolve(__dirname, '..', '..');
const PERSO = /(^|[\\/])(config\.json(\.bak|\.tmp)?|auth[^\\/]*\.json|Regles\.txt|qa)$/i;

const portLibre = () => new Promise((ok) => { const s = http.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });

async function ouvrir({ port, avec, polices = false } = {}) {
  port = port || await portLibre();
  const racine = fs.mkdtempSync(path.join(os.tmpdir(), 'apost-qa-'));
  const copier = (d) => fs.cpSync(path.join(ROOT, d), path.join(racine, d), { recursive: true, filter: (s) => !PERSO.test(s) });
  ['launcher', 'config', 'scripts', path.join('assets', 'ui')].forEach(copier);
  if (polices) for (const d of ['@fortawesome/fontawesome-free/css', '@fortawesome/fontawesome-free/webfonts', '@fontsource-variable/inter']) copier(path.join('node_modules', d));
  if (avec) avec(racine);
  let sortie = '', p;
  const url = 'http://localhost:' + port;
  const lancer = async () => {
    p = spawn(process.execPath, ['-r', path.join(__dirname, 'bouchon.js'), path.join(racine, 'launcher', 'launcher-server.js')], {
      cwd: racine, windowsHide: true,
      env: { ...process.env, NODE_PATH: path.join(ROOT, 'node_modules'), APOST_QA_DOSSIER: racine, APOST_PORT: String(port), APOST_SANS_NAVIGATEUR: '1', APOST_IA_INTERVALLE_MS: '1' },
    });
    p.stdout.on('data', (d) => { sortie += d; }); p.stderr.on('data', (d) => { sortie += d; });
    for (let i = 0; i < 100; i++) {
      if (p.exitCode !== null) break;
      try { await fetch(url + '/api/etats'); return; } catch (e) { await new Promise((ok) => setTimeout(ok, 100)); }
    }
    throw new Error('Le launcher de test ne démarre pas :\n' + sortie);
  };
  const couper = () => new Promise((ok) => { if (p.exitCode !== null || p.signalCode) return ok(); p.once('exit', ok); p.kill(); });
  await lancer();
  return {
    url, port, racine, lancer, couper, sortie: () => sortie,
    lire: (f) => fs.readFileSync(path.join(racine, f), 'utf8'),
    ecrire: (f, t) => { fs.mkdirSync(path.dirname(path.join(racine, f)), { recursive: true }); fs.writeFileSync(path.join(racine, f), typeof t === 'string' || Buffer.isBuffer(t) ? t : JSON.stringify(t, null, 2)); },
    consigne: (c) => fs.writeFileSync(path.join(racine, 'consigne.json'), JSON.stringify(c)),
    appels: () => { try { return fs.readFileSync(path.join(racine, 'appels.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse); } catch (e) { return []; } },
    fermer: async () => { await couper(); fs.rmSync(racine, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); },
  };
}
module.exports = { ouvrir };
