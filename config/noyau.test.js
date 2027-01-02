// Test du noyau partage. Lancer avec :  node config/noyau.test.js
// Ne touche ni au reseau ni a tes fichiers : tout se passe dans un dossier temporaire.

const path = require('path');
const fs = require('fs');
const os = require('os');
const N = require('./noyau');

let ok = 0, ko = 0;
function t(nom, condition, detail) {
  if (condition) { ok++; console.log('  OK   ' + nom); }
  else { ko++; console.log('  ECHEC ' + nom + (detail ? '  -> ' + detail : '')); }
}

console.log('\n== parseJsonIA : cas reels des modeles gratuits ==');
t('JSON propre', N.parseJsonIA('{"score":72,"justification":"ok","lettre":"L"}').score === 72);
t('entoure de backticks', N.parseJsonIA('```json\n{"score":81,"justification":"a","lettre":""}\n```').score === 81);
t('phrase avant le JSON', N.parseJsonIA('Voici ma reponse :\n{"score":55,"justification":"b","lettre":""}').score === 55);
t('virgule finale', N.parseJsonIA('{"score":60,"justification":"c","lettre":"",}').score === 60);
const brut = N.parseJsonIA('{"score":90,"justification":"ligne1\nligne2","lettre":"Bonjour\nMerci"}');
t('retour a la ligne brut dans une chaine', brut && brut.score === 90 && /ligne1/.test(brut.justification), JSON.stringify(brut));
const casse = N.parseJsonIA('{"score":77,"justification":"tronque au milieu');
t('JSON tronque -> extraction de secours', casse && casse.score === 77, JSON.stringify(casse));
t('reponse vide -> null', N.parseJsonIA('') === null);
t('texte sans JSON -> null', N.parseJsonIA('desole je ne peux pas') === null);

console.log('\n== ecriture CSV : verrou Excel simule ==');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apost-'));
const csv = path.join(dir, 'sous-dossier', 'Suivi.csv');
const H = ['Source', 'nom', 'score'];
const msgs = [];
const jrn = (m) => msgs.push(m);

t('cree le dossier et le fichier manquants', N.ecrireLigneCsv(csv, H, { Source: 'Test', nom: 'A', score: 70 }, jrn) === true);
t('BOM UTF-8 present', fs.readFileSync(csv, 'utf-8').charCodeAt(0) === 0xFEFF);
N.ecrireLigneCsv(csv, H, { Source: 'Test', nom: 'B', score: 80 }, jrn);
t('2 lignes + entete', fs.readFileSync(csv, 'utf-8').trim().split('\n').length === 3);

const avecPointVirgule = { Source: 'Test', nom: 'Dev; Senior', score: 90 };
N.ecrireLigneCsv(csv, H, avecPointVirgule, jrn);
const relire = (f) => require('./csv').analyserCsv(fs.readFileSync(f, 'utf-8'));
t('le point-virgule ne casse pas les colonnes', relire(csv)[3].join('|') === 'Test|Dev; Senior|90', relire(csv)[3]);

const multi = { Source: 'Test', nom: 'ligne1\nligne2', score: 60 };
N.ecrireLigneCsv(csv, H, multi, jrn);
t('le retour a la ligne ne cree pas de ligne fantome', relire(csv).length === 5 && relire(csv)[4][1] === 'ligne1\nligne2');
const lettre = 'Bonjour,\n\n« J\'ai "livré" ; oui »\r\n\nCamille';
N.ecrireLigneCsv(csv, H, { Source: 'https://x.fr/a;b', nom: lettre, score: 1 }, jrn);
t('lettre et lien relus mot pour mot', relire(csv)[5][1] === lettre && relire(csv)[5][0] === 'https://x.fr/a;b', relire(csv)[5]);
{
  const g = path.join(dir, 'Attente.csv');
  fs.writeFileSync(g, 'Source;nom;score\n'); fs.writeFileSync(path.join(dir, 'Attente.en-attente.csv'), 'C;"para 1\n\npara 2";3\n');
  N.ecrireLigneCsv(g, H, { Source: 'D', nom: 'x', score: 4 }, jrn);
  t('ligne en attente recollee avec ses paragraphes', relire(g).length === 3 && relire(g)[1][1] === 'para 1\n\npara 2', JSON.stringify(relire(g)));
}

