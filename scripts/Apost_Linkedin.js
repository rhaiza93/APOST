const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const { chargerConfig, ROOT } = require('../config/config-loader');
const noyau = require('../config/noyau');
const cvCible = require('../config/cv-cible');
let PDFDocument;
try {
  PDFDocument = require('pdfkit');
} catch (e) {
  console.error('ATTENTION : le module "pdfkit" est requis pour générer les lettres de motivation en PDF.');
  console.error('Installe-le avec : npm install pdfkit');
}

const CONFIG = chargerConfig();

const AUTH_PATH = path.join(ROOT, 'config', 'auth-linkedin.json');
// Profil Edge PERSISTANT : LinkedIn reconnait alors le navigateur d'un run a
// l'autre et cesse de reclamer une verification de securite. Le storageState
// seul (cookies) ne suffit pas : LinkedIn lie la confiance a l'empreinte du
// navigateur/appareil, qu'un profil neuf ne porte jamais. L'utilisateur valide
// la verification UNE fois a la main, et le profil la memorise pour la suite.
const PROFIL_DIR = path.join(ROOT, 'profils', 'linkedin');
try { fs.mkdirSync(PROFIL_DIR, { recursive: true }); } catch (_) { /* dossier deja la */ }
const CSV_PATH = path.join(ROOT, CONFIG.fichiers.csv);
const REGLES_PATH = path.join(ROOT, CONFIG.fichiers.regles);
// Resolution deleguee au noyau : le launcher enregistre parfois le nom nu
// du PDF, sans le dossier assets/ ou il l'a pourtant depose.
const CV_GENERIQUE = noyau.cheminCv(CONFIG, ROOT);
// Le CV joint a la candidature : celui depose dans les Reglages, ou celui que
// cvCible fabrique pour l'annonce en cours quand l'option est activee pour
// cette plateforme. Repose sur CV_GENERIQUE avant chaque offre.
let CV_PDF_PATH = CV_GENERIQUE;
const CSV_HEADERS = ['Source', 'ID_offre', 'Lien offre', 'date_scrap', 'TJM', 'lieu', 'duree', 'nom', 'Employeur', 'score', 'justification', 'lettre_motivation', 'etat_traitement', 'candidature'];

// --- Config IA (identique à Apost.js : Mistral -> Groq -> Gemini) ---

const SCORE_THRESHOLD_CANDIDATURE = Number(CONFIG.linkedin.scoreThresholdCandidature) || 80;   // vide : jamais « tout passe »
const MAX_CANDIDATURES_PAR_JOUR = Number(CONFIG.linkedin.maxCandidaturesParJour) || 25;
// ── Description d'une offre ──────────────────────────────────────────────────
// Mesure du 18/11/2026 dans les journaux : depuis le 19/10, la description
// n'etait lue sur AUCUNE offre (47/47 le 16/11). Le seul selecteur,
// div[id^="JobDetails_AboutTheJob_"], avait disparu de LinkedIn ; l'IA notait
// donc sur le titre seul. On essaie les selecteurs connus du panneau, puis la
// page publique de l'offre, qui ne depend pas de la mise en page connectee.
const SELECTEURS_DESCRIPTION = [
  'div[id^="JobDetails_AboutTheJob_"]',
  '#job-details',
  '.jobs-description__content',
  '.jobs-description-content__text',
  '.jobs-box__html-content',
  'article.jobs-description__container',
  '.show-more-less-html__markup',
];

async function lireDescription(page, jobId) {
  for (const sel of SELECTEURS_DESCRIPTION) {
    const t = await page.locator(sel).first().innerText({ timeout: 1200 }).catch(() => '');
    if (t && t.trim().length > 80) return t.trim();
  }
  try {
    const r = await page.request.get('https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/' + jobId, { timeout: 15000 });
    if (!r.ok()) return '';
    const html = await r.text();
    const m = html.match(/class="show-more-less-html__markup[^"]*"[^>]*>([\s\S]*?)<\/div>/);
    if (!m) return '';
    return m[1]
      .replace(/<br\s*\/?>|<\/(p|li|ul|h\d)>/gi, '\n').replace(/<[^>]+>/g, ' ')
      .replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ')
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
  } catch (e) {
    return '';
  }
}

// ── Cartes d'offres : ancienne ET nouvelle interface LinkedIn ────────────────
// Verifie le 18/11/2026 dans le navigateur de l'utilisateur, connecte : la page
// « Candidature simplifiee » sert encore l'ancienne liste (li[data-occludable-
// job-id]), mais la recherche est deja passee a la nouvelle, ou chaque carte
// porte componentkey="job-card-component-ref-<id>" (doublee par un element
// imbrique) et range titre, employeur, lieu dans ses <p>. Le jour ou la bascule
// atteint la page du robot, il trouverait 0 offre : on reconnait les deux.
const SEL_CARTES = 'li[data-occludable-job-id], [componentkey^="job-card-component-ref-"]:not([componentkey^="job-card-component-ref-"] *)';

// Execute DANS la page (evaluate / evaluateAll) : fonction autonome.
const idDeCarte = (el) => {
  const a = el.getAttribute('data-occludable-job-id');
  if (a) return a;
  const m = String(el.getAttribute('componentkey') || '').match(/job-card-component-ref-(\d+)/);
  return m ? m[1] : null;
};

async function lireCarte(carte) {
  const ancien = async (sel) => (await carte.locator(sel).first().innerText({ timeout: 1500 }).catch(() => '')).trim();
  let nom = await ancien('.job-card-list__title--link strong');
  let employeur = await ancien('.artdeco-entity-lockup__subtitle');
  let lieu = await ancien('.artdeco-entity-lockup__caption');
  if (!nom) {
    const ps = await carte.locator('p').evaluateAll((els) => els.map((e) => e.innerText.trim()).filter(Boolean)).catch(() => []);
    // La carte active est annoncee « Sélectionné, <titre> » pour les lecteurs d'ecran.
    nom = (ps[0] || '').split(/\r?\n/)[0].replace(/^s[ée]lectionn[ée]e?\s*,\s*/i, '').trim();
    employeur = employeur || (ps[1] || '').trim();
    lieu = lieu || (ps[2] || '').trim();
  }
  return { nom, employeur, lieu };
}

// Robustesse : si linkedin.starts est absent/vide dans config.json (ex. après
// une sauvegarde de config incomplète), on retombe sur 3 pages par défaut
// (offsets de pagination 0, 25, 50) au lieu de planter ("STARTS is not iterable").
const STARTS = (Array.isArray(CONFIG.linkedin.starts) && CONFIG.linkedin.starts.length)
  ? CONFIG.linkedin.starts
  : [0, 25, 50];

// URL de collecte des offres. La collection « recommended » (discoveryOrigin
// JOBS_HOME_JYMBII) renvoyait auparavant les offres suggerees en Candidature
// simplifiee, mais elle sert desormais une page vide (« Aucune offre d'emploi
// correspondante trouvee », verifie le 25/12/2026). On interroge donc la
// recherche standard avec le filtre « Candidature simplifiee » (f_AL=true),
// pilotee par les mots-cles des Reglages. Aucun metier par defaut : ce serait
// postuler a celui de l'auteur. Un
// linkedin.jobsUrl complet dans la config a toujours la priorite.
const LK_MOTSCLES = String(CONFIG.linkedin.motsCles || '').trim();
if (!LK_MOTSCLES && !CONFIG.linkedin.jobsUrl) {
  require('../config/cli').ligne('err', 'LinkedIn : aucun métier à rechercher. Ajoute-le dans le launcher : Réglages > Plateformes & seuils > LinkedIn.');
  process.exit(1);
}
const LK_LIEU = (CONFIG.linkedin.lieu || '').trim();
function urlRechercheLinkedin(start) {
  if (CONFIG.linkedin.jobsUrl) {
    const base = CONFIG.linkedin.jobsUrl;
    return base + (base.includes('?') ? '&' : '?') + 'start=' + start;
  }
  const p = new URLSearchParams({ keywords: LK_MOTSCLES, f_AL: 'true', start: String(start) });
  if (LK_LIEU) p.set('location', LK_LIEU);
  return 'https://www.linkedin.com/jobs/search/?' + p.toString();
}

// -- Journal --------------------------------------------------------------
// Mise en forme commune a tous les robots (noyau.creerJournal) : meme
// horodatage, meme etiquette de robot, memes niveaux. Deux terminaux ouverts
// cote a cote se relisent enfin de la meme facon, et les avertissements
// partent sur stderr au lieu de se noyer dans le flot ordinaire.
const C = noyau.COULEURS;
const { log, logOk, logWarn, logErr, logTitre, logDetail } = noyau.creerJournal('LinkedIn');

