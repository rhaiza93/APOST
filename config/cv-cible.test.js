// Tests du CV genere : node config/cv-cible.test.js [dossier_pdf]
// Donnees fictives. Avec un dossier, les PDF y sont ecrits pour relecture.
const fs = require('fs');
const path = require('path');
const C = require('./cv-cible');
const M = require('../assets/ui/cv-modeles.js');

let ok = 0, ko = 0;
function verifier(nom, vrai, detail) {
  if (vrai) { ok++; console.log('  OK   ' + nom); } else { ko++; console.log('  ECHEC ' + nom + (detail ? ' : ' + detail : '')); }
}

const xp = (i, n, long) => ({
  poste: long ? 'Responsable de la securite des systemes d\'information et de la conformite n' + i : 'Consultant securite ' + i,
  entreprise: 'Entreprise Exemple ' + i, dates: 'janv. ' + (2024 - i) + ' - dec. ' + (2025 - i), lieu: 'Paris',
  points: Array.from({ length: n }, (_, k) => long
    ? 'Pilote la mise en conformite du perimetre applicatif et coordonne les equipes techniques, metiers et prestataires sur le chantier numero ' + k
    : 'Deploie la politique de securite et suit les plans d\'action'),
});
const base = {
  nom: 'Camille Exemple', titre: 'Consultant cybersecurite', accroche: 'Consultant en securite des systemes d\'information. Habitue aux environnements exigeants.',
  contact: { tel: '06 00 00 00 00', email: 'camille@exemple.fr', lieu: 'Paris', linkedin: '' },
  competences: ['Gouvernance SSI', 'Analyse de risques', 'ISO 27001', 'EBIOS RM', 'Gestion de projet', 'Audit', 'Sensibilisation', 'Continuite'],
  outils: ['Jira', 'Splunk', 'Nessus'], langues: [{ langue: 'Francais', niveau: 'Natif' }, { langue: 'Anglais', niveau: 'Courant' }],
  experiences: [xp(0, 3), xp(1, 3), xp(2, 2), xp(3, 1)],
  formations: [{ intitule: 'Master securite informatique', etablissement: 'Universite Exemple', annee: '2015' }],
  certifications: ['ISO 27001 Lead Implementer'],
};
const id = { nom: 'Camille Exemple', tel: '06 00 00 00 00', mail: 'camille@exemple.fr', adresse: '' };
const cas = {
  normal: base,
  long: { ...base, competences: Array(12).fill('Gouvernance de la securite operationnelle'), experiences: Array.from({ length: 9 }, (_, i) => xp(i, 3, true)) },
  piege: { ...base, titre: 'Responsable-securite-des-systemes-d-information-et-transformation-numerique',
    outils: ['Microsoft Defender for Endpoint', 'System Center Configuration'],
    langues: [{ langue: 'Portugais', niveau: 'Courant professionnel' }, { langue: 'Anglais', niveau: 'B1' }],
    experiences: [{ ...xp(0, 3), dates: 'septembre 2023 - aujourd\'hui', poste: 'Directeur de programme cybersecurite international' }, xp(1, 3), xp(2, 2)] },
};

(async () => {
  const sortie = process.argv[2];
  for (const t of M.CV_TEMPLATES) {
    for (const [nom, d] of Object.entries(cas)) {
      try {
        const f = await C.fabriquer(d, id, t.id);
        verifier(t.id + ' / ' + nom + ' (palier ' + f.palier + ', echelle ' + f.echelle.toFixed(2) + ')', true);
        if (sortie) fs.writeFileSync(path.join(sortie, t.id + '-' + nom + '.pdf'), f.pdf);
      } catch (e) { verifier(t.id + ' / ' + nom, false, e.message); }
    }
  }

  // Le controle doit refuser une page cassee, pas seulement accepter les bonnes.
  const origine = M.construireCvHtml;
  const casser = async (nom, css) => {
    M.construireCvHtml = (...a) => origine(...a).replace('</style>', css + '</style>');
    try { await C.fabriquer(base, id, 'moderne'); verifier('refuse : ' + nom, false, 'accepte a tort'); }
    catch (e) { verifier('refuse : ' + nom + ' (' + e.message.slice(0, 70) + ')', /mise en page refusee/.test(e.message), e.message); }
    M.construireCvHtml = origine;
  };
  await casser('texte sorti a droite', '.xp h4{white-space:nowrap;margin-left:120mm}');
  await casser('textes superposes', '.xp-sous{margin-top:-5mm!important}');
  await casser('mot coupe en deux', '.chip{width:9mm}');
  await casser('contenu trop haut', '.xp{min-height:140mm}');

  const source = 'Consultant securite chez Entreprise Exemple 1, janv. 2023 - dec. 2024. Master securite informatique, Universite Exemple 2015. Jira, Splunk. Certifie ISO 27001. Francais natif. Budget de 200 k€.';
  const un = { ...base, experiences: [{ ...xp(1, 0), points: ['Gere un budget de 200 k€', 'Reduit les incidents de 45 %'] }] };
  const v = C.verifierFaits({ ...un, certifications: ['ISO 27001', 'CISSP'], outils: ['Jira', 'Kubernetes'], formations: [...base.formations, { intitule: 'Diplome institutionnel HEC', etablissement: 'HEC', annee: '2019' }] }, source);
  verifier('certification inventee retiree', v.donnees.certifications.join() === 'ISO 27001', v.donnees.certifications.join());
  const sans = C.verifierFaits({ ...un, certifications: ['ISO 27001'] }, source.replace('Certifie ISO', 'Demarche de certification ISO'));
  verifier('norme connue mais non certifiee : retiree', sans.donnees.certifications.length === 0);
  verifier('champ « Inconnu » vide', M.assainirCv({ formations: [{ intitule: 'BTS', etablissement: 'Inconnu (BAC +5)', annee: 'Non precisee' }] }).formations[0].etablissement === '');
  verifier('outil invente retire', v.donnees.outils.join() === 'Jira', v.donnees.outils.join());
  verifier('diplome invente retire', v.donnees.formations.length === 1);
  verifier('chiffre invente retire, vrai chiffre garde', v.donnees.experiences[0].points.join() === 'Gere un budget de 200 k€', v.donnees.experiences[0].points.join());
  for (const [nom, e] of [['employeur invente refuse', { ...xp(1, 0), entreprise: 'Thales Alenia' }], ['annee inventee refusee', { ...xp(1, 0), dates: '2011 - 2012' }]]) {
    let leve = false;
    try { C.verifierFaits({ ...base, experiences: [e] }, source); } catch (_) { leve = true; }
    verifier(nom, leve);
  }
  const regles = 'BAREME\nCISSP : +10\n===\nCV DE REFERENCE : Camille\n' + 'experience '.repeat(80) + '\nCRITERES ELIMINATOIRES (rappel)\nTJM 500';
  const p = C.partieCv(regles);
  verifier('le bareme n\'est pas une source de faits', !/CISSP|TJM/.test(p));

  console.log('\n' + ok + ' reussis, ' + ko + ' echoues.');
  process.exit(ko ? 1 : 0);
})();
