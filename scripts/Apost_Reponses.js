// ─────────────────────────────────────────────────────────────────────────────
//  APOST : Lecture des reponses de recruteurs
//
//  Principe de fiabilite : on ne classe JAMAIS un mail au hasard.
//  Chaque mail recoit un score de correspondance sur 100. Au-dessus de 65,
//  le rapprochement est certain et l'IA classe la reponse. Entre 40 et 64,
//  le mail part dans "a confirmer" et c'est toi qui tranches dans l'interface.
//  En dessous de 40, il est ignore.
// ─────────────────────────────────────────────────────────────────────────────
const path = require('path');
const fs = require('fs');
const { chargerConfig, ROOT } = require('../config/config-loader');
const noyau = require('../config/noyau');
const { classer } = require('../config/bilan');

const CONFIG = chargerConfig();
const IA = CONFIG.ia || {};
const CSV_PATH = path.join(ROOT, (CONFIG.fichiers && CONFIG.fichiers.csv) || 'output/Suivi.csv');
const REPONSES_PATH = path.join(ROOT, 'output', 'reponses.json');

// -- Journal --------------------------------------------------------------
// Mise en forme commune a tous les robots (noyau.creerJournal) : meme
// horodatage, meme etiquette de robot, memes niveaux. Deux terminaux ouverts
// cote a cote se relisent enfin de la meme facon, et les avertissements
// partent sur stderr au lieu de se noyer dans le flot ordinaire.
const C = noyau.COULEURS;
const { log, logOk, logWarn, logErr, logTitre, logDetail } = noyau.creerJournal('Reponses');
// Alias historiques : ces robots colorent en ligne (C.v + texte + C.w).
// Les conserver evite de reecrire des centaines d'appels pour rien.
Object.assign(C, { j: C.jaune, v: C.vert, r: C.rouge, c: C.cyan,
                   m: C.magenta, g: C.gris, w: C.reset });

// Domaines des plateformes : l'expediteur n'est pas l'entreprise, il faut
// chercher son nom dans le sujet ou le corps.
const PLATEFORMES = ['linkedin.com','indeed.com','free-work.com','welcometothejungle.com',
                     'francetravail.fr','pole-emploi.fr','lehibou.com','hellowork.com',
                     'lesjeudis.com','meteojob.com','apec.fr','kicklox.com','freelance.com',
                     'lasecurecrute.fr','talentsoft.com','workday.com','smartrecruiters.com'];

// Expediteurs a ignorer : ce ne sont jamais des reponses de recruteur
const BRUIT = ['noreply@','no-reply@','newsletter','notification','alerte','digest',
               'jobalert','job-alert','marketing','promo'];

// ── Normalisation pour comparer des noms ────────────────────────────────────
function normaliser(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')   // accents
    .replace(/\b(sa|sas|sarl|sasu|eurl|group|groupe|france|international|consulting|technologies|solutions)\b/g, '')
    .replace(/[^a-z0-9]/g, '');
}
// Mots significatifs d'un intitule de poste (on jette les mots vides)
function motsCles(titre) {
  const vides = new Set(['de','du','des','le','la','les','un','une','et','en','pour','sur','avec',
                         'h','f','hf','cdi','cdd','freelance','junior','senior','confirme','stage','alternance']);
  return String(titre || '').toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9]+/)
    .filter(m => m.length > 2 && !vides.has(m));
}

// ── CSV ─────────────────────────────────────────────────────────────────────
// Analyseur complet : gere les champs entre guillemets contenant des
// point-virgules ou des retours a la ligne (les lettres de motivation en sont
// pleines), ainsi que les fins de ligne Windows.
function analyserCsv(contenu) {
  const lignes = [];
  let ligne = [], champ = '', dansGuillemets = false;
  for (let i = 0; i < contenu.length; i++) {
    const c = contenu[i];
    if (dansGuillemets) {
      if (c === '"' && contenu[i + 1] === '"') { champ += '"'; i++; }
      else if (c === '"') dansGuillemets = false;
      else champ += c;
    } else if (c === '"') dansGuillemets = true;
    else if (c === ';') { ligne.push(champ); champ = ''; }
    else if (c === '\r') { /* ignore */ }
    else if (c === '\n') { ligne.push(champ); champ = ''; lignes.push(ligne); ligne = []; }
    else champ += c;
  }
  if (champ.length || ligne.length) { ligne.push(champ); lignes.push(ligne); }
  return lignes;
}

