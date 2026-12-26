// ─────────────────────────────────────────────────────────────────────────────
//  Candidatures restees sans reponse : lesquelles relancer, et avec quel mot.
//  Rien n'est envoye d'ici. En dessous de 10 jours, une relance est trop tot ;
//  au-dela de 45, le poste est le plus souvent pourvu.
// ─────────────────────────────────────────────────────────────────────────────
const APRES = 10, AVANT = 45;
const JOUR = 86400000;

// Les deux ecritures du suivi : 2026-08-02 17:21 et 02/08/2026 17:21.
function jourDe(v) {
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || '').trim());
  if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
  m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(String(v || '').trim());
  return m ? new Date(+m[3], +m[2] - 1, +m[1]) : null;
}
const nu = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

function message(o, nom) {
  const d = jourDe(o.date);
  const quand = d ? ' le ' + d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' }) : '';
  return 'Bonjour,\n\nJ’ai postulé' + quand + ' au poste « ' + o.nom + ' »' + (o.employeur ? ' chez ' + o.employeur : '')
    + ', et je n’ai pas encore eu de retour.\n\nCe poste m’intéresse toujours. Savez-vous où en est le recrutement ? '
    + 'Je reste disponible pour un échange, par téléphone ou en visio.\n\nBien cordialement,' + (nom ? '\n' + nom : '');
}

// envoyees : [{ lien, nom, employeur, date, score… }]
// reponses / entretiens : ce que les recruteurs ont deja dit. Un simple accuse
// de reception n'est pas une reponse.
function aRelancer({ envoyees, reponses = [], entretiens = [], traitees = [], nom = '', maintenant = new Date() }) {
  const minuit = new Date(maintenant.getFullYear(), maintenant.getMonth(), maintenant.getDate());
  const liens = new Set(), postes = new Set();
  for (const r of [...reponses.filter((x) => x && x.type !== 'accuse_reception'), ...entretiens.map((e) => e && ({ lien: e.lien, employeur: e.entreprise, poste: e.poste }))]) {
    if (!r) continue;
    if (r.lien) liens.add(String(r.lien).trim());
    if (nu(r.employeur) && nu(r.poste)) postes.add(nu(r.employeur) + '|' + nu(r.poste));
  }
  for (const t of traitees) liens.add(String(t.lien).trim());
  const vus = new Set(), liste = [];
  for (const o of envoyees) {
    const d = jourDe(o.date);
    if (!d || !o.lien || liens.has(o.lien) || vus.has(o.lien)) continue;
    const jours = Math.round((minuit - d) / JOUR);
    if (jours < APRES || jours > AVANT) continue;
    if (postes.has(nu(o.employeur) + '|' + nu(o.nom))) continue;
    vus.add(o.lien);
    liste.push({ ...o, jours, relance: message(o, nom) });
  }
  // Les plus proches de ton profil d'abord ; a note egale, les plus anciennes.
  return liste.sort((a, b) => (b.score - a.score) || (b.jours - a.jours));
}

module.exports = { aRelancer, message, APRES, AVANT };
