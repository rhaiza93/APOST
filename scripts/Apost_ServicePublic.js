// ─────────────────────────────────────────────────────────────────────────────
//  APOST — Choisir le service public (choisirleservicepublic.gouv.fr)
//
//  Robot de veille, comme Welcome To The Jungle : il ne postule jamais.
//  Les candidatures du service public passent par le site de l'employeur ou par
//  un e-mail a une adresse dediee, chaque ministere avec son propre formulaire.
//  Le robot repere donc, note, redige la lettre, et le suivi indique clairement
//  que l'envoi reste a faire a la main.
//
//  1. Ouverture de l'URL de recherche filtree (jusqu'a trois enregistrees).
//  2. Parcours de TOUTES les pages de resultats, page apres page, jusqu'au
//     plafond d'offres du passage : le site en compte plus de mille, les
//     offres deja vues sont sautees, donc chaque lancement avance dans la liste.
//  3. Lecture de chaque fiche : missions, profil recherche, categorie, nature
//     de l'emploi, remuneration, teletravail, conditions particulieres.
//  4. Scoring IA avec Regles.txt, et lettre de motivation au-dessus du seuil.
//  5. Une ligne dans output/Suivi.csv par offre, marquee « a faire a la main »
//     avec la destination reelle de la candidature (mail ou site employeur).
//
//  Aucun compte n'est necessaire : le site est entierement public.
// ─────────────────────────────────────────────────────────────────────────────
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const { chargerConfig, ROOT } = require('../config/config-loader');
const noyau = require('../config/noyau');

const CONFIG = chargerConfig();
const SP = CONFIG.servicepublic || {};
const AUTH_PATH   = path.join(ROOT, 'config', 'auth-servicepublic.json');
const CSV_PATH    = path.join(ROOT, (CONFIG.fichiers && CONFIG.fichiers.csv) || 'output/Suivi.csv');
const REGLES_PATH = path.join(ROOT, (CONFIG.fichiers && CONFIG.fichiers.regles) || 'config/Regles.txt');
const CSV_HEADERS = ['Source','ID_offre','Lien offre','date_scrap','TJM','lieu','duree','nom','Employeur','score','justification','lettre_motivation','etat_traitement','candidature'];

// Jusqu'a trois recherches enregistrees, parcourues dans le meme passage.
const URLS  = noyau.urlsPlateforme(CONFIG, 'servicepublic', 'Service public');
const SEUIL = Number(SP.scoreThresholdLettre) || 70;
// Le site publie plus de mille offres sur un seul domaine : sans plafond, un
// passage durerait des heures et epuiserait le quota IA du jour. Les offres
// deja enregistrees etant sautees, le passage suivant reprend ou celui-ci
// s'est arrete.
const MAX_OFFRES = Number(SP.maxOffresParPassage) || 60;
const MAX_PAGES  = Number(SP.maxPages) || 25;

// -- Journal --------------------------------------------------------------
// Mise en forme commune a tous les robots (noyau.creerJournal) : meme
// horodatage, meme etiquette de robot, memes niveaux. Deux terminaux ouverts
// cote a cote se relisent enfin de la meme facon, et les avertissements
// partent sur stderr au lieu de se noyer dans le flot ordinaire.
const C = noyau.COULEURS;
const { log, logOk, logWarn, logErr, logTitre, logDetail } = noyau.creerJournal('ServicePublic');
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
// Playwright ouvre Edge sur un profil temporaire qu'il cree lui-meme
// (launchPersistentContext('')) : rien n'exige que l'Edge de l'utilisateur soit
// ferme. Ce robot appelait pourtant « taskkill /F /IM msedge.exe », qui ne fait
// pas la difference entre une fenetre de navigation et l'Edge pilote par un
// autre robot. Deux robots lances a la suite, et le premier perdait son
// navigateur en pleine course : France Travail est mort dix-neuf secondes apres
// son demarrage, pendant la saisie de son code de securite.

