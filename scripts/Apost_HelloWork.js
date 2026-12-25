const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const { chargerConfig, ROOT } = require('../config/config-loader');
const noyau = require('../config/noyau');
const cvCible = require('../config/cv-cible');
const CONFIG = chargerConfig();
const HW = CONFIG.hellowork || {};
const LI = CONFIG.linkedin || {};
const IA_CFG = CONFIG.ia || {};
// Jusqu'a trois recherches enregistrees, parcourues dans le meme passage.
const URLS = noyau.urlsPlateforme(CONFIG, 'hellowork', 'HelloWork');
const SEUIL = Number(HW.scoreThresholdCandidature) || 70;
const AUTH_PATH = path.join(ROOT, 'config', 'auth-hellowork.json');
const CSV_PATH = path.join(ROOT, (CONFIG.fichiers && CONFIG.fichiers.csv) || 'output/Suivi.csv');
const REGLES_PATH = path.join(ROOT, (CONFIG.fichiers && CONFIG.fichiers.regles) || 'config/Regles.txt');
// Resolution deleguee au noyau : le launcher enregistre parfois le nom nu
// du PDF, sans le dossier assets/ ou il l'a pourtant depose.
const CV_GENERIQUE = noyau.cheminCv(CONFIG, ROOT);
// Le CV joint a la candidature : celui depose dans les Reglages, ou celui que
// cvCible fabrique pour l'annonce en cours quand l'option est activee pour
// cette plateforme. Repose sur CV_GENERIQUE avant chaque offre.
let CV_PDF_PATH = CV_GENERIQUE;
const CSV_HEADERS = ['Source','ID_offre','Lien offre','date_scrap','TJM','lieu','duree','nom','Employeur','score','justification','lettre_motivation','etat_traitement','candidature'];
// -- Journal --------------------------------------------------------------
// Mise en forme commune a tous les robots (noyau.creerJournal) : meme
// horodatage, meme etiquette de robot, memes niveaux. Deux terminaux ouverts
// cote a cote se relisent enfin de la meme facon, et les avertissements
// partent sur stderr au lieu de se noyer dans le flot ordinaire.
const C = noyau.COULEURS;
const { log, logOk, logWarn, logErr, logTitre, logDetail } = noyau.creerJournal('HelloWork');
// Alias historiques : ces robots colorent en ligne (C.v + texte + C.w).
// Les conserver evite de reecrire des centaines d'appels pour rien.
Object.assign(C, { j: C.jaune, v: C.vert, r: C.rouge, c: C.cyan,
                   m: C.magenta, g: C.gris, w: C.reset });
