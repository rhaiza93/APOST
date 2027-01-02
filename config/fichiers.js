'use strict';
// ─────────────────────────────────────────────────────────────────────────────
//  Ecriture et lecture sures des petits fichiers (reglages, sessions, suivis).
// ─────────────────────────────────────────────────────────────────────────────
const fs = require('fs');
const path = require('path');

// Pause sans rendre la main : uniquement entre deux essais d'un fichier occupe.
const patienter = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// fsync : sans lui, une coupure de courant laissait le bon nom sur un fichier
// vide, Windows ecrivant le contenu plus tard.
function forcer(fd) { try { fs.fsyncSync(fd); } catch (e) { /* disque reseau sans fsync */ } }
function ecrireEtForcer(chemin, contenu) {
  const fd = fs.openSync(chemin, 'w');
  try { fs.writeFileSync(fd, contenu, 'utf-8'); forcer(fd); } finally { fs.closeSync(fd); }
}

// Ecrire a cote puis remplacer : une coupure en pleine ecriture laissait un
// fichier tronque (session perdue, historique illisible).
function ecrireFichier(chemin, contenu) {
  const tmp = chemin + '.' + process.pid + '.tmp';
  const effacer = () => { try { fs.unlinkSync(tmp); } catch (e) { /* deja parti */ } };
  try { ecrireEtForcer(tmp, contenu); } catch (e) { effacer(); throw e; }
  for (let essai = 0; ; essai++) {
    try { fs.renameSync(tmp, chemin); return; } catch (e) {
      // Antivirus ou lecture en cours : le fichier se libere en quelques dizaines de ms.
      if (essai < 4 && /^(EPERM|EBUSY|EACCES)$/.test(e.code)) { patienter(40 * (essai + 1)); continue; }
      // Toujours tenu par un autre programme : on ecrit dessus plutot que perdre.
      try { ecrireEtForcer(chemin, contenu); } finally { effacer(); }
      return;
    }
  }
}

// Lit un JSON. Absent : la valeur par defaut. Abime : il est d'abord copie a
// cote, car l'enregistrement suivant l'ecraserait par une liste vide.
function lireJson(chemin, defaut) {
  let texte;
  try { texte = fs.readFileSync(chemin, 'utf-8'); } catch (e) { return defaut; }
  try { return JSON.parse(texte.replace(/^\uFEFF/, '')); } catch (e) {
    const copie = chemin + '.illisible';
    try {
      if (texte.trim() && !(fs.existsSync(copie) && fs.readFileSync(copie, 'utf-8') === texte)) {
        fs.writeFileSync(copie, texte, 'utf-8');
        console.error('  ' + path.basename(chemin) + ' est illisible : une copie est gardee dans ' + path.basename(copie) + '.');
      }
    } catch (_) { /* copie impossible : on continue sans */ }
    return defaut;
  }
}

module.exports = { ecrireFichier, lireJson, patienter, forcer };
