/* ─────────────────────────────────────────────────────────────────────────────
   CV taille pour l'annonce.

   Par defaut, un robot joint toujours le meme CV : celui depose dans Reglages >
   Profil et fichiers. Quand l'option est activee pour une plateforme, il
   fabrique a la place un CV ecrit POUR l'offre en cours (competences
   reordonnees, vocabulaire de l'annonce, titre aligne sur le poste), l'exporte
   en PDF, et joint ce PDF-la.

   Le CV est rendu par le meme moteur que les Utilitaires IA
   (assets/ui/cv-modeles.js) : ce que tu vois dans « Adapter mon CV » est
   exactement ce que le robot enverra.

   Regle de conduite : cette brique ne doit JAMAIS faire echouer une
   candidature. IA muette, JSON illisible, Chromium indisponible : on journalise
   et on rend le CV generique.
   ────────────────────────────────────────────────────────────────────────── */
const fs = require('fs');
const path = require('path');
const { ROOT } = require('./config-loader');
const noyau = require('./noyau');
const modeles = require('../assets/ui/cv-modeles.js');

const DOSSIER = path.join(ROOT, 'output', 'cv-cibles');
const AGE_MAX_JOURS = 14;

// ── Reglage d'une plateforme ─────────────────────────────────────────────────
// Les plateformes ou un robot peut televerser un fichier. Les autres (Les
// Jeudis, FreeWork, Le Hibou, Freelance.com) envoient le CV du compte : y
// fabriquer un CV couterait du temps sans jamais partir.
const PLATEFORMES = ['linkedin', 'indeed', 'francetravail', 'lasecu', 'apec', 'kicklox', 'hellowork', 'meteojob'];

// Le choix fait dans la fenetre de lancement (transmis par le launcher en
// variables d'environnement) vaut pour ce passage et prime sur les Reglages,
// qui servent aux lancements planifies.
function reglage(config, cle) {
  const s = (config && config[cle]) || {};
  const choix = process.env.APOST_CV;
  let actif = s.cvGenere === true || s.cvGenere === 'true' || s.cvGenere === 1;
  if (choix === 'genere') actif = true;
  if (choix === 'mien') actif = false;
  return {
    actif: actif && PLATEFORMES.includes(cle),
    template: process.env.APOST_CV_MODELE || s.cvTemplate || modeles.PAR_DEFAUT,
  };
}

// ── Nom de fichier ───────────────────────────────────────────────────────────
// Le recruteur voit ce nom dans sa boite : il doit se lire, et ne contenir que
// des caracteres qu'un formulaire d'upload accepte partout.
function assainir(texte, longueur) {
  return String(texte || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, longueur || 40)
    .replace(/_+$/, '');
}

function nomFichier(nomCandidat, poste, employeur) {
  const bouts = ['CV', assainir(nomCandidat, 30), assainir(poste, 42), assainir(employeur, 24)]
    .filter(Boolean);
  return bouts.join('_').replace(/_{2,}/g, '_') + '.pdf';
}

// ── Menage ───────────────────────────────────────────────────────────────────
// Un CV par candidature : sans purge, le dossier grossit indefiniment. Les
// fichiers restent deux semaines, le temps de verifier ce qui a ete envoye.
function nettoyer() {
  try {
    if (!fs.existsSync(DOSSIER)) return;
    const limite = Date.now() - AGE_MAX_JOURS * 86400000;
    for (const f of fs.readdirSync(DOSSIER)) {
      const p = path.join(DOSSIER, f);
      try {
        if (fs.statSync(p).mtimeMs < limite) fs.unlinkSync(p);
      } catch (_) { /* fichier ouvert ailleurs : on le laisse */ }
    }
  } catch (_) { /* le menage n'a jamais le droit d'interrompre un run */ }
}

// ── Controle des faits ───────────────────────────────────────────────────────
// La consigne « n'invente rien » ne suffit pas : un modele l'oublie parfois.
// Chaque fait verifiable du CV produit est donc cherche dans le CV source.
//   - employeur ou annee inconnus : le CV entier est refuse ;
//   - diplome, certification, outil, langue ou chiffre inconnus : retires.
const MOTS_VIDES = new Set(['les', 'des', 'une', 'pour', 'avec', 'dans', 'sur', 'aux', 'par', 'and', 'the', 'groupe', 'societe']);