// Verrou : dossier a la place du fichier -> EPERM/EISDIR a l'append
const bloque = path.join(dir, 'Bloque.csv');
fs.mkdirSync(bloque);
const av = msgs.length;
const res = N.ecrireLigneCsv(bloque, H, { Source: 'X', nom: 'Y', score: 1 }, jrn);
t('echec d ecriture -> false, pas d exception', res === false);
t('echec journalise', msgs.length > av, JSON.stringify(msgs.slice(av)));

// La ligne doit etre rejouee quand l'obstacle disparait
fs.rmSync(bloque, { recursive: true });
t('la ligne attend sur le disque, pas en memoire', /Y/.test(fs.readFileSync(path.join(dir, 'Bloque.en-attente.csv'), 'utf-8')));
fs.writeFileSync(bloque, H.join(';') + '\n');
t('la ligne en attente est rejouee ensuite', N.ecrireLigneCsv(bloque, H, { Source: 'X', nom: 'Z', score: 1 }, jrn) === true);
t('attente videe, sans doublon', !fs.existsSync(path.join(dir, 'Bloque.en-attente.csv')) && fs.readFileSync(bloque, 'utf-8').match(/;Y;/g).length === 1);
t('la ligne perdue est bien arrivee', /Y/.test(fs.readFileSync(bloque, 'utf-8')));
t('cloturerCsv sur tampon vide', N.cloturerCsv(bloque, jrn) === true);

console.log('\n== typographie francaise ==');
t('incise cadratin -> virgule', N.humaniser('disponible — et motive — pour ce poste') === 'disponible, et motive, pour ce poste');
t('demi-cadratin traite aussi', N.humaniser('senior – 8 ans') === 'senior, 8 ans');
t('puce de liste reste une puce', N.humaniser('Skills :\n— SIEM\n— EDR') === 'Skills :\n- SIEM\n- EDR');
t('la liste garde ses sauts de ligne', N.humaniser('a\n— b\n— c').split('\n').length === 3);
t('puce indentee garde son indentation', N.humaniser('x :\n  — un') === 'x :\n  - un');
t('plage collee -> trait d union', N.humaniser('(3—6 mois)') === '(3-6 mois)');
t('pas de virgule doublee', N.humaniser('Bonjour, — merci') === 'Bonjour, merci');
t('texte sans cadratin inchange', N.humaniser('Rien a faire ici.') === 'Rien a faire ici.');
t('valeur vide toleree', N.humaniser('') === '' && N.humaniser(null) === null);
t('consigne de style non vide', typeof N.STYLE_HUMAIN === 'string' && /cadratin/.test(N.STYLE_HUMAIN));

console.log('\n== urls de recherche ==');
t('une seule url', JSON.stringify(N.urlsRecherche({ jobsUrl: 'a' })) === '["a"]');
t('les trois urls, dans l ordre', JSON.stringify(N.urlsRecherche({ jobsUrl: 'a', jobsUrl2: 'b', jobsUrl3: 'c' })) === '["a","b","c"]');
t('un trou au milieu ne coupe pas la liste', JSON.stringify(N.urlsRecherche({ jobsUrl: 'a', jobsUrl3: 'c' })) === '["a","c"]');
t('doublon retire', JSON.stringify(N.urlsRecherche({ jobsUrl: 'a', jobsUrl2: 'a' })) === '["a"]');
t('espaces ignores', JSON.stringify(N.urlsRecherche({ jobsUrl: '  a  ', jobsUrl2: '   ' })) === '["a"]');
t('repli sur la valeur par defaut', JSON.stringify(N.urlsRecherche({}, 'z')) === '["z"]');
t('la saisie prime sur le defaut', JSON.stringify(N.urlsRecherche({ jobsUrl2: 'b' }, 'z')) === '["b"]');
t('rien du tout -> liste vide', JSON.stringify(N.urlsRecherche(null)) === '[]');

