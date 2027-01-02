// Ce qu'un passage a produit, lu dans le suivi : lignes de cette plateforme
// datees d'apres le lancement. Mesure, pas declare par le robot.
const fs = require('fs');
const { analyserCsv } = require('./csv');

const SOURCES = { WTTJ: 'welcometojungle', LaSecu: 'lasecurecrute' };
const nu = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

function classer(candidature) {
  const c = String(candidature || '').trim();
  if (/^(oui|envoy)/i.test(c) || /e-mail envoy/i.test(c)) return 'envoyees';
  if (/manuel|externe|la main|v[eé]rifier|incomplet|captcha|bloqu|quitt|ind[eé]termin|absent|non confirm|plafond/i.test(c)) return 'aLaMain';
  if (/[eé]chec/i.test(c)) return 'echecs';
  return 'sousSeuil';
}

function mesurerPassage(csvPath, robot, depuis, aussi = null) {
  if (!fs.existsSync(csvPath)) return [];
  const lignes = analyserCsv(fs.readFileSync(csvPath, 'utf-8'));
  const tete = (lignes[0] || []).map((h) => h.trim());
  const iS = tete.indexOf('Source'), iD = tete.indexOf('date_scrap'), iC = tete.indexOf('candidature');
  const source = nu(SOURCES[robot] || robot);
  const debut = depuis.getTime() - 60000;                    // le suivi note a la minute
  const n = { total: 0, envoyees: 0, aLaMain: 0, sousSeuil: 0, echecs: 0 };
  for (const l of lignes.slice(1)) {
    if (nu(l[iS]) !== source) continue;
    const d = String(l[iD] || '').trim().replace(/^(\d{2})\/(\d{2})\/(\d{4})/, '$3-$2-$1').replace(' ', 'T');
    if (!(new Date(d).getTime() >= debut)) continue;
    n.total++; n[aussi && aussi.test(l[iC]) ? 'envoyees' : classer(l[iC])]++;
  }
  return [['Candidatures envoyées', n.envoyees], ['Offres lues', n.total], ['À faire à la main', n.aLaMain], ['Non retenues', n.sousSeuil], ['Échecs', n.echecs]];
}

// Candidatures deja parties aujourd'hui sur une plateforme, pour les plafonds.
function envoyeesAujourdhui(csvPath, robot) {
  const minuit = new Date(); minuit.setHours(0, 1, 0, 0);
  // « A verifier » est peut-etre parti : il compte dans le plafond.
  const envoyees = mesurerPassage(csvPath, robot, minuit, /v[eé]rifier/i)[0];
  return envoyees ? envoyees[1] : 0;
}

module.exports = { envoyeesAujourdhui, mesurerPassage, classer };
