// ─────────────────────────────────────────────────────────────────────────────
//  APOST — Les Jeudis (lesjeudis.com)
//  1. Ouverture de lesjeudis.com/login (ex /user/login), refus des cookies
//     (bandeau Civic Cookie Control, bouton « Reject All »).
//  2. Connexion par « Se connecter avec LinkedIn », avec repli sur l'e-mail et
//     le mot de passe Les Jeudis s'ils sont renseignes dans les Reglages.
//  3. Ouverture de l'URL de recherche, puis lecture de TOUTES les pages.
//  4. Lecture de chaque offre. Les pages Les Jeudis sont servies par Next.js et
//     embarquent l'annonce complete dans <script id="__NEXT_DATA__"> : c'est la
//     source la plus fiable, le DOM ne sert que de repli.
//  5. Scoring IA avec Regles.txt.
//  6. Au-dessus du seuil, si l'offre porte « Application rapide » : l'assistant
//     de candidature en trois etapes est rempli par l'IA (coordonnees, CV et
//     lettre de motivation en PDF, verification) puis envoye.
//     Les offres marquees « Postuler » renvoient vers le site du recruteur :
//     comme sur Welcome To The Jungle, elles sont analysees et notees, et le
//     suivi indique qu'elles restent a faire a la main.
//  7. Une ligne dans output/Suivi.csv par offre, quoi qu'il arrive.
// ─────────────────────────────────────────────────────────────────────────────
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const { chargerConfig, ROOT } = require('../config/config-loader');
const noyau = require('../config/noyau');
const cvCible = require('../config/cv-cible');

const CONFIG = chargerConfig();
const AUTH_LJ_PATH = path.join(ROOT, 'config', 'auth-lesjeudis.json');
const AUTH_LI_PATH = path.join(ROOT, 'config', 'auth-linkedin.json');
const CSV_PATH     = path.join(ROOT, (CONFIG.fichiers && CONFIG.fichiers.csv) || 'output/Suivi.csv');
const REGLES_PATH  = path.join(ROOT, (CONFIG.fichiers && CONFIG.fichiers.regles) || 'config/Regles.txt');
// Resolution deleguee au noyau : le launcher enregistre parfois le nom nu
// du PDF, sans le dossier assets/ ou il l'a pourtant depose.
const CV_GENERIQUE = noyau.cheminCv(CONFIG, ROOT);
// Le CV joint a la candidature : celui depose dans les Reglages, ou celui que
// cvCible fabrique pour l'annonce en cours quand l'option est activee pour
// cette plateforme. Repose sur CV_GENERIQUE avant chaque offre.
let CV_PDF_PATH = CV_GENERIQUE;
const CSV_HEADERS  = ['Source','ID_offre','Lien offre','date_scrap','TJM','lieu','duree','nom','Employeur','score','justification','lettre_motivation','etat_traitement','candidature'];

const BASE = 'https://lesjeudis.com';
const LJ = CONFIG.lesjeudis || {};
const LI = CONFIG.linkedin || {};
// Sans les deux identifiants LinkedIn, le detour par l'OAuth ne peut pas
// aboutir : on va directement au formulaire e-mail / mot de passe.
const LI_PRET = !!(LI.email && LI.password);
// Jusqu'a trois recherches enregistrees, parcourues dans le meme passage.
const URLS      = noyau.urlsPlateforme(CONFIG, 'lesjeudis', 'Les Jeudis');
const SEUIL     = Number(LJ.scoreThresholdCandidature) || 70;
const MAX_PAGES = Number(LJ.maxPages) || 15;

// L'assistant compte trois etapes (coordonnees, fichiers, verification). On en
// autorise quelques-unes de plus : certaines offres ajoutent un questionnaire
// de presélection entre les deux premieres.
// Un envoi de deux PDF sur une connexion lente prend du temps : le site n'active
// le bouton « Continuer » qu'une fois les fichiers deposes.

