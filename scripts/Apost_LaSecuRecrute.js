// ─────────────────────────────────────────────────────────────────────────────
//  APOST : La Sécu Recrute (lasecurecrute.fr)
//  1. Ouvre l'URL de recherche (configurable dans le launcher)
//  2. Clique « Voir plus d'offres » jusqu'à tout charger (avec plafond)
//  3. Score chaque offre avec l'IA selon Regles.txt (salaire inclus)
//  4. S'il y a un bouton « Postuler » : remplit le formulaire de candidature
//     avec l'IA (identité, lettre, questions) et envoie
//  5. Sinon : marqué « À faire manuellement (site externe) » comme WTTJ
//  6. Met à jour output/Suivi.csv à chaque offre
// ─────────────────────────────────────────────────────────────────────────────
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const { chargerConfig, ROOT } = require('../config/config-loader');
const noyau = require('../config/noyau');
const cvCible = require('../config/cv-cible');

const CONFIG = chargerConfig();
const AUTH_PATH   = path.join(ROOT, 'config', 'auth-lasecu.json'); // cookies (bandeau accepté…)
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

const LS = CONFIG.lasecu || {};
// Jusqu'a trois recherches enregistrees, parcourues dans le meme passage.
const URLS            = noyau.urlsPlateforme(CONFIG, 'lasecu', 'La Secu Recrute');
const SCORE_THRESHOLD = Number(LS.scoreThresholdCandidature) || 70;
const MAX_OFFRES      = Number(LS.maxOffres) || 40;


// -- Journal --------------------------------------------------------------
// Mise en forme commune a tous les robots (noyau.creerJournal) : meme
// horodatage, meme etiquette de robot, memes niveaux. Deux terminaux ouverts
// cote a cote se relisent enfin de la meme facon, et les avertissements
// partent sur stderr au lieu de se noyer dans le flot ordinaire.
const C = noyau.COULEURS;
const { log, logOk, logWarn, logErr, logTitre, logDetail } = noyau.creerJournal('LaSecu');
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

// ── Identité candidat (depuis Regles.txt + config) ───────────────────────────