function lireCandidatures() {
  if (!fs.existsSync(CSV_PATH)) return [];
  // Le BOM en tete de fichier collerait au nom de la premiere colonne
  const contenu = fs.readFileSync(CSV_PATH, 'utf-8').replace(/^\uFEFF/, '');
  const lignes = analyserCsv(contenu).filter(l => l.length > 1);
  if (!lignes.length) return [];

  const entetes = lignes[0].map(e => e.trim());
  const idx = (nom) => entetes.indexOf(nom);
  const iEmployeur = idx('Employeur'), iNom = idx('nom'), iDate = idx('date_scrap');
  const iCandidature = idx('candidature'), iLien = idx('Lien offre'), iSource = idx('Source');

  if (iCandidature < 0 || iEmployeur < 0) {
    logErr('Colonnes introuvables dans Suivi.csv.');
    log('  En-tetes lus : ' + entetes.join(' | '));
    return [];
  }

  // Ce qui compte comme "candidature partie"
  // « Bouton Postuler absent » n'est pas un envoi ; une offre « À vérifier » ou
  // faite a la main, si : ses reponses n'etaient jamais rattachees.
  const estEnvoyee = (v, lien) => classer(v) === 'envoyees' || /v[eé]rifier/i.test(v || '') || noyau.faiteALaMain(lien || '');
  // Employeurs inexploitables pour le rapprochement
  const employeurInutile = (v) => !v || v.trim().length < 2 || /^(null|n\/a|inconnu|-)$/i.test(v.trim());

  const out = [];
  let sansEmployeur = 0;
  for (let i = 1; i < lignes.length; i++) {
    const c = lignes[i];
    if (!estEnvoyee(c[iCandidature], c[iLien])) continue;
    if (employeurInutile(c[iEmployeur])) { sansEmployeur++; continue; }
    out.push({
      ligne: i,
      employeur: (c[iEmployeur] || '').trim(),
      poste: (c[iNom] || '').trim(),
      date: (c[iDate] || '').trim(),
      lien: (c[iLien] || '').trim(),
      source: (c[iSource] || '').trim(),
      empNorm: normaliser(c[iEmployeur]),
      motsPoste: motsCles(c[iNom]),
    });
  }
  if (sansEmployeur) {
    log('  ' + C.j + sansEmployeur + ' candidature(s) envoyee(s) sans nom d employeur exploitable' + C.w);
    log('  ' + C.g + '(le rapprochement avec un mail est impossible sans ce nom)' + C.w);
  }
  return out;
}

// ── Etat persistant ─────────────────────────────────────────────────────────
function chargerEtat() {
  return noyau.lireJson(REPONSES_PATH, null) || { traites: [], reponses: [], aConfirmer: [] };
}
function sauverEtat(etat) {
  fs.mkdirSync(path.dirname(REPONSES_PATH), { recursive: true });
  noyau.ecrireFichier(REPONSES_PATH, JSON.stringify(etat, null, 2));
}

// Les dates du CSV sont au format francais (17/07/2026 20:51) : new Date()
// les lirait comme des dates americaines et se tromperait de mois.
function parseDateFr(s) {
  const m = String(s || '').match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (m) return new Date(+m[3], +m[2] - 1, +m[1]);
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
}

