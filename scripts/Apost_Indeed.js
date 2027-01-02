const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const readline = require('readline');
const { chargerConfig, ROOT } = require('../config/config-loader');
const noyau = require('../config/noyau');
const cli = require('../config/cli');
const cvCible = require('../config/cv-cible');
let PDFDocument;
try { PDFDocument = require('pdfkit'); } catch (e) {
  console.error('ATTENTION : pdfkit requis (npm install pdfkit)');
}

const CONFIG = chargerConfig();
const AUTH_PATH         = path.join(ROOT, 'config', 'auth-indeed.json');
const CSV_PATH          = path.join(ROOT, CONFIG.fichiers.csv);
const REGLES_PATH       = path.join(ROOT, CONFIG.fichiers.regles);
// Resolution deleguee au noyau : le launcher enregistre parfois le nom nu
// du PDF, sans le dossier assets/ ou il l'a pourtant depose.
const CV_GENERIQUE = noyau.cheminCv(CONFIG, ROOT);
// Le CV joint a la candidature : celui depose dans les Reglages, ou celui que
// cvCible fabrique pour l'annonce en cours quand l'option est activee pour
// cette plateforme. Repose sur CV_GENERIQUE avant chaque offre.
let CV_PDF_PATH = CV_GENERIQUE;
const CSV_HEADERS       = ['Source','ID_offre','Lien offre','date_scrap','TJM','lieu','duree','nom','Employeur','score','justification','lettre_motivation','etat_traitement','candidature'];


// Contourner un test anti-robot est contraire aux conditions d'Indeed : la cle
// ne sert que si l'interrupteur des Reglages a ete allume expres.
const CAPTCHA_AUTO      = !!CONFIG.indeed && CONFIG.indeed.captchaAuto === true && !!CONFIG.indeed.captchaApiKey;
const CAPTCHA_API_KEY   = CAPTCHA_AUTO ? CONFIG.indeed.captchaApiKey : '';

// Nombre de sondages.
// 1 sondage = 5 secondes.
// 18 = 90 secondes maximum.
const CAPTCHA_ATTENTE_AUTO = Math.max(
    18,
    (CONFIG.indeed?.captchaAttenteAuto ?? 18)
);

const SCORE_THRESHOLD   = Number(CONFIG.indeed && CONFIG.indeed.scoreThresholdLettre) || 70;
const MAX_CANDIDATURES  = 25;
const MAX_PAGES         = Number(CONFIG.indeed && CONFIG.indeed.maxPages) || 15;

// URLs de recherche : depuis config.json (onglet Indeed du launcher) ou valeur
// par defaut. Jusqu'a trois recherches, parcourues dans le meme passage.
const INDEED_URLS       = noyau.urlsPlateforme(CONFIG, 'indeed', 'Indeed');

// -- Edge ----------------------------------------------------------------------
const EDGE_EXE_CANDIDATES = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
];
const EDGE_PROFILE_CANDIDATES = [
  path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'Edge', 'User Data'),
  path.join(process.env.USERPROFILE || '', 'AppData', 'Local', 'Microsoft', 'Edge', 'User Data'),
];

// -- Utilitaires ---------------------------------------------------------------
// -- Journal --------------------------------------------------------------
// Mise en forme commune a tous les robots (noyau.creerJournal) : meme
// horodatage, meme etiquette de robot, memes niveaux. Deux terminaux ouverts
// cote a cote se relisent enfin de la meme facon, et les avertissements
// partent sur stderr au lieu de se noyer dans le flot ordinaire.
const C = noyau.COULEURS;
const { log, logOk, logWarn, logErr, logTitre, logDetail } = noyau.creerJournal('Indeed');
const COULEUR = C;  // alias historique, encore lu plus bas
// Meme code couleur que les autres robots pour un score sur 100 : le chiffre
// porte sa propre couleur, la ligne reste neutre. Tout passer en vert annoncait
// une reussite sur un « Deconseille » a 12 %.
function couleurScore(score) {
  const n = Number(score) || 0;
  if (n >= SCORE_THRESHOLD) return C.vert + C.gras + n + '%' + C.reset;
  if (n >= 50) return C.jaune + n + '%' + C.reset;
  return C.rouge + n + '%' + C.reset;
}
function sleep(ms){ return new Promise(r => setTimeout(r, ms)); }
function sleepAleatoire(min, max){ return sleep(Math.floor(min + Math.random()*(max-min))); }

// Ferme les popups Indeed susceptibles de recouvrir le formulaire ou la liste
// d'offres (alerte email, dialogues divers, banniere cookies).
async function fermerPopupsIndeed(page){
  let fermes = 0;
  try {
    const popupAlerte = page.locator('#mosaic-desktopserpjapopup, [data-ipl-modal-id^="modal"]').first();
    if (await popupAlerte.isVisible({ timeout: 500 }).catch(() => false)) {
      const croix = popupAlerte.locator('button[aria-label="fermer" i], button[aria-label="close" i], button[aria-label="Fermer" i]').first();
      if (await croix.isVisible({ timeout: 500 }).catch(() => false)) {
        await croix.click({ timeout: 2000 }).catch(() => {});
        fermes++;
      }
    }

    const dialogues = page.locator('[role="dialog"][aria-modal="true"]:visible');
    const nb = await dialogues.count().catch(() => 0);
    for (let i = 0; i < nb; i++) {
      const dlg = dialogues.nth(i);
      if (!(await dlg.isVisible({ timeout: 300 }).catch(() => false))) continue;
      const btnFermer = dlg.locator(
        'button[aria-label="fermer" i], button[aria-label="close" i], button[title="fermer" i]'
      ).first();
      if (await btnFermer.isVisible({ timeout: 400 }).catch(() => false)) {
        await btnFermer.click({ timeout: 2000 }).catch(() => {});
        fermes++;
      }
    }

    if (await page.locator('[role="dialog"][aria-modal="true"]:visible').first().isVisible({ timeout: 300 }).catch(() => false)) {
      await page.keyboard.press('Escape').catch(() => {});
      fermes++;
    }
  } catch (_) { }

  if (fermes) log('    ✕ Popup Indeed ferme.');
  return fermes > 0;
}

// NOUVEAU : ferme la banniere cookies qui bloque les clics sur le formulaire
async function fermerBanniereCookies(page){
  try {
    const btn = page.locator('button:has-text("Tout refuser"), button:has-text("Refuser"), button[id*="reject"], button[aria-label*="refuser" i]').first();
    if (await btn.isVisible({ timeout: 800 }).catch(() => false)) {
      await btn.click({ timeout: 2000 }).catch(() => {});
      log('    Banniere cookies fermee.');
      await sleep(400);
      return true;
    }
  } catch (_) {}
  return false;
}

function trouverCheminExistant(liste){
  for(const p of liste) if(p && fs.existsSync(p)) return p;
  return null;
}
// Playwright ouvre Edge sur un profil temporaire qu'il cree lui-meme
// (launchPersistentContext('')) : rien n'exige que l'Edge de l'utilisateur soit
// ferme. Ce robot appelait pourtant « taskkill /F /IM msedge.exe », qui ne fait
// pas la difference entre une fenetre de navigation et l'Edge pilote par un
// autre robot. Deux robots lances a la suite, et le premier perdait son
// navigateur en pleine course : France Travail est mort dix-neuf secondes apres
// son demarrage, pendant la saisie de son code de securite.

// Lancement programme : personne au clavier. Une offre qui demande un test
// anti-robot est laissee « à faire manuellement », rien n'attend une saisie.
const PLANIFIE = !!process.env.APOST_PLANIFIE;
function attendreEntree(message){
  if(PLANIFIE) return Promise.resolve();
  return new Promise(resolve => {
    const rl = readline.createInterface({input:process.stdin, output:process.stdout});
    rl.question(message, () => { rl.close(); resolve(); });
  });
}

function demanderTexte(message){
  return new Promise(resolve => {
    const rl = readline.createInterface({input:process.stdin, output:process.stdout});
    rl.question(message, (rep) => { rl.close(); resolve(rep || ''); });
  });
}

// -- Mode de candidature ------------------------------------------------------
// 1 = semi-automatique : l'usager resout le CAPTCHA et clique lui-meme sur
//     "Deposer ma candidature" ; le script attend la confirmation d'Indeed.
// 2 = automatique : CAPTCHA resolu via l'API 2Captcha, clic et verification
//     par le script.
// Dans les deux modes, une page sans CAPTCHA est validee et enchainee seule.
let MODE_CANDIDATURE = 1;

async function choisirModeCandidature(){
  if (!CAPTCHA_AUTO) {
    if (!PLANIFIE) logDetail('Si Indeed affiche un test anti-robot, le robot t’attend : résous-le dans Edge.');
    return MODE_CANDIDATURE;
  }
  const { C, peindre, section } = cli;
  section('Comment veux-tu postuler ?');
  const option = (n, nom, lignes) => {
    console.log('\n  ' + peindre(C.bleu + C.gras, n) + '  ' + peindre(C.gras + C.blanc, nom));
    lignes.forEach((l) => console.log('     ' + peindre(C.gris, l)));
  };
  option('1', 'Semi-automatique  ·  gratuit', [
    'Le robot remplit la candidature et s’arrête devant le CAPTCHA.',
    'Tu le résous dans Edge, puis tu cliques sur « Déposer ma candidature ».']);
  option('2', 'Automatique  ·  crédits 2Captcha', [
    'Le CAPTCHA est résolu par 2Captcha : 50 à 90 secondes par test.',
    'Tu n’as rien à faire.']);
  console.log('\n  ' + peindre(C.gris, 'Sans CAPTCHA, le robot envoie et enchaîne tout seul dans les deux cas.') + '\n');

  for(;;){
    const rep = PLANIFIE ? '1' : (await demanderTexte('  ' + peindre(C.bleu, 'Ton choix (1 ou 2) : '))).trim();
    if(rep === '1' || rep === '2'){
      MODE_CANDIDATURE = Number(rep);
      logOk(MODE_CANDIDATURE === 1 ? 'Mode semi-automatique' : 'Mode automatique (2Captcha)');
      return MODE_CANDIDATURE;
    }
    logWarn('Tape 1 ou 2, puis Entrée.');
  }
}


// -- 2Captcha -----------------------------------------------------------------

const CAPTCHA_DEBUG = true;
function logCap(...args) {
  if (CAPTCHA_DEBUG) log('    [CAPTCHA]', ...args);
}

// ═══════════════════════════════════════════════════════════════════════════════
// DIAGNOSTIC CAPTCHA
// Objectif : comprendre pourquoi Indeed n'active pas le bouton d'envoi apres
// l'injection du token. On photographie l'etat complet (iframes, widget,
// grecaptcha, bouton, overlays) a chaque phase pour pouvoir comparer.
// ═══════════════════════════════════════════════════════════════════════════════

const SEL_BOUTONS_ENVOI =
  'button[data-testid="submit-application-button"], button[name="submit-application"], ' +
  'button[data-testid="continue-button"], button[type="submit"]';

// Branche les ecoutes console + reseau sur une page de candidature. Les appels
// reCAPTCHA et les verdicts d'Indeed passent par la : c'est la que se voit un
// token refuse.
function brancherEcoutesCaptcha(page) {
  if (!CAPTCHA_DEBUG || page.__ecoutesCaptcha) return;
  page.__ecoutesCaptcha = true;

  page.on('console', (msg) => {
    const txt = msg.text();
    if (/recaptcha|captcha|robot|grecaptcha|token|verif/i.test(txt)) {
      logCap(`[console:${msg.type()}] ${txt.slice(0, 220)}`);
    }
  });

  page.on('pageerror', (err) => {
    logCap(`[pageerror] ${String(err.message).slice(0, 220)}`);
  });

  page.on('request', (req) => {
    const u = req.url();
    if (/recaptcha|captcha|\/api2\/|userverification|indeedapply.*(submit|verif)/i.test(u)) {
      logCap(`[net >] ${req.method()} ${u.slice(0, 160)}`);
    }
  });

  page.on('response', async (res) => {
    const u = res.url();
    if (!/recaptcha\/api2\/(userverify|reload)|indeedapply.*(submit|verif)|applystart/i.test(u)) return;
    let apercu = '';
    try {
      const t = await res.text();
      apercu = t.replace(/\s+/g, ' ').slice(0, 200);
    } catch (e) { apercu = '(corps illisible)'; }
    logCap(`[net <] ${res.status()} ${u.slice(0, 120)} :: ${apercu}`);
  });

  logCap('Ecoutes console/reseau branchees sur la page de candidature.');
}

// Inventaire des iframes, y compris imbriquees, vu par Playwright.
async function inventaireIframes(page) {
  const lignes = [];
  for (const f of page.frames()) {
    const u = f.url() || '(vide)';
    // Indeed sert le widget via recaptcha.net/recaptcha/enterprise/... :
    // le chemin est "enterprise/anchor", pas "api2/anchor".
    const type = /(api2|enterprise)\/anchor/.test(u) ? 'ANCHOR (case a cocher)'
               : /(api2|enterprise)\/bframe/.test(u) ? 'BFRAME (defi images)'
               : /recaptcha/.test(u)    ? 'recaptcha (autre)'
               : /challenges\.cloudflare|turnstile/.test(u) ? 'turnstile'
               : f === page.mainFrame() ? 'MAIN' : 'autre';
    lignes.push({ type, url: u.slice(0, 150), detache: f.isDetached() });
  }
  return lignes;
}

// Etat du DOM lie au captcha et au bouton d'envoi.
async function etatDomCaptcha(page) {
  return page.evaluate((selBoutons) => {
    const visible = (el) => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      const s = window.getComputedStyle(el);
      return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && s.opacity !== '0';
    };

    // --- iframes du document ---
    const iframes = [...document.querySelectorAll('iframe')].map((f) => ({
      src: (f.getAttribute('src') || '').slice(0, 130),
      title: (f.getAttribute('title') || '').slice(0, 60),
      name: (f.getAttribute('name') || '').slice(0, 40),
      w: Math.round(f.getBoundingClientRect().width),
      h: Math.round(f.getBoundingClientRect().height),
      visible: visible(f),
    }));

    // --- widgets reCAPTCHA ---
    const widgets = [...document.querySelectorAll('.g-recaptcha, [data-sitekey], .cf-turnstile')].map((w) => ({
      classe: (w.className || '').toString().slice(0, 60),
      sitekey: w.getAttribute('data-sitekey') || '',
      callback: w.getAttribute('data-callback') || '',
      size: w.getAttribute('data-size') || '',
      badge: w.getAttribute('data-badge') || '',
      visible: visible(w),
    }));

    // --- champs g-recaptcha-response ---
    const champs = [...document.querySelectorAll('[name="g-recaptcha-response"], #g-recaptcha-response')]
      .map((c) => ({
        tag: c.tagName,
        id: c.id || '',
        longueur: (c.value || '').length,
        visible: visible(c),
        dansForm: !!c.closest('form'),
      }));

    // --- objet grecaptcha ---
    let grec = { present: false };
    try {
      if (window.grecaptcha) {
        // En mode Enterprise, l'API vit sous grecaptcha.enterprise : interroger
        // window.grecaptcha directement renvoie toujours "absent".
        const G = window.grecaptcha.enterprise || window.grecaptcha;
        let reponse = null;
        try { reponse = typeof G.getResponse === 'function' ? G.getResponse() : null; }
        catch (e) { reponse = '(getResponse a jete: ' + e.message + ')'; }
        grec = {
          present: true,
          enterprise: !!window.grecaptcha.enterprise,
          apiUtilisee: window.grecaptcha.enterprise ? 'grecaptcha.enterprise' : 'grecaptcha',
          aGetResponse: typeof G.getResponse === 'function',
          aExecute: typeof G.execute === 'function',
          longueurReponse: typeof reponse === 'string' ? reponse.length : String(reponse),
        };
      }
    } catch (e) { grec = { present: false, erreur: e.message }; }

    // --- clients ___grecaptcha_cfg : ou sont les callbacks ---
    const callbacks = [];
    try {
      const cfg = window.___grecaptcha_cfg;
      if (cfg && cfg.clients) {
        const explorer = (obj, chemin, prof, vus) => {
          if (prof > 6 || !obj || typeof obj !== 'object' || vus.has(obj)) return;
          vus.add(obj);
          for (const k in obj) {
            let v;
            try { v = obj[k]; } catch (e) { continue; }
            const p = chemin + '.' + k;
            if (typeof v === 'function' && /callback/i.test(k)) callbacks.push(p);
            else if (v && typeof v === 'object') explorer(v, p, prof + 1, vus);
          }
        };
        for (const id in cfg.clients) explorer(cfg.clients[id], 'clients.' + id, 0, new WeakSet());
      }
    } catch (e) { callbacks.push('(exploration impossible: ' + e.message + ')'); }

    // --- boutons d'envoi / continuation ---
    const boutons = [...document.querySelectorAll(selBoutons)].map((b) => {
      const propsKey = Object.keys(b).find((k) => k.startsWith('__reactProps$'));
      const props = propsKey ? b[propsKey] : null;
      const r = b.getBoundingClientRect();
      // Qui se trouve reellement sous le curseur au centre du bouton ?
      let dessus = '';
      try {
        const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (el && el !== b && !b.contains(el)) {
          dessus = `${el.tagName}.${(el.className || '').toString().slice(0, 40)}`;
        }
      } catch (e) {}
      return {
        testid: b.getAttribute('data-testid') || '',
        texte: (b.innerText || '').trim().slice(0, 45),
        disabled: !!b.disabled,
        ariaDisabled: b.getAttribute('aria-disabled') || '',
        classe: (b.className || '').toString().slice(0, 70),
        pointerEvents: window.getComputedStyle(b).pointerEvents,
        propsDisabled: props ? String(props.disabled) : '(pas de props React)',
        aOnClick: props ? typeof props.onClick === 'function' : false,
        visible: visible(b),
        recouvertPar: dessus,
      };
    });

    // --- indices textuels ---
    const corps = (document.body.innerText || '');
    const indices = [];
    for (const motif of [/pas un robot/i, /v[ée]rification/i, /r[ée]essayer/i, /erreur/i, /expir/i]) {
      const m = corps.match(motif);
      if (m) {
        const i = corps.indexOf(m[0]);
        indices.push(corps.slice(Math.max(0, i - 50), i + 90).replace(/\s+/g, ' '));
      }
    }

    return { url: location.href, iframes, widgets, champs, grec, callbacks, boutons, indices };
  }, SEL_BOUTONS_ENVOI).catch((e) => ({ erreur: e.message }));
}

