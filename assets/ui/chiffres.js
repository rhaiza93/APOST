// ─────────────────────────────────────────────────────────────────────────────
//  Controle des chiffres ecrits par l'IA. Partage par les pages (Revision,
//  Utilitaires) et par les robots, qui l'appliquent aux lettres avant l'envoi.
// ─────────────────────────────────────────────────────────────────────────────
(function (racine) {
// Chiffres absents de l'annonce et du CV : l'IA en invente volontiers pour
// rendre une réponse percutante (« -40 % de faux positifs »). On les surligne
// dans tout le texte écrit par l'IA, pour que le candidat ne les répète pas.
const RE_NB = /\d{1,3}(?:[   ]\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)?/g;
const normNb = (n) => n.replace(/[   ]/g, '').replace(',', '.');
// « le 15 janvier » : une date proposee n'est pas un exploit a verifier.
const MOIS = /^(?:er)?\s+(?:janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[ûu]t|septembre|octobre|novembre|d[ée]cembre)(?!\p{L})/iu;
const UNITE = /^\s*(%|pour ?cent|ans?\b|mois\b|semaines?|jours?\b|heures?\b|ETP|personnes|agents|utilisateurs|analystes|clients|stagiaires|projets|€|euros|k€|M€|fois\b|To\b|Go\b|téra)/i;
const unite = (apres) => { const u = apres.match(UNITE); if (!u) return ''; const v = u[1].toLowerCase(); return /^euro/.test(v) ? '€' : /^pour/.test(v) ? '%' : v === 'mois' ? v : v.replace(/s$/, ''); };
// « huit mois », « six personnes » : le CV écrit souvent les petits nombres en lettres.
const LETTRES = { deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12, treize: 13, quatorze: 14, quinze: 15, seize: 16, vingt: 20, trente: 30, quarante: 40, cinquante: 50, soixante: 60, cent: 100 };
const enChiffres = (s) => s.replace(new RegExp('(?<![\\p{L}-])(' + Object.keys(LETTRES).join('|') + ')(?![\\p{L}-])', 'giu'), (mot) => LETTRES[mot.toLowerCase()]);
// Chaque nombre est gardé seul et avec son unité : « 2 à 3 ans » dans l'annonce
// ne doit pas valider « 2 ETP » dans une réponse.
const nombres = (s) => {
  s = enChiffres(String(s || '').replace(/pour cent/gi, '%')); const l = []; let m;
  RE_NB.lastIndex = 0;
  while ((m = RE_NB.exec(s))) { 
    const n = normNb(m[0]), u = unite(s.slice(m.index + m[0].length, m.index + m[0].length + 14));
    l.push(n, n + '|' + u);
    // « 180 000 € » et « 180 k€ » disent la même chose.
    if (u === '€') l.push(n / 1000 + '|k€', n / 1e6 + '|m€');
    if (u === 'k€') l.push(n * 1000 + '|€');
    if (u === 'm€') l.push(n * 1e6 + '|€');
  }
  return l;
};

// Positions des nombres du texte qui ne viennent d'aucune source.
function douteux(brut, sources) {
  const s = String(brut == null ? '' : brut), l = []; let m;
  RE_NB.lastIndex = 0;
  while ((m = RE_NB.exec(s))) {
    const debut = m.index, fin = debut + m[0].length;
    const avant = s[debut - 1] || '', apres = s.slice(fin, fin + 14);
    // SHA-256, NIS2, Bac+5, 12h30, 14h, 30 secondes : pas des faits à vérifier.
    if (/[\p{L}\d\/.]/u.test(avant) || (avant === '+' && /[\p{L}\d]/u.test(s[debut - 2] || '')) || (avant === '-' && /[\p{L}\d]/u.test(s[debut - 2] || '')) || /^(h\d|h\b|:\d|\s*(?:min|mn|sec|minutes?|secondes?)\b)/i.test(apres) || MOIS.test(apres)) continue;
    const n = normNb(m[0]), u = unite(apres);
    if (u ? sources.has(n + '|' + u) : (sources.has(n) || parseFloat(n) < 10)) continue;
    l.push({ debut, fin: fin + (/^\s*%/.test(apres) ? apres.match(/^\s*%/)[0].length : 0) });
  }
  // « quinze ans d'expérience » : un nombre en lettres se vérifie aussi.
  const mots = new RegExp('(?<![\\p{L}-])(' + Object.keys(LETTRES).filter((k) => LETTRES[k] >= 10).join('|') + ')(?![\\p{L}-])', 'giu');
  while ((m = mots.exec(s))) {
    const suite = s.slice(m.index + m[0].length);
    if (/pour\s$/i.test(s.slice(0, m.index)) || /^\s*pour\s+cent(?!\p{L})/iu.test(suite) && /^cent$/i.test(m[0]) || MOIS.test(suite) || /^\s*(?:minutes?|secondes?)\b/i.test(s.slice(m.index + m[0].length))) continue;
    const n = String(LETTRES[m[0].toLowerCase()]), u = unite(s.slice(m.index + m[0].length, m.index + m[0].length + 14));
    if (!sources.has(u ? n + '|' + u : n)) l.push({ debut: m.index, fin: m.index + m[0].length });
  }
  // « vingt-cinq ans », « huit ans d'expérience », « six personnes » : une duree
  // de carriere ou un effectif se verifie meme sous dix.
  const U = Object.keys(LETTRES).join('|');
  const faits = new RegExp('(?<![\\p{L}-])((?:' + U + ')(?:-(?:et-)?(?:un|' + U + '))*)\\s+(ans?|personnes|agents|clients|projets|utilisateurs|analystes)(?!\\p{L})', 'giu');
  while ((m = faits.exec(s))) {
    const n = m[1].toLowerCase().split('-').reduce((a, x) => a + (x === 'un' ? 1 : LETTRES[x] || 0), 0);
    if (sources.has(n + '|' + unite(' ' + m[2])) || l.some((d) => d.debut === m.index)) continue;
    l.push({ debut: m.index, fin: m.index + m[1].length });
  }
  return l.sort((a, b) => a.debut - b.debut);
}
const API = { sources: (texte) => new Set(nombres(texte)), douteux };
if (typeof module !== 'undefined' && module.exports) module.exports = API; else racine.CHIFFRES = API;
})(typeof window !== 'undefined' ? window : globalThis);
