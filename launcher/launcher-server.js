const ROOT = require('path').resolve(__dirname, '..');
const http = require('http');
const path = require('path');
const fs = require('fs');
const { exec } = require('child_process');
const { chargerHtml } = require('./launcher-ui');
const noyau = require('../config/noyau');
const { gererJoker } = require('./joker-server');
const cvCible = require('../config/cv-cible');
const { CV_TEMPLATES } = require('../assets/ui/cv-modeles.js');
const { lireSuivi } = require('../config/csv');
const cli = require('../config/cli');
const etats = require('../config/etats');
const relances = require('../config/relances');

// APOST_PORT / APOST_SANS_NAVIGATEUR : pour tester une seconde instance sans
// toucher a celle qui tourne.
const PORT = Number(process.env.APOST_PORT) || 4173;
const CONFIG_PATH = path.join(ROOT, 'config', 'config.json');
const EXAMPLE_PATH = path.join(ROOT, 'config', 'config.example.json');

// ── Premier lancement : créer l'arborescence et les fichiers manquants ───────
for (const dir of ['config', 'scripts', 'assets', 'output']) {
  const p = path.join(ROOT, dir);
  if (!fs.existsSync(p)) fs.mkdirSync(p, { recursive: true });
}
if (!fs.existsSync(CONFIG_PATH)) {
  if (fs.existsSync(EXAMPLE_PATH)) {
    fs.copyFileSync(EXAMPLE_PATH, CONFIG_PATH);
  } else {
    const squelette = {
      freework: { email: '', password: '', jobsUrl: '', scoreThresholdLettre: 70 },
      linkedin: { email: '', password: '', telephone: '', motsCles: '', lieu: '', scoreThresholdCandidature: 80, maxCandidaturesParJour: 25 },
      ia: { geminiApiKey: '', geminiModel: 'gemini-3.1-flash-lite', groqApiKey: '', groqModel: 'openai/gpt-oss-120b', mistralApiKey: '', mistralModel: 'ministral-14b-latest', openrouterApiKey: '', openrouterModel: 'openrouter/free', zaiApiKey: '', zaiModel: 'glm-4.5-flash', siliconflowApiKey: '', siliconflowModel: 'Qwen/Qwen3-8B' },
      fichiers: { csv: 'output/Suivi.csv', regles: 'config/Regles.txt', cvPdf: 'assets/CV.pdf', rapportHtml: 'output/rapport.html' },
      gmail: { email: '', appPassword: '' },
      indeed: { jobsUrl: '', scoreThresholdLettre: 85 },
      francetravail: { identifiant: '', password: '', jobsUrl: '', scoreThresholdCandidature: 70 },
      lasecu: { jobsUrl: '', scoreThresholdCandidature: 70 },
      lehibou: { jobsUrl: '', scoreThresholdCandidature: 70 },
      kicklox: { email: '', password: '', jobsUrl: '', tjmPropose: '', scoreThresholdCandidature: 70 },
      apec: { identifiant: '', password: '', jobsUrl: '', scoreThresholdCandidature: 70 },
      hellowork: { email: '', password: '', jobsUrl: '', scoreThresholdCandidature: 70 },
      lesjeudis: { email: '', password: '', jobsUrl: '', scoreThresholdCandidature: 70 },
      meteojob: { email: '', password: '', jobsUrl: '', scoreThresholdCandidature: 70 },
      freelancecom: { email: '', password: '', jobsUrl: '', tjmPropose: '', disponibilite: '', scoreThresholdCandidature: 70 },
      wttj: { scoreThresholdLettre: 70 },
      servicepublic: { jobsUrl: '', scoreThresholdLettre: 70, maxOffresParPassage: 60 },
    };
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(squelette, null, 2), 'utf-8');
  }
  cli.ligne('ok', 'Réglages créés : remplis-les dans la page qui va s’ouvrir.');
}

// Utilise le Node.js portable présent dans ./Node/ (à côté de ce fichier) s'il
// existe, plutôt que de dépendre d'un Node installé globalement dans le PATH.
const NODE_EXE_PORTABLE = path.join(ROOT, 'Node', 'node.exe');
const NODE_EXE = (process.platform === 'win32' && fs.existsSync(NODE_EXE_PORTABLE))
  ? NODE_EXE_PORTABLE
  : 'node';

const SCRIPTS = {
  'freework': { fichier: 'Apost_Freework.js', titre: 'APOST : FreeWork' },
  'linkedin': { fichier: 'Apost_Linkedin.js', titre: 'APOST : LinkedIn' },
  'wttj': { fichier: 'Apost_WTTJ.js', titre: 'APOST : Welcome To The Jungle' },
  'indeed': { fichier: 'Apost_Indeed.js', titre: 'APOST : Indeed' },
  'francetravail': { fichier: 'Apost_FranceTravail.js', titre: 'APOST : France Travail' },
  'lasecu': { fichier: 'Apost_LaSecuRecrute.js', titre: 'APOST : La Sécu Recrute' },
  'lehibou': { fichier: 'Apost_LeHibou.js', titre: 'APOST : Le Hibou' },
  'kicklox': { fichier: 'Apost_Kicklox.js', titre: 'APOST : Kicklox' },
  'apec': { fichier: 'Apost_Apec.js', titre: 'APOST : Apec' },
  'hellowork': { fichier: 'Apost_HelloWork.js', titre: 'APOST : HelloWork' },
  'lesjeudis': { fichier: 'Apost_LesJeudis.js', titre: 'APOST : Les Jeudis' },
  'meteojob': { fichier: 'Apost_Meteojob.js', titre: 'APOST : Meteojob' },
  'freelancecom': { fichier: 'Apost_FreelanceCom.js', titre: 'APOST : Freelance.com' },
  'servicepublic': { fichier: 'Apost_ServicePublic.js', titre: 'APOST : Choisir le service public' },
  'reponses': { fichier: 'Apost_Reponses.js', titre: 'APOST : Lecture des réponses' },
  'rapport': { fichier: 'Generation_CR.js', titre: 'APOST : Génération du rapport', fermerSiSucces: true },
};

// ═══════════════════════════════════════════════════════════════════════════
//  Assistant de règles : le socle de questions
// ═══════════════════════════════════════════════════════════════════════════
// Laissée seule, l'IA posait huit questions de surface là où quelqu'un qui
// écrit ses règles à la main en tranche trois fois plus. Ces questions-ci ne
// dépendent d'aucun CV : elles portent sur ce qu'un CV ne dit jamais — ce
// qu'on refuse, ce qu'on vise, ce qui est rédhibitoire — et sur la pondération
// du barème. Elles sont donc toujours posées, dans cet ordre, et l'IA ne fait
// qu'ajouter ce qui manque encore au vu du parcours.
const SOCLE_SECTIONS = [
  'Tes coordonnées',
  'Rémunération et statut',
  'Lieu, trajet et télétravail',
  'Le poste que tu vises',
  'Le contexte de travail',
  'Tes lignes rouges',
  'Ce qui doit peser le plus',
];

const SOCLE_REGLES = [
  {
    id: 'contact', section: 'Tes coordonnées', requis: true, format: 'court',
    question: 'Ton téléphone et ton e-mail, tels que tu veux les voir sur tes candidatures',
    aide: "Ils signent les lettres et remplissent les formulaires. L'extraction d'un PDF les déforme une fois sur deux : autant les écrire ici.",
    exemple: '06 01 02 03 04 — prenom.nom@exemple.fr',
  },
  {
    id: 'statut', section: 'Rémunération et statut', requis: true, format: 'court',
    question: 'Quel statut cherches-tu, et lesquels acceptes-tu quand même ?',
    aide: "CDI, freelance, portage, CDD, alternance. Une offre dans un statut que tu refuses est écartée d'office, sans lire le reste.",
    exemple: 'Freelance en priorité. CDI accepté au-dessus de 65 k€. Pas de CDD.',
  },
  {
    id: 'remuneration_plancher', section: 'Rémunération et statut', requis: true, format: 'court',
    question: 'En dessous de quel montant tu refuses, sans discuter ?',
    aide: "Donne un TJM, un salaire brut annuel, ou les deux. C'est une exclusion : sous ce montant, l'offre tombe quoi qu'elle propose par ailleurs.",
    exemple: '550 € par jour en freelance, 62 k€ brut en CDI.',
  },
  {
    id: 'remuneration_cible', section: 'Rémunération et statut', format: 'court',
    question: "À partir de quel montant tu trouves l'offre vraiment intéressante ?",
    aide: "Sert à donner des points en plus quand l'annonce affiche une fourchette généreuse, au lieu de traiter toutes les offres au-dessus du plancher de la même façon.",
    exemple: 'À partir de 650 € par jour, ou 75 k€.',
  },
  {
    id: 'remuneration_absente', section: 'Rémunération et statut', format: 'court',
    question: "Que faire quand l'annonce n'affiche aucun salaire ?",
    aide: "La moitié des offres n'en donnent pas. Sans consigne, l'IA tranche au hasard d'une offre à l'autre.",
    exemple: 'Ne pas pénaliser, mais le signaler dans la justification.',
  },
  {
    id: 'lieu_trajet', section: 'Lieu, trajet et télétravail', requis: true, format: 'court',
    question: 'D\'où pars-tu le matin, et combien de trajet acceptes-tu au maximum, porte à porte ?',
    aide: 'Le temps de trajet réel est le premier motif de renoncement après coup. Autant le mettre dans le barème.',
    exemple: 'Meaux (77). Une heure quinze maximum en transports.',
  },
  {
    id: 'zones', section: 'Lieu, trajet et télétravail', format: 'long',
    question: 'Quelles villes ou zones tu acceptes, et lesquelles tu refuses même bien payées ?',
    aide: 'Nomme-les : un nom de ville dans une annonce est plus fiable à repérer qu\'un temps de trajet à deviner.',
    exemple: 'Paris et petite couronne oui, La Défense oui. Saint-Quentin-en-Yvelines non, deux heures de porte à porte.',
  },
  {
    id: 'teletravail', section: 'Lieu, trajet et télétravail', requis: true, format: 'court',
    question: 'Combien de jours de télétravail au minimum, quel rythme idéal, et le 100 % sur site est-il rédhibitoire ?',
    exemple: 'Deux jours minimum, trois idéalement. Cinq jours sur site : non.',
  },
  {
    id: 'deplacements', section: 'Lieu, trajet et télétravail', format: 'court',
    question: 'Déplacements et astreintes : jusqu\'où tu vas ?',
    aide: 'Déplacements ponctuels, semaines entières chez le client, découchage, astreinte de nuit ou de week-end.',
    exemple: 'Déplacements ponctuels oui. Découchage régulier non. Aucune astreinte de nuit.',
  },
  {
    id: 'intitules_vises', section: 'Le poste que tu vises', requis: true, format: 'long',
    question: 'Quels intitulés tu vises, et quels autres intitulés doivent être traités comme équivalents ?',
    aide: "Les annonces nomment le même métier de dix façons. Cette liste évite qu'une bonne offre soit ratée sur un mot.",
    exemple: 'RSSI. Équivalents : Responsable sécurité SI, Head of Security, CISO, Responsable cybersécurité.',
  },
  {
    id: 'intitules_refuses', section: 'Le poste que tu vises', format: 'long',
    question: "Quels intitulés tu refuses d'office, même bien payés ?",
    aide: "C'est ce qui empêche une offre hors sujet de remonter haut parce qu'elle coche les mots-clés techniques.",
    exemple: 'Développeur, analyste SOC niveau 1, ingénieur système, avant-vente pur.',
  },
  {
    id: 'missions_refusees', section: 'Le poste que tu vises', format: 'long',
    question: 'Quelles missions ou technologies tu ne veux plus faire ?',
    aide: "Retirer des points quand l'annonce en est pleine, c'est ce qui évite les faux positifs bien notés.",
    exemple: 'Développement pur, support niveau 1, administration Active Directory au quotidien.',
  },
  {
    id: 'responsabilites', section: 'Le poste que tu vises', format: 'court',
    question: 'Management, avant-vente, budget, animation d\'équipe : ce que tu veux, ce que tu acceptes, ce que tu refuses.',
    exemple: "Management d'équipe : c'est ce que je cherche. Avant-vente : accepté si c'est occasionnel. Budget : oui.",
  },
  {
    id: 'employeur', section: 'Le contexte de travail', format: 'court',
    question: 'Quel type d\'employeur te convient, et lequel te fait fuir ?',
    aide: 'ESN, cabinet de conseil, client final, éditeur, startup, grand groupe, secteur public.',
    exemple: "Client final en priorité. ESN acceptée si la mission est longue. Pas de régie chez un intégrateur.",
  },
  {
    id: 'secteurs', section: 'Le contexte de travail', format: 'long',
    question: 'Quels secteurs tu privilégies, lesquels tu évites, et pourquoi ?',
    aide: 'La raison compte autant que la liste : elle permet de traiter les cas voisins qui ne sont pas dans ta liste.',
    exemple: "Santé et industrie : je les connais. Défense : non, je n'ai pas l'habilitation. Jeux d'argent : non.",
  },
  {
    id: 'langues', section: 'Tes lignes rouges', requis: true, format: 'court',
    question: "Ton niveau réel d'anglais à l'écrit et à l'oral, et ce que ça change.",
    aide: "Dis franchement ce qui te mettrait en difficulté : une offre où tout se passe en anglais à l'oral doit être notée en conséquence.",
    exemple: "Écrit courant, oral moyen. Réunions quotidiennes en anglais : à écarter.",
  },
  {
    id: 'diplomes', section: 'Tes lignes rouges', format: 'court',
    question: "Diplômes, certifications et habilitations : ce que tu as, ce que tu prépares, ce que tu n'auras pas.",
    aide: "Une certification exigée que tu n'as pas est une pénalité ; une que tu prépares n'en est pas tout à fait une.",
    exemple: 'CISSP obtenue, ISO 27001 Lead Auditor en cours. Pas d\'habilitation Défense.',
  },
  {
    id: 'redhibitoires', section: 'Tes lignes rouges', format: 'long',
    question: "Autre chose qui te ferait refuser une offre au premier coup d'œil ?",
    aide: 'Horaires décalés, mission de moins de trois mois, période d\'essai à rallonge, taille d\'équipe, tout ce à quoi tu penses.',
    exemple: 'Missions de moins de six mois. Postes en 3x8. Sociétés de moins de dix personnes.',
  },
  {
    id: 'disponibilite', section: 'Tes lignes rouges', format: 'court',
    question: 'À partir de quand es-tu disponible, et as-tu un préavis ?',
    aide: "Une offre qui démarre demain alors que tu as trois mois de préavis mérite d'être notée pour ce qu'elle est.",
    exemple: 'Disponible sous un mois. Préavis de trois mois, négociable à deux.',
  },
  {
    id: 'ponderation', section: 'Ce qui doit peser le plus', requis: true, format: 'court',
    question: 'Parmi expérience, métier, compétences techniques, missions déjà menées, secteur et savoir-être : les deux qui doivent peser le plus, et celui qui doit peser le moins.',
    aide: 'Le barème sur 100 points est réparti selon ta réponse, au lieu de garder une répartition standard qui ne te ressemble pas.',
    exemple: 'Le plus : métier et missions déjà menées. Le moins : secteur.',
  },
  {
    id: 'fiertes', section: 'Ce qui doit peser le plus', format: 'long',
    question: 'Les deux ou trois réalisations de ton parcours que tu veux voir compter à chaque fois.',
    aide: 'Une offre qui redemande exactement ça doit monter dans la note, même si elle coche moins de mots-clés.',
    exemple: "Mise en conformité NIS2 d'un groupe de 4 000 personnes. Construction d'un SOC à partir de rien.",
  },
  {
    id: 'coup_de_coeur', section: 'Ce qui doit peser le plus', format: 'long',
    question: "Qu'est-ce qui te fait dire « celle-là, je la veux » en lisant une annonce ?",
    aide: "C'est ce qui distingue une offre correcte d'une offre que tu ne veux pas rater. Écris-le comme tu le dirais.",
    exemple: "Construire quelque chose à partir de zéro, avec un budget et une équipe, et un dirigeant qui écoute.",
  },
];

// ── Démarrage : de quoi a besoin chaque plateforme pour tourner ──────────────
// Sert au guide d'utilisation : plutôt que « configure les réglages », il dit
// laquelle des quatorze plateformes est réellement prête à partir, et ce qui lui
// manque. La colonne « compte » reprend les badges des Réglages.
const BESOINS_PLATEFORMES = {
  freework: { nom: 'FreeWork', compte: ['freework.email', 'freework.password'], url: true },
  linkedin: { nom: 'LinkedIn', compte: ['linkedin.email', 'linkedin.password'], recherche: 'linkedin.motsCles', url: false },
  indeed: { nom: 'Indeed', compte: ['gmail.email', 'gmail.appPassword'], url: true },
  francetravail: { nom: 'France Travail', compte: ['francetravail.identifiant', 'francetravail.password', 'gmail.email', 'gmail.appPassword'], url: true },
  lasecu: { nom: 'La Sécu Recrute', compte: [], url: true },
  lehibou: { nom: 'Le Hibou', compte: ['linkedin.email', 'linkedin.password'], url: true },
  apec: { nom: 'Apec', compte: ['apec.identifiant', 'apec.password'], url: true },
  kicklox: { nom: 'Kicklox', compte: ['linkedin.email', 'linkedin.password'], url: true },
  freelancecom: { nom: 'Freelance.com', compte: ['freelancecom.email', 'freelancecom.password'], url: true },
  wttj: { nom: 'Welcome To The Jungle', compte: ['linkedin.email', 'linkedin.password'], url: false },
  hellowork: { nom: 'HelloWork', compte: ['linkedin.email', 'linkedin.password'], url: true },
  lesjeudis: { nom: 'Les Jeudis', compte: ['linkedin.email', 'linkedin.password'], url: true },
  meteojob: { nom: 'Meteojob', compte: ['linkedin.email', 'linkedin.password'], url: true },
  servicepublic: { nom: 'Choisir le service public', compte: [], url: true },
};

const HOTES_LOCAUX = new Set(['localhost:' + PORT, '127.0.0.1:' + PORT, '[::1]:' + PORT]);
const ORIGINES_LOCALES = new Set([...HOTES_LOCAUX].map((h) => 'http://' + h));

function requeteDeConfiance(req) {
  if (!HOTES_LOCAUX.has(String(req.headers.host || '').toLowerCase())) return false;
  const site = String(req.headers['sec-fetch-site'] || '');
  // « none » = adresse tapee ou ouverte par le launcher ; « same-origin » = la
  // page APOST elle-meme. Tout le reste vient d'un autre site.
  if (site && site !== 'none' && site !== 'same-origin') return false;
  const origine = req.headers.origin;
  if (origine && !ORIGINES_LOCALES.has(String(origine).toLowerCase())) return false;
  return true;
}

function envoyerJson(res, statusCode, data) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function lireCorpsJson(req) {
  return new Promise((resolve, reject) => {
    // Assemble avant de decoder : un « é » a cheval sur deux paquets devenait « �� ».
    const morceaux = [];
    req.on('data', (chunk) => { morceaux.push(chunk); });
    req.on('end', () => {
      try {
        const data = Buffer.concat(morceaux).toString('utf-8');
        resolve((data && JSON.parse(data)) || {});
      } catch (e) {
        reject(Object.assign(new Error('Demande illisible.'), { statut: 400 }));
      }
    });
    req.on('error', reject);
  });
}

