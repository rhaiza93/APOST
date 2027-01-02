// Une recherche d'emploi fictive, avec tout ce qui casse une page : balises,
// guillemets, points-virgules, retours à la ligne, textes très longs.
const fs = require('fs');
const path = require('path');
const PIEGE = '"><img src=x onerror="window.PIRATE=1"><script>window.PIRATE=1</script>\'';
const jour = (n) => { const d = new Date(Date.now() - n * 864e5); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') + ' 10:30'; };
const TETE = ['Source', 'ID_offre', 'Lien offre', 'date_scrap', 'TJM', 'lieu', 'duree', 'nom', 'Employeur', 'score', 'justification', 'lettre_motivation', 'etat_traitement', 'candidature'];
const REGLES = 'IDENTITE\nNom : Camille Moreau\nTelephone : 06 12 34 56 78\nE-mail : camille.moreau@example.fr\nAdresse : Lyon (69)\n\nBAREME\n' + 'Une regle de notation assez longue pour compter.\n'.repeat(12)
  + '\nCV DE REFERENCE\nCamille Moreau\nResponsable logistique, 9 ans d\'experience, equipe de 12 personnes.\n';
const MAIL = (id, plus) => ({ id, date: new Date(Date.now() - 2 * 864e5).toISOString(), expediteur: 'rh@neoflore.example', sujet: 'Votre candidature', extrait: 'Bonjour,\nmerci.', employeur: 'Néoflore', poste: 'Chef de projet', lien: 'https://ex.test/m', source: 'Apec', score: 72, indices: ['nom'], type: 'refus', resume: 'Refus poli.', ...plus });

module.exports = function remplir(racine) {
  const ecrire = (f, t) => { const p = path.join(racine, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, typeof t === 'string' ? t : JSON.stringify(t)); };
  const c = JSON.parse(fs.readFileSync(path.join(racine, 'config', 'config.example.json'), 'utf8'));
  Object.assign(c.linkedin, { email: 'camille.moreau@example.fr', password: 'é"<;\'&', motsCles: 'logistique' });
  Object.assign(c.gmail, { email: 'camille.moreau@example.fr', appPassword: 'abcd efgh ijkl mnop' });
  c.ia.mistralApiKey = 'cle-fictive';
  c.apec = { ...c.apec, identifiant: 'camille.moreau@example.fr', password: 'y', jobsUrl: 'https://www.apec.fr/candidat/recherche-emploi.html/emploi?motsCles=logistique' };
  ecrire('config/config.json', c);
  ecrire('config/Regles.txt', REGLES);
  const l = [];
  const offre = (i, o) => l.push({ Source: 'Apec', ID_offre: 'A' + i, 'Lien offre': 'https://ex.test/' + i, date_scrap: jour(i % 60), TJM: '450', lieu: 'Lyon 69003', duree: '', nom: 'Responsable logistique ' + i, Employeur: 'Néoflore ' + i, score: 60 + i % 40, justification: 'Bon profil ; expérience\nsur deux lignes', lettre_motivation: 'Madame, Monsieur,\n\nligne 1\nligne 2 "citée" ; fin', etat_traitement: 'Traitée', candidature: 'Envoyée', ...o });
  for (let i = 1; i <= 260; i++) offre(i, {});
  for (let i = 300; i < 330; i++) offre(i, { candidature: i % 3 ? 'À faire manuellement (site externe)' : 'Envoi non confirmé, à vérifier' });
  offre(900, { nom: PIEGE, Employeur: PIEGE, lieu: PIEGE, TJM: PIEGE, Source: PIEGE, justification: PIEGE, lettre_motivation: PIEGE, date_scrap: jour(0), score: 99 });
  offre(901, { nom: PIEGE, Employeur: PIEGE, lieu: PIEGE, date_scrap: jour(0), score: 100, candidature: 'Manuelle', 'Lien offre': 'https://ex.test/?a="onmouseover="window.PIRATE=1' });
  offre(902, { nom: 'x', candidature: 'Manuelle', 'Lien offre': 'javascript:window.PIRATE=1' });
  offre(903, { nom: 'Très long '.repeat(80), Employeur: 'Sociétéinterminable'.repeat(12), date_scrap: jour(0), score: 98 });
  const q = (v) => '"' + String(v).replace(/"/g, '""') + '"';
  ecrire('output/Suivi.csv', '\uFEFF' + TETE.join(';') + '\n' + l.map((o) => TETE.map((t) => q(o[t])).join(';')).join('\n') + '\n');
  ecrire('output/reponses.json', { derniereAnalyse: new Date().toISOString(), reponses: [
    MAIL('<a\');window.PIRATE=1;(\'@x>', {}), MAIL('<b@x>', { type: 'entretien', employeur: PIEGE, poste: PIEGE, sujet: PIEGE, resume: PIEGE, extrait: PIEGE, expediteur: 'a@b.fr' }), MAIL('<c@x>', { type: PIEGE })],
  aConfirmer: [MAIL('<d\');window.PIRATE=1;(\'@x>', { employeur: '" onmouseover="window.PIRATE=1" x="' })] });
  ecrire('output/entretiens.json', [{ id: 'e1', entreprise: PIEGE, poste: PIEGE, date: '2027-01-10', type: 'visio', statut: 'attente', lien: 'https://ex.test/"onmouseover="window.PIRATE=1', notes: PIEGE, salaire: '45', unite: PIEGE, trajet: '75', avantages: 'a\nb', inconvenients: PIEGE }]);
  ecrire('output/executions.json', [{ script: 'apec', debut: new Date(Date.now() - 36e5).toISOString(), dureeSec: 95, codeSortie: 0, analysees: 12, envoyees: 3, sousSeuil: 8, manuelles: 1, echecs: 0, scoreMoyen: 71 }]);
  ecrire('output/etats/apec.json', { debut: new Date(Date.now() - 36e5).toISOString(), fin: new Date().toISOString(), code: 0, lues: 12, envoyees: 3, erreurs: 0 });
  ecrire('output/profil.json', { nom: PIEGE, titre: 'Responsable logistique', localisation: PIEGE, email: 'camille.moreau@example.fr', linkedin: 'javascript:window.PIRATE=1', site: 'example.fr', badges: [PIEGE], metiersCompatibles: [PIEGE], competences: ['WMS'], secteurs: [], softSkills: [], formation: [], langues: [], exclus: [] });
};
module.exports.PIEGE = PIEGE;
module.exports.REGLES = REGLES;