console.log('\n== resolution du chemin du CV ==');
// Le launcher deposait le PDF dans assets/ mais n'enregistrait que son nom.
// path.join(ROOT, nom) ne trouvait donc rien, fs.existsSync repondait faux, et
// TOUS les robots envoyaient leurs candidatures sans CV, en silence.
{
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'apost-cv-'));
  fs.mkdirSync(path.join(base, 'assets'));
  fs.writeFileSync(path.join(base, 'assets', 'CV_Test.pdf'), 'x');

  t('nom nu -> retrouve dans assets/',
    N.cheminCv({ fichiers: { cvPdf: 'CV_Test.pdf' } }, base) === path.join(base, 'assets', 'CV_Test.pdf'));
  t('chemin avec assets/ -> inchange',
    N.cheminCv({ fichiers: { cvPdf: 'assets/CV_Test.pdf' } }, base) === path.join(base, 'assets', 'CV_Test.pdf'));

  fs.writeFileSync(path.join(base, 'CV_Racine.pdf'), 'x');
  t('CV a la racine -> respecte',
    N.cheminCv({ fichiers: { cvPdf: 'CV_Racine.pdf' } }, base) === path.join(base, 'CV_Racine.pdf'));

  const absent = N.cheminCv({ fichiers: { cvPdf: 'Introuvable.pdf' } }, base);
  t('CV absent -> chemin attendu, pas une exception', !fs.existsSync(absent));
  t('config vide -> repli sur assets/CV.pdf',
    N.cheminCv({}, base) === path.join(base, 'assets', 'CV.pdf'));

  fs.rmSync(base, { recursive: true, force: true });
}
console.log('\n== appariement des reponses a choix ==');
// Cas releves en vrai sur La Secu Recrute : l'IA repond juste, mais pas au
// caractere pres. L'ancien appariement comparait les 15 premiers caracteres et
// confondait « Bac+2 » avec « Bac+3 ».
const DIPL = ['Bac+2', 'Bac+3', 'Bac+5', 'Doctorat'];
t('accent et casse neutralises', N.apparierOption(['Immediate', 'Sous 1 mois'], 'immédiate') === 0);
t('espace autour du + ignore', N.apparierOption(DIPL, 'Bac +5') === 2);
t('parenthese en trop toleree', N.apparierOption(DIPL, 'Bac+5 (Master)') === 2);
t('reponse par numero', N.apparierOption(DIPL, '3') === 2);
t('reponse « Option n »', N.apparierOption(DIPL, 'Option 2') === 1);
t('Bac+2 et Bac+3 non confondus', N.apparierOption(DIPL, 'Bac+3') === 1);
t('phrase entiere ramenee a Oui', N.apparierOption(['Oui', 'Non'], 'Oui, je possede le permis B') === 0);
t('recouvrement de mots', N.apparierOption(['Moins de 2 ans', '2 a 5 ans', 'Plus de 5 ans'], 'plus de 5 ans d experience') === 2);
t('11 ans n est pas 1 an', N.apparierOption(['1 an', '2 ans', 'Plus de 5 ans'], '11 ans') === 2);
t('tranche d annees', N.apparierOption(['0 à 2 ans', '3 à 5 ans', '6 ans et plus'], '4') === 1);
t('salaire en milliers', N.apparierOption(['40 à 45 k€', '45 à 60 k€', 'Plus de 60 k€'], '58 000 €') === 1);
const P = N.phraseEnvoi;
t('« Elle a bien été transmise » est une preuve', !!P('Elle a bien été transmise au recruteur.') && !P('Elle sera transmise au recruteur.'));
t('envoi : phrase nouvelle', !!P('Menu\nVotre candidature a bien été envoyée !', 'Menu'));
t('envoi : LinkedIn', !!P('Votre candidature a été envoyée à Acme', ''));
t('envoi : deja affichee avant', !P('Mes candidatures envoyées', 'Mes candidatures envoyées'));
t('envoi : suivi d une phrase au futur', !!P('Votre candidature a bien été envoyée. Vous serez informé de la suite.', ''));
t('envoi : compteur', !P('Candidatures envoyées (0)', '') && !P('Mes candidatures envoyées', ''));
t('« 4 » ans n est pas l option 4', N.apparierOption(['Moins de 1 an', '1 à 3 ans', '3 à 5 ans', '5 à 10 ans', 'Plus de 10 ans'], '4') === 2);
t('30 km n est pas 30 000', N.premierNombre('30 km') === '30' && N.premierNombre('45 k€') === '45000');
t('envoi : meme texte sur une autre offre', !!P('Candidature envoyée\nCandidature envoyée', 'Candidature envoyée') && !P('Candidature envoyée', 'Candidature envoyée'));
for (const x of ["Votre candidature n’a pas été envoyée.", 'Votre candidature ne peut pas être envoyée', 'Candidature non envoyée', 'Aucune candidature envoyée', "Échec de l'envoi : candidature non transmise", 'Votre candidature a été enregistrée en brouillon', 'Votre CV a bien été enregistré', 'Félicitations ! Votre profil est complet à 80 %']) t('refus : ' + x.slice(0, 40), !P(x, ''));
for (const x of ['Votre candidature a bien été envoyée, vous serez recontacté', 'Votre candidature a été envoyée le 25 décembre 2026', 'Nous avons bien reçu votre candidature.', 'Félicitations, votre candidature a bien été prise en compte !', 'Candidature envoyée']) t('preuve : ' + x.slice(0, 40), !!P(x, ''));
const A = N.apparierOption, XP = ['Moins de 6 mois', '6 mois à 1 an', '1 à 3 ans', '3 à 5 ans', 'Plus de 5 ans'];
t('2 ans', A(XP, '2 ans') === 2); t('8 mois', A(XP, '8 mois') === 1);
t('6 mois face a des annees', A(['0 à 1 an', '2 à 4 ans', 'Plus de 5 ans'], '6 mois') === 0);
t('preavis 15 jours', A(['Immédiat', '1 mois', '2 mois', 'Plus de 3 mois'], '15 jours') === -1);
t('3 ans face a au moins 5 ans', A(['Au moins 5 ans', 'Au moins 10 ans'], '3 ans') === -1);
t('fourchette de salaire', ![0].includes(A(['Moins de 35 000 €', '35 000 à 45 000 €', '45 000 à 55 000 €'], '45-50 k€')));
t('CDI a defaut CDD', A(['CDI', 'CDD 6 mois', 'CDD 12 mois'], 'CDI, à défaut CDD de 6 mois') === 0);
t('Option 4', A(['0 an', '1 an', '2 ans', '4 ans', '5 ans'], 'Option 4') === 3);
t('moins de 1 an', A(["Moins d'un an", '1 à 3 ans', 'Plus de 3 ans'], 'moins de 1 an') !== 1);
t('fourchette en milliers', N.premierNombre('entre 45 et 50 k€') === '45000' && N.premierNombre('Depuis 2019, soit 7 ans') === '7' && N.premierNombre('3 à 5 ans') === '3');
t('envoi : menu', !P('Mes candidatures', ''));
t('envoi : consigne', !P('Votre candidature sera transmise au recruteur', ''));
t('envoi : refus', !P("Votre candidature n'a pas pu être envoyée", ''));
const E = 'Titre;candidature';
t('essai : non compte', !N.finEssai(E, 'a;Non', 1) && !N.finEssai(E, 'a;Manuelle', 1));
t('essai : arret', N.finEssai(E, 'a;Oui', 1));
t('hors sujet -> indetermine', N.apparierOption(['Oui', 'Non'], 'peut-etre') === -1);
t('reponse vide -> indetermine', N.apparierOption(DIPL, '') === -1);
t('liste vide -> indetermine', N.apparierOption([], 'Bac+5') === -1);

