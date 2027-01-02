// ─────────────────────────────────────────────────────────────────────────────
//  APOST — Kicklox (app.kicklox.com)
//  1. Connexion via LinkedIn (bouton « Se connecter avec LinkedIn »), avec
//     repli sur e-mail / mot de passe si les identifiants Kicklox sont saisis.
//  2. Ouverture de l'URL de recherche des Reglages, puis lecture de TOUTES les
//     pages d'annonces (la pagination Kicklox tient sur ?page=N ou sur les
//     boutons numerotes du bas de liste).
//  3. Lecture complete de chaque mission (modalites, description, profil).
//  4. Scoring IA avec Regles.txt, exactement comme les autres robots.
//  5. Au-dessus du seuil : « Postuler a cette offre », puis remplissage IA de
//     la fenetre de candidature (CV, tarif, message limite a 500 caracteres,
//     cases a cocher, listes deroulantes) et envoi.
//  6. Une ligne dans output/Suivi.csv par mission, quoi qu'il arrive.
//
//  Le bouton rouge « Masquer cette offre » n'est jamais clique : il ferait
//  disparaitre l'annonce du compte de l'utilisateur sans aucun retour possible.
// ─────────────────────────────────────────────────────────────────────────────
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const { chargerConfig, ROOT } = require('../config/config-loader');
const noyau = require('../config/noyau');
const cvCible = require('../config/cv-cible');

const CONFIG = chargerConfig();
const AUTH_LI_PATH = path.join(ROOT, 'config', 'auth-linkedin.json');
const AUTH_KX_PATH = path.join(ROOT, 'config', 'auth-kicklox.json');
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

const KX = CONFIG.kicklox || {};
// Jusqu'a trois recherches enregistrees, parcourues dans le meme passage.
const URLS       = noyau.urlsPlateforme(CONFIG, 'kicklox', 'Kicklox');
const SEUIL      = Number(KX.scoreThresholdCandidature) || 70;
const MAX_PAGES  = Number(KX.maxPages) || 10;
const TJM_CONFIG = String(KX.tjmPropose || '').trim();

// Kicklox limite le message de candidature a 500 caracteres : au-dela, le site
// tronque ou refuse. On demande plus court a l'IA, et on coupe proprement.
const MAX_MESSAGE = 500;
const CIBLE_MESSAGE = 460;

// -- Journal --------------------------------------------------------------
// Mise en forme commune a tous les robots (noyau.creerJournal) : meme
// horodatage, meme etiquette de robot, memes niveaux. Deux terminaux ouverts
// cote a cote se relisent enfin de la meme facon, et les avertissements
// partent sur stderr au lieu de se noyer dans le flot ordinaire.
const C = noyau.COULEURS;
const { log, logOk, logWarn, logErr, logTitre, logDetail } = noyau.creerJournal('Kicklox');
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

// Coupe un texte a la derniere phrase entiere qui tient dans la limite. Une
// candidature coupee au milieu d'un mot fait plus de mal que trois mots en
// moins : Kicklox affiche ce message tel quel au recruteur.
function couperProprement(texte, limite) {
  const t = String(texte || '').replace(/\s+\n/g, '\n').trim();
  if (t.length <= limite) return t;
  const tronque = t.slice(0, limite);
  const finPhrase = Math.max(tronque.lastIndexOf('. '), tronque.lastIndexOf('.\n'), tronque.lastIndexOf('! '), tronque.lastIndexOf('? '));
  if (finPhrase > limite * 0.5) return tronque.slice(0, finPhrase + 1).trim();
  const finMot = tronque.lastIndexOf(' ');
  return (finMot > 0 ? tronque.slice(0, finMot) : tronque).trim();
}

async function scorerOffre(info, regles) {
  const prompt = `Tu es un expert en recrutement IT.
Voici les regles de calcul du score et le CV de reference :

${regles}

---
Mission Kicklox a evaluer :
Titre : ${info.nom}
Sous-titre : ${info.sousTitre || '-'}
Client : ${info.employeur || 'non precise'}
Lieu : ${info.lieu || 'non precise'}
Contrat : ${info.contrat || 'non precise'}
TJM / Remuneration : ${info.tjm || 'non precise'}
Duree : ${info.duree || 'non precisee'}
Competences demandees : ${info.competences || '-'}
Modalites : ${info.modalites || '-'}

Description complete :
${info.description}

---
Applique STRICTEMENT le bareme (exclusions, regles salaire/TJM incluses).
Reponds UNIQUEMENT avec un JSON valide :
{
  "score": <0-100>,
  "decision": "<label court>",
  "justification": "<2-4 phrases>",
  "message": "<si score >= ${SEUIL} : message de candidature de ${CIBLE_MESSAGE} caracteres MAXIMUM, espaces compris. C'est une limite technique du site, pas une preference : au-dela le message est refuse. Ecris a la premiere personne, cite deux faits concrets du CV qui repondent au besoin de la mission, termine par une phrase de disponibilite. Pas de formule de politesse longue, pas d'objet, pas de signature. Sinon chaine vide.>"
}`;
  return noyau.noterOffre(prompt, { appel: appelIATexte, seuil: SEUIL, champ: 'message', journal: logWarn });
}

// Question a choix (case a cocher, radio, liste deroulante) : l'IA repond en
// reprenant EXACTEMENT un des libelles proposes.
async function repondreChoixIA(question, options, regles, contexte) {
  const prompt = `Voici le CV et le profil du candidat :

${regles.slice(0, 16000)}

Mission concernee : ${contexte || '-'}

Un formulaire de candidature Kicklox pose :
"${question}"

Options possibles :
${options.map((o, i) => `${i + 1}. ${o}`).join('\n')}

Choisis l'option la plus exacte pour CE candidat, d'apres son CV. Ne devine pas :
si aucune option n'est justifiee par le CV, renvoie une chaine vide.

Reponds UNIQUEMENT avec ce JSON : { "choix": "<libelle exact d'une option, ou chaine vide>" }`;
  try { return String(parseJsonSouple(await appelIATexte(prompt)).choix || '').trim(); }
  catch (e) { logWarn(`IA (choix) : ${e.message}`); return ''; }
}

// Champ libre du formulaire (hors message principal) : reponse courte, tiree
// du CV, jamais inventee.
async function repondreTexteIA(question, regles, contexte, limite) {
  const prompt = `Voici le CV et le profil du candidat :

${regles.slice(0, 16000)}

Mission concernee : ${contexte || '-'}

Un formulaire de candidature Kicklox demande :
"${question}"

Reponds a la premiere personne, en ${limite} caracteres maximum, en t'appuyant
uniquement sur le CV. Si le CV ne permet pas de repondre, renvoie une chaine vide.

Reponds UNIQUEMENT avec ce JSON : { "reponse": "<texte, ou chaine vide>" }`;
  try {
    const r = String(parseJsonSouple(await appelIATexte(prompt)).reponse || '').trim();
    return couperProprement(r, limite);
  } catch (e) { logWarn(`IA (texte) : ${e.message}`); return ''; }
}