// Ouvre une NOUVELLE fenêtre de terminal visible qui lance le script avec le
// Node.js portable (ou celui du PATH à défaut), pour que l'utilisateur voie
// les logs en direct exactement comme avant.
// ═══════════════════════════════════════════════════════════════════════════
//  Mise en forme des e-mails de candidature spontanée
// ═══════════════════════════════════════════════════════════════════════════

// Récupère nom, téléphone et e-mail depuis le CV texte (Regles.txt).
// Sert à signer l'e-mail proprement plutôt que d'afficher l'adresse brute.
function extraireIdentite(regles, emailParDefaut) {
  const t = String(regles || '');
  const tel = (t.match(/(?:\+33|0)\s*[1-9](?:[\s.-]*\d{2}){4}/) || [])[0] || '';
  const mail = (t.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/) || [])[0] || emailParDefaut || '';

  let nom = '';

  // 1) Libellé explicite, obligatoirement en début de ligne pour éviter
  //    d'attraper une phrase du type "Niveau réel du candidat : ...".
  const libelles = [
    /^[\s>*#=-]*cv\s+de\s+r[eé]f[eé]rence\s*[:\-\u2013\u2014]\s*([^\n]{3,45})$/im,
    /^[\s>*#=-]*(?:nom\s+et\s+pr[eé]nom|pr[eé]nom\s+et\s+nom|nom\s+du\s+candidat|identit[eé])\s*[:\-\u2013\u2014]\s*([^\n]{3,45})$/im,
    /^[\s>*#=-]*nom\s*[:\-\u2013\u2014]\s*([^\n]{3,45})$/im,
  ];
  for (const re of libelles) {
    const m = t.match(re);
    if (!m) continue;
    const c = m[1].trim().replace(/[=_*\-\u2013\u2014]+$/, '').trim();
    if (c && !/[@\d]/.test(c) && c.split(/\s+/).length <= 5) { nom = c; break; }
  }

  // 2) Sinon : première ligne qui ressemble à un nom propre
  if (!nom) {
    for (const ligne of t.split(/\r?\n/).slice(0, 80)) {
      const l = ligne.trim().replace(/^[-=*\u2013\u2014\s]+/, '').trim();
      if (l.length < 4 || l.length > 45) continue;
      if (/[@\d:;|]/.test(l)) continue;
      if (/^(cv|curriculum|profil|contact|r[eè]gles?|bar[eè]me|objectif|informations?|exp[eé]rience|comp[eé]tences?|formation)/i.test(l)) continue;
      const mots = l.split(/\s+/);
      if (mots.length < 2 || mots.length > 4) continue;
      if (mots.filter(m => /^[A-ZÀ-Þ]/.test(m)).length >= 2) { nom = l; break; }
    }
  }
  return { nom, tel, mail };
}

function echapperHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Version HTML de l'e-mail : tableaux et styles en ligne, seule mise en forme
// que les clients de messagerie (Gmail, Outlook) rendent de façon fiable.
// Retire les lignes de coordonnées en fin de texte (nom, téléphone, e-mail) :
// elles seraient répétées par le bloc de signature.
function nettoyerSignature(corps, identite) {
  const lignes = String(corps).replace(/\r/g, '').split('\n');
  // Comparaison insensible aux accents et à la casse : l'IA écrit souvent
  // "Prenom Nom" sans accent la ou le CV porte "Prenom Nom" accentue.
  const aplatir = (s) => String(s || '').toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9@.]/g, '');
  const telCompact = (identite.tel || '').replace(/[^\d]/g, '');
  const nomPlat = aplatir(identite.nom);
  const mailPlat = aplatir(identite.mail);
  const estCoordonnee = (l) => {
    const s = l.trim();
    if (!s) return false;
    const plat = aplatir(s);
    if (mailPlat && plat.includes(mailPlat)) return true;
    if (telCompact && s.replace(/[^\d]/g, '').includes(telCompact)) return true;
    if (nomPlat && nomPlat.length > 5 && plat === nomPlat) return true;
    if (/^(t[eé]l|mob|portable|e-?mail|mail|linkedin)\s*[:.]/i.test(s)) return true;
    return false;
  };
  while (lignes.length && (!lignes[lignes.length - 1].trim() || estCoordonnee(lignes[lignes.length - 1]))) {
    lignes.pop();
  }
  const nettoye = lignes.join('\n').trim();
  // Garde-fou : si le nettoyage a tout supprimé (corps entièrement pris pour
  // des coordonnées, ou texte très court), on rend le corps d'origine plutôt
  // qu'un e-mail vide.
  if (!nettoye) return String(corps).trim();
  return nettoye;
}

function construireEmailHtml(corps, identite, pieceJointe) {
  // La signature écrite par l'IA en fin de texte ferait doublon avec le bloc
  // du bas : on retire les dernières lignes qui ne sont que des coordonnées.
  const corpsUtile = nettoyerSignature(corps, identite).split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);

  const corpsHtml = corpsUtile.map(p =>
    '<p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#2c3038;">' +
    echapperHtml(p).replace(/\n/g, '<br>') + '</p>'
  ).join('');

  const contacts = [
    identite.tel ? '<a href="tel:' + echapperHtml(identite.tel.replace(/[^+\d]/g, '')) + '" style="color:#5b6478;text-decoration:none;">' + echapperHtml(identite.tel) + '</a>' : '',
    identite.mail ? '<a href="mailto:' + echapperHtml(identite.mail) + '" style="color:#5b6478;text-decoration:none;">' + echapperHtml(identite.mail) + '</a>' : '',
  ].filter(Boolean).join('<span style="color:#c8ccd6;">&nbsp;&nbsp;·&nbsp;&nbsp;</span>');

  const blocPj = pieceJointe
    ? '<tr><td style="padding:0 40px 28px;">' +
        '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="background:#f6f7f9;border-radius:6px;">' +
          '<tr>' +
            '<td style="padding:12px 16px;font-size:13px;color:#5b6478;font-family:Helvetica,Arial,sans-serif;">' +
              'Curriculum vitae joint : <span style="color:#2c3038;font-weight:600;">' + echapperHtml(pieceJointe) + '</span>' +
            '</td>' +
          '</tr>' +
        '</table>' +
      '</td></tr>'
    : '';

  return '<!DOCTYPE html>' +
'<html lang="fr"><head><meta charset="utf-8">' +
'<meta name="viewport" content="width=device-width,initial-scale=1">' +
'<title>' + echapperHtml(identite.nom || 'Candidature') + '</title></head>' +
'<body style="margin:0;padding:0;background:#eceef2;">' +
'<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:#eceef2;padding:28px 12px;">' +
  '<tr><td align="center">' +
    '<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="600" style="max-width:600px;width:100%;background:#ffffff;border-radius:8px;overflow:hidden;font-family:Helvetica,Arial,sans-serif;">' +
      // Filet de couleur en tête
      '<tr><td style="height:4px;background:#3d4a6b;font-size:0;line-height:0;">&nbsp;</td></tr>' +
      '<tr><td style="padding:34px 40px 22px;">' + corpsHtml + '</td></tr>' +
      blocPj +
      // Signature
      '<tr><td style="padding:0 40px 34px;">' +
        '<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">' +
          '<tr><td style="border-top:1px solid #e4e6ec;padding-top:18px;">' +
            (identite.nom ? '<div style="font-size:15px;font-weight:700;color:#1f2430;margin-bottom:4px;">' + echapperHtml(identite.nom) + '</div>' : '') +
            (contacts ? '<div style="font-size:13px;color:#5b6478;">' + contacts + '</div>' : '') +
          '</td></tr>' +
        '</table>' +
      '</td></tr>' +
    '</table>' +
  '</td></tr>' +
'</table></body></html>';
}

// Version texte : lue par les clients qui refusent le HTML, et gage de bonne
// délivrabilité. Elle reprend le corps tel quel avec la signature en pied.
function construireEmailTexte(corps, identite) {
  const lignes = [nettoyerSignature(corps, identite)];
  const sig = [identite.nom, identite.tel, identite.mail].filter(Boolean);
  if (sig.length) lignes.push('', '--', sig.join('\n'));
  return lignes.join('\n');
}

// ═══════════════════════════════════════════════════════════════════════════
//  Lecture du CSV de suivi
//  Les lettres de motivation contiennent des retours a la ligne, encadres par
//  des guillemets. Un simple split('\\n') decoupe donc une offre en plusieurs
//  lignes et fausse tous les comptages : il faut un vrai analyseur.
// ═══════════════════════════════════════════════════════════════════════════
// Deux formats de date coexistent dans le suivi : tout ramener a AAAA-MM-JJ HH:MM.
function dateTriable(v) {
  const d = String(v || '').trim().replace(/^(\d{2})\/(\d{2})\/(\d{4})/, '$3-$2-$1');
  return /^\d{4}-\d{2}-\d{2}/.test(d) ? d : '';
}

// Renvoie { nbOffres, nbEnvoyees } a partir du fichier de suivi
function lireStatsCsv(chemin) {
  const lignes = lireSuivi(chemin);
  if (lignes.length < 2) return { nbOffres: 0, nbEnvoyees: 0 };

  const entetes = lignes[0].map(function (h) { return (h || '').trim(); });
  const iCand = entetes.indexOf('candidature');
  const iDate = entetes.indexOf('date_scrap');
  let nbEnvoyees = 0;
  let derniere = '';

  if (iCand >= 0) {
    for (let i = 1; i < lignes.length; i++) {
      const v = (lignes[i][iCand] || '').trim();
      // "Envoyee", "Oui", ou une candidature spontanee partie par e-mail
      if (/^(oui|envoy)/i.test(v) || /e-mail envoy/i.test(v)) {
        nbEnvoyees++;
        const d = dateTriable(lignes[i][iDate]);
        if (d > derniere) derniere = d;
      }
    }
  }
  return { nbOffres: lignes.length - 1, nbEnvoyees: nbEnvoyees, derniere: derniere };
}

// ── Offres a faire a la main ────────────────────────────────────────────────
// Certaines offres ne peuvent pas etre envoyees par un robot : Welcome To The
// Jungle renvoie toujours vers le site du recruteur, et l'Apec, France Travail
// ou Les Jeudis le font des que l'annonce est hebergee ailleurs. Le suivi les
// marque « manuelle » ou « externe ». Ce sont les seules qui reclament encore
// du temps a l'utilisateur : le dashboard en montre les mieux notees.
const MANUELLES_PATH = path.join(ROOT, 'output', 'manuelles-faites.json');

// Fichier absent : liste vide. Fichier abime : lireJson en garde une copie avant
// de repartir d'une liste vide, sinon une coche effacait toutes les autres.
const { lireJson } = noyau;
function lireListe(chemin, cle) { const j = lireJson(chemin, {}); return j && Array.isArray(j[cle]) ? j[cle] : []; }
function lireManuellesFaites() { return lireListe(MANUELLES_PATH, 'faites'); }

function ecrireManuellesFaites(liste) {
  fs.mkdirSync(path.dirname(MANUELLES_PATH), { recursive: true });
  noyau.ecrireFichier(MANUELLES_PATH, JSON.stringify({ faites: liste }, null, 2));
}

// Les robots n'ecrivent pas tous la date au meme format : « 19/07/2026 17:57 »
// pour les plus anciens, « 2026-07-19 17:57 » pour les recents. A defaut de
// date lisible, on renvoie 0 : l'offre passe derriere celles qui en ont une,
// au lieu de remonter en tete par accident.
function dateSuiviVersNombre(valeur) {
  const s = String(valeur || '').trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return Number(m[1] + m[2] + m[3]);
  m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (m) return Number(m[3] + m[2] + m[1]);
  return 0;
}

// Tout ce qui n'est pas parti et reclame un oeil : une offre retenue dans aucun
// des deux onglets etait perdue sans que personne le sache.
const A_TRAITER = /manuel|externe|la main|v[eé]rifier|[eé]chec|non confirm|incomplet|captcha|bloqu|quitt|ind[eé]termin|absent|plafond/i;

// Les mieux notees d'abord. Meme liste que la page Candidatures : l'accueil et
// la page annoncent toujours le meme total.
function offresManuelles(limite) {
  const aFaire = lireCandidatures(Infinity).aMain.filter(function (o) { return !o.postuleeMain; });
  return { offres: aFaire.slice(0, limite), total: aFaire.length };
}

// ── Mes candidatures ────────────────────────────────────────────────────────
// Suivi.csv est la memoire complete de la recherche, mais il est illisible a
// l'oeil nu. Cette lecture le remet en deux piles utiles : ce que le robot a
// deja envoye, et les bonnes offres qu'il n'a pas pu traiter lui-meme.
const RELANCES_PATH = path.join(ROOT, 'output', 'relances.json');
function lireRelancesTraitees() { return lireListe(RELANCES_PATH, 'traitees'); }

// Candidatures parties depuis 10 a 45 jours, sans reponse connue.
function lireRelances() {
  const c = lireCandidatures(Infinity);
  const aLaMain = c.aMain.filter(function (o) { return /\d/.test(o.postuleeMain); })
    .map(function (o) { return Object.assign({}, o, { date: o.postuleeMain }); });
  const rep = lireJson(path.join(ROOT, 'output', 'reponses.json'), {});
  const ent = lireJson(path.join(ROOT, 'output', 'entretiens.json'), []);
  return {
    offres: relances.aRelancer({
      envoyees: c.envoyees.concat(aLaMain), reponses: (rep.reponses || []).concat(rep.aConfirmer || []),
      entretiens: Array.isArray(ent) ? ent : [], traitees: lireRelancesTraitees(), nom: infosCandidat().nom,
    }),
    derniereAnalyse: rep.derniereAnalyse || '',
  };
}

// Pastille de chaque robot. Avant cette fonction, rien n'etait note : le suivi
// dit alors au moins quand le site a donne sa derniere offre.
function lireEtats() {
  const sortie = {};
  for (const [id, e] of Object.entries(etats.lireTous())) sortie[id] = etats.verdict(e);
  const cfg = lireConfig();
  const chemin = path.join(ROOT, (cfg.fichiers && cfg.fichiers.csv) || 'output/Suivi.csv');
  if (!fs.existsSync(chemin)) return sortie;
  let lignes;
  // Le suivi ne sert qu'a completer : occupe, il effacait aussi les « En panne ».
  try { lignes = lireSuivi(chemin); } catch (e) { return sortie; }
  const tete = (lignes[0] || []).map(function (h) { return h.trim(); });
  const iS = tete.indexOf('Source'), iD = tete.indexOf('date_scrap');
  const vues = {};
  for (const l of lignes.slice(1)) {
    const id = etats.idSource(l[iS]), d = dateTriable(l[iD]);
    if (id && d > (vues[id] || '')) vues[id] = d;
  }
  for (const id in vues) {
    if (!sortie[id]) sortie[id] = { genre: 'ancien', quand: vues[id].replace(' ', 'T'), detail: 'Sa réussite n’avait pas été notée : elle le sera au prochain.' };
  }
  return sortie;
}

// Liens de recherche que le robot refusera au depart, avec la raison : la tuile
// le dit avant le lancement au lieu d'annoncer « prêt ».
function lireLiensRefuses() {
  const cfg = lireConfig(), sortie = {};
  for (const cle of Object.keys(BESOINS_PLATEFORMES)) {
    if (!BESOINS_PLATEFORMES[cle].url) continue;
    const a = noyau.analyserUrlsPlateforme(cfg, cle);
    if (!a.urls.length && a.rejets.length) sortie[cle] = cli.nettoyer(a.rejets[0].raison).replace(/^./, function (l) { return l.toLowerCase(); });
  }
  return sortie;
}

