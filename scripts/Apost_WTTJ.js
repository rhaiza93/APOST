const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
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
const AUTH_PATH = path.join(ROOT, 'config', 'auth-wttj.json');
const CSV_PATH = path.join(ROOT, CONFIG.fichiers.csv);
const REGLES_PATH = path.join(ROOT, CONFIG.fichiers.regles);
const CSV_HEADERS = ['Source', 'ID_offre', 'Lien offre', 'date_scrap', 'TJM', 'lieu', 'duree', 'nom', 'Employeur', 'score', 'justification', 'lettre_motivation', 'etat_traitement', 'candidature'];

const JOBS_MATCHES_URL = 'https://www.welcometothejungle.com/fr/jobs-matches';
const SIGNIN_URL = 'https://www.welcometothejungle.com/fr/authenticate/signin?redirect=%2Ffr';

const SCORE_THRESHOLD_LETTRE = Number(CONFIG.wttj.scoreThresholdLettre) || 70;

// --- Config IA (identique aux autres scripts : Mistral -> Groq -> Gemini) ---

// -- Journal --------------------------------------------------------------
// Mise en forme commune a tous les robots (noyau.creerJournal) : meme
// horodatage, meme etiquette de robot, memes niveaux. Deux terminaux ouverts
// cote a cote se relisent enfin de la meme facon, et les avertissements
// partent sur stderr au lieu de se noyer dans le flot ordinaire.
const { log, logOk, logWarn, logErr, logTitre, logDetail } = noyau.creerJournal('WTTJ');


