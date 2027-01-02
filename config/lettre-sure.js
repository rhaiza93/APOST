// ─────────────────────────────────────────────────────────────────────────────
//  Verrou des lettres avant l'envoi. La consigne « n'invente rien » ne suffit
//  pas : mesure du 25/12/2026, pres d'une lettre envoyee sur deux portait un
//  chiffre introuvable dans le CV (« 30 % des ETP »), quelques-unes les
//  coordonnees d'un « Jean Dupont ». Chaque phrase non verifiable est retiree.
// ─────────────────────────────────────────────────────────────────────────────
const CHIFFRES = require('../assets/ui/chiffres.js');

const TITRE_CV = /^.*CV\s+DE\s+REFERENCE.*$/im;
// Dans le bareme, seules ces lignes parlent du candidat ; les autres (« 25
// points », « ecart de 30 % ») feraient passer un chiffre invente pour vrai.
const UTILE = /pr[ée]tention|r[ée]mun|salaire|TJM|dispon|pr[ée]avis|mobilit|trajet/i;

// Les durees se calculent : « 2019 à 2022 » autorise « 3 ans ».
function durees(cv, annee) {
  const l = [], toutes = [];
  for (const ligne of cv.split('\n')) {
    const a = (ligne.match(/\b(?:19|20)\d\d\b/g) || []).map(Number).filter((n) => n <= annee);
    if (!a.length) continue;
    toutes.push(...a);
    const fin = a.length > 1 ? Math.max(...a) : annee, debut = Math.min(...a);
    if (a.length > 1 || /aujourd|actuel|pr[ée]sent|depuis|en cours|ce jour/i.test(ligne)) l.push(fin - debut, fin - debut + 1);
    if (/aujourd|actuel|pr[ée]sent|depuis|en cours|ce jour/i.test(ligne)) l.push(annee - debut, annee - debut + 1);
  }
  if (toutes.length) { const t = annee - Math.min(...toutes); l.push(t, t - 1); }
  return l.filter((n) => n > 0).map((n) => n + ' ans').join(', ');
}

// Ce qui fait foi : le prompt (annonce et CV), moins le bareme.
function sourcesDuPrompt(prompt, regles, annee = new Date().getFullYear()) {
  const r = String(regles || ''), i = r.search(TITRE_CV);
  const bareme = new Set((i < 0 ? '' : r.slice(0, i)).split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !UTILE.test(l)));
  const cv = i < 0 ? r : r.slice(i);
  const garde = String(prompt || '').split(/\r?\n/).filter((l) => !bareme.has(l.trim())).join('\n');
  return [garde, cv, durees(cv, annee), annee, annee + 1].join('\n');
}

// Certifications et tests connus : cites sans etre ni dans le CV ni dans
// l'annonce, ils sont inventes. Un sigle se verifie, une phrase vague non.
const CERTIFS = /(?<![\p{L}\d])(?:PMP|PRINCE\s?2|ITIL|TOGAF|COBIT|CISSP|CISM|CISA|CRISC|CEH|OSCP|CCNA|CCNP|CAPM|PSM|PSPO|CSM|CSPO|SAFe|CKA|CFA|TOEIC|TOEFL|IELTS|CACES|DCG|DSCG|CAPES|(?:ISO\s?(?:\/\s?(?:IEC|CEI)\s?)?\d{4,5}))(?![\p{L}\d])/gu;
const colle = (s) => String(s).toUpperCase().replace(/[\s/]|IEC|CEI/g, '');

const tel = (s) => s.replace(/\D/g, '').replace(/^33/, '0').slice(-10);
function verifierLettre(lettre, sourceTxt, identite = {}) {
  const sources = CHIFFRES.sources(sourceTxt), retires = [];
  const etrangere = (s) => {
    if (/jean\.?\s*dupont|pr[ée]nom\s+nom\b/i.test(s) && !/dupont/i.test(identite.nom || '')) return true;
    if (/\[[^\]\n]{2,60}\]|\{\{/.test(s)) return true;
    const t = s.match(/(?:\+33\s?|0)[1-9](?:[\s.-]?\d{2}){4}/), m = s.match(/[\w.+-]+@[\w-]+\.[\w.]{2,}/);
    const texte = String(sourceTxt);
    return !!((t && tel(t[0]) !== tel(identite.telephone || '') && !texte.includes(t[0]))
      || (m && m[0].toLowerCase() !== String(identite.email || '').toLowerCase() && !texte.toLowerCase().includes(m[0].toLowerCase())));
  };
  // Une phrase coupee par un simple retour a la ligne se juge entiere.
  const texte = String(lettre || '').replace(/([\p{Ll}\d,;])\n(?=[\p{Ll}\d(])/gu, '$1 ').split('\n').map((ligne) => ligne
    .split(/(?<=[.!?…])(?<!\b(?:M|MM|Mme|Mlle|St|Ste|Dr|Pr|Me)\.)\s+(?=[A-ZÀ-Ý«"])/)
    .filter((ph) => {
      // Le numero de telephone n'est pas un « chiffre » a verifier.
      const nu = ph.replace(/(?:\+33\s?|0)[1-9](?:[\s.-]?\d{2}){4}/g, '');
      const garder = !etrangere(ph) && (ph.match(CERTIFS) || []).every((c) => colle(sourceTxt).includes(colle(c))) && !CHIFFRES.douteux(nu, sources).length;
      if (!garder) retires.push(ph.trim());
      return garder;
    }).join(' ')).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return { texte, retires };
}

module.exports = { verifierLettre, sourcesDuPrompt };