// Identite du candidat, lue dans Regles.txt puis complelee par config.json.
// Aucune valeur en dur : le projet doit fonctionner pour tout utilisateur.
function extraireNomDepuisCv(texte) {
  const t = String(texte || '');
  const libelles = [
    /^[\s>*#=-]*cv\s+de\s+r[ee\u00e9]f[ee\u00e9]rence\s*[:\-\u2013\u2014]\s*(.+)$/im,
    /^[\s>*#=-]*(?:nom\s+et\s+pr[e\u00e9]nom|pr[e\u00e9]nom\s+et\s+nom|nom\s+du\s+candidat|identit[e\u00e9])\s*[:\-\u2013\u2014]\s*(.+)$/im,
    /^[\s>*#=-]*nom\s*[:\-\u2013\u2014]\s*(.+)$/im,
  ];
  for (const re of libelles) {
    const m = t.match(re);
    if (!m) continue;
    const c = m[1].trim().replace(/[=_*\-\u2013\u2014]+$/, '').trim();
    if (c && !/[@\d]/.test(c) && c.split(/\s+/).length <= 5) return c.replace(/\s{2,}/g, ' ');
  }
  // A defaut : premiere ligne qui ressemble a un nom propre
  for (const ligne of t.split(/\r?\n/).slice(0, 80)) {
    const l = ligne.trim().replace(/^[-=*\u2013\u2014\s]+/, '').trim();
    if (l.length < 4 || l.length > 45) continue;
    if (/[@\d:;|]/.test(l)) continue;
    if (/^(cv|curriculum|profil|contact|r[e\u00e8]gles?|bar[e\u00e8]me|objectif|informations?|exp[e\u00e9]rience|comp[e\u00e9]tences?|formation)/i.test(l)) continue;
    const mots = l.split(/\s+/);
    if (mots.length >= 2 && mots.length <= 4 && mots.filter((m) => /^[A-Z\u00c0-\u00de]/.test(m)).length >= 2) {
      return l.replace(/\s{2,}/g, ' ');
    }
  }
  return '';
}

function infosCandidat() {
  let regles = '';
  try { regles = noyau.lireRegles(REGLES_PATH); } catch {}
  const tel = ((CONFIG.linkedin && CONFIG.linkedin.telephone) || (regles.match(/0[1-9](?:[ .]?\d{2}){4}/) || [])[0] || '').trim();
  const mail = ((CONFIG.gmail && CONFIG.gmail.email) || (regles.match(/[\w.+-]+@[\w-]+\.[\w.]+/) || [])[0] || '').trim();
  const complet = extraireNomDepuisCv(regles);
  const morceaux = complet ? complet.split(/\s+/) : [];
  const prenom = morceaux[0] || '';
  const nom = morceaux.slice(1).join(' ');
  // \u00ab Localisation \u00bb et \u00ab Region \u00bb decrivent la mobilite recherchee, pas le
  // domicile : les prendre pour une ville ecrivait \u00ab 75 - Mobile Ile de France \u00bb
  // dans le champ Ville d'une vraie candidature. Seul un libelle explicite est
  // accepte, et une ligne qui parle de mobilite est rejetee.
  const champ = (motif) => {
    const m = regles.match(new RegExp('^[\\s>*#=-]*(?:' + motif + ')\\s*[:\\-\u2013\u2014]\\s*(.+)$', 'im'));
    if (!m) return '';
    const v = m[1].trim().replace(/\s{2,}/g, ' ');
    return /mobile|mobilit|r[\u00e9e]gion|d[\u00e9e]partement|toute la france/i.test(v) ? '' : v;
  };
  const ville = champ('ville|commune');
  const rue = champ('rue|adresse postale|adresse du domicile');
  const cpBrut = champ('code postal|cp');
  const codePostal = /^\d{5}$/.test(cpBrut) ? cpBrut : '';
  return { complet, prenom, nom, tel, mail, ville, rue, codePostal };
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

// ══════════════════════════ IA : scoring + questions ═════════════════════════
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
  return `Tu es un expert en recrutement IT, rigoureux et exigeant.
Voici les règles de calcul du score de concordance (salaire compris) et le CV de référence du candidat :

${regles}

---
Voici l'offre à évaluer :
Titre : ${info.nom}
Employeur : ${info.employeur || 'non précisé'}
Lieu : ${info.lieu || 'non précisé'}
Contrat / durée : ${info.duree || 'non précisé'}
Salaire : ${info.tjm || 'non précisé'}
Description complète :
${info.description}

---
Applique STRICTEMENT le barème ci-dessus (y compris les exclusions automatiques et les règles de salaire).
Réponds UNIQUEMENT avec un objet JSON valide (rien d'autre), de la forme exacte :
{
  "score": <entier entre 0 et 100>,
  "decision": "<court label, ex: 'Ça se tente' ou 'Déconseillé'>",
  "justification": "<2 à 4 phrases expliquant le score selon le barème, salaire inclus si l'offre le précise>",
  "lettre_motivation": "<UNIQUEMENT si score >= ${SCORE_THRESHOLD} : une lettre de motivation courte (100-150 mots), en français, qui sonne comme écrite par un vrai humain pressé et sincère, PAS comme une lettre générée par IA. INTERDICTION ABSOLUE D'INVENTER : n'affirme aucun diplôme, certification, formation, titre, année d'expérience, employeur, outil ni chiffre qui ne figure pas EXPLICITEMENT dans le CV ci-dessus ; appuie-toi UNIQUEMENT sur des faits réellement présents dans le CV. Dans le doute, reste vague plutôt que d'inventer. INTERDICTIONS de style : jamais 'Votre recherche de X résonne/correspond à mon parcours', jamais 'Je serais ravi d'échanger sur la manière dont mon expertise pourrait contribuer', pas de 'profil hybride', 'vision technique et stratégique', 'approche pragmatique'. Commence par un fait concret et spécifique lié à CETTE offre, 2-3 courts paragraphes séparés par \\n\\n, fin simple et directe. Pas de tirets cadratins. Sinon (score < ${SCORE_THRESHOLD}) chaîne vide.>"
}`;
}
async function scorerOffre(info) {
  const texte = await appelIATexte(construirePromptScoring(info));
  return parseJsonSouple(texte);
}

// Seconde chance quand le scoring a rendu un score mais pas de lettre. On ne
// redemande QUE la lettre : debarrasse du bareme, du JSON a plusieurs champs
// et des exclusions, le modele s'en sort la ou la reponse complete l'avait
// laisse tomber.
async function redemanderLettre(info) {
  const prompt = `Voici le CV et les regles du candidat :

${noyau.lireRegles(REGLES_PATH)}

---
Offre retenue :
Titre : ${info.nom}
Employeur : ${info.employeur || 'non précisé'}
Lieu : ${info.lieu || 'non précisé'}
Contrat : ${info.duree || 'non précisé'}
Rémunération : ${info.tjm || 'non précisée'}

${String(info.description || '').slice(0, 4000)}

---
Écris UNIQUEMENT la lettre de motivation, 100 à 150 mots, en français, qui sonne comme écrite par un vrai humain pressé et sincère.
INTERDICTION ABSOLUE D'INVENTER : n'affirme aucun diplôme, certification, formation, titre, année d'expérience, employeur, outil ni chiffre absent du CV ci-dessus ; n'utilise QUE des faits réellement présents dans le CV. Dans le doute, reste vague plutôt que d'inventer.
INTERDICTIONS de style : « Votre recherche de X résonne avec mon parcours », « je serais ravi d'échanger », « profil hybride », « vision technique et stratégique », « approche pragmatique ». Pas de tirets cadratins, pas d'objet, pas d'en-tête, pas de signature.
Commence par un fait concret tiré du CV ou de CETTE offre. Deux ou trois paragraphes courts séparés par une ligne vide.

Réponds uniquement par un objet JSON : {"lettre_motivation": "<le texte>"}`;
  try {
    const r = parseJsonSouple(await appelIATexte(prompt));
    return String((r && r.lettre_motivation) || '').trim();
  } catch (e) {
    logWarn(`  Seconde demande de lettre impossible : ${e.message.slice(0, 70)}`);
    return '';
  }
}

// Les deux fonctions ci-dessous deleguent au noyau. Ce qui change :
//  - une seule tentative auparavant ; desormais une reformulation quand la
//    reponse est illisible ou hors liste (c'est le cas qui laissait la question
//    vide, faisait refuser l'envoi et perdait l'offre) ;
//  - plus de repli invente. L'ancien code renvoyait « 5 » en dur sur echec, et
//    ce 5 atterrissait tel quel dans un champ lu par un recruteur.
function contexteCandidat() {
  return "Voici le CV et le profil complet d'un candidat (regles, attentes de "
    + "salaire, disponibilite) :\n\n"
    + noyau.lireRegles(REGLES_PATH);
}

async function repondreQuestionIA(question, numerique = false) {
  return noyau.demanderReponseIA(question, {
    appel: appelIATexte,
    contexte: contexteCandidat(),
    numerique,
    log: logWarn,
  });
}

async function repondreQuestionChoixIA(question, options) {
  const { index, libelle } = await noyau.demanderChoixIA(question, options, {
    appel: appelIATexte,
    contexte: contexteCandidat(),
    log: logWarn,
  });
  return index < 0 ? '' : libelle;
}

// Variante qui rend l'index : evite de reapparier un libelle deja apparie.
async function choisirOptionIA(question, options) {
  return noyau.demanderChoixIA(question, options, {
    appel: appelIATexte,
    contexte: contexteCandidat(),
    log: logWarn,
  });
}

// ══════════════════════════ Bandeau cookies + clics robustes ═════════════════
async function fermerBandeauCookies(page) {
  for (let essai = 0; essai < 3; essai++) {
    let clique = false;
    for (const sel of [
      'button:has-text("Tout accepter")',
      'button:has-text("Accepter et fermer")',
      'button:has-text("Accepter")',
      '#tarteaucitronPersonalize2, .tarteaucitronAllow, #onetrust-accept-btn-handler, #axeptio_btn_acceptAll',
      'a:has-text("Continuer sans accepter")',
      'button:has-text("Continuer sans accepter")',
    ]) {
      const b = page.locator(sel).first();
      if (await b.count().catch(() => 0)) {
        if ((await b.isVisible().catch(() => false)) &&
            await b.click({ timeout: 3000 }).then(() => true).catch(() => false)) {
          clique = true; log('  Bandeau cookies fermé.'); break;
        }
      }
    }
    if (!clique) {
      clique = await page.evaluate(() => {
        const textes = ['tout accepter', 'accepter et fermer', 'accepter', 'continuer sans accepter'];
        const visite = (racine) => {
          for (const el of racine.querySelectorAll('button, a')) {
            const t = (el.textContent || '').trim().toLowerCase();
            if (textes.some((x) => t === x)) { el.click(); return true; }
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
    if (clique) { await page.waitForTimeout(1000); return true; }
    await page.waitForTimeout(700);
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
async function avecNouvelOnglet(context, action, timeoutMs = 10000) {
  let nouvelle = null;
  const listener = (p) => { if (!nouvelle) nouvelle = p; };
  context.on('page', listener);
  try { await action(); } catch (e) { /* on regarde quand même */ }
  const debut = Date.now();
  while (!nouvelle && Date.now() - debut < timeoutMs) await sleep(300);
  context.off('page', listener);
  if (nouvelle) {
    await nouvelle.waitForLoadState('domcontentloaded').catch(() => {});
    await nouvelle.waitForTimeout(1200);
  }
  return nouvelle;
}

// ══════════════════════════ Liste des offres ═════════════════════════════════
// Seules les offres NOUVELLES comptent dans le plafond : sinon, une fois les 40
// premieres traitees, le robot ne depassait plus jamais la premiere page.
let offresVues = 0;
let dejaTraitee = () => false;
const nouvelles = (liens) => [...new Set(liens)].filter((u) => !dejaTraitee(u));

async function listerUneRecherche(page, base, restant) {
  log(`Ouverture de la recherche : ${base.slice(0, 80)}…`);
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(2500);
  await fermerBandeauCookies(page);

  // Clique « Voir plus d'offres » tant qu'il apparaît (plafond de sécurité)
  for (let i = 0; i < 12; i++) {
    const plus = page.locator('button:has-text("Voir plus d\'offres"), a:has-text("Voir plus d\'offres"), button:has-text("Voir plus"), a:has-text("Voir plus"), button:has-text("Afficher plus")').first();
    if (!(await plus.count().catch(() => 0))) break;
    if (!(await plus.isVisible().catch(() => false))) break;
    const avant = await page.locator('a[href*="/offre"]').count().catch(() => 0);
    log(`  « Voir plus d'offres » (${i + 1})…`);
    const ok = await cliquerRobuste(page, plus, '« Voir plus d\'offres »');
    if (!ok) break;
    await page.waitForTimeout(2200);
    const apres = await page.locator('a[href*="/offre"]').count().catch(() => 0);
    if (apres <= avant) break;              // plus rien ne se charge
    if (nouvelles(await page.$$eval('a[href*="/offre"]', (as) => as.map((a) => a.href.split('?')[0].split('#')[0])).catch(() => [])).length >= restant) break;            // plafond atteint
  }

  // Extraction des liens d'offres (même domaine), dédupliqués
  const liens = await page.$$eval('a[href*="/offre"]', (as) =>
    as.map((a) => a.href.split('?')[0].split('#')[0])
      .filter((h) => /lasecurecrute\.fr\/offre/i.test(h))
  ).catch(() => []);
  offresVues += liens.length;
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
// ══════════════════════════ Lecture d'une offre ══════════════════════════════
// Relevé dans le navigateur sur deux fiches réelles. L'ancienne version lisait
// des expressions régulières sur le texte ENTIER de la page, ce qui produisait
// deux fautes à chaque offre :
//
//   - « \bLieu\b » attrape le mot français « lieu » n'importe où dans la prose.
//     Mesuré : « …le LIEU de travail pour allier bien-être et performance. »
//     partait tel quel dans la colonne lieu du suivi, et « Rémunération » sur
//     l'autre fiche, parce que les deux mots se suivaient dans une légende.
//   - le bas de page liste des offres SIMILAIRES, avec leurs propres organismes
//     et leurs propres villes. Le sigle « CAF DE PARIS » lu sur une fiche de
//     l'UCANSS venait d'une carte de recommandation. Cet employeur-là partait
//     ensuite dans le scoring IA, dans le suivi, et surtout en en-tête de la
//     lettre de motivation : un courrier adressé au mauvais organisme.
//
// Trois sources désormais, de la plus sûre à la plus faible.
function texteDeLOffre(page) {
  return page.evaluate(() => {
    const racine = document.querySelector('main') || document.body;
    const clone = racine.cloneNode(true);
    // Les offres voisines sortent AVANT toute lecture : c'est elles qui
    // contaminaient l'employeur et le lieu.
    clone.querySelectorAll('section.liste-offres, article.carte-offre, nav, footer, header, .sr-only, script, style, [role="dialog"], [class*="tarteaucitron" i]')
      .forEach((e) => e.remove());
    return (clone.innerText || '').replace(/\n{3,}/g, '\n\n').trim();
  }).catch(() => '');
}

async function extraireOffre(page) {
  // 1) Le JSON-LD schema.org de la fiche. C'est ce que le site publie pour
  //    Google : intitulé, organisme RÉEL de l'offre (releve : « CPAM DU
  //    VAL-DE-MARNE » là où le sigle lu dans la page donnait « CAF DE PARIS »),
  //    ville et date. Il a tout intérêt à rester juste.
  const ld = await page.evaluate(() => {
    for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
      let j; try { j = JSON.parse(s.textContent); } catch (_) { continue; }
      for (const o of (Array.isArray(j) ? j : [j])) if (o && o['@type'] === 'JobPosting') return o;
    }
    return null;
  }).catch(() => null);

  // 2) La bande d'informations de la fiche. Chaque ligne porte une classe
  //    d'icône qui dit ce qu'elle contient — bien plus sûr qu'une position ou
  //    qu'un libellé, d'autant que les valeurs y sont affichées SANS étiquette.
  //    On écarte celles des cartes voisines et la légende pour lecteurs d'écran.
  const meta = await page.evaluate(() => {
    const bande = [...document.querySelectorAll('ul.meta, .meta')]
      .find((m) => !m.closest('article.carte-offre') && !m.closest('.sr-only'));
    if (!bande) return {};
    const out = {};
    for (const li of bande.querySelectorAll('li')) {
      const ico = [...li.querySelectorAll('*')]
        .map((e) => String(e.className || '')).find((c) => /\bico-[a-z]+/.test(c));
      const cle = ico ? (ico.match(/\bico-([a-z]+)/) || [])[1] : '';
      const val = (li.textContent || '').replace(/\s+/g, ' ').trim();
      if (cle && val) out[cle] = val;
    }
    return out;
  }).catch(() => ({}));

  // Titre : le premier h1 de la page est l'overlay « Paramètres
  // d'accessibilité » du site, pas l'intitulé du poste.
  let nom = (ld && ld.title) || '';
  if (!nom) {
    const h1s = page.locator('main h1, h1');
    const n = await h1s.count().catch(() => 0);
    for (let i = 0; i < n; i++) {
      const t = ((await h1s.nth(i).innerText({ timeout: 2500 }).catch(() => '')) || '').trim();
      if (t && !/param[èe]tres|accessibilit|cookies?/i.test(t)) { nom = t; break; }
    }
  }

  const adresse = (ld && ld.jobLocation && ld.jobLocation.address) || {};
  const info = {
    nom,
    employeur: ((ld && ld.hiringOrganization && ld.hiringOrganization.name) || '').trim().slice(0, 90),
    lieu: (meta.localisation || [adresse.addressLocality, adresse.addressRegion].filter(Boolean).join(', ')).trim(),
    tjm: (meta.monnaie || '').trim(),
    duree: (meta.fiche || '').trim(),          // ico-fiche porte le type de contrat
    niveau: (meta.contrat || '').trim(),       // ico-contrat porte le NIVEAU, pas le contrat
    teletravail: (meta.teletravail || '').trim(),
    reference: (meta.ref || (ld && ld.identifier && ld.identifier.value) || '').trim(),
    datePubliee: String((ld && ld.datePosted) || '').slice(0, 10),
    description: '',
  };
  info.description = (await texteDeLOffre(page)).slice(0, 9000);

  // 3) Repli IA, pour ce qui manque encore. On lui demande d'EXTRAIRE, pas de
  //    deviner : le texte de l'offre lui est fourni et la consigne autorise
  //    explicitement une réponse vide. Un lieu inventé vaut moins que rien,
  //    puisqu'il sert ensuite au barème d'exclusion géographique.
  const manquants = ['employeur', 'lieu', 'duree'].filter((c) => !info[c]);
  if (manquants.length && info.description.length > 120) {
    const vu = await completerParIA(info, manquants);
    for (const c of manquants) {
      const val = vu && String(vu[c] || '').trim();
      if (!val) continue;
      // La consigne « n'invente rien » ne suffit pas : sur une annonce qui ne
      // nomme aucun organisme, le modele a repondu « Securite sociale », deduit
      // du contexte. On verifie donc que la reponse figure VRAIMENT dans le
      // texte de l'offre. Le modele ne peut plus que remonter ce qui est ecrit.
      if (!figureDansLeTexte(val, info.description)) {
        logWarn(`    ${c} proposé par l'IA mais absent de l'offre (« ${val.slice(0, 40)} ») : écarté.`);
        continue;
      }
      info[c] = val.slice(0, 90);
      log(`    ${c} retrouvé par l'IA : ${info[c]}`);
    }
  }
  return info;
}

// Comparaison tolerante : accents, casse, ponctuation et espaces multiples
// ecartes. « Creteil (94) » doit reconnaitre « CRÉTEIL (94) », sans pour autant
// laisser passer un organisme que la page ne nomme nulle part.
function figureDansLeTexte(valeur, texte) {
  const nettoie = (t) => String(t || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const v = nettoie(valeur);
  if (v.length < 2) return false;
  return nettoie(texte).includes(v);
}

// Demande à l'IA de retrouver dans le texte de l'offre les champs que ni le
// JSON-LD ni la bande d'informations n'ont donnés. Consigne stricte : recopier
// ce qui est écrit, laisser vide sinon.
async function completerParIA(info, champs) {
  const prompt = `Voici le texte d'une offre d'emploi de la Sécurité sociale.

«««
${info.nom}
${info.description.slice(0, 4000)}
»»»

Retrouve UNIQUEMENT les champs suivants, en recopiant ce qui est ÉCRIT dans le texte : ${champs.join(', ')}.
- employeur : l'organisme qui recrute (CPAM, CAF, URSSAF, UCANSS, Carsat…), tel qu'il est nommé.
- lieu : la ville ou le département du poste.
- duree : le type de contrat (CDI, CDD, alternance, stage…) et sa durée si elle est précisée.

Règle absolue : si une information n'est PAS dans le texte, réponds par une chaîne vide pour ce champ. N'invente rien, ne déduis rien, ne complète pas depuis tes connaissances.

Réponds uniquement par un objet JSON : {${champs.map((c) => `"${c}": "<valeur ou chaîne vide>"`).join(', ')}}`;
  try {
    return parseJsonSouple(await appelIATexte(prompt));
  } catch (e) {
    logWarn(`    Repli IA indisponible pour ${champs.join(', ')} : ${e.message.slice(0, 60)}`);
    return null;
  }
}

// Trouve le bouton « Postuler » réellement visible (le 1er élément contenant
// « Postuler » peut être caché : modale, doublon mobile…). Priorité au vrai
// bouton du site (.btn-postuler / lien vers formulaire-de-candidature).
async function trouverBoutonPostuler(page) {
  const cands = page.locator('a.btn-postuler, a[href*="formulaire-de-candidature"], a:has-text("Postuler"), button:has-text("Postuler")');
  const n = await cands.count().catch(() => 0);
  for (let i = 0; i < n; i++) {
    const el = cands.nth(i);
    if (await el.isVisible().catch(() => false)) return el;
  }
  return null;
}

// ══════════════════════════ Lettre de motivation en PDF ═════════════════════
// Le formulaire attend la lettre en FICHIER (comme le CV). On génère un PDF
// mis en page comme un vrai courrier avec pdfkit (déjà installé).
const MOIS_FR = ['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'];
function dateFr(d = new Date()) { return `${d.getDate()} ${MOIS_FR[d.getMonth()]} ${d.getFullYear()}`; }

async function genererLettrePdf(lettre, info) {
  if (!lettre || !lettre.trim()) return null;
  let PDFDocument;
  try { PDFDocument = require('pdfkit'); }
  catch (e) { logWarn('pdfkit introuvable : lettre non générée en PDF.'); return null; }
  const inf = infosCandidat();
  const dossier = path.join(ROOT, 'output');
  if (!fs.existsSync(dossier)) fs.mkdirSync(dossier, { recursive: true });
  const chemin = path.join(dossier, 'Lettre_motivation_LaSecu.pdf');

  await new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margins: { top: 60, bottom: 60, left: 64, right: 64 } });
    const flux = fs.createWriteStream(chemin);
    doc.pipe(flux);
    const largeur = doc.page.width - doc.page.margins.left - doc.page.margins.right;

    // Expéditeur
    doc.font('Helvetica-Bold').fontSize(12).fillColor('#111111').text(inf.complet);
    doc.font('Helvetica').fontSize(10).fillColor('#444444');
    doc.text(inf.ville); doc.text(inf.tel); doc.text(inf.mail);
    // Destinataire (droite)
    doc.moveDown(1.4);
    doc.font('Helvetica').fontSize(10.5).fillColor('#111111')
      .text(`À l'attention du service Recrutement\n${(info.employeur || 'La Sécurité sociale')}`,
        doc.page.margins.left + largeur / 2, doc.y, { width: largeur / 2, align: 'right' });
    // Date (droite)
    doc.moveDown(1.2);
    doc.text(`${inf.ville.split(',')[0]}, le ${dateFr()}`, doc.page.margins.left, doc.y, { width: largeur, align: 'right' });
    // Objet
    doc.moveDown(1.4);
    doc.font('Helvetica-Bold').fontSize(11).text('Objet : ', { continued: true })
      .font('Helvetica').text(`Candidature au poste de ${info.nom || ''}`.trim());
    // Corps
    doc.moveDown(1.2);
    doc.font('Helvetica').fontSize(11).fillColor('#1a1a1a');
    doc.text('Madame, Monsieur,');
    doc.moveDown(0.8);
    const paras = String(lettre).replace(/\r\n/g, '\n').split(/\n\s*\n/)
      .map((p) => p.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean);
    paras.forEach((p) => { doc.text(p, { align: 'justify', lineGap: 3 }); doc.moveDown(0.7); });
    doc.moveDown(0.3);
    doc.text('Je vous prie d\'agréer, Madame, Monsieur, l\'expression de mes salutations distinguées.', { align: 'justify' });
    doc.moveDown(1.6);
    doc.font('Helvetica-Bold').fontSize(11).text(inf.complet, doc.page.margins.left, doc.y, { width: largeur, align: 'right' });
    doc.end();
    flux.on('finish', resolve);
    flux.on('error', reject);
  }).catch((e) => { logWarn(`PDF lettre : ${e.message}`); });

  return fs.existsSync(chemin) ? chemin : null;
}

// ══════════════════════════ Formulaire de candidature (IA) ═══════════════════
// Coche UNE case (gère les cases stylisées : check forcé → label → clic JS).
async function cocherCase(pageCand, c, lib) {
  let ok = await c.check({ force: true, timeout: 2500 }).then(() => true).catch(() => false);
  if (!ok) {
    const id = await c.getAttribute('id').catch(() => null);
    if (id) ok = await pageCand.locator(`label[for="${id}"]`).first()
      .click({ force: true, timeout: 2500 }).then(() => true).catch(() => false);
  }
  if (!ok) {
    ok = await c.evaluate((el) => {
      const l = el.closest('label') || document.querySelector(`label[for="${el.id}"]`);
      (l || el).click();
      if (!el.checked) { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); }
      return el.checked;
    }).catch(() => false);
  }
  const coche = await c.isChecked().catch(() => false);
  if (coche) log(`    ☑ « ${(lib || '(sans libellé)').slice(0, 70)} »`);
  else logWarn(`Case impossible à cocher : « ${(lib || '(sans libellé)').slice(0, 70)} »`);
  return coche;
}

// Le « Questionnaire » du formulaire utilise des GROUPES de cases à cocher /
// boutons radio comme questions à choix (niveau d'études, expérience,
// disponibilité, permis…). Il faut donc choisir UNE réponse par question -
// jamais tout cocher. Les consentements (« Gestion de vos données ») sont des
// listes déroulantes où il faut sélectionner « J'accepte ».
async function remplirChoixEtConsentements(pageCand) {
  // ── Inventaire des cases/radios avec leur question et leur libellé ──
  const inventaire = await pageCand.evaluate(() => {
    const question = (el) => {
      let n = el;
      for (let up = 0; up < 7 && n; up++) {
        n = n.parentElement;
        if (!n) break;
        const cand = Array.from(n.querySelectorAll('legend, label, p, h2, h3, h4, span'))
          .map((x) => (x.textContent || '').trim())
          .find((t) => /\?\s*$/.test(t) && t.length > 8 && t.length < 180);
        if (cand) return cand;
      }
      return '';
    };
    // Le formulaire TalentLink n'utilise ni id ni <label> sur ses cases : le
    // texte vit dans un <span> designe par aria-labelledby. Sans ces deux
    // premieres pistes, tous les libelles revenaient vides.
    const libelle = (el) => {
      const propre = (t) => String(t || '').replace(/\s+/g, ' ').trim();
      const par = el.getAttribute('aria-labelledby');
      if (par) {
        const t = par.split(/\s+/).map((id) => {
          const n = document.getElementById(id);
          return n ? n.textContent : '';
        }).join(' ');
        if (propre(t)) return propre(t);
      }
      const al = el.getAttribute('aria-label');
      if (propre(al)) return propre(al);
      if (el.id) { const l = document.querySelector(`label[for="${el.id}"]`); if (l) return propre(l.textContent); }
      const l = el.closest('label'); if (l) return propre(l.textContent);
      // Le voisin porte souvent le texte, que ce soit un <label> ou un <span>.
      for (let sib = el.nextElementSibling, n = 0; sib && n < 3; sib = sib.nextElementSibling, n++) {
        if (propre(sib.textContent)) return propre(sib.textContent);
      }
      const enveloppe = el.parentElement;
      if (enveloppe) {
        const t = enveloppe.querySelector('.choice-input-label, .radio-inline-label, .checkbox-inline-label');
        if (t && propre(t.textContent)) return propre(t.textContent);
      }
      return '';
    };
    const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 || r.height > 0 || el.offsetParent !== null || getComputedStyle(el).display === 'none'; };
    const cases = Array.from(document.querySelectorAll('input[type="checkbox"]'))
      .map((el, i) => ({ i, name: el.name || '', checked: el.checked, label: libelle(el), question: question(el), ok: visible(el) }))
      .filter((x) => x.ok);
    const radios = Array.from(document.querySelectorAll('input[type="radio"]'))
      .map((el, i) => ({ i, name: el.name || '', checked: el.checked, label: libelle(el), question: question(el), ok: visible(el) }))
      .filter((x) => x.ok);
    return { cases, radios };
  }).catch(() => ({ cases: [], radios: [] }));

  // Chaque question est résolue par l'IA à partir du CV / Regles.txt -
  // AUCUNE réponse en dur : si le CV change, les réponses suivent.
  // Retourne -1 quand la reponse est indeterminee. Se rabattre sur la premiere
  // option cochait « sans diplome » ou « premiere experience » et envoyait donc
  // une declaration fausse a l'employeur : mieux vaut laisser la question vide
  // et le dire.
  // L'appariement vit dans le noyau : accents et casse neutralises, « Bac +5 »
  // reconnu comme « Bac+5 », reponse par numero acceptee, recouvrement de mots
  // en dernier ressort. L'ancienne version comparait les quinze premiers
  // caracteres, ce qui confondait « Bac+2 » et « Bac+3 ».
  // Retourne -1 quand la reponse reste indeterminee : se rabattre sur la
  // premiere option cochait « sans diplome » et envoyait une declaration fausse.
  const choisirOption = async (q, libelles) => {
    const utilisables = libelles.filter((l) => l && l !== '(option)');
    if (!utilisables.length) {
      logWarn(`Libelles illisibles pour « ${String(q).slice(0, 50)} » : question laissee vide.`);
      return -1;
    }
    const { index } = await choisirOptionIA(q || 'Choisis la meilleure option pour ce candidat', libelles);
    if (index < 0) {
      logWarn(`Question « ${String(q).slice(0, 50)} » laissee vide : l'IA n'a pas su trancher.`);
    }
    return index;
  };

  // ── Groupes de CASES À COCHER par question ──
  const groupesCases = new Map();
  for (const c of inventaire.cases) {
    const cle = c.question || c.name || `solo-${c.i}`;
    if (!groupesCases.has(cle)) groupesCases.set(cle, []);
    groupesCases.get(cle).push(c);
  }
  const toutesCases = pageCand.locator('input[type="checkbox"]');
  for (const [cle, groupe] of groupesCases) {
    if (groupe.some((c) => c.checked)) continue;
    if (groupe.length === 1) {
      // Case isolée = consentement / attestation → on coche.
      await cocherCase(pageCand, toutesCases.nth(groupe[0].i), groupe[0].label || cle);
    } else {
      // Question à choix → UNE seule réponse.
      const libelles = groupe.map((c) => c.label || '(option)');
      log(`    Question « ${cle.slice(0, 60)} »`);
      const idx = await choisirOption(cle, libelles);
      if (idx < 0) continue;
      await cocherCase(pageCand, toutesCases.nth(groupe[idx].i), libelles[idx]);
    }
  }

  // ── Groupes de RADIOS par name/question ──
  const groupesRadios = new Map();
  for (const r of inventaire.radios) {
    const cle = r.name || r.question || `solo-${r.i}`;
    if (!groupesRadios.has(cle)) groupesRadios.set(cle, []);
    groupesRadios.get(cle).push(r);
  }
  const tousRadios = pageCand.locator('input[type="radio"]');
  for (const [cle, groupe] of groupesRadios) {
    if (groupe.some((r) => r.checked)) continue;
    const q = groupe[0].question || cle;
    const libelles = groupe.map((r) => r.label || '(option)');
    log(`    Question « ${q.slice(0, 60)} »`);
    const idx = await choisirOption(q, libelles);
    if (idx < 0) continue;
    await cocherCase(pageCand, tousRadios.nth(groupe[idx].i), libelles[idx]);
  }

  // ── LISTES DÉROULANTES : consentements (« J'accepte ») et questions ──
  const PLACEHOLDER = /^(--|\s*$|choisir|s[ée]lectionner|veuillez)/i;
  const selects = pageCand.locator('select');
  const nS = await selects.count().catch(() => 0);
  for (let i = 0; i < nS; i++) {
    const sel = selects.nth(i);

    if (!(await sel.isVisible().catch(() => false))) continue;
    const options = (await sel.locator('option').allInnerTexts().catch(() => [])).map((o) => o.trim());
    if (!options.length) continue;
    // Texte de l'option actuellement sélectionnée
    const texteActuel = await sel.evaluate((el) => (el.selectedOptions[0] || {}).textContent || '').catch(() => '');
    if (texteActuel.trim() && !PLACEHOLDER.test(texteActuel.trim())) continue; // déjà répondu
    const optionsReelles = options.filter((o) => o && !PLACEHOLDER.test(o));
    if (!optionsReelles.length) continue;

    // Libellé : label[for], sinon texte du bloc parent (lien de consentement…)
    const id = await sel.getAttribute('id').catch(() => null);
    let libelle = id ? (await pageCand.locator(`label[for="${id}"]`).first().innerText({ timeout: 1500 }).catch(() => '')).trim() : '';
    if (!libelle) {
      libelle = (await sel.evaluate((el) => {
        const bloc = el.closest('div, fieldset, section');
        if (!bloc) return '';
        const t = Array.from(bloc.querySelectorAll('a, label, legend, p'))
          .map((x) => (x.textContent || '').trim()).find((t2) => t2.length > 10);
        return t || '';
      }).catch(() => '')).trim();
    }

    let choix;
    const optAccepte = optionsReelles.find((o) => /j'?accepte|oui/i.test(o));
    if (optAccepte && (/consent|accord|donn[ée]es|rgpd|conservation/i.test(libelle) || optionsReelles.length <= 2)) {
      choix = optAccepte; // consentement → J'accepte
    } else {
      choix = await repondreQuestionChoixIA(libelle || 'Choisis la meilleure option', optionsReelles);
    }
    // Reponse indeterminee : on laisse la liste sur son placeholder plutot que
    // de tenter selectOption('') qui echoue en silence et laisse croire que la
    // question est traitee.
    if (!choix) {
      logWarn(`Liste « ${(libelle || 'select').slice(0, 45)} » laissée telle quelle : l'IA n'a pas su trancher.`);
      continue;
    }
    const ok = await sel.selectOption({ label: choix }).then(() => true).catch(() => false);
    if (!ok) {
      const idxOpt = options.findIndex((o) => o === choix);
      if (idxOpt >= 0) await sel.selectOption({ index: idxOpt }).catch(() => {});
      else logWarn(`Liste « ${(libelle || 'select').slice(0, 45)} » : « ${String(choix).slice(0, 30)} » introuvable parmi les options.`);
    }
    await sel.evaluate((el) => el.dispatchEvent(new Event('change', { bubbles: true }))).catch(() => {});
    log(`    Liste « ${(libelle || 'select').slice(0, 55)} » → ${String(choix).slice(0, 40)}`);
  }
}

// Remplissage des champs texte. Extrait en fonction pour pouvoir etre
// REJOUE : repondre « Oui » a « Avez-vous un diplome ? » fait apparaitre
// des champs qui n'existaient pas au premier passage. Tant que cette etape
// ne tournait qu'une fois, avant les questions a choix, ces champs
// conditionnels restaient vides et le site refusait l'envoi
// (« Veuillez selectionner-- »), sans jamais dire lequel manquait.
// Champs d'adresse deja signales pour l'offre en cours : le formulaire est
// reparcouru a chaque relance du site, et sans ce registre le meme manque
// s'affichait trois fois par passage.
const ADRESSES_SIGNALEES = new Set();

// Ce que l'utilisateur a saisi lui-meme pendant une pause, retenu pour TOUTE
// la suite du passage. Sans cela, une adresse absente de Regles.txt ferait
// rouvrir la pause a chaque offre : sur une recherche a trente offres, c'est
// deux heures et demie d'attente pour une donnee qui ne change pas.
const SAISIE_MANUELLE = {};
// Une seule pause par candidature : le formulaire est reparcouru a chaque
// relance du site, et sans ce drapeau la meme pause revenait a chaque passe.
let PAUSE_FAITE = false;
// Cinq minutes : le temps de basculer sur la fenetre, taper une adresse et
// revenir. Au-dela, un passage lance le soir resterait bloque toute la nuit
// sur une offre.
const MINUTES_PAUSE = 5;

// Attend que l'utilisateur reprenne la main, au plus `minutes`.
// Trois sorties possibles, parce qu'une seule ne suffit pas :
//   - Entree dans le terminal, ce qui etait la demande ;
//   - les champs manquants remplis dans la fenetre, detectes par sondage — on
//     n'a alors meme pas a revenir au terminal ;
//   - le delai, et l'offre est passee.
// Le sondage n'est pas un luxe : lance sans terminal interactif (stdin
// redirige, service, tache planifiee), readline recoit EOF immediatement et la
// pause se refermait dans la seconde, passant toutes les offres sans attendre.
// Mesure : « repris = false » en 0 s au lieu des 3 s demandees.
function attendreRepriseManuelle(pageCand, manquants, minutes) {
  return new Promise((resolve) => {
    let fini = false;
    const terminer = (valeur) => {
      if (fini) return;
      fini = true;
      clearInterval(sonde);
      clearTimeout(limite);
      if (rl) rl.close();
      resolve(valeur);
    };

    // 1) Entree au clavier — seulement si un vrai terminal est branche.
    let rl = null;
    if (process.stdin.isTTY) {
      const readline = require('readline');
      rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      rl.on('line', () => terminer(true));
    } else {
      log('    (pas de terminal interactif : le robot repart dès que les champs sont remplis)');
    }

    // 2) Sondage de la page toutes les trois secondes. Chaque genre de champ a
    //    sa propre facon d'etre « rempli » : un texte a une valeur, une liste a
    //    une option qui n'est plus le placeholder, une question a un bouton
    //    coche. Ne tester que la valeur laissait les deux derniers genres
    //    passer pour vides a jamais.
    const cibles = manquants
      .map((m) => ({ genre: m.genre || 'champ', id: m.id || m.selecteurId || '', nomChamp: m.nomChamp || '' }))
      .filter((c) => c.id || c.nomChamp);
    let restant = minutes * 60;
    const sonde = setInterval(async () => {
      restant -= 3;
      if (restant > 0 && restant % 60 === 0) log(`    …${restant / 60} min restante(s).`);
      if (!cibles.length) return;
      const tousRemplis = await pageCand.evaluate((liste) => liste.every((c) => {
        if (c.genre === 'question') {
          return !!document.querySelector('input[type="radio"][name="' + CSS.escape(c.nomChamp) + '"]:checked');
        }
        const e = (c.id && document.getElementById(c.id))
          || (c.nomChamp && document.querySelector('[name="' + CSS.escape(c.nomChamp) + '"]'));
        if (!e) return false;
        if (c.genre === 'liste') {
          const txt = ((e.selectedOptions && e.selectedOptions[0] || {}).textContent || '').trim();
          return !!txt && !/^(--|choisir|s[ée]lectionner|veuillez)/i.test(txt);
        }
        return !!String(e.value || '').trim();
      }), cibles).catch(() => false);
      if (tousRemplis) { logOk('    Champs remplis dans la fenêtre : on repart.'); terminer(true); }
    }, 3000);

    // 3) Delai de garde.
    const limite = setTimeout(() => terminer(false), minutes * 60000);
  });
}

// Pause de reprise manuelle. Le navigateur est deja ouvert sur le formulaire :
// on nomme les champs qui manquent, et on rend la main a l'utilisateur. Entree
// pour reprendre, sinon on renonce a cette offre au bout du delai.
// Ce qui est tape est RELU depuis la page puis retenu pour les offres
// suivantes : sans cela, une donnee absente de Regles.txt rouvrirait la pause
// a chaque offre.
async function pauseSaisieManuelle(pageCand, manquants, minutes) {
  // Lancement programme : personne devant l'ecran, attendre ne sert a rien.
  if (process.env.APOST_PLANIFIE) return false;
  const noms = [...new Set(manquants.map((m) => (m.genre ? etiquetteBloquant(m) : `champ « ${m.libelle} »`)))].filter(Boolean);
  logTitre(`
  ⏸  ${noms.length} élément(s) que le robot ne sait pas remplir : ${noms.join(', ')}`);
  logWarn('  Remplis-les toi-même dans la fenêtre déjà ouverte, puis reviens ici et appuie sur Entrée.');
  logWarn(`  Sans rien, le robot passe cette offre dans ${minutes} minutes.`);

  const repris = await attendreRepriseManuelle(pageCand, manquants, minutes);
  if (!repris) {
    logWarn(`  Aucune reprise après ${minutes} min : offre passée.`);
    return false;
  }

  // On relit ce qui a ete tape. L'utilisateur a pu remplir d'autres champs au
  // passage : on ne retient que l'adresse, seule donnee qui vaille pour les
  // offres suivantes (le reste est propre a un formulaire).
  const lus = await pageCand.evaluate(() => {
    const out = {};
    for (const inp of document.querySelectorAll('input')) {
      const v = (inp.value || '').trim();
      if (!v) continue;
      const id = inp.id || '';
      const lab = id ? (document.querySelector(`label[for="${CSS.escape(id)}"]`) || {}).textContent || '' : '';
      const cle = (lab + ' ' + (inp.name || '') + ' ' + id).toLowerCase();
      if (/code postal|zip/.test(cle)) out.codePostal = v;
      else if (/ville|commune|localit/.test(cle)) out.ville = v;
      else if (/rue|adresse|voie/.test(cle) && !/mail|courriel/.test(cle)) out.rue = v;
    }
    return out;
  }).catch(() => ({}));

  let retenus = 0;
  for (const c of ['rue', 'codePostal', 'ville']) {
    if (lus[c] && !SAISIE_MANUELLE[c]) { SAISIE_MANUELLE[c] = lus[c]; retenus++; }
  }
  if (retenus) {
    logOk(`  Reprise. ${retenus} donnée(s) retenue(s) pour les offres suivantes de ce passage.`);
    logWarn(`  Pour ne plus être interrompu, ajoute-les dans ${path.basename(REGLES_PATH)} :`);
    for (const [c, etiquette] of [['rue', 'Rue'], ['codePostal', 'Code postal'], ['ville', 'Ville']]) {
      if (SAISIE_MANUELLE[c]) logWarn(`      ${etiquette} : ${SAISIE_MANUELLE[c]}`);
    }
  } else {
    logOk('  Reprise.');
  }
  return true;
}

// Remplit les champs texte a partir de l'identite connue, puis de l'IA.
// Renvoie la liste de ceux restes vides faute de donnee — informative : c'est
// l'inventaire des champs obligatoires qui declenche la pause, parce qu'il
// voit aussi les listes et les questions a boutons.
async function remplirChampsTexte(pageCand, inf) {
// 2) Inputs texte vides : identité connue d'abord, IA sinon
const inputs = pageCand.locator('input[type="text"], input[type="number"], input[type="tel"], input[type="email"], input:not([type])');
const nI = await inputs.count().catch(() => 0);
for (let i = 0; i < nI; i++) {
  const inp = inputs.nth(i);
  if (!(await inp.isVisible().catch(() => false))) continue;
  const val = (await inp.inputValue().catch(() => '')) || '';
  if (val.trim()) continue;
  const type = ((await inp.getAttribute('type').catch(() => '')) || 'text').toLowerCase();
  const id = await inp.getAttribute('id').catch(() => null);
  const nomAttr = ((await inp.getAttribute('name').catch(() => '')) || '').toLowerCase();
  let libelle = '';
  if (id) libelle = (await pageCand.locator(`label[for="${id}"]`).first().innerText({ timeout: 2000 }).catch(() => '')).trim();
  if (!libelle) libelle = (await inp.getAttribute('aria-label').catch(() => '')) || '';
  if (!libelle) libelle = (await inp.getAttribute('placeholder').catch(() => '')) || '';
  // Dernier recours : le texte humain le plus proche dans le bloc parent.
  // Les champs conditionnels de La Secu n'ont ni label, ni aria-label, ni
  // placeholder : il ne restait que leur nom technique, et demander a l'IA
  // de repondre a « custom_question_521_custom_option_value » lui a fait
  // ecrire « 9 » dans un champ lu par un recruteur. La question posee juste
  // au-dessus, elle, est comprehensible.
  if (!libelle || !/[a-zà-ÿ]{3,}\s/i.test(libelle)) {
    const proche = (await inp.evaluate((el) => {
      let bloc = el.closest('div, fieldset, li, section');
      for (let profondeur = 0; bloc && profondeur < 3; profondeur++) {
        const textes = Array.from(bloc.querySelectorAll('label, legend, p, span, h3, h4'))
          .map((x) => (x.textContent || '').replace(/\s+/g, ' ').trim())
          // Un vrai intitule contient des mots, pas un identifiant technique.
          .filter((t) => t.length > 8 && t.length < 160 && /[a-zà-ÿ]{3,}\s+[a-zà-ÿ]/i.test(t));
        if (textes.length) return textes[0];
        bloc = bloc.parentElement;
      }
      return '';
    }).catch(() => '')) || '';
    if (proche) libelle = proche;
  }
  const cle = (libelle + ' ' + nomAttr).toLowerCase();
  if (!cle.trim()) continue;

  // Une adresse ne se devine pas. Laisser l'IA repondre a « Rue » lui faisait
  // ecrire un code postal au hasard, et « 75000 » etait code en dur alors
  // qu'il n'existe pas. Ces champs sont facultatifs : sans donnee, on passe.
  const champAdresse = /rue|adresse|voie|code postal|zip|ville|commune|localit/.test(cle);

  let reponse;
  // Ce que l'utilisateur a tape lui-meme pendant une pause precedente prime :
  // c'est la donnee la plus sure dont on dispose, et elle evite de rouvrir la
  // pause a chaque offre pour la meme adresse.
  if (/code postal|zip/.test(cle) && SAISIE_MANUELLE.codePostal) reponse = SAISIE_MANUELLE.codePostal;
  else if (/ville|commune|localit/.test(cle) && SAISIE_MANUELLE.ville) reponse = SAISIE_MANUELLE.ville;
  else if (/rue|adresse|voie/.test(cle) && SAISIE_MANUELLE.rue) reponse = SAISIE_MANUELLE.rue;
  else if (/pr[ée]nom|first.?name/.test(cle)) reponse = inf.prenom;
  else if (/nom de famille|last.?name|^nom\b|\bnom\b(?!.*pr[ée]nom)/.test(cle) && !/pr[ée]nom/.test(cle)) reponse = inf.nom;
  else if (type === 'email' || /e-?mail|courriel/.test(cle)) reponse = inf.mail;
  else if (type === 'tel' || /t[ée]l[ée]phone|portable|mobile/.test(cle)) reponse = inf.tel;
  else if (/code postal|zip/.test(cle)) reponse = inf.codePostal;
  else if (/ville|commune|localit/.test(cle)) reponse = inf.ville;
  else if (/rue|adresse|voie/.test(cle)) reponse = inf.rue;
  else reponse = await repondreQuestionIA(libelle || nomAttr, type === 'number');

  if (champAdresse && !reponse) {
    // Le formulaire est repasse plusieurs fois (relances du site), et ces trois
    // champs sont toujours les memes : neuf lignes identiques par candidature
    // noyaient le reste du journal. Un avertissement par champ et par passage
    // suffit a dire ce qui manque.
    const cleAvert = (libelle || nomAttr).slice(0, 40);
    if (!ADRESSES_SIGNALEES.has(cleAvert)) {
      ADRESSES_SIGNALEES.add(cleAvert);
      logWarn(`« ${cleAvert} » laissé vide : cette donnée n'est ni dans Regles.txt ni dans ton CV.`);
      logWarn(`  Ajoute une ligne « Rue : … », « Code postal : … » et « Ville : … » dans ${path.basename(REGLES_PATH)}.`);
      logWarn('  (« Adresse : 75 - Mobile Ile de France » décrit ta mobilité, pas ton domicile : le robot la refuse exprès.)');
    }
    continue;
  }
  // Un champ numerique sans reponse reste vide. L'ancien code y ecrivait
  // « 0 », qui se lit comme une declaration : zero annee d'experience, zero
  // pretention salariale. Mieux vaut un champ vide et un avertissement.
  if (type === 'number') reponse = String(reponse || '').replace(/[^\d.,]/g, '');
  if (!reponse) {
    logWarn(`Champ « ${(libelle || nomAttr).slice(0, 40)} » laissé vide : l'IA n'a pas su répondre.`);
    continue;
  }
  if (reponse) {
    await inp.fill(String(reponse)).catch(() => {});
    log(`    Champ « ${(libelle || nomAttr).slice(0, 50)} » → ${String(reponse).slice(0, 40)}`);
  }
}

}

// Inventaire de ce qui reste a repondre. Le site ne designe pas le champ
// fautif : sans cet inventaire il faut rouvrir le formulaire a la main et le
// parcourir en entier.
// On s'en tient aux champs REELLEMENT obligatoires. Une premiere version
// listait toute liste restee sur son placeholder : elle a signale trois listes
// « Jour / Mois / An » facultatives (« Date d'obtention de votre Doctorat en
// theologie ») et faisait croire a un blocage qui n'existait pas.
//
// C'est aussi cet inventaire qui declenche la pause de reprise manuelle : il
// couvre les trois genres de champ qui peuvent bloquer un envoi — une liste,
// un champ texte, un groupe de boutons radio — la ou une collecte au fil du
// remplissage ne voyait que les champs texte.
async function inventaireBloquants(pageCand) {
  return await pageCand.evaluate(() => {
    const vide = [];
    const visible = (el) => !!(el.offsetParent || el.getClientRects().length);
    const obligatoire = (el) => el.required || el.getAttribute('aria-required') === 'true';
    const nom = (el) => {
      const lab = el.id ? document.querySelector('label[for="' + el.id + '"]') : null;
      const t = (lab && lab.textContent) || el.getAttribute('aria-label')
        || el.getAttribute('placeholder') || el.name || '';
      return String(t).replace(/\s+/g, ' ').trim().slice(0, 60);
    };
    for (const s of document.querySelectorAll('select')) {
      if (!obligatoire(s)) continue;
      const txt = ((s.selectedOptions[0] || {}).textContent || '').trim();
      if (txt && !/^(--|choisir|s[ée]lectionner|veuillez)/i.test(txt)) continue;
      vide.push({ genre: 'liste', libelle: nom(s), id: s.id || '', nomChamp: s.name || '', masque: !visible(s) });
    }
    for (const i of document.querySelectorAll('input, textarea')) {
      if (i.type === 'radio' || i.type === 'checkbox' || i.type === 'hidden') continue;
      if (!obligatoire(i)) continue;
      if (!String(i.value || '').trim()) {
        vide.push({ genre: 'champ', libelle: nom(i), id: i.id || '', nomChamp: i.name || '', masque: !visible(i) });
      }
    }
    const groupes = new Set();
    for (const r of document.querySelectorAll('input[type="radio"]')) {
      if (r.name && obligatoire(r)) groupes.add(r.name);
    }
    for (const g of groupes) {
      if (!document.querySelector('input[type="radio"][name="' + CSS.escape(g) + '"]:checked')) {
        const premier = document.querySelector('input[type="radio"][name="' + CSS.escape(g) + '"]');
        // Le libelle d'un bouton radio, c'est sa REPONSE (« Oui »), pas la
        // question. Demander a l'utilisateur de remplir « question Oui » ne
        // lui apprend rien : on remonte a la legende du groupe.
        const bloc = premier && premier.closest('fieldset, .question, [role="radiogroup"]');
        const legende = bloc
          ? ((bloc.querySelector('legend, .intitule, h3, h4, p') || {}).textContent || '')
          : '';
        const titre = String(legende).replace(/\s+/g, ' ').trim().slice(0, 60);
        vide.push({ genre: 'question', libelle: titre || (premier && nom(premier)) || g, id: '', nomChamp: g, masque: false });
      }
    }
    return vide.slice(0, 10);
  }).catch(() => []);
}

function etiquetteBloquant(b) {
  const quoi = b.genre === 'liste' ? 'liste' : b.genre === 'question' ? 'question' : 'champ';
  return `${quoi} « ${b.libelle || b.nomChamp} »` + (b.masque ? ' [masquée]' : '');
}

async function listerChampsBloquants(pageCand) {
  const restants = await inventaireBloquants(pageCand);
  if (restants.length) {
    logWarn('Champ(s) obligatoire(s) sans réponse : ' + restants.map(etiquetteBloquant).join(', ') + '.');
  } else {
    logWarn("Tous les champs obligatoires sont remplis : le refus vient d'ailleurs (candidature déjà envoyée, offre close ?).");
  }
  return restants;
}

// Sonde la page de confirmation en boucle plutot qu'un seul regard apres un
// delai fixe. lasecurecrute.fr peut mettre une dizaine de secondes a afficher
// la confirmation (mesure 25/12/2026 : ~12 s de reponse HTTP). L'ancien
// waitForTimeout(4000) suivi d'une verification unique marquait « Échec » des
// candidatures pourtant parties des que le site ramait. On s'arrete des que la
// preuve apparait (URL ou texte), au plus tard au bout de timeoutMs.
async function confirmationDetectee(pageCand, timeoutMs = 28000) {
  const limite = Date.now() + timeoutMs;
  while (Date.now() < limite) {
    await pageCand.waitForTimeout(2500);
    const urlOk = /confirmation|remercie/i.test(pageCand.url());
    const corps = ((await pageCand.locator('body').innerText({ timeout: 3000 }).catch(() => '')) || '');
    const texteOk = /(candidature|elle)\s.{0,80}(a bien été|envoy[ée]e|transmise|enregistr[ée]e|prise en compte)/i.test(corps)
      || /votre candidature a été/i.test(corps)
      || /nous avons bien re[çc]u/i.test(corps)
      || /merci (pour|de) votre candidature/i.test(corps);
    if (urlOk || texteOk) return true;
  }
  return false;
}

async function remplirEtEnvoyerCandidature(pageCand, lettre, info) {
  await pageCand.waitForTimeout(2500);
  await fermerBandeauCookies(pageCand);

  // Garde-fou : on reste sur lasecurecrute.fr (ou un sous-domaine).
  if (!/lasecurecrute\.fr/i.test(pageCand.url())) {
    logWarn(`Page hors lasecurecrute.fr (${pageCand.url().slice(0, 60)}…) : on ne remplit pas.`);
    return 'echec';
  }

  const inf = infosCandidat();

  // Chargement complet de la page (sections paresseuses)
  await pageCand.evaluate(() => window.scrollTo(0, document.body.scrollHeight)).catch(() => {});
  await pageCand.waitForTimeout(800);
  await pageCand.evaluate(() => window.scrollTo(0, 0)).catch(() => {});

  // 1) Fichiers : CV et LETTRE DE MOTIVATION (en PDF généré). On identifie
  //    chaque champ fichier par son libellé/nom pour envoyer le bon document.
  ADRESSES_SIGNALEES.clear();
  PAUSE_FAITE = false;
  const cheminLettre = await genererLettrePdf(lettre, info || {});
  const fichiers = pageCand.locator('input[type="file"]');
  const nF = await fichiers.count().catch(() => 0);
  let cvPose = false, lettrePosee = false;
  for (let i = 0; i < nF; i++) {
    const f = fichiers.nth(i);
    const id = await f.getAttribute('id').catch(() => null);
    const nomAttr = ((await f.getAttribute('name').catch(() => '')) || '');
    let lib = id ? (await pageCand.locator(`label[for="${id}"]`).first().innerText({ timeout: 1500 }).catch(() => '')).trim() : '';
    if (!lib) lib = (await f.evaluate((el) => {
      const bloc = el.closest('div, fieldset, section');
      return bloc ? (bloc.querySelector('label, legend, h2, h3, p') || {}).textContent || '' : '';
    }).catch(() => '')).trim();
    const cle = (lib + ' ' + nomAttr + ' ' + (id || '')).toLowerCase();

    if (/lettre|motivation|lm\b/.test(cle) && cheminLettre && !lettrePosee) {
      lettrePosee = await noyau.joindreFichier(f, cheminLettre, logWarn);
      if (lettrePosee) logOk(`    Lettre de motivation (PDF) importée → « ${lib.slice(0, 50) || nomAttr} »`);
      await pageCand.waitForTimeout(1200);
    } else if (/cv|curriculum/.test(cle) && fs.existsSync(CV_PDF_PATH) && !cvPose) {
      cvPose = await noyau.joindreFichier(f, CV_PDF_PATH, logWarn);
      if (cvPose) logOk(`    CV importé → « ${lib.slice(0, 50) || nomAttr} »`);
      await pageCand.waitForTimeout(1200);
    }
  }
  // Champs fichiers sans libellé exploitable : 1er = CV, 2e = lettre
  if (nF && (!cvPose || (!lettrePosee && cheminLettre))) {
    for (let i = 0; i < nF; i++) {
      const f = fichiers.nth(i);
      const dejaFichier = await f.evaluate((el) => el.files && el.files.length > 0).catch(() => false);
      if (dejaFichier) continue;
      if (!cvPose && fs.existsSync(CV_PDF_PATH)) {
        cvPose = await noyau.joindreFichier(f, CV_PDF_PATH, logWarn);
        if (cvPose) logOk('    CV importé (champ fichier n°' + (i + 1) + ').');
        await pageCand.waitForTimeout(1200);
      } else if (!lettrePosee && cheminLettre) {
        lettrePosee = await noyau.joindreFichier(f, cheminLettre, logWarn);
        if (lettrePosee) logOk('    Lettre de motivation (PDF) importée (champ fichier n°' + (i + 1) + ').');
        await pageCand.waitForTimeout(1200);
      }
    }
  }
  if (cheminLettre && !lettrePosee) logWarn('Aucun champ fichier trouvé pour la lettre.');

  // 2) Inputs texte vides : identité connue d'abord, IA sinon
  await remplirChampsTexte(pageCand, inf);

  // 3) Lettre / message de motivation : textarea vide
  const textareas = pageCand.locator('textarea');
  const nT = await textareas.count().catch(() => 0);
  for (let i = 0; i < nT; i++) {
    const t = textareas.nth(i);
    if (!(await t.isVisible().catch(() => false))) continue;
    const val = (await t.inputValue().catch(() => '')) || '';
    if (val.trim()) continue;
    await t.fill(lettre || 'Candidature : voir CV joint.').catch(() => {});
    logOk('    Lettre / message de motivation inséré.');
    break;
  }

  // 4-6) Questionnaire (groupes cases/radios = questions à choix UNIQUE),
  //      consentements en liste déroulante (« J'accepte ») et cases isolées.
  await remplirChoixEtConsentements(pageCand);

  // Seconde passe. Les reponses precedentes revelent des champs conditionnels
  // (« Si oui laquelle ? », un « precisez » derriere l'option « autre ») qui
  // n'existaient pas dans le DOM quand les etapes 1 a 3 les ont cherches.
  // Sans elle, le site repondait « Veuillez selectionner-- » et l'offre etait
  // perdue alors que toutes les vraies questions avaient recu une bonne reponse.
  await remplirChampsTexte(pageCand, inf);
  await remplirChoixEtConsentements(pageCand);

  // Dernier regard avant d'envoyer. L'inventaire couvre les TROIS genres qui
  // peuvent bloquer — liste, champ texte, question a boutons — alors qu'une
  // collecte au fil du remplissage ne voyait que les champs texte. Il est pose
  // ici, apres toutes les passes automatiques : plus tot, il signalerait des
  // champs que le robot allait remplir lui-meme.
  const bloquants = await inventaireBloquants(pageCand);
  if (bloquants.length && !PAUSE_FAITE) {
    PAUSE_FAITE = true;
    if (!(await pauseSaisieManuelle(pageCand, bloquants, MINUTES_PAUSE))) return 'manuelle';
    // Ce qui vient d'etre saisi peut debloquer d'autres champs conditionnels.
    await remplirChampsTexte(pageCand, inf);
    await remplirChoixEtConsentements(pageCand);
  }

  // 7) Envoi (2 tentatives si validation manquante)
  const trouverBoutonEnvoyer = () => pageCand.locator(
    'button:has-text("Envoyer ma candidature"), button:has-text("Envoyer la candidature"), button:has-text("Postuler"), button:has-text("Envoyer"), button:has-text("Valider"), input[type="submit"], button[type="submit"]'
  ).last();

  for (let tentative = 1; tentative <= 2; tentative++) {
    const bouton = trouverBoutonEnvoyer();
    if (!(await bouton.count().catch(() => 0))) {
      logWarn('Bouton d\'envoi introuvable : candidature non envoyée.');
      return 'echec';
    }
    await bouton.scrollIntoViewIfNeeded().catch(() => {});
    noyau.clicEnvoi();
    await cliquerRobuste(pageCand, bouton, '« Envoyer »');

    // Sonde la confirmation jusqu'a ~28 s (1re tentative) au lieu d'un seul
    // regard a 4 s : sur un site lent, la confirmation arrive bien plus tard et
    // etait ratee, d'ou des « Échec » sur des candidatures reellement parties.
    if (await confirmationDetectee(pageCand, tentative === 1 ? 28000 : 20000)) {
      logOk('Candidature confirmée.');
      return 'envoyee';
    }

    // Message d'erreur reel, lu dans les conteneurs d'erreur du formulaire.
    // Le chercher dans body.innerText donnait un faux positif systematique :
    // « --Veuillez selectionner-- » est le libelle du premier <option> de
    // CHAQUE liste, obligatoire ou non, et se trouve donc toujours dans le
    // texte de la page. Le robot annoncait « le site demande… » a chaque envoi,
    // y compris ceux qui venaient d'aboutir.
    const mErr = await pageCand.evaluate(() => {
      const sel = '.error, .has-error, .invalid-feedback, .form-error, .alert-danger,'
        + ' [role="alert"], [aria-invalid="true"], .field-validation-error';
      for (const el of document.querySelectorAll(sel)) {
        const visible = !!(el.offsetParent || el.getClientRects().length);
        const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (visible && t.length > 4 && t.length < 200) return t;
      }
      return '';
    }).catch(() => '');

    // Ni erreur lisible ni champ obligatoire vide : le site a pu enregistrer la
    // candidature sans repondre. Recliquer ferait un doublon.
    if (!mErr && (!(await trouverBoutonEnvoyer().isVisible().catch(() => false))
      || !(await inventaireBloquants(pageCand)).length)) return 'inconnue';

    // Seconde tentative sur toute absence de confirmation, pas seulement quand
    // un message d'erreur est lisible : ce sont souvent des champs
    // conditionnels apparus apres coup qui manquent, et le site ne le dit pas
    // toujours. C'est cette repasse qui a fait aboutir les envois bloques.
    if (tentative === 1) {
      logWarn(mErr
        ? `Le site signale : « ${mErr.slice(0, 90)} » → nouvelle passe…`
        : 'Envoi non confirmé → nouvelle passe sur le formulaire…');
      // Passe complete, pas seulement les choix : le champ qui bloque est
      // souvent un champ texte ou une liste apparus apres coup.
      await remplirChampsTexte(pageCand, inf);
      await remplirChoixEtConsentements(pageCand);
      // Le site a refuse et quelque chose bloque encore : on redonne la main
      // plutot que de rejouer un envoi qui echouera pareil.
      const encore = await inventaireBloquants(pageCand);
      if (encore.length && !PAUSE_FAITE) {
        PAUSE_FAITE = true;
        logWarn('  Champ(s) encore sans réponse : ' + encore.map(etiquetteBloquant).join(', ') + '.');
        if (!(await pauseSaisieManuelle(pageCand, encore, MINUTES_PAUSE))) return 'manuelle';
        await remplirChampsTexte(pageCand, inf);
        await remplirChoixEtConsentements(pageCand);
      }
      continue;
    }
    await listerChampsBloquants(pageCand);
    logWarn('Pas de confirmation claire après envoi.');
    return 'echec';
  }
  return 'echec';
}

// ══════════════════════════ Programme principal ══════════════════════════════
(async () => {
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
  page.on('pageerror', () => {});

  const { statutParUrl, candidatureParUrl, maxId } = readExistingCsv();
  let nextId = maxId;
  let nouvelles = 0, ignorees = 0, envoyees = 0, externes = 0, echecs = 0;

  try {
    // ── 1. Liste des offres ──
    const aRetenter = (url) => !statutParUrl.has(url) || candidatureParUrl.get(url) === 'Échec';
    dejaTraitee = (url) => !aRetenter(url);
    const liens = await listerOffres(page);
    await context.storageState({ path: AUTH_PATH }).catch(() => {}); // mémorise le choix cookies
    if (!liens.length && !offresVues) logWarn('Aucune offre trouvée : vérifie l\'URL de recherche dans les Réglages.');

    // ── 2. Traitement de chaque offre ──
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
          logWarn('Offre illisible (page vide ?) : ignorée.');
          continue;
        }
        // La ligne porte ce qui decide : qui recrute, ou, sous quel contrat et
        // pour combien. C'est aussi la seule trace lisible si une extraction
        // repart de travers — un « lieu ? » saute aux yeux, pas une phrase de
        // prose glissee dans la colonne.
        const resume = [info.lieu || 'lieu ?', info.duree, info.tjm].filter(Boolean).join(' · ');
        log(`  ${C.gras}« ${info.nom} »${C.reset} : ${info.employeur || 'organisme inconnu'} ${C.gris}(${resume})${C.reset}`);

        log('  Scoring IA…');
        let resultat;
        try { resultat = await scorerOffre(info); }
        catch (e) { logErr(`Scoring impossible : ${e.message}`); echecs++; continue; }
        log(`  Score : ${couleurScore(resultat.score)} : ${resultat.decision || ''}`);

        nextId++;
        const ligne = {
          Source: 'LaSecuRecrute',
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

        if (resultat.score >= SCORE_THRESHOLD) {
          // Au-dessus du seuil, la lettre est obligatoire. Releve du 07/10 :
          // une offre notee 87 est partie SANS lettre — le modele n'avait rien
          // renvoye dans « lettre_motivation », genererLettrePdf est sorti
          // aussitot (donc aucun PDF joint, l'ancien d'aout dormait encore dans
          // output/), et le formulaire a recu la phrase de repli
          // « Candidature : voir CV joint. » dans le champ motivation.
          // Une candidature creuse envoyee a un vrai recruteur coute plus cher
          // qu'une candidature non envoyee : on redemande, puis on renonce.
          if (!String(resultat.lettre_motivation || '').trim()) {
            logWarn("  Score au-dessus du seuil mais aucune lettre : nouvelle demande a l'IA…");
            resultat.lettre_motivation = await redemanderLettre(info);
            ligne.lettre_motivation = resultat.lettre_motivation || '';
          }
          const lettrePrete = String(resultat.lettre_motivation || '').trim();
          if (!lettrePrete) logErr('  Lettre toujours vide : candidature NON envoyée, à reprendre à la main.');

          // Sans lettre, on emprunte le chemin deja prevu pour « pas de bouton
          // Postuler » : l'offre reste notee, la ligne part dans le suivi, et
          // rien n'est envoye. Un « continue » ici aurait saute l'ecriture CSV
          // de fin de boucle et fait disparaitre l'offre du suivi.
          const boutonPostuler = lettrePrete ? await trouverBoutonPostuler(ongletOffre) : null;
          if (!boutonPostuler) {
            if (lettrePrete) logWarn('  Pas de bouton « Postuler » → à faire manuellement (comme WTTJ).');
            ligne.candidature = lettrePrete
              ? 'À faire manuellement (site externe)'
              : 'À faire manuellement (lettre absente)';
            externes++;
          } else {
            // Le CV a joindre : le tien, ou un CV écrit pour cette annonce.
            CV_PDF_PATH = await cvCible.cvPourOffre({
              cle: 'lasecu', config: CONFIG,
              offre: `${info.nom}\n${info.employeur || ''}\n${info.lieu || ''}\n\n${info.description || ''}`,
              regles: noyau.lireRegles(REGLES_PATH),
              generique: CV_GENERIQUE, poste: info.nom, employeur: info.employeur, log,
            });
            // Le bouton du site est un lien direct vers le formulaire
            // (formulaire-de-candidature.html?jobId=…) : on y va directement,
            // c'est plus fiable qu'un clic + capture d'onglet.
            const href = await boutonPostuler.getAttribute('href').catch(() => null);
            let pageCand = null, nouvelOnglet = null;
            if (href && /lasecurecrute\.fr|^\//i.test(href)) {
              const urlForm = href.startsWith('http') ? href : new URL(href, url).href;
              log(`  Ouverture du formulaire de candidature…`);
              // URL entiere : la troncature a 90 caracteres coupait pile avant le
              // suffixe du jobId, si bien que deux offres differentes affichaient
              // la meme ligne et laissaient croire a une candidature en double.
              logDetail(urlForm);
              pageCand = await context.newPage();
              nouvelOnglet = pageCand;
              await pageCand.goto(urlForm, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
            } else {
              log('  Bouton « Postuler » trouvé → clic…');
              const nouvel = await avecNouvelOnglet(context, async () => {
                await cliquerRobuste(ongletOffre, boutonPostuler, '« Postuler »');
                await ongletOffre.waitForTimeout(1800);
              });
              pageCand = nouvel || ongletOffre;
              nouvelOnglet = nouvel;
              await pageCand.waitForLoadState('domcontentloaded').catch(() => {});
            }

            if (!/lasecurecrute\.fr/i.test(pageCand.url())) {
              logWarn(`  Redirection externe (${pageCand.url().slice(0, 60)}…) → à faire manuellement.`);
              ligne.candidature = 'À faire manuellement (site externe)';
              externes++;
              if (nouvelOnglet) await nouvelOnglet.close().catch(() => {});
            } else {
              // Trois issues, pas deux : « manuelle » couvre l'offre passee
              // faute de reprise pendant la pause. La marquer « Échec » la
              // ferait rejouer au prochain passage et rouvrir la meme pause.
              const issue = await remplirEtEnvoyerCandidature(pageCand, resultat.lettre_motivation || '', info);
              if (issue === 'envoyee') { ligne.candidature = 'Envoyée'; envoyees++; }
              else if (issue === 'manuelle') { ligne.candidature = 'À faire manuellement (champ inconnu)'; externes++; }
              else if (issue === 'inconnue') { ligne.candidature = 'À vérifier'; echecs++; }
              else { ligne.candidature = 'Échec'; echecs++; }
              if (nouvelOnglet) await nouvelOnglet.close().catch(() => {});
            }
          }
        } else {
          log(`  ${C.gris}Score sous le seuil (${SCORE_THRESHOLD}) : pas de candidature.${C.reset}`);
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

    logTitre(`\n────────── Bilan La Sécu Recrute ──────────`);
    prog.bilan();
    noyau.bilanSelecteurs(logWarn);
    log(`Nouvelles offres analysées : ${nouvelles}`);
    log(`Déjà connues (ignorées)    : ${ignorees}`);
    log(`Candidatures envoyées      : ${C.vert}${C.gras}${envoyees}${C.reset}`);
    log(`À faire manuellement       : ${C.jaune}${externes}${C.reset}`);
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
