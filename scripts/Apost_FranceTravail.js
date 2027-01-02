// ─────────────────────────────────────────────────────────────────────────────
//  APOST — France Travail
//  1. Connexion automatique (identifiant + mot de passe + code e-mail lu en IMAP)
//  2. Ouverture de l'URL de recherche (configurable dans le launcher)
//  3. Lecture de toutes les annonces, scoring IA selon Regles.txt
//  4. Si la candidature se fait via France Travail : ouverture, lettre de
//     motivation IA, réponses IA aux questions imprévues, envoi
//  5. Mise à jour de output/Suivi.csv à chaque offre
//
//  Toutes les variables sont dans config/config.json (onglets « France
//  Travail » et « Indeed / Gmail » du launcher).
// ─────────────────────────────────────────────────────────────────────────────
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const { chargerConfig, ROOT } = require('../config/config-loader');
const noyau = require('../config/noyau');
const cvCible = require('../config/cv-cible');

const CONFIG = chargerConfig();
const AUTH_PATH   = path.join(ROOT, 'config', 'auth-francetravail.json');
const CSV_PATH    = path.join(ROOT, (CONFIG.fichiers && CONFIG.fichiers.csv) || 'output/Suivi.csv');
const REGLES_PATH = path.join(ROOT, (CONFIG.fichiers && CONFIG.fichiers.regles) || 'config/Regles.txt');
// Resolution deleguee au noyau : le launcher enregistre parfois le nom nu
// du PDF, sans le dossier assets/ ou il l'a pourtant depose.
const CV_GENERIQUE = noyau.cheminCv(CONFIG, ROOT);
// Le CV joint a la candidature : celui depose dans les Reglages, ou celui que
// cvCible fabrique pour l'annonce en cours quand l'option est activee pour
// cette plateforme. Repose sur CV_GENERIQUE avant chaque offre.
let CV_PDF_PATH = CV_GENERIQUE;
const CSV_HEADERS = ['Source','ID_offre','Lien offre','date_scrap','TJM','lieu','duree','nom','Employeur','score','justification','lettre_motivation','etat_traitement','candidature'];

const FT = CONFIG.francetravail || {};
const IDENTIFIANT     = FT.identifiant || '';
const MOT_DE_PASSE    = FT.password || '';
// Jusqu'a trois recherches enregistrees, parcourues dans le meme passage.
const URLS            = noyau.urlsPlateforme(CONFIG, 'francetravail', 'France Travail');
const SCORE_THRESHOLD = Number(FT.scoreThresholdCandidature) || 70;
const MAX_OFFRES      = Number(FT.maxOffres) || 40;


const URL_ESPACE = 'https://candidat.francetravail.fr/espacepersonnel/';