// Fausse page : seuls les selecteurs listes dans `presents` repondent.
// Suffisant pour eprouver l'ordre des strategies et l'alerte de derive, qui
// sont la vraie logique ; le reste appartient a Playwright.
function faussePage(presents) {
  return {
    locator(sel) {
      const trouve = presents.includes(sel);
      const loc = {
        first: () => loc,
        count: async () => (trouve ? 1 : 0),
        waitFor: async () => { if (!trouve) throw new Error('absent'); },
        scrollIntoViewIfNeeded: async () => {},
        click: async () => { if (!trouve) throw new Error('absent'); },
        evaluate: async () => true,
      };
      return loc;
    },
  };
}

async function testerSelecteursRobustes() {
  console.log('\n== selecteurs resistants aux refontes ==');
  const alertes = [];
  const opts = (nom) => ({ nom, timeout: 40, logWarn: (m) => alertes.push(m), log: () => {} });

  // Le selecteur principal repond : aucun secours, aucune alerte.
  const r1 = await N.trouverRobuste(faussePage(['#principal']),
    ['#principal', 'text=Postuler'], opts('bouton A'));
  t('strategie principale retenue', r1 && r1.index === 0);
  t('aucune alerte quand le principal repond', alertes.length === 0);

  // Le principal a disparu : un secours prend le relais ET previent.
  const r2 = await N.trouverRobuste(faussePage(['button:has-text("Postuler")']),
    ['.btn-postuler-v2', '#postuler', 'button:has-text("Postuler")'], opts('bouton Postuler'));
  t('secours retenu quand le principal a disparu', r2 && r2.index === 2);
  t('une alerte de derive est emise', alertes.length === 1);
  t('l alerte nomme l element', alertes.length === 1 && alertes[0].includes('bouton Postuler'));
  t('l alerte cite le selecteur de remplacement',
    alertes.length === 1 && alertes[0].includes('button:has-text'));

  // La meme derive ne doit pas inonder le journal a chaque offre.
  await N.trouverRobuste(faussePage(['button:has-text("Postuler")']),
    ['.btn-postuler-v2', '#postuler', 'button:has-text("Postuler")'], opts('bouton Postuler'));
  t('derive signalee une seule fois', alertes.length === 1);

  // Plus rien ne repond : on renvoie null plutot que de lever.
  t('aucun candidat -> null',
    (await N.trouverRobuste(faussePage([]), ['#a', '#b'], opts('absent'))) === null);

  // Un selecteur invalide ne doit pas interrompre la recherche.
  const pageQuiLeve = {
    locator(sel) {
      if (sel === '((invalide') throw new Error('selecteur invalide');
      return faussePage(['#ok']).locator(sel);
    },
  };
  const r5 = await N.trouverRobuste(pageQuiLeve, ['((invalide', '#ok'], opts('apres invalide'));
  t('un selecteur invalide est ignore, pas fatal', r5 && r5.index === 1);

  // Le compte-rendu liste ce qu'il faudra mettre a jour.
  const aObserver = N.selecteursAObserver();
  t('les derives sont listees pour le bilan', aObserver.length >= 1 && !!aObserver[0].nom);

  // Le clic passe par la meme resolution.
  t('cliquerRobuste clique via un secours',
    (await N.cliquerRobuste(faussePage(['#ok']), ['#absent', '#ok'], opts('clic'))) === true);
}

