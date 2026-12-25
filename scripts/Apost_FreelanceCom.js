// ─────────────────────────────────────────────────────────────────────────────
//  APOST : Freelance.com (plateforme.freelance.com)
//
//  Particularites du site, qui expliquent les choix de ce script :
//
//  1. La recherche s'ecrit dans l'URL (?q=..., industries=..., remotes=...,
//     minDailyPrice=...), donc on colle une URL de resultats comme pour les
//     autres plateformes. En revanche la PAGINATION n'y figure pas : le numero
//     de page n'est jamais dans l'adresse, il faut cliquer sur les boutons.
//
//  2. Le formulaire de candidature n'a PAS de champ lettre de motivation.
//     Il demande un taux journalier, une date de disponibilite, et reprend le
//     CV deja depose sur le profil. La lettre est quand meme generee : elle
//     alimente Suivi.csv, le rapport et l'outil de reponse aux recruteurs.
//     Le TJM arrive prerempli depuis le profil ; la date, elle, est toujours
//     vide et bloque l'envoi. Sans date choisie dans les Reglages, on prend
//     donc AUJOURD'HUI.
//
//  3. La connexion passe par un reCAPTCHA v3 invisible (score, sans enigme).
//     Rien de special a faire : il s'evalue tout seul dans la page.
// ─────────────────────────────────────────────────────────────────────────────
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const { chargerConfig, ROOT } = require('../config/config-loader');
const noyau = require('../config/noyau');

const CONFIG = chargerConfig();
const FC = CONFIG.freelancecom || {};
const IA_CFG = CONFIG.ia || {};

const BASE = 'https://plateforme.freelance.com';
const URL_CONNEXION = BASE + '/connexion';
const URL_RECHERCHE = BASE + '/freelance/missions/search';

const SEUIL = Number(FC.scoreThresholdCandidature) || 70;
// Pas de repli sur la recherche sans filtre : une URL vide combinee a la
// candidature automatique enverrait des candidatures sur tout le catalogue.
// Jusqu'a trois recherches enregistrees, parcourues dans le meme passage.
const URLS = noyau.urlsPlateforme(CONFIG, 'freelancecom', 'Freelance.com');
const TJM_PROPOSE = (FC.tjmPropose === 0 || FC.tjmPropose) ? String(FC.tjmPropose).trim() : '';
const DISPONIBILITE = (FC.disponibilite || '').trim();

const AUTH_PATH = path.join(ROOT, 'config', 'auth-freelancecom.json');
const CSV_PATH = path.join(ROOT, (CONFIG.fichiers && CONFIG.fichiers.csv) || 'output/Suivi.csv');
const REGLES_PATH = path.join(ROOT, (CONFIG.fichiers && CONFIG.fichiers.regles) || 'config/Regles.txt');
const CSV_HEADERS = ['Source', 'ID_offre', 'Lien offre', 'date_scrap', 'TJM', 'lieu', 'duree', 'nom', 'Employeur', 'score', 'justification', 'lettre_motivation', 'etat_traitement', 'candidature'];

// -- Journal --------------------------------------------------------------
// Mise en forme commune a tous les robots (noyau.creerJournal) : meme
// horodatage, meme etiquette de robot, memes niveaux. Deux terminaux ouverts
// cote a cote se relisent enfin de la meme facon, et les avertissements
// partent sur stderr au lieu de se noyer dans le flot ordinaire.
const C = noyau.COULEURS;
const { log, logOk, logWarn, logErr, logTitre, logDetail } = noyau.creerJournal('Freelance.com');
// Alias historiques : ces robots colorent en ligne (C.v + texte + C.w).
// Les conserver evite de reecrire des centaines d'appels pour rien.
Object.assign(C, { j: C.jaune, v: C.vert, r: C.rouge, c: C.cyan,
                   m: C.magenta, g: C.gris, w: C.reset });
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

// Playwright ouvre Edge sur un profil temporaire qu'il cree lui-meme
// (launchPersistentContext('')) : rien n'exige que l'Edge de l'utilisateur soit
// ferme. Ce robot appelait pourtant « taskkill /F /IM msedge.exe », qui ne fait
// pas la difference entre une fenetre de navigation et l'Edge pilote par un
// autre robot. Deux robots lances a la suite, et le premier perdait son
// navigateur en pleine course : France Travail est mort dix-neuf secondes apres
// son demarrage, pendant la saisie de son code de securite.

// ── CSV ──────────────────────────────────────────────────────────────────────
// Lecture tolerante : les scripts plus anciens (FreeWork) ecrivent des champs
// entre guillemets pouvant contenir des retours a la ligne. Un split('\n')
// naif desalignerait toutes les colonnes suivantes.
function parseCsvContent(contenu) {
  const lignes = [];
  let ligne = [], champ = '', dansGuillemets = false;
  for (let i = 0; i < contenu.length; i++) {
    const ch = contenu[i];
    if (dansGuillemets) {
      if (ch === '"' && contenu[i + 1] === '"') { champ += '"'; i++; }
      else if (ch === '"') dansGuillemets = false;
      else champ += ch;
    } else if (ch === '"') dansGuillemets = true;
    else if (ch === ';') { ligne.push(champ); champ = ''; }
    else if (ch === '\r') { /* fin de ligne geree sur \n */ }
    else if (ch === '\n') { ligne.push(champ); champ = ''; lignes.push(ligne); ligne = []; }
    else champ += ch;
  }
  if (champ.length > 0 || ligne.length > 0) { ligne.push(champ); lignes.push(ligne); }
  return lignes;
}

