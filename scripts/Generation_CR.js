const fs = require('fs');
const path = require('path');
const { chargerConfig, ROOT } = require('../config/config-loader');
const noyau = require('../config/noyau');
// Meme journal que les robots : ce script est lance depuis le meme launcher,
// et deux formats de sortie dans la meme fenetre se relisent mal.
const { log, logOk } = noyau.creerJournal('Rapport');

const CONFIG = chargerConfig();

const CSV_PATH = path.join(ROOT, CONFIG.fichiers.csv || 'output/Suivi.csv');
const OUTPUT_PATH = path.join(ROOT, CONFIG.fichiers.rapportHtml || 'output/rapport.html');
const CSV_HEADERS = ['Source', 'ID_offre', 'Lien offre', 'date_scrap', 'TJM', 'lieu', 'duree', 'nom', 'Employeur', 'score', 'justification', 'lettre_motivation', 'etat_traitement', 'candidature'];

// --- Parseur CSV complet (gère les champs multi-lignes entre guillemets) ---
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

if (!fs.existsSync(CSV_PATH)) {
  log('Pas encore de suivi : lance un robot, le rapport se remplira avec ses premières offres.');
  process.exit(0);
}

const contenu = fs.readFileSync(CSV_PATH, 'utf-8').replace(/^\uFEFF/, '');
const lignes = parseCsvContent(contenu);
// Meme regle que l'accueil : selon le robot, un envoi s'ecrit « Envoyée », « Oui » ou « E-mail envoyé ».
const estEnvoyee = (v) => /^(oui|envoy)/i.test(String(v || '').trim()) || /e-mail envoy/i.test(v || '');
let offres = [];
for (let i = 1; i < lignes.length; i++) {
  const cols = lignes[i];
  if (cols.length < CSV_HEADERS.length) continue;
  const o = {};
  CSV_HEADERS.forEach((h, idx) => { o[h] = (cols[idx] || '').trim(); });
  o.score = noyau.lireNote(o.score);   // « 85/100 » compris
  offres.push(o);
}

// Une offre retentee a plusieurs lignes : on garde l'envoi s'il existe, sinon la
// derniere. Sans cela elle comptait deux fois, en echec ET envoyee.
const parLien = new Map();
offres.forEach((o, i) => {
  const cle = o['Lien offre'] || 'ligne ' + i, avant = parLien.get(cle);
  if (!avant || !estEnvoyee(avant.candidature) || estEnvoyee(o.candidature)) parLien.set(cle, o);
});
offres = [...parLien.values()];
log(`Offres lues : ${offres.length}`);

// --- Statistiques de base ---
const total = offres.length;
const avecScore = offres.filter((o) => o.score !== null && !isNaN(o.score));
const scoreMoyen = avecScore.length ? Math.round(avecScore.reduce((s, o) => s + o.score, 0) / avecScore.length) : 0;
const candidaturesEnvoyees = offres.filter((o) => estEnvoyee(o.candidature)).length;
const eligibles75 = avecScore.filter((o) => o.score >= 75).length;
// Part des offres eligibles qui ont recu une candidature. Les envois sous 75
// (seuil regle plus bas) faisaient depasser 100 %.
const tauxConversion = eligibles75 ? Math.round((avecScore.filter((o) => o.score >= 75 && estEnvoyee(o.candidature)).length / eligibles75) * 100) : 0;

const parSource = {};
offres.forEach((o) => {
  const s = o.Source || 'Inconnu';
  parSource[s] = (parSource[s] || 0) + 1;
});

const bandes = [
  { label: '95-100', min: 95, max: 100, couleur: '#1E7A34', libelle: 'Yeux fermés' },
  { label: '90-94', min: 90, max: 94, couleur: '#28A95B', libelle: 'Très forte chance' },
  { label: '85-89', min: 85, max: 89, couleur: '#7CCB98', libelle: 'Pertinente' },
  { label: '80-84', min: 80, max: 84, couleur: '#E08A00', libelle: 'Ça se tente' },
  { label: '< 80', min: 0, max: 79, couleur: '#C9D0DE', libelle: 'Déconseillé' },
];
bandes.forEach((b) => { b.count = avecScore.filter((o) => o.score >= b.min && o.score <= b.max).length; });

const topEmployeurs = {};
offres.forEach((o) => {
  const e = (o.Employeur || '').trim();
  if (!e || e === 'Null') return;
  topEmployeurs[e] = (topEmployeurs[e] || 0) + 1;
});
const topEmployeursListe = Object.entries(topEmployeurs).sort((a, b) => b[1] - a[1]).slice(0, 8);

// --- Entonnoir de conversion ---
const funnel = [
  { label: 'Offres analysées', value: total },
  { label: 'Score ≥ 75%', value: eligibles75 },
  { label: 'Candidatures envoyées', value: candidaturesEnvoyees },
];

// --- Timeline (activité par jour) ---
const parJour = {};
offres.forEach((o) => {
  // Deux formats dans le suivi : JJ/MM/AAAA (anciens robots) et AAAA-MM-JJ.
  const m = (o.date_scrap || '').trim().replace(/^(\d{4})-(\d{2})-(\d{2})/, '$3/$2/$1').match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (!m) return;
  const cle = `${m[3]}-${m[2]}-${m[1]}`;
  parJour[cle] = (parJour[cle] || 0) + 1;
});
const timeline = Object.entries(parJour)
  .sort((a, b) => a[0].localeCompare(b[0]))
  .map(([iso, count]) => {
    const [y, mo, d] = iso.split('-');
    return { label: `${d}/${mo}`, count };
  });

// --- Distribution TJM (FreeWork) ---
function extraireTjmMoyen(tjmStr) {
  // « 55 k€ », « 2 500 € brut/mois » : un salaire, pas un tarif journalier.
  if (/k\s*€|k€|annuel|mensuel|(?:\/|par)\s*(?:an|mois)(?![a-z])|brut/i.test(tjmStr || '')) return null;
  const nombres = (tjmStr || '').match(/\d[\d\s]*\d|\d/g);
  if (!nombres || !nombres.length) return null;
  const valeurs = nombres.map((n) => parseInt(n.replace(/\s/g, ''), 10)).filter((n) => n > 50 && n < 3000);
  if (!valeurs.length) return null;
  return valeurs.reduce((a, b) => a + b, 0) / valeurs.length;
}
const tjmBuckets = [
  { label: '< 400€', min: 0, max: 399 },
  { label: '400-500€', min: 400, max: 499 },
  { label: '500-600€', min: 500, max: 599 },
  { label: '600-700€', min: 600, max: 699 },
  { label: '700€+', min: 700, max: 999999 },
];
offres.forEach((o) => {
  // La fonction publique affiche un salaire mensuel, jamais un tarif a la journee.
  o.tjmMoyen = o.Source === 'Service Public' ? null : extraireTjmMoyen(o.TJM);
  const m = (o.date_scrap || '').trim().replace(/^(\d{4})-(\d{2})-(\d{2})/, '$3/$2/$1').match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  o.statut = estEnvoyee(o.candidature) ? 'Envoyée' : ({ aLaMain: 'À la main', echecs: 'Échec' }[require('../config/bilan').classer(o.candidature)] || 'Non compatible');
  o.dateJour = m ? `${m[3]}-${m[2]}-${m[1]}` : null; // format ISO pour comparaison/tri
});
tjmBuckets.forEach((b) => {
  b.count = offres.filter((o) => o.tjmMoyen !== null && o.tjmMoyen >= b.min && o.tjmMoyen <= b.max).length;
});