// ── Score de correspondance mail <-> candidature ────────────────────────────
// Retourne { candidature, score, raisons } ou null
function apparier(mail, candidatures) {
  const sujetNorm = normaliser(mail.sujet);
  const corpsNorm = normaliser(mail.corps.slice(0, 4000));
  const domaine = normaliser((mail.expediteur.split('@')[1] || ''));
  const viaPlateforme = PLATEFORMES.some(p => (mail.expediteur.split('@')[1] || '').includes(p));

  let meilleur = null;

  for (const cand of candidatures) {
    if (cand.empNorm.length < 3) continue;

    // Le mail doit arriver APRES la candidature, et dans les 90 jours.
    // Si la date est illisible, on n'applique pas le filtre plutot que
    // d'ecarter la candidature : elle reste jugee sur les autres indices.
    const dCand = parseDateFr(cand.date);
    if (dCand) {
      const ecartJours = (mail.date - dCand) / 86400000;
      if (ecartJours < -1 || ecartJours > 90) continue;
    }

    let score = 0;
    const raisons = [];

    // 1. Domaine de l'expediteur = nom de l'entreprise : signal le plus fort
    if (!viaPlateforme && domaine && (domaine.includes(cand.empNorm) || cand.empNorm.includes(domaine))) {
      score += 55; raisons.push('domaine expediteur');
    }
    // 2. Nom de l'entreprise dans le sujet
    if (sujetNorm.includes(cand.empNorm)) { score += 25; raisons.push('entreprise dans le sujet'); }
    // 3. Nom de l'entreprise dans le corps
    else if (corpsNorm.includes(cand.empNorm)) { score += 12; raisons.push('entreprise dans le corps'); }

    // 4. Mots-cles du poste dans le sujet
    const dansS = cand.motsPoste.filter(m => sujetNorm.includes(m)).length;
    if (cand.motsPoste.length) {
      const partS = dansS / cand.motsPoste.length;
      if (partS >= 0.6) { score += 25; raisons.push('intitule dans le sujet'); }
      else if (partS >= 0.3) { score += 12; raisons.push('intitule partiel dans le sujet'); }
      else {
        const dansC = cand.motsPoste.filter(m => corpsNorm.includes(m)).length;
        if (dansC / cand.motsPoste.length >= 0.6) { score += 10; raisons.push('intitule dans le corps'); }
      }
    }

    // Entreprise ET intitule tous deux dans le sujet : combinaison concluante
    if (raisons.includes('entreprise dans le sujet') && raisons.includes('intitule dans le sujet')) {
      score += 15; raisons.push('entreprise + intitule reunis');
    }

    if (!meilleur || score > meilleur.score) meilleur = { candidature: cand, score, raisons };
  }

  // Si deux candidatures obtiennent un score proche, le rapprochement est ambigu :
  // on refuse de trancher automatiquement.
  if (meilleur && meilleur.score >= 40) {
    const concurrents = candidatures
      .map(c => ({ c, s: scoreSimple(mail, c, viaPlateforme, domaine, sujetNorm, corpsNorm) }))
      .filter(x => x.c !== meilleur.candidature && x.s >= meilleur.score - 10);
    if (concurrents.length) { meilleur.ambigu = true; meilleur.raisons.push('plusieurs candidatures proches'); }
  }
  return meilleur;
}
// Recalcul allege pour detecter les ex aequo
function scoreSimple(mail, cand, viaPlateforme, domaine, sujetNorm, corpsNorm) {
  if (cand.empNorm.length < 3) return 0;
  let s = 0;
  if (!viaPlateforme && domaine && (domaine.includes(cand.empNorm) || cand.empNorm.includes(domaine))) s += 55;
  if (sujetNorm.includes(cand.empNorm)) s += 25; else if (corpsNorm.includes(cand.empNorm)) s += 12;
  let titreDansSujet = false;
  if (cand.motsPoste.length) {
    const p = cand.motsPoste.filter(m => sujetNorm.includes(m)).length / cand.motsPoste.length;
    if (p >= 0.6) { s += 25; titreDansSujet = true; } else if (p >= 0.3) s += 12;
  }
  if (sujetNorm.includes(cand.empNorm) && titreDansSujet) s += 15;
  return s;
}

