// ─────────────────────────────────────────────────────────────────────────────
//  Lance un script APOST et enregistre un resume de ce qu'il a fait.
//  Compare Suivi.csv avant / apres : aucune modification des scripts n'est
//  necessaire, le decompte est mesure et non declare.
//
//  Usage : node executer-avec-resume.js <cle_du_script>
// ─────────────────────────────────────────────────────────────────────────────
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const { analyserCsv } = require('../config/csv');
const etats = require('../config/etats');
const { prevenir } = require('../config/prevenir');

const ROOT = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(ROOT, 'config', 'config.json');

const SCRIPTS = {
  freework: 'Apost_Freework.js', linkedin: 'Apost_Linkedin.js', indeed: 'Apost_Indeed.js',
  wttj: 'Apost_WTTJ.js', francetravail: 'Apost_FranceTravail.js', lasecu: 'Apost_LaSecuRecrute.js',
  lehibou: 'Apost_LeHibou.js', hellowork: 'Apost_HelloWork.js',
  apec: 'Apost_Apec.js', kicklox: 'Apost_Kicklox.js', lesjeudis: 'Apost_LesJeudis.js',
  meteojob: 'Apost_Meteojob.js',
  freelancecom: 'Apost_FreelanceCom.js', servicepublic: 'Apost_ServicePublic.js',
  reponses: 'Apost_Reponses.js', rapport: 'Generation_CR.js',
};

const cle = process.argv[2];
if (!SCRIPTS[cle]) {
  console.error('Script inconnu : ' + cle);
  console.error('Attendu : ' + Object.keys(SCRIPTS).join(', '));
  process.exit(1);
}

let CSV_PATH = path.join(ROOT, 'output', 'Suivi.csv');
try {
  const cfg = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'));
  if (cfg.fichiers && cfg.fichiers.csv) CSV_PATH = path.join(ROOT, cfg.fichiers.csv);
} catch (e) {}

// Photographie du CSV : nombre de lignes et repartition des etats
function photographier() {
  if (!fs.existsSync(CSV_PATH)) return { total: 0, lignes: [] };
  const lignes = analyserCsv(fs.readFileSync(CSV_PATH, 'utf-8'));
  return { total: Math.max(0, lignes.length - 1), lignes };
}

function analyserNouvelles(avant, apres) {
  // Au tout premier lancement le fichier n'existait pas : l'entete n'est pas une offre.
  const entetes = (apres.lignes[0] || []).map((h) => h.trim());
  const iSource = entetes.indexOf('Source');
  // Deux robots programmes a la meme heure : chacun s'attribuait les envois de l'autre.
  const nouvelles = apres.lignes.slice(Math.max(1, avant.lignes.length)).filter((l) => etats.idSource(l[iSource]) === cle);
  const iEtat = entetes.indexOf('etat_traitement');
  const iCand = entetes.indexOf('candidature');
  const iScore = entetes.indexOf('score');

  let envoyees = 0, sousSeuil = 0, manuelles = 0, echecs = 0;
  let sommeScores = 0, nbScores = 0;

  for (const c of nouvelles) {
    const etat = (c[iEtat] || '').toLowerCase();
    const cand = (c[iCand] || '').toLowerCase();
    const sc = parseInt(c[iScore], 10);
    if (!isNaN(sc)) { sommeScores += sc; nbScores++; }

    if (/oui|envoy/.test(cand)) envoyees++;
    else if (/seuil/.test(etat)) sousSeuil++;
    else if (/manuel/.test(cand) || /manuel|bouton/.test(etat)) manuelles++;
    else if (/erreur|echec|échec/.test(etat)) echecs++;
  }
  return {
    analysees: nouvelles.length, envoyees, sousSeuil, manuelles, echecs,
    scoreMoyen: nbScores ? Math.round(sommeScores / nbScores) : null,
  };
}

const avant = photographier();
const debut = Date.now();
const scriptPath = path.join(ROOT, 'scripts', SCRIPTS[cle]);

const enfant = spawn(process.execPath, [scriptPath], {
  cwd: path.dirname(scriptPath),
  stdio: 'inherit',
  env: { ...process.env, APOST_PLANIFIE: '1' },   // dit dans l'en-tete du robot
});

enfant.on('close', async (code) => {
  const apres = photographier();
  const stats = analyserNouvelles(avant, apres);
  const dureeSec = Math.round((Date.now() - debut) / 1000);

  const entree = {
    script: cle,
    debut: new Date(debut).toISOString(),
    dureeSec,
    codeSortie: code,
    declenchement: 'planifie',
    ...stats,
  };

  const P = path.join(ROOT, 'output', 'executions.json');
  const { ecrireFichier, lireJson } = require('../config/fichiers');
  try {
    let hist = lireJson(P, []);
    if (!Array.isArray(hist)) hist = [];
    hist.push(entree);
    fs.mkdirSync(path.dirname(P), { recursive: true });
    ecrireFichier(P, JSON.stringify(hist.slice(-200), null, 2));
  } catch (e) { console.error('  Historique des passages non mis à jour : ' + e.message); }   // la notification part quand meme

  // Le bilan a l'ecran est celui du robot lui-meme (config/cli.js).
  let config = {};
  try { config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8')); } catch (e) { /* notification seule */ }
  const etat = etats.lireTous()[cle];
  // Un etat plus ancien que ce passage parlerait d'un autre lancement.
  const duPassage = etat && new Date(etat.debut).getTime() >= debut - 1000 ? etats.verdict(etat) : null;
  await prevenir(entree, duPassage, config);
});
