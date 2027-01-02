// ─────────────────────────────────────────────────────────────────────────────
//  APOST — Apec (apec.fr)
//  1. Ouverture d'apec.fr, refus des cookies non essentiels (Didomi).
//  2. Connexion par « Mon espace » avec l'identifiant et le mot de passe des
//     Reglages (la popin #popin-connexion).
//  3. Ouverture de l'URL de recherche, puis lecture de TOUTES les pages.
//  4. Lecture de chaque offre. La fiche embarque un JSON-LD JobPosting
//     complet : on le lit en priorite, le DOM ne sert que de repli.
//  5. Scoring IA avec Regles.txt.
//  6. Au-dessus du seuil, si l'offre se postule DEPUIS l'Apec (lien to=int) :
//     candidature avec le CV seul, message court, puis envoi. Les offres
//     « site de l'entreprise » (to=ext) sont notees a faire a la main.
//  7. Une ligne dans output/Suivi.csv par offre.
//
//  Deux choses que ce robot ne fait jamais seul : accepter les nouvelles
//  conditions generales quand l'Apec les remet a jour (c'est un acte juridique
//  qui revient a l'utilisateur), et postuler sur un site tiers.
// ─────────────────────────────────────────────────────────────────────────────
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const { chargerConfig, ROOT } = require('../config/config-loader');
const noyau = require('../config/noyau');
const cvCible = require('../config/cv-cible');

const CONFIG = chargerConfig();
const AUTH_PATH   = path.join(ROOT, 'config', 'auth-apec.json');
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

const AP = CONFIG.apec || {};
// Jusqu'a trois recherches enregistrees, parcourues dans le meme passage.
const URLS      = noyau.urlsPlateforme(CONFIG, 'apec', 'Apec');
const SEUIL     = Number(AP.scoreThresholdCandidature) || 70;
const MAX_PAGES = Number(AP.maxPages) || 15;

// Le champ « message au recruteur » de l'Apec est plafonne a 500 caracteres.
const MAX_MESSAGE = 500;
const CIBLE_MESSAGE = 460;

// -- Journal --------------------------------------------------------------
// Mise en forme commune a tous les robots (noyau.creerJournal) : meme
// horodatage, meme etiquette de robot, memes niveaux. Deux terminaux ouverts
// cote a cote se relisent enfin de la meme facon, et les avertissements
// partent sur stderr au lieu de se noyer dans le flot ordinaire.
const C = noyau.COULEURS;
const { log, logOk, logWarn, logErr, logTitre, logDetail } = noyau.creerJournal('Apec');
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

function couperProprement(texte, limite) {
  const t = String(texte || '').replace(/\s+\n/g, '\n').trim();
  if (t.length <= limite) return t;
  const tronque = t.slice(0, limite);
  const finPhrase = Math.max(tronque.lastIndexOf('. '), tronque.lastIndexOf('.\n'), tronque.lastIndexOf('! '), tronque.lastIndexOf('? '));
  if (finPhrase > limite * 0.5) return tronque.slice(0, finPhrase + 1).trim();
  const finMot = tronque.lastIndexOf(' ');
  return (finMot > 0 ? tronque.slice(0, finMot) : tronque).trim();
}

// L'offre remise a plat : sert au CV taille pour l'annonce, qui a besoin du
// texte de l'annonce et non de la fiche structuree.
function texteOffre(info) {
  return [
    'Titre : ' + (info.nom || ''),
    'Employeur : ' + (info.employeur || ''),
    'Lieu : ' + (info.lieu || ''),
    'Contrat : ' + (info.contrat || ''),
    '',
    info.description || '',
    '',
    'Profil recherche :',
    info.profil || '',
  ].join('\n');
}

async function scorerOffre(info, regles) {
  const prompt = `Tu es un expert en recrutement IT.
Voici les regles de calcul du score et le CV de reference :

${regles}

---
Offre Apec a evaluer :
Titre : ${info.nom}
Employeur : ${info.employeur || 'non precise'}
Lieu : ${info.lieu || 'non precise'}
Contrat : ${info.contrat || 'non precise'}
Salaire : ${info.salaire || 'non precise'}
Experience demandee : ${info.experience || 'non precisee'}
Teletravail : ${info.teletravail || 'non precise'}
Secteur : ${info.secteur || 'non precise'}

Descriptif du poste :
${info.description}

Profil recherche :
${info.profil}

---
Applique STRICTEMENT le bareme (exclusions, regles salaire incluses).
Reponds UNIQUEMENT avec un JSON valide :
{
  "score": <0-100>,
  "decision": "<label court>",
  "justification": "<2-4 phrases>",
  "message": "<si score >= ${SEUIL} : message au recruteur de ${CIBLE_MESSAGE} caracteres MAXIMUM, espaces compris. C'est une limite technique du formulaire Apec, pas une preference. Ecris a la premiere personne, cite deux faits concrets du CV qui repondent au besoin, termine par une phrase de disponibilite. Pas d'objet, pas de signature, pas de formule de politesse longue. Sinon chaine vide.>"
}`;
  return noyau.noterOffre(prompt, { appel: appelIATexte, seuil: SEUIL, champ: 'message', journal: logWarn });
}

