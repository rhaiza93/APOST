// Etat des robots, relances et resume apres un passage programme.
const fs = require('fs'), os = require('os'), path = require('path');
const E = require('./etats'), R = require('./relances'), P = require('./prevenir');
let ok = 0, ko = 0;
const t = (nom, vrai, vu) => { if (vrai) ok++; else { ko++; console.log('  ECHEC ' + nom + (vu === undefined ? '' : ' : ' + JSON.stringify(vu))); } };

(async () => {
  // ── Etats ──
  const h = '2026-12-26T10:00:00.000Z', base = { debut: h, fin: h, code: 0, lues: 0, envoyees: 0, erreurs: 0 };
  const g = (e, o) => (E.verdict(e, o) || {}).genre;
  t('jamais lance', E.verdict(undefined) === null);
  t('sans nouvelle offre = reussi', g(base) === 'ok');
  t('offres lues malgre des erreurs = reussi', g({ ...base, lues: 12, erreurs: 3 }) === 'ok');
  t('erreurs et rien lu = panne', g({ ...base, erreurs: 1 }) === 'panne');
  t('code de sortie = panne', g({ ...base, code: 1, lues: 4 }) === 'panne');
  t('connexion refusee = panne', g({ ...base, connexionRefusee: true }) === 'panne');
  t('fenetre fermee = interrompu', g({ ...base, fenetreFermee: true, erreurs: 3 }) === 'interrompu');
  const midi = new Date('2026-12-26T12:00:00Z').getTime();
  t('robot vivant = en cours', g({ debut: h, pid: 5 }, { enVie: () => true, maintenant: midi }) === 'encours');
  t('robot mort sans fin = interrompu', g({ debut: h, pid: 5 }, { enVie: () => false, maintenant: midi }) === 'interrompu');
  t('pid recycle apres 12 h', g({ debut: h, pid: 5 }, { enVie: () => true, maintenant: midi + 864e5 }) === 'interrompu');
  t('refus lu', E.lireConnexion('Connexion Apec impossible : verifie l\'identifiant', false) === true);
  t('attente manuelle ignoree', E.lireConnexion('Connexion automatique impossible. Termine-la a la main', false) === false);
  t('reprise lue', E.lireConnexion('  Connexion reussie, session sauvegardee.', true) === false);
  t('message neutre', E.lireConnexion('Page 2 : 12 offres', true) === true);
  t('identifiants', E.idRobot('Freelance.com') === 'freelancecom' && E.idSource('Welcome To Jungle') === 'wttj' && E.idSource('LaSecuRecrute') === 'lasecu' && E.idSource('Les Jeudis') === 'lesjeudis');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apost-'));
  E.noter('LaSecu', base, dir); fs.writeFileSync(path.join(dir, 'apec.json'), '{abime');
  t('ecrit puis relu, fichier abime ignore', JSON.stringify(E.lireTous(dir)) === JSON.stringify({ lasecu: base }), E.lireTous(dir));
  fs.rmSync(dir, { recursive: true, force: true });

  // ── Relances ──
  const maintenant = new Date(2026, 11, 26, 9);
  const o = (lien, date, plus) => ({ lien, date, nom: 'Chef de projet', employeur: 'Néoflore', score: 80, ...plus });
  const liste = (envoyees, plus) => R.aRelancer({ envoyees, maintenant, ...plus }).map((x) => x.lien);
  t('bornes 10 et 45 jours', liste([o('a', '2026-12-17 10:00'), o('b', '2026-12-16 23:00'), o('c', '11/11/2026 08:00'), o('d', '10/11/2026')]).sort().join() === 'b,c');
  t('date illisible ecartee', !liste([o('a', '')]).length);
  t('refus recu = pas de relance', !liste([o('a', '2026-12-10')], { reponses: [{ lien: 'a', type: 'refus' }] }).length);
  t('accuse de reception = relance possible', liste([o('a', '2026-12-10')], { reponses: [{ lien: 'a', type: 'accuse_reception' }] }).length === 1);
  t('meme poste, meme employeur', !liste([o('a', '2026-12-10')], { entretiens: [{ entreprise: 'NEOFLORE', poste: 'chef de projet' }] }).length);
  t('autre poste chez le meme employeur', liste([o('a', '2026-12-10')], { entretiens: [{ entreprise: 'Néoflore', poste: 'Comptable' }] }).length === 1);
  t('deja traitee', !liste([o('a', '2026-12-10')], { traitees: [{ lien: 'a' }] }).length);
  t('doublon', liste([o('a', '2026-12-10'), o('a', '2026-12-09')]).length === 1);
  t('meilleure note d\'abord', liste([o('a', '2026-12-10', { score: 70 }), o('b', '2026-12-10', { score: 90 })]).join() === 'b,a');
  const m = R.message(o('a', '2026-12-01'), 'Camille Moreau');
  t('message', /le 1 décembre au poste « Chef de projet » chez Néoflore/.test(m) && /Camille Moreau$/.test(m), m);
  t('message sans employeur ni nom', !/chez|undefined|null/.test(R.message({ nom: 'X', date: '' }, '')));

  // ── Resume ──
  const e = { script: 'apec', codeSortie: 0, analysees: 22, envoyees: 5, manuelles: 1, echecs: 0 };
  t('resume', JSON.stringify(P.resumer(e)) === JSON.stringify({ titre: 'Apec : 5 candidatures envoyées', texte: '22 offres lues, 1 à finir à la main.' }), P.resumer(e));
  t('rien de nouveau', /rien de nouveau/.test(P.resumer({ ...e, analysees: 0 }).titre));
  t('panne annoncee', /raté/.test(P.resumer(e, { genre: 'panne', detail: 'x' }).titre) && /raté/.test(P.resumer({ ...e, codeSortie: 1 }).titre));
  const partis = [], transport = { sendMail: async (x) => partis.push(x) }, montrer = async () => true;
  const gmail = { email: 'camille@example.fr', appPassword: 'x' };
  let f = await P.prevenir(e, null, { gmail }, { transport, montrer });
  t('par defaut : notification seule', f.bulle && !f.mail && !partis.length);
  f = await P.prevenir(e, null, { gmail, prevenir: { bulle: false, mail: true } }, { transport, montrer });
  t('e-mail a soi-meme', !f.bulle && f.mail && partis[0].to === gmail.email && partis[0].from === gmail.email);
  f = await P.prevenir(e, null, { prevenir: { mail: true } }, { transport, montrer });
  t('sans Gmail : pas d\'e-mail, pas d\'erreur', !f.mail && partis.length === 1);

  console.log(ok + ' reussis, ' + ko + ' echoues.');
  process.exit(ko ? 1 : 0);
})();
