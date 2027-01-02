// ─────────────────────────────────────────────────────────────────────────────
//  Demarrage d'APOST : verifie, installe ce qui manque, lance le launcher.
//  Seuls des modules integres a Node avant l'etape « Modules » : au premier
//  lancement, node_modules n'existe pas encore.
// ─────────────────────────────────────────────────────────────────────────────
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const cli = require('../config/cli');

const ROOT = path.resolve(__dirname, '..');
const LOG = path.join(ROOT, 'log', 'installation.log');
const { C, peindre } = cli;

// Lance un programme sans rien afficher : tout va dans log/installation.log.
function executer(cmd, args, surTexte, options = {}) {
  return new Promise((resolve) => {
    let fin = '';
    const p = spawn(cmd, args, { cwd: ROOT, windowsHide: true, ...options });
    const lire = (d) => {
      const t = cli.sansCouleur(d.toString());
      fin = (fin + t).slice(-3000);
      try { fs.appendFileSync(LOG, t); } catch (e) { /* journal facultatif */ }
      if (surTexte) surTexte(t);
    };
    p.stdout.on('data', lire); p.stderr.on('data', lire);
    p.on('error', (e) => resolve({ ok: false, fin: e.message }));
    p.on('close', (c) => resolve({ ok: c === 0, fin }));
  });
}

function modulesManquants() {
  const deps = Object.keys(JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).dependencies || {});
  return { total: deps.length, manquants: deps.filter((d) => !fs.existsSync(path.join(ROOT, 'node_modules', d, 'package.json'))) };
}

function arreter(titre, conseils, fin) {
  console.log('\n  ' + peindre(C.gras + C.rouge, titre) + '\n');
  conseils.forEach((c, i) => console.log('  ' + peindre(C.bleu, (i + 1) + '.') + ' ' + c));
  // La cause, pas la pile : npm la donne sur ses lignes « code » et « request to ».
  const lignes = String(fin || '').split('\n').map((l) => l.trim().replace(/^npm (error|ERR!)\s*/, '')).filter(Boolean);
  const causes = [...new Set(lignes.filter((l) => /^code E|request to|ENOSPC|EPERM|EACCES|reconnu|recognized/.test(l)))].slice(0, 2);
  const utile = causes.length ? causes : lignes.slice(-2);
  if (utile.length) console.log('\n' + utile.map((l) => '  ' + peindre(C.gris, l.slice(0, 96))).join('\n'));
  console.log('\n  ' + peindre(C.gris, 'Détail complet : log/installation.log') + '\n');
  process.exit(1);
}

async function modules() {
  const { total, manquants } = modulesManquants();
  const e = cli.etape('Modules');
  if (!manquants.length) return e.ok(total + ' prêts');
  e.avancer(null, 'téléchargement');
  // Le npm livre avec CE Node : un Node embarque ne figure pas dans le PATH.
  const npmCli = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
  const args = ['install', '--no-audit', '--no-fund', '--loglevel=error'];
  const r = fs.existsSync(npmCli)
    ? await executer(process.execPath, [npmCli, ...args])
    : await executer('npm ' + args.join(' '), [], null, { shell: true });
  if (!r.ok || modulesManquants().manquants.length) {
    e.echec('installation interrompue');
    if (/reconnu|not recognized|ENOENT.*npm/i.test(r.fin)) arreter('npm est introuvable.', ['Installe Node.js (version LTS) depuis https://nodejs.org', 'Relance APOST.'], r.fin);
    arreter('Les modules n’ont pas pu être installés.', ['Vérifie ta connexion internet.', 'Ferme cette fenêtre et relance APOST : l’installation reprend toute seule.'], r.fin);
  }
  e.ok(total + ' installés');
}

// Chromium ne sert que si ni Edge ni Chrome n'est installe : son echec
// n'empeche pas de demarrer.
async function navigateur() {
  const e = cli.etape('Navigateur de secours');
  // Playwright pose ce temoin une fois Chromium entierement installe. Le lire
  // evite de charger Playwright (un tiers de seconde) a chaque demarrage.
  const dejaInstalle = () => {
    try {
      if (process.platform !== 'win32' || process.env.PLAYWRIGHT_BROWSERS_PATH) return false;
      const { revision } = JSON.parse(fs.readFileSync(path.join(ROOT, 'node_modules', 'playwright-core', 'browsers.json'), 'utf8')).browsers.find((b) => b.name === 'chromium');
      const dossier = path.join(process.env.LOCALAPPDATA, 'ms-playwright', 'chromium-' + revision);
      return fs.existsSync(path.join(dossier, 'INSTALLATION_COMPLETE')) && fs.existsSync(path.join(dossier, 'chrome-win64', 'chrome.exe'));
    } catch (err) { return false; }
  };
  const present = () => { try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (err) { return false; } };
  if (dejaInstalle() || present()) return e.ok('Chromium prêt');
  e.avancer(null, 'téléchargement');
  const r = await executer(process.execPath, [path.join(ROOT, 'node_modules', 'playwright', 'cli.js'), 'install', 'chromium'], (t) => {
    const m = [...t.matchAll(/(\d+)% of ([\d.]+) MiB/g)].pop();
    if (m) e.avancer(m[1] / 100, 'sur ' + Math.round(m[2]) + ' Mo');
  });
  if (r.ok && present()) return e.ok('Chromium installé');
  e.attention('non installé : Edge ou Chrome suffira');
}

function reglages() {
  const e = cli.etape('Réglages');
  const cible = path.join(ROOT, 'config', 'config.json'), modele = path.join(ROOT, 'config', 'config.example.json');
  fs.mkdirSync(path.join(ROOT, 'output'), { recursive: true });
  if (fs.existsSync(cible)) return e.ok('chargés');
  if (fs.existsSync(modele)) fs.copyFileSync(modele, cible);
  e.ok('créés, à remplir dans la page qui va s’ouvrir');
}

(async () => {
  cli.titreFenetre('APOST');
  if (cli.TTY) process.stdout.write('\x1b[2J\x1b[H');
  let premiere = true;
  try { premiere = !fs.existsSync(path.join(ROOT, 'config', 'config.json')) || modulesManquants().manquants.length > 0; } catch (e) { /* signale plus bas */ }
  cli.enteteLauncher(premiere ? 'Installation : quelques minutes, une seule fois.' : 'Ta recherche d’emploi, postée pour toi.');
  const [maj, min] = process.versions.node.split('.').map(Number);
  if (!(maj > 22 || (maj === 22 && min >= 3) || (maj === 20 && min >= 16))) { // exige par la lecture du CV
    arreter('Node.js ' + process.versions.node + ' est trop ancien.', ['Installe la version LTS depuis https://nodejs.org', 'Relance APOST.']);
  }
  try { fs.mkdirSync(path.dirname(LOG), { recursive: true }); fs.writeFileSync(LOG, 'Démarrage ' + new Date().toISOString() + '\n'); } catch (e) { /* facultatif */ }
  await modules();
  await navigateur();
  reglages();
  require('./launcher-server');
})().catch((e) => arreter('APOST n’a pas pu démarrer.', ['Relance APOST.', 'Si ça recommence, envoie le fichier log/installation.log.'], e.stack || e.message));