// ============================================================
// --- Analyse de marché : ce que le CSV dit du marché réel ---
// ============================================================
function mediane(tab) {
  if (!tab.length) return null;
  const t = [...tab].sort((a, b) => a - b);
  const m = Math.floor(t.length / 2);
  return t.length % 2 ? t[m] : Math.round((t[m - 1] + t[m]) / 2);
}

const tjmValides = offres.map((o) => o.tjmMoyen).filter((v) => v !== null);
const tjmMedian = mediane(tjmValides);

// Évolution du TJM médian mois par mois
const parMois = {};
offres.forEach((o) => {
  if (o.tjmMoyen === null || !o.dateJour) return;
  const mois = o.dateJour.slice(0, 7);
  (parMois[mois] = parMois[mois] || []).push(o.tjmMoyen);
});
const tjmParMois = Object.keys(parMois).sort().slice(-6).map((mois) => ({
  mois,
  label: new Date(mois + '-01').toLocaleDateString('fr-FR', { month: 'short', year: '2-digit' }),
  median: mediane(parMois[mois]),
  volume: parMois[mois].length,
}));

// TJM médian selon le score : est-ce que les offres qui me correspondent paient mieux ?
const tjmParScore = [
  { label: 'Score < 50', min: 0, max: 49 },
  { label: 'Score 50-69', min: 50, max: 69 },
  { label: 'Score 70-84', min: 70, max: 84 },
  { label: 'Score 85+', min: 85, max: 100 },
].map((b) => {
  const v = offres.filter((o) => {
    const s = parseInt(o.score, 10);
    return !isNaN(s) && s >= b.min && s <= b.max && o.tjmMoyen !== null;
  }).map((o) => o.tjmMoyen);
  return { label: b.label, median: mediane(v), volume: v.length };
});

// Mots qui reviennent dans les offres où je score MAL mais pas dans celles où je score bien.
// C'est la liste de ce qui me manque sur le marché.
const MOTS_VIDES = new Set(('le la les de des du un une et ou en pour sur avec dans par au aux ce cette ces son sa ses ' +
  'nos notre vos votre est sont sera seront a ont plus tout tous toute toutes bien tres nous vous ils elles qui que ' +
  'quoi dont ou si ne pas plus moins aussi ainsi donc car mais chez vers sans sous entre apres avant pendant depuis ' +
  'poste offre mission client equipe projet travail experience profil candidat recherche recrutement contrat cdi cdd ' +
  'freelance junior senior confirme stage alternance homme femme ans annees jour jours mois an ' +
  'paris lyon lille france idf remote teletravail hybride site distance temps plein partiel ' +
  'urgent asap immediat longue duree renouvelable').split(' '));

function motsDe(texte) {
  return String(texte || '').toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9+#.]+/)
    .filter((m) => m.length > 2 && m.length < 24 && !MOTS_VIDES.has(m) && !/^\d+$/.test(m));
}

const freqFaible = {}, freqFort = {};
let nbFaible = 0, nbFort = 0;
offres.forEach((o) => {
  const s = parseInt(o.score, 10);
  if (isNaN(s)) return;
  // Uniquement l'intitule : la justification contient le raisonnement de l'IA,
  // pas le vocabulaire du marche.
  const uniques = new Set(motsDe(o.nom));
  if (s < 60) { nbFaible++; uniques.forEach((m) => freqFaible[m] = (freqFaible[m] || 0) + 1); }
  else if (s >= 75) { nbFort++; uniques.forEach((m) => freqFort[m] = (freqFort[m] || 0) + 1); }
});

const ecarts = Object.keys(freqFaible)
  .filter((m) => freqFaible[m] >= Math.max(3, nbFaible * 0.04))
  .map((m) => {
    const pFaible = freqFaible[m] / (nbFaible || 1);
    const pFort = (freqFort[m] || 0) / (nbFort || 1);
    return { mot: m, occurrences: freqFaible[m], ecart: Math.round((pFaible - pFort) * 100) };
  })
  .filter((e) => e.ecart > 3)
  .sort((a, b) => b.ecart - a.ecart)
  .slice(0, 12);