async function repondreChoixIA(question, options, regles, contexte) {
  const prompt = `Voici le CV et le profil du candidat :

${regles.slice(0, 16000)}

Offre concernee : ${contexte || '-'}

Le formulaire de candidature Apec demande :
"${question}"

Options possibles :
${options.map((o, i) => `${i + 1}. ${o}`).join('\n')}

Choisis l'option exacte pour CE candidat, d'apres son CV. Ne devine pas :
si aucune option n'est justifiee par le CV, renvoie une chaine vide.

Reponds UNIQUEMENT avec ce JSON : { "choix": "<libelle exact d'une option, ou chaine vide>" }`;
  try { return String(parseJsonSouple(await appelIATexte(prompt)).choix || '').trim(); }
  catch (e) { logWarn(`IA (choix) : ${e.message}`); return ''; }
}

// ══════════════════════════ Navigateur ═══════════════════════════════════════
// Playwright ouvre Edge sur un profil temporaire qu'il cree lui-meme
// (launchPersistentContext('')) : rien n'exige que l'Edge de l'utilisateur soit
// ferme. Ce robot appelait pourtant « taskkill /F /IM msedge.exe », qui ne fait
// pas la difference entre une fenetre de navigation et l'Edge pilote par un
// autre robot. Deux robots lances a la suite, et le premier perdait son
// navigateur en pleine course : France Travail est mort dix-neuf secondes apres
// son demarrage, pendant la saisie de son code de securite.

// Didomi : on refuse tout ce qui n'est pas essentiel. C'est le choix le plus
// protecteur, et celui que l'utilisateur ferait a la main.
async function refuserCookies(page) {
  const refus = page.locator('#didomi-notice-disagree-button, button:has-text("Refuser tous les cookies")').first();
  const vu = await refus.waitFor({ state: 'visible', timeout: 12000 }).then(() => true).catch(() => false);
  if (!vu) return false;
  await refus.click({ timeout: 6000 }).catch(() => {});
  await page.waitForTimeout(1200);
  logOk('Cookies non essentiels refuses.');
  return true;
}

// ══════════════════════════ Connexion ════════════════════════════════════════
async function estConnecte(page) {
  // Mesure faite sur le site, compte connecte contre contexte vierge :
  // « #header-logout a » et « a[href*=deconnexion] » sont PRESENTS dans le DOM
  // dans les DEUX cas — ils vivent dans un menu replie. Les tester par simple
  // presence faisait donc conclure « connecte » alors que la page affichait le
  // formulaire de login, et le robot parcourait les offres pour rien.
  // Ces memes marqueurs ne sont VISIBLES que connecte : la visibilite est donc
  // le bon critere ici, et l'etat est tranche par etatSession(), qui refuse de
  // conclure sans preuve et fait primer les marqueurs de deconnexion.
  return (await noyau.etatSession(page, {
    marqueurs: ['#header-monespace a.logged', '#header-logout a:visible'],
    urlLogin: /\/connexion|\/login/i,
  })) === 'connecte';
}

// Sonde repetee : l'en-tete de l'Apec est rendu cote client et n'existe pas
// encore au moment ou domcontentloaded se declenche.
async function sessionActive(page, tentatives = 6) {
  return noyau.attendreConnecte(() => estConnecte(page),
    { tentatives, delaiMs: 1500, log: log, nom: 'Session Apec' });
}

// L'Apec bloque le site derriere une acceptation des nouvelles conditions
// generales. Accepter des conditions juridiques au nom de quelqu'un n'est pas
// le role d'un robot : on s'arrete et on rend la main.
async function cguBloquante(page) {
  return await page.locator('#popin-cgu.show, #popin-cgu[style*="display: block"]').first()
    .isVisible().catch(() => false);
}