// -- Journal --------------------------------------------------------------
// Mise en forme commune a tous les robots (noyau.creerJournal) : meme
// horodatage, meme etiquette de robot, memes niveaux. Deux terminaux ouverts
// cote a cote se relisent enfin de la meme facon, et les avertissements
// partent sur stderr au lieu de se noyer dans le flot ordinaire.
const C = noyau.COULEURS;
const { log, logOk, logWarn, logErr, logTitre, logDetail } = noyau.creerJournal('LesJeudis');
function couleurScore(s) {
  if (s >= SEUIL) return C.vert + C.gras + s + '/100' + C.reset;
  if (s >= 50) return C.jaune + s + '/100' + C.reset;
  return C.rouge + s + '/100' + C.reset;
}
const sleep = noyau.sleep;
function formatDateHeure(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

// ══════════════════════════ CSV ══════════════════════════════════════════════
function csvEscape(v) {
  const s = (v == null) ? '' : String(v);
  if (/[";\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}
function parseCsvContent(content) {
  const rows = []; let row = []; let field = ''; let dg = false;
  for (let i = 0; i < content.length; i++) {
    const c = content[i];
    if (dg) { if (c === '"' && content[i + 1] === '"') { field += '"'; i++; } else if (c === '"') dg = false; else field += c; }
    else if (c === '"') dg = true;
    else if (c === ';') { row.push(field); field = ''; }
    else if (c === '\r') { /* ignore */ }
    else if (c === '\n') { row.push(field); field = ''; rows.push(row); row = []; }
    else field += c;
  }
  if (field.length > 0 || row.length > 0) { row.push(field); rows.push(row); }
  return rows;
}
function lireCsvExistant() {
  if (!fs.existsSync(CSV_PATH)) return { connus: new Set(), maxId: 0 };
  const contenu = fs.readFileSync(CSV_PATH, 'utf-8').replace(/^﻿/, '');
  const rows = parseCsvContent(contenu);
  const connus = new Set(); let maxId = 0;
  const idxId = CSV_HEADERS.indexOf('ID_offre');
  const idxUrl = CSV_HEADERS.indexOf('Lien offre');
  for (let i = 1; i < rows.length; i++) {
    const cols = rows[i];
    if (cols.length < CSV_HEADERS.length) continue;
    const id = parseInt(cols[idxId], 10);
    if (!isNaN(id) && id > maxId) maxId = id;
    if (cols[idxUrl]) connus.add(cols[idxUrl].trim());
  }
  return { connus, maxId };
}
function ajouterCsv(ligne) {
  // Ecriture deleguee au noyau : si Suivi.csv est ouvert dans Excel, la ligne
  // attend au lieu d'etre perdue alors que la candidature, elle, est partie.
  noyau.ecrireCsvBrut(
    CSV_PATH,
    CSV_HEADERS.join(';'),
    CSV_HEADERS.map((h) => csvEscape(ligne[h])).join(';'),
    log
  );
}

// ══════════════════════════ IA ═══════════════════════════════════════════════
function parseJsonSouple(texte) {
  const parsed = noyau.parseJsonIA(texte);
  if (!parsed) throw new Error('Reponse IA illisible : ' + String(texte || '').slice(0, 160));
  return parsed;
}
async function appelIATexte(prompt) {
  return noyau.appelIA(prompt, { ia: CONFIG.ia, log: log });
}


async function scorerOffre(info, regles) {
  const prompt = `Tu es un expert en recrutement IT.
Voici les regles de calcul du score et le CV de reference :

${regles}

---
Offre Les Jeudis a evaluer :
Titre : ${info.nom}
Employeur : ${info.employeur || 'non precise'}
Lieu : ${info.lieu || 'non precise'}
Contrat : ${info.contrat || 'non precise'}
Salaire : ${info.salaire || 'non precise'}
Experience demandee : ${info.experience || 'non precisee'}
Teletravail : ${info.teletravail || 'non precise'}
Competences citees : ${info.competences || '-'}
Langues : ${info.langues || '-'}

Descriptif du poste :
${info.description}

---
Applique STRICTEMENT le bareme (exclusions, regles salaire incluses).
Reponds UNIQUEMENT avec un JSON valide :
{
  "score": <0-100>,
  "decision": "<label court>",
  "justification": "<2-4 phrases>",
  "lettre": "<si score >= ${SEUIL} : une lettre de motivation de 130 a 180 mots, en francais, qui sonne comme ecrite a la main par quelqu'un de presse et sincere. Cette lettre est collee telle quelle dans le formulaire du site, qui la plafonne a 1500 caracteres : reste bien en dessous.

INTERDICTIONS : n'ouvre jamais par « Votre recherche d'un X resonne avec mon parcours » ni variante ; ne termine jamais par « je serais ravi d'echanger sur la maniere dont mon profil pourrait contribuer » ; evite « profil hybride », « vision technique et strategique », « force de proposition », « passionne par ». N'aligne pas quatre certifications a la suite. Ne mets ni objet, ni en-tete, ni formule de politesse finale, ni signature : la mise en page du courrier les ajoute.

A FAIRE : commence par un fait concret tire du CV ou par ce qui accroche dans CETTE offre. Cite un ou deux elements precis de l'annonce (un outil, un contexte, une mission). Varie l'ouverture et la longueur des phrases. Deux ou trois paragraphes courts separes par une ligne vide. Sinon, score sous le seuil : chaine vide.>"
}`;
  return noyau.noterOffre(prompt, { appel: appelIATexte, seuil: SEUIL, champ: 'lettre', journal: logWarn });
}



// ══════════════════════════ Identite du candidat ═════════════════════════════
// Les coordonnees de l'assistant sont deja pre-remplies par le compte Les
// Jeudis. On ne les ecrase jamais : ces valeurs ne servent qu'a completer un
// champ reste vide, le telephone en pratique.
function infosCandidat(regles) {
  const id = noyau.identiteCandidat(regles);
  const morceaux = (id.nom || '').split(/\s+/).filter(Boolean);
  return {
    complet: id.nom || '',
    prenom: morceaux[0] || '',
    nom: morceaux.slice(1).join(' '),
    mail: (CONFIG.gmail && CONFIG.gmail.email) || id.email || '',
    tel: LI.telephone || id.telephone || '',
  };
}

// ══════════════════════════ Lettre de motivation en PDF ══════════════════════
// L'assistant Les Jeudis n'a pas de champ « lettre » : il attend des pieces
// jointes. La lettre part donc en PDF, mise en page comme un vrai courrier,
// aux cotes du CV.

// Le recruteur voit le nom du fichier : il porte donc celui du candidat, pas
// un identifiant technique. Les accents sont retires, certains gestionnaires de
// pieces jointes les rendent illisibles.
function nomFichierLettre(inf) {
  const base = (inf.complet || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return base ? `Lettre_de_motivation_${base}.pdf` : 'Lettre_de_motivation.pdf';
}


// ══════════════════════════ Navigateur ═══════════════════════════════════════
// Playwright ouvre Edge sur un profil temporaire qu'il cree lui-meme
// (launchPersistentContext('')) : rien n'exige que l'Edge de l'utilisateur soit
// ferme. Ce robot appelait pourtant « taskkill /F /IM msedge.exe », qui ne fait
// pas la difference entre une fenetre de navigation et l'Edge pilote par un
// autre robot. Deux robots lances a la suite, et le premier perdait son
// navigateur en pleine course : France Travail est mort dix-neuf secondes apres
// son demarrage, pendant la saisie de son code de securite.

// Bandeau Civic Cookie Control (#ccc). « Reject All » refuse tout ce qui n'est
// pas essentiel : c'est le choix le plus protecteur, et celui que
// l'utilisateur ferait a la main.
// Le refus est memorise par le site : sur les pages suivantes on ne fait qu'une
// verification immediate (attente = 0), sinon chaque offre coutait huit
// secondes d'attente d'un bandeau qui ne reviendra plus.
async function refuserCookies(page, attente = 8000) {
  // La refonte 2026 a remplace le widget #ccc par une carte Tailwind
  // [role="dialog"] avec un simple bouton « Refuser ». On garde les deux : le
  // robot doit marcher des deux cotes du basculement.
  const refus = page.locator([
    '#ccc-reject-settings',
    '#ccc button:has-text("Reject All")',
    '#ccc button:has-text("Tout refuser")',
    '[role="dialog"] button:has-text("Refuser")',
  ].join(', ')).first();
  const vu = attente > 0
    ? await refus.waitFor({ state: 'visible', timeout: attente }).then(() => true).catch(() => false)
    : await refus.isVisible().catch(() => false);
  if (!vu) return false;
  await refus.click({ timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(1000);
  // Le panneau reste parfois ouvert sur l'ecran de reglages detaille.
  const fermer = page.locator('#ccc-close, #ccc-dismiss-button').first();
  if (await fermer.isVisible({ timeout: 1500 }).catch(() => false)) {
    await fermer.click({ timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(600);
  }
  logOk('Cookies non essentiels refuses.');
  return true;
}

// ══════════════════════════ Connexion ════════════════════════════════════════
// Les pages Les Jeudis sont servies par Next.js : l'etat de session vit dans le
// JSON <script id="__NEXT_DATA__">, bien plus stable qu'un selecteur d'en-tete
// qui change a chaque refonte.
async function donneesNext(page) {
  return await page.evaluate(() => {
    const s = document.getElementById('__NEXT_DATA__');
    if (!s) return null;
    try { return JSON.parse(s.textContent); } catch (_) { return null; }
  }).catch(() => null);
}

async function estConnecte(page) {
  const d = await donneesNext(page);
  if (d && d.props && d.props.authenticated === true) return true;

  // Refonte 2026 : l'App Router de Next.js ne pose plus <script
  // id="__NEXT_DATA__"> (l'etat transite par self.__next_f). donneesNext rend
  // donc null sur le nouveau site, et ce repli DOM devient le seul juge.
  //
  // On commence par la preuve NEGATIVE : un moyen de se connecter a l'ecran
  // tranche sans ambiguite. Un marqueur de compte absent, lui, peut seulement
  // vouloir dire que la page n'est pas encore rendue -- conclure « connecte »
  // ou « deconnecte » la-dessus serait un coup de des.
  // Preuve negative. Le lien « Se connecter » de l'en-tete est le signal sur :
  // present sur TOUTES les pages deconnecte, absent des qu'on a une session.
  // Le formulaire, lui, n'existe que sur /login -- s'y fier seul laissait
  // /dashboard et /applications passer pour des pages connectees, alors qu'ils
  // se rendent sans rediriger quand la session manque.
  const invite = page.locator('a, button').filter({ hasText: /^\s*Se connecter\s*$/i }).first();
  if (await invite.isVisible().catch(() => false)) return false;
  if (await page.locator('a[href*="auth/linkedin"], input[autocomplete="current-password"]')
    .first().isVisible().catch(() => false)) return false;

  // Marqueurs de compte. Les deux derniers sont des paris sur le nouveau site :
  // je n'ai eu que la page de connexion, pas une page connectee. Ils ne peuvent
  // qu'ajouter une chance de reconnaitre la session, jamais en casser une.
  return await page.locator([
    // Releves en direct dans les DEUX etats. Attention a /alerts : il figure
    // aussi dans le pied de page DECONNECTE, et c'est lui qui faisait annoncer
    // « Session deja valide » sur un navigateur sans session -- le robot
    // parcourait ensuite tout le site sans jamais pouvoir postuler.
    'a[href="/dashboard"]', 'a[href="/applications"]', 'a[href="/profile"]',
    'a[href*="/user/logout"]', 'a[href*="/logout"]',
  ].join(', ')).first().isVisible().catch(() => false);
}

async function attendreConnexion(page, secondes) {
  return noyau.attendreConnecte(() => estConnecte(page),
    { tentatives: secondes, delaiMs: 1000, log: log, nom: 'Session Les Jeudis' });
}

// Verification courte : la page est rendue cote client, l'etat authenticated
// des donnees Next n'existe pas encore au premier instant.
async function sessionActive(page, tentatives = 6) {
  return noyau.attendreConnecte(() => estConnecte(page),
    { tentatives, delaiMs: 1500, log: log, nom: 'Session Les Jeudis' });
}

async function saisirIdentifiantsLinkedIn(cible) {
  if (!LI_PRET) return false;
  const emailSels = [
    'input[autocomplete="username"]:visible',
    'input[name="session_key"]:visible',
    'input#username:visible',
    'input[type="email"]:visible',
  ];
  let champEmail = null;
  for (const sel of emailSels) {
    const l = cible.locator(sel).first();
    if (await l.isVisible({ timeout: 3000 }).catch(() => false)) { champEmail = l; break; }
  }
  if (!champEmail) return false;

  await champEmail.click().catch(() => {});
  await champEmail.fill('').catch(() => {});
  await champEmail.pressSequentially(LI.email, { delay: 60 });
  await cible.waitForTimeout(900);

  const champPass = cible.locator('input[autocomplete="current-password"]:visible, input[name="session_password"]:visible, input[type="password"]:visible').first();
  if (!(await noyau.visibleSous(champPass, 5000))) return false;
  await champPass.click().catch(() => {});
  // Le champ email etait vide avant saisie, pas celui-ci : le gestionnaire de
  // mots de passe du navigateur le preremplit et la saisie s'y ajoutait.
  await champPass.fill('').catch(() => {});
  await champPass.pressSequentially(LI.password, { delay: 55 });
  await cible.waitForTimeout(700);

  const valider = cible.locator('button[type="submit"]:has-text("identifier"), button:has-text("S\'identifier"), button:has-text("Sign in"), button[type="submit"]').first();
  if (await valider.isVisible({ timeout: 3000 }).catch(() => false)) await valider.click().catch(() => {});
  else await champPass.press('Enter').catch(() => {});

  await cible.waitForLoadState('domcontentloaded', { timeout: 20000 }).catch(() => {});
  await cible.waitForTimeout(3000);
  return true;
}

// LinkedIn intercale parfois un ecran d'autorisation avant de rendre la main.
async function autoriserOAuthLinkedIn(cible) {
  if (!/linkedin\.com/i.test(cible.url())) return;
  const boutons = [
    '#oauth__auth-form__submit-btn',
    '[data-id="oauth__auth-form__submit-btn"]',
    'button:has-text("Autoriser")',
    'button:has-text("Allow")',
    'button:has-text("Continuer en tant que")',
    'button:has-text("Continuer")',
  ];
  for (const sel of boutons) {
    const b = cible.locator(sel).first();
    if ((await b.count().catch(() => 0)) && (await b.isVisible().catch(() => false))) {
      await b.click({ timeout: 5000 }).catch(() => {});
      await cible.waitForLoadState('domcontentloaded', { timeout: 15000 }).catch(() => {});
      await cible.waitForTimeout(2500);
      return;
    }
  }
}

async function connexionParMotDePasse(page) {
  if (!LJ.email || !LJ.password) return false;
  log('  Repli : connexion Les Jeudis par e-mail et mot de passe…');
  // Refonte 2026 : les champs n'ont plus d'attribut name, seulement un type et
  // un autocomplete. Le selecteur e-mail n'avait aucun repli de ce genre : il
  // ne trouvait rien et la fonction rendait false avant meme d'essayer.
  // trouverRobuste essaie dans l'ordre et signale au bilan quel secours a
  // servi, ce qu'une union « a, b, c » ne sait pas faire -- elle rend le
  // premier element dans l'ordre du DOM, pas dans l'ordre des selecteurs.
  const champEmail = await noyau.trouverRobuste(page, [
    'form[data-testid="login-form"] input[name="email"]',
    'input[name="email"]',
    'input[autocomplete="email"]',
    'input[type="email"]',
  ], { nom: 'champ e-mail Les Jeudis', log: log, logWarn: logWarn, timeout: 6000 });
  if (!champEmail) return false;

  const champPass = await noyau.trouverRobuste(page, [
    'form[data-testid="login-form"] input[name="password"]',
    'input[name="password"]',
    'input[autocomplete="current-password"]',
    'input[type="password"]',
  ], { nom: 'champ mot de passe Les Jeudis', log: log, logWarn: logWarn, timeout: 4000 });
  if (!champPass) return false;

  await champEmail.locator.fill(LJ.email).catch(() => {});
  await champPass.locator.fill(LJ.password).catch(() => {});
  await page.waitForTimeout(400);

  const valider = await noyau.trouverRobuste(page, [
    'button[data-testid="login-submit-btn"]',
    'form[data-testid="login-form"] button[type="submit"]',
    'form button[type="submit"]:has-text("Se connecter")',
    'form button[type="submit"]',
  ], { nom: 'bouton de connexion Les Jeudis', log: log, logWarn: logWarn, timeout: 4000 });
  if (!valider) return false;

  // Le bouton arrive desactive et n'est reactive qu'apres validation du
  // formulaire par React. fill() emet bien les evenements, mais le rendu qui
  // les prend en compte arrive au tour suivant : cliquer tout de suite, c'est
  // cliquer dans le vide.
  for (let i = 0; i < 12 && await valider.locator.isDisabled().catch(() => false); i++) {
    await page.waitForTimeout(250);
  }
  await valider.locator.click({ timeout: 6000 }).catch(() => {});
  await page.waitForLoadState('domcontentloaded', { timeout: 20000 }).catch(() => {});
  return await attendreConnexion(page, 20);
}

// Derniere cartouche : la fenetre est ouverte sous les yeux de l'utilisateur,
// autant le laisser terminer plutot que de perdre le passage entier.
async function repriseManuelle(page, minutes = 3) {
  logWarn('Connexion automatique impossible. Termine-la a la main dans la fenetre ouverte.');
  logWarn(`  Le robot patiente ${minutes} minutes et reprend des que tu es connecte.`);
  for (let i = 0; i < minutes * 6; i++) {
    if (await estConnecte(page)) { logOk('Connexion manuelle detectee, on reprend.'); return true; }
    if (i && i % 6 === 0) log(`  Toujours en attente… (${i / 6} min sur ${minutes})`);
    await sleep(10000);
  }
  return false;
}

// ── Adresse de la page de connexion ──────────────────────────────────────────
// La refonte 2026 a deplace /user/login vers /login. On essaie la nouvelle
// adresse d'abord et on garde l'ancienne en secours : rien ne dit que toutes
// les redirections sont en place, et le robot doit marcher des deux cotes du
// basculement. On ne se fie pas au code HTTP mais a la PAGE : un moyen de se
// connecter visible est la seule preuve qu'on est au bon endroit.
const CHEMINS_CONNEXION = ['/login', '/user/login'];

async function ouvrirPageConnexion(page, timeout = 45000) {
  for (const chemin of CHEMINS_CONNEXION) {
    await page.goto(BASE + chemin, { waitUntil: 'domcontentloaded', timeout }).catch(() => {});
    await page.waitForTimeout(1500);
    const preuve = await noyau.visibleSous(page.locator(
      'a[href*="auth/linkedin"], input[autocomplete="current-password"], input[type="password"], input[name="email"]'
    ).first(), 6000);
    if (preuve) {
      if (chemin !== CHEMINS_CONNEXION[0]) {
        logWarn(`  Page de connexion servie par ${chemin} et non ${CHEMINS_CONNEXION[0]} : l'adresse a rebouge.`);
      }
      return chemin;
    }
  }
  logWarn(`  Aucune page de connexion reconnue (essaye : ${CHEMINS_CONNEXION.join(', ')}).`);
  return null;
}

// Ne JAMAIS ecrire auth-lesjeudis.json sans cookie de session dedans.
// Vecu : estConnecte a conclu « connecte » a tort (un lien /alerts present
// aussi deconnecte), seConnecter a sauvegarde dans la foulee, et le fichier
// qui portait une session valide a ete remplace par un etat deconnecte. La
// session n'etait pas seulement mal lue : elle etait detruite.
async function sauvegarderSession(context) {
  const etat = await context.storageState().catch(() => null);
  if (!etat) return false;
  const aJeton = (etat.cookies || []).some((c) => /lesjeudis/i.test(c.domain)
    && /session|token/i.test(c.name) && !/csrf|callback/i.test(c.name) && c.value);
  if (!aJeton) {
    logWarn('  Session non sauvegardee : aucun jeton de session dans le navigateur.');
    return false;
  }
  noyau.ecrireFichier(AUTH_LJ_PATH, JSON.stringify(etat, null, 2));
  return true;
}

async function seConnecter(page, context) {
  // La session se teste AVANT d'ouvrir la page de connexion. Quand elle est
  // valide, /login redirige vers le tableau de bord et plus aucun formulaire
  // n'y est visible : ouvrirPageConnexion annoncait alors « aucune page de
  // connexion reconnue » sur une session parfaitement bonne, ce qui laissait
  // croire a une panne au moment meme ou tout allait bien.
  await page.goto(BASE + '/dashboard', { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
  await page.waitForTimeout(1500);
  await refuserCookies(page);

  if (await sessionActive(page)) {
    logOk('Session Les Jeudis deja valide.');
    await sauvegarderSession(context);
    return true;
  }

  log('Ouverture de la page de connexion Les Jeudis…');
  await ouvrirPageConnexion(page);
  await refuserCookies(page);

  // Refonte 2026 : ce n'est plus un <button> libelle « Se connecter avec
  // LinkedIn » mais un <a href="https://api.lesjeudis.com/api/v1/auth/linkedin">
  // dont le texte se reduit a « LinkedIn ». Aucun des deux anciens selecteurs
  // ne mordait, d'ou le « Bouton introuvable » et la bascule sur le formulaire.
  // On vise le href, qui dit ce que le lien FAIT : un libelle se retraduit, une
  // classe utilitaire se regenere, une route d'authentification bouge rarement.
  const li = LI_PRET ? await noyau.trouverRobuste(page, [
    'a[href*="auth/linkedin"]',
    'button:has-text("Se connecter avec LinkedIn")',
    'button[class*="button_linkedin"]',
    'a:has-text("Se connecter avec LinkedIn")',
  ], { nom: 'bouton LinkedIn Les Jeudis', log: log, logWarn: logWarn, timeout: 10000 }) : null;

  const boutonLi = li && li.locator;
  if (li) {
    log('  Clic sur « Se connecter avec LinkedIn ».');
    // Selon les versions, LinkedIn remplace la page ou s'ouvre dans un onglet :
    // on ne parie sur aucun des deux et on n'attend l'onglet que trois secondes.
    const [popup] = await Promise.all([
      context.waitForEvent('page', { timeout: 3000 }).catch(() => null),
      boutonLi.click({ timeout: 8000 }).catch(() => {}),
    ]);
    const cible = popup || page;
    if (popup) log('  LinkedIn s\'ouvre dans un onglet dedie.');
    await cible.waitForLoadState('domcontentloaded', { timeout: 25000 }).catch(() => {});

    for (let i = 0; i < 30; i++) {
      if (/linkedin\.com/i.test(cible.url())) break;
      if (await estConnecte(page)) break;
      await sleep(500);
    }

    if (/linkedin\.com/i.test(cible.url())) {
      log(`  Etape LinkedIn : ${cible.url().slice(0, 80)}`);
      if (/\/(login|uas|checkpoint\/lg)/i.test(cible.url())) {
        log('  LinkedIn demande les identifiants…');
        await saisirIdentifiantsLinkedIn(cible);
      }
      await autoriserOAuthLinkedIn(cible);
    }

    if (popup && !popup.isClosed()) {
      for (let i = 0; i < 20 && !popup.isClosed(); i++) await sleep(1000);
    }

    // Retour sur Les Jeudis : la session s'ouvre au terme de la redirection.
    if (!(await attendreConnexion(page, 25)) && /linkedin\.com/i.test(page.url())) {
      logWarn('  Toujours sur LinkedIn : verification (code, captcha) probablement demandee.');
    }
  } else if (LI_PRET) {
    logWarn('  Bouton « Se connecter avec LinkedIn » introuvable sur la page.');
  } else {
    log('  Pas d\'identifiants LinkedIn : passage direct au formulaire Les Jeudis.');
  }

  if (await sessionActive(page, 4)) {
    logOk('Connexion Les Jeudis reussie via LinkedIn.');
    await sauvegarderSession(context);
    return true;
  }

  // Deuxieme chance : le formulaire e-mail / mot de passe, s'il est renseigne.
  if (LJ.email && LJ.password) {
    if (!/lesjeudis\.com\/(user\/)?login/i.test(page.url())) {
      await ouvrirPageConnexion(page, 30000);
    }
    if (await connexionParMotDePasse(page)) {
      logOk('Connexion Les Jeudis reussie (e-mail / mot de passe).');
      await sauvegarderSession(context);
      return true;
    }
  }

  // Troisieme chance : l'utilisateur, dans la fenetre deja ouverte.
  if (await repriseManuelle(page, 3)) {
    await sauvegarderSession(context);
    return true;
  }

  logErr('Connexion Les Jeudis impossible.');
  logErr('  Verifie tes identifiants LinkedIn dans Reglages > Comptes. Si LinkedIn');
  logErr('  reclame un code a chaque fois, renseigne aussi l\'e-mail et le mot de passe');
  logErr('  de ton compte Les Jeudis dans Reglages > Comptes > Compte Les Jeudis.');
  return false;
}

// ══════════════════════════ Collecte des offres ══════════════════════════════
// Refonte 2026, releve dans le navigateur : les cartes n'ont plus ni data-testid
// ni classe stable, seulement des classes utilitaires Tailwind regenerees a
// chaque build. Le seul point d'ancrage durable est l'ADRESSE des annonces,
// passee de /job/<intitule>-<id> a /offers/<intitule>-<hex>.
// On ne lit donc plus la carte, on ramasse les liens : la mise en page peut
// changer autant qu'elle veut, une annonce reste un lien vers /offers/.
// L'employeur et le mode de candidature, que les cartes portaient avant, sont
// desormais lus sur la fiche elle-meme (JSON-LD), qui les donne au complet.
async function offresDeLaPage(page) {
  return await page.evaluate(() => {
    const vus = new Set();
    const sortie = [];
    for (const a of document.querySelectorAll('a[href^="/offers/"], a[href*="lesjeudis.com/offers/"]')) {
      const url = String(a.href || '').split('?')[0].split('#')[0];
      if (!/\/offers\/[^/]+$/.test(url) || vus.has(url)) continue;
      vus.add(url);
      sortie.push({
        url,
        // aria-label porte l'intitule complet quand le lien est l'image de la
        // carte ; textContent est vide dans ce cas.
        titre: String(a.getAttribute('aria-label') || a.textContent || '').replace(/\s+/g, ' ').trim(),
        employeur: '',
        rapide: false,
      });
    }
    return sortie;
  }).catch(() => []);
}

// Pagination : ?page=N sur le meme chemin. Le site n'affiche que « precedent »
// et « suivant », jamais la liste des numeros -- suivre le lien « suivant »
// etait donc impossible a generaliser. Mesure faite sur /emploi/cybersecurite :
// 20 offres par page, 50 pages au plus (1000 offres servies sur 1011
// annoncees), et au-dela la page revient VIDE plutot qu'en erreur.
// C'est ce vide qui sert de condition d'arret : il est juste quel que soit le
// plafond du site, la ou un calcul « total / 20 » se trompe des qu'il bouge.
function urlDePage(base, n) {
  const u = new URL(base);
  u.searchParams.set('page', String(n));
  return u.toString();
}

async function collecterUneRecherche(page, base, parUrl) {
  log(`Ouverture de la recherche : ${base.slice(0, 95)}…`);

  // L'adresse configuree peut etre une ancienne URL /jobs?search=… : le site la
  // redirige vers sa page /emploi/<theme>. On repart de l'adresse REELLE apres
  // redirection, sinon chaque pagination rejouerait la redirection depuis zero.
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const arrivee = page.url();
  if (arrivee.split('?')[0] !== base.split('?')[0]) {
    log(`  Redirigee vers ${arrivee.slice(0, 90)}…`);
  }

  // Une redirection n'est pas forcement une bonne nouvelle. Les anciennes URL
  // /jobs?search=<terme> ne sont traduites que si le terme correspond a une
  // page thematique : « cybersecurite » tombe sur /emploi/cybersecurite, mais
  // « grc » et « transformation digitale » atterrissent sur /offers, LE
  // CATALOGUE ENTIER -- 17 968 offres sans rapport avec la recherche.
  // Mesure sur le run de l'utilisateur : la recherche 2 ramassait 30 offres
  // par page de tout le site, et le robot serait parti les noter une par une.
  // Mieux vaut sauter cette recherche en le disant que travailler des heures
  // sur le mauvais corpus. Le parametre ne peut pas etre rejoue : la page
  // /offers ignore keywords=, q= et search= (verifie, les trois rendent la
  // meme premiere page). Il faut une adresse /emploi/<theme>[/<region>].
  const chemin = new URL(arrivee).pathname.replace(/\/$/, '');
  const generique = chemin === '/offers' || chemin === '/emploi/informatique';
  const demandeSpecifique = !/^https?:\/\/[^/]+\/(offers|emploi\/informatique)\/?$/.test(base);
  if (generique && demandeSpecifique) {
    logWarn(`  Cette recherche a perdu son filtre : elle retombe sur ${chemin}, c'est-a-dire tout le site.`);
    logWarn("  Le robot la saute plutot que de noter des milliers d'offres hors sujet.");
    logWarn('  Remplace-la dans Reglages > Plateformes & seuils par une adresse thematique,');
    logWarn('  par exemple https://lesjeudis.com/emploi/cybersecurite/ile-de-france');
    logWarn('  (les themes sont listes en bas de https://lesjeudis.com/emploi/informatique).');
    return;
  }

  for (let p = 1; p <= MAX_PAGES; p++) {
    if (p > 1) {
      await page.goto(urlDePage(arrivee, p), { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
      await page.waitForTimeout(1200);
    }

    const offres = await offresDeLaPage(page);
    if (!offres.length) {
      if (p === 1) {
        logWarn('  Aucune offre sur la premiere page.');
        logWarn('  Verifie l\'URL de recherche dans Reglages > Plateformes & seuils : elle doit');
        logWarn('  donner des resultats quand tu l\'ouvres toi-meme dans le navigateur.');
      } else {
        log(`  Page ${p} vide : fin de cette recherche (${p - 1} page(s) parcourue(s)).`);
      }
      return;
    }

    const avant = parUrl.size;
    for (const o of offres) if (!parUrl.has(o.url)) parUrl.set(o.url, o);
    const ajout = parUrl.size - avant;
    log(`  Page ${p} : ${ajout} nouvelle(s) offre(s), ${parUrl.size} au total.`);

    // Une page entierement deja vue signale que la pagination tourne en rond
    // (parametre ignore, redirection vers la page 1). Insister recopierait la
    // meme page jusqu'a MAX_PAGES.
    if (!ajout && p > 1) {
      logWarn(`  Page ${p} identique a la precedente : pagination sans effet, on s'arrete.`);
      return;
    }
  }
}

async function collecterOffres(page) {
  const parUrl = new Map();
  for (let i = 0; i < URLS.length; i++) {
    if (URLS.length > 1) logTitre(`\n── Recherche ${i + 1}/${URLS.length}`);
    // Une recherche qui echoue — page introuvable, filtre casse, coupure
    // reseau — ne doit pas emporter les suivantes. Ce qui est deja
    // collecte est garde, et le passage continue.
    try {
      await collecterUneRecherche(page, URLS[i], parUrl);
    } catch (e) {
      logWarn(`  Recherche ${i + 1} abandonnee : ${String(e.message).slice(0, 110)}`);
      if (i + 1 < URLS.length) logWarn('  Les recherches suivantes continuent.');
    }
  }
  return [...parUrl.values()];
}

// ══════════════════════════ Lecture d'une offre ══════════════════════════════
function texteDeHtml(html) {
  return String(html || '')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/(p|div|li|h\d|tr)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>').replace(/&(#39|rsquo|apos);/g, "'").replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}

// ── Lecture d'une annonce ────────────────────────────────────────────────────
// Trois sources, de la plus riche a la plus pauvre.
//
// 1) L'API du site, api.lesjeudis.com/api/v1/offers/<slug>, relevee dans le
//    navigateur : c'est elle qui alimente les pages. Elle donne ce qu'aucun
//    grattage ne donnait -- tjm_min/max, salary_range, duree de contrat,
//    competences, teletravail -- et surtout apply_kind, qui dit si la
//    candidature se fait SUR Les Jeudis ou sur le site du recruteur.
//    Appelee depuis la page, elle porte la session : pas de second login.
// 2) Le JSON-LD schema.org de la fiche, si l'API bouge.
// 3) Le DOM, en dernier recours.
function textesDe(liste) {
  return (Array.isArray(liste) ? liste : []).map((x) => (x && (x.name || x.label)) || '').filter(Boolean).join(', ');
}

async function lireOffre(page, carte) {
  const slug = String(carte.url || '').split('/').filter(Boolean).pop();

  const api = slug ? await page.evaluate(async (s) => {
    try {
      const r = await fetch('https://api.lesjeudis.com/api/v1/offers/' + encodeURIComponent(s), { credentials: 'include' });
      return r.ok ? await r.json() : null;
    } catch (_) { return null; }
  }, slug).catch(() => null) : null;

  if (api && api.title) {
    const geo = api.primary_geography || {};
    const tjm = api.tjm_range
      || [api.tjm_min, api.tjm_max].filter((x) => x != null).join('-')
      || '';
    const salaire = api.salary_range
      || [api.salary_min, api.salary_max].filter((x) => x != null).join('-')
      || '';
    return {
      id: String(api.id || ''),
      nom: api.title,
      employeur: (api.organization && api.organization.name) || carte.employeur || '',
      lieu: [geo.name, geo.code].filter(Boolean).join(' ') || geo.full_path || '',
      contrat: textesDe(api.employment_types),
      duree: api.contract_duration_months ? api.contract_duration_months + ' mois' : '',
      tjm: tjm ? tjm + (api.salary_period ? ' / ' + api.salary_period : '') : '',
      salaire,
      experience: [api.years_of_experience_min, api.years_of_experience_max].filter((x) => x != null).join('-'),
      teletravail: textesDe(api.remote_options),
      competences: textesDe(api.skills),
      langues: textesDe(api.languages),
      description: texteDeHtml(api.description).slice(0, 9000),
      datePubliee: String(api.published_at || '').slice(0, 10),
      // « internal » = le formulaire s'ouvre sur Les Jeudis. Tout le reste
      // (external_redirect) renvoie au site du recruteur. Mesure sur 25
      // annonces : une seule etait interne -- l'immense majorite part ailleurs.
      // quick_apply_enabled, lui, est a false PARTOUT, y compris sur les
      // offres internes : s'y fier n'aurait jamais declenche de candidature.
      rapide: String(api.apply_kind) === 'internal',
      urlExterne: api.external_apply_url || '',
      restreinte: false, motifRestriction: '',
    };
  }

  const ld = await page.evaluate(() => {
    for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
      let j;
      try { j = JSON.parse(s.textContent); } catch (_) { continue; }
      for (const o of (Array.isArray(j) ? j : [j])) if (o && o['@type'] === 'JobPosting') return o;
    }
    return null;
  }).catch(() => null);

  if (ld && ld.title) {
    const adresse = (ld.jobLocation && ld.jobLocation.address) || {};
    return {
      id: String((ld.identifier && ld.identifier.value) || ''),
      nom: ld.title,
      employeur: (ld.hiringOrganization && ld.hiringOrganization.name) || carte.employeur || '',
      lieu: [adresse.addressLocality, adresse.postalCode].filter(Boolean).join(' '),
      contrat: Array.isArray(ld.employmentType) ? ld.employmentType.join(', ') : (ld.employmentType || ''),
      duree: '', tjm: '', salaire: '', experience: '', teletravail: '', competences: '', langues: '',
      description: texteDeHtml(ld.description).slice(0, 9000),
      datePubliee: String(ld.datePosted || '').slice(0, 10),
      rapide: String(ld.directApply) === 'true',
      urlExterne: '',
      restreinte: false, motifRestriction: '',
    };
  }

  const dom = await page.evaluate(() => {
    const propre = (t) => String(t || '').replace(/\s+/g, ' ').trim();
    const lire = (n) => n ? (propre(n.innerText) || propre(n.textContent)) : '';
    let desc = null, max = 0;
    for (const n of document.querySelectorAll('article, section, div')) {
      if (n.querySelector('article, section')) continue;
      const l = (n.textContent || '').trim().length;
      if (l > max && l > 300 && l < 20000) { max = l; desc = n; }
    }
    return { nom: lire(document.querySelector('h1')), description: lire(desc).slice(0, 9000) };
  }).catch(() => ({}));

  return {
    id: '', nom: dom.nom || carte.titre || '', employeur: carte.employeur || '',
    lieu: '', contrat: '', duree: '', tjm: '', salaire: '', experience: '',
    teletravail: '', competences: '', langues: '', datePubliee: '',
    description: dom.description || '',
    rapide: false, urlExterne: '',
    restreinte: false, motifRestriction: '',
  };
}

// ══════════════════════════ Candidature ══════════════════════════════════════
// Refonte 2026, releve en ouvrant le formulaire dans le navigateur :
// l'assistant en trois etapes (/job/apply/wizard/...) a ete SUPPRIME -- son
// adresse redirige desormais vers une liste d'offres quelconque. A la place,
// une modale unique ouverte par le bouton « Postuler » de la fiche :
//
//   CV joint      : deja celui du profil Les Jeudis, rien a televerser.
//   Lettre        : un <textarea> facultatif, plafonne a 1500 caracteres.
//   Validation    : un bouton « Postuler → » DANS la modale.
//
// Deux pieges releves sur place :
//   - « Annuler » porte type="submit", exactement comme « Postuler → ». Viser
//     button[type=submit] prendrait le premier du DOM, c'est-a-dire Annuler :
//     on selectionne donc par le LIBELLE.
//   - le bouton « Postuler » existe en deux exemplaires sur la fiche (entete et
//     bas de page). On prend le premier visible, peu importe lequel.
const LETTRE_MAX = 1500;

// Le site ouvre un tutoriel d'accueil (« LES OFFRES — Cherchez et postulez…
// Explorer les offres / Ne plus afficher ce message ») par-dessus la fiche. Il
// porte role="dialog" comme le formulaire de candidature, et il recouvre le
// bouton « Postuler » : sans le fermer, le clic n'atteint jamais sa cible et on
// remplit le mauvais panneau. Releve en direct — c'est ce qui faisait echouer
// l'envoi avec « Bouton d'envoi introuvable ».
async function fermerTutoriel(page) {
  for (let i = 0; i < 3; i++) {
    const tour = page.locator('[role="dialog"]').filter({
      hasText: /Ne plus afficher ce message|Explorer les offres/i,
    }).first();
    if (!(await tour.isVisible({ timeout: 1200 }).catch(() => false))) return i > 0;
    // « Ne plus afficher » d'abord : sans lui le tutoriel revient a chaque fiche.
    const definitif = tour.locator('button').filter({ hasText: /Ne plus afficher/i }).first();
    const cible = (await definitif.isVisible({ timeout: 600 }).catch(() => false))
      ? definitif
      : tour.locator('button').filter({ hasText: /^Fermer$/i }).first();
    await cible.click({ timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(700);
  }
  return true;
}

// Le formulaire de candidature se reconnait a son CONTENU -- une zone de texte
// pour la lettre, ou son titre -- et non au seul role="dialog", que partagent
// la banniere cookies et le tutoriel.
function modaleCandidature(page) {
  return page.locator('[role="dialog"]').filter({
    hasText: /POSTULER À CETTE OFFRE|LETTRE DE MOTIVATION/i,
  }).first();
}

async function ouvrirModaleCandidature(page) {
  if (await fermerTutoriel(page)) log("    Tutoriel d'accueil ferme.");

  const bouton = page.locator('button').filter({ hasText: /^\s*Postuler\s*→?\s*$/i }).first();
  if (!(await noyau.visibleSous(bouton, 8000))) return null;
  await bouton.click({ timeout: 6000 }).catch(() => {});

  const modale = modaleCandidature(page);
  if (await modale.waitFor({ state: 'visible', timeout: 10000 }).then(() => true).catch(() => false)) {
    return modale;
  }
  // Un tutoriel a pu s'intercaler entre-temps : on degage et on reessaie une fois.
  if (await fermerTutoriel(page)) {
    await bouton.click({ timeout: 6000 }).catch(() => {});
    if (await modale.waitFor({ state: 'visible', timeout: 8000 }).then(() => true).catch(() => false)) return modale;
  }
  return null;
}

async function postuler(page, info, lettre, regles, inf) {
  if (!info.rapide) {
    return { ok: false, raison: 'Candidature sur le site de l\'entreprise' };
  }
  if (!info.id) return { ok: false, raison: 'Identifiant d\'offre introuvable' };

  if (!(await estConnecte(page))) return { ok: false, raison: 'Session perdue avant la candidature' };

  const modale = await ouvrirModaleCandidature(page);
  if (!modale) return { ok: false, raison: 'Formulaire de candidature non ouvert' };

  // La modale devient visible AVANT que React y place le CV et la zone de
  // lettre. Lire son texte a cet instant renvoyait un panneau a moitie vide et
  // faisait crier « aucun CV joint » sur une candidature qui en avait un.
  // On attend donc la zone de saisie, qui arrive avec le reste du formulaire.
  await modale.locator('textarea').first()
    .waitFor({ state: 'visible', timeout: 8000 }).catch(() => {});
  const texte = await modale.innerText().catch(() => '');

  if (/d[ée]j[àa] postul/i.test(texte)) return { ok: false, raison: 'Deja postule' };

  // Le CV vient du profil Les Jeudis : le robot n'a plus rien a televerser.
  // On le VERIFIE quand meme, parce qu'une candidature sans CV part quand meme
  // et arrive vide chez le recruteur.
  //
  // Ce bloc arrive APRES la zone de lettre, et pas toujours au meme rythme :
  // une lecture unique disait « aucun CV » une fois sur deux sur des dossiers
  // qui en avaient un. On lui laisse donc son propre delai, et on n'alerte que
  // s'il ne vient jamais -- une fausse alerte ici pousserait a refaire a la
  // main une candidature parfaitement complete.
  const cvVu = await modale.locator('text=/CV joint/i').first()
    .waitFor({ state: 'visible', timeout: 6000 }).then(() => true).catch(() => false);
  if (!cvVu && !/CV joint|\.pdf/i.test(await modale.innerText().catch(() => ''))) {
    logWarn('    Aucun CV joint au formulaire : depose ton CV sur ton profil Les Jeudis.');
  }

  if (lettre && lettre.trim()) {
    const zone = modale.locator('textarea').first();
    if (await zone.isVisible({ timeout: 4000 }).catch(() => false)) {
      // 1500 caracteres, plafond du site. Au-dela, la saisie est tronquee en
      // silence et la lettre part coupee au milieu d'une phrase.
      let t = lettre.trim();
      if (t.length > LETTRE_MAX) {
        const coupe = t.slice(0, LETTRE_MAX);
        const fin = Math.max(coupe.lastIndexOf('.'), coupe.lastIndexOf('\n'));
        t = fin > LETTRE_MAX * 0.6 ? coupe.slice(0, fin + 1) : coupe;
        logWarn(`    Lettre ramenee a ${t.length} caracteres (plafond du site : ${LETTRE_MAX}).`);
      }
      await zone.fill(t).catch(() => {});
      await page.waitForTimeout(400);
    }
  }

  // « Postuler → » de la MODALE, choisi par son libelle : « Annuler » est lui
  // aussi un submit, et le viser enverrait la candidature a la poubelle.
  const envoyer = modale.locator('button').filter({ hasText: /Postuler/i }).last();
  if (!(await noyau.visibleSous(envoyer, 5000))) {
    return { ok: false, raison: 'Bouton d\'envoi introuvable dans le formulaire' };
  }
  const avant = await noyau.temoinEnvoi(page);
  await envoyer.click({ timeout: 8000 }).catch(() => {});

  // Preuve d'envoi. La modale qui se referme ne suffit pas : « Annuler » la
  // referme aussi. On cherche une confirmation, ou la marque « deja postule »
  // que le site pose sur l'offre une fois la candidature enregistree.
  const preuve = await noyau.preuveEnvoi(page, avant, { attente: 12000 });
  if (preuve.etat === 'envoyee') return { ok: true };

  // Second avis aupres de l'API : already_applied fait autorite, la ou le texte
  // de la page depend d'un rendu qui n'a pas encore eu lieu.
  const vu = await page.evaluate(async (id) => {
    try {
      const r = await fetch('https://api.lesjeudis.com/api/v1/offers/' + encodeURIComponent(id), { credentials: 'include' });
      const j = await r.json();
      return j && (j.already_applied === true || (j.candidate_data && j.candidate_data.already_applied === true));
    } catch (_) { return null; }
  }, info.id).catch(() => null);
  if (vu === true) return { ok: true };

  const encoreOuverte = await modaleCandidature(page).isVisible().catch(() => false);
  return {
    ok: false,
    raison: encoreOuverte ? 'Formulaire toujours ouvert apres l\'envoi' : 'Envoi non confirmé (à vérifier)',
  };
}

// ══════════════════════════ Programme principal ══════════════════════════════
(async () => {
  logTitre('=== APOST : Les Jeudis ===');

  // Tout ce qui manque est signale AVANT d'ouvrir Edge : inutile de fermer le
  // navigateur de l'utilisateur pour lui annoncer ensuite qu'un champ est vide.
  if (!LI_PRET && !(LJ.email && LJ.password)) {
    logErr('Aucun moyen de connexion a Les Jeudis.');
    logErr('  Ouvre le launcher > Reglages > Comptes et renseigne ton compte LinkedIn');
    logErr('  (c\'est ainsi que Les Jeudis te connecte), ou a defaut l\'e-mail et le mot');
    logErr('  de passe de ton compte Les Jeudis dans la section Les Jeudis.');
    return;
  }
  if (!URLS.length) {
    logErr('URL de recherche Les Jeudis absente.');
    logErr('  Ouvre le launcher > Reglages > Plateformes & seuils > Les Jeudis, et colle');
    logErr('  l\'adresse de ta page de resultats filtree sur lesjeudis.com.');
    return;
  }
  // Les trois recherches sont verifiees, pas seulement la premiere : une URL
  // fautive en position 2 ferait echouer le passage au milieu du travail.
  const mauvaise = URLS.find((u) => !/^https?:\/\/(www\.)?lesjeudis\.com\//.test(u));
  if (mauvaise) {
    logErr('URL de recherche Les Jeudis invalide : ' + mauvaise);
    logErr('  Attendu une adresse commencant par https://lesjeudis.com/');
    return;
  }
  if (!fs.existsSync(REGLES_PATH)) { logErr('Regles.txt introuvable : ' + REGLES_PATH); return; }
  if (!fs.existsSync(CV_PDF_PATH)) {
    logWarn('CV introuvable (' + path.basename(CV_PDF_PATH) + ') : seule la lettre sera jointe.');
  }
  const regles = noyau.lireRegles(REGLES_PATH);
  const inf = infosCandidat(regles);
  const { connus, maxId } = lireCsvExistant();
  let nextId = maxId;

  await sleep(1500);

  const sessionPath = fs.existsSync(AUTH_LJ_PATH) ? AUTH_LJ_PATH
    : fs.existsSync(AUTH_LI_PATH) ? AUTH_LI_PATH : null;
  // Profil Edge PERSISTANT : Les Jeudis se connecte via l'OAuth LinkedIn, qui
  // reclame une verification de securite a chaque fois sur un profil neuf. Avec
  // un profil persistant, la connexion manuelle faite UNE fois (pendant les
  // 3 min d'attente deja prevues) tient, et les runs suivants repassent seuls.
  const PROFIL_DIR = path.join(ROOT, 'profils', 'lesjeudis');
  try { fs.mkdirSync(PROFIL_DIR, { recursive: true }); } catch (_) { /* deja la */ }
  const baseOpts = {
    userDataDir: PROFIL_DIR,
    args: ['--disable-blink-features=AutomationControlled', '--start-maximized', '--no-first-run'],
    ignoreDefaultArgs: ['--enable-automation'],
    viewport: null, locale: 'fr-FR', timezoneId: 'Europe/Paris',
    ...(sessionPath ? { storageState: sessionPath } : {}),
  };
  if (sessionPath) log(`  Session injectee : ${path.basename(sessionPath)}`);

  const context = await noyau.lancerContextePersistant(
    chromium,
    baseOpts,
    { ...baseOpts, userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36' },
    log
  );

  let page = context.pages()[0] || await context.newPage();
  page.on('pageerror', () => {});

  let analysees = 0, ignorees = 0, illisibles = 0, envoyees = 0, sousSeuil = 0, externes = 0, echecs = 0;

  try {
    if (!(await seConnecter(page, context))) return;

    const offres = await collecterOffres(page);
    logTitre(`${offres.length} offre(s) collectee(s) sur ${URLS.length} recherche(s).`);
    // Progression commune a tous les robots : seules les offres absentes du
    // suivi comptent dans le reste a faire et dans le temps estime.
    const prog = noyau.creerProgression({ log, logTitre, logDetail });
    prog.prevoir(offres.filter((c) => !connus.has(c.url)).length);

    for (let i = 0; i < offres.length; i++) {
      const carte = offres[i];
      if (connus.has(carte.url)) { ignorees++; continue; }

      page = await noyau.pageVivante(page);
      prog.suivante(carte.titre || carte.url);
      try {
        await page.goto(carte.url, { waitUntil: 'domcontentloaded', timeout: 40000 });
        await page.waitForTimeout(2000);
        await refuserCookies(page, 0).catch(() => {});

        const info = await lireOffre(page, carte);
        if (!info.nom || (info.description || '').length < 80) {
          logWarn('Offre illisible — ignoree.');
          illisibles++;
          continue;
        }
        log(`  ${C.gras}« ${info.nom} »${C.reset} — ${info.employeur || '?'} ${C.gris}(${info.lieu || '?'} · ${info.salaire || 'salaire ?'})${C.reset}`);

        log('  Analyse IA…');
        let res;
        try { res = await scorerOffre(info, regles); }
        catch (e) { logErr(`Analyse impossible : ${e.message}`); echecs++; continue; }
        const score = res.score;
        log(`  Score : ${couleurScore(score)} — ${res.decision || ''}`);
        if (res.justification) log(`  ${C.gris}${String(res.justification).slice(0, 300)}${C.reset}`);

        analysees++;
        nextId++;
        const lettre = String(res.lettre || res.lettre_motivation || '').trim();
        const ligne = {
          Source: 'Les Jeudis', ID_offre: nextId, 'Lien offre': carte.url,
          date_scrap: formatDateHeure(), TJM: info.salaire, lieu: info.lieu, duree: info.contrat,
          nom: info.nom, Employeur: info.employeur,
          score: score, justification: res.justification || '',
          lettre_motivation: lettre,
          etat_traitement: 'Traitee', candidature: '',
        };
        noyau.offreEnCours(ligne);

        if (score < SEUIL) {
          log(`  ${C.gris}Sous le seuil (${SEUIL}) — pas de candidature.${C.reset}`);
          ligne.etat_traitement = 'Sous le seuil';
          ligne.candidature = 'Non';
          sousSeuil++;
        } else if (!info.rapide) {
          // Comme sur Welcome To The Jungle : l'offre est analysee et notee, la
          // lettre est prete, mais l'envoi passe par le site du recruteur.
          logWarn('Candidature hebergee sur le site de l\'entreprise : a faire a la main.');
          // L'API donne l'adresse exacte du formulaire du recruteur : l'ecrire
          // ici evite de rouvrir l'annonce pour la retrouver.
          if (info.urlExterne) log(`  ${C.gris}Postuler ici : ${info.urlExterne}${C.reset}`);
          if (lettre) log(`  ${C.gris}Lettre prete dans le suivi, a copier pour postuler toi-meme.${C.reset}`);
          ligne.etat_traitement = 'Site externe';
          ligne.candidature = 'Manuelle';
          externes++;
        } else if (!lettre) {
          logWarn('Offre retenue sans lettre, même redemandée : candidature non envoyée.');
          ligne.candidature = noyau.SANS_LETTRE;
          echecs++;
        } else {
          log(`  ${C.vert}Au-dessus du seuil — candidature…${C.reset}`);
          // Le CV a joindre : le tien, ou un CV écrit pour cette annonce.
          CV_PDF_PATH = await cvCible.cvPourOffre({
            cle: 'lesjeudis', config: CONFIG,
            offre: `${info.nom}\n${info.employeur || ''}\n${info.lieu || ''}\n\n${info.description || ''}`,
            regles, generique: CV_GENERIQUE, poste: info.nom, employeur: info.employeur, log,
          });
          const envoi = await postuler(page, info, lettre, regles, inf);
          if (envoi.ok) {
            envoyees++;
            logOk('Candidature envoyee.');
            ligne.etat_traitement = 'Candidature envoyee';
            ligne.candidature = 'Oui';
          } else {
            logWarn(`Candidature non confirmee : ${envoi.raison}`);
            ligne.etat_traitement = envoi.raison;
            ligne.candidature = envoi.raison === 'Deja postule' ? 'Deja fait' : /à vérifier/.test(envoi.raison) ? 'À vérifier' : 'Manuelle';
            if (envoi.raison !== 'Deja postule') echecs++;
          }
        }

        ajouterCsv(ligne);
        connus.add(carte.url);
        await sleep(2000);
      } catch (e) {
        logErr(`Erreur sur cette offre : ${e.message.slice(0, 140)}`);
        connus.add(carte.url);
        echecs++;
      }
    }

    logTitre('\n────────── Bilan Les Jeudis ──────────');
    prog.bilan();
    log(`Offres analysees   : ${analysees}`);
    log(`Deja connues       : ${ignorees}`);
    if (illisibles) log(`Annonces illisibles : ${illisibles}`);
    log(`Sous le seuil      : ${sousSeuil}`);
    log(`Sites externes     : ${externes}`);
    log(`Candidatures env.  : ${C.vert}${C.gras}${envoyees}${C.reset}`);
    log(`Echecs             : ${echecs ? C.rouge : ''}${echecs}`);
    noyau.bilanSelecteurs(logWarn);
    log(`Resultats dans ${CSV_PATH}`);
  } catch (err) {
    logErr('Erreur pendant le script : ' + err.message);
    process.exitCode = 1;   // sinon un passage coupe en route s'affichait « OK »
  } finally {
    // La lettre du dernier passage ne sert plus a rien sur le disque : son
    // texte est deja dans Suivi.csv, et la laisser tromperait sur son contenu.
    const lettreTemp = path.join(ROOT, 'output', nomFichierLettre(inf));
    if (fs.existsSync(lettreTemp)) fs.unlink(lettreTemp, () => {});
    noyau.cloturerCsv(CSV_PATH, log);
    await sauvegarderSession(context);
    await context.close().catch(() => {});
    log('Navigateur ferme.');
  }
})();