// Page simulee : `visibles` = selecteurs visibles, `presents` = dans le DOM
// seulement (le cas qui produisait les faux positifs).
function pageSession(url, visibles = [], presents = []) {
  return {
    url: () => url,
    locator(sel) {
      const tous = visibles.concat(presents);
      const l = {
        first: () => l,
        count: async () => (tous.includes(sel) ? 1 : 0),
        isVisible: async () => visibles.includes(sel),
      };
      return l;
    },
  };
}

async function testerEtatSession() {
  console.log('\n== etat de session : trois reponses ==');
  const E = (p, o) => N.etatSession(p, o);

  // Cas Apec mesure en direct : le lien de deconnexion est PRESENT dans le DOM
  // meme deconnecte, mais seulement VISIBLE connecte.
  const optsApec = { marqueurs: ['#header-logout a:visible'], urlLogin: /\/connexion|\/login/i };
  t('Apec connecte : marqueur visible -> connecte',
    (await E(pageSession('https://www.apec.fr/candidat/mon-espace.html',
      ['#header-logout a:visible']), optsApec)) === 'connecte');
  t('Apec deconnecte : marqueur present mais cache -> pas connecte',
    (await E(pageSession('https://www.apec.fr/candidat/mon-espace.html',
      ['a:has-text("Se connecter"):visible'], ['#header-logout a:visible']), optsApec)) === 'deconnecte');

  // Cas Freelance.com : « Se connecter » reste visible MEME connecte.
  const optsFC = {
    marqueurs: ['[class*="avatar"]'],
    marqueursDeconnecte: ['input[type="password"]:visible'],
    urlLogin: /\/connexion\b/i,
  };
  t('Freelance connecte malgre un « Se connecter » residuel',
    (await E(pageSession('https://plateforme.freelance.com/',
      ['[class*="avatar"]', 'a:has-text("Se connecter"):visible']), optsFC)) === 'connecte');
  t('Freelance deconnecte : reste sur /connexion',
    (await E(pageSession('https://plateforme.freelance.com/connexion',
      ['input[type="password"]:visible']), optsFC)) === 'deconnecte');

  // Le piege qui a coute le plus cher : une page qui n'a pas charge.
  t('about:blank -> indetermine, jamais connecte',
    (await E(pageSession('about:blank'), optsFC)) === 'indetermine');
  t('page vide sans marqueur -> indetermine',
    (await E(pageSession('https://plateforme.freelance.com/'), optsFC)) === 'indetermine');

  // Fragment : HelloWork garde « #connexion » apres redirection.
  t('fragment #connexion ignore si le chemin est prive',
    (await E(pageSession('https://www.hellowork.com/fr-fr/candidat/mon-profil.html#connexion',
      ['[class*="avatar"]']), { marqueurs: ['[class*="avatar"]'], urlLogin: /connexion|login/i })) === 'connecte');
  t('chemin de login reconnu malgre tout',
    (await E(pageSession('https://www.hellowork.com/fr-fr/candidat/connexion-inscription.html'),
      { marqueurs: [], urlLogin: /connexion|login/i })) === 'deconnecte');

  // Barrage anti-robot : la vraie page n'est pas rendue, rien n'est lisible.
  t('interstitiel Cloudflare -> indetermine',
    (await E(pageSession('https://www.lehibou.com/', ['#challenge-running']),
      { marqueurs: ['[data-testid="user-menu"]:visible'] })) === 'indetermine');

  // attendreSession : un verdict negatif est definitif, pas d'attente inutile.
  const t0 = Date.now();
  const r = await N.attendreSession(pageSession('https://x.fr/connexion'),
    { marqueurs: [], urlLogin: /\/connexion/i, tentatives: 6, delaiMs: 500 });
  t('deconnecte tranche immediatement', r === false && Date.now() - t0 < 400);

  const r2 = await N.attendreSession(pageSession('https://x.fr/'),
    { marqueurs: ['#absent'], tentatives: 2, delaiMs: 10, log: () => {} });
  t('indetermine jusqu au bout -> on refait la connexion', r2 === false);
}