// ══════════════════════════ CSV ══════════════════════════════════════════════
function csvEscape(v) {
  const s = (v == null) ? '' : String(v);
  if (s.includes('"') || s.includes(';') || s.includes('\n')) return `"${s.replace(/"/g, '""')}"`;
  return s;
}
function parseCsvContent(contenu) {
  const rows = []; let row = []; let field = ''; let dg = false;
  for (let i = 0; i < contenu.length; i++) {
    const c = contenu[i];
    if (dg) { if (c === '"' && contenu[i + 1] === '"') { field += '"'; i++; } else if (c === '"') dg = false; else field += c; }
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
function construirePrompt(info, regles) {
  return `Tu es un expert en recrutement, rigoureux et exigeant.
Voici les regles de calcul du score de concordance et le CV de reference du candidat :

${regles}

---
Voici l'offre a evaluer. Elle vient de « Choisir le service public », le portail
officiel de l'emploi public : c'est un poste de FONCTION PUBLIQUE (titulaire ou
contractuel), jamais une mission freelance.

Titre : ${info.nom}
Employeur : ${info.employeur || 'non precise'}${info.service ? ' (' + info.service + ')' : ''}
Versant : ${info.versant || 'non precise'}
Lieu : ${info.lieu || 'non precise'}
Domaine : ${info.domaine || 'non precise'}
Nature de l'emploi : ${info.nature || 'non precisee'}
Categorie : ${info.categorie || 'non precisee'}
Experience souhaitee : ${info.experience || 'non precisee'}
Remuneration affichee : ${info.remuneration || 'non renseignee'}
Teletravail : ${info.teletravail || 'non precise'}
Management : ${info.management || 'non precise'}
Date limite de candidature : ${info.dateLimite || 'non precisee'}

Description complete :
${info.description}

---
Applique STRICTEMENT le bareme ci-dessus, avec ces trois adaptations propres a
l'emploi public :
1. Le critere et l'exclusion liés au TJM ne s'appliquent PAS : il n'y a pas de
   freelance ici. Juge la remuneration sur la grille affichee, et si elle est
   « non renseignee », n'applique aucune penalite salariale : dis simplement
   dans la justification qu'elle reste a verifier.
2. Une condition administrative bloquante (nationalite francaise exigee,
   habilitation Secret ou Tres Secret, concours obligatoire, diplome impose)
   doit etre signalee explicitement dans la justification, et pesee comme une
   contrainte reelle.
3. La categorie (A, B, C) dit le niveau de responsabilite : compare-la au
   niveau du candidat plutot qu'a un intitule.

Reponds UNIQUEMENT avec un objet JSON valide (rien d'autre, pas de \`\`\`), de la forme exacte :
{
  "score": <entier entre 0 et 100>,
  "decision": "<court label reprenant le seuil correspondant, ex: 'Ca se tente' ou 'Deconseille'>",
  "justification": "<2 a 4 phrases expliquant le score selon le bareme, dont les conditions administratives bloquantes s'il y en a>",
  "lettre_motivation": "<UNIQUEMENT si score >= ${SEUIL} : une lettre de motivation courte (130-180 mots), en francais, qui sonne comme ecrite par un vrai humain, PAS comme une lettre generee par IA. Elle s'adresse a une administration : le ton est sobre et precis, le sens du service public peut etre evoque mais jamais recite.

INTERDICTIONS STRICTES : n'ouvre JAMAIS par 'Votre recherche d'un/de X resonne avec mon parcours' ; ne termine JAMAIS par 'Je serais ravi d'echanger sur la maniere dont mon expertise pourrait contribuer a...' ; evite 'profil hybride', 'vision technique et strategique', 'approche pragmatique' ; n'aligne pas trois certifications a la suite.

Commence par un fait concret tire du CV qui repond a une mission precise de CETTE offre. Structure en 2-3 courts paragraphes separes par de vrais retours a la ligne (\\n\\n). Sinon laisse une chaine vide.>"
}`;
}

async function scorerOffre(info, regles) {
  const brut = await noyau.appelIA(construirePrompt(info, regles), { ia: CONFIG.ia, log: log });
  const parsed = noyau.parseJsonIA(brut);
  if (!parsed) throw new Error('Reponse IA illisible : ' + String(brut || '').slice(0, 160));
  return parsed;
}

// ══════════════════════════ Site ═════════════════════════════════════════════
// Le bandeau cookies du DSFR ne bloque pas la navigation, mais il recouvre le
// bas de page et fausse les clics : on le ferme quand il est la.
async function fermerBandeauCookies(page) {
  const boutons = [
    'button:has-text("Tout accepter")',
    'button:has-text("Tout refuser")',
    '#tarteaucitronAllDenied2',
    '.fr-consent-banner button:has-text("Refuser")',
  ];
  for (const sel of boutons) {
    const b = page.locator(sel).first();
    if (await b.isVisible({ timeout: 1200 }).catch(() => false)) {
      await b.click().catch(() => {});
      await page.waitForTimeout(500);
      return true;
    }
  }
  return false;
}

// Les liens des annonces d'une page de resultats, et l'adresse de la page
// suivante. On suit le lien « Suivant » rendu par le serveur plutot que de
// fabriquer /page/N/ : les filtres du site vivent dans le chemin de l'URL, et
// les recopier a la main casserait la recherche.
async function lirePageResultats(page) {
  return page.evaluate(() => {
    const liens = [...document.querySelectorAll('.fr-card--offer h3.fr-card__title a[href]')]
      .map((a) => a.href.split('?')[0]);
    const suivant = document.querySelector('a.fr-pagination__link--next[href]');
    const derniere = document.querySelector('a.fr-pagination__link--last[href]');
    const total = document.querySelector('.actions .number');
    return {
      liens: [...new Set(liens)],
      suivant: suivant ? suivant.href : null,
      // Le texte du lien est « Dernière page », pas un numero : c'est son
      // parametre ?page= qui porte le compte. Sans cela le journal annoncait
      // « sur Derniere page page(s) ».
      derniere: (() => {
        if (!derniere) return '';
        const m = (derniere.getAttribute('href') || '').match(/[?&]page=(\d+)/);
        if (m) return m[1];
        const n = (derniere.textContent || '').trim();
        return /^\d+$/.test(n) ? n : '';
      })(),
      total: total ? total.textContent.trim() : '',
    };
  });
}

// La fiche d'une offre. Le corps est lu en textContent et non en innerText :
// la partie « Afficher la suite » est repliee derriere un attribut hidden, et
// c'est souvent la que se trouvent les missions detaillees.
async function lireOffre(page) {
  return page.evaluate(() => {
    const propre = (s) => String(s || '')
      .replace(/\u00a0/g, ' ')
      .replace(/[ \t]+/g, ' ')
      .replace(/[ \t]*\n[ \t]*/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    const texte = (sel) => { const el = document.querySelector(sel); return el ? propre(el.textContent) : ''; };

    // Les informations de l'en-tete portent chacune un libelle lu par les
    // lecteurs d'ecran : c'est le repere le plus stable de la page. Les <br>
    // separent l'employeur de son ministere de rattachement ; sans eux, les
    // deux noms se retrouvent colles en une seule chaine illisible.
    const entete = {};
    document.querySelectorAll('.strate-hero-offer ul.fr-grid-row > li').forEach((li) => {
      const lab = li.querySelector('.sr-only');
      if (!lab) return;
      const cle = propre(lab.textContent).replace(/\s*:\s*$/, '').toLowerCase();
      const clone = li.cloneNode(true);
      clone.querySelectorAll('.sr-only').forEach((e) => e.remove());
      clone.querySelectorAll('br').forEach((b) => b.replaceWith('\n'));
      entete[cle] = propre(clone.textContent);
    });

    // Le tableau des caracteristiques : chaque cellule est un intitule en gras
    // suivi de sa valeur.
    const table = {};
    document.querySelectorAll('ul.table li.table-cell').forEach((li) => {
      const titre = li.querySelector('strong');
      if (!titre) return;
      const clone = li.cloneNode(true);
      clone.querySelectorAll('strong').forEach((e) => e.remove());
      table[propre(titre.textContent).toLowerCase().replace(/\u2019/g, "'")] = propre(clone.textContent);
    });

    // La remuneration est affichee sur deux lignes, une par statut, chacune
    // precedee de son intitule. Lues en bloc, elles donnaient une bouillie du
    // genre « contractuels Non renseignee fonctionnaires Non renseignee ».
    let remuneration = '';
    const bloc = document.querySelector('li.table-cell .salaire');
    if (bloc) {
      const lignes = propre(bloc.textContent).split('\n').map((l) => l.trim()).filter(Boolean);
      const paires = [];
      for (let i = 0; i < lignes.length; i++) {
        const m = lignes[i].match(/fourchette indicative pour les ([a-zA-Zé]+)/i);
        if (m && lignes[i + 1]) paires.push({ statut: m[1].toLowerCase(), valeur: lignes[i + 1] });
      }
      const renseignees = paires.filter((x) => !/^non renseign/i.test(x.valeur));
      remuneration = renseignees.length
        ? renseignees.map((x) => x.statut + ' : ' + x.valeur).join(' ; ')
        : (paires.length ? 'Non renseignee' : '');
    }

    // Les accordeons « A propos de l'offre » portent les conditions
    // particulieres : habilitation, nationalite, avantages. C'est decisif pour
    // le scoring, et ce n'est pas dans le corps de l'annonce.
    const aPropos = [...document.querySelectorAll('.strate-accordions .fr-accordion')]
      .map((sec) => {
        const t = sec.querySelector('.fr-accordion__btn');
        const c = sec.querySelector('.fr-collapse');
        return t && c ? propre(t.textContent) + ' : ' + propre(c.textContent) : '';
      })
      .filter(Boolean);

    // Le corps de l'annonce, sans les boutons « Afficher la suite » : ce sont
    // des commandes d'interface, pas du texte d'offre, et l'IA les lisait comme
    // une phrase de l'employeur.
    let description = '';
    const corps = document.querySelector('.col-left.rte');
    if (corps) {
      const clone = corps.cloneNode(true);
      clone.querySelectorAll('button, .text-clamp--cta').forEach((e) => e.remove());
      description = propre(clone.textContent);
    }

    // Deux facons de postuler : un lien vers le site de l'employeur ou une
    // adresse e-mail (balise <a>), ou le formulaire du portail lui-meme
    // (bouton #btn-postuler, qui ouvre la fenetre de connexion).
    const lienA = document.querySelector('.buttons-wrapper a.fr-btn[href]');
    const boutonPortail = document.querySelector('#btn-postuler');
    const lienPostuler = lienA ? lienA.getAttribute('href') : (boutonPortail ? 'portail' : '');
    const limite = texte('.buttons-wrapper p.fr-text--sm');
    const main = document.querySelector('main[data-reference]');

    return {
      reference: main ? main.getAttribute('data-reference') : '',
      nom: texte('h1'),
      employeur: (entete['employeur'] || '').split('\n')[0],
      service: (entete['employeur'] || '').split('\n').slice(1).join(' - '),
      versant: entete['fonction publique'] || '',
      lieu: entete['localisation'] || '',
      domaine: propre((document.querySelector('a.fr-tag') || {}).textContent || '').replace(/^Domaine\s*:?\s*/i, ''),
      nature: table["nature de l'emploi"] || '',
      experience: table['experience souhaitee'] || table['expérience souhaitée'] || '',
      remuneration,
      categorie: table['categorie'] || table['catégorie'] || '',
      management: table['management'] || '',
      teletravail: table['teletravail possible'] || table['télétravail possible'] || '',
      dateLimite: limite.replace(/^.*?candidature\s*:\s*/i, '').trim(),
      description: [description, aPropos.join('\n')].filter(Boolean).join('\n\n'),
      lienPostuler,
    };
  });
}

// Ou part reellement la candidature : une adresse e-mail dediee, le site de
// l'employeur, ou rien du tout. Le suivi doit le dire, sinon « a faire a la
// main » n'apprend rien.
function canalCandidature(lien) {
  const l = String(lien || '').trim();
  if (/^mailto:/i.test(l)) {
    const adresse = decodeURIComponent(l.replace(/^mailto:/i, '').split('?')[0]);
    return { libelle: 'A faire a la main (mail a ' + adresse + ')', destination: adresse };
  }
  if (/^https?:/i.test(l)) {
    let hote = '';
    try { hote = new URL(l).hostname.replace(/^www\./, ''); } catch (_) { hote = ''; }
    return { libelle: 'A faire a la main (' + (hote || 'site employeur') + ')', destination: l };
  }
  // Le bouton « Postuler » du portail : la candidature se fait sur
  // choisirleservicepublic.gouv.fr, avec un compte et un dossier a deposer.
  if (l === 'portail') {
    return { libelle: 'A faire a la main (compte Choisir le service public)', destination: '' };
  }
  return { libelle: 'A faire a la main (voir la fiche)', destination: '' };
}

// ══════════════════════════ Programme principal ══════════════════════════════
(async () => {
  logTitre('APOST : Choisir le service public');
  if (!URLS.length) {
    logErr("Aucune URL de recherche : ouvre les Reglages > Plateformes et colle l'adresse de ta recherche filtree.");
    return;
  }
  if (!fs.existsSync(REGLES_PATH)) {
    logErr('Regles.txt introuvable : Reglages > Profil et fichiers.');
    return;
  }
  const regles = noyau.lireRegles(REGLES_PATH);

  // La barre « mot-cle » du site filtre sans rien ecrire dans l'adresse : une
  // URL sans segment /filtres/ ramene donc les 60 000 offres du portail, tous
  // metiers confondus. Mieux vaut le dire avant de partir que de laisser le
  // robot analyser des postes d'aide-soignant pendant une heure.
  for (const u of URLS) {
    if (!/\/nos-offres\/filtres\//.test(u)) {
      logWarn("Recherche non filtree : " + u.slice(0, 90));
      logWarn("  Sur le site, utilise les filtres (Domaine, Localisation, Categorie...) puis copie l'adresse : elle doit contenir « /nos-offres/filtres/... ». La barre de mots-cles, elle, ne s'inscrit pas dans l'adresse.");
    }
  }

  await sleep(1500);

  const optionsEdge = {
    headless: false, channel: 'msedge',
    args: ['--disable-blink-features=AutomationControlled', '--start-maximized', '--no-first-run'],
    ignoreDefaultArgs: ['--enable-automation'],
    viewport: null, locale: 'fr-FR', timezoneId: 'Europe/Paris',
    storageState: AUTH_PATH,
  };
  const context = await noyau.lancerContextePersistant(chromium, optionsEdge, null, log);
  let page = context.pages()[0] || await context.newPage();

  const { connus, maxId } = lireCsvExistant();
  let nextId = maxId;
  let analysees = 0, ignorees = 0, retenues = 0, sousSeuil = 0, echecs = 0;
  const vuesCePassage = new Set();
  const prog = noyau.creerProgression({ log, logTitre, logDetail });

  try {
    for (let r = 0; r < URLS.length && analysees < MAX_OFFRES; r++) {
      if (URLS.length > 1) logTitre(`\n── Recherche ${r + 1}/${URLS.length}`);
      let urlPage = URLS[r];
      let numPage = 1;

      while (urlPage && numPage <= MAX_PAGES && analysees < MAX_OFFRES) {
        log(`\n${C.cyan}Page ${numPage}${C.reset} : ${urlPage.slice(0, 100)}`);
        // Une page qui ne s'ouvre pas arretait le passage entier. Elle arrete
        // maintenant cette recherche-la, et les suivantes ont lieu.
        const ouverte = await page.goto(urlPage, { waitUntil: 'domcontentloaded', timeout: 45000 })
          .then(() => true).catch(() => false);
        if (!ouverte) { logWarn(`  Page ${numPage} introuvable : recherche interrompue.`); break; }
        await page.waitForTimeout(2000);
        if (numPage === 1) await fermerBandeauCookies(page);

        const resultats = await lirePageResultats(page);
        if (numPage === 1 && resultats.total) {
          log(`  ${resultats.total} offre(s) pour cette recherche` + (resultats.derniere ? `, sur ${resultats.derniere} page(s).` : '.'));
        }
        if (!resultats.liens.length) {
          logWarn("  Aucune offre lue sur cette page : la recherche ne renvoie peut-etre plus rien.");
          break;
        }
        log(`  ${resultats.liens.length} offre(s) sur cette page.`);
        // Le reste a faire s'allonge page apres page, dans la limite du plafond
        // du passage ; « partiel » tant qu'une page ou une recherche peut suivre.
        const nouvelles = new Set(resultats.liens.filter((l) => !connus.has(l) && !vuesCePassage.has(l))).size;
        prog.prevoir(Math.min(nouvelles, Math.max(0, MAX_OFFRES - prog.prevues)), {
          partiel: !!resultats.suivant || r < URLS.length - 1,
        });

        for (const lien of resultats.liens) {
          if (analysees >= MAX_OFFRES) break;
          if (connus.has(lien) || vuesCePassage.has(lien)) { ignorees++; continue; }
          vuesCePassage.add(lien);
          page = await noyau.pageVivante(page);
          prog.suivante(lien);

          const onglet = await context.newPage();
          try {
            await onglet.goto(lien, { waitUntil: 'domcontentloaded', timeout: 30000 });
            await onglet.waitForTimeout(1200);
            const info = await lireOffre(onglet);

            if (!info.nom || (info.description || '').length < 120) {
              logWarn('Fiche illisible, offre ignoree : ' + lien.slice(0, 80));
              echecs++;
              continue;
            }

            nextId++;
            analysees++;
            log(`\n  ${C.gras}« ${info.nom} »${C.reset} — ${info.employeur || 'employeur ?'} ${C.gris}(${info.lieu || 'lieu ?'} · ${info.categorie || 'categorie ?'})${C.reset}`);
            log('  Analyse IA…');

            const res = await scorerOffre(info, regles);
            const score = Number(res.score) || 0;
            const lettre = String(res.lettre_motivation || '').trim();
            const canal = canalCandidature(info.lienPostuler);

            log(`  Score : ${couleurScore(score)} — ${res.decision || ''}`);
            if (res.justification) log(`  ${C.gris}${String(res.justification).slice(0, 300)}${C.reset}`);

            const ligne = {
              Source: 'Service Public',
              ID_offre: nextId,
              'Lien offre': lien,
              date_scrap: formatDateHeure(),
              TJM: info.remuneration || '',
              lieu: info.lieu,
              duree: info.nature,
              nom: info.nom,
              Employeur: info.employeur,
              score,
              justification: res.justification || '',
              lettre_motivation: lettre,
              etat_traitement: 'Traitee',
              candidature: '',
            };

            if (score < SEUIL) {
              log(`  ${C.gris}Sous le seuil (${SEUIL}) — offre enregistree, sans lettre.${C.reset}`);
              ligne.etat_traitement = 'Sous le seuil';
              ligne.candidature = 'Non';
              sousSeuil++;
            } else {
              // Ce robot ne postule pas : chaque administration a son propre
              // formulaire, et beaucoup demandent un envoi par e-mail avec des
              // pieces nommees a leur facon. On prepare tout, l'envoi est a toi.
              retenues++;
              logOk(`Au-dessus du seuil (${SEUIL}) : a candidater.`);
              log(`  ${C.gras}Candidature : ${canal.libelle}${C.reset}`);
              if (canal.destination) log(`  ${C.gris}→ ${canal.destination.slice(0, 120)}${C.reset}`);
              if (info.dateLimite) log(`  ${C.jaune}Date limite : ${info.dateLimite}${C.reset}`);
              if (lettre) {
                log('  Lettre de motivation prete a copier :');
                log(noyau.resumeLettre(lettre));
              }
              ligne.etat_traitement = info.dateLimite ? 'A candidater (limite ' + info.dateLimite + ')' : 'A candidater';
              ligne.candidature = canal.libelle;
            }

            ajouterCsv(ligne);
            connus.add(lien);
          } catch (err) {
            logErr('Erreur sur cette offre : ' + String(err.message).slice(0, 140));
            echecs++;
          } finally {
            await onglet.close().catch(() => {});
            await sleep(1200 + Math.random() * 900);
          }
        }

        urlPage = resultats.suivant;
        numPage++;
        if (urlPage && analysees < MAX_OFFRES) await sleep(1200);
      }

      if (analysees >= MAX_OFFRES) {
        logWarn(`\nPlafond du passage atteint (${MAX_OFFRES} offres). Les suivantes seront traitees au prochain lancement : les offres deja enregistrees sont sautees.`);
      }
    }

    logTitre('\n────────── Bilan Service Public ──────────');
    prog.bilan();
    log(`Offres analysees   : ${analysees}`);
    log(`Deja connues       : ${ignorees}`);
    log(`Sous le seuil      : ${sousSeuil}`);
    log(`A candidater       : ${C.vert}${C.gras}${retenues}${C.reset}`);
    log(`Echecs             : ${echecs ? C.rouge : ''}${echecs}`);
    log('Ce robot ne postule jamais : les offres retenues sont marquees « a candidater » dans le suivi.');
    noyau.bilanSelecteurs(logWarn);
    log(`Resultats dans ${CSV_PATH}`);
  } catch (err) {
    logErr('Erreur pendant le script : ' + err.message);
    process.exitCode = 1;   // sinon un passage coupe en route s'affichait « OK »
  } finally {
    noyau.cloturerCsv(CSV_PATH, log);
    // Ce robot ne se connecte a rien : il n'y a pas de preuve a exiger. Le refus
    // d'ecrire un etat vide suffit a ne jamais effacer ce qui existe.
    await noyau.sauvegarderSession(context, AUTH_PATH, { log, logWarn, nom: 'Cookies Service Public' });
    await context.close().catch(() => {});
    log('Navigateur ferme.');
  }
})();
