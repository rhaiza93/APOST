const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const readline = require('readline');
const { chargerConfig, ROOT } = require('../config/config-loader');
const noyau = require('../config/noyau');

// ── Edge (même logique qu'Indeed) ─────────────────────────────────────────────
// Playwright ouvre Edge sur un profil temporaire qu'il cree lui-meme
// (launchPersistentContext('')) : rien n'exige que l'Edge de l'utilisateur soit
// ferme. Ce robot appelait pourtant « taskkill /F /IM msedge.exe », qui ne fait
// pas la difference entre une fenetre de navigation et l'Edge pilote par un
// autre robot. Deux robots lances a la suite, et le premier perdait son
// navigateur en pleine course : France Travail est mort dix-neuf secondes apres
// son demarrage, pendant la saisie de son code de securite.

const CONFIG = chargerConfig();

const MODE_DEBUG = 0; // Mets à 1 pour attendre un appui sur Entrée entre chaque offre traitée

const AUTH_PATH = path.join(ROOT, 'config', 'auth.json');
// Profil Edge PERSISTANT : les cookies restent sur le disque entre les runs.
// L'utilisateur se connecte UNE fois (LinkedIn inclus) dans la fenetre, et
// l'OAuth FreeWork repasse ensuite sans que LinkedIn redemande une verification
// de securite — ce qu'il fait systematiquement quand il voit un profil neuf,
// et que l'automatisation ne peut pas franchir. Chaque robot a son dossier pour
// eviter que deux Edge verrouillent le meme profil s'ils tournent en parallele.
const PROFIL_DIR = path.join(ROOT, 'profils', 'freework');
try { fs.mkdirSync(PROFIL_DIR, { recursive: true }); } catch (_) { /* dossier deja la */ }
const CSV_PATH = path.join(ROOT, CONFIG.fichiers.csv);
const REGLES_PATH = path.join(ROOT, CONFIG.fichiers.regles);
const CSV_HEADERS = ['Source', 'ID_offre', 'Lien offre', 'date_scrap', 'TJM', 'lieu', 'duree', 'nom', 'Employeur', 'score', 'justification', 'lettre_motivation', 'etat_traitement', 'candidature'];
// Jusqu'a trois recherches enregistrees, parcourues dans le meme passage.
const FW = CONFIG.freework || {};
const URLS = noyau.urlsPlateforme(CONFIG, 'freework', 'FreeWork');
// L'URL enregistree peut deja porter des filtres (?query=...) ou non : on
// choisit le bon separateur au lieu de coller « &page= » a l'aveugle.
// Une URL collee depuis la page 2 porte deja « page=2 » : on REMPLACE le
// parametre au lieu d'en ajouter un second (« page=2&page=3 »).
// Remplacement textuel : URL.searchParams reencoderait « ~ » et « , » des filtres.
const urlPage = (base, n) => {
  if (/[?&]page=\d+/.test(base)) return base.replace(/([?&]page=)\d+/, '$1' + n);
  return base + (base.includes('?') ? '&' : '?') + 'page=' + n;
};

// --- Nombre de pages d'une recherche ---
// Le HTML renvoye par le serveur ne contient QUE les boutons « Precedent »
// (data-page=0) et « Suivant » : les boutons numerotes 1..N n'apparaissent
// qu'apres hydratation cote client. Lire data-page trop tot renvoyait 1 et le
// scraping s'arretait a la premiere page. On attend donc explicitement un
// bouton numerote, et si l'hydratation traine on retombe sur un calcul a
// partir du total d'annonces, present lui des le HTML serveur.
// --- Bascule « Voir toutes les offres » ---
// Depuis que Free-Work a active les offres recommandees, un compte CONNECTE qui
// ouvre /jobs?filtres... ne voit PAS ses resultats : la page affiche « Offres
// recommandees ... selectionnees selon votre profil » et les filtres de l'URL
// sont ignores. Un bouton « Voir toutes les offres » bascule vers la vraie
// recherche ; il n'a pas de href et ne modifie pas l'URL, donc aucun parametre
// ne peut le remplacer : il faut le cliquer apres CHAQUE chargement. Le clic
// conserve le &page=N en cours.
async function afficherToutesLesOffres(page) {
  const bouton = page.locator('button:has-text("Voir toutes les offres")').first();
  if (!(await bouton.count())) return false;
  await bouton.click().catch(() => {});
  await page
    .locator('button[data-page]')
    .filter({ hasText: /^\d+$/ })
    .first()
    .waitFor({ state: 'attached', timeout: 15000 })
    .catch(() => {});
  await page.waitForTimeout(800);
  return true;
}