// Les deux derniers blocs sont asynchrones : on les enchaine pour que le bilan
// et le code de sortie tiennent compte de tous les tests. Sans cela, le
// process.exit du dernier tirait avant le verdict des precedents.
(async () => {
  console.log('\n== sondage de session ==');
  // Le defaut d'origine : une seule lecture juste apres domcontentloaded, sur
  // une page pas encore rendue. La sonde doit insister avant de conclure.
  let appels = 0;
  const tardive = await N.attendreConnecte(() => ++appels >= 3, { tentatives: 5, delaiMs: 10 });
  t('session detectee au 3e sondage', tardive === true && appels === 3);

  const jamais = await N.attendreConnecte(() => false, { tentatives: 3, delaiMs: 10 });
  t('absence de session confirmee apres N essais', jamais === false);

  const quiLeve = await N.attendreConnecte(() => { throw new Error('navigation en cours'); }, { tentatives: 2, delaiMs: 10 });
  t('sonde qui leve -> pas de plantage', quiLeve === false);

  console.log('\n== chaine IA : aucune cle ==');
  try {
    await N.appelIA('test', { ia: {} });
    ko++; console.log('  ECHEC devrait rejeter');
  } catch (e) {
    t('message explicite au lieu d un HTTP 400', /Aucune clé IA/.test(e.message), e.message);
  }

  console.log('\n== progression ==');
  {
    let horloge = new Date(2026, 9, 17, 23, 0, 0).getTime();
    const lignes = [];
    const note = (...a) => lignes.push(a.join(' '));
    const p = N.creerProgression({ log: note, logTitre: note, logDetail: note }, { horloge: () => horloge });
    p.prevoir(2, { partiel: true });
    p.suivante('A'); horloge += 30000;
    p.suivante('B'); horloge += 30000;
    t('total partiel marque « + »', lignes.some((l) => l.includes('Annonce 2/2+')));
    t('pas de « reste 0 » en partiel', lignes.some((l) => l.startsWith('pages suivantes pas encore lues ·')), lignes[lignes.length - 1]);
    p.prevoir(10);
    p.suivante('C');
    const derniere = lignes[lignes.length - 1];
    t('reste et moyenne apres une nouvelle page', /reste 9 annonces · ~30 s par annonce · fin estimée dans ~5 min \(vers 23:06\)/.test(derniere), derniere);
    lignes.length = 0;
    p.bilan();
    t('bilan en duree lisible', /^3 annonces traitées en 1 min/.test(lignes[0]), lignes[0]);
    t('duree en heures', N.dureeLisible(5400e3) === '1 h 30');
  }

  await testerSelecteursRobustes();
  await testerEtatSession();

  fs.rmSync(dir, { recursive: true, force: true });
  console.log('\n' + ok + ' reussis, ' + ko + ' echoues.');
  process.exit(ko ? 1 : 0);
})();