function chargerCsvExistant() {
  const connus = new Set();
  if (!fs.existsSync(CSV_PATH)) {
    fs.mkdirSync(path.dirname(CSV_PATH), { recursive: true });
    // BOM UTF-8 : sans lui, Excel sous Windows casse les accents.
    fs.writeFileSync(CSV_PATH, '﻿' + CSV_HEADERS.join(';') + '\n', 'utf-8');
    return connus;
  }
  const lignes = parseCsvContent(fs.readFileSync(CSV_PATH, 'utf-8').replace(/^﻿/, ''));
  const iUrl = CSV_HEADERS.indexOf('Lien offre');
  for (let i = 1; i < lignes.length; i++) {
    const url = lignes[i][iUrl];
    // Une panne d'IA n'ecarte pas l'offre pour toujours.
    if (url && url.trim() && lignes[i][CSV_HEADERS.indexOf('etat_traitement')] !== 'Erreur IA') connus.add(url.trim());
  }
  return connus;
}

function ajouterCsv(d) {
  // Delegue au noyau : meme tampon anti-verrou Excel que les autres robots,
  // avec en plus une derniere tentative d'ecriture a la fermeture du processus.
  noyau.ecrireLigneCsv(CSV_PATH, CSV_HEADERS, d, log);
}
function viderBufferCsv() {
  noyau.cloturerCsv(CSV_PATH, log);
}

// ── IA : Mistral, puis Groq, puis Gemini ─────────────────────────────────────

async function appelIA(prompt) {
  return noyau.appelIA(prompt, { ia: IA_CFG, log });
}

// Parseur tolerant : les modeles gratuits laissent souvent des backticks, du
// texte autour, des retours a la ligne non echappes ou une virgule finale.
function parseJsonIA(brut) {
  return noyau.parseJsonIA(brut);
}

async function scorerOffre(texteOffre, regles) {
  const prompt = `Tu es un expert en recrutement IT freelance, rigoureux et exigeant.
Voici les regles de calcul du score de concordance et le CV de reference du candidat :

${regles}

---
Voici la mission a evaluer :
${texteOffre}

---
Applique STRICTEMENT le bareme ci-dessus (y compris les exclusions automatiques).
Reponds UNIQUEMENT avec un objet JSON valide (rien d'autre, pas de backticks), de la forme exacte :
{
  "score": <entier entre 0 et 100>,
  "justification": "<2 a 4 phrases expliquant le score : points forts, points faibles, exclusions eventuelles>",
  "lettre": "<UNIQUEMENT si score >= ${SEUIL} : une lettre de motivation courte (100-150 mots), en francais, qui sonne comme ecrite par un vrai humain presse et sincere, PAS comme une lettre generee par IA.

INTERDICTIONS STRICTES (tics d'IA a eviter ABSOLUMENT) :
- N'ouvre JAMAIS par 'Votre recherche d'un X resonne avec mon parcours' ou variante.
- Ne termine JAMAIS par 'Je serais ravi d'echanger sur la maniere dont mon profil pourrait contribuer a...'
- Evite les formules creuses : 'mon profil hybride', 'vision technique et strategique', 'rigueur et pragmatisme', 'force de proposition'.
- N'aligne pas 3-4 certifications a la suite juste pour caser des mots-cles. Integre 1-2 elements concrets par phrase.
- Ne construis pas 3 paragraphes de taille egale avec la meme architecture. Varie.

CE QU'IL FAUT FAIRE :
- Commence par un fait concret (resultat chiffre, situation vecue, ce qui a attire l'attention dans CETTE mission precise).
- Ecris comme un vrai message : phrases de longueur inegale, ton direct, pas de symetrie parfaite.
- Mentionne 1 ou 2 details specifiques a la mission (un outil, un contexte cite dans la description).
- Varie l'ouverture et la fin d'une lettre a l'autre.
- Termine simplement, sans formule ampoulee.
- Signe avec le vrai nom, telephone et email du candidat tels qu'ils apparaissent dans le CV ci-dessus. JAMAIS de nom invente, JAMAIS de crochets [], JAMAIS de placeholder.
- N'utilise JAMAIS de tirets doubles ou cadratins.

Structure en 2-3 courts paragraphes separes par des retours a la ligne. Sinon (score < ${SEUIL}) mets une chaine vide.>"
}`;
  const brut = await appelIA(prompt);
  const parsed = parseJsonIA(brut);
  if (!parsed) log('  ' + C.j + 'Reponse IA non parsable.' + C.w);
  return parsed;
}