// Où sont réellement les offres
const parLieu = {};
offres.forEach((o) => {
  let l = (o.lieu || '').trim();
  if (!l || l.length < 2) return;
  // On coupe sur la virgule et la parenthese, jamais sur le trait d'union
  // (sinon Ile-de-France devient "Ile" et Saint-Denis devient "Saint").
  l = l.split(/[,(]/)[0].trim().replace(/\s+/g, ' ');
  l = l.replace(/^(ville de|departement de|dept\.?)\s+/i, '');
  if (l.length < 2 || /^\d+$/.test(l)) return;
  parLieu[l] = (parLieu[l] || 0) + 1;
});
const topLieux = Object.entries(parLieu).sort((a, b) => b[1] - a[1]).slice(0, 8)
  .map(([lieu, count]) => ({ lieu, count }));

// Quel volume d'offres, quelle part me correspond vraiment
const marche = {
  tjmMedian,
  tjmMin: tjmValides.length ? Math.min(...tjmValides) : null,
  tjmMax: tjmValides.length ? Math.max(...tjmValides) : null,
  tjmEchantillon: tjmValides.length,
  tjmParMois,
  tjmParScore,
  ecarts,
  topLieux,
  partPertinente: total ? Math.round((offres.filter((o) => parseInt(o.score, 10) >= 70).length / total) * 100) : 0,
};

const stats = {
  total, scoreMoyen, candidaturesEnvoyees, tauxConversion, eligibles75,
  marche,
  parSource,
  bandes: bandes.map(({ label, count, couleur, libelle }) => ({ label, count, couleur, libelle })),
  topEmployeurs: topEmployeursListe,
  funnel,
  timeline,
  tjmBuckets: tjmBuckets.map(({ label, count }) => ({ label, count })),
};


const dataJson = JSON.stringify(offres).replace(/</g, '\\u003c');
const statsJson = JSON.stringify(stats).replace(/</g, '\\u003c');
const dateGeneration = new Date().toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' });

// ============================================================
// --- Icônes ---
// ============================================================
const ICON_SEARCH = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>';
const ICON_CLOSE = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const ICON_PIN = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>';
const ICON_CLOCK = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/></svg>';
const ICON_LINK = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1.5 1.5"/><path d="M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1.5-1.5"/></svg>';
const ICON_STAMP = '<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.5 2.5L16 9"/></svg>';

// ============================================================
// ============================================================
// --- CSS : direction produit moderne : surfaces claires, accent bleu,
//     hierarchie par le poids et l'espace, aucune texture decorative ---
// ============================================================
const CSS = `
  @font-face { font-family: 'Archivo'; font-weight: 100 900; font-stretch: 62% 125%; src: url('../assets/ui/fonts/archivo.woff2') format('woff2'); }
  @font-face { font-family: 'Inter'; font-weight: 100 900; src: url('../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2') format('woff2'); }
  :root {
    --paper: #F6F8FC;
    --paper-raised: #FFFFFF;
    --line: #E4E8F0;
    --line-strong: #C9D0DE;
    --ink: #1D1D1F;
    --ink-soft: #5D6068;
    --ink-faint: #686B74;
    /* --stamp portait un rouge de tampon. C'est devenu l'accent du produit :
       le nom reste pour ne pas casser les classes deja en place. */
    --stamp: #0071E3;
    --stamp-dark: #0062C4;
    --navy: #1D1D1F;
    --green: #1E7A34; --green-soft: #E8F8EE;
    --amber: #8A5400; --amber-soft: #FFF4E3;
    --red: #C4291D; --red-soft: #FFECEB;
    --accent-soft: #EAF3FF; --soft: #F4F6FA; --piste: #E3E9F4; --halo: 0 0 0 4px rgba(0,113,227,.14);
    --display: 'Archivo', 'Segoe UI', system-ui, sans-serif;
    --body: 'Inter', 'Archivo', 'Segoe UI', system-ui, sans-serif;
    --mono: 'Inter', 'Archivo', 'Segoe UI', sans-serif;
    --r-lg: 16px; --r-md: 12px; --r-sm: 8px; --r-pill: 980px;
    --shadow-sm: 0 1px 2px rgba(20,30,60,.04), 0 2px 8px rgba(20,30,60,.04);
    --shadow-md: 0 2px 6px rgba(20,30,60,.05), 0 12px 32px rgba(20,30,60,.08);
    --shadow-lg: 0 4px 12px rgba(20,30,60,.08), 0 24px 64px rgba(20,30,60,.18);
    --ease: cubic-bezier(.25,.1,.25,1);
  }
  /* Les barres tirent leur taille de leur style inline, sans animation
     d'entree. Ce rapport rend plus de mille lignes de tableau d'un coup :
     le fil principal ne rend aucune image pendant ce temps, donc ni
     requestAnimationFrame ni les animations CSS ne progressent, et toute
     barre animee resterait bloquee a son etat de depart, invisible. */
  * { box-sizing: border-box; }
  @media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation-duration: 0.01ms !important; transition-duration: 0.01ms !important; } }

  body {
    margin: 0; background: var(--paper); color: var(--ink);
    font-family: var(--body); line-height: 1.55;
    -webkit-font-smoothing: antialiased;
  }
  :where(a, button, input, select, [tabindex]):focus-visible {
    outline: 3px solid var(--stamp); outline-offset: 2px; border-radius: 6px;
  }

  body::before { content: ''; display: block; height: 5px; background: repeating-linear-gradient(-45deg, #0071E3 0 14px, #fff 14px 28px, #E0342B 28px 42px, #fff 42px 56px); }
  .masthead-title { font-stretch: 112%; font-weight: 750 !important; }

  .wrap { max-width: 1120px; margin: 0 auto; padding: 0 clamp(18px, 4vw, 40px); }

  /* En-tete */
  .masthead { padding: 44px 0 30px; }
  .masthead-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 24px; flex-wrap: wrap; }
  .masthead-title {
    font-family: var(--display); font-weight: 700; font-size: clamp(30px, 4.5vw, 46px);
    letter-spacing: -0.025em; line-height: 1.05; margin: 0;
  }
  .masthead-sub { font-size: 15px; color: var(--ink-soft); margin-top: 8px; }
  /* Le badge etait un tampon rouge incline. Devenu une pastille sobre. */
  .stamp-badge {
    display: inline-flex; align-items: center; gap: 9px; flex-shrink: 0;
    background: var(--accent-soft); color: var(--stamp-dark);
    border: 1px solid rgba(0,113,227,.16); border-radius: var(--r-pill);
    padding: 9px 18px; font-weight: 600; font-size: 13px;
  }
  .stamp-badge svg { width: 18px; height: 18px; }
  .masthead-meta {
    display: flex; gap: 20px; margin-top: 20px; flex-wrap: wrap;
    font-size: 13px; color: var(--ink-faint);
  }

  section { padding: 34px 0 38px; border-top: 1px solid var(--line); }
  section:first-of-type { border-top: none; }
  .section-label {
    font-size: 20px; font-weight: 650; letter-spacing: -0.015em; line-height: 1.25; color: var(--ink); margin: 0 0 18px;
  }
  .section-title {
    font-weight: 600; font-size: 15px;
    margin: 0 0 16px; letter-spacing: -0.01em;
  }

  /* Cadrans */
  .dials { display: flex; flex-wrap: wrap; gap: 12px; align-items: stretch; }
  .dial-card {
    display: flex; flex-direction: column; align-items: center; gap: 10px; width: 190px;
    background: var(--paper-raised); border: 1px solid var(--line); border-radius: var(--r-lg);
    padding: 20px 16px; box-shadow: var(--shadow-sm);
  }
  .dial-value { font-family: var(--display); font-weight: 600; font-size: 15px; }
  .dial-label { font-size: 12.5px; color: var(--ink-soft); text-align: center; }

  .stat-strip {
    display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
    gap: 12px; flex: 1; min-width: 280px;
  }
  .stat-cell {
    display: flex; flex-direction: column; justify-content: center; padding: 20px 22px; background: var(--paper-raised);
    border: 1px solid var(--line); border-radius: var(--r-lg); box-shadow: var(--shadow-sm);
  }
  .stat-cell .num { font-family: var(--display); font-weight: 700; font-size: 34px; line-height: 1; letter-spacing: -0.02em; }
  .stat-cell .lbl { font-size: 12.5px; color: var(--ink-soft); margin-top: 8px; }
  .stat-cell.stamp .num { color: var(--stamp-dark); }
  /* Un seul chiffre mene : ce qui est parti. */
  .stat-cell.stamp { background: var(--accent-soft); border-color: transparent; }
  .stat-cell.stamp .num { font-size: 44px; }
  .stat-cell.stamp .lbl { color: var(--stamp-dark); }

  /* Fiches en bandeau */
  .filmstrip { display: flex; gap: 14px; overflow-x: auto; padding: 4px 4px 16px; scroll-snap-type: x proximity; }
  .filmstrip::-webkit-scrollbar { height: 8px; }
  .filmstrip::-webkit-scrollbar-thumb { background: var(--line-strong); border-radius: 4px; }
  .index-card {
    scroll-snap-align: start; flex: 0 0 232px; background: var(--paper-raised);
    border: 1px solid var(--line); border-radius: var(--r-lg); padding: 18px;
    cursor: pointer; box-shadow: var(--shadow-sm); position: relative;
    transition: transform var(--ease) .18s, box-shadow var(--ease) .18s;
  }
  .index-card:hover { transform: translateY(-2px); box-shadow: var(--shadow-md); }
  .index-card .ic-score { font-family: var(--display); font-weight: 700; font-size: 24px; color: var(--stamp-dark); letter-spacing: -0.02em; }
  .index-card .ic-titre {
    font-family: var(--display); font-weight: 600; font-size: 14.5px; margin: 8px 0 4px; line-height: 1.3;
    display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
  }
  .index-card .ic-emp { font-size: 12.5px; color: var(--ink-soft); }

  /* Graphiques */
  #erreurs-rapport {
    border: 1px solid #F5C2BE; background: var(--red-soft);
    border-radius: var(--r-md); padding: 16px 20px; margin-bottom: 28px;
  }
  #erreurs-rapport .err-ligne { font-size: 13px; color: var(--red); margin: 3px 0; }
  #erreurs-rapport .err-ligne b { font-weight: 600; }

  .marche-cles { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; }
  @media (max-width: 820px) { .marche-cles { grid-template-columns: repeat(2, 1fr); } }
  .marche-cle {
    background: var(--paper-raised); border: 1px solid var(--line); border-radius: var(--r-lg);
    padding: 18px 20px; box-shadow: var(--shadow-sm);
  }
  .marche-cle .v { font-family: var(--display); font-size: 32px; font-weight: 700; line-height: 1; letter-spacing: -0.02em; }
  .marche-cle .l { font-size: 12.5px; color: var(--ink-soft); margin-top: 8px; }
  .marche-cle .d { font-size: 12.5px; color: var(--ink-faint); margin-top: 3px; }

  .mois-ligne { display: flex; align-items: center; gap: 12px; margin-bottom: 9px; }
  .mois-lab { font-size: 12.5px; width: 66px; flex-shrink: 0; color: var(--ink-soft); }
  .mois-piste { display: block; flex: 1; height: 10px; background: var(--piste); border-radius: var(--r-sm); overflow: hidden; }
  /* La largeur est posee une fois au rendu, l'animation passe par transform :
     animer width relance le calcul de mise en page a chaque image. */
  /* Ces barres sont des <span> : sans display block, leur largeur est ignoree. */
  .mois-barre { display: block; height: 100%; background: var(--stamp); border-radius: var(--r-sm); }
  .mois-val { font-family: var(--mono); font-size: 12.5px; font-weight: 600; width: 74px; text-align: right; flex-shrink: 0; font-variant-numeric: tabular-nums; }
  .mois-vol { font-size: 11.5px; color: var(--ink-faint); width: 46px; text-align: right; flex-shrink: 0; }

  .ecart-ligne { display: flex; align-items: center; gap: 10px; margin-bottom: 8px; }
  .ecart-mot { font-size: 13px; font-weight: 500; width: 132px; flex-shrink: 0; }
  .ecart-piste { display: block; flex: 1; height: 10px; background: var(--piste); border-radius: var(--r-sm); overflow: hidden; }
  .ecart-barre { display: block; height: 100%; background: #E08A00; border-radius: var(--r-sm); }
  .ecart-val { font-family: var(--mono); font-size: 11.5px; color: var(--ink-faint); width: 62px; text-align: right; flex-shrink: 0; font-variant-numeric: tabular-nums; }

  .charts-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 32px 40px; }
  .charts-grid .large { grid-column: 1 / -1; }
  @media (max-width: 820px) { .charts-grid { grid-template-columns: minmax(0, 1fr); } }
  .bar-row { display: flex; align-items: center; gap: 12px; margin-bottom: 11px; font-size: 12.5px; }
  .bar-label { width: 72px; color: var(--ink-soft); flex-shrink: 0; }
  .bar-track { flex: 1; height: 10px; background: var(--piste); border-radius: var(--r-sm); overflow: hidden; }
  .bar-fill { height: 100%; border-radius: var(--r-sm); }
  .bar-count { font-family: var(--mono); font-weight: 600; width: 32px; text-align: right; flex-shrink: 0; font-variant-numeric: tabular-nums; }

  .timeline-chart { display: flex; align-items: flex-end; gap: clamp(1px, 0.3vw, 4px); height: 150px; margin-bottom: 24px; border-bottom: 1px solid var(--line); }
  .timeline-col { flex: 1 1 0; min-width: 0; position: relative; display: flex; align-items: flex-end; justify-content: center; height: 100%; }
  .timeline-bar { width: 100%; max-width: 28px; min-height: 2px; background: var(--stamp); border-radius: 3px 3px 0 0; }
  .timeline-lbl { position: absolute; top: calc(100% + 6px); left: 0; font-size: 12px; line-height: 1; color: var(--ink-faint); white-space: nowrap; }
  .timeline-col:hover .timeline-bar { background: var(--stamp-dark); }

  .employeur-row { display: flex; align-items: center; gap: 12px; margin-bottom: 11px; font-size: 12.5px; }
  .employeur-name { width: 190px; flex-shrink: 0; color: var(--ink-soft); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .employeur-track { flex: 1; height: 10px; background: var(--piste); border-radius: var(--r-sm); overflow: hidden; }
  .employeur-fill { height: 100%; background: var(--stamp); border-radius: var(--r-sm); }
  .employeur-count { font-family: var(--mono); font-weight: 600; width: 26px; text-align: right; font-variant-numeric: tabular-nums; }

  /* Filtres */
  .filters-bar {
    display: flex; flex-wrap: wrap; gap: 18px; align-items: flex-end;
    background: var(--paper-raised); border: 1px solid var(--line); border-radius: var(--r-lg);
    padding: 18px 20px; box-shadow: var(--shadow-sm);
  }
  .search-field {
    flex: 1; min-width: 240px; display: flex; align-items: center; gap: 9px;
    background: var(--paper-raised); border: 1px solid var(--line-strong);
    border-radius: var(--r-md); padding: 10px 14px;
    transition: border-color var(--ease) .18s, box-shadow var(--ease) .18s;
  }
  .search-field:focus-within { border-color: var(--stamp); box-shadow: var(--halo); }
  .search-field svg { color: var(--ink-faint); flex-shrink: 0; }
  .search-field input { flex: 1; border: none; background: none; font-family: var(--body); font-size: 14.5px; color: var(--ink); outline: none; }

  .tab-filter { display: flex; gap: 6px; flex-wrap: wrap; }
  .tab-filter button {
    background: var(--soft); border: 1px solid transparent; border-radius: var(--r-pill);
    font-family: var(--body); font-size: 13px; font-weight: 500; color: var(--ink-soft);
    padding: 8px 15px; cursor: pointer;
    transition: background var(--ease) .18s, color var(--ease) .18s;
  }
  .tab-filter button.active { background: var(--accent-soft); color: var(--stamp-dark); font-weight: 600; }
  .tab-filter button:hover:not(.active) { background: var(--piste); color: var(--ink); }

  .range-field { display: flex; flex-direction: column; gap: 7px; min-width: 210px; }
  .range-field label { font-size: 12.5px; color: var(--ink-soft); }
  .range-field label strong { color: var(--stamp-dark); font-weight: 600; }
  .range-field input[type="range"] { accent-color: var(--stamp); width: 100%; }
  .date-field { display: flex; flex-direction: column; gap: 7px; }
  .date-field label { font-size: 12.5px; color: var(--ink-soft); }
  .date-field-inputs { display: flex; align-items: center; gap: 6px; }
  .date-field-inputs input {
    font-family: var(--body); font-size: 13px; border: 1px solid var(--line-strong);
    background: var(--paper-raised); padding: 8px 10px; border-radius: var(--r-sm); color: var(--ink);
  }
  .date-field-inputs input:focus { outline: none; border-color: var(--stamp); box-shadow: var(--halo); }
  .filter-count-tag { font-size: 13px; color: var(--ink-soft); margin-left: auto; }
  .filter-count-tag strong { color: var(--ink); font-weight: 600; }

  /* Tableau */
  .table-carte {
    background: var(--paper-raised); border: 1px solid var(--line);
    border-radius: var(--r-lg); box-shadow: var(--shadow-sm); overflow: hidden; margin-top: 18px;
  }
  table { width: 100%; border-collapse: collapse; font-size: 13.5px; }
  thead th {
    text-align: left; font-size: 12px; font-weight: 600; color: var(--ink-soft);
    padding: 14px 16px; background: var(--soft); border-bottom: 1px solid var(--line);
    cursor: pointer; white-space: nowrap; transition: color var(--ease) .18s;
  }
  thead th:hover { color: var(--stamp-dark); }
  tbody tr { border-bottom: 1px solid var(--line); cursor: pointer; transition: background var(--ease) .15s; }
  tbody tr:last-child { border-bottom: none; }
  tbody tr:hover { background: var(--accent-soft); }
  tbody td { padding: 13px 16px; vertical-align: middle; }
  .cell-nom { max-width: 300px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; }
  .cell-lieu { color: var(--ink-soft); max-width: 170px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tag-source {
    display: inline-block; white-space: nowrap; font-size: 12px; padding: 3px 10px; background: var(--soft);
    border-radius: var(--r-pill); color: var(--ink-soft);
  }
  .score-cell { font-family: var(--mono); font-weight: 600; font-variant-numeric: tabular-nums; }
  .pill { font-size: 12px; font-weight: 500; padding: 3px 10px; border-radius: var(--r-pill); display: inline-block; max-width: 190px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; vertical-align: middle; }
  .pill.envoyee { background: var(--green-soft); color: var(--green); }
  .pill.non-compatible { background: var(--soft); color: var(--ink-soft); }
  .pill.echec { background: var(--red-soft); color: var(--red); }
  .pill.plafond { background: var(--amber-soft); color: var(--amber); }

  .table-plus {
    display: flex; align-items: center; gap: 14px; flex-wrap: wrap;
    padding: 16px; border-top: 1px solid var(--line); background: var(--soft);
  }
  .table-plus button {
    background: var(--stamp); color: #fff; border: none; border-radius: var(--r-pill);
    padding: 9px 18px; font-family: var(--body); font-size: 13.5px; font-weight: 600; cursor: pointer;
    transition: background var(--ease) .18s;
  }
  .table-plus button:hover { background: var(--stamp-dark); }
  .table-plus-info { font-size: 12.5px; color: var(--ink-soft); }

  footer { text-align: center; padding: 44px 0 64px; font-size: 12.5px; color: var(--ink-faint); }

  /* Modale */
  .modal-overlay { position: fixed; inset: 0; background: rgba(18,24,40,.42); display: none; align-items: flex-start; justify-content: center; padding: 6vh 20px; z-index: 100; overflow-y: auto; }
  .modal-overlay.open { display: flex; }
  .modal {
    background: var(--paper-raised); border: 1px solid var(--line); border-radius: 20px;
    max-width: 660px; width: 100%; padding: 32px 36px; position: relative;
    box-shadow: var(--shadow-lg); animation: pageIn 0.2s var(--ease);
  }
  @keyframes pageIn { from { opacity: 0; transform: scale(.98); } to { opacity: 1; transform: scale(1); } }
  .modal-close {
    position: absolute; top: 18px; right: 18px; background: var(--soft); border: none; border-radius: 50%;
    width: 32px; height: 32px; display: flex; align-items: center; justify-content: center;
    cursor: pointer; color: var(--ink-soft); transition: background var(--ease) .18s;
  }
  .modal-close:hover { background: var(--piste); color: var(--ink); }
  .modal h3 { font-family: var(--display); font-weight: 600; font-size: 22px; margin: 0 0 4px; padding-right: 34px; letter-spacing: -0.02em; }
  .modal-employeur { color: var(--ink-soft); font-size: 13.5px; font-weight: 500; margin-bottom: 18px; }
  .modal-meta {
    display: flex; gap: 16px; flex-wrap: wrap; font-size: 12.5px; color: var(--ink-soft);
    margin-bottom: 20px; padding-bottom: 16px; border-bottom: 1px solid var(--line);
  }
  .modal-meta span { display: flex; align-items: center; gap: 5px; }
  .modal-section { margin-bottom: 20px; }
  .modal-section h4 { font-size: 13px; font-weight: 600; color: var(--ink); margin: 0 0 8px; }
  .modal-section p { margin: 0; white-space: pre-line; font-size: 14px; line-height: 1.6; }
  .modal-link { color: var(--stamp-dark); text-decoration: none; font-size: 13px; display: inline-flex; align-items: center; gap: 6px; font-weight: 500; }
  .modal-link:hover { text-decoration: underline; }

  ::-webkit-scrollbar { width: 10px; height: 10px; }
  ::-webkit-scrollbar-track { background: transparent; }
  ::-webkit-scrollbar-thumb { background: var(--line-strong); border-radius: 5px; }
  ::-webkit-scrollbar-thumb:hover { background: var(--ink-faint); }
`;

// ============================================================
// --- JS ---
// ============================================================
const JS = `
function scoreCouleur(score) {
  if (score === null || isNaN(score)) return 'var(--ink-faint)';
  // Memes seuils que le cachet de « Mes candidatures ».
  if (score >= 85) return 'var(--green)';
  if (score >= 70) return 'var(--amber)';
  return 'var(--ink-soft)';
}
// La couleur suit le meme classement que le filtre de statut.
function statutClasse(statut) {
  return { 'Envoyée': 'envoyee', 'À la main': 'plafond', 'Échec': 'echec' }[statut] || 'non-compatible';
}

// --- Cadrans : demi-cercle rempli, valeur au centre ---
function dessinerCadran(id, valeur, suffixe) {
  const el = document.getElementById(id);
  const cx = 90, cy = 85, r = 68;

  // Les graduations et l'aiguille faisaient cadran d'instrument. Un arc epais
  // avec la valeur au centre se lit d'un coup d'oeil et vieillit mieux.
  el.innerHTML = \`
    <svg width="180" height="100" viewBox="0 0 180 100" role="img" aria-label="\${valeur}\${suffixe}">
      <path d="M \${cx - r} \${cy} A \${r} \${r} 0 0 1 \${cx + r} \${cy}" fill="none" stroke="#E3E9F4" stroke-width="12" stroke-linecap="round"/>
      <path id="\${id}-arc" d="M \${cx - r} \${cy} A \${r} \${r} 0 0 1 \${cx + r} \${cy}" fill="none" stroke="#0071E3" stroke-width="12" stroke-linecap="round"
        stroke-dasharray="\${Math.PI * r}" stroke-dashoffset="\${Math.PI * r}"/>
      <text x="\${cx}" y="\${cy - 6}" text-anchor="middle"
        font-family="Inter, -apple-system, 'Segoe UI', system-ui, sans-serif"
        font-size="30" font-weight="700" fill="#1D1D1F" letter-spacing="-0.5">\${valeur}\${suffixe}</text>
    </svg>
  \`;
  requestAnimationFrame(() => {
    setTimeout(() => {
      const arc = document.getElementById(id + '-arc');
      const arcLength = Math.PI * r;
      arc.style.transition = 'stroke-dashoffset 1.3s cubic-bezier(.25,.1,.25,1)';
      arc.style.strokeDashoffset = arcLength - (valeur / 100) * arcLength;
    }, 100);
  });
}

// --- Filmstrip : les meilleures offres en fiches ---
function renderFilmstrip() {
  const top = OFFRES.filter((o) => o.score !== null).sort((a, b) => b.score - a.score).slice(0, 12);
  document.getElementById('filmstrip').innerHTML = top.map((o) => \`
    <div class="index-card" data-idx="\${OFFRES.indexOf(o)}">
      <div class="ic-score">\${o.score}%</div>
      <div class="ic-titre">\${ech(o.nom || 'Offre')}</div>
      <div class="ic-emp">\${ech((o.Employeur && o.Employeur !== 'Null') ? o.Employeur : o.Source)}</div>
    </div>
  \`).join('');
  document.querySelectorAll('.index-card').forEach((card) => {
    card.addEventListener('click', () => ouvrirModal(OFFRES[Number(card.dataset.idx)]));
  });
}

function renderBandes() {
  const el = document.getElementById('chart-bandes');
  const max = Math.max.apply(null, STATS.bandes.map((b) => b.count)) || 1;
  el.innerHTML = STATS.bandes.map((b) => \`
    <div class="bar-row">
      <span class="bar-label" title="\${b.libelle || ''}">\${b.label}</span>
      <div class="bar-track"><div class="bar-fill" style="width:\${b.count / max * 100}%;background:\${b.couleur}"></div></div>
      <span class="bar-count">\${b.count}</span>
    </div>
  \`).join('');
}

function renderTimeline() {
  const el = document.getElementById('chart-timeline');
  if (!STATS.timeline.length) { el.innerHTML = '<p style="color:var(--ink-faint);font-size:13px;">Pas assez de données.</p>'; return; }
  const max = Math.max.apply(null, STATS.timeline.map((t) => t.count)) || 1;
  // Huit dates au plus sous l'axe : au-dela elles se chevauchaient et elargissaient la page.
  const pas = Math.ceil(STATS.timeline.length / 8);
  el.innerHTML = STATS.timeline.map((t, i) => \`
    <div class="timeline-col">
      <div class="timeline-bar" style="height:\${t.count / max * 100}%" title="\${t.label} : \${t.count}"></div>
      \${i % pas ? '' : '<span class="timeline-lbl">' + t.label + '</span>'}
    </div>
  \`).join('');
}

function renderSourceEtTjm() {
  const elSource = document.getElementById('chart-source');
  const entries = Object.entries(STATS.parSource).sort((a, b) => b[1] - a[1]);
  const maxS = Math.max.apply(null, entries.map((e) => e[1])) || 1;
  elSource.innerHTML = entries.map((e) => \`
    <div class="employeur-row">
      <span class="employeur-name">\${ech(e[0])}</span>
      <div class="employeur-track"><div class="employeur-fill" style="width:\${e[1] / maxS * 100}%"></div></div>
      <span class="employeur-count">\${e[1]}</span>
    </div>
  \`).join('');

  const elTjm = document.getElementById('chart-tjm');
  const maxT = Math.max.apply(null, STATS.tjmBuckets.map((b) => b.count)) || 1;
  elTjm.innerHTML = STATS.tjmBuckets.map((b) => \`
    <div class="bar-row">
      <span class="bar-label">\${b.label}</span>
      <div class="bar-track"><div class="bar-fill" style="width:\${b.count / maxT * 100}%;background:#0071E3"></div></div>
      <span class="bar-count">\${b.count}</span>
    </div>
  \`).join('');

  requestAnimationFrame(() => {
  });
}

function renderEmployeurs() {
  const el = document.getElementById('chart-employeurs');
  if (!STATS.topEmployeurs.length) { el.innerHTML = '<p style="color:var(--ink-faint);font-size:13px;">Aucune donnée.</p>'; return; }
  const max = Math.max.apply(null, STATS.topEmployeurs.map((e) => e[1])) || 1;
  el.innerHTML = STATS.topEmployeurs.map((e) => \`
    <div class="employeur-row">
      <span class="employeur-name" title="\${ech(e[0])}">\${ech(e[0])}</span>
      <div class="employeur-track"><div class="employeur-fill" style="width:\${e[1] / max * 100}%"></div></div>
      <span class="employeur-count">\${e[1]}</span>
    </div>
  \`).join('');
}

// --- Filtres ---
let filtreSource = '';
let filtreStatut = '';
let triColonne = 'score';
let triSens = -1;

function remplirTabsSource() {
  const container = document.getElementById('tab-source');
  const sources = Array.from(new Set(OFFRES.map((o) => o.Source))).sort();
  sources.forEach((s) => {
    const btn = document.createElement('button');
    btn.textContent = s; btn.dataset.value = s;
    btn.addEventListener('click', () => {
      document.querySelectorAll('#tab-source button').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      filtreSource = s;
      rafraichirTable();
    });
    container.appendChild(btn);
  });
}

function offresFiltrees() {
  const recherche = document.getElementById('f-recherche').value.trim().toLowerCase();
  const scoreMin = Number(document.getElementById('f-score').value);
  const tjmMin = Number(document.getElementById('f-tjm').value);
  const dateDebut = document.getElementById('f-date-debut').value;
  const dateFin = document.getElementById('f-date-fin').value;

  return OFFRES.filter((o) => {
    if (filtreSource && o.Source !== filtreSource) return false;
    if (filtreStatut && o.statut !== filtreStatut) return false;
    if (scoreMin > 0 && (o.score === null || o.score < scoreMin)) return false;
    if (tjmMin > 0 && (o.tjmMoyen == null || o.tjmMoyen < tjmMin)) return false;
    if (dateDebut && (!o.dateJour || o.dateJour < dateDebut)) return false;
    if (dateFin && (!o.dateJour || o.dateJour > dateFin)) return false;
    if (recherche) {
      const texte = (o.nom + ' ' + o.Employeur + ' ' + o.lieu).toLowerCase();
      if (!texte.includes(recherche)) return false;
    }
    return true;
  }).sort((a, b) => {
    let va = a[triColonne], vb = b[triColonne];
    if (triColonne === 'score') { va = va === null ? -1 : va; vb = vb === null ? -1 : vb; }
    else { va = (va || '').toString().toLowerCase(); vb = (vb || '').toString().toLowerCase(); }
    if (va < vb) return -1 * triSens;
    if (va > vb) return 1 * triSens;
    return 0;
  });
}

function renderMarche() {
  const m = STATS.marche;
  if (!m) return;

  // Chiffres clés
  const euro = (v) => v === null || v === undefined ? '-' : Math.round(v) + '€';
  const cles = [
    { v: euro(m.tjmMedian), l: 'TJM médian',
      d: m.tjmEchantillon ? 'sur ' + m.tjmEchantillon + ' offres chiffrées' : 'aucune offre chiffrée' },
    { v: m.tjmMin !== null ? euro(m.tjmMin) + ' à ' + euro(m.tjmMax) : '-', l: 'Fourchette', d: 'du minimum au maximum observé' },
    { v: m.partPertinente + '%', l: 'Offres pertinentes', d: 'scorent 70 ou plus' },
    { v: (m.topLieux[0] ? m.topLieux[0].lieu : '-'), l: 'Premier bassin',
      d: m.topLieux[0] ? m.topLieux[0].count + ' offres' : '' },
  ];
  document.getElementById('marche-cles').innerHTML = cles.map((c) =>
    '<div class="marche-cle"><div class="v">' + ech(c.v) + '</div><div class="l">' + c.l + '</div><div class="d">' + ech(c.d) + '</div></div>'
  ).join('');

  // TJM par mois
  const elMois = document.getElementById('chart-tjm-mois');
  if (m.tjmParMois.length) {
    const max = Math.max(...m.tjmParMois.map((x) => x.median || 0)) || 1;
    elMois.innerHTML = m.tjmParMois.map((x) =>
      '<div class="mois-ligne">' +
        '<span class="mois-lab">' + x.label + '</span>' +
        '<span class="mois-piste"><span class="mois-barre" style="width:' + Math.round((x.median / max) * 100) + '%"></span></span>' +
        '<span class="mois-val">' + (x.median ? x.median + '€' : '-') + '</span>' +
        '<span class="mois-vol">' + x.volume + ' off.</span>' +
      '</div>').join('');
  } else elMois.innerHTML = '<p style="color:var(--ink-faint);font-size:13px;">Pas assez d’offres chiffrées pour tracer une évolution.</p>';

  // TJM par tranche de score
  const elScore = document.getElementById('chart-tjm-score');
  const avecVol = m.tjmParScore.filter((x) => x.volume > 0);
  if (avecVol.length) {
    const max = Math.max(...avecVol.map((x) => x.median || 0)) || 1;
    elScore.innerHTML = avecVol.map((x) =>
      '<div class="mois-ligne">' +
        '<span class="mois-lab" style="width:86px">' + x.label.replace('Score ', '') + '</span>' +
        '<span class="mois-piste"><span class="mois-barre" style="width:' + Math.round((x.median / max) * 100) + '%"></span></span>' +
        '<span class="mois-val">' + (x.median ? x.median + '€' : '-') + '</span>' +
        '<span class="mois-vol">' + x.volume + ' off.</span>' +
      '</div>').join('');
  } else elScore.innerHTML = '<p style="color:var(--ink-faint);font-size:13px;">Aucune offre chiffrée à croiser avec les scores.</p>';

  // Écarts de compétences
  const elEc = document.getElementById('chart-ecarts');
  if (m.ecarts.length) {
    const max = Math.max(...m.ecarts.map((e) => e.ecart)) || 1;
    elEc.innerHTML = m.ecarts.map((e) =>
      '<div class="ecart-ligne">' +
        '<span class="ecart-mot">' + ech(e.mot) + '</span>' +
        '<span class="ecart-piste"><span class="ecart-barre" style="width:' + Math.round((e.ecart / max) * 100) + '%"></span></span>' +
        '<span class="ecart-val">' + e.occurrences + ' offres</span>' +
      '</div>').join('');
  } else elEc.innerHTML = '<p style="color:var(--ink-faint);font-size:13px;">Pas encore assez d’offres pour dégager un écart net.</p>';

  // Lieux
  const elLieux = document.getElementById('chart-lieux');
  if (m.topLieux.length) {
    const max = m.topLieux[0].count || 1;
    elLieux.innerHTML = m.topLieux.map((l) =>
      '<div class="ecart-ligne">' +
        '<span class="ecart-mot">' + ech(l.lieu) + '</span>' +
        '<span class="ecart-piste"><span class="ecart-barre" style="background:var(--stamp);width:' + Math.round((l.count / max) * 100) + '%"></span></span>' +
        '<span class="ecart-val">' + l.count + '</span>' +
      '</div>').join('');
  } else elLieux.innerHTML = '<p style="color:var(--ink-faint);font-size:13px;">Aucun lieu renseigné.</p>';

  requestAnimationFrame(() => {
  });
}

// Rendre les 1300 lignes d'un coup bloquait le fil principal plusieurs
// secondes : la page restait figee et aucune animation ne demarrait. On
// n'affiche qu'une tranche, avec un bouton pour la suite.
const PAR_PAGE = 100;
let lignesAffichees = PAR_PAGE;

function renderTable() {
  const filtered = offresFiltrees();
  document.getElementById('filter-count').innerHTML = '<strong>' + filtered.length + '</strong> / ' + OFFRES.length + ' offres';
  const tbody = document.getElementById('table-body');
  const visibles = filtered.slice(0, lignesAffichees);
  tbody.innerHTML = visibles.map((o) => {
    const scoreVal = o.score === null ? '-' : o.score + '%';
    const coul = scoreCouleur(o.score);
    const cls = statutClasse(o.statut);
    return \`<tr data-idx="\${OFFRES.indexOf(o)}">
      <td><span class="tag-source">\${ech(o.Source || '-')}</span></td>
      <td class="cell-nom" title="\${ech(o.nom)}">\${ech(o.nom || '-')}</td>
      <td>\${ech((o.Employeur && o.Employeur !== 'Null') ? o.Employeur : '-')}</td>
      <td class="cell-lieu" title="\${ech(o.lieu)}">\${ech(o.lieu || '-')}</td>
      <td class="score-cell" style="color:\${coul}">\${scoreVal}</td>
      <td><span class="pill \${cls}" title="\${ech(o.candidature)}">\${ech(o.candidature || '-')}</span></td>
    </tr>\`;
  }).join('');
  tbody.querySelectorAll('tr').forEach((tr) => {
    tr.addEventListener('click', () => ouvrirModal(OFFRES[Number(tr.dataset.idx)]));
  });

  const pied = document.getElementById('table-plus');
  const reste = filtered.length - visibles.length;
  if (reste > 0) {
    pied.hidden = false;
    pied.innerHTML = '<button type="button" id="btn-plus">Afficher '
      + Math.min(PAR_PAGE, reste) + ' offres de plus</button>'
      + '<span class="table-plus-info">' + visibles.length + ' sur ' + filtered.length + ' affichées</span>';
    document.getElementById('btn-plus').addEventListener('click', () => {
      lignesAffichees += PAR_PAGE;
      renderTable();
    });
  } else {
    pied.hidden = true;
    pied.innerHTML = '';
  }
}

// Changer de filtre ou de tri repart du debut de la liste.
function rafraichirTable() { lignesAffichees = PAR_PAGE; renderTable(); }

// Les textes viennent des annonces : jamais inseres sans etre neutralises.
function ech(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
}
function lienSur(u) { return /^https?:\\/\\//i.test(String(u || '').trim()) ? ech(String(u).trim()) : ''; }

function ouvrirModal(o) {
  const contenu = document.getElementById('modal-content');
  const scoreVal = o.score === null ? '-' : o.score + '%';
  contenu.innerHTML =
    '<h3>' + ech(o.nom || 'Offre') + '</h3>' +
    '<div class="modal-employeur">' + ech((o.Employeur && o.Employeur !== 'Null') ? o.Employeur : 'Employeur non précisé') + '</div>' +
    '<div class="modal-meta">' +
      '<span>${ICON_PIN} ' + ech(o.lieu || '-') + '</span>' +
      '<span>${ICON_CLOCK} ' + ech(o.duree || '-') + '</span>' +
      (o.TJM ? '<span>€ ' + ech(o.TJM) + '</span>' : '') +
      '<span style="color:' + scoreCouleur(o.score) + '">● ' + scoreVal + '</span>' +
    '</div>' +
    (o.justification ? '<div class="modal-section"><h4>Justification</h4><p>' + ech(o.justification) + '</p></div>' : '') +
    (o.lettre_motivation ? '<div class="modal-section"><h4>Lettre de motivation</h4><p>' + ech(o.lettre_motivation) + '</p></div>' : '') +
    (lienSur(o['Lien offre']) ? '<a class="modal-link" href="' + lienSur(o['Lien offre']) + '" target="_blank" rel="noopener">${ICON_LINK} Voir l\\'annonce originale</a>' : '');
  document.getElementById('modal-overlay').classList.add('open');
}

document.getElementById('modal-close').addEventListener('click', () => document.getElementById('modal-overlay').classList.remove('open'));
document.getElementById('modal-overlay').addEventListener('click', (e) => { if (e.target.id === 'modal-overlay') e.target.classList.remove('open'); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') document.getElementById('modal-overlay').classList.remove('open'); });

document.getElementById('f-recherche').addEventListener('input', rafraichirTable);
document.getElementById('f-score').addEventListener('input', function() { document.getElementById('f-score-val').textContent = this.value; rafraichirTable(); });
document.getElementById('f-tjm').addEventListener('input', function() { document.getElementById('f-tjm-val').textContent = this.value; rafraichirTable(); });
document.getElementById('f-date-debut').addEventListener('change', rafraichirTable);
document.getElementById('f-date-fin').addEventListener('change', rafraichirTable);

document.getElementById('tab-statut').querySelectorAll('button').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#tab-statut button').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    filtreStatut = btn.dataset.value;
    rafraichirTable();
  });
});

document.querySelectorAll('th[data-sort]').forEach((th) => {
  th.addEventListener('click', () => {
    const col = th.dataset.sort;
    if (triColonne === col) triSens *= -1; else { triColonne = col; triSens = -1; }
    rafraichirTable();
  });
});

// Chaque bloc est rendu isolement : si l'un echoue, les autres restent affiches
// et le rapport indique lui-meme ce qui n'a pas pu etre calcule.
function rendre(nom, fn) {
  try { fn(); }
  catch (e) {
    console.error('[rapport] bloc "' + nom + '" en echec :', e);
    const zone = document.getElementById('erreurs-rapport');
    if (zone) {
      zone.style.display = 'block';
      zone.innerHTML += '<div class="err-ligne"><b>' + nom + '</b> : ' + (e && e.message ? e.message : e) + '</div>';
    }
  }
}

rendre('Onglets sources', remplirTabsSource);
rendre('Cadran score moyen', function () { dessinerCadran('dial-score', STATS.scoreMoyen, '%'); });
rendre('Cadran conversion', function () { dessinerCadran('dial-conversion', STATS.tauxConversion, '%'); });
rendre('Meilleures pistes', renderFilmstrip);
rendre('Repartition par score', renderBandes);
rendre('Activite par jour', renderTimeline);
rendre('Sources et TJM', renderSourceEtTjm);
rendre('Top employeurs', renderEmployeurs);
rendre('Analyse de marche', renderMarche);
rendre('Registre', renderTable);
`;

// ============================================================
// --- HTML ---
// ============================================================
function buildHtml(dataJson, statsJson, dateGeneration) {
  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>APOST : Dossier de recherche</title>
<style>${CSS}</style>
</head>
<body>

<div class="wrap">
  <div class="masthead">
    <div class="masthead-row">
      <div>
        <h1 class="masthead-title">Dossier de recherche</h1>
        <div class="masthead-sub">Toutes tes candidatures, toutes plateformes</div>
      </div>
      <div class="stamp-badge">${ICON_STAMP} Confidentiel</div>
    </div>
    <div class="masthead-meta">
      <span>Généré le ${dateGeneration}</span>
      <span>Réf. APOST-${new Date().getFullYear()}</span>
      <span>Moteur v2.1</span>
    </div>
  </div>

  <div id="erreurs-rapport" style="display:none"></div>

  <section>
    <h2 class="section-label">Indicateurs clés</h2>
    <div class="dials">
      <div class="dial-card"><div id="dial-score"></div><div class="dial-label">Score moyen</div></div>
      <div class="dial-card"><div id="dial-conversion"></div><div class="dial-label">Taux de conversion</div></div>
      <div class="stat-strip">
        <div class="stat-cell"><div class="num">${offres.length}</div><div class="lbl">Offres analysées</div></div>
        <div class="stat-cell"><div class="num">${eligibles75}</div><div class="lbl">Éligibles ≥75%</div></div>
        <div class="stat-cell stamp"><div class="num">${candidaturesEnvoyees}</div><div class="lbl">Candidatures envoyées</div></div>
      </div>
    </div>
  </section>

  <section>
    <h2 class="section-label">Meilleures pistes</h2>
    <div class="filmstrip" id="filmstrip"></div>
  </section>

  <section>
    <h2 class="section-label">Analyse</h2>
    <div class="charts-grid">
      <div><h3 class="section-title">Répartition par score</h3><div id="chart-bandes"></div></div>
      <div><h3 class="section-title">Répartition par source</h3><div id="chart-source"></div></div>
      <div class="large"><h3 class="section-title">Activité par jour</h3><div class="timeline-chart" id="chart-timeline"></div></div>
      <div><h3 class="section-title">Distribution des TJM</h3><div id="chart-tjm"></div></div>
      <div><h3 class="section-title">Top employeurs ciblés</h3><div id="chart-employeurs"></div></div>
    </div>
  </section>

  <section>
    <h2 class="section-label">Mon marché</h2>
    <p style="color:var(--ink-soft);font-size:14px;margin:-10px 0 20px;max-width:72ch;">
      Ce que ces ${offres.length} offres disent du marché réel pour ton profil : ce qu'il paie,
      où il se trouve, et ce qui te manque pour viser plus haut.
    </p>
    <div class="marche-cles" id="marche-cles"></div>
    <div class="charts-grid" style="margin-top:28px;">
      <div>
        <h3 class="section-title">TJM médian, mois par mois</h3>
        <div id="chart-tjm-mois"></div>
      </div>
      <div>
        <h3 class="section-title">Le TJM suit-il ton score ?</h3>
        <div id="chart-tjm-score"></div>
      </div>
    </div>
    <div class="charts-grid" style="margin-top:28px;">
      <div>
        <h3 class="section-title">Ce qui te manque</h3>
        <p style="color:var(--ink-soft);font-size:13px;margin:-6px 0 12px;">
          Termes fréquents dans les offres où tu scores mal, et rares dans celles où tu scores bien.
        </p>
        <div id="chart-ecarts"></div>
      </div>
      <div>
        <h3 class="section-title">Où sont les offres</h3>
        <div id="chart-lieux"></div>
      </div>
    </div>
  </section>

  <section>
    <h2 class="section-label">Registre complet</h2>
    <div class="filters-bar" style="margin-bottom:20px;">
      <div class="search-field">${ICON_SEARCH}<input id="f-recherche" type="text" placeholder="Rechercher un titre, un employeur, un lieu..."></div>
      <div class="tab-filter" id="tab-source"><button class="active" data-value="">Toutes sources</button></div>
    </div>
    <div class="filters-bar" style="margin-bottom:24px;">
      <div class="tab-filter" id="tab-statut">
        <button class="active" data-value="">Tous statuts</button>
        <button data-value="Envoyée">Envoyée</button>
        <button data-value="À la main">À la main</button>
        <button data-value="Non compatible">Non retenue</button>
        <button data-value="Échec">Échec</button>
      </div>
      <div class="range-field"><label>Score minimum <strong id="f-score-val">0</strong>%</label><input id="f-score" type="range" min="0" max="100" value="0" step="5"></div>
      <div class="range-field"><label>TJM min. <strong id="f-tjm-val">0</strong>€/j</label><input id="f-tjm" type="range" min="0" max="1000" value="0" step="50"></div>
      <div class="date-field">
        <label>Période</label>
        <div class="date-field-inputs"><input id="f-date-debut" type="date"><span>→</span><input id="f-date-fin" type="date"></div>
      </div>
      <div class="filter-count-tag" id="filter-count"></div>
    </div>
    <div class="table-carte" style="overflow-x:auto;">
      <table id="table-offres">
        <thead><tr>
          <th data-sort="Source">Source</th><th data-sort="nom">Offre</th><th data-sort="Employeur">Employeur</th>
          <th data-sort="lieu">Lieu</th><th data-sort="score">Score</th><th data-sort="candidature">Statut</th>
        </tr></thead>
        <tbody id="table-body"></tbody>
      </table>
      <div id="table-plus" class="table-plus" hidden></div>
    </div>
  </section>

  <footer>Rapport généré automatiquement par APOST : usage strictement personnel</footer>
</div>

<div id="modal-overlay" class="modal-overlay">
  <div class="modal">
    <button class="modal-close" id="modal-close">${ICON_CLOSE}</button>
    <div id="modal-content"></div>
  </div>
</div>

<script>
const OFFRES = ${dataJson};
const STATS = ${statsJson};
${JS}
</script>
</body>
</html>`;
}

fs.writeFileSync(OUTPUT_PATH, buildHtml(dataJson, statsJson, dateGeneration), 'utf-8');
logOk(`Rapport généré : ${OUTPUT_PATH}`);
