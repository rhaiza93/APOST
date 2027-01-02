// ─────────────────────────────────────────────────────────────────────────────
//  APOST — Le Hibou (lehibou.com)
//  1. Connexion via LinkedIn (réutilise auth-linkedin.json)
//  2. Ouverture de l'URL de recherche (configurable dans le launcher)
//  3. Lecture de toutes les pages d'annonces (pagination automatique)
//  4. Scoring IA de chaque annonce avec Regles.txt (salaire inclus)
//  5. Ouverture du formulaire de candidature (popup) → lettre de motivation
//     IA + réponses aux questions de présélection IA → Postuler
//  6. Mise à jour de output/Suivi.csv à chaque annonce
// ─────────────────────────────────────────────────────────────────────────────
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const { chargerConfig, ROOT } = require('../config/config-loader');
const noyau = require('../config/noyau');

const CONFIG = chargerConfig();
const AUTH_PATH   = path.join(ROOT, 'config', 'auth-linkedin.json');
const AUTH_HB_PATH = path.join(ROOT, 'config', 'auth-lehibou.json');
const CSV_PATH    = path.join(ROOT, (CONFIG.fichiers && CONFIG.fichiers.csv) || 'output/Suivi.csv');
const REGLES_PATH = path.join(ROOT, (CONFIG.fichiers && CONFIG.fichiers.regles) || 'config/Regles.txt');
const CSV_HEADERS = ['Source','ID_offre','Lien offre','date_scrap','TJM','lieu','duree','nom','Employeur','score','justification','lettre_motivation','etat_traitement','candidature'];

const HB = CONFIG.lehibou || {};
// Jusqu'a trois recherches enregistrees, parcourues dans le meme passage.
const URLS            = noyau.urlsPlateforme(CONFIG, 'lehibou', 'Le Hibou');
const SCORE_THRESHOLD = Number(HB.scoreThresholdCandidature) || 70;
const MAX_PAGES       = Number(HB.maxPages) || 10;


