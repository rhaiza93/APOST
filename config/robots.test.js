// Regles communes aux robots, verifiees sur chacun : note lue, lettre redemandee,
// dates, echappement du suivi. Ni reseau, ni navigateur.
const fs = require('fs'), path = require('path');
const { chargerRobot, ROOT } = require('./qa/banc');
const { analyserCsv } = require('./csv');
const N = require('./noyau');
let ok = 0, ko = 0;
const t = (nom, vrai, vu) => { if (vrai) ok++; else { ko++; console.log('  ECHEC ' + nom + (vu === undefined ? '' : ' : ' + JSON.stringify(vu))); } };

const CANDIDATS = ['Apec', 'FranceTravail', 'FreelanceCom', 'Freework', 'HelloWork', 'Indeed', 'Kicklox', 'LaSecuRecrute', 'LeHibou', 'LesJeudis', 'Linkedin', 'Meteojob', 'ServicePublic', 'WTTJ'];
const CHAMP = { Apec: 'message', Kicklox: 'message', Meteojob: 'message', FreelanceCom: 'lettre', HelloWork: 'lettre', LesJeudis: 'lettre' };
const info = { nom: 'Chef de projet', employeur: 'Néoflore', lieu: 'Lyon', description: 'Piloter des projets.' };

(async () => {
  for (const [v, attendu] of [[85, 85], ['85', 85], ['85/100', 85], ['85 %', 85], ['72,6', 73], [0, 0], [100, 100], [null, null], [undefined, null], ['', null], ['bon', null], [140, null], [-5, null], ['8/10', null]]) {
    t('note ' + JSON.stringify(v), N.lireNote(v) === attendu, N.lireNote(v));
  }
  const secours = N.parseJsonIA('{"score": 88, "justification": "ok", "lettre_motivation": "Bonjour", "decision": "oui", "x": "coupe ici');
  t('reponse coupee : la lettre complete est gardee', secours.lettre_motivation === 'Bonjour' && secours.score === 88, secours);

  for (const nom of CANDIDATS) {
    const champ = CHAMP[nom] || 'lettre_motivation';
    const noter = async (...reponses) => {
      const appels = [];
      const r = chargerRobot(nom, { ia: async (p) => { appels.push(p); return JSON.stringify(reponses[Math.min(appels.length, reponses.length) - 1]); } });
      const arg = ['FreelanceCom', 'HelloWork'].includes(nom) ? 'Titre : Chef de projet' : info;
      const res = await r('scorerOffre')(arg, 'REGLES').catch((e) => ({ erreur: e.message }));
      return { res, appels };
    };
    let x = await noter({ score: '85/100', justification: 'j', [champ]: 'Bonjour,' });
    t(nom + ' : « 85/100 » vaut 85', x.res.score === 85 && x.res[champ] === 'Bonjour,' && x.appels.length === 1, x.res);
    x = await noter({ justification: 'sans note' });
    t(nom + ' : note absente = erreur, pas zero', /sans note/.test(x.res.erreur || ''), x.res);
    x = await noter({ score: 90, [champ]: '' }, { [champ]: 'Bonjour, voici.' });
    t(nom + ' : lettre oubliee redemandee une fois', x.res[champ] === 'Bonjour, voici.' && x.appels.length === 2, x.res);
    x = await noter({ score: 90, [champ]: '' });
    t(nom + ' : toujours vide = une seule relance', x.res[champ] === '' && x.appels.length === 2, x);
    x = await noter({ score: 20 });
    t(nom + ' : sous le seuil, pas de relance', x.res.score === 20 && x.appels.length === 1, x.res);
  }

  // Une date sans heure, ou en heure UTC, faisait compter zero offre au passage.
  for (const nom of CANDIDATS) {
    const s = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'Apost_' + nom + '.js'), 'utf8');
    const dates = [...s.matchAll(/^.*\bdate_scrap: ?(.*?),/gm)].map((m) => m[1]);
    t(nom + ' : date et heure locales dans le suivi', dates.length && dates.every((d) => /^formatDateHeure\(/.test(d)), dates);
    const d = chargerRobot(nom)('formatDateHeure')(new Date(2026, 11, 26, 0, 5));
    t(nom + ' : format', /^(2026-12-26|26\/12\/2026) 00:05$/.test(d), d);
    t(nom + ' : les erreurs passent par logErr', !/C\.r ?\+ ?'(?!Echec)/.test(s));
  }

  // LinkedIn : un nombre fidele, ou l'offre est rendue a la main.
  const li = chargerRobot('Linkedin')('normaliserReponse');
  const nb = (r, libelle = 'Combien d\'années d\'expérience ?', c = {}) => { try { return li(r, { numerique: true, min: '', max: '', maxLength: null, ...c }, libelle); } catch (e) { return 'MAIN'; } };
  for (const [r, attendu] of [['7', '7'], ['depuis 2019, soit 7 ans', '7'], ['7 ans et 3 mois', '7'], ['45 000', '45000'], ['45 000 à 50 000 €', '50000'], ['45-50 k€', '50000'], ['entre 400 et 500', '500'], ['7,5', '7.5'], ['Non', '0'], ['Aucune', '0'], ['À négocier', 'MAIN'], ['', 'MAIN'], [undefined, 'MAIN']]) t('LinkedIn nombre « ' + r + ' »', nb(r) === attendu, nb(r));
  t('LinkedIn : hors bornes, rien n\'est gonfle', nb('0', undefined, { min: '1' }) === 'MAIN');
  const phrase = 'J\'ai piloté 12 projets depuis 2018.';
  t('LinkedIn : une phrase reste une phrase', nb(phrase, 'Décrivez votre expérience', { numerique: false }) === phrase, nb(phrase, 'Décrivez votre expérience', { numerique: false }));

  // Kicklox : deux options au meme debut.
  const options = ['Je suis disponible immédiatement', 'Je suis disponible dans 1 mois', 'Je suis disponible dans 3 mois'];
  const kx = chargerRobot('Kicklox', { ia: async () => JSON.stringify({ choix: options[2] + '.' }) });
  t('Kicklox : la bonne option', await kx('choisirOption')('Disponibilité ?', options, 'REGLES', '-') === 2);

  // Aucun robot ne choisit une option au hasard.
  for (const nom of CANDIDATS) t(nom + ' : pas de premiere option par defaut', !/selectOption\(\{ ?index: ?1 ?\}\)/.test(fs.readFileSync(path.join(__dirname, '..', 'scripts', 'Apost_' + nom + '.js'), 'utf8')));

  // Kicklox : « Nombre de jours » recevait le tarif, et une date de naissance la date du jour.
  {
    const champs = [['Nombre de jours par semaine', 'number'], ['Date de naissance', 'date'], ['Tarif journalier', 'text']].map(([libelle, type], i) => ({ i, libelle, nom: '', type, visible: true, valeur: '' }));
    const r = chargerRobot('Kicklox', { ia: async () => '{"reponse":"5"}', config: { kicklox: { tjmPropose: '520' } } }), saisies = [];
    const inventaire = { fichiers: [], zones: [], editeurs: [], cases: [], radios: [], listes: [], textes: champs };
    r('(v) => { inventaireModale = async () => v; }')(new Proxy(inventaire, { get: (o, k) => (k === 'then' ? undefined : o[k] || []) }));
    const vide = { count: async () => 0, nth: (i) => ({ fill: async (v) => { saisies[i] = v; } }), first: () => vide, last: () => vide, filter: () => vide, locator: () => vide };
    await r('remplirModale')({ waitForTimeout: async () => {} }, { locator: () => vide }, { nom: 'x' }, '', 'REGLES');
    t('Kicklox : chaque champ sa reponse', saisies[0] === '5' && saisies[1] === undefined && saisies[2] === '520', saisies);
  }

  // Releve des reponses et rapport, sur un suivi fictif dans un dossier a part.
  {
    const os = require('os'), { execFileSync } = require('child_process');
    const racine = path.join(__dirname, '..'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apost-'));
    for (const d of ['config', 'scripts', path.join('assets', 'ui', 'chiffres.js')]) fs.cpSync(path.join(racine, d), path.join(dir, d), { recursive: true, filter: (x) => !/config\.json|auth[^\\/]*\.json$|Regles\.txt$/.test(x) });
    fs.copyFileSync(path.join(__dirname, 'config.example.json'), path.join(dir, 'config', 'config.json'));
    const H = ['Source', 'ID_offre', 'Lien offre', 'date_scrap', 'TJM', 'lieu', 'duree', 'nom', 'Employeur', 'score', 'justification', 'lettre_motivation', 'etat_traitement', 'candidature'];
    const suivi = path.join(dir, 'output', 'Suivi.csv');
    const offre = (n, candidature, plus) => N.ecrireLigneCsv(suivi, H, { Source: 'Apec', 'Lien offre': 'https://ex.fr/' + n, date_scrap: '2026-12-01 10:00', nom: 'Poste ' + n, Employeur: 'Néoflore', score: 72, candidature, ...plus });
    offre(1, 'Échec'); offre(1, 'Envoyée'); offre(2, 'Oui'); offre(3, 'Non', { score: 90 }); offre(4, 'À vérifier', { score: '80/100' });
    offre(5, 'Bouton Postuler absent'); offre(6, 'À candidater', { Source: 'Service Public', TJM: 'De 2 100 € à 2 500 €' }); offre(7, 'Plafond quotidien atteint', { TJM: '450 €/jour' });
    offre(8, 'Non', { nom: '</script><script>alert(1)</script>' });
    execFileSync(process.execPath, [path.join(dir, 'scripts', 'Generation_CR.js')], { stdio: 'pipe' });
    const html = fs.readFileSync(path.join(dir, 'output', 'rapport.html'), 'utf8');
    const stats = JSON.parse(html.match(/^const STATS = (.*);$/m)[1]), offres = JSON.parse(html.match(/^const OFFRES = (.*);$/m)[1]);
    t('rapport : une offre retentee compte une fois, envoyee', stats.total === 8 && stats.candidaturesEnvoyees === 2 && offres[0].statut === 'Envoyée', stats.total);
    t('rapport : conversion entre 0 et 100', stats.tauxConversion === 0 && stats.eligibles75 === 2, stats.tauxConversion);
    t('rapport : un salaire public n\'est pas un TJM', stats.marche.tjmMax === 450, stats.marche.tjmMax);
    t('rapport : plafond atteint = a la main', offres[6].statut === 'À la main', offres[6].statut);
    t('rapport : rien ne sort du PC, rien ne s\'execute', !/googleapis|<script>alert/.test(html));

    const csv = path.relative(ROOT, suivi);
    const lues = chargerRobot('Reponses', { config: { fichiers: { csv } } })('lireCandidatures')().map((c) => c.lien.slice(-1)).join('');
    t('reponses : parties ou peut-etre parties, jamais « bouton absent »', lues === '124', lues);
    fs.rmSync(dir, { recursive: true, force: true });
  }

  // Lettres en PDF : caracteres hors police, politesses en double.
  t('PDF : espace fine, signes et emoji', N.textePdf('45\u202f000 € ≥ 9 → « Œuvre » 🚀 Kamiński\nfin') === '45\u00a0000 € >= 9 -> « Œuvre » Kaminski\nfin', N.textePdf('45\u202f000 € ≥ 9 → « Œuvre » 🚀 Kamiński\nfin'));
  const corps = chargerRobot('LaSecuRecrute')('corpsLettre');
  t('La Sécu : une seule politesse', corps('Bonjour,\n\nj\'ai piloté.\n\nVotre poste.\n\nCordialement,\nCamille Moreau', 'Camille Moreau').join('|') === 'J\'ai piloté.|Votre poste.', corps('Bonjour,\n\nj\'ai piloté.\n\nVotre poste.\n\nCordialement,\nCamille Moreau', 'Camille Moreau'));
  t('La Sécu : corps nu intact', corps('Un.\n\nDeux\nsuite.').join('|') === 'Un.|Deux suite.');

  // Echappement : tout contenu doit se relire a l'identique.
  const tordu = ['a;b', 'dit "oui"', 'ligne 1\nligne 2', 'x\ry', '', ' espaces ', '=1+1', '«é»', '"', ';', '\n'];
  for (const nom of CANDIDATS) {
    let esc; try { esc = chargerRobot(nom)('csvEscape'); } catch (e) { continue; }
    const relu = analyserCsv(tordu.map(esc).join(';') + '\n')[0];
    t(nom + ' : suivi relu a l\'identique', JSON.stringify(relu) === JSON.stringify(tordu), relu);
  }

  console.log(ok + ' reussis, ' + ko + ' echoues.');
  if (ko) process.exitCode = 1;
})();