// Affiche un rapport complet. `phase` sert a comparer avant / apres injection.
async function diagnostiquerCaptcha(page, phase) {
  if (!CAPTCHA_DEBUG) return null;

  logCap('');
  logCap(`╔══ DIAGNOSTIC CAPTCHA — ${phase} `.padEnd(78, '═'));

  const frames = await inventaireIframes(page).catch(() => []);
  logCap(`║ Frames Playwright (${frames.length}) :`);
  for (const f of frames) {
    logCap(`║   [${f.type}] ${f.url}${f.detache ? ' (DETACHE)' : ''}`);
  }
  if (!frames.some((f) => /ANCHOR/.test(f.type))) {
    logCap('║   !! Aucun iframe ANCHOR : le widget reCAPTCHA n\'est peut-etre pas charge.');
  }

  const d = await etatDomCaptcha(page);
  if (!d || d.erreur) {
    logCap(`║ Etat DOM illisible : ${d && d.erreur}`);
    logCap('╚'.padEnd(78, '═'));
    return d;
  }

  logCap(`║ URL : ${String(d.url).slice(0, 140)}`);

  logCap(`║ Iframes DOM (${d.iframes.length}) :`);
  for (const f of d.iframes) {
    logCap(`║   ${f.w}x${f.h} vis=${f.visible} title="${f.title}" src=${f.src}`);
  }

  logCap(`║ Widgets captcha (${d.widgets.length}) :`);
  for (const w of d.widgets) {
    logCap(`║   sitekey=${w.sitekey.slice(0, 24)} callback="${w.callback}" size=${w.size} vis=${w.visible} class=${w.classe}`);
  }
  if (d.widgets.length && !d.widgets.some((w) => w.callback)) {
    logCap('║   note: aucun data-callback → Indeed passe par un callback React interne.');
  }

  logCap(`║ Champs g-recaptcha-response (${d.champs.length}) :`);
  for (const c of d.champs) {
    logCap(`║   ${c.tag}#${c.id} longueur=${c.longueur} dansForm=${c.dansForm} vis=${c.visible}`);
  }
  if (!d.champs.length) logCap('║   !! AUCUN champ : le token n\'a nulle part ou aller.');

  logCap(`║ grecaptcha : ${JSON.stringify(d.grec)}`);
  logCap(`║ Callbacks trouves dans ___grecaptcha_cfg (${d.callbacks.length}) :`);
  for (const c of d.callbacks.slice(0, 12)) logCap(`║   ${c}`);
  if (!d.callbacks.length) {
    logCap('║   !! Aucun callback atteignable : appeler le callback du widget est impossible par ce chemin.');
  }

  logCap(`║ Boutons envoi/continuation (${d.boutons.length}) :`);
  for (const b of d.boutons) {
    logCap(`║   [${b.testid}] "${b.texte}"`);
    logCap(`║      disabled=${b.disabled} aria-disabled="${b.ariaDisabled}" props.disabled=${b.propsDisabled}`);
    logCap(`║      onClick=${b.aOnClick} pointerEvents=${b.pointerEvents} vis=${b.visible}`);
    if (b.recouvertPar) logCap(`║      !! RECOUVERT PAR : ${b.recouvertPar}`);
    logCap(`║      class=${b.classe}`);
  }
  if (!d.boutons.length) logCap('║   !! Aucun bouton d\'envoi trouve avec les selecteurs connus.');

  if (d.indices.length) {
    logCap('║ Messages de la page :');
    for (const i of d.indices.slice(0, 4)) logCap(`║   « ${i.slice(0, 130)} »`);
  }

  logCap('╚'.padEnd(78, '═'));
  logCap('');
  return d;
}

// Le formulaire de candidature propose une alerte email pre-cochee ou activable.
// On la desactive systematiquement avant d'envoyer : postuler ne doit jamais
// abonner a des alertes.
async function desactiverAlerteEmploi(page) {
  const r = await page.evaluate(() => {
    const MOTIF = /alerte|alertes|alert|nouveaux emplois|job alert/i;
    const traites = [];

    const interrupteurs = [
      ...document.querySelectorAll('input[type="checkbox"], [role="switch"], [role="checkbox"]'),
    ];

    for (const el of interrupteurs) {
      // Contexte textuel : l'element lui-meme, son label, ses 3 ancetres.
      let contexte = el.getAttribute('aria-label') || '';
      if (el.id) {
        const lab = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
        if (lab) contexte += ' ' + lab.innerText;
      }
      let p = el.parentElement;
      for (let n = 0; n < 3 && p; n++) { contexte += ' ' + (p.innerText || ''); p = p.parentElement; }
      if (!MOTIF.test(contexte)) continue;

      const actif = el.tagName === 'INPUT'
        ? !!el.checked
        : el.getAttribute('aria-checked') === 'true';

      if (!actif) { traites.push({ etat: 'deja desactive' }); continue; }

      // Un click() natif passe par le systeme d'evenements React.
      el.click();
      const apres = el.tagName === 'INPUT'
        ? !!el.checked
        : el.getAttribute('aria-checked') === 'true';
      traites.push({ etat: apres ? 'ECHEC (toujours actif)' : 'desactive' });
    }

    return traites;
  }).catch((e) => [{ etat: 'erreur: ' + e.message }]);

  if (r.length) {
    log(`    Alerte email : ${r.map((x) => x.etat).join(', ')}`);
  }
  return r;
}

// Capture ecran + HTML complet, pour analyse a froid.
async function dumpArtefactsCaptcha(page, tag) {
  if (!CAPTCHA_DEBUG) return;
  try {
    const dossier = path.join(ROOT, 'output', 'debug-captcha');
    fs.mkdirSync(dossier, { recursive: true });
    const horo = new Date().toISOString().replace(/[:.]/g, '-');
    const base = path.join(dossier, `${horo}_${tag}`);

    await page.screenshot({ path: `${base}.png`, fullPage: true }).catch(() => {});
    const html = await page.content().catch(() => '');
    if (html) fs.writeFileSync(`${base}.html`, html, 'utf8');

    logCap(`Artefacts ecrits : ${base}.png / .html`);
  } catch (e) {
    logCap(`Ecriture artefacts impossible : ${e.message}`);
  }
}

async function verifierCompte2Captcha() {
  if (!CAPTCHA_API_KEY) {
    logCap('!! Aucune cle API 2Captcha configuree (config.indeed.captchaApiKey vide).');
    return false;
  }
  logCap(`Cle API presente (longueur ${CAPTCHA_API_KEY.length})`);
  try {
    const res = await fetch('https://2captcha.com/res.php', {
      method: 'POST',
      body: new URLSearchParams({ key: CAPTCHA_API_KEY, action: 'getbalance', json: '1' }),
    });
    const data = await res.json();
    if (data.status === 1) {
      const solde = parseFloat(data.request);
      logCap(`Solde du compte : ${solde} $`);
      if (solde < 0.05) logCap('!! Solde tres bas : les taches vont echouer (ERROR_ZERO_BALANCE).');
      return true;
    }
    logCap(`!! Reponse getbalance inattendue : ${JSON.stringify(data)}`);
    return false;
  } catch (e) {
    logCap(`!! Impossible de joindre 2Captcha : ${e.message}`);
    return false;
  }
}


async function resoudreCaptcha2captcha(siteKey, pageUrl, maxAttente = CAPTCHA_ATTENTE_AUTO, options = {}) {
  logCap('--- Resolution reCAPTCHA ---');
  logCap(`siteKey  : ${siteKey}`);
  logCap(`pageUrl  : ${pageUrl}`);

  const type = options.isEnterprise
    ? 'RecaptchaV2EnterpriseTaskProxyless'
    : 'RecaptchaV2TaskProxyless';

  const task = {
    type,
    websiteURL: pageUrl,
    websiteKey: siteKey,
    isInvisible: !!options.isInvisible,
  };
  if (options.apiDomain) task.apiDomain = options.apiDomain;
  
  // >>> CORRECTION 2 : injecter enterprisePayload (data-s / data-action) si presents
  if (options.enterpriseDataS || options.enterpriseAction) {
    task.enterprisePayload = {};
    if (options.enterpriseDataS) task.enterprisePayload.s = options.enterpriseDataS;
    if (options.enterpriseAction) task.enterprisePayload.action = options.enterpriseAction;
  }
  
  if (options.userAgent) task.userAgent = options.userAgent;

  logCap(`type     : ${type}`);
  logCap(`invisible: ${task.isInvisible}`);
  if (task.apiDomain) logCap(`apiDomain: ${task.apiDomain}`);

  // Trace complete de la tache envoyee : c'est le seul moyen de comprendre un
  // refus de 2Captcha (siteKey du mauvais domaine, type enterprise absent...).
  logCap('=================================');
  logCap('Envoi de la tache a 2Captcha');
  logCap(JSON.stringify(task, null, 2));
  logCap('=================================');

  let createData;
  try {
    const createRes = await fetch('https://api.2captcha.com/createTask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientKey: CAPTCHA_API_KEY, task }),
    });
    const brut = await createRes.text();
    try {
      createData = JSON.parse(brut);
    } catch (e) {
      logCap(`!! Reponse createTask non-JSON (HTTP ${createRes.status}) : ${brut.slice(0, 200)}`);
      throw new Error(`2Captcha createTask reponse illisible : ${brut.slice(0, 100)}`);
    }
  } catch (e) {
    logCap(`!! Erreur reseau pendant createTask : ${e.message}`);
    throw e;
  }

  if (createData.errorId && createData.errorId !== 0) {
    const code = createData.errorCode || '';
    logCap(`!! Creation de tache refusee : ${code} — ${createData.errorDescription || ''}`);
    if (code === 'ERROR_RECAPTCHA_INVALID_SITEKEY') {
      logCap('   → La siteKey ne correspond pas au domaine. Verifie l\'extraction depuis l\'iframe.');
    } else if (code === 'ERROR_KEY_DOES_NOT_EXIST') {
      logCap('   → Cle API 2Captcha inconnue. Verifie config.indeed.captchaApiKey.');
    } else if (code === 'ERROR_ZERO_BALANCE') {
      logCap('   → Solde epuise.');
    }
    throw new Error(`2Captcha createTask failed: ${code || JSON.stringify(createData)}`);
  }

  logCap(`Tache creee : ID=${createData.taskId}`);
  return await attendreResultatTacheV2(createData.taskId, maxAttente);
}

async function attendreResultatTacheV2(taskId, maxAttente = CAPTCHA_ATTENTE_AUTO) {

    const debut = Date.now();
    let derniereErreur = "";

    while (true) {

        // Le delai de garde se verifie EN TETE de boucle. Verifie uniquement
        // dans la branche « processing », un statut inattendu de 2Captcha
        // (« error », un champ renomme, une reponse vide) faisait tourner cette
        // boucle indefiniment : le robot restait bloque sur une seule offre,
        // sans message, jusqu'a ce qu'on le tue a la main.
        const ecoule = Math.round((Date.now() - debut) / 1000);
        if (ecoule > maxAttente * 5) {
            throw new Error("Timeout solveur (" + ecoule + " s sans reponse exploitable de 2Captcha)");
        }

        await sleep(5000);

        let data;

        try {

            const res = await fetch(
                "https://api.2captcha.com/getTaskResult",
                {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify({
                        clientKey: CAPTCHA_API_KEY,
                        taskId
                    })
                }
            );

            data = await res.json();

        } catch (e) {

            logCap("Erreur réseau :", e.message);
            continue;

        }

        if (data.errorId && data.errorId !== 0) {

            derniereErreur = data.errorCode || "";

            logCap("Erreur :", derniereErreur);

            if (
                derniereErreur === "ERROR_CAPTCHA_UNSOLVABLE" ||
                derniereErreur === "ERROR_BAD_DUPLICATES"
            ) {

                throw new Error(derniereErreur);

            }

            continue;

        }

        if (data.status === "processing") {

            const sec = Math.round((Date.now() - debut) / 1000);

            logCap(
                `2Captcha travaille... (${sec}s)`
            );

            if (sec > maxAttente * 5)
                throw new Error("Timeout solveur");

            continue;

        }

        if (data.status === "ready") {

            const token =
                data.solution.gRecaptchaResponse ||
                data.solution.token;

            if (!token)
                throw new Error("Token vide");

            logCap(
                `Token reçu (${token.length} caractères)`
            );
logCap(
    "Début token :",
    token.substring(0,60)
);

logCap(
    "Fin token :",
    token.substring(token.length-25)
);
            return token;

        }

    }

}