// ── Lecture des metadonnees d'une mission ────────────────────────────────────
// Le bandeau d'une mission et la carte d'un resultat listent les memes 5 infos
// sans classe distinctive. On les identifie donc par leur forme, pas par leur
// position : elle change selon que la mission precise ou non son secteur.
function classerMeta(lignes) {
  const meta = { contrat: '', tjm: '', lieu: '', teletravail: '', debut: '', secteur: '' };
  for (const brut of lignes) {
    const t = brut.replace(/\s+/g, ' ').trim();
    if (!t) continue;
    if (/€/.test(t) && /jour/i.test(t)) { meta.tjm = meta.tjm || t; continue; }
    if (/\((?:[a-z]{2})\)\s*$/i.test(t)) { meta.lieu = meta.lieu || t; continue; }
    if (/jours?\s+par\s+semaine|full\s*remote|pr[ée]sentiel|t[ée]l[ée]travail/i.test(t)) { meta.teletravail = meta.teletravail || t; continue; }
    if (/freelance|inter-contrat|portage|cdi|cdd|salari/i.test(t)) { meta.contrat = meta.contrat || t; continue; }
    // Date de demarrage : presente sur certaines missions seulement.
    if (/^d[èe]s que possible$/i.test(t) || /^\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4}$/.test(t)) { meta.debut = meta.debut || t; continue; }
    // Le secteur ferme toujours la liste : c'est le dernier reste qui compte,
    // pas le premier, sinon une ligne inattendue prendrait sa place.
    meta.secteur = t;
  }
  return meta;
}

// ── Bandeau de consentement (Didomi) ─────────────────────────────────────────
// Il s'ouvre en modale par-dessus le formulaire de connexion et intercepte les
// clics : sans le fermer, la saisie des identifiants echoue.
// On refuse les cookies non essentiels ("Continuer sans accepter") plutot que
// de tout accepter : le script n'a besoin que de la session de connexion.
// Le choix est stocke en cookie, donc repris ensuite depuis auth-freelancecom.json.
async function fermerBanniereCookies(page) {
  const refus = [
    '.didomi-continue-without-agreeing',
    '#didomi-notice-disagree-button',
    'button:has-text("Tout refuser")',
    'button:has-text("Refuser")',
    'span:has-text("Continuer sans accepter")',
  ];
  for (const sel of refus) {
    const el = page.locator(sel).first();
    if (await el.isVisible({ timeout: 1500 }).catch(() => false)) {
      await el.click().catch(() => {});
      await sleep(1200);
      log('  Bandeau cookies ferme (sans accepter).');
      return true;
    }
  }
  return false;
}

// Le bandeau peut rester en DOM sans etre visible : on verifie qu'aucune
// surcouche n'intercepte plus les clics avant de continuer.
async function attendreDisparitionBanniere(page) {
  for (let i = 0; i < 8; i++) {
    const bloque = await page.locator('#didomi-host .didomi-popup-container').first()
      .isVisible({ timeout: 500 }).catch(() => false);
    if (!bloque) return true;
    await fermerBanniereCookies(page);
    await sleep(600);
  }
  log('  ' + C.j + 'Le bandeau cookies est toujours affiche : ferme-le a la main dans Edge.' + C.w);
  return false;
}

// ── Connexion ────────────────────────────────────────────────────────────────
async function estConnecte(page) {
  // L'URL seule ne suffisait pas : « toute page qui n'est pas /connexion vaut
  // connecte » rendait un goto en echec, un about:blank ou une redirection vers
  // l'accueil indiscernables d'une vraie session. Le robot parcourait alors les
  // offres en se croyant authentifie.
  // Mesure faite sur le site, session restauree contre contexte vierge :
  //   connecte   -> /connexion redirige vers /, avatar et lien dashboard VISIBLES
  //   deconnecte -> on reste sur /connexion, seul le champ mot de passe est la
  // A noter : « Se connecter » reste visible meme connecte sur ce site, d'ou
  // l'ordre d'etatSession() qui verifie les preuves positives en premier.
  return (await noyau.etatSession(page, {
    marqueurs: ['[class*="avatar"]', 'a[href*="dashboard"]', 'a[href*="logout"]'],
    marqueursDeconnecte: ['input[type="password"]:visible'],
    urlLogin: /\/connexion/i,
  })) === 'connecte';
}

// Sonde repetee. L'interface est une application Vue : au moment ou
// domcontentloaded se declenche, ni la redirection ni l'en-tete du compte
// n'existent encore.
async function sessionActive(page, tentatives = 6) {
  return noyau.attendreConnecte(() => estConnecte(page),
    { tentatives, delaiMs: 1500, log: log, nom: 'Session Freelance.com' });
}

