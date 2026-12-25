// ─────────────────────────────────────────────────────────────────────────────
//  APOST — Meteojob (meteojob.com)
//  1. Ouverture de meteojob.com/candidate/signin, refus des cookies non
//     essentiels (bandeau tarteaucitron).
//  2. Connexion par le bouton LinkedIn, avec repli sur le formulaire en deux
//     temps du site (e-mail, puis mot de passe) si les identifiants Meteojob
//     sont renseignes dans les Reglages.
//  3. Ouverture de l'URL de recherche, puis lecture de TOUTES les pages.
//  4. Lecture de chaque annonce (titre, entreprise, lieu, contrat, salaire,
//     description complete).
//  5. Scoring IA avec Regles.txt.
//  6. Au-dessus du seuil, si l'annonce porte « Candidature facile » : le
//     formulaire est rempli avec un message au recruteur ecrit pour CETTE
//     offre, puis envoye. Les autres annonces renvoient vers le site du
//     recruteur : elles sont analysees et notees, et le suivi indique qu'elles
//     restent a faire a la main.
//  7. Une ligne dans output/Suivi.csv par annonce, quoi qu'il arrive.
//
//  Meteojob protege sa connexion et son envoi de candidature par un controle
//  Cloudflare invisible. Il passe tout seul dans un vrai navigateur ; s'il
//  demande une interaction, le robot rend la main plutot que de contourner.
// ─────────────────────────────────────────────────────────────────────────────
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const { chargerConfig, ROOT } = require('../config/config-loader');
const noyau = require('../config/noyau');
const cvCible = require('../config/cv-cible');

const CONFIG = chargerConfig();
const AUTH_MJ_PATH = path.join(ROOT, 'config', 'auth-meteojob.json');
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

const BASE = 'https://www.meteojob.com';
const MJ = CONFIG.meteojob || {};
const LI = CONFIG.linkedin || {};
// Sans les deux identifiants LinkedIn, le detour par l'OAuth ne peut pas
// aboutir : on va directement au formulaire e-mail / mot de passe.
const LI_PRET = !!(LI.email && LI.password);
// Jusqu'a trois recherches enregistrees, parcourues dans le meme passage.
const URLS      = noyau.urlsPlateforme(CONFIG, 'meteojob', 'Meteojob');
const SEUIL     = Number(MJ.scoreThresholdCandidature) || 70;
const MAX_PAGES = Number(MJ.maxPages) || 15;

// Le champ « message au recruteur » accepte 4000 caracteres. Un recruteur lit
// rarement au-dela de quinze lignes : on vise court, la limite du site ne sert
// que de garde-fou.
const MAX_MESSAGE = 4000;
const CIBLE_MESSAGE = 1200;

// -- Journal --------------------------------------------------------------
// Mise en forme commune a tous les robots (noyau.creerJournal) : meme
// horodatage, meme etiquette de robot, memes niveaux. Deux terminaux ouverts
// cote a cote se relisent enfin de la meme facon, et les avertissements
// partent sur stderr au lieu de se noyer dans le flot ordinaire.
const C = noyau.COULEURS;
const { log, logOk, logWarn, logErr, logTitre, logDetail } = noyau.creerJournal('Meteojob');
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
  if (s.includes('"') || s.includes(';') || s.includes('\n')) return `"${s.replace(/"/g, '""')}"`;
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