// ═══════════════════════════════════════════════════════════════════════════════
// CORRECTION 1 : injection du token reCAPTCHA
// ═══════════════════════════════════════════════════════════════════════════════
async function injecterTokenRecaptcha(page, token) {
  const diag = await page.evaluate(({ tk, debug }) => {
    const rapport = {
      champsTrouves: 0, champsRemplis: 0, callbacksAppeles: 0,
      clientsGrecaptcha: 0, reactCallbacks: 0, formTrouve: false,
      tokenInjecte: false, getResponsePatched: false,
      dataCallbackAppele: false, indeedVerifyDeclenche: false,
      erreurs: []
    };

    // ═══════════════════════════════════════════════════════
    // 1. INJECTION VIA SETTER NATIF (contourne React valueTracker)
    // ═══════════════════════════════════════════════════════
    const champs = [
      document.querySelector('[name="g-recaptcha-response"]'),
      document.getElementById('g-recaptcha-response'),
      document.querySelector('textarea[name="g-recaptcha-response"]'),
    ].filter(Boolean);
    const uniques = [...new Set(champs)];

    if (uniques.length === 0) {
      const form = document.querySelector('form');
      const el = document.createElement('textarea');
      el.id = 'g-recaptcha-response';
      el.name = 'g-recaptcha-response';
      el.style.display = 'none';
      if (form) form.appendChild(el);
      else document.body.appendChild(el);
      uniques.push(el);
      rapport.erreurs.push('champ créé dynamiquement');
    }

    rapport.champsTrouves = uniques.length;

    for (const el of uniques) {
      try {
        // Technique anti-React : utiliser le setter natif du prototype
        const proto = el instanceof HTMLTextAreaElement 
          ? window.HTMLTextAreaElement.prototype 
          : window.HTMLInputElement.prototype;
        const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
        if (descriptor && descriptor.set) {
          descriptor.set.call(el, tk);
        } else {
          el.value = tk; // fallback
        }
        el.innerHTML = tk;
        el.textContent = tk;
        el.setAttribute('value', tk);

        // Déclencher les événements que React écoute
        const evtOpts = { bubbles: true, cancelable: true };
        el.dispatchEvent(new Event('focus', evtOpts));
        el.dispatchEvent(new Event('input', evtOpts));
        el.dispatchEvent(new Event('change', evtOpts));
        el.dispatchEvent(new Event('blur', evtOpts));

        // InputEvent pour React >= 16
        if (typeof InputEvent !== 'undefined') {
          el.dispatchEvent(new InputEvent('input', { ...evtOpts, data: tk, inputType: 'insertText' }));
        }

        // Déclencher les handlers React internes (__reactProps$)
        const reactPropsKey = Object.keys(el).find(k => k.startsWith('__reactProps$') || k.startsWith('_reactProps'));
        if (reactPropsKey && el[reactPropsKey]) {
          const props = el[reactPropsKey];
          if (props.onChange) {
            props.onChange({ target: el, currentTarget: el, type: 'change', bubbles: true, nativeEvent: new Event('change', evtOpts) });
            rapport.reactCallbacks++;
          }
          if (props.onInput) {
            props.onInput({ target: el, currentTarget: el, type: 'input', bubbles: true });
            rapport.reactCallbacks++;
          }
          if (props.onBlur) {
            props.onBlur({ target: el, currentTarget: el, type: 'blur' });
            rapport.reactCallbacks++;
          }
        }

        // _valueTracker (React legacy) : forcer le dirty check
        const trackerKey = Object.keys(el).find(k => k.includes('valueTracker') || k.includes('_valueTracker'));
        if (trackerKey && el[trackerKey]) {
          try { el[trackerKey].setValue(''); } catch(e) {}
        }

        if (el.value === tk) rapport.champsRemplis++;
      } catch (e) {
        rapport.erreurs.push('champ: ' + e.message);
      }
    }

    // ═══════════════════════════════════════════════════════
    // 2. PATCH grecaptcha.getResponse() (Enterprise + standard)
    // ═══════════════════════════════════════════════════════
    try {
      if (window.grecaptcha) {
        if (window.grecaptcha.enterprise && window.grecaptcha.enterprise.getResponse) {
          window.grecaptcha.enterprise.getResponse = function(...args) { return tk; };
          rapport.getResponsePatched = true;
        }
        if (window.grecaptcha.getResponse) {
          window.grecaptcha.getResponse = function(...args) { return tk; };
          rapport.getResponsePatched = true;
        }
        // Patcher aussi execute() pour les invisibles
        if (window.grecaptcha.execute) {
          const origExecute = window.grecaptcha.execute;
          window.grecaptcha.execute = function(...args) {
            if (args[1] && typeof args[1].callback === 'function') {
              args[1].callback(tk);
              rapport.callbacksAppeles++;
            }
            return origExecute.apply(this, args);
          };
        }
      }
    } catch (e) {
      rapport.erreurs.push('patch getResponse: ' + e.message);
    }

    // ═══════════════════════════════════════════════════════
    // 3. CALLBACKS via ___grecaptcha_cfg (avec WeakSet anti-boucle)
    // ═══════════════════════════════════════════════════════
    if (window.___grecaptcha_cfg && window.___grecaptcha_cfg.clients) {
      const clients = window.___grecaptcha_cfg.clients;
      rapport.clientsGrecaptcha = Object.keys(clients).length;

      // Indeed instancie DEUX widgets sur review-module :
      //   - un visible ("Je ne suis pas un robot"), reponse vide : notre cible ;
      //   - un invisible, deja resolu par Indeed (~2400 caracteres).
      // Declencher le callback du second avec notre token ecraserait un etat
      // valide. On ne traite donc que les clients dont la reponse est vide.
      const reponseDuClient = (id) => {
        const ta = document.querySelector(
          id === '0' ? '#g-recaptcha-response' : '#g-recaptcha-response-' + id
        );
        return (ta && ta.value) ? ta.value.length : 0;
      };

      for (const clientId in clients) {
        const client = clients[clientId];
        if (!client) continue;

        if (reponseDuClient(clientId) > 20) {
          rapport.erreurs.push('client ' + clientId + ' ignore (deja resolu)');
          continue;
        }
        const chercher = (obj, depth = 0, seen = new WeakSet()) => {
          if (depth > 8) return;
          if (!obj || typeof obj !== 'object') return;
          if (seen.has(obj)) return;
          seen.add(obj);
          for (const key in obj) {
            try {
              const v = obj[key];
              if ((key === 'callback' || key === 'sitekey-callback' || key === 'promise-callback' || key === 'error-callback') && typeof v === 'function') {
                v(tk);
                rapport.callbacksAppeles++;
              } else if (v && typeof v === 'object') {
                chercher(v, depth + 1, seen);
              }
            } catch (e) {}
          }
        };
        chercher(client);
      }
    }

    // ═══════════════════════════════════════════════════════
    // 4. data-callback EXPLICITE sur le widget
    // ═══════════════════════════════════════════════════════
    try {
      const divRecaptcha = document.querySelector('.g-recaptcha, [data-sitekey]');
      if (divRecaptcha) {
        const cbName = divRecaptcha.getAttribute('data-callback');
        if (cbName && window[cbName] && typeof window[cbName] === 'function') {
          window[cbName](tk);
          rapport.dataCallbackAppele = true;
        }
      }
    } catch (e) {
      rapport.erreurs.push('data-callback: ' + e.message);
    }

    // ═══════════════════════════════════════════════════════
    // 5. CALLBACKS REACT INTERNES INDEED (Smart Apply 2026)
    // ═══════════════════════════════════════════════════════
    try {
      // Indeed enveloppe le widget dans un composant React. On declenche ses
      // callbacks onVerify / onSuccess / onChange.
      //
      // ATTENTION : ne JAMAIS balayer document.querySelectorAll('*'). Appeler
      // aveuglement tous les onChange de la page active aussi ceux qui n'ont
      // rien a voir — notamment le toggle "Recevoir des alertes par email",
      // ce qui declenche un abonnement. On se limite donc au widget reCAPTCHA
      // et a ses ancetres directs.
      const ancres = [
        ...document.querySelectorAll(
          'iframe[src*="recaptcha"], .g-recaptcha, [data-sitekey], ' +
          '[name="g-recaptcha-response"], #g-recaptcha-response'
        ),
      ];

      const cibles = new Set();
      for (const ancre of ancres) {
        let el = ancre;
        // Les ancetres portent le composant React qui expose onVerify/onChange.
        for (let n = 0; n < 10 && el && el !== document.body; n++) {
          cibles.add(el);
          el = el.parentElement;
        }
      }

      // Filet de securite : on refuse toute cible qui porte ou contient un
      // interrupteur (alerte email, consentement...).
      const EST_INTERRUPTEUR = (el) =>
        el.matches('input[type="checkbox"], [role="switch"], [role="checkbox"]') ||
        !!el.querySelector('input[type="checkbox"], [role="switch"], [role="checkbox"]');

      for (const el of cibles) {
        if (EST_INTERRUPTEUR(el)) { rapport.erreurs.push('cible ignoree (interrupteur)'); continue; }
        const fiberKey = Object.keys(el).find(k => k.startsWith('__reactFiber$') || k.startsWith('_reactFiber$'));
        const propsKey = Object.keys(el).find(k => k.startsWith('__reactProps$') || k.startsWith('_reactProps$'));
        
        if (propsKey && el[propsKey]) {
          const props = el[propsKey];
          // Callbacks typiques d'Indeed / reCAPTCHA wrappers
          const cbNames = ['onVerify', 'onSuccess', 'onChange', 'onRecaptchaVerify', 'handleVerify', 'onCaptchaVerify'];
          for (const cbName of cbNames) {
            if (typeof props[cbName] === 'function') {
              try {
                props[cbName](tk);
                rapport.indeedVerifyDeclenche = true;
                rapport.reactCallbacks++;
              } catch(e) {}
            }
          }
        }

        // Chercher dans le fiber (memoizedProps) pour React 18+
        if (fiberKey && el[fiberKey]) {
          let fiber = el[fiberKey];
          let depth = 0;
          while (fiber && depth < 12) {
            if (fiber.memoizedProps) {
              const mp = fiber.memoizedProps;
              const cbNames = ['onVerify', 'onSuccess', 'onChange', 'onRecaptchaVerify', 'handleVerify', 'onCaptchaVerify'];
              for (const cbName of cbNames) {
                if (typeof mp[cbName] === 'function') {
                  try {
                    mp[cbName](tk);
                    rapport.indeedVerifyDeclenche = true;
                    rapport.reactCallbacks++;
                  } catch(e) {}
                }
              }
            }
            fiber = fiber.return; // parent fiber
            depth++;
          }
        }
      }
    } catch (e) {
      rapport.erreurs.push('react-indeed: ' + e.message);
    }

    // ═══════════════════════════════════════════════════════
    // 6. DÉCLENCHEMENT FORMULAIRE + EVENTS GLOBALS
    // ═══════════════════════════════════════════════════════
    const form = document.querySelector('form');
    if (form) {
      rapport.formTrouve = true;
      form.dispatchEvent(new Event('change', { bubbles: true }));
      form.dispatchEvent(new Event('input', { bubbles: true }));
      // Forcer la validation HTML5
      if (typeof form.reportValidity === 'function') {
        form.reportValidity();
      }
    }
    document.dispatchEvent(new Event('change', { bubbles: true }));
    
    // Événement personnalisé qu'Indeed pourrait écouter
    document.dispatchEvent(new CustomEvent('g-recaptcha-response', { detail: tk, bubbles: true }));
    window.dispatchEvent(new Event('resize')); // Force parfois un re-render React

    // ═══════════════════════════════════════════════════════
    // 7. MASQUER LE WIDGET (évite double détection)
    // En mode debug on laisse le widget visible : le masquer empeche
    // d'observer l'etat reel des iframes reCAPTCHA apres injection.
    // ═══════════════════════════════════════════════════════
    if (!debug) {
      try {
        document.querySelectorAll('.g-recaptcha, iframe[src*="recaptcha"]').forEach(el => {
          el.style.display = 'none';
          el.style.visibility = 'hidden';
          el.style.height = '0';
          el.style.width = '0';
        });
      } catch (e) {}
    } else {
      rapport.erreurs.push('widget laisse visible (mode debug)');
    }

    // ═══════════════════════════════════════════════════════
    // 8. VÉRIFICATION FINALE
    // ═══════════════════════════════════════════════════════
    const verif = document.querySelector('[name="g-recaptcha-response"]');
    rapport.tokenInjecte = verif && verif.value === tk;

    return rapport;
  }, { tk: token, debug: CAPTCHA_DEBUG });

  logCap('--- Injection du token (Indeed 2026) ---');
  logCap(`Champs g-recaptcha-response : ${diag.champsTrouves} trouvé(s), ${diag.champsRemplis} rempli(s)`);
  logCap(`Clients grecaptcha : ${diag.clientsGrecaptcha}, callbacks grecaptcha : ${diag.callbacksAppeles}`);
  logCap(`Callbacks React déclenchés : ${diag.reactCallbacks}`);
  logCap(`getResponse patche : ${diag.getResponsePatched}`);
  logCap(`data-callback declenche : ${diag.dataCallbackAppele}`);
  logCap(`Indeed verify declenche : ${diag.indeedVerifyDeclenche}`);
  logCap(`Formulaire <form> : ${diag.formTrouve ? 'oui' : 'NON'}`);
  logCap(`Token survivant apres injection : ${diag.tokenInjecte ? 'OUI' : 'NON'}`);
  if (diag.erreurs.length) logCap(`Remarques : ${diag.erreurs.join(' | ')}`);

  if (diag.champsTrouves === 0) {
    logCap('!! AUCUN champ g-recaptcha-response — le token n\'a nulle part où aller.');
  }

  // Attendre que React propage le state
  await sleep(3000);

  // Vérification post-injection
  const valeurApres = await page.evaluate(() => {
    const el = document.querySelector('[name="g-recaptcha-response"]');
    return el ? { present: true, longueur: (el.value || '').length } : { present: false, longueur: 0 };
  });
  if (valeurApres.present) {
    logCap(`Apres 3s, champ = ${valeurApres.longueur} caracteres ${valeurApres.longueur > 20 ? '(OK)' : '(!! VIDE)'}`);
  }

  // ═══════════════════════════════════════════════════════
  // 8. OBSERVATION DU BOUTON (sans le forcer)
  //
  // L'ancienne version supprimait ici l'attribut "disabled" et cliquait de
  // force. Deux consequences : le serveur refusait quand meme l'envoi, et
  // surtout tout controle ulterieur voyait un bouton "actif" alors qu'Indeed
  // ne l'avait jamais valide. On se contente donc d'observer.
  // ═══════════════════════════════════════════════════════
  logCap('Surveillance de l\'activation du bouton pendant 15 s...');
  let activeALa = -1;
  for (let t = 1; t <= 15; t++) {
    await sleep(1000);
    const actif = await page.evaluate((sel) => {
      const btn = document.querySelector(sel);
      if (!btn) return null;
      return !btn.disabled && btn.getAttribute('aria-disabled') !== 'true';
    }, SEL_BOUTONS_ENVOI).catch(() => null);

    if (actif === null) { if (t === 1) logCap('Bouton introuvable avec les selecteurs connus.'); continue; }
    if (actif) { activeALa = t; break; }
  }

  if (activeALa > 0) {
    logCap(`✓ Bouton active par Indeed apres ${activeALa} s : le token a ete accepte.`);
  } else {
    logCap('!! Bouton toujours desactive apres 15 s : Indeed n\'a pas accepte le token.');
    logCap('   → le widget n\'a pas notifie React (callback non declenche cote Indeed).');
    await diagnostiquerCaptcha(page, 'APRES injection — bouton toujours inactif');
    await dumpArtefactsCaptcha(page, 'token-refuse');
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// CORRECTION 2 : extraction de la siteKey
// ═══════════════════════════════════════════════════════════════════════════════
async function extraireSiteKey(page) {
  logCap('--- Extraction de la siteKey ---');

  try {
    await page.waitForSelector('iframe[src*="recaptcha"], .g-recaptcha, [data-sitekey]', { timeout: 8000 });
  } catch (e) {
    logCap('Timeout en attendant le reCAPTCHA dans le DOM');
  }

  const infos = await page.evaluate(() => {
    const res = {
      siteKey: null,
      source: null,
      isInvisible: false,
      isEnterprise: false,
      nbIframesRecaptcha: 0,
      srcScripts: [],
      elementsSitekey: [],
      iframeSrc: null,
      enterpriseDataS: '',
      enterpriseAction: ''
    };

    document.querySelectorAll('[data-sitekey]').forEach((el) => {
      res.elementsSitekey.push({
        tag: el.tagName.toLowerCase(),
        classe: el.className || '',
        sitekey: el.getAttribute('data-sitekey'),
        size: el.getAttribute('data-size') || '',
      });
    });

    res.nbIframesRecaptcha = document.querySelectorAll('iframe[src*="recaptcha"]').length;

    document.querySelectorAll('script[src]').forEach((s) => {
      const src = s.getAttribute('src') || '';
      if (/recaptcha|gstatic|google/.test(src)) res.srcScripts.push(src);
    });

    res.isEnterprise = res.srcScripts.some((s) => /enterprise\.js/.test(s));

    for (const f of document.querySelectorAll('iframe[src*="recaptcha"]')) {
      const src = f.getAttribute('src') || '';
      if (/badge|bfframe|anchor\?ar/.test(src) && !/[?&]k=/.test(src)) continue;
      const m = src.match(/[?&]k=([A-Za-z0-9_-]+)/);
      if (m) {
        res.siteKey = m[1];
        res.source = 'iframe reCAPTCHA (k=)';
        res.isEnterprise = /\/recaptcha\/enterprise\//.test(src) || res.isEnterprise;
        res.isInvisible = /[?&]size=invisible/.test(src);
        res.iframeSrc = src.slice(0, 160);
        return res;
      }
    }

    const div = document.querySelector('.g-recaptcha');
    if (div) {
      res.siteKey = div.getAttribute('data-sitekey');
      res.source = '.g-recaptcha[data-sitekey]';
      res.isInvisible = (div.getAttribute('data-size') || '') === 'invisible';
      // >>> CORRECTION 1a : recuperer data-s et data-action
      res.enterpriseDataS = div.getAttribute('data-s') || '';
      res.enterpriseAction = div.getAttribute('data-action') || '';
      return res;
    }

    const div2 = document.querySelector('[data-sitekey]');
    if (div2) {
      res.siteKey = div2.getAttribute('data-sitekey');
      res.source = '[data-sitekey]';
      res.isInvisible = (div2.getAttribute('data-size') || '') === 'invisible';
      // >>> CORRECTION 1b : recuperer data-s et data-action
      res.enterpriseDataS = div2.getAttribute('data-s') || '';
      res.enterpriseAction = div2.getAttribute('data-action') || '';
      return res;
    }

    for (const src of res.srcScripts) {
      const m = src.match(/render=([A-Za-z0-9_-]+)/);
      if (m && m[1] !== 'explicit') {
        res.siteKey = m[1];
        res.source = 'script render= (ATTENTION : probablement v3)';
        return res;
      }
    }

    for (const s of document.querySelectorAll('script:not([src])')) {
      const m = (s.textContent || '').match(/["']?sitekey["']?\s*[:=]\s*["']([A-Za-z0-9_-]{30,})["']/i);
      if (m) {
        res.siteKey = m[1];
        res.source = 'script inline';
        return res;
      }
    }

    return res;
  });

  logCap(`iframes reCAPTCHA : ${infos.nbIframesRecaptcha}`);
  if (infos.elementsSitekey.length) {
    infos.elementsSitekey.forEach((e, i) => {
      logCap(`  element #${i + 1} : <${e.tag}> sitekey="${e.sitekey}" size="${e.size}"`);
    });
  }
  if (infos.srcScripts.length) {
    infos.srcScripts.forEach((s) => logCap(`  script : ${s.slice(0, 120)}`));
  }

  if (!infos.siteKey) {
    logCap('!! siteKey INTROUVABLE.');
    const cleIframe = await page.evaluate(() => {
      for (const f of document.querySelectorAll('iframe')) {
        const src = f.getAttribute('src') || '';
        if (!src.includes('recaptcha')) continue;
        const m = src.match(/[?&]k=([A-Za-z0-9_-]+)/);
        if (m) return m[1];
      }
      return null;
    });
    if (cleIframe) {
      logCap(`   → siteKey extraite de l'iframe : ${cleIframe}`);
      infos.siteKey = cleIframe;
      infos.source = 'iframe fallback';
    } else {
      return null;
    }
  }

  logCap(`siteKey retenue : ${infos.siteKey}`);
  logCap(`  source     : ${infos.source}`);
  logCap(`  invisible  : ${infos.isInvisible}`);
  logCap(`  enterprise : ${infos.isEnterprise}`);
  if (/render=/.test(infos.source || '')) {
    logCap('!! Cle probablement v3 — utiliser RecaptchaV3TaskProxyless ou resoudre manuellement');
  }

  // >>> CORRECTION 1c : stocker data-s et data-action dans le contexte
  extraireSiteKey.dernierContexte = {
    isInvisible: infos.isInvisible,
    isEnterprise: infos.isEnterprise,
    source: infos.source,
    apiDomain: /recaptcha\.net/.test(infos.iframeSrc || '') ? 'recaptcha.net' : undefined,
    enterpriseDataS: infos.enterpriseDataS || '',
    enterpriseAction: infos.enterpriseAction || '',
  };
  return infos.siteKey;
}

// -- Cloudflare Turnstile (page connexion) --
async function extraireTurnstileParams(page) {
  const params = await page.evaluate(() => {
    return new Promise((resolve) => {
      const i = setInterval(() => {
        if (window.turnstile) {
          clearInterval(i);
          const originalRender = window.turnstile.render;
          window.turnstile.render = (a, b) => {
            const p = {
              websiteKey: b.sitekey,
              websiteURL: window.location.href,
              data: b.cData || '',
              pagedata: b.chlPageData || '',
              action: b.action || '',
              userAgent: navigator.userAgent
            };
            if (b.callback) window.tsCallback = b.callback;
            resolve(p);
            return originalRender(a, b);
          };
        }
      }, 100);
      setTimeout(() => resolve(null), 8000);
    });
  });
  return params;
}

async function extraireTurnstileSiteKey(page) {
  const siteKey = await page.evaluate(() => {
    const div = document.querySelector('.cf-turnstile');
    if (div) return div.getAttribute('data-sitekey');
    for (const el of document.querySelectorAll('[data-sitekey]')) {
      if (el.closest('.g-recaptcha, [data-testid="captcha"]')) continue;
      if ((el.className || '').includes('g-recaptcha')) continue;
      const cle = el.getAttribute('data-sitekey') || '';
      if (/^6L/.test(cle)) continue;
      return cle;
    }
    return null;
  });
  if (siteKey) return { websiteKey: siteKey, websiteURL: page.url(), data: '', pagedata: '', action: '' };

  const params = await extraireTurnstileParams(page);
  if (params) return params;

  const scriptKey = await page.evaluate(() => {
    const scripts = document.querySelectorAll('script');
    for (const s of scripts) {
      const text = s.textContent || '';
      const m = text.match(/sitekey["\']?\s*[:=]\s*["\']([A-Za-z0-9_-]+)["\']/);
      if (m && !/^6L/.test(m[1])) return m[1];
      const src = s.getAttribute('src') || '';
      const m2 = src.match(/render=([A-Za-z0-9_-]+)/);
      if (m2 && !/^6L/.test(m2[1])) return m2[1];
    }
    return null;
  });
  if (scriptKey) return { websiteKey: scriptKey, websiteURL: page.url(), data: '', pagedata: '', action: '' };

  return null;
}

async function resoudreTurnstile2Captcha(params, maxAttente = CAPTCHA_ATTENTE_AUTO) {
  log('    [2Captcha] Envoi tache Turnstile...');
  const task = {
    type: 'TurnstileTaskProxyless',
    websiteURL: params.websiteURL,
    websiteKey: params.websiteKey,
  };
  if (params.data) task.data = params.data;
  if (params.pagedata) task.pagedata = params.pagedata;
  if (params.action) task.action = params.action;

  const createRes = await fetch('https://api.2captcha.com/createTask', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientKey: CAPTCHA_API_KEY, task }),
  });
  const createData = await createRes.json();
  if (createData.errorId !== 0) {
    throw new Error(`2Captcha createTask failed: ${createData.errorDescription || JSON.stringify(createData)}`);
  }
  log(`    [2Captcha] Tache Turnstile creee: ID=${createData.taskId}`);

  for (let i = 0; i < maxAttente; i++) {
    await sleep(5000);
    const resultRes = await fetch('https://api.2captcha.com/getTaskResult', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientKey: CAPTCHA_API_KEY, taskId: createData.taskId }),
    });
    const resultData = await resultRes.json();
    if (resultData.status === 'ready') {
      log('    [2Captcha] Token Turnstile recu !');
      return resultData.solution;
    }
    if (resultData.status === 'processing') {
      log(`    [2Captcha] Turnstile en cours... (${i + 1}/${maxAttente})`);
      continue;
    }
    throw new Error(`2Captcha getTaskResult failed: ${JSON.stringify(resultData)}`);
  }
  throw new Error(`2Captcha Turnstile: delai d'attente depasse`);
}

