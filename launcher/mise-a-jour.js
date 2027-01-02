// ══════════════════════════════════════════════════════════════════════════
//  Mise a jour depuis un zip
//
//  Le depot est prive : le launcher ne peut pas aller chercher la nouvelle
//  version lui-meme. L'auteur envoie un zip du projet, l'utilisateur le choisit
//  dans Reglages, et on remplace le PROGRAMME sans jamais toucher a ce qui
//  appartient a l'utilisateur (config, sessions, CV, regles, suivi, journaux).
// ══════════════════════════════════════════════════════════════════════════
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile, exec } = require('child_process');

// Chemins relatifs (separateur « / ») qu'une mise a jour ne doit jamais
// ecrire, meme si le zip les contient (zip fait a la main d'un dossier perso).
// Calque sur .gitignore : ce qui n'est pas publie n'est pas a remplacer.
const PROTEGES = [
  /^(config\/)?config\.json(\.bak|\.tmp)?$/i,
  /^(config\/)?auth[^/]*\.json$/i,
  /^(config\/)?regles\.txt$/i,
  /^assets\/(?!ui\/)/i,
  /\.pdf$/i,
  /\.(tmp|illisible)$/i,
  /^(output|log|profils|node_modules|node|\.git|\.claude)(\/|$)/i,
];

function estProtege(rel) {
  return PROTEGES.some((re) => re.test(rel));
}

function lancer(cmd, args, options) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { windowsHide: true, maxBuffer: 16 * 1024 * 1024, ...options }, (err, stdout, stderr) => {
      if (err) { err.message += ' ' + String(stderr || '').slice(0, 300); reject(err); } else resolve(stdout);
    });
  });
}

// tar.exe (fourni avec Windows 10/11) lit les zip ; Expand-Archive en secours.
async function extraire(zip, dest) {
  const tarWindows = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
  try {
    await lancer(fs.existsSync(tarWindows) ? tarWindows : 'tar', ['-xf', zip, '-C', dest]);
    return;
  } catch (e) {
    if (process.platform !== 'win32') throw e;
  }
  await lancer('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    'Expand-Archive -LiteralPath $args[0] -DestinationPath $args[1] -Force', zip, dest]);
}

// Le zip GitHub contient un dossier « APOST-main/ » ; un zip fait a la main
// peut ne pas en avoir. On cherche le dossier qui ressemble au projet.
function trouverRacine(dir, profondeur = 0) {
  const pkg = path.join(dir, 'package.json');
  if (fs.existsSync(pkg) && fs.existsSync(path.join(dir, 'launcher', 'launcher-server.js'))) return dir;
  if (profondeur >= 2) return null;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory() || e.name === '__MACOSX') continue;
    const r = trouverRacine(path.join(dir, e.name), profondeur + 1);
    if (r) return r;
  }
  return null;
}

function listerFichiers(dir, base = dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) listerFichiers(abs, base, acc);
    else if (e.isFile()) acc.push(path.relative(base, abs).split(path.sep).join('/'));
  }
  return acc;
}

function dependances(fichier) {
  try {
    const p = JSON.parse(fs.readFileSync(fichier, 'utf8'));
    return JSON.stringify({ d: p.dependencies || {}, o: p.optionalDependencies || {} });
  } catch (e) { return ''; }
}

function npmInstall(root) {
  const npmPortable = path.join(root, 'Node', 'npm.cmd');
  const npm = fs.existsSync(npmPortable) ? '"' + npmPortable + '"' : 'npm';
  return new Promise((resolve) => {
    exec(npm + ' install --no-audit --no-fund', { cwd: root, windowsHide: true, timeout: 10 * 60 * 1000, maxBuffer: 16 * 1024 * 1024 },
      (err, stdout, stderr) => resolve(err ? { ok: false, detail: String(stderr || err.message).slice(-400) } : { ok: true }));
  });
}

// zip : Buffer du fichier envoye. Retourne un bilan, ou leve une Error au
// message lisible par l'utilisateur.
async function appliquerMiseAJour(zip, root, options = {}) {
  if (!options.forcerDepotGit && fs.existsSync(path.join(root, '.git'))) {
    throw new Error('Tu as installé APOST avec git clone : ouvre un terminal dans son dossier et tape « git pull », puis « npm install ».');
  }
  if (!zip || zip.length < 4 || zip[0] !== 0x50 || zip[1] !== 0x4b) {
    throw new Error("Ce fichier n'est pas un zip.");
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'apost-maj-'));
  try {
    const zipChemin = path.join(tmp, 'maj.zip');
    const dest = path.join(tmp, 'x');
    fs.mkdirSync(dest);
    fs.writeFileSync(zipChemin, zip);
    try { await extraire(zipChemin, dest); }
    catch (e) { throw new Error('Impossible d\'ouvrir le zip : ' + String(e.message).slice(0, 150)); }

    const source = trouverRacine(dest);
    let nom = '';
    try { nom = JSON.parse(fs.readFileSync(path.join(source || dest, 'package.json'), 'utf8')).name; } catch (e) { /* verifie ci-dessous */ }
    if (!source || String(nom).toLowerCase() !== 'apost') {
      throw new Error("Ce zip ne contient pas le projet APOST.");
    }

    const depsAvant = dependances(path.join(root, 'package.json'));
    let ajoutes = 0, modifies = 0, inchanges = 0, proteges = 0;
    // Fichier verrouille ou disque plein au milieu : on remet tout comme avant.
    const annuler = [];
    try { for (const rel of listerFichiers(source)) {
      if (estProtege(rel)) { proteges++; continue; }
      const de = path.join(source, rel);
      const vers = path.join(root, rel);
      const neuf = fs.readFileSync(de);
      if (fs.existsSync(vers)) {
        if (Buffer.compare(fs.readFileSync(vers), neuf) === 0) { inchanges++; continue; }
        modifies++;
      } else {
        ajoutes++;
      }
      fs.mkdirSync(path.dirname(vers), { recursive: true });
      const ancien = fs.existsSync(vers) ? fs.readFileSync(vers) : null;
      annuler.push(() => (ancien ? fs.writeFileSync(vers, ancien) : fs.rmSync(vers, { force: true })));
      fs.writeFileSync(vers, neuf);
    } } catch (e) {
      for (const defaire of annuler.reverse()) { try { defaire(); } catch (_) { /* on remet le maximum */ } }
      throw e;
    }

    let npm = null;
    if (dependances(path.join(root, 'package.json')) !== depsAvant || !fs.existsSync(path.join(root, 'node_modules'))) {
      npm = options.sansNpm ? { ok: true, saute: true } : await npmInstall(root);
    }
    return { ajoutes, modifies, inchanges, proteges, npm };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

module.exports = { appliquerMiseAJour, estProtege };