// La ligne vide entre deux paragraphes est conservee : le message tient en
// quinze lignes chez le recruteur, un bloc compact ne se lit pas. On ne
// nettoie donc que les espaces en fin de ligne.
function couperProprement(texte, limite) {
  const t = String(texte || '').replace(/[ \t]+\n/g, '\n').trim();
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
Annonce Meteojob a evaluer :
Titre : ${info.nom}
Employeur : ${info.employeur || 'non precise'}
Lieu : ${info.lieu || 'non precise'}
Contrat : ${info.contrat || 'non precise'}
Salaire : ${info.salaire || 'non precise'}
Teletravail : ${info.teletravail || 'non precise'}

Description complete :
${info.description}

---
Applique STRICTEMENT le bareme (exclusions, regles salaire incluses).
Reponds UNIQUEMENT avec un JSON valide :
{
  "score": <0-100>,
  "decision": "<label court>",
  "justification": "<2-4 phrases>",
  "message": "<si score >= ${SEUIL} : le message adresse au recruteur, ${CIBLE_MESSAGE} caracteres maximum. Il accompagne le CV deja joint, il ne le repete pas.

A FAIRE : ouvre sur un fait concret du CV qui repond au besoin precis de CETTE annonce. Cite un ou deux elements de l'offre (un outil, un contexte, une mission nommee dans le texte ci-dessus) pour montrer qu'elle a ete lue. Deux ou trois paragraphes courts separes par une ligne vide. Termine par une phrase de disponibilite. Signe avec le vrai nom du candidat tel qu'il figure dans le CV.

INTERDICTIONS : jamais « votre annonce a retenu toute mon attention », « je serais ravi d'echanger », « mon profil hybride », « force de proposition », « dynamique et motive ». Pas d'objet, pas d'en-tete, pas de crochets ni de champ a completer. Sinon, score sous le seuil : chaine vide.>"
}`;
  return parseJsonSouple(await appelIATexte(prompt));
}

// ══════════════════════════ Navigateur ═══════════════════════════════════════
// Playwright ouvre Edge sur un profil temporaire qu'il cree lui-meme
// (launchPersistentContext('')) : rien n'exige que l'Edge de l'utilisateur soit
// ferme. Ce robot appelait pourtant « taskkill /F /IM msedge.exe », qui ne fait
// pas la difference entre une fenetre de navigation et l'Edge pilote par un
// autre robot. Deux robots lances a la suite, et le premier perdait son
// navigateur en pleine course : France Travail est mort dix-neuf secondes apres
// son demarrage, pendant la saisie de son code de securite.

// Bandeau tarteaucitron : « Tout refuser » ecarte tout ce qui n'est pas
// essentiel, c'est le choix que l'utilisateur ferait a la main.
//
// Deux pieges, tous deux vus en conditions reelles :
//  - le bandeau n'arrive qu'apres l'hydratation de l'application Angular,
//    soit plus de dix secondes sur une connexion ordinaire ;
//  - tant qu'il est la, il est declare aria-modal et couvre le haut de la
//    page : le clic sur « Se connecter avec LinkedIn » lui revient, et la
//    connexion echoue sans le moindre message.
// On l'attend donc longuement au premier appel, et on clique par le
// gestionnaire de l'element plutot qu'a la souris : le bouton du bandeau est
// parfois encore en cours d'animation quand on le vise.
async function refuserCookies(page, attente = 20000) {
  const debut = Date.now();
  for (;;) {
    const clique = await page.evaluate(() => {
      const b = document.querySelector('#tarteaucitronAllDenied2, #tarteaucitronAllDenied');
      if (!b) return false;
      b.click();
      return true;
    }).catch(() => false);

    if (clique) {
      await page.waitForTimeout(900);
      // Le bandeau se retire seul apres le choix ; s'il s'attarde, la croix
      // « Masquer le bandeau des cookies » finit le travail.
      await page.evaluate(() => {
        for (const sel of ['#tarteaucitronClosePanel', '#tarteaucitronBack', '#tarteaucitronCloseCross']) {
          const e = document.querySelector(sel);
          if (e && e.offsetParent !== null) e.click();
        }
      }).catch(() => {});
      await page.waitForTimeout(400);
      logOk('Cookies non essentiels refuses.');
      return true;
    }
    if (Date.now() - debut >= attente) return false;
    await sleep(500);
  }
}

// Reste-t-il un bandeau devant la page ? Un clic lance juste apres serait
// intercepte, et l'echec ne se verrait nulle part.
async function bandeauCookiesDevant(page) {
  return await page.evaluate(() => {
    const a = document.querySelector('#tarteaucitronAlertBig');
    if (!a) return false;
    const s = getComputedStyle(a);
    return s.display !== 'none' && s.visibility !== 'hidden' && Number(s.opacity) > 0.1;
  }).catch(() => false);
}

// ══════════════════════════ Connexion ════════════════════════════════════════
// L'en-tete connecte est un composant a part entiere (cc-header-logged) : c'est
// le marqueur le plus stable, l'adresse changeant au gre des redirections.
async function estConnecte(page) {
  if (!/meteojob\.com/i.test(page.url())) return false;
  const n = await page.locator('cc-header-logged, a[href="/jobs/applications"], a[href="/candidate/profile"]')
    .first().count().catch(() => 0);
  return n > 0;
}

async function attendreConnexion(page, secondes) {
  return noyau.attendreConnecte(() => estConnecte(page),
    { tentatives: secondes, delaiMs: 1000, log: log, nom: 'Session Meteojob' });
}

// Verification courte utilisee la ou le code testait estConnecte() directement.
// Un seul appel juste apres domcontentloaded tombait sur une page pas encore
// rendue et renvoyait le robot dans un tunnel de connexion deja fait.
async function sessionActive(page, tentatives = 6) {
  return noyau.attendreConnecte(() => estConnecte(page),
    { tentatives, delaiMs: 1500, log: log, nom: 'Session Meteojob' });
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
  if (!(await champPass.isVisible({ timeout: 5000 }).catch(() => false))) return false;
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

// Le formulaire Meteojob se remplit en deux temps : l'adresse, puis le mot de
// passe sur l'ecran suivant.
async function connexionParMotDePasse(page) {
  if (!MJ.email || !MJ.password) return false;
  log('  Repli : connexion Meteojob par e-mail et mot de passe…');

  const email = page.locator('input#login').first();
  if (!(await email.isVisible({ timeout: 6000 }).catch(() => false))) return false;
  await email.fill(MJ.email).catch(() => {});
  await page.waitForTimeout(300);
  const continuer = page.locator('button:has-text("Continuer avec un e-mail")').first();
  if (await continuer.isVisible({ timeout: 3000 }).catch(() => false)) await continuer.click({ timeout: 5000 }).catch(() => {});
  else await email.press('Enter').catch(() => {});
  await page.waitForTimeout(2000);

  const pass = page.locator('input#password').first();
  if (!(await pass.isVisible({ timeout: 8000 }).catch(() => false))) {
    logWarn('  Champ mot de passe non affiche : adresse inconnue de Meteojob ?');
    return false;
  }
  await pass.fill(MJ.password).catch(() => {});
  await page.waitForTimeout(300);
  const valider = page.locator('button:has-text("Je me connecte")').first();
  if (await valider.isVisible({ timeout: 3000 }).catch(() => false)) await valider.click({ timeout: 5000 }).catch(() => {});
  else await pass.press('Enter').catch(() => {});

  await page.waitForLoadState('domcontentloaded', { timeout: 20000 }).catch(() => {});
  return await attendreConnexion(page, 25);
}

// Derniere cartouche : la fenetre est ouverte sous les yeux de l'utilisateur,
// autant le laisser terminer plutot que de perdre le passage entier. C'est
// aussi ce qui sauve le run quand Cloudflare demande une verification.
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

async function seConnecter(page, context) {
  log('Ouverture de la page de connexion Meteojob…');
  await page.goto(BASE + '/candidate/signin', { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
  await page.waitForTimeout(2500);
  if (!(await refuserCookies(page))) {
    logWarn('  Bandeau cookies non trouve : soit le choix est deja enregistre, soit il tarde a s\'afficher.');
  }

  if (await sessionActive(page)) {
    logOk('Session Meteojob deja valide.');
    await context.storageState({ path: AUTH_MJ_PATH }).catch(() => {});
    return true;
  }

  // Le bouton LinkedIn est une image dans un lien sans adresse : c'est son
  // alt qui l'identifie, et il ne changera pas avec la prochaine refonte CSS.
  const boutonLi = page.locator('a[role="button"]:has(img[alt="LinkedIn"]), cc-candidate-login-social a:has(img[alt="LinkedIn"])').first();
  if (LI_PRET && await boutonLi.isVisible({ timeout: 10000 }).catch(() => false)) {
    // Une derniere verification : un bandeau encore affiche avalerait le clic.
    if (await bandeauCookiesDevant(page)) {
      logWarn('  Le bandeau cookies est toujours devant la page : nouvelle tentative de refus.');
      await refuserCookies(page, 8000);
    }

    log('  Clic sur la connexion LinkedIn.');
    let echecClic = '';
    const [popup] = await Promise.all([
      context.waitForEvent('page', { timeout: 5000 }).catch(() => null),
      boutonLi.click({ timeout: 8000 }).catch((e) => { echecClic = String(e.message).split('\n')[0]; }),
    ]);
    if (echecClic) {
      // Le clic a la souris a ete refuse (element couvert, en mouvement…) :
      // on declenche le gestionnaire du lien lui-meme. Silencieux jusqu'ici,
      // cet echec faisait perdre le passage entier sans laisser de trace.
      logWarn(`  Clic direct refuse (${echecClic.slice(0, 70)}) : tentative par le lien lui-meme.`);
      await page.evaluate(() => {
        const a = [...document.querySelectorAll('a[role="button"]')]
          .find((x) => x.querySelector('img[alt="LinkedIn"]'));
        if (a) a.click();
      }).catch(() => {});
      await page.waitForTimeout(2500);
    }
    const cible = popup || page;
    if (popup) log('  LinkedIn s\'ouvre dans un onglet dedie.');
    await cible.waitForLoadState('domcontentloaded', { timeout: 25000 }).catch(() => {});

    for (let i = 0; i < 40; i++) {
      if (/linkedin\.com/i.test(cible.url())) break;
      if (await estConnecte(page)) break;
      await sleep(500);
    }

    if (!/linkedin\.com/i.test(cible.url()) && !(await estConnecte(page))) {
      logWarn(`  Le clic n'a pas ouvert LinkedIn (page toujours sur ${page.url().slice(0, 60)}).`);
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

    if (!(await attendreConnexion(page, 25)) && /linkedin\.com/i.test(page.url())) {
      logWarn('  Toujours sur LinkedIn : verification (code, captcha) probablement demandee.');
    }
  } else if (LI_PRET) {
    logWarn('  Bouton de connexion LinkedIn introuvable sur la page.');
  } else {
    log('  Pas d\'identifiants LinkedIn : passage direct au formulaire Meteojob.');
  }

  if (await sessionActive(page, 4)) {
    logOk('Connexion Meteojob reussie via LinkedIn.');
    await context.storageState({ path: AUTH_MJ_PATH }).catch(() => {});
    return true;
  }

  // Deuxieme chance : le formulaire e-mail / mot de passe, s'il est renseigne.
  if (MJ.email && MJ.password) {
    if (!/meteojob\.com\/candidate\/signin/i.test(page.url())) {
      await page.goto(BASE + '/candidate/signin', { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
      await page.waitForTimeout(2000);
    }
    if (await connexionParMotDePasse(page)) {
      logOk('Connexion Meteojob reussie (e-mail / mot de passe).');
      await context.storageState({ path: AUTH_MJ_PATH }).catch(() => {});
      return true;
    }
  }

  // Troisieme chance : l'utilisateur, dans la fenetre deja ouverte.
  if (await repriseManuelle(page, 3)) {
    await context.storageState({ path: AUTH_MJ_PATH }).catch(() => {});
    return true;
  }

  logErr('Connexion Meteojob impossible.');
  logErr('  Verifie tes identifiants LinkedIn dans Reglages > Comptes. Si LinkedIn');
  logErr('  reclame un code a chaque fois, renseigne aussi l\'e-mail et le mot de passe');
  logErr('  de ton compte Meteojob dans Reglages > Comptes > Compte Meteojob.');
  return false;
}

// ══════════════════════════ Collecte des annonces ════════════════════════════
// Les cartes de resultats portent l'entreprise, le lieu, le contrat et le mode
// de candidature : on les garde, la fiche ne les repete pas toujours.
async function annoncesDeLaPage(page) {
  return await page.evaluate(() => {
    const propre = (t) => String(t || '').replace(/\s+/g, ' ').trim();
    const sortie = [];
    const vus = new Set();
    for (const carte of document.querySelectorAll('app-offer-list-item')) {
      const a = carte.querySelector('a.cc-job-offer-list-item__link, a[href^="/jobs/"]');
      if (!a) continue;
      const url = (a.href || '').split('?')[0].split('#')[0];
      if (!/\/jobs\/\d+$/.test(url) || vus.has(url)) continue;
      vus.add(url);
      const logo = carte.querySelector('cc-job-offer-logo img');
      sortie.push({
        url,
        titre: propre(a.textContent),
        employeur: logo ? propre(logo.getAttribute('alt')) : '',
        facile: /candidature facile/i.test(carte.textContent || ''),
      });
    }
    return sortie;
  }).catch(() => []);
}

// La pagination Meteojob est pilotee par Angular : les liens de page n'ont pas
// d'adresse, il faut cliquer. On ne croit au changement de page que si la liste
// d'annonces a reellement change.
async function pageSuivante(page) {
  const avant = (await annoncesDeLaPage(page)).map((o) => o.url).join('|');
  const bouton = page.locator('cc-core-pagination a[aria-label="Page suivante"]').first();
  if (!(await bouton.count().catch(() => 0))) return false;
  if (!(await bouton.isVisible().catch(() => false))) return false;

  await bouton.scrollIntoViewIfNeeded().catch(() => {});
  await bouton.click({ timeout: 8000 }).catch(() => {});
  // La liste se recharge sans navigation : on attend qu'elle change vraiment.
  for (let i = 0; i < 20; i++) {
    await sleep(700);
    const maintenant = (await annoncesDeLaPage(page)).map((o) => o.url).join('|');
    if (maintenant && maintenant !== avant) return true;
  }
  return false;
}

async function collecterUneRecherche(page, base, parUrl) {
  log(`Ouverture de la recherche : ${base.slice(0, 95)}…`);
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
  const listeLa = await page.waitForSelector('app-offer-list-item', { state: 'attached', timeout: 30000 })
    .then(() => true).catch(() => false);
  if (!listeLa) {
    logWarn('  Aucune annonce affichee apres 30 s.');
    logWarn('  Verifie l\'URL de recherche dans Reglages > Plateformes & seuils : elle doit');
    logWarn('  donner des resultats quand tu l\'ouvres toi-meme dans le navigateur.');
    return;
  }
  await page.waitForTimeout(1500);
  await refuserCookies(page, 0);

  for (let p = 1; p <= MAX_PAGES; p++) {
    const avant = parUrl.size;
    for (const o of await annoncesDeLaPage(page)) if (!parUrl.has(o.url)) parUrl.set(o.url, o);
    log(`  Page ${p} : ${parUrl.size - avant} nouvelle(s) annonce(s), ${parUrl.size} au total.`);
    if (p === MAX_PAGES) break;
    if (!(await pageSuivante(page))) { log(`  Plus de page apres la ${p}e : recherche terminee.`); break; }
  }
}

async function collecterAnnonces(page) {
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

// ══════════════════════════ Lecture d'une annonce ════════════════════════════
async function lireOffre(page, carte) {
  const dom = await page.evaluate(() => {
    const propre = (t) => String(t || '').replace(/\s+/g, ' ').trim();
    const lire = (n) => n ? (propre(n.innerText) || propre(n.textContent)) : '';

    const h1 = document.querySelector('app-hero h1, h1');
    const titre = h1 ? lire(h1.querySelector('.cc-job-offer-title')) || lire(h1) : '';
    const employeur = h1 && h1.children.length > 1 ? lire(h1.children[h1.children.length - 1]) : '';

    // Les etiquettes du bandeau portent une icone en ligature (« place »,
    // « article ») : on lit le <span> qui suit, pas l'etiquette entiere.
    const etiquettes = [...document.querySelectorAll('app-hero .info-top span, app-hero .cc-offer-info-top--label')]
      .map((e) => lire(e.querySelector('span:not(:has(mat-icon))') || e))
      .map((t) => t.replace(/^(place|article|schedule|payments|house)\s*/i, ''))
      .filter(Boolean);

    // La description garde ses retours a la ligne : c'est ce qui separe les
    // missions du profil recherche quand elle part a l'IA. Seuls les espaces
    // en trop sont resserres.
    const details = document.querySelector('app-job-offer-details');
    const brut = details ? (details.innerText || details.textContent || '') : '';
    let description = String(brut)
      .replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n')
      .replace(/\n{3,}/g, '\n\n').trim();
    // La fiche s'ouvre sur « N affinites avec vos criteres », un chiffre
    // Meteojob qui n'apprend rien a l'IA sur le poste.
    description = description.replace(/^\d+\s+affinit[ée]s?\s+avec\s+vos\s+crit[èe]res\s*/i, '').trim();

    const texte = propre(document.body.innerText);
    return {
      titre, employeur, etiquettes,
      description: description.slice(0, 9000),
      facile: /candidature facile/i.test(texte),
      dejaPostule: /vous avez d[ée]j[àa] postul|candidature envoy[ée]e le/i.test(texte),
    };
  }).catch(() => ({}));

  const etiq = dom.etiquettes || [];
  const trouver = (re) => etiq.find((t) => re.test(t)) || '';
  return {
    nom: dom.titre || carte.titre || '',
    employeur: dom.employeur || carte.employeur || '',
    lieu: etiq.find((t) => /\(\d{2,3}\)|France|Paris/i.test(t)) || '',
    contrat: trouver(/CDI|CDD|Int[ée]rim|Stage|Alternance|Freelance|Ind[ée]pendant/i),
    salaire: trouver(/salaire|€|EUR|k€|par an|par mois/i),
    teletravail: trouver(/t[ée]l[ée]travail/i),
    description: dom.description || '',
    // « Candidature facile » : l'envoi se fait depuis Meteojob. Sans ce
    // marqueur, le bouton renvoie vers le site du recruteur.
    facile: dom.facile === true || carte.facile === true,
    dejaPostule: dom.dejaPostule === true,
  };
}

// ══════════════════════════ Candidature ══════════════════════════════════════
async function ouvrirFormulaire(page) {
  // Meme precaution que pour la connexion : un bandeau cookies encore affiche
  // avalerait le clic sur « Postuler » sans que rien ne le signale.
  if (await bandeauCookiesDevant(page)) await refuserCookies(page, 6000);

  // Trois boutons « Postuler » cohabitent (bandeau, barre collante, bas de
  // page) : on prend le premier reellement visible.
  const boutons = page.locator('button').filter({ hasText: /^\s*(postuler|postuler à cette offre|envoyer ma candidature)\s*$/i });
  const n = await boutons.count().catch(() => 0);
  for (let i = 0; i < n; i++) {
    const b = boutons.nth(i);
    if (!(await b.isVisible().catch(() => false))) continue;
    await b.scrollIntoViewIfNeeded().catch(() => {});
    await b.click({ timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(2500);
    return true;
  }
  return false;
}

async function remplirFormulaire(page, info, message) {
  const form = page.locator('app-job-application-form').first();

  // ── 1. Le CV : celui du compte Meteojob s'il est deja la, sinon le notre ──
  // Un CV fabrique pour cette annonce passe devant celui du compte : c'est tout
  // l'interet de l'option.
  const cvTaille = CV_PDF_PATH !== CV_GENERIQUE && fs.existsSync(CV_PDF_PATH);
  const cvPose = cvTaille ? '' : await form.locator('.cc-resume-btn').first().innerText({ timeout: 2500 }).catch(() => '');
  if (cvPose && cvPose.trim()) {
    logOk(`    CV du compte Meteojob : ${cvPose.replace(/\s+/g, ' ').trim().slice(0, 45)}`);
  } else if (fs.existsSync(CV_PDF_PATH)) {
    const champCv = form.locator('input#applicationResume, input[type="file"]').first();
    if (await noyau.joindreFichier(champCv, CV_PDF_PATH, logWarn)) logOk(`    CV importe : ${path.basename(CV_PDF_PATH)}`);
    await page.waitForTimeout(2500);
  } else {
    logWarn(`Aucun CV : ni sur le compte Meteojob, ni dans ${path.basename(CV_PDF_PATH)}.`);
  }

  // ── 2. Le message au recruteur, replie par defaut ──
  const bascule = form.locator('a[aria-controls^="message-expansion"]').first();
  if (await bascule.count().catch(() => 0)) {
    const ouvert = (await bascule.getAttribute('aria-expanded').catch(() => '')) === 'true';
    if (!ouvert) {
      await bascule.click({ timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(900);
    }
  }
  const zone = form.locator('textarea[formcontrolname="message"], textarea').first();
  if (!(await zone.isVisible({ timeout: 6000 }).catch(() => false))) {
    logWarn('Champ « Message au recruteur » introuvable.');
    return false;
  }
  const max = Number(await zone.getAttribute('maxlength').catch(() => 0)) || MAX_MESSAGE;
  const texte = couperProprement(message, Math.min(max, MAX_MESSAGE));
  await zone.fill(texte).catch(() => {});
  // Angular ne prend en compte que ce qu'il a vu passer : sans ces evenements,
  // le formulaire reste « pristine » et part avec un message vide.
  await zone.evaluate((el) => {
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('blur', { bubbles: true }));
  }).catch(() => {});
  await page.waitForTimeout(500);

  const relu = await zone.inputValue().catch(() => '');
  if (!relu.trim()) { logWarn('Le message n\'est pas reste dans le champ.'); return false; }
  logOk(`    Message au recruteur pose (${relu.length}/${max} caracteres).`);
  return true;
}

async function envoyerCandidature(page) {
  // Strategies de la plus precise a la plus generale. La derniere se fonde sur
  // le TEXTE seul : un libelle de bouton survit aux refontes bien mieux qu'un
  // nom de composant Angular ou une classe utilitaire. Si une strategie de
  // secours prend le relais, le noyau le signale : c'est l'alerte qui previent
  // AVANT que la suivante ne casse aussi.
  const trouve = await noyau.trouverRobuste(page, [
    'app-job-application-form button[type="submit"]:has-text("Envoyer ma candidature")',
    'app-job-application-form button[type="submit"]',
    'form button[type="submit"]:has-text("Envoyer")',
    'button:has-text("Envoyer ma candidature")',
    'button:has-text("Envoyer la candidature")',
    'button:has-text("Postuler")',
    'button[type="submit"]',
  ], { nom: 'bouton d\'envoi Meteojob', log: log, logWarn: logWarn, timeout: 6000 });

  if (!trouve) {
    logWarn('Bouton « Envoyer ma candidature » introuvable.');
    // Decrire la page plutot que de laisser un message sans prise : sans cet
    // inventaire, le prochain diagnostic repart de zero.
    const vu = await noyau.decrirePage(page);
    if (vu) logWarn(`  Page « ${vu.titre} » : boutons vus = ${vu.boutons.join(' | ') || 'aucun'}`);
    return 'bouton';
  }
  const bouton = trouve.locator;
  if (await bouton.isDisabled().catch(() => false)) {
    logWarn('Bouton d\'envoi desactive : controle anti-robot ou champ obligatoire manquant.');
    return 'bouton';
  }
  await bouton.scrollIntoViewIfNeeded().catch(() => {});
  const avant = await noyau.temoinEnvoi(page);
  await bouton.click({ timeout: 8000 }).catch(() => {});

  // La confirmation arrive apres le controle Cloudflare, qui prend parfois
  // quelques secondes.
  return (await noyau.preuveEnvoi(page, avant, { attente: 25000, formulaire: 'app-job-application-form' })).etat;
}

async function postuler(page, info, message) {
  if (!info.facile) return { ok: false, raison: 'Candidature sur le site de l\'entreprise' };
  if (info.dejaPostule) return { ok: false, raison: 'Deja postule' };
  if (!message) return { ok: false, raison: 'Message IA vide' };

  const urlAvant = page.url();
  const onglets = page.context().pages().length;
  if (!(await ouvrirFormulaire(page))) return { ok: false, raison: 'Pas de bouton Postuler' };

  // Meteojob peut rediriger vers le site du recruteur, dans l'onglet courant
  // ou dans un nouveau : dans les deux cas la candidature nous echappe.
  const nouveaux = page.context().pages().slice(onglets);
  if (nouveaux.length) {
    for (const o of nouveaux) await o.close().catch(() => {});
    return { ok: false, raison: 'Candidature sur le site de l\'entreprise' };
  }
  if (!/meteojob\.com/i.test(page.url())) {
    await page.goto(urlAvant, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
    return { ok: false, raison: 'Candidature sur le site de l\'entreprise' };
  }

  const formulaireLa = await page.locator('app-job-application-form')
    .first().isVisible({ timeout: 15000 }).catch(() => false);
  if (!formulaireLa) return { ok: false, raison: 'Formulaire de candidature non ouvert' };

  if (!(await remplirFormulaire(page, info, message))) {
    return { ok: false, raison: 'Formulaire incomplet' };
  }
  const etat = await envoyerCandidature(page);
  return etat === 'envoyee' ? { ok: true } : { ok: false, raison: etat === 'inconnue' ? 'Envoi non confirmé (à vérifier)' : etat === 'bouton' ? 'Bouton d\'envoi absent ou inactif' : 'Envoi refuse par le site' };
}

// ══════════════════════════ Programme principal ══════════════════════════════
(async () => {
  logTitre('=== APOST : Meteojob ===');

  // Tout ce qui manque est signale AVANT d'ouvrir Edge : inutile de fermer le
  // navigateur de l'utilisateur pour lui annoncer ensuite qu'un champ est vide.
  if (!LI_PRET && !(MJ.email && MJ.password)) {
    logErr('Aucun moyen de connexion a Meteojob.');
    logErr('  Ouvre le launcher > Reglages > Comptes et renseigne ton compte LinkedIn');
    logErr('  (c\'est ainsi que Meteojob te connecte), ou a defaut l\'e-mail et le mot de');
    logErr('  passe de ton compte Meteojob dans la section Meteojob.');
    return;
  }
  if (!URLS.length) {
    logErr('URL de recherche Meteojob absente.');
    logErr('  Ouvre le launcher > Reglages > Plateformes & seuils > Meteojob, et colle');
    logErr('  l\'adresse de ta page de resultats filtree sur meteojob.com.');
    return;
  }
  // Les trois recherches sont verifiees, pas seulement la premiere.
  const mauvaise = URLS.find((u) => !/^https?:\/\/(www\.)?meteojob\.com\//.test(u));
  if (mauvaise) {
    logErr('URL de recherche Meteojob invalide : ' + mauvaise);
    logErr('  Attendu une adresse commencant par https://www.meteojob.com/');
    return;
  }
  if (!fs.existsSync(REGLES_PATH)) { logErr('Regles.txt introuvable : ' + REGLES_PATH); return; }
  if (!fs.existsSync(CV_PDF_PATH)) {
    logWarn('CV introuvable (' + path.basename(CV_PDF_PATH) + ') : seul le CV de ton compte Meteojob pourra servir.');
  }
  const regles = noyau.lireRegles(REGLES_PATH);
  const { connus, maxId } = lireCsvExistant();
  let nextId = maxId;

  await sleep(1500);

  const sessionPath = fs.existsSync(AUTH_MJ_PATH) ? AUTH_MJ_PATH
    : fs.existsSync(AUTH_LI_PATH) ? AUTH_LI_PATH : null;
  // Profil Edge PERSISTANT : Meteojob se connecte via l'OAuth LinkedIn (+ un
  // controle anti-bot), qui reclame une verification a chaque fois sur un profil
  // neuf. Avec un profil persistant, la connexion manuelle faite UNE fois
  // (pendant les 3 min de repriseManuelle) tient, et les runs suivants passent.
  const PROFIL_DIR = path.join(ROOT, 'profils', 'meteojob');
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

    const annonces = await collecterAnnonces(page);
    logTitre(`${annonces.length} annonce(s) collectee(s) sur ${URLS.length} recherche(s).`);
    // Progression commune a tous les robots : seules les offres absentes du
    // suivi comptent dans le reste a faire et dans le temps estime.
    const prog = noyau.creerProgression({ log, logTitre, logDetail });
    prog.prevoir(annonces.filter((c) => !connus.has(c.url)).length);

    for (let i = 0; i < annonces.length; i++) {
      const carte = annonces[i];
      if (connus.has(carte.url)) { ignorees++; continue; }

      page = await noyau.pageVivante(page);
      prog.suivante(carte.titre || carte.url);
      try {
        await page.goto(carte.url, { waitUntil: 'domcontentloaded', timeout: 40000 });
        await page.waitForTimeout(2200);
        await refuserCookies(page, 0);

        const info = await lireOffre(page, carte);
        if (!info.nom || (info.description || '').length < 80) {
          logWarn('Annonce illisible — ignoree.');
          illisibles++;
          continue;
        }
        log(`  ${C.gras}« ${info.nom} »${C.reset} — ${info.employeur || '?'} ${C.gris}(${info.lieu || '?'} · ${info.contrat || '?'})${C.reset}`);

        log('  Analyse IA…');
        let res;
        try { res = await scorerOffre(info, regles); }
        catch (e) { logErr(`Analyse impossible : ${e.message}`); echecs++; continue; }
        const score = Number(res.score) || 0;
        log(`  Score : ${couleurScore(score)} — ${res.decision || ''}`);
        if (res.justification) log(`  ${C.gris}${String(res.justification).slice(0, 300)}${C.reset}`);

        analysees++;
        nextId++;
        const message = couperProprement(res.message || res.lettre || '', MAX_MESSAGE);
        const ligne = {
          Source: 'Meteojob', ID_offre: nextId, 'Lien offre': carte.url,
          date_scrap: formatDateHeure(), TJM: info.salaire, lieu: info.lieu, duree: info.contrat,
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
        } else if (!info.facile) {
          // Comme sur Welcome To The Jungle : l'annonce est analysee et notee,
          // le message est pret, mais l'envoi passe par le site du recruteur.
          logWarn('Candidature hebergee sur le site de l\'entreprise : a faire a la main.');
          ligne.etat_traitement = 'Site externe';
          ligne.candidature = 'Manuelle';
          externes++;
        } else {
          log(`  ${C.vert}Au-dessus du seuil — candidature…${C.reset}`);
          // Le CV a joindre : le tien, ou un CV écrit pour cette annonce.
          CV_PDF_PATH = await cvCible.cvPourOffre({
            cle: 'meteojob', config: CONFIG,
            offre: `${info.nom}\n${info.employeur || ''}\n${info.lieu || ''}\n\n${info.description || ''}`,
            regles, generique: CV_GENERIQUE, poste: info.nom, employeur: info.employeur, log,
          });
          const envoi = await postuler(page, info, message);
          if (envoi.ok) {
            envoyees++;
            logOk('Candidature envoyee.');
            ligne.etat_traitement = 'Candidature envoyee';
            ligne.candidature = 'Oui';
          } else {
            logWarn(`Candidature non confirmee : ${envoi.raison}`);
            ligne.etat_traitement = envoi.raison;
            ligne.candidature = envoi.raison === 'Deja postule' ? 'Deja fait' : /à vérifier/.test(envoi.raison) ? 'À vérifier' : 'Manuelle';
            if (envoi.raison === 'Candidature sur le site de l\'entreprise') externes++;
            else if (envoi.raison !== 'Deja postule') echecs++;
          }
        }

        ajouterCsv(ligne);
        connus.add(carte.url);
        await sleep(2000);
      } catch (e) {
        logErr(`Erreur sur cette annonce : ${e.message.slice(0, 140)}`);
        connus.add(carte.url);
        echecs++;
      }
    }

    logTitre('\n────────── Bilan Meteojob ──────────');
    prog.bilan();
    log(`Annonces analysees : ${analysees}`);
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
  } finally {
    noyau.cloturerCsv(CSV_PATH, log);
    // Sur preuve seulement : voir noyau.sauvegarderSession.
    await noyau.sauvegarderSession(context, AUTH_MJ_PATH, {
      verifier: () => estConnecte(page), log, logWarn, nom: 'Session Meteojob',
    });
    await context.close().catch(() => {});
    log('Navigateur ferme.');
  }
})();