async function injecterTokenTurnstile(page, token) {
  await page.evaluate((tk) => {
    const el = document.querySelector('[name="cf-turnstile-response"]');
    if (el) el.value = tk;
    const el2 = document.getElementById('cf-turnstile-response');
    if (el2) el2.value = tk;
    const el3 = document.querySelector('[name="g-recaptcha-response"]');
    if (el3) el3.value = tk;
    if (window.tsCallback && typeof window.tsCallback === 'function') {
      window.tsCallback(tk);
    }
    const form = document.querySelector('form');
    if (form) {
      form.dispatchEvent(new Event('submit', { bubbles: true }));
    }
  }, token);
  log('    [2Captcha] Token Turnstile injecte + events dispatches.');
}

async function resoudreCloudflareTurnstile(page) {
  log('    [2Captcha] Detection Cloudflare Turnstile...');
  const params = await extraireTurnstileSiteKey(page);
  if (!params || !params.websiteKey) {
    throw new Error('SiteKey Turnstile introuvable sur la page');
  }
  log(`    [2Captcha] Turnstile siteKey: ${params.websiteKey}`);
  if (params.data) log(`    [2Captcha] Turnstile data: ${params.data}`);
  if (params.action) log(`    [2Captcha] Turnstile action: ${params.action}`);

  const solution = await resoudreTurnstile2Captcha(params);
  await injecterTokenTurnstile(page, solution.token);

  if (solution.userAgent) {
    log(`    [2Captcha] UserAgent recommande: ${solution.userAgent}`);
  }

  log('    ✓  Cloudflare Turnstile resolu automatiquement.');
  return true;
}

async function passerLaMainPourCaptcha(page, contexte = 'candidature') {
  if (PLANIFIE) return false;
  log('');
  log('  ┌──────────────────────────────────────────────────────────────┐');
  log('  │  Indeed demande un test anti-robot.                          │');
  log('  │  Resous-le toi-meme dans la fenetre Edge qui vient de        │');
  log('  │  s\'ouvrir au premier plan, puis reviens ici.                 │');
  log('  │  Le script reprend tout seul des que le test disparait.      │');
  log('  └──────────────────────────────────────────────────────────────┘');
  log(`  (contexte : ${contexte} — ${page.url().slice(0, 80)})`);

  await page.bringToFront().catch(() => {});

  const SELECTEUR = 'iframe[title*="reCAPTCHA"], iframe[src*="google.com/recaptcha"], '
    + 'iframe[src*="recaptcha.net"], .g-recaptcha, .cf-turnstile, '
    + 'iframe[src*="challenges.cloudflare"], iframe[src*="turnstile"]';
  const ATTENTE_MAX_MS = 5 * 60 * 1000;
  const debut = Date.now();
  let dernierRappel = 0;

  while (Date.now() - debut < ATTENTE_MAX_MS) {
    // Un reCAPTCHA valide reste affiche, coche : sa reponse remplie suffit.
    const rempli = await page.evaluate(() => [...document.querySelectorAll('[name="g-recaptcha-response"], [name="cf-turnstile-response"]')]
      .some((e) => (e.value || '').length > 20)).catch(() => false);
    const encore = !rempli && await page.locator(SELECTEUR).first()
      .isVisible({ timeout: 1000 }).catch(() => false);
    if (!encore) {
      log(`  ✓  Test resolu en ${Math.round((Date.now() - debut) / 1000)} s : reprise de la candidature.`);
      await sleep(1200);
      return true;
    }
    const ecoule = Math.round((Date.now() - debut) / 1000);
    if (ecoule - dernierRappel >= 30) {
      dernierRappel = ecoule;
      log(`  … toujours en attente (${ecoule} s). La fenetre Edge attend ton clic.`);
    }
    await sleep(2000);
  }

  log('  ⚠ Test toujours affiche apres 5 minutes : cette offre est passee.');
  return false;
}



// ═══════════════════════════════════════════════════════════════════════════════
// CORRECTION 3 : detection/resolution unifiee
// ═══════════════════════════════════════════════════════════════════════════════
async function detecterEtResoudreCaptcha(page, contexte = 'candidature') {
  await sleep(1500);

  // Mode manuel : rien ne part vers 2Captcha, quel que soit l'appelant.
  if (MODE_CANDIDATURE === 1) {
    const present = await page.locator('iframe[title*="reCAPTCHA"], iframe[src*="recaptcha.net"], .g-recaptcha, .cf-turnstile, iframe[src*="challenges.cloudflare"]')
      .first().isVisible({ timeout: 1000 }).catch(() => false);
    return present && (await passerLaMainPourCaptcha(page, contexte)) ? 'manuel' : null;
  }

  // Photo de l'etat initial : sert de reference pour comparer apres injection.
  brancherEcoutesCaptcha(page);
  await diagnostiquerCaptcha(page, `AVANT resolution (${contexte})`);
  await dumpArtefactsCaptcha(page, 'avant-resolution');

  // >>> CORRECTION : ne pas relancer si token déjà injecté
  const tokenDejaPresent = await page.evaluate(() => {
    const el = document.querySelector('[name="g-recaptcha-response"]');
    return el && (el.value || '').length > 20;
  });
  if (tokenDejaPresent) {
    logCap('Token déjà présent sur la page, skip résolution.');
    return 'recaptcha';
  }

  const recaptchaVisible = await page.locator(
    'iframe[title*="reCAPTCHA"], iframe[src*="google.com/recaptcha"], iframe[src*="recaptcha.net"], .g-recaptcha'
  ).first().isVisible({timeout:3000}).catch(()=>false);
  
  if (recaptchaVisible) {
    log(`    [2Captcha] reCAPTCHA detecte (${contexte})`);
    logCap(`URL : ${page.url()}`);

    await verifierCompte2Captcha();

    const siteKey = await extraireSiteKey(page);
    if (!siteKey) throw new Error('SiteKey reCAPTCHA introuvable');

    const ctx = extraireSiteKey.dernierContexte || {};
    
    // >>> CORRECTION 3 : forcer V2 standard pour les CAPTCHA visibles (faux positif Enterprise Indeed)
    let taskType = 'RecaptchaV2TaskProxyless';
    if (ctx.isEnterprise && ctx.isInvisible) {
      // Vrai Enterprise uniquement si invisible + enterprise confirmé
      taskType = 'RecaptchaV2EnterpriseTaskProxyless';
    }
    
    logCap(`Type de tache 2Captcha : ${taskType}`);
    if (ctx.isEnterprise && !ctx.isInvisible) {
      logCap('!! Forcage V2 standard : Indeed visible detecte comme Enterprise → faux positif');
    }

    // Enterprise invisible = delai allongé (18 sondages = 90s), standard = delai config
    const maxAttente = (ctx.isEnterprise && ctx.isInvisible) ? 18 : CAPTCHA_ATTENTE_AUTO;
    logCap(`Delai d'attente : ${maxAttente} sondages (${maxAttente * 5}s)`);

    const debutResolution = Date.now();
    let token;
    try {
      token = await resoudreCaptcha2captcha(siteKey, page.url(), maxAttente, {
        isInvisible: ctx.isInvisible,
        isEnterprise: ctx.isEnterprise && ctx.isInvisible, // seulement si invisible
        apiDomain: ctx.apiDomain,
        enterpriseDataS: ctx.enterpriseDataS,
        enterpriseAction: ctx.enterpriseAction,
      });
    } catch (e) {
      // Solveur trop lent ou en echec : on ne perd pas l'offre, on te la passe.
      logCap(`!! Solveur indisponible apres ${maxAttente * 5} s : ${e.message}`);
      if (await passerLaMainPourCaptcha(page, contexte)) return 'recaptcha-manuel';
      throw e;
    }

    logCap(`Resolution totale : ${Math.round((Date.now() - debutResolution) / 1000)}s`);

    await injecterTokenRecaptcha(page, token);
    await sleep(2000);

    // Verifier que le token est bien injecte
    const tokenSurPage = await page.evaluate(() => {
      const el = document.querySelector('[name="g-recaptcha-response"]');
      return el ? (el.value || '').length > 20 : false;
    });

    if (!tokenSurPage) {
      logCap('!! Token non present sur la page apres injection.');
      return 'recaptcha-partial';
    }

    // reCAPTCHA invisible : on observe, sans debloquer artificiellement.
    if (ctx.isInvisible) {
      const btnActif = await page.locator(
        'button[data-testid="submit-application-button"]:not([disabled]), button[data-testid="continue-button"]:not([disabled])'
      ).first().isVisible({ timeout: 2000 }).catch(() => false);
      if (!btnActif) {
        logCap('reCAPTCHA invisible : bouton toujours desactive apres injection.');
        await diagnostiquerCaptcha(page, 'reCAPTCHA INVISIBLE — bouton inactif');
        await dumpArtefactsCaptcha(page, 'invisible-bouton-inactif');
        return 'recaptcha-partial';
      }
    }

    logCap('✓ reCAPTCHA resolu et token injecte.');
    return 'recaptcha';
  }

  const turnstileVisible = await page.locator('.cf-turnstile, iframe[src*="challenges.cloudflare"], iframe[src*="turnstile"]').first()
    .isVisible({timeout:3000}).catch(()=>false);
  const turnstileDiv = await page.locator('.cf-turnstile, [name="cf-turnstile-response"]').first()
    .isVisible({timeout:3000}).catch(()=>false);
    
  if (turnstileVisible || turnstileDiv) {
    log(`    [2Captcha] Cloudflare Turnstile detecte (${contexte})`);
    try {
      await resoudreCloudflareTurnstile(page);
    } catch (e) {
      logCap(`!! Solveur Turnstile indisponible : ${e.message}`);
      if (await passerLaMainPourCaptcha(page, contexte)) return 'turnstile-manuel';
      throw e;
    }
    return 'turnstile';
  }

  const inventaire = await page.evaluate(() => ({
    nbIframes: document.querySelectorAll('iframe').length,
    iframes: [...document.querySelectorAll('iframe')].map((f) => ({
      title: f.getAttribute('title') || '',
      src: (f.getAttribute('src') || '').slice(0, 90),
    })).slice(0, 8),
    sitekeys: document.querySelectorAll('[data-sitekey]').length,
    texteCaptcha: /captcha|robot|verification|verification/i.test((document.body && document.body.innerText) || ''),
  })).catch(() => null);

  if (inventaire) {
    logCap(`Aucun captcha detecte (${contexte}).`);
    logCap(`  iframes : ${inventaire.nbIframes}, [data-sitekey] : ${inventaire.sitekeys}`);
    if (inventaire.texteCaptcha) {
      logCap('  !! Page mentionne captcha/robot — detection manquee :');
      inventaire.iframes.forEach((f, i) => logCap(`     iframe #${i + 1} title="${f.title}" src="${f.src}"`));
    }
  }

  return null;
}