// ── Extraction du corps lisible d'un mail ───────────────────────────────────
// Le message brut IMAP, ce n'est pas que du texte : en-têtes techniques,
// parties MIME alternatives (texte + HTML), contenus encodes en
// quoted-printable ou en base64. Sans ce traitement, les 400 premiers
// caracteres du mail ne sont que des en-têtes ("Delivered-To: ..."), ce que
// voyaient jusqu'ici l'IA de classification et la page de suivi.
// Beaucoup de mails de recruteurs partent d'Outlook en ISO-8859-1 ou
// windows-1252. Les decoder en UTF-8 remplacait chaque accent par un losange
// noir, dans le suivi comme dans le prompt envoye a l'IA.
function decoderOctets(buf, charset) {
  const c = String(charset || '').toLowerCase().replace(/[^a-z0-9-]/g, '');
  if (/^(iso-?8859-?1|windows-?1252|cp1252|latin1)$/.test(c)) {
    // windows-1252 est un sur-ensemble d'ISO-8859-1 : il rend en plus les
    // apostrophes et guillemets typographiques des mails Word.
    try { return new TextDecoder('windows-1252').decode(buf); } catch (e) { return buf.toString('latin1'); }
  }
  const utf8 = buf.toString('utf-8');
  // Charset absent ou mal declare : si le decodage UTF-8 casse, windows-1252
  // est le second candidat le plus probable sur du courrier francais.
  if (!c && utf8.includes('�')) {
    try {
      const replis = new TextDecoder('windows-1252').decode(buf);
      if (!replis.includes('�')) return replis;
    } catch (e) { /* on garde l'UTF-8 */ }
  }
  return utf8;
}
function decoderQp(s, charset) {
  const binaire = String(s)
    .replace(/=\r?\n/g, '')
    .replace(/=([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
  return decoderOctets(Buffer.from(binaire, 'binary'), charset);
}
function decoderB64(s, charset) {
  return decoderOctets(Buffer.from(String(s).replace(/\s+/g, ''), 'base64'), charset);
}
function htmlVersTexte(h) {
  return String(h)
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<\/(p|div|tr|li|h[1-6])>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
}
function extraireCorpsMail(source) {
  const brut = String(source || '');

  // Toutes les frontieres MIME declarees, y compris celles des multiparts
  // imbriques : on decoupe successivement selon chacune.
  const frontieres = [];
  const reB = /boundary\s*=\s*"?([^";\r\n]+)"?/gi;
  let b;
  while ((b = reB.exec(brut))) frontieres.push(b[1].trim());

  let blocs = [brut];
  for (const f of frontieres) {
    const suivant = [];
    for (const bloc of blocs) suivant.push(...bloc.split('--' + f));
    blocs = suivant;
  }

  // Un bloc exploitable = des en-têtes annoncant du texte, une ligne vide,
  // puis le contenu. Le mail simple (non multipart) entre aussi dans ce moule.
  const candidats = [];
  for (const bloc of blocs) {
    const coupe = bloc.search(/\r?\n\r?\n/);
    if (coupe < 0) continue;
    const entetes = bloc.slice(0, coupe);
    if (!/content-type\s*:\s*text\/(plain|html)/i.test(entetes)) continue;
    let contenu = bloc.slice(coupe).replace(/^\s+/, '');
    const enc = (entetes.match(/content-transfer-encoding\s*:\s*([\w-]+)/i) || [])[1] || '';
    const charset = (entetes.match(/charset\s*=\s*"?([\w-]+)"?/i) || [])[1] || '';
    try {
      if (/quoted-printable/i.test(enc)) contenu = decoderQp(contenu, charset);
      else if (/base64/i.test(enc)) contenu = decoderB64(contenu, charset);
      else contenu = decoderOctets(Buffer.from(contenu, 'binary'), charset);
    } catch (e) { /* encodage exotique : on garde le contenu tel quel */ }
    candidats.push({ html: /text\/html/i.test(entetes), texte: contenu });
  }

  // Le texte brut est preferable au HTML quand les deux existent
  const choisi = candidats.find(c => !c.html) || candidats[0];
  if (!choisi) return '';
  let texte = choisi.html ? htmlVersTexte(choisi.texte) : choisi.texte;
  return texte
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&rsquo;/g, "'")
    .replace(/&[a-z]+;/gi, ' ')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// ── Classification du contenu par l'IA ──────────────────────────────────────
async function appelIA(prompt) {
  return noyau.appelIA(prompt, { ia: IA, log });
}

async function classifier(mail, cand) {
  const prompt = `Voici un e-mail recu par un candidat en reponse a sa candidature.

Entreprise concernee : ${cand.employeur}
Poste : ${cand.poste}

Expediteur : ${mail.expediteur}
Sujet : ${mail.sujet}
Corps (extrait) :
${mail.corps.slice(0, 1800)}

Classe cet e-mail. Reponds UNIQUEMENT en JSON valide, sans markdown :
{
  "type": "refus" | "entretien" | "accuse_reception" | "demande_info" | "autre",
  "resume": "<une phrase factuelle, 15 mots max>",
  "date_entretien": "<date et heure si un rendez-vous est propose, sinon chaine vide>",
  "certain": true | false
}

"certain" vaut false si tu n'es pas sur que ce mail concerne bien une candidature a ce poste.
"accuse_reception" = simple confirmation de reception, sans decision.
"entretien" = on propose un entretien, un echange telephonique ou un rendez-vous.`;

  const brut = await appelIA(prompt);
  if (!brut) return null;
  // Parseur tolerant du noyau : une virgule finale ou un retour a la ligne brut
  // ne doit pas faire passer une reponse de recruteur pour illisible.
  return noyau.parseJsonIA(brut);
}

// ── Programme principal ─────────────────────────────────────────────────────
(async () => {
  log(C.m + '=== APOST : Lecture des reponses ===' + C.w);

  if (!CONFIG.gmail || !CONFIG.gmail.email || !CONFIG.gmail.appPassword) {
    log(C.r + 'Gmail non configure.' + C.w + ' Renseigne-le dans Reglages > Comptes.');
    return;
  }
  let ImapFlow;
  try { ImapFlow = require('imapflow').ImapFlow; }
  catch (e) { log(C.r + 'imapflow absent.' + C.w + ' Lance : npm install imapflow'); return; }

  const candidatures = lireCandidatures();
  if (!candidatures.length) {
    log('Aucune candidature envoyee dans Suivi.csv : rien a suivre.');
    return;
  }
  log('  ' + candidatures.length + ' candidature(s) envoyee(s) a surveiller.');

  const etat = chargerEtat();
  const idsDepart = new Set([...(etat.reponses || []), ...(etat.aConfirmer || [])].map((e) => e && e.id));
  const dejaVus = new Set(etat.traites || []);

  // Reparation : les mails lus avant la correction du jeu de caracteres ont
  // ete enregistres avec des caracteres perdus (U+FFFD), irrecuperables tels
  // quels. On les sort de l'historique pour qu'ils soient relus et redecodes.
  const abimes = [];
  for (const liste of [etat.reponses || [], etat.aConfirmer || []]) {
    for (const e of liste) {
      if (e && typeof e.extrait === 'string' && e.extrait.includes('�')) {
        abimes.push(e.id);
        dejaVus.delete(e.id);
      }
    }
  }
  if (abimes.length) {
    const perdus = new Set(abimes);
    etat.reponses = (etat.reponses || []).filter(e => !perdus.has(e.id));
    etat.aConfirmer = (etat.aConfirmer || []).filter(e => !perdus.has(e.id));
    log('  ' + C.j + abimes.length + ' mail(s) au texte illisible : relecture pour reparer.' + C.w);
  }

  // On remonte jusqu'a la plus ancienne candidature (90 jours max)
  const plusAncienne = candidatures
    .map(c => c.date ? parseDateFr(c.date) : null).filter(Boolean)
    .sort((a, b) => a - b)[0] || new Date(Date.now() - 90 * 86400000);
  const depuis = new Date(Math.max(plusAncienne.getTime(), Date.now() - 90 * 86400000));
  log('  Analyse des mails depuis le ' + depuis.toLocaleDateString('fr-FR'));

  const client = new ImapFlow({
    host: 'imap.gmail.com', port: 993, secure: true,
    auth: { user: CONFIG.gmail.email, pass: String(CONFIG.gmail.appPassword).replace(/\s/g, '') },
    logger: false,
  });

  let nouveaux = 0, classes = 0, aConfirmer = 0, ignores = 0;
  const periode = [];   // identifiants de tous les mails de la periode
  let complet = false;

  try {
    await client.connect();
    log('  ' + C.v + 'Connecte a Gmail.' + C.w);
    const lock = await client.getMailboxLock('INBOX');
    try {
      const uids = await client.search({ since: depuis }, { uid: true });
      log('  ' + (uids ? uids.length : 0) + ' mail(s) dans la periode.');

      // Les en-tetes d'abord, par paquets : chaque passage retelechargeait en
      // entier, un par un, trois mois de mails deja lus (pieces jointes comprises).
      const entetes = await noyau.lireEnTetes(client, uids);
      for (const m of entetes) periode.push(m.envelope.messageId || ('uid:' + m.uid));

      for (const msg of entetes) {
        const uid = msg.uid;
        const idMsg = msg.envelope.messageId || ('uid:' + uid);
        if (dejaVus.has(idMsg)) continue;

        const expediteur = ((msg.envelope.from || [])[0] || {}).address || '';
        const sujet = msg.envelope.subject || '';
        // Filtre bruit : notifications, alertes, newsletters
        const expBas = expediteur.toLowerCase();
        if (BRUIT.some(b => expBas.includes(b)) && !/candidat|entretien|recrut/i.test(sujet)) {
          dejaVus.add(idMsg); ignores++; continue;
        }

        const entier = await client.fetchOne(uid, { source: true }, { uid: true });
        if (!entier || !entier.source) continue;
        const source = entier.source.toString();
        // Corps du mail : on isole la partie lisible. Si le message a une
        // structure inattendue et que l'extraction ne rend presque rien, on
        // retombe sur l'ancien filet (tout le source, balises retirees).
        const corpsLisible = extraireCorpsMail(source);
        const corps = corpsLisible.length >= 80 ? corpsLisible : source
          .replace(/<style[\s\S]*?<\/style>/gi, ' ')
          .replace(/<script[\s\S]*?<\/script>/gi, ' ')
          .replace(/<[^>]+>/g, ' ')
          .replace(/&nbsp;/g, ' ').replace(/&[a-z]+;/g, ' ')
          .replace(/\s+/g, ' ');

        const mail = { expediteur, sujet, corps, date: new Date(msg.internalDate || Date.now()) };
        const appariement = apparier(mail, candidatures);

        if (!appariement || appariement.score < 40) { dejaVus.add(idMsg); ignores++; continue; }

        const cand = appariement.candidature;
        const certain = appariement.score >= 65 && !appariement.ambigu;

        log('');
        log('  ' + (certain ? C.v + 'CERTAIN' : C.j + 'A CONFIRMER') + C.w +
            ' (' + appariement.score + '/100) ' + cand.employeur);
        log('  ' + C.g + 'sujet : ' + sujet.slice(0, 70) + C.w);
        log('  ' + C.g + 'indices : ' + appariement.raisons.join(', ') + C.w);

        const analyse = await classifier(mail, cand);
        const entree = {
          id: idMsg,
          date: mail.date.toISOString(),
          expediteur, sujet,
          // Le mail est lu en entier dans la fiche entretien, et sert de base
          // a la reponse redigee par l'IA : 1200 caracteres coupaient au milieu
          // des mails un peu longs.
          extrait: corps.slice(0, 4000).trim(),
          employeur: cand.employeur,
          poste: cand.poste,
          lien: cand.lien,
          source: cand.source,
          dateCandidature: cand.date,
          score: appariement.score,
          indices: appariement.raisons,
          type: analyse ? analyse.type : 'autre',
          resume: analyse ? analyse.resume : '',
          dateEntretien: analyse ? (analyse.date_entretien || '') : '',
        };

        // L'IA doit elle aussi etre sure, sinon on demande confirmation
        if (certain && analyse && analyse.certain !== false) {
          etat.reponses = etat.reponses || [];
          etat.reponses.push(entree);
          classes++;
          const libelle = { refus:'Refus', entretien:'Entretien propose', accuse_reception:'Accuse de reception',
                            demande_info:'Demande d info', autre:'Autre' }[entree.type] || entree.type;
          log('  ' + C.c + '-> ' + libelle + C.w + (entree.resume ? ' : ' + entree.resume : ''));
        } else {
          etat.aConfirmer = etat.aConfirmer || [];
          etat.aConfirmer.push(entree);
          aConfirmer++;
          log('  ' + C.j + '-> mis en attente de ta confirmation' + C.w);
        }
        dejaVus.add(idMsg);
        nouveaux++;
      }
      complet = true;
    } finally { lock.release(); }
  } catch (e) {
    logErr('Lecture interrompue : ' + e.message);
    process.exitCode = 1;   // sinon le passage programme annoncait « c'est fait »
    if (/Invalid credentials|AUTHENTICATIONFAILED/i.test(e.message)) {
      log('  Verifie le mot de passe d application Gmail dans les Reglages.');
      return;
    }
    // On garde ce qui est deja classe : le reste sera repris au prochain passage.
  } finally {
    // La deconnexion etait la DERNIERE instruction du try : une erreur au
    // milieu de la lecture des mails la sautait, laissait la session IMAP
    // ouverte cote Gmail et maintenait le processus en vie. Gmail limite le
    // nombre de connexions simultanees : quelques passages rates suffisaient a
    // faire echouer les suivants sur « too many simultaneous connections ».
    await client.logout().catch(() => client.close && client.close());
  }

  // On borne aux mails de la periode. Garder les 3000 derniers notes oubliait
  // les plus recents d'une grosse boite, releves et reclasses a chaque passage.
  etat.traites = complet ? [...new Set(periode)].filter((id) => dejaVus.has(id)) : [...dejaVus];
  etat.derniereAnalyse = new Date().toISOString();
  // La page a pu confirmer ou ecarter une reponse pendant ce passage : on repart
  // du fichier, et on n'y ajoute ou retire que ce que ce passage a change.
  const disque = chargerEtat(), repares = new Set(abimes);
  for (const cle of ['reponses', 'aConfirmer']) {
    const ici = etat[cle] || [];
    etat[cle] = [...(disque[cle] || []).filter((e) => e && !repares.has(e.id)),
      ...ici.filter((e) => e && (!idsDepart.has(e.id) || repares.has(e.id)))];
  }
  sauverEtat(etat);

  log('');
  log(C.m + '=== Resume ===' + C.w);
  log('  ' + C.v + classes + ' reponse(s) identifiee(s) avec certitude' + C.w);
  log('  ' + C.j + aConfirmer + ' en attente de confirmation' + C.w + ' (page Suivi entretiens, onglet Retours mail)');
  log('  ' + C.g + ignores + ' mail(s) sans rapport, ignores' + C.w);
  log('  Total enregistre : ' + ((etat.reponses || []).length) + ' reponse(s)');
})();