// Meme horodatage que les autres robots : la page Mes candidatures trie et
// filtre sur cette colonne, et une date sans heure range mal les offres
// d'un meme jour.
function formatDateHeure(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
async function fermerPopups(page) {
  // Didomi / RGPD
  const selecteurs = [
    'button#didomi-notice-agree-button',
    'button:has-text("Tout accepter")',
    'button:has-text("Accepter et fermer")',
    'button:has-text("Accepter")',
    'button:has-text("Continuer sans accepter")',
    'button:has-text("OK")',
    '[data-cy="accept-cookies"]',
    '.didomi-continue-without-agreeing',
  ];
  for (const sel of selecteurs) {
    const btn = page.locator(sel).first();
    if (await btn.isVisible({timeout:1500}).catch(()=>false)) {
      await btn.click();
      await new Promise(r => setTimeout(r, 800));
      return true;
    }
  }
  return false;
}
// Playwright ouvre Edge sur un profil temporaire qu'il cree lui-meme
// (launchPersistentContext('')) : rien n'exige que l'Edge de l'utilisateur soit
// ferme. Ce robot appelait pourtant « taskkill /F /IM msedge.exe », qui ne fait
// pas la difference entre une fenetre de navigation et l'Edge pilote par un
// autre robot. Deux robots lances a la suite, et le premier perdait son
// navigateur en pleine course : France Travail est mort dix-neuf secondes apres
// son demarrage, pendant la saisie de son code de securite.
function chargerCsvExistant() { const c = new Set(); if (fs.existsSync(CSV_PATH)) { const l = require('../config/csv').analyserCsv(fs.readFileSync(CSV_PATH,'utf-8')); for (let i=1;i<l.length;i++){const cols=l[i];if(cols[2]&&cols[CSV_HEADERS.indexOf('etat_traitement')]!=='Erreur IA')c.add(cols[2].trim());} } else { fs.mkdirSync(path.dirname(CSV_PATH),{recursive:true}); fs.writeFileSync(CSV_PATH,CSV_HEADERS.join(';')+'\n','utf-8'); } return c; }
function ajouterCsv(d) {
  // Delegue au noyau : meme tampon anti-verrou Excel que les autres robots,
  // avec en plus une derniere tentative d'ecriture a la fermeture du processus.
  noyau.ecrireLigneCsv(CSV_PATH, CSV_HEADERS, d, log);
}

// Chaine Mistral -> Groq -> Gemini deleguee au noyau : relance sur quota
// depasse, erreurs traduites en francais, message clair si aucune cle.
async function appelIA(sys, usr) {
  return noyau.appelIA(usr || sys, { ia: IA_CFG, systeme: usr ? sys : '', log });
}

// Parseur JSON tolerant : gere les retours a la ligne non echappes dans les chaines,
// les backticks, le texte parasite autour, les virgules finales.
function parseJsonIA(brut) {
  return noyau.parseJsonIA(brut);
}
async function scorerOffre(texte, regles) {
  const sys = `Tu dois evaluer la concordance entre une offre d'emploi et le CV d'un candidat.

Voici les regles de calcul du score de concordance et le CV de reference du candidat :

${regles}

---
Voici l'offre a evaluer :
${texte}

---
Applique STRICTEMENT le bareme ci-dessus (y compris les exclusions automatiques).
Reponds UNIQUEMENT avec un objet JSON valide (rien d'autre, pas de backticks), de la forme exacte :
{
  "score": <entier entre 0 et 100>,
  "justification": "<2 a 4 phrases expliquant le score>",
  "lettre": "<UNIQUEMENT si score >= ${SEUIL} : une lettre de motivation courte (100-150 mots), en francais, qui sonne comme ecrite par un vrai humain presse et sincere, PAS comme une lettre generee par IA.

INTERDICTIONS STRICTES (tics d'IA a eviter ABSOLUMENT) :
- N'ouvre JAMAIS par 'Votre recherche d'un X resonne avec mon parcours' ou variante.
- Ne termine JAMAIS par 'Je serais ravi d'echanger sur la maniere dont mon profil pourrait contribuer a...'
- Evite les formules creuses : 'mon profil hybride', 'vision technique et strategique', 'rigueur et pragmatisme', 'force de proposition'.
- N'aligne pas 3-4 certifications a la suite juste pour caser des mots-cles. Integre 1-2 elements concrets par phrase.
- Ne construis pas 3 paragraphes de taille egale avec la meme architecture. Varie.

CE QU'IL FAUT FAIRE :
- Commence par un fait concret (resultat chiffre, situation vecue, ce qui a attire l'attention dans CETTE offre precise).
- Ecris comme un vrai message : phrases de longueur inegale, ton direct, pas de symetrie parfaite.
- Mentionne 1 ou 2 details specifiques a l'offre (un outil, un contexte cite dans la description).
- Varie l'ouverture et la fin d'une lettre a l'autre.
- Termine simplement, sans formule ampoulee.
- Signe avec le vrai nom, telephone et email du candidat tels qu'ils apparaissent dans le CV ci-dessus. JAMAIS de nom invente, JAMAIS de crochets [], JAMAIS de placeholder.
- N'utilise JAMAIS de tirets doubles ou cadratins.

Structure en 2-3 courts paragraphes separes par des retours a la ligne. Sinon (score < ${SEUIL}) mets une chaine vide.>"
}`;
  const brut = await appelIA(sys, '');
  const parsed = parseJsonIA(brut);
  if (!parsed) log('  Reponse IA non parsable (apres reparation)');
  return parsed;
}
// Un envoi n'est acquis que confirme.
//
// Le code precedent cliquait « Postuler », avalait l'echec du clic dans un
// .catch(() => {}), attendait trois secondes, puis ecrivait « Candidature
// envoyee » dans le journal ET dans Suivi.csv — sans avoir rien verifie. Un
// champ obligatoire reste vide, une erreur du site, un clic qui ne prend pas,
// et l'utilisateur lisait qu'il avait postule. Il ne reprenait donc jamais
// l'offre a la main : l'offre etait perdue en silence, et comptee comme un
// succes. C'est la pire issue possible pour un robot de candidature.
//
// Seule preuve admise : une confirmation apparue apres le clic, ou l'ecran de
// suivi. Sinon la ligne part en « a verifier ».
async function envoiConfirme(page, avant) {
  return (await noyau.preuveEnvoi(page, avant, { url: /mes-candidatures|\/candidatures/ })).etat === 'envoyee';
}

(async () => {
  log(C.m+'=== APOST : HelloWork ==='+C.w);
  if (!URLS.length) { log(C.r+'URL HelloWork non configuree.'+C.w); return; }
  if (!fs.existsSync(REGLES_PATH)) { log(C.r+'Regles.txt introuvable.'+C.w); return; }
  const regles = noyau.lireRegles(REGLES_PATH);
  const connus = chargerCsvExistant();
  let context = null;
  try {
    const opts = { headless:false, channel:'msedge', args:['--disable-blink-features=AutomationControlled','--start-maximized','--no-first-run'], ignoreDefaultArgs:['--enable-automation'], viewport:null, locale:'fr-FR', timezoneId:'Europe/Paris' };
    context = await chromium.launchPersistentContext('', opts);
    log('  Edge lance.');
  } catch(err) {
    log('  Edge indisponible, Chromium standard.');
    const opts2 = { headless:false, args:['--disable-blink-features=AutomationControlled','--start-maximized'], ignoreDefaultArgs:['--enable-automation'], viewport:{width:1366,height:768}, locale:'fr-FR', timezoneId:'Europe/Paris' };
    context = await chromium.launchPersistentContext('', opts2);
  }
  // storageState est ignore par launchPersistentContext : on rejoue la session a la main.
  await noyau.injecterSession(context, AUTH_PATH, log);
  let page = context.pages()[0] || await context.newPage();
  // Un compteur par ISSUE. « 12 offres analysees » ne dit pas si une seule
  // candidature est partie ; c'est pourtant la seule chose qu'on veut savoir
  // en fin de passage.
  let candidatures = 0, analysees = 0, aVerifier = 0, echecs = 0,
      sousSeuil = 0, manuelles = 0, illisibles = 0, erreursIA = 0;
  // La page suivante ne se decouvre qu'en fin de page : le total reste donc
  // « au moins » tant que le robot lit des resultats.
  const prog = noyau.creerProgression({ log, logTitre, logDetail });
  try {
    // Connexion
    log('Verification session HelloWork...');
    await page.goto('https://www.hellowork.com/fr-fr/candidat/connexion-inscription.html#connexion', {waitUntil:'domcontentloaded',timeout:20000});
    await sleep(2000);
    await fermerPopups(page);
    // Session valide = le site nous a sortis de la page de connexion.
    // Deux pieges, tous deux mesures en direct :
    //  - l'URL DEMANDEE est « connexion-inscription.html#connexion » : tant que
    //    la redirection n'a pas eu lieu, tout test conclut « non connecte » ;
    //  - apres redirection l'URL devient « mon-profil.html#connexion » : le
    //    FRAGMENT est conserve, et chercher « connexion » dans l'URL entiere
    //    repondait donc encore « non connecte » sur une session parfaitement
    //    valide (90 cookies restaures, page affichant « Hello prenom »).
    // On ne regarde donc que le chemin, jamais le fragment, et on laisse le
    // temps a la redirection de se produire.
    const cheminSansAncre = () => {
      try { return new URL(page.url()).pathname; } catch (e) { return page.url(); }
    };
    const estConnecte = await noyau.attendreConnecte(
      () => !/connexion|login|inscription/i.test(cheminSansAncre()),
      { tentatives: 6, delaiMs: 1500, log: log, nom: 'Session HelloWork' }
    );
    if (!estConnecte) {
      log('Session absente. Connexion via LinkedIn...');
      await fermerPopups(page);
      await sleep(1000);
      // Trouver le bouton LinkedIn : scan large (href, innerHTML, aria-label, class)
      let liClique = false;
      const liUrl = await page.evaluate(() => {
        // Chercher par href
        const parHref = document.querySelector('a[href*="linkedin"], a[href*="Linkedin"]');
        if (parHref) return parHref.getAttribute('href') || '__click__';
        // Chercher par innerHTML (SVG contenant linkedin)
        const tousA = [...document.querySelectorAll('a, button')];
        for (const el of tousA) {
          const h = (el.innerHTML + ' ' + (el.className || '') + ' ' + (el.getAttribute('aria-label') || '')).toLowerCase();
          if (h.includes('linkedin')) return el.getAttribute('href') || '__click__';
        }
        return null;
      });
      if (liUrl && liUrl !== '__click__') {
        log('  Lien LinkedIn OAuth trouve : ' + liUrl.slice(0, 60) + '...');
        await page.goto(liUrl.startsWith('http') ? liUrl : 'https://www.hellowork.com' + liUrl, {waitUntil:'domcontentloaded',timeout:15000});
        liClique = true; await sleep(3000);
      } else if (liUrl === '__click__') {
        await page.evaluate(() => {
          const tousA = [...document.querySelectorAll('a, button')];
          for (const el of tousA) {
            const h = (el.innerHTML + ' ' + (el.className || '') + ' ' + (el.getAttribute('aria-label') || '')).toLowerCase();
            if (h.includes('linkedin')) { el.click(); return; }
          }
        });
        liClique = true; log('  Bouton LinkedIn clique via JS.'); await sleep(3000);
      }
      if (!liClique) {
        // Dernier recours : le premier des deux boutons sociaux (LinkedIn est toujours le premier avant Google)
        log('  Tentative clic sur le premier bouton social...');
        const sociaux = page.locator('a:has(svg), button:has(svg)');
        const nb = await sociaux.count();
        if (nb > 0) { await sociaux.first().click(); liClique = true; log('  Premier bouton social clique.'); await sleep(3000); }
      }
      if (!liClique) {
        log('  Bouton LinkedIn introuvable. Clique dessus manuellement dans Edge (2 min max)...');
        const debut = Date.now();
        while (Date.now() - debut < 120000) {
          await sleep(2000);
          if (page.url().includes('linkedin.com') || (!page.url().includes('connexion') && !page.url().includes('login'))) break;
        }
      }
      if (page.url().includes('linkedin.com')) {
        const emailIn = page.locator('#username'); const passIn = page.locator('#password');
        if (await emailIn.isVisible({timeout:5000}).catch(()=>false)) {
          log('  Saisie identifiants LinkedIn...'); await emailIn.fill(LI.email||''); await sleep(500); await passIn.fill(LI.password||''); await sleep(500); await page.locator('button[type="submit"]').click(); await sleep(4000);
        }
        if (/checkpoint|challenge|verify/.test(page.url())) {
          log('  Verification LinkedIn requise. Valide dans Edge (5 min max)...');
          const debut = Date.now(); while (Date.now()-debut < 300000) { await sleep(3000); if (!/checkpoint|challenge|verify|login/.test(page.url())) break; }
        }
        const autoriser = page.locator('button:has-text("Autoriser"), button:has-text("Allow")');
        if (await autoriser.first().isVisible({timeout:5000}).catch(()=>false)) { await autoriser.first().click(); await sleep(3000); }
      }
      await page.waitForLoadState('domcontentloaded',{timeout:15000}).catch(()=>{});
      await sleep(2000);
      if (page.url().includes('connexion')||page.url().includes('login')) {
        log('  En attente de connexion... Connecte-toi dans Edge si besoin (2 min max).');
        const d2 = Date.now();
        while (Date.now() - d2 < 120000) {
          await sleep(3000);
          if (!page.url().includes('connexion') && !page.url().includes('login')) break;
        }
        if (page.url().includes('connexion')||page.url().includes('login')) { log(C.r+'Connexion echouee apres attente.'+C.w); await context.close().catch(()=>{}); return; }
      }
      // Jamais un etat vide par-dessus un fichier valide : voir
    // noyau.sauvegarderSession.
    await noyau.sauvegarderSession(context, AUTH_PATH, { log, logWarn, nom: 'Session HelloWork' }); log('  Connexion reussie, session sauvegardee.');
    } else { log('  Session HelloWork valide.'); }

    // Scraping page par page, pour chacune des recherches enregistrees.
    // `connus` etant partage, une offre vue dans deux recherches n'est traitee
    // qu'une fois.
    for (let r = 0; r < URLS.length; r++) {
    if (URLS.length > 1) log('\n'+C.m+'── Recherche '+(r+1)+'/'+URLS.length+C.w);
    let urlPage = URLS[r];
    let pageNum = 1;
    while (urlPage) {
      log('\n'+C.c+'Page '+pageNum+C.w+' : '+urlPage.slice(0,90)+'...');
      // Une page qui ne s'ouvre pas arretait le passage entier. Elle arrete
      // maintenant cette recherche-la, et les suivantes ont lieu.
      const ouverte = await page.goto(urlPage, {waitUntil:'domcontentloaded',timeout:20000})
        .then(() => true).catch(() => false);
      if (!ouverte) { logWarn('  Page ' + pageNum + ' introuvable : recherche interrompue.'); break; }
      await sleep(2500);
      // Cookies
      await fermerPopups(page);
      // Liens offres : cibler les cartes d'annonces, pas les liens de navigation
      // Une offre HelloWork a TOUJOURS l'adresse /fr-fr/emplois/<numero>.html
      // (405 lignes sur 405 dans le suivi). Les liens /fr-fr/emploi/domaine_…
      // et /fr-fr/emploi/ville_… sont des pages de navigation du bas de page :
      // l'ancien filtre les prenait pour des offres et l'IA notait « Emploi
      // Informatique », « Emploi Brest »… (signale le 17/11/2026).
      const liens = await page.evaluate(() => {
        const urls = new Set();
        document.querySelectorAll('a[href*="/emplois/"]').forEach(a => {
          const h = (a.href || '').split('?')[0].split('#')[0];
          if (/\/fr-fr\/emplois\/\d+\.html$/.test(h)) urls.add(h);
        });
        return [...urls];
      });
      log('  '+liens.length+' offre(s) sur cette page.');
      prog.prevoir(liens.filter((l) => !connus.has(l)).length, { partiel: true });
      for (let i = 0; i < liens.length; i++) {
        const lien = liens[i];
        if (connus.has(lien)) { continue; }
        page = await noyau.pageVivante(page);
        prog.suivante(lien.split('/').pop().replace('.html',''));
        try {
          await page.goto(lien, {waitUntil:'domcontentloaded',timeout:15000}); await sleep(2000);
          await fermerPopups(page);
          // Voir plus
          const vp = page.locator('button:has-text("Voir plus"), button:has-text("voir plus"), [data-cy="seeMoreButton"]');
          if (await vp.first().isVisible({timeout:2000}).catch(()=>false)) { await vp.first().click(); await sleep(800); }
          // Extraire
          // Mesure du 08/10/2026 : le lieu etait vide sur 272 lignes HelloWork
          // sur 272. Les trois selecteurs cherches — data-cy="location",
          // data-cy="offerLocation", .localisation — n'existent sur aucune
          // fiche. Les data-cy reels s'appellent jobTitle, applyButtonHeader,
          // bookmarkBtn : la convention a change, et personne ne l'avait vu
          // parce qu'un lieu vide ne fait pas echouer un passage.
          //
          // Or chaque fiche porte un JSON-LD JobPosting complet : intitule
          // propre, employeur, ville, code postal, region, type de contrat,
          // salaire. On le lit en priorite — meme choix que pour l'Apec — et
          // le DOM ne sert plus que de repli.
          // Au passage le <h1> colle l'employeur au titre (« Chef de Projet
          // Securite H/F Unitech Solutions ») ; le JSON-LD les separe.
          const infos = await page.evaluate(() => {
            const propre = (t) => String(t || '').replace(/\s+/g, ' ').trim();
            const q = (sels) => { for (const s of sels) { const el = document.querySelector(s); if (el && el.innerText.trim()) return propre(el.innerText); } return ''; };

            let jp = null;
            document.querySelectorAll('script[type="application/ld+json"]').forEach((sc) => {
              if (jp) return;
              try {
                const o = JSON.parse(sc.textContent);
                for (const e of (Array.isArray(o) ? o : [o])) {
                  if (e && e['@type'] === 'JobPosting') { jp = e; break; }
                }
              } catch (_) { /* un JSON-LD invalide ne doit pas arreter la lecture */ }
            });

            const lieuDeLd = (() => {
              if (!jp || !jp.jobLocation) return '';
              const l = Array.isArray(jp.jobLocation) ? jp.jobLocation[0] : jp.jobLocation;
              const ad = l && l.address;
              if (!ad) return '';
              return [ad.addressLocality, ad.postalCode].filter(Boolean).join(' ')
                || ad.addressRegion || '';
            })();

            const CONTRATS = { FULL_TIME: 'Temps plein', PART_TIME: 'Temps partiel',
              CONTRACTOR: 'CDI', TEMPORARY: 'CDD', INTERN: 'Stage', OTHER: '' };
            const contratDeLd = (() => {
              if (!jp || !jp.employmentType) return '';
              const t = Array.isArray(jp.employmentType) ? jp.employmentType : [jp.employmentType];
              // CONTRACTOR et FULL_TIME arrivent ensemble : la nature du
              // contrat passe avant le temps de travail.
              const utile = t.find((v) => /CONTRACTOR|TEMPORARY|INTERN/i.test(v)) || t[0];
              return CONTRATS[String(utile).toUpperCase()] || propre(utile);
            })();

            const salaireDeLd = (() => {
              const b = jp && jp.baseSalary && jp.baseSalary.value;
              if (!b) return '';
              const v = b.value || (b.minValue && b.maxValue ? b.minValue + ' - ' + b.maxValue : b.minValue || b.maxValue);
              if (!v) return '';
              return String(v) + (b.unitText === 'YEAR' ? ' €/an' : b.unitText === 'DAY' ? ' €/jour' : ' €');
            })();

            const descEl = document.querySelector('[data-cy="jobDescription"]') || document.querySelector('[data-cy="offerDescription"]') || document.querySelector('article') || document.querySelector('[class*="description"]') || document.querySelector('main');
            const body = (jp && jp.description)
              ? propre(String(jp.description).replace(/<[^>]+>/g, ' ')).slice(0, 4000)
              : (descEl ? descEl.innerText.slice(0, 4000) : document.body.innerText.slice(0, 3000));

            return {
              titre: (jp && propre(jp.title)) || q(['[data-cy="jobTitle"]', 'h1', '.offer-title']),
              entreprise: (jp && jp.hiringOrganization && propre(jp.hiringOrganization.name))
                || q(['[data-cy="companyName"]', '.tw-tag-company', 'a[href*="/entreprise/"]']),
              lieu: lieuDeLd || q(['[data-cy="jobLocation"]', '.localisation']),
              contrat: contratDeLd || q(['[data-cy="contractType"]', '.contract-type']),
              // Le repli DOM renvoie le libellé du bouton, « Pas de salaire
              // renseigné », qui se serait installé tel quel dans la colonne
              // TJM du suivi. Un salaire sans chiffre n'est pas un salaire.
              salaire: salaireDeLd || (() => {
                const t = q(['[data-cy="salary"]', '[data-cy="salary-tag-button"]']);
                return /\d/.test(t) ? t : '';
              })(),
              body,
            };
          });
          if (!infos.titre || infos.body.length < 100) { log('    Contenu insuffisant, on passe.'); illisibles++; continue; }
          analysees++;
          const texte = 'Titre: '+infos.titre+'\nEntreprise: '+infos.entreprise+'\nLieu: '+infos.lieu+'\n\n'+infos.body;
          const res = await scorerOffre(texte, regles);
          if (!res || !Number.isFinite(res.score = Number(res.score == null ? NaN : res.score))) { ajouterCsv({Source:'HelloWork','ID_offre':'HW_'+Date.now(),'Lien offre':lien,date_scrap:formatDateHeure(),TJM:infos.salaire,duree:infos.contrat,nom:infos.titre,Employeur:infos.entreprise,lieu:infos.lieu,etat_traitement:'Erreur IA',candidature:'Non'}); erreursIA++; connus.add(lien); continue; }
          const sc = res.score; const col = sc>=SEUIL?C.v:(sc>=60?C.j:C.r);
          log('    '+col+'Score : '+sc+'/100'+C.w+' '+infos.titre+' @ '+infos.entreprise);
          log('    '+C.g+res.justification+C.w);
          if (sc < SEUIL) { ajouterCsv({Source:'HelloWork','ID_offre':'HW_'+Date.now(),'Lien offre':lien,date_scrap:formatDateHeure(),TJM:infos.salaire,duree:infos.contrat,nom:infos.titre,Employeur:infos.entreprise,lieu:infos.lieu,score:sc,justification:res.justification,lettre_motivation:res.lettre||'',etat_traitement:'Sous le seuil',candidature:'Non'}); sousSeuil++; connus.add(lien); continue; }
          log('    '+C.v+'Au-dessus du seuil ('+SEUIL+'), candidature...'+C.w);
          // Le CV a joindre : le tien, ou un CV ecrit pour cette annonce.
          CV_PDF_PATH = await cvCible.cvPourOffre({ cle: 'hellowork', config: CONFIG, offre: texte, regles, generique: CV_GENERIQUE, poste: infos.titre, employeur: infos.entreprise, log });
          noyau.offreEnCours({ Source: 'HelloWork', ID_offre: 'HW_' + Date.now(), 'Lien offre': lien, date_scrap: formatDateHeure(), TJM: infos.salaire, duree: infos.contrat, nom: infos.titre, Employeur: infos.entreprise, lieu: infos.lieu, score: sc, justification: res.justification, lettre_motivation: res.lettre || '' });
          // Postuler
          // Strategies empilees : l'ancre dediee d'abord, puis le texte visible,
          // qui survit aux refontes bien mieux qu'un href technique.
          const trouvePost = await noyau.trouverRobuste(page, [
            'a[href="#postuler"]',
            'a[href*="postuler"]',
            'button:has-text("Postuler")',
            'a:has-text("Postuler")',
            'button:has-text("Je postule")',
          ], { nom: 'bouton Postuler HelloWork', log: log, logWarn: logWarn, timeout: 4000 });
          const postBtn = trouvePost ? trouvePost.locator : page.locator('a[href="#postuler"]').first();
          if (!trouvePost) { ajouterCsv({Source:'HelloWork','ID_offre':'HW_'+Date.now(),'Lien offre':lien,date_scrap:formatDateHeure(),TJM:infos.salaire,duree:infos.contrat,nom:infos.titre,Employeur:infos.entreprise,lieu:infos.lieu,score:sc,justification:res.justification,lettre_motivation:res.lettre||'',etat_traitement:'Pas de bouton Postuler',candidature:'Manuelle'}); manuelles++; connus.add(lien); continue; }
          await postBtn.click(); await sleep(2500);
          // Upload CV
          const upIn = page.locator('input[type="file"]');
          if (await upIn.first().count() > 0 && fs.existsSync(CV_PDF_PATH)) { try { await upIn.first().setInputFiles(CV_PDF_PATH); log('    CV uploade.'); await sleep(1500); } catch(_){} }
          // Message perso
          const msgToggle = page.locator('[data-cy="motivationFieldButton"], label[for="cover-letter-collapse-funnel"]');
          if (await msgToggle.first().isVisible({timeout:2000}).catch(()=>false)) { await msgToggle.first().click(); log('    Toggle message personnalise.'); await sleep(1500); }
          // Textarea motivation
          const ta = page.locator('#Answer_MotivationLetter_Funnel, textarea[name="MotivationLetter"]');
          if (await ta.first().isVisible({timeout:3000}).catch(()=>false) && res.lettre) { await ta.first().fill(res.lettre); log('    Lettre remplie.'); await sleep(800); }
          // Submit
          const subBtn = page.locator('button[form="offer-detail-main-step-form"], button[type="submit"]:has-text("Postuler")');
          if (await subBtn.first().isVisible({timeout:3000}).catch(()=>false)) {
            // Un bouton desactive signale un champ obligatoire reste vide :
            // cliquer dessus ne ferait rien, et annoncer un envoi serait pire
            // que de rendre la main.
            if (await subBtn.first().isDisabled().catch(() => false)) {
              logWarn('    Bouton d\'envoi desactive : un champ obligatoire manque.');
              ajouterCsv({Source:'HelloWork','ID_offre':'HW_'+Date.now(),'Lien offre':lien,date_scrap:formatDateHeure(),TJM:infos.salaire,duree:infos.contrat,nom:infos.titre,Employeur:infos.entreprise,lieu:infos.lieu,score:sc,justification:res.justification,lettre_motivation:(res.lettre||'').slice(0,500),etat_traitement:'Champ obligatoire manquant',candidature:'Manuelle'});
              manuelles++; connus.add(lien); continue;
            }
            const avant = await noyau.temoinEnvoi(page);
            const clique = await subBtn.first().click({ timeout: 8000 }).then(() => true).catch(() => false);
            if (!clique) {
              logWarn('    Le clic d\'envoi n\'a pas abouti.');
              ajouterCsv({Source:'HelloWork','ID_offre':'HW_'+Date.now(),'Lien offre':lien,date_scrap:formatDateHeure(),TJM:infos.salaire,duree:infos.contrat,nom:infos.titre,Employeur:infos.entreprise,lieu:infos.lieu,score:sc,justification:res.justification,lettre_motivation:(res.lettre||'').slice(0,500),etat_traitement:"Clic d'envoi sans effet",candidature:'Manuelle'});
              echecs++; connus.add(lien); continue;
            }
            if (await envoiConfirme(page, avant)) {
              log('    '+C.v+'Candidature envoyee (confirmee par HelloWork).'+C.w); candidatures++;
              ajouterCsv({Source:'HelloWork','ID_offre':'HW_'+Date.now(),'Lien offre':lien,date_scrap:formatDateHeure(),TJM:infos.salaire,duree:infos.contrat,nom:infos.titre,Employeur:infos.entreprise,lieu:infos.lieu,score:sc,justification:res.justification,lettre_motivation:(res.lettre||'').slice(0,500),etat_traitement:'Candidature envoyee',candidature:'Oui'});
            } else {
              logWarn('    Envoi non confirme : a verifier sur hellowork.com.');
              aVerifier++;
              ajouterCsv({Source:'HelloWork','ID_offre':'HW_'+Date.now(),'Lien offre':lien,date_scrap:formatDateHeure(),TJM:infos.salaire,duree:infos.contrat,nom:infos.titre,Employeur:infos.entreprise,lieu:infos.lieu,score:sc,justification:res.justification,lettre_motivation:(res.lettre||'').slice(0,500),etat_traitement:'Envoi non confirmé (à vérifier)',candidature:'À vérifier'});
            }
          } else {
            ajouterCsv({Source:'HelloWork','ID_offre':'HW_'+Date.now(),'Lien offre':lien,date_scrap:formatDateHeure(),TJM:infos.salaire,duree:infos.contrat,nom:infos.titre,Employeur:infos.entreprise,lieu:infos.lieu,score:sc,justification:res.justification,lettre_motivation:(res.lettre||'').slice(0,500),etat_traitement:'Formulaire rempli',candidature:'Manuelle'}); manuelles++;
          }
          connus.add(lien); await sleep(2000);
        } catch(err) { log('    '+C.r+'Erreur : '+err.message.slice(0,100)+C.w); connus.add(lien); }
      }
      // Page suivante
      await page.goto(urlPage, {waitUntil:'domcontentloaded',timeout:15000}).catch(()=>{}); await sleep(2000);
      const nextHref = await page.evaluate(() => { const a = document.querySelector('a[rel="next"], a[aria-label="Suivant"], a:has(svg[class*="chevron-right"])'); return a ? a.href : null; });
      if (nextHref) { urlPage = nextHref; pageNum++; } else { log('\n  Derniere page atteinte.'); urlPage = null; }
    }
    }
    await context.storageState({path:AUTH_PATH});
  } catch(err) { log(C.r+'Erreur globale : '+err.message+C.w); } finally { await context.close().catch(()=>{}); }
  log('\n'+C.m+'────────── Bilan HelloWork ──────────'+C.w);
  prog.bilan();
  log('  Offres analysees          : '+analysees);
  if (illisibles) log('  Offres illisibles         : '+illisibles);
  if (erreursIA) log('  Analyses IA en echec      : '+erreursIA);
  log('  Sous le seuil             : '+sousSeuil);
  log('  A faire a la main         : '+manuelles);
  if (aVerifier) log('  '+C.j+'A verifier sur le site    : '+aVerifier+C.w);
  if (echecs) log('  '+C.r+'Echecs d\'envoi            : '+echecs+C.w);
  log('  '+C.v+'Candidatures envoyees     : '+candidatures+C.w);
  noyau.bilanSelecteurs(logWarn);
  log('  Resultats dans '+CSV_PATH);
})();