function lireCandidatures(limite) {
  const config = lireConfig();
  const chemin = path.join(ROOT, (config.fichiers && config.fichiers.csv) || 'output/Suivi.csv');
  if (!fs.existsSync(chemin)) return { envoyees: [], aMain: [], stats: videsStats() };

  const lignes = lireSuivi(chemin);
  if (lignes.length < 2) return { envoyees: [], aMain: [], stats: videsStats() };

  const entetes = lignes[0].map(function (h) { return (h || '').trim(); });
  const col = function (ligne, nom) {
    const i = entetes.indexOf(nom);
    return i < 0 ? '' : String(ligne[i] == null ? '' : ligne[i]).trim();
  };

  // Les offres cochees « postulée à la main » restent sur l'onglet, marquees ;
  // seules celles ecartees (croix du dashboard) disparaissent.
  const faites = new Map(lireManuellesFaites().map(function (f) { return [f.lien, f]; }));
  const envoyees = [];
  const aFaire = new Map();
  const vuesEnvoi = new Set();

  for (let i = 1; i < lignes.length; i++) {
    const l = lignes[i];
    const candidature = col(l, 'candidature');
    const lien = col(l, 'Lien offre');
    const base = {
      lien: lien,
      nom: col(l, 'nom') || 'Offre sans titre',
      employeur: col(l, 'Employeur') === 'Null' ? '' : col(l, 'Employeur'),
      source: col(l, 'Source'),
      lieu: col(l, 'lieu'),
      tjm: col(l, 'TJM'),
      score: parseInt(col(l, 'score'), 10) || 0,
      date: col(l, 'date_scrap'),
      _rang: dateSuiviVersNombre(col(l, 'date_scrap')),
    };

    // Meme regle de detection que lireStatsCsv, pour que les compteurs du
    // dashboard et de cette page ne se contredisent jamais.
    if (/^(oui|envoy)/i.test(candidature) || /e-mail envoy/i.test(candidature)) {
      if (lien && vuesEnvoi.has(lien)) continue;
      if (lien) vuesEnvoi.add(lien);
      envoyees.push(Object.assign({}, base, {
        justification: col(l, 'justification'),
        lettre: col(l, 'lettre_motivation'),
        etat: candidature,
      }));
    } else if (A_TRAITER.test(candidature)) {
      // Le tri ne connaissait que deux cas : « envoyee » et « manuelle ou
      // externe ». Tout le reste tombait entre les deux et n'apparaissait sur
      // AUCUN des deux onglets. Une candidature dont l'envoi n'a pas pu etre
      // confirme — justement celle qui reclame un oeil humain — etait donc la
      // seule a devenir invisible. Elle rejoint le travail a faire, avec son
      // etat, pour que la carte puisse dire pourquoi elle est la.
      const fait = lien && faites.get(lien);
      if (!/^https?:\/\//i.test(lien) || (fait && fait.action === 'ignoree')) continue;
      // La derniere ligne parle : un ancien « Échec » cachait « À vérifier », et
      // poussait a postuler une seconde fois.
      aFaire.set(lien, Object.assign({}, base, {
        justification: col(l, 'justification'),
        // La lettre est deja ecrite : c'est elle qu'on vient chercher ici.
        lettre: col(l, 'lettre_motivation'),
        etat: candidature,
        postuleeMain: fait ? (fait.date || 'oui') : '',
      }));
    }
  }

  // Retentee apres un echec puis partie : plus rien a faire a la main.
  const aMain = [...aFaire.values()].filter(function (o) { return !vuesEnvoi.has(o.lien); });

  envoyees.sort(function (a, b) { return (b._rang - a._rang) || (b.score - a.score); });
  // Ce qui reste a faire d'abord ; les candidatures deja parties a la main
  // passent en fin de liste.
  aMain.sort(function (a, b) {
    return (!!a.postuleeMain - !!b.postuleeMain) || (b.score - a.score) || (b._rang - a._rang);
  });

  const scores = envoyees.map(function (o) { return o.score; }).filter(function (s) { return s > 0; });
  const stats = {
    nbEnvoyees: envoyees.length,
    nbAMain: aMain.filter(function (o) { return !o.postuleeMain; }).length,
    nbPostuleesMain: aMain.filter(function (o) { return o.postuleeMain; }).length,
    scoreMoyen: scores.length ? Math.round(scores.reduce(function (a, b) { return a + b; }, 0) / scores.length) : 0,
    derniere: envoyees.reduce(function (m, o) { const d = dateTriable(o.date); return d > m ? d : m; }, ''),
  };

  const n = limite === Infinity ? Infinity : Math.min(Math.max(limite || 60, 1), 20000);
  const nettoyer = function (o) { delete o._rang; return o; };
  return {
    envoyees: envoyees.slice(0, n).map(nettoyer),
    aMain: aMain.slice(0, n).map(nettoyer),
    stats: stats,
  };
}
function videsStats() { return { nbEnvoyees: 0, nbAMain: 0, scoreMoyen: 0, derniere: '' }; }

// ── Profil deduit par l'IA ──────────────────────────────────────────────────
// Ce que l'IA comprend du candidat a partir de son CV et de ses regles. C'est
// exactement ce qui sert a noter les offres : l'afficher permet de verifier
// que le robot a bien compris le profil avant de le laisser postuler.
const PROFIL_PATH = path.join(ROOT, 'output', 'profil.json');

async function construireProfil() {
  const cfg = lireConfig();
  let regles = '';
  try {
    const p = path.join(ROOT, (cfg.fichiers && cfg.fichiers.regles) || 'config/Regles.txt');
    if (fs.existsSync(p)) regles = fs.readFileSync(p, 'utf-8');
  } catch (e) {}
  let cv = '';
  try {
    // Meme resolution que cheminCvConfigure(), qui vit dans le gestionnaire de
    // requetes et n'est donc pas atteignable ici.
    const rel = (cfg.fichiers && cfg.fichiers.cvPdf) || '';
    if (rel) {
      const pcv = path.join(ROOT, rel.startsWith('assets') ? rel : path.join('assets', rel));
      if (fs.existsSync(pcv)) cv = await noyau.lireTextePdf(pcv);
    }
  } catch (e) {}
  if (!regles && !cv) throw new Error("Dépose ton CV : l'IA en tirera tes métiers et tes compétences, et tu verras ici ce qu'elle a compris.");

  const prompt = `Tu analyses le dossier d'un candidat pour en extraire une fiche de profil.

--- CV ---
${cv.slice(0, 6000)}
--- REGLES DE SCORING (ecrites par le candidat) ---
${regles.slice(0, 16000)}

Extrais UNIQUEMENT ce qui figure dans ces documents. N'invente rien : si une
information est absente, laisse la valeur vide ou la liste vide.

Reponds en JSON strict, sans markdown :
{
  "nom": "Prenom Nom",
  "titre": "intitule de poste actuel, 2 a 3 metiers separes par des points",
  "localisation": "Ville, Region",
  "email": "", "linkedin": "", "site": "",
  "badges": ["X ans", "TJM >= 000", "Full remote", "Freelance + CDI", "Anglais professionnel"],
  "metiersCompatibles": ["8 a 10 intitules de postes que ce profil peut viser"],
  "competences": ["10 a 15 competences techniques"],
  "secteurs": ["secteurs connus du candidat"],
  "softSkills": ["5 a 8 qualites demontrees"],
  "formation": ["diplomes et certifications"],
  "langues": ["Francais : natif", "Anglais : ..."],
  "exclus": ["types de postes ou contraintes redhibitoires pour ce candidat"]
}`;

  const brut = await noyau.appelIA(prompt, { ia: cfg.ia || {}, maxTokens: 2200, log: cli.service('Profil') });
  const p = noyau.parseJsonIA(brut);
  if (!p || typeof p !== 'object') throw new Error("L'IA n'a pas réussi à lire ton profil. Réessaie dans une minute.");

  // Les coordonnees viennent de la config, pas de l'IA : elles sont sures.
  const idc = infosCandidat();
  p.nom = p.nom || idc.nom;
  p.email = idc.mail || p.email || '';
  p.localisation = p.localisation || idc.adresse || '';
  p.genereLe = new Date().toISOString();

  for (const k of ['badges', 'metiersCompatibles', 'competences', 'secteurs', 'softSkills', 'formation', 'langues', 'exclus']) {
    if (!Array.isArray(p[k])) p[k] = [];
  }
  fs.mkdirSync(path.dirname(PROFIL_PATH), { recursive: true });
  noyau.ecrireFichier(PROFIL_PATH, JSON.stringify(p, null, 2));
  return p;
}

// `envRobot` : reglages valables pour ce passage seulement (choix du CV fait
// dans la fenetre de lancement). Le terminal ouvert par « start » en herite.
function lancerScriptDansTerminal(fichier, titre, fermerSiSucces, envRobot = {}) {
  const env = { ...process.env, ...envRobot };
  const prefixe = Object.keys(envRobot).map((k) => `${k}=${envRobot[k]} `).join('');
  const cheminScript = path.join(ROOT, 'scripts', fichier);
  if (!fs.existsSync(cheminScript)) {
    throw new Error(`Fichier introuvable : ${fichier}`);
  }
  if (process.platform === 'win32') {
    // Deux comportements de fin de fenêtre :
    //  - fermerSiSucces : la fenêtre disparaît si le script s'est bien terminé,
    //    et reste ouverte en cas d'erreur pour qu'on puisse en lire la cause.
    //  - sinon : la fenêtre reste toujours ouverte, pour relire les logs.
    const fin = fermerSiSucces
      ? `if errorlevel 1 (echo   Appuie sur une touche pour fermer. & pause >nul)`
      : `echo   Appuie sur une touche pour fermer. & pause >nul`;
    const commande = `start "${titre}" cmd /c ""${NODE_EXE}" "${cheminScript}" & ${fin}"`;
    exec(commande, { cwd: path.join(ROOT, 'scripts'), env });
  } else if (process.platform === 'darwin') {
    exec(`osascript -e 'tell application "Terminal" to do script "cd \\"${__dirname}\\" && ${prefixe}${NODE_EXE} \\"${cheminScript}\\""'`);
  } else {
    exec(`x-terminal-emulator -e "${NODE_EXE} \\"${cheminScript}\\""`, { cwd: __dirname, env });
  }
}

// Fusion récursive de deux objets config (le patch écrase, mais les clés
// absentes du patch sont conservées ; les tableaux sont remplacés tels quels).
// La photo de profil, si l'utilisateur en a déposé une dans assets/. Son
// absence est le cas normal : c'est pour cela que /api/profil l'annonce, pour
// que le panneau n'aille pas demander une image inexistante et laisser un 404
// rouge dans la console à chaque ouverture du tableau de bord.
// Lecture de la configuration côté serveur. Quatorze routes faisaient chacune
// leur JSON.parse nu : un config.json abîmé rendait un 500 avec un message de
// parseur brut, différent selon la page ouverte. Ici, un seul endroit, un seul
// message, et le .bak proposé comme porte de sortie.
function lireConfig() {
  try {
    return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'));
  } catch (e) {
    if (e.code === 'ENOENT') throw new Error('config/config.json est introuvable. Redémarre le launcher : il en recréera un vierge.');
    throw new Error('config/config.json est illisible (' + e.message + '). Une sauvegarde du dernier enregistrement réussi peut exister dans config/config.json.bak.');
  }
}

function cheminPhotoProfil() {
  const types = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
  for (const base of ['photo', 'profil', 'avatar', 'moi']) {
    for (const ext of Object.keys(types)) {
      const chemin = path.join(ROOT, 'assets', base + ext);
      if (fs.existsSync(chemin)) return { chemin, type: types[ext] };
    }
  }
  return null;
}

// Écriture de la configuration en deux temps (noyau.ecrireFichier) : un
// writeFileSync direct interrompu (coupure, disque plein, antivirus) laissait un
// config.json tronqué, et les quinze robots refusaient de démarrer, mots de
// passe et clés API compris.
// La copie .bak garde le dernier état connu bon.
function ecrireConfig(config) {
  const texte = JSON.stringify(config, null, 2);
  try {
    if (fs.existsSync(CONFIG_PATH)) fs.copyFileSync(CONFIG_PATH, CONFIG_PATH + '.bak');
  } catch (e) { /* pas de sauvegarde possible : on remplace quand meme */ }
  noyau.ecrireFichier(CONFIG_PATH, texte);
}

// Modifie les reglages a partir de ce que contient le fichier MAINTENANT. Creer
// une tache Windows prend plusieurs secondes : la planification reecrivait
// ensuite la copie lue au depart, et effacait un mot de passe ou une cle
// enregistres entre-temps.
function modifierConfig(changer) {
  const config = lireConfig();
  changer(config);
  ecrireConfig(config);
}

function fusionProfondeConfig(base, patch) {
  const estObjet = (x) => x && typeof x === 'object' && !Array.isArray(x);
  const out = estObjet(base) ? Object.assign({}, base) : {};
  for (const k of Object.keys(patch || {})) {
    out[k] = (estObjet(patch[k]) && estObjet(out[k])) ? fusionProfondeConfig(out[k], patch[k]) : patch[k];
  }
  return out;
}

function ouvrirFichier(fichier) {
  // Les chemins de config (ex: "output/rapport.html") sont relatifs à la RACINE
  // du projet, pas au dossier launcher/. On résout donc depuis ROOT.
  const chemin = path.isAbsolute(fichier) ? fichier : path.join(ROOT, fichier);
  if (!fs.existsSync(chemin)) throw new Error(`Fichier introuvable : ${chemin}`);
  if (process.platform === 'win32') {
    exec(`start "" "${chemin}"`);
  } else if (process.platform === 'darwin') {
    exec(`open "${chemin}"`);
  } else {
    exec(`xdg-open "${chemin}"`);
  }
}

// Télécharge le HTML brut d'une URL côté serveur (évite les blocages CORS du
// navigateur). Suit les redirections, se fait passer pour un vrai navigateur.
// Normalise pour comparer un nom d'entreprise a un nom de lieu Google.
function _cleNom(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

// Ouvre la fiche Google Maps de l'entreprise et lit ses avis, tries du plus
// recent au plus ancien. Le controle du nom evite le piege observe en test :
// une recherche « Capgemini Paris » ouvrait la fiche « BCG Platinion », et on
// aurait analyse les avis d'une autre societe.
async function lireAvisGoogleMaps(entreprise, maxAvis = 12, nomAttendu) {
  const societe = nomAttendu || entreprise;
  const { chromium } = require('playwright');
  let nav;
  try { nav = await chromium.launch({ headless: true, channel: 'msedge' }); }
  catch (e) { nav = await chromium.launch({ headless: true }); }

  try {
    const page = await (await nav.newContext({ locale: 'fr-FR' })).newPage();
    await page.goto('https://www.google.com/maps/search/' + encodeURIComponent(entreprise),
      { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(2500);

    // Banniere de consentement : on refuse tout ce qui n'est pas necessaire.
    for (const libelle of ['Tout refuser', 'Reject all', 'Refuser tout']) {
      const b = page.getByRole('button', { name: libelle, exact: false }).first();
      if (await b.isVisible({ timeout: 1500 }).catch(() => false)) {
        await b.click().catch(() => {});
        await page.waitForTimeout(2000);
        break;
      }
    }

    // La recherche peut deja avoir ouvert une fiche, sinon on prend le premier
    // resultat dont le nom ressemble a l'entreprise demandee.
    if (!/\/maps\/place\//.test(page.url())) {
      const liens = page.locator('a[href*="/maps/place/"]');
      const n = Math.min(await liens.count().catch(() => 0), 6);
      const attendu = _cleNom(societe).split(' ')[0];
      let ouvert = false;
      for (let i = 0; i < n; i++) {
        const lib = _cleNom(await liens.nth(i).getAttribute('aria-label').catch(() => ''));
        if (attendu && lib.includes(attendu)) {
          await liens.nth(i).click().catch(() => {});
          ouvert = true;
          break;
        }
      }
      if (!ouvert && n > 0) await liens.first().click().catch(() => {});
      await page.waitForTimeout(3000);
    }

    const titre = (await page.title().catch(() => '')).replace(/\s*[-–—]\s*Google\s*Maps\s*$/i, '').trim();
    const attendu = _cleNom(societe).split(' ')[0];
    if (attendu && !_cleNom(titre).includes(attendu)) {
      return { erreur: 'Aucune fiche Google Maps ne correspond a « ' + societe + ' » (fiche trouvee : « ' + titre + ' »).', avis: [], lieu: titre };
    }

    const onglet = page.getByRole('tab', { name: /avis|reviews/i }).first();
    if (await onglet.isVisible({ timeout: 5000 }).catch(() => false)) {
      await onglet.click().catch(() => {});
      await page.waitForTimeout(3000);
    }

    // Trier par date : par defaut Google affiche « les plus pertinents ».
    const btnTri = page.getByRole('button', { name: /trier|sort/i }).first();
    if (await btnTri.isVisible({ timeout: 2500 }).catch(() => false)) {
      await btnTri.click().catch(() => {});
      await page.waitForTimeout(1200);
      const recents = page.getByRole('menuitemradio', { name: /plus r[ée]cent|newest/i }).first();
      if (await recents.isVisible({ timeout: 2000 }).catch(() => false)) {
        await recents.click().catch(() => {});
        await page.waitForTimeout(2500);
      }
    }

    // Charger davantage d'avis en faisant defiler le panneau.
    for (let i = 0; i < 4; i++) {
      await page.evaluate(() => {
        const p = document.querySelector('div[role="main"] div[tabindex="-1"]')
          || document.querySelector('div[role="main"]');
        if (p) p.scrollTop = p.scrollHeight;
      }).catch(() => {});
      await page.waitForTimeout(1200);
    }

    const note = (await page.locator('div.fontDisplayLarge').first().innerText().catch(() => '')).trim();

    const avis = await page.evaluate((limite) => {
      const vus = new Set();
      const out = [];
      for (const bloc of document.querySelectorAll('div[data-review-id]')) {
        const id = bloc.getAttribute('data-review-id');
        if (vus.has(id)) continue;
        vus.add(id);
        const noeud = bloc.querySelector('.wiI7pd')
          || [...bloc.querySelectorAll('*')].find((e) => !e.children.length && (e.textContent || '').trim().length > 40);
        const texte = ((noeud && noeud.textContent) || '').trim();
        if (!texte) continue;
        const et = bloc.querySelector('[role="img"][aria-label*="toile"]');
        const dateNoeud = [...bloc.querySelectorAll('span')]
          .find((e) => /il y a |ago/i.test(e.textContent || ''));
        out.push({
          date: dateNoeud ? dateNoeud.textContent.trim() : '',
          etoiles: et ? (et.getAttribute('aria-label') || '').trim() : '',
          texte: texte.slice(0, 400),
        });
        if (out.length >= limite) break;
      }
      return out;
    }, maxAvis).catch(() => []);

    return { lieu: titre, note, avis };
  } finally {
    await nav.close().catch(() => {});
  }
}

function telechargerTexte(cibleUrl, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (redirects > 5) return reject(new Error('Trop de redirections'));
    let u;
    try { u = new URL(cibleUrl); } catch { return reject(new Error('URL invalide')); }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return reject(new Error('URL non http(s)'));
    const lib = u.protocol === 'https:' ? require('https') : require('http');
    const requete = lib.get(u, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'fr-FR,fr;q=0.9,en;q=0.8',
      },
    }, (r) => {
      if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) {
        r.resume();
        const suivant = new URL(r.headers.location, u).href;
        return telechargerTexte(suivant, redirects + 1).then(resolve, reject);
      }
      if (r.statusCode !== 200) { r.resume(); return reject(new Error('HTTP ' + r.statusCode)); }
      let data = '';
      r.setEncoding('utf8');
      r.on('data', (c) => { data += c; if (data.length > 3_000_000) { resolve(data); r.destroy(); } });
      r.on('end', () => resolve(data));
      r.on('error', reject);                       // coupe en plein milieu : la page attendait sans fin
    });
    requete.on('error', reject);
    // Le delai de Node ne compte que les silences : 45 s au total, redirection non comprise.
    const garde = setTimeout(() => requete.destroy(new Error('Délai dépassé (45 s)')), 45000);
    requete.on('close', () => clearTimeout(garde));
    requete.setTimeout(15000, () => requete.destroy(new Error('Délai dépassé (15 s)')));
  });
}

// Convertit une page HTML en texte lisible (best effort) pour l'envoyer à l'IA.
function htmlVersTexte(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/(p|div|li|h[1-6]|tr|section|article|header|footer)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>').replace(/&#39;/g, "'").replace(/&quot;/gi, '"')
    .replace(/&eacute;/gi, 'é').replace(/&egrave;/gi, 'è').replace(/&agrave;/gi, 'à')
    .replace(/&ccedil;/gi, 'ç').replace(/&ecirc;/gi, 'ê').replace(/&#(\d+);/g, (_, n) => {
      try { return String.fromCharCode(parseInt(n, 10)); } catch { return ' '; }
    })
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// ── Recherche d'adresses de candidature sur le site de l'entreprise ──────────
// Une IA ne connait pas les adresses e-mail : au mieux elle en deduit un format
// plausible (recrutement@domaine.fr), au pire elle invente. On ne lui demande
// donc plus l'adresse, on va la lire sur le site officiel. Toute adresse
// renvoyee ici a ete vue sur une page reelle, dont on garde l'URL.

// Bruit courant dans le HTML : pixels de suivi, exemples de doc, outils tiers.
const EMAIL_DOMAINES_BRUIT = /(sentry\.io|wixpress|example\.(com|org)|domain\.(com|tld)|votredomaine|monsite|email\.com|test\.com|w3\.org|schema\.org|godaddy|squarespace|shopify|sentry-next|localhost|@(xxx|yyy|zzz|abc)\.|nomdedomaine|votresite)/i;
const EMAIL_BOITES_MORTES = /^(no-?reply|donotreply|ne-?pas-?repondre|postmaster|abuse|webmaster|hostmaster|mailer-daemon|bounce)/i;
// Adresses reelles mais qui ne sont pas des destinataires de candidature :
// y envoyer un CV le condamne au classement vertical. On les ecarte.
const EMAIL_HORS_SUJET = /^(dpo|rgpd|gdpr|privacy|confidentialite|cert|csirt|soc|security|securite|alerte?|alert|phishing|vulnerabilit|presse|press|media|investisseur|investor|actionnaire|juridique|legal)([.\-_]|$)/i;

// Une adresse de candidature vaut mieux qu'une adresse de contact generale,
// qui vaut mieux qu'un standard. On classe pour proposer la meilleure d'abord.
function scorerEmail(email, domaineSite) {
  const [local, domaine] = email.toLowerCase().split('@');
  let score;
  if (/(recrut|^rh$|^rh[.-]|[.-]rh$|^hr$|^hr[.-]|job|career|carrier|carrière|carriere|candidat|emploi|talent|drh|^cv$|stage|alternance)/.test(local)) score = 100;
  else if (/(contact|nous-?ecrire)/.test(local)) score = 60;
  else if (/(info|hello|bonjour|accueil|communication|direction|secretariat)/.test(local)) score = 40;
  else score = 20;
  // Une adresse hebergee ailleurs que sur le domaine du site est souvent celle
  // d'un prestataire ou d'un partenaire : on la garde mais on la relegue.
  if (domaineSite && domaine !== domaineSite && !domaine.endsWith('.' + domaineSite)) score -= 35;
  return score;
}

