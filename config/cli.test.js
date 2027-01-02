// node config/cli.test.js : affichage des fenetres noires et bilan mesure.
process.env.APOST_SANS_LOG = '1'; process.env.APOST_SANS_FILET = '1'; process.env.APOST_TTY = '0'; process.env.NO_COLOR = '1';
const assert = require('assert');
const fs = require('fs'), os = require('os'), path = require('path');
const cli = require('./cli');
const { mesurerPassage, classer } = require('./bilan');
const noyau = require('./noyau');

const capter = (f) => {
  const l = [], g = console.log, e = console.error;
  console.log = console.error = (x) => l.push(String(x));
  try { f(); } finally { console.log = g; console.error = e; }
  return l.join('\n');
};

// messages
assert.strictEqual(cli.nettoyer('  [ID 12] 3 offre(s) collectee(s)'), '3 offres collectées');
assert.strictEqual(cli.nettoyer('1 offre(s) trouvee(s)'), '1 offre trouvée');
assert.strictEqual(cli.nettoyer('locator.click: Timeout 30000ms exceeded.\nCall log:\n  - waiting'), 'La page n’a pas répondu en 30 s');
assert.ok(/fenêtre du navigateur a été fermée/.test(cli.nettoyer('page.goto: Target page, context or browser has been closed')));

// ecran : filets supprimes, score lisible, envoi mis en avant, bilan retenu
const ecran = cli.ecranRobot('Essai', null);
const vu = capter(() => {
  ecran.dire('info', '------------------'); ecran.dire('info', '  [ID 4] Score : 93% : postuler');
  ecran.titre('  >>> CANDIDATURE RÉALISÉE pour le poste : RSSI <<<');
  ecran.titre('────── Bilan Essai ──────'); ecran.dire('info', 'Offres analysees   : 8421');
});
assert.ok(!/-----/.test(vu) && /93\/100 {2}postuler/.test(vu) && /Candidature envoyée {2}RSSI/.test(vu) && !/8421/.test(vu), vu);
assert.ok(!/\x1b/.test(vu), 'aucune sequence de couleur hors terminal');

// bilan mesure dans le suivi : bonne plateforme, bon moment, deux formats de date
assert.deepStrictEqual(['Envoyée', 'Oui', 'Externe', 'Échec', 'Non compatible', 'Plafond quotidien atteint', 'À faire manuellement (lettre absente)'].map(classer), ['envoyees', 'envoyees', 'aLaMain', 'echecs', 'sousSeuil', 'aLaMain', 'aLaMain']);
const csv = path.join(os.tmpdir(), 'apost-bilan-' + process.pid + '.csv');
fs.writeFileSync(csv, 'Source;date_scrap;candidature\nApec;2026-12-25 10:00;Envoyée\nApec;2026-12-25 12:01;Envoyée\nApec;25/12/2026 12:05;Externe\nIndeed;2026-12-25 12:05;Oui\n');
assert.deepStrictEqual(mesurerPassage(csv, 'Apec', new Date(2026, 11, 25, 12, 0)).slice(0, 3), [['Candidatures envoyées', 1], ['Offres lues', 2], ['À faire à la main', 1]]);
fs.unlinkSync(csv);

// plafond du jour : un envoi d'aujourd'hui compte, quel que soit le format de date
const { envoyeesAujourdhui } = require('./bilan');
const p2 = (x) => String(x).padStart(2, '0'), a = new Date();
fs.writeFileSync(csv, 'Source;date_scrap;candidature\nIndeed;' + p2(a.getDate()) + '/' + p2(a.getMonth() + 1) + '/' + a.getFullYear() + ' 12:00;Envoyée\nIndeed;'
  + a.getFullYear() + '-' + p2(a.getMonth() + 1) + '-' + p2(a.getDate()) + ' 12:00;Envoyée\nIndeed;2020-01-01 12:00;Envoyée\nLinkedin;01/01/2020 12:00;Envoyée\n');
assert.strictEqual(envoyeesAujourdhui(csv, 'Indeed'), 2);
assert.strictEqual(envoyeesAujourdhui(csv, 'LinkedIn'), 0);
fs.unlinkSync(csv);

// IA en panne ou hors sujet : on n'invente jamais de reponse a un recruteur
(async () => {
  const panne = { contexte: 'cv', appel: async () => { throw new Error('panne'); } };
  await assert.rejects(noyau.choisirOuArreter('Permis ?', ['Oui', 'Non'], panne), /non envoyée/);
  await assert.rejects(noyau.posteActuel({ contexte: 'cv sans employeur', appel: async () => '{"poste":"Chef","employeur":"Inventée SA"}' }), /non envoyée/);
  assert.deepStrictEqual(await noyau.posteActuel({ contexte: 'Chef chez Dupont & Fils', appel: async () => '{"poste":"Chef","employeur":"Dupont & Fils"}' }), { poste: 'Chef', employeur: 'Dupont & Fils' });
  console.log('cli : ok');
})().catch((e) => { console.error(e); process.exit(1); });

// navigateur ferme : arret apres trois annonces de suite, pas pour un incident isole
capter(() => {
  const j = noyau.creerJournal('Essai');
  const p = noyau.creerProgression(j); p.prevoir(50);
  const rate = () => { p.suivante('x'); j.logErr('page.goto: Target page, context or browser has been closed'); };
  rate(); rate(); p.suivante('ok'); rate(); rate(); rate();
  assert.throws(() => p.suivante('y'), /passage arrêté/);
});
process.removeAllListeners('exit');