// Meme code couleur que les autres robots : le chiffre porte sa couleur, la
// ligne reste neutre. Tout passer en vert annoncait une reussite meme sous le
// seuil.
function couleurScore(score) {
  const n = Number(score) || 0;
  if (n >= SCORE_THRESHOLD_CANDIDATURE) return C.vert + C.gras + n + '%' + C.reset;
  if (n >= 50) return C.jaune + n + '%' + C.reset;
  return C.rouge + n + '%' + C.reset;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Délai aléatoire (au lieu d'un délai fixe) pour ne pas ressembler à un robot
function sleepAleatoire(minMs, maxMs) {
  const ms = Math.floor(minMs + Math.random() * (maxMs - minMs));
  return sleep(ms);
}

// Compte les candidatures LinkedIn déjà envoyées AUJOURD'HUI (relit le CSV)
function compterCandidaturesEnvoyeesAujourdhui() {
  return require('../config/bilan').envoyeesAujourdhui(CSV_PATH, 'LinkedIn');
}

// ============================================================
// --- Gestion du CSV (identique à Apost.js, réutilisé tel quel) ---
// ============================================================
function csvEscape(value) {
  const str = (value === undefined || value === null) ? '' : String(value);
  if (str.includes('"') || str.includes(';') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function parseCsvContent(content) {
  const rows = [];
  let row = [];
  let field = '';
  let dansGuillemets = false;
  for (let i = 0; i < content.length; i++) {
    const c = content[i];
    if (dansGuillemets) {
      if (c === '"' && content[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') { dansGuillemets = false; }
      else { field += c; }
    } else if (c === '"') { dansGuillemets = true; }
    else if (c === ';') { row.push(field); field = ''; }
    else if (c === '\r') { /* ignoré */ }
    else if (c === '\n') { row.push(field); field = ''; rows.push(row); row = []; }
    else { field += c; }
  }
  if (field.length > 0 || row.length > 0) { row.push(field); rows.push(row); }
  return rows;
}

function readExistingCsv() {
  if (!fs.existsSync(CSV_PATH)) return { statutParUrl: new Map(), candidatureParUrl: new Map(), maxId: 0 };
  const content = fs.readFileSync(CSV_PATH, 'utf-8').replace(/^\uFEFF/, '');
  const rows = parseCsvContent(content);
  const statutParUrl = new Map();
  let maxId = 0;
  const idxId = CSV_HEADERS.indexOf('ID_offre');
  const idxUrl = CSV_HEADERS.indexOf('Lien offre');
  const idxStatut = CSV_HEADERS.indexOf('etat_traitement');
  // On relit aussi l'issue de la candidature : etat_traitement passe a « OK »
  // des que l'offre a ete lue et notee, meme si l'envoi a ensuite echoue. Sans
  // cette seconde colonne, une offre dont la candidature a rate etait sautee a
  // tous les lancements suivants, donc perdue pour de bon.
  const idxCand = CSV_HEADERS.indexOf('candidature');
  const candidatureParUrl = new Map();
  for (let i = 1; i < rows.length; i++) {
    const cols = rows[i];
    if (cols.length < CSV_HEADERS.length) continue;
    const id = parseInt(cols[idxId], 10);
    if (!isNaN(id) && id > maxId) maxId = id;
    const url = cols[idxUrl];
    const statut = cols[idxStatut];
    if (url) {
      const main = noyau.faiteALaMain(url);   // traitee par toi : on n'y revient pas
      statutParUrl.set(url.trim(), main ? 'OK' : (statut || '').trim());
      candidatureParUrl.set(url.trim(), main ? 'Faite à la main' : (cols[idxCand] || '').trim());
    }
  }
  return { statutParUrl, candidatureParUrl, maxId };
}

function appendRowToCsv(row) {
  // Ecriture deleguee au noyau : si Suivi.csv est ouvert dans Excel, la ligne
  // est mise en attente et rejouee, au lieu d'etre perdue alors que la
  // candidature, elle, est bien partie.
  noyau.ecrireCsvBrut(
    CSV_PATH,
    CSV_HEADERS.join(';'),
    CSV_HEADERS.map((h) => csvEscape(row[h])).join(';'),
    log
  );
}

function formatDateHeure(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

// ============================================================
// --- Scoring IA (prompt identique à Apost.js) ---
// ============================================================
function construirePrompt(info) {
  const regles = noyau.lireRegles(REGLES_PATH);
  return `Tu es un expert en recrutement IT freelance, rigoureux et exigeant.
Voici les règles de calcul du score de concordance et le CV de référence du candidat :

${regles}

---
Voici l'offre à évaluer :
Titre : ${info.nom}
Employeur : ${info.employeur || 'non précisé'}
Lieu : ${info.lieu}
Durée : ${info.duree}
TJM : ${info.tjm}
Description complète :
${info.description}

---
Applique STRICTEMENT le barème ci-dessus (y compris les exclusions automatiques). Note : ceci est une offre LinkedIn en CDI, ignore le critère TJM/exclusion TJM pour ce type d'offre.
Réponds UNIQUEMENT avec un objet JSON valide (rien d'autre, pas de \`\`\`), de la forme exacte :
{
  "score": <entier entre 0 et 100>,
  "decision": "<court label reprenant le seuil correspondant, ex: 'Ça se tente' ou 'Déconseillé'>",
  "justification": "<2 à 4 phrases expliquant le score selon le barème>",
  "lettre_motivation": "<UNIQUEMENT si score >= ${SCORE_THRESHOLD_CANDIDATURE} : une lettre de motivation courte (100-150 mots), en français, qui sonne comme écrite par un vrai humain pressé et sincère, PAS comme une lettre générée par IA. INTERDICTION ABSOLUE D'INVENTER : n'affirme aucun diplôme, certification, formation, titre, année d'expérience, employeur, outil ni chiffre qui ne figure pas EXPLICITEMENT dans le CV du candidat ; appuie-toi UNIQUEMENT sur des faits réellement présents dans le CV. Dans le doute, reste vague plutôt que d'inventer.

INTERDICTIONS STRICTES : n'ouvre JAMAIS par 'Votre recherche d'un/de X résonne avec/correspond à mon parcours' ; ne termine JAMAIS par 'Je serais ravi d'échanger sur la manière dont mon expertise pourrait contribuer à...' ; évite 'profil hybride', 'vision technique et stratégique', 'approche pragmatique' ; n'aligne pas 3-4 certifications à la suite.

Commence par un fait concret et spécifique à l'offre. Varie systématiquement la structure d'une lettre à l'autre. Structure en 2-3 courts paragraphes séparés par de vrais retours à la ligne (\\n\\n). N'utilise JAMAIS de tirets doubles ou cadratins. Sinon laisse une chaîne vide.>"
}`;
}

function parseJsonSouple(text) {
  // Delegue au parseur tolerant du noyau : backticks, phrase d'introduction,
  // retour a la ligne brut dans une chaine, virgule finale, JSON tronque.
  // Contrat inchange : on leve une exception si rien n'est exploitable, donc
  // les try/catch existants continuent de fonctionner a l'identique.
  const parsed = noyau.parseJsonIA(text);
  if (!parsed) throw new Error('Reponse IA illisible : ' + String(text || '').slice(0, 160));
  return parsed;
}


async function scorerOffre(info) {
  // Un seul point d'entree : le noyau essaie Mistral, puis Groq, puis Gemini,
  // en retentant chacun une fois si l'echec est passager (quota, 5xx, reseau).
  return noyau.noterOffre(construirePrompt(info), { appel: appelIATexte, seuil: SCORE_THRESHOLD_CANDIDATURE, journal: logWarn });
}

// --- Appel IA générique avec fallback Mistral -> Groq -> Gemini, renvoie le texte brut ---
async function appelIATexte(prompt) {
  // Chaine Mistral -> Groq -> Gemini deleguee au noyau : relance automatique
  // sur quota depasse ou incident passager, erreurs traduites en francais, et
  // message clair si aucune cle n'est renseignee.
  return noyau.appelIA(prompt, { ia: CONFIG.ia, log: log });
}

// --- Lecture des contraintes reelles du champ ---------------------------------
// On ne devine plus le format d'apres le libelle : on interroge le DOM.
// Un champ type="number" ou inputmode="numeric" n'acceptera jamais
// "entre 400 et 500", quelle que soit la formulation de la question.
async function analyserChamp(input) {
  try {
    return await input.evaluate((el) => {
      const attr = (n) => el.getAttribute(n) || '';
      const type = (el.type || '').toLowerCase();
      const mode = attr('inputmode').toLowerCase();
      const motif = attr('pattern');
      const numerique =
        type === 'number' ||
        mode === 'numeric' || mode === 'decimal' ||
        /^\[?\\?d|\\d|\[0-9\]/.test(motif);
      return {
        type, numerique,
        min: attr('min'), max: attr('max'),
        maxLength: el.maxLength && el.maxLength > 0 ? el.maxLength : null,
        motif,
      };
    });
  } catch (e) {
    return { type: 'text', numerique: false, min: '', max: '', maxLength: null, motif: '' };
  }
}

// Ramene une reponse au format que le champ accepte reellement. Sans reponse
// fidele possible, l'offre est rendue a la main : ni zero, ni borne du champ.
function normaliserReponse(reponse, contrainte, libelle) {
  let r = String(reponse == null ? '' : reponse).trim();
  if (!r) throw noyau.sansReponse(libelle);

  // Le libelle peut demander un nombre meme quand le champ est en texte libre.
  // Seulement si la reponse est courte : « Décrivez votre expérience » recevait
  // « 2018 » a la place de la phrase « J'ai piloté 12 projets depuis 2018 ».
  const libelleNumerique = r.length <= 30
    && /combien|nombre|années?|ans\b|mois\b|expérience|salaire|rémunération|remuneration|prétention|pretention|tjm|taux|montant|tarif/i.test(libelle || '');

  if (contrainte.numerique || libelleNumerique) {
    // Fourchette (« entre 400 et 500 », « 45-50 k€ ») : la borne haute, qui
    // correspond a la pretention affichee. Sinon le nombre qui porte l'unite :
    // « depuis 2019, soit 7 ans » vaut 7.
    const NB = '(\\d{1,3}(?:[ .\\u00a0\\u202f]\\d{3})+(?!\\d)|\\d+(?:[.,]\\d+)?)';
    const fourchette = r.match(new RegExp(NB + '\\s*(?:k€?|€|euros?|ans?)?\\s*(?:-|–|à|a' + (/^entre /i.test(r) ? '|et' : '') + ')\\s*' + NB + '(\\s*k)?', 'i'));
    const n = noyau.premierNombre(fourchette ? fourchette[2] + (fourchette[3] || '') : r);
    if (n !== '') {
      const v = parseFloat(String(n).replace(',', '.'));
      const min = parseFloat(contrainte.min), max = parseFloat(contrainte.max);
      if (v < min || v > max) throw noyau.sansReponse(libelle);
      r = String(v);
    } else if (contrainte.numerique) {
      if (!/^(non|aucune?|jamais|z[ée]ro)(?!\p{L})/iu.test(r)) throw noyau.sansReponse(libelle);
      r = '0';
    }
  }

  if (contrainte.maxLength && r.length > contrainte.maxLength) {
    r = r.slice(0, contrainte.maxLength);
  }
  return r;
}

// --- IA pour répondre à une question de candidature imprévue ---
async function repondreQuestionIA(question, contrainte) {
  contrainte = contrainte || { numerique: false, min: '', max: '', maxLength: null, type: 'text' };
  const cvTexte = noyau.lireRegles(REGLES_PATH);
  const prompt = `Voici le CV et le profil d'un candidat :

${cvTexte}

---
Un formulaire de candidature LinkedIn pose la question suivante :
"${question}"

FORMAT ATTENDU PAR LE CHAMP (lu directement dans la page, a respecter imperativement) :
${contrainte.numerique
  ? '- Champ STRICTEMENT NUMERIQUE : une seule valeur chiffree, sans unite, sans espace, sans fourchette.'
    + ' Interdit : "entre 400 et 500", "400-500", "500 euros", "environ 500". Attendu : "500".'
    + (contrainte.min ? ' Minimum accepte : ' + contrainte.min + '.' : '')
    + (contrainte.max ? ' Maximum accepte : ' + contrainte.max + '.' : '')
  : '- Champ texte libre.' + (contrainte.maxLength ? ' Longueur maximale : ' + contrainte.maxLength + ' caracteres.' : '')}

RÈGLES POUR RÉPONDRE DE FAÇON COHÉRENTE (surtout pour les questions "Depuis combien d'années utilisez-vous X ?") :
1. Si X figure dans le CV, donne le nombre d'années cohérent avec les dates des postes où elle apparaît.
2. Si X n'y figure pas, réponds 0. N'attribue jamais une expérience que le CV ne montre pas, même pour un outil proche.
3. Reste cohérent d'une question à l'autre.

Réponds UNIQUEMENT avec un objet JSON de la forme :
{ "reponse": "<réponse courte et directe adaptée au type de champ. RÈGLE IMPORTANTE : si la question porte sur un nombre (années d'expérience, mois, quantité...), réponds UNIQUEMENT avec les chiffres, SANS aucune unité ni texte (ex: '9' et surtout pas '9 ans' ni '9 années'), car le champ est souvent strictement numérique et rejette tout texte. Pour une question fermée, réponds "Oui" ou "Non". Sinon, une phrase courte cohérente avec le CV ci-dessus.>" }`;

  try {
    const text = await appelIATexte(prompt);
    const parsed = parseJsonSouple(text);
    if (parsed.reponse != null && String(parsed.reponse).trim()) return parsed.reponse;
  } catch (e) {
    logWarn(`IA injoignable : ${e.message}`);
  }
  throw noyau.sansReponse(question);
}

// ============================================================
// --- IA pour choisir une option parmi une liste (select, radio) ---
async function repondreQuestionChoixIA(question, options) {
  return noyau.choisirOuArreter(question, options, { appel: appelIATexte, contexte: contexteCandidat(), log: logWarn });
}
function contexteCandidat() {
  return "Voici le CV et le profil complet d'un candidat (regles, attentes de salaire, disponibilite) :\n\n" + noyau.lireRegles(REGLES_PATH);
}

// --- IA-guide : quel bouton fait avancer la candidature ? ---
// Filet de secours quand aucun libelle connu n'est trouve (LinkedIn renomme ou
// reorganise ses boutons). On liste les boutons visibles de la modale et on
// demande a l'IA lequel fait progresser vers l'envoi, en excluant tout ce qui
// annule ou ferme. Retourne le texte exact d'un bouton, ou null.
async function choisirBoutonProgressionIA(modale) {
  const boutons = await modale.locator('button:visible').evaluateAll((els) =>
    els
      .map((b) => (b.innerText || b.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim())
      .filter(Boolean)
  ).catch(() => []);
  const uniques = [...new Set(boutons)];
  if (!uniques.length) return null;
  const prompt = `Un formulaire de candidature LinkedIn (« Candidature simplifiée »), en plusieurs étapes, affiche ces boutons :
${uniques.map((b, i) => `${i + 1}. ${b}`).join('\n')}

Quel bouton fait AVANCER la candidature vers son envoi (par exemple « Suivant », « Vérifier », « Revoir », « Envoyer la candidature ») ?
Ne choisis JAMAIS un bouton qui annule, ferme, abandonne ou revient en arrière (« Ignorer », « Annuler », « Retour », « Précédent », « Fermer »).
Réponds UNIQUEMENT par un JSON de la forme : { "bouton": "<recopie exactement le texte de l'un des boutons ci-dessus>" }`;
  try {
    const text = await appelIATexte(prompt);
    const parsed = parseJsonSouple(text);
    const choix = parsed && parsed.bouton ? String(parsed.bouton).trim() : '';
    if (!choix) return null;
    if (/^(ignorer|annuler|retour|pr[ée]c[ée]dent|fermer)$/i.test(choix)) return null;
    return choix;
  } catch (e) {
    return null;
  }
}

// Identite du candidat, lue dans Regles.txt : le script doit fonctionner
// pour n'importe quel utilisateur, sans rien de code en dur.
function identiteCandidat() {
  let t = '';
  try { t = noyau.lireRegles(REGLES_PATH); } catch (e) { return { nom: '', contact: '' }; }

  const tel = (t.match(/(?:\+33\s?|0)[1-9](?:[\s.-]?\d{2}){4}/) || [])[0] || '';
  const mail = (t.match(/[\w.+-]+@[\w-]+\.[\w.]{2,}/) || [])[0] || '';

  let nom = '';
  const libelles = [
    /^[\s>*#=-]*cv\s+de\s+r[eé]f[eé]rence\s*[:\-\u2013\u2014]\s*(.+)$/im,
    /^[\s>*#=-]*(?:nom\s+et\s+pr[eé]nom|pr[eé]nom\s+et\s+nom|nom\s+du\s+candidat|identit[eé])\s*[:\-\u2013\u2014]\s*(.+)$/im,
    /^[\s>*#=-]*nom\s*[:\-\u2013\u2014]\s*(.+)$/im,
  ];
  for (const re of libelles) {
    const m = t.match(re);
    if (!m) continue;
    const c = m[1].trim().replace(/[=_*\-\u2013\u2014]+$/, '').trim();
    if (c && !/[@\d]/.test(c) && c.split(/\s+/).length <= 5) { nom = c; break; }
  }
  if (!nom) {
    for (const ligne of t.split(/\r?\n/).slice(0, 80)) {
      const l = ligne.trim().replace(/^[-=*\u2013\u2014\s]+/, '').trim();
      if (l.length < 4 || l.length > 45) continue;
      if (/[@\d:;|]/.test(l)) continue;
      if (/^(cv|curriculum|profil|contact|r[eè]gles?|bar[eè]me|objectif|informations?|exp[eé]rience|comp[eé]tences?|formation)/i.test(l)) continue;
      const mots = l.split(/\s+/);
      if (mots.length >= 2 && mots.length <= 4 && mots.filter((m) => /^[A-ZÀ-Þ]/.test(m)).length >= 2) { nom = l; break; }
    }
  }
  return { nom: nom.replace(/\s{2,}/g, ' '), contact: [tel, mail].filter(Boolean).join(' : ') };
}

// Génère un PDF simple de la lettre de motivation à partir du texte produit par l'IA
function genererLettrePDF(texte, cheminSortie) {
  return new Promise((resolve, reject) => {
    if (!PDFDocument) return reject(new Error('pdfkit non installé (npm install pdfkit)'));
    try {
      const doc = new PDFDocument({ size: 'A4', margin: 60 });
      const stream = fs.createWriteStream(cheminSortie);
      doc.pipe(stream);

      const idc = identiteCandidat();
      if (idc.nom) doc.font('Helvetica-Bold').fontSize(13).text(noyau.textePdf(idc.nom), { align: 'left' });
      if (idc.contact) doc.font('Helvetica').fontSize(10).text(idc.contact, { align: 'left' });
      if (idc.nom || idc.contact) doc.moveDown(2);

      doc.font('Helvetica').fontSize(11);
      const paragraphes = noyau.textePdf(texte).split(/\n{2,}/);
      paragraphes.forEach((p, i) => {
        doc.text(p.trim(), { align: 'left', lineGap: 4 });
        if (i < paragraphes.length - 1) doc.moveDown(1);
      });

      doc.end();
      stream.on('finish', resolve);
      stream.on('error', reject);
    } catch (e) {
      reject(e);
    }
  });
}

// Classifie un input[type=file] : "cv" ou "lettre" selon le texte de son conteneur proche
async function classifierInputFichier(fi) {
  const texte = await fi.evaluate((el) => {
    let t = '';
    let courant = el.parentElement;
    for (let d = 0; d < 6 && courant; d++) {
      t += ' ' + (courant.innerText || '');
      courant = courant.parentElement;
    }
    return t.toLowerCase();
  }).catch(() => '');
  if (texte.includes('lettre de motivation')) return 'lettre';
  return 'cv';
}

// Extrait une mention de salaire dans un texte, si présente (approximatif, best-effort)
function extraireSalaireApprox(texte) {
  if (!texte) return '';
  const regex = /\d{2,3}[\s.,]?\d{0,3}\s?(k€|K€|k\$|€|EUR)\s*(?:-|–|à)?\s*\d{0,3}[\s.,]?\d{0,3}\s?(k€|K€|k\$|€|EUR)?(?:\s?\/?\s?(an|mois|jour|brut))?/;
  const m = texte.match(regex);
  return m ? m[0].replace(/\s+/g, ' ').trim() : '';
}

// --- Candidature simplifiée (Easy Apply) : flux générique multi-étapes ---
// ============================================================
// Récupère le libellé d'un champ : aria-label en priorité, sinon le <label for="id"> associé
async function obtenirLibelleChamp(modale, input) {
  const ariaLabel = await input.getAttribute('aria-label').catch(() => null);
  if (ariaLabel && ariaLabel.trim()) return ariaLabel.trim();
  const id = await input.getAttribute('id').catch(() => null);
  if (id) {
    const label = modale.locator(`label[for="${id}"]`).first();
    const texte = await label.innerText().catch(() => '');
    if (texte && texte.trim()) return texte.trim();
  }
  return '';
}

async function remplirCandidatureLinkedIn(page, lettreMotivation, idOffre) {
  const MAX_ETAPES = 15;

  // LinkedIn sert la Candidature simplifiee sous DEUX formes : l'ancienne modale
  // <div role="dialog">, et la nouvelle balise HTML native <dialog data-testid=
  // "dialog"> (flux /jobs/view/.../apply/, releve le 25/12/2026). Un <dialog>
  // natif n'a ni le tag div ni role="dialog" : l'ancien selecteur ne le voyait
  // pas, le flux ne trouvait donc ni champ ni bouton et s'arretait aussitot. On
  // cible desormais les deux formes.
  const modale = page.locator('div[role="dialog"], dialog[data-testid="dialog"], dialog[aria-labelledby="dialog-header"]').first();
  await modale.waitFor({ state: 'visible', timeout: 10000 }).catch(() => {
    log('    ATTENTION : modale de candidature introuvable (ni [role="dialog"] ni <dialog>).');
  });

  let dernierTitreEtape = '';
  let etapesIdentiquesConsecutives = 0;
  let cheminLettrePdfGeneree = null;

  try {
  for (let etape = 0; etape < MAX_ETAPES; etape++) {
    await page.waitForTimeout(1200);

    const erreurs = await modale.locator('[role="alert"]').allInnerTexts().catch(() => []);
    const erreursNonVides = erreurs.map((e) => e.trim()).filter(Boolean);
    if (erreursNonVides.length) {
      log(`    ⚠ Message(s) d'erreur détecté(s) : ${erreursNonVides.join(' | ')}`);
    }

    // Gestion des champs fichier : on classe chacun en "cv" ou "lettre" selon le
    // texte de son conteneur, pour ne jamais envoyer le CV dans le champ lettre
    // de motivation (ou l'inverse) : ils ont des contraintes de taille différentes.
    const fileInputs = modale.locator('input[type="file"]:visible');
    const nbFileInputs = await fileInputs.count().catch(() => 0);

    for (let f = 0; f < nbFileInputs; f++) {
      const fileInput = fileInputs.nth(f);
      const dejaCharge = await fileInput.evaluate((el) => el.files && el.files.length > 0).catch(() => false);
      if (dejaCharge) continue;

      const type = await classifierInputFichier(fileInput);

      if (type === 'lettre') {
        if (!lettreMotivation || !lettreMotivation.trim()) continue; // rien à envoyer
        try {
          if (!cheminLettrePdfGeneree) {
            cheminLettrePdfGeneree = path.join(__dirname, `lettre_motivation_${idOffre}.pdf`);
            await genererLettrePDF(lettreMotivation, cheminLettrePdfGeneree);
            log('    Lettre de motivation générée en PDF.');
          }
          await fileInput.setInputFiles(cheminLettrePdfGeneree);
          log('    Lettre de motivation importée (PDF généré par IA).');
          await page.waitForTimeout(1500);
        } catch (e) {
          log(`    ✗ Échec import lettre de motivation : ${e.message}`);
        }
        continue;
      }

      // type === 'cv' : réutilise un CV déjà présent dans la liste LinkedIn si
      // possible. Exception : un CV fabriqué pour cette annonce doit être importé,
      // sinon l'option « CV généré » resterait sans effet ici.
      const cvTaille = CV_PDF_PATH !== CV_GENERIQUE && fs.existsSync(CV_PDF_PATH);
      const radiosCvCount = cvTaille ? 0 : await modale.locator('input[type="radio"]:visible').count().catch(() => 0);
      if (radiosCvCount > 0) {
        const dejaCoche = await modale.locator('input[type="radio"]:checked').count().catch(() => 0);
        if (dejaCoche > 0) {
          log('    CV déjà sélectionné dans la liste LinkedIn (réutilisation, pas de nouvel import).');
        } else {
          await modale.locator('input[type="radio"]').first().check({ force: true }).catch(() => {});
          log('    Sélection du premier CV existant dans la liste (pas de nouvel import).');
        }
      } else {
        try {
          await fileInput.setInputFiles(CV_PDF_PATH);
          log('    CV importé.');
          await page.waitForTimeout(1500);
        } catch (e) {
          log(`    ✗ Échec import CV : ${e.message}`);
        }
      }
    }

    // Tous les champs texte/nombre visibles (le téléphone LinkedIn est en type="text",
    // pas type="tel", et n'a pas toujours d'aria-label : on identifie via le <label for=id>)
    const inputsTexte = modale.locator('input[type="text"]:visible, input[type="number"]:visible, input:not([type]):visible');
    const nbInputs = await inputsTexte.count().catch(() => 0);
    for (let i = 0; i < nbInputs; i++) {
      const input = inputsTexte.nth(i);
      const valActuelle = await input.inputValue().catch(() => '');
      if (valActuelle) continue;

      const libelle = await obtenirLibelleChamp(modale, input);
      if (!libelle) continue;

      if (/téléphone|telephone|mobile|portable/i.test(libelle) && !/mobilit|application/i.test(libelle)) {
        if (!CONFIG.linkedin.telephone) throw noyau.sansReponse(libelle);
        await input.click();
        await input.pressSequentially(CONFIG.linkedin.telephone, { delay: 50 });
        log(`    Téléphone saisi (champ "${libelle}").`);
        continue;
      }

      log(`    Question inconnue détectée : "${libelle}"`);

      // On lit d'abord ce que le champ accepte reellement, puis on le dit a l'IA.
      const contrainte = await analyserChamp(input);
      if (contrainte.numerique) {
        log(`    Champ numerique detecte${contrainte.min || contrainte.max ? ` (${contrainte.min || '?'} a ${contrainte.max || '?'})` : ''}.`);
      }

      let reponse = await repondreQuestionIA(libelle, contrainte);
      // Filet de securite : meme si l'IA repond "entre 400 et 500", le champ
      // ne recevra qu'une valeur unique et conforme a ses bornes.
      const brute = String(reponse);
      reponse = normaliserReponse(reponse, contrainte, libelle);
      if (reponse !== brute.trim()) {
        log(`    Reponse normalisee : "${brute.trim()}" -> "${reponse}"`);
      }

      await input.click();
      await input.pressSequentially(String(reponse), { delay: 30 });
      log(`    Réponse IA saisie : "${reponse}"`);

      // Certains champs (ville, entreprise...) ouvrent une liste d'autocomplétion
      // qu'il faut valider explicitement. On ne fait CETTE vérification que si le
      // champ est bien un combobox/autocomplete : presser Échap sur un champ texte
      // simple (ex: "Depuis combien d'années...") EFFACE la valeur qu'on vient de
      // saisir, ce qui était le vrai bug (log "saisi" mais champ vide ensuite).
      const estAutocomplete = await input.evaluate((el) =>
        el.getAttribute('role') === 'combobox' ||
        el.hasAttribute('aria-autocomplete') ||
        el.hasAttribute('aria-controls')
      ).catch(() => false);

      if (estAutocomplete) {
        await page.waitForTimeout(600);
        const suggestion = page.locator('[role="option"]:visible, li[role="option"]:visible').first();
        if (await suggestion.isVisible({ timeout: 1500 }).catch(() => false)) {
          await suggestion.click().catch(() => {});
          log('    Suggestion d\'autocomplétion sélectionnée.');
        }
      }
    }

    // Menus déroulants : réponse IA plutôt qu'un choix par défaut arbitraire
    const selects = modale.locator('select:visible');
    const nbSelects = await selects.count().catch(() => 0);
    for (let i = 0; i < nbSelects; i++) {
      const sel = selects.nth(i);
      const valActuelle = await sel.inputValue().catch(() => '');
      const options = await sel.locator('option').allTextContents().catch(() => []);
      if (options.length <= 1) continue;
      if (valActuelle && valActuelle !== options[0].trim()) continue; // déjà répondu

      const libelle = await obtenirLibelleChamp(modale, sel);
      const optionsReelles = options.slice(1).map((o) => o.trim()).filter(Boolean); // sans le placeholder
      if (!libelle || optionsReelles.length === 0) continue;   // jamais de reponse au hasard
      log(`    Question à choix (menu) détectée : "${libelle}" [${optionsReelles.join(' / ')}]`);
      const choix = await repondreQuestionChoixIA(libelle, optionsReelles);
      await noyau.choisirDansListe(sel, options, choix, libelle);
      log(`    Réponse IA sélectionnée : "${choix}"`);
    }

    // Boutons radio (questions fermées type "Oui/Non", "Niveau d'anglais", etc.)
    // On couvre les deux structures possibles : <fieldset><legend> classique,
    // et role="radiogroup" (souvent utilisé par les composants custom de LinkedIn).
    const groupesRadio = modale.locator('fieldset:visible, [role="radiogroup"]:visible');
    const nbGroupes = await groupesRadio.count().catch(() => 0);
    for (let i = 0; i < nbGroupes; i++) {
      const groupe = groupesRadio.nth(i);
      const dejaCoche = await groupe.locator('input[type="radio"]:checked').count().catch(() => 0);
      if (dejaCoche > 0) continue;

      const radios = groupe.locator('input[type="radio"]');
      const nbRadios = await radios.count().catch(() => 0);
      if (nbRadios === 0) continue;

      // Texte de la question : <legend> en priorité, sinon aria-labelledby, sinon
      // le premier <span>/<p> texte du groupe qui n'est pas un libellé d'option.
      let question = (await groupe.locator('legend').first().innerText().catch(() => '')).trim();
      if (!question) {
        const labelledBy = await groupe.getAttribute('aria-labelledby').catch(() => null);
        if (labelledBy) {
          const premierId = labelledBy.split(' ')[0];
          question = (await modale.locator(`#${premierId}`).first().innerText().catch(() => '')).trim();
        }
      }
      if (!question) {
        // Dernier recours : le texte du groupe avant le premier bouton radio (souvent la question)
        const texteComplet = (await groupe.innerText().catch(() => '')).trim();
        question = texteComplet.split('\n')[0].trim();
      }
      if (!question) continue;

      const libelles = [];
      for (let j = 0; j < nbRadios; j++) {
        const id = await radios.nth(j).getAttribute('id').catch(() => null);
        let texte = '';
        if (id) {
          texte = (await modale.locator(`label[for="${id}"]`).first().innerText().catch(() => '')).trim();
        }
        libelles.push(texte || `Option ${j + 1}`);
      }

      log(`    Question à choix (radio) détectée : "${question}" [${libelles.join(' / ')}]`);
      const choix = await repondreQuestionChoixIA(question, libelles);
      let indexChoisi = libelles.findIndex((l) => l.trim().toLowerCase() === String(choix).trim().toLowerCase());
      if (indexChoisi < 0) throw noyau.sansReponse(question);

      const idChoisi = await radios.nth(indexChoisi).getAttribute('id').catch(() => null);
      let clicOk = idChoisi
        ? await modale.locator(`label[for="${idChoisi}"]`).first().click().then(() => true).catch(() => false)
        : false;
      if (!clicOk) {
        clicOk = await radios.nth(indexChoisi).check({ force: true }).then(() => true).catch(() => false);
      }
      if (!clicOk) {
        // Dernier recours : clic direct sur l'élément radio (certains sont stylés/masqués)
        await radios.nth(indexChoisi).click({ force: true }).catch(() => {});
      }
      log(`    Réponse IA sélectionnée : "${libelles[indexChoisi]}"`);
    }

    // Cases à cocher (ex: "J'accepte...", "Je confirme...") non encore gérées
    const checkboxes = modale.locator('input[type="checkbox"]:visible');
    const nbCheckboxes = await checkboxes.count().catch(() => 0);
    for (let i = 0; i < nbCheckboxes; i++) {
      const cb = checkboxes.nth(i);
      const dejaCoche = await cb.isChecked().catch(() => false);
      if (dejaCoche) continue;

      const libelle = await obtenirLibelleChamp(modale, cb);
      if (!libelle) continue;

      log(`    Case à cocher détectée : "${libelle}"`);
      const choix = await repondreQuestionChoixIA(libelle, ['Cocher (Oui)', 'Ne pas cocher (Non)']);
      if (/cocher \(oui\)/i.test(choix) || /^oui$/i.test(choix)) {
        const id = await cb.getAttribute('id').catch(() => null);
        const clicOk = id
          ? await modale.locator(`label[for="${id}"]`).first().click().then(() => true).catch(() => false)
          : false;
        if (!clicOk) await cb.check({ force: true }).catch(() => {});
        log(`    Case cochée (réponse IA : "${choix}").`);
      } else {
        log(`    Case laissée décochée (réponse IA : "${choix}").`);
      }
    }

    // Sécurité : on ne clique JAMAIS "Suivant"/"Continuer" tant qu'un champ
    // obligatoire visible reste vide, pour éviter de valider une étape incomplète.
    const champsObligatoiresVides = await modale.evaluate((modaleEl) => {
      const champs = Array.from(modaleEl.querySelectorAll('[required]'));
      return champs.filter((el) => {
        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden') return false;
        if (el.type === 'radio') {
          const memeGroupe = modaleEl.querySelectorAll(`input[type="radio"][name="${el.name}"]`);
          return !Array.from(memeGroupe).some((r) => r.checked);
        }
        if (el.type === 'checkbox') return !el.checked;
        return !el.value || !el.value.trim();
      }).length;
    }).catch(() => 0);

    if (champsObligatoiresVides > 0) {
      log(`    ⚠ ${champsObligatoiresVides} champ(s) obligatoire(s) encore vide(s) : on ne clique pas "Suivant" ce tour-ci, nouvelle tentative...`);
      continue;
    }
    const titreEtape = (await modale.innerText().catch(() => '')).slice(0, 300);
    if (titreEtape === dernierTitreEtape) {
      etapesIdentiquesConsecutives++;
    } else {
      etapesIdentiquesConsecutives = 0;
      dernierTitreEtape = titreEtape;
    }
    if (etapesIdentiquesConsecutives >= 2) {
      log('    ⚠ Aucune progression détectée après plusieurs clics (probablement un champ invalide bloque le formulaire). Arrêt.');
      break;
    }

    const boutonsPriorite = ['Envoyer la candidature', 'Soumettre la candidature', 'Vérifier', 'Réviser', 'Revoir', 'Suivant', 'Continuer'];
    let clique = false;
    for (const texte of boutonsPriorite) {
      const btn = modale.locator(`button:has-text("${texte}")`).first();
      if (await btn.isVisible({ timeout: 800 }).catch(() => false)) {
        const avantEnvoi = await noyau.temoinEnvoi(page);
        await btn.click();
        log(`    Bouton "${texte}" cliqué.`);
        clique = true;
        if (/envoyer la candidature|soumettre la candidature/i.test(texte)) {
          return await issueEnvoi(page, avantEnvoi);
        }
        break;
      }
    }
    // Filet IA (demande de l'utilisateur) : si aucun libelle connu n'est trouve,
    // on demande a l'IA quel bouton fait avancer, au lieu d'abandonner. Couvre
    // les renommages/refontes de LinkedIn sans toucher au code a chaque fois.
    if (!clique) {
      const choixIA = await choisirBoutonProgressionIA(modale);
      if (choixIA) {
        const btnIA = modale.locator('button', { hasText: choixIA }).first();
        if (await btnIA.isVisible({ timeout: 800 }).catch(() => false)) {
          const avantEnvoi = await noyau.temoinEnvoi(page);
          await btnIA.click().catch(() => {});
          log(`    IA-guide : bouton "${choixIA}" cliqué (aucun bouton standard trouvé).`);
          clique = true;
          if (/envoyer|soumettre/i.test(choixIA)) {
            return await issueEnvoi(page, avantEnvoi);
          }
        }
      }
    }
    if (!clique) {
      log('    Aucun bouton de progression trouvé (même via IA), arrêt du flux de candidature.');
      break;
    }
  }
  return 'Incomplet';
  } finally {
    if (cheminLettrePdfGeneree && fs.existsSync(cheminLettrePdfGeneree)) {
      fs.unlink(cheminLettrePdfGeneree, () => {});
      log('    Fichier PDF temporaire de la lettre supprimé.');
    }
  }
}

// LinkedIn garde la fenetre ouverte et marque les champs en rouge quand il refuse.
async function issueEnvoi(page, avant) {
  const preuve = await noyau.preuveEnvoi(page, avant, { attente: 15000, formulaire: '[role="dialog"] form, dialog[open] form', url: /post-apply|postApply/ });
  log('    ' + (preuve.etat === 'envoyee' ? 'Confirmé : ' : '') + preuve.message);
  return preuve.etat === 'envoyee' ? 'Envoyée' : preuve.etat === 'inconnue' ? 'À vérifier' : 'Incomplet';
}

// Recharge la page en cours (URL actuelle inchangée) et attend que les cartes
// d'offres réapparaissent. Utilisé après un échec/abandon pour repartir sur une
// base propre, sinon le script peut rester bloqué sur la même annonce.
async function rechargerPageListing(page) {
  log('  Rechargement de la page pour repartir sur une base propre...');
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch((e) => {
    log(`  ⚠ Échec du rechargement : ${e.message}`);
  });
  await page.locator(SEL_CARTES).first().waitFor({ state: 'attached', timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(1500);
}

// Ferme proprement une candidature abandonnée : clique "Ignorer" puis "Supprimer"
// sur la popup de confirmation qui demande d'enregistrer ou non le brouillon.
async function abandonnerCandidature(page) {
  const closeBtn = page.locator('button[aria-label="Ignorer"], button[data-test-modal-close-btn]').first();
  if (await closeBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
    await closeBtn.click().catch(() => {});
    await page.waitForTimeout(1000);
  }
  const supprimerBtn = page.locator('button:has-text("Supprimer")').first();
  if (await supprimerBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
    await supprimerBtn.click().catch(() => {});
    log('  Candidature abandonnée : brouillon supprimé.');
    await page.waitForTimeout(1000);
  }
}

// ============================================================
// --- Programme principal ---
// ============================================================
(async () => {
  log('Lancement du navigateur...');
  // Edge, comme tous les autres robots : c'est le navigateur que le site voit,
  // et il porte les mises a jour de securite de Windows. Repli sur le Chromium
  // livre avec Playwright si Edge n'est pas installe sur la machine.
  let context;
  const optsEdge = {
    headless: false,
    channel: 'msedge',
    args: ['--disable-blink-features=AutomationControlled', '--start-maximized', '--no-first-run'],
    ignoreDefaultArgs: ['--enable-automation'],
    viewport: null, locale: 'fr-FR', timezoneId: 'Europe/Paris',
  };
  try {
    context = await chromium.launchPersistentContext(PROFIL_DIR, optsEdge);
  } catch (err) {
    log(`  Edge indisponible (${err.message.slice(0, 60)}) -> Chromium standard.`);
    const sansEdge = { ...optsEdge };
    delete sansEdge.channel;
    context = await chromium.launchPersistentContext(PROFIL_DIR, sansEdge);
  }
  // Profil persistant : launchPersistentContext ignore storageState, on rejoue
  // donc la session sauvegardee a la main (utile si auth-linkedin.json est encore
  // valide : on evite une reconnexion). Si elle est morte, la connexion manuelle
  // ci-dessous prend le relais et le profil la retient.
  await noyau.injecterSession(context, AUTH_PATH, log);
  const page = context.pages()[0] || await context.newPage();
  page.on('pageerror', (err) => log('  [pageerror]', err.message));

  const { statutParUrl, candidatureParUrl, maxId } = readExistingCsv();
  let nextId = maxId;
  let nouvelles = 0;
  let ignorees = 0;
  let echecs = 0;
  let candidaturesEnvoyeesAujourdhui = compterCandidaturesEnvoyeesAujourdhui();
  log(`Candidatures LinkedIn déjà envoyées aujourd'hui : ${candidaturesEnvoyeesAujourdhui}/${MAX_CANDIDATURES_PAR_JOUR}`);

  try {
    // --- Vérification de la session ---
    const authExiste = fs.existsSync(AUTH_PATH);
    log(`Fichier auth-linkedin.json présent : ${authExiste ? 'OUI' : 'NON'}`);

    await page.goto('https://www.linkedin.com/feed/', { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(2000);

    // Détection robuste : basée sur l'URL finale plutôt que sur des classes
    // CSS ou des sélecteurs DOM, que LinkedIn fait évoluer régulièrement et
    // qui ne matchent plus du jour au lendemain. Si on reste sur /feed/ sans
    // être redirigé vers une page de connexion, la session est valide — que
    // les éléments visuels attendus soient présents ou non dans le DOM.
    async function verifierConnecte(tentatives = 4, delaiMs = 2000) {
      for (let i = 0; i < tentatives; i++) {
        const url = page.url();
        const surFeed = /^https:\/\/(www\.)?linkedin\.com\/feed\/?(?:[/?#].*)?$/.test(url);
        const pagePasConnexion = !/\/login|\/checkpoint|\/authwall|\/signup/.test(url);
        if (surFeed && pagePasConnexion) return true;
        await page.waitForTimeout(delaiMs);
      }
      return false;
    }

    const estConnecte = await verifierConnecte();

    if (!estConnecte) {
      log('Session absente ou expirée. Connexion automatique en cours...');

      await page.goto('https://www.linkedin.com/login/fr/?fromSignIn=true&trk=guest_homepage-basic_nav-header-signin', {
        waitUntil: 'domcontentloaded',
      });
      await page.waitForTimeout(1500);

      // LinkedIn redirige automatiquement vers le feed si la session est en
      // réalité déjà valide (la détection précédente a pu se tromper) : dans
      // ce cas il n'y a pas de formulaire de connexion à remplir.
      if (!/\/login/.test(page.url()) && await verifierConnecte(2, 2000)) {
        log('Session en réalité déjà valide (redirection automatique détectée).');
        await context.storageState({ path: AUTH_PATH });
      } else {

      const cookieSels = [
        'button:has-text("Accepter")',
        'button[action-type="ACCEPT"]',
        'button:has-text("Tout accepter")',
        '[data-tracking-control-name*="accept"]',
      ];
      for (const sel of cookieSels) {
        const btn = page.locator(sel).first();
        if (await btn.isVisible({ timeout: 2000 }).catch(() => false)) {
          await btn.click().catch(() => {});
          await page.waitForTimeout(800);
          break;
        }
      }

      // Sélecteurs multi-formes pour l'email (nouvelle + ancienne interface
      // LinkedIn). Un seul sélecteur ne suffit pas : LinkedIn fait varier les
      // attributs du formulaire selon les versions servies.
      const emailSels = [
        'input[autocomplete="username"]:visible',
        'input[name="session_key"]:visible',
        'input[id="username"]:visible',
        'input[type="email"]:visible',
        'input[placeholder*="mail" i]:visible',
        'input[placeholder*="téléphone" i]:visible',
      ];
      let emailInput = null;
      for (const sel of emailSels) {
        const loc = page.locator(sel).first();
        if (await loc.isVisible({ timeout: 3000 }).catch(() => false)) { emailInput = loc; break; }
      }
      if (!emailInput) {
        // Dernier recours : n'importe quel champ texte visible du formulaire
        const secours = page.locator('form input[type="text"]:visible, form input:not([type="hidden"]):visible').first();
        if (await noyau.visibleSous(secours, 8000)) emailInput = secours;
      }

      const emailVisible = emailInput !== null;

      if (!emailVisible) {
        // Ni formulaire de connexion, ni session détectée comme valide :
        // on retente une dernière fois la détection avant d'abandonner,
        // au cas où la page ait fini par se stabiliser entre-temps.
        if (await verifierConnecte(2, 2000)) {
          log('Session en réalité déjà valide (détectée après nouvelle vérification).');
          await context.storageState({ path: AUTH_PATH });
        } else {
          log('ATTENTION : ni le formulaire de connexion ni une session valide n\'ont été détectés. Vérifie manuellement dans la fenêtre du navigateur, puis relance ce script.');
          await context.close();
          return;
        }
      } else {
        await emailInput.click().catch(() => {});
        await page.waitForTimeout(400);
        await emailInput.fill(CONFIG.linkedin.email);
        await page.waitForTimeout(600);

        const passSels = [
          'input[autocomplete="current-password"]:visible',
          'input[name="session_password"]:visible',
          'input[id="password"]:visible',
          'input[type="password"]:visible',
        ];
        let passwordInput = null;
        for (const sel of passSels) {
          const loc = page.locator(sel).first();
          if (await loc.isVisible({ timeout: 3000 }).catch(() => false)) { passwordInput = loc; break; }
        }
        if (!passwordInput) {
          log('ATTENTION : champ mot de passe introuvable. Connecte-toi manuellement dans la fenêtre, puis relance ce script.');
          await context.close();
          return;
        }

        await passwordInput.click().catch(() => {});
        await page.waitForTimeout(400);
        await passwordInput.fill(CONFIG.linkedin.password);
        await page.waitForTimeout(600);

        // Soumission : bouton dédié si présent, sinon touche Entrée
        const submitBtn = page.locator('button[type="submit"]:visible, button[aria-label*="identifier" i]:visible').first();
        if (await submitBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
          await submitBtn.click().catch(() => {});
        } else {
          await passwordInput.press('Enter');
        }

        await page.waitForLoadState('domcontentloaded', { timeout: 15000 }).catch(() => {});
        await page.waitForTimeout(3000);

        // Vérifie si la connexion a réussi. LinkedIn peut afficher un écran
        // intermédiaire (confirmation de compte, 2FA, captcha...) qui demande
        // une action manuelle : on repasse en boucle pendant 2 minutes avant
        // d'abandonner, pour laisser le temps de valider dans la fenêtre.
        const DELAI_MAX_VERIF_MS = 120000; // 2 minutes
        const debutAttente = Date.now();
        let connexionOk = false;
        let dejaPrevenu = false;

        while (Date.now() - debutAttente < DELAI_MAX_VERIF_MS) {
          connexionOk = await verifierConnecte(1, 0);

          if (connexionOk) break;

          if (!dejaPrevenu) {
            log('LinkedIn demande une vérification supplémentaire (2FA, confirmation, captcha...). Valide manuellement dans la fenêtre du navigateur : le script attend jusqu\'à 2 minutes.');
            dejaPrevenu = true;
          }
          await page.waitForTimeout(3000);
        }

        if (!connexionOk || /\/login|\/checkpoint/.test(page.url())) {
          log('ATTENTION : vérification non validée dans le délai imparti. Relance ce script (le profil est mémorisé, tu repartiras de là où tu en étais).');
          await context.close();
          return;
        }

        await context.storageState({ path: AUTH_PATH });
        log('Connexion réussie et session sauvegardée dans auth-linkedin.json.');
      }
      }
    } else {
      log('Session LinkedIn valide (détectée via l\'URL du feed).');
    }

    let plafondAtteint = false;
    // Le plafond quotidien peut arreter le passage avant la fin : le temps
    // restant affiche est celui de toutes les offres lues, plafond non compris.
    const prog = noyau.creerProgression({ log, logTitre, logDetail });

    for (const start of STARTS) {
      if (plafondAtteint) break;
      const url = urlRechercheLinkedin(start);
      logTitre(`Page de résultats ${Math.floor(start / 25) + 1}`);
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      // networkidle ne se déclenche jamais sur LinkedIn (trafic de fond permanent),
      // on attend plutôt l'apparition réelle des cartes d'offres.
      await page.locator(SEL_CARTES).first().waitFor({ state: 'attached', timeout: 20000 }).catch(() => {
        log('  Aucune carte détectée après 20s (page vide, ou chargement lent).');
      });
      await page.waitForTimeout(1500);

      // LinkedIn "virtualise" la liste : les cartes hors écran ne sont pas
      // toutes chargées/rendues dans le DOM tant qu'on n'a pas scrollé jusqu'à
      // elles. On défile progressivement jusqu'à ce que le nombre de cartes
      // se stabilise (plus aucune nouvelle carte ne se charge).
      let dernierCompte = -1;
      for (let tentative = 0; tentative < 15; tentative++) {
        const compteActuel = await page.locator(SEL_CARTES).count().catch(() => 0);
        if (compteActuel === dernierCompte && compteActuel > 0) break;
        dernierCompte = compteActuel;
        await page.locator(SEL_CARTES).last().scrollIntoViewIfNeeded().catch(() => {});
        await page.waitForTimeout(700);
      }
      log(`  Défilement terminé : ${dernierCompte} carte(s) chargée(s).`);

      const cartes = page.locator(SEL_CARTES);
      const nbCartes = await cartes.count().catch(() => 0);
      log(`${nbCartes} carte(s) trouvée(s) sur cette page.`);
      const idsPage = await cartes.evaluateAll((els) => els.map((el) => el.getAttribute('data-occludable-job-id')
        || (String(el.getAttribute('componentkey') || '').match(/job-card-component-ref-(\d+)/) || [])[1] || null)).catch(() => []);
      prog.prevoir(new Set(idsPage.filter(Boolean).map((j) => `https://www.linkedin.com/jobs/view/${j}/`)
        .filter((u) => !(statutParUrl.get(u) === 'OK' && candidatureParUrl.get(u) !== 'Échec'))).size,
        { partiel: start !== STARTS[STARTS.length - 1] });

      for (let i = 0; i < nbCartes; i++) {
        if (candidaturesEnvoyeesAujourdhui >= MAX_CANDIDATURES_PAR_JOUR) {
          logWarn(`Plafond du jour atteint (${candidaturesEnvoyeesAujourdhui}/${MAX_CANDIDATURES_PAR_JOUR} candidatures envoyées aujourd'hui) : le robot s'arrête. LinkedIn restreint les comptes qui postulent trop vite ; relance demain.`);
          plafondAtteint = true;
          break;
        }

        const carte = cartes.nth(i);
        const jobId = await carte.evaluate(idDeCarte).catch(() => null);
        if (!jobId) continue;
        const jobUrl = `https://www.linkedin.com/jobs/view/${jobId}/`;

        // Une candidature en echec merite une nouvelle tentative : c'est presque
        // toujours un incident de page, pas un refus.
        if (statutParUrl.get(jobUrl) === 'OK' && candidatureParUrl.get(jobUrl) !== 'Échec') {
          ignorees++;
          logDetail(`déjà traitée : ${jobUrl}`);
          continue;
        }

        nextId += 1;
        const id = nextId;
        prog.suivante(jobUrl);

        let nom = '';
        let employeur = '';
        let lieu = '';
        let tjm = '';
        let statut = 'KO';
        let score = '';
        let justification = '';
        let lettreMotivation = '';
        let candidatureStatut = 'Non compatible';
        let pauseApresEnvoi = false;

        try {
          // Il faut scroller vers la carte AVANT d'en lire le contenu : LinkedIn
          // ne rend le texte (titre, employeur, lieu) qu'une fois la carte visible.
          await carte.scrollIntoViewIfNeeded().catch(() => {});
          await page.waitForTimeout(400);

          ({ nom, employeur, lieu } = await lireCarte(carte));

          if (!nom) throw new Error('Titre introuvable sur la carte, offre ignorée.');

          log(`  [ID ${id}] Ouverture : ${nom} / ${employeur}`);
          await carte.click();
          await page.waitForTimeout(2000);

          const description = await lireDescription(page, jobId);
          if (!description) log('    ⚠ Description introuvable (panneau et page publique) : notation sur le titre seul.');

          // Salaire mentionné dans l'annonce, si trouvé (approximatif, LinkedIn n'a pas
          // de champ TJM structuré comme FreeWork, donc on cherche dans le texte).
          tjm = extraireSalaireApprox(description) || extraireSalaireApprox(nom);
          if (tjm) log(`  [ID ${id}] Salaire détecté dans l'annonce : ${tjm}`);

          log(`  [ID ${id}] Analyse IA : ${nom}...`);
          const resultat = await scorerOffre({ nom, employeur, lieu, duree: 'CDI', tjm, description });
          score = resultat.score;
          justification = resultat.justification || '';
          lettreMotivation = resultat.lettre_motivation || '';
          statut = 'OK';

          log(`  [ID ${id}] Score : ${couleurScore(resultat.score)} : ${resultat.decision}`);
          if (lettreMotivation.trim()) {
            log(noyau.resumeLettre(lettreMotivation));
          }

          // --- Candidature simplifiée si score suffisant ET plafond quotidien non atteint ---
          if (Number(score) >= SCORE_THRESHOLD_CANDIDATURE) {
            if (candidaturesEnvoyeesAujourdhui >= MAX_CANDIDATURES_PAR_JOUR) {
              log(`  ⚠ Plafond quotidien de ${MAX_CANDIDATURES_PAR_JOUR} candidatures atteint, on ne postule pas (score ${score}% quand même bon à revoir manuellement).`);
              candidatureStatut = 'Plafond quotidien atteint';
            } else {
              const easyApplyBtn = page.locator('button:has-text("Candidature simplifiée")').first();
              if (await noyau.visibleSous(easyApplyBtn, 5000)) {
                // Le CV a joindre : le tien, ou un CV écrit pour cette annonce.
                CV_PDF_PATH = await cvCible.cvPourOffre({
                  cle: 'linkedin', config: CONFIG,
                  offre: `${nom}\n${employeur}\n${lieu}\n\n${description}`,
                  regles: noyau.lireRegles(REGLES_PATH),
                  generique: CV_GENERIQUE, poste: nom, employeur, log,
                });
                await easyApplyBtn.click();
                log('  Candidature simplifiée : ouverture du formulaire...');
                noyau.offreEnCours({ Source: 'Linkedin', ID_offre: nextId, 'Lien offre': jobUrl, date_scrap: formatDateHeure(new Date()), TJM: tjm, lieu, nom, Employeur: employeur, score, justification: justification, lettre_motivation: lettreMotivation });
                candidatureStatut = await remplirCandidatureLinkedIn(page, lettreMotivation, id).catch(noyau.aLaMain(logWarn));
                if (candidatureStatut === 'Envoyée') {
                  logTitre(`  >>> CANDIDATURE RÉALISÉE pour le poste : ${nom} <<<`);
                  candidaturesEnvoyeesAujourdhui++;
                  log(`  Candidatures envoyées aujourd'hui : ${candidaturesEnvoyeesAujourdhui}/${MAX_CANDIDATURES_PAR_JOUR}`);
                  // Pause aléatoire (pas de délai fixe) après un envoi réel, pour
                  // ne pas ressembler à un robot : entre 20 et 50 secondes.
                  pauseApresEnvoi = true;   // apres l'ecriture du suivi
                } else {
                  logWarn(`Candidature non finalisée (${candidatureStatut}) pour : ${nom}`);
                  // Peut-etre partie : elle compte dans le plafond, et on n'y touche plus.
                  if (candidatureStatut === 'À vérifier') candidaturesEnvoyeesAujourdhui++;
                  else await abandonnerCandidature(page);
                  await rechargerPageListing(page);
                }
                // Ferme une éventuelle modale restée ouverte
                const closeBtn = page.locator('button[aria-label*="Ignorer"], button[aria-label*="Fermer"]').first();
                if (await closeBtn.isVisible({ timeout: 1000 }).catch(() => false)) {
                  await closeBtn.click().catch(() => {});
                }
              } else {
                log('  Bouton "Candidature simplifiée" introuvable pour cette offre.');
                candidatureStatut = 'Échec';
              }
            }
          }
        } catch (err) {
          logErr(`${err.message}`);
          // Bouton d'envoi deja clique : peut-etre partie, jamais renvoyee seule.
          if (noyau.clicFait(jobUrl) && candidatureStatut !== 'Envoyée') candidatureStatut = 'À vérifier';
          statut = /^(Envoyée|À vérifier)$/.test(candidatureStatut) ? 'OK' : 'KO';
          await rechargerPageListing(page);
        }

        appendRowToCsv({
          Source: 'Linkedin',
          ID_offre: nextId,
          'Lien offre': jobUrl,
          date_scrap: formatDateHeure(new Date()),
          TJM: tjm,
          lieu,
          duree: 'CDI',
          nom,
          Employeur: employeur,
          score,
          justification,
          lettre_motivation: lettreMotivation,
          etat_traitement: statut,
          candidature: candidatureStatut,
        });
        statutParUrl.set(jobUrl, statut);
        if (pauseApresEnvoi) await sleepAleatoire(20000, 50000);

        if (statut === 'OK') nouvelles++;
        else echecs++;

        await sleepAleatoire(1500, 4000);
      }
    }

    logOk(`Terminé : ${nouvelles} OK, ${echecs} KO, ${ignorees} déjà traitées.`);
    prog.bilan();
    noyau.bilanSelecteurs(logWarn);
  } catch (err) {
    logErr('Erreur pendant le script : ' + err.message);
    process.exitCode = 1;   // sinon un passage coupe en route s'affichait « OK »
  } finally {
    noyau.cloturerCsv(CSV_PATH, log);   // le suivi d'abord : une candidature partie doit s'y retrouver
    await context.close().catch(() => {});
    log('Navigateur fermé.');
  }
})();