function normaliser(t) {
  return String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9+#]+/g, ' ').trim();
}

// Part des mots significatifs de `texte` presents dans la source.
function couverture(texte, mots) {
  const m = normaliser(texte).split(' ').filter((x) => x.length > 1 && !MOTS_VIDES.has(x));
  if (!m.length) return 1;
  // Directeur / directrice, adjoint / adjointe : meme fait, autre genre.
  const genre = (x) => x.replace(/trice$/, 'teur').replace(/euse$/, 'eur').replace(/(?:ere|er)$/, 'er').replace(/(?:enne|ien)$/, 'ien').replace(/e$/, '');
  const radicaux = new Set([...mots].map(genre));
  return m.filter((x) => mots.has(x) || (x.length > 4 && radicaux.has(genre(x))) || (x.length > 4 && mots.has(x.replace(/s$/, ''))) || mots.has(x + 's')).length / m.length;
}

function verifierFaits(donnees, source) {
  const norme = normaliser(source);
  const mots = new Set(norme.split(' '));
  const d = modeles.assainirCv(donnees);
  const retires = [];
  // Un texte coupe (« … ») n'a pas sa place sur un CV envoye.
  const entier = (x) => !/…$/.test(x);
  d.competences = d.competences.filter(entier);
  d.outils = d.outils.filter(entier);
  for (const e of d.experiences) if (e.points.some(entier)) e.points = e.points.filter(entier);
  // Connaitre ISO 27001 n'est pas etre certifie : sans rubrique ni mention
  // explicite dans le CV source, aucune certification ne sort.
  if (d.certifications.length && !/^[\s\-•*#]*certifications?(\s+obtenues?)?\s*:?\s*$|\bcertifi[ée]e?s?(?!\p{L})/imu.test(source)) {
    retires.push('certification(s) que ton CV n\'annonce pas');
    d.certifications = [];
  }
  const garder = (liste, texteDe, seuil, quoi) => liste.filter((x) => {
    if (couverture(texteDe(x), mots) >= seuil) return true;
    retires.push(quoi + ' « ' + texteDe(x).slice(0, 50) + ' »');
    return false;
  });
  const sansTel = String(source).replace(/(?:\+33\s?|\b0)[1-9](?:[\s.-]?\d{2}){4}/g, ' ');
  const chiffres = new Set((sansTel.replace(/(\d)[\s\u00a0\u202f.](?=\d{3}\b)/g, '$1').match(/\d+/g) || []));
  const chiffresConnus = (t) => (String(t).replace(/(\d)[\s\u00a0\u202f.](?=\d{3}\b)/g, '$1').match(/\d+/g) || [])
    .every((n) => chiffres.has(n));

  for (const e of d.experiences) {
    if (e.entreprise && couverture(e.entreprise, mots) < 0.6) {
      throw new Error('employeur absent de ton CV : ' + e.entreprise.slice(0, 40));
    }
    if (e.poste && couverture(e.poste, mots) < 0.5) {
      throw new Error('poste absent de ton CV : ' + e.poste.slice(0, 40));
    }
    for (const an of e.dates.match(/\b(?:19|20)\d{2}\b/g) || []) {
      if (!chiffres.has(an)) throw new Error('annee absente de ton CV : ' + an);
    }
    e.points = e.points.filter((p) => {
      if (chiffresConnus(p)) return true;
      retires.push('chiffre non verifie « ' + p.slice(0, 50) + ' »');
      return false;
    });
  }
  d.formations = garder(d.formations, (f) => f.intitule + ' ' + f.etablissement, 0.7, 'formation');
  d.formations.forEach((f) => { if (!chiffresConnus(f.annee)) f.annee = ''; });
  d.certifications = garder(d.certifications, (x) => x, 0.7, 'certification');
  d.outils = garder(d.outils, (x) => x, 0.6, 'outil');
  d.competences = garder(d.competences, (x) => x, 0.5, 'competence');
  d.langues = garder(d.langues, (l) => l.langue, 1, 'langue');
  d.langues.forEach((l) => { if (couverture(l.niveau, mots) < 0.5) l.niveau = ''; });
  if (!chiffresConnus(d.titre)) d.titre = '';
  if (!chiffresConnus(d.accroche)) { retires.push('accroche (chiffre non verifie)'); d.accroche = ''; }
  const titres = normaliser(d.accroche).match(/\b(docteur|doctorat|ingenieure?|certifiee?|diplomee?|master|mba|directeur|directrice)\b/g) || [];
  if (titres.some((x) => !mots.has(x) && !mots.has(x.replace(/e$/, '')) && !mots.has(x + 'e'))) { retires.push('accroche (titre non verifie)'); d.accroche = ''; }
  if (d.contact.linkedin && !norme.includes(normaliser(d.contact.linkedin))) d.contact.linkedin = '';
  if (d.contact.lieu && couverture(d.contact.lieu, mots) < 0.6) d.contact.lieu = '';
  return { donnees: d, retires };
}

// Regles.txt melange le bareme et le CV. Seul le CV est une source de faits :
// le bareme cite des technologies et des certifications que le candidat n'a pas
// forcement.
function partieCv(regles) {
  const t = String(regles || '').replace(/\r\n/g, '\n');
  const debut = t.search(/^.*\bcv\s+de\s+r[eé]f[eé]rence\b.*$/im);
  if (debut < 0) return t;
  const reste = t.slice(debut);
  const fin = reste.search(/^[\s=#*-]*crit[eèé]res\s+[eé]liminatoires/im);
  const cv = fin > 0 ? reste.slice(0, fin) : reste;
  return cv.length > 600 ? cv : t;
}

// ── Controle de la mise en page ──────────────────────────────────────────────
// Execute dans la page, sur le rendu exact qui part a l'impression.
const ECHELLE_MIN = 0.85; // en dessous, le corps de texte passe sous 7 pt

function inspecterPage() {
  const fit = window.__cvFit ? window.__cvFit() : null;
  const feuille = document.querySelector('.cv').getBoundingClientRect();
  const problemes = [];
  if (!fit) problemes.push('calage indisponible');
  else if (fit.hauteur > fit.dispo + 1) problemes.push('le contenu depasse la page');

  // Un rectangle par ligne de texte reellement dessinee.
  const lignes = [];
  const marche = document.createTreeWalker(document.querySelector('.cv'), NodeFilter.SHOW_TEXT);
  while (marche.nextNode()) {
    const n = marche.currentNode;
    if (!n.textContent.trim()) continue;
    if (n.textContent.includes('…')) problemes.push('texte coupe : ' + n.textContent.trim().slice(0, 40));
    // Un mot casse au milieu (« Angla-is ») : interdit, sauf sur - / @ .
    for (const m of n.textContent.matchAll(/[A-Za-zÀ-ÿ0-9]{2,}/g)) {
      const mot = document.createRange();
      mot.setStart(n, m.index); mot.setEnd(n, m.index + m[0].length);
      const hauts = new Set([...mot.getClientRects()].map((r) => Math.round(r.top)));
      if (hauts.size > 1) problemes.push('mot coupe en deux : ' + m[0].slice(0, 30));
    }
    const plage = document.createRange();
    plage.selectNodeContents(n);
    for (const r of plage.getClientRects()) {
      if (r.width > 1 && r.height > 1) lignes.push({ r, el: n.parentElement, t: n.textContent.trim().slice(0, 30) });
    }
  }
  if (!lignes.length) problemes.push('page vide');
  for (const l of lignes) {
    if (l.r.left < feuille.left + 8 || l.r.right > feuille.right - 8
        || l.r.top < feuille.top + 8 || l.r.bottom > feuille.bottom - 4) {
      problemes.push('texte hors cadre : ' + l.t);
    }
    // Le texte ne doit pas sortir de sa colonne.
    const col = l.el.closest('.cv-side, .cv-main, .tete');
    if (col) {
      const c = col.getBoundingClientRect();
      if (l.r.left < c.left - 1 || l.r.right > c.right + 1) problemes.push('texte hors colonne : ' + l.t);
    }
  }
  for (let i = 0; i < lignes.length; i++) {
    for (let j = i + 1; j < lignes.length; j++) {
      const a = lignes[i], b = lignes[j];
      if (a.el === b.el) continue;
      const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
      const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      if (w > 2 && h > Math.min(a.r.height, b.r.height) * 0.35) problemes.push('textes superposes : ' + a.t + ' / ' + b.t);
    }
  }
  return { echelle: fit ? fit.echelle : 0, problemes: problemes.slice(0, 5) };
}

// Le PDF lui-meme : une seule feuille, au format A4.
function controlerPdf(pdf) {
  const brut = Buffer.from(pdf).toString('latin1');
  const pages = (brut.match(/\/Type\s*\/Page(?![a-zA-Z])/g) || []).length;
  if (pages !== 1) throw new Error('le PDF fait ' + pages + ' page(s) au lieu d\'une');
  const boite = brut.match(/\/MediaBox\s*\[\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/);
  if (!boite || Math.abs(boite[3] - 595) > 3 || Math.abs(boite[4] - 842) > 3) throw new Error('le PDF n\'est pas au format A4');
}

// ── Fabrication ──────────────────────────────────────────────────────────────
// Rend { pdf, html, echelle, palier } ou leve une erreur : jamais un document
// douteux. Chromium est lance puis referme a chaque fois, sinon Playwright
// garderait le robot en vie apres la fin du passage.
async function fabriquer(donnees, identite, template) {
  let chromium;
  try {
    ({ chromium } = require('playwright'));
  } catch (_) {
    throw new Error('Playwright introuvable');
  }
  let navigateur = null;
  try {
    try {
      navigateur = await chromium.launch({ headless: true, channel: 'msedge' });
    } catch (_) {
      navigateur = await chromium.launch({ headless: true });
    }
    const page = await navigateur.newPage({ viewport: { width: 1000, height: 1400 } });
    await page.emulateMedia({ media: 'print' });
    let raison = '';
    for (let palier = 0; palier < modeles.NB_PALIERS; palier++) {
      const html = modeles.construireCvHtml(modeles.allegerCv(donnees, palier), identite, template);
      await page.setContent(html, { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready.then(() => true));
      const bilan = await page.evaluate(inspecterPage);
      if (bilan.problemes.length) { raison = bilan.problemes[0]; continue; }
      if (bilan.echelle < ECHELLE_MIN) { raison = 'texte trop petit pour tenir sur une page'; continue; }
      const pdf = await page.pdf({ format: 'A4', printBackground: true, preferCSSPageSize: true });
      controlerPdf(pdf);
      return { pdf, html, echelle: bilan.echelle, palier };
    }
    throw new Error('mise en page refusee, ' + raison);
  } finally {
    if (navigateur) await navigateur.close().catch(() => {});
  }
}

// L'IA redige, puis chaque fait est verifie contre le CV source.
// Le CV PDF passe avant la copie collee dans Regles.txt, qui peut etre abimee
// (lignes tronquees au copier-coller). Celle-ci ne sert plus que de complement.
async function lireSource(config, regles) {
  const copie = partieCv(regles);
  try {
    const pdf = await noyau.lireTextePdf(noyau.cheminCv(config, ROOT));
    if (pdf.length > 600) return pdf + '\n\n--- Notes du candidat (texte parfois tronque : en cas de doute, le CV ci-dessus fait foi) ---\n' + copie;
  } catch (_) { /* CV scanne ou absent : la copie suffit */ }
  return copie;
}

async function genererDonnees({ config, regles, offre, log }) {
  const source = await lireSource(config, regles);
  const brut = await noyau.appelIA(modeles.promptCvCible(source, String(offre || '')), {
    ia: (config && config.ia) || {},
    log: log || (() => {}),
    maxTokens: 4000,
    temperature: 0.2,
    brut: true,
    timeoutMs: 90000, // un CV complet est bien plus long a ecrire qu'une lettre
  });
  const donnees = noyau.parseJsonIA(brut);
  if (!donnees || !Array.isArray(donnees.experiences) || !donnees.experiences.length) {
    throw new Error('l\'IA n\'a pas rendu de CV exploitable');
  }
  const verdict = verifierFaits(donnees, source);
  const id = noyau.identiteCandidat(partieCv(regles));
  const secours = noyau.identiteCandidat(regles);
  const identite = {
    nom: secours.nom || id.nom,
    tel: id.telephone || secours.telephone,
    mail: id.email || secours.email,
    adresse: '',
  };
  if (!modeles.nomCandidat(verdict.donnees, identite)) throw new Error('nom du candidat introuvable');
  if (!identite.tel && !identite.mail) throw new Error('aucune coordonnee trouvee dans Regles.txt');
  return { donnees: verdict.donnees, retires: verdict.retires, identite };
}

// ── Le point d'entree des robots ─────────────────────────────────────────────
// Rend TOUJOURS un chemin utilisable : le CV taille sur l'annonce s'il a passe
// tous les controles, le CV habituel sinon.
async function cvPourOffre(options) {
  const o = options || {};
  const journal = o.log || (() => {});
  const generique = o.generique || '';
  const r = reglage(o.config, o.cle);
  if (!r.actif) return generique;

  if (!o.regles || String(o.regles).trim().length < 100) {
    journal('    ⚠ CV cible : Regles.txt trop court pour en tirer un CV, envoi du CV habituel.');
    return generique;
  }

  try {
    const g = await genererDonnees({ config: o.config, regles: o.regles, offre: o.offre, log: journal });
    if (g.retires.length) journal('    CV cible : retire car absent de ton CV : ' + g.retires.slice(0, 4).join(', '));
    const f = await fabriquer(g.donnees, g.identite, r.template);
    const destination = path.join(
      DOSSIER,
      nomFichier(modeles.nomCandidat(g.donnees, g.identite), g.donnees.titre || o.poste, o.employeur)
    );
    fs.mkdirSync(DOSSIER, { recursive: true });
    fs.writeFileSync(destination, f.pdf);
    journal('    CV genere et controle (1 page A4) : ' + path.basename(destination)
      + ' (modele « ' + modeles.templateParId(r.template).nom + ' »).');
    return destination;
  } catch (err) {
    journal('    ⚠ CV cible ecarte (' + String(err.message).slice(0, 110) + ') : envoi du CV habituel.');
    return generique;
  }
}

// ── Apercu de la fenetre de lancement ────────────────────────────────────────
// Le dernier CV genere pour l'apercu est garde : la fenetre s'ouvre sans
// attendre l'IA. A defaut, un candidat fictif montre au moins le modele.
const APERCU_PATH = path.join(ROOT, 'output', 'cv-apercu.json');
const EXEMPLE = {
  exemple: true, poste: 'Chef de projet',
  identite: { nom: 'Camille Exemple', tel: '06 00 00 00 00', mail: 'camille@exemple.fr', adresse: 'Paris' },
  donnees: {
    titre: 'Chef de projet', accroche: 'Exemple fictif : ton CV reprendra ton propre parcours, réécrit pour chaque offre.',
    competences: ['Gestion de projet', 'Planification', 'Budget', 'Conduite du changement', 'Reporting'], outils: ['Excel', 'Jira', 'Power BI'],
    langues: [{ langue: 'Français', niveau: 'Natif' }, { langue: 'Anglais', niveau: 'Courant' }],
    experiences: [
      { poste: 'Chef de projet', entreprise: 'Entreprise A', dates: '2021 - actuel', lieu: 'Paris', points: ['Pilote les projets, du cadrage à la livraison', 'Coordonne les équipes métiers et techniques'] },
      { poste: 'Assistant chef de projet', entreprise: 'Entreprise B', dates: '2018 - 2021', lieu: 'Lyon', points: ['Suit le planning, les risques et les livrables'] },
    ],
    formations: [{ intitule: 'Master gestion de projet', etablissement: 'Université', annee: '2018' }],
  },
};

function lireApercu() {
  try {
    const a = JSON.parse(fs.readFileSync(APERCU_PATH, 'utf-8'));
    if (a && a.donnees && a.identite) return a;
  } catch (_) { /* aucun apercu genere pour l'instant */ }
  return EXEMPLE;
}

const _rendus = new Map();
async function rendreApercu(template) {
  const modele = modeles.templateParId(template).id;
  const a = lireApercu();
  const cle = modele + '|' + (a.genereLe || 'exemple');
  if (!_rendus.has(cle)) _rendus.set(cle, (await fabriquer(a.donnees, a.identite, modele)).html);
  return { html: _rendus.get(cle), modele, poste: a.poste, exemple: !!a.exemple };
}

async function genererApercu({ config, regles, offre, poste, log }) {
  const g = await genererDonnees({ config, regles, offre, log });
  fs.writeFileSync(APERCU_PATH, JSON.stringify({ donnees: g.donnees, identite: g.identite, poste, genereLe: new Date().toISOString() }), 'utf-8');
  _rendus.clear();
}

nettoyer();

module.exports = {
  rendreApercu,
  genererApercu,
  reglage,
  cvPourOffre,
  genererDonnees,
  fabriquer,
  verifierFaits,
  partieCv,
  nettoyer,
  PLATEFORMES,
  DOSSIER,
};