function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ============================================================
// --- Gestion du CSV (identique aux autres scripts) ---
// ============================================================
function csvEscape(value) {
  const str = (value === undefined || value === null) ? '' : String(value);
  if (str.includes('"') || str.includes(';') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function parseCsvContent(content) {
  const rows = [];
  let row = [];
  let field = '';
  let dansGuillemets = false;
  for (let i = 0; i < content.length; i++) {
    const c = content[i];
    if (dansGuillemets) {
      if (c === '"' && content[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') { dansGuillemets = false; }
      else { field += c; }
    } else if (c === '"') { dansGuillemets = true; }
    else if (c === ';') { row.push(field); field = ''; }
    else if (c === '\r') { /* ignoré */ }
    else if (c === '\n') { row.push(field); field = ''; rows.push(row); row = []; }
    else { field += c; }
  }
  if (field.length > 0 || row.length > 0) { row.push(field); rows.push(row); }
  return rows;
}

function readExistingCsv() {
  if (!fs.existsSync(CSV_PATH)) return { statutParUrl: new Map(), maxId: 0 };
  const content = fs.readFileSync(CSV_PATH, 'utf-8').replace(/^\uFEFF/, '');
  const rows = parseCsvContent(content);
  const statutParUrl = new Map();
  let maxId = 0;
  const idxId = CSV_HEADERS.indexOf('ID_offre');
  const idxUrl = CSV_HEADERS.indexOf('Lien offre');
  const idxStatut = CSV_HEADERS.indexOf('etat_traitement');
  for (let i = 1; i < rows.length; i++) {
    const cols = rows[i];
    if (cols.length < CSV_HEADERS.length) continue;
    const id = parseInt(cols[idxId], 10);
    if (!isNaN(id) && id > maxId) maxId = id;
    const url = cols[idxUrl];
    const statut = cols[idxStatut];
    if (url) statutParUrl.set(url.trim(), (statut || '').trim());
  }
  return { statutParUrl, maxId };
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

function formatDateHeure(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

// ============================================================
// --- Scoring IA (même logique que les autres scripts) ---
// ============================================================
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
TJM / Salaire : ${info.tjm}
Description complète :
${info.description}

---
Applique STRICTEMENT le barème ci-dessus. Note : ceci est une offre Welcome To The Jungle. Le type de contrat réel est indiqué ci-dessus dans "Durée" — applique le critère/l'exclusion TJM uniquement si ce type de contrat est du Freelance ; ignore ce critère pour tout autre type de contrat (CDI, CDD, Alternance, Stage...).
Réponds UNIQUEMENT avec un objet JSON valide (rien d'autre, pas de \`\`\`), de la forme exacte :
{
  "score": <entier entre 0 et 100>,
  "decision": "<court label reprenant le seuil correspondant, ex: 'Ça se tente' ou 'Déconseillé'>",
  "justification": "<2 à 4 phrases expliquant le score selon le barème>",
  "lettre_motivation": "<UNIQUEMENT si score >= ${SCORE_THRESHOLD_LETTRE} : une lettre de motivation courte (100-150 mots), en français, qui sonne comme écrite par un vrai humain pressé et sincère, PAS comme une lettre générée par IA. INTERDICTION ABSOLUE D'INVENTER : n'affirme aucun diplôme, certification, formation, titre, année d'expérience, employeur, outil ni chiffre qui ne figure pas EXPLICITEMENT dans le CV du candidat ; appuie-toi UNIQUEMENT sur des faits réellement présents dans le CV. Dans le doute, reste vague plutôt que d'inventer.

INTERDICTIONS STRICTES : n'ouvre JAMAIS par 'Votre recherche d'un/de X résonne avec/correspond à mon parcours' ; ne termine JAMAIS par 'Je serais ravi d'échanger sur la manière dont mon expertise pourrait contribuer à...' ; évite 'profil hybride', 'vision technique et stratégique', 'approche pragmatique' ; n'aligne pas 3-4 certifications à la suite.

Commence par un fait concret et spécifique à l'offre. Varie systématiquement la structure d'une lettre à l'autre. Structure en 2-3 courts paragraphes séparés par de vrais retours à la ligne (\\n\\n). N'utilise JAMAIS de tirets doubles ou cadratins. Sinon laisse une chaîne vide.>"
}`;
}

function parseJsonSouple(text) {
  // Delegue au parseur tolerant du noyau : backticks, phrase d'introduction,
  // retour a la ligne brut dans une chaine, virgule finale, JSON tronque.
  // Contrat inchange : on leve une exception si rien n'est exploitable, donc
  // les try/catch existants continuent de fonctionner a l'identique.
  const parsed = noyau.parseJsonIA(text);
  if (!parsed) throw new Error('Reponse IA illisible : ' + String(text || '').slice(0, 160));
  return parsed;
}


async function scorerOffre(info) {
  // Un seul point d'entree : le noyau essaie Mistral, puis Groq, puis Gemini,
  // en retentant chacun une fois si l'echec est passager (quota, 5xx, reseau).
  return noyau.noterOffre(construirePrompt(info), { appel: (p) => noyau.appelIA(p, { ia: CONFIG.ia, log: log }), seuil: SCORE_THRESHOLD_LETTRE, journal: logWarn });
}

// ============================================================
// --- Extraction depuis la fiche d'une offre ---
// ============================================================

// WTTJ intègre des données structurées Schema.org (JobPosting) en JSON-LD sur
// chaque fiche : bien plus fiable qu'un scraping CSS (classes générées/hashées).
async function extraireJsonLd(page) {
  const scripts = await page.locator('script[type="application/ld+json"]').allInnerTexts().catch(() => []);
  for (const s of scripts) {
    try {
      const data = JSON.parse(s);
      const items = Array.isArray(data) ? data : [data];
      const job = items.find((d) => d['@type'] === 'JobPosting');
      if (job) return job;
    } catch (e) { /* JSON invalide, on ignore ce script */ }
  }
  return null;
}

function extraireLieuDepuisJsonLd(job) {
  if (!job || !job.jobLocation) return '';
  const loc = Array.isArray(job.jobLocation) ? job.jobLocation[0] : job.jobLocation;
  const addr = loc?.address;
  if (!addr) return '';
  return [addr.addressLocality, addr.addressRegion].filter(Boolean).join(', ');
}

function extraireSalaireDepuisJsonLd(job) {
  if (!job || !job.baseSalary) return '';
  const val = job.baseSalary.value;
  if (!val) return '';
  const devise = job.baseSalary.currency || '€';
  if (val.minValue && val.maxValue) return `${val.minValue}-${val.maxValue} ${devise}`;
  if (val.value) return `${val.value} ${devise}`;
  return '';
}

// Le type de contrat (schema.org employmentType) n'est pas toujours CDI sur
// WTTJ : il faut le lire par offre plutôt que de le figer.
function extraireTypeContratDepuisJsonLd(job) {
  if (!job || !job.employmentType) return 'Non précisé';
  const type = Array.isArray(job.employmentType) ? job.employmentType[0] : job.employmentType;
  const correspondances = {
    FULL_TIME: 'CDI',
    PART_TIME: 'Temps partiel',
    CONTRACTOR: 'Freelance',
    TEMPORARY: 'CDD',
    INTERN: 'Stage',
    APPRENTICE: 'Alternance',
    VOLUNTEER: 'Bénévolat',
    PER_DIEM: 'Freelance',
    OTHER: 'Non précisé',
  };
  return correspondances[String(type).toUpperCase()] || String(type);
}

function nettoyerHtml(html) {
  if (!html) return '';
  return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

// ============================================================
// --- Programme principal ---
// ============================================================
(async () => {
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
    context = await chromium.launchPersistentContext('', opts);
    log('  ✓  Edge lancé (channel msedge).');
  } catch (err) {
    log(`  ⚠  Edge channel: ${err.message} → Chromium standard`);
    const opts2 = {
      headless: false,
      args: ['--disable-blink-features=AutomationControlled', '--start-maximized'],
      ignoreDefaultArgs: ['--enable-automation'],
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      viewport: { width: 1366, height: 768 }, locale: 'fr-FR', timezoneId: 'Europe/Paris',
    };
    context = await chromium.launchPersistentContext('', opts2);
  }
  // storageState est ignore par launchPersistentContext : on rejoue la session a la main.
  await noyau.injecterSession(context, AUTH_PATH, log);
  const page = context.pages()[0] || await context.newPage();
  page.on('pageerror', (err) => log('  [pageerror]', err.message));

  const { statutParUrl, maxId } = readExistingCsv();
  let nextId = maxId;
  let nouvelles = 0;
  let ignorees = 0;
  let echecs = 0;
  const dejaVuCeRun = new Set();

  try {
    // --- Connexion (avec réutilisation de session) ---
    log('Vérification de la session...');
    await page.goto(JOBS_MATCHES_URL, { waitUntil: 'domcontentloaded' });

    // Deux secondes ne suffisent pas : WTTJ resout la session cote client, et
    // la redirection vers /authenticate peut arriver APRES cette lecture comme
    // ne jamais arriver du tout. On sonde donc jusqu'a stabilisation, sinon le
    // robot refaisait un tunnel LinkedIn complet a chaque lancement, avec
    // cinquante cookies pourtant restaures.
    const connecte = await noyau.attendreConnecte(
      () => !/authenticate|signin/i.test(page.url()),
      { tentatives: 5, delaiMs: 1500, log: log, nom: 'Session WTTJ' }
    );

    if (!connecte) {
      log('Non connecté. Passage par la connexion LinkedIn...');
      await page.goto(SIGNIN_URL, { waitUntil: 'domcontentloaded' });

      const cookieButton = page.locator('button:has-text("Accepter"), button:has-text("accepter")');
      if (await cookieButton.first().isVisible({ timeout: 5000 }).catch(() => false)) {
        await cookieButton.first().click();
      }

      const linkedinLien = page.locator('a[data-testid="linkedin-oauth-button"], #linkedin-oauth-button');
      await linkedinLien.first().waitFor({ state: 'visible', timeout: 15000 });

      let linkedinCible = page;
      try {
        const [popup] = await Promise.all([
          context.waitForEvent('page', { timeout: 6000 }),
          linkedinLien.first().click(),
        ]);
        linkedinCible = popup;
      } catch (e) {
        await page.waitForURL(/linkedin\.com/, { timeout: 15000 }).catch(() => {});
      }

      try {
        await linkedinCible.waitForLoadState('domcontentloaded', { timeout: 15000 });
        const emailInput = linkedinCible.locator('input#username').first();
        await emailInput.waitFor({ state: 'visible', timeout: 15000 });
        await emailInput.fill(CONFIG.linkedin.email);
        const passwordInput = linkedinCible.locator('input#password').first();
        await passwordInput.waitFor({ state: 'visible', timeout: 15000 });
        await passwordInput.fill(CONFIG.linkedin.password);
        await passwordInput.press('Enter');
      } catch (err) {
        log('  Session LinkedIn probablement déjà active, poursuite...');
      }

      await page.waitForTimeout(3000);
      const boutonAutoriser = page.locator('button:has-text("Autoriser"), button:has-text("Continuer"), button:has-text("Allow")');
      if (await boutonAutoriser.first().isVisible({ timeout: 3000 }).catch(() => false)) {
        await boutonAutoriser.first().click();
        await page.waitForTimeout(2000);
      }
      await page.waitForLoadState('domcontentloaded', { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(2000);

      if (/authenticate|signin/i.test(page.url())) {
        logWarn('Connecte-toi à la main dans la fenêtre Edge : le robot attend 3 minutes et reprend tout seul.');
        const connecte = await page.waitForURL((u) => /welcometothejungle/.test(u.hostname) && !/authenticate|signin/i.test(u.href), { timeout: 180000 }).then(() => true).catch(() => false);
        // Sans connexion, la page des offres est vide : inutile de la parcourir.
        if (!connecte) throw new Error('connexion à Welcome to the Jungle impossible, passage arrêté');
      }
      {
        await context.storageState({ path: AUTH_PATH });
        log('Connexion réussie et session sauvegardée.');
      }
    } else {
      log('Déjà connecté (session réutilisée).');
    }

    await page.goto(JOBS_MATCHES_URL, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2000);

    // --- Détection du nombre total de pages ---
    // La pagination est rendue côté client : la lire trop tôt renvoyait 1 et le
    // scraping s'arrêtait à la première page, sans le moindre avertissement.
    // On l'attend explicitement, et si elle reste introuvable on se rabat sur le
    // bouton « page suivante » : la boucle ci-dessous s'arrête d'elle-même quand
    // il est désactivé, donc un plafond large ne fait courir aucun risque.
    const PLAFOND_PAGES = 30;
    await page
      .waitForSelector('a[data-testid^="job-list-pagination-"], button[data-testid="job-list-pagination-arrow-next"]', {
        state: 'attached',
        timeout: 15000,
      })
      .catch(() => {});
    let totalPages = await page
      .locator('a[data-testid^="job-list-pagination-"]')
      .evaluateAll((els) => {
        const valeurs = els
          .map((el) => parseInt(el.getAttribute('data-testid').split('-').pop(), 10))
          .filter((n) => !isNaN(n));
        return valeurs.length ? Math.max(...valeurs) : 0;
      })
      .catch(() => 0);
    if (totalPages > 0) {
      log(`Nombre total de pages détecté : ${totalPages}`);
    } else {
      const suivantDispo = await page
        .locator('button[data-testid="job-list-pagination-arrow-next"]')
        .first()
        .isEnabled({ timeout: 3000 })
        .catch(() => false);
      totalPages = suivantDispo ? PLAFOND_PAGES : 1;
      log(
        suivantDispo
          ? `Pagination non lisible : parcours au bouton « suivant » (plafond ${PLAFOND_PAGES} pages).`
          : 'Pagination absente : une seule page à parcourir.'
      );
    }

    const prog = noyau.creerProgression({ log, logTitre, logDetail });
    for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
      log(`\n=== Page ${pageNum}/${totalPages} ===`);
      await page.waitForTimeout(1200);

      // Récupère les liens des annonces (internes WTTJ) sur cette page
      const jobLinks = await page
        .locator('a[href*="/companies/"][href*="/jobs/"]')
        .evaluateAll((els) => [...new Set(els.map((el) => el.href))])
        .catch(() => []);
      log(`${jobLinks.length} annonce(s) trouvée(s) sur cette page.`);
      prog.prevoir(jobLinks.filter((u) => !/^(OK|Expirée)$/.test(statutParUrl.get(u) || '') && !dejaVuCeRun.has(u)).length,
        { partiel: pageNum < totalPages });

      for (const jobUrlInterne of jobLinks) {
        if (/^(OK|Expirée)$/.test(statutParUrl.get(jobUrlInterne) || '') || dejaVuCeRun.has(jobUrlInterne)) {
          ignorees++;
          continue;
        }
        dejaVuCeRun.add(jobUrlInterne);
        prog.suivante(jobUrlInterne);
        nextId += 1;
        const id = nextId;

        let nom = '';
        let employeur = '';
        let lieu = '';
        let tjm = '';
        let duree = 'Non précisé';
        let lienExterne = jobUrlInterne; // à défaut, si le lien externe n'est pas trouvé
        let statut = 'KO';
        let score = '';
        let justification = '';
        let lettreMotivation = '';

        const jobPage = await context.newPage();
        try {
          const reponse = await jobPage.goto(jobUrlInterne, { waitUntil: 'domcontentloaded', timeout: 20000 });
          if (reponse && reponse.status() === 404) throw new Error('Page 404 (lien invalide)');
          await jobPage.waitForTimeout(1000);

          const jobLd = await extraireJsonLd(jobPage);

          nom = (jobLd?.title || (await jobPage.locator('h1').first().innerText().catch(() => ''))).trim();
          employeur = (jobLd?.hiringOrganization?.name || '').trim();
          lieu = extraireLieuDepuisJsonLd(jobLd);
          tjm = extraireSalaireDepuisJsonLd(jobLd);
          duree = extraireTypeContratDepuisJsonLd(jobLd);
          const description = nettoyerHtml(jobLd?.description) || await jobPage.locator('body').innerText().catch(() => '');

          if (!nom) throw new Error('Titre introuvable pour cette offre.');

          // Lien externe (bouton "Postuler")
          const boutonPostuler = jobPage.locator('a[data-testid="job_header-button-apply"]');
          if (await noyau.visibleSous(boutonPostuler.first(), 5000)) {
            const href = await boutonPostuler.first().getAttribute('href').catch(() => null);
            if (href) lienExterne = href;
          }

          log(`  [ID ${id}] Analyse IA : ${nom} — ${employeur} (${duree})`);
          const resultat = await scorerOffre({ nom, employeur, lieu, duree, tjm, description });
          score = resultat.score;
          justification = resultat.justification || '';
          lettreMotivation = resultat.lettre_motivation || '';
          statut = 'OK';

          log(`  [ID ${id}] Score : ${resultat.score}% — ${resultat.decision}`);
          if (lettreMotivation.trim()) {
            log(noyau.resumeLettre(lettreMotivation));
            log(`  → Candidature à faire manuellement sur : ${lienExterne}`);
          }
        } catch (err) {
          logErr(`  [ID ${id}] ÉCHEC : ${err.message}`);
          statut = /Page 404/.test(err.message) ? 'Expirée' : 'KO';
        } finally {
          await jobPage.close().catch(() => {});
        }

        appendRowToCsv({
          Source: 'Welcome To Jungle',
          ID_offre: id,
          // L'annonce, pas le site externe : c'est elle qui sert a reconnaitre une
          // offre deja lue, et le bouton Postuler y mene.
          'Lien offre': jobUrlInterne,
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
          candidature: 'À faire manuellement (site externe)',
        });

        if (statut === 'OK') nouvelles++;
        else echecs++;

        await sleep(1500 + Math.random() * 1500);
      }

      // Passage à la page suivante via le bouton "Next Page"
      if (pageNum < totalPages) {
        const boutonSuivant = page.locator('button[data-testid="job-list-pagination-arrow-next"]');
        // isDisabled() lit la propriété du bouton, pas seulement l'attribut HTML
        // que React n'écrit pas toujours.
        const estDesactive = await boutonSuivant.first().isDisabled({ timeout: 3000 }).catch(() => true);
        if (estDesactive) {
          log(`Dernière page atteinte (${pageNum}) : bouton « page suivante » désactivé.`);
          break;
        }
        await boutonSuivant.first().click();
        await page.waitForTimeout(1800);
      }
    }

    log(`\nTerminé : ${nouvelles} offre(s) traitée(s) avec succès (OK), ${echecs} échec(s) (KO), ${ignorees} déjà OK ignorée(s).`);
    prog.bilan();
    noyau.bilanSelecteurs(logWarn);
  } catch (err) {
    logErr('Erreur pendant le script : ' + err.message);
    process.exitCode = 1;   // sinon un passage coupe en route s'affichait « OK »
  } finally {
    noyau.cloturerCsv(CSV_PATH, log);   // le suivi d'abord : une candidature partie doit s'y retrouver
    await context.close().catch(() => {});
    log('Navigateur fermé.');
  }
})();