// -- CSV ----------------------------------------------------------------------
function csvEscape(v){
  const s = (v===undefined||v===null)?'':String(v);
  return (s.includes('"')||s.includes(';')||s.includes('\n')||s.includes('\r'))
    ? `"${s.replace(/"/g,'""')}"` : s;
}
function parseCsvContent(content){
  const rows=[]; let row=[],field='',dg=false;
  for(let i=0;i<content.length;i++){
    const c=content[i];
    if(dg){ if(c==='"'&&content[i+1]==='"'){field+='"';i++;} else if(c==='"'){dg=false;} else{field+=c;} }
    else if(c==='"'){dg=true;}
    else if(c===';'){row.push(field);field='';}
    else if(c==='\r'){/* skip */}
    else if(c==='\n'){row.push(field);field='';rows.push(row);row=[];}
    else{field+=c;}
  }
  if(field.length>0||row.length>0){row.push(field);rows.push(row);}
  return rows;
}
function readExistingCsv(){
  if(!fs.existsSync(CSV_PATH)) return {statutParUrl:new Map(), maxId:0};
  const content = fs.readFileSync(CSV_PATH,'utf-8').replace(/^\uFEFF/,'');
  const rows = parseCsvContent(content);
  const statutParUrl = new Map(); let maxId=0;
  const idxId=CSV_HEADERS.indexOf('ID_offre'), idxUrl=CSV_HEADERS.indexOf('Lien offre'), idxSt=CSV_HEADERS.indexOf('etat_traitement');
  for(let i=1;i<rows.length;i++){
    const cols=rows[i]; if(cols.length<CSV_HEADERS.length) continue;
    const id=parseInt(cols[idxId],10); if(!isNaN(id)&&id>maxId) maxId=id;
    const url=cols[idxUrl], st=cols[idxSt];
    if(url) statutParUrl.set(url.trim(),(st||'').trim());
  }
  return {statutParUrl, maxId};
}
function appendRowToCsv(row) {
  noyau.ecrireCsvBrut(
    CSV_PATH,
    CSV_HEADERS.join(';'),
    CSV_HEADERS.map((h) => csvEscape(row[h])).join(';'),
    log
  );
}
function formatDateHeure(d){
  const p=n=>String(n).padStart(2,'0');
  return `${p(d.getDate())}/${p(d.getMonth()+1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
function compterCandidaturesAujourdhui(){
  return require('../config/bilan').envoyeesAujourdhui(CSV_PATH, 'Indeed');
}

// -- IA -----------------------------------------------------------------------
function construirePrompt(info){
  const regles=noyau.lireRegles(REGLES_PATH);
  return `Tu es un expert en recrutement, rigoureux et exigeant.
Voici les regles de calcul du score et le CV de reference :

${regles}

---
Offre a evaluer :
Titre : ${info.nom}
Employeur : ${info.employeur||'non precise'}
Lieu : ${info.lieu}
Duree / Contrat : ${info.duree}
TJM / Salaire : ${info.tjm}
Description :
${info.description}

---
Applique STRICTEMENT le barème ci-dessus, exclusions automatiques comprises.
Reponds UNIQUEMENT avec un objet JSON valide, forme exacte :
{
  "score": <entier 0-100>,
  "decision": "<label court>",
  "justification": "<2 a 4 phrases>",
  "lettre_motivation": "<UNIQUEMENT si score >= ${SCORE_THRESHOLD} : lettre courte 100-150 mots, en français, ton humain presse et sincere. Interdictions : n'ouvre JAMAIS par 'Votre recherche de X resonne avec mon parcours' ; ne termine JAMAIS par 'Je serais ravi d'echanger sur la maniere dont mon expertise pourrait contribuer a...' ; evite 'profil hybride', 'vision technique et strategique', 'approche pragmatique'. Structure 2-3 courts paragraphes separes par \\n\\n. Sinon chaine vide.>"
}`;
}

function parseJsonSouple(text) {
  const parsed = noyau.parseJsonIA(text);
  if (!parsed) throw new Error('Reponse IA illisible : ' + String(text || '').slice(0, 160));
  return parsed;
}

async function scorerOffre(info) {
  return noyau.noterOffre(construirePrompt(info), { appel: appelIATexte, seuil: SCORE_THRESHOLD, journal: logWarn });
}

async function appelIATexte(prompt) {
  return noyau.appelIA(prompt, { ia: CONFIG.ia, log: log });
}

async function repondreQuestionIA(question){
  const cv=noyau.lireRegles(REGLES_PATH);
  const prompt=`Voici le CV et le profil complet du candidat (regles, salaire, disponibilite) :\n\n${cv}\n\n---\nUn formulaire de candidature pose la question suivante :\n"${question}"\n\nREGLES :\n1. Deduis la reponse uniquement du CV ci-dessus.\n2. Si la question porte sur un nombre → chiffres seuls SANS unite (ex: "9" pas "9 ans").\n3. Si Oui/Non → "Oui" ou "Non".\n4. Pour les competences absentes du CV, donne un nombre modeste (0-1).\n5. Sinon : une phrase courte coherente avec le CV.\n\nReponds UNIQUEMENT avec ce JSON : {"reponse":"<valeur>"}`;
  try {
    const t=await appelIATexte(prompt);
    const r = parseJsonSouple(t).reponse;
    if(r != null && String(r).trim()) return r;
  } catch(e){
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

function extraireSalaireApprox(texte){
  if(!texte) return '';
  const m=texte.match(/\d{2,3}[\s.,]?\d{0,3}\s?(k€|K€|€|EUR)\s*(?:-|–|a)?\s*\d{0,3}[\s.,]?\d{0,3}\s?(k€|K€|€|EUR)?(?:\s?\/\/?\s?(an|mois|jour))?/);
  return m?m[0].replace(/\s+/g,' ').trim():'';
}

function identiteCandidat() {
  let t = '';
  try { t = noyau.lireRegles(REGLES_PATH); } catch (e) { return { nom: '', contact: '' }; }

  const tel = (t.match(/(?:\+33\s?|0)[1-9](?:[\s.-]?\d{2}){4}/) || [])[0] || '';
  const mail = (t.match(/[\w.+-]+@[\w-]+\.[\w.]{2,}/) || [])[0] || '';

  let nom = '';
  const libelles = [
    /^[\s>*#=-]*cv\s+de\s+r[e\u00e9]f[e\u00e9]rence\s*[:\-\u2013\u2014]\s*(.+)$/im,
    /^[\s>*#=-]*(?:nom\s+et\s+pr[e\u00e9]nom|pr[e\u00e9]nom\s+et\s+nom|nom\s+du\s+candidat|identit[e\u00e9])\s*[:\-\u2013\u2014]\s*(.+)$/im,
    /^[\s>*#=-]*nom\s*[:\-\u2013\u2014]\s*(.+)$/im,
  ];
  for (const re of libelles) {
    const m = t.match(re);
    if (!m) continue;
    const c = m[1].trim().replace(/[=_*\-\u2013\u2014]+$/, '').trim();
    if (c && !/[@\d]/.test(c) && c.split(/\s+/).length <= 5) { nom = c; break; }
  }
  if (!nom) {
    for (const ligne of t.split(/\r?\n/).slice(0, 80)) {
      const l = ligne.trim().replace(/^[-=*\u2013\u2014\s]+/, '').trim();
      if (l.length < 4 || l.length > 45) continue;
      if (/[@\d:;|]/.test(l)) continue;
      if (/^(cv|curriculum|profil|contact|r[e\u00e8]gles?|bar[e\u00e8]me|objectif|informations?|exp[e\u00e9]rience|comp[e\u00e9]tences?|formation)/i.test(l)) continue;
      const mots = l.split(/\s+/);
      if (mots.length >= 2 && mots.length <= 4 && mots.filter((m) => /^[A-Z\u00c0-\u00de]/.test(m)).length >= 2) { nom = l; break; }
    }
  }
  return { nom: nom.replace(/\s{2,}/g, ' '), contact: [tel, mail].filter(Boolean).join(' : ') };
}

// -- Generation lettre PDF ----------------------------------------------------
function genererLettrePDF(texte, chemin){
  return new Promise((resolve,reject) => {
    if(!PDFDocument) return reject(new Error('pdfkit non installe'));
    const doc=new PDFDocument({margin:60});
    const stream=fs.createWriteStream(chemin);
    doc.pipe(stream);
    const idc = identiteCandidat();
    if (idc.nom) doc.font('Helvetica-Bold').fontSize(13).text(idc.nom, { align: 'left' });
    if (idc.contact) doc.font('Helvetica').fontSize(10).text(idc.contact, { align: 'left' });
    if (idc.nom || idc.contact) doc.moveDown(2);
    doc.font('Helvetica').fontSize(11);
    const paras=texte.split(/\n{2,}/);
    paras.forEach((p,i)=>{ doc.text(p.trim(),{align:'left',lineGap:4}); if(i<paras.length-1) doc.moveDown(1); });
    doc.end();
    stream.on('finish',resolve); stream.on('error',reject);
  });
}

// -- Verification connexion Indeed --------------------------------------------
// Presence dans le DOM plutot que visibilite : le menu du compte est masque
// derriere un bandeau ou hors ecran selon la largeur de fenetre, et
// isVisible() concluait alors « non connecte » sur une session valide.
function verifierConnexion(page){
  return noyau.sondeDom(page, [
    '[data-gnav-element-name="AccountMenu"]',
    'a[href*="/account/"]',
    'button[data-tn-element="account-menu-nav"]',
    'a[href*="/mysignedinhomepage"]',
  ], { urlDeconnexion: /\/account\/login|secure\.indeed\.com\/auth/i })();
}

// L'en-tete d'Indeed est rendu cote client : une seule lecture juste apres
// domcontentloaded tombait regulierement sur un DOM encore vide, et relancait
// tout un tunnel de connexion deja fait.
async function sessionActiveIndeed(page, tentatives = 6){
  return noyau.attendreConnecte(() => verifierConnexion(page),
    { tentatives, delaiMs: 1500, log: log, nom: 'Session Indeed' });
}



// -- Candidature Indeed -------------------------------------------------------
// URL du tunnel de candidature. Tout remplissage generique effectue hors de ces
// pages risque d'agir sur la page de resultats (formulaire d'alerte email).
const URL_FORMULAIRE_CANDIDATURE = /smartapply\.indeed\.com|indeedapply|applystart/i;

// Marqueurs releves en direct sur une candidature reellement envoyee :
//   URL   -> https://smartapply.indeed.com/beta/indeedapply/form/post-apply
//   titre -> "Votre candidature a ete envoyee a <employeur>"
const MARQUEURS_URL_OK   = /post-?apply|postresumeapply|application-submitted|confirmation|success/i;
const MARQUEURS_TEXTE_OK = /candidature\s+(a\s+bien\s+)?(ete\s+|été\s+)?(envoy|transmis)|votre\s+candidature\s+a\s+/i;

// Test unitaire de la page de confirmation.
async function estPageConfirmation(page){
  if(MARQUEURS_URL_OK.test(page.url())) return true;
  const corps = await page.locator('body').innerText({timeout:1500}).catch(()=>'');
  return MARQUEURS_TEXTE_OK.test(corps);
}

// Verifie qu'Indeed a bien accepte l'envoi. Sans cette confirmation, un clic
// sans effet etait compte comme une candidature envoyee.
async function confirmerEnvoiCandidature(page, urlAvant){
  for(let t=0; t<15; t++){
    await sleep(1000);
    if(await estPageConfirmation(page)) return true;

    // Un simple changement d'adresse ne prouve rien : une session expiree
    // renvoie vers la connexion, et l'offre etait comptee « Envoyée ».
  }
  return false;
}

// Mode 1 : l'usager resout le CAPTCHA et clique lui-meme sur "Deposer ma
// candidature". On attend la confirmation d'Indeed avant de continuer.
async function attendreEnvoiManuel(page, minutes = 10){
  if(PLANIFIE) return false;
  noyau.clicEnvoi();   // c'est l'usager qui clique : l'offre peut partir des maintenant
  const C = COULEUR;
  log('');
  log(`${C.jaune}  ┌────────────────────────────────────────────────────────────┐${C.reset}`);
  log(`${C.jaune}  │  MODE SEMI-AUTOMATIQUE — a toi de jouer                     │${C.reset}`);
  log(`${C.jaune}  │                                                            │${C.reset}`);
  log(`${C.jaune}  │  1. Coche "Je ne suis pas un robot" et resous le test.      │${C.reset}`);
  log(`${C.jaune}  │  2. Clique sur "Deposer ma candidature".                    │${C.reset}`);
  log(`${C.jaune}  │                                                            │${C.reset}`);
  log(`${C.jaune}  │  Le script repart seul des qu'Indeed affiche               │${C.reset}`);
  log(`${C.jaune}  │  "Votre candidature a ete envoyee".                         │${C.reset}`);
  log(`${C.jaune}  └────────────────────────────────────────────────────────────┘${C.reset}`);

  await page.bringToFront().catch(() => {});

  const debut = Date.now();
  const limite = debut + minutes * 60000;
  let dernierRappel = 0;

  while(Date.now() < limite){
    if(await estPageConfirmation(page)){
      const s = Math.round((Date.now() - debut) / 1000);
      log(`${C.vert}  ✓ Candidature envoyee (confirmee par Indeed) en ${s} s.${C.reset}`);
      return true;
    }

    // Sortie du tunnel : l'usager a ferme ou abandonne.
    if(!URL_FORMULAIRE_CANDIDATURE.test(page.url()) && !MARQUEURS_URL_OK.test(page.url())){
      log(`${C.rouge}  ⚠ Tunnel quitte sans confirmation : offre suivante.${C.reset}`);
      return false;
    }

    const ecoule = Math.round((Date.now() - debut) / 1000);
    if(ecoule - dernierRappel >= 30){
      dernierRappel = ecoule;
      log(`  … en attente de ton envoi (${ecoule} s / ${minutes * 60} s).`);
    }
    await sleep(2000);
  }

  log(`${C.rouge}  ⚠ Delai de ${minutes} min depasse sans confirmation.${C.reset}`);
  return false;
}

