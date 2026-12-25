// Le controle des chiffres commun (pages et robots) : un chiffre du CV ne doit pas
// etre signale, un chiffre invente doit l'etre.
const CHIFFRES = require('../assets/ui/chiffres.js');
const signales = (cv, texte) => CHIFFRES.douteux(texte, CHIFFRES.sources(cv)).length;
const CV = 'Taux de conversion de 1,4 % à 2,1 % en huit mois. Budget de 180 000 euros, trois prestataires, une équipe de six personnes. 22 sites, 15 clients.';
const cas = [
  ['chiffres du CV repris', 'De 1,4 % à 2,1 % en 8 mois, avec 180 000 € et 6 personnes, 22 sites pour 15 clients.', 0],
  ['milliers abrégés', 'Un budget de 180 k€.', 0],
  ['taux inventé', 'Mon profil correspond à 80 % de vos attentes.', 1],
  ['bon nombre, mauvaise unité', 'J\'ai formé 22 agents.', 1],
  ['budget inventé', 'Un budget de 250 000 €.', 1],
  ['+45 % inventé', 'J\'ai obtenu +45 % de productivité.', 1],
  ['ministères et secteurs', 'J\'ai suivi 40 ministères et 30 secteurs.', 2],
  ['nombre en lettres', 'J\'ai quinze ans d\'expérience.', 1],
  ['nombre composé', 'J\'ai vingt-cinq ans de métier.', 1],
  ['petit nombre d\'années', 'J\'ai huit ans d\'expérience.', 1],
  ['équipe du CV en lettres', 'Une équipe de six personnes.', 0],
  ['date proposée', 'Disponible à partir du 15 janvier.', 0],
  ['cent pour cent', 'Je m\'engage à cent pour cent.', 0],
  ['sigles et horaires', 'NIS2, Bac+5, rendez-vous à 14h30.', 0],
];
let rate = 0;
for (const [nom, texte, attendu] of cas) { const n = signales(CV, texte); const ok = n === attendu; if (!ok) rate++; console.log((ok ? 'ok    ' : 'RATE  ') + nom + (ok ? '' : ' : ' + n + ' au lieu de ' + attendu)); }
process.exit(rate ? 1 : 0);
