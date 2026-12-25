'use strict';
// Lecture de Suivi.csv : separateur « ; », champs entre guillemets, qui peuvent
// contenir des retours a la ligne (justification, lettre). Decouper sur « \n »
// comptait chaque ligne de lettre comme une offre de plus : 18 645 « offres »
// pour 14 061 reelles.
function analyserCsv(texte) {
  const t = String(texte || '').replace(/^\uFEFF/, '');
  const lignes = [];
  let champ = '';
  let ligne = [];
  let dansGuillemets = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (dansGuillemets) {
      if (c === '"') {
        if (t[i + 1] === '"') { champ += '"'; i++; }   // guillemet echappe
        else dansGuillemets = false;
      } else champ += c;
      continue;
    }
    if (c === '"') { dansGuillemets = true; continue; }
    if (c === ';') { ligne.push(champ); champ = ''; continue; }
    if (c === '\r') continue;
    if (c === '\n') { ligne.push(champ); lignes.push(ligne); ligne = []; champ = ''; continue; }
    champ += c;
  }
  if (champ !== '' || ligne.length) { ligne.push(champ); lignes.push(ligne); }
  return lignes.filter((l) => l.length > 1 || (l[0] || '').trim() !== '');
}
module.exports = { analyserCsv };
