const { verifierLettre, sourcesDuPrompt } = require('./lettre-sure');
const REGLES = 'BAREME\n1. Metier (30 points)\nPenalite de 30 % si le poste est loin.\nPRETENTIONS : 45 000 euros brut annuel\nCV DE REFERENCE : CAMILLE EXEMPLE\nCheffe de projet, Maison Brume, 2022 à aujourd\'hui\nChef de projet web, Pixel, 2019 à 2022\n- Conversion de 1,4 % à 2,1 % en huit mois, équipe de six personnes';
const S = sourcesDuPrompt('ANNONCE : budget de 150 000 €, équipe de 12 personnes.\n' + REGLES, REGLES, 2026);
const id = { nom: 'Camille Exemple', telephone: '06 00 00 00 00', email: 'camille@exemple.fr' };
let ko = 0;
const t = (nom, lettre, garde, retire) => {
  const r = verifierLettre(lettre, S, id);
  const ok = garde.every((g) => r.texte.includes(g)) && retire.every((x) => !r.texte.includes(x)) && (retire.length > 0) === (r.retires.length > 0);
  if (!ok) ko++;
  console.log((ok ? 'ok    ' : 'RATE  ') + nom + (ok ? '' : ' -> ' + JSON.stringify(r)));
};
t('faits du CV gardés', 'J\'ai porté la conversion de 1,4 % à 2,1 % en 8 mois avec 6 personnes.', ['2,1 %'], []);
t('chiffre de l\'annonce gardé', 'Votre budget de 150 000 € et vos 12 personnes me parlent.', ['150 000'], []);
t('durées calculées gardées', 'Depuis 4 ans chez Maison Brume, après 3 ans en agence, soit 7 ans de métier.', ['7 ans'], []);
t('prétentions gardées', 'Je vise 45 000 € brut annuel.', ['45 000'], []);
t('pourcentage inventé retiré', 'J\'ai refondu le site. J\'ai réduit les délais de 30 % des ETP. Je suis disponible.', ['refondu', 'disponible'], ['30 %']);
t('coordonnées fictives retirées', 'Bonjour,\nJe pilote des sites.\nJean Dupont\n06 12 34 56 78 | jean.dupont@email.com', ['pilote'], ['Dupont', '34 56']);
t('certification inventée retirée', 'Je pilote des sites. Je suis certifié PMP et CISSP.', ['pilote'], ['PMP']);
t('vraies coordonnées gardées', 'Camille Exemple\n06 00 00 00 00 | camille@exemple.fr', ['06 00', 'camille@'], []);
t('crochets retirés', 'Je pilote des sites. Je connais [nom de l\'outil].', ['pilote'], ['[']);
{ // branche dans le noyau : le JSON d'un robot ressort nettoye
  const v = require('./noyau').lettreSure(JSON.stringify({ score: 90, lettre_motivation: 'Je pilote des sites. Gain de 87,5 % prouvé.' }), 'Chef de projet');
  const ok = v && !/87,5/.test(v.json) && JSON.parse(v.json).score === 90;
  if (!ok) ko++;
  console.log((ok ? 'ok    ' : 'RATE  ') + 'réponse d\'un robot nettoyée');
}
{ // lettre rendue en objet par le modele
  const v = require('./noyau').lettreSure(JSON.stringify({ lettre_motivation: { objet: 'Candidature', corps: ['Je pilote des sites.', 'Je suis disponible.'] } }), 'x');
  const ok = v && JSON.parse(v.json).lettre_motivation === 'Je pilote des sites.\n\nJe suis disponible.';
  if (!ok) ko++;
  console.log((ok ? 'ok    ' : 'RATE  ') + 'lettre rendue en objet remise en texte');
}
process.exit(ko ? 1 : 0);
