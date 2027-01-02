// ─────────────────────────────────────────────────────────────────────────────
//  Noyau commun aux robots APOST.
//
//  Chaque robot avait sa propre version de ces quatre briques, avec des
//  robustesses inegales : celui qui perdait ses lignes quand Excel tenait le
//  CSV, celui qui abandonnait une offre sur une virgule en trop dans le JSON,
//  celui qui plantait sans message quand aucune cle IA n'etait renseignee.
//  Tout est regroupe ici, dans la version la plus defensive de chacune.
//
//  Les robots gardent leurs fonctions locales et delegent au noyau : les
//  points d'appel ne changent pas, seule l'implementation est consolidee.
// ─────────────────────────────────────────────────────────────────────────────
const fs = require('fs');
const path = require('path');
const https = require('https');
const cli = require('./cli');
const { mesurerPassage } = require('./bilan');
const etats = require('./etats');
const { analyserCsv, lireSuivi } = require('./csv');
const { ecrireFichier, lireJson, patienter, forcer } = require('./fichiers');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── Appel HTTPS avec delai de garde ──────────────────────────────────────────
// Sans timeout, une API qui accepte la connexion puis ne repond jamais fige le
// robot indefiniment : le lancement planifie de la nuit ne rendrait jamais la
// main. On coupe a 90 s, largement au-dessus d'une generation de lettre.
// Le delai de Node ne compte que les silences : une API qui envoie une espace
// de temps en temps (OpenRouter) pouvait tenir le robot sans fin. Deux fois le
// delai au total, quoi qu'il arrive.
function requeteHttps(options, corps, timeoutMs = 90000) {
  let garde;
  return new Promise((resolve, reject) => {
    const trop = (ms) => { const e = new Error('Delai depasse (' + Math.round(ms / 1000) + ' s)'); reject(e); req.destroy(e); };
    garde = setTimeout(() => trop(timeoutMs * 2), timeoutMs * 2);
    const req = https.request(options, (rs) => {
      let d = '';
      rs.setEncoding('utf8'); // sinon un accent a cheval sur deux paquets est abime
      // Coupure au milieu de la reponse : sans cela, l'attente ne finissait jamais.
      rs.on('error', reject);
      rs.on('aborted', () => reject(new Error('Connexion coupee pendant la reponse')));
      rs.on('data', (c) => { d += c; });
      rs.on('end', () => {
        if (rs.statusCode >= 400) {
          const err = new Error('HTTP ' + rs.statusCode + ' : ' + d.slice(0, 300));
          err.statusCode = rs.statusCode;
          // Les API disent COMBIEN de temps attendre. On l'ignorait, au profit
          // d'une pause fixe de 12 s : trop courte, on reprenait un 429 ; trop
          // longue, on perdait du temps pour rien.
          const ra = rs.headers['retry-after'];
          if (ra) {
            const sec = /^\d+$/.test(String(ra).trim())
              ? parseInt(ra, 10)
              : Math.round((Date.parse(ra) - Date.now()) / 1000);
            if (Number.isFinite(sec) && sec > 0) err.retryAfterMs = Math.min(sec, 120) * 1000;
          }
          reject(err);
        } else {
          try { resolve(JSON.parse(d)); }
          catch (_) { reject(new Error('Reponse illisible : ' + d.slice(0, 200))); }
        }
      });
    });
    req.setTimeout(timeoutMs, () => trop(timeoutMs));
    req.on('error', reject);
    if (corps) req.write(corps);
    req.end();
  }).finally(() => clearTimeout(garde));
}

// Traduction des erreurs d'API en francais lisible. Un "HTTP 429" brut ne dit
// rien a l'utilisateur ; "limite quotidienne atteinte" lui indique qu'il doit
// attendre demain ou renseigner une deuxieme cle.
function resumerErreurIA(fournisseur, err) {
  const statut = err && err.statusCode;
  const brut = String((err && err.message) || '');
  let detail = '';
  try {
    const corps = brut.slice(brut.indexOf('{'));
    detail = (JSON.parse(corps).error || {}).message || '';
  } catch (_) { detail = brut; }

  if (/tokens? per day|TPD/i.test(detail)) return fournisseur + ' : limite quotidienne de tokens atteinte';
  if (/tokens? per minute|TPM/i.test(detail)) return fournisseur + ' : limite de tokens par minute atteinte';
  if (/requests? per day|RPD/i.test(detail)) return fournisseur + ' : limite de requetes par jour atteinte';
  if (/requests? per minute|RPM/i.test(detail)) return fournisseur + ' : limite de requetes par minute atteinte';
  if (statut === 429) return fournisseur + ' : limite de debit atteinte';
  if (statut === 503) return fournisseur + ' : service momentanement indisponible';
  if (statut === 401 || statut === 403) return fournisseur + ' : cle API invalide ou non autorisee';
  if (statut === 404) return fournisseur + ' : modele introuvable (verifie le nom du modele dans les Reglages)';
  if (/delai depass/i.test(brut)) return fournisseur + ' : pas de reponse dans le delai imparti';
  return fournisseur + (statut ? ' (' + statut + ')' : '') + ' : ' + (detail || brut).slice(0, 110);
}

// Un 429 (quota) ou un 5xx (incident passager) se rejoue ; un 401 ou un 400
// (cle invalide, requete malformee) ne se rejouera jamais avec succes.
// Un quota JOURNALIER ne se libere pas en douze secondes : le relancer faisait
// perdre 12 s par appel, deux fois par question, sur un echec certain. Seules
// les limites par minute valent une nouvelle tentative.
// Fournisseurs ecartes. Un robot les ecarte jusqu'a la fin de son passage. Le
// launcher, lui, reste ouvert des jours : une cle corrigee dans les Reglages, ou
// un quota revenu le lendemain, restaient refuses jusqu'a son redemarrage.
const _ecartes = new Map(); // nom -> { reglage, fin, muet }
const _reglageIA = (f) => f.clef + '|' + f.modele;
const ecarter = (f, minutes, muet = false) => _ecartes.set(f.nom, { reglage: _reglageIA(f), muet, fin: _robotCandidat ? Infinity : Date.now() + minutes * 60000 });
function estEcarte(f) {
  const e = _ecartes.get(f.nom);
  if (!e) return false;
  if (e.reglage === _reglageIA(f) && Date.now() < e.fin) return true;
  _ecartes.delete(f.nom); _silencieux.delete(f.nom);
  return false;
}
// Une box qui redemarre fait taire toutes les IA a la fois : le robot s'arretait
// pour la nuit. Il patiente et reessaie, trois fois au plus.
const _ATTENTE_SILENCE_MS = Number(process.env.APOST_IA_ATTENTE_MS) || 2 * 60000;
let _reprisesSilence = 0;

// Un fournisseur qui ne repond pas du tout, lui, n'etait jamais ecarte : il
// etait retente a chaque offre, trois fois, avec un delai de 90 s a chaque
// fois. Avec trois fournisseurs muets, un seul appel pouvait donc immobiliser
// un robot un quart d'heure — et recommencer a l'offre suivante.
// Mesure du 08/10/2026 : un passage Apec est reste vingt-trois minutes sans
// ecrire une ligne, processus Node au repos, navigateur inactif.
// Deux silences de suite valent desormais une mise a l'ecart pour la duree du
// run : un fournisseur qui ne repond pas maintenant ne repondra pas davantage
// a l'offre suivante.
const _silencieux = new Map();
const _SILENCES_AVANT_ECART = 2;

// Limite PAR MINUTE : le fournisseur est mis en pause quelques dizaines de
// secondes et on passe aussitot au suivant, au lieu de l'attendre.
// Mesure du 17/11/2026 (captures d'un utilisateur, Apec et HelloWork) : Mistral
// sature etait rejoue a CHAQUE offre, 8 s puis 16 s d'attente, avant de passer
// a Groq — environ 25 s perdues par annonce, plus de 2 h sur 293 offres.
// L'attente ne sert plus qu'en dernier recours, quand aucun autre n'est libre.
const _enPause = new Map(); // nom -> horodatage de fin de pause
const _PAUSE_MINUTE_MS = 60000;

function estUnSilence(err) {
  const code = err && err.statusCode;
  if (code) return false;
  return /delai depass|socket hang up|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND/i
    .test(String((err && err.message) || ''));
}

function quotaJournalier(err) {
  const brut = String((err && err.message) || '');
  let detail = brut;
  try { detail = (JSON.parse(brut.slice(brut.indexOf('{'))).error || {}).message || brut; } catch (_) {}
  return /tokens? per day|TPD|requests? per day|RPD|daily limit|per day/i.test(detail);
}

function vautLaPeineDeReessayer(err) {
  const code = err && err.statusCode;
  if (code === 429) return !quotaJournalier(err);
  if (code >= 500 && code < 600) return true;
  if (!code && /delai depass|socket hang up|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN/i.test(err.message || '')) return true;
  return false;
}

// ── Style des textes ecrits par l'IA ─────────────────────────────────────────
// Les modeles ecrivent par defaut un francais traduit de l'anglais : tirets
// cadratins en incise, superlatifs, tournures de brochure. Ces textes partent
// a de vrais recruteurs, donc la consigne est jointe a chaque appel.
const STYLE_HUMAIN = [
  "Tu ecris en francais naturel, comme une personne qui ecrit vite et bien.",
  "Phrases courtes, verbes concrets, vocabulaire courant.",
  "Ponctuation francaise uniquement : jamais de tiret cadratin (—) ni demi-cadratin (–) en incise. Utilise une virgule, un deux-points ou des parentheses.",
  "Interdits : \"je suis ravi\", \"n'hesitez pas\", \"au plaisir d'echanger\", \"force de proposition\", \"passionne par\", \"dynamique et motive\", \"je me permets de\", \"je reviens vers vous\", \"sauf erreur de ma part\", \"dans l'attente de votre retour\", \"je reste a votre disposition\", et toute formule de brochure.",
  "Pas de superlatifs ni d'enthousiasme force. Pas d'emoji.",
  "Va droit au but : ce que tu as fait, ce que tu proposes, ce que tu demandes.",
].join(' ');

// Integrite factuelle : les modeles comblent volontiers les trous d'un CV en
// inventant un diplome, une certification ou une annee d'experience. Dans une
// candidature, c'est une fausse declaration adressee a un vrai recruteur (cas
// signale le 25/12/2026 : une lettre attribuait au candidat un diplome
// institutionnel jamais mentionne). Cette regle est jointe au message systeme
// de TOUS les appels IA -- lettres ET reponses aux questions de formulaire --
// independamment du style.
const ANTI_INVENTION = "Integrite factuelle absolue : au sujet du candidat, n'affirme JAMAIS un diplome, une certification, une formation, un titre, une annee d'experience, un employeur, un outil, une competence ni un chiffre qui ne figure pas explicitement dans le CV ou le profil fourni. Appuie-toi UNIQUEMENT sur des faits reellement presents. Si une question de formulaire porte sur une qualification absente du CV, reponds honnetement (en general par la negative ou l'option la plus prudente) plutot que d'inventer. Dans le doute, reste vague ; n'invente jamais.";

// Filet de securite : meme avec la consigne, les modeles replacent des tirets
// cadratins. On les remplace par la ponctuation francaise equivalente.
function humaniser(texte) {
  if (!texte) return texte;
  return String(texte)
    // D'abord les puces de liste : en debut de ligne le tiret n'est pas une
    // incise. A traiter avant la regle suivante, dont le \s avalerait le saut
    // de ligne et mettrait toute la liste sur une seule ligne.
    .replace(/^([ \t]*)[—–][ \t]*/gm, '$1- ')
    // " mot — mot " en incise : une virgule fait le meme travail
    .replace(/[ \t]+[—–][ \t]+/g, ', ')
    // collant a un mot (compose ou plage de valeurs)
    .replace(/[—–]/g, '-')
    // les remplacements ci-dessus peuvent doubler une ponctuation
    .replace(/,\s*([,;:.!?])/g, '$1')
    .replace(/\s+,/g, ',')
    .replace(/,\s*\)/g, ')');
}

