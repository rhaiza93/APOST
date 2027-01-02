'use strict';
// ─────────────────────────────────────────────────────────────────────────────
//  Ecriture et lecture sures des petits fichiers (reglages, sessions, suivis).
// ─────────────────────────────────────────────────────────────────────────────
const fs = require('fs');
const path = require('path');

// Pause sans rendre la main : uniquement entre deux essais d'un fichier occupe.
const patienter = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
// Antivirus, sauvegarde ou remplacement en cours : libre en quelques dizaines de ms.
const OCCUPE = /^(EPERM|EBUSY|EACCES)$/;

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
      if (essai < 4 && OCCUPE.test(e.code)) { patienter(40 * (essai + 1)); continue; }
      // Toujours tenu par un autre programme : on ecrit dessus plutot que perdre.
      try { ecrireEtForcer(chemin, contenu); } finally { effacer(); }
      return;
    }
  }
}

// Lit un JSON. Absent : la valeur par defaut. Occupe : on reessaie, puis on
// refuse. Abime : il est d'abord copie a cote. Rendre la valeur par defaut dans
// ces deux cas ferait ecraser le contenu par une liste vide au prochain
// enregistrement.
function lireJson(chemin, defaut) {
  let texte;
  for (let essai = 0; texte === undefined; essai++) {
    try { texte = fs.readFileSync(chemin, 'utf-8'); } catch (e) {
      if (!OCCUPE.test(e.code)) return defaut;
      if (essai >= 5) throw new Error(path.basename(chemin) + ' est occupé par un autre programme. Réessaie dans un instant.');
      patienter(50 * (essai + 1));
    }
  }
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

module.exports = { ecrireFichier, lireJson, patienter, forcer, OCCUPE };