async function remplirCandidatureIndeed(page, lettreMotivation, idOffre){
  const MAX_ETAPES = 20;
  let cheminLettreTemp = null;
  let cvCibleDepose = false;
  let dernierUrl = '';
  let blocagesConsecutifs = 0;

  async function cliquerBoutonTestId(...testIds) {
    for(const tid of testIds){
      const btn = page.locator(`button[data-testid="${tid}"]`).first();
      if(await btn.isVisible({timeout:500}).catch(()=>false)){
        await btn.click(); log(`    Bouton [${tid}] clique.`); return true;
      }
    }
    return false;
  }

  async function cliquerBoutonTexte(...textes) {
    const EXCLUS = /cookie|refuser|autoriser|signaler|annuler|fermer|retour|activer|alerte|alert|s'abonner|abonn/i;
    for(const txt of textes){
      const btn = page.getByRole('button', { name: txt, exact: false }).first();
      if(await btn.isVisible({timeout:500}).catch(()=>false)){
        const libelle = (await btn.innerText().catch(()=>txt)).trim();
        if (EXCLUS.test(libelle)) continue;
        if (await btn.isDisabled().catch(()=>false)) continue;
        await btn.click({timeout:5000}).catch(()=>{});
        log(`    Bouton "${libelle || txt}" clique.`);
        return true;
      }
    }
    return false;
  }

  try {
    // Garde d'entree : sans le tunnel de candidature ouvert, le remplissage
    // generique (saisies + clics de repli) s'applique a la page de resultats,
    // dont le formulaire d'alerte email — ce qui declenche un abonnement.
    let surFormulaire = URL_FORMULAIRE_CANDIDATURE.test(page.url());
    for(let t=0; t<10 && !surFormulaire; t++){
      await sleep(1000);
      surFormulaire = URL_FORMULAIRE_CANDIDATURE.test(page.url());
    }
    if(!surFormulaire){
      log(`    ⚠ Formulaire de candidature non ouvert (${page.url().slice(0,80)}).`);
      log('    ↳ Abandon sans remplissage (evite tout clic sur la page de resultats).');
      return 'Formulaire non ouvert';
    }

    for(let etape=0; etape<MAX_ETAPES; etape++){
      await sleep(1800);

      await fermerPopupsIndeed(page);
      await fermerBanniereCookies(page);  // NOUVEAU

      const urlCourante = page.url();
      log(`    Etape ${etape+1} : ${urlCourante.slice(0,90)}`);

      // Sortie du tunnel en cours de route : on arrete immediatement.
      if(!URL_FORMULAIRE_CANDIDATURE.test(urlCourante)){
        log('    ⚠ Sortie du tunnel de candidature : arret du remplissage.');
        return 'Formulaire quitte';
      }

      // -- 1b. Page de chargement ou CAPTCHA (bouton desactive) --
      const btnDesactive = page.locator(
        'button[data-testid="continue-button"][disabled], button[data-testid="submit-application-button"][disabled]'
      ).first();
      if(await btnDesactive.isVisible({timeout:500}).catch(()=>false)){
        const captchaPresent = await page.locator(
          'iframe[title*="reCAPTCHA"], .g-recaptcha, [data-sitekey], .cf-turnstile'
        ).first().isVisible({timeout:1000}).catch(()=>false);

        // ═══════════════════════════════════════════════════════════════════
        // CORRECTION : flag page.__captchaResolu pour eviter la boucle infinie
        // ═══════════════════════════════════════════════════════════════════
        if(captchaPresent && !page.__captchaResolu){
          // Mode 1 : on ne touche pas a 2Captcha, l'usager fait tout.
          if(MODE_CANDIDATURE === 1){
            return (await attendreEnvoiManuel(page)) ? 'Envoyée' : PLANIFIE ? 'À faire manuellement (test anti-robot)' : 'À vérifier';
          }
          if(CAPTCHA_API_KEY){
            log('    CAPTCHA detecte : resolution automatique via 2Captcha...');
            try {
              const type = await detecterEtResoudreCaptcha(page, 'candidature');
              if(type && type !== 'recaptcha-partial'){
                log('    Token injecte, attente d\'activation du bouton (15 s)...');

                // Seule l'activation du bouton par Indeed prouve que le token a
                // ete accepte. Forcer le clic sur un bouton desactive ne fait
                // qu'avancer le script : le serveur, lui, refuse l'envoi.
                const btnActif = page.locator(
                  'button[data-testid="continue-button"]:not([disabled]), button[data-testid="submit-application-button"]:not([disabled])'
                ).first();

                let active = false;
                for(let t=0; t<15 && !active; t++){
                  await sleep(1000);
                  active = await btnActif.isVisible({timeout:300}).catch(()=>false);
                }

                if(active){
                  page.__captchaResolu = true;
                  log('    ✓ CAPTCHA accepte par Indeed, bouton actif.');
                  continue;
                }

                log('    ⚠ Bouton toujours desactive : token refuse par Indeed.');
                if(!(await passerLaMainPourCaptcha(page, 'CAPTCHA a valider a la main'))) {
                  return 'Captcha non resolu';
                }
                // Etat APRES ta validation manuelle : c'est la reference qui
                // montre ce que l'injection automatique n'a pas reproduit.
                await diagnostiquerCaptcha(page, 'APRES validation MANUELLE (reference)');
                await dumpArtefactsCaptcha(page, 'apres-validation-manuelle');
                page.__captchaResolu = true;
                continue;
              } else if (type === 'recaptcha-partial') {
                log('    ⚠ Token injecte mais validation incertaine, passage en mode manuel...');
                page.__captchaResolu = true;
                if(!(await passerLaMainPourCaptcha(page, 'validation manuelle requise'))) {
                  return 'Captcha non resolu';
                }
                continue;
              }
            } catch(e){
              log('    ⚠ Echec 2Captcha : ' + e.message);
              log('    ↳ Repli en mode semi-manuel...');
              log('    👉  Resous le CAPTCHA dans le navigateur, puis reviens ici.');
              await attendreEntree('  Appuie sur ENTREE quand le CAPTCHA est coche...\n');
            }
          } else {
            log('    CAPTCHA detecte : mode semi-manuel (aucune cle 2Captcha configuree).');
            log('    👉  Resous le CAPTCHA "Je ne suis pas un robot" dans le navigateur.');
            log("    👉  Le bouton 'Deposer ma candidature' s'activera automatiquement.");
            await attendreEntree('  Appuie sur ENTREE quand le CAPTCHA est coche...\n');
            page.__captchaResolu = true;
          }
          continue;
        }

        // Pas de CAPTCHA (ou deja resolu) → vraie page de chargement
        log('    Page de chargement detectee (bouton desactive) : attente...');
        for(let t=0; t<20; t++){
          await sleep(1000);
          const encoreDesactive = await btnDesactive.isVisible({timeout:300}).catch(()=>false);
          if(!encoreDesactive){ log('    Chargement termine.'); break; }
        }
        continue;
      }

      // -- 1. Page finale "Deposer ma candidature" --
// -- 1. Page finale "Deposer ma candidature" --
const btnEnvoyer = page.locator(
  'button[data-testid="submit-application-button"], button[name="submit-application"]'
).first();

if (await btnEnvoyer.isVisible({ timeout: 800 }).catch(() => false)) {
  // >>> CORRECTION : ne pas vérifier de CAPTCHA résiduel si déjà résolu sur cette page
  if (!page.__captchaResolu) {
    const captchaResiduel = await page.locator(
      'iframe[title*="reCAPTCHA"], .g-recaptcha, [data-sitekey]'
    ).first().isVisible({ timeout: 500 }).catch(() => false);

    if (captchaResiduel && MODE_CANDIDATURE === 1) {
      return (await attendreEnvoiManuel(page)) ? 'Envoyée' : PLANIFIE ? 'À faire manuellement (test anti-robot)' : 'À vérifier';
    }
    if (captchaResiduel) {
      log('    CAPTCHA résiduel avant envoi...');
      await detecterEtResoudreCaptcha(page, 'candidature-final');
      await sleep(3000); // Laisser Indeed valider le token côté client
    }
  } else {
    log('    CAPTCHA déjà résolu précédemment, envoi direct.');
  }

  // Indeed laisse le bouton desactive tant que le CAPTCHA n'est pas valide
  // cote client. Retirer l'attribut "disabled" en JS ne trompe que le DOM : le
  // serveur refuse l'envoi. On attend donc une activation reelle du bouton.
  const btnEnvoyerActif = page.locator(
    'button[data-testid="submit-application-button"]:not([disabled]), button[name="submit-application"]:not([disabled])'
  ).first();

  let actif = await btnEnvoyerActif.isVisible({ timeout: 1000 }).catch(() => false);
  if (!actif) {
    log('    Bouton d\'envoi desactive : attente d\'activation (20 s)...');
    for (let t = 0; t < 20 && !actif; t++) {
      await sleep(1000);
      actif = await btnEnvoyerActif.isVisible({ timeout: 300 }).catch(() => false);
    }
  }

  if (!actif) {
    log('    ⚠ Bouton toujours desactive : le CAPTCHA n\'a pas ete valide par Indeed.');
    await diagnostiquerCaptcha(page, 'ENVOI bloque — bouton inactif');
    await dumpArtefactsCaptcha(page, 'envoi-bloque');
    if (!(await passerLaMainPourCaptcha(page, 'envoi candidature'))) {
      return 'Envoi bloque (captcha)';
    }
    actif = await btnEnvoyerActif.isVisible({ timeout: 3000 }).catch(() => false);
    if (!actif) return 'Envoi bloque (captcha)';
  }

  // Ne jamais partir avec l'alerte email activee.
  await desactiverAlerteEmploi(page);

  // Mode 1 : si un CAPTCHA est la, l'usager resout ET clique. S'il n'y en a
  // pas, on valide et on enchaine comme en mode automatique.
  if (MODE_CANDIDATURE === 1) {
    const captchaLa = await page.locator(
      'iframe[title*="reCAPTCHA"], .g-recaptcha, [data-sitekey], .cf-turnstile'
    ).first().isVisible({ timeout: 1000 }).catch(() => false);

    if (captchaLa) {
      return (await attendreEnvoiManuel(page)) ? 'Envoyée' : PLANIFIE ? 'À faire manuellement (test anti-robot)' : 'À vérifier';
    }
    log('    Aucun CAPTCHA demande : envoi automatique.');
  }

  const urlAvantEnvoi = page.url();
  noyau.clicEnvoi();

  // Le bouton est reellement actif (Indeed a accepte le token) : on peut
  // insister sans rien falsifier.
  await btnEnvoyer.scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
  let clicOk = true;
  await btnEnvoyer.click({ timeout: 8000 }).catch((e) => {
    clicOk = false;
    log(`    Clic Playwright refuse : ${String(e.message).split('\n')[0].slice(0, 180)}`);
  });

  if (!clicOk) {
    // Repli : click() natif sur un bouton actif. React ecoute a la racine,
    // l'evenement remonte donc normalement — rien n'est force ici.
    log('    Repli : click() natif sur le bouton (deja actif).');
    const envoye = await page.evaluate((sel) => {
      const btn = document.querySelector(sel);
      if (!btn || btn.disabled) return false;
      btn.scrollIntoView({ block: 'center' });
      btn.click();
      return true;
    }, 'button[data-testid="submit-application-button"], button[name="submit-application"]').catch(() => false);
    log(`    Repli natif : ${envoye ? 'clic emis' : 'bouton introuvable ou desactive'}`);
  }

  // On ne declare l'envoi que s'il est reellement confirme par Indeed.
  if (!(await confirmerEnvoiCandidature(page, urlAvantEnvoi))) {
    log('    ⚠ Aucune confirmation d\'envoi : candidature NON comptabilisee.');
    logCap(`URL avant clic : ${urlAvantEnvoi.slice(0,110)}`);
    logCap(`URL apres clic : ${page.url().slice(0,110)}`);
    await diagnostiquerCaptcha(page, 'ENVOI non confirme apres clic');
    await dumpArtefactsCaptcha(page, 'envoi-non-confirme');
    return 'À vérifier';
  }

  log('    ✓ Candidature envoyee (confirmee par Indeed).');
  return 'Envoyée';
}

      // -- 2b. Page "relevant-experience" --
      if(urlCourante.includes('relevant-experience')){
        log('    Page relevant-experience detectee.');
        const actuel = await noyau.posteActuel({ appel: appelIATexte, contexte: contexteCandidat() });

        const champPoste = page.locator(
          'input[id*="jobTitle"], input[name*="jobTitle"], ' +
          'input[placeholder*="poste" i], input[placeholder*="Intitule" i], ' +
          'input[aria-label*="poste" i], input[aria-label*="titre" i]'
        ).first();
        if(await champPoste.isVisible({timeout:2000}).catch(()=>false)){
          const valPoste = await champPoste.inputValue().catch(()=>'');
          if(!valPoste || valPoste.trim()===''){
            await champPoste.click();
            await champPoste.fill('');
            await champPoste.pressSequentially(actuel.poste, {delay:50, timeout:15000})
              .catch(async () => { await champPoste.fill(actuel.poste).catch(()=>{}); });
            await sleep(900);
            const suggPoste = page.locator('[role="option"]:visible, li[role="option"]:visible').first();
            if(await suggPoste.isVisible({timeout:1500}).catch(()=>false)){
              await suggPoste.click(); log('    Poste: suggestion cliquee.');
            } else {
              await champPoste.press('Tab'); log('    Poste: Tab presse (pas de suggestion).');
            }
            await sleep(400);
          } else {
            log(`    Poste deja rempli : "${valPoste}"`);
          }
        }

        const champEntreprise = page.locator(
          'input[id*="company"], input[name*="company"], ' +
          'input[placeholder*="Entreprise" i], input[placeholder*="entreprise" i], ' +
          'input[aria-label*="entreprise" i], input[aria-label*="Entreprise" i]'
        ).first();
        if(await champEntreprise.isVisible({timeout:1000}).catch(()=>false)){
          const valEnt = await champEntreprise.inputValue().catch(()=>'');
          if(!valEnt || valEnt.trim()==='' || /smoothie|cafe|tropical/i.test(valEnt)){
            await champEntreprise.click();
            await champEntreprise.fill('');
            await sleep(300);
            await champEntreprise.pressSequentially(actuel.employeur, {delay:60, timeout:15000})
              .catch(async () => { await champEntreprise.fill(actuel.employeur).catch(()=>{}); });
            await sleep(400);
            await champEntreprise.press('Escape');
            await sleep(200);
            await champEntreprise.press('Tab');
            log(`    Entreprise: "${actuel.employeur}" saisi (sans suggestion).`);
            await sleep(500);
          } else {
            log(`    Entreprise deja rempli : "${valEnt}"`);
          }
        }

        await sleep(600);
        const ok = await cliquerBoutonTestId(
          'continue-button','hp-continue-button-0','hp-continue-button-1',
          'hp-continue-button-2','hp-continue-button-3','hp-continue-button-4'
        );
        if(!ok) await cliquerBoutonTexte('Continuer','Continue','Suivant');

        log('    Attente chargement apercu...');
        await sleep(3000);
        for(let t=0; t<15; t++){
          const btnDisabled = await page.locator('button[disabled]').first().isVisible({timeout:500}).catch(()=>false);
          if(!btnDisabled) break;
          await sleep(1000);
        }
        await sleep(1500);
        log('    Chargement termine, suite du formulaire...');
        continue;
      }

      // -- 2. Page "Ajouter un CV" --
      const radioFile = page.locator('input[type="radio"][value="file"]').first();
      if(await radioFile.isVisible({timeout:500}).catch(()=>false)){
        // CV ecrit pour l'annonce : le CV deja depose sur Indeed ne convient pas.
        const champs = page.locator('input[type="file"]');
        const rangCv = await champs.evaluateAll(els=>els.findIndex(el=>{
          let t=''; let cur=el.parentElement;
          for(let d=0;d<3&&cur;d++){t+=' '+(cur.innerText||'');cur=cur.parentElement;}
          return !/lettre|cover/i.test(t);
        })).catch(()=>-1);
        const champCv = champs.nth(Math.max(rangCv,0));
        if(CV_PDF_PATH !== CV_GENERIQUE && !cvCibleDepose && rangCv>=0){
          cvCibleDepose = await champCv.setInputFiles(CV_PDF_PATH).then(()=>true).catch(()=>false);
          log(cvCibleDepose ? '    CV cible importe.' : '    CV cible refuse : candidature laissee a la main.');
          if(!cvCibleDepose) return 'Incomplet';
          await sleep(2500);
        }
        const checked = await radioFile.isChecked().catch(()=>false);
        if(!checked){
          await radioFile.check({force:true}).catch(()=>{});
          log('    Radio "CV fichier" selectionne.');
          await sleep(500);
        } else {
          log('    CV deja selectionne (radio "file" coche).');
        }
        const ok = await cliquerBoutonTestId(
          'continue-button','hp-continue-button-0','hp-continue-button-1',
          'hp-continue-button-2','hp-continue-button-3','hp-continue-button-4'
        );
        if(ok) continue;
        await cliquerBoutonTexte('Continuer','Continue'); continue;
      }

      // -- 3. Champs fichier (CV ou lettre) --
      const fileInputs = page.locator('input[type="file"]');
      const nbFiles = await fileInputs.count().catch(()=>0);
      for(let f=0; f<nbFiles; f++){
        const fi = fileInputs.nth(f);
        const dejaCharge = await fi.evaluate(el=>el.files&&el.files.length>0).catch(()=>false);
        if(dejaCharge) continue;
        const texteEnv = await fi.evaluate(el=>{
          let t=''; let cur=el.parentElement;
          for(let d=0;d<7&&cur;d++){t+=' '+(cur.innerText||'');cur=cur.parentElement;}
          return t.toLowerCase();
        }).catch(()=>'');
        if(texteEnv.includes('lettre')){
          if(lettreMotivation&&lettreMotivation.trim()){
            try {
              if(!cheminLettreTemp){
                cheminLettreTemp = path.join(ROOT, 'output', `lettre_indeed_${idOffre}.pdf`);
                await genererLettrePDF(lettreMotivation, cheminLettreTemp);
                log('    PDF lettre generee.');
              }
              await fi.setInputFiles(cheminLettreTemp); log('    Lettre importee.'); await sleep(1200);
            } catch(e){ log(`    ✗ Lettre: ${e.message}`); }
          }
        } else {
          try { await fi.setInputFiles(CV_PDF_PATH); log('    CV importe.'); await sleep(1500); }
          catch(e){ log(`    ✗ CV: ${e.message}`); }
        }
      }

      // -- 4. Champs texte / nombre --
      const inputs = page.locator(
        'input[type="text"]:visible, input[type="number"]:visible, input[type="tel"]:visible, textarea:visible'
      );
      const nbInputs = await inputs.count().catch(()=>0);
      for(let i=0;i<nbInputs;i++){
        const inp = inputs.nth(i);
        const val = await inp.inputValue().catch(()=>'');
        if(val) continue;
        const id = await inp.getAttribute('id').catch(()=>null);
        const ariaLabel = await inp.getAttribute('aria-label').catch(()=>null);
        const labelEl = id ? (await page.locator(`label[for="${id}"]`).first().innerText().catch(()=>'')) : '';
        const label = (ariaLabel||labelEl||'').trim();
        if(!label) continue;

        if(/search|recherche|mots.cl|keywords|job.title/i.test(label)) continue;
        if(/telephone|phone|mobile|portable/i.test(label)){
          await inp.fill(CONFIG.linkedin?.telephone||''); log('    Telephone saisi.'); continue;
        }

        log(`    Question: "${label}"`);
        let rep = await repondreQuestionIA(label);
        if(/combien|annees?|ans\b|mois\b|experience/i.test(label)){
          const m=String(rep).match(/\d+/); if(m) rep=m[0];
        }

        const estAutocomplete = await inp.evaluate(el=>
          el.getAttribute('role')==='combobox' ||
          el.hasAttribute('aria-autocomplete') ||
          el.hasAttribute('aria-controls') ||
          el.hasAttribute('list')
        ).catch(()=>false);

        await inp.click();
        await inp.fill('');

        const texte = String(rep);
        const estZoneTexte = await inp.evaluate(el => el.tagName.toLowerCase() === 'textarea').catch(() => false);

        if (estAutocomplete && texte.length <= 80) {
          await inp.pressSequentially(texte, { delay: 40, timeout: 25000 }).catch(async () => {
            await inp.fill(texte).catch(() => {});
          });
        } else {
          await inp.fill(texte).catch(async () => {
            await inp.evaluate((el, v) => {
              el.value = v;
              el.dispatchEvent(new Event('input', { bubbles: true }));
              el.dispatchEvent(new Event('change', { bubbles: true }));
            }, texte).catch(() => {});
          });
          await inp.evaluate(el => {
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
          }).catch(() => {});
        }

        log(`    IA reponse${estZoneTexte ? ' (texte long)' : ''}: "${texte.slice(0, 80)}${texte.length > 80 ? '…' : ''}"`);

        if(estAutocomplete){
          await sleep(800);
          const suggestion = page.locator(
            '[role="option"]:visible, li[role="option"]:visible, ul li:visible'
          ).first();
          if(await suggestion.isVisible({timeout:2000}).catch(()=>false)){
            await suggestion.click().catch(()=>{});
            log('    Suggestion autocomplete selectionnee.');
          } else {
            await inp.press('Tab').catch(()=>{});
            log('    Pas de suggestion visible, Tab presse.');
          }
        }
        await sleep(300);
      }

      // -- 5. Selects --
      const selects = page.locator('select:visible');
      const nbSelects = await selects.count().catch(()=>0);
      for(let i=0;i<nbSelects;i++){
        const sel = selects.nth(i);
        const val = await sel.inputValue().catch(()=>'');
        const opts = await sel.locator('option').allTextContents().catch(()=>[]);
        if(opts.length<=1) continue;
        if(val&&val!==opts[0].trim()) continue;
        const id = await sel.getAttribute('id').catch(()=>null);
        const ariaLabel = await sel.getAttribute('aria-label').catch(()=>null);
        const labelEl = id ? (await page.locator(`label[for="${id}"]`).first().innerText().catch(()=>'')) : '';
        const label = (ariaLabel||labelEl||'').trim();
        const optsReelles = opts.slice(1).map(o=>o.trim()).filter(Boolean);
        if(!label||optsReelles.length===0) continue;   // question illisible : jamais de reponse au hasard
        log(`    Select: "${label}" [${optsReelles.slice(0,4).join(' / ')}...]`);
        const choix = await repondreQuestionChoixIA(label, optsReelles);
        await noyau.choisirDansListe(sel, opts, choix, label);
        log(`    IA choix: "${choix}"`);
      }

      // -- 5 bis. Listes deroulantes personnalisees --
      const combos = page.locator('[role="combobox"]:visible, button[aria-haspopup="listbox"]:visible');
      const nbCombos = await combos.count().catch(()=>0);
      for(let i=0;i<nbCombos;i++){
        const cb = combos.nth(i);
        const texteActuel = (await cb.innerText().catch(()=>'')) || (await cb.inputValue().catch(()=>''));
        if(texteActuel && !/s[ée]lectionnez|choisir|select/i.test(texteActuel)) continue;

        const id = await cb.getAttribute('id').catch(()=>null);
        const ariaLabel = await cb.getAttribute('aria-label').catch(()=>null);
        const labelEl = id ? (await page.locator(`label[for="${id}"]`).first().innerText().catch(()=>'')) : '';
        const label = (ariaLabel||labelEl||'').trim();
        if(!label) continue;

        await cb.click().catch(()=>{});
        await sleep(600);

        const options = page.locator('[role="option"]:visible');
        const nbOpts = await options.count().catch(()=>0);
        if(nbOpts===0){ await page.keyboard.press('Escape').catch(()=>{}); continue; }

        const libelles = [];
        for(let j=0;j<Math.min(nbOpts,12);j++){
          libelles.push(((await options.nth(j).innerText().catch(()=>''))||'').trim());
        }
        const rangs = libelles.map((l,j)=>l?j:-1).filter(j=>j>=0);
        const propres = libelles.filter(Boolean);
        if(propres.length===0){ await page.keyboard.press('Escape').catch(()=>{}); continue; }

        log(`    Liste: "${label}" [${propres.slice(0,4).join(' / ')}...]`);
        const choix = await repondreQuestionChoixIA(label, propres);
        let idx = propres.findIndex(l=>l.toLowerCase()===String(choix).trim().toLowerCase());
        if(idx<0) idx = noyau.apparierOption(propres, choix);
        if(idx<0){ await page.keyboard.press('Escape').catch(()=>{}); throw noyau.sansReponse(label); }
        await options.nth(rangs[idx]).click().catch(()=>{});
        log(`    IA choix: "${propres[idx]}"`);
        await sleep(400);
      }

      // -- 5 ter. Champs date --
      const dates = page.locator('input[type="date"]:visible, input[placeholder*="DD/MM" i]:visible, input[placeholder*="JJ/MM" i]:visible');
      const nbDates = await dates.count().catch(()=>0);
      for(let i=0;i<nbDates;i++){
        const d = dates.nth(i);
        if(await d.inputValue().catch(()=>'')) continue;
        const dt = new Date(Date.now() + 7*24*3600*1000);
        const type = await d.getAttribute('type').catch(()=>'');
        const iso = `${dt.getFullYear()}-${String(dt.getMonth()+1).padStart(2,'0')}-${String(dt.getDate()).padStart(2,'0')}`;
        const fr  = `${String(dt.getDate()).padStart(2,'0')}/${String(dt.getMonth()+1).padStart(2,'0')}/${dt.getFullYear()}`;
        await d.fill(type==='date' ? iso : fr).catch(()=>{});
        log(`    Date de disponibilite saisie : ${type==='date' ? iso : fr}`);
      }

      // -- 6. Radios --
      const groupesRadio = page.locator('fieldset:visible, [role="radiogroup"]:visible');
      const nbGroupes = await groupesRadio.count().catch(()=>0);
      for(let i=0;i<nbGroupes;i++){
        const grp = groupesRadio.nth(i);
        const vals = await grp.locator('input[type="radio"]').evaluateAll(
          els=>els.map(e=>e.value)
        ).catch(()=>[]);
        if(vals.includes('file')||vals.includes('build-resume')) continue;
        if(await grp.locator('input[type="radio"]:checked').count().catch(()=>0)>0) continue;
        const radios = grp.locator('input[type="radio"]');
        const nb = await radios.count().catch(()=>0);
        if(nb===0) continue;
        let q = (await grp.locator('legend').first().innerText().catch(()=>'')).trim();
        if(!q){ const lby=await grp.getAttribute('aria-labelledby').catch(()=>null);
          if(lby) q=(await page.locator(`#${lby.split(' ')[0]}`).first().innerText().catch(()=>'')).trim(); }
        if(!q) q=(await grp.innerText().catch(()=>'')).trim().split('\n')[0].trim();
        if(!q) continue;
        const libelles=[];
        for(let j=0;j<nb;j++){
          const rid=await radios.nth(j).getAttribute('id').catch(()=>null);
          libelles.push(rid?(await page.locator(`label[for="${rid}"]`).first().innerText().catch(()=>'')).trim()||`Option ${j+1}`:`Option ${j+1}`);
        }
        log(`    Radio: "${q}" [${libelles.join(' / ')}]`);
        const choix=await repondreQuestionChoixIA(q,libelles);
        let idx=libelles.findIndex(l=>l.trim().toLowerCase()===String(choix).trim().toLowerCase());
        if(idx<0) idx=0;
        const rid=await radios.nth(idx).getAttribute('id').catch(()=>null);
        if(rid) await page.locator(`label[for="${rid}"]`).first().click().catch(()=>{});
        else await radios.nth(idx).check({force:true}).catch(()=>{});
        log(`    IA radio: "${libelles[idx]}"`);
      }

      // -- 7. Detection de blocage --
      if(urlCourante===dernierUrl){ blocagesConsecutifs++; }
      else { blocagesConsecutifs=0; dernierUrl=urlCourante; }
      if(blocagesConsecutifs>=4){ log('    ⚠ Aucune progression (4 etapes identiques), abandon.'); break; }

      // -- 8. Boutons de navigation --
      const cliqueTestId = await cliquerBoutonTestId(
        'continue-button',
        'hp-continue-button-0','hp-continue-button-1',
        'hp-continue-button-2','hp-continue-button-3','hp-continue-button-4',
        'submit-application-button'
      );
      if(cliqueTestId) continue;

      const cliqueTexte = await cliquerBoutonTexte(
        'Deposer ma candidature','Envoyer la candidature','Envoyer ma candidature',
        'Soumettre ma candidature','Soumettre','Postuler maintenant','Postuler quand meme',
        'Poursuivre la candidature','Poursuivre','Continuer','Continue','Suivant','Next',
        'Valider','Terminer','Revoir','Verifier'
      );
      if(cliqueTexte) continue;

      // -- Diagnostic + choix intelligent --
      log('    ⚠ Aucun bouton standard trouve : selection assistee en cours...');
      try {
        const candidats = await page.evaluate(() => {
          const visible = (el) => {
            const r = el.getBoundingClientRect();
            const s = window.getComputedStyle(el);
            return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
          };
          const out = [];
          document.querySelectorAll('button, input[type="submit"], a[role="button"], [role="button"]').forEach((el, i) => {
            if (!visible(el)) return;
            out.push({
              index: i,
              texte: (el.innerText || el.value || '').trim().replace(/\s+/g, ' ').slice(0, 60),
              aria: (el.getAttribute('aria-label') || '').trim().slice(0, 60),
              testid: el.getAttribute('data-testid') || '',
              type: el.getAttribute('type') || '',
              desactive: !!el.disabled,
            });
          });
          return out;
        }).catch(() => []);

        log('    Boutons visibles : ' + JSON.stringify(candidats.map(c => c.texte).filter(Boolean).slice(0, 12)));

        const POSITIFS = [
          [/soumettre|envoyer|d[ée]poser/i, 100],
          [/postuler/i, 90],
          [/poursuivre|continuer|continue/i, 80],
          [/suivant|next/i, 75],
          [/valider|confirmer|terminer/i, 70],
          [/revoir|v[ée]rifier|review/i, 60],
        ];
        const NEGATIFS = /cookie|refuser|autoriser|signaler|retour|annuler|fermer|enregistrer et fermer|passer au contenu|description compl|param[èe]tres|new update|aide|d[ée]connexion|activer|alerte|alert|s'abonner|abonn|jobalert/i;

        const notes = candidats
          .filter(c => !c.desactive)
          .map(c => {
            const libelle = `${c.texte} ${c.aria} ${c.testid}`;
            if (NEGATIFS.test(libelle)) return { ...c, score: -1 };
            let score = 0;
            for (const [regex, pts] of POSITIFS) {
              if (regex.test(libelle)) { score = Math.max(score, pts); }
            }
            if (c.type === 'submit') score += 15;
            if (/continue|submit/i.test(c.testid)) score += 25;
            return { ...c, score };
          })
          .filter(c => c.score > 0)
          .sort((a, b) => b.score - a.score);

        let clique = false;

        if (notes.length) {
          log('    Candidats retenus : ' + JSON.stringify(notes.slice(0, 4).map(n => `${n.texte || n.aria} (${n.score})`)));

          for (const cible of notes.slice(0, 3)) {
            const libelle = cible.texte || cible.aria;
            let btn = null;
            if (cible.testid) {
              btn = page.locator(`[data-testid="${cible.testid}"]:visible`).first();
            } else if (cible.texte) {
              btn = page.getByRole('button', { name: cible.texte, exact: false }).first();
            } else if (cible.aria) {
              btn = page.locator(`[aria-label="${cible.aria}"]:visible`).first();
            }
            if (!btn) continue;

            if (await btn.isVisible({ timeout: 800 }).catch(() => false)) {
              const urlAvant = page.url();
              await btn.click({ timeout: 5000 }).catch(() => {});
              await sleep(1500);
              const aProgresse = page.url() !== urlAvant;
              log(`    Selection assistee → "${libelle}" clique (score ${cible.score})${aProgresse ? ' — page suivante' : ''}`);
              clique = true;
              break;
            }
          }
        }

        if(!clique){
          const btnSubmit = page.locator('button[type="submit"]:visible, input[type="submit"]:visible').first();
          if(await btnSubmit.isVisible({timeout:1000}).catch(()=>false)){
            const txt = await btnSubmit.innerText().catch(()=>'submit');
            if (!NEGATIFS.test(txt)) {
              await btnSubmit.click().catch(()=>{});
              log('    Selection assistee → bouton submit clique : "' + txt.trim() + '"');
              clique = true;
            }
          }
        }

        if(!clique){
          if (!page.__secondeChance) {
            page.__secondeChance = true;
            log('    Aucun bouton pour l\'instant : nouvelle tentative dans 4s (chargement differe ?)');
            await sleep(4000);
            continue;
          }
          log('    Abandon : aucun bouton de progression identifie.');
          log('    (Boutons ecartes car annulation/cookies : ' +
              JSON.stringify(candidats.map(c=>c.texte).filter(t=>t && NEGATIFS.test(t)).slice(0,6)) + ')');
          break;
        }
        page.__secondeChance = false;
      } catch(diagErr) {
        log('    Erreur pendant la selection assistee : ' + diagErr.message);
        break;
      }
    }
    return 'Incomplet';
  } finally {
    if(cheminLettreTemp&&fs.existsSync(cheminLettreTemp)){
      fs.unlink(cheminLettreTemp,()=>{}); log('    PDF lettre temporaire supprime.');
    }
  }
}


