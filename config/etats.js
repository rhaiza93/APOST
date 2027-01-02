// ─────────────────────────────────────────────────────────────────────────────
//  Etat de chaque robot : comment s'est passe son dernier passage.
//  Un fichier par robot dans output/etats/ : deux robots lances ensemble ne
//  s'ecrasent pas. Ecrit au depart puis a la fin ; une fenetre fermee par la
//  croix laisse l'etat de depart, lu comme « interrompu ».
// ─────────────────────────────────────────────────────────────────────────────
const fs = require('fs');
const path = require('path');
const { ecrireFichier } = require('./fichiers');

const DOSSIER = path.join(__dirname, '..', 'output', 'etats');
// « Freelance.com » -> freelancecom : le meme identifiant que le launcher.
const idRobot = (nom) => String(nom || '').toLowerCase().replace(/[^a-z]/g, '');
const SOURCES = { welcometojungle: 'wttj', lasecurecrute: 'lasecu' };
const idSource = (source) => SOURCES[idRobot(source)] || idRobot(source);

function noter(nom, etat, dossier = DOSSIER) {
  try {
    fs.mkdirSync(dossier, { recursive: true });
    ecrireFichier(path.join(dossier, idRobot(nom) + '.json'), JSON.stringify(etat));
  } catch (e) { /* un etat perdu ne doit jamais arreter un robot */ }
}

function lireTous(dossier = DOSSIER) {
  const tous = {};
  let fichiers = [];
  try { fichiers = fs.readdirSync(dossier).filter((f) => f.endsWith('.json')); } catch (e) { return tous; }
  for (const f of fichiers) {
    try { tous[f.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(dossier, f), 'utf-8')); } catch (e) { /* fichier abime */ }
  }
  return tous;
}

// Une connexion refusee, puis obtenue a la main, n'est pas une panne : chaque
// message plus recent corrige le precedent.
const REFUS = /connexion[^.:\n]{0,40}(impossible|[ée]chou[ée]e|non aboutie)|aucun moyen de connexion/i;
const REPRISE = /connexion[^.:\n]{0,30}(r[ée]ussie|confirm[ée]e|r[ée]tablie)|session (valide|active|sauvegard[ée]e)|d[ée]j[àa] connect[ée]/i;
function lireConnexion(message, avant) {
  const m = String(message);
  if (/automatique impossible|non confirm/i.test(m)) return avant;     // le robot attend encore
  if (REFUS.test(m)) return true;
  return REPRISE.test(m) ? false : avant;
}

const vivant = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

// genre : ok | panne | encours | interrompu
function verdict(e, { maintenant = Date.now(), enVie = vivant } = {}) {
  if (!e || !e.debut) return null;
  const quand = e.fin || e.debut;
  if (!e.fin) {
    const recent = maintenant - new Date(e.debut).getTime() < 12 * 3600e3;
    return enVie(e.pid) && recent
      ? { genre: 'encours', quand, detail: 'Le robot tourne dans sa fenêtre.' }
      : { genre: 'interrompu', quand, detail: 'La fenêtre a été fermée avant la fin.' };
  }
  if (e.connexionRefusee && !e.lues) return { genre: 'panne', quand, detail: 'Connexion au site impossible. Vérifie le compte dans les Réglages, ou connecte-toi une fois à la main dans la fenêtre du robot.' };
  if (e.fenetreFermee) return { genre: 'interrompu', quand, detail: 'Le navigateur a été fermé avant la fin.' };
  if (e.code) return { genre: 'panne', quand, detail: 'Le robot s’est arrêté sur une erreur. Relance-le ; le détail est gardé dans le dossier log.' };
  if (e.erreurs && !e.lues) return { genre: 'panne', quand, detail: 'Aucune offre lue, et des erreurs. Le site a peut-être changé ; le détail est gardé dans le dossier log.' };
  return { genre: 'ok', quand, detail: e.lues ? e.lues + ' offre' + (e.lues > 1 ? 's' : '') + ' lue' + (e.lues > 1 ? 's' : '') + ', ' + (e.envoyees || 0) + ' envoyée' + (e.envoyees > 1 ? 's' : '') + '.' : 'Aucune nouvelle offre cette fois-là.' };
}

module.exports = { vivant, noter, lireTous, verdict, lireConnexion, idRobot, idSource };