function extraireEmailsHtml(html, urlSource, domaineSite) {
  const trouves = new Map();
  const ajouter = (brut) => {
    let email = String(brut || '').trim().toLowerCase()
      .replace(/^mailto:/, '').split('?')[0]
      .replace(/^[<("']+|[>)"',.;:]+$/g, '');
    try { email = decodeURIComponent(email); } catch (_) {}
    if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email)) return;
    if (email.length > 100) return;
    if (/\.(png|jpe?g|gif|svg|webp|css|js|woff2?|ttf|ico|pdf)$/.test(email)) return;
    if (EMAIL_DOMAINES_BRUIT.test(email)) return;
    if (EMAIL_BOITES_MORTES.test(email.split('@')[0])) return;
    if (EMAIL_HORS_SUJET.test(email.split('@')[0])) return;
    // Exemples de formats laisses dans les pages ("prenom.nom@societe.fr").
    if (/^(prenom|nom|firstname|lastname|jane|john)[.\-_]?(nom|name|doe|smith)?$/i.test(email.split('@')[0])) return;
    if (!trouves.has(email)) {
      trouves.set(email, { email, source: urlSource, score: scorerEmail(email, domaineSite) });
    }
  };
  // Les liens mailto: sont la source la plus sure. htmlVersTexte les detruit,
  // c'est pourquoi on travaille ici sur le HTML brut et non sur le texte.
  let m;
  const reMailto = /mailto:([^"'\s>]+)/gi;
  while ((m = reMailto.exec(html))) ajouter(m[1]);
  // Puis les adresses ecrites en clair dans le texte de la page.
  const texte = htmlVersTexte(html);
  const rePlein = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
  while ((m = rePlein.exec(texte))) ajouter(m[0]);
  return [...trouves.values()];
}

// Retrouve le domaine officiel d'une entreprise via DuckDuckGo quand l'IA n'a
// pas fourni de site exploitable.
async function devinerSiteEntreprise(nom) {
  // DuckDuckGo repond 202 (page de defi) des qu'on enchaine trop vite : meme
  // strategie que /api/outils/recherche-web, quelques essais espaces suffisent.
  let html = '';
  for (let essai = 0; essai < 3; essai++) {
    try {
      html = await telechargerTexte('https://html.duckduckgo.com/html/?q=' + encodeURIComponent(nom + ' site officiel'));
      if (html && /result__a/.test(html)) break;
    } catch (_) { /* 202 ou reseau : on retente */ }
    await new Promise((r) => setTimeout(r, 1500 * (essai + 1)));
  }
  if (!html || !/result__a/.test(html)) return null;
  const re = /class="result__a"[^>]*href="([^"]+)"/gi;
  let m;
  while ((m = re.exec(html))) {
    let href = m[1];
    // DuckDuckGo enrobe les liens : //duckduckgo.com/l/?uddg=<url encodee>
    const uddg = /[?&]uddg=([^&]+)/.exec(href);
    if (uddg) { try { href = decodeURIComponent(uddg[1]); } catch (_) {} }
    if (!/^https?:\/\//.test(href)) continue;
    let h;
    try { h = new URL(href); } catch (_) { continue; }
    // On ecarte les annuaires et reseaux sociaux : on veut le site de la boite.
    if (/(linkedin|facebook|twitter|x\.com|instagram|youtube|wikipedia|societe\.com|verif\.com|pappers|infogreffe|indeed|glassdoor|welcometothejungle|duckduckgo)/i.test(h.hostname)) continue;
    return h.origin;
  }
  return null;
}

// Beaucoup de sites d'entreprise (Cloudflare & co) repondent 403 a un client
// HTTP simple. Playwright est deja une dependance du projet : on relit alors
// les pages avec un vrai navigateur, comme pour les avis Google Maps.
async function telechargerAvecNavigateur(urls) {
  const { chromium } = require('playwright');
  let nav;
  try { nav = await chromium.launch({ headless: true, channel: 'msedge' }); }
  catch (_) { nav = await chromium.launch({ headless: true }); }
  const pages = [];
  try {
    const ctx = await nav.newContext({ locale: 'fr-FR' });
    const page = await ctx.newPage();
    // Inutile de charger images et polices : on ne veut que le HTML.
    await page.route('**/*', (route) => {
      const t = route.request().resourceType();
      if (t === 'image' || t === 'font' || t === 'media') return route.abort();
      route.continue();
    });
    for (const u of urls) {
      try {
        await page.goto(u, { waitUntil: 'domcontentloaded', timeout: 20000 });
        await page.waitForTimeout(600);
        pages.push({ url: u, html: await page.content() });
      } catch (_) { /* page injoignable : on passe a la suivante */ }
    }
  } finally {
    try { await nav.close(); } catch (_) {}
  }
  return pages;
}

async function trouverEmailsEntreprise(nom, siteIndice) {
  let origine = null;
  if (siteIndice && /^https?:\/\//.test(String(siteIndice).trim())) {
    try { origine = new URL(String(siteIndice).trim()).origin; } catch (_) {}
  }
  if (!origine) origine = await devinerSiteEntreprise(nom);
  if (!origine) return { erreur: 'Site officiel introuvable pour « ' + nom + ' ».', adresses: [] };

  const domaineSite = new URL(origine).hostname.replace(/^www\./, '');
  const pages = [];

  // 1) L'accueil, qui sert aussi a reperer les pages interessantes.
  let accueil = '';
  let viaNavigateur = false;
  try { accueil = await telechargerTexte(origine); }
  catch (e) {
    // 403 / 202 : protection anti-bot. On repasse par un vrai navigateur.
    const secours = await telechargerAvecNavigateur([origine]).catch(() => []);
    if (!secours.length) return { erreur: 'Site injoignable (' + e.message + ').', site: origine, adresses: [] };
    accueil = secours[0].html;
    viaNavigateur = true;
  }
  pages.push({ url: origine, html: accueil });

  // 2) Les pages contact / carrieres / mentions legales reperees sur l'accueil.
  //    On suit les liens reels du site plutot que de deviner des chemins.
  const candidates = new Set();
  const reLien = /href\s*=\s*["']([^"'#]+)["']/gi;
  let m;
  while ((m = reLien.exec(accueil))) {
    const href = m[1];
    if (!/(contact|carri|recrut|job|emploi|rejoin|talent|nous-rejoindre|mentions|legal|career)/i.test(href)) continue;
    let abs;
    try { abs = new URL(href, origine); } catch (_) { continue; }
    if (abs.hostname.replace(/^www\./, '') !== domaineSite) continue;
    if (/\.(pdf|jpe?g|png|gif|svg|zip|docx?)$/i.test(abs.pathname)) continue;
    candidates.add(abs.origin + abs.pathname);
    if (candidates.size >= 8) break;
  }
  // Repli si l'accueil n'expose aucun lien utile (menus en JavaScript).
  if (candidates.size === 0) {
    for (const p of ['/contact', '/contactez-nous', '/nous-rejoindre', '/carrieres', '/recrutement', '/mentions-legales']) {
      candidates.add(origine + p);
    }
  }

  const aLire = [...candidates].slice(0, 8);
  if (viaNavigateur) {
    // Le site filtre les clients HTTP simples : inutile de reessayer sans.
    pages.push(...await telechargerAvecNavigateur(aLire).catch(() => []));
  } else {
    const resultats = await Promise.allSettled(
      aLire.map(u => telechargerTexte(u).then(html => ({ url: u, html })))
    );
    for (const r of resultats) if (r.status === 'fulfilled') pages.push(r.value);
  }

  // 3) Extraction, dedoublonnage (on garde la meilleure source par adresse).
  const parEmail = new Map();
  for (const p of pages) {
    for (const trouve of extraireEmailsHtml(p.html, p.url, domaineSite)) {
      const existant = parEmail.get(trouve.email);
      // Une adresse vue sur /recrutement est mieux sourcee que la meme vue sur
      // l'accueil : on privilegie la page la plus specifique.
      const pertinente = /(recrut|carri|job|emploi|rejoin|talent|career)/i.test(trouve.source);
      if (!existant || (pertinente && !/(recrut|carri|job|emploi|rejoin|talent|career)/i.test(existant.source))) {
        parEmail.set(trouve.email, trouve);
      }
    }
  }

  const adresses = [...parEmail.values()].sort((a, b) => b.score - a.score).slice(0, 6);
  return { site: origine, domaine: domaineSite, pagesLues: pages.length, adresses };
}

// ── Helpers PDF (pdfkit) ─────────────────────────────────────────────────────
const MOIS_FR = ['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'];
function dateFr(d = new Date()) {
  return `${d.getDate()} ${MOIS_FR[d.getMonth()]} ${d.getFullYear()}`;
}
// Identite du candidat : lue dans Regles.txt, completee par config.json.
// Aucune valeur en dur, le projet doit servir a n'importe quel utilisateur.
function infosCandidat() {
  let regles = '';
  let cfg = {};
  try { cfg = lireConfig(); } catch (e) {}
  try {
    const p = path.join(ROOT, (cfg.fichiers && cfg.fichiers.regles) || 'config/Regles.txt');
    if (fs.existsSync(p)) regles = fs.readFileSync(p, 'utf-8');
  } catch (e) {}

  const idc = extraireIdentite(regles, (cfg.gmail && cfg.gmail.email) || '');
  const tel = (cfg.linkedin && cfg.linkedin.telephone) || idc.tel || '';
  const mail = idc.mail || (cfg.gmail && cfg.gmail.email)
    || (cfg.freework && cfg.freework.email) || '';

  const adrM = regles.match(/^[\s>*#=-]*(?:adresse|localisation|ville|r[eé]gion)\s*[:\-\u2013\u2014]\s*(.+)$/im);
  // Sans libelle : une ligne du CV qui commence par « Lyon (69) » ou « 69003 Lyon ».
  const iCv = regles.search(/^.*CV\s+DE\s+REFERENCE.*$/im);
  const villeM = adrM || regles.slice(Math.max(iCv, 0)).match(/^[\s>*#=-]*([A-ZÀ-Þ][A-Za-zÀ-ÿ' -]{1,40}?\s*\((?:\d{2,3}|2[AB])\)|\d{5}\s+[A-ZÀ-Þ][A-Za-zÀ-ÿ' -]{1,40})/m);
  const adresse = villeM ? villeM[1].trim().replace(/\s{2,}/g, ' ') : '';

  return { nom: idc.nom || '', tel, mail, adresse };
}
// Écrit une ligne avec segments **gras** intercalés (texte continu pdfkit).
function ecrireLigneRiche(doc, ligne, taille) {
  const morceaux = ligne.split(/(\*\*[^*]+\*\*)/g).filter(Boolean);
  morceaux.forEach((m, i) => {
    const gras = /^\*\*[^*]+\*\*$/.test(m);
    const dernier = i === morceaux.length - 1;
    doc.font(gras ? 'Helvetica-Bold' : 'Helvetica').fontSize(taille)
       .text(m.replace(/\*\*/g, ''), { continued: !dernier });
  });
}
// Rend un texte "markdown léger" (## titre, ### sous-titre, - puce, 1. liste,
// **gras**) dans un PDF propre et lisible.
function ecrireMarkdownPdf(doc, texte) {
  const lignes = texte.replace(/\r\n/g, '\n').split('\n');
  const gaucheListe = doc.page.margins.left + 20;
  for (const raw of lignes) {
    const l = raw.trim();
    if (!l || /^([-*_])(\s*\1){2,}$/.test(l)) { doc.moveDown(0.5); continue; }
    let m;
    if ((m = l.match(/^##\s+(.+)/))) {
      doc.moveDown(0.6);
      doc.font('Helvetica-Bold').fontSize(13).fillColor('#6C4CF0').text(m[1].replace(/\*\*/g, ''));
      doc.moveDown(0.15); doc.fillColor('#1a1a1a');
    } else if ((m = l.match(/^#{3,}\s+(.+)/)) || (m = l.match(/^\*\*(.+?)\*\*\s*:?\s*$/))) {
      doc.moveDown(0.25);
      doc.font('Helvetica-Bold').fontSize(11.5).fillColor('#1a1a1a').text(m[1].replace(/\*\*/g, ''));
      doc.moveDown(0.1);
    } else if ((m = l.match(/^[-*•]\s+(.+)/))) {
      const y = doc.y;
      doc.font('Helvetica-Bold').fontSize(10.5).fillColor('#6C4CF0').text('•', doc.page.margins.left + 4, y);
      doc.fillColor('#1a1a1a');
      doc.text('', gaucheListe, y);
      ecrireLigneRiche(doc, m[1], 10.5);
      doc.text('', doc.page.margins.left);
    } else if ((m = l.match(/^(\d+)[.)]\s+(.+)/))) {
      const y = doc.y;
      doc.font('Helvetica-Bold').fontSize(10.5).fillColor('#6C4CF0').text(m[1] + '.', doc.page.margins.left + 4, y);
      doc.fillColor('#1a1a1a');
      doc.text('', gaucheListe, y);
      ecrireLigneRiche(doc, m[2], 10.5);
      doc.text('', doc.page.margins.left);
    } else {
      doc.fillColor('#1a1a1a');
      ecrireLigneRiche(doc, l, 10.5);
    }
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://localhost:${PORT}`);

    // Le launcher garde mots de passe et cles API, lance des robots et peut
    // remplacer son propre code (/api/mise-a-jour). Seul l'onglet APOST doit
    // pouvoir lui parler :
    //  - Host : bloque le « DNS rebinding » (un site qui se fait passer pour
    //    localhost afin de lire /api/config) ;
    //  - Origin / Sec-Fetch-Site : bloque les requetes envoyees par une autre
    //    page ouverte dans le navigateur (CSRF).
    if (!requeteDeConfiance(req)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Requete refusee : seul le launcher APOST ouvert sur ce PC peut appeler ce serveur.');
      return;
    }

    // Mise a jour du programme depuis un zip choisi dans Reglages. Le corps
    // est le zip brut ; les fichiers de l'utilisateur ne sont jamais ecrits.
    if (req.method === 'POST' && url.pathname === '/api/mise-a-jour') {
      const LIMITE = 300 * 1024 * 1024;
      const morceaux = [];
      let taille = 0;
      try {
        await new Promise((resolve, reject) => {
          req.on('data', (c) => {
            taille += c.length;
            if (taille > LIMITE) { reject(new Error('Zip trop gros (plus de 300 Mo).')); req.destroy(); return; }
            morceaux.push(c);
          });
          req.on('end', resolve);
          req.on('error', reject);
        });
        const bilan = await require('./mise-a-jour').appliquerMiseAJour(Buffer.concat(morceaux), ROOT);
        return envoyerJson(res, 200, { ok: true, ...bilan });
      } catch (e) {
        return envoyerJson(res, 400, { erreur: e.message });
      }
    }

    // ── Fichiers statiques (images UI + Font Awesome vendorisé) ──────────────
    // Deux points de montage en lecture seule, protégés contre la traversée de chemin.
    if (req.method === 'GET' && (url.pathname.startsWith('/assets/ui/') || url.pathname.startsWith('/vendor/fa/') || url.pathname.startsWith('/vendor/inter/'))) {
      const MONTAGES = {
        '/assets/ui/': path.join(ROOT, 'assets', 'ui'),
        '/vendor/fa/': path.join(ROOT, 'node_modules', '@fortawesome', 'fontawesome-free'),
        '/vendor/inter/': path.join(ROOT, 'node_modules', '@fontsource-variable', 'inter'),
      };
      const TYPES = {
        '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
        '.woff2': 'font/woff2', '.woff': 'font/woff',
        '.ttf': 'font/ttf', '.webp': 'image/webp', '.png': 'image/png',
        '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
      };
      const prefixe = url.pathname.startsWith('/assets/ui/') ? '/assets/ui/'
        : url.pathname.startsWith('/vendor/fa/') ? '/vendor/fa/' : '/vendor/inter/';
      const base = MONTAGES[prefixe];
      let relatif = '';
      try { relatif = decodeURIComponent(url.pathname.slice(prefixe.length)); } catch (e) { /* adresse mal formee : introuvable */ }
      const chemin = path.normalize(path.join(base, relatif));
      const ext = path.extname(chemin).toLowerCase();
      // Le séparateur final compte : sans lui, « startsWith(assets/ui) » laisse
      // aussi passer un dossier voisin nommé assets/ui-quelquechose. La
      // traversée par « .. » est déjà bloquée par normalize + ce test, mais le
      // test doit porter sur le dossier, pas sur le préfixe de son nom.
      if (!chemin.startsWith(base + path.sep) || !TYPES[ext] || !fs.existsSync(chemin) || !fs.statSync(chemin).isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('introuvable'); return;
      }
      // /vendor/* = dépendances npm figées (Font Awesome, Inter) → cache long :
      // elles ne sont plus re-téléchargées ni re-parsées à chaque navigation,
      // ce qui fluidifie nettement le passage d'une page à l'autre.
      // /assets/ui/* (nos CSS/JS/images, susceptibles d'évoluer) → revalidation.
      const cache = url.pathname.startsWith('/vendor/')
        ? 'public, max-age=604800' : 'no-cache';
      const s = fs.statSync(chemin), marque = '"' + Math.round(s.mtimeMs) + '-' + s.size + '"';
      if (req.headers['if-none-match'] === marque) { res.writeHead(304, { ETag: marque, 'Cache-Control': cache }); res.end(); return; }
      res.writeHead(200, { 'Content-Type': TYPES[ext], 'Cache-Control': cache, ETag: marque });
      res.end(fs.readFileSync(chemin));
      return;
    }

    if (req.method === 'GET' && url.pathname === '/') {
      const html = chargerHtml();
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/config') {
      const chemin = fs.existsSync(CONFIG_PATH) ? CONFIG_PATH : EXAMPLE_PATH;
      if (!fs.existsSync(chemin)) return envoyerJson(res, 404, { erreur: 'Aucun fichier de configuration trouvé.' });
      const config = JSON.parse(fs.readFileSync(chemin, 'utf-8'));
      return envoyerJson(res, 200, config);
    }

    if (req.method === 'POST' && url.pathname === '/api/config') {
      // Fusion PROFONDE avec la config existante : on ne remplace que les champs
      // envoyés par le formulaire, sans jamais effacer ceux qu'il ne gère pas
      // (ex. linkedin.starts, réglages Indeed…). Évite la perte de données.
      const patch = await lireCorpsJson(req);
      let existant = {};
      // Fichier abime : enregistrer par-dessus perdrait mots de passe et cles, .bak compris.
      try { if (fs.existsSync(CONFIG_PATH)) existant = lireConfig(); } catch (e) { return envoyerJson(res, 500, { erreur: e.message }); }
      const fusion = fusionProfondeConfig(existant, patch);
      ecrireConfig(fusion);
      return envoyerJson(res, 200, { ok: true });
    }

    if (req.method === 'POST' && url.pathname === '/api/lancer') {
      const { script, cv, cvModele } = await lireCorpsJson(req);
      const info = Object.hasOwn(SCRIPTS, script) && SCRIPTS[script];
      if (!info) return envoyerJson(res, 400, { erreur: `Script inconnu : ${script}` });
      // Valeurs prises dans des listes fermees : rien de libre n'atteint le terminal.
      const envRobot = {};
      if (cv === 'mien' || cv === 'genere') envRobot.APOST_CV = cv;
      if (cv === 'genere' && CV_TEMPLATES.some((t) => t.id === cvModele)) envRobot.APOST_CV_MODELE = cvModele;
      lancerScriptDansTerminal(info.fichier, info.titre, info.fermerSiSucces === true, envRobot);
      cli.ligne('ok', info.titre.replace(/^APOST : /, '') + ' lancé dans sa propre fenêtre');
      return envoyerJson(res, 200, { ok: true });
    }

    // ── Choix du CV avant un lancement ───────────────────────────────────────
    if (req.method === 'GET' && url.pathname === '/api/cv/choix') {
      const config = lireConfig();
      const script = url.searchParams.get('script') || '';
      const r = cvCible.reglage(config, script);
      const mien = noyau.cheminCv(config, ROOT);
      return envoyerJson(res, 200, {
        genere: r.actif, modele: r.template,
        monCv: fs.existsSync(mien) ? path.basename(mien) : '',
      });
    }
    if (req.method === 'GET' && url.pathname === '/api/cv/mien') {
      const mien = noyau.cheminCv(lireConfig(), ROOT);
      if (!fs.existsSync(mien) || path.extname(mien).toLowerCase() !== '.pdf') { res.writeHead(404); res.end('CV introuvable'); return; }
      res.writeHead(200, { 'Content-Type': 'application/pdf', 'Cache-Control': 'no-store' });
      res.end(fs.readFileSync(mien));
      return;
    }
    if (url.pathname === '/api/cv/apercu') {
      try {
        if (req.method === 'POST') {
          // La derniere vraie candidature sert d'offre : l'apercu montre ainsi
          // ce que le robot aurait envoye, pas une demonstration abstraite.
          const config = lireConfig();
          const c = (lireCandidatures(1).envoyees || [])[0] || {};
          const poste = c.nom || 'Poste visé par le CV';
          await cvCible.genererApercu({
            config, poste,
            regles: noyau.lireRegles(path.join(ROOT, (config.fichiers && config.fichiers.regles) || 'config/Regles.txt')),
            offre: [poste, c.employeur, c.lieu, c.justification].filter(Boolean).join('\n'),
            log: cli.service('CV'),
          });
        }
        return envoyerJson(res, 200, { ok: true, ...(await cvCible.rendreApercu(url.searchParams.get('modele'))) });
      } catch (e) {
        return envoyerJson(res, 200, { ok: false, erreur: e.message });
      }
    }

    if (req.method === 'POST' && url.pathname === '/api/ouvrir-rapport') {
      const config = lireConfig();
      const rapport = config.fichiers.rapportHtml || 'output/rapport.html';
      if (!fs.existsSync(path.resolve(ROOT, rapport))) return envoyerJson(res, 404, { erreur: 'Pas encore de rapport : clique d’abord sur « Générer le rapport ».' });
      ouvrirFichier(rapport);
      return envoyerJson(res, 200, { ok: true });
    }

    if (req.method === 'POST' && url.pathname === '/api/ouvrir-csv') {
      const config = lireConfig();
      const nomFichier = config.fichiers.csv || 'output/Suivi.csv';
      const chemin = path.join(ROOT, nomFichier);
      if (!fs.existsSync(chemin)) return envoyerJson(res, 404, { erreur: 'Pas encore de suivi : il se crée au premier lancement d’un robot.' });
      ouvrirFichier(nomFichier);
      return envoyerJson(res, 200, { ok: true });
    }

    if (req.method === 'GET' && url.pathname === '/api/regles') {
      const chemin = path.join(ROOT, 'config', 'Regles.txt');
      const existe = fs.existsSync(chemin);
      const contenu = existe ? fs.readFileSync(chemin, 'utf-8') : '';
      // L'identite est extraite ici plutot que devinee par l'IA : le nom se
      // trouve souvent au-dela de la tranche de texte envoyee dans un prompt.
      return envoyerJson(res, 200, { existe, contenu, identite: noyau.identiteCandidat(contenu) });
    }

    if (req.method === 'POST' && url.pathname === '/api/regles') {
      const { contenu } = await lireCorpsJson(req);
      if (typeof contenu !== 'string') return envoyerJson(res, 400, { erreur: 'Règles manquantes.' });
      noyau.ecrireFichier(path.join(ROOT, 'config', 'Regles.txt'), contenu || '');
      return envoyerJson(res, 200, { ok: true });
    }

    if (req.method === 'GET' && url.pathname === '/api/csv-apercu') {
      const config = lireConfig();
      const chemin = path.join(ROOT, config.fichiers.csv || 'output/Suivi.csv');
      if (!fs.existsSync(chemin)) return envoyerJson(res, 200, { existe: false });
      try {
        const s = lireStatsCsv(chemin);
        return envoyerJson(res, 200, { existe: true, nbOffres: s.nbOffres, nbEnvoyees: s.nbEnvoyees, derniere: s.derniere });
      } catch (e) {
        // Un suivi occupe n'est pas un suivi vide : l'accueil annoncait « 0 candidatures ».
        return envoyerJson(res, 200, { existe: false, erreur: e.message });
      }
    }

    // Les deux piles de la page « Mes candidatures ».
    if (req.method === 'GET' && url.pathname === '/api/candidatures') {
      try {
        const limite = parseInt(url.searchParams.get('limite'), 10) || 60;
        return envoyerJson(res, 200, lireCandidatures(limite));
      } catch (e) {
        return envoyerJson(res, 200, { envoyees: [], aMain: [], stats: videsStats(), erreur: e.message });
      }
    }

    if (req.method === 'GET' && url.pathname === '/api/etats') {
      try { return envoyerJson(res, 200, { etats: lireEtats(), liens: lireLiensRefuses() }); }
      catch (e) { return envoyerJson(res, 200, { etats: {}, erreur: e.message }); }
    }

    // ── Relances : la liste, et ce que l'utilisateur en a fait ───────────────
    if (url.pathname === '/api/relances' && req.method === 'GET') {
      try {
        const r = lireRelances();
        const limite = Math.min(Math.max(parseInt(url.searchParams.get('limite'), 10) || 200, 1), 5000);
        return envoyerJson(res, 200, { offres: r.offres.slice(0, limite), total: r.offres.length, derniereAnalyse: r.derniereAnalyse });
      } catch (e) { return envoyerJson(res, 200, { offres: [], total: 0, erreur: e.message }); }
    }
    if (url.pathname === '/api/relances' && req.method === 'POST') {
      const { lien, action } = await lireCorpsJson(req);
      if (!lien || !['relancee', 'classee', 'annuler'].includes(action)) return envoyerJson(res, 400, { erreur: 'Demande incomplète.' });
      const traitees = lireRelancesTraitees().filter(function (t) { return t.lien !== lien; });
      if (action !== 'annuler') traitees.push({ lien: String(lien), action: action, date: new Date().toISOString() });
      try {
        fs.mkdirSync(path.dirname(RELANCES_PATH), { recursive: true });
        noyau.ecrireFichier(RELANCES_PATH, JSON.stringify({ traitees: traitees }, null, 2));
      } catch (e) { return envoyerJson(res, 500, { erreur: e.message }); }
      return envoyerJson(res, 200, { ok: true });
    }

    // Photo de profil : le premier fichier trouve dans assets/. Absente, le
    // panneau retombe sur les initiales, donc un 404 est un cas normal.
    if (req.method === 'GET' && url.pathname === '/api/profil/photo') {
      const trouve = cheminPhotoProfil();
      if (trouve) {
        res.writeHead(200, { 'Content-Type': trouve.type, 'Cache-Control': 'no-cache' });
        res.end(fs.readFileSync(trouve.chemin));
        return;
      }
      res.writeHead(404); res.end('pas de photo');
      return;
    }

    // Profil deduit : le cache evite un appel IA a chaque ouverture du
    // dashboard. ?refaire=1 force une nouvelle lecture du CV.
    if (req.method === 'GET' && url.pathname === '/api/profil') {
      const refaire = url.searchParams.get('refaire') === '1';
      if (!refaire) {
        try {
          const cache = JSON.parse(fs.readFileSync(PROFIL_PATH, 'utf-8'));
          return envoyerJson(res, 200, { ok: true, profil: cache, cache: true, photo: !!cheminPhotoProfil() });
        } catch (e) { /* pas encore genere : on enchaine sur la generation */ }
      }
      try {
        const p = await construireProfil();
        return envoyerJson(res, 200, { ok: true, profil: p, cache: false, photo: !!cheminPhotoProfil() });
      } catch (e) {
        return envoyerJson(res, 200, { ok: false, erreur: e.message });
      }
    }

    if (req.method === 'GET' && url.pathname === '/api/manuelles') {
      try {
        const limite = Math.min(Math.max(parseInt(url.searchParams.get('limite'), 10) || 12, 1), 50);
        return envoyerJson(res, 200, offresManuelles(limite));
      } catch (e) {
        // Le dashboard doit s'afficher meme si le suivi est illisible : on
        // renvoie une liste vide plutot qu'une erreur qui masquerait la page.
        return envoyerJson(res, 200, { offres: [], total: 0, erreur: e.message });
      }
    }

    // « J'ai postulé » ou la croix rouge : l'offre ne revient plus dans le
    // dashboard. Rien n'est retire de Suivi.csv, qui reste la memoire complete
    // de la recherche et alimente le rapport ; seule cette liste de rappel est
    // filtree.
    if (req.method === 'POST' && url.pathname === '/api/manuelles/fait') {
      const { lien, action } = await lireCorpsJson(req);
      if (!lien) return envoyerJson(res, 400, { erreur: 'Lien manquant.' });
      const faites = lireManuellesFaites().filter(function (f) { return f.lien !== lien; });
      // « annuler » : la coche est retiree depuis Mes candidatures, l'offre
      // redevient a faire (et revient sur le dashboard).
      if (action !== 'annuler') faites.push({
        lien: String(lien),
        action: action === 'ignoree' ? 'ignoree' : 'postulee',
        date: new Date().toISOString().slice(0, 16).replace('T', ' '),
      });
      try { ecrireManuellesFaites(faites); }
      catch (e) { return envoyerJson(res, 500, { erreur: e.message }); }
      return envoyerJson(res, 200, { ok: true });
    }

    // ── Assistant de generation de Regles.txt ────────────────────────────────
    // Le CV est lu et transmis a l'IA AVANT qu'elle ne pose la moindre
    // question : les questions portent alors sur ce qui manque reellement dans
    // le CV, au lieu de redemander ce qui y figure deja.
    function cheminCvConfigure() {
      const cfg = lireConfig();
      const rel = (cfg.fichiers && cfg.fichiers.cvPdf) || '';
      if (!rel) return null;
      return path.join(ROOT, rel.startsWith('assets') ? rel : path.join('assets', rel));
    }

    if (req.method === 'GET' && url.pathname === '/api/regles/cv') {
      try {
        const p = cheminCvConfigure();
        if (!p) return envoyerJson(res, 200, { ok: false, raison: "Aucun CV n'est encore deposé." });
        const texte = await noyau.lireTextePdf(p);
        return envoyerJson(res, 200, {
          ok: true,
          nomFichier: path.basename(p),
          caracteres: texte.length,
          apercu: texte.slice(0, 400),
        });
      } catch (e) {
        return envoyerJson(res, 200, { ok: false, raison: e.message });
      }
    }

    // Deux questions se ressemblent quand elles partagent l'essentiel de leurs
    // mots utiles. L'IA reformule volontiers une question du socle : la reposer
    // en double est ce qui donne à l'assistant son air de questionnaire bâclé.
    function motsUtiles(texte) {
      return String(texte || '').toLowerCase()
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .replace(/[^a-z0-9 ]/g, ' ')
        .split(/\s+/)
        .filter((m) => m.length > 3 && !['quel', 'quels', 'quelle', 'quelles', 'dans', 'pour', 'avec', 'sans', 'tout', 'tous', 'plus', 'moins', 'meme', 'faire', 'veux', 'peux', 'refuse', 'accepte'].includes(m));
    }

    function tropProche(question, dejaPosees) {
      const a = motsUtiles(question);
      if (a.length < 3) return true;
      return dejaPosees.some((autre) => {
        const b = motsUtiles(autre);
        if (!b.length) return false;
        const communs = a.filter((m) => b.includes(m)).length;
        return communs / Math.min(a.length, b.length) >= 0.5;
      });
    }

    if (req.method === 'POST' && url.pathname === '/api/regles/questions') {
      try {
        const p = cheminCvConfigure();
        if (!p) return envoyerJson(res, 400, { erreur: "Dépose d'abord ton CV en PDF, l'IA doit le lire avant de te questionner." });
        const cv = await noyau.lireTextePdf(p);
        const cfg = lireConfig();

        const dejaPosees = SOCLE_REGLES.map((q) => q.question);

        const prompt = `Tu aides un candidat a construire le bareme sur 100 points qui notera chaque offre d'emploi par rapport a son profil. Ton travail ici : trouver les questions que personne d'autre ne penserait a poser.

Voici son CV, lis-le entierement AVANT de formuler quoi que ce soit :
--- DEBUT DU CV ---
${cv}
--- FIN DU CV ---

Un questionnaire de base lui est deja pose, ne le refais pas. Il couvre exactement :
${dejaPosees.map((q, i) => (i + 1) + '. ' + q).join('\n')}

Formule entre 6 et 10 questions SUPPLEMENTAIRES, propres a CE parcours, qui changeront vraiment la note d'une offre. Cherche notamment :
- les ambiguites du CV : deux metiers qui s'y melangent, une reconversion en cours, un trou, un changement de secteur, un titre qui ne dit pas ce qu'il a vraiment fait ;
- les competences que le CV affiche mais qu'il ne veut peut-etre plus exercer, ou au contraire celles qu'il veut developper et qui n'y figurent pas encore ;
- le niveau de seniorite reellement vise par rapport a ce que le CV laisse croire ;
- les elements du CV qui pourraient etre lus a son desavantage par un recruteur, et comment il veut qu'on les pondere ;
- les outils, methodes ou environnements cites une seule fois, dont il faut savoir s'ils comptent comme une vraie competence ou comme une ligne de plus.

Regles imperatives :
- Ne redemande JAMAIS ce que le CV dit deja, ni ce que couvre le questionnaire de base ci-dessus, meme reformule.
- Chaque question cite un element PRECIS du CV : un employeur, une mission, une techno, une date. Une question qui pourrait etre posee a n'importe qui n'a rien a faire ici.
- Ecris en francais, en tutoyant, court et direct. Pas de question a tiroirs de six lignes.
- "section" doit valoir exactement l'une de ces valeurs : ${SOCLE_SECTIONS.map((s) => '"' + s + '"').join(', ')}, ou "Ton parcours" si aucune ne convient.

Reponds en JSON strict :
{"questions":[{"id":"identifiant_court","section":"Ton parcours","question":"la question","aide":"une phrase qui dit pourquoi ca change la note","exemple":"un exemple de reponse valable","format":"court"}]}
"format" vaut "court" pour une reponse d'une ligne, "long" pour un paragraphe.`;

        let ajoutees = [];
        let avertissement = '';
        try {
          const brut = await noyau.appelIA(prompt, { ia: cfg.ia || {}, maxTokens: 3500, log: cli.service('Règles') });
          const parsed = noyau.parseJsonIA(brut);
          const brutes = parsed && Array.isArray(parsed.questions) ? parsed.questions.filter((q) => q && q.question) : [];
          const vues = dejaPosees.slice();
          const sectionsConnues = SOCLE_SECTIONS.concat(['Ton parcours']);
          brutes.forEach((q, i) => {
            const texte = String(q.question).trim();
            if (tropProche(texte, vues)) return;
            vues.push(texte);
            ajoutees.push({
              id: 'ia_' + (q.id ? String(q.id).replace(/[^a-z0-9_]/gi, '') : i),
              section: sectionsConnues.includes(q.section) ? q.section : 'Ton parcours',
              question: texte,
              aide: String(q.aide || '').trim(),
              exemple: String(q.exemple || '').trim(),
              format: q.format === 'long' ? 'long' : 'court',
              source: 'ia',
            });
          });
          if (!ajoutees.length) avertissement = "L'IA n'a rien trouvé à ajouter au-delà du questionnaire de base.";
        } catch (e) {
          // Le socle vaut à lui seul un questionnaire complet : perdre la clé IA
          // ou son quota ne doit pas interdire d'écrire ses règles.
          avertissement = "L'IA n'a pas répondu (" + e.message + ') : seul le questionnaire de base est posé.';
        }

        const questions = SOCLE_REGLES.map((q) => Object.assign({ source: 'socle' }, q)).concat(ajoutees);
        // Les questions de l'IA rejoignent la section à laquelle elles se
        // rapportent, plutôt que de s'empiler toutes à la fin.
        const sections = SOCLE_SECTIONS.concat(['Ton parcours'])
          .map((nom) => ({ nom, questions: questions.filter((q) => q.section === nom) }))
          .filter((s) => s.questions.length);

        return envoyerJson(res, 200, {
          questions, sections, avertissement,
          cvCaracteres: cv.length,
          nbSocle: SOCLE_REGLES.length,
          nbIa: ajoutees.length,
        });
      } catch (e) {
        return envoyerJson(res, 502, { erreur: e.message });
      }
    }

    if (req.method === 'POST' && url.pathname === '/api/regles/generer') {
      try {
        const { reponses } = await lireCorpsJson(req);
        if (!Array.isArray(reponses) || reponses.length === 0) {
          return envoyerJson(res, 400, { erreur: 'Aucune réponse transmise.' });
        }
        const p = cheminCvConfigure();
        if (!p) return envoyerJson(res, 400, { erreur: 'CV introuvable.' });
        const cv = await noyau.lireTextePdf(p);
        const cfg = lireConfig();

        const echange = reponses
          .map((r) => 'Q : ' + String(r.question || '').trim() + '\nR : ' + String(r.reponse || '').trim())
          .join('\n\n');

        const prompt = `Tu rediges le fichier "Regles.txt" d'un candidat. Ce fichier est relu tel quel par un programme qui note chaque offre d'emploi de 0 a 100 : la structure et les intitules doivent etre respectes a la lettre, et chaque regle doit etre assez precise pour que deux lectures differentes de la meme offre donnent le meme score.

SON CV :
--- DEBUT DU CV ---
${cv}
--- FIN DU CV ---

SES REPONSES A TES QUESTIONS :
${echange}

Produis le fichier en respectant EXACTEMENT cette structure et ces intitules :

IDENTITE
Nom : <prenom et nom>
Telephone : <numero>
E-mail : <adresse>
Adresse : <ville ou region de depart>
Statut recherche : <CDI, freelance, portage... et ce qui est accepte a defaut>
Disponibilite : <date ou delai, preavis>

PROFIL DE REFERENCE
Metier vise : <l'intitule principal>
Intitules acceptes comme equivalents : <liste, separes par des virgules>
Intitules a refuser : <liste>
Annees d'experience : <nombre>
Competences coeur de metier : <celles sans lesquelles le poste n'a pas de sens pour lui>
Competences secondaires : <maitrisees, mais pas determinantes>
Competences a developper : <celles qu'il veut apprendre, qui valent un bonus>
Secteurs connus : <liste>
Langues : <niveau reel, ecrit et oral>

BAREME DE SCORING SUR 100 POINTS
Sept criteres, dont le dernier est une deduction. Repartis les points selon ce qu'il a dit peser le plus et le moins, en restant proche de cette base : experience 20, metier 20, competences techniques 25, missions deja realisees 15, secteur 5, savoir-etre 5, contraintes -10. Le total des six premiers fait 90 points, la deduction en retire jusqu'a 10.
Pour CHAQUE critere, ecris :
  - ce qu'il faut chercher dans le texte de l'offre, en nommant les mots et les formulations reellement employes par les annonces ;
  - un bareme chiffre en tranches, jamais une appreciation vague. Ecris "18-20 points si..., 12-17 si..., 5-11 si..., 0-4 si...", pas "attribuer les points selon la correspondance" ;
  - quoi faire quand l'offre ne dit rien sur ce critere.
Nomme les technologies, les intitules et les secteurs du candidat un par un dans les tranches : le programme ne connait rien d'autre que ce fichier.

SIGNAUX POSITIFS
Ce qui doit faire monter la note dans la fourchette haute : les elements qui reprennent exactement ses realisations marquantes, ce qu'il a decrit comme un coup de coeur, la remuneration au-dessus de sa cible, le rythme de teletravail ideal. Donne pour chacun le nombre de points en plus, sans jamais depasser 100 au total.

PENALITES
Ce qui retire des points sans pour autant ecarter l'offre : trajet au-dela de son maximum, technologies dont il ne veut plus, langue exigee au-dela de son niveau, certification demandee qu'il n'a pas, deplacements ou astreintes qu'il tolere mal. Chiffre chaque penalite.

EXCLUSIONS AUTOMATIQUES
Les cas ou l'offre est ecartee d'emblee, quel que soit le reste : remuneration sous son plancher, statut refuse, intitule refuse, zone geographique refusee, contrainte redhibitoire. Ecris pour chacun la formulation a reperer dans l'annonce. Precise que dans ce cas le score ne depasse pas 20 et que la justification doit nommer l'exclusion declenchee.

QUAND L'OFFRE NE DIT RIEN
Les annonces sont incompletes : salaire absent, teletravail non precise, lieu vague, duree inconnue. Dis pour chacun s'il faut rester neutre, penaliser legerement, ou estimer, en reprenant ce qu'il a repondu. Interdit d'inventer une information absente de l'annonce.

SEUILS DE DECISION
Ce que signifie concretement chaque tranche de score, en quatre ou cinq paliers, avec l'action correspondante.

CONSIGNES DE NOTATION
Cinq a huit regles courtes pour celui qui note : ne pas confondre la presence d'un mot-cle et une vraie competence, tenir compte du niveau de seniorite reel derriere l'intitule, se mefier des annonces d'ESN qui listent tout le catalogue, justifier chaque score par des elements cites de l'offre, ne jamais compenser une exclusion par un bon score ailleurs.

Consignes de redaction :
- Appuie chaque regle sur le CV et sur ses reponses. N'invente aucune competence, aucun employeur, aucun montant.
- Si une information manque, ecris "non renseigne" et dis comment noter en son absence, plutot que de supposer.
- Ecris en francais, en phrases courtes. Pas de tableau, pas de markdown, pas d'astérisques : du texte brut avec des tirets pour les listes.
- N'ecris PAS la section CV DE REFERENCE : elle sera ajoutee automatiquement, avec le texte exact du CV.
- Reponds avec le contenu du fichier UNIQUEMENT. Pas de JSON, pas de balises de code, aucune phrase d'introduction ni de conclusion.`;

        // Texte brut et non JSON : un fichier de plusieurs milliers de caracteres
        // avec des retours a la ligne se fait regulierement restructurer en objet
        // imbrique par les modeles gratuits, ce qui rendait la reponse inutilisable.
        // Le fichier attendu est nettement plus long qu'avant : neuf sections
        // chiffrees au lieu de quatre. A 4000 jetons il se faisait couper au
        // milieu des seuils, et la coupure ne se voyait qu'a la relecture.
        const brut = await noyau.appelIA(prompt, {
          ia: cfg.ia || {}, json: false, maxTokens: 8000, log: cli.service('Règles'),
        });

        let regles = String(brut || '').replace(/^\s*```[a-z]*\s*/i, '').replace(/```\s*$/i, '').trim();
        // Filet : si le modele a quand meme repondu en JSON, on recupere le champ.
        if (/^\s*\{/.test(regles)) {
          const p = noyau.parseJsonIA(regles);
          const v = p && (p.regles || p.contenu || p.fichier);
          if (typeof v === 'string' && v.length > 200) regles = v.trim();
        }
        const sectionsAttendues = ['IDENTITE', 'PROFIL', 'BAREME', 'SIGNAUX', 'PENALITES', 'EXCLUSIONS', 'SEUILS', 'CONSIGNES'];
        const manquantes = sectionsAttendues.filter((s) => !regles.toUpperCase().includes(s));
        // Deux sections absentes sur huit reste rattrapable a la relecture ;
        // au-dela, le modele a rendu un resume et non le fichier demande.
        if (regles.length < 1200 || manquantes.length > 2) {
          return envoyerJson(res, 502, {
            erreur: "L'IA n'a pas produit un fichier exploitable" + (manquantes.length ? ' (sections manquantes : ' + manquantes.join(', ') + ')' : '') + '. Réessaie.',
          });
        }

        // Le CV est recolle ici plutot que demande a l'IA : elle le tronquerait
        // ou le reformulerait, alors que le scoring a besoin du texte exact.
        regles = regles.replace(/\n*CV DE REFERENCE[\s\S]*$/i, '').trim();
        regles += '\n\nCV DE REFERENCE\n' + cv + '\n';

        return envoyerJson(res, 200, { regles });
      } catch (e) {
        return envoyerJson(res, 502, { erreur: e.message });
      }
    }

    if (req.method === 'POST' && url.pathname === '/api/upload-cv') {
      const { nomFichier: nomRecu, donneesBase64 } = await lireCorpsJson(req);
      // Le nom seul, jamais un chemin : « ../../x.pdf » ecrivait hors d'assets/.
      const nomFichier = path.basename(String(nomRecu || '').replace(/\\/g, '/')).replace(/[<>:"|?*\u0000-\u001f]/g, '_').trim();
      if (!nomFichier || !donneesBase64) return envoyerJson(res, 400, { erreur: 'Fichier manquant.' });
      if (!/\.pdf$/i.test(nomFichier)) return envoyerJson(res, 400, { erreur: 'Seuls les fichiers PDF sont acceptés pour le CV.' });

      const buffer = Buffer.from(donneesBase64, 'base64');
      // Un faux PDF remplacait le CV et partait avec chaque candidature.
      if (!buffer.subarray(0, 1024).includes('%PDF-')) return envoyerJson(res, 400, { erreur: "Ce fichier n'est pas un vrai PDF. Ton CV actuel est conservé." });
      if (buffer.length > 10 * 1024 * 1024) return envoyerJson(res, 400, { erreur: 'CV trop lourd (10 Mo maximum). Ton CV actuel est conservé.' });
      const cheminDestination = path.join(ROOT, 'assets', nomFichier);
      fs.writeFileSync(cheminDestination, buffer);

      // Met à jour config.json pour pointer vers ce nouveau CV.
      // Le chemin DOIT inclure assets/ : les robots resolvent le CV par
      // path.join(ROOT, cvPdf). En n'enregistrant que le nom du fichier, le
      // televersement rendait le CV introuvable pour tous les robots, qui
      // envoyaient alors leurs candidatures sans CV et sans rien signaler.
      modifierConfig((config) => { config.fichiers = Object.assign({}, config.fichiers, { cvPdf: 'assets/' + nomFichier }); });

      return envoyerJson(res, 200, { ok: true, nomFichier });
    }

    // ── Vérification d'une adresse e-mail (MX + sonde SMTP) ───────────────────
    // But : détecter les adresses inventées par l'IA (recrutement@xxx.fr qui
    // n'existe pas). On vérifie d'abord que le domaine a des serveurs de mail
    // (MX), puis on interroge le serveur SMTP sans envoyer de message.
    if (req.method === 'POST' && url.pathname === '/api/verifier-email') {
      const { email } = await lireCorpsJson(req);
      if (!email || !email.includes('@')) return envoyerJson(res, 400, { ok: false, verdict: 'invalide', raison: 'Adresse mal formée.' });

      const dns = require('dns').promises;
      const net = require('net');
      const domaine = email.split('@')[1].toLowerCase().trim();

      // 1) Le domaine a-t-il des serveurs de mail ?
      let mx;
      try {
        mx = await dns.resolveMx(domaine);
        if (!mx || mx.length === 0) throw new Error('no mx');
        mx.sort((a, b) => a.priority - b.priority);
      } catch (_) {
        return envoyerJson(res, 200, { ok: true, verdict: 'domaine_invalide', raison: `Le domaine ${domaine} ne reçoit pas d'e-mails (aucun MX).` });
      }

      // 2) Sonde SMTP : on demande au serveur s'il accepte cette boîte, sans
      //    envoyer de message (on s'arrête après RCPT TO). Beaucoup de serveurs
      //    répondent 550 pour une boîte inexistante.
      const sonder = (hote) => new Promise((resolve) => {
        let cfgVerif = {};
        try { cfgVerif = lireConfig(); } catch (_) {}
        const expediteur = (cfgVerif.gmail || {}).email || 'verify@example.com';
        const socket = net.createConnection(25, hote);
        let etape = 0;
        let resultat = { verdict: 'incertain', raison: 'Le serveur n\'a pas confirmé.' };
        let termine = false;
        const fin = (r) => { if (!termine) { termine = true; resultat = r || resultat; try { socket.write('QUIT\r\n'); socket.end(); } catch (_) {} resolve(resultat); } };

        socket.setTimeout(8000);
        socket.on('timeout', () => fin({ verdict: 'incertain', raison: 'Délai SMTP dépassé (le serveur filtre peut-être les sondes).' }));
        socket.on('error', () => fin({ verdict: 'incertain', raison: 'Connexion SMTP impossible (port 25 souvent bloqué par les FAI).' }));
        socket.on('data', (buf) => {
          const ligne = buf.toString();
          const code = parseInt(ligne.slice(0, 3), 10);
          if (etape === 0 && code === 220) { socket.write(`HELO ${domaine}\r\n`); etape = 1; }
          else if (etape === 1 && code === 250) { socket.write(`MAIL FROM:<${expediteur}>\r\n`); etape = 2; }
          else if (etape === 2 && code === 250) { socket.write(`RCPT TO:<${email}>\r\n`); etape = 3; }
          else if (etape === 3) {
            if (code === 250 || code === 251) fin({ verdict: 'valide', raison: 'Le serveur accepte cette adresse.' });
            else if (code === 550 || code === 551 || code === 553 || code === 5) fin({ verdict: 'boite_inexistante', raison: 'Le serveur rejette cette adresse (boîte inexistante).' });
            else fin({ verdict: 'incertain', raison: `Réponse SMTP ambiguë (${code}).` });
          } else if (code >= 500) {
            fin({ verdict: 'incertain', raison: `Le serveur a refusé la sonde (${code}).` });
          }
        });
      });

      let resultat = { verdict: 'incertain', raison: 'Non vérifiable.' };
      for (const serveur of mx.slice(0, 2)) {
        resultat = await sonder(serveur.exchange);
        if (resultat.verdict === 'valide' || resultat.verdict === 'boite_inexistante') break;
      }
      return envoyerJson(res, 200, { ok: true, domaine, mx: mx[0].exchange, ...resultat });
    }

    // ── Détection de bounce (NDR mailer-daemon) après envoi ───────────────────
    // Le contrôle SMTP direct échoue quand le FAI bloque le port 25. Ici on
    // procède autrement : après l'envoi, on lit la boîte Gmail pour voir si un
    // avis de non-remise (« Address rejected », 550...) est arrivé pour cette
    // adresse. Fiable quel que soit le réseau.
    if (req.method === 'POST' && url.pathname === '/api/detecter-bounce') {
      const { email, depuisMs } = await lireCorpsJson(req);
      if (!email) return envoyerJson(res, 400, { ok: false, erreur: 'email manquant' });

      let cfgB = {};
      try { cfgB = lireConfig(); } catch (_) {}
      const gmail = cfgB.gmail || {};
      if (!gmail.email || !gmail.appPassword) {
        return envoyerJson(res, 200, { ok: true, verdict: 'inconnu', raison: 'Gmail non configuré pour lire les bounces.' });
      }

      let ImapFlow;
      try { ImapFlow = require('imapflow').ImapFlow; }
      catch (_) { return envoyerJson(res, 200, { ok: true, verdict: 'inconnu', raison: 'imapflow non installé.' }); }

      const depuis = new Date(Date.now() - (depuisMs || 10 * 60 * 1000));
      const client = new ImapFlow({
        host: 'imap.gmail.com', port: 993, secure: true,
        auth: { user: gmail.email, pass: String(gmail.appPassword).replace(/\s/g, '') },
        logger: false,
      });

      try {
        await client.connect();
        const lock = await client.getMailboxLock('INBOX');
        let bounce = false, detail = '';
        try {
          const uids = await client.search({ since: depuis }, { uid: true });
          // Les en-tetes d'abord : telecharger chaque mail du jour en entier, pieces
          // jointes comprises, pour y chercher un avis de non-remise etait tres long.
          for (const entete of await noyau.lireEnTetes(client, uids)) {
            const from = (((entete.envelope.from || [])[0] || {}).address || '').toLowerCase();
            const sujet = (entete.envelope.subject || '').toLowerCase();
            const estBounce = /mailer-daemon|postmaster|mail delivery/.test(from) ||
                              /delivery status|non-remise|non remis|undeliverable|failure|échec|introuvable/.test(sujet);
            if (!estBounce) continue;
            const msg = await client.fetchOne(entete.uid, { source: true }, { uid: true });
            if (!msg || !msg.source) continue;
            const source = msg.source.toString().toLowerCase();
            if (source.includes(email.toLowerCase())) {
              bounce = true;
              const m = source.match(/(550[^\n]*|address rejected[^\n]*|user unknown[^\n]*|does not exist[^\n]*|introuvable[^\n]*)/i);
              detail = m ? m[1].slice(0, 120) : 'Avis de non-remise reçu.';
              break;
            }
          }
        } finally {
          lock.release();
        }
        await client.logout();

        if (bounce) return envoyerJson(res, 200, { ok: true, verdict: 'bounce', raison: 'Non-remise : ' + detail });
        return envoyerJson(res, 200, { ok: true, verdict: 'pas_de_bounce', raison: 'Aucun avis de non-remise (l\'e-mail semble accepté).' });
      } catch (e) {
        try { await client.logout(); } catch (_) {}
        return envoyerJson(res, 200, { ok: true, verdict: 'inconnu', raison: 'Lecture Gmail impossible : ' + e.message });
      }
    }


    if (req.method === 'POST' && url.pathname === '/api/envoyer-email') {
      const { destinataire, objet, corps, entreprise, sansPieceJointe, cvObligatoire } = await lireCorpsJson(req);
      if (!destinataire || !objet || !corps) return envoyerJson(res, 400, { erreur: 'Champs manquants (destinataire, objet, corps).' });

      const config = lireConfig();
      const gmailEmail = config.gmail && config.gmail.email;
      const gmailPass  = config.gmail && config.gmail.appPassword;
      if (!gmailEmail || !gmailPass) return envoyerJson(res, 400, { erreur: 'Gmail non configuré dans les Réglages (onglet Comptes).' });

      let nodemailer;
      try { nodemailer = require('nodemailer'); }
      catch (_) { return envoyerJson(res, 500, { erreur: 'nodemailer non installé. Lance : npm install nodemailer' }); }

      // Resolution commune : ailleurs dans ce fichier le prefixe assets/ etait
      // rattrape a la main, ici non — le CV n'etait donc pas joint aux mails
      // spontanes quand la config ne portait que le nom du fichier.
      const cvPdfPath = noyau.cheminCv(config, ROOT);
      // Une relance s'adresse a quelqu'un qui a deja recu le CV : le rejoindre
      // ferait doublon dans sa boite.
      const attachments = [];
      if (!sansPieceJointe && fs.existsSync(cvPdfPath)) {
        attachments.push({ filename: path.basename(cvPdfPath), path: cvPdfPath });
      }
      // Une candidature spontanee sans CV partait quand meme, et la page affichait
      // « Envoyé » en vert : on s'arrete avant, rien ne se rattrape apres.
      if (cvObligatoire && !attachments.length) {
        return envoyerJson(res, 400, { erreur: 'Rien n’est parti : ton CV est introuvable. Dépose-le dans les Réglages (« Ton CV »), puis renvoie.' });
      }

      try {
        const transporter = nodemailer.createTransport({
          service: 'gmail',
          auth: { user: gmailEmail, pass: gmailPass.replace(/\s/g, '') },
        });
        // Identité tirée du CV : signature propre et nom d'expéditeur lisible
        const reglesPath = path.join(ROOT, (config.fichiers && config.fichiers.regles) || 'config/Regles.txt');
        const reglesTxt = fs.existsSync(reglesPath) ? fs.readFileSync(reglesPath, 'utf-8') : '';
        const identite = extraireIdentite(reglesTxt, gmailEmail);
        const nomPj = attachments.length ? attachments[0].filename : '';

        await transporter.sendMail({
          // "Prénom Nom <adresse>" plutôt que l'adresse brute dans la boîte du recruteur
          from: identite.nom ? '"' + identite.nom.replace(/"/g, '') + '" <' + gmailEmail + '>' : gmailEmail,
          to: destinataire,
          subject: objet,
          text: construireEmailTexte(corps, identite),
          html: construireEmailHtml(corps, identite, nomPj),
          attachments,
        });

        // Enregistrer dans le CSV
        const csvPath = path.join(ROOT, (config.fichiers && config.fichiers.csv) || 'output/Suivi.csv');
        const csvHeaders = 'Source;ID_offre;Lien offre;date_scrap;TJM;lieu;duree;nom;Employeur;score;justification;lettre_motivation;etat_traitement;candidature';
        // Le mail est deja parti : un suivi verrouille ne doit pas s'afficher
        // « Échec d'envoi », ce qui poussait a l'envoyer une seconde fois.
        try {
          noyau.ecrireLigneCsv(csvPath, csvHeaders.split(';'), {
            Source: 'Spontanée', ID_offre: 'SPONT_' + Date.now(), 'Lien offre': 'mailto:' + destinataire,
            date_scrap: new Date().toISOString().split('T')[0], nom: objet, Employeur: entreprise || '',
            lettre_motivation: String(corps || '').slice(0, 500), etat_traitement: 'Envoyée',
            candidature: 'E-mail envoyé à ' + destinataire,
          }, console.log);
        } catch (e) { console.error('  Mail envoye, mais pas note au suivi : ' + e.message); }

        // On dit si le CV est parti : sans cela, un CV introuvable donnait un
        // envoi « reussi » sans piece jointe, sans que personne le sache.
        return envoyerJson(res, 200, {
          ok: true,
          pieceJointe: attachments.length ? attachments[0].filename : null,
        });
      } catch (err) {
        return envoyerJson(res, 500, { erreur: `Échec d'envoi : ${err.message}` });
      }
    }

    if (req.method === 'GET' && url.pathname === '/api/verification') {
      // Vérifie la présence des fichiers/dossiers attendus, pour le panneau prérequis
      const navigateurInstalle = (cheminsWindows, cheminsUnix) => {
        if (process.platform === 'win32') {
          const bases = [process.env['PROGRAMFILES'], process.env['PROGRAMFILES(X86)'], process.env['LOCALAPPDATA']].filter(Boolean);
          return cheminsWindows.some((suffixe) => bases.some((b) => fs.existsSync(path.join(b, suffixe))));
        }
        return cheminsUnix.some((c) => fs.existsSync(c));
      };
      const verifs = {
        navigateur_chrome: navigateurInstalle(
          [path.join('Google', 'Chrome', 'Application', 'chrome.exe')],
          ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/Applications/Google Chrome.app']
        ),
        navigateur_edge: navigateurInstalle(
          [path.join('Microsoft', 'Edge', 'Application', 'msedge.exe')],
          ['/usr/bin/microsoft-edge', '/usr/bin/microsoft-edge-stable', '/Applications/Microsoft Edge.app']
        ),
        node_modules_playwright: fs.existsSync(path.join(ROOT, 'node_modules', 'playwright')),
        node_modules_pdfkit: fs.existsSync(path.join(ROOT, 'node_modules', 'pdfkit')),
        config_json: fs.existsSync(CONFIG_PATH),
        regles_txt: fs.existsSync(path.join(ROOT, 'config', 'Regles.txt')),
        cv_pdf: (() => {
          try {
            const c = lireConfig();
            return fs.existsSync(noyau.cheminCv(c, ROOT));
          } catch { return false; }
        })(),
        suivi_csv: fs.existsSync(path.join(ROOT, 'output', 'Suivi.csv')),
      };
      return envoyerJson(res, 200, verifs);
    }

    // ── Guide de demarrage : ou en est reellement l'installation ─────────────
    // La liste des prerequis dit ce qui est present sur le disque ; elle ne dit
    // pas par quoi commencer. Quelqu'un qui ouvre le launcher pour la premiere
    // fois n'a aucun moyen de deviner que rien ne tournera tant qu'une cle IA
    // n'est pas collee. Cet appel repond a « qu'est-ce que je fais maintenant ».
    if (req.method === 'GET' && url.pathname === '/api/demarrage') {
      let cfg = {};
      // Reglages abimes : le guide ferait tout ressaisir en annoncant « aucune cle ».
      try { cfg = lireConfig(); } catch (e) { return envoyerJson(res, 200, { erreur: e.message }); }
      const valeur = (chemin) => {
        const parts = String(chemin).split('.');
        let v = cfg;
        for (const k of parts) { v = v && v[k]; }
        return String(v == null ? '' : v).trim();
      };

      const cles = ['ia.mistralApiKey', 'ia.groqApiKey', 'ia.geminiApiKey', 'ia.openrouterApiKey', 'ia.zaiApiKey', 'ia.siliconflowApiKey'].filter((c) => valeur(c));

      let cvNom = '';
      try {
        const rel = (cfg.fichiers && cfg.fichiers.cvPdf) || '';
        const abs = rel ? path.join(ROOT, rel.startsWith('assets') ? rel : path.join('assets', rel)) : '';
        if (abs && fs.existsSync(abs)) cvNom = path.basename(abs);
      } catch (e) { /* CV absent : l'etape reste a faire */ }

      // Un Regles.txt reduit a l'exemple livre avec le projet n'est pas un
      // fichier de regles : il ne parle de personne.
      let reglesCar = 0;
      let reglesExemple = false;
      try {
        const rp = path.join(ROOT, (cfg.fichiers && cfg.fichiers.regles) || 'config/Regles.txt');
        if (fs.existsSync(rp)) {
          const txt = fs.readFileSync(rp, 'utf-8');
          reglesCar = txt.trim().length;
          const ex = path.join(ROOT, 'config', 'Regles.example.txt');
          if (fs.existsSync(ex)) reglesExemple = fs.readFileSync(ex, 'utf-8').trim() === txt.trim();
        }
      } catch (e) { /* illisible : traite comme absent */ }

      const comptes = [
        { cle: 'linkedin', nom: 'LinkedIn', champs: ['linkedin.email', 'linkedin.password'] },
        { cle: 'freework', nom: 'FreeWork', champs: ['freework.email', 'freework.password'] },
        { cle: 'freelancecom', nom: 'Freelance.com', champs: ['freelancecom.email', 'freelancecom.password'] },
        { cle: 'francetravail', nom: 'France Travail', champs: ['francetravail.identifiant', 'francetravail.password'] },
        { cle: 'apec', nom: 'Apec', champs: ['apec.identifiant', 'apec.password'] },
        { cle: 'gmail', nom: 'Gmail', champs: ['gmail.email', 'gmail.appPassword'] },
      ].map((c) => ({ nom: c.nom, rempli: c.champs.every((ch) => valeur(ch)) }));
      const comptesRemplis = comptes.filter((c) => c.rempli);

      // Plusieurs plateformes arrivent avec une adresse de recherche generique
      // dans config.example.json. Elle fonctionne, mais ce n'est pas la
      // recherche de l'utilisateur : la compter comme reglee afficherait une
      // etape verte que personne n'a faite.
      let exemple = {};
      try { exemple = JSON.parse(fs.readFileSync(EXAMPLE_PATH, 'utf-8')); } catch (e) { exemple = {}; }
      const parDefaut = (cle, champ) => {
        const s = exemple[cle];
        return s && s[champ] ? String(s[champ]).trim() : '';
      };
      const urlChoisie = (cle) => ['jobsUrl', 'jobsUrl2', 'jobsUrl3'].some((champ) => {
        const v = valeur(cle + '.' + champ);
        return v && v !== parDefaut(cle, champ);
      });

      // « Prete » veut dire : le robot peut partir tout de suite, adresse par
      // defaut comprise. Une recherche sans le compte qui va avec ne mene nulle
      // part, et l'inverse non plus. « Choisie » est plus exigeant : l'etape ne
      // se coche que sur une recherche que l'utilisateur a reellement collee.
      const plateformes = Object.keys(BESOINS_PLATEFORMES).map((cle) => {
        const b = BESOINS_PLATEFORMES[cle];
        // Meme verification que le robot : une URL d'un autre site ou une page
        // generale sans filtre ne compte pas comme une recherche.
        const url = b.recherche ? !!valeur(b.recherche) : !b.url || noyau.analyserUrlsPlateforme(cfg, cle).urls.length > 0;
        const compte = !b.compte.length || b.compte.every((ch) => valeur(ch));
        const manque = [];
        if (!url) manque.push('la recherche');
        if (!compte) manque.push('le compte');
        return { cle, nom: b.nom, prete: url && compte, choisie: (b.recherche ? url : !b.url || urlChoisie(cle)) && compte, manque };
      });
      const pretes = plateformes.filter((p) => p.prete);
      const choisies = plateformes.filter((p) => p.choisie);

      let offresAnalysees = 0, suiviOccupe = '';
      try {
        const csv = path.join(ROOT, (cfg.fichiers && cfg.fichiers.csv) || 'output/Suivi.csv');
        if (fs.existsSync(csv)) {
          // Par ligne de suivi et non par ligne de texte : chaque lettre en compte vingt.
          offresAnalysees = lireStatsCsv(csv).nbOffres;
        }
      } catch (e) { suiviOccupe = e.message; }

      const etapes = [
        {
          cle: 'ia', titre: 'Colle une clé IA',
          fait: cles.length > 0,
          detail: cles.length
            ? cles.length + (cles.length > 1 ? ' clés enregistrées.' : ' clé enregistrée.')
            : "Aucune clé pour l'instant. C'est l'IA qui lit les offres et leur donne une note.",
        },
        {
          cle: 'cv', titre: 'Dépose ton CV en PDF',
          fait: !!cvNom,
          detail: cvNom ? cvNom : "Aucun CV déposé. C'est le fichier joint à chaque candidature, et le texte que l'IA compare aux offres.",
        },
        {
          cle: 'regles', titre: 'Écris tes règles de notation',
          fait: reglesCar > 400 && !reglesExemple,
          detail: reglesExemple ? "Le fichier livré en exemple est encore en place : il ne parle pas de toi."
            : reglesCar > 400 ? 'Enregistrées.'
            : reglesCar ? 'Le fichier existe mais reste très court.'
            : "Aucune règle. L'assistant les écrit à partir de ton CV et d'un questionnaire.",
        },
        {
          cle: 'comptes', titre: 'Renseigne au moins un compte',
          fait: comptesRemplis.length > 0,
          detail: comptesRemplis.length
            ? comptesRemplis.map((c) => c.nom).join(', ')
            : 'Aucun compte. Le robot se connecte en ton nom : sans identifiants, il ne peut pas postuler.',
        },
        {
          cle: 'plateformes', titre: 'Prépare une plateforme',
          fait: choisies.length > 0,
          detail: choisies.length
            ? pretes.length + (pretes.length > 1 ? ' plateformes prêtes : ' : ' plateforme prête : ') + pretes.map((p) => p.nom).join(', ')
            : pretes.length
              ? pretes.map((p) => p.nom).join(', ') + (pretes.length > 1 ? ' peuvent tourner' : ' peut tourner') + " avec l'adresse de recherche livrée par défaut. Colle la tienne : c'est elle qui décide des offres que le robot va lire."
              : "Aucune plateforme prête. Il faut l'adresse de ta page de résultats filtrée et le compte du site.",
        },
        {
          cle: 'lancement', titre: 'Lance ton premier robot',
          fait: offresAnalysees > 0 || !!suiviOccupe,
          detail: suiviOccupe ? suiviOccupe : offresAnalysees
            ? offresAnalysees + (offresAnalysees > 1 ? ' offres déjà analysées.' : ' offre déjà analysée.')
            : "Rien n'a encore tourné. Clique sur la tuile d'une plateforme prête : une fenêtre s'ouvre et tu suis tout en direct.",
        },
      ];

      const faites = etapes.filter((e) => e.fait).length;
      const prochaine = etapes.find((e) => !e.fait);
      return envoyerJson(res, 200, {
        etapes, faites, total: etapes.length,
        termine: faites === etapes.length,
        prochaine: prochaine ? prochaine.cle : null,
        plateformes,
      });
    }

    if (req.method === 'GET' && url.pathname === '/utils') {
      const p = path.join(__dirname, 'utils.html');
      if (!fs.existsSync(p)) { res.writeHead(404); res.end('utils.html introuvable dans launcher/'); return; }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(fs.readFileSync(p, 'utf-8'));
      return;
    }
    // ── Reponses mail : lecture, confirmation, rejet ────────────────────────
    if (url.pathname === '/api/reponses') {
      const P = path.join(ROOT, 'output', 'reponses.json');
      if (req.method === 'GET') {
        try {
          const d = fs.existsSync(P) ? JSON.parse(fs.readFileSync(P, 'utf-8')) : {};
          return envoyerJson(res, 200, {
            reponses: d.reponses || [], aConfirmer: d.aConfirmer || [],
            derniereAnalyse: d.derniereAnalyse || null,
          });
        } catch (e) { return envoyerJson(res, 500, { erreur: 'reponses.json est illisible (' + e.message + ')' }); }
      }
      if (req.method === 'POST') {
        // { id, action: 'confirmer' | 'rejeter', type? }
        const { id, action, type } = await lireCorpsJson(req);
        try {
          const d = fs.existsSync(P) ? JSON.parse(fs.readFileSync(P, 'utf-8')) : { reponses: [], aConfirmer: [], traites: [] };
          d.reponses = d.reponses || []; d.aConfirmer = d.aConfirmer || [];
          const i = d.aConfirmer.findIndex(x => x.id === id);
          if (i < 0) return envoyerJson(res, 404, { erreur: 'Réponse introuvable.' });
          const entree = d.aConfirmer.splice(i, 1)[0];
          if (action === 'confirmer') {
            if (type) entree.type = type;
            entree.confirmeManuellement = true;
            d.reponses.push(entree);
          }
          noyau.ecrireFichier(P, JSON.stringify(d, null, 2));
          return envoyerJson(res, 200, { ok: true });
        } catch (e) { return envoyerJson(res, 500, { erreur: e.message }); }
      }
    }

    // ── Historique des executions (resume apres chaque lancement) ────────────
    if (req.method === 'GET' && url.pathname === '/api/executions') {
      const P = path.join(ROOT, 'output', 'executions.json');
      try {
        const d = fs.existsSync(P) ? JSON.parse(fs.readFileSync(P, 'utf-8')) : [];
        return envoyerJson(res, 200, { executions: d.slice(-40).reverse() });
      } catch (e) { return envoyerJson(res, 200, { executions: [] }); }
    }

    // ── Planification Windows ───────────────────────────────────────────────
    if (url.pathname === '/api/planification') {
      if (req.method === 'GET') {
        const config = lireConfig();
        return envoyerJson(res, 200, {
          planifications: config.planifications || {},
          prevenir: { bulle: !(config.prevenir && config.prevenir.bulle === false), mail: !!(config.prevenir && config.prevenir.mail) },
          gmail: !!(config.gmail && config.gmail.email && config.gmail.appPassword),
        });
      }
      if (req.method === 'POST') {
        // { script, heure: 'HH:MM', jours: 'TOUS'|'SEMAINE', actif: bool }
        const { script, heure, jours, actif, prevenir } = await lireCorpsJson(req);
        if (!Object.hasOwn(SCRIPTS, script)) return envoyerJson(res, 400, { erreur: 'Script inconnu.' });

        const nomTache = 'APOST_' + script;
        const wrapper = path.join(__dirname, 'run-planifie.bat');

        try {
          if (!actif) {
            const lancer = (cmd) => new Promise((ok) => exec(cmd, (err) => ok(!err)));
            // Tache absente : rien a retirer. Encore la apres un refus : le robot
            // partirait tout seul alors que l'ecran le dit arrete.
            if (!await lancer('schtasks /Delete /TN "' + nomTache + '" /F') && await lancer('schtasks /Query /TN "' + nomTache + '"')) {
              return envoyerJson(res, 500, { erreur: 'Windows a refusé de retirer la tâche « ' + nomTache + ' ». Retire-la dans le Planificateur de tâches.' });
            }
            modifierConfig((config) => { if (config.planifications) delete config.planifications[script]; });
            return envoyerJson(res, 200, { ok: true, supprimee: true });
          }

          if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(heure || '')) return envoyerJson(res, 400, { erreur: 'Heure attendue au format HH:MM.' });
          if (process.platform !== 'win32') {
            return envoyerJson(res, 400, { erreur: 'La planification automatique ne fonctionne que sous Windows.' });
          }

          const listeJours = Array.isArray(jours) && jours.length ? jours : ['LUN','MAR','MER','JEU','VEN','SAM','DIM'];
          const ORDRE = ['LUN','MAR','MER','JEU','VEN','SAM','DIM'];
          const jrs = ORDRE.filter(j => listeJours.indexOf(j) >= 0);
          if (!jrs.length) return envoyerJson(res, 400, { erreur: 'Choisis au moins un jour.' });

          // schtasks attend les abréviations dans la langue de Windows.
          // On tente le français, puis l'anglais si la commande est refusée.
          const EN = { LUN:'MON', MAR:'TUE', MER:'WED', JEU:'THU', VEN:'FRI', SAM:'SAT', DIM:'SUN' };
          const cible = '"\'' + wrapper + '\' ' + script + '"';
          const tentatives = jrs.length === 7
            ? ['/SC DAILY']
            : ['/SC WEEKLY /D ' + jrs.join(','), '/SC WEEKLY /D ' + jrs.map(j => EN[j]).join(',')];

          let derniereErreur = '';
          let cree = false;
          for (const freq of tentatives) {
            const cmd = 'schtasks /Create /F /TN "' + nomTache + '" ' + freq + ' /ST ' + heure + ' /TR ' + cible;
            const r = await new Promise(ok => exec(cmd, (err, so, se) => ok({ err, so, se })));
            if (!r.err) { cree = true; break; }
            derniereErreur = (r.se || r.err.message || '').trim();
          }
          // Par defaut, Windows ne lance rien sur batterie, sans le dire.
          if (cree) await new Promise((ok) => require('child_process').execFile('powershell', ['-NoProfile', '-NonInteractive', '-Command',
            "$t = Get-ScheduledTask -TaskName '" + path.win32.basename(nomTache).replace(/'/g, "''") + "'; $t.Settings.DisallowStartIfOnBatteries = $false; $t.Settings.StopIfGoingOnBatteries = $false; Set-ScheduledTask -InputObject $t"],
            { timeout: 20000, windowsHide: true }, () => ok()));
          if (!cree) return envoyerJson(res, 500, { erreur: derniereErreur.slice(0, 300) || 'Windows a refusé la création de la tâche.' });

          modifierConfig((config) => {
            config.planifications = Object.assign({}, config.planifications, { [script]: { heure, jours: jrs } });
            if (prevenir) config.prevenir = { bulle: prevenir.bulle !== false, mail: prevenir.mail === true };
          });
          return envoyerJson(res, 200, { ok: true });
        } catch (e) { return envoyerJson(res, 500, { erreur: e.message }); }
      }
    }

    if (req.method === 'GET' && url.pathname === '/candidatures') {
      const p = path.join(__dirname, 'candidatures.html');
      if (!fs.existsSync(p)) { res.writeHead(404); res.end('candidatures.html introuvable dans launcher/'); return; }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(fs.readFileSync(p));
      return;
    }

    if (req.method === 'GET' && url.pathname === '/entretiens') {
      const p = path.join(__dirname, 'entretiens.html');
      if (!fs.existsSync(p)) { res.writeHead(404); res.end('entretiens.html introuvable dans launcher/'); return; }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(fs.readFileSync(p, 'utf-8'));
      return;
    }
    // Persistance des entretiens dans output/entretiens.json
    if (url.pathname === '/api/entretiens') {
      const ENTRETIENS_PATH = path.join(ROOT, 'output', 'entretiens.json');
      if (req.method === 'GET') {
        if (!fs.existsSync(ENTRETIENS_PATH)) return envoyerJson(res, 200, { entretiens: [] });
        try {
          return envoyerJson(res, 200, { entretiens: JSON.parse(fs.readFileSync(ENTRETIENS_PATH, 'utf-8')) });
        } catch (e) {
          // Un fichier illisible renvoye comme liste vide, c'est la porte
          // ouverte a l'ecraser par [] a la premiere sauvegarde. On refuse.
          return envoyerJson(res, 500, { erreur: 'entretiens.json est illisible (' + e.message + ')' });
        }
      }
      if (req.method === 'POST') {
        const body = await lireCorpsJson(req);
        if (!Array.isArray(body.entretiens)) {
          return envoyerJson(res, 400, { erreur: 'entretiens manquant ou invalide' });
        }
        try {
          fs.mkdirSync(path.dirname(ENTRETIENS_PATH), { recursive: true });
          // Ecriture atomique : une coupure en plein write laisserait sinon un
          // fichier tronque, donc tous les entretiens perdus.
          noyau.ecrireFichier(ENTRETIENS_PATH, JSON.stringify(body.entretiens, null, 2));
          return envoyerJson(res, 200, { ok: true });
        } catch (e) { return envoyerJson(res, 500, { erreur: e.message }); }
      }
    }
    // ── Joker : navigateur miniature qui aide à remplir une candidature ───────
    if (await gererJoker(req, res, url, { ROOT, noyau, lireConfig, lireCorpsJson, envoyerJson })) return;
    // ── Révision : un dossier par annonce (cours, BD, quiz, entretien) ───────
    if (req.method === 'GET' && url.pathname === '/revision') {
      const p = path.join(__dirname, 'revision.html');
      if (!fs.existsSync(p)) { res.writeHead(404); res.end('revision.html introuvable dans launcher/'); return; }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(fs.readFileSync(p, 'utf-8'));
      return;
    }
    // Le texte du CV déposé : c'est lui, et non Regles.txt (surtout un barème),
    // qui dit à l'IA qui est le candidat.
    if (req.method === 'GET' && url.pathname === '/api/revision/cv') {
      try {
        const p = cheminCvConfigure();
        if (!p) return envoyerJson(res, 200, { texte: '' });
        return envoyerJson(res, 200, { texte: await noyau.lireTextePdf(p) });
      } catch (e) {
        return envoyerJson(res, 200, { texte: '', erreur: e.message });
      }
    }
    if (url.pathname === '/api/revision') {
      const REVISION_PATH = path.join(ROOT, 'output', 'revision.json');
      if (req.method === 'GET') {
        if (!fs.existsSync(REVISION_PATH)) return envoyerJson(res, 200, { dossiers: [] });
        try {
          return envoyerJson(res, 200, { dossiers: JSON.parse(fs.readFileSync(REVISION_PATH, 'utf-8')) });
        } catch (e) {
          // Meme prudence que pour les entretiens : un fichier illisible ne
          // doit pas etre ecrase par une liste vide a la sauvegarde suivante.
          return envoyerJson(res, 500, { erreur: 'revision.json est illisible (' + e.message + ')' });
        }
      }
      if (req.method === 'POST') {
        const body = await lireCorpsJson(req);
        if (!Array.isArray(body.dossiers)) return envoyerJson(res, 400, { erreur: 'dossiers manquant ou invalide' });
        try {
          fs.mkdirSync(path.dirname(REVISION_PATH), { recursive: true });
          noyau.ecrireFichier(REVISION_PATH, JSON.stringify(body.dossiers, null, 2));
          return envoyerJson(res, 200, { ok: true });
        } catch (e) { return envoyerJson(res, 500, { erreur: e.message }); }
      }
    }
    if (req.method === 'GET' && url.pathname === '/api/outils/config') {
      const cfg = lireConfig();
      const reglesPath = path.join(ROOT, 'config', 'Regles.txt');
      const regles = fs.existsSync(reglesPath) ? fs.readFileSync(reglesPath, 'utf-8') : '';
      return envoyerJson(res, 200, { ia: cfg.ia || {}, regles });
    }
    // Les outils IA tournent dans le navigateur et ne peuvent pas charger le
    // noyau. On leur ouvre donc un passage cote serveur : ils profitent ainsi
    // de la meme chaine que les robots (Mistral puis Groq puis Gemini, relance
    // sur quota, delai de garde, erreurs traduites). Si ce point d'entree est
    // indisponible, la page retombe sur son appel direct aux API.
    if (req.method === 'POST' && url.pathname === '/api/outils/ia') {
      try {
        const { prompt, systeme, json, maxTokens, temperature } = await lireCorpsJson(req);
        if (!prompt || !String(prompt).trim()) return envoyerJson(res, 400, { erreur: 'Prompt vide.' });
        const cfg = lireConfig();
        const texte = await noyau.appelIA(String(prompt), {
          ia: cfg.ia || {},
          systeme: systeme || '',
          json: json === true,
          maxTokens: maxTokens || 4096,
          temperature: temperature == null ? 0.4 : temperature,
          log: cli.service('Outils IA'),
        });
        return envoyerJson(res, 200, { texte });
      } catch (e) {
        return envoyerJson(res, 502, { erreur: e.message });
      }
    }
    if (req.method === 'GET' && url.pathname === '/api/outils/offres') {
      try {
        const cfg = lireConfig();
        const csvPath = path.join(ROOT, cfg.fichiers.csv || 'output/Suivi.csv');
        if (!fs.existsSync(csvPath)) return envoyerJson(res, 200, { offres: [] });
        const lignes = lireSuivi(csvPath);
        if (lignes.length < 2) return envoyerJson(res, 200, { offres: [] });
        const headers = lignes[0].map(function(h){ return h.trim(); });
        const offres = lignes.slice(1).map(function(cols){
          const o = {};
          headers.forEach(function(h,i){ o[h]=(cols[i]||'').trim(); });
          return o;
        }).filter(function(o){ return o.nom||o.Employeur; });
        return envoyerJson(res, 200, { offres: offres });
      } catch(e){ return envoyerJson(res, 500, { erreur: e.message }); }
    }

    // Génère la lettre de motivation en PDF, mise en page comme une vraie
    // lettre : expéditeur, date, destinataire, objet, corps justifié, signature.
    if (req.method === 'POST' && url.pathname === '/api/outils/pdf-lettre') {
      const donnees = await lireCorpsJson(req);
      const corps = (donnees.corps || donnees.texte || '').trim();
      if (!corps) return envoyerJson(res, 400, { erreur: 'Corps de lettre vide.' });
      let PDFDocument;
      try { PDFDocument = require('pdfkit'); }
      catch { return envoyerJson(res, 500, { erreur: 'pdfkit introuvable : lance : npm install pdfkit' }); }

      const { nom, tel, mail, adresse } = infosCandidat();
      const destinataire = (donnees.destinataire || 'À l\'attention du service Recrutement').trim();
      const objet = (donnees.objet || 'Candidature').trim();
      const lieu = (donnees.lieu || adresse.split(',')[0].replace(/\s*\(.*\)|^\d{5}\s+/g, '')).trim();

      const doc = new PDFDocument({ size: 'A4', margins: { top: 60, bottom: 60, left: 64, right: 64 } });
      res.writeHead(200, {
        'Content-Type': 'application/pdf',
        'Content-Disposition': 'attachment; filename="Lettre_motivation.pdf"',
      });
      doc.pipe(res);
      const largeur = doc.page.width - doc.page.margins.left - doc.page.margins.right;

      // Expéditeur (haut gauche)
      doc.font('Helvetica-Bold').fontSize(12).fillColor('#111111').text(nom);
      doc.font('Helvetica').fontSize(10).fillColor('#444444');
      doc.text(adresse);
      doc.text(tel);
      doc.text(mail);

      // Destinataire (aligné à droite)
      doc.moveDown(1.4);
      doc.font('Helvetica').fontSize(10.5).fillColor('#111111')
         .text(destinataire, doc.page.margins.left + largeur / 2, doc.y, { width: largeur / 2, align: 'right' });

      // Lieu + date (droite)
      doc.moveDown(1.2);
      doc.font('Helvetica').fontSize(10.5).fillColor('#111111')
         .text(`${lieu ? lieu + ', le' : 'Le'} ${dateFr()}`, doc.page.margins.left, doc.y, { width: largeur, align: 'right' });

      // Objet
      doc.moveDown(1.4);
      doc.font('Helvetica-Bold').fontSize(11).fillColor('#111111')
         .text('Objet : ', { continued: true })
         .font('Helvetica').text(objet);

      // Corps
      doc.moveDown(1.2);
      doc.font('Helvetica').fontSize(11).fillColor('#1a1a1a');
      doc.text('Madame, Monsieur,', { align: 'left' });
      doc.moveDown(0.8);
      const paras = corps.split(/\n\s*\n/).map(p => p.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean);
      paras.forEach(p => { doc.text(p, { align: 'justify', lineGap: 3 }); doc.moveDown(0.7); });

      // Formule de politesse + signature
      doc.moveDown(0.3);
      doc.text('Je vous prie d\'agréer, Madame, Monsieur, l\'expression de mes salutations distinguées.', { align: 'justify' });
      doc.moveDown(1.6);
      doc.font('Helvetica-Bold').fontSize(11).fillColor('#111111')
         .text(nom, doc.page.margins.left, doc.y, { width: largeur, align: 'right' });
      doc.end();
      return;
    }

    // Génère un PDF "document" propre à partir d'un titre + texte markdown léger.
    // Utilisé par la veille, la préparation d'entretien, l'adaptation de CV…
    if (req.method === 'POST' && url.pathname === '/api/outils/pdf-doc') {
      const { titre, texte, sousTitre } = await lireCorpsJson(req);
      if (!texte || !texte.trim()) return envoyerJson(res, 400, { erreur: 'Texte vide.' });
      let PDFDocument;
      try { PDFDocument = require('pdfkit'); }
      catch { return envoyerJson(res, 500, { erreur: 'pdfkit introuvable : lance : npm install pdfkit' }); }

      const nomFichier = (titre || 'document').replace(/[^\w\-À-ÿ ]+/g, '').replace(/\s+/g, '_').slice(0, 60) || 'document';
      const doc = new PDFDocument({ size: 'A4', margins: { top: 58, bottom: 58, left: 60, right: 60 } });
      res.writeHead(200, {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${nomFichier}.pdf"`,
      });
      doc.pipe(res);
      if (titre) {
        doc.font('Helvetica-Bold').fontSize(19).fillColor('#111111').text(titre.replace(/\*\*/g, ''));
      }
      if (sousTitre) {
        doc.moveDown(0.2);
        doc.font('Helvetica').fontSize(11).fillColor('#666666').text(sousTitre);
      }
      doc.moveDown(0.5);
      const y = doc.y;
      doc.strokeColor('#dddddd').lineWidth(0.6).moveTo(doc.page.margins.left, y)
         .lineTo(doc.page.width - doc.page.margins.right, y).stroke();
      doc.moveDown(0.8);
      ecrireMarkdownPdf(doc, texte);
      doc.end();
      return;
    }

    // Récupère le texte d'une offre à partir de son URL (utilisé par la
    // comparaison). Renvoie { texte } ou { erreur } : jamais d'exception au client.
    // Recherche web (DuckDuckGo HTML, sans clé API) : utilisée par les red flags
    // pour récupérer des avis/actualités sur l'entreprise. Tolérante aux pannes.
    // ── Avis Google Maps ────────────────────────────────────────────────────
    // Glassdoor et Indeed renvoient 403 avec une page anti-robot : on ne passe
    // pas par eux. Google Maps rend ses avis en JavaScript, donc un fetch ne
    // voit rien ; on affiche la page publique dans Edge et on lit ce qui s'y
    // trouve, comme le ferait l'utilisateur. Aucune cle, aucun contournement.
    if (req.method === 'POST' && url.pathname === '/api/outils/avis-maps') {
      const { entreprise, nomAttendu } = await lireCorpsJson(req);
      if (!entreprise || !String(entreprise).trim()) {
        return envoyerJson(res, 400, { erreur: 'Nom d\'entreprise manquant.' });
      }
      try {
        // La recherche peut contenir la ville pour viser le bon site, alors
        // que le controle d'identite ne doit porter que sur la societe.
        const r = await lireAvisGoogleMaps(String(entreprise).trim(), 12, String(nomAttendu || entreprise).trim());
        return envoyerJson(res, 200, r);
      } catch (e) {
        return envoyerJson(res, 200, { erreur: 'Lecture des avis impossible : ' + e.message, avis: [] });
      }
    }

    if (req.method === 'POST' && url.pathname === '/api/outils/recherche-web') {
      const { q } = await lireCorpsJson(req);
      if (!q) return envoyerJson(res, 400, { erreur: 'Requête manquante.' });
      try {
        // DuckDuckGo repond 202 (page de defi) des qu'on enchaine trop vite.
        // Deux essais espaces suffisent a passer dans la grande majorite des cas.
        let html = '';
        for (let essai = 0; essai < 3; essai++) {
          try {
            html = await telechargerTexte('https://html.duckduckgo.com/html/?q=' + encodeURIComponent(q));
            if (html && /result__(a|snippet)/.test(html)) break;
          } catch (e) {
            if (essai === 2) throw e;
          }
          await new Promise((r) => setTimeout(r, 1500 * (essai + 1)));
        }
        const resultats = [];
        const reBloc = /class="result__a"[^>]*>([\s\S]*?)<\/a>[\s\S]*?class="result__snippet"[^>]*>([\s\S]*?)<\/a>/gi;
        let m;
        while ((m = reBloc.exec(html)) && resultats.length < 6) {
          const titre = htmlVersTexte(m[1]).trim();
          const snip = htmlVersTexte(m[2]).trim();
          if (snip) resultats.push('• ' + (titre ? titre + ' : ' : '') + snip);
        }
        let texte = resultats.join('\n');
        if (!texte) { texte = htmlVersTexte(html).replace(/\s+/g, ' ').trim().slice(0, 1800); }
        return envoyerJson(res, 200, { texte: texte.slice(0, 3500) });
      } catch (e) {
        return envoyerJson(res, 200, { erreur: 'Recherche web indisponible (' + e.message + ')' });
      }
    }

    if (req.method === 'POST' && url.pathname === '/api/outils/fetch-url') {
      const { url: cible } = await lireCorpsJson(req);
      if (!cible) return envoyerJson(res, 400, { erreur: 'URL manquante.' });
      try {
        const html = await telechargerTexte(cible);
        let texte = htmlVersTexte(html);
        if (texte.length > 6000) texte = texte.slice(0, 6000) + '\n…(texte tronqué)';
        if (texte.replace(/\s/g, '').length < 40) {
          return envoyerJson(res, 200, { erreur: 'Page vide ou protégée contre le scraping : colle plutôt le texte de l\'offre.' });
        }
        return envoyerJson(res, 200, { texte });
      } catch (e) {
        return envoyerJson(res, 200, { erreur: 'Lecture impossible (' + e.message + ') : colle plutôt le texte de l\'offre.' });
      }
    }

    // ── Adresses de candidature lues sur le site de l'entreprise ─────────────
    // Remplace la devinette de l'IA. Chaque adresse renvoyee a ete vue sur une
    // page reelle, dont l'URL accompagne le resultat pour que l'utilisateur
    // puisse verifier d'un clic.
    if (req.method === 'POST' && url.pathname === '/api/outils/trouver-email') {
      const { entreprise, site } = await lireCorpsJson(req);
      if (!entreprise || !String(entreprise).trim()) {
        return envoyerJson(res, 400, { erreur: 'Nom d\'entreprise manquant.' });
      }
      try {
        const r = await trouverEmailsEntreprise(String(entreprise).trim(), site);
        // Controle MX du domaine : contrairement a la sonde SMTP (port 25
        // souvent bloque par les FAI), il aboutit toujours. Il ne prouve pas
        // que la boite existe, seulement que le domaine recoit du courrier.
        if (r.adresses && r.adresses.length) {
          const dns = require('dns').promises;
          const cache = new Map();
          for (const a of r.adresses) {
            const dom = a.email.split('@')[1];
            if (!cache.has(dom)) {
              try {
                const mx = await dns.resolveMx(dom);
                cache.set(dom, (mx && mx.length) ? 'oui' : 'non');
              } catch (err) {
                // ENOTFOUND / ENODATA : le domaine ne recoit vraiment pas de
                // courrier. Toute autre erreur (DNS injoignable, timeout) ne
                // prouve rien : on ne jette pas une adresse pour ca.
                cache.set(dom, (err.code === 'ENOTFOUND' || err.code === 'ENODATA') ? 'non' : 'inconnu');
              }
            }
            a.mx = cache.get(dom);
          }
          // Seul un "non" certain fait ecarter l'adresse.
          r.adresses = r.adresses.filter(a => a.mx !== 'non');
        }
        return envoyerJson(res, 200, r);
      } catch (e) {
        return envoyerJson(res, 200, { erreur: 'Recherche impossible : ' + e.message, adresses: [] });
      }
    }

    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Introuvable');
  } catch (err) {
    // Une erreur survenue APRÈS le premier writeHead ne peut plus donner un
    // 500 : réécrire des en-têtes déjà partis lève une seconde exception, hors
    // de tout catch, qui emportait le launcher entier. On coupe la réponse et
    // on garde le serveur debout.
    cli.ligne('err', 'Erreur sur ' + req.method + ' ' + req.url.split('?')[0] + ' : ' + err.message, console.error);
    if (res.headersSent) { try { res.end(); } catch (e) { /* socket déjà close */ } }
    else envoyerJson(res, err.statut || 500, { erreur: err.message });
  }
});

// 127.0.0.1 et non « toutes les interfaces » : sans cela, n'importe qui sur le
// meme Wi-Fi pouvait lire /api/config (mots de passe, cles) ou pousser un zip.
server.listen(PORT, '127.0.0.1', () => {
  const url = `http://localhost:${PORT}`;
  cli.section('APOST est prêt');
  console.log('');
  const infos = [['Page', url, cli.C.gras + cli.C.bleu]];
  try {
    const s = lireStatsCsv(path.join(ROOT, (lireConfig().fichiers || {}).csv || 'output/Suivi.csv'));
    infos.push(['Suivi', cli.nombre(s.nbEnvoyees) + ' candidatures envoyées, ' + cli.nombre(s.nbOffres) + ' offres lues']);
  } catch (e) { /* premier lancement : pas encore de suivi */ }
  infos.push(['Pour arrêter', 'ferme cette fenêtre']);
  cli.fiche(infos);
  cli.section('Activité');
  cli.titreFenetre('APOST · prêt');
  if (process.env.APOST_SANS_NAVIGATEUR) return;
  if (process.platform === 'win32') exec(`start "" "${url}"`);
  else if (process.platform === 'darwin') exec(`open "${url}"`);
  else exec(`xdg-open "${url}"`);
});

// Relancer APOST doit donner la version a jour. Avant, si l'ancien launcher
// tournait encore, on rouvrait simplement son ancienne page. On ne ferme que
// lui (jamais un autre programme) ; les robots ont leur propre fenetre.
function fermerAncienLauncher() {
  if (process.platform !== 'win32') return false;
  const ps = "$c = Get-NetTCPConnection -LocalPort " + PORT + " -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1; " +
    "if ($c) { $p = Get-CimInstance Win32_Process -Filter ('ProcessId=' + $c.OwningProcess); " +
    "if ($p.Name -eq 'node.exe' -and $p.CommandLine -match 'launcher.(launcher-server|demarrage)\\.js') { Stop-Process -Id $p.ProcessId -Force; 'ferme' } }";
  try {
    return require('child_process').execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps],
      { encoding: 'utf-8', timeout: 15000, windowsHide: true }).includes('ferme');
  } catch (e) { return false; }
}
let remplacementTente = false;

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE' && !remplacementTente) {
    remplacementTente = true;
    if (fermerAncienLauncher()) {
      cli.ligne('ok', 'Ancien launcher fermé, celui-ci prend le relais.');
      setTimeout(() => server.listen(PORT, '127.0.0.1'), 600);
      return;
    }
  }
  if (err.code === 'EADDRINUSE') {
    const url = `http://localhost:${PORT}`;
    cli.ligne('attn', `Le port ${PORT} est déjà pris par un autre launcher : j’ouvre sa page, ${url}`);
    if (process.platform === 'win32') exec(`start "" "${url}"`);
    else if (process.platform === 'darwin') exec(`open "${url}"`);
    else exec(`xdg-open "${url}"`);
    setTimeout(() => process.exit(0), 1500);
  } else {
    cli.ligne('err', 'Erreur du serveur : ' + err.message, console.error);
    process.exit(1);
  }
});