// ── Identite du candidat, lue dans les regles ────────────────────────────────
// Un mail signe d'un nom invente part chez un vrai recruteur. Le nom vit
// souvent au milieu du fichier, hors de toute tranche envoyee au prompt : il
// faut l'extraire explicitement et le donner a part.
function identiteCandidat(regles) {
  const t = String(regles || '');
  const telephone = (t.match(/(?:\+33\s?|0)[1-9](?:[\s.-]?\d{2}){4}/) || [])[0] || '';
  const email = (t.match(/[\w.+-]+@[\w-]+\.[\w.]{2,}/) || [])[0] || '';

  let nom = '';
  const libelles = [
    /^[\s>*#=-]*cv\s+de\s+r[eé]f[eé]rence\s*[:\-–—]\s*(.+)$/im,
    /^[\s>*#=-]*(?:nom\s+et\s+pr[eé]nom|pr[eé]nom\s+et\s+nom|nom\s+du\s+candidat|identit[eé])\s*[:\-–—]\s*(.+)$/im,
    /^[\s>*#=-]*nom\s*[:\-–—]\s*(.+)$/im,
  ];
  for (const re of libelles) {
    const m = t.match(re);
    if (!m) continue;
    const c = m[1].trim().replace(/[=_*\-–—]+$/, '').trim();
    if (c && !/[@\d]/.test(c) && c.split(/\s+/).length <= 5) { nom = c; break; }
  }
  if (!nom) {
    // A defaut : une ligne courte faite de mots capitalises, ce a quoi
    // ressemble un nom en tete de CV.
    for (const ligne of t.split(/\r?\n/).slice(0, 120)) {
      const l = ligne.trim().replace(/^[-=*–—\s]+/, '').trim();
      if (l.length < 4 || l.length > 45) continue;
      if (/[@\d:;|]/.test(l)) continue;
      if (/^(cv|curriculum|profil|contact|r[eè]gles?|bar[eè]me|objectif|informations?|exp[eé]rience|comp[eé]tences?|formation|exclusions?|seuils?)/i.test(l)) continue;
      const mots = l.split(/\s+/);
      if (mots.length < 2 || mots.length > 4) continue;
      if (mots.filter((m) => /^[A-ZÀ-Þ]/.test(m)).length >= 2) { nom = l; break; }
    }
  }
  return { nom, email, telephone };
}

// ── URLs de recherche d'une plateforme ───────────────────────────────────────
// Chaque plateforme accepte jusqu'a trois recherches enregistrees. Une seule
// suffit ; les suivantes evitent d'avoir a modifier le reglage chaque fois
// qu'on veut changer d'angle (un metier, une region, une fourchette). Le robot
// les parcourt toutes et dedoublonne : une offre presente dans deux recherches
// n'est traitee qu'une fois.
function urlsRecherche(section, parDefaut) {
  const s = section || {};
  const liste = [s.jobsUrl, s.jobsUrl2, s.jobsUrl3]
    .map((u) => String(u == null ? '' : u).trim())
    .filter(Boolean);
  const uniques = liste.filter((u, i) => liste.indexOf(u) === i);
  if (uniques.length) return uniques;
  const secours = String(parDefaut || '').trim();
  return secours ? [secours] : [];
}

// ── URLs de recherche verifiees, par plateforme ──────────────────────────────
// Signale le 17/11/2026 : un utilisateur (logistique) recevait des offres IT.
// Trois causes, toutes silencieuses jusqu'ici :
//   - URL vide -> chaque robot repartait sur une recherche par defaut ecrite en
//     dur, celle de l'auteur (RSSI, cybersecurite en Ile-de-France) ;
//   - URL d'un autre site (une recherche Free-Work collee dans Indeed) ;
//   - page generale sans aucun filtre (Apec /emploi : toutes les offres).
// Plus de recherche par defaut : sans URL valable, le robot s'arrete et dit
// quoi faire.
const DOMAINES_RECHERCHE = {
  apec: /(^|\.)apec\.fr$/,
  francetravail: /(^|\.)francetravail\.fr$/,
  freelancecom: /(^|\.)freelance\.com$/,
  freework: /(^|\.)free-work\.com$/,
  hellowork: /(^|\.)hellowork\.com$/,
  indeed: /(^|\.)indeed\.(com|fr)$/,
  kicklox: /(^|\.)kicklox\.com$/,
  lasecu: /(^|\.)lasecurecrute\.fr$/,
  lehibou: /(^|\.)lehibou\.com$/,
  lesjeudis: /(^|\.)lesjeudis\.com$/,
  meteojob: /(^|\.)meteojob\.com$/,
  servicepublic: /(^|\.)choisirleservicepublic\.gouv\.fr$/,
};
// Pages qui listent TOUT le site quand elles n'ont aucun filtre.
const PAGES_GENERALES = {
  apec: /^\/candidat\/recherche-emploi\.html\/emploi\/?$/,
  kicklox: /^\/missions\/?$/,
  lesjeudis: /^\/jobs\/?$/,
  meteojob: /^\/jobs(\/search)?\/?$/,
  servicepublic: /^\/nos-offres\/?$/,
  hellowork: /^\/fr-fr\/emploi(\.html|\/recherche\.html)?\/?$/,
};
// Recherches d'exemple livrees autrefois dans config.example.json (IT en
// Ile-de-France) : valables, mais rarement celles de l'utilisateur.
const EXEMPLES_RECHERCHE = {
  freework: 'https://www.free-work.com/fr/tech-it/jobs?contracts=contractor&freshness=less_than_7_days&locations=fr~ile-de-france~~',
  lasecu: 'https://www.lasecurecrute.fr/recherche?famillesMetier=ITD&regions=11&typesContrat=CDI',
};

function analyserUrlsPlateforme(config, cle) {
  const brutes = urlsRecherche((config || {})[cle]);
  const urls = [], rejets = [], avertissements = [];
  for (const u of brutes) {
    let p;
    try { p = new URL(u); } catch (e) { rejets.push({ url: u, raison: "ce n'est pas une adresse web" }); continue; }
    const domaine = DOMAINES_RECHERCHE[cle];
    if (domaine && !domaine.test(p.hostname.toLowerCase())) {
      rejets.push({ url: u, raison: "adresse d'un autre site (" + p.hostname + ')' }); continue;
    }
    const generale = PAGES_GENERALES[cle];
    if (generale && !p.search && generale.test(p.pathname)) {
      rejets.push({ url: u, raison: 'page generale sans aucun filtre : elle ramene toutes les offres du site' }); continue;
    }
    if (EXEMPLES_RECHERCHE[cle] && u === EXEMPLES_RECHERCHE[cle]) {
      avertissements.push("c'est la recherche d'exemple (informatique en Ile-de-France) : remplace-la si ce n'est pas ton metier");
    }
    urls.push(u);
  }
  return { urls, rejets, avertissements };
}

// Pour les robots : affiche ce qui est ecarte, et arrete le robot (avant toute
// ouverture de navigateur) s'il ne reste aucune recherche valable.
function urlsPlateforme(config, cle, nom) {
  const { urls, rejets, avertissements } = analyserUrlsPlateforme(config, cle);
  const n = nom || cle;
  for (const r of rejets) {
    cli.ligne('attn', 'Recherche ignorée : ' + cli.nettoyer(r.raison) + '.');
    cli.ligne('detail', String(r.url).slice(0, 120));
  }
  for (const a of avertissements) cli.ligne('attn', cli.nettoyer(a) + '.');
  if (!urls.length) {
    cli.ligne('err', n + ' : aucune recherche valable, le robot ne part pas.');
    cli.ligne('info', 'Fais ta recherche sur le site (métier, lieu, filtres), copie l\'adresse de la page de résultats et colle-la dans le launcher : Réglages > Plateformes & seuils > ' + n + '.');
    process.exit(1);
  }
  return urls;
}

// ── Chaine IA : Mistral, Groq, Gemini, puis OpenRouter, Z.ai, SiliconFlow ────
// Six fournisseurs gratuits, essayes dans l'ordre. Chacun est retente une
// fois apres une pause si l'echec est passager : sur les offres gratuites, le
// quota par minute est de loin la premiere cause de perte d'une offre, et il
// se libere en quelques secondes.
// ── Cadencement des appels IA ────────────────────────────────────────────────
// Cause mesuree des « limites API atteintes » : rien ne regulait le debit.
// FreeWork ouvre trois onglets en parallele et chacun score ses offres, donc
// jusqu'a TROIS appels simultanes ; ailleurs les appels s'enchainent dos a dos.
// Les offres gratuites tournent autour d'une requete par seconde : une rafale
// de trois part en 429 immediatement, puis chaque relance en declenche d'autres.
//
// On serialise donc les appels et on impose un intervalle minimal. Le cout est
// nul quand le robot est plus lent que la limite (le cas courant : lire une
// offre prend plusieurs secondes), et il evite la rafale quand il est plus
// rapide. Reglable par APOST_IA_INTERVALLE_MS pour une cle payante.
const _INTERVALLE_IA_MS = Number(process.env.APOST_IA_INTERVALLE_MS) > 0
  ? Number(process.env.APOST_IA_INTERVALLE_MS)
  : 1100;
let _fileIA = Promise.resolve();
let _dernierAppelIA = 0;

// Sérialise `tache` derriere les appels deja en attente, en respectant
// l'intervalle minimal depuis le precedent. Retourne le resultat de `tache`.
function cadencerIA(tache) {
  const resultat = _fileIA.then(async () => {
    const attente = _INTERVALLE_IA_MS - (Date.now() - _dernierAppelIA);
    if (attente > 0) await sleep(attente);
    _dernierAppelIA = Date.now();
    return tache();
  });
  // La file ne doit pas se rompre sur un echec : on la fait avancer quoi qu'il
  // arrive, sinon un seul appel rate bloquerait tous les suivants.
  _fileIA = resultat.then(() => {}, () => {});
  return resultat;
}

// `brut: true` rend le texte sans passer par humaniser(), qui remplace les
// tirets en incise par des virgules et transformait les dates d'un CV
// (« Mai 2021 – 2025 » devenait « Mai 2021, 2025 »).
async function appelIA(prompt, options = {}) {
  const brut = await interrogerIA(prompt, options);
  if (options.brut || options.json === false) return brut;
  const v = lettreSure(brut, prompt);
  if (!v) return brut;
  const journal = options.log || (() => {});
  if (v.retires.length) journal('    Lettre : ' + v.retires.length + ' phrase(s) retirée(s), non vérifiable(s) dans ton CV.');
  if (v.longueur >= LETTRE_MINI || v.avant < LETTRE_MINI) return v.json;
  // Trop peu reste apres le tri : une seconde redaction, prevenue.
  journal('    Lettre trop courte après contrôle, nouvelle rédaction.');
  const rappel = '\n\nATTENTION : ta version précédente citait des faits absents du CV : ' + v.retires.map((x) => '« ' + x.slice(0, 120) + ' »').join(' ; ')
    + '. Réécris sans aucun chiffre ni résultat qui ne soit pas écrit dans le CV.';
  try {
    const w = lettreSure(await interrogerIA(prompt + rappel, options), prompt);
    if (w && w.longueur > v.longueur) return w.json;
  } catch (e) { /* la premiere version, controlee, reste utilisable */ }
  return v.json;
}

const LETTRE_MINI = 220;
let _reglesLues = null;
function lettreSure(brut, prompt) {
  const { verifierLettre, sourcesDuPrompt } = require('./lettre-sure');
  if (!/"(?:lettre|lettre_motivation|message)"\s*:/.test(String(brut))) return null;
  const obj = parseJsonIA(brut);
  // Certains modeles rendent la lettre en objet ou en liste de paragraphes : tel
  // quel, le recruteur aurait recu « [object Object] ».
  const aplatir = (v) => (Array.isArray(v) ? v.map(aplatir).filter(Boolean).join('\n\n')
    : v && typeof v === 'object' ? Object.entries(v).filter(([c]) => !/^(objet|sujet|titre|date|destinataire)$/i.test(c)).map(([, x]) => aplatir(x)).filter(Boolean).join('\n\n')
    : v == null ? '' : String(v));
  for (const c of ['lettre_motivation', 'lettre', 'message']) if (obj && obj[c] && typeof obj[c] === 'object') obj[c] = aplatir(obj[c]);
  const champ = obj && ['lettre_motivation', 'lettre', 'message'].find((c) => typeof obj[c] === 'string' && obj[c].trim());
  if (!champ) return null;
  if (_reglesLues === null) {
    _reglesLues = '';
    try {
      const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
      _reglesLues = fs.readFileSync(path.resolve(__dirname, '..', (cfg.fichiers && cfg.fichiers.regles) || 'config/Regles.txt'), 'utf8');
    } catch (e) { /* sans regles, le prompt seul fait foi */ }
  }
  const v = verifierLettre(obj[champ], sourcesDuPrompt(prompt, _reglesLues), identiteCandidat(_reglesLues || prompt));
  // Kicklox envoie « message » : chaque champ present est controle, pas seulement le premier.
  for (const c of ['lettre_motivation', 'lettre', 'message']) {
    if (c !== champ && typeof obj[c] === 'string' && obj[c].trim()) obj[c] = verifierLettre(obj[c], sourcesDuPrompt(prompt, _reglesLues), identiteCandidat(_reglesLues || prompt)).texte;
  }
  const avant = obj[champ].length;
  obj[champ] = v.texte;
  return { json: JSON.stringify(obj), retires: v.retires, longueur: v.texte.length, avant };
}

async function interrogerIA(prompt, options = {}) {
  const ia = options.ia || {};
  const journal = options.log || (() => {});
  const jsonAttendu = options.json !== false;
  const temperature = options.temperature == null ? 0.4 : options.temperature;
  const maxTokens = options.maxTokens || 3000;
  // Le style s'applique partout : meme les reponses JSON portent des champs de
  // prose (lettre de motivation, resume, justification) lus par un humain.
  const base = options.style === false
    ? (options.systeme || '')
    : (options.systeme ? options.systeme + ' ' + STYLE_HUMAIN : STYLE_HUMAIN);
  // L'integrite factuelle ne depend pas du style : elle s'applique a TOUS les
  // appels (y compris style:false), pour qu'aucune reponse n'invente une
  // qualification absente du CV.
  const systeme = base ? base + ' ' + ANTI_INVENTION : ANTI_INVENTION;
  // Deux relances plutot qu'une : une limite PAR MINUTE se libere d'elle-meme,
  // et abandonner apres un seul essai faisait basculer sur le fournisseur
  // suivant, qu'on saturait a son tour.
  const relances = options.relances == null ? 2 : options.relances;
  // Un fournisseur qui ne repond pas ne doit pas bloquer tout le run. 35 s
  // suffisent largement a une lettre de 150 mots ; au-dela, mieux vaut basculer
  // sur un autre fournisseur que d'attendre un timeout a 90 s (l'ancienne
  // valeur, qui, multipliee par les relances, immobilisait chaque script
  // plusieurs minutes des qu'un fournisseur ramait). L'appelant peut le relever.
  const timeoutMs = options.timeoutMs == null ? 35000 : options.timeoutMs;

  // Les modeles par defaut sont des REPLIS : config.json fait foi. Ils ont ete
  // reverifies en appelant les trois API le 18/09/2026, apres un run ou plus
  // aucune offre n'etait notee. Trois pannes distinctes, pas une :
  //   - Groq : llama-3.3-70b-versatile a ete retire (HTTP 404 model_not_found) ;
  //   - Mistral : toute la famille mistral-small/medium/large repond 429 sur une
  //     cle gratuite, meme sur un appel isole -- la famille ministral, non ;
  //   - Gemini : les alias « -latest » pointaient sur un modele sature, qui ne
  //     repondait plus du tout (90 s de silence par appel, trois fois par offre).
  // D'ou la regle : on epingle une VERSION precise cote Gemini. Un alias suit
  // les deplacements du fournisseur, y compris vers un modele en surcharge.
  const fournisseurs = [
    { nom: 'Mistral', clef: ia.mistralApiKey, hostname: 'api.mistral.ai', chemin: '/v1/chat/completions', modele: ia.mistralModel || 'ministral-14b-latest', type: 'openai' },
    { nom: 'Groq', clef: ia.groqApiKey, hostname: 'api.groq.com', chemin: '/openai/v1/chat/completions', modele: ia.groqModel || 'openai/gpt-oss-120b', type: 'openai' },
    { nom: 'Gemini', clef: ia.geminiApiKey, hostname: 'generativelanguage.googleapis.com', modele: ia.geminiModel || 'gemini-3.1-flash-lite', type: 'gemini' },
    // `plus` limite la reflexion prealable : elle consommait toute la reponse
    // (OpenRouter rendait un texte vide) ou depassait le delai (Z.ai, 25/12/2026).
    // Secours supplementaires, ajoutes le 16/11/2026. « openrouter/free »
    // choisit lui-meme un modele gratuit disponible : la liste des « :free »
    // change souvent, un nom fixe finirait en 404.
    { nom: 'OpenRouter', clef: ia.openrouterApiKey, hostname: 'openrouter.ai', chemin: '/api/v1/chat/completions', modele: ia.openrouterModel || 'openrouter/free', type: 'openai', plus: { reasoning: { effort: 'low', exclude: true } } },
    { nom: 'Z.ai', clef: ia.zaiApiKey, hostname: 'api.z.ai', chemin: '/api/paas/v4/chat/completions', modele: ia.zaiModel || 'glm-4.5-flash', type: 'openai', plus: { thinking: { type: 'disabled' } } },
    { nom: 'SiliconFlow', clef: ia.siliconflowApiKey, hostname: 'api.siliconflow.com', chemin: '/v1/chat/completions', modele: ia.siliconflowModel || 'Qwen/Qwen3-8B', type: 'openai' },
  ];

  // Groq refuse le mode JSON si le mot "json" ne figure pas quelque part dans
  // les messages (HTTP 400). Sans cette garde, Groq echouerait a chaque appel
  // et la chaine basculerait silencieusement sur le fournisseur suivant.
  let promptFinal = prompt;
  if (jsonAttendu && !/json/i.test(prompt + ' ' + systeme)) {
    promptFinal = prompt + '\n\nReponds uniquement avec un objet JSON valide.';
  }

  // Un fournisseur a bout de quota journalier le restera jusqu'au lendemain :
  // le rappeler a chaque offre coutait un aller-retour perdu par appel.
  // options.prefere met un fournisseur en tete : le Joker pilote un navigateur
  // et a besoin du modele le plus capable de raisonner sur une page, pas du plus rapide.
  const tous = fournisseurs.filter((f) => f.clef)
    .sort((x, y) => (y.nom === options.prefere) - (x.nom === options.prefere));
  // Ceux en pause « par minute » passent en dernier : on ne les rappelle que
  // si tous les autres ont echoue.
  const enPause = (f) => (_enPause.get(f.nom) || 0) > Date.now();
  const disponibles = tous.filter((f) => !estEcarte(f));
  const configures = [...disponibles.filter((f) => !enPause(f)), ...disponibles.filter(enPause).sort((a, b) => _enPause.get(a.nom) - _enPause.get(b.nom))];
  if (tous.length && !configures.length) {
    const noms = tous.map((f) => f.nom).join(', ');
    const muets = tous.filter((f) => _ecartes.get(f.nom).muet);
    if (_robotCandidat && muets.length && _reprisesSilence < 3) {
      _reprisesSilence++;
      journal('    Plus de réponse des IA (' + muets.map((f) => f.nom).join(', ') + ') : nouvel essai dans ' + Math.round(_ATTENTE_SILENCE_MS / 1000) + ' s (' + _reprisesSilence + '/3).');
      await sleep(_ATTENTE_SILENCE_MS);
      for (const f of muets) { _ecartes.delete(f.nom); _silencieux.delete(f.nom); }
      return interrogerIA(prompt, options);
    }
    if (_robotCandidat) {
      // Continuer ouvrait toutes les offres restantes pour rien, une erreur chacune.
      console.error('  ' + (muets.length ? 'Tes IA ne répondent plus' : 'Plus aucune IA disponible, limite atteinte ou réglage refusé') + ' (' + noms + ') : le robot s\'arrete. Les offres restantes seront lues au prochain lancement.');
      process.exit(1);
    }
    throw new Error('Plus aucun fournisseur IA disponible (quota du jour, crédit ou clé) : ' + noms + '. Reessaie plus tard ou ajoute une autre cle.');
  }
  if (configures.length === 0) {
    // Message explicite plutot qu'un HTTP 400 sur "key=undefined", qui est la
    // facon dont plusieurs robots echouaient jusqu'ici.
    throw new Error("Aucune cle IA renseignee. Ouvre le launcher, Reglages > IA et services, et colle au moins une cle (Mistral, Groq, Gemini, OpenRouter, Z.ai ou SiliconFlow).");
  }

  // Tous en pause : on attend que le premier se libere. Le rappeler trop tot
  // rapportait un refus de plus, et l'offre finissait souvent perdue.
  if (configures.every(enPause)) {
    // Depuis une page du launcher, quelqu'un regarde l'ecran : 20 s au plus.
    const attente = Math.min(_robotCandidat ? Infinity : 20000, Math.max(0, _enPause.get(configures[0].nom) - Date.now()));
    journal('    Toutes les IA sont en pause, reprise dans ' + Math.ceil(attente / 1000) + ' s.');
    await sleep(attente);
  }

  const echecs = [];
  for (let iF = 0; iF < configures.length; iF++) {
    const f = configures[iF];
    // Un autre fournisseur, libre, attend derriere celui-ci ?
    const suivantLibre = configures.slice(iF + 1).find((g) => !enPause(g));
    for (let essai = 0; essai <= relances; essai++) {
      try {
        let reponse;
        if (f.type === 'openai') {
          const messages = systeme
            ? [{ role: 'system', content: systeme }, { role: 'user', content: promptFinal }]
            : [{ role: 'user', content: promptFinal }];
          const corps = { model: f.modele, temperature, max_tokens: maxTokens, messages, ...f.plus };
          if (jsonAttendu) corps.response_format = { type: 'json_object' };
          reponse = await cadencerIA(() => requeteHttps(
            { hostname: f.hostname, path: f.chemin, method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + f.clef } },
            JSON.stringify(corps), timeoutMs
          ));
          const texte = reponse && reponse.choices && reponse.choices[0] && reponse.choices[0].message && reponse.choices[0].message.content;
          if (!texte || !texte.trim()) throw new Error('Reponse vide');
          _silencieux.delete(f.nom); _enPause.delete(f.nom); _reprisesSilence = 0;
          return options.brut ? texte.trim() : humaniser(texte.trim());
        }

        const corpsGemini = {
          contents: [{ parts: [{ text: promptFinal }] }],
          generationConfig: { temperature, maxOutputTokens: maxTokens },
        };
        if (systeme) corpsGemini.system_instruction = { parts: [{ text: systeme }] };
        if (jsonAttendu) corpsGemini.generationConfig.responseMimeType = 'application/json';
        reponse = await cadencerIA(() => requeteHttps(
          { hostname: f.hostname, path: '/v1beta/models/' + f.modele + ':generateContent?key=' + f.clef, method: 'POST', headers: { 'Content-Type': 'application/json' } },
          JSON.stringify(corpsGemini), timeoutMs
        ));
        const texteG = reponse && reponse.candidates && reponse.candidates[0]
          && reponse.candidates[0].content && reponse.candidates[0].content.parts
          && reponse.candidates[0].content.parts[0] && reponse.candidates[0].content.parts[0].text;
        if (!texteG || !texteG.trim()) throw new Error('Reponse vide');
        _silencieux.delete(f.nom); _enPause.delete(f.nom); _reprisesSilence = 0;
        return options.brut ? texteG.trim() : humaniser(texteG.trim());
      } catch (e) {
        const resume = resumerErreurIA(f.nom, e);
        if (estUnSilence(e)) {
          // Reseau coupe : ce n'est pas le fournisseur qui se tait.
          const reseau = /ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|ENETDOWN/.test(String(e.code) + ' ' + e.message);
          if (reseau) await new Promise((r) => setTimeout(r, 3000));
          const n = (_silencieux.get(f.nom) || 0) + (reseau ? 0 : 1);
          _silencieux.set(f.nom, n);
          if (n >= _SILENCES_AVANT_ECART) {
            ecarter(f, 10, true);
            journal('    ' + f.nom + ' : ' + n + ' silences de suite, ecarte jusqu\'a la fin du run.');
            echecs.push(f.nom + ' : sans reponse');
            break;
          }
          // Fournisseur muet (timeout, connexion coupee) : inutile de perdre un
          // SECOND timeout a le retenter tant qu'un autre est libre -- on bascule
          // tout de suite. C'est ce qui rendait le switch si lent (deux attentes
          // pleines sur le meme fournisseur avant de passer au suivant). Il reste
          // rappelable si tous les autres echouent, et sera ecarte apres
          // _SILENCES_AVANT_ECART silences.
          if (suivantLibre) {
            journal('    ' + resume + ' — pas de reponse, on passe a ' + suivantLibre.nom + '.');
            echecs.push(resume);
            break;
          }
        }
        // Solde nul, cle refusee (Gemini le dit en 400) ou modele retire : rien ne
        // changera pendant ce passage, et chaque offre repayait l'appel perdu.
        if ([401, 402, 404].includes(e.statusCode) || (e.statusCode === 400 && /api[ _]key[ _](not valid|invalid|expired)/i.test(e.message))) {
          ecarter(f, 60);
          const motif = f.nom + (e.statusCode === 402 ? ' : plus de crédit sur ce compte' : e.statusCode === 404 ? ' : modèle introuvable, à changer dans les Réglages' : ' : clé refusée, à vérifier dans les Réglages');
          journal('    ' + motif + ', écarté pour ce passage.');
          echecs.push(motif);
          break;
        }
        if (quotaJournalier(e)) {
          ecarter(f, 60);
          journal('    ' + resume + ' : ce fournisseur est ecarte jusqu\'a la fin du run.');
          echecs.push(resume);
          break;
        }
        if (e.statusCode === 429 && suivantLibre) {
          const duree = Math.min(5 * 60000, e.retryAfterMs || _PAUSE_MINUTE_MS);
          _enPause.set(f.nom, Date.now() + duree);
          journal('    ' + resume + ' — pause ' + Math.round(duree / 1000) + ' s, on passe a ' + suivantLibre.nom + '.');
          echecs.push(resume);
          break;
        }
        const dernierEssai = essai >= relances;
        if (!dernierEssai && vautLaPeineDeReessayer(e)) {
          // La pause suit d'abord l'en-tete Retry-After de l'API, sinon elle
          // double a chaque essai. Une valeur fixe de 12 s reprenait un 429
          // quand la fenetre etait plus longue.
          const pause = e.retryAfterMs
            || (e.statusCode === 429 ? Math.min(60000, 8000 * Math.pow(2, essai)) : 4000);
          journal('    ' + resume + ' — nouvelle tentative dans ' + (pause / 1000) + ' s.');
          await sleep(pause);
          continue;
        }
        echecs.push(resume);
        journal('    ' + resume);
        break;
      }
    }
  }
  throw new Error('Aucun fournisseur IA n\'a repondu. ' + echecs.join(' | '));
}

// ── Lecture tolerante du JSON renvoye par l'IA ───────────────────────────────
// Les modeles gratuits encadrent volontiers leur reponse de backticks, ajoutent
// une phrase avant, laissent un retour a la ligne brut dans une chaine ou une
// virgule avant l'accolade fermante. Un JSON.parse sec perd l'offre alors que
// la reponse etait exploitable : on repare, puis on extrait au pire au regex.
function parseJsonIA(brut) {
  if (!brut) return null;
  let s = String(brut).replace(/```json\s*|```/g, '').trim();
  const m = s.match(/\{[\s\S]*\}/);
  if (m) s = m[0];

  try { return JSON.parse(s); } catch (_) {}

  try {
    let repare = s.replace(/:\s*"((?:[^"\\]|\\.)*)"/g, (_all, contenu) =>
      ': "' + contenu.replace(/\n/g, '\\n').replace(/\r/g, '').replace(/\t/g, ' ') + '"');
    repare = repare.replace(/,\s*([}\]])/g, '$1');
    return JSON.parse(repare);
  } catch (_) {}

  // Dernier recours : recuperer les champs un par un. Mieux vaut un score sans
  // lettre qu'une offre marquee "Erreur IA" alors que le modele avait repondu.
  try {
    const champTexte = (nom) => {
      const r = new RegExp('"' + nom + '"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"');
      const t = s.match(r);
      return t ? t[1].replace(/\\n/g, '\n').replace(/\\"/g, '"') : '';
    };
    const score = (s.match(/"score"\s*:\s*"?(\d+)/) || [])[1];
    if (score !== undefined) {
      const r = { score: parseInt(score, 10), justification: champTexte('justification'), lettre: champTexte('lettre') };
      // Sans eux, une offre retenue partait sans lettre : la plupart des robots
      // lisent « lettre_motivation » ou « message », pas « lettre ».
      for (const c of ['decision', 'lettre_motivation', 'message']) { const v = champTexte(c); if (v) r[c] = v; }
      return r;
    }
  } catch (_) {}
  return null;
}

// ── Note d'une offre ─────────────────────────────────────────────────────────
// Les modeles rendent parfois « 85/100 » ou « 85 % », ou oublient la note. Selon
// le robot, cela donnait 0 (« Sous le seuil », jamais relue) ou une offre sans
// note, tout aussi perdue. Ici : un entier de 0 a 100, ou null.
function lireNote(v) {
  const m = String(v == null ? '' : v).trim().match(/^(\d{1,3}(?:[.,]\d+)?)\s*(?:%|\/\s*100|points?|pts)?$/i);
  const n = m ? Math.round(parseFloat(m[1].replace(',', '.'))) : NaN;
  return n >= 0 && n <= 100 ? n : null;
}

// Note une offre. Leve une erreur si la note manque : l'offre n'est pas ecrite au
// suivi et sera relue au prochain passage. Au-dessus du seuil, une lettre absente
// (oubliee, ou videe par le verrou anti-invention) est redemandee une fois.
async function noterOffre(prompt, { appel, seuil, champ = 'lettre_motivation', journal = () => {} }) {
  const brut = await appel(prompt);
  const r = parseJsonIA(brut);
  if (!r) throw new Error('Reponse IA illisible : ' + String(brut || '').slice(0, 160));
  const note = lireNote(r.score);
  if (note === null) throw new Error('Reponse IA sans note : offre relue au prochain passage');
  r.score = note;
  const lue = (x) => String((x && (x[champ] || x.lettre_motivation || x.lettre || x.message)) || '').trim();
  r[champ] = lue(r);
  if (note >= seuil && !r[champ]) {
    journal('  Offre retenue mais aucune lettre : nouvelle demande a l\'IA…');
    try {
      r[champ] = lue(parseJsonIA(await appel(prompt + '\n\n---\nCette offre est deja notee ' + note
        + '/100. N\'ecris maintenant QUE le texte du champ « ' + champ + ' », selon les consignes ci-dessus et avec les seuls faits du CV.'
        + ' Reponds uniquement par un objet JSON : {"' + champ + '": "<le texte>"}')));
    } catch (e) { journal('  Seconde demande de lettre impossible : ' + String(e.message).slice(0, 70)); }
  }
  return r;
}
// Les polices integrees aux PDF ne connaissent que l'alphabet occidental :
// « 45 000 € » (espace fine) s'imprimait « 45 /000 € », et un emoji de titre
// d'annonce « Ø=Þ€ », dans une lettre remise a un recruteur.
function textePdf(texte) {
  const remplace = { '\u2009': '\u00a0', '\u202f': '\u00a0', '\u2011': '-', '\u2212': '-', '→': '->', '≥': '>=', '≤': '<=', '≈': '~', 'ł': 'l', 'Ł': 'L' };
  return [...String(texte == null ? '' : texte).normalize('NFC')].map((c) => {
    if (remplace[c]) return remplace[c];
    if (/[\n\x20-\x7e\u00a0-\u00ff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]/.test(c)) return c;
    return c === '\t' ? ' ' : c.normalize('NFD').replace(/[^\x20-\x7e]/g, '');
  }).join('').replace(/ {2,}/g, ' ').replace(/ +$/gm, '');
}
const SANS_LETTRE = 'À faire manuellement (lettre absente)';

// ── Ecriture CSV resistante au verrou d'Excel ────────────────────────────────
// Suivi.csv ouvert dans Excel rend le fichier inaccessible en ecriture sous
// Windows. Sans garde, la ligne est perdue alors que la candidature, elle, est
// bien partie. On garde les lignes en attente et on les rejoue a l'ecriture
// suivante, puis en fin de course.
// Un tampon par fichier, avec l'entete retenue au premier passage pour pouvoir
// recreer le fichier s'il n'existe pas encore.
const _tampons = new Map();

// Point d'entree bas niveau : la ligne est deja rendue et echappee par
// l'appelant. Chaque robot garde ainsi sa propre convention d'echappement,
// seule la resistance au verrou est mise en commun.
function ecrireCsvBrut(cheminCsv, enteteLigne, ligneRendue, journal = () => {}) {
  brancherSortie();
  rejouerAttente(cheminCsv, journal);
  if (!_tampons.has(cheminCsv)) _tampons.set(cheminCsv, { entete: enteteLigne, lignes: [] });
  const t = _tampons.get(cheminCsv);
  if (enteteLigne) t.entete = enteteLigne;
  t.lignes.push(ligneRendue);
  const ecrit = viderTamponCsv(cheminCsv, journal);
  // Suivi ouvert dans Excel : la ligne part tout de suite sur le disque, a cote.
  // Gardee en memoire, elle disparaissait avec une fenetre fermee.
  const garde = ecrit || deposerEnAttente(cheminCsv, journal);
  if (!ecrit) _rejoues.delete(cheminCsv);
  if (garde) for (const lien of [..._clics.keys()]) if (porteLien(ligneRendue, lien)) { _clics.delete(lien); _sauverClics(); }
  if (!_horsEssai && finEssai(t.entete, ligneRendue)) {
    console.log('  Mode essai : ' + _tentatives + ' candidature(s) tentee(s), le robot s\'arrete la.');
    process.exit(0);
  }
  return ecrit;
}

// La colonne entiere : « /offre/12 » se reconnaissait dans « /offre/123 », et
// l'envoi en cours d'un autre onglet etait tenu pour deja note.
// Un ancien suivi porte des virgules a la place des points-virgules du lien.
const memeLien = (a, b) => { const x = String(a || '').trim(), y = String(b || '').trim(); return x === y || x === y.replace(/;/g, ','); };
function porteLien(ligne, lien) { return (analyserCsv(ligne)[0] || []).some((c) => memeLien(c, lien)); }

// Attendre vraiment qu'un element s'affiche. isVisible({ timeout }) de Playwright
// ignore son delai et repond tout de suite : un formulaire arrive une seconde
// plus tard passait pour absent, et la bonne offre finissait a la main.
function visibleSous(element, ms) {
  return element.waitFor({ state: 'visible', timeout: ms }).then(() => true, () => false);
}

// Mode essai (APOST_ESSAI=1) : le robot s'arrete apres ce nombre de candidatures
// tentees, abouties ou non. Seul moyen de verifier un robot sur le vrai site
// sans vider toute une recherche.
let _tentatives = 0;
function finEssai(entete, ligneRendue, max = Number(process.env.APOST_ESSAI) || 0) {
  if (!max) return false;
  const [cols, vals] = analyserCsv(entete + '\n' + ligneRendue + '\n');
  const i = (cols || []).findIndex((c) => /^candidature$/i.test(String(c).replace(/^\uFEFF/, '').trim()));
  const statut = String((vals || [])[i] || '').trim();
  if (i < 0) { console.log('  Mode essai : colonne « candidature » introuvable, arret par prudence.'); process.exit(1); }
  if (statut && !/^(non|manuelle|deja|déjà|à faire|a faire)/i.test(statut)) _tentatives++;
  return _tentatives >= max;
}

// Rend puis ecrit une ligne. Les guillemets protegent tout contenu : remplacer
// « ; » et les retours a la ligne abimait la lettre a recopier (« | » a la place
// des paragraphes) et les liens contenant un « ; », plus jamais reconnus.
function ecrireLigneCsv(cheminCsv, entetes, ligne, journal = () => {}) {
  const rendu = entetes
    .map((h) => String(ligne[h] == null ? '' : ligne[h]))
    .map((v) => (/[";\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v))
    .join(';');
  return ecrireCsvBrut(cheminCsv, entetes.join(';'), rendu, journal);
}

// Le fichier d'attente : la ou vont les lignes quand Suivi.csv est verrouille
// jusqu'au bout du run. Sans lui, la promesse « elles partiront plus tard »
// etait fausse — le tampon ne vivait qu'en memoire et disparaissait avec le
// processus, alors que les candidatures, elles, etaient bien parties.
function cheminAttente(cheminCsv) {
  const ext = path.extname(cheminCsv);
  return cheminCsv.slice(0, cheminCsv.length - ext.length) + '.en-attente' + ext;
}

// Rejoue ce qu'un run precedent n'a pas pu ecrire. Tente au premier ecrit du
// run : si Excel a ete ferme entre-temps, le suivi se recolle tout seul.
// Le fichier d'attente ne contient QUE des lignes de donnees, jamais d'en-tete :
// une en-tete rejouee reviendrait se planter au milieu du suivi.
const _rejoues = new Set();
// Robot tue entre le renommage de l'attente et son recollage : ses lignes
// dormaient dans « Suivi.en-attente.csv.1234 », que personne ne relisait, et
// les offres correspondantes repartaient.
function reprendreOrphelins(cheminCsv, attente) {
  const dossier = path.dirname(attente), debut = path.basename(attente) + '.';
  if (!fs.existsSync(dossier)) return;
  for (const f of fs.readdirSync(dossier)) {
    const pid = f.startsWith(debut) && /^\d+$/.test(f.slice(debut.length)) ? Number(f.slice(debut.length)) : 0;
    if (!pid || (pid !== process.pid && etats.vivant(pid))) continue;
    const chemin = path.join(dossier, f);
    // Peut-etre recollees juste avant la coupure : on ne reprend que les absentes.
    const suivi = fs.existsSync(cheminCsv) ? fs.readFileSync(cheminCsv, 'utf-8') : '';
    const lignes = offresEntieres(fs.readFileSync(chemin, 'utf-8')).filter((l) => !suivi.includes(l));
    if (lignes.length) fs.appendFileSync(attente, lignes.join('\n') + '\n', 'utf-8');
    fs.unlinkSync(chemin);
  }
}
// Decoupe un fichier d'attente en offres entieres : une lettre entre guillemets
// s'etale sur plusieurs lignes, lignes vides comprises.
function offresEntieres(texte) {
  const sortie = [];
  let suite = '';
  for (const l of texte.replace(/^\uFEFF/, '').split('\n')) {
    suite += (suite ? '\n' : '') + l;
    if ((suite.match(/"/g) || []).length % 2) continue;
    if (suite.trim()) sortie.push(suite);
    suite = '';
  }
  if (suite.trim()) sortie.push(suite + '"');   // derniere lettre coupee : on la referme
  return sortie;
}
function rejouerAttente(cheminCsv, journal = () => {}) {
  if (_rejoues.has(cheminCsv)) return;
  const attente = cheminAttente(cheminCsv);
  try {
    reprendreOrphelins(cheminCsv, attente);
    if (!fs.existsSync(attente)) { _rejoues.add(cheminCsv); return; }
    // Le suivi n'existe pas encore : rien ou recoller. On reessaiera.
    if (!fs.existsSync(cheminCsv)) return;
    // Renomme d'abord : deux robots recollaient sinon les memes lignes.
    const pris = attente + '.' + process.pid;
    fs.appendFileSync(cheminCsv, '');   // verrouille : on s'arrete avant de toucher a l'attente
    fs.renameSync(attente, pris);
    const lignes = offresEntieres(fs.readFileSync(pris, 'utf-8'));
    try { if (lignes.length) _ajouterLignes(cheminCsv, lignes.join('\n') + '\n'); }
    catch (e) { fs.appendFileSync(attente, lignes.join('\n') + '\n', 'utf-8'); fs.unlinkSync(pris); throw e; }
    fs.unlinkSync(pris);
    _rejoues.add(cheminCsv);
    if (lignes.length) {
      journal('  ' + lignes.length + ' ligne(s) laissee(s) de cote au lancement precedent ont ete recollee(s) au suivi.');
    }
  } catch (e) {
    // Toujours verrouille : on reessaiera au prochain lancement.
  }
}

function viderTamponCsv(cheminCsv, journal = () => {}) {
  const t = _tampons.get(cheminCsv);
  if (!t || t.lignes.length === 0) return true;
  try {
    if (!fs.existsSync(cheminCsv)) {
      fs.mkdirSync(path.dirname(cheminCsv), { recursive: true });
      // BOM UTF-8 : sans lui, Excel sous Windows casse les accents.
      // « wx » : deux robots au premier lancement, le second effacait la ligne du premier.
      try { fs.writeFileSync(cheminCsv, '﻿' + t.entete + '\n', { encoding: 'utf-8', flag: 'wx' }); } catch (e) { if (e.code !== 'EEXIST') throw e; }
    }
    _ajouterLignes(cheminCsv, t.lignes.join('\n') + '\n');
    t.lignes.length = 0;
    return true;
  } catch (e) {
    if (e.code === 'EBUSY' || e.code === 'EPERM' || e.code === 'EACCES') {
      journal('  ' + path.basename(cheminCsv) + ' est ouvert (Excel ?) : ' + t.lignes.length + ' ligne(s) en attente, elles partiront des qu\'il sera libere.');
    } else {
      journal('  Erreur ecriture CSV : ' + e.message);
    }
    return false;
  }
}

// Dernier recours : le suivi est reste verrouille jusqu'a la fin du run. On
// depose les lignes a cote plutot que de les perdre, et le prochain lancement
// les recolle. Une candidature partie doit se retrouver dans le suivi, meme
// avec Excel ouvert pendant deux heures.
function deposerEnAttente(cheminCsv, journal = () => {}) {
  const t = _tampons.get(cheminCsv);
  if (!t || !t.lignes.length) return true;
  const attente = cheminAttente(cheminCsv);
  try {
    fs.mkdirSync(path.dirname(attente), { recursive: true });
    fs.appendFileSync(attente, t.lignes.join('\n') + '\n', 'utf-8');
    journal('  ' + t.lignes.length + ' ligne(s) mise(s) de cote dans ' + path.basename(attente)
      + ' : ' + path.basename(cheminCsv) + ' est reste ouvert. Ferme-le, le prochain lancement les recollera.');
    t.lignes.length = 0;
    return true;
  } catch (e) {
    journal('  ' + t.lignes.length + ' ligne(s) de suivi PERDUES : ni ' + path.basename(cheminCsv)
      + ' ni ' + path.basename(attente) + ' ne sont accessibles en ecriture.');
    return false;
  }
}

// Filet de securite : quoi qu'il arrive au robot (fin normale, erreur fatale,
// Ctrl+C), on retente une derniere ecriture avant de rendre la main. Sans cela,
// un run interrompu pendant qu'Excel tient le fichier perdrait ses lignes en
// attente sans que personne ne le sache.
let _sortieBranchee = false;
function brancherSortie() {
  if (_sortieBranchee) return;
  _sortieBranchee = true;
  process.on('exit', () => {
    if (_clics.size) _noterAVerifier([..._clics.values()]);
    for (const [chemin, t] of _tampons) {
      if (!t.lignes.length) continue;
      viderTamponCsv(chemin, (m) => console.log(m));
      if (t.lignes.length) deposerEnAttente(chemin, (m) => console.log(m));
    }
  });
}

// A appeler en fin de run : derniere chance d'ecrire ce qui restait en attente.
function cloturerCsv(cheminCsv, journal = () => {}) {
  const t = _tampons.get(cheminCsv);
  if (!t || t.lignes.length === 0) return true;
  const ok = viderTamponCsv(cheminCsv, journal);
  if (!ok) deposerEnAttente(cheminCsv, journal);
  return ok;
}

// Ajout au suivi, en partant d'un debut de ligne. Une derniere ligne sans retour
// (coupure, Bloc-notes) recevait la suivante a son bout : les deux offres
// devenaient illisibles, donc renvoyables.
function _ajouterLignes(chemin, texte) {
  const fd = fs.openSync(chemin, 'a+');
  try {
    const taille = fs.fstatSync(fd).size, fin = Buffer.alloc(1);
    if (taille) fs.readSync(fd, fin, 0, 1, taille - 1);
    let avant = '';
    // Coupee au milieu d'une lettre : un guillemet ouvert avalerait la suite.
    if (taille && fin[0] !== 10) avant = ((fs.readFileSync(chemin, 'utf-8').match(/"/g) || []).length % 2 ? '"' : '') + '\n';
    fs.writeFileSync(fd, avant + texte, 'utf-8');
    forcer(fd);
  } finally { fs.closeSync(fd); }
}

// Avant de lire le suivi, au depart d'un robot. Une ligne coupee net au milieu
// d'une lettre laisse un guillemet ouvert : tout ce qu'on ajoute derriere est
// avale, et ces offres-la repartent au passage suivant.
function reparerSuivi(chemin, journal = () => {}) {
  if (!fs.existsSync(chemin)) return false;
  const etat = () => {
    const b = fs.readFileSync(chemin);
    let fin = b.length, guillemets = 0;
    while (fin && b[fin - 1] === 0) fin--;       // zeros laisses par une coupure de courant
    for (let i = b.indexOf(34); i >= 0 && i < fin; i = b.indexOf(34, i + 1)) guillemets++;
    return { fin, zeros: b.length - fin, ouvert: guillemets % 2 === 1 };
  };
  let e = etat();
  if (!e.zeros && !e.ouvert) return false;
  patienter(300); e = etat();                   // un autre robot ecrivait peut-etre
  if (!e.zeros && !e.ouvert) return false;
  try {
    if (e.zeros) fs.truncateSync(chemin, e.fin);
    if (e.ouvert) fs.appendFileSync(chemin, '"\n');
  } catch (err) { return false; }                 // ouvert dans Excel : au prochain depart
  journal('  Suivi.csv : dernière ligne coupée par un arrêt brutal, refermée.');
  return true;
}

// Les robots reconnaissent les offres deja faites a la position des colonnes.
// Un suivi reenregistre avec des virgules ou des colonnes deplacees ne leur
// disait plus rien : ils auraient postule a tout une seconde fois.
function suiviLisible(chemin) {
  if (!fs.existsSync(chemin)) return true;
  const lignes = fs.readFileSync(chemin, 'utf-8').replace(/^\uFEFF/, '').split('\n', 3).filter((l) => l.trim());
  if (lignes.length < 2) return true;
  const tete = (analyserCsv(lignes[0])[0] || []).map((c) => c.trim());
  return ['Lien offre', 'etat_traitement', 'candidature'].every((c) => tete.indexOf(c) === COLONNES_SUIVI.indexOf(c));
}

// ── Preuve d'envoi ───────────────────────────────────────────────────────────
// Chaque robot jugeait a sa facon : « Mes candidatures » dans un menu, ou un
// formulaire disparu apres une redirection vers la connexion, suffisaient a
// compter une candidature qui n'etait jamais partie. Regle commune : seule une
// phrase de confirmation APPARUE APRES le clic vaut preuve.
const _ACTION = '(?:envoy[ée]|transmis|enregistr[ée]|pris(?:e|es)? en compte|re[çc]ue?(?!\\p{L})|soumis|d[ée]pos[ée])';
const _PREUVES = [
  new RegExp('(?:candidature|dossier|postulation)[^.!?]{0,80}?' + _ACTION, 'iu'),
  new RegExp(_ACTION + '[^.!?]{0,40}?(?:candidature|dossier de candidature)', 'iu'),
  /merci (?:pour|de|d'avoir)[^.!?]{0,30}(?:candidature|postul)|(?:avez|as) (?:d[ée]j[àa] |bien )?postul[ée]|d[ée]j[àa] postul[ée]|^postul[ée]e?(?!\p{L})|(?<!\p{L})elle a bien [ée]t[ée] (?:envoy[ée]e|transmise)|application (?:was |has been )?(?:sent|submitted)/iu,
];
// Tout ce qui precede l'action et la renverse : « n'a pas été envoyée », « non
// transmise », « sera transmise ». Limites Unicode : \b ignore les accents.
const _RENVERSE = /(?<!\p{L})(?:ne|n'\p{L}+|pas|non|aucune?|impossible|veuillez|doit|doivent|sera|seront|serez|avant|pour que|afin|une fois|pour (?:être|que))(?!\p{L})/iu;
function phraseEnvoi(texte, avant = '') {
  const nu = (l) => String(l).replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
  // On compte : « Candidature envoyée » deja affiche sur une AUTRE offre de la
  // liste masquait la vraie confirmation (vu sur LinkedIn le 25/12/2026).
  const deja = new Map();
  for (const l of String(avant).split('\n').map(nu)) deja.set(l, (deja.get(l) || 0) + 1);
  const nouvelle = (l) => { const n = deja.get(l) || 0; if (n) deja.set(l, n - 1); return !n; };
  // Phrase par phrase : « … bien envoyée. Vous serez informé » est une preuve.
  // Un compteur (« Candidatures envoyées (0) ») n'en est pas une.
  return String(texte || '').split('\n').map(nu).filter((l) => l && nouvelle(l))
    .flatMap((l) => l.split(/(?<=[.!?])\s+/)).find((l) => {
      if (l.length > 400 || /^(?:mes |vos |toutes |voir |suivre )?(?:les |mes |vos )?candidatures(?!\p{L})|\(\d+\)|:?\s\d{1,3}$|^\d+\s/iu.test(l)) return false;
      if (/(?<!\p{L})(?:brouillon|[ée]chec|erreur)(?!\p{L})/iu.test(l)) return false;
      return _PREUVES.some((re) => { const m = l.match(re); return m && !_RENVERSE.test(l.slice(0, m.index + m[0].length)); });
    }) || '';
}
const texteVisible = (page) => page.locator('body').innerText({ timeout: 4000 }).catch(() => null);
// L'adresse d'avant le clic est retenue ici : lue apres, elle etait deja celle d'arrivee.
const _adresseAvant = new WeakMap();
// null = page illisible avant le clic : aucune phrase ne pourra alors faire preuve.
const temoinEnvoi = async (page) => {
  clicEnvoi(page);
  _adresseAvant.set(page, page.url());
  const t = await texteVisible(page);
  return t === null ? texteVisible(page) : t;
};

// Rend { etat, message } : 'envoyee' (preuve lue), 'refusee' (erreur affichee,
// formulaire toujours la) ou 'inconnue' (a verifier, jamais renvoyee seule).
async function preuveEnvoi(page, avant, { attente = 20000, formulaire = '', url = null, succes = '' } = {}) {
  const limite = Date.now() + attente;
  const depart = _adresseAvant.get(page) || (page.isClosed() ? '' : page.url());
  let erreur = '';
  do {
    await page.waitForTimeout(1500).catch(() => {});
    if (page.isClosed()) break;
    const phrase = avant === null ? '' : phraseEnvoi(await texteVisible(page) || '', avant);
    if (phrase) return { etat: 'envoyee', message: phrase.slice(0, 120) };
    if (url && page.url() !== depart && url.test(page.url())) return { etat: 'envoyee', message: page.url().slice(0, 120) };
    if (succes && await page.locator(succes).first().isVisible().catch(() => false)) return { etat: 'envoyee', message: 'bandeau de confirmation' };
    erreur = await page.evaluate(() => {
      for (const el of document.querySelectorAll('.error, .has-error, .invalid-feedback, .form-error, .alert-danger, .artdeco-inline-feedback--error, .field-validation-error, [role="alert"]')) {
        const t = (el.innerText || '').replace(/\s+/g, ' ').trim();
        if (el.getClientRects().length && t.length > 4 && t.length < 200 && /erreur|obligatoire|requis|invalide|incorrect|veuillez|manquant|r[ée]essay|impossible/i.test(t)) return t;
      }
      return '';
    }).catch(() => '');
  } while (Date.now() < limite);
  const ouvert = formulaire && !page.isClosed() ? await page.locator(formulaire).first().isVisible().catch(() => false) : false;
  if (erreur && (ouvert || !formulaire)) return { etat: 'refusee', message: erreur.slice(0, 120) };
  return { etat: 'inconnue', message: 'Envoi non confirmé (à vérifier)' };
}

// ── Onglet plante ────────────────────────────────────────────────────────────
// Un onglet mort refuse tout chargement : 330 annonces Meteojob d'affilee sont
// tombees en erreur apres un seul plantage. On repart d'un onglet neuf.
const _suivies = new WeakSet(), _mortes = new WeakSet();
async function pageVivante(page) {
  let p = page;
  if (_mortes.has(p) || p.isClosed()) {
    const ctx = p.context();
    p = await ctx.newPage();
    if (!page.isClosed()) page.close().catch(() => {});
    console.log('  Onglet plante : la suite continue dans un onglet neuf.');
  }
  if (!_suivies.has(p)) { _suivies.add(p); p.on('crash', () => _mortes.add(p)); }
  return p;
}

// ── Journal d'envois ─────────────────────────────────────────────────────────
// L'offre est notee sur le disque juste AVANT le clic d'envoi, puis effacee une
// fois sa ligne ecrite dans le suivi. Fenetre fermee, navigateur tue ou coupure
// de courant entre les deux : la candidature, peut-etre partie, etait absente du
// suivi et renvoyee au lancement suivant. Elle y entre desormais « À vérifier ».
const COLONNES_SUIVI = ['Source', 'ID_offre', 'Lien offre', 'date_scrap', 'TJM', 'lieu', 'duree', 'nom', 'Employeur', 'score', 'justification', 'lettre_motivation', 'etat_traitement', 'candidature'];
const _offres = new Map();   // onglet (ou '') -> offre en cours
const _clics = new Map();    // lien -> offre dont le bouton d'envoi a ete clique
let _fichierClics = '';
function _sauverClics() {
  if (!_fichierClics) return;
  try {
    if (_clics.size) ecrireFichier(_fichierClics, JSON.stringify([..._clics.values()]));
    else if (fs.existsSync(_fichierClics)) fs.unlinkSync(_fichierClics);
  } catch (e) { console.error('  Journal d\'envois non ecrit : ' + e.message); }
}
function offreEnCours(ligne, onglet = '') {
  brancherSortie();
  const avant = _offres.get(onglet);
  if (avant && _clics.has(avant['Lien offre'])) _noterAVerifier([avant]);
  _offres.set(onglet, ligne);
}
function clicEnvoi(onglet = '') {
  const o = _offres.get(onglet) || _offres.get('');
  if (!o || !o['Lien offre']) return;
  const issues = _issuesAuSuivi(_cheminSuivi());
  _clics.set(o['Lien offre'], { ...o, _lignes: issues ? issues(o['Lien offre']).length : undefined });
  _sauverClics();
}
const clicFait = (lien) => _clics.has(lien);
let _horsEssai = false;
function _noterAVerifier(offres) {
  _horsEssai = true;
  try {
    for (const o of offres) {
      ecrireLigneCsv(_cheminSuivi(), COLONNES_SUIVI, { ...o, etat_traitement: 'OK', candidature: 'À vérifier' }, console.log);
      console.log('  Envoi interrompu, note « À vérifier » : ' + String(o.nom || o['Lien offre']).slice(0, 80));
    }
  } finally { _horsEssai = false; }
}
function reprendreClics(nom) {
  _fichierClics = path.join(__dirname, '..', 'log', nom + '.envois.json');
  if (!fs.existsSync(_fichierClics)) return;
  let l = [];
  try { l = JSON.parse(fs.readFileSync(_fichierClics, 'utf-8')); } catch (e) {
    // Mis de cote, pas efface : c'est la seule trace d'un envoi peut-etre parti.
    const garde = _fichierClics + '.illisible';
    try { fs.renameSync(_fichierClics, garde); } catch (_) { /* reste en place */ }
    console.error('  Journal d\'envois illisible (' + e.message + '), gardé dans log/' + path.basename(garde) + ' : vérifie sur le site ta dernière candidature.');
  }
  for (const o of envoisSansIssue(Array.isArray(l) ? l : [], _cheminSuivi())) _clics.set(o['Lien offre'], o);
  _noterAVerifier([..._clics.values()]);   // chaque ligne gardee (suivi ou attente) efface son clic
  _sauverClics();
}
// Ce que le suivi dit de chaque adresse, du plus ancien au plus recent.
// null : suivi illisible a cet instant.
function _issuesAuSuivi(cheminCsv) {
  const issues = new Map(), col = (c) => COLONNES_SUIVI.indexOf(c);
  try {
    for (const c of fs.existsSync(cheminCsv) ? lireSuivi(cheminCsv) : []) {
      const lien = String(c[col('Lien offre')] || '').trim();
      issues.set(lien, [...(issues.get(lien) || []), c[col('etat_traitement')] + '|' + c[col('candidature')]]);
    }
  } catch (e) { return null; }
  return (lien) => { const l = String(lien).trim(); return issues.get(l) || issues.get(l.replace(/;/g, ',')) || []; };
}
// Une offre deja au suivi pouvait etre ecartee a tort : notee « Échec » la
// veille, retentee, cliquee, puis coupee. Son ancienne ligne suffisait a oublier
// le clic, et « Échec » la faisait renvoyer une seconde fois. Ce qui compte :
// une ligne de plus depuis le clic. Sans ce compte, la derniere issue tranche.
function envoisSansIssue(clics, cheminCsv) {
  const issues = _issuesAuSuivi(cheminCsv);
  return clics.filter((o) => {
    if (!o || !o['Lien offre']) return false;
    const vues = issues ? issues(o['Lien offre']) : [];
    if (!vues.length) return true;
    return Number.isInteger(o._lignes) ? vues.length <= o._lignes : /^(KO|Erreur IA)\||\|[ée]chec/i.test(vues[vues.length - 1]);
  });
}

// En-tetes des mails, du plus recent au plus ancien, par paquets de 200 : une
// demande au serveur au lieu d'une par mail, et sans le contenu.
async function lireEnTetes(client, uids, lot = 200) {
  const tous = [...(uids || [])].sort((a, b) => b - a), lus = [];
  for (let i = 0; i < tous.length; i += lot) {
    for await (const m of client.fetch(tous.slice(i, i + lot), { uid: true, envelope: true, internalDate: true }, { uid: true })) {
      if (m && m.envelope) lus.push(m);
    }
  }
  return lus.sort((a, b) => b.uid - a.uid);
}

// Nombre d'appels simultanes limite, avec une pause entre deux. La pause retient
// la place, pas le resultat : chaque offre FreeWork attendait sinon 3 secondes de
// plus pour recevoir une note deja calculee.
function creerLimiteur(maxConcurrent, delaiApresMs = 0) {
  let enCours = 0;
  const file = [];
  const liberer = () => { enCours--; if (file.length) file.shift()(); };
  return async function limiter(fn) {
    await new Promise((resolve) => {
      const entrer = () => { enCours++; resolve(); };
      if (enCours < maxConcurrent) entrer(); else file.push(entrer);
    });
    try { return await fn(); }
    finally { if (delaiApresMs) setTimeout(liberer, delaiApresMs); else liberer(); }
  };
}

// Offres que l'utilisateur a traitees lui-meme dans la page Candidatures.
let _aLaMain = null;
function faiteALaMain(lien) {
  if (!_aLaMain) {
    _aLaMain = new Set();
    const j = lireJson(path.join(__dirname, '..', 'output', 'manuelles-faites.json'), {});
    for (const f of (j && Array.isArray(j.faites) ? j.faites : [])) if (f && f.lien) _aLaMain.add(String(f.lien).trim());
  }
  return _aLaMain.has(String(lien).trim());
}

// ── Un seul exemplaire par robot ─────────────────────────────────────────────
// Lancement a la main pendant la tache programmee : deux robots lisaient le
// meme suivi et pouvaient postuler deux fois a la meme offre.
function prendreVerrou(nom) {
  const chemin = path.join(__dirname, '..', 'log', nom + '.verrou');
  fs.mkdirSync(path.dirname(chemin), { recursive: true });
  for (let i = 0; i < 2; i++) {
    try {
      fs.writeFileSync(chemin, String(process.pid), { flag: 'wx' });
      // Entretenu chaque minute : apres une longue veille, il reste a nous.
      setInterval(() => { try { const d = new Date(); fs.utimesSync(chemin, d, d); } catch (_) { /* efface */ } }, 60000).unref();
      process.on('exit', () => { try { fs.unlinkSync(chemin); } catch (_) { /* deja parti */ } });
      return true;
    } catch (e) {
      if (e.code !== 'EEXIST') return true;
      let pid = 0, age = Infinity;
      try { pid = Number(fs.readFileSync(chemin, 'utf-8')) || 0; age = Date.now() - fs.statSync(chemin).mtimeMs; }
      catch (_) { continue; }                      // rendu a l'instant par l'autre robot
      if (!pid && age < 5000) return false;        // cree a l'instant, son numero pas encore ecrit
      // Un PID recycle par Windows ne doit pas bloquer le robot des jours : 12 h max.
      // etats.vivant : un robot lance en administrateur repond EPERM, il est vivant.
      if (pid && etats.vivant(pid) && age < 12 * 3600e3) return false;
      try { fs.unlinkSync(chemin); } catch (_) { /* repris par un autre */ }
    }
  }
  return true;
}

// ── Lecture des regles ───────────────────────────────────────────────────────
// Six robots lisaient Regles.txt en fs.readFileSync nu, au milieu du run : sur
// une installation neuve, le navigateur etait deja ouvert et la connexion faite
// quand un ENOENT brut arretait tout. Un message qui dit ou aller vaut mieux
// qu'une trace de pile.
function lireRegles(cheminRegles) {
  if (!fs.existsSync(cheminRegles)) {
    throw new Error('Regles.txt introuvable (' + cheminRegles + '). Ouvre le launcher, Reglages > Profil et fichiers, et remplis tes regles de scoring.');
  }
  const texte = fs.readFileSync(cheminRegles, 'utf-8');
  if (texte.trim().length < 50) {
    throw new Error('Regles.txt est vide ou presque : sans bareme ni CV, chaque offre serait notee au hasard. Reglages > Profil et fichiers.');
  }
  return texte;
}

// ── Filet global ─────────────────────────────────────────────────────────────
// Tous les robots passent par ce module. Une promesse rejetee sans catch tuait
// le processus sur une trace de pile anglaise, en laissant parfois un Edge
// ouvert. On la journalise en francais et on laisse le bloc finally du robot
// refermer proprement ce qu'il a ouvert.
(function filetGlobal() {
  if (process.env.APOST_SANS_FILET) return;
  process.on('unhandledRejection', (raison) => {
    const m = raison && raison.message ? raison.message : String(raison);
    console.error('  ' + cli.peindre(cli.C.rouge, '×  Erreur non rattrapée : ' + cli.nettoyer(m)));
    if (raison && raison.stack) console.error(cli.peindre(cli.C.gris, String(raison.stack).split('\n').slice(1, 4).join('\n')));
    process.exitCode = 1;
  });
  process.on('uncaughtException', (err) => {
    console.error('  ' + cli.peindre(cli.C.rouge, '×  Erreur fatale : ' + cli.nettoyer(err && err.message ? err.message : err)));
    if (err && err.stack) console.error(cli.peindre(cli.C.gris, String(err.stack).split('\n').slice(1, 4).join('\n')));
    process.exitCode = 1;
  });
})();

// ── Lecture du CV PDF ────────────────────────────────────────────────────────
// Sert a donner le vrai CV a l'IA avant qu'elle ne pose ses questions. Les CV
// exportes depuis Word ou Canva utilisent des polices sous-ensemble : le texte
// n'est pas lisible en clair dans le fichier, il faut un vrai analyseur.
async function lireTextePdf(cheminPdf) {
  if (!fs.existsSync(cheminPdf)) {
    throw new Error('CV introuvable : ' + path.basename(cheminPdf) + '. Depose-le dans Reglages > Profil et fichiers.');
  }
  let PDFParse;
  try {
    ({ PDFParse } = require('pdf-parse'));
  } catch (_) {
    throw new Error("Le lecteur de PDF n'est pas installe. Lance : npm install pdf-parse");
  }
  let parser = null;
  try {
    parser = new PDFParse({ data: new Uint8Array(fs.readFileSync(cheminPdf)) });
    const r = await parser.getText();
    const texte = String((r && r.text) || '').replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    // Un CV entierement en image (scan, export "aplati") ne rend aucun texte :
    // mieux vaut le dire franchement que de faire travailler l'IA sur du vide.
    if (texte.length < 200) {
      throw new Error("Le CV ne contient presque pas de texte lisible (" + texte.length + " caracteres). S'il s'agit d'un scan ou d'une image, exporte-le a nouveau depuis ton traitement de texte.");
    }
    return texte;
  } finally {
    if (parser && parser.destroy) await parser.destroy().catch(() => {});
  }
}

// ── Navigateur ───────────────────────────────────────────────────────────────
// Edge partout : c'est le navigateur que les sites voient, et il suit les mises
// a jour de securite de Windows. Repli sur le Chromium livre avec Playwright
// quand Edge manque, plutot qu'un plantage au lancement.
async function lancerNavigateur(chromium, optionsEdge = {}, journal = () => {}) {
  try {
    return await chromium.launch({ headless: false, channel: 'msedge', ...optionsEdge });
  } catch (err) {
    journal('  Edge indisponible (' + String(err.message).slice(0, 60) + ') -> Chromium standard.');
    const repli = { ...optionsEdge };
    delete repli.channel;
    return await chromium.launch({ headless: false, ...repli });
  }
}

// --- Restauration d'une session sauvegardee ---
// launchPersistentContext ignore SILENCIEUSEMENT l'option storageState (mesure
// sur Playwright 1.61 : 0 cookie injecte, contre 43 via browser.newContext).
// Tous les robots batis dessus annoncaient « session trouvee » puis se
// reconnectaient depuis zero a chaque lancement. On repose donc a la main ce
// que storageState aurait pose : les cookies, et le localStorage par origine —
// indispensable aux applications qui y rangent leur jeton (Kicklox : 28 cles).
async function injecterSession(context, chemin, journal = () => {}) {
  if (typeof chemin !== 'string' || !fs.existsSync(chemin)) return false;

  let etat;
  try {
    etat = JSON.parse(fs.readFileSync(chemin, 'utf8'));
  } catch (err) {
    journal('  Session illisible (' + String(err.message).slice(0, 60) + ') : connexion depuis zero.');
    return false;
  }

  const SAME_SITE = new Set(['Strict', 'Lax', 'None']);
  const cookies = (etat.cookies || [])
    .filter((c) => c && c.name && c.domain)
    .map((c) => ({ ...c, sameSite: SAME_SITE.has(c.sameSite) ? c.sameSite : 'Lax' }));
  let poses = 0;
  if (cookies.length) {
    try {
      await context.addCookies(cookies);
      poses = cookies.length;
    } catch (err) {
      journal('  Cookies non injectes (' + String(err.message).slice(0, 60) + ').');
    }
  }

  // addInitScript s'execute avant les scripts de la page : le stockage est donc
  // rempli avant que l'application ne le lise. Le test sur location.origin evite
  // de deverser les cles d'un site sur un autre.
  const origines = (etat.origins || []).filter((o) => o && o.origin && (o.localStorage || []).length);
  for (const o of origines) {
    await context
      .addInitScript(
        ({ origine, cles }) => {
          try {
            if (location.origin !== origine) return;
            for (const { name, value } of cles) localStorage.setItem(name, value);
          } catch (e) {
            /* page sans acces au stockage (about:blank, sandbox) */
          }
        },
        { origine: o.origin, cles: o.localStorage }
      )
      .catch(() => {});
  }

  const nbCles = origines.reduce((s, o) => s + o.localStorage.length, 0);
  journal(`  Session restauree : ${poses} cookie(s), ${nbCles} cle(s) localStorage.`);
  return poses > 0 || nbCles > 0;
}

// ── Enregistrer une session, mais seulement sur preuve ──────────────────────
// Cinq robots ecrivaient leur fichier de session dans leur « finally », donc
// quoi qu'il soit arrive : un passage termine deconnecte — session expiree,
// redirection vers la page de login, plantage apres une deconnexion —
// remplacait un fichier valide par un fichier sans session. Le passage suivant
// devait se reconnecter, et sur les sites qui demandent un code par e-mail ou
// qui comptent les connexions, ce n'est pas anodin. LesJeudis a perdu une
// session valide exactement comme cela.
//
// Une session ne s'enregistre donc plus que sur preuve : la verification que le
// robot utilise deja pour savoir s'il est connecte. Sans preuve, on garde le
// fichier existant — il valait au moins quelque chose.
async function sauvegarderSession(context, chemin, options = {}) {
  const { verifier, log = () => {}, logWarn = () => {}, nom = 'Session' } = options;
  if (!context || typeof chemin !== 'string' || !chemin) return false;

  if (typeof verifier === 'function') {
    const connecte = await Promise.resolve()
      .then(() => verifier())
      .catch(() => false);
    if (!connecte) {
      logWarn(nom + ' non enregistree : la page n\'est plus connectee.');
      if (fs.existsSync(chemin)) logWarn('  Le fichier existant est conserve tel quel.');
      return false;
    }
  }

  // Un etat vide est un etat inutile : l'ecrire reviendrait a effacer.
  let etat;
  try {
    etat = await context.storageState();
  } catch (err) {
    logWarn(nom + ' illisible (' + String(err.message).slice(0, 60) + ') : fichier inchange.');
    return false;
  }
  const cookies = (etat && etat.cookies) || [];
  const cles = ((etat && etat.origins) || []).reduce((n, o) => n + ((o.localStorage || []).length), 0);
  if (!cookies.length && !cles) {
    logWarn(nom + ' vide : fichier inchange.');
    return false;
  }

  try {
    fs.mkdirSync(path.dirname(chemin), { recursive: true });
    ecrireFichier(chemin, JSON.stringify(etat, null, 2));
  } catch (err) {
    logWarn(nom + ' non ecrite (' + String(err.message).slice(0, 60) + ').');
    return false;
  }
  return true;
}

async function lancerContextePersistant(chromium, optionsEdge = {}, optionsRepli = null, journal = () => {}) {
  // storageState n'etant pas supporte ici, on le retire des options de lancement
  // et on le rejoue apres coup via injecterSession().
  const session = optionsEdge.storageState || (optionsRepli && optionsRepli.storageState) || null;
  // userDataDir : dossier de profil PERSISTANT si l'appelant en fournit un (la
  // connexion survit alors aux runs). Indispensable aux sites qui se connectent
  // via l'OAuth LinkedIn : sur un profil neuf, LinkedIn reclame une verification
  // de securite infranchissable a chaque fois. Vide = profil temporaire, le
  // comportement par defaut (inchange pour les appelants qui ne le passent pas).
  const profil = optionsEdge.userDataDir || (optionsRepli && optionsRepli.userDataDir) || '';
  const sansSession = (o) => {
    const copie = { ...o };
    delete copie.storageState;
    delete copie.userDataDir;
    return copie;
  };

  let context;
  try {
    context = await chromium.launchPersistentContext(profil, { headless: false, channel: 'msedge', ...sansSession(optionsEdge) });
  } catch (err) {
    journal('  Edge indisponible (' + String(err.message).slice(0, 60) + ') -> Chromium standard.');
    const repli = sansSession(optionsRepli || optionsEdge);
    delete repli.channel;
    context = await chromium.launchPersistentContext(profil, { headless: false, ...repli });
  }

  await injecterSession(context, session, journal);
  return context;
}

// ── Journal uniforme ─────────────────────────────────────────────────────────
// Trois conventions de log coexistaient : log/logOk/logWarn/logErr dans neuf
// robots, une palette a clefs courtes (C.v + texte + C.w) dans trois autres, et
// un console.log nu ailleurs. Meme information, trois mises en forme : impossible
// de relire deux terminaux cote a cote, et une ligne d'avertissement passait pour
// une ligne ordinaire dans les robots depourvus de logWarn.
// Une seule fabrique desormais. Les robots gardent leurs noms d'appel.
// Couleurs et mise en page : config/cli.js, partage avec le launcher.
const COULEURS = cli.C;

// ── Journal sur disque ───────────────────────────────────────────────────────
// Jusqu'ici tout partait dans une fenetre de terminal qui se ferme : impossible
// de comprendre apres coup pourquoi un run de la nuit n'a rien envoye.
// Chaque robot ecrit desormais dans log/<robot>-<date>.log, en texte nu (les
// couleurs ANSI restent au terminal, elles rendraient le fichier illisible).
// Un fichier par robot et par jour : on retrouve un run sans fouiller, et deux
// lancements du meme jour se completent au lieu de s'ecraser.
const RACINE_APOST = path.join(__dirname, '..');
const DOSSIER_LOG = path.join(RACINE_APOST, 'log');
const RETENTION_JOURS = 30;

// Les sequences ANSI n'ont aucun sens dans un fichier : « [32m ok [0m » se lit
// mal et casse les recherches.
const _sansCouleur = cli.sansCouleur;

function _purgerVieuxLogs() {
  try {
    const limite = Date.now() - RETENTION_JOURS * 86400000;
    for (const f of fs.readdirSync(DOSSIER_LOG)) {
      if (!f.endsWith('.log')) continue;
      const chemin = path.join(DOSSIER_LOG, f);
      if (fs.statSync(chemin).mtimeMs < limite) fs.unlinkSync(chemin);
    }
  } catch (e) { /* purge best-effort : jamais bloquante */ }
}

// Ouvre le fichier du jour pour ce robot. Retourne une fonction d'ecriture, ou
// une fonction vide si le disque refuse : un probleme d'ecriture de journal ne
// doit jamais interrompre une candidature en cours.
function _ouvrirFichierLog(nomRobot) {
  if (process.env.APOST_SANS_LOG === '1') return () => {};
  let flux = null;
  try {
    fs.mkdirSync(DOSSIER_LOG, { recursive: true });
    _purgerVieuxLogs();
    const jour = new Date().toISOString().slice(0, 10);
    const nom = String(nomRobot || 'apost').replace(/[^A-Za-z0-9._-]+/g, '-');
    const chemin = path.join(DOSSIER_LOG, nom + '-' + jour + '.log');
    flux = fs.createWriteStream(chemin, { flags: 'a' });
    flux.on('error', () => { flux = null; });
    flux.write('\n===== Lancement ' + new Date().toISOString() + ' =====\n');
  } catch (e) {
    return () => {};
  }
  return (ligne) => {
    if (!flux) return;
    try { flux.write(ligne + '\n'); } catch (e) { /* disque plein, run non bloque */ }
  };
}

// Deux rendus du MEME message : l'ecran le nettoie et le met en page
// (cli.ecranRobot), le fichier le garde entier, horodate et precede du niveau.
let _robotCandidat = false;
// Note le depart puis la fin du passage, pour la pastille du tableau de bord.
function suivreEtat(nomRobot) {
  const debut = new Date();
  const etat = { debut: debut.toISOString(), pid: process.pid };
  const vu = { erreurs: 0, connexionRefusee: false, fenetreFermee: false };
  etats.noter(nomRobot, etat);
  process.on('exit', (code) => {
    let lues = 0, envoyees = 0;
    try {
      viderTamponCsv(_cheminSuivi());
      const m = mesurerPassage(_cheminSuivi(), nomRobot, debut);
      envoyees = m[0] ? m[0][1] : 0; lues = m[1] ? m[1][1] : 0;
    } catch (e) { /* suivi illisible : l'etat garde ses zeros */ }
    etats.noter(nomRobot, { ...etat, fin: new Date().toISOString(), code: code || 0, lues, envoyees, ...vu });
  });
  return (niveau, message) => {
    vu.connexionRefusee = etats.lireConnexion(message, vu.connexionRefusee);
    if (niveau === 'err') { vu.erreurs++; if (/(page|context|browser)[^\n]* has been closed/i.test(message)) vu.fenetreFermee = true; }
    else if (niveau === 'ok') vu.fenetreFermee = false;
  };
}

function creerJournal(nomRobot) {
  let observer = () => {};
  const sansSuivi = ['Rapport', 'Reponses'].includes(nomRobot);
  if (/^Apost_/.test(path.basename(process.argv[1] || ''))) {
    if (!prendreVerrou(nomRobot)) {
      console.error('  Ce robot tourne deja dans une autre fenetre : ce lancement s\'arrete.');
      process.exit(1);
    }
    if (!sansSuivi) {
      _robotCandidat = true;
      const suivi = _cheminSuivi();
      reparerSuivi(suivi, console.log);
      // Avant d'y noter quoi que ce soit : ce fichier-la est a remplacer.
      if (!suiviLisible(suivi)) {
        console.error('  Suivi.csv n\'a plus ses colonnes habituelles (réenregistré par Excel avec des virgules, ou colonnes déplacées ?). Le robot s\'arrête : il ne reconnaîtrait plus les offres déjà faites et postulerait deux fois. Remets une copie correcte dans output/, séparée par des points-virgules.');
        process.exit(1);
      }
      // Avant la lecture du suivi : sinon le robot repostulait aux offres mises de cote.
      rejouerAttente(suivi, console.log);
      // Suivi verrouille : l'envoi interrompu rejoint l'attente, et le controle qui
      // suit arrete le robot. Il ne doit pas partir sans connaitre cet envoi.
      reprendreClics(nomRobot);
      if (_clics.size || (fs.existsSync(suivi) && fs.existsSync(cheminAttente(suivi)))) {
        console.error('  Suivi.csv est ouvert (Excel ?) et des candidatures attendent d\'y être notées. Ferme-le puis relance : le robot risquerait de postuler deux fois.');
        process.exit(1);
      }
      observer = suivreEtat(nomRobot);
    }
  }
  const versFichier = _ouvrirFichierLog(nomRobot);
  const ecran = cli.ecranRobot(nomRobot, sansSuivi ? null : (depuis) => mesurerPassage(_cheminSuivi(), nomRobot, depuis));
  const noter = (niveau, brut) => versFichier(new Date().toISOString() + ' ' + (niveau || '-').padEnd(4) + ' ' + _sansCouleur(brut).replace(/^\n+/, ''));
  let veille = { vu() {} };
  if (_robotCandidat || process.env.APOST_PLANIFIE) {
    // Lance a la main, tu peux etre en train de remplir un champ : on patiente plus.
    veille = veilleur(Number(process.env.APOST_SILENCE_MAX) || (process.env.APOST_PLANIFIE ? 30 : 90), (min) => {
      emettre('err', 'ERR')('Plus aucune activité depuis ' + min + ' minutes : passage arrêté, le reste sera repris au prochain lancement.');
      process.exit(1);
    });
    setInterval(veille.battre, 60000).unref();
  }
  const emettre = (niveau, etiquette) => (...a) => {
    veille.vu();
    const brut = a.join(' ');
    if (niveau === 'err') _surveillerNavigateur(brut);
    observer(niveau, brut);
    ecran.dire(niveau, brut);
    noter(etiquette, brut);
  };
  return {
    log: emettre('info', ''),
    logOk: emettre('ok', 'ok'),
    logWarn: emettre('attn', 'attn'),
    logErr: emettre('err', 'ERR'),
    logDetail: emettre('detail', ''),
    // La progression passe par logTitre : elle y trouve son dessin a l'ecran,
    // et le fichier garde les deux lignes de texte.
    logTitre: Object.assign((...a) => { veille.vu(); ecran.titre(a.join(' ')); noter('', a.join(' ')); },
      { annonce: (infos, ...textes) => { veille.vu(); ecran.annonce(infos); textes.forEach((x) => noter('', x)); } }),
  };
}

function _cheminSuivi() {
  let rel = 'output/Suivi.csv';
  try { rel = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf-8')).fichiers.csv || rel; } catch (e) { /* defaut */ }
  return path.resolve(RACINE_APOST, rel);
}

// Fenetre du navigateur fermee en plein passage : les robots relisaient alors
// chaque annonce restante pour rien (593 erreurs d'affilee sur l'Apec). Au bout
// de trois annonces de suite, la progression arrete le passage.
let _fermetures = 0;
let _fermetureVue = '';
function _surveillerNavigateur(message) {
  if (/(page|context|browser)[^\n]* has been closed/i.test(message)) _fermetureVue = 'La fenêtre du navigateur a été fermée';
  // Connexion coupee : toutes les annonces restantes tombaient en erreur une a une.
  else if (/ERR_(INTERNET_DISCONNECTED|NAME_NOT_RESOLVED|NETWORK_CHANGED|PROXY_CONNECTION_FAILED|ADDRESS_UNREACHABLE)|\bENOTFOUND\b/.test(message)) _fermetureVue = 'La connexion internet est coupée';
}

// ── Robot fige ───────────────────────────────────────────────────────────────
// Un onglet qui ne repond plus retient page.evaluate() sans limite de temps. Le
// robot restait fige, son verrou a jour, et les passages programmes des jours
// suivants se refusaient. Apres trop de minutes sans une ligne de journal, on
// s'arrete proprement : l'envoi en cours est note « À vérifier » par la sortie.
// On compte les battements, pas l'heure : une mise en veille n'est pas un silence.
function veilleur(maxMinutes, arreter) {
  let silence = 0;
  return { vu() { silence = 0; }, battre() { if (++silence >= maxMinutes) arreter(silence); } };
}

// Une lettre de 150 mots noyait le reste de la fenetre : elle est dans le suivi.
function resumeLettre(lettre) {
  const mots = String(lettre || '').trim().split(/\s+/).filter(Boolean).length;
  return 'Lettre prête (' + mots + ' mots), à relire dans « Mes candidatures »';
}

// ── Progression d'un passage ─────────────────────────────────────────────────
// Chaque robot annoncait sa progression a sa facon, quand il le faisait :
// « [3/40] » chez certains, rien chez d'autres, et nulle part le temps qui
// restait. Un seul compteur, une seule ligne, pour tous :
//
//   ═══ Annonce 12/85 — Ingénieur cybersécurité (H/F)
//         reste 73 annonce(s) · ~38 s par annonce · fin estimée dans ~46 min (vers 23:58)
//
// Seules les annonces REELLEMENT a traiter comptent : une offre deja dans le
// suivi est ecartee avant prevoir(), sinon « reste 73 » en annoncerait 200 et
// la moyenne serait faussee par des sauts instantanes.
//
// Deux usages :
//  - liste connue d'avance (Apec, Kicklox…) : prevoir(n) une fois ;
//  - page par page (LinkedIn, Indeed…) : prevoir(n) a chaque page lue, avec
//    { partiel: true } tant que d'autres pages peuvent suivre. Le total
//    s'affiche alors « 12/40+ » et le temps restant comme un minimum.
function dureeLisible(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return s + ' s';
  const min = Math.round(s / 60);
  if (min < 60) return min + ' min';
  const h = Math.floor(min / 60), m = min % 60;
  return h + ' h' + (m ? ' ' + String(m).padStart(2, '0') : '');
}

function creerProgression(journal, options = {}) {
  const j = journal || {};
  const titre = j.logTitre || j.log || console.log;
  const detail = j.logDetail || j.log || console.log;
  const ligne = j.log || console.log;
  const maintenant = options.horloge || (() => Date.now());

  let prevues = 0;      // annonces a traiter connues a ce stade
  let traitees = 0;     // annonces commencees (celle en cours comprise)
  let partiel = false;  // d'autres pages peuvent encore en ajouter
  let debut = 0;        // debut de la premiere annonce

  const moyenneMs = () => (traitees > 1 ? (maintenant() - debut) / (traitees - 1) : NaN);

  return {
    prevoir(n, opts = {}) {
      prevues += Math.max(0, n | 0);
      partiel = !!opts.partiel;
    },
    // Plus de pages a lire : le total devient definitif.
    clore() { partiel = false; },
    // Une annonce prevue finalement ecartee sans traitement (doublon decouvert
    // en route, plafond du jour) : elle sort du reste a faire.
    retirer(n = 1) { prevues = Math.max(traitees, prevues - n); },

    suivante(libelle) {
      _fermetures = _fermetureVue ? _fermetures + 1 : 0;
      const cause = _fermetureVue;
      _fermetureVue = '';
      if (_fermetures >= 3) throw new Error(cause + ' : passage arrêté, relance le robot pour continuer.');
      if (!traitees) debut = maintenant();
      traitees++;
      if (traitees > prevues) prevues = traitees;
      const plus = partiel ? '+' : '';
      const entete = '\n═══ Annonce ' + traitees + '/' + prevues + plus
        + (libelle ? ' — ' + String(libelle).slice(0, 80) : '');

      const reste = prevues - traitees;
      const moy = moyenneMs();
      let heureFin = '';
      const annonces = (n) => n + ' annonce' + (n > 1 ? 's' : '');
      let suite = partiel
        ? (reste ? 'reste au moins ' + annonces(reste) + ' (pages suivantes pas encore lues)' : 'pages suivantes pas encore lues')
        : (reste ? 'reste ' + annonces(reste) : 'dernière annonce');
      if (!isFinite(moy)) suite += ' · temps restant calculé après la 1re annonce';
      else {
        // L'annonce en cours compte dans ce qui reste a attendre.
        const eta = moy * (reste + 1);
        const fin = new Date(maintenant() + eta);
        heureFin = String(fin.getHours()).padStart(2, '0') + ':' + String(fin.getMinutes()).padStart(2, '0');
        suite += ' · ~' + dureeLisible(moy) + ' par annonce · fin estimée dans '
          + (partiel ? 'au moins ' : '~') + dureeLisible(eta)
          + ' (vers ' + heureFin + ')';
      }
      if (titre.annonce) titre.annonce({ n: traitees, total: prevues, partiel, reste, fin: heureFin, libelle }, entete, suite);
      else { titre(entete); detail(suite); }
    },

    bilan() {
      if (!traitees) { ligne('Aucune nouvelle annonce à traiter.'); return; }
      const total = maintenant() - debut;
      ligne(traitees + (traitees > 1 ? ' annonces traitées' : ' annonce traitée') + ' en ' + dureeLisible(total)
        + ' · ~' + dureeLisible(total / traitees) + ' par annonce en moyenne.');
    },

    get traitees() { return traitees; },
    get prevues() { return prevues; },
  };
}

// ── Detection de session ─────────────────────────────────────────────────────
// Cause premiere des « je suis connecte mais il croit que non » : chaque robot
// interrogeait le DOM une seule fois, aussitot apres domcontentloaded. Sur un
// site rendu cote client, l'en-tete du compte n'existe pas encore a cet instant
// et la sonde repond non. Le robot repartait alors dans un tunnel de connexion
// deja fait, ou s'arretait.
// On sonde donc en boucle : une session valide se manifeste en quelques
// secondes, une session absente ne se manifestera jamais. Le cout d'attendre
// est une poignee de secondes, celui de se tromper est un run perdu.
async function attendreConnecte(sonde, options = {}) {
  const tentatives = options.tentatives == null ? 6 : options.tentatives;
  const delaiMs = options.delaiMs == null ? 1500 : options.delaiMs;
  const journal = options.log || (() => {});
  const nom = options.nom || 'session';

  for (let i = 0; i < tentatives; i++) {
    let verdict = false;
    try {
      verdict = await sonde();
    } catch (e) {
      // Une sonde qui leve (navigation en cours, contexte detruit) n'est pas une
      // preuve d'absence de session : on retente.
      verdict = false;
    }
    if (verdict) {
      if (i > 0) journal('  ' + nom + ' confirmee apres ' + (i + 1) + ' sondage(s).');
      return true;
    }
    if (i < tentatives - 1) await sleep(delaiMs);
  }
  return false;
}

// Sonde standard : presence dans le DOM plutot que visibilite.
// isVisible() exige que l'element soit peint et non recouvert ; un bandeau
// cookies au-dessus de l'en-tete suffisait donc a faire conclure « non
// connecte ». La presence du marqueur dans le DOM est le vrai signal.
// urlDeconnexion coupe court : sur une page de login, inutile d'attendre.
function sondeDom(page, selecteurs, options = {}) {
  const liste = Array.isArray(selecteurs) ? selecteurs : [selecteurs];
  const urlDeconnexion = options.urlDeconnexion || null;
  const urlAttendue = options.urlAttendue || null;

  return async () => {
    const url = page.url();
    if (urlDeconnexion && urlDeconnexion.test(url)) return false;
    if (urlAttendue && !urlAttendue.test(url)) return false;
    for (const sel of liste) {
      const n = await page.locator(sel).first().count().catch(() => 0);
      if (n > 0) return true;
    }
    return false;
  };
}

// ── Reponses IA a choix contraint ────────────────────────────────────────────
// Second point de rupture observe (surtout sur La Secu Recrute) : l'IA repond,
// mais a cote. « Bac +5 (Master) » quand l'option s'appelle « Bac+5 », ou une
// phrase entiere la ou on attendait un libelle. L'appariement litteral echouait,
// la question restait vide, le formulaire refusait l'envoi et l'offre etait
// perdue, alors que la reponse etait juste a la casse et aux accents pres.
function _normaliser(texte) {
  return String(texte || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/[^a-z0-9+]+/g, ' ')
    // « Bac +5 » et « Bac+5 » designent le meme niveau : l'espace autour du +
    // ne porte aucun sens, et le laisser faisait echouer l'egalite exacte.
    .replace(/\s*\+\s*/g, '+')
    .trim();
}

// « 45 000 à 50 000 » vaut 45000, pas 4500050000.
const _NB = '\\d{1,3}(?:[ .\\u00a0\\u202f]\\d{3})+(?!\\d)|\\d+(?:[.,]\\d+)?';
const _valeurNb = (b) => (/[ .\u00a0\u202f]\d{3}/.test(b) ? b.replace(/\D/g, '') : b);
function premierNombre(t) {
  const x = String(t);
  // Le nombre qui porte une unite d'abord : « Depuis 2019, soit 7 ans » vaut 7.
  const avec = x.match(new RegExp('(' + _NB + ')(?:\\s*(?:-|–|à|a|et|ou)\\s*(?:' + _NB + '))?\\s*(k(?!\\p{L})|ans?(?!\\p{L})|ann[ée]es?|mois|€|euros?)', 'iu'));
  const m = avec || x.match(new RegExp('(' + _NB + ')'));
  if (!m) return '';
  const n = _valeurNb(m[1]);
  // « 45-50 k€ » : le k vaut pour les deux bornes.
  return avec && /^k/i.test(m[2]) && parseFloat(n) < 1000 ? String(Math.round(parseFloat(n.replace(',', '.')) * 1000)) : n;
}

// Nombres d'un libelle, ramenes a une meme unite : mois pour les durees, euros
// pour les montants. « 6 mois » et « 1 an » deviennent comparables.
function _mesures(texte) {
  const x = String(texte).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/(\d)[ .\u00a0\u202f](?=\d{3}(?!\d))/g, '$1').replace(/\bd'un an\b|\bun an\b/g, '1 an');
  const l = [...x.matchAll(/(\d+(?:[.,]\d+)?)\s*(jours?\b|semaines?\b|mois\b|ans?\b|annees?\b|k\s*€?(?![a-z])|€|euros?\b)?/g)]
    .map((m) => ({ v: parseFloat(m[1].replace(',', '.')), u: m[2] || '', i: m.index }));
  for (let i = l.length - 2; i >= 0; i--) if (!l[i].u) l[i].u = l[i + 1].u;
  for (const n of l) {
    const k = { j: 1 / 30, s: 7 / 30, m: 1, a: 12 }[n.u[0]];
    n.genre = !n.u ? '' : /^(k|€|e)/.test(n.u) ? 'argent' : 'duree';
    if (n.genre === 'duree') n.v *= k; else if (n.u[0] === 'k') n.v *= 1000;
  }
  return { x, l };
}

// « 11 ans » face a « 1 an », « 3 à 5 ans », « Plus de 5 ans » : on compare les
// valeurs, pas les caracteres. Rend -2 des que la question ou la reponse n'est
// pas une valeur simple : mieux vaut laisser les autres regles juger.
function apparierTranche(options, reponse) {
  const o = options.map(_mesures);
  if (o.filter((p) => p.l.some((n) => n.genre)).length < 2) return -2;
  const net = _normaliser(reponse);
  const litteral = options.findIndex((p) => /[a-z]{2,} .*\d/.test(_normaliser(p)) && (' ' + net + ' ').includes(' ' + _normaliser(p) + ' '));
  if (litteral >= 0) return litteral;
  const r = _mesures(reponse);
  if (r.l.length !== 1 || r.l[0].i > 12 || /moins|plus|jusqu|option|defaut|minimum|maximum/.test(r.x)) return -2;
  let { v, genre } = r.l[0];
  const genres = new Set(o.flatMap((p) => p.l.map((n) => n.genre)).filter(Boolean));
  if (!genre) {
    // Un nombre nu prend l'unite des options, seulement si elles n'en ont qu'une.
    if (genres.size !== 1) return -2;
    genre = [...genres][0];
    if (genre === 'duree') { if (o.some((p) => /\d\s*(?:jour|semaine|mois)/.test(p.x)) && o.some((p) => /\d\s*an/.test(p.x))) return -2; v *= o.some((p) => /\d\s*an/.test(p.x)) ? 12 : o.some((p) => /\d\s*mois/.test(p.x)) ? 1 : o.some((p) => /\d\s*sem/.test(p.x)) ? 7 / 30 : 1 / 30; }
    else if (v < 1000) v *= 1000;
  }
  if (!genres.has(genre)) return -2;
  let ouvert = -1, seuil = -1;
  for (let i = 0; i < o.length; i++) {
    const n = o[i].l.filter((y) => y.genre === genre || !y.genre).map((y) => y.v), x = o[i].x;
    if (!n.length) continue;
    if (n.length > 1) { if (v >= n[0] && v <= n[1]) return i; continue; }
    if (/au moins|minimum|a partir|plus|superieur|>|\+/.test(x)) { if (v >= n[0] && n[0] > seuil) { ouvert = i; seuil = n[0]; } continue; }
    if (/jusqu|maximum/.test(x)) { if (v <= n[0]) return i; continue; }
    if (/moins|inferieur|</.test(x)) { if (v < n[0]) return i; continue; }
    if (Math.abs(v - n[0]) < 0.01) return i;
  }
  return ouvert;
}

// Apparie une reponse libre a la liste des options, du plus sur au plus permissif.
// Retourne l'index, ou -1 si rien ne correspond honnetement.
function apparierOption(options, reponse) {
  const liste = options.map(_normaliser);
  const net = _normaliser(reponse);
  if (!net || !liste.length) return -1;

  // 1) Egalite exacte, accents et casse neutralises.
  let i = liste.indexOf(net);
  if (i >= 0) return i;

  const cite = net.match(/^option\s*(\d{1,2})$/);
  if (cite && Number(cite[1]) >= 1 && Number(cite[1]) <= options.length) return Number(cite[1]) - 1;

  // Avant le numero : « 4 » (annees) n'est pas la quatrieme option.
  const tranche = apparierTranche(options, reponse);
  if (tranche !== -2) return tranche;

  // 2) L'IA a repondu par le numero de l'option (« 3 », « Option 3 »).
  const numero = net.match(/^(?:option\s*)?(\d{1,2})$/);
  if (numero) {
    const idx = parseInt(numero[1], 10) - 1;
    if (idx >= 0 && idx < options.length) return idx;
  }

  // 3) Inclusion (mots entiers) dans un sens ou dans l'autre, sur la chaine entiere.
  //    Pas de troncature a 15 caracteres comme avant : « Bac+2 » et « Bac+3 »
  //    partagent leurs quatre premiers caracteres et s'appariaient au hasard.
  const dans = (a, b) => (' ' + a + ' ').includes(' ' + b + ' ');
  i = liste.findIndex((l) => l && (dans(l, net) || dans(net, l)));
  if (i >= 0) return i;

  // 4) Recouvrement de mots. On exige la moitie des mots de l'option, et on
  //    tranche par le meilleur score : deux options proches ne peuvent plus
  //    etre departagees par leur seul ordre d'apparition.
  const motsNet = new Set(net.split(' ').filter((m) => m.length > 1));
  let meilleur = -1, meilleurScore = 0;
  liste.forEach((l, idx) => {
    const mots = l.split(' ').filter((m) => m.length > 1);
    if (!mots.length) return;
    const communs = mots.filter((m) => motsNet.has(m)).length;
    const score = communs / mots.length;
    if (score >= 0.5 && score > meilleurScore) { meilleurScore = score; meilleur = idx; }
  });
  return meilleur;
}

// Pose une question a choix a l'IA et n'abandonne qu'apres l'avoir reformulee.
// La deuxieme passe est volontairement differente : on demande le NUMERO de
// l'option, ce qu'un petit modele rate beaucoup moins souvent qu'une recopie a
// l'identique. Retourne { index, libelle }, index a -1 si rien de fiable.
async function demanderChoixIA(question, options, ctx = {}) {
  const appel = ctx.appel;
  const journal = ctx.log || (() => {});
  const contexte = ctx.contexte || '';
  if (!appel || !options.some((o) => o && String(o).trim())) return { index: -1, libelle: '' };

  const listeNumerotee = options.map((o, i) => (i + 1) + '. ' + o).join('\n');
  const prompts = [
    contexte + '\n\n---\n'
      + 'Un formulaire de candidature pose la question a choix suivante :\n"' + question + '"\n\n'
      + "Options (choisis EXACTEMENT l'une d'elles, recopiee a l'identique) :\n" + listeNumerotee + '\n\n'
      + 'REGLES :\n'
      + "1. DEDUIS la reponse du profil ci-dessus : niveau d'etudes reel, annees d'experience reelles, permis, mobilite, salaire attendu.\n"
      + '2. Pour la disponibilite, choisis l\'option la plus proche du profil ; a defaut, la plus rapide.\n'
      + '3. Ne surestime jamais : si le profil ne mentionne rien, choisis l\'option la plus modeste.\n\n'
      + 'Reponds UNIQUEMENT avec un objet JSON : { "reponse": "<texte exact d\'une option>" }',

    contexte + '\n\n---\n'
      + 'Question : "' + question + '"\n\nOptions :\n' + listeNumerotee + '\n\n'
      + 'Renvoie le NUMERO de la seule option qui convient a ce profil. Rien d\'autre.\n'
      + 'Reponds UNIQUEMENT avec un objet JSON : { "numero": <entier entre 1 et ' + options.length + '> }',
  ];

  for (let passe = 0; passe < prompts.length; passe++) {
    let brut;
    try {
      brut = await appel(prompts[passe]);
    } catch (e) {
      journal('IA injoignable pour « ' + String(question).slice(0, 40) + ' » : ' + String(e.message).slice(0, 70));
      continue;
    }
    const obj = parseJsonIA(brut) || {};
    // Le champ attendu d'abord, puis n'importe quelle valeur scalaire : les
    // petits modeles renomment volontiers la clef ("choix", "answer").
    let valeur = obj.reponse != null ? obj.reponse
      : obj.numero != null ? obj.numero
      : Object.values(obj).find((v) => typeof v === 'string' || typeof v === 'number');
    // Aucun JSON exploitable : la reponse en clair peut suffire a l'appariement.
    if (valeur == null) valeur = brut;

    // La seconde passe demande un numero d'option, pas une valeur.
    const rang = passe === 1 && /^\s*\d{1,2}\s*$/.test(String(valeur)) ? Number(valeur) - 1 : -1;
    const index = rang >= 0 && rang < options.length ? rang : apparierOption(options, valeur);
    if (index >= 0) return { index, libelle: options[index] };
    journal('Reponse IA « ' + String(valeur).slice(0, 40) + ' » hors options'
      + (passe < prompts.length - 1 ? ' : reformulation.' : '.'));
  }
  return { index: -1, libelle: '' };
}

// Question ouverte. Ne renvoie JAMAIS de valeur inventee en cas d'echec :
// l'ancien repli ecrivait « 5 » en dur, qui atterrissait tel quel dans un champ
// texte envoye au recruteur. Une chaine vide laisse l'appelant decider.
// Sans reponse sure, la candidature s'arrete : trois robots repondaient « 5 »,
// « 9 » ou la premiere option venue a un vrai recruteur quand l'IA tombait.
function sansReponse(question) {
  return new Error('Question sans réponse sûre (« ' + String(question).replace(/\s+/g, ' ').slice(0, 60) + ' ») : candidature non envoyée');
}
// Question sans reponse sure : l'offre part « a la main », au lieu de disparaitre du suivi.
function aLaMain(journal) {
  return (e) => {
    if (!/^Question sans réponse sûre/.test(e.message)) throw e;
    journal('  ' + e.message);
    return 'À faire manuellement (question sans réponse)';
  };
}
async function choisirOuArreter(question, options, ctx) {
  const { index, libelle } = await demanderChoixIA(question, options, ctx);
  if (index < 0) throw sansReponse(question);
  return libelle;
}
// Par position : le libelle rendu par l'IA est nettoye de ses espaces, pas celui
// du site. Une liste qui refuse le choix rend l'offre a la main, jamais au hasard.
async function choisirDansListe(liste, options, choix, question) {
  await liste.selectOption({ index: options.findIndex((o) => o.trim() === choix) }, { timeout: 5000 })
    .catch(() => { throw sansReponse(question); });
}

// Dernier poste et dernier employeur, lus dans le CV de l'utilisateur.
let _posteActuel = null;
async function posteActuel(ctx) {
  if (_posteActuel) return _posteActuel;
  const obj = parseJsonIA(await ctx.appel(ctx.contexte + '\n\n---\nDonne le poste le plus recent du candidat, recopie du CV sans rien inventer.\n'
    + 'Reponds UNIQUEMENT avec un objet JSON : { "poste": "<intitule court>", "employeur": "<nom>" }')) || {};
  const nu = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, ' ').trim();
  const poste = String(obj.poste || '').trim(), employeur = String(obj.employeur || '').trim();
  if (!poste || !employeur || !nu(ctx.contexte).includes(nu(employeur))) throw sansReponse('poste et employeur actuels');
  _posteActuel = { poste, employeur };
  return _posteActuel;
}

async function demanderReponseIA(question, ctx = {}) {
  const appel = ctx.appel;
  const journal = ctx.log || (() => {});
  const contexte = ctx.contexte || '';
  const numerique = ctx.numerique === true;
  if (!appel) return '';

  const prompt = contexte + '\n\n---\n'
    + 'Un formulaire de candidature pose la question suivante :\n"' + question + '"\n\n'
    + 'REGLES :\n'
    + "1. Si la question porte sur un nombre (annees d'experience, pretentions salariales), reponds UNIQUEMENT avec les chiffres, sans unite ni texte (ex: '9' ou '65000').\n"
    + '2. Pour une question fermee, reponds "Oui" ou "Non".\n'
    + '3. Sinon, une phrase courte, honnete et coherente avec le profil ci-dessus.\n'
    + "4. Ne pretends jamais maitriser quelque chose d'absent du profil : reponds modestement (0-1 an, ou 'Non').\n\n"
    + 'Reponds UNIQUEMENT avec un objet JSON : { "reponse": "<ta reponse>" }';

  for (let essai = 0; essai < 2; essai++) {
    let brut;
    try {
      brut = await appel(prompt);
    } catch (e) {
      journal('IA injoignable pour « ' + String(question).slice(0, 40) + ' » : ' + String(e.message).slice(0, 70));
      continue;
    }
    const obj = parseJsonIA(brut) || {};
    let valeur = obj.reponse != null ? obj.reponse
      : Object.values(obj).find((v) => typeof v === 'string' || typeof v === 'number');
    if (valeur == null && brut && String(brut).trim().length < 200) valeur = brut;
    let net = String(valeur == null ? '' : valeur).trim();
    if (numerique) net = premierNombre(net);
    if (net) return net;
  }
  return '';
}

// ── Chemin du CV ─────────────────────────────────────────────────────────────
// Le launcher depose le PDF televerse dans assets/ mais n'enregistrait que son
// nom de fichier dans config.fichiers.cvPdf. Tous les robots faisant
// path.join(ROOT, cvPdf), le fichier etait introuvable et fs.existsSync()
// repondait faux : les candidatures partaient avec la lettre seule, sans CV, et
// sans le moindre message puisque le code se contente de sauter le champ.
// On resout donc dans les deux emplacements, et le nom nu continue de marcher
// pour les configurations deja enregistrees de cette facon.
function cheminCv(config, racine) {
  const rel = (config && config.fichiers && config.fichiers.cvPdf) || 'assets/CV.pdf';
  const candidats = [
    path.join(racine, rel),
    path.join(racine, 'assets', rel),
    path.join(racine, 'assets', path.basename(rel)),
  ];
  for (const c of candidats) {
    if (fs.existsSync(c)) return c;
  }
  // Aucun trouve : on rend le chemin attendu, l'appelant testera son existence.
  return candidats[0];
}

// ── Selecteurs resistants aux refontes ───────────────────────────────────────
// Un site change une classe CSS et le robot casse en silence : c'est le mode de
// panne le plus frequent et le plus couteux ici, parce qu'il ne se voit qu'au
// bout d'un run entier sans candidature.
// La parade tient en trois idees :
//  1. plusieurs strategies par element, de la plus precise a la plus generale,
//     en finissant toujours par une recherche sur le TEXTE visible : un libelle
//     de bouton survit aux refontes bien mieux qu'une classe ;
//  2. une ALERTE des qu'une strategie de secours prend le relais, pour prevenir
//     avant la casse complete plutot qu'apres ;
//  3. un inventaire de la page quand plus rien ne repond, pour que le prochain
//     diagnostic parte de faits et non d'hypotheses.
const _driftVus = new Set();
const _drift = [];

// Compte-rendu des selecteurs de secours utilises pendant le run. A afficher
// dans le bilan : c'est la liste de ce qu'il faudra mettre a jour.
function selecteursAObserver() {
  return _drift.slice();
}

function _memoriserDrift(nom, principal, retenu) {
  const cle = nom + '|' + retenu;
  if (_driftVus.has(cle)) return false;
  _driftVus.add(cle);
  _drift.push({ nom, principal, retenu });
  return true;
}

// Cherche un element en essayant les strategies dans l'ordre.
// `candidats` : tableau de selecteurs Playwright (CSS, texte, role...).
// Retourne { locator, index, selecteur } ou null.
async function trouverRobuste(page, candidats, options = {}) {
  const liste = (Array.isArray(candidats) ? candidats : [candidats]).filter(Boolean);
  const nom = options.nom || 'element';
  const journal = options.log || (() => {});
  const journalAlerte = options.logWarn || journal;
  const exigeVisible = options.visible !== false;
  const timeout = options.timeout == null ? 4000 : options.timeout;
  const parTentative = Math.max(400, Math.round(timeout / Math.max(1, liste.length)));

  for (let i = 0; i < liste.length; i++) {
    const sel = liste[i];
    let loc;
    try {
      loc = typeof sel === 'string' ? page.locator(sel) : sel;
    } catch (e) {
      continue; // selecteur invalide : on passe au suivant plutot que planter
    }
    const premier = loc.first();
    let ok = false;
    if (exigeVisible) {
      ok = await premier.waitFor({ state: 'visible', timeout: parTentative })
        .then(() => true).catch(() => false);
    } else {
      ok = (await premier.count().catch(() => 0)) > 0;
    }
    if (!ok) continue;

    // Le premier candidat est la reference : tout le reste est un secours, et
    // signale que le balisage du site a bouge.
    if (i > 0 && _memoriserDrift(nom, String(liste[0]), String(sel))) {
      journalAlerte(`Selecteur de secours pour ${nom} : « ${String(liste[0]).slice(0, 60)} » ne repond plus, `
        + `« ${String(sel).slice(0, 60)} » a pris le relais. Le site a probablement change.`);
    }
    return { locator: premier, index: i, selecteur: String(sel) };
  }
  return null;
}

// Trouve puis clique, avec l'escalade habituelle : clic normal, puis force,
// puis clic DOM. Retourne true si l'un des trois a abouti.
async function cliquerRobuste(page, candidats, options = {}) {
  const nom = options.nom || 'element';
  const journal = options.log || (() => {});
  const trouve = await trouverRobuste(page, candidats, options);
  if (!trouve) return false;

  const cible = trouve.locator;
  const delai = options.timeoutClic == null ? 6000 : options.timeoutClic;
  await cible.scrollIntoViewIfNeeded().catch(() => {});

  if (await cible.click({ timeout: delai }).then(() => true).catch(() => false)) return true;
  journal(`  Clic direct impossible sur ${nom} : nouvelle tentative en force.`);
  if (await cible.click({ force: true, timeout: delai }).then(() => true).catch(() => false)) return true;
  // Dernier recours : declencher le clic depuis la page, ce qui ignore tout
  // recouvrement. A ne faire qu'ici : cela contourne aussi les protections
  // legitimes (bouton desactive), d'ou l'ordre.
  return await cible.evaluate((el) => { el.click(); return true; }).catch(() => false);
}

// Inventaire de la page quand aucune strategie n'a repondu. Sans cela, le
// message « bouton introuvable » n'apprend rien et le diagnostic suivant
// repart de zero.
async function decrirePage(page, options = {}) {
  const max = options.max || 12;
  return await page.evaluate((n) => {
    const vis = (el) => !!(el.offsetParent || el.getClientRects().length);
    const txt = (el) => (el.textContent || el.value || '').replace(/\s+/g, ' ').trim().slice(0, 45);
    return {
      url: location.href.slice(0, 120),
      titre: document.title.slice(0, 80),
      boutons: Array.from(document.querySelectorAll('button, a.btn, input[type=submit]'))
        .filter(vis).map(txt).filter(Boolean).slice(0, n),
      champs: Array.from(document.querySelectorAll('input, select, textarea')).filter(vis)
        .map((e) => (e.name || e.id || e.type || '?')).slice(0, n),
      titres: Array.from(document.querySelectorAll('h1, h2')).filter(vis).map(txt).filter(Boolean).slice(0, 5),
    };
  }, max).catch(() => null);
}

// A appeler dans le bilan de fin de run. Une derive signalee en cours de route
// se perd dans le defilement ; recapitulee a la fin, elle devient une liste de
// choses a corriger avant que le prochain changement du site ne casse tout.
function bilanSelecteurs(journalAlerte) {
  const liste = selecteursAObserver();
  if (!liste.length) return;
  journalAlerte(`${liste.length} selecteur(s) de secours utilise(s) : le balisage de ce site a change.`);
  for (const d of liste) {
    journalAlerte(`  ${d.nom} : « ${d.principal.slice(0, 55)} » -> « ${d.retenu.slice(0, 55)} »`);
  }
}

// ── Etat de session : trois reponses, pas deux ───────────────────────────────
// Un booleen force a trancher trop tot. Les sondes d'origine repondaient
// « connecte » des que le signal negatif manquait (« l'URL ne contient pas
// /connexion »), si bien qu'un goto rate, une redirection vers l'accueil ou un
// marqueur cache dans un menu replie suffisaient a se croire authentifie. Le
// robot parcourait alors les offres pour rien, ou pire, tentait de postuler.
//
// On distingue donc trois etats :
//   'connecte'    : une preuve POSITIVE a ete vue ;
//   'deconnecte'  : une preuve NEGATIVE a ete vue (bouton « Se connecter »
//                   visible, URL de login) — elle prime toujours ;
//   'indetermine' : ni l'un ni l'autre, la page n'a pas fini de se rendre.
//
// Seul 'connecte' autorise a continuer. 'indetermine' fait patienter, il ne
// vaut jamais 'connecte' : c'est ce raccourci qui produisait les faux positifs.
const MARQUEURS_DECONNECTE = [
  'a:has-text("Se connecter"):visible',
  'button:has-text("Se connecter"):visible',
  'a:has-text("Connexion"):visible',
  'a:has-text("Créer un compte"):visible',
  'a:has-text("S\'inscrire"):visible',
  'input[type="password"]:visible',
];

async function etatSession(page, options = {}) {
  const positifs = options.marqueurs || [];
  const negatifs = options.marqueursDeconnecte || MARQUEURS_DECONNECTE;
  const urlLogin = options.urlLogin || /\/(connexion|login|signin|authenticate|inscription)\b/i;
  const urlPrivee = options.urlPrivee || null;

  let url = '';
  try { url = page.url(); } catch (e) { return 'indetermine'; }

  // Une page non chargee ne prouve rien. C'est le cas qui faisait conclure
  // « connecte » sur un about:blank apres un goto en echec.
  if (!url || /^about:|^chrome-error:|^data:/.test(url)) return 'indetermine';

  // Interstitiel anti-robot (Cloudflare, DataDome) : la vraie page n'est pas
  // encore rendue, donc AUCUN marqueur ne peut etre lu. Sans ce test, l'absence
  // de marqueur negatif se lisait comme « rien ne dit que je suis deconnecte »,
  // et un sondage optimiste en concluait une session valide.
  const barrage = await page.locator(
    '#challenge-running, #cf-challenge-running, [id^="ddChallenge"], '
    + 'iframe[src*="challenges.cloudflare"], iframe[src*="datadome"]'
  ).first().count().catch(() => 0);
  if (barrage) return 'indetermine';

  // Preuve negative par l'URL : sur une page de login, le verdict est acquis.
  // On teste le CHEMIN, jamais le fragment : plusieurs robots ouvrent
  // volontairement « .../#connexion », et HelloWork conservait « #connexion »
  // dans l'URL apres redirection vers l'espace candidat. Lire l'URL entiere
  // faisait donc conclure « deconnecte » sur une session parfaitement valide.
  let chemin = url;
  try { chemin = new URL(url).pathname; } catch (e) { /* URL exotique : on garde tout */ }
  if (urlLogin.test(chemin)) return 'deconnecte';
  if (urlPrivee && !urlPrivee.test(chemin)) return 'indetermine';

  // Preuve positive : un marqueur qui n'existe QUE connecte. On exige la
  // visibilite, car ces liens vivent souvent dans un menu replie present dans
  // le DOM en permanence — c'est exactement ce qui rendait un compte deconnecte
  // « connecte » a l'Apec.
  for (const sel of positifs) {
    const vu = await page.locator(sel).first().isVisible({ timeout: 1200 }).catch(() => false);
    if (vu) return 'connecte';
  }

  // Preuve negative par le DOM. Verifiee APRES les positifs : certains sites
  // gardent un « Se connecter » residuel dans un pied de page.
  for (const sel of negatifs) {
    const vu = await page.locator(sel).first().isVisible({ timeout: 800 }).catch(() => false);
    if (vu) return 'deconnecte';
  }

  return 'indetermine';
}

// Sonde jusqu'a obtenir une reponse ferme. 'indetermine' jusqu'au bout vaut
// 'deconnecte' : sans preuve, on refait la connexion, ce qui est recuperable.
// Se tromper dans l'autre sens ne l'est pas.
async function attendreSession(page, options = {}) {
  const tentatives = options.tentatives == null ? 6 : options.tentatives;
  const delaiMs = options.delaiMs == null ? 1500 : options.delaiMs;
  const journal = options.log || (() => {});
  const nom = options.nom || 'Session';

  let dernier = 'indetermine';
  for (let i = 0; i < tentatives; i++) {
    dernier = await etatSession(page, options);
    if (dernier === 'connecte') {
      if (i > 0) journal(`  ${nom} confirmee apres ${i + 1} sondage(s).`);
      return true;
    }
    // Une preuve negative est definitive : inutile d'attendre davantage.
    if (dernier === 'deconnecte') return false;
    if (i < tentatives - 1) await sleep(delaiMs);
  }
  journal(`  ${nom} : aucun marqueur de compte apres ${tentatives} sondages, on refait la connexion.`);
  return false;
}

// ── Degager ce qui recouvre un element ───────────────────────────────────────
// Constater « modale par-dessus ? » ne sert a rien : il faut la fermer.
// Les sites d'annonces empilent volontiers un bandeau cookies, une invitation
// newsletter ou une promo par-dessus le formulaire de candidature. Playwright
// refuse alors de cliquer et l'offre est perdue.
//
// Garde indispensable : on ne ferme JAMAIS un panneau qui contient l'element
// qu'on veut atteindre. Sur FreeWork, la boite de candidature EST une modale
// plein ecran ; la fermer aveuglement annulerait la candidature qu'on essaie
// d'envoyer.
const FERMETURES = [
  '[aria-label*="ermer" i]',
  '[aria-label*="close" i]',
  'button[title*="ermer" i]',
  '.modal-close, .close-button, .close-btn, [data-dismiss="modal"]',
  'button:has-text("Fermer")',
  'button:has-text("Non merci")',
  'button:has-text("Plus tard")',
  'button:has-text("Refuser")',
  'button:has-text("Tout refuser")',
  'button:has-text("Continuer sans accepter")',
  'button:has-text("Accepter")',
  'button:has-text("J\'accepte")',
];

// Ferme les panneaux genants. `protege` est un selecteur : tout conteneur qui
// l'englobe est laisse intact. Retourne le nombre de panneaux traites.
async function degagerObstacles(page, options = {}) {
  const protege = options.protege || null;
  const journal = options.log || (() => {});
  let traites = 0;

  // 1) Fermeture propre, par le bouton prevu pour cela.
  for (const sel of FERMETURES) {
    const bouton = page.locator(sel).first();
    if (!(await bouton.isVisible({ timeout: 400 }).catch(() => false))) continue;
    // Ce bouton appartient-il au panneau qu'on veut garder ?
    if (protege) {
      const dedans = await bouton.evaluate((el, p) => {
        const boite = el.closest('[role="dialog"], .modal, .dialog-container, div[class*="fixed"]');
        return !!(boite && boite.querySelector(p));
      }, protege).catch(() => false);
      if (dedans) continue;
    }
    if (await bouton.click({ timeout: 1500 }).then(() => true).catch(() => false)) {
      traites++;
      journal(`  Panneau ferme (${sel.slice(0, 40)}).`);
      await sleep(400);
    }
  }

  // 2) Ce qui reste et recouvre encore la page : on le neutralise depuis la
  //    page. Reserve aux voiles plein ecran SANS bouton de fermeture, et
  //    jamais a celui qui contient l'element vise.
  const neutralises = await page.evaluate((p) => {
    let n = 0;
    const cible = p ? document.querySelector(p) : null;
    for (const el of document.querySelectorAll('body *')) {
      const st = getComputedStyle(el);
      if (st.position !== 'fixed' && st.position !== 'absolute') continue;
      if (st.display === 'none' || st.visibility === 'hidden') continue;
      if (st.pointerEvents === 'none') continue;
      const r = el.getBoundingClientRect();
      // Un voile, c'est grand : au moins 60 % de la fenetre dans les deux sens.
      if (r.width < innerWidth * 0.6 || r.height < innerHeight * 0.6) continue;
      // Il contient ce qu'on cherche : c'est la boite utile, on n'y touche pas.
      if (cible && el.contains(cible)) continue;
      // Il contient un champ de saisie : probablement un formulaire utile.
      if (el.querySelector('textarea, input[type="file"]')) continue;
      el.style.pointerEvents = 'none';
      n++;
    }
    return n;
  }, protege).catch(() => 0);

  if (neutralises) {
    traites += neutralises;
    journal(`  ${neutralises} voile(s) plein ecran neutralise(s) pour liberer le clic.`);
  }
  return traites;
}

// ── Fermeture automatique des modales parasites ──────────────────────────────
// `degagerObstacles` est un coup de balai ponctuel : on l'appelle quand un clic
// vient d'echouer. Il ne peut rien contre une promo declenchee par un minuteur
// du site, qui apparait apres le chargement, sur n'importe quel onglet et a
// n'importe quel moment -- typiquement la promo partenaire de FreeWork, dont le
// fond plein ecran bloque aussi bien « Postuler » que les liens d'annonces.
//
// On installe donc une surveillance PERMANENTE dans le navigateur : posee une
// fois sur le contexte, elle vaut pour tous les onglets, present et a venir, et
// est rejouee a chaque navigation. Un MutationObserver clique le bouton de
// fermeture des que la modale apparait, sans que le robot ait a s'en occuper.
//
// Deux gardes, parce que fermer la mauvaise boite coute une candidature :
//   - `motifs` : seul un panneau dont le TEXTE correspond est ferme ;
//   - `protege` : le panneau qui contient ce selecteur n'est jamais touche
//     (sur FreeWork, le formulaire de candidature est lui-meme une modale).
const SIGNAL_MODALE = '__apostSignalModale';

async function fermerModalesEnContinu(cible, options = {}) {
  const motifs = (options.motifs || []).map(String);
  if (!motifs.length) return false;
  const fermetures = options.fermetures
    || ['.close-btn', '.modal-close', '.close-button', '[data-dismiss="modal"]',
        '[aria-label*="ermer" i]', '[aria-label*="close" i]', '[title*="ermer" i]'];
  const conteneurs = options.conteneurs
    || '[role="dialog"], [aria-modal="true"], .dialog, .modal';
  const protege = options.protege || null;
  const journal = options.log || null;

  // Le navigateur ne peut pas ecrire dans le journal du robot : on lui ouvre
  // une porte nommee. Si elle existe deja (deuxieme appel), tant mieux.
  if (journal && typeof cible.exposeFunction === 'function') {
    await cible.exposeFunction(SIGNAL_MODALE, (texte) => journal(String(texte))).catch(() => {});
  }

  await cible.addInitScript((cfg) => {
    if (window.__apostAntiModale) return;
    window.__apostAntiModale = true;

    const regles = cfg.motifs.map((m) => new RegExp(m, 'i'));
    const essais = new WeakMap();   // combien de fois on a deja tente cette boite
    const dire = (t) => {
      try {
        if (typeof window[cfg.signal] === 'function') window[cfg.signal](t);
        else console.log('[APOST] ' + t);
      } catch (_) {}
    };

    const visible = (el) => {
      const st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0') return false;
      const r = el.getBoundingClientRect();
      return r.width > 8 && r.height > 8;
    };

    // Le bouton prevu par le site : c'est lui qui retire proprement le voile et
    // rend le defilement. On accepte aussi un libelle explicite, car la promo
    // FreeWork n'a ni aria-label ni title -- son seul repere est la classe
    // .close-btn ou le mot « Fermer » porte par un <span> interieur.
    const boutonFermeture = (boite) => {
      for (const sel of cfg.fermetures) {
        const b = boite.querySelector(sel);
        if (b && visible(b)) return b;
      }
      for (const b of boite.querySelectorAll('button, a')) {
        // « Etre contacte.e » est un submit : le cliquer enverrait nos
        // coordonnees au partenaire au lieu de fermer la fenetre.
        if (b.type === 'submit') continue;
        const t = (b.textContent || '').replace(/\s+/g, ' ').trim();
        if (t.length <= 20 && /^(fermer|close|non merci|plus tard|annuler)$/i.test(t) && visible(b)) return b;
      }
      return null;
    };

    // Dernier recours, quand le clic ne suffit pas : on retire la boite et on
    // neutralise le voile qui la porte. Cacher la seule boite ne suffirait pas,
    // un fond transparent continuerait d'intercepter tous les clics de la page.
    const neutraliser = (boite) => {
      boite.style.setProperty('display', 'none', 'important');
      let p = boite.parentElement;
      for (let i = 0; i < 4 && p && p !== document.body; i++, p = p.parentElement) {
        const st = getComputedStyle(p);
        if (st.position === 'fixed' || st.position === 'absolute') {
          p.style.setProperty('pointer-events', 'none', 'important');
        }
      }
      libererDefilement();
    };

    // Beaucoup de sites bloquent le defilement pendant qu'une modale est
    // ouverte et comptent sur leur propre code pour le rendre. Quand la boite
    // part par un autre chemin que le leur, ce « overflow: hidden » reste, et
    // la page devient impossible a faire defiler pour le reste du run.
    // On ne le rend qu'une fois la derniere boite disparue : une modale utile
    // encore ouverte (la candidature) garde le droit de figer la page.
    const libererDefilement = () => {
      for (const b of document.querySelectorAll(cfg.conteneurs)) if (visible(b)) return;
      document.body.style.removeProperty('overflow');
      document.documentElement.style.removeProperty('overflow');
    };

    const balayer = () => {
      let ferme = false;
      for (const boite of document.querySelectorAll(cfg.conteneurs)) {
        if (!visible(boite)) continue;
        // La boite qu'on veut GARDER est elle aussi une modale plein ecran.
        if (cfg.protege && boite.querySelector(cfg.protege)) continue;
        const texte = (boite.innerText || '').replace(/\s+/g, ' ').trim();
        if (!regles.some((r) => r.test(texte))) continue;

        const n = (essais.get(boite) || 0) + 1;
        essais.set(boite, n);
        // Trois clics sans effet : le bouton ne ferme rien, on passe en force
        // plutot que de cliquer indefiniment.
        if (n > 3) { neutraliser(boite); continue; }

        const bouton = boutonFermeture(boite);
        if (bouton) bouton.click(); else neutraliser(boite);
        if (n === 1) dire('  Modale parasite fermee : « ' + texte.slice(0, 60) + '… »');
        ferme = true;
      }
      // Le site vient peut-etre de retirer sa boite : on laisse son code finir
      // avant de juger s'il reste quelque chose a debloquer, puis on repasse
      // verifier. Ce repassage est ce qui rend le repli en force utilisable :
      // un bouton sans effet ne declenche aucune mutation, on serait donc
      // reduit au filet de 2 s et il faudrait huit secondes pour en arriver au
      // bout des trois essais -- le temps d'echouer sur l'offre en cours.
      if (ferme) {
        setTimeout(libererDefilement, 400);
        setTimeout(programmer, 600);
      }
    };

    // Un site en Vue remanie son DOM en continu : reagir a chaque mutation
    // relancerait le balayage des centaines de fois par seconde. On groupe.
    let prevu = 0;
    const programmer = () => {
      if (prevu) return;
      prevu = setTimeout(() => { prevu = 0; try { balayer(); } catch (_) {} }, 250);
    };

    const demarrer = () => {
      programmer();
      new MutationObserver(programmer).observe(document.documentElement, { childList: true, subtree: true });
      // Filet : la promo est armee par un minuteur du site, parfois plusieurs
      // secondes apres que les mutations se sont calmees.
      setInterval(programmer, 2000);
    };

    if (document.documentElement) demarrer();
    else document.addEventListener('DOMContentLoaded', demarrer, { once: true });
  }, { motifs, fermetures, conteneurs, protege, signal: SIGNAL_MODALE });

  return true;
}


// ── Joindre un fichier ───────────────────────────────────────────────────────
// Les robots avalaient l'erreur puis affichaient « CV joint » dans tous les cas.
// Rend vrai seulement si le navigateur a accepte le fichier ; sinon le journal
// le dit, et l'appelant decide.
async function joindreFichier(champ, chemin, avertir = () => {}) {
  try {
    await champ.setInputFiles(chemin);
    return true;
  } catch (e) {
    avertir(`Fichier NON joint (${path.basename(chemin)}) : ${String((e && e.message) || e).split('\n')[0].slice(0, 120)}`);
    return false;
  }
}

module.exports = {
  finEssai, offreEnCours, clicEnvoi, clicFait, faiteALaMain, aLaMain, premierNombre, phraseEnvoi, temoinEnvoi, preuveEnvoi, pageVivante, prendreVerrou,
  lettreSure,
  choisirOuArreter, choisirDansListe,
  sansReponse,
  posteActuel,
  ecrireFichier, lireJson, reparerSuivi, suiviLisible, veilleur, envoisSansIssue, porteLien, visibleSous,
  lireEnTetes, creerLimiteur,
  resumeLettre,
  joindreFichier,
  sleep,
  requeteHttps,
  appelIA,
  humaniser,
  identiteCandidat,
  urlsRecherche,
  urlsPlateforme,
  analyserUrlsPlateforme,
  STYLE_HUMAIN,
  parseJsonIA,
  lireNote,
  noterOffre,
  SANS_LETTRE,
  textePdf,
  lireRegles,
  lireTextePdf,
  resumerErreurIA,
  ecrireCsvBrut,
  ecrireLigneCsv,
  viderTamponCsv,
  cloturerCsv,
  lancerNavigateur,
  lancerContextePersistant,
  injecterSession,
  sauvegarderSession,
  COULEURS,
  creerJournal,
  creerProgression,
  dureeLisible,
  attendreConnecte,
  sondeDom,
  apparierOption,
  demanderChoixIA,
  demanderReponseIA,
  cheminCv,
  trouverRobuste,
  cliquerRobuste,
  decrirePage,
  selecteursAObserver,
  bilanSelecteurs,
  etatSession,
  attendreSession,
  MARQUEURS_DECONNECTE,
  cadencerIA,
  degagerObstacles,
  fermerModalesEnContinu,
};