// -- Journal --------------------------------------------------------------
// Mise en forme commune a tous les robots (noyau.creerJournal) : meme
// horodatage, meme etiquette de robot, memes niveaux. Deux terminaux ouverts
// cote a cote se relisent enfin de la meme facon, et les avertissements
// partent sur stderr au lieu de se noyer dans le flot ordinaire.
const C = noyau.COULEURS;
const { log, logOk, logWarn, logErr, logTitre, logDetail } = noyau.creerJournal('LeHibou');
function couleurScore(s) {
  if (s >= SCORE_THRESHOLD) return C.vert + C.gras + s + '/100' + C.reset;
  if (s >= 50) return C.jaune + s + '/100' + C.reset;
  return C.rouge + s + '/100' + C.reset;
}
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
function formatDateHeure(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

// ══════════════════════════ CSV ═══════════════════════════════════════════════
function csvEscape(v) {
  const s = (v == null) ? '' : String(v);
  if (/[";\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}
function parseCsvContent(content) {
  const rows=[]; let row=[]; let field=''; let dg=false;
  for (let i=0; i<content.length; i++) {
    const c=content[i];
    if (dg) { if(c==='"'&&content[i+1]==='"'){field+='"';i++;}else if(c==='"')dg=false;else field+=c; }
    else if(c==='"')dg=true;
    else if(c===';'){row.push(field);field='';}
    else if(c==='\r'){}
    else if(c==='\n'){row.push(field);field='';rows.push(row);row=[];}
    else field+=c;
  }
  if(field.length>0||row.length>0){row.push(field);rows.push(row);}
  return rows;
}
function readExistingCsv() {
  if (!fs.existsSync(CSV_PATH)) return { statutParUrl: new Map(), candidatureParUrl: new Map(), maxId: 0 };
  const content = fs.readFileSync(CSV_PATH, 'utf-8').replace(/^\uFEFF/, '');
  const rows = parseCsvContent(content);
  const statutParUrl = new Map(); let maxId = 0;
  const idxId = CSV_HEADERS.indexOf('ID_offre');
  const idxUrl = CSV_HEADERS.indexOf('Lien offre');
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
      statutParUrl.set(cols[idxUrl].trim(), 'Traitée');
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

// ══════════════════════════ IA ═══════════════════════════════════════════════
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

async function scorerOffre(info) {
  const regles = noyau.lireRegles(REGLES_PATH);
  const prompt = `Tu es un expert en recrutement IT.
Voici les règles de calcul du score et le CV de référence :

${regles}

---
Offre à évaluer :
Titre : ${info.nom}
Employeur : ${info.employeur || 'non précisé'}
Lieu : ${info.lieu || 'non précisé'}
TJM / Rémunération : ${info.tjm || 'non précisé'}
Durée / Type : ${info.duree || 'non précisé'}
Description :
${info.description}

---
Applique STRICTEMENT le barème (exclusions, règles salaire/TJM incluses).
Réponds UNIQUEMENT avec un JSON valide :
{
  "score": <0-100>,
  "decision": "<label court>",
  "justification": "<2-4 phrases>",
  "lettre_motivation": "<si score >= ${SCORE_THRESHOLD}: lettre 100-150 mots, humaine, spécifique, sans tics IA. Interdictions: 'résonne avec mon parcours', 'je serais ravi d\\'échanger sur la manière dont', 'profil hybride', 'approche pragmatique'. Commence par un fait concret. Sinon chaîne vide.>"
}`;
  return noyau.noterOffre(prompt, { appel: appelIATexte, seuil: SCORE_THRESHOLD, journal: logWarn });
}

async function repondreQuestionTexte(question) {
  const cv = noyau.lireRegles(REGLES_PATH);
  const prompt = `Voici le CV et le profil complet du candidat :

${cv}

---
Un formulaire de candidature Le Hibou (freelance IT) pose cette question de présélection :
"${question}"

Réponds en 2-4 phrases, à la première personne, de manière concrète et basée sur le CV.
Commence directement par la réponse, sans formule d'introduction.
Sois précis et cite des faits du CV si pertinent.

Réponds UNIQUEMENT avec ce JSON : { "reponse": "<réponse en texte libre>" }`;
  try {
    return String(parseJsonSouple(await appelIATexte(prompt)).reponse || '').trim();
  } catch (e) {
    logErr(`IA question : ${e.message}`);
    return ''; // jamais de reponse passe-partout envoyee au recruteur
  }
}

// ── Edge par son canal natif (contourne Cloudflare Turnstile) ────────────────
// Playwright ouvre Edge sur un profil temporaire qu'il cree lui-meme
// (launchPersistentContext('')) : rien n'exige que l'Edge de l'utilisateur soit
// ferme. Ce robot appelait pourtant « taskkill /F /IM msedge.exe », qui ne fait
// pas la difference entre une fenetre de navigation et l'Edge pilote par un
// autre robot. Deux robots lances a la suite, et le premier perdait son
// navigateur en pleine course : France Travail est mort dix-neuf secondes apres
// son demarrage, pendant la saisie de son code de securite.

// ══════════════════════════ Verification Cloudflare ══════════════════════════
// Le robot rend la main et attend que l'utilisateur coche la case.
async function resoudreTurnstile(page) {
  logWarn('Le Hibou demande de vérifier que tu es humain : coche la case dans la fenêtre, le robot reprend ensuite.');
  for (let i = 0; i < 24; i++) {
    await sleep(5000);
    const present = await page.locator('.cf-turnstile, iframe[src*="challenges.cloudflare"], iframe[src*="turnstile"]').first().isVisible({ timeout: 1000 }).catch(() => false);
    if (!present) { logOk('Vérification passée.'); return true; }
  }
  logWarn('Toujours pas validé après 2 minutes.');
  return false;
}

async function gererTurnstileSiPresent(page) {
  // Détecte le Turnstile via plusieurs indicateurs (iframe, div, URL)
  const estTurnstile = async () => {
    const url = page.url();
    if (/challenge|verify|security/i.test(url) && /cloudflare|lehibou/i.test(url)) return true;
    return await page.locator('.cf-turnstile, iframe[src*="challenges.cloudflare"], iframe[src*="turnstile"], iframe[title*="Cloudflare"], [data-sitekey]').first().isVisible({ timeout: 1500 }).catch(() => false);
  };
  if (!(await estTurnstile())) return;

  log('  Cloudflare Turnstile détecté — résolution en cours…');
  await resoudreTurnstile(page);

  // Attendre que le Turnstile disparaisse et que la vraie page se charge
  for (let i = 0; i < 15; i++) {
    await page.waitForTimeout(2000);
    if (!(await estTurnstile())) { log('  Turnstile résolu — page chargée.'); return; }
    log(`  Attente chargement post-Turnstile… (${i + 1}/15)`);
  }
  logWarn('  Turnstile toujours présent après 30 s — poursuite quand même.');
}
async function fermerBandeauCookies(page) {
  for (let i = 0; i < 3; i++) {
    let ok = false;
    // Refus d'abord : c'est le choix le plus protecteur, et celui que
    // l'utilisateur ferait lui-meme. Les trois premiers selecteurs manquaient,
    // et le bandeau du Hibou restait donc ouvert — avec son titre par-dessus
    // celui de l'annonce.
    for (const sel of [
      '#didomi-notice-disagree-button',
      'button:has-text("Continuer sans accepter")',
      'a:has-text("Continuer sans accepter")',
      'button:has-text("Tout refuser")',
      'button:has-text("Refuser")',
      '#onetrust-reject-all-handler',
      'button:has-text("Tout accepter")', 'button:has-text("Accepter")', 'button:has-text("J\'accepte")', '[data-testid="accept-cookies"]']) {
      const b = page.locator(sel).first();
      if ((await b.count().catch(() => 0)) && (await b.isVisible().catch(() => false))) {
        if (await b.click({ timeout: 3000 }).then(() => true).catch(() => false)) { ok = true; break; }
      }
    }
    if (ok) { await page.waitForTimeout(900); return true; }
    await page.waitForTimeout(600);
  }
  return false;
}

// ══════════════════════════ Connexion LinkedIn ════════════════════════════════
// Meme detection que le robot LinkedIn : par l'URL finale, en plusieurs
// lectures. LinkedIn passe par une ou deux redirections avant de poser le fil ;
// une lecture unique a 2 s tombait au milieu, concluait « session absente » sur
// une session valide, et la suite cherchait un formulaire qui n'existait pas.
async function surFeedLinkedIn(page, tentatives = 4, delaiMs = 2000) {
  for (let i = 0; i < tentatives; i++) {
    const url = page.url();
    if (/^https:\/\/(www\.)?linkedin\.com\/feed\/?(?:[/?#].*)?$/.test(url)
        && !/\/login|\/checkpoint|\/authwall|\/signup/.test(url)) return true;
    await page.waitForTimeout(delaiMs);
  }
  return false;
}

async function seConnecterLinkedIn(page, context) {
  await page.goto('https://www.linkedin.com/feed/', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(2000);

  if (!(await surFeedLinkedIn(page))) {
    log('Session LinkedIn absente — connexion automatique…');
    await page.goto('https://www.linkedin.com/login/fr/?fromSignIn=true&trk=guest_homepage-basic_nav-header-signin', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2000);

    // Deja connecte, LinkedIn renvoie /login vers le fil de lui-meme : il n'y a
    // alors aucun formulaire a remplir.
    if (await surFeedLinkedIn(page, 3, 2000)) {
      logOk('Session LinkedIn valide (redirection automatique vers le fil).');
      await context.storageState({ path: AUTH_PATH }).catch(() => {});
      return true;
    }

    const cookieBtn = page.locator('button:has-text("Accepter")').first();
    if (await cookieBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
      await cookieBtn.click().catch(() => {});
      await page.waitForTimeout(800);
    }

    // Sélecteurs multi-formes pour l'email (nouvelle + ancienne interface LinkedIn)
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
      // Dernier recours : n'importe quel champ visible du formulaire. Sans
      // l'attendre a l'aveugle : avant, pressSequentially patientait 30 s sur
      // un champ inexistant et le robot mourait sur un timeout illisible.
      const secours = page.locator('form input[type="text"]:visible, form input:not([type="hidden"]):visible').first();
      if (await noyau.visibleSous(secours, 8000)) emailInput = secours;
    }

    // Pas de champ e-mail : soit l'ecran « compte memorise » ne demande que le
    // mot de passe (on continue), soit la page n'est pas un formulaire du tout
    // (choix de compte, verification) et il faut la main de l'utilisateur.
    const passDirect = await page.locator('input[type="password"]:visible').first()
      .isVisible({ timeout: 2000 }).catch(() => false);
    if (!emailInput && !passDirect) {
      logWarn('Formulaire LinkedIn non reconnu (' + page.url().slice(0, 80) + '). Connecte-toi à LinkedIn dans la fenêtre, ou lance d\'abord le robot LinkedIn, puis relance Le Hibou.');
      return false;
    }

    if (emailInput) {
      await emailInput.click().catch(() => {});
      // Vider AVANT de taper. pressSequentially tape a la position du curseur et
      // n'efface rien : quand LinkedIn reaffiche le compte memorise (il le fait
      // des que les cookies rejoues le reconnaissent), la saisie s'ajoute a ce
      // qui est la. Et le clic ne pose pas forcement le curseur a la fin, d'ou
      // des identifiants du genre « ancienouveau@x.frn.compte@gmail.com ».
      // Kicklox, LesJeudis et Meteojob vidaient deja le champ ; pas celui-ci.
      await emailInput.fill('').catch(() => {});
      await page.waitForTimeout(500);
      await emailInput.pressSequentially(CONFIG.linkedin.email, { delay: 65 });
      await page.waitForTimeout(1500);
    }

    // Mot de passe
    const passSels = [
      'input[autocomplete="current-password"]:visible',
      'input[name="session_password"]:visible',
      'input[id="password"]:visible',
      'input[type="password"]:visible',
    ];
    let passInput = null;
    for (const sel of passSels) {
      const loc = page.locator(sel).first();
      if (await loc.isVisible({ timeout: 3000 }).catch(() => false)) { passInput = loc; break; }
    }
    if (!passInput) {
      passInput = page.locator('input[type="password"]').first();
      await passInput.waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
    }

    await passInput.click().catch(() => {});
    // Meme piege pour le mot de passe : le gestionnaire du navigateur le
    // preremplit, et un mot de passe concatene echoue sans dire pourquoi.
    await passInput.fill('').catch(() => {});
    await page.waitForTimeout(400);
    await passInput.pressSequentially(CONFIG.linkedin.password, { delay: 55 });
    await page.waitForTimeout(900);

    // Valider : bouton S'identifier ou Entrée
    const submitBtn = page.locator('button[type="submit"]:has-text("identifier"), button[data-litms-control-urn*="login"], button:has-text("S\'identifier"), button:has-text("Sign in")').first();
    if (await submitBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
      await submitBtn.click().catch(() => {});
    } else {
      await passInput.press('Enter').catch(() => {});
    }

    await page.waitForLoadState('domcontentloaded', { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(4000);

    if (/\/login|\/checkpoint/i.test(page.url())) {
      log('ATTENTION : LinkedIn demande une vérification (2FA/captcha). Valide manuellement puis relance.');
      return false;
    }
    await context.storageState({ path: AUTH_PATH });
    logOk('Connexion LinkedIn réussie et session sauvegardée.');
  } else {
    logOk('Session LinkedIn valide.');
  }
  return true;
}

// ══════════════════════════ Connexion Le Hibou via LinkedIn ═══════════════════
// Preuve de session Le Hibou, en un seul endroit : le debut du passage la
// consulte pour savoir s'il faut se connecter, la fin pour savoir si la
// session merite d'etre enregistree. Deux copies auraient fini par diverger.
async function estConnecteLeHibou(page) {
  return (await noyau.etatSession(page, {
    marqueurs: [
      '[data-testid="user-menu"]:visible',
      '.navbar-user:visible',
      'nav a[href*="/profil"]:visible',
      'a[href*="/dashboard"]:visible',
    ],
    urlLogin: /\/login|\/signin|\/connexion/i,
  })) === 'connecte';
}

async function seConnecterLeHibou(page, context) {
  log('Ouverture de Le Hibou…');
  await page.goto('https://www.lehibou.com/#connexion', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(2500);
  await fermerBandeauCookies(page);

  // Le Turnstile Cloudflare apparaît AVANT la page de connexion —
  // on le résout d'abord, puis on attend que la vraie page se charge.
  await gererTurnstileSiPresent(page);

  // Attendre que la page post-Turnstile soit chargée
  await page.waitForTimeout(3000);
  // Si on a été redirigé vers une page de vérification, on attend qu'elle se resolve
  const urlCourante = page.url();
  if (/challenge|verify|security/i.test(urlCourante)) {
    log('  Page de vérification Cloudflare encore présente — attente 10 s…');
    await page.waitForTimeout(10000);
    await gererTurnstileSiPresent(page);
    await page.waitForTimeout(3000);
  }

  // Deja connecte ? Le test d'origine comptait la PRESENCE de ces liens dans le
  // DOM. Or « Mon espace » et « /dashboard » vivent dans un menu ou un pied de
  // page rendus meme deconnecte : le robot se croyait alors authentifie et
  // parcourait les annonces pour rien. On exige donc une preuve VISIBLE, et
  // etatSession() refuse de conclure tant qu'un barrage Cloudflare masque la
  // vraie page — un interstitiel ne prouve rien, dans un sens comme dans
  // l'autre.
  const dejaConnecte = await estConnecteLeHibou(page);
  if (dejaConnecte) {
    logOk('Session Le Hibou déjà valide.');
    await context.storageState({ path: AUTH_HB_PATH }).catch(() => {});
    return true;
  }

  // Le bouton LinkedIn est un <a href="https://api.lehibou.com/api/auth/linkedin?…">
  // On cible d'abord data-cy="social-button-linkedin", sinon le href.
  const btnLI = page.locator('[data-cy="social-button-linkedin"], a[href*="api/auth/linkedin"], a[href*="auth/linkedin"]').first();
  if (!(await btnLI.count().catch(() => 0))) {
    logWarn('Bouton « Connexion LinkedIn » introuvable sur lehibou.com.');
    return false;
  }

  // Récupère le href et navigue directement (évite les problèmes de popup)
  const href = await btnLI.getAttribute('href').catch(() => null);
  log(`Connexion Le Hibou via LinkedIn → ${(href || '').slice(0, 80)}…`);

  if (href) {
    await page.goto(href, { waitUntil: 'domcontentloaded', timeout: 30000 });
  } else {
    await btnLI.click({ timeout: 8000 }).catch(() => {});
  }
  await page.waitForTimeout(2000);

  // LinkedIn peut redemander les identifiants pendant le passage OAuth, meme
  // quand la session du site est valide par ailleurs.
  //
  // Le test d'origine portait sur l'URL : /linkedin\.com\/(login|checkpoint)/.
  // Or le tunnel OAuth ne sert pas /login mais /uas/login?session_redirect=… :
  // le « /uas/ » s'intercale, la regex ne mordait pas, et le robot passait
  // devant le formulaire sans rien saisir. Symptome exact releve dans le
  // journal : LinkedIn s'ouvre, aucun mot de passe n'est tape, la ligne
  // « LinkedIn demande les identifiants… » n'apparait jamais, et la connexion
  // Le Hibou finit « incertaine ».
  //
  // On interroge donc la PAGE et non l'URL : un champ mot de passe visible est
  // une preuve directe que LinkedIn attend des identifiants, et cette preuve
  // survivra au prochain remaniement d'adresses.
  if (/linkedin\.com/i.test(page.url())) {
    await fermerBandeauCookies(page);
    const champPass = page.locator(
      'input[autocomplete="current-password"]:visible, input[name="session_password"]:visible, input[type="password"]:visible'
    ).first();

    if (await noyau.visibleSous(champPass, 5000)) {
      log('  LinkedIn demande les identifiants…');
      // L'e-mail peut etre absent : sur l'ecran de re-authentification, seul le
      // mot de passe est demande, le compte etant deja identifie.
      const champEmail = page.locator(
        'input[autocomplete="username"]:visible, input[name="session_key"]:visible, input[id="username"]:visible, input[type="email"]:visible'
      ).first();
      // fill() remplace la valeur entiere : contrairement a pressSequentially,
      // il n'y a rien a vider au prealable, meme si LinkedIn a prerempli.
      if (await champEmail.isVisible({ timeout: 2000 }).catch(() => false)) {
        await champEmail.fill(CONFIG.linkedin.email);
      }
      await champPass.fill(CONFIG.linkedin.password);

      const valider = page.locator(
        'button[type="submit"]:has-text("identifier"), button:has-text("S\'identifier"), button:has-text("Sign in"), button[type="submit"]'
      ).first();
      if (await valider.isVisible({ timeout: 3000 }).catch(() => false)) {
        await valider.click({ timeout: 5000 }).catch(() => {});
      } else {
        await champPass.press('Enter').catch(() => {});
      }
      await page.waitForLoadState('domcontentloaded', { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(2500);

      // Un formulaire toujours la, c'est un refus ou une verification en deux
      // etapes : le dire ici evite de chercher la panne du cote de Le Hibou.
      if (await champPass.isVisible({ timeout: 2000 }).catch(() => false)) {
        logWarn('  LinkedIn refuse toujours la connexion (mot de passe errone, ou verification 2FA a valider a la main).');
      }
    }
  }

  // Bouton d'autorisation LinkedIn (« Autoriser », « Allow », « Continuer »)
  if (/linkedin\.com/i.test(page.url())) {
    for (const sel of ['button:has-text("Autoriser")', 'button:has-text("Allow")', 'button:has-text("Continuer")', '#oauth__auth-form__submit-btn, [data-id="oauth__auth-form__submit-btn"]', 'button[type="submit"]']) {
      const b = page.locator(sel).first();
      if ((await b.count().catch(() => 0)) && (await b.isVisible().catch(() => false))) {
        await b.click({ timeout: 5000 }).catch(() => {});
        await page.waitForLoadState('domcontentloaded', { timeout: 15000 }).catch(() => {});
        await page.waitForTimeout(2000);
        break;
      }
    }
  }

  // Attendre le retour sur lehibou.com (/code ou /dashboard)
  await page.waitForURL(/lehibou\.com/, { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(3000);

  // Sondage repete plutot qu'une lecture unique : au retour d'OAuth, l'en-tete
  // du compte est rendu cote client et n'existe pas encore trois secondes apres
  // la redirection. Une seule lecture concluait donc « incertaine » sur une
  // connexion qui venait d'aboutir.
  const okApres = await noyau.attendreConnecte(
    async () => (await page.locator('[data-testid="user-menu"], .navbar-user, a[href*="/profil"], a[href*="/dashboard"]')
      .first().count().catch(() => 0)) > 0,
    { tentatives: 6, delaiMs: 1500, log: log, nom: 'Session Le Hibou' }
  );
  if (okApres) {
    logOk('Connexion Le Hibou réussie.');
    await context.storageState({ path: AUTH_HB_PATH }).catch(() => {});
    return true;
  }
  logWarn('Connexion Le Hibou incertaine — poursuite quand même.');
  return true;
}

// ══════════════════════════ Extraction d'une annonce ════════════════════════
// Lecture d'une annonce.
//
// Mesure sur Suivi.csv : 93 des 95 lignes Le Hibou portaient le titre
// « Nous respectons votre vie privee. » — le bandeau de consentement, pas
// l'annonce. Et l'employeur etait vide dans les 93. Autrement dit ce robot
// n'avait quasiment jamais lu une offre : il notait un dialogue de cookies,
// et le CSV enregistrait « Traitee ».
//
// La cause : « le premier h1 de la page ». Le bandeau du Hibou en porte un et
// il est injecte en tete du document, donc il gagnait. La description, elle,
// se rabattait sur le texte entier du body, consentement compris — ce qui
// nourrissait l'IA avec une politique de cookies.
//
// Desormais rien n'est lu « en premier » : tout ce qui n'appartient pas a
// l'annonce est ecarte d'abord (dialogues, bandeaux de consentement, menus,
// pied de page), et un titre qui ressemble encore a du consentement est
// refuse. Sans titre, l'appelant marque l'annonce illisible et passe — ce qui
// vaut infiniment mieux qu'une note sur un texte juridique.
async function extraireAnnonce(page) {
  // SPA Vue/Nuxt : attendre que le contenu principal soit rendu
  await page.waitForSelector('h1, .annonce__title, [class*="annonce"]', { timeout: 12000 }).catch(() => {});
  await page.waitForTimeout(1500);

  const brut = await page.evaluate(() => {
    const propre = (t) => String(t || '').replace(/\s+/g, ' ').trim();

    const SELECTEURS_PARASITES = [
      '[role="dialog"]', 'dialog', '[aria-modal="true"]',
      '#didomi-host', '#onetrust-consent-sdk', '#tarteaucitronRoot', '#axeptio_overlay',
      '[class*="cookie"]', '[id*="cookie"]', '[class*="Cookie"]',
      '[class*="consent"]', '[id*="consent"]', '[class*="Consent"]',
      '[class*="rgpd"]', '[class*="gdpr"]',
      'nav', 'header', 'footer', 'script', 'style', 'noscript',
    ].join(', ');
    const parasites = Array.from(document.querySelectorAll(SELECTEURS_PARASITES));
    const dansParasite = (el) => parasites.some((p) => p !== el && p.contains(el)) || parasites.includes(el);

    // Un titre de consentement reste reconnaissable meme hors dialogue : le
    // bandeau n'est pas toujours balise comme tel.
    const CONSENTEMENT = /vie priv[ée]e|cookies?|consentement|vos pr[ée]f[ée]rences|respectons|politique de confidentialit/i;

    const titre = (() => {
      // Le titre de l'onglet d'abord : la fiche n'a pas de h1, et le premier
      // bloc « title » y est un libelle (« Experience », « Mission externe »).
      const onglet = propre(document.title).split(/\s+-\s+Mission freelance\b|\s*\|\s*LeHibou/i)[0].trim();
      if (onglet.length >= 5 && !/^lehibou$/i.test(onglet) && !CONSENTEMENT.test(onglet)) return onglet;
      const candidats = Array.from(document.querySelectorAll(
        'h1, .annonce__title, [class*="annonce"] h1, [class*="title"], [class*="Title"]'));
      for (const el of candidats) {
        if (dansParasite(el)) continue;
        const t = propre(el.innerText);
        if (t.length < 5 || t.length > 160) continue;
        if (CONSENTEMENT.test(t)) continue;
        return t;
      }
      return '';
    })();

    // Le texte, en sautant les sous-arbres parasites plutot qu'en clonant le
    // document : la page doit rester intacte, le bouton « Postuler » sera
    // clique dessus juste apres.
    const texteUtile = (racine) => {
      let sortie = '';
      const parcourir = (n) => {
        if (n.nodeType === 3) { sortie += n.nodeValue + ' '; return; }
        if (n.nodeType !== 1) return;
        if (parasites.includes(n)) return;
        const st = getComputedStyle(n);
        if (st.display === 'none' || st.visibility === 'hidden') return;
        for (const enfant of n.childNodes) parcourir(enfant);
      };
      parcourir(racine);
      return propre(sortie);
    };

    const racine = document.querySelector('main, article, [class*="annonce"]') || document.body;
    const texte = texteUtile(racine);

    let employeur = '';
    for (const sel of ['[class*="company"]', '[class*="client"]', '[class*="entreprise"]',
      '[class*="Company"]', '[class*="Client"]']) {
      for (const el of Array.from(document.querySelectorAll(sel))) {
        if (dansParasite(el)) continue;
        const t = propre(el.innerText).split('\n')[0].trim();
        if (t && t.length < 80 && !CONSENTEMENT.test(t)) { employeur = t; break; }
      }
      if (employeur) break;
    }

    return { titre, texte, employeur };
  }).catch(() => ({ titre: '', texte: '', employeur: '' }));

  // Les montants, durees et lieux sont cherches dans le texte de l'annonce et
  // non dans celui de la page : le pied de page du Hibou contient « Paris »,
  // et il devenait le lieu de la mission.
  const texte = brut.texte || '';
  const mTJM = texte.match(/(\d{3,4})\s*€\s*(?:\/\s*)?jour/i)
    || texte.match(/TJM\s*:?\s*([^\n]{3,40})/i);
  const mDuree = texte.match(/([1-9][0-9]?\s*mois)/i)
    || texte.match(/([1-9][0-9]?\s*(?:semaines?|ans?))/i);
  const mLieu = texte.match(/\b(Remote|T[ée]l[ée]travail|Distanciel|Hybride[^\n,]{0,30}|\d+\s*%[^\n,]{0,20}|Paris[^\n,]{0,20}|Lyon[^\n,]{0,15})/i);
  const lieu = mLieu ? mLieu[1].replace(/(\S)\s+T[ée]l[ée]travail.*$/i, '$1').trim() : '';

  return {
    nom: brut.titre || '',
    employeur: String(brut.employeur || '').slice(0, 80),
    lieu,
    tjm: mTJM ? (mTJM[1] + (mTJM[0].includes('€') ? ' €/jour' : '')).trim() : '',
    duree: mDuree ? mDuree[1].trim() : '',
    description: texte.slice(0, 9000),
  };
}

// ══════════════════════════ Formulaire de candidature ════════════════════════
// Le Hibou : popup avec éditeur riche ProseMirror (lettre) + textareas pour
// les questions de présélection + bouton « Postuler ».
async function remplirPopupCandidature(page, lettre) {
  // Mission publiee par une ESN : une fenetre d'information precede le formulaire.
  const compris = page.locator('button:has-text("je postule")').first();
  if (await compris.isVisible().catch(() => false)) {
    log('    Mission externe : passage au formulaire.');
    const avant = await noyau.temoinEnvoi(page);
    await compris.click({ timeout: 5000 }).catch(() => {});
    const direct = await noyau.preuveEnvoi(page, avant, { attente: 4000 });
    if (direct.etat === 'envoyee') { logOk('Candidature envoyée : ' + direct.message); return 'envoyee'; }
  }
  // Attendre que la popup soit visible
  const popup = page.locator('.popup-content, [class*="annonce-application-form"], [class*="popup" i]').first();
  await popup.waitFor({ state: 'visible', timeout: 12000 }).catch(() => {});
  await page.waitForTimeout(1200);

  // 1) Éditeur riche ProseMirror (lettre de motivation)
  const prosemirror = page.locator('.ProseMirror, [contenteditable="true"][role="textbox"]').first();
  if ((await prosemirror.count().catch(() => 0)) && (await prosemirror.isVisible().catch(() => false))) {
    // On efface le placeholder et on tape la lettre
    await prosemirror.click({ timeout: 3000 }).catch(() => {});
    await prosemirror.evaluate((el) => { el.innerHTML = ''; }).catch(() => {});
    await prosemirror.fill(lettre).catch(async () => {
      // fill ne fonctionne pas sur contenteditable → on tape caractère par caractère
      await prosemirror.evaluate((el, txt) => {
        el.focus();
        el.innerHTML = '';
        const evt = new InputEvent('input', { bubbles: true, data: txt, inputType: 'insertText' });
        document.execCommand('insertText', false, txt);
        el.dispatchEvent(evt);
      }, lettre).catch(() => {});
    });
    logOk('    Lettre de motivation insérée.');
  } else {
    logWarn('Éditeur de lettre introuvable.');
    // Pas de fenetre du tout : cliquer « Postuler » ne ferait que rouvrir la fiche.
    if (!(await page.locator('.annonce-application-form').first().isVisible().catch(() => false))) return 'manuelle';
  }

  // 2) Questions de présélection (textarea)
  const textareas = page.locator('.annonce-application-form textarea, [class*="application-form"] textarea, .form-group textarea');
  const nT = await textareas.count().catch(() => 0);
  for (let i = 0; i < nT; i++) {
    const ta = textareas.nth(i);
    if (!(await ta.isVisible().catch(() => false))) continue;
    const val = (await ta.inputValue().catch(() => '')) || '';
    if (val.trim()) continue;
    // Le libelle rattache a CE champ : une liste a part se decalait.
    const question = await ta.evaluate((el) => {
      const l = (el.labels && el.labels[0]) || (el.closest('.form-group') || el.parentElement).querySelector('label');
      return ((l && l.textContent) || el.getAttribute('aria-label') || el.placeholder || '').replace(/\s+/g, ' ').trim();
    }).catch(() => '');
    log(`    Question de présélection : « ${question.slice(0, 70)} »`);
    const reponse = question ? await repondreQuestionTexte(question) : '';
    if (!reponse) { logWarn('    Question sans réponse sûre : candidature laissée à la main.'); return 'manuelle'; }
    await ta.fill(reponse).catch(() => {});
    log(`    Réponse : ${reponse.slice(0, 60)}…`);
    await sleep(300);
  }

  // 3) Bouton « Postuler »
  const btnPostuler = page.locator('.v-overlay--active button:has-text("Postuler"), .annonce-application-form button[type="submit"]').last()
    .or(page.locator('.annonce-application-form button').last()).first();
  if (!(await btnPostuler.count().catch(() => 0))) {
    logWarn('Bouton « Postuler » introuvable dans la popup.');
    return 'manuelle';
  }
  await btnPostuler.scrollIntoViewIfNeeded().catch(() => {});
  const avant = await noyau.temoinEnvoi(page);
  await btnPostuler.click({ timeout: 6000 }).catch(() => {});
  const preuve = await noyau.preuveEnvoi(page, avant, { formulaire: '.annonce-application-form' });
  if (preuve.etat === 'envoyee') logOk('Candidature envoyée : ' + preuve.message);
  else logWarn(preuve.message);
  return preuve.etat;
}

// ══════════════════════════ Programme principal ══════════════════════════════
(async () => {
  if (!CONFIG.linkedin || !CONFIG.linkedin.email || !CONFIG.linkedin.password) {
    logErr('⛔ Identifiants LinkedIn manquants dans config.json (onglet LinkedIn).');
    process.exit(1);
  }

  logTitre('Lancement du navigateur…');

  // On choisit le meilleur fichier de session disponible :
  // auth-lehibou.json en priorité (session LH + cookies LI dedans),
  // sinon auth-linkedin.json (pour que LinkedIn soit déjà connecté dans Edge).
  const sessionPath = fs.existsSync(AUTH_HB_PATH) ? AUTH_HB_PATH
    : fs.existsSync(AUTH_PATH) ? AUTH_PATH : null;


  let context;
  const baseOpts = {
    headless: false,
    args: ['--disable-blink-features=AutomationControlled', '--start-maximized', '--no-first-run'],
    ignoreDefaultArgs: ['--enable-automation'],
    viewport: null, locale: 'fr-FR', timezoneId: 'Europe/Paris',
  };

  try {
    context = await chromium.launchPersistentContext('', { ...baseOpts, channel: 'msedge' });
    logOk('Edge lancé par son canal natif — Turnstile contourné.');
  } catch (err) {
    logWarn(`Edge indisponible (${err.message}) → Chromium standard.`);
    context = await chromium.launchPersistentContext('', {
      ...baseOpts,
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    });
  }

  // storageState est ignore par launchPersistentContext : on rejoue la session a la main.
  if (sessionPath) await noyau.injecterSession(context, sessionPath, log);
  // La session LinkedIn vient TOUJOURS de auth-linkedin.json, que le robot
  // LinkedIn tient a jour. Celle copiee dans auth-lehibou.json vieillit sans
  // que personne ne la renouvelle : le 07/10, son li_at avait disparu, LinkedIn
  // s'ouvrait deconnecte et le robot butait sur un formulaire qu'il ne
  // reconnaissait pas. On efface donc les cookies LinkedIn rejoues depuis
  // auth-lehibou.json avant de poser les bons, plutot que de melanger deux
  // sessions.
  if (sessionPath === AUTH_HB_PATH && fs.existsSync(AUTH_PATH)) {
    await context.clearCookies({ domain: /linkedin\.com$/ }).catch(() => {});
    await noyau.injecterSession(context, AUTH_PATH, log);
  }
  let page = context.pages()[0] || await context.newPage();
  page.on('pageerror', () => {});

  const { statutParUrl, candidatureParUrl, maxId } = readExistingCsv();
  let nextId = maxId;
  let nouvelles = 0, ignorees = 0, envoyees = 0, echecs = 0, aReprendre = 0;

  try {
    // ── 1. Connexion LinkedIn ──
    const liOk = await seConnecterLinkedIn(page, context);
    if (!liOk) throw new Error('Connexion LinkedIn impossible.');

    // ── 2. Connexion Le Hibou via LinkedIn ──
    const hbOk = await seConnecterLeHibou(page, context);
    if (!hbOk) throw new Error('Connexion Le Hibou impossible.');

    // ── 3. Recherche d'annonces : chaque recherche enregistree, toutes ses pages ──
    // Lecture des liens de la page courante.
    const liensDeLaPage = () => page.$$eval('a[href]', (as) =>
      as.map((a) => a.href.split('?')[0].split('#')[0])
        .filter((h) => /lehibou\.com\/annonce\/[0-9a-f-]{30,}/.test(h))
    ).catch(() => []);

    // Le lien colle depuis le navigateur porte deja « page=1 » : ajouter
    // « &page=2 » a la suite donnait « page=1&page=2 », que Nuxt lit comme un
    // tableau et ignore — on restait sur la page 1 a chaque tour. On remplace
    // donc le parametre au lieu de l'empiler.
    const urlPage = (base, n) => {
      try {
        const u = new URL(base);
        u.searchParams.set('page', String(n));
        return u.toString();
      } catch {
        return base.replace(/([?&])page=\d+/i, '$1page=' + n) === base
          ? base + (base.includes('?') ? '&' : '?') + 'page=' + n
          : base.replace(/([?&])page=\d+/i, '$1page=' + n);
      }
    };

    // Le rendu de la liste prend parfois plusieurs secondes (SSR + hydratation
    // Nuxt, Turnstile). Un delai fixe de 2,5 s faisait lire une page encore
    // vide : le script croyait la recherche terminee des la deuxieme page.
    const attendreListe = async (empreinteAvant) => {
      let liens = [], stables = 0;
      for (let t = 0; t < 10; t++) {
        liens = await liensDeLaPage();
        if (liens.length && liens.join('|') !== empreinteAvant) return liens;
        // Liste deja rendue mais identique : c'est bien la meme page, pas un
        // chargement en cours — inutile d'attendre les douze secondes.
        if (liens.length && ++stables >= 4) return liens;
        await page.waitForTimeout(1200);
      }
      return liens;
    };

    // Le composant de pagination annonce le nombre de pages : on sait alors si
    // l'on s'arrete parce qu'il n'y a plus rien, ou parce qu'une page n'a pas
    // repondu.
    const nombreDePages = () => page.evaluate(() => {
      const zones = document.querySelectorAll('.molecule-pagination, .m-pagination, nav[role="navigation"], [class*="pagination"]');
      const nums = [];
      zones.forEach((z) => z.querySelectorAll('a, button, [role="button"]').forEach((b) => {
        const n = parseInt((b.textContent || '').trim(), 10);
        if (Number.isFinite(n)) nums.push(n);
        const m = (b.getAttribute('href') || '').match(/[?&]page=(\d+)/);
        if (m) nums.push(Number(m[1]));
      }));
      return nums.length ? Math.max(...nums) : 0;
    }).catch(() => 0);

    // Le clic sur « suivant » n'etait jamais verifie : quand la nav n'etait pas
    // reconnue, le script annoncait « derniere page » des la premiere. On tente
    // donc d'abord l'URL paginee, puis le clic, et dans les deux cas on
    // controle que la liste d'annonces a reellement change.
    const allerPageSuivante = async (base, n) => {
      const empreinteAvant = (await liensDeLaPage()).join('|');

      await page.goto(urlPage(base, n), { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
      await fermerBandeauCookies(page);
      await gererTurnstileSiPresent(page);
      if ((await attendreListe(empreinteAvant)).join('|') !== empreinteAvant) return 'url';

      // Le parametre est ignore : on revient au clic sur le composant de
      // pagination, en cherchant partout et pas seulement dans une nav connue.
      const clique = await page.evaluate((cible) => {
        const cands = Array.from(document.querySelectorAll('button, a, [role="button"]'))
          .filter((b) => !b.disabled && b.getAttribute('aria-disabled') !== 'true');
        const txt = (b) => ((b.textContent || '') + ' ' + (b.getAttribute('aria-label') || '')).trim();
        const versPage = (b) => {
          const m = (b.getAttribute('href') || '').match(/[?&]page=(\d+)/);
          return m ? Number(m[1]) : 0;
        };
        // 1) le lien qui pointe explicitement vers page=N — les fleches du
        //    composant ne contiennent qu'un SVG, sans texte ni aria-label, et
        //    les chercher par leur libelle ne donnait jamais rien ;
        // 2) le numero de page vise, 3) une fleche « suivant ».
        const choisi = cands.find((b) => versPage(b) === cible)
          || cands.find((b) => txt(b).replace(/\s+/g, '') === String(cible))
          || cands.find((b) => /suivant|next|page suivante|›|»|→/i.test(txt(b)));
        if (!choisi) return false;
        choisi.scrollIntoView({ block: 'center' });
        choisi.click();
        return true;
      }, n).catch(() => false);

      if (!clique) return null;
      await page.waitForTimeout(1500);
      return (await attendreListe(empreinteAvant)).join('|') !== empreinteAvant ? 'clic' : null;
    };

    const tousLiens = new Set();
    for (let r = 0; r < URLS.length; r++) {
      const base = URLS[r];
      if (URLS.length > 1) logTitre(`\n── Recherche ${r + 1}/${URLS.length}`);
      log(`Ouverture de la recherche : ${base.slice(0, 80)}…`);
      // On force page=1 : un lien copie alors qu'on etait sur la page 3 aurait
      // sinon fait commencer la lecture au milieu des resultats.
      await page.goto(urlPage(base, 1), { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
      await fermerBandeauCookies(page);
      await gererTurnstileSiPresent(page);
      await attendreListe('');

      const nbPages = await nombreDePages();
      const plafond = Math.min(MAX_PAGES, nbPages || MAX_PAGES);
      if (nbPages > 1) log(`  ${nbPages} page(s) de resultats annoncee(s)${nbPages > MAX_PAGES ? ` — plafonne a ${MAX_PAGES}` : ''}.`);

      let empreintePrecedente = '';
      for (let numPage = 1; numPage <= plafond; numPage++) {
        if (numPage > 1) {
          const voie = await allerPageSuivante(base, numPage);
          if (!voie) { logWarn(`  Page ${numPage} inaccessible : lecture arretee a la ${numPage - 1}e.`); break; }
          if (numPage === 2) log(`  Pagination via ${voie === 'url' ? 'l\'URL (?page=N)' : 'le bouton suivant'}.`);
        }

        const liensPage = await liensDeLaPage();
        const empreinte = liensPage.join('|');
        const avant = tousLiens.size;
        liensPage.forEach((l) => tousLiens.add(l));
        const ajout = tousLiens.size - avant;
        log(`  Page ${numPage} : ${liensPage.length} annonce(s) lue(s), ${ajout} nouvelle(s), ${tousLiens.size} au total.`);

        // On ne s'arrete que si la page est vide ou rejoue la precedente.
        // « zero nouvelle annonce » est normal quand deux recherches
        // enregistrees se recouvrent : s'y fier coupait la lecture des la
        // deuxieme page alors qu'il restait des offres a decouvrir.
        if (!liensPage.length) { log('  Page vide : recherche terminee.'); break; }
        if (numPage > 1 && empreinte === empreintePrecedente) { log('  Page identique a la precedente : recherche terminee.'); break; }
        empreintePrecedente = empreinte;
      }
    }

    const liens = [...tousLiens];
    logTitre(`${liens.length} annonces trouvées sur ${URLS.length} recherche(s).`);

    // ── 4. Traitement de chaque annonce ──
    const aRetenter = (url) => !statutParUrl.has(url) || candidatureParUrl.get(url) === 'Échec';
    const prog = noyau.creerProgression({ log, logTitre, logDetail });
    prog.prevoir(liens.filter(aRetenter).length);
    for (const url of liens) {
      // Une candidature en echec merite une nouvelle tentative : c'est presque
      // toujours un incident de page, pas un refus de l'employeur.
      if (statutParUrl.has(url) && candidatureParUrl.get(url) !== 'Échec') { ignorees++; continue; }

      page = await noyau.pageVivante(page);
      prog.suivante(url);
      try {
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await page.waitForTimeout(2000);
        await fermerBandeauCookies(page);
        await gererTurnstileSiPresent(page);

        const info = await extraireAnnonce(page);
        if (!info.nom || info.description.length < 60) {
          logWarn('Annonce illisible — ignorée.');
          continue;
        }
        log(`  ${C.gras}« ${info.nom} »${C.reset} — ${info.employeur || '?'} ${C.gris}(${info.lieu || '?'} · TJM ${info.tjm || '?'})${C.reset}`);

        log('  Scoring IA…');
        let resultat;
        try { resultat = await scorerOffre(info); }
        catch (e) { logErr(`Scoring impossible : ${e.message}`); echecs++; continue; }
        log(`  Score : ${couleurScore(resultat.score)} — ${resultat.decision || ''}`);

        nextId++;
        const ligne = {
          Source: 'LeHibou', ID_offre: nextId, 'Lien offre': url,
          date_scrap: formatDateHeure(), TJM: info.tjm, lieu: info.lieu, duree: info.duree,
          nom: info.nom, Employeur: info.employeur,
          score: resultat.score, justification: resultat.justification || '',
          lettre_motivation: resultat.lettre_motivation || '',
          etat_traitement: 'Traitée', candidature: '',
        };
        noyau.offreEnCours(ligne);

        // ── 5. Candidature si score ≥ seuil ──
        if (resultat.score >= SCORE_THRESHOLD && !ligne.lettre_motivation) {
          logWarn('Offre retenue sans lettre, même redemandée : candidature non envoyée.');
          ligne.candidature = noyau.SANS_LETTRE;
          aReprendre++;
        } else if (resultat.score >= SCORE_THRESHOLD) {
          // Chercher le bouton « Postuler » sur la fiche
          const btnPostuler = page.locator('button:has-text("Postuler"), a:has-text("Postuler")').first();
          if (!(await btnPostuler.count().catch(() => 0)) || !(await btnPostuler.isVisible().catch(() => false))) {
            logWarn('  Pas de bouton « Postuler » — peut-être déjà postulé ou annonce expirée.');
            ligne.candidature = 'Bouton absent';
          } else {
            log('  Ouverture du formulaire de candidature…');
            await btnPostuler.click({ timeout: 6000 }).catch(() => {});
            await page.waitForTimeout(2000);
            const issue = await remplirPopupCandidature(page, resultat.lettre_motivation || '');
            ligne.candidature = { envoyee: 'Envoyée', inconnue: 'À vérifier', manuelle: 'À faire manuellement' }[issue] || 'Échec';
            if (issue === 'envoyee') envoyees++; else if (issue === 'refusee') echecs++; else aReprendre++;
            // Fermer la popup si elle est encore ouverte
            const fermer = page.locator('.popup__close, button[aria-label*="fermer" i], button:has-text("×"), button:has-text("Fermer")').first();
            if ((await fermer.count().catch(() => 0)) && (await fermer.isVisible().catch(() => false))) {
              await fermer.click({ timeout: 3000 }).catch(() => {});
            }
          }
        } else {
          log(`  ${C.gris}Score sous le seuil (${SCORE_THRESHOLD}) — pas de candidature.${C.reset}`);
        }

        appendRowToCsv(ligne);
        statutParUrl.set(url, 'Traitée');
        nouvelles++;
        await sleep(1500);
      } catch (e) {
        logErr(`Erreur sur cette annonce : ${e.message}`);
        echecs++;
      }
    }

    logTitre(`\n────────── Bilan Le Hibou ──────────`);
    prog.bilan();
    noyau.bilanSelecteurs(logWarn);
    log(`Annonces analysées : ${nouvelles}`);
    log(`Déjà connues       : ${ignorees}`);
    log(`Candidatures env.  : ${C.vert}${C.gras}${envoyees}${C.reset}`);
    log(`À faire ou vérifier : ${aReprendre}`);
    log(`Échecs             : ${echecs ? C.rouge : ''}${echecs}`);
  } catch (err) {
    logErr('Erreur pendant le script : ' + err.message);
    process.exitCode = 1;   // sinon un passage coupe en route s'affichait « OK »
  } finally {
    noyau.cloturerCsv(CSV_PATH, log);   // le suivi d'abord : une candidature partie doit s'y retrouver
    // Sur preuve seulement : voir noyau.sauvegarderSession.
    await noyau.sauvegarderSession(context, AUTH_HB_PATH, {
      verifier: () => estConnecteLeHibou(page), log, logWarn, nom: 'Session Le Hibou',
    });
    await context.close().catch(() => {});
    log('Navigateur fermé.');
  }
})();