// Liens d'annonces de la page, hors bandeau defilant du header : ce bandeau
// contient une dizaine d'offres sans rapport avec la recherche, qui etaient
// jusqu'ici traitees comme des resultats.
function liensOffres(page) {
  return page.locator('a[href*="/job-mission/"]').evaluateAll((els) =>
    [...new Set(
      els
        .filter((el) => !el.closest('#header-marquee') && !el.closest('fw-marquee'))
        .map((el) => el.getAttribute('href'))
        .filter(Boolean)
        .map((href) => (/^https?:\/\//.test(href) ? href : `https://www.free-work.com${href.startsWith('/') ? '' : '/'}${href}`))
    )]
  );
}

async function compterPages(page) {
  const boutonsNumerotes = page.locator('button[data-page]').filter({ hasText: /^\d+$/ });
  await boutonsNumerotes
    .first()
    .waitFor({ state: 'attached', timeout: 15000 })
    .catch(() => {});
  const parBoutons = await boutonsNumerotes
    .evaluateAll((els) => {
      const valeurs = els
        .map((el) => parseInt(el.getAttribute('data-page'), 10))
        .filter((n) => !isNaN(n));
      return valeurs.length ? Math.max(...valeurs) : 0;
    })
    .catch(() => 0);
  if (parBoutons > 0) return parBoutons;

  // Repli : « Votre recherche renvoie 199 resultats » / nombre de cartes de la page.
  const total = await page
    .evaluate(() => {
      const m = document.body.innerText.match(/([\d\s  ]+)r[ée]sultats?/i);
      return m ? parseInt(m[1].replace(/\D/g, ''), 10) : 0;
    })
    .catch(() => 0);
  const parPage = await liensOffres(page)
    .then((l) => l.length)
    .catch(() => 0);
  if (total > 0 && parPage > 0) {
    const estime = Math.ceil(total / parPage);
    log(`  (pagination non hydratee : ${estime} page(s) estimee(s) depuis ${total} annonces / ${parPage} par page)`);
    return estime;
  }

  log('  (impossible de determiner la pagination : une seule page sera parcourue)');
  return 1;
}

// --- Configuration Gemini ---

// --- Configuration Groq (essayé en premier) ---

// --- Configuration Mistral (dernier recours) ---

const SCORE_THRESHOLD_LETTRE = Number(CONFIG.freework.scoreThresholdLettre) || 70;   // vide : jamais « tout passe »

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// --- Mode debug : pause sur Entrée entre chaque offre ---
const rlDebug = MODE_DEBUG === 1 ? readline.createInterface({ input: process.stdin, output: process.stdout }) : null;
function attendreEntree(message) {
  if (MODE_DEBUG !== 1) return Promise.resolve();
  return new Promise((resolve) => rlDebug.question(message, () => resolve()));
}

// --- Couleurs ANSI pour la console ---
// -- Journal --------------------------------------------------------------
// Mise en forme commune a tous les robots (noyau.creerJournal). Ce robot
// ecrivait en console.log nu : ni horodatage, ni niveau, donc aucun moyen de
// reperer un avertissement dans le flot.
const C = noyau.COULEURS;
const { log, logOk, logWarn, logErr, logTitre, logDetail } = noyau.creerJournal('FreeWork');

// Quand FreeWork exige un profil plus complet, l'exigence vaut pour TOUTES les
// offres : inutile d'ouvrir cent fois la meme boite pour lire cent fois le meme
// message. On le dit une fois, puis on se contente de noter les offres.
let PROFIL_INCOMPLET = false;
// Meme code couleur que les autres robots pour un score sur 100.
function couleurScore(score) {
  const n = Number(score) || 0;
  if (n >= SCORE_THRESHOLD_LETTRE) return C.vert + C.gras + n + '%' + C.reset;
  if (n >= 50) return C.jaune + n + '%' + C.reset;
  return C.rouge + n + '%' + C.reset;
}

// --- Gestion du CSV (délimiteur ";") ---
function csvEscape(value) {
  const str = (value === undefined || value === null) ? '' : String(value);
  if (str.includes('"') || str.includes(';') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

// Parse le CONTENU COMPLET d'un fichier CSV (pas ligne par ligne), en respectant
// les champs entre guillemets qui peuvent contenir des retours à la ligne
// (ex: lettre de motivation multi-paragraphes). Un simple split par \n casserait
// ces champs et désalignerait toutes les colonnes du reste du fichier.
function parseCsvContent(content) {
  const rows = [];
  let row = [];
  let field = '';
  let dansGuillemets = false;

  for (let i = 0; i < content.length; i++) {
    const c = content[i];
    if (dansGuillemets) {
      if (c === '"' && content[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') {
        dansGuillemets = false;
      } else {
        field += c;
      }
    } else if (c === '"') {
      dansGuillemets = true;
    } else if (c === ';') {
      row.push(field);
      field = '';
    } else if (c === '\r') {
      // ignoré, la fin de ligne est gérée sur \n
    } else if (c === '\n') {
      row.push(field);
      field = '';
      rows.push(row);
      row = [];
    } else {
      field += c;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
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
    if (cols.length < CSV_HEADERS.length) continue; // ligne vide/incomplète en fin de fichier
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

// --- Ouvre un nouvel onglet avec une tentative de retry en cas d'échec transitoire ---
// Etat de session FreeWork, en trois reponses.
// Le site pose lui-meme html[data-auth-ready="1"] quand son en-tete est hydrate
// et l'authentification resolue : c'est LE signal a attendre. Sans lui, le lien
// « Connexion » peut etre absent simplement parce que la page n'est pas encore
// rendue — et c'est ce qui faisait conclure « connecte » 196 ms apres avoir
// soumis les identifiants LinkedIn, alors que l'aller-retour OAuth n'etait meme
// pas commence. Le robot parcourait ensuite toutes les offres deconnecte.
async function etatSessionFreeWork(page) {
  let url = '';
  try { url = page.url(); } catch (e) { return 'indetermine'; }
  if (!url || /^about:|^chrome-error:/.test(url)) return 'indetermine';
  // En plein aller-retour OAuth : rien a conclure ici.
  if (/linkedin\.com|\/oauth|\/auth\//i.test(url)) return 'indetermine';

  const pret = await page.locator('html[data-auth-ready="1"]').count().catch(() => 0);
  if (!pret) return 'indetermine';

  // A partir d'ici l'en-tete est fiable : le lien « Connexion » dit la verite.
  const login = await page.locator('a[href="/fr/login"], a[href="/fr/register"]')
    .first().isVisible({ timeout: 1500 }).catch(() => false);
  return login ? 'deconnecte' : 'connecte';
}

// Attend un verdict ferme. « indetermine » jusqu'au bout ne vaut jamais
// « connecte » : sans preuve on refait la connexion, ce qui est recuperable.
//
// Combien de temps attendre avant de croire un « deconnecte ».
// data-auth-ready="1" est pose AVANT que Nuxt ait resolu la session cote
// client : pendant ces quelques secondes le lien « Connexion » est encore
// affiche alors que la session est parfaitement valide. Mesure precedente :
// lien encore visible a t+2 s, disparu a t+7 s, avec 55 cookies restaures.
// Or le verdict « deconnecte » etait accepte des le 3e sondage, soit 3 s —
// exactement dans la fenetre ou ce lien ne prouve rien.
// Releve du 08/10/2026 : « Non connecte » prononce 7 s apres la restauration
// de 57 cookies, puis, apres l'aller-retour LinkedIn, un second verdict tombe
// 4 s seulement apres l'envoi des identifiants. Les deux etaient trop tot, et
// le robot est reparti dans un tunnel LinkedIn pour rien — ce qui se paie en
// verifications LinkedIn, pas seulement en secondes.
const MS_AVANT_VERDICT_FREEWORK = 9000;

async function attendreSessionFreeWork(page, tentatives = 10, delaiMs = 1500) {
  const depart = Date.now();
  let deconnexionsDeSuite = 0;
  for (let i = 0; i < tentatives; i++) {
    const etat = await etatSessionFreeWork(page);
    if (etat === 'connecte') {
      if (i > 0) log(`  Session FreeWork confirmee apres ${i + 1} sondage(s).`);
      return true;
    }
    // Une lecture isolee ne decide plus : il faut deux « deconnecte » de suite
    // ET que la fenetre de bascule soit passee.
    deconnexionsDeSuite = etat === 'deconnecte' ? deconnexionsDeSuite + 1 : 0;
    if (deconnexionsDeSuite >= 2 && Date.now() - depart >= MS_AVANT_VERDICT_FREEWORK) {
      return false;
    }
    await sleep(delaiMs);
  }
  return false;
}

async function ouvrirNouvelOnglet(context) {
  try {
    return await context.newPage();
  } catch (err) {
    logWarn(`  Échec d'ouverture d'onglet, nouvelle tentative dans 2s... (${err.message})`);
    await sleep(2000);
    return await context.newPage();
  }
}

function formatDateHeure(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

// --- Extraction des infos d'une page d'annonce ---
async function extractJobInfo(jobPage) {
  const titre = await jobPage.locator('h1').first().innerText().catch(() => '');

  const sidebarTexts = await jobPage
    .locator('div.grid span.w-full.text-sm.line-clamp-2')
    .allInnerTexts()
    .catch(() => []);

  let tjm = '';
  let duree = '';
  let lieu = '';

  for (const raw of sidebarTexts) {
    const t = raw.replace(/\s+/g, ' ').trim();
    if (!t) continue;

    // TJM : segment contenant le marqueur "⁄j" (ex: "400-550 €⁄j" ou combiné avec le salaire annuel)
    if (t.includes('⁄j') || /€\s*\/\s*j/.test(t)) {
      const segments = t.split(',').map((s) => s.trim());
      const jourSegment = segments.find((s) => s.includes('⁄j') || /€\s*\/\s*j/.test(s));
      if (jourSegment) tjm = jourSegment;
      continue;
    }

    // Durée de la mission : "X mois" / "X ans" mais PAS la ligne d'expérience
    if (/^\d+\s*(mois|ans?)\b/i.test(t) && !/expérience/i.test(t)) {
      duree = t;
      continue;
    }
  }

  // Lieu : dernière entrée de la liste (place fixe dans le template du site)
  if (sidebarTexts.length > 0) {
    lieu = sidebarTexts[sidebarTexts.length - 1].replace(/\s+/g, ' ').trim();
  }

  const nom = titre
    .replace(/^Mission freelance\s*/i, '')
    .replace(/^Offre d'emploi\s*/i, '')
    .trim();

  // Nom de l'employeur : <p class="font-semibold text-sm"> dans l'en-tête de l'offre
  const employeur = await jobPage
    .locator('div.text-white.w-full > p.font-semibold.text-sm')
    .first()
    .innerText()
    .catch(() => '');

  // Description complète : tous les blocs "html-renderer prose-content"
  // (mission, profil recherché, environnement de travail)
  const description = await jobPage
    .locator('.html-renderer.prose-content')
    .allInnerTexts()
    .then((arr) => arr.join('\n\n'))
    .catch(() => '');

  return { nom, tjm, lieu, duree, employeur: employeur.trim(), description };
}

// --- Construit le prompt commun aux 3 fournisseurs IA ---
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
Applique STRICTEMENT le barème ci-dessus (y compris les exclusions automatiques).
Réponds UNIQUEMENT avec un objet JSON valide (rien d'autre, pas de \`\`\`), de la forme exacte :
{
  "score": <entier entre 0 et 100>,
  "decision": "<court label reprenant le seuil correspondant, ex: 'Ça se tente' ou 'Déconseillé'>",
  "justification": "<2 à 4 phrases expliquant le score selon le barème : points forts, points faibles, éventuelles exclusions appliquées>",
  "lettre_motivation": "<UNIQUEMENT si score >= ${SCORE_THRESHOLD_LETTRE} : une lettre de motivation courte (100-150 mots), en français, qui sonne comme écrite par un vrai humain pressé et sincère, PAS comme une lettre générée par IA. INTERDICTION ABSOLUE D'INVENTER : n'affirme aucun diplôme, certification, formation, titre, année d'expérience, employeur, outil ni chiffre qui ne figure pas EXPLICITEMENT dans le CV du candidat ; appuie-toi UNIQUEMENT sur des faits réellement présents dans le CV. Dans le doute, reste vague plutôt que d'inventer.\n\nINTERDICTIONS STRICTES (ce sont des tics d'IA immédiatement reconnaissables, à éviter ABSOLUMENT) :\n- N'ouvre JAMAIS par 'Votre recherche d'un/de X résonne avec/correspond à mon parcours' ou toute variante ('correspond parfaitement', 'résonne particulièrement').\n- Ne termine JAMAIS par 'Je serais ravi d'échanger sur la manière dont mon expertise/profil pourrait contribuer à...' ou une formule proche.\n- Évite les formules creuses type 'mon profil hybride', 'vision à la fois technique et stratégique', 'rigueur et pragmatisme', 'approche pragmatique', 'donner du sens', 'être force de proposition'.\n- N'aligne pas 3-4 certifications/référentiels à la suite juste pour caser des mots-clés (ex: 'ISO 27001, NIS2, RGPD, ANSSI' collés) : intègre au plus 1-2 éléments concrets par phrase, dans une vraie phrase qui raconte un fait.\n- Ne construis pas systématiquement 3 paragraphes de taille égale avec la même architecture (accroche générique / expérience / formule de politesse). Varie.\n\nCE QU'IL FAUT FAIRE À LA PLACE :\n- Commence directement par un fait concret et spécifique (un résultat chiffré, une situation vécue, une phrase sur ce qui a attiré l'attention dans CETTE offre précise), jamais par une généralité sur le poste.\n- Écris comme on écrit un vrai message à quelqu'un : phrases de longueur inégale, ton direct, pas de symétrie parfaite entre les paragraphes.\n- Mentionne 1 ou 2 détails vraiment spécifiques à l'offre (un mot, un outil, un contexte cité dans la description) pour montrer une lecture attentive, plutôt que de reformuler l'offre en général.\n- Varie systématiquement l'ouverture et la formule de fin d'une lettre à l'autre (ne réutilise jamais la même structure de phrase deux fois).\n- Termine simplement, sans formule ampoulée : une phrase courte suffit, pas de tirade sur l'envie d'échanger.\n\nStructure en 2-3 courts paragraphes séparés par de vrais retours à la ligne (\\n\\n). N'utilise JAMAIS de tirets doubles ou cadratins (pas de --, pas de —). Sinon (score < ${SCORE_THRESHOLD_LETTRE}) laisse une chaîne vide.>"
}`;
}

// Extrait un JSON même si le modèle l'a entouré de ```json ... ``` ou de texte parasite
function parseJsonSouple(text) {
  // Delegue au parseur tolerant du noyau : backticks, phrase d'introduction,
  // retour a la ligne brut dans une chaine, virgule finale, JSON tronque.
  // Contrat inchange : on leve une exception si rien n'est exploitable, donc
  // les try/catch existants continuent de fonctionner a l'identique.
  const parsed = noyau.parseJsonIA(text);
  if (!parsed) throw new Error('Reponse IA illisible : ' + String(text || '').slice(0, 160));
  return parsed;
}

// Résume une erreur API en un message court plutôt que le JSON complet

// --- Fournisseur 1 : Gemini Flash (gratuit) ---
async function scorerOffre(info) {
  // Un seul point d'entree : le noyau essaie Mistral, puis Groq, puis Gemini,
  // en retentant chacun une fois si l'echec est passager (quota, 5xx, reseau).
  const brut = await noyau.appelIA(construirePrompt(info), { ia: CONFIG.ia, log: log });
  return parseJsonSouple(brut);
}

// Bilan de fin de passage. Les premieres lignes repondent a la seule question
// qu'on se pose en revenant : qu'est-ce qui est parti, qu'est-ce qui attend,
// qu'est-ce qui a ete laisse de cote. Les lignes qui valent zero ne s'affichent
// pas — un bilan ne doit pas se lire comme un formulaire.
//
// Declaree ici, et non dans le try du programme principal. Elle y etait, et le
// finally qui l'appelle s'executait parfois avant que la declaration ait ete
// atteinte : une connexion refusee partait directement au finally, ou la
// liaison valait encore undefined. Le passage se terminait alors sur
// « afficherBilan is not a function » — une erreur de plus par-dessus la vraie,
// qui etait l'echec de connexion.
// Une fonction appelee depuis un finally doit vivre hors du try qu'il garde.
function afficherBilan(b) {
  const total = b.envoyees + b.aVerifier + b.echecCandidature + b.sousSeuil
    + b.profilIncomplet + b.ignorees + b.illisibles;
  log('');
  logTitre('──────── Bilan du passage ────────');
  logOk(`  ${b.envoyees} candidature(s) envoyée(s)`);
  if (b.aVerifier) logWarn(`  ${b.aVerifier} à vérifier sur free-work.com (envoi non confirmé)`);
  if (b.echecCandidature) logWarn(`  ${b.echecCandidature} candidature(s) en échec`);
  log(`  ${b.sousSeuil} offre(s) sous le seuil — rien tenté`);
  if (b.profilIncomplet) logWarn(`  ${b.profilIncomplet} bloquée(s) : FreeWork réclame un profil plus complet`);
  log(`  ${b.ignorees} déjà traitée(s), ignorée(s)`);
  if (b.illisibles) logWarn(`  ${b.illisibles} offre(s) illisible(s) (404, page cassée, IA muette)`);
  if (b.pagesRatees) logWarn(`  ${b.pagesRatees} page(s) de résultats injoignable(s)`);
  log(`  ─── ${total} offre(s) vue(s) au total`);
}

// Connexion par e-mail et mot de passe FreeWork.
//
// Les identifiants etaient renseignes dans Reglages > Comptes depuis le
// debut, et le robot ne les utilisait jamais : il n'en lisait que les URL de
// recherche, et passait systematiquement par LinkedIn. Or le tunnel OAuth est
// le chemin le plus fragile de tout ce robot — trois fenetres, un site tiers,
// et LinkedIn qui demande une verification des qu'il voit un navigateur
// inconnu, ce qui est le cas a chaque passage puisque le profil est
// temporaire.
// La page /fr/login porte pourtant un formulaire ordinaire. On l'essaie
// d'abord ; LinkedIn ne sert plus que de repli.
async function connexionDirecteFreeWork(page) {
  if (!FW.email || !FW.password) return false;

  await page.goto('https://www.free-work.com/fr/login', { waitUntil: 'domcontentloaded' })
    .catch(() => {});
  // Hydratation : un champ rendu cote serveur accepte la frappe, mais le
  // formulaire Vue qui la lit n'est pas encore en place.
  await page.waitForSelector('html[data-app-ready="1"]', { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(700);

  for (const sel of ['.cm__btn:has-text("Tout refuser")', 'button:has-text("Tout refuser")',
    '.cm__btn:has-text("Tout accepter")', 'button:has-text("Accepter")']) {
    const b = page.locator(sel).first();
    if (await b.isVisible({ timeout: 1000 }).catch(() => false)) {
      await b.click({ timeout: 3000 }).catch(() => {});
      await page.waitForTimeout(500);
      break;
    }
  }

  const champMail = page.locator('input[type="email"], input[name="email"], input[autocomplete="email"]').first();
  const champPass = page.locator('input[type="password"]').first();
  if (!(await champMail.isVisible({ timeout: 6000 }).catch(() => false))
      || !(await champPass.isVisible({ timeout: 4000 }).catch(() => false))) {
    logWarn('  Formulaire e-mail / mot de passe introuvable sur /fr/login.');
    return false;
  }

  // Vider avant de taper : le gestionnaire du navigateur preremplit, et un
  // identifiant concatene echoue sans dire pourquoi.
  await champMail.fill('').catch(() => {});
  await champMail.fill(FW.email).catch(() => {});
  await page.waitForTimeout(250);
  await champPass.fill('').catch(() => {});
  await champPass.fill(FW.password).catch(() => {});
  await page.waitForTimeout(250);

  log('Connexion FreeWork par e-mail et mot de passe…');
  const envoi = page.locator('button[type="submit"]:has-text("Se connecter"), button[type="submit"].btn--primary').first();
  if (await envoi.isVisible({ timeout: 3000 }).catch(() => false)) {
    await envoi.click({ timeout: 6000 }).catch(() => {});
  } else {
    await champPass.press('Enter').catch(() => {});
  }

  await page.waitForLoadState('domcontentloaded', { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(1500);

  // Une erreur affichee vaut mieux qu'une attente : on la lit avant de sonder.
  const erreur = await page.locator('[role="alert"], .alert, .form-error, .input-error, .text-error')
    .first().innerText({ timeout: 1500 }).catch(() => '');
  if (erreur && erreur.trim()) {
    logWarn('  FreeWork : ' + erreur.replace(/\s+/g, ' ').trim().slice(0, 140));
  }

  await page.goto('https://www.free-work.com/fr/tech-it', { waitUntil: 'domcontentloaded', timeout: 30000 })
    .catch(() => {});
  const ok = await attendreSessionFreeWork(page, 10);
  if (ok) logOk('Connexion FreeWork reussie (e-mail / mot de passe).');
  else logWarn('  Connexion par mot de passe non confirmee : on tente LinkedIn.');
  return ok;
}

// Ouvre l'etape LinkedIn depuis la page de connexion FreeWork.
//
// Releve du 08/10/2026, en inspectant le bundle du site (_nuxt/D39qfy4F.js) :
//   function y(e) {
//     if (window.ontouchstart !== void 0) window.location.href = e;
//     else window.open(e, "", "toolbar=no, menubar=no, width=600, height=700");
//   }
// FreeWork ouvre donc une POPUP sur un poste sans tactile, et navigue DANS LE
// MEME ONGLET des que le navigateur expose ontouchstart. Le robot, lui,
// n'attendait qu'un evenement « page » : sur une machine tactile il patientait
// quinze secondes pour une fenetre qui n'arrivait jamais, et le passage
// mourait sur « waitForEvent: Timeout 15000ms exceeded ». On accepte
// desormais les deux chemins.
//
// Et surtout : le bouton etait clique des qu'il etait VISIBLE. Or il est rendu
// cote serveur, donc visible avant que Nuxt ait attache son gestionnaire. Le
// clic tombait alors dans le vide — ni popup, ni navigation, aucune erreur non
// plus, puisque le clic lui-meme reussit. Le site pose data-app-ready="1"
// quand son application est montee : c'est ce marqueur qu'il faut attendre,
// pas un pixel a l'ecran.
async function ouvrirEtapeLinkedIn(page, context) {
  await page.goto('https://www.free-work.com/fr/login', { waitUntil: 'domcontentloaded' })
    .catch(() => {});

  // Hydratation : sans elle le bouton est un decor.
  const monte = await page.waitForSelector('html[data-app-ready="1"]', { timeout: 20000 })
    .then(() => true).catch(() => false);
  if (!monte) logWarn('  FreeWork : application non montee apres 20 s, on tente quand meme.');
  await page.waitForTimeout(800);

  // Le bandeau de consentement se represente sur chaque page. Il ne masque pas
  // le bouton, mais on prefere le refuser : le robot n'a besoin que de la
  // session de connexion. Les libelles reels sont « Tout refuser » / « Tout
  // accepter », sur des boutons .cm__btn.
  for (const sel of ['.cm__btn:has-text("Tout refuser")', 'button:has-text("Tout refuser")',
    '.cm__btn:has-text("Tout accepter")', 'button:has-text("Accepter")']) {
    const b = page.locator(sel).first();
    if (await b.isVisible({ timeout: 1200 }).catch(() => false)) {
      await b.click({ timeout: 3000 }).catch(() => {});
      await page.waitForTimeout(600);
      break;
    }
  }

  const bouton = page.locator('button:has-text("Se connecter avec LinkedIn")').first();
  if (!(await bouton.isVisible({ timeout: 10000 }).catch(() => false))) {
    logWarn('  Bouton « Se connecter avec LinkedIn » introuvable sur /fr/login.');
    const vu = await noyau.decrirePage(page);
    if (vu) logWarn(`  Boutons vus : ${vu.boutons.join(' | ') || 'aucun'}`);
    return null;
  }

  // Deux essais : un clic avale par une hydratation en retard ne doit pas
  // condamner le passage.
  for (let essai = 1; essai <= 2; essai++) {
    const popup = context.waitForEvent('page', { timeout: 12000 }).catch(() => null);
    const surPlace = page.waitForURL(/linkedin\.com/i, { timeout: 12000 })
      .then(() => 'surPlace').catch(() => null);

    await bouton.click({ timeout: 8000 }).catch(() => {});

    const issue = await Promise.race([
      popup,
      surPlace,
      new Promise((r) => setTimeout(() => r(null), 13000)),
    ]);

    if (issue === 'surPlace') {
      log('  LinkedIn s\'ouvre dans le meme onglet.');
      return page;
    }
    if (issue) {
      log('  LinkedIn s\'ouvre dans une fenetre dediee.');
      return issue;
    }
    if (essai === 1) {
      logWarn('  Le clic LinkedIn n\'a rien ouvert : hydratation en retard, nouvelle tentative…');
      await page.waitForTimeout(2500);
    }
  }

  logWarn('  Le clic sur « Se connecter avec LinkedIn » n\'ouvre ni fenetre ni navigation.');
  logWarn('  Connecte-toi une fois a la main dans la fenetre Edge, puis relance : la');
  logWarn('  session sera reprise depuis auth.json.');
  return null;
}

(async () => {
  // ── Lancement d'Edge sur un profil PERSISTANT (channel natif) ──
  await new Promise(r => setTimeout(r, 1500));

  let context = null;
  try {
    const opts = {
      headless: false,
      channel: 'msedge',
      args: ['--disable-blink-features=AutomationControlled', '--start-maximized', '--no-first-run'],
      ignoreDefaultArgs: ['--enable-automation'],
      viewport: null, locale: 'fr-FR', timezoneId: 'Europe/Paris',
    };
    context = await chromium.launchPersistentContext(PROFIL_DIR, opts);
    logOk('  Edge lancé (channel msedge, profil persistant).');
  } catch (err) {
    logWarn(`  Edge channel: ${err.message} → Chromium standard`);
    const opts2 = {
      headless: false,
      args: ['--disable-blink-features=AutomationControlled', '--start-maximized'],
      ignoreDefaultArgs: ['--enable-automation'],
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      viewport: { width: 1366, height: 768 }, locale: 'fr-FR', timezoneId: 'Europe/Paris',
    };
    context = await chromium.launchPersistentContext(PROFIL_DIR, opts2);
  }
  // storageState est ignore par launchPersistentContext : on rejoue la session a la main.
  await noyau.injecterSession(context, AUTH_PATH, log);

  // ── Promo partenaire « Freedom Portage » ────────────────────────────────────
  // FreeWork ouvre cette modale sur n'importe quelle page (liste ou fiche) et a
  // n'importe quel moment : c'est un minuteur du site, pas un evenement du
  // chargement. Son fond plein ecran recouvre la page, si bien qu'elle bloque
  // aussi bien le clic sur « Postuler » que les liens d'annonces. La chercher
  // une fois apres chaque goto la ratait chaque fois qu'elle arrivait ensuite.
  // La surveillance est posee sur le CONTEXTE : elle vaut pour les cinq onglets
  // de travail comme pour celui-ci, et est rejouee a chaque navigation.
  // `protege` est vital : le formulaire de candidature est lui aussi une modale
  // plein ecran, le fermer par erreur annulerait la candidature en cours.
  await noyau.fermerModalesEnContinu(context, {
    motifs: [
      'Free-?Workers',
      'Freedom Portage',
      'Ne plus afficher',
      "accepte d'.tre contact",
    ],
    protege: '#job-application-message',
    log: logDetail,
  });
  const page = context.pages()[0] || await context.newPage();

  const { statutParUrl, candidatureParUrl, maxId } = readExistingCsv();
  let nextId = maxId;

  // Le bilan compte l'ISSUE de chaque offre, pas le simple fait de l'avoir lue :
  // « nouvelles » disait seulement que la fiche avait ete analysee, si bien
  // qu'une offre notee 12 % et une candidature partie y pesaient pareil.
  // Declare AVANT le try, parce que c'est le finally qui l'affiche — un passage
  // interrompu par une exception doit quand meme dire ce qu'il a fait.
  const bilan = {
    envoyees: 0,          // candidature réellement partie
    aVerifier: 0,         // boîte refermée sans message de confirmation
    echecCandidature: 0,  // tentative d'envoi, pas aboutie
    sousSeuil: 0,         // score insuffisant : rien tenté
    profilIncomplet: 0,   // FreeWork exige un profil plus complet
    ignorees: 0,          // déjà traitées (ce passage ou un précédent)
    illisibles: 0,        // fiche non lue : 404, IA muette, page cassée
    pagesRatees: 0,       // page de résultats injoignable
  };
  // Meme raison : le finally affiche aussi la duree du passage. Plusieurs
  // onglets travaillent en parallele, la moyenne est donc celle de l'horloge
  // murale — c'est elle qui dit quand le passage finira.
  const prog = noyau.creerProgression({ log, logTitre, logDetail });

  try {
    // --- Connexion (si pas déjà connecté via auth.json) ---
    await page.goto('https://www.free-work.com/fr/tech-it', { waitUntil: 'domcontentloaded' });

    // Le header est re-rendu quand Nuxt s'hydrate : tant que ce marqueur n'est
    // pas pose, tester la visibilite du lien « Connexion » n'a pas de sens.
    await page.waitForSelector('html[data-auth-ready="1"]', { timeout: 10000 }).catch(() => {});

    const cookieButton = page.locator('button:has-text("Accepter")');
    if (await cookieButton.first().isVisible({ timeout: 5000 }).catch(() => false)) {
      await cookieButton.first().click();
      log('Bannière de cookies fermée.');
    }

    // Si on n'est pas déjà connecté, on passe par LinkedIn.
    // On NE clique PAS le lien « Connexion » : il existe en trois exemplaires
    // (nav desktop, nav mobile, tiroir) et l'hydratation les remplace, si bien
    // que le clic partait parfois dans un noeud detache => aucune navigation et
    // timeout sur waitForURL. Un goto direct est deterministe.
    const loginLink = page.locator('a[href="/fr/login"]');

    // Le lien « Connexion » reste affiche quelques secondes apres l'hydratation,
    // le temps que Nuxt resolve la session cote client : data-auth-ready="1" est
    // pose AVANT ce verdict. Le lire une seule fois faisait donc conclure « non
    // connecte » sur une session parfaitement valide (mesure : lien encore
    // visible a t+2 s, disparu a t+7 s, avec 55 cookies restaures), et le robot
    // repartait dans un tunnel LinkedIn deja fait.
    // On laisse la page se stabiliser avant de trancher. Une session absente,
    // elle, ne fera jamais disparaitre ce lien.
    // Verdict initial : on attend que le site ait resolu son authentification
    // (data-auth-ready) avant de lire le lien « Connexion ».
    const connecte = await attendreSessionFreeWork(page, 8);

    let identifie = connecte;

    // Le chemin le plus simple d'abord. LinkedIn reste disponible, mais il
    // n'est plus la seule porte.
    if (!identifie) {
      log('Non connecté.');
      identifie = await connexionDirecteFreeWork(page);
    }

    if (!identifie) {
      log('Passage par LinkedIn...');
      const linkedinPage = await ouvrirEtapeLinkedIn(page, context);
      if (!linkedinPage) {
        throw new Error('Connexion FreeWork impossible : l\'etape LinkedIn ne s\'ouvre pas.');
      }
      const popupLinkedIn = linkedinPage !== page;

      try {
        await linkedinPage.waitForLoadState('domcontentloaded', { timeout: 15000 });

        const emailInput = linkedinPage.locator('input#username');
        await emailInput.waitFor({ state: 'visible', timeout: 8000 });
        await emailInput.fill(CONFIG.linkedin.email);

        const passwordInput = linkedinPage.locator('input#password');
        await passwordInput.waitFor({ state: 'visible', timeout: 8000 });
        await passwordInput.fill(CONFIG.linkedin.password);
        await passwordInput.press('Enter');
        log('Identifiants LinkedIn soumis.');

        // Attendre la fermeture n'a de sens que si LinkedIn a sa propre
        // fenetre. Sur place, c'est le retour vers free-work.com qu'on guette.
        if (popupLinkedIn) {
          await Promise.race([
            linkedinPage.waitForEvent('close', { timeout: 8000 }),
            linkedinPage.waitForTimeout(8000),
          ]).catch(() => {});
        } else {
          await page.waitForURL(/free-work\.com/i, { timeout: 20000 }).catch(() => {});
        }
      } catch (linkedinErr) {
        log('Popup LinkedIn déjà authentifiée (session active), connexion automatique.');
      }

      await page.waitForLoadState('domcontentloaded', { timeout: 10000 }).catch(() => {});

      // Rechargement explicite avant de juger. La fenetre LinkedIn se ferme en
      // quelques centaines de millisecondes, et waitForLoadState rend alors la
      // main sur la page D'AVANT, jamais renavigee : le robot lisait un en-tete
      // perime. Un rechargement rejoue la requete avec le cookie de session qui
      // vient d'etre pose, et donne une reponse qui fait autorite.
      await page.goto('https://www.free-work.com/fr/tech-it',
        { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
      await page.waitForSelector('html[data-auth-ready="1"]', { timeout: 15000 }).catch(() => {});

      // Apres l'aller-retour LinkedIn : c'est ICI que le robot concluait
      // « connecte » 196 ms apres avoir soumis les identifiants, sur une page
      // encore vide. On attend desormais une vraie preuve.
      const revenu = await attendreSessionFreeWork(page, 12);

      if (!revenu) {
        logWarn('ATTENTION : la connexion ne semble pas avoir abouti (lien "Connexion" toujours visible).');
        log('Nouvelle tentative...');
        const retryPopup = await ouvrirEtapeLinkedIn(page, context);
        if (retryPopup) {
          await retryPopup.waitForLoadState('domcontentloaded', { timeout: 15000 }).catch(() => {});
          if (retryPopup !== page) {
            await Promise.race([
              retryPopup.waitForEvent('close', { timeout: 10000 }),
              retryPopup.waitForTimeout(10000),
            ]).catch(() => {});
          } else {
            await page.waitForURL(/free-work\.com/i, { timeout: 20000 }).catch(() => {});
          }
        }
        await page.waitForLoadState('domcontentloaded', { timeout: 10000 }).catch(() => {});
        await page.waitForTimeout(2000);

        let revenuApresRetry = await attendreSessionFreeWork(page, 10);
        if (!revenuApresRetry) {
          // Profil PERSISTANT : plutot que d'abandonner, on laisse l'utilisateur
          // se connecter A LA MAIN dans la fenetre Edge — LinkedIn compris, avec
          // sa verification de securite que l'automatisation ne peut pas franchir
          // sur un profil que LinkedIn ne reconnait pas. Des qu'une session
          // valide apparait on reprend, et comme le profil est persistant les
          // runs suivants n'auront plus a reconnecter : l'OAuth LinkedIn repassera
          // seul. Auparavant on s'arretait ici, run perdu.
          logWarn('Connexion automatique impossible (LinkedIn exige une verification sur ce profil neuf).');
          logWarn('  >>> CONNECTE-TOI A LA MAIN dans la fenetre Edge ouverte (« Se connecter avec LinkedIn »,');
          logWarn('      puis valide l\'eventuelle verification de securite LinkedIn).');
          logWarn('  J\'attends jusqu\'a 3 minutes et je reprends des que tu es connecte…');
          const limite = Date.now() + 180000;
          while (Date.now() < limite && !revenuApresRetry) {
            await page.goto('https://www.free-work.com/fr/tech-it',
              { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
            revenuApresRetry = await attendreSessionFreeWork(page, 4);
          }
          if (!revenuApresRetry) {
            logErr('Connexion FreeWork impossible : aucune session apres l\'attente de connexion manuelle.');
            logErr('  Relance le script quand tu es connecte dans la fenetre Edge.');
            throw new Error('Connexion FreeWork impossible : run interrompu avant le parcours des offres.');
          }
          logOk('Session FreeWork detectee apres connexion manuelle — le profil est memorise pour la suite.');
        } else {
          log('Connexion confirmée après la seconde tentative.');
        }
      } else {
        logOk('Connexion FreeWork confirmée.');
      }

      await noyau.sauvegarderSession(context, AUTH_PATH, { log, logWarn, nom: 'Session FreeWork' });
      log('Session sauvegardée dans auth.json.');
    } else if (connecte) {
      log('Déjà connecté (session réutilisée depuis auth.json).');
    } else {
      // Connexion par mot de passe : la session vient d'etre ouverte, et elle
      // doit etre enregistree ici — sinon le passage suivant la refait, et
      // dirait « deja connecte » sur une session qu'il n'a jamais gardee.
      await noyau.sauvegarderSession(context, AUTH_PATH, { log, logWarn, nom: 'Session FreeWork' });
      log('Session FreeWork enregistrée dans auth.json.');
    }

    // --- Détection du nombre total de pages ---
    // On ne garde que les boutons dont le texte est un nombre pur (exclut "Précédent"/"Suivant")
    // La pagination complète (avec le vrai nombre total) est chargée en différé côté client
    // après un appel API async : on attend networkidle + une marge de sécurité.
    // Chaque recherche enregistrée a sa propre pagination : on les compte
    // toutes avant de lancer les onglets, puis on met toutes les pages de
    // toutes les recherches dans la même file de travail.
    const filePages = [];
    for (let r = 0; r < URLS.length; r++) {
      const base = URLS[r];
      // « networkidle » attendait ici que le reseau se taise, sans catch ni
      // timeout : une page qui ne se tait jamais levait au bout de trente
      // secondes et emportait le passage entier, avant la premiere offre.
      // On arrive d'abord, on attend le silence ensuite — et seulement si
      // il vient.
      const arrivee = await page.goto(urlPage(base, 1), { waitUntil: 'domcontentloaded', timeout: 45000 })
        .then(() => true).catch(() => false);
      if (!arrivee) {
        logWarn(`Recherche ${r + 1}/${URLS.length} : page introuvable, recherche ignoree.`);
        continue;
      }
      await page.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {});
      await page.waitForTimeout(1500);
      if (await afficherToutesLesOffres(page)) {
        log('  Page « offres recommandées » détectée : bascule sur la recherche filtrée.');
      }
      const nbPages = await compterPages(page);
      const etiquette = URLS.length > 1 ? `Recherche ${r + 1}/${URLS.length}` : 'Recherche';
      log(`${etiquette} : ${nbPages} page(s) détectée(s).`);
      for (let n = 1; n <= nbPages; n++) filePages.push({ base, num: n, total: nbPages, etiquette });
    }
    log(`Nombre total de pages à parcourir : ${filePages.length}`);

    let nouvelles = 0;
    let ignorees = 0;
    let echecs = 0;

    // --- Limiteur : au max 2 appels IA simultanés, quel que soit le nombre d'onglets ouverts ---
    function creerLimiteur(maxConcurrent, delaiApresMs = 0) {
      let enCours = 0;
      const file = [];

      function acquerir() {
        return new Promise((resolve) => {
          if (enCours < maxConcurrent) {
            enCours++;
            resolve();
          } else {
            file.push(() => {
              enCours++;
              resolve();
            });
          }
        });
      }

      async function liberer() {
        if (delaiApresMs) await sleep(delaiApresMs);
        enCours--;
        if (file.length > 0) file.shift()();
      }

      return async function limiter(fn) {
        await acquerir();
        try {
          return await fn();
        } finally {
          await liberer();
        }
      };
    }

    const limiterIA = creerLimiteur(1, 3000);


// --- Traite une offre : ouverture, extraction, scoring, candidature auto, écriture CSV ---
    async function traiterOffre(url, id, numeroOnglet) {
      const jobPage = await ouvrirNouvelOnglet(context);
      let statut = 'KO';
      let score = '';
      let justification = '';
      let lettreMotivation = '';
      let candidatureStatut = 'Non compatible';
      let nom = url;
      let tjm = '';
      let lieu = '';
      let duree = '';
      let employeur = '';

      try {
        const reponse = await jobPage.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 });
        if (reponse && reponse.status() === 404) {
          throw new Error(`Page 404 (lien invalide) : ${url}`);
        }
        const info = await extractJobInfo(jobPage);
        if (info.nom.trim() === '404') {
          throw new Error(`Page 404 détectée via le titre (lien invalide) : ${url}`);
        }
        nom = info.nom;
        tjm = info.tjm;
        lieu = info.lieu;
        duree = info.duree;
        employeur = info.employeur;

        log(`  [Onglet ${numeroOnglet} | ID ${id}] Analyse IA : ${nom}...`);
        const resultat = await limiterIA(() => scorerOffre(info));
        score = resultat.score;
        justification = resultat.justification || '';
        lettreMotivation = resultat.lettre_motivation || '';
        statut = 'OK';

        // Le chiffre porte lui-meme sa couleur : vert au-dessus du seuil, jaune
        // au-dessus de 50, rouge en dessous. Passer toute la ligne en « ok »
        // vert annoncait une reussite sur un « Deconseille » a 12 %.
        log(`  [Onglet ${numeroOnglet} | ID ${id}] Score : ${couleurScore(resultat.score)} — ${resultat.decision}`);
        if (lettreMotivation.trim()) {
          log(noyau.resumeLettre(lettreMotivation));
        }

        // --- Candidature automatique si score >= seuil et lettre générée ---
        if (Number(score) >= SCORE_THRESHOLD_LETTRE && lettreMotivation.trim() && PROFIL_INCOMPLET) {
          candidatureStatut = 'À faire manuellement (profil incomplet)';
        } else if (Number(score) >= SCORE_THRESHOLD_LETTRE && lettreMotivation.trim()) {
          try {
            const ouvrir = await noyau.trouverRobuste(jobPage, [
              'button:has-text("Postuler")',
              'a:has-text("Postuler")',
              'button:has-text("Je postule")',
              'button[data-testid*="apply"]',
            ], { nom: 'bouton Postuler FreeWork', log: log, logWarn: logWarn, timeout: 5000 });
            // Bandeau cookies ou promo par-dessus la fiche : il bloque deja ce
            // premier clic. On degage avant, sans garde : la boite de
            // candidature n'est pas encore ouverte.
            if (ouvrir && !(await ouvrir.locator.click({ timeout: 4000 }).then(() => true).catch(() => false))) {
              await noyau.degagerObstacles(jobPage, { log: log });
              await ouvrir.locator.click({ timeout: 4000 }).catch(() => {});
            }

            const textarea = jobPage.locator('#job-application-message');
            const boiteOuverte = await textarea.waitFor({ state: 'visible', timeout: 8000 })
              .then(() => true).catch(() => false);

            if (!boiteOuverte) {
              // « Timeout 8000ms exceeded » n'apprend rien. FreeWork interpose
              // parfois une exigence de profil (« 11/20 competences,
              // 0/5 principales ») a la place du formulaire : c'est a
              // l'utilisateur d'agir, pas au robot de reessayer indefiniment.
              const corps = await jobPage.locator('body').innerText({ timeout: 2000 }).catch(() => '');
              const mCompetences = corps.match(/(\d+\/\d+)\s*comp[ée]tences/i);
              const exigenceProfil = /g[ée]rer les comp[ée]tences de mon profil|comp[ée]tences principales/i.test(corps);
              if (exigenceProfil || mCompetences) {
                PROFIL_INCOMPLET = true;
                throw new Error('FreeWork exige un profil plus complet avant de postuler'
                  + (mCompetences ? ' (' + mCompetences[1] + ' competences)' : '')
                  + ' : complete tes competences principales sur free-work.com.');
              }
              const vu = await noyau.decrirePage(jobPage);
              throw new Error("La boite de candidature ne s'est pas ouverte"
                + (vu ? " (a l'ecran : " + vu.boutons.slice(0, 5).join(' | ') + ')' : '') + '.');
            }
            await textarea.fill(lettreMotivation);

            // « Je postule » existe en DEUX exemplaires : celui de la fiche, et
            // celui de la boite de dialogue ouverte par-dessus. .first() prenait
            // celui de la fiche, que le fond de la modale (fixed inset-0
            // z-[1000]) recouvre : Playwright attendait trente secondes qu'un
            // bouton couvert devienne cliquable, puis abandonnait l'offre.
            // Mesure sur un run complet : 8 candidatures perdues sur 9.
            // Plutot que de deviner lequel est le bon par sa position, on les
            // essaie du dernier au premier -- celui de la modale est le plus
            // profond dans le DOM -- et on s'arrete au premier clic qui aboutit.
            // Un bouton recouvert echoue alors en deux secondes, pas en trente.
            const boutons = jobPage.locator('button[type="submit"]:has-text("Je postule")');
            const nb = await boutons.count().catch(() => 0);
            if (!nb) throw new Error('Bouton « Je postule » introuvable.');

            // Essaie les boutons du dernier au premier ; entre deux passes, on
            // DEGAGE ce qui recouvre au lieu de se contenter de le constater.
            // La zone de saisie sert de garde : la boite de candidature la
            // contient, elle ne sera donc jamais fermee par erreur.
            const tenterEnvoi = async () => {
              for (let k = nb - 1; k >= 0; k--) {
                if (await boutons.nth(k).click({ timeout: 2500 }).then(() => true).catch(() => false)) return true;
              }
              return false;
            };

            noyau.offreEnCours({ Source: 'FreeWork', ID_offre: id, 'Lien offre': url, date_scrap: formatDateHeure(new Date()), TJM: tjm, lieu, nom, score, justification, lettre_motivation: lettreMotivation }, jobPage);
            const avantEnvoi = await noyau.temoinEnvoi(jobPage);
            let envoye = await tenterEnvoi();
            if (!envoye) {
              log(`  [Onglet ${numeroOnglet} | ID ${id}] Clic bloque : fermeture des panneaux par-dessus…`);
              const degages = await noyau.degagerObstacles(jobPage, {
                protege: '#job-application-message', log: log,
              });
              if (degages) {
                await jobPage.waitForTimeout(600);
                envoye = await tenterEnvoi();
              }
            }
            // Un clic qui « echoue » ne veut pas dire que la candidature n'est
            // pas partie : quand l'envoi aboutit, la modale se referme et le
            // bouton disparait du DOM — Playwright rapporte alors un echec sur
            // une candidature reussie. Releve en direct : la page affichait
            // « Suivre mes candidatures », signature de la confirmation.
            // Conclure trop vite marquait l'offre en echec, et la reprise des
            // echecs l'aurait renvoyee une seconde fois au recruteur.
            let aVerifier = false;
            if (!envoye) {
              // La zone de saisie a disparu = la boite s'est refermee. Comme on
              // ne l'annule jamais, c'est presque toujours un envoi abouti.
              // « Presque » : on ne le tient pour acquis que si une phrase de
              // confirmation l'accompagne. Sinon on le dit, au lieu de trancher.
              // Se tromper vers « envoyee » perd une candidature en silence ;
              // se tromper vers « echec » en renvoie une seconde au recruteur.
              const boiteFermee = (await jobPage.locator('#job-application-message').count().catch(() => 1)) === 0;
              const corps = await jobPage.locator('body').innerText({ timeout: 2000 }).catch(() => '');
              const phrase = /candidature (bien )?(envoy[ée]e|transmise|enregistr[ée]e|prise en compte)|f[ée]licitations|merci pour votre candidature/i.test(corps);
              if (boiteFermee && phrase) {
                logOk(`[Onglet ${numeroOnglet} | ID ${id}] Bouton disparu, confirmation affichee : candidature partie.`);
                envoye = true;
              } else if (boiteFermee) {
                logWarn(`[Onglet ${numeroOnglet} | ID ${id}] Boite refermee sans message de confirmation : issue incertaine, a verifier a la main.`);
                aVerifier = true;
              }
            }

            // On n'echoue que si la boite est TOUJOURS ouverte : la candidature
            // n'est alors certainement pas partie. Le cas incertain, lui, a son
            // propre statut et ne doit pas etre traite comme un echec.
            if (!envoye && !aVerifier) {
              const vu = await noyau.decrirePage(jobPage);
              throw new Error(`Les ${nb} bouton(s) « Je postule » restent inaccessibles`
                + (vu ? ` (a l'ecran : ${vu.boutons.slice(0, 5).join(' | ')})` : '') + '.');
            }
            // Un clic abouti n'est pas une preuve : le site peut refuser le formulaire.
            if (envoye) {
              const preuve = await noyau.preuveEnvoi(jobPage, avantEnvoi, { formulaire: '#job-application-message' });
              if (preuve.etat === 'refusee') throw new Error('Le site refuse l\'envoi : ' + preuve.message);
              aVerifier = preuve.etat !== 'envoyee' && !(/suivre mes candidatures/i.test(await noyau.temoinEnvoi(jobPage)) && !/suivre mes candidatures/i.test(avantEnvoi));
            }

            // Un statut distinct pour l'ambigu : ni « Envoyée » (qui la ferait
            // oublier), ni « Échec » (qui la ferait renvoyer en double).
            candidatureStatut = aVerifier ? 'À vérifier' : 'Envoyée';
            if (aVerifier) logWarn(`  [Onglet ${numeroOnglet} | ID ${id}] « ${nom} » : verifie sur free-work.com si la candidature est partie.`);
            else logTitre(`  >>> CANDIDATURE RÉALISÉE pour le poste : ${nom} <<<`);
          } catch (postulerErr) {
            candidatureStatut = 'Échec';
            logWarn(`  [Onglet ${numeroOnglet} | ID ${id}] ✗ Échec de la candidature auto : ${postulerErr.message}`);
          }
        }
      } catch (err) {
        logErr(`  [Onglet ${numeroOnglet} | ID ${id}] ÉCHEC : ${err.message}`);
        statut = 'KO';
      } finally {
        await jobPage.close().catch(() => {});
      }

      appendRowToCsv({
        Source: 'FreeWork',
        ID_offre: id,
        'Lien offre': url,
        date_scrap: formatDateHeure(new Date()),
        TJM: tjm,
        lieu,
        duree,
        nom,
        Employeur: employeur,
        score,
        justification,
        lettre_motivation: lettreMotivation,
        etat_traitement: statut,
        candidature: candidatureStatut,
      });

      if (statut === 'OK') nouvelles++;
      else echecs++;

      // Une offre, une case. L'ordre suit la gravite : ce qui est parti
      // d'abord, ce qui demande une action ensuite, le reste apres.
      if (statut !== 'OK') bilan.illisibles++;
      else if (candidatureStatut === 'Envoyée') bilan.envoyees++;
      else if (candidatureStatut === 'À vérifier') bilan.aVerifier++;
      else if (candidatureStatut === 'Échec') bilan.echecCandidature++;
      else if (/profil incomplet/i.test(candidatureStatut)) bilan.profilIncomplet++;
      else bilan.sousSeuil++;

      await attendreEntree(`  [Onglet ${numeroOnglet} | ID ${id}] (MODE DEBUG) Appuie sur Entrée pour continuer...\n`);
    }

    // --- File de pages partagée : chaque onglet pioche le prochain numéro de page ---
    const NB_ONGLETS_PARALLELES = process.env.APOST_ESSAI ? 1 : 3; // l'essai s'arrete net : un seul onglet
    let prochainePage = 0;
    // Empêche tout retraitement d'une même URL PENDANT ce run, même si elle
    // réapparaît sur une autre page (le site peut réordonner ses résultats
    // pendant le scraping).
    const dejaVuCeRun = new Set();
    function obtenirProchainePage() {
      if (prochainePage >= filePages.length) return null;
      return filePages[prochainePage++];
    }

    async function workerPage(numeroOnglet) {
      const listingPage = await ouvrirNouvelOnglet(context);
      try {
        let tache;
        while ((tache = obtenirProchainePage()) !== null) {
          const pageNum = tache.num;
          log(`\n[Onglet ${numeroOnglet}] === ${tache.etiquette} — Page ${pageNum}/${tache.total} ===`);
          // « networkidle » attend que le reseau se taise deux fois de suite ; sur
          // une page qui garde une connexion ouverte (sondage, analytics), il
          // n'arrive jamais et leve au bout de 30 s. Releve le 07/10 : la page 19
          // a lance cette exception, qui a traverse la boucle, le Promise.all et
          // le try — le passage est mort a la dix-neuvieme page sur dix-neuf,
          // juste avant d'ecrire son bilan.
          // On attend donc le DOM, puis on laisse la page se poser sans en faire
          // une condition. Une navigation qui echoue coute une page, plus tout
          // le reste.
          const arrivee = await listingPage
            .goto(urlPage(tache.base, pageNum), { waitUntil: 'domcontentloaded', timeout: 30000 })
            .then(() => true)
            .catch((e) => { logWarn(`[Onglet ${numeroOnglet}] Page ${pageNum} injoignable (${String(e.message).split(String.fromCharCode(10))[0].slice(0, 60)}) : passée.`); return false; });
          if (!arrivee) { bilan.pagesRatees++; continue; }
          await listingPage.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
          await listingPage.waitForTimeout(1000);
          // Chaque chargement repart sur la page « offres recommandées » : on
          // rebascule avant de lire les liens, sinon on ramasse les suggestions.
          await afficherToutesLesOffres(listingPage);

          const jobLinks = await liensOffres(listingPage);
          log(`[Onglet ${numeroOnglet}] ${jobLinks.length} annonce(s) trouvée(s) sur la page ${pageNum}.`);
          prog.prevoir(new Set(jobLinks.filter((u) =>
            !(statutParUrl.get(u) === 'OK' && candidatureParUrl.get(u) !== 'Échec') && !dejaVuCeRun.has(u))).size,
            { partiel: prochainePage < filePages.length });

          for (const url of jobLinks) {
            // On ne retraite JAMAIS une offre déjà marquée OK (runs précédents)
            // Une candidature en echec merite une nouvelle tentative : c'est
            // presque toujours un clic bloque par la modale, pas un refus.
            if (statutParUrl.get(url) === 'OK' && candidatureParUrl.get(url) !== 'Échec') {
              ignorees++; bilan.ignorees++;
              logDetail(`[Onglet ${numeroOnglet}] déjà traitée : ${url}`);
              continue;
            }
            // On ne retraite jamais non plus une offre déjà vue PENDANT ce run
            // (marquage synchrone, avant le traitement, pour éviter toute course entre onglets)
            if (dejaVuCeRun.has(url)) {
              ignorees++; bilan.ignorees++;
              logDetail(`[Onglet ${numeroOnglet}] déjà vue ce run : ${url}`);
              continue;
            }
            dejaVuCeRun.add(url);

            nextId += 1;
            const id = nextId;
            prog.suivante(`[Onglet ${numeroOnglet}] ${url}`);
            await traiterOffre(url, id, numeroOnglet);
          }
        }
      } finally {
        await listingPage.close().catch(() => {});
      }
    }

    // Lance les onglets en parallèle, chacun piochant les pages dans la file partagée
    await Promise.all(
      Array.from({ length: NB_ONGLETS_PARALLELES }, (_, i) => workerPage(i + 1))
    );

    noyau.bilanSelecteurs(logWarn);
  } catch (err) {
    logErr('Erreur : ' + err.message);
  } finally {
    // Le bilan est dans le finally, PAS a la fin du try. Releve le 07/10 : un
    // timeout de navigation sur la derniere page a traverse la boucle et le
    // try, et le passage s'est termine sans rien dire de ce qu'il avait fait —
    // dix-huit pages depouillees, aucun compte rendu.
    afficherBilan(bilan);
    prog.bilan();
    noyau.cloturerCsv(CSV_PATH, log);   // le suivi d'abord : une candidature partie doit s'y retrouver
    if (rlDebug) rlDebug.close();
    await context.close().catch(() => {});
    log('Navigateur fermé.');
  }
})();