async function seConnecter(page, context) {
  log('Verification de la session Freelance.com...');
  await page.goto(URL_CONNEXION, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await sleep(2500);
  await fermerBanniereCookies(page);

  if (await sessionActive(page)) { logOk('Session Freelance.com deja valide.'); return true; }

  await attendreDisparitionBanniere(page);

  log('Connexion avec ' + FC.email + '...');
  const champEmail = page.locator('input[type="email"], input[autocomplete="email"]').first();
  const champMdp = page.locator('input[type="password"]').first();
  await champEmail.waitFor({ state: 'visible', timeout: 15000 });
  // fill() emet les evenements input/change que Vue attend pour activer le
  // bouton : une saisie par assignation directe laisserait le formulaire
  // desactive.
  await champEmail.fill(FC.email);
  await sleep(300);
  await champMdp.fill(FC.password);
  await sleep(600);

  const bouton = page.locator('button[type="submit"]').first();
  await bouton.click().catch(() => champMdp.press('Enter'));

  // Le reCAPTCHA v3 est invisible : il note la session sans rien demander.
  // Une session jugee suspecte se traduit par un echec de connexion classique.
  if (!(await sessionActive(page, 20))) {
    const erreur = await page.locator('.el-message--error, .el-form-item__error, [class*="error"]').first().innerText().catch(() => '');
    logErr('Connexion echouee.' + (erreur ? ' Message du site : ' + erreur.trim().slice(0, 120) : ''));
    logWarn('Termine la connexion a la main dans Edge (3 min max)...');
    const debut = Date.now();
    while (Date.now() - debut < 180000) {
      await sleep(3000);
      if (await estConnecte(page)) break;
    }
    if (!(await estConnecte(page))) return false;
  }

  await context.storageState({ path: AUTH_PATH });
  logOk('Connexion reussie, session enregistree.');
  return true;
}

// ── Recherche ────────────────────────────────────────────────────────────────
// Toute la recherche tient dans l'URL collee depuis le navigateur : mot-cle,
// secteurs, rythme de teletravail et TJM minimum y sont ecrits par le site.
// On se contente donc de l'ouvrir, comme pour les autres plateformes.
async function lancerRecherche(page, base) {
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await sleep(3000);
  await fermerBanniereCookies(page);

  const filtres = await page.locator('label.el-checkbox.is-checked').allInnerTexts().catch(() => []);
  if (filtres.length) log('  Filtres repris de l\'URL : ' + filtres.map((f) => f.trim()).join(', '));

  // Le site ecrit "45 missions  disponibles" (double espace) : on tolere
  // n'importe quel blanc entre les mots.
  const compteur = await page.evaluate(() => {
    const m = (document.body.innerText || '').match(/\d+\s+missions?\s+disponibles?/i);
    return m ? m[0].replace(/\s+/g, ' ') : '';
  }).catch(() => '');
  log('  ' + C.c + (compteur || 'Nombre de missions inconnu') + C.w);
  return parseInt(compteur, 10) || 0;
}

// Parcourt la pagination et rassemble les liens de toutes les pages. La liste
// est collectee d'un bloc AVANT tout traitement : postuler fait quitter la page
// de resultats, et le site ne sait pas y revenir a la bonne page (pas d'etat
// dans l'URL).
// `missions` est partagee entre les recherches : une mission qui remonte dans
// deux d'entre elles n'est collectee qu'une fois.
async function collecterMissions(page, missions, annoncees = 0) {
  let numeroPage = 1;

  while (true) {
    await sleep(1500);
    const lot = await page.evaluate(() => {
      const out = [];
      document.querySelectorAll('div.cw-card').forEach((carte) => {
        // Le lien entourait la carte ; le site l'a pose a cote, dans le meme <li> (12/2026).
        const lien = carte.closest('a[href^="/opportunity/"]') || (carte.closest('li') || carte).querySelector('a[href^="/opportunity/"]');
        const href = lien && lien.getAttribute('href');
        if (!href || !/^\/opportunity\//.test(href)) return;
        const lignes = (carte.innerText || '').split('\n').map((l) => l.trim()).filter(Boolean);
        out.push({ href, titre: lignes[0] || '', metaLignes: lignes.slice(1) });
      });
      return out;
    });

    const avant = missions.size;
    for (const m of lot) {
      if (!missions.has(m.href)) missions.set(m.href, { url: BASE + m.href, titre: m.titre, meta: classerMeta(m.metaLignes) });
    }
    if (numeroPage === 1 && annoncees && !lot.length) logWarn('  Le site annonce ' + annoncees + ' mission(s) mais aucune n\'est lisible : sa page a changé, le robot doit être adapté.');
    log('  Page ' + numeroPage + ' : ' + lot.length + ' mission(s), ' + missions.size + ' au total.');

    // Une page qui n'apporte aucun lien inedit signifie que la pagination
    // tourne en rond (bouton inactif, re-rendu identique) : on s'arrete la
    // plutot que de boucler jusqu'a la limite de securite.
    if (numeroPage > 1 && missions.size === avant) break;

    const suivante = await page.evaluate((n) => {
      const boutons = [...document.querySelectorAll('.cw-pagination-button')];
      const actif = (b) => !b.disabled && b.getAttribute('aria-disabled') !== 'true';
      // Priorite au numero de page exact...
      const parNumero = boutons.find((b) => (b.innerText || '').trim() === String(n + 1));
      if (parNumero && actif(parNumero)) { parNumero.click(); return true; }
      // ...puis a la fleche "suivante", au cas ou le site tronque les numeros.
      const fleche = boutons.find((b) => /suivante/i.test(b.getAttribute('aria-label') || b.getAttribute('title') || ''));
      if (fleche && actif(fleche)) { fleche.click(); return true; }
      return false;
    }, numeroPage);

    if (!suivante) break;
    numeroPage++;
    await sleep(2500);
    if (numeroPage > 50) { log('  ' + C.j + 'Arret de securite a 50 pages.' + C.w); break; }
  }
}

// ── Lecture d'une mission ────────────────────────────────────────────────────
async function lireMission(page) {
  return page.evaluate(() => {
    const h1 = document.querySelector('h1');
    const titre = ((h1 || {}).innerText || '').trim();

    // Bandeau : le fil d'Ariane, le titre et les 5 metadonnees vivent dans le
    // meme conteneur. On vise donc la grille des metadonnees plutot que le
    // conteneur entier, sinon "Accueil" finirait pris pour un secteur.
    let metaLignes = [];
    const entete = h1 && (h1.closest('.cw-header') || h1.parentElement);
    if (entete) {
      const grille = entete.querySelector('div[class*="grid"]');
      const zone = grille || entete;
      metaLignes = (zone.innerText || '').split('\n').map((l) => l.trim())
        .filter((l) => l && l !== titre && !/^postuler$/i.test(l));
      if (!grille) {
        // Repli sur le conteneur entier : on retire le fil d'Ariane a la main.
        const fil = entete.querySelector('.cw-breadcrumb');
        const aRetirer = new Set(((fil && fil.innerText) || '').split('\n').map((l) => l.trim()).filter(Boolean));
        metaLignes = metaLignes.filter((l) => !aRetirer.has(l));
      }
    }

    // Description : toutes les cartes de contenu, sauf le formulaire de
    // candidature et le carrousel de suggestions en pied de page.
    const blocs = [];
    document.querySelectorAll('.cw-card').forEach((c) => {
      const t = (c.innerText || '').trim();
      if (!t) return;
      const intitule = ((c.querySelector('.cw-card-title') || {}).innerText || '').trim();
      if (/^Candidature/i.test(intitule) || /^Candidature à l/i.test(t)) return;
      if (/pourraient vous intéresser/i.test(t)) return;
      if (t.length < 30) return;
      blocs.push(t);
    });

    return { titre, metaLignes, description: blocs.join('\n\n').slice(0, 6000) };
  });
}

// ── Candidature ──────────────────────────────────────────────────────────────
const MOIS_FR = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

// Date visee : celle des Reglages si elle est lisible, AUJOURD'HUI sinon.
// Le champ est obligatoire et arrive toujours vide : sans valeur, le site
// refuse l'envoi. Formats acceptes : JJ/MM/AAAA et AAAA-MM-JJ.
function dateVisee() {
  let m = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/.exec(DISPONIBILITE);
  if (m) return { jour: +m[1], mois: +m[2] - 1, annee: +m[3], source: DISPONIBILITE };
  m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(DISPONIBILITE);
  if (m) return { jour: +m[3], mois: +m[2] - 1, annee: +m[1], source: DISPONIBILITE };
  if (DISPONIBILITE) log('    ' + C.j + 'Date de disponibilite "' + DISPONIBILITE + '" illisible, on prend aujourd\'hui.' + C.w);
  const n = new Date();
  return { jour: n.getDate(), mois: n.getMonth(), annee: n.getFullYear(), source: "aujourd'hui" };
}

// Le champ date est un calendrier Element UI : la saisie au clavier n'est pas
// interpretee de facon fiable, on selectionne donc une case du calendrier.
async function remplirDisponibilite(carte, page) {
  const champ = carte.locator('input[placeholder*="disponibilit" i]').first();
  if (!(await champ.isVisible({ timeout: 4000 }).catch(() => false))) return false;
  if ((await champ.inputValue().catch(() => '')).trim()) return true;

  await champ.click();
  await sleep(800);
  const panneau = page.locator('.el-picker-panel:visible').last();
  if (!(await panneau.isVisible({ timeout: 4000 }).catch(() => false))) return false;

  const cible = dateVisee();

  // Navigation mois par mois : l'en-tete affiche "2026" et "Juillet".
  for (let i = 0; i < 36; i++) {
    const entete = (await panneau.locator('.el-date-picker__header-label').allInnerTexts().catch(() => [])).map((t) => t.trim());
    const anneeCourante = parseInt((entete.find((t) => /^\d{4}$/.test(t)) || '0'), 10);
    const moisCourant = MOIS_FR.indexOf((entete.find((t) => !/^\d{4}$/.test(t)) || '').toLowerCase());
    if (!anneeCourante || moisCourant < 0) break;
    if (anneeCourante === cible.annee && moisCourant === cible.mois) break;
    const enAvance = anneeCourante > cible.annee || (anneeCourante === cible.annee && moisCourant > cible.mois);
    const fleche = panneau.locator(enAvance ? '.el-date-picker__prev-btn.el-icon-arrow-left' : '.el-date-picker__next-btn.el-icon-arrow-right').first();
    if (!(await fleche.isVisible({ timeout: 1500 }).catch(() => false))) break;
    await fleche.click();
    await sleep(400);
  }

  // Le clic passe par le <span> du jour : c'est ce que vise le gestionnaire
  // d'Element UI, et cela evite d'attraper les cases des mois voisins.
  const pris = await page.evaluate((jour) => {
    const visibles = [...document.querySelectorAll('.el-picker-panel')].filter((p) => p.offsetParent !== null);
    const p = visibles[visibles.length - 1];
    if (!p) return 'panneau-absent';
    const choisir = (td) => { (td.querySelector('span') || td).click(); return 'ok'; };
    const cases = [...p.querySelectorAll('td.available:not(.disabled)')];
    const exacte = cases.find((td) => (td.innerText || '').trim() === String(jour));
    if (exacte) return choisir(exacte);
    const auj = p.querySelector('td.today:not(.disabled)');
    if (auj) return choisir(auj);
    if (cases.length) return choisir(cases[0]);
    return 'aucune-case';
  }, cible.jour).catch(() => 'erreur');

  await sleep(700);
  if ((await champ.inputValue().catch(() => '')).trim()) {
    log('    Disponibilite : ' + (await champ.inputValue()).trim() + ' (' + cible.source + ')');
    return true;
  }
  log('    ' + C.j + 'Calendrier : ' + pris + C.w);

  // Dernier recours : le raccourci du pied de panneau, quand il existe.
  const raccourci = panneau.locator('.el-picker-panel__link-btn, .el-picker-panel__shortcut')
    .filter({ hasText: /aujourd|maintenant/i }).first();
  if (await raccourci.isVisible({ timeout: 1500 }).catch(() => false)) {
    await raccourci.click();
    await sleep(700);
    return !!(await champ.inputValue().catch(() => '')).trim();
  }
  return false;
}

async function postuler(page) {
  // On vise la carte par son titre : le bandeau de la page porte lui aussi un
  // bouton "Postuler", mais c'est une simple ancre vers ce formulaire.
  const carte = page.locator('.cw-card')
    .filter({ has: page.locator('.cw-card-title', { hasText: /Candidature/i }) }).first();
  if (!(await carte.isVisible({ timeout: 6000 }).catch(() => false))) {
    return { ok: false, raison: 'Pas de formulaire de candidature' };
  }
  await carte.scrollIntoViewIfNeeded().catch(() => {});

  // Taux journalier : prerempli depuis le profil Freelance.com. On ne l'ecrase
  // que si un montant a ete choisi dans les Reglages.
  const champTjm = carte.locator('input[placeholder*="Prix par jour" i]').first();
  if (await champTjm.isVisible({ timeout: 3000 }).catch(() => false)) {
    if (TJM_PROPOSE) {
      await champTjm.fill(TJM_PROPOSE);
      await sleep(400);
      log('    TJM propose : ' + TJM_PROPOSE + ' €');
    } else {
      const actuel = (await champTjm.inputValue().catch(() => '')).trim();
      if (actuel) log('    TJM repris du profil : ' + actuel + ' €');
      else log('    ' + C.j + 'Aucun TJM (ni Reglages, ni profil) : le site peut refuser l\'envoi.' + C.w);
    }
  }

  const dispoOk = await remplirDisponibilite(carte, page);
  if (!dispoOk) log('    ' + C.j + 'Date de disponibilite non renseignee, le site peut refuser l\'envoi.' + C.w);

  // Le selecteur d'origine ne tenait qu'au type du bouton, sans aucun texte :
  // n'importe quel autre bouton d'envoi de la carte aurait fait l'affaire, et
  // un changement de balisage le faisait disparaitre sans explication.
  const trouve = await noyau.trouverRobuste(carte, [
    'button[type="submit"]:has-text("Postuler")',
    'button:has-text("Postuler")',
    'button[type="submit"]:has-text("Envoyer")',
    'button[type="submit"]:visible',
  ], { nom: 'bouton POSTULER Freelance.com', log: log, logWarn: logWarn, timeout: 5000 });
  if (!trouve) {
    const vu = await noyau.decrirePage(page);
    if (vu) logWarn(`  Boutons vus sur la page : ${vu.boutons.join(' | ') || 'aucun'}`);
    return { ok: false, raison: 'Bouton POSTULER introuvable' };
  }
  const bouton = trouve.locator;
  if (await bouton.isDisabled().catch(() => false)) {
    return { ok: false, raison: 'Bouton POSTULER desactive (champ manquant)' };
  }

  const avant = await noyau.temoinEnvoi(page);
  await bouton.click({ timeout: 8000 });
  const preuve = await noyau.preuveEnvoi(page, avant, {
    url: /\/freelance\/missions\/candidate/, succes: '.el-message--success, .el-notification.success',
  });
  return preuve.etat === 'envoyee' ? { ok: true }
    : { ok: false, raison: preuve.etat === 'inconnue' ? 'Envoi non confirmé (à vérifier)' : preuve.message };
}

// ── Programme principal ──────────────────────────────────────────────────────
(async () => {
  log(C.m + '=== APOST : Freelance.com ===' + C.w);

  // Verifie tout ce qui manque AVANT d'ouvrir Edge : inutile de fermer le
  // navigateur de l'utilisateur pour lui annoncer ensuite qu'un champ est vide.
  if (!FC.email || !FC.password) {
    log(C.r + 'Identifiants Freelance.com absents.' + C.w);
    log('  Ouvre le launcher, bouton Reglages > onglet Comptes > Compte Freelance.com,');
    log('  saisis ton e-mail et ton mot de passe de plateforme.freelance.com, puis Enregistrer.');
    return;
  }
  if (!URLS.length) {
    log(C.r + 'URL de recherche Freelance.com absente.' + C.w);
    log('  Va sur https://plateforme.freelance.com/freelance/missions/search, applique tes');
    log('  filtres, copie l\'adresse complete, puis colle-la dans Reglages > Plateformes & seuils.');
    log('  Sans filtres, le robot postulerait a tout le catalogue : le lancement est donc refuse.');
    return;
  }
  // Les trois champs sont controles : une deuxieme recherche mal collee doit
  // arreter le robot, pas etre parcourue au hasard.
  const mauvaise = URLS.find((u) => !/^https?:\/\/plateforme\.freelance\.com\//.test(u));
  if (mauvaise) {
    log(C.r + 'URL de recherche Freelance.com invalide : ' + mauvaise + C.w);
    log('  Attendu une adresse commencant par https://plateforme.freelance.com/');
    return;
  }
  if (!fs.existsSync(REGLES_PATH)) { log(C.r + 'Regles.txt introuvable : ' + REGLES_PATH + C.w); return; }
  const regles = noyau.lireRegles(REGLES_PATH);
  const connus = chargerCsvExistant();

  await sleep(1500);

  // Profil Edge PERSISTANT : freelance.com protege le login par un reCAPTCHA v3
  // invisible qui note la session ; sur un profil neuf (sans historique), elle
  // est jugee suspecte et la connexion echoue en silence -> plus aucune offre.
  // Avec un profil persistant, la connexion faite UNE fois a la main (pendant
  // les 3 min deja prevues) est reconnue, et les runs suivants passent seuls.
  const PROFIL_DIR = path.join(ROOT, 'profils', 'freelancecom');
  try { fs.mkdirSync(PROFIL_DIR, { recursive: true }); } catch (_) { /* deja la */ }

  let context = null;
  try {
    const opts = {
      headless: false, channel: 'msedge',
      args: ['--disable-blink-features=AutomationControlled', '--start-maximized', '--no-first-run'],
      ignoreDefaultArgs: ['--enable-automation'],
      viewport: null, locale: 'fr-FR', timezoneId: 'Europe/Paris',
    };
    context = await chromium.launchPersistentContext(PROFIL_DIR, opts);
    log('  Edge lance.');
  } catch (err) {
    log('  Edge indisponible (' + err.message.slice(0, 60) + '), repli sur Chromium.');
    const opts2 = {
      headless: false,
      args: ['--disable-blink-features=AutomationControlled', '--start-maximized'],
      ignoreDefaultArgs: ['--enable-automation'],
      viewport: { width: 1366, height: 768 }, locale: 'fr-FR', timezoneId: 'Europe/Paris',
    };
    context = await chromium.launchPersistentContext(PROFIL_DIR, opts2);
  }

  // storageState est ignore par launchPersistentContext : on rejoue la session a la main.
  await noyau.injecterSession(context, AUTH_PATH, log);
  let page = context.pages()[0] || await context.newPage();
  let analysees = 0, candidatures = 0, sousSeuil = 0, ignorees = 0, illisibles = 0, echecs = 0;
  const prog = noyau.creerProgression({ log, logTitre, logDetail });

  try {
    if (!(await seConnecter(page, context))) return;

    log('\n' + C.c + 'Recherche des missions...' + C.w);
    const parUrl = new Map();
    for (let r = 0; r < URLS.length; r++) {
      if (URLS.length > 1) log('\n' + C.c + '── Recherche ' + (r + 1) + '/' + URLS.length + C.w);
      // Une recherche qui echoue n'emporte plus les suivantes.
      try {
        const annoncees = await lancerRecherche(page, URLS[r]);
        await collecterMissions(page, parUrl, annoncees);
      } catch (e) {
        logWarn('  Recherche ' + (r + 1) + ' abandonnee : ' + String(e.message).slice(0, 110));
        if (r + 1 < URLS.length) logWarn('  Les recherches suivantes continuent.');
      }
    }
    const missions = [...parUrl.values()];
    log('  ' + C.c + missions.length + ' mission(s) collectee(s) sur ' + URLS.length + ' recherche(s).' + C.w);
    prog.prevoir(missions.filter((m) => !connus.has(m.url)).length);

    for (let i = 0; i < missions.length; i++) {
      const mission = missions[i];

      if (connus.has(mission.url)) { ignorees++; continue; }

      page = await noyau.pageVivante(page);
      prog.suivante(mission.titre || mission.url);

      try {
        await page.goto(mission.url, { waitUntil: 'domcontentloaded', timeout: 25000 });
        await sleep(2500);
        await fermerBanniereCookies(page);

        const detail = await lireMission(page);
        if (!detail.titre || detail.description.length < 120) {
          log('    ' + C.j + 'Contenu insuffisant, mission ignoree.' + C.w);
          illisibles++;
          continue;
        }

        const meta = classerMeta(detail.metaLignes.length ? detail.metaLignes : []);
        const infos = {
          titre: detail.titre || mission.titre,
          tjm: meta.tjm || mission.meta.tjm || '',
          lieu: meta.lieu || mission.meta.lieu || '',
          teletravail: meta.teletravail || mission.meta.teletravail || '',
          contrat: meta.contrat || mission.meta.contrat || '',
          secteur: meta.secteur || mission.meta.secteur || '',
          debut: meta.debut || mission.meta.debut || '',
        };
        const duree = (detail.description.match(/Dur[ée]e de la mission\s*:\s*([^\n]{1,60})/i) || [])[1] || '';

        analysees++;
        const texte = [
          'Titre : ' + infos.titre,
          'Contrat : ' + infos.contrat,
          'TJM : ' + infos.tjm,
          'Lieu : ' + infos.lieu,
          'Teletravail : ' + infos.teletravail,
          'Secteur : ' + infos.secteur,
          infos.debut ? 'Demarrage : ' + infos.debut : null,
        ].filter(Boolean).join('\n') + '\n\n' + detail.description;

        const res = await scorerOffre(texte, regles);
        const ligneBase = {
          Source: 'Freelance.com',
          ID_offre: 'FC_' + mission.url.split('/').pop().slice(0, 8),
          'Lien offre': mission.url,
          date_scrap: new Date().toISOString().split('T')[0],
          TJM: infos.tjm,
          lieu: infos.lieu,
          duree: duree.trim(),
          nom: infos.titre,
          Employeur: '',
          score: '',
          justification: '',
          lettre_motivation: '',
        };
        noyau.offreEnCours(ligneBase);

        if (!res || typeof res.score !== 'number') {
          ajouterCsv({ ...ligneBase, etat_traitement: 'Erreur IA', candidature: 'Non' });
          connus.add(mission.url);
          echecs++;
          continue;
        }

        const sc = res.score;
        const couleur = sc >= SEUIL ? C.v : (sc >= 60 ? C.j : C.r);
        log('    ' + couleur + 'Score : ' + sc + '/100' + C.w + (infos.tjm ? ' — ' + infos.tjm : ''));
        log('    ' + C.g + (res.justification || '').slice(0, 300) + C.w);

        ligneBase.score = sc;
        ligneBase.justification = res.justification || '';
        ligneBase.lettre_motivation = (res.lettre || '').slice(0, 1500);

        if (sc < SEUIL) {
          ajouterCsv({ ...ligneBase, etat_traitement: 'Sous le seuil', candidature: 'Non' });
          connus.add(mission.url);
          sousSeuil++;
          continue;
        }

        log('    ' + C.v + 'Au-dessus du seuil (' + SEUIL + '), candidature...' + C.w);
        const envoi = await postuler(page);

        if (envoi.ok) {
          candidatures++;
          log('    ' + C.v + 'Candidature envoyee.' + C.w);
          ajouterCsv({ ...ligneBase, etat_traitement: 'Candidature envoyee', candidature: 'Oui' });
        } else {
          log('    ' + C.j + 'Candidature non confirmee : ' + envoi.raison + C.w);
          ajouterCsv({ ...ligneBase, etat_traitement: envoi.raison, candidature: /à vérifier/.test(envoi.raison) ? 'À vérifier' : 'Manuelle' });
        }
        connus.add(mission.url);
        await sleep(2500);
      } catch (err) {
        echecs++;
        log('    ' + C.r + 'Erreur : ' + err.message.slice(0, 120) + C.w);
        connus.add(mission.url);
      }
    }

    await context.storageState({ path: AUTH_PATH }).catch(() => {});
  } catch (err) {
    log(C.r + 'Erreur globale : ' + err.message + C.w);
  } finally {
    viderBufferCsv();
    await context.close().catch(() => {});
  }

  log('\n' + C.m + '=== Resume Freelance.com ===' + C.w);
  prog.bilan();
  log('  ' + C.v + candidatures + ' candidature(s) envoyee(s)' + C.w);
  log('  ' + analysees + ' mission(s) analysee(s)');
  log('  ' + sousSeuil + ' sous le seuil');
  log('  ' + ignorees + ' ignoree(s) (deja dans le suivi)');
  if (illisibles) log('  ' + illisibles + ' annonce(s) illisible(s)');
  log('  ' + echecs + ' echec(s)');
  noyau.bilanSelecteurs(logWarn);
  log('  Resultats dans ' + CSV_PATH);
})();
