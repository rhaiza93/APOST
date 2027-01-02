'use strict';
const { OCCUPE } = require('./fichiers');
// Lecture de Suivi.csv : separateur « ; », champs entre guillemets, qui peuvent
// contenir des retours a la ligne (justification, lettre). Decouper sur « \n »
// comptait chaque ligne de lettre comme une offre de plus : 18 645 « offres »
// pour 14 061 reelles.
// Le texte est saute de separateur en separateur : lettre par lettre, un suivi
// de 5 000 offres demandait plus de 100 ms a chaque lecture.
function analyserCsv(texte) {
  const t = String(texte || '').replace(/^\uFEFF/, '');
  const lignes = [];
  const borne = /[";\r\n]/g;
  let champ = '';
  let ligne = [];
  let i = 0;
  const finir = () => { ligne.push(champ); champ = ''; };
  while (i < t.length) {
    borne.lastIndex = i;
    const m = borne.exec(t);
    if (!m) { champ += t.slice(i); break; }
    if (m.index > i) champ += t.slice(i, m.index);
    i = m.index + 1;
    const c = m[0];
    if (c === ';') finir();
    else if (c === '\n') { finir(); lignes.push(ligne); ligne = []; }
    else if (c === '"') {
      for (;;) {                                           // jusqu'au guillemet fermant
        const f = t.indexOf('"', i);
        if (f < 0) { champ += t.slice(i); i = t.length; break; }
        champ += t.slice(i, f);
        i = f + 1;
        if (t[i] !== '"') break;
        champ += '"'; i++;                                  // guillemet echappe
      }
    }
  }
  if (champ !== '' || ligne.length) { finir(); lignes.push(ligne); }
  return lignes.filter((l) => l.length > 1 || (l[0] || '').trim() !== '');
}

// Le meme suivi est relu par chaque page et chaque compteur du launcher : on
// garde la derniere lecture tant que le fichier n'a pas change. Ne pas modifier
// les lignes rendues.
const _lus = new Map();
function lireSuivi(chemin) {
  const s = require('fs').statSync(chemin, { bigint: true });
  const version = s.mtimeNs + '|' + s.size, deja = _lus.get(chemin);
  if (deja && deja.version === version) return deja.lignes;
  let texte;
  try { texte = require('fs').readFileSync(chemin, 'utf-8'); } catch (e) {
    // Affiche tel quel par les pages : une phrase, pas « EBUSY » et un chemin du PC.
    if (!OCCUPE.test(e.code)) throw e;
    throw Object.assign(new Error('Suivi.csv est occupé : ferme-le s\'il est ouvert dans Excel, puis réessaie.'), { code: e.code });
  }
  const lignes = analyserCsv(texte);
  _lus.clear(); _lus.set(chemin, { version, lignes });
  return lignes;
}
module.exports = { analyserCsv, lireSuivi };