// -- Journal --------------------------------------------------------------
// Mise en forme commune a tous les robots (noyau.creerJournal) : meme
// horodatage, meme etiquette de robot, memes niveaux. Deux terminaux ouverts
// cote a cote se relisent enfin de la meme facon, et les avertissements
// partent sur stderr au lieu de se noyer dans le flot ordinaire.
const C = noyau.COULEURS;
const { log, logOk, logWarn, logErr, logTitre, logDetail } = noyau.creerJournal('FranceTravail');
function couleurScore(score) {
  if (score >= SCORE_THRESHOLD) return C.vert + C.gras + score + '/100' + C.reset;
  if (score >= 50) return C.jaune + score + '/100' + C.reset;
  return C.rouge + score + '/100' + C.reset;
}
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
function formatDateHeure(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

// ══════════════════════════ CSV (identique aux autres scripts) ═══════════════
function csvEscape(value) {
  const str = (value === undefined || value === null) ? '' : String(value);
  if (str.includes('"') || str.includes(';') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}
function parseCsvContent(content) {
  const rows = []; let row = []; let field = ''; let dansGuillemets = false;
  for (let i = 0; i < content.length; i++) {
    const c = content[i];
    if (dansGuillemets) {
      if (c === '"' && content[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') dansGuillemets = false;
      else field += c;
    } else if (c === '"') dansGuillemets = true;
    else if (c === ';') { row.push(field); field = ''; }
    else if (c === '\r') { /* géré sur \n */ }
    else if (c === '\n') { row.push(field); field = ''; rows.push(row); row = []; }
    else field += c;
  }
  if (field.length > 0 || row.length > 0) { row.push(field); rows.push(row); }
  return rows;
}
function readExistingCsv() {
  if (!fs.existsSync(CSV_PATH)) return { statutParUrl: new Map(), candidatureParUrl: new Map(), maxId: 0 };
  const content = fs.readFileSync(CSV_PATH, 'utf-8').replace(/^\uFEFF/, '');
  const rows = parseCsvContent(content);
  const statutParUrl = new Map(); let maxId = 0;
  const idxId = CSV_HEADERS.indexOf('ID_offre');
  const idxUrl = CSV_HEADERS.indexOf('Lien offre');
  const idxStatut = CSV_HEADERS.indexOf('etat_traitement');
  // On releve aussi l'issue de la candidature. etat_traitement passe a
  // « Traitée » des que l'offre est lue et notee, meme si l'envoi echoue
  // ensuite : sans cette seconde colonne, une offre dont la candidature a
  // rate etait sautee a tous les lancements suivants, donc perdue.
  const idxCand = CSV_HEADERS.indexOf('candidature');
  const candidatureParUrl = new Map();
  for (let i = 1; i < rows.length; i++) {
    const cols = rows[i];
    if (cols.length < CSV_HEADERS.length) continue;
    const id = parseInt(cols[idxId], 10);
    if (!isNaN(id) && id > maxId) maxId = id;
    if (cols[idxUrl]) {
      statutParUrl.set(cols[idxUrl].trim(), (cols[idxStatut] || '').trim());
      candidatureParUrl.set(cols[idxUrl].trim(), noyau.faiteALaMain(cols[idxUrl]) ? 'Faite à la main' : (cols[idxCand] || '').trim());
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

// ══════════════════════════ IA : scoring + lettre + questions ════════════════
function parseJsonSouple(text) {
  // Delegue au parseur tolerant du noyau : backticks, phrase d'introduction,
  // retour a la ligne brut dans une chaine, virgule finale, JSON tronque.
  // Contrat inchange : on leve une exception si rien n'est exploitable, donc
  // les try/catch existants continuent de fonctionner a l'identique.
  const parsed = noyau.parseJsonIA(text);
  if (!parsed) throw new Error('Reponse IA illisible : ' + String(text || '').slice(0, 160));
  return parsed;
}
async function appelIATexte(prompt) {
  // Chaine Mistral -> Groq -> Gemini deleguee au noyau : relance automatique
  // sur quota depasse ou incident passager, erreurs traduites en francais, et
  // message clair si aucune cle n'est renseignee.
  return noyau.appelIA(prompt, { ia: CONFIG.ia, log: log });
}

function construirePromptScoring(info) {
  const regles = noyau.lireRegles(REGLES_PATH);
  return `Tu es un expert en recrutement, rigoureux et exigeant.
Voici les règles de calcul du score de concordance et le CV de référence du candidat :

${regles}

---
Voici l'offre à évaluer :
Titre : ${info.nom}
Employeur : ${info.employeur || 'non précisé'}
Lieu : ${info.lieu || 'non précisé'}
Contrat / durée : ${info.duree || 'non précisé'}
Salaire / TJM : ${info.tjm || 'non précisé'}
Description complète :
${info.description}

---
Applique STRICTEMENT le barème ci-dessus (y compris les exclusions automatiques).
Réponds UNIQUEMENT avec un objet JSON valide (rien d'autre), de la forme exacte :
{
  "score": <entier entre 0 et 100>,
  "decision": "<court label, ex: 'Ça se tente' ou 'Déconseillé'>",
  "justification": "<2 à 4 phrases expliquant le score selon le barème>",
  "lettre_motivation": "<UNIQUEMENT si score >= ${SCORE_THRESHOLD} : une lettre de motivation courte (100-150 mots), en français, qui sonne comme écrite par un vrai humain pressé et sincère, PAS comme une lettre générée par IA. INTERDICTION ABSOLUE D'INVENTER : n'affirme aucun diplôme, certification, formation, titre, année d'expérience, employeur, outil ni chiffre qui ne figure pas EXPLICITEMENT dans le CV du candidat ; appuie-toi UNIQUEMENT sur des faits réellement présents dans le CV. Dans le doute, reste vague plutôt que d'inventer. INTERDICTIONS : jamais 'Votre recherche de X résonne/correspond à mon parcours', jamais 'Je serais ravi d'échanger sur la manière dont mon expertise pourrait contribuer', pas de 'profil hybride', 'vision technique et stratégique', 'approche pragmatique'. Commence par un fait concret et spécifique lié à CETTE offre, 2-3 courts paragraphes séparés par \\n\\n, fin simple et directe. Pas de tirets cadratins. Sinon (score < ${SCORE_THRESHOLD}) chaîne vide.>"
}`;
}
async function scorerOffre(info) {
  return noyau.noterOffre(construirePromptScoring(info), { appel: appelIATexte, seuil: SCORE_THRESHOLD, journal: logWarn });
}

async function repondreQuestionIA(question) {
  const cvTexte = noyau.lireRegles(REGLES_PATH);
  const prompt = `Voici le CV et le profil complet du candidat (règles, salaire, disponibilité) :

${cvTexte}

---
Un formulaire de candidature France Travail pose la question suivante :
"${question}"

RÈGLES :
1. Déduis la réponse uniquement du CV ci-dessus — ne présume rien d'absent.
2. Si la question porte sur un nombre (années d'expérience, quantité…) → chiffres seuls SANS unité (ex: '9' pas '9 ans').
3. Pour une question fermée → "Oui" ou "Non".
4. Pour les compétences absentes du CV → nombre modeste (0-1), jamais un chiffre élevé inventé.
5. Sinon : une phrase courte, honnête et cohérente avec le CV.

Réponds UNIQUEMENT avec un objet JSON : { "reponse": "<ta réponse>" }`;
  try {
    const r = parseJsonSouple(await appelIATexte(prompt)).reponse;
    if (r != null && String(r).trim()) return r;
  } catch (e) {
    logWarn(`IA injoignable : ${e.message}`);
  }
  throw noyau.sansReponse(question);
}
async function repondreQuestionChoixIA(question, options) {
  return noyau.choisirOuArreter(question, options, { appel: appelIATexte, contexte: contexteCandidat(), log: logWarn });
}
function contexteCandidat() {
  return "Voici le CV et le profil complet d'un candidat (regles, attentes de salaire, disponibilite) :\n\n" + noyau.lireRegles(REGLES_PATH);
}

// ══════════════════════════ 2FA : code par e-mail (IMAP) ═════════════════════
let ImapFlow;
try { ImapFlow = require('imapflow').ImapFlow; }
catch (e) { log('  ⚠  imapflow non installé (npm install imapflow) — lecture du code impossible.'); }

async function recupererCodeFT(dateMin) {
  if (!ImapFlow) throw new Error('imapflow non installé');
  if (!CONFIG.gmail || !CONFIG.gmail.email || !CONFIG.gmail.appPassword) {
    throw new Error('gmail.email / gmail.appPassword manquants (onglet Indeed / Gmail)');
  }
  const client = new ImapFlow({
    host: 'imap.gmail.com', port: 993, secure: true,
    auth: { user: CONFIG.gmail.email, pass: CONFIG.gmail.appPassword },
    logger: false,
  });
  await client.connect();
  const lock = await client.getMailboxLock('INBOX');
  try {
    const uids = await client.search({ since: dateMin }, { uid: true });
    if (!uids || !uids.length) return null;
    for (const uid of uids.sort((a, b) => b - a).slice(0, 15)) {
      const msg = await client.fetchOne(uid, { envelope: true, source: true, internalDate: true }, { uid: true });
      if (!msg) continue;
      const from = (msg.envelope?.from || []).map((f) => (f.address || '').toLowerCase()).join(' ');
      const subj = (msg.envelope?.subject || '');
      if (!/francetravail|pole-emploi|pôle\s*emploi/i.test(from + ' ' + subj.toLowerCase())) continue;
      if (msg.internalDate && new Date(msg.internalDate) < dateMin) continue;
      const corps = msg.source.toString();
      let m = subj.match(/\b(\d{8})\b/) || subj.match(/code\s*:?\s*(\d{6,8})/i);
      if (m) { log('  Code trouvé dans le sujet.'); return m[1]; }
      m = corps.match(/>\s*(\d{8})\s*</) || corps.match(/>\s*(\d{4}\s?\d{4})\s*</);
      if (m) { const c = m[1].replace(/\s/g, ''); log('  Code trouvé dans le mail.'); return c; }
      m = corps.match(/code[^\d]{0,40}?(\d{6,8})/i);
      if (m) { log('  Code trouvé dans le mail.'); return m[1]; }
      m = corps.match(/(?:^|[^\d])(\d{8})(?:[^\d]|$)/);
      if (m) { log('  Code trouvé dans le mail.'); return m[1]; }
      log(`  E-mail FT trouvé mais code non extrait — sujet : "${subj.slice(0, 60)}"`);
    }
    return null;
  } finally { lock.release(); await client.logout().catch(() => {}); }
}
async function attendreCodeFT(dateMin, max = 20, delai = 4000) {
  for (let i = 0; i < max; i++) {
    log(`  Lecture de la boîte mail (tentative ${i + 1}/${max})…`);
    const code = await recupererCodeFT(dateMin).catch((e) => { log(`  ⚠ IMAP : ${e.message}`); return null; });
    if (code) { logOk('Code récupéré.'); return code; }
    await sleep(delai);
  }
  return null;
}
async function saisirCode(page, code) {
  const chiffres = String(code).replace(/\D/g, '').slice(0, 8).split('');
  const premiere = page.locator('#code-1');
  await premiere.click({ timeout: 5000 }).catch(() => {});
  await premiere.fill('').catch(() => {});
  for (let i = 0; i < chiffres.length; i++) {
    const c = page.locator(`#code-${i + 1}`);
    if (await c.count()) {
      await c.fill(chiffres[i]).catch(async () => { await c.pressSequentially(chiffres[i], { delay: 30 }).catch(() => {}); });
    }
  }
  await sleep(400);
}

// ══════════════════════════ Bandeau cookies + clics robustes ═════════════════
async function fermerBandeauCookies(page) {
  for (let essai = 0; essai < 3; essai++) {
    let clique = false;
    for (const sel of [
      'button:has-text("Tout accepter")',
      '#pecookies-accept-all, .tarteaucitronAllow',
      'a:has-text("Continuer sans accepter")',
      'button:has-text("Continuer sans accepter")',
    ]) {
      const b = page.locator(sel).first();
      if (await b.count().catch(() => 0)) {
        if (await b.click({ timeout: 3000 }).then(() => true).catch(() => false)) {
          clique = true; log('  Bandeau cookies fermé.'); break;
        }
      }
    }
    if (!clique) {
      clique = await page.evaluate(() => {
        const textes = ['tout accepter', 'continuer sans accepter'];
        const visite = (racine) => {
          for (const el of racine.querySelectorAll('button, a')) {
            const t = (el.textContent || '').trim().toLowerCase();
            if (textes.some((x) => t === x || t.startsWith(x))) { el.click(); return true; }
          }
          for (const el of racine.querySelectorAll('*')) {
            if (el.shadowRoot && visite(el.shadowRoot)) return true;
          }
          return false;
        };
        return visite(document);
      }).catch(() => false);
      if (clique) log('  Bandeau cookies fermé (via DOM).');
    }
    if (clique) { await page.waitForTimeout(1200); return true; }
    await page.waitForTimeout(800);
  }
  return false;
}
async function cliquerRobuste(page, locator, nom) {
  if (await locator.click({ timeout: 5000 }).then(() => true).catch(() => false)) return true;
  log(`  Clic normal impossible sur ${nom} → fermeture du bandeau + nouvel essai…`);
  await fermerBandeauCookies(page);
  if (await locator.click({ timeout: 5000 }).then(() => true).catch(() => false)) return true;
  if (await locator.click({ force: true, timeout: 5000 }).then(() => true).catch(() => false)) return true;
  return await locator.evaluate((el) => { el.click(); return true; }).catch(() => false);
}

// ══════════════════════════ Connexion ════════════════════════════════════════
async function seConnecter(page, context) {
  log('Ouverture de l\'espace personnel France Travail…');
  await page.goto(URL_ESPACE, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(2500);
  await fermerBandeauCookies(page);

  const champIdentifiant = page.locator('#identifiant');

  // Le test d'origine concluait « session valide » des que le champ
  // identifiant etait ABSENT du DOM. Sur une page lente, il n'est pas encore
  // rendu au bout de 2,5 s : le robot se croyait alors connecte et partait
  // chercher des offres derriere un mur d'authentification.
  // On exige desormais une preuve POSITIVE (l'espace personnel repond) et on
  // traite le champ de connexion comme la preuve contraire.
  const etat = await noyau.attendreSession(page, {
    marqueurs: [
      'a[href*="deconnexion"]:visible',
      'a[href*="mon-espace"]:visible',
      '[class*="mon-compte"]:visible',
      'button:has-text("Mon espace"):visible',
    ],
    marqueursDeconnecte: ['#identifiant:visible', 'input[type="password"]:visible'],
    urlLogin: /\/connexion|\/authentification|\/login/i,
    tentatives: 5, delaiMs: 1200, log: log, nom: 'Session France Travail',
  });
  if (etat) {
    logOk('Session France Travail déjà valide.');
    await context.storageState({ path: AUTH_PATH });
    return true;
  }

  log('Connexion : saisie de l\'identifiant et du mot de passe…');
  await champIdentifiant.click().catch(() => {});
  await champIdentifiant.fill(IDENTIFIANT);
  await page.locator('#password').fill(MOT_DE_PASSE);
  await sleep(300);
  await fermerBandeauCookies(page);
  if (!await cliquerRobuste(page, page.locator('#submit'), '« Se connecter »')) {
    await page.locator('#password').press('Enter').catch(() => {});
  }
  log('  Identifiants envoyés.');

  await page.waitForSelector('#canal-0, #code-1', { timeout: 25000 }).catch(() => {
    log('  ⚠ Ni le choix du canal ni la saisie du code ne sont apparus.');
  });
  await fermerBandeauCookies(page);

  const dateMin = new Date(Date.now() - 90 * 1000);
  if (await page.locator('#canal-0').count()) {
    log('Demande d\'un code par e-mail…');
    await cliquerRobuste(page, page.locator('#canal-0'), '« Recevoir un code par e-mail »');
    await page.waitForSelector('#code-1', { timeout: 25000 }).catch(() => {});
  }

  if (await page.locator('#code-1').count()) {
    log('Attente du code de sécurité par e-mail…');
    const code = await attendreCodeFT(dateMin, 20, 4000);
    if (!code) {
      logErr('⛔ Code non reçu — saisis-le à la main (2 min).');
      await page.waitForTimeout(120000);
    } else {
      log('Saisie du code…');
      await saisirCode(page, code);
      const btn = page.locator('#submit');
      if (await btn.count()) await cliquerRobuste(page, btn, '« Poursuivre »');
      await page.waitForTimeout(4000);
    }
  }

  // Écran « Vous êtes connecté » : appareil privé ou partagé ?
  // On choisit « Toujours confirmer qu'il s'agit de moi » avant de continuer.
  const btnToujours = page.locator('button:has-text("Toujours confirmer"), a:has-text("Toujours confirmer")').first();
  await btnToujours.waitFor({ state: 'visible', timeout: 8000 }).catch(() => {});
  if ((await btnToujours.count().catch(() => 0)) && (await btnToujours.isVisible().catch(() => false))) {
    log('Écran « appareil privé ou partagé » → « Toujours confirmer qu\'il s\'agit de moi »…');
    await cliquerRobuste(page, btnToujours, '« Toujours confirmer »');
    await page.waitForTimeout(3000);
  }

  const encoreLogin = await page.locator('#identifiant, #code-1').count().catch(() => 0);
  if (encoreLogin) { logErr('⛔ Connexion non aboutie.'); return false; }
  logOk('Connexion réussie à l\'espace personnel France Travail.');
  await context.storageState({ path: AUTH_PATH });
  logOk('Session sauvegardée dans config/auth-francetravail.json.');
  return true;
}

// ══════════════════════════ Recherche : lister les offres ════════════════════
// Seules les offres NOUVELLES comptent dans le plafond : sinon, une fois les 40
// premieres traitees, le robot ne depassait plus jamais la premiere page.
let dejaTraitee = () => false;
const nouvelles = (liens) => [...new Set(liens)].filter((u) => !dejaTraitee(u));

async function listerUneRecherche(page, base, restant) {
  log(`Ouverture de la recherche : ${base.slice(0, 80)}…`);
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(2500);
  await fermerBandeauCookies(page);

  // Clique "Afficher les offres suivantes" tant qu'il y en a (avec plafond)
  for (let i = 0; i < 8; i++) {
    const plus = page.locator('a:has-text("offres suivantes"), button:has-text("offres suivantes"), #zoneAfficherPlus a, a:has-text("Afficher plus")').first();
    if (!(await plus.count().catch(() => 0))) break;
    const visible = await plus.isVisible().catch(() => false);
    if (!visible) break;
    log(`  Chargement de la page suivante (${i + 2})…`);
    const ok = await cliquerRobuste(page, plus, '« offres suivantes »');
    if (!ok) break;
    await page.waitForTimeout(2000);
    const nb = nouvelles(await page.$$eval('a[href*="/offres/recherche/detail/"]', (as) => as.map((a) => a.href.split('?')[0])).catch(() => [])).length;
    if (nb >= restant) break;
  }

  // Extraction des liens détail, dédupliqués
  const liens = await page.$$eval('a[href*="/offres/recherche/detail/"]', (as) =>
    as.map((a) => a.href.split('?')[0]).filter(Boolean)
  ).catch(() => []);
  const uniques = nouvelles(liens).slice(0, restant);
  logTitre(`  ${new Set(liens).size} offres trouvées sur cette recherche, dont ${uniques.length} à traiter.`);
  return uniques;
}

// Les trois recherches possibles sont parcourues a la suite ; le plafond
// MAX_OFFRES s'applique au total, pas a chaque recherche.
async function listerOffres(page) {
  const toutes = new Set();
  for (let i = 0; i < URLS.length; i++) {
    if (URLS.length > 1) logTitre(`\n── Recherche ${i + 1}/${URLS.length}`);
    const restant = MAX_OFFRES - toutes.size;
    if (restant <= 0) { log('  Plafond d\'offres atteint : recherches suivantes ignorées.'); break; }
    // Une recherche qui echoue — page introuvable, filtre casse, coupure
    // reseau — ne doit pas emporter les suivantes. Ce qui est deja
    // collecte est garde, et le passage continue.
    try {
      (await listerUneRecherche(page, URLS[i], restant)).forEach((l) => toutes.add(l));
    } catch (e) {
      logWarn(`  Recherche ${i + 1} abandonnee : ${String(e.message).slice(0, 110)}`);
      if (i + 1 < URLS.length) logWarn('  Les recherches suivantes continuent.');
    }
  }
  const uniques = [...toutes].slice(0, MAX_OFFRES);
  logTitre(`${uniques.length} offres à traiter sur ${URLS.length} recherche(s).`);
  return uniques;
}

// ══════════════════════════ Détail d'une offre ═══════════════════════════════
// « Offre d'emploi Ingénieur H/F - 92 - Courbevoie - 9519708 | France Travail »
function titreOnglet(t) {
  const m = String(t).match(/^Offre d'emploi\s+(.+?)(?:\s+-\s+(?:\d{2,3}|2[AB])(?:\s+-\s+.*)?)?(?:\s+-\s+\w{6,9})?\s*\|\s*France Travail/i);
  return m ? m[1].trim() : '';
}

async function extraireOffre(page) {
  const txt = async (sel) => (await page.locator(sel).first().innerText({ timeout: 2500 }).catch(() => '')).trim();
  // Le titre de l'onglet d'abord : le premier h1 de la page est celui d'une
  // fenetre cachee, et 142 offres s'appelaient « Offres partenaires ».
  const nom = titreOnglet(await page.title().catch(() => '')) || (await txt('h1[itemprop="title"]')) || (await txt('h1:not(.modal-title)')) || '';
  const employeur = (await txt('[itemprop="hiringOrganization"], .title-complementary [itemprop="name"], h3.t4.title'))
    || (await txt('.media-body h3')) || '';
  const lieu = (await txt('[itemprop="jobLocation"], .location, span[itemprop="address"]')) || '';
  const description = (await txt('[itemprop="description"], .description, .panel-body')) || (await txt('main')) || '';
  // Salaire + type de contrat dans les dd/dt ou les blocs latéraux
  const pageTexte = await page.locator('body').innerText({ timeout: 2500 }).catch(() => '');
  const mSalaire = pageTexte.match(/Salaire\s*:?\s*([^\n]{3,80})/i);
  const mContrat = pageTexte.match(/\b(CDI|CDD[^\n]{0,30}|Mission intérimaire[^\n]{0,20}|Contrat[^\n]{0,40}|Franchise|Profession libérale)\b/);
  return {
    nom, employeur, lieu,
    tjm: mSalaire ? mSalaire[1].trim() : '',
    duree: mContrat ? mContrat[0].trim() : '',
    description: description.slice(0, 9000),
  };
}

// Exécute une action (clic) en capturant tout nouvel onglet ouvert pendant ou
// après celle-ci. L'écouteur est posé AVANT l'action et reste actif jusqu'à
// `timeoutMs` : même si le clic met du temps (retries), l'onglet est attrapé.
async function avecNouvelOnglet(context, action, timeoutMs = 10000) {
  let nouvelle = null;
  const listener = (p) => { if (!nouvelle) nouvelle = p; };
  context.on('page', listener);
  try { await action(); } catch (e) { /* le clic a pu échouer, on regarde quand même */ }
  const debut = Date.now();
  while (!nouvelle && Date.now() - debut < timeoutMs) await sleep(300);
  context.off('page', listener);
  if (nouvelle) {
    await nouvelle.waitForLoadState('domcontentloaded').catch(() => {});
    await nouvelle.waitForTimeout(1200);
  }
  return nouvelle;
}

// Le canal de candidature n'est révélé QU'APRÈS un clic sur « Postuler » :
// soit un nouvel onglet s'ouvre (formulaire FT ou site externe), soit un
// panneau se déplie et liste les canaux. On clique, puis on analyse.
async function choisirCanalPostuler(ongletOffre, context) {
  const bouton = ongletOffre.locator('button:has-text("Postuler"), a:has-text("Postuler")').first();
  if (!(await bouton.count().catch(() => 0))) return { type: 'aucun' };

  // Clic sur « Postuler » avec capture d'onglet pendant toute la séquence
  let nouvel = await avecNouvelOnglet(context, async () => {
    await cliquerRobuste(ongletOffre, bouton, '« Postuler »');
    await ongletOffre.waitForTimeout(1500);
  });

  // Pas d'onglet tout de suite ? Un panneau s'est peut-être déplié : on cherche
  // l'option de candidature France Travail et on la clique (avec capture aussi).
  // Sur les offres FT, le panneau affiche « Rappel des critères principaux
  // avant de postuler » avec un bouton « Envoyer ma candidature ».
  if (!nouvel) {
    const optFT = ongletOffre.locator([
      'button:has-text("Envoyer ma candidature")',
      'a:has-text("Envoyer ma candidature")',
      'a:has-text("Postuler en ligne")',
      'button:has-text("Postuler en ligne")',
      'a:has-text("Répondre à cette offre")',
      'button:has-text("Répondre à cette offre")',
      'a:has-text("avec France Travail")',
      'a[href*="postuler.francetravail"]',
    ].join(', ')).first();
    if ((await optFT.count().catch(() => 0)) && (await optFT.isVisible().catch(() => false))) {
      const libelleOpt = ((await optFT.innerText({ timeout: 2500 }).catch(() => '')) || '').trim();
      log(`    Panneau : option « ${libelleOpt.slice(0, 40)} » trouvée → clic…`);
      nouvel = await avecNouvelOnglet(context, async () => {
        await cliquerRobuste(ongletOffre, optFT, `« ${libelleOpt.slice(0, 30)} »`);
        await ongletOffre.waitForTimeout(2000);
      });
      if (!nouvel) {
        // Le clic a pu : envoyer directement la candidature, ouvrir un
        // formulaire dans la même page, ou naviguer.
        await ongletOffre.waitForTimeout(2000);
        const corpsApres = ((await ongletOffre.locator('body').innerText({ timeout: 2500 }).catch(() => '')) || '').toLowerCase();
        if (/(candidature).{0,80}(envoy[ée]e|transmise|enregistr[ée]e|bien été|prise en compte)/.test(corpsApres)) {
          logOk('Candidature envoyée directement depuis le panneau.');
          return { type: 'ft-envoyee' };
        }
        if (await ongletOffre.locator('textarea, input[type="file"]').count().catch(() => 0)) {
          logOk('    Canal : formulaire France Travail (même onglet).');
          return { type: 'ft', page: ongletOffre };
        }
      }
    }
  }

  // Un nouvel onglet a été capturé → France Travail ou externe selon l'URL
  if (nouvel) {
    const u = nouvel.url();
    if (/francetravail|pole-emploi/i.test(u)) {
      logOk(`    Canal : formulaire France Travail (nouvel onglet).`);
      log(`    ${C.gris}${u.slice(0, 90)}${C.reset}`);
      return { type: 'ft', page: nouvel };
    }
    logWarn(`    Canal : site externe (${u.slice(0, 70)}…).`);
    return { type: 'externe', page: nouvel };
  }

  // Offre partenaire : le menu ne propose que des sites exterieurs (HelloWork…).
  const partenaire = await ongletOffre.locator('#contactZone a[href^="http"]').evaluateAll((as) =>
    as.map((a) => a.href).find((h) => !/francetravail|pole-emploi/i.test(new URL(h).hostname)) || '').catch(() => '');
  if (partenaire) {
    logWarn(`    Canal : site partenaire (${new URL(partenaire).hostname}).`);
    return { type: 'externe' };
  }

  // Panneau « site du recruteur » uniquement → externe
  const corps = ((await ongletOffre.locator('body').innerText({ timeout: 2500 }).catch(() => '')) || '').toLowerCase();
  if (/site du recruteur|site de l'entreprise|site carri|sur le site/.test(corps)) {
    logWarn('    Canal : uniquement « site du recruteur » → candidature externe.');
    return { type: 'externe' };
  }

  // Dernier cas : la page a navigué directement vers un formulaire
  if (await ongletOffre.locator('textarea, input[type="file"]').count().catch(() => 0)) {
    logOk('    Canal : formulaire détecté dans la page.');
    return { type: 'ft', page: ongletOffre };
  }
  logWarn('    Canal : indéterminé.');
  return { type: 'inconnu' };
}

// ══════════════════════════ Formulaire de candidature FT ═════════════════════
// Coche toutes les cases de confirmation/consentement (« Je confirme la
// validité de mes coordonnées », conditions, exactitude…).
async function cocherConfirmations(pageCand) {
  const checks = pageCand.locator('input[type="checkbox"]');
  const n = await checks.count().catch(() => 0);
  let cochees = 0;
  for (let i = 0; i < n; i++) {
    const c = checks.nth(i);
    if (await c.isChecked().catch(() => false)) continue;
    // Libellé : label[for], label parent, aria-label
    const id = await c.getAttribute('id').catch(() => null);
    let lib = id ? (await pageCand.locator(`label[for="${id}"]`).first().innerText({ timeout: 2500 }).catch(() => '')).trim() : '';
    if (!lib) lib = (await c.evaluate((el) => (el.closest('label') || {}).textContent || '').catch(() => '')).trim();
    if (!lib) lib = (await c.getAttribute('aria-label').catch(() => '')) || '';
    const requis = (await c.getAttribute('required').catch(() => null)) !== null
      || (await c.getAttribute('aria-required').catch(() => '')) === 'true';
    if (requis || /confirme|certifie|valid|exact|coordonn|conditions|accepte|autorise/i.test(lib)) {
      const ok = await c.check({ force: true }).then(() => true).catch(() => false);
      if (!ok) await c.evaluate((el) => { el.click(); }).catch(() => {});
      cochees++;
      if (lib) log(`    Case cochée : « ${lib.slice(0, 60)} »`);
    }
  }
  // Boutons de confirmation de coordonnées éventuels (hors envoi final)
  const btnConf = pageCand.locator('button:has-text("Confirmer mes coordonnées"), a:has-text("Confirmer mes coordonnées")').first();
  if ((await btnConf.count().catch(() => 0)) && (await btnConf.isVisible().catch(() => false))) {
    await cliquerRobuste(pageCand, btnConf, '« Confirmer mes coordonnées »');
    cochees++;
  }
  return cochees;
}

async function remplirEtEnvoyerCandidature(pageCand, lettre) {
  await pageCand.waitForTimeout(2500);
  await fermerBandeauCookies(pageCand);

  // Garde-fou : on ne remplit JAMAIS un formulaire hors de France Travail.
  if (!/francetravail|pole-emploi/i.test(pageCand.url())) {
    logWarn(`Page hors France Travail (${pageCand.url().slice(0, 60)}…) — on ne remplit pas.`);
    return false;
  }

  // On parcourt la page en entier pour charger les sections paresseuses.
  await pageCand.evaluate(() => window.scrollTo(0, document.body.scrollHeight)).catch(() => {});
  await pageCand.waitForTimeout(800);
  await pageCand.evaluate(() => window.scrollTo(0, 0)).catch(() => {});

  // 1) CV : si la page liste déjà des CV (« CHOISIR MON CV » avec cases radio),
  //    on garde la sélection existante et on N'UPLOADE PAS de doublon.
  const corpsInitial = ((await pageCand.locator('body').innerText({ timeout: 2500 }).catch(() => '')) || '');
  const aListeCv = /choisir mon cv/i.test(corpsInitial);
  const radioCvCoche = await pageCand.locator('input[type="radio"]:checked').count().catch(() => 0);
  // Un CV fabriqué pour cette annonce passe avant la sélection du compte : sinon
  // l'option « CV généré » n'aurait aucun effet sur cette plateforme.
  const cvTaille = CV_PDF_PATH !== CV_GENERIQUE && fs.existsSync(CV_PDF_PATH);
  const champImport = pageCand.locator('input[type="file"]').first();
  const peutImporter = (await champImport.count().catch(() => 0)) > 0;
  if (cvTaille && peutImporter) {
    if (await noyau.joindreFichier(champImport, CV_PDF_PATH, logWarn)) logOk(`    CV de cette annonce joint : ${path.basename(CV_PDF_PATH)}`);
    await pageCand.waitForTimeout(1500);
  } else if (cvTaille) {
    logWarn('Pas de champ d\'import ici : France Travail enverra le CV de ton compte.');
  } else if (aListeCv && radioCvCoche) {
    log('    CV : sélection existante conservée (pas de nouvel upload).');
  } else if (aListeCv && !radioCvCoche) {
    const premierRadio = pageCand.locator('input[type="radio"]').first();
    if (await premierRadio.count().catch(() => 0)) {
      await premierRadio.check({ force: true }).catch(() => {});
      log('    CV : premier CV de la liste sélectionné.');
    }
  } else {
    const champFichier = pageCand.locator('input[type="file"]').first();
    if ((await champFichier.count().catch(() => 0)) && fs.existsSync(CV_PDF_PATH)) {
      if (await noyau.joindreFichier(champFichier, CV_PDF_PATH, logWarn)) logOk('    CV joint.');
      await pageCand.waitForTimeout(1500);
    }
  }

  // 2) Lettre de motivation : la zone est parfois repliée derrière un bouton
  //    (« Ajouter une lettre de motivation », accordéon…). On tente de l'ouvrir.
  let textareaLettre = null;
  const chercherTextarea = async () => {
    const tas = pageCand.locator('textarea');
    const nT = await tas.count().catch(() => 0);
    for (let i = 0; i < nT; i++) {
      const t = tas.nth(i);
      if (!(await t.isVisible().catch(() => false))) continue;
      const val = (await t.inputValue().catch(() => '')) || '';
      if (!val.trim()) return t;
    }
    return null;
  };
  textareaLettre = await chercherTextarea();
  if (!textareaLettre) {
    const declencheur = pageCand.locator([
      'button:has-text("lettre de motivation")',
      'a:has-text("lettre de motivation")',
      'summary:has-text("lettre de motivation")',
      'button:has-text("Ajouter une lettre")',
      '[aria-controls*="lettre" i]',
    ].join(', ')).first();
    if ((await declencheur.count().catch(() => 0)) && (await declencheur.isVisible().catch(() => false))) {
      await cliquerRobuste(pageCand, declencheur, 'zone lettre de motivation');
      await pageCand.waitForTimeout(1200);
      textareaLettre = await chercherTextarea();
    }
  }
  if (textareaLettre && lettre) {
    await textareaLettre.fill(lettre).catch(() => {});
    logOk('    Lettre de motivation insérée.');
  } else if (!textareaLettre) {
    log('    (Pas de zone lettre de motivation — le CV suffira.)');
  }

  // 3) Inputs texte/nombre vides → coordonnées connues ou IA
  const inputs = pageCand.locator('input[type="text"], input[type="number"], input[type="tel"], input[type="email"], input:not([type])');
  const nI = await inputs.count().catch(() => 0);
  for (let i = 0; i < nI; i++) {
    const inp = inputs.nth(i);
    if (!(await inp.isVisible().catch(() => false))) continue;
    const val = (await inp.inputValue().catch(() => '')) || '';
    if (val.trim()) continue;
    const type = ((await inp.getAttribute('type').catch(() => '')) || 'text').toLowerCase();
    const id = await inp.getAttribute('id').catch(() => null);
    let libelle = '';
    if (id) libelle = (await pageCand.locator(`label[for="${id}"]`).first().innerText({ timeout: 2500 }).catch(() => '')).trim();
    if (!libelle) libelle = (await inp.getAttribute('aria-label').catch(() => '')) || '';
    if (!libelle) libelle = (await inp.getAttribute('placeholder').catch(() => '')) || '';
    if (!libelle) continue;
    let reponse;
    if (type === 'email' || /e-?mail|courriel/i.test(libelle)) reponse = (CONFIG.gmail && CONFIG.gmail.email) || '';
    else if (type === 'tel' || /t[ée]l[ée]phone|portable/i.test(libelle)) reponse = (CONFIG.linkedin && CONFIG.linkedin.telephone) || '';
    else reponse = await repondreQuestionIA(libelle);
    if (type === 'number') reponse = noyau.premierNombre(reponse);
    if (reponse) {
      await inp.fill(String(reponse)).catch(() => {});
      log(`    Question « ${libelle.slice(0, 50)} » → ${String(reponse).slice(0, 40)}`);
    }
  }

  // 4) Selects sans valeur → IA
  const selects = pageCand.locator('select');
  const nS = await selects.count().catch(() => 0);
  for (let i = 0; i < nS; i++) {
    const sel = selects.nth(i);
    if (!(await sel.isVisible().catch(() => false))) continue;
    const valeur = await sel.inputValue().catch(() => '');
    const options = await sel.locator('option').allInnerTexts().catch(() => []);
    const optionsReelles = options.map((o) => o.trim()).filter((o) => o && !/^(--|choisir|s[ée]lectionner)/i.test(o));
    if (valeur && valeur.trim()) continue;
    if (!optionsReelles.length) continue;
    const id = await sel.getAttribute('id').catch(() => null);
    let libelle = id ? (await pageCand.locator(`label[for="${id}"]`).first().innerText({ timeout: 2500 }).catch(() => '')).trim() : '';
    if (!libelle) libelle = (await sel.getAttribute('aria-label').catch(() => '')) || (await sel.getAttribute('name').catch(() => '')) || 'Choix sans libellé';
    const choix = await repondreQuestionChoixIA(libelle, optionsReelles);
    await noyau.choisirDansListe(sel, options, choix, libelle);
    log(`    Choix « ${libelle.slice(0, 40) || 'select'} » → ${String(choix).slice(0, 40)}`);
  }

  // 5) Confirmations (coordonnées, consentements…)
  await cocherConfirmations(pageCand);

  // 6) Envoi, avec une 2ᵉ tentative si le site signale une validation manquante
  const trouverBoutonEnvoyer = () => pageCand.locator(
    'button:has-text("Envoyer ma candidature"), button:has-text("Envoyer la candidature"), input[type="submit"], button[type="submit"]'
  ).last();

  let deja = null;   // le texte d'avant le premier clic
  for (let tentative = 1; tentative <= 2; tentative++) {
    const bouton = trouverBoutonEnvoyer();
    if (!(await bouton.count().catch(() => 0))) {
      logWarn('Bouton d\'envoi introuvable — candidature non envoyée.');
      return false;
    }
    await bouton.scrollIntoViewIfNeeded().catch(() => {});
    const avant = await noyau.temoinEnvoi(pageCand);
    await cliquerRobuste(pageCand, bouton, '« Envoyer ma candidature »');
    // Un seul regard a 4 s ratait les confirmations lentes.
    const preuve = await noyau.preuveEnvoi(pageCand, avant, { url: /confirmation|remercie/i });
    if (preuve.etat === 'envoyee') { logOk('Candidature confirmée.'); return true; }

    // Les demandes du site APPARUES apres le clic : une consigne deja affichee
    // (« Veuillez relire… ») faisait cliquer deux fois sur « Envoyer ».
    deja = deja || new Set(String(avant || '').split('\n').map((l) => l.trim()));
    const corps = ((await pageCand.locator('body').innerText({ timeout: 2500 }).catch(() => '')) || '')
      .split('\n').filter((l) => !deja.has(l.trim())).join('\n');

    // Message d'erreur de validation ? (ex : « Veuillez confirmer la validité
    // de vos coordonnées. ») → on retente une passe de confirmations.
    const mErr = corps.match(/Veuillez[^\n.]{5,120}[.]?/i);
    if (mErr && tentative === 1) {
      logWarn(`Le site demande : « ${mErr[0].trim().slice(0, 90)} » → nouvelle passe…`);
      const n = await cocherConfirmations(pageCand);
      if (!n) {
        // Rien à cocher de plus : on cherche un lien/bouton de mise à jour des
        // coordonnées à valider tel quel.
        const btnMaj = pageCand.locator('button:has-text("Valider"), button:has-text("Confirmer")').first();
        if ((await btnMaj.count().catch(() => 0)) && (await btnMaj.isVisible().catch(() => false))) {
          await cliquerRobuste(pageCand, btnMaj, '« Valider/Confirmer »');
          await pageCand.waitForTimeout(1500);
        }
      }
      continue; // 2ᵉ tentative d'envoi
    }
    if (/veuillez/i.test(corps)) {
      logWarn(`Validation toujours bloquante : « ${(mErr ? mErr[0] : '').trim().slice(0, 90)} »`);
    } else {
      logWarn('Pas de confirmation claire après envoi : à vérifier sur le site.');
      return 'inconnue';
    }
    return false;
  }
  return false;
}

// ══════════════════════════ Programme principal ══════════════════════════════
(async () => {
  if (!IDENTIFIANT || !MOT_DE_PASSE) {
    logErr('Identifiant / mot de passe France Travail manquants dans config.json (onglet « France Travail »).');
    process.exit(1);
  }

  log('Lancement du navigateur…');
  // Edge, comme tous les autres robots : c'est le navigateur que le site voit,
  // et il porte les mises a jour de securite de Windows. Repli sur le Chromium
  // livre avec Playwright si Edge n'est pas installe sur la machine.
  let browser;
  try {
    browser = await chromium.launch({ headless: false, channel: 'msedge' });
  } catch (err) {
    log(`  ⚠  Edge indisponible (${err.message.slice(0, 60)}) → Chromium standard.`);
    browser = await chromium.launch({ headless: false });
  }
  const contextOptions = fs.existsSync(AUTH_PATH) ? { storageState: AUTH_PATH } : {};
  const context = await browser.newContext({ ...contextOptions, locale: 'fr-FR', timezoneId: 'Europe/Paris' });
  const page = await context.newPage();
  page.on('pageerror', (err) => log('  [pageerror]', err.message));

  const { statutParUrl, candidatureParUrl, maxId } = readExistingCsv();
  let nextId = maxId;
  let nouvelles = 0, ignorees = 0, envoyees = 0, externes = 0, echecs = 0;

  try {
    // ── 1. Connexion ──
    const connecte = await seConnecter(page, context);
    if (!connecte) throw new Error('Connexion France Travail impossible.');

    // ── 2. Recherche + liste des offres ──
    const aRetenter = (url) => !statutParUrl.has(url) || candidatureParUrl.get(url) === 'Échec';
    dejaTraitee = (url) => !aRetenter(url);
    const liens = await listerOffres(page);
    if (!liens.length) { log('Aucune offre trouvée — vérifie l\'URL de recherche dans les Réglages.'); }

    // ── 3. Traitement de chaque offre ──
    const prog = noyau.creerProgression({ log, logTitre, logDetail });
    prog.prevoir(liens.filter(aRetenter).length);
    for (const url of liens) {
      // Une candidature en echec merite une nouvelle tentative : c'est presque
      // toujours un incident de page, pas un refus de l'employeur.
      if (statutParUrl.has(url) && candidatureParUrl.get(url) !== 'Échec') { ignorees++; continue; }

      prog.suivante(url);
      const ongletOffre = await context.newPage();
      try {
        await ongletOffre.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await ongletOffre.waitForTimeout(2000);
        await fermerBandeauCookies(ongletOffre);

        const info = await extraireOffre(ongletOffre);
        if (!info.nom || info.description.length < 60) {
          log('  ⚠ Offre illisible (page vide ?) — ignorée.');
          await ongletOffre.close().catch(() => {});
          continue;
        }
        log(`  ${C.gras}« ${info.nom} »${C.reset} — ${info.employeur || 'employeur inconnu'} ${C.gris}(${info.lieu || 'lieu ?'})${C.reset}`);

        // Scoring IA
        log('  Scoring IA…');
        let resultat;
        try { resultat = await scorerOffre(info); }
        catch (e) { logErr(`Scoring impossible : ${e.message}`); echecs++; await ongletOffre.close().catch(() => {}); continue; }
        log(`  Score : ${couleurScore(resultat.score)} — ${resultat.decision || ''}`);

        nextId++;
        const ligne = {
          Source: 'FranceTravail',
          ID_offre: nextId,
          'Lien offre': url,
          date_scrap: formatDateHeure(),
          TJM: info.tjm, lieu: info.lieu, duree: info.duree,
          nom: info.nom, Employeur: info.employeur,
          score: resultat.score,
          justification: resultat.justification || '',
          lettre_motivation: resultat.lettre_motivation || '',
          etat_traitement: 'Traitée',
          candidature: '',
        };
        noyau.offreEnCours(ligne);

        // ── 4. Candidature si le score passe le seuil ──
        if (resultat.score >= SCORE_THRESHOLD && !ligne.lettre_motivation) {
          logWarn('Offre retenue sans lettre, même redemandée : candidature non envoyée.');
          ligne.candidature = noyau.SANS_LETTRE;
          externes++;
        } else if (resultat.score >= SCORE_THRESHOLD) {
          // Le CV a joindre : le tien, ou un CV écrit pour cette annonce.
          CV_PDF_PATH = await cvCible.cvPourOffre({
            cle: 'francetravail', config: CONFIG,
            offre: `${info.nom}\n${info.employeur || ''}\n${info.lieu || ''}\n\n${info.description || ''}`,
            regles: noyau.lireRegles(REGLES_PATH),
            generique: CV_GENERIQUE, poste: info.nom, employeur: info.employeur, log,
          });
          const canal = await choisirCanalPostuler(ongletOffre, context);
          if (canal.type === 'ft-envoyee') {
            ligne.candidature = 'Envoyée';
            envoyees++;
          } else if (canal.type === 'ft' && canal.page) {
            const ok = await remplirEtEnvoyerCandidature(canal.page, resultat.lettre_motivation || '').catch(noyau.aLaMain(logWarn));
            ligne.candidature = ok === true ? 'Envoyée' : ok === 'inconnue' ? 'À vérifier' : typeof ok === 'string' ? ok : 'Échec';
            if (ok === true) envoyees++; else echecs++;
            if (canal.page !== ongletOffre) await canal.page.close().catch(() => {});
          } else if (canal.type === 'externe') {
            logWarn('  Candidature externe (hors France Travail) → à faire manuellement.');
            ligne.candidature = 'À faire manuellement (site externe)';
            externes++;
            if (canal.page) await canal.page.close().catch(() => {}); // referme l'onglet du site externe
          } else if (canal.type === 'aucun') {
            logWarn('  Aucun bouton « Postuler » — offre probablement expirée.');
            ligne.candidature = 'Bouton Postuler absent';
          } else {
            logWarn('  Canal de candidature indéterminé — à vérifier manuellement.');
            ligne.candidature = 'Canal indéterminé';
          }
        } else {
          log(`  ${C.gris}Score sous le seuil (${SCORE_THRESHOLD}) — pas de candidature.${C.reset}`);
        }

        appendRowToCsv(ligne);
        statutParUrl.set(url, 'Traitée');
        nouvelles++;
      } catch (e) {
        logErr(`Erreur sur cette offre : ${e.message}`);
        echecs++;
      } finally {
        await ongletOffre.close().catch(() => {});
        await sleep(1500);
      }
    }

    logTitre(`\n────────── Bilan France Travail ──────────`);
    prog.bilan();
    noyau.bilanSelecteurs(logWarn);
    log(`Nouvelles offres analysées : ${nouvelles}`);
    log(`Déjà connues (ignorées)    : ${ignorees}`);
    log(`Candidatures envoyées      : ${C.vert}${C.gras}${envoyees}${C.reset}`);
    log(`Candidatures externes      : ${C.jaune}${externes}${C.reset}`);
    log(`Échecs                     : ${echecs ? C.rouge : ''}${echecs}`);
  } catch (err) {
    logErr('Erreur pendant le script : ' + err.message);
    process.exitCode = 1;   // sinon un passage coupe en route s'affichait « OK »
  } finally {
    noyau.cloturerCsv(CSV_PATH, log);   // le suivi d'abord : une candidature partie doit s'y retrouver
    await browser.close().catch(() => {});
    log('Navigateur fermé.');
  }
})();