// ══════════════════════════ Navigateur ═══════════════════════════════════════
// Playwright ouvre Edge sur un profil temporaire qu'il cree lui-meme
// (launchPersistentContext('')) : rien n'exige que l'Edge de l'utilisateur soit
// ferme. Ce robot appelait pourtant « taskkill /F /IM msedge.exe », qui ne fait
// pas la difference entre une fenetre de navigation et l'Edge pilote par un
// autre robot. Deux robots lances a la suite, et le premier perdait son
// navigateur en pleine course : France Travail est mort dix-neuf secondes apres
// son demarrage, pendant la saisie de son code de securite.

// Kicklox n'affiche pas de bandeau cookies, mais LinkedIn oui pendant l'OAuth.
// On refuse le non essentiel quand le choix existe.
async function fermerBandeauCookies(page) {
  const refus = ['button:has-text("Refuser")', 'button:has-text("Continuer sans accepter")', 'button[action-type="DENY"]'];
  for (const sel of refus) {
    const b = page.locator(sel).first();
    if ((await b.count().catch(() => 0)) && (await b.isVisible().catch(() => false))) {
      if (await b.click({ timeout: 3000 }).then(() => true).catch(() => false)) { await page.waitForTimeout(700); return true; }
    }
  }
  const accepte = page.locator('button:has-text("Accepter")').first();
  if ((await accepte.count().catch(() => 0)) && (await accepte.isVisible().catch(() => false))) {
    await accepte.click({ timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(700);
    return true;
  }
  return false;
}

// ══════════════════════════ Connexion ════════════════════════════════════════
// La connexion se juge sur ce que la page AFFICHE, jamais sur son adresse : au
// retour de LinkedIn, Kicklox repasse par « /login?scopes=...&token=... » le
// temps d'echanger le jeton. Disqualifier toute URL contenant /login revenait a
// declarer l'echec une seconde avant l'ouverture de la session.
async function marqueursConnecte(page) {
  if (!/app\.kicklox\.com/i.test(page.url())) return false;
  const n = await page.locator('.Header__avatar, a[href="/my-applications"], a.MissionCard, .Page--Missions')
    .first().count().catch(() => 0);
  return n > 0;
}

// Le jeton est echange en JavaScript : il n'y a pas de navigation a attendre,
// seulement l'apparition de l'en-tete connecte.
async function attendreConnexion(page, secondes) {
  for (let i = 0; i < secondes; i++) {
    if (await marqueursConnecte(page)) return true;
    await sleep(1000);
  }
  return false;
}

async function saisirIdentifiantsLinkedIn(cible) {
  await fermerBandeauCookies(cible);
  const emailSels = [
    'input[autocomplete="username"]:visible',
    'input[name="session_key"]:visible',
    'input[id="username"]:visible',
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
  await champEmail.pressSequentially(CONFIG.linkedin.email, { delay: 60 });
  await cible.waitForTimeout(900);

  const champPass = cible.locator('input[autocomplete="current-password"]:visible, input[name="session_password"]:visible, input[type="password"]:visible').first();
  if (!(await noyau.visibleSous(champPass, 5000))) return false;
  await champPass.click().catch(() => {});
  // Le champ email etait vide avant saisie, pas celui-ci : le gestionnaire de
  // mots de passe du navigateur le preremplit et la saisie s'y ajoutait.
  await champPass.fill('').catch(() => {});
  await champPass.pressSequentially(CONFIG.linkedin.password, { delay: 55 });
  await cible.waitForTimeout(700);

  const valider = cible.locator('button[type="submit"]:has-text("identifier"), button:has-text("S\'identifier"), button:has-text("Sign in"), button[type="submit"]').first();
  if (await valider.isVisible({ timeout: 3000 }).catch(() => false)) await valider.click().catch(() => {});
  else await champPass.press('Enter').catch(() => {});

  await cible.waitForLoadState('domcontentloaded', { timeout: 20000 }).catch(() => {});
  await cible.waitForTimeout(3000);
  return true;
}

// LinkedIn affiche parfois un ecran d'autorisation OAuth avant de rendre la
// main au site appelant.
async function autoriserOAuthLinkedIn(cible) {
  if (!/linkedin\.com/i.test(cible.url())) return;
  const boutons = [
    '#oauth__auth-form__submit-btn',
    '[data-id="oauth__auth-form__submit-btn"]',
    'button:has-text("Autoriser")',
    'button:has-text("Allow")',
    // Compte LinkedIn deja ouvert : l'ecran propose « Continuer en tant que X ».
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
  if (!KX.email || !KX.password) return false;
  log('  Repli : connexion Kicklox par e-mail et mot de passe…');
  const email = page.locator('form#login input[name="email"], input[type="email"]').first();
  const pass = page.locator('form#login input[name="password"], input[type="password"]').first();
  if (!(await noyau.visibleSous(email, 5000))) return false;
  await email.fill(KX.email).catch(() => {});
  await pass.fill(KX.password).catch(() => {});
  await page.waitForTimeout(400);
  const btn = page.locator('form#login button[type="submit"], button:has-text("Se connecter")').first();
  await btn.click({ timeout: 6000 }).catch(() => {});
  await page.waitForLoadState('domcontentloaded', { timeout: 20000 }).catch(() => {});
  return await attendreConnexion(page, 20);
}

// Le <button> LinkedIn de Kicklox mesure 0x0 : ses enfants (logo et libelle)
// sortent du flux, si bien que Playwright le juge invisible et refuse de le
// cliquer. Mesure faite sur la page reelle : le conteneur fait 289x37 et le
// libelle 177x16, tous deux visibles. On vise donc le libelle, dont le clic
// remonte au bouton, et jamais le bouton lui-meme.
const SELECTEURS_LINKEDIN = [
  '.SignupForm__linkedin-label',
  '.SignupForm__linkedin-logo',
  '.SignupForm__linkedin-button',
];

// Kicklox est une application React chargee avec une dizaine de scripts tiers :
// « domcontentloaded » arrive bien avant que le formulaire soit peint. La
// premiere version sondait la page une fois, 14 ms apres l'ouverture, et
// concluait que le bouton LinkedIn n'existait pas. On l'attend maintenant.
// Deux issues possibles a l'ouverture : la session est encore valide et
// Kicklox affiche les offres, ou il faut se connecter. On rend la main des que
// l'une des deux apparait, sans attendre un delai fixe.
async function attendreConnexionOuFormulaire(page, secondes = 45) {
  // Le champ e-mail d'abord : c'est l'element du formulaire dont la visibilite
  // est la plus sure. Un selecteur qui commencait par un element de 0x0 faisait
  // repondre « invisible » a chaque tour, pendant quarante-cinq secondes.
  const cibleFormulaire = 'form#login input[name="email"], ' + SELECTEURS_LINKEDIN.join(', ');

  // Course biaisee : le formulaire EST la page qu'on vient d'ouvrir, il est donc
  // visible des le premier tour, tandis que la session doit d'abord etre
  // resolue en JavaScript par l'application. Le formulaire gagnait toujours, et
  // le robot repartait dans un aller-retour LinkedIn complet a chaque
  // lancement, avec 67 cookies et 29 clefs pourtant restaures.
  // On accorde donc quelques secondes d'avance a la session avant d'accepter le
  // formulaire comme verdict. Une session absente ne fera jamais apparaitre les
  // marqueurs : le cout est de quelques secondes, une seule fois.
  const GRACE_MS = 6000;
  const debut = Date.now();

  for (let i = 0; i < secondes * 2; i++) {
    if (await marqueursConnecte(page)) return 'connecte';
    const vu = await page.locator(cibleFormulaire).first().isVisible().catch(() => false);
    if (vu && Date.now() - debut >= GRACE_MS) return 'formulaire';
    await sleep(500);
  }

  // Ni l'un ni l'autre : on decrit ce que la page affiche vraiment, sinon le
  // prochain diagnostic repart de zero.
  const etat = await page.evaluate(() => ({
    titre: document.title,
    boutons: document.querySelectorAll('button').length,
    champs: document.querySelectorAll('input').length,
    texte: (document.body.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 160),
  })).catch(() => null);
  logWarn(`  Ni page connectee ni formulaire apres ${secondes} s.`);
  if (etat) logWarn(`  Page « ${etat.titre} » : ${etat.boutons} bouton(s), ${etat.champs} champ(s). Texte : ${etat.texte}`);
  return null;
}

// Le bouton LinkedIn de Kicklox est un <button> pilote par React : selon la
// version il remplace la page courante ou ouvre un onglet. On ne parie sur
// aucun des deux, et on n'attend un onglet que trois secondes.
async function cliquerBoutonLinkedIn(page, context) {
  for (const sel of SELECTEURS_LINKEDIN) {
    const b = page.locator(sel).first();
    // waitFor plutot que isVisible : l'element peut apparaitre une seconde
    // apres les champs e-mail, il ne faut pas le manquer de peu.
    const visible = await b.waitFor({ state: 'visible', timeout: 8000 }).then(() => true).catch(() => false);
    if (!visible) continue;
    log(`  Clic sur « Se connecter avec LinkedIn » (${sel}).`);
    const [popup] = await Promise.all([
      context.waitForEvent('page', { timeout: 3000 }).catch(() => null),
      b.click({ timeout: 8000 }).catch(() => {}),
    ]);
    return { clique: true, popup };
  }

  // Filet : si Kicklox change sa mise en page et que plus rien n'est visible,
  // on declenche le gestionnaire du bouton lui-meme depuis la page.
  const secours = await page.evaluate(() => {
    const b = document.querySelector('.SignupForm__linkedin-button button');
    if (!b) return false;
    b.click();
    return true;
  }).catch(() => false);
  if (secours) {
    log('  Clic de secours sur le bouton LinkedIn (element sans surface).');
    return { clique: true, popup: null };
  }
  return { clique: false, popup: null };
}

// Derniere cartouche avant d'abandonner : la fenetre est ouverte sous les yeux
// de l'utilisateur, autant lui laisser terminer a la main plutot que de fermer
// Edge et de perdre le passage entier.
async function repriseManuelle(page, minutes = 3) {
  logWarn(`Connexion automatique impossible. Termine-la a la main dans la fenetre ouverte.`);
  logWarn(`  Le robot patiente ${minutes} minutes et reprend des que tu es connecte.`);
  for (let i = 0; i < minutes * 6; i++) {
    if (await marqueursConnecte(page)) { logOk('Connexion manuelle detectee, on reprend.'); return true; }
    if (i && i % 6 === 0) log(`  Toujours en attente… (${i / 6} min sur ${minutes})`);
    await sleep(10000);
  }
  return false;
}

async function seConnecter(page, context) {
  // On passe systematiquement par la page de connexion : c'est la seule qui
  // porte le bouton LinkedIn. Un compte deja ouvert y est redirige tout seul
  // vers les offres, la verification qui suit le detecte donc sans detour.
  log('Ouverture de la page de connexion Kicklox…');
  await page.goto('https://app.kicklox.com/login', { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});

  const issue = await attendreConnexionOuFormulaire(page);
  if (issue === 'connecte') {
    logOk('Session Kicklox deja valide.');
    await context.storageState({ path: AUTH_KX_PATH }).catch(() => {});
    return true;
  }
  if (issue === 'formulaire') log(`  Formulaire de connexion affiche (${page.url().slice(0, 70)}).`);
  await fermerBandeauCookies(page);

  const { clique, popup } = await cliquerBoutonLinkedIn(page, context);
  if (!clique) {
    logWarn('  Bouton « Se connecter avec LinkedIn » introuvable sur la page.');
  } else {
    const cible = popup || page;
    if (popup) log('  LinkedIn s\'ouvre dans un onglet dedie.');
    await cible.waitForLoadState('domcontentloaded', { timeout: 25000 }).catch(() => {});

    // La redirection vers LinkedIn prend parfois deux secondes, parfois dix.
    // On s'arrete des que LinkedIn est atteint, ou des que Kicklox nous a
    // deja reconnecte (jeton encore valide : l'aller-retour est instantane).
    for (let i = 0; i < 30; i++) {
      if (/linkedin\.com/i.test(cible.url())) break;
      if (await marqueursConnecte(page)) break;
      await sleep(500);
    }
    log(`  Etape LinkedIn : ${cible.url().slice(0, 80)}`);

    if (/linkedin\.com/i.test(cible.url())) {
      if (/\/(login|uas|checkpoint\/lg)/i.test(cible.url())) {
        log('  LinkedIn demande les identifiants…');
        await saisirIdentifiantsLinkedIn(cible);
      }
      // Ecran d'autorisation, ou choix du compte deja connecte.
      await autoriserOAuthLinkedIn(cible);
    }

    if (popup && !popup.isClosed()) {
      // L'onglet OAuth se referme seul une fois le jeton transmis a Kicklox.
      for (let i = 0; i < 20 && !popup.isClosed(); i++) await sleep(1000);
    }

    // Retour Kicklox : le jeton arrive dans l'URL /login?scopes=...&token=...
    // et la session s'ouvre en JavaScript, sans nouvelle navigation.
    const ok = await attendreConnexion(page, 30);
    if (!ok && /linkedin\.com/i.test(page.url())) {
      logWarn('  Toujours sur LinkedIn : verification (code, captcha) probablement demandee.');
    }
  }

  if (await marqueursConnecte(page)) {
    logOk('Connexion Kicklox reussie via LinkedIn.');
    await context.storageState({ path: AUTH_KX_PATH }).catch(() => {});
    return true;
  }

  // Deuxieme chance : le formulaire e-mail / mot de passe, s'il est renseigne.
  if (KX.email && KX.password) {
    if (!/app\.kicklox\.com\/login/i.test(page.url())) {
      await page.goto('https://app.kicklox.com/login', { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
      await page.waitForTimeout(2000);
    }
    if (await connexionParMotDePasse(page)) {
      logOk('Connexion Kicklox reussie (e-mail / mot de passe).');
      await context.storageState({ path: AUTH_KX_PATH }).catch(() => {});
      return true;
    }
  }

  // Troisieme chance : l'utilisateur, dans la fenetre deja ouverte.
  if (await repriseManuelle(page, 3)) {
    await context.storageState({ path: AUTH_KX_PATH }).catch(() => {});
    return true;
  }

  logErr('Connexion Kicklox impossible.');
  logErr('  Verifie tes identifiants LinkedIn dans Reglages > Comptes. Si LinkedIn');
  logErr('  reclame un code a chaque fois, renseigne aussi l\'e-mail et le mot de passe');
  logErr('  de ton compte Kicklox dans Reglages > Comptes > Compte Kicklox.');
  return false;
}

// ══════════════════════════ Collecte des annonces ════════════════════════════
// Les cartes de resultats portent le lieu et le type de contrat : on les garde,
// la fiche detaillee ne les repete pas toujours.
async function cartesDeLaPage(page) {
  return await page.$$eval('a.MissionCard[href*="/missions/"]', (as) => as.map((a) => {
    const txt = (sel) => { const n = a.querySelector(sel); return n ? (n.innerText || '').trim() : ''; };
    const metas = Array.from(a.querySelectorAll('.MissionCard__metas .Modality__content'))
      .map((n) => (n.innerText || '').trim()).filter(Boolean);
    return {
      url: a.href.split('?')[0].split('#')[0],
      titre: txt('.MissionCard__title-job'),
      employeur: txt('.MissionCard__company-name'),
      contrat: metas[0] || '',
      lieu: metas[1] || '',
    };
  })).catch(() => []);
}

// ═══════════════════ Combien de pages a demander reellement ══════════════════
// Le bandeau « Pour preserver la qualite de nos services » fait partie du
// gabarit : il est toujours dans le DOM, resultats ou pas. Ce n'est donc pas
// lui qui vide la liste.
//
// La vraie cause : Algolia renvoie « hitsPerPage » offres par page (20 par
// defaut dans l'URL de recherche). Avec 15 offres au total, la page 2 est vide
// et n'affiche meme pas de pagination. Le script la demandait quand meme, puis
// interpretait le vide. On calcule donc le nombre de pages a partir du
// compteur affiche, et on s'arrete la.
function nbPagesAttendues(base, annonce) {
  // Les milliers sont separes par une espace fine ou insecable : on les retire
  // avant parseInt, qui s'arreterait au premier blanc (« 1 582 » lu « 1 »).
  const brut = ((annonce || '').match(/(\d[\d\s  ]*)\s*offres?/i) || [])[1] || '';
  const total = parseInt(brut.replace(/[\s  ]/g, ''), 10);
  if (!Number.isFinite(total) || total <= 0) return null;
  // hitsPerPage peut etre encode ([...] ou %5B...%5D) selon comment l'URL a ete
  // copiee depuis le navigateur.
  const m = String(base).match(/hitsPerPage(?:%5D|\])?=(\d+)/i);
  const parPage = m ? parseInt(m[1], 10) : 20;
  if (!Number.isFinite(parPage) || parPage <= 0) return null;
  return Math.max(1, Math.ceil(total / parPage));
}

// Liste vide alors que le compteur annonce des offres : Algolia n'a pas peint
// le resultat. Attendre davantage ne sert a rien, il faut relancer la requete.
async function listeVideMalgreDesResultats(page) {
  return await page.evaluate(() => {
    if (document.querySelector('a.MissionCard')) return false;
    const compteur = document.querySelector('.AlgoliaView__result');
    if (!compteur) return false;
    return /[1-9]/.test((compteur.innerText || '').split('offre')[0] || '');
  }).catch(() => false);
}

// `cible` = numero de la page en cours. Cliquer « 1 » depuis la page 2
// ramenerait a la premiere, et la pagination serait prise pour terminee.
async function relancerRecherche(page, cible = 1, essais = 2) {
  for (let i = 1; i <= essais; i++) {
    if (!(await listeVideMalgreDesResultats(page))) return true;

    log(`  Liste vide alors que des offres sont annoncees : relance (essai ${i}/${essais}).`);
    const clique = await page.evaluate((n) => {
      const b = Array.from(document.querySelectorAll('.Pagination__list-item button, .Pagination button'))
        .find((x) => (x.textContent || '').trim() === String(n) && !x.disabled);
      if (!b) return false;
      b.scrollIntoView({ block: 'center' });
      b.click();
      return true;
    }, cible).catch(() => false);

    // Pas de pagination affichee (cas d'une seule page) : le rechargement
    // relance la requete Algolia, c'est le seul levier restant.
    if (!clique) await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});

    const revenue = await page.waitForSelector('a.MissionCard', { state: 'visible', timeout: 15000 })
      .then(() => true).catch(() => false);
    if (revenue) { log('  Liste revenue.'); await page.waitForTimeout(800); return true; }
  }
  return !(await listeVideMalgreDesResultats(page));
}

// L'URL copiee depuis le site contient deja « page=1 » : ajouter un second
// parametre laisserait le site sur la premiere page indefiniment. On remplace
// celui qui existe plutot que d'en empiler un autre.
function urlPage(base, n) {
  if (/[?&]page=\d+/.test(base)) return base.replace(/([?&]page=)\d+/, '$1' + n);
  return base + (base.includes('?') ? '&' : '?') + 'page=' + n;
}

// Meme prudence que sur Le Hibou : un clic de pagination non verifie faisait
// croire a une derniere page des la premiere. On compare la liste avant/apres.
async function allerPage(page, base, n) {
  const avant = (await cartesDeLaPage(page)).map((c) => c.url).join('|');

  await page.goto(urlPage(base, n), { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
  // La page suivante est re-peinte par React : on lui laisse le temps de
  // remplacer les cartes, sinon on comparerait la liste a elle-meme.
  await page.waitForSelector('a.MissionCard', { state: 'visible', timeout: 20000 }).catch(() => {});
  await relancerRecherche(page, n, 1);
  await page.waitForTimeout(1500);
  if ((await cartesDeLaPage(page)).map((c) => c.url).join('|') !== avant) return 'url';

  const clique = await page.evaluate((cible) => {
    const boutons = Array.from(document.querySelectorAll('.Pagination__list-item button, .Pagination button, nav button'));
    const texte = (b) => ((b.textContent || '') + ' ' + (b.getAttribute('aria-label') || '')).replace(/\s+/g, '').trim();
    const parNumero = boutons.find((b) => texte(b) === String(cible) && !b.disabled);
    const parFleche = boutons.find((b) => /suivant|next|›|»|→/i.test(texte(b)) && !b.disabled);
    const choisi = parNumero || parFleche;
    if (!choisi) return false;
    choisi.scrollIntoView({ block: 'center' });
    choisi.click();
    return true;
  }, n).catch(() => false);

  if (!clique) return null;
  await page.waitForTimeout(3500);
  return (await cartesDeLaPage(page)).map((c) => c.url).join('|') !== avant ? 'clic' : null;
}

// Une recherche : ses pages, ses cartes. Le dedoublonnage entre recherches est
// fait par l'appelant, sur l'URL de la mission.
async function collecterUneRecherche(page, base, parUrl) {
  log(`Ouverture de la recherche : ${base.slice(0, 90)}…`);
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 40000 });
  // Meme patience que sur la page de connexion : la liste est peinte par React
  // bien apres le chargement du document.
  let listeLa = await page.waitForSelector('a.MissionCard', { state: 'visible', timeout: 40000 })
    .then(() => true).catch(() => false);
  // Des offres annoncees mais aucune carte : on relance avant d'abandonner.
  if (!listeLa) listeLa = await relancerRecherche(page);
  if (!listeLa) {
    logWarn('  Aucune carte de mission apres 40 s.');
    logWarn('  Verifie l\'URL de recherche dans Reglages > Plateformes & seuils : elle doit');
    logWarn('  afficher des resultats quand tu l\'ouvres toi-meme dans le navigateur.');
  }

  const annonce = (await page.locator('.AlgoliaView__result').first().innerText({ timeout: 3000 }).catch(() => '')) || '';
  if (annonce.trim()) log('  ' + annonce.replace(/\s+/g, ' ').trim());

  // Sans cette borne, une recherche a 15 offres (20 par page) faisait charger
  // une page 2 vide : 20 s d'attente et un « 0 nouvelle mission » trompeur.
  const pagesReelles = nbPagesAttendues(base, annonce);
  const derniere = pagesReelles ? Math.min(MAX_PAGES, pagesReelles) : MAX_PAGES;
  if (pagesReelles) log(`  ${pagesReelles} page(s) de resultats a parcourir.`);

  for (let p = 1; p <= derniere; p++) {
    if (p > 1) {
      const voie = await allerPage(page, base, p);
      if (!voie) { log(`  Plus de page apres la ${p - 1}e : recherche terminee.`); break; }
      if (p === 2) log(`  Pagination via ${voie === 'url' ? 'l\'URL (?page=N)' : 'les boutons numerotes'}.`);
    }
    const avant = parUrl.size;
    for (const c of await cartesDeLaPage(page)) if (c.url) parUrl.set(c.url, c);
    const ajout = parUrl.size - avant;
    log(`  Page ${p} : ${ajout} nouvelle(s) mission(s), ${parUrl.size} au total.`);
    if (p > 1 && ajout === 0) { log('  Aucune nouvelle mission : recherche terminee.'); break; }
  }
}

async function collecterMissions(page) {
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

// ══════════════════════════ Lecture d'une mission ════════════════════════════
// Kicklox ecrit « 1 300 € » avec une espace insecable : sans elle dans la
// classe de caracteres, la fourchette serait lue « 1 » puis « 300 ».
function bornesTjm(texte) {
  const nombres = [...String(texte || '').matchAll(/(\d[\d\s  ]*)\s*€/g)]
    .map((m) => parseInt(m[1].replace(/[\s  ]/g, ''), 10))
    .filter((n) => n >= 100 && n <= 5000);
  if (!nombres.length) return null;
  return { min: Math.min(...nombres), max: Math.max(...nombres) };
}

async function lireMission(page) {
  await page.waitForSelector('.MissionTop__job, h1', { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(1200);

  return await page.evaluate(() => {
    const txt = (sel) => { const n = document.querySelector(sel); return n ? (n.innerText || '').replace(/\s+/g, ' ').trim() : ''; };
    const tous = (sel) => Array.from(document.querySelectorAll(sel)).map((n) => (n.innerText || '').replace(/\s+/g, ' ').trim()).filter(Boolean);

    const modalites = tous('.Mission__section--Modalities .Modality__content');
    const sections = Array.from(document.querySelectorAll('.Mission__section-inner'))
      .map((n) => (n.innerText || '').trim()).filter(Boolean).join('\n\n');
    const competences = tous('.Mission__section-sub .Tags__view .Tag');

    return {
      nom: txt('.MissionTop__job') || txt('h1'),
      sousTitre: txt('.MissionTop__name'),
      employeur: txt('.MissionTop__company-name'),
      modalites: modalites.join(' | '),
      competences: competences.join(', '),
      description: sections.slice(0, 9000) || (document.body.innerText || '').slice(0, 9000),
    };
  });
}

function completerInfos(info, carte) {
  const mods = info.modalites || '';
  const desc = info.description || '';
  const trouver = (re, source) => { const m = String(source).match(re); return m ? m[1].replace(/\s+/g, ' ').trim() : ''; };

  info.employeur = info.employeur || carte.employeur || '';
  info.contrat = trouver(/(Prestation|CDI|CDD|Stage|Alternance|Freelance)/i, mods) || carte.contrat || '';
  info.duree = trouver(/Dur[ée]e\s*:\s*([^|]+)/i, mods) || trouver(/Dur[ée]e de la mission\s*:?\s*([^\n]{1,50})/i, desc) || '';
  info.lieu = carte.lieu || trouver(/Localisation\s*:\s*([^\n|]{2,60})/i, desc) || '';

  const partTjm = (mods.split('|').find((p) => /€/.test(p)) || '').trim()
    || trouver(/R[ée]mun[ée]ration\s*:\s*([^\n]{1,60})/i, desc);
  info.tjm = partTjm.replace(/\s+/g, ' ').trim();
  info.bornes = bornesTjm(partTjm);
  return info;
}

// ══════════════════════════ Fenetre de candidature ═══════════════════════════
// Tarif propose. Cette fonction n'est appelee que sur un champ VIDE : ce que
// Kicklox a prerempli depuis le profil n'est jamais ecrase. La valeur des
// Reglages fait foi ; a defaut on s'aligne sur le haut de la fourchette
// annoncee, et on le dit dans le journal plutot que de le decider en silence.
function tarifPropose(info) {
  if (TJM_CONFIG) {
    const n = parseInt(TJM_CONFIG.replace(/[^\d]/g, ''), 10);
    if (n) {
      if (info.bornes && n > info.bornes.max) {
        logWarn(`Ton TJM (${n} €) depasse le haut de fourchette de la mission (${info.bornes.max} €) : envoye tel quel.`);
      }
      return { valeur: String(n), origine: 'Reglages' };
    }
  }
  if (info.bornes) return { valeur: String(info.bornes.max), origine: 'haut de la fourchette de l\'annonce' };
  return { valeur: null, origine: null };
}

// Date de disponibilite : ISO pour un vrai champ date, format francais pour un
// champ texte, sinon le site refuse la saisie.
function dateDuJour(type) {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return type === 'date'
    ? `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
    : `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
}

// Inventaire des champs de la fenetre, avec un libelle exploitable. Meme
// methode que sur La Secu : aria-labelledby et voisins compris, car beaucoup de
// formulaires React n'ont ni id ni <label for>.
async function inventaireModale(racine) {
  return await racine.evaluate((root) => {
    const propre = (t) => String(t || '').replace(/\s+/g, ' ').trim();
    const libelle = (el) => {
      const par = el.getAttribute('aria-labelledby');
      if (par) {
        const t = par.split(/\s+/).map((id) => { const n = document.getElementById(id); return n ? n.textContent : ''; }).join(' ');
        if (propre(t)) return propre(t);
      }
      if (propre(el.getAttribute('aria-label'))) return propre(el.getAttribute('aria-label'));
      if (el.id) { const l = document.querySelector(`label[for="${el.id}"]`); if (l) return propre(l.textContent); }
      const l = el.closest('label'); if (l) return propre(l.textContent);
      for (let s = el.nextElementSibling, n = 0; s && n < 3; s = s.nextElementSibling, n++) {
        if (propre(s.textContent)) return propre(s.textContent);
      }
      const bloc = el.closest('.Field, .form-group, div');
      if (bloc) {
        const t = bloc.querySelector('.Field__label, label, legend, .LabelledChoice__label');
        if (t && propre(t.textContent)) return propre(t.textContent);
      }
      if (propre(el.getAttribute('placeholder'))) return propre(el.getAttribute('placeholder'));
      return '';
    };
    const visible = (el) => !!(el.offsetParent !== null || el.getClientRects().length);

    const inventorier = (sel, extra = () => ({})) =>
      Array.from(root.querySelectorAll(sel)).map((el, i) => ({
        i, nom: el.name || '', libelle: libelle(el), visible: visible(el), ...extra(el),
      }));

    return {
      fichiers: inventorier('input[type="file"]', (el) => ({ dejaRempli: !!(el.files && el.files.length) })),
      textes: inventorier('input[type="text"], input[type="number"], input[type="tel"], input[type="email"], input[type="date"], input:not([type])',
        (el) => ({ type: (el.getAttribute('type') || 'text').toLowerCase(), valeur: el.value || '' })),
      zones: inventorier('textarea', (el) => ({ valeur: el.value || '', max: el.maxLength > 0 ? el.maxLength : 0 })),
      editeurs: Array.from(root.querySelectorAll('[contenteditable="true"]')).map((el, i) => ({ i, libelle: libelle(el), visible: visible(el), valeur: propre(el.textContent) })),
      cases: inventorier('input[type="checkbox"]', (el) => ({ coche: el.checked })),
      radios: inventorier('input[type="radio"]', (el) => ({ coche: el.checked })),
      listes: Array.from(root.querySelectorAll('select')).map((el, i) => ({
        i, nom: el.name || '', libelle: libelle(el), visible: visible(el),
        options: Array.from(el.options).map((o) => propre(o.textContent)),
        choisi: propre((el.selectedOptions[0] || {}).textContent),
      })),
      texteEntier: propre(root.innerText).slice(0, 2000),
    };
  }).catch(() => null);
}

async function cocherCase(racine, loc, lib) {
  let ok = await loc.check({ force: true, timeout: 2500 }).then(() => true).catch(() => false);
  if (!ok) {
    ok = await loc.evaluate((el) => {
      const l = el.closest('label') || (el.id ? document.querySelector(`label[for="${el.id}"]`) : null);
      (l || el).click();
      if (!el.checked) { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); }
      return el.checked;
    }).catch(() => false);
  }
  const coche = await loc.isChecked().catch(() => false);
  if (coche) log(`    ☑ ${(lib || '(sans libelle)').slice(0, 70)}`);
  else logWarn(`Case impossible a cocher : ${(lib || '(sans libelle)').slice(0, 70)}`);
  return coche;
}

// Choisit l'option d'une question a choix. Renvoie -1 quand la reponse est
// indeterminee : cocher au hasard reviendrait a declarer une fausse
// information a un client, ce qui est pire qu'une question laissee vide.
async function choisirOption(question, libelles, regles, contexte) {
  const utilisables = libelles.filter((l) => l && l !== '(option)');
  if (!utilisables.length) {
    logWarn(`Libelles illisibles pour « ${String(question).slice(0, 50)} » : laissee vide.`);
    return -1;
  }
  const choix = String(await repondreChoixIA(question, libelles, regles, contexte) || '').trim();
  if (!choix) { logWarn(`Pas de reponse IA pour « ${String(question).slice(0, 50)} » : laissee vide.`); return -1; }
  // Comparer 15 caracteres confondait « Je suis disponible dans 1 mois » et
  // « Je suis disponible immediatement ».
  const idx = noyau.apparierOption(libelles, choix);
  if (idx < 0) { logWarn(`Reponse IA « ${choix.slice(0, 40)} » hors options : laissee vide.`); return -1; }
  return idx;
}

async function remplirModale(page, racine, info, message, regles) {
  const inv = await inventaireModale(racine);
  if (!inv) { logWarn('Contenu du formulaire illisible.'); return false; }

  const contexte = `${info.nom} (${info.employeur || 'client'}) — ${info.competences || ''}`.slice(0, 300);

  // ── 1. CV ──
  const champsFichier = racine.locator('input[type="file"]');
  if (!inv.fichiers.length && fs.existsSync(CV_PDF_PATH)) {
    log('    Pas de champ fichier : Kicklox utilise le CV de ton profil.');
  }
  for (const f of inv.fichiers) {
    if (f.dejaRempli) { log('    Fichier deja joint par le site.'); continue; }
    const cle = (f.libelle + ' ' + f.nom).toLowerCase();
    if (/lettre|motivation/.test(cle)) continue; // pas de lettre PDF sur Kicklox
    if (!fs.existsSync(CV_PDF_PATH)) {
      logWarn(`CV introuvable (${path.basename(CV_PDF_PATH)}) : depose-le dans Reglages > Profil et fichiers.`);
      break;
    }
    if (await noyau.joindreFichier(champsFichier.nth(f.i), CV_PDF_PATH, logWarn)) logOk(`    CV joint${f.libelle ? ' → ' + f.libelle.slice(0, 45) : ''}.`);
    await page.waitForTimeout(2000);
  }

  // ── 2. Message de candidature (zone de texte ou editeur riche) ──
  let messagePose = false;
  const zones = racine.locator('textarea');
  for (const z of inv.zones) {
    if (!z.visible || String(z.valeur).trim()) continue;
    const cle = (z.libelle + ' ' + z.nom).toLowerCase();
    const limite = Math.min(z.max || MAX_MESSAGE, MAX_MESSAGE);
    if (!messagePose && (/message|motivation|candidature|presentation|pourquoi/.test(cle) || inv.zones.length === 1)) {
      const texte = couperProprement(message, limite);
      await zones.nth(z.i).fill(texte).catch(() => {});
      messagePose = true;
      logOk(`    Message pose (${texte.length}/${limite} caracteres).`);
    } else {
      const reponse = await repondreTexteIA(z.libelle || 'Complement de candidature', regles, contexte, limite);
      if (!reponse) { logWarn(`Champ « ${(z.libelle || '?').slice(0, 45)} » laisse vide (pas de reponse fiable).`); continue; }
      await zones.nth(z.i).fill(reponse).catch(() => {});
      log(`    « ${(z.libelle || '?').slice(0, 45)} » → ${reponse.slice(0, 60)}…`);
    }
    await page.waitForTimeout(400);
  }
  if (!messagePose && inv.editeurs.length) {
    const ed = racine.locator('[contenteditable="true"]').first();
    const texte = couperProprement(message, MAX_MESSAGE);
    await ed.click({ timeout: 3000 }).catch(() => {});
    const pose = await ed.evaluate((el, t) => {
      el.focus();
      el.innerHTML = '';
      document.execCommand('insertText', false, t);
      el.dispatchEvent(new InputEvent('input', { bubbles: true }));
      return (el.textContent || '').length > 0;
    }, texte).catch(() => false);
    if (pose) { messagePose = true; logOk(`    Message pose dans l'editeur (${texte.length} caracteres).`); }
  }
  if (!messagePose && message) logWarn('Aucun champ trouve pour le message de candidature.');

  // ── 3. Champs texte : tarif, date, puis le reste via l'IA ──
  const champsTexte = racine.locator('input[type="text"], input[type="number"], input[type="tel"], input[type="email"], input[type="date"], input:not([type])');
  for (const t of inv.textes) {
    if (!t.visible || String(t.valeur).trim()) continue;
    const cle = (t.libelle + ' ' + t.nom).toLowerCase();
    const champ = champsTexte.nth(t.i);

    if (/tjm|tarif|taux|prix|journalier|r[ée]mun|montant|€/.test(cle)) {
      const { valeur, origine } = tarifPropose(info);
      if (valeur) {
        await champ.fill(valeur).catch(() => {});
        log(`    Tarif propose : ${valeur} € (${origine}).`);
      } else {
        logWarn('Aucun tarif renseigne (ni Reglages, ni fourchette lisible) : le site peut refuser l\'envoi.');
      }
      continue;
    }
    if (/naissance/.test(cle)) {
      logWarn('Date de naissance demandee : laissee vide, donnee personnelle.');
      continue;
    }
    if (t.type === 'date' || /disponib|d[ée]marrage|d[ée]but|date/.test(cle)) {
      const quand = dateDuJour(t.type);
      await champ.fill(quand).catch(() => {});
      log(`    Disponibilite : ${quand} (des que possible).`);
      continue;
    }
    // Une adresse ou un numero ne se devinent pas : on ne laisse pas l'IA
    // inventer une donnee personnelle qui partira chez un client.
    if (/rue|adresse|code postal|ville|siret|iban|t[ée]l[ée]phone|portable/.test(cle)) {
      logWarn(`Champ « ${(t.libelle || t.nom).slice(0, 45)} » laisse vide : donnee personnelle, a remplir dans ton profil Kicklox.`);
      continue;
    }
    if (!t.libelle && !t.nom) continue;
    const reponse = await repondreTexteIA(t.libelle || t.nom, regles, contexte, 120);
    if (!reponse) { logWarn(`Champ « ${(t.libelle || t.nom).slice(0, 45)} » laisse vide.`); continue; }
    await champ.fill(reponse).catch(() => {});
    log(`    « ${(t.libelle || t.nom).slice(0, 45)} » → ${reponse.slice(0, 50)}`);
  }

  // ── 4. Cases a cocher : engagement isole = a cocher, groupe = une reponse ──
  const cases = racine.locator('input[type="checkbox"]');
  const groupes = new Map();
  for (const c of inv.cases) {
    if (!c.visible || c.coche) continue;
    const cle = c.nom || `solo-${c.i}`;
    if (!groupes.has(cle)) groupes.set(cle, []);
    groupes.get(cle).push(c);
  }
  for (const [cle, groupe] of groupes) {
    if (groupe.length === 1) {
      // Case unique : acceptation des regles de la plateforme, engagement de
      // disponibilite… C'est exactement ce que l'utilisateur coche a la main.
      await cocherCase(racine, cases.nth(groupe[0].i), groupe[0].libelle || cle);
    } else {
      const libelles = groupe.map((c) => c.libelle || '(option)');
      log(`    Question « ${cle.slice(0, 60)} »`);
      const idx = await choisirOption(cle, libelles, regles, contexte);
      if (idx < 0) continue;
      await cocherCase(racine, cases.nth(groupe[idx].i), libelles[idx]);
    }
    await page.waitForTimeout(300);
  }

  // ── 5. Boutons radio : une seule reponse par groupe ──
  const radios = racine.locator('input[type="radio"]');
  const groupesRadio = new Map();
  for (const r of inv.radios) {
    if (!r.visible) continue;
    const cle = r.nom || `solo-${r.i}`;
    if (!groupesRadio.has(cle)) groupesRadio.set(cle, []);
    groupesRadio.get(cle).push(r);
  }
  for (const [cle, groupe] of groupesRadio) {
    if (groupe.some((r) => r.coche)) continue;
    const libelles = groupe.map((r) => r.libelle || '(option)');
    log(`    Question « ${cle.slice(0, 60)} »`);
    const idx = await choisirOption(cle, libelles, regles, contexte);
    if (idx < 0) continue;
    await cocherCase(racine, radios.nth(groupe[idx].i), libelles[idx]);
    await page.waitForTimeout(300);
  }

  // ── 6. Listes deroulantes ──
  const PLACEHOLDER = /^(--|\s*$|choisir|s[ée]lectionner|veuillez)/i;
  const listes = racine.locator('select');
  for (const l of inv.listes) {
    if (!l.visible) continue;
    if (l.choisi && !PLACEHOLDER.test(l.choisi)) continue;
    const options = l.options.filter((o) => o && !PLACEHOLDER.test(o));
    if (!options.length) continue;
    const accepte = options.find((o) => /j'?accepte|oui/i.test(o));
    let choix;
    if (accepte && (/consent|accord|conditions|r[ée]gles|charte|donn[ée]es/i.test(l.libelle) || options.length <= 2)) choix = accepte;
    else {
      const idx = await choisirOption(l.libelle || 'Choisis la meilleure option', options, regles, contexte);
      if (idx < 0) continue;
      choix = options[idx];
    }
    const ok = await listes.nth(l.i).selectOption({ label: choix }).then(() => true).catch(() => false);
    if (!ok) await listes.nth(l.i).selectOption({ index: l.options.indexOf(choix) }).catch(() => {});
    log(`    Liste « ${(l.libelle || 'select').slice(0, 50)} » → ${String(choix).slice(0, 40)}`);
  }

  return true;
}

// Envoi : on vise le bouton de validation de la fenetre, jamais « Annuler » ni
// « Masquer cette offre ».
async function envoyerModale(page, racine) {
  const bouton = racine.locator('button').filter({ hasText: /postuler|envoyer|confirmer|valider|soumettre/i }).last();
  if (!(await bouton.count().catch(() => 0))) {
    logWarn('Bouton d\'envoi introuvable dans la fenetre.');
    return false;
  }
  if (await bouton.isDisabled().catch(() => false)) {
    logWarn('Bouton d\'envoi desactive : un champ obligatoire manque.');
    return false;
  }
  await bouton.scrollIntoViewIfNeeded().catch(() => {});
  const avant = await noyau.temoinEnvoi(page);
  await bouton.click({ timeout: 8000 }).catch(() => {});
  // Kicklox affiche « Felicitations, votre candidature a bien ete prise en compte ! ».
  return (await noyau.preuveEnvoi(page, avant, { attente: 26000, formulaire: '.ReactModal__Content' })).etat;
}

async function fermerModale(page) {
  const fermer = page.locator('.Modal__close, .ReactModal__Content button[aria-label*="fermer" i]').first();
  if ((await fermer.count().catch(() => 0)) && (await fermer.isVisible().catch(() => false))) {
    await fermer.click({ timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(800);
  }
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(500);
}

async function postuler(page, info, message, regles) {
  const btn = page.locator('button.Mission__actionApply, button:has-text("Postuler à cette offre")').first();
  if (!(await btn.count().catch(() => 0)) || !(await btn.isVisible().catch(() => false))) {
    const corps = (await page.locator('body').innerText({ timeout: 3000 }).catch(() => '')) || '';
    if (/candidature.*(envoy[ée]e|en cours)|d[ée]j[àa] postul/i.test(corps)) return { ok: false, raison: 'Deja postule' };
    return { ok: false, raison: 'Bouton Postuler absent' };
  }

  await btn.scrollIntoViewIfNeeded().catch(() => {});
  await btn.click({ timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(2500);

  const racine = page.locator('.ReactModal__Content').last();
  // 18 s plutot que 8 : sur un reseau lent/sature la fenetre React met du temps
  // a s'afficher, et une bonne offre finissait en « Formulaire non ouvert ».
  const modaleLa = await noyau.visibleSous(racine, 18000);
  if (!modaleLa) {
    // Certaines missions envoient directement, sans fenetre intermediaire.
    const corps = (await page.locator('body').innerText({ timeout: 3000 }).catch(() => '')) || '';
    if (/f[ée]licitations|candidature a bien [ée]t[ée] prise en compte/i.test(corps)) return { ok: true };
    return { ok: false, raison: 'Formulaire de candidature non ouvert' };
  }

  const rempli = await remplirModale(page, racine, info, message, regles);
  if (!rempli) { await fermerModale(page); return { ok: false, raison: 'Formulaire illisible' }; }

  const envoye = await envoyerModale(page, racine);
  await fermerModale(page);
  return envoye === 'envoyee' ? { ok: true } : { ok: false, raison: envoye === 'inconnue' ? 'Envoi non confirmé (à vérifier)' : 'Envoi refuse par le site' };
}

// ══════════════════════════ Programme principal ══════════════════════════════
(async () => {
  logTitre('=== APOST : Kicklox ===');

  // Tout ce qui manque est signale AVANT d'ouvrir Edge : inutile de fermer le
  // navigateur de l'utilisateur pour lui annoncer ensuite qu'un champ est vide.
  const liOk = CONFIG.linkedin && CONFIG.linkedin.email && CONFIG.linkedin.password;
  if (!liOk && !(KX.email && KX.password)) {
    logErr('Aucun moyen de connexion a Kicklox.');
    logErr('  Ouvre le launcher > Reglages > Comptes et renseigne ton compte LinkedIn');
    logErr('  (c\'est ainsi que Kicklox te connecte), ou a defaut l\'e-mail et le mot de');
    logErr('  passe de ton compte Kicklox dans la section Kicklox.');
    return;
  }
  // Les trois recherches sont verifiees, pas seulement la premiere : une URL
  // fautive en position 2 ferait echouer le passage au milieu du travail.
  const mauvaise = URLS.find((u) => !/^https?:\/\/app\.kicklox\.com\//.test(u));
  if (mauvaise) {
    logErr('URL de recherche Kicklox invalide : ' + mauvaise);
    logErr('  Attendu une adresse commencant par https://app.kicklox.com/');
    return;
  }
  if (!fs.existsSync(REGLES_PATH)) { logErr('Regles.txt introuvable : ' + REGLES_PATH); return; }
  if (!fs.existsSync(CV_PDF_PATH)) {
    logWarn('CV introuvable (' + path.basename(CV_PDF_PATH) + ') : les candidatures partiront sans piece jointe.');
  }
  const regles = noyau.lireRegles(REGLES_PATH);
  const { connus, maxId } = lireCsvExistant();
  let nextId = maxId;

  await sleep(1500);

  const sessionPath = fs.existsSync(AUTH_KX_PATH) ? AUTH_KX_PATH
    : fs.existsSync(AUTH_LI_PATH) ? AUTH_LI_PATH : null;
  const baseOpts = {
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

  let analysees = 0, ignorees = 0, envoyees = 0, sousSeuil = 0, echecs = 0;

  try {
    if (!(await seConnecter(page, context))) return;

    const missions = await collecterMissions(page);
    logTitre(`${missions.length} mission(s) collectee(s) sur ${URLS.length} recherche(s).`);
    // Progression commune a tous les robots : seules les offres absentes du
    // suivi comptent dans le reste a faire et dans le temps estime.
    const prog = noyau.creerProgression({ log, logTitre, logDetail });
    prog.prevoir(missions.filter((c) => !connus.has(c.url)).length);

    for (let i = 0; i < missions.length; i++) {
      const carte = missions[i];
      if (connus.has(carte.url)) { ignorees++; continue; }

      page = await noyau.pageVivante(page);
      prog.suivante(carte.titre || carte.url);
      try {
        await page.goto(carte.url, { waitUntil: 'domcontentloaded', timeout: 35000 });
        await page.waitForTimeout(2500);

        const info = completerInfos(await lireMission(page), carte);
        if (!info.nom || (info.description || '').length < 80) {
          logWarn('Mission illisible — ignoree.');
          ignorees++;
          continue;
        }
        log(`  ${C.gras}« ${info.nom} »${C.reset} — ${info.employeur || '?'} ${C.gris}(${info.lieu || '?'} · ${info.tjm || 'TJM ?'})${C.reset}`);

        log('  Analyse IA…');
        let res;
        try { res = await scorerOffre(info, regles); }
        catch (e) { logErr(`Analyse impossible : ${e.message}`); echecs++; continue; }
        const score = res.score;
        log(`  Score : ${couleurScore(score)} — ${res.decision || ''}`);
        if (res.justification) log(`  ${C.gris}${String(res.justification).slice(0, 300)}${C.reset}`);

        analysees++;
        nextId++;
        const message = couperProprement(res.message || res.lettre_motivation || '', MAX_MESSAGE);
        const ligne = {
          Source: 'Kicklox', ID_offre: nextId, 'Lien offre': carte.url,
          date_scrap: formatDateHeure(), TJM: info.tjm, lieu: info.lieu, duree: info.duree,
          nom: info.nom, Employeur: info.employeur,
          score: score, justification: res.justification || '',
          lettre_motivation: message,
          etat_traitement: 'Traitee', candidature: '',
        };
        noyau.offreEnCours(ligne);

        if (score < SEUIL) {
          log(`  ${C.gris}Sous le seuil (${SEUIL}) — pas de candidature.${C.reset}`);
          ligne.etat_traitement = 'Sous le seuil';
          ligne.candidature = 'Non';
          sousSeuil++;
        } else if (!message) {
          logWarn('Message de candidature vide : candidature non envoyee.');
          ligne.etat_traitement = 'Message IA vide';
          ligne.candidature = 'Manuelle';
          echecs++;
        } else {
          log(`  ${C.vert}Au-dessus du seuil — candidature…${C.reset}`);
          // Le CV a joindre : le tien, ou un CV écrit pour cette annonce.
          CV_PDF_PATH = await cvCible.cvPourOffre({
            cle: 'kicklox', config: CONFIG,
            offre: `${info.nom}\n${info.employeur || ''}\n${info.lieu || ''}\n\n${info.description || ''}`,
            regles, generique: CV_GENERIQUE, poste: info.nom, employeur: info.employeur, log,
          });
          const envoi = await postuler(page, info, message, regles);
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
        logErr(`Erreur sur cette mission : ${e.message.slice(0, 140)}`);
        connus.add(carte.url);
        echecs++;
      }
    }

    logTitre('\n────────── Bilan Kicklox ──────────');
    prog.bilan();
    log(`Missions analysees : ${analysees}`);
    log(`Deja connues       : ${ignorees}`);
    log(`Sous le seuil      : ${sousSeuil}`);
    log(`Candidatures env.  : ${C.vert}${C.gras}${envoyees}${C.reset}`);
    log(`Echecs             : ${echecs ? C.rouge : ''}${echecs}`);
    noyau.bilanSelecteurs(logWarn);
    log(`Resultats dans ${CSV_PATH}`);
  } catch (err) {
    logErr('Erreur pendant le script : ' + err.message);
    process.exitCode = 1;   // sinon un passage coupe en route s'affichait « OK »
  } finally {
    noyau.cloturerCsv(CSV_PATH, log);
    // Sur preuve seulement : voir noyau.sauvegarderSession.
    await noyau.sauvegarderSession(context, AUTH_KX_PATH, {
      verifier: () => marqueursConnecte(page), log, logWarn, nom: 'Session Kicklox',
    });
    await context.close().catch(() => {});
    log('Navigateur ferme.');
  }
})();