async function seConnecter(page, context) {
  log('Ouverture d\'apec.fr…');
  await page.goto('https://www.apec.fr/', { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
  await page.waitForTimeout(2500);
  await refuserCookies(page);

  if (await sessionActive(page)) {
    logOk('Session Apec deja valide.');
    await context.storageState({ path: AUTH_PATH }).catch(() => {});
    return true;
  }

  log('Ouverture de « Mon espace »…');
  const monEspace = page.locator('#header-monespace a').first();
  if (await noyau.visibleSous(monEspace, 10000)) {
    await monEspace.click({ timeout: 8000 }).catch(() => {});
  } else {
    // Repli : la page expose la fonction qui ouvre la popin.
    await page.evaluate(() => { if (typeof showloginPopin === 'function') showloginPopin(); }).catch(() => {});
  }

  const popin = page.locator('#popin-connexion');
  const ouverte = await popin.locator('#emailid').waitFor({ state: 'visible', timeout: 15000 })
    .then(() => true).catch(() => false);
  if (!ouverte) {
    logWarn('  Formulaire de connexion introuvable.');
    return false;
  }

  // L'interrupteur Candidat / Recruteur doit rester sur Candidat.
  const versRecruteur = await page.locator('#source').isChecked().catch(() => false);
  if (versRecruteur) {
    await page.locator('#source-toggle .slide-toggle-content-left').click({ timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(500);
  }

  await popin.locator('#emailid').fill(AP.identifiant || AP.email || '');
  await popin.locator('#password').fill(AP.password || '');
  await page.waitForTimeout(400);
  await popin.locator('button[type="submit"]').first().click({ timeout: 8000 }).catch(() => {});

  // La connexion recharge la page : on attend l'en-tete connecte.
  for (let i = 0; i < 40; i++) {
    if (await estConnecte(page)) break;
    const erreur = await page.locator('#unknown-user:visible, #closed:visible, #not-valide:visible').first()
      .innerText({ timeout: 500 }).catch(() => '');
    if (erreur && erreur.trim()) { logErr('  Apec : ' + erreur.replace(/\s+/g, ' ').trim()); return false; }
    await sleep(1000);
  }

  if (await cguBloquante(page)) {
    logErr('L\'Apec demande d\'accepter ses nouvelles conditions generales.');
    logErr('  C\'est un accord juridique : le robot ne le donne pas a ta place.');
    logErr('  Accepte-les toi-meme dans la fenetre ouverte, puis relance.');
    return false;
  }

  if (await sessionActive(page, 3)) {
    logOk('Connexion Apec reussie.');
    await context.storageState({ path: AUTH_PATH }).catch(() => {});
    return true;
  }
  logErr('Connexion Apec impossible : verifie l\'identifiant et le mot de passe');
  logErr('  dans Reglages > Comptes > Compte Apec.');
  return false;
}

// ══════════════════════════ Collecte des offres ══════════════════════════════
async function offresDeLaPage(page) {
  return await page.$$eval('a[href*="/detail-offre/"]', (as) => {
    const vus = new Set();
    const sortie = [];
    for (const a of as) {
      // Les « autres postes qui pourraient correspondre » vivent dans l'aside :
      // ce sont des suggestions, pas des resultats de la recherche.
      if (a.closest('aside, .menu-link-more')) continue;
      const url = a.href.split('?')[0].split('#')[0];
      if (!/\/detail-offre\/[A-Za-z0-9]+$/.test(url) || vus.has(url)) continue;
      vus.add(url);
      const t = (n) => { const e = a.querySelector(n); return e ? (e.innerText || '').trim() : ''; };
      // Nouvelle interface Apec (classes « rod-* », verifiee le 25/12/2026) : le
      // nom de l'employeur est passe sous p.rod-fs-16.rod-color-dark-blue ; les
      // anciens selecteurs .type-offer / .card-offer__company sont gardes en tete
      // au cas ou une page serve encore l'ancien gabarit.
      sortie.push({
        url,
        titre: t('h5, h2, h3, .rod-offre-list-card-title'),
        employeur: t('.type-offer, .card-offer__company, p.rod-fs-16.rod-color-dark-blue'),
      });
    }
    return sortie;
  }).catch(() => []);
}

function urlPage(base, n) {
  if (/[?&]page=\d+/.test(base)) return base.replace(/([?&]page=)\d+/, '$1' + n);
  return base + (base.includes('?') ? '&' : '?') + 'page=' + n;
}

// Meme prudence que sur les autres robots : on ne croit au changement de page
// que si la liste d'offres a reellement change.
async function allerPage(page, base, n) {
  const avant = (await offresDeLaPage(page)).map((o) => o.url).join('|');

  await page.goto(urlPage(base, n), { waitUntil: 'domcontentloaded', timeout: 40000 }).catch(() => {});
  await page.waitForSelector('a[href*="/detail-offre/"]', { state: 'attached', timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(2000);
  if ((await offresDeLaPage(page)).map((o) => o.url).join('|') !== avant) return 'url';

  const clique = await page.evaluate((cible) => {
    const cands = Array.from(document.querySelectorAll('button, a, li'))
      .filter((b) => !b.disabled && b.getAttribute('aria-disabled') !== 'true');
    const txt = (b) => ((b.textContent || '') + ' ' + (b.getAttribute('aria-label') || '')).replace(/\s+/g, '').trim();
    const parNumero = cands.find((b) => txt(b) === String(cible));
    const parFleche = cands.find((b) => /suivant|next|›|»|→/i.test(txt(b)));
    const choisi = parNumero || parFleche;
    if (!choisi) return false;
    choisi.scrollIntoView({ block: 'center' });
    choisi.click();
    return true;
  }, n).catch(() => false);

  if (!clique) return null;
  await page.waitForTimeout(3500);
  return (await offresDeLaPage(page)).map((o) => o.url).join('|') !== avant ? 'clic' : null;
}

// Une recherche : ses pages, ses offres. Le dedoublonnage entre recherches est
// fait par l'appelant, sur l'URL de l'offre.
async function collecterUneRecherche(page, base, parUrl) {
  log(`Ouverture de la recherche : ${base.slice(0, 95)}…`);
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 45000 });
  const listeLa = await page.waitForSelector('a[href*="/detail-offre/"]', { state: 'attached', timeout: 40000 })
    .then(() => true).catch(() => false);
  if (!listeLa) {
    logWarn('  Aucune offre affichee apres 40 s.');
    logWarn('  Verifie l\'URL de recherche dans Reglages > Plateformes & seuils : elle doit');
    logWarn('  donner des resultats quand tu l\'ouvres toi-meme dans le navigateur.');
  }
  await page.waitForTimeout(1500);

  for (let p = 1; p <= MAX_PAGES; p++) {
    if (p > 1) {
      const voie = await allerPage(page, base, p);
      if (!voie) { log(`  Plus de page apres la ${p - 1}e : recherche terminee.`); break; }
      if (p === 2) log(`  Pagination via ${voie === 'url' ? 'l\'URL (?page=N)' : 'les boutons de bas de liste'}.`);
    }
    const avant = parUrl.size;
    for (const o of await offresDeLaPage(page)) parUrl.set(o.url, o);
    const ajout = parUrl.size - avant;
    log(`  Page ${p} : ${ajout} nouvelle(s) offre(s), ${parUrl.size} au total.`);
    if (p > 1 && ajout === 0) { log('  Aucune nouvelle offre : recherche terminee.'); break; }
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
// La fiche Apec embarque un JSON-LD JobPosting complet (titre, description,
// profil, salaire, employeur, lieu). C'est la source la plus fiable : le DOM
// change au gre des refontes, pas le schema.org.
async function lireOffre(page) {
  await page.waitForSelector('apec-detail-emploi h1, .nav-back__title h1', { timeout: 25000 }).catch(() => {});
  await page.waitForTimeout(1200);

  return await page.evaluate(() => {
    const propre = (t) => String(t || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
    const txt = (sel) => { const n = document.querySelector(sel); return n ? propre(n.innerText) : ''; };

    let ld = null;
    for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        const d = JSON.parse(s.textContent);
        if (d && d['@type'] === 'JobPosting') { ld = d; break; }
      } catch (_) { /* balise decorative */ }
    }

    // Details de la colonne de gauche : « Salaire », « Experience », etc.
    const details = {};
    document.querySelectorAll('.details-post').forEach((d) => {
      const h = d.querySelector('h4'); const v = d.querySelector('span');
      if (h && v) details[propre(h.innerText).toLowerCase()] = propre(v.innerText);
    });

    const metas = Array.from(document.querySelectorAll('.details-offer-list li')).map((l) => propre(l.innerText));
    const sections = Array.from(document.querySelectorAll('.col-lg-8 .details-post'))
      .map((d) => propre(d.innerText)).join('\n\n');

    return {
      nom: (ld && ld.title) || txt('.nav-back__title h1') || txt('h1'),
      employeur: (ld && ld.hiringOrganization && ld.hiringOrganization.name) || metas[0] || '',
      lieu: (ld && ld.jobLocation && ld.jobLocation.address && ld.jobLocation.address.addressLocality) || metas[2] || '',
      contrat: (metas.find((m) => /CDI|CDD|Interim|Stage|Alternance|Freelance/i.test(m)) || '').replace(/^\d+\s*/, ''),
      salaire: details['salaire'] || (ld && ld.baseSalary && ld.baseSalary.value && ld.baseSalary.value.value) || '',
      experience: details['experience'] || details['expérience'] || '',
      teletravail: details['télétravail'] || details['teletravail'] || '',
      secteur: details['secteur d’activité du poste'] || details["secteur d'activité du poste"] || (ld && ld.industry) || '',
      reference: txt('.ref-offre'),
      description: propre((ld && ld.description) || '') || sections.slice(0, 7000),
      profil: propre((ld && ld.qualifications) || ''),
      // Le lien de candidature dit si l'offre se postule depuis l'Apec.
      lienPostuler: (() => {
        const a = document.querySelector('a[href*="postuler-a-une-offre"]');
        return a ? a.getAttribute('href') : '';
      })(),
    };
  });
}

// ══════════════════════════ Candidature ══════════════════════════════════════
// Les listes deroulantes « donnees complementaires » sont des composants
// ng-select : pas un <select>, il faut ouvrir le panneau et cliquer l'option.
async function remplirNgSelect(page, bloc, libelle, regles, contexte) {
  const dejaRempli = await bloc.locator('.ng-value-label').first().innerText({ timeout: 1000 }).catch(() => '');
  if (dejaRempli && dejaRempli.trim()) return true;

  await bloc.locator('.ng-select-container').first().click({ timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(700);
  const options = (await page.locator('.ng-dropdown-panel .ng-option').allInnerTexts().catch(() => []))
    .map((o) => o.replace(/\s+/g, ' ').trim()).filter(Boolean);
  if (!options.length) { await page.keyboard.press('Escape').catch(() => {}); return false; }

  const choix = await repondreChoixIA(libelle, options.slice(0, 60), regles, contexte);
  if (!choix) {
    logWarn(`« ${libelle} » laisse vide : pas de reponse fiable dans le CV.`);
    await page.keyboard.press('Escape').catch(() => {});
    return false;
  }
  const idx = noyau.apparierOption(options, choix);
  if (idx < 0) {
    logWarn(`Reponse IA « ${choix.slice(0, 30)} » hors des options de « ${libelle} ».`);
    await page.keyboard.press('Escape').catch(() => {});
    return false;
  }
  await page.locator('.ng-dropdown-panel .ng-option').filter({ hasText: /\S/ }).nth(idx).click({ timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(500);
  log(`    « ${libelle} » → ${options[idx].slice(0, 40)}`);
  return true;
}

async function remplirFormulaireCandidature(page, info, message, regles) {
  await page.waitForSelector('apec-candidature-form, #candidature_cards', { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const contexte = `${info.nom} (${info.employeur || 'entreprise'})`.slice(0, 200);

  // ── 1. « Je prefere joindre uniquement un CV » ──
  const choixCvSeul = page.locator('.form-check.level1 input[type="radio"]').first();
  if (await choixCvSeul.isVisible({ timeout: 5000 }).catch(() => false)) {
    await choixCvSeul.check({ force: true, timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(1200);
    logOk('    Mode « CV seul » selectionne.');
  } else {
    logWarn('Choix « CV seul » introuvable : le formulaire garde son mode par defaut.');
  }

  // ── 2. Le CV : celui deja sur le compte, sinon celui des Reglages ──
  // Exception : quand un CV a ete fabrique pour cette annonce, c'est lui qu'on
  // veut voir partir. Le garder au chaud pendant que l'Apec joint le CV du
  // compte reviendrait a activer l'option pour rien.
  const cvTaille = CV_PDF_PATH !== CV_GENERIQUE && fs.existsSync(CV_PDF_PATH);
  const cvExistant = page.locator('.subList-cv .form-check-true input[type="radio"]').first();
  const cvExistantLa = await cvExistant.isVisible({ timeout: 4000 }).catch(() => false);
  const cvExistantActif = !cvTaille && cvExistantLa && !(await cvExistant.isDisabled().catch(() => true));
  if (cvExistantActif) {
    await cvExistant.check({ force: true, timeout: 4000 }).catch(() => {});
    const nom = await page.locator('.subList-cv .form-check-true label').first().innerText({ timeout: 2000 }).catch(() => '');
    logOk(`    CV du compte Apec : ${nom.trim().slice(0, 50)}`);
    await page.waitForTimeout(600);
  } else if (fs.existsSync(CV_PDF_PATH)) {
    const importer = page.locator('.subList-cv .uploadFile input[type="radio"]').first();
    await importer.check({ force: true, timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(800);
    const champ = page.locator('#formUpload input[type="file"], input[type="file"]').first();
    if (await noyau.joindreFichier(champ, CV_PDF_PATH, logWarn)) logOk(`    CV importe : ${path.basename(CV_PDF_PATH)}`);
    await page.waitForTimeout(2500);
  } else {
    logWarn(`Aucun CV : ni sur le compte Apec, ni dans ${path.basename(CV_PDF_PATH)}.`);
  }

  // ── 3. Le message au recruteur (facultatif, plafonne a 500) ──
  if (message) {
    const bloc = page.locator('a[href="#collapseThree"], .card.message a').first();
    if (await bloc.isVisible({ timeout: 3000 }).catch(() => false)) {
      const ouvert = await page.locator('#collapseThree.show, #collapseThree.in').count().catch(() => 0);
      if (!ouvert) { await bloc.click({ timeout: 4000 }).catch(() => {}); await page.waitForTimeout(900); }
    }
    const zone = page.locator('#comment').first();
    if (await zone.isVisible({ timeout: 4000 }).catch(() => false)) {
      const texte = couperProprement(message, MAX_MESSAGE);
      await zone.fill(texte).catch(() => {});
      logOk(`    Message pose (${texte.length}/${MAX_MESSAGE} caracteres).`);
      await page.waitForTimeout(400);
    } else {
      logWarn('Champ message introuvable : candidature envoyee sans mot.');
    }
  }

  // ── 4. Donnees complementaires : uniquement celles restees vides ──
  const bloc = page.locator('a[href="#collapse_additionalData"]').first();
  if (await bloc.isVisible({ timeout: 2500 }).catch(() => false)) {
    await bloc.click({ timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(900);
  }
  const groupes = page.locator('#comp_additional-data .form-group.row');
  const nG = await groupes.count().catch(() => 0);
  for (let i = 0; i < nG; i++) {
    const g = groupes.nth(i);
    const libelle = (await g.locator('label').first().innerText({ timeout: 1500 }).catch(() => '')).replace('*', '').trim();
    if (!(await g.locator('ng-select').count().catch(() => 0))) continue;
    await remplirNgSelect(page, g, libelle || 'Donnee complementaire', regles, contexte);
  }

  // ── 5. Le consentement propre a cette candidature ──
  const cgu = page.locator('#cgu').first();
  if (await cgu.isVisible({ timeout: 2000 }).catch(() => false)) {
    if (!(await cgu.isChecked().catch(() => false))) {
      await cgu.check({ force: true, timeout: 3000 }).catch(() => {});
      log('    ☑ Consentement de candidature coche.');
    }
  }
  return true;
}

async function envoyerCandidature(page) {
  const trouve = await noyau.trouverRobuste(page, [
    'button[type="submit"]:has-text("Envoyer ma candidature")',
    'button:has-text("Envoyer ma candidature")',
    'button:has-text("Envoyer la candidature")',
    'apec-candidature-form button[type="submit"]',
    '#candidature_cards button[type="submit"]',
    'button[type="submit"]:has-text("Envoyer")',
  ], { nom: "bouton d'envoi Apec", log: log, logWarn: logWarn, timeout: 6000 });
  if (!trouve) {
    logWarn('Bouton « Envoyer ma candidature » introuvable.');
    const vu = await noyau.decrirePage(page);
    if (vu) logWarn(`  Page « ${vu.titre} » : boutons vus = ${vu.boutons.join(' | ') || 'aucun'}`);
    return false;
  }
  const bouton = trouve.locator;
  if (await bouton.isDisabled().catch(() => false)) {
    logWarn('Bouton d\'envoi desactive : un champ obligatoire manque.');
    return false;
  }
  await bouton.scrollIntoViewIfNeeded().catch(() => {});
  const avant = await noyau.temoinEnvoi(page);
  await bouton.click({ timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(3000);

  const corps = (await page.locator('body').innerText({ timeout: 4000 }).catch(() => '')) || '';
  if (/erreur de donn[ée]es|veuillez postuler de nouveau/i.test(corps)) {
    logWarn('L\'Apec signale une erreur de donnees : candidature a refaire.');
    return false;
  }
  return (await noyau.preuveEnvoi(page, avant, { formulaire: '#candidature_cards' })).etat;
}

// Mesure du 08/10/2026, compte connecte, offre candidatable depuis l'Apec :
// le parcours ne redemande JAMAIS la connexion. Il va de la fiche a
// « Vous etes sur le point de postuler » (apec-promotion-page), puis au
// formulaire (apec-candidature-form) une fois « Postuler » clique.
//
// La version precedente cherchait le mur de connexion par « #emailid ».
// Or #emailid et #password n'existent que dans #popin-connexion, le bloc de
// connexion global de l'Apec, present CACHE sur chacune de ses pages — y
// compris la page de candidature. Le test repondait donc « oui » partout : le
// robot remplissait une popin invisible, cliquait un submit au hasard, ne
// cliquait jamais « Poursuivez votre candidature », et concluait « l'Apec n'a
// pas ouvert le formulaire ». Aucune candidature Apec depuis le 26/08 pour
// cette seule raison : 38 offres au-dessus du seuil perdues.
//
// On exige desormais un champ de mot de passe VISIBLE et HORS de la popin
// globale : la seule forme qu'un vrai mur de connexion pourrait prendre.
async function connexionCandidatureRequise(page) {
  // Le formulaire est la : il n'y a rien a franchir.
  const forme = await page.locator('#candidature_cards, apec-candidature-form')
    .first().count().catch(() => 0);
  if (forme) return false;

  return await page.evaluate(() => {
    const popin = document.querySelector('#popin-connexion');
    const visible = (e) => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden';
    };
    return Array.from(document.querySelectorAll('input[type="password"]'))
      .some((e) => visible(e) && !(popin && popin.contains(e)));
  }).catch(() => false);
}

async function passerConnexionCandidature(page) {
  if (!(await connexionCandidatureRequise(page))) return { ok: true };
  if (!(AP.identifiant || AP.email) || !AP.password) {
    return { ok: false, raison: "Connexion redemandee a l'etape candidature : renseigne Reglages > Comptes > Apec" };
  }

  log("  L'Apec redemande la connexion pour candidater…");
  // Champs visibles seulement : la popin cachee du site porte les memes ids.
  const mail = page.locator('apec-candidature-login #emailid, input[name="emailid"]:visible, input[type="email"]:visible').first();
  await mail.waitFor({ state: 'visible', timeout: 8000 }).catch(() => {});
  await mail.fill(AP.identifiant || AP.email).catch(() => {});
  await page.waitForTimeout(300);
  await page.locator('apec-candidature-login #password, input[type="password"]:visible').first().fill(AP.password).catch(() => {});
  await page.waitForTimeout(400);
  await page.locator('button[type="submit"], button:has-text("Se connecter")').first()
    .click({ timeout: 6000 }).catch(() => {});

  // On attend le basculement vers le formulaire plutot qu'un delai fixe.
  const ouvert = await noyau.attendreConnecte(
    async () => (await page.locator('#candidature_cards, apec-candidature-form').first().count().catch(() => 0)) > 0,
    { tentatives: 8, delaiMs: 1500, log: log, nom: 'Formulaire Apec' }
  );
  if (ouvert) return { ok: true };

  const antiRobot = await page.locator('[id^="ddChallenge"], iframe[src*="datadome"]').first()
    .count().catch(() => 0);
  return {
    ok: false,
    raison: antiRobot
      ? "L'Apec affiche un test anti-robot (DataDome) : candidature a faire a la main"
      : "L'Apec n'a pas ouvert le formulaire apres la connexion : a faire a la main sur cette offre",
  };
}

async function postuler(page, info, message, regles) {
  const lien = info.lienPostuler || '';
  if (!lien) return { ok: false, raison: 'Pas de bouton Postuler' };
  if (/to=ext/i.test(lien)) return { ok: false, raison: 'Candidature sur le site de l\'entreprise' };

  const bouton = page.locator('a.btn-primary[href*="postuler-a-une-offre"]').first();
  if (!(await noyau.visibleSous(bouton, 6000))) {
    return { ok: false, raison: 'Pas de bouton Postuler' };
  }
  await bouton.click({ timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(3500);

  // Le bloc de connexion apparait tantot ici, tantot apres la page
  // intermediaire selon l'offre : on tente aux deux endroits.
  const avant = await passerConnexionCandidature(page);
  if (!avant.ok) return avant;

  // Page intermediaire « Vous etes sur le point de postuler » : c'est elle qui
  // ouvre le formulaire. Sans ce clic, rien ne se passe — d'ou la trace, pour
  // qu'un echec dise desormais a quelle etape il s'est produit.
  const poursuivre = page.locator('.poursuivez-candidature button, button:has-text("Postuler")').first();
  // L'un ou l'autre : selon l'offre, le formulaire s'ouvre sans page intermediaire.
  await noyau.visibleSous(page.locator('.poursuivez-candidature button:visible, button:has-text("Postuler"):visible, #candidature_cards:visible, apec-candidature-form:visible').first(), 8000);
  if (await poursuivre.isVisible().catch(() => false)) {
    log('  Page « Vous etes sur le point de postuler » : on poursuit…');
    await poursuivre.click({ timeout: 6000 }).catch(() => {});
    await page.waitForTimeout(3000);
  } else {
    logWarn('  Page intermediaire absente : le formulaire s\'ouvre peut-etre seul.');
  }

  const apres = await passerConnexionCandidature(page);
  if (!apres.ok) return apres;

  if (await cguBloquante(page)) {
    return { ok: false, raison: 'Conditions generales a accepter (a faire a la main)' };
  }

  const formulaireLa = await noyau.visibleSous(page.locator('#candidature_cards, apec-candidature-form').first(), 20000);
  if (!formulaireLa) return { ok: false, raison: 'Formulaire de candidature non ouvert' };

  await remplirFormulaireCandidature(page, info, message, regles);
  const envoye = await envoyerCandidature(page);
  return envoye === 'envoyee' ? { ok: true } : { ok: false, raison: envoye === 'inconnue' ? 'Envoi non confirmé (à vérifier)' : 'Envoi refuse par le site' };
}

// ══════════════════════════ Programme principal ══════════════════════════════
(async () => {
  logTitre('=== APOST : Apec ===');

  if (!(AP.identifiant || AP.email) || !AP.password) {
    logErr('Identifiants Apec absents.');
    logErr('  Ouvre le launcher > Reglages > Comptes > Compte Apec, et saisis');
    logErr('  l\'adresse e-mail et le mot de passe de ton espace candidat apec.fr.');
    return;
  }
  // Les trois recherches sont verifiees, pas seulement la premiere.
  const mauvaise = URLS.find((u) => !/^https?:\/\/(www\.)?apec\.fr\//.test(u));
  if (mauvaise) {
    logErr('URL de recherche Apec invalide : ' + mauvaise);
    logErr('  Attendu une adresse commencant par https://www.apec.fr/');
    return;
  }
  if (!fs.existsSync(REGLES_PATH)) { logErr('Regles.txt introuvable : ' + REGLES_PATH); return; }
  if (!fs.existsSync(CV_PDF_PATH)) {
    logWarn('CV introuvable (' + path.basename(CV_PDF_PATH) + ') : seul le CV deja depose sur ton compte Apec pourra servir.');
  }
  const regles = noyau.lireRegles(REGLES_PATH);
  const { connus, maxId } = lireCsvExistant();
  let nextId = maxId;

  await sleep(1500);

  const baseOpts = {
    args: ['--disable-blink-features=AutomationControlled', '--start-maximized', '--no-first-run'],
    ignoreDefaultArgs: ['--enable-automation'],
    viewport: null, locale: 'fr-FR', timezoneId: 'Europe/Paris',
    ...(fs.existsSync(AUTH_PATH) ? { storageState: AUTH_PATH } : {}),
  };
  if (fs.existsSync(AUTH_PATH)) log('  Session Apec trouvee.');

  const optsRepli = { ...baseOpts, userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36' };
  // channel absent = Edge ; 'chrome' = Google Chrome installe.
  const ouvrir = async (channel) => {
    const ctx = await noyau.lancerContextePersistant(
      chromium, channel ? { ...baseOpts, channel } : baseOpts, optsRepli, log);
    const pg = ctx.pages()[0] || await ctx.newPage();
    pg.on('pageerror', () => {});
    return { ctx, pg };
  };

  let { ctx: context, pg: page } = await ouvrir();

  let analysees = 0, ignorees = 0, envoyees = 0, sousSeuil = 0, externes = 0, echecs = 0;

  try {
    if (!(await seConnecter(page, context))) return;

    let offres = await collecterOffres(page);

    // Repli : 0 annonce sous Edge -> meme passage avec Google Chrome.
    if (offres.length === 0) {
      logWarn('0 annonce avec Edge : nouvel essai avec Google Chrome.');
      await context.close().catch(() => {});
      ({ ctx: context, pg: page } = await ouvrir('chrome'));
      log('  Navigateur : Google Chrome.');
      if (!(await seConnecter(page, context))) return;
      offres = await collecterOffres(page);
    }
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

        const info = await lireOffre(page);
        if (!info.nom || (info.description || '').length < 80) {
          logWarn('Offre illisible — ignoree.');
          ignorees++;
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
        const message = couperProprement(res.message || '', MAX_MESSAGE);
        const ligne = {
          Source: 'Apec', ID_offre: nextId, 'Lien offre': carte.url,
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
        } else if (/to=ext/i.test(info.lienPostuler || '')) {
          logWarn('Candidature hebergee sur le site de l\'entreprise : a faire a la main.');
          ligne.etat_traitement = 'Site externe';
          ligne.candidature = 'Manuelle';
          externes++;
        } else if (!message) {
          logWarn('Offre retenue sans lettre, même redemandée : candidature non envoyée.');
          ligne.candidature = noyau.SANS_LETTRE;
          echecs++;
        } else {
          log(`  ${C.vert}Au-dessus du seuil — candidature…${C.reset}`);
          // Le CV a joindre : le tien, ou un CV ecrit pour cette annonce.
          CV_PDF_PATH = await cvCible.cvPourOffre({
            cle: 'apec', config: CONFIG, offre: texteOffre(info), regles,
            generique: CV_GENERIQUE, poste: info.nom, employeur: info.employeur, log,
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
            ligne.candidature = /à vérifier/.test(envoi.raison) ? 'À vérifier' : 'Manuelle';
            echecs++;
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

    logTitre('\n────────── Bilan Apec ──────────');
    prog.bilan();
    log(`Offres analysees   : ${analysees}`);
    log(`Deja connues       : ${ignorees}`);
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
    noyau.cloturerCsv(CSV_PATH, log);
    // Sur preuve seulement : un passage termine deconnecte ne doit pas
    // remplacer une session valide par une session vide.
    await noyau.sauvegarderSession(context, AUTH_PATH, {
      verifier: () => estConnecte(page), log, logWarn, nom: 'Session Apec',
    });
    await context.close().catch(() => {});
    log('Navigateur ferme.');
  }
})();