// ── Programme principal ───────────────────────────────────────────────────────
(async () => {

  await choisirModeCandidature();

  const edgeExe = trouverCheminExistant(EDGE_EXE_CANDIDATES);
  const edgeProfile = trouverCheminExistant(EDGE_PROFILE_CANDIDATES);

  let context = null;

  // ── Lancement d'Edge sur un profil temporaire (channel natif) ──

  try {
    const opts = {
      headless: false,
      channel: 'msedge',
      args: ['--disable-blink-features=AutomationControlled','--start-maximized','--no-first-run'],
      ignoreDefaultArgs: ['--enable-automation'],
      viewport: null, locale: 'fr-FR', timezoneId: 'Europe/Paris',
    };
    context = await chromium.launchPersistentContext('', opts);
    log('  ✓  Edge lancé (channel msedge).');
  } catch(err){
    log(`  ⚠  Edge channel: ${err.message} → Chromium standard`);
    const opts2 = {
      headless:false,
      args:['--disable-blink-features=AutomationControlled','--start-maximized'],
      ignoreDefaultArgs:['--enable-automation'],
      userAgent:'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      viewport:{width:1366,height:768}, locale:'fr-FR', timezoneId:'Europe/Paris',
    };
    context = await chromium.launchPersistentContext('', opts2);
  }

  // storageState est ignore par launchPersistentContext : on rejoue la session a la main.
  await noyau.injecterSession(context, AUTH_PATH, log);
  const page = context.pages()[0] || await context.newPage();
  page.on('pageerror', err => log('  [pageerror]', err.message));

  // ── Fonctions connexion automatique Indeed ────────────────────────────────
  let ImapFlow;
  try { ImapFlow = require('imapflow').ImapFlow; }
  catch(e){ log('  ⚠  imapflow non installé (npm install imapflow) : connexion par code impossible.'); }

  async function recupererCodeIndeed(dateMin){
    if(!ImapFlow) throw new Error('imapflow non installé');
    const client = new ImapFlow({
      host:'imap.gmail.com', port:993, secure:true,
      auth:{user:CONFIG.gmail.email, pass:CONFIG.gmail.appPassword},
      logger:false,
    });
    await client.connect();
    const lock = await client.getMailboxLock('INBOX');
    try {
      const uids = await client.search({since:dateMin},{uid:true});
      if(!uids||!uids.length) return null;
      const trié = uids.sort((a,b)=>b-a);
      for(const uid of trié.slice(0,15)){
        const msg = await client.fetchOne(uid,{envelope:true,source:true,internalDate:true},{uid:true});
        if(!msg) continue;

        // Filtre : doit venir d'Indeed
        const from = (msg.envelope?.from||[]).map(f=>(f.address||'').toLowerCase()).join(' ');
        const subj = (msg.envelope?.subject||'').toLowerCase();
        if(!/indeed/i.test(from) && !/indeed/i.test(subj)) continue;

        // Filtre date strict : message reçu APRÈS dateMin
        if(msg.internalDate && new Date(msg.internalDate) < dateMin) continue;

        const corps = msg.source.toString();

        // Stratégie 1 : code dans le sujet "connectez-vous à indeed avec le code suivant : 383084"
        const mSujet = subj.match(/code\s+(?:suivant\s*:?\s*)?(\d{5,7})/i) ||
                       subj.match(/:\s*(\d{5,7})\s*$/);
        if(mSujet){
          log('  Code trouvé dans le sujet.');
          return mSujet[1];
        }

        // Stratégie 2 : code dans le corps HTML, dans une balise isolée
        // Indeed met le code dans un <td> ou <div> contenant UNIQUEMENT les chiffres
        // ex: >383084<  ou  >383 084<  (avec espace)
        const mBalise =
          corps.match(/>(\d{3}\s?\d{3})<\//) || // 6 chiffres avec espace optionnel
          corps.match(/>(\d{6})<\//) ||           // 6 chiffres bruts
          corps.match(/>\s*(\d{6})\s*</);         // 6 chiffres entourés d'espaces
        if(mBalise){
          const code = mBalise[1].replace(/\s/g,'');
          log('  Code trouvé dans le mail.');
          return code;
        }

        // Stratégie 3 : contexte textuel "code : 383084" ou "code suivant 383084"
        const mContexte =
          corps.match(/code\s+(?:suivant|unique|:)\s*:?\s*(\d{5,7})/i) ||
          corps.match(/votre\s+code\s+(?:est\s+)?:?\s*(\d{5,7})/i) ||
          corps.match(/use\s+(?:this\s+)?code\s*:?\s*(\d{5,7})/i);
        if(mContexte){
          log('  Code trouvé dans le mail.');
          return mContexte[1];
        }

        log(`  Email Indeed trouvé (${from.slice(0,40)}) mais code non extrait : sujet: "${subj.slice(0,60)}"`);
      }
      return null;
    } finally { lock.release(); await client.logout().catch(()=>{}); }
  }

  async function attendreCodeIndeed(dateMin, max=20, delai=4000){
    for(let i=0;i<max;i++){
      log(`  Boîte mail (tentative ${i+1}/${max})...`);
      const code = await recupererCodeIndeed(dateMin).catch(e=>{
        log(`  ⚠ IMAP: ${e.message}`); return null;
      });
      if(code){ log('  ✓ Code trouvé.'); return code; }
      await sleep(delai);
    }
    return null;
  }

  async function connexionAutomatiqueIndeed(page){
    const SIGNIN_URL = 'https://secure.indeed.com/auth?hl=fr_FR&service=my&co=FR';
    log('  Navigation vers la page de connexion Indeed...');
    await page.goto(SIGNIN_URL,{waitUntil:'domcontentloaded',timeout:20000});
    await sleep(2000);


    // ── Détection Cloudflare Turnstile sur la page de connexion ──
    try {
      const captchaType = await detecterEtResoudreCaptcha(page, 'connexion');
      if (captchaType) {
        log(`  ✓  CAPTCHA ${captchaType} résolu sur la page de connexion.`);
        await sleep(2000);
        // Re-vérifier si on est redirigé après résolution
        if (page.url().includes('cloudflare') || page.url().includes('challenge')) {
          log('  Page Cloudflare détectée après résolution, attente...');
          await sleep(5000);
        }
      }
    } catch(e) {
      log(`  ⚠  Échec résolution CAPTCHA connexion: ${e.message}`);
      log('  Passage en mode manuel...');
    }

    // Bannière cookies
    const cookieBtn = page.locator('button:has-text("Tout accepter"), button:has-text("Accepter")');
    if(await cookieBtn.first().isVisible({timeout:3000}).catch(()=>false)){
      await cookieBtn.first().click(); log('  Cookies acceptés.'); await sleep(800);
    }

    // ── Étape 1 : saisir l'email dans le champ "Adresse email" et cliquer Continuer ──
    // Indeed affiche d'abord "Continuer avec Google / Apple" + un champ email en dessous.
    // Il NE faut PAS cliquer Google, juste remplir le champ email et cliquer Continuer.
    const emailInput = page.locator(
      'input[type="email"], input[name="email"], input[id*="email"], input[placeholder*="email" i], input[placeholder*="Email" i]'
    ).first();
    if(await emailInput.isVisible({timeout:6000}).catch(()=>false)){
      await emailInput.click();
      await emailInput.fill('');
      await emailInput.pressSequentially(CONFIG.gmail.email, {delay:40});
      log(`  Email saisi : ${CONFIG.gmail.email}`);
      await sleep(400);

      // Clic sur le bouton Continuer (PAS "Continuer avec Google")
      // Le bouton Indeed est <button type="submit"> ou :has-text("Continuer →") hors du bloc Google
      const btnContinuer = page.locator(
        'button[type="submit"]:not(:has-text("Google")):not(:has-text("Apple")), ' +
        'button:has-text("Continuer"):not(:has-text("Google")):not(:has-text("Apple"))'
      ).first();
      if(await btnContinuer.isVisible({timeout:3000}).catch(()=>false)){
        await btnContinuer.click(); log('  Bouton Continuer cliqué.');
      } else {
        // Fallback : Entrée dans le champ
        await emailInput.press('Enter'); log('  Entrée pressée dans le champ email.');
      }
      await sleep(2500);
    } else {
      log('  ⚠  Champ email introuvable sur la page de connexion.');
    }

    // ── Étape 2 : page intermédiaire "Nous sommes ravis de vous revoir" ──
    // Indeed reconnaît l'email Google et propose "Continuer avec Google" + "Se connecter avec un code"
    // On cherche "Se connecter avec un code" et on clique dessus.
    const lienCode = page.locator(
      'a:has-text("Se connecter avec un code"), ' +
      'button:has-text("Se connecter avec un code"), ' +
      'a:has-text("connecter avec un code"), ' +
      '[href*="code"], a:has-text("code")'
    ).first();

    if(await lienCode.isVisible({timeout:5000}).catch(()=>false)){
      if(!CONFIG.gmail?.appPassword){
        log('  ⚠  gmail.appPassword vide dans config.json.');
        log('  ⚠  Génère un mot de passe d\'application Gmail sur myaccount.google.com > Sécurité > Mots de passe des applications');
        return false;
      }

      const dateAvant = new Date(Date.now() - 5000); // 5s de marge max (juste avant le clic)
      await lienCode.click();
      log('  "Se connecter avec un code" cliqué : email en cours d\'envoi...');
      await sleep(2500);

      // ── Étape 3 : saisir le code reçu par email ──
      const codeInput = page.locator(
        'input[name*="code" i], input[id*="code" i], input[placeholder*="code" i], input[aria-label*="code" i]'
      ).first();
      // Fallback : getByLabel
      const codeInputLabel = page.getByLabel(/indiquez le code|code/i).first();
      const inputFinal = await codeInput.isVisible({timeout:8000}).catch(()=>false) ? codeInput : codeInputLabel;
      await inputFinal.waitFor({state:'visible',timeout:10000}).catch(()=>{});

      log('  Attente du code par email (max ~80s)...');
      const code = await attendreCodeIndeed(dateAvant);
      if(!code){
        log('  ⚠  Code introuvable dans la boîte Gmail.');
        log('  ⚠  Vérifie : gmail.appPassword correct ? IMAP activé sur Gmail ?');
        return false;
      }

      await inputFinal.click();
      await inputFinal.fill(code);
      log('  Code saisi.');
      await sleep(400);

      // Clic Connexion
      const btnConnexion = page.locator(
        'button:has-text("Connexion"), button[type="submit"]:not(:has-text("Google"))'
      ).first();
      if(await btnConnexion.isVisible({timeout:3000}).catch(()=>false)){
        await btnConnexion.click(); log('  Bouton Connexion cliqué.');
      } else {
        await inputFinal.press('Enter'); log('  Entrée pressée.');
      }
      await sleep(3000);

    } else {
      log('  ⚠  Lien "Se connecter avec un code" introuvable.');
      log(`  URL actuelle : ${page.url()}`);
      return false;
    }

    // Vérifie la connexion
    await page.goto('https://fr.indeed.com/',{waitUntil:'domcontentloaded',timeout:15000});
    return await sessionActiveIndeed(page, 5);
  }

  // ─────────────────────────────────────────────────────────────────────────

  const {statutParUrl, maxId} = readExistingCsv();
  let nextId = maxId;
  let candidaturesEnvoyees = compterCandidaturesAujourdhui();
  let nouvelles=0, ignorees=0, echecs=0;
  log(`Candidatures Indeed déjà envoyées aujourd'hui : ${candidaturesEnvoyees}/${MAX_CANDIDATURES}`);

  try {
    // ── Vérification / connexion automatique ──
    log('Vérification connexion Indeed...');
    await page.goto('https://fr.indeed.com/',{waitUntil:'domcontentloaded',timeout:25000});
    await sleep(2500);
    let connecte = await sessionActiveIndeed(page);

    if(!connecte){
      log('  Session absente ou expirée : connexion automatique...');
      connecte = await connexionAutomatiqueIndeed(page);

      if(!connecte){
        // Dernier recours : connexion manuelle
        log('');
        log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
        log('  Connexion automatique échouée.');
        log('  Connecte-toi manuellement dans la fenêtre Edge ouverte.');
        log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
        await attendreEntree('\n  ⏎  Connecté ? Appuie sur ENTRÉE...\n');
        await page.goto('https://fr.indeed.com/',{waitUntil:'domcontentloaded',timeout:20000});
        await sleep(2000);
        connecte = await sessionActiveIndeed(page, 4);
      }

      if(connecte){
        await context.storageState({path:AUTH_PATH});
        logOk('Session sauvegardée dans auth-indeed.json.');
      } else {
        logWarn('Connexion non confirmée : le script continue quand même.');
      }
    } else {
      log('  ✓  Connecté (session réutilisée).');
    }

    // ── Navigation vers les offres ──
    log('');
    log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    log('  Navigation vers les offres Indeed...');
    log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    // Scrape plusieurs pages (15 offres par page) pour chacune des recherches
    // enregistrees, jusqu'a MAX_PAGES (config.indeed.maxPages, defaut 15). Le
    // plafond de candidatures est global : quand il tombe, les recherches
    // restantes ne sont pas ouvertes.
    let plafondAtteint = false;
    // Le plafond quotidien peut arreter le passage avant la fin : le temps
    // restant affiche est celui de toutes les offres lues, plafond non compris.
    const prog = noyau.creerProgression({ log, logTitre, logDetail });

    for(let numRecherche=0; numRecherche<INDEED_URLS.length && !plafondAtteint; numRecherche++){
    if(INDEED_URLS.length > 1) log(`\n── Recherche ${numRecherche+1}/${INDEED_URLS.length}`);
    await page.goto(INDEED_URLS[numRecherche], {waitUntil:'domcontentloaded', timeout:30000}).catch(()=>{});
    await sleep(3000);
    log(`  URL: ${page.url()}`);

    for(let numPage=0; numPage<MAX_PAGES && !plafondAtteint; numPage++){
      log(`\n=== Page ${numPage+1}/${MAX_PAGES} ===`);

      // Attendre les cartes d'offres
      await page.locator('[data-jk]').first().waitFor({state:'attached', timeout:15000}).catch(()=>{ log('  Aucune carte détectée.'); });
      await sleep(1500);

      // Le popup « Découvrez en premier les nouvelles offres » apparaît souvent
      // sur cette page de résultats : on le ferme avant de parcourir les offres.
      await fermerPopupsIndeed(page);

      // Récupère toutes les cartes d'offres visibles dans la liste gauche
      const cartes = page.locator('div.cardOutline[data-jk], div.job_seen_beacon a[data-jk], a.jcs-JobTitle[data-jk]');
      // Sélecteur plus robuste : les liens titre qui ont un data-jk
      const cartesListe = page.locator('ul.css-pygyny li, ul[aria-label] li').filter({has: page.locator('[data-jk]')});
      const nbCartes = await cartesListe.count().catch(()=>0);
      log(`  ${nbCartes} offre(s) détectée(s) sur cette page.`);

      // Si pas de cartes avec ce sélecteur, fallback sur les liens [data-jk]
      const liensOffres = page.locator('a.jcs-JobTitle[data-jk], h2 a[data-jk]');
      const nbLiens = await liensOffres.count().catch(()=>0);
      log(`  ${nbLiens} lien(s) d'offres détecté(s).`);

      const total = Math.max(nbCartes, nbLiens);
      if(total === 0){ log('  Aucune offre trouvée sur cette page, arrêt.'); break; }
      const jksPage = await liensOffres.evaluateAll((els) => els.map((e) => e.getAttribute('data-jk'))).catch(() => []);
      prog.prevoir(new Set(jksPage.filter(Boolean).map((jk) => `https://fr.indeed.com/viewjob?jk=${jk}`)
        .filter((u) => statutParUrl.get(u) !== 'OK')).size,
        { partiel: numPage < MAX_PAGES - 1 || numRecherche < INDEED_URLS.length - 1 });

      for(let i=0; i<total; i++){
        if(candidaturesEnvoyees >= MAX_CANDIDATURES){
          logWarn(`Plafond atteint (${candidaturesEnvoyees}/${MAX_CANDIDATURES} aujourd'hui).`);
          plafondAtteint = true; break;
        }

        nextId++;
        const id = nextId;
        let nom='', employeur='', lieu='', tjm='', duree='', jobUrl='', jobJk='';
        let pauseApresEnvoi = false;
        let score='', justif='', lettre='', statut='KO', candidatureStatut='Non compatible';

        try {
          // Récupère le lien de l'offre
          const lien = liensOffres.nth(i);
          if(!await lien.isVisible({timeout:2000}).catch(()=>false)){ nextId--; continue; }

          jobJk = await lien.getAttribute('data-jk').catch(()=>'');
          const href = await lien.getAttribute('href').catch(()=>'');
          jobUrl = jobJk ? `https://fr.indeed.com/viewjob?jk=${jobJk}` : (href ? `https://fr.indeed.com${href}` : '');
          if(!jobUrl){ nextId--; continue; }

          // Déjà traité ?
          if(statutParUrl.get(jobUrl)==='OK'){
            ignorees++; logDetail(`déjà traitée : ${jobUrl}`); nextId--; continue;
          }
          prog.suivante(jobUrl);

          nom = (await lien.getAttribute('title').catch(()=>null)) || (await lien.innerText().catch(()=>'')).trim();
          if(!nom){ nextId--; continue; }

          // Scroll vers le lien et clic pour ouvrir le panneau droit
          await lien.scrollIntoViewIfNeeded().catch(()=>{});
          await sleep(300);
          await lien.click().catch(()=>{});
          await sleep(1200);

          // Le panneau de droite ne suit pas toujours le clic : Indeed charge
          // l'offre en arriere-plan, et un panneau qui n'a pas encore change
          // presente toujours l'offre PRECEDENTE. Attendre deux secondes puis
          // lire sans verifier, c'est risquer d'attribuer la description, le
          // salaire et le lieu d'une offre a une autre — et de postuler sur la
          // foi d'un score calcule sur le mauvais texte. Pire qu'une
          // description vide, parce que silencieux.
          // Mesure du 08/10/2026 : quatre selections de suite ont laisse le
          // panneau sur la premiere offre.
          // Chaque carte porte sa clef (data-jk) et le panneau porte celle de
          // l'offre qu'il affiche : on attend qu'elles coincident.
          const clefOffre = await lien.getAttribute('data-jk').catch(() => null);
          if (clefOffre) {
            const panneauSuit = async (ms) => page.waitForFunction(
              (k) => {
                const vue = document.querySelector('[data-testid="viewjob-main-content"], #jobsearch-ViewjobPaneWrapper');
                return !!vue && vue.innerHTML.indexOf('jk=' + k) !== -1;
              },
              clefOffre,
              { timeout: ms }
            ).then(() => true).catch(() => false);

            // Un panneau en retard n'est pas une offre perdue : on reclique.
            let aJour = await panneauSuit(4000);
            if (!aJour) {
              await lien.click().catch(() => {});
              aJour = await panneauSuit(4000);
            }

            // Et si le clic ne prend toujours pas, on passe par l'adresse.
            //
            // Mesure du 08/10/2026 : sur la recherche « grc » de l'utilisateur,
            // cinq des seize offres de la premiere page portent « Candidature
            // simplifiee » — donc candidatables depuis Indeed — et deux d'entre
            // elles etaient justement celles que le robot abandonnait sur
            // « le panneau refuse ». Chargee par son adresse, l'une d'elles
            // s'affiche parfaitement : panneau complet, 3560 caracteres de
            // description, bouton « viewjob-indeed-apply » present.
            // Le clic n'est donc pas fiable — Indeed l'intercepte en
            // JavaScript, et le gestionnaire n'est pas toujours en place —
            // alors que l'adresse, elle, est deterministe. La page de
            // resultats affiche l'offre demandee quand on lui passe
            // &vjk=<clef>, et comme la pagination vit dans l'URL (start=),
            // recharger ne fait pas perdre sa place.
            if (!aJour) {
              try {
                const adresse = new URL(page.url());
                adresse.searchParams.set('vjk', clefOffre);
                log(`  [ID ${id}] Le clic n'ouvre pas le panneau : ouverture par l'adresse…`);
                await page.goto(adresse.toString(), { waitUntil: 'domcontentloaded', timeout: 30000 });
                aJour = await panneauSuit(8000);
              } catch (e) {
                logWarn(`  [ID ${id}] Ouverture par l'adresse impossible : ${String(e.message).slice(0, 70)}`);
              }
            }

            if (!aJour) {
              logWarn(`  [ID ${id}] Offre illisible (clef ${clefOffre}) : ni le clic ni l'adresse n'ouvrent le panneau.`);
              nextId--; continue;
            }
          } else {
            // Sans clef, on ne peut rien garantir : on laisse le temps habituel.
            await sleep(1200);
          }
          await sleep(500);

          // Lire les infos du panneau droite (description complète)
          //
          // Releve du 08/10/2026, en inspectant fr.indeed.com : le conteneur
          // #jobsearch-ViewjobPaneWrapper existe toujours, mais TOUT son
          // contenu a ete refondu en React Native Web. Aucun des anciens
          // selecteurs ne repond plus :
          //   #jobDescriptionText                        -> 0 element
          //   .jobsearch-JobComponent-description        -> 0
          //   [data-company-name="true"]                 -> 0
          //   [data-testid="job-location"]               -> 0
          //   #salaryInfoAndJobType                      -> 0
          // D'ou « Description vide, skip » sur chaque offre.
          //
          // Les classes CSS sont desormais generees (css-g5y9jx, r-1udh08x) :
          // on ne s'appuie que sur les data-testid et sur une classe de
          // contenu stable, .simple-job-description-html.
          //
          // Et la lecture coutait 97 s par offre : employeur, lieu et salaire
          // etaient lus SANS timeout explicite, donc avec le delai Playwright
          // par defaut de 30 s chacun. Trois champs facultatifs introuvables
          // = une minute et demie perdue avant meme de lire la description.
          // Un champ facultatif se lit vite ou ne se lit pas.
          const panneauDroit = page.locator(
            '[data-testid="viewjob-main-content"], #jobsearch-ViewjobPaneWrapper, .fastviewjob, div[class*="ViewJobLayout"]'
          ).first();
          const lire = async (sel, ms = 2500) =>
            (await panneauDroit.locator(sel).first().innerText({ timeout: ms }).catch(() => '')).trim();

          // L'employeur : le lien vers sa fiche Indeed le porte proprement.
          employeur = await lire('a[href*="/cmp/"]:not(:has(img))', 2000)
            || await lire('[data-company-name="true"], .css-19eicqx', 1500);

          // Le lieu vit dans la bande « Employeur · note · ville ». On retire
          // le nom de l'employeur puis la note (« · 3.8 ») : ce qui reste est
          // la ville. Le resume structure sert de repli (« Trouve sur … »).
          const bandeMeta = await lire('[data-testid="company-info-metadata"]', 2000);
          lieu = (() => {
            let t = bandeMeta;
            if (employeur && t.startsWith(employeur)) t = t.slice(employeur.length);
            t = t.replace(/^\s*·?\s*\d(?:[.,]\d)?\s*/, '').replace(/^\s*·\s*/, '').trim();
            return t;
          })()
            || await lire('[data-testid="job-location"], [data-testid="inlineHeader-companyLocation"]', 1200);

          const salairePanneau = await lire('[data-testid="structured-job-summary"]', 2000)
            || await lire('#salaryInfoAndJobType, [data-testid="attribute_snippet_testid"]', 1200);
          tjm = extraireSalaireApprox(salairePanneau) || '';
          duree = salairePanneau.match(/CDI|CDD|Freelance|Mission|Intérim|Alternance/i)?.[0] || '';
          if (!lieu) {
            lieu = (salairePanneau.match(/Trouv[ée]\s+sur\s+([^\n]{3,60})/i) || [])[1] || '';
            lieu = lieu.trim();
          }

          const description = await lire(
            '.simple-job-description-html, [data-testid="viewjob-job-content"], #jobDescriptionText, .jobsearch-JobComponent-description',
            6000
          );
          if(!description){
            log(`  [ID ${id}] Description vide, skip.`);
            // Dire ce qu'on a vu : une refonte du panneau se reconnait a ce que
            // le conteneur reponde alors que son contenu, non.
            const panneauLa = await panneauDroit.count().catch(() => 0);
            logWarn(`    Panneau ${panneauLa ? 'present' : 'absent'}`
              + ` — employeur "${employeur || '?'}", lieu "${lieu || '?'}".`
              + (panneauLa ? ' Si cela se repete, Indeed a change son balisage.' : ''));
            nextId--; continue;
          }
          if(!tjm) tjm = extraireSalaireApprox(description);

          log(`  [ID ${id}] ${nom} : ${employeur} (${lieu})`);
          log(`  [ID ${id}] Scoring IA...`);

          const res = await scorerOffre({nom, employeur, lieu, duree, tjm, description});
          score = res.score; justif = res.justification||''; lettre = res.lettre_motivation||''; statut='OK';

          log(`  [ID ${id}] Score : ${couleurScore(score)} : ${res.decision}`);

          // ── Candidature si score suffisant ──
          if(Number(score) >= SCORE_THRESHOLD && candidaturesEnvoyees < MAX_CANDIDATURES){
            // Les deux chemins de candidature se distinguent par leur
            // data-testid, pas par leur libelle. Releve du 08/10/2026 sur
            // fr.indeed.com, verifie sur une offre de chaque sorte :
            //   [data-testid="viewjob-indeed-apply"]  « Postuler maintenant »
            //      -> smartapply.indeed.com : candidature DEPUIS Indeed
            //   [data-testid="viewjob-apply"]         « Continuer pour postuler »
            //      -> /applystart, puis le site de l'employeur
            //
            // Les selecteurs precedents ne repondaient plus du tout :
            //   button[id="indeedApplyButton"]     -> 0 element
            //   « Postuler sur Indeed »            -> 0
            //   span.indeed-apply-widget button    -> 0
            // Le robot concluait donc « bouton introuvable » sur CHAQUE offre,
            // y compris les neuf sur seize qui portaient « Candidature
            // simplifiee » dans la liste de resultats. Autrement dit il voyait
            // des offres candidatables et les declarait externes.
            //
            // On regarde le chemin interne d'abord : c'est le seul qu'un robot
            // puisse suivre, et le seul dont l'absence justifie de rendre la
            // main.
            const btnPostuler = panneauDroit.locator(
              '[data-testid="viewjob-indeed-apply"], a:has-text("Postuler maintenant"), '
              + 'button[id="indeedApplyButton"], button:has-text("Postuler sur Indeed"), '
              + 'span.indeed-apply-widget button'
            ).first();
            const candidatureInterne = await btnPostuler.isVisible({ timeout: 3000 }).catch(() => false);
            if (!candidatureInterne) {
              const btnExterne = panneauDroit.locator(
                '[data-testid="viewjob-apply"], a:has-text("Continuer pour postuler"), '
                + 'button:has-text("Continuer pour postuler")'
              ).first();
              if (await btnExterne.isVisible({ timeout: 800 }).catch(() => false)) {
                log('  [ID ' + id + '] Candidature sur le site de l\'employeur : a faire a la main.');
                candidatureStatut = 'Externe';
              }
            }
            if (candidatureInterne && !String(lettre).trim()) {
              logWarn(`  [ID ${id}] Offre retenue sans lettre, même redemandée : candidature non envoyée.`);
              candidatureStatut = noyau.SANS_LETTRE;
            } else if (candidatureInterne) {
              // Le CV a joindre : le tien, ou un CV écrit pour cette annonce.
              CV_PDF_PATH = await cvCible.cvPourOffre({
                cle: 'indeed', config: CONFIG,
                offre: `${nom}\n${employeur}\n${lieu}\n\n${description}`,
                regles: noyau.lireRegles(REGLES_PATH),
                generique: CV_GENERIQUE, poste: nom, employeur, log,
              });
              log(`  [ID ${id}] Ouverture formulaire candidature...`);

              // Attendre l'ouverture d'un nouvel onglet (Indeed ouvre smartapply dans un nouvel onglet)
              const [pageCandidature] = await Promise.all([
                context.waitForEvent('page', { timeout: 8000 }).catch(() => null),
                btnPostuler.click(),
              ]);

              if (pageCandidature) {
                log(`  [ID ${id}] Formulaire dans un nouvel onglet : ${pageCandidature.url().slice(0,60)}`);
                await pageCandidature.waitForLoadState('domcontentloaded', { timeout: 15000 }).catch(() => {});
                await sleep(2000);
              } else {
                // Pas de nouvel onglet : formulaire dans la page courante
                log(`  [ID ${id}] Formulaire dans la page courante.`);
                await sleep(2000);
              }

              const pageFormulaire = pageCandidature || page;

              noyau.offreEnCours({ Source: 'Indeed', ID_offre: id, 'Lien offre': jobUrl, date_scrap: formatDateHeure(new Date()), TJM: tjm, lieu, nom, Employeur: employeur, score, justification: justif, lettre_motivation: lettre });
              candidatureStatut = await remplirCandidatureIndeed(pageFormulaire, lettre, id).catch(noyau.aLaMain(logWarn));

              if(candidatureStatut==='Envoyée'){
                logTitre(`  >>> CANDIDATURE ENVOYÉE : ${nom} <<<`);
                candidaturesEnvoyees++;
                log(`  Candidatures envoyées aujourd'hui : ${candidaturesEnvoyees}/${MAX_CANDIDATURES}`);
                if(pageFormulaire !== page){ await pageFormulaire.close().catch(()=>{}); }
                await page.bringToFront().catch(()=>{});
                pauseApresEnvoi = true;   // apres l'ecriture du suivi
              } else {
                if(candidatureStatut==='À vérifier') candidaturesEnvoyees++;
                logWarn(`Candidature non finalisée (${candidatureStatut})`);
                if(pageFormulaire !== page){ await pageFormulaire.close().catch(()=>{}); }
                await page.bringToFront().catch(()=>{});
                await sleep(1500);
              }
            } else if (candidatureStatut !== 'Externe') {
              // Ni chemin interne, ni chemin externe reconnu : la seule
              // conclusion honnete est qu'on ne sait pas, et qu'un balisage a
              // peut-etre encore change.
              logWarn(`  [ID ${id}] Aucun bouton de candidature reconnu sur cette offre.`);
              candidatureStatut = 'Externe';
            }
          } else if(Number(score) >= SCORE_THRESHOLD && candidaturesEnvoyees >= MAX_CANDIDATURES){
            candidatureStatut = 'Plafond atteint';
          }

        } catch(err){
          logErr(`[ID ${id}] ${err.message}`);
          // Bouton d'envoi deja clique : peut-etre partie, on l'ecrit au suivi.
          if(noyau.clicFait(jobUrl)){
            if(candidatureStatut!=='Envoyée') candidatureStatut='À vérifier';
            statut='OK';
          } else {
            statut='KO'; echecs++;
            nextId--;
            await sleepAleatoire(2000, 4000);
            continue;
          }
        }

        appendRowToCsv({
          Source: 'Indeed',
          ID_offre: id,
          'Lien offre': jobUrl,
          date_scrap: formatDateHeure(new Date()),
          TJM: tjm,
          lieu,
          duree,
          nom,
          Employeur: employeur,
          score,
          justification: justif,
          lettre_motivation: lettre,
          etat_traitement: statut,
          candidature: candidatureStatut,
        });
        statutParUrl.set(jobUrl, statut);
        if(pauseApresEnvoi) await sleepAleatoire(15000, 40000);
        if(statut==='OK') nouvelles++; else echecs++;

        await sleepAleatoire(2000, 5000);
      }

      if(plafondAtteint) break;

      // Page suivante
      const btnNext = page.locator('a[data-testid="pagination-page-next"], a[aria-label="Page suivante"]').first();
      if(await btnNext.isVisible({timeout:3000}).catch(()=>false)){
        await btnNext.click(); await sleep(3000);
      } else {
        log('  Pas de page suivante, fin de cette recherche.'); break;
      }
    }
    }

    log(`  Terminé : ${nouvelles} OK | ${echecs} KO | ${ignorees} ignorées (déjà OK)`);
    prog.bilan();
    noyau.bilanSelecteurs(logWarn);
    log(`  Candidatures envoyées aujourd'hui : ${candidaturesEnvoyees}/${MAX_CANDIDATURES}`);

  } catch(err){
    logErr('Erreur globale : ' + err.message);
    process.exitCode = 1;   // sinon un passage coupe en route s'affichait « OK »
  } finally {
    // Sans ce finally, une erreur en cours de route laissait Edge ouvert et le
    // processus suspendu : Playwright maintient le programme en vie tant qu'un
    // navigateur reste ouvert, et la tache planifiee du lendemain trouvait la
    // fenetre de la veille encore la.
    noyau.cloturerCsv(CSV_PATH, log);   // le suivi d'abord : une candidature partie doit s'y retrouver
    log('Fermeture du navigateur...');
    await context.close().catch(()=>{});
    log('Navigateur fermé.');
  }
})().catch((e) => { logErr('Arrêt : ' + e.message); process.exit(1); });