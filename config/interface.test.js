// Ce que les pages font d'un texte venu d'ailleurs : titre d'offre, mail de
// recruteur, reponse d'IA. Les vraies fonctions des pages, sans navigateur.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const { PIEGE } = require('./qa/donnees');
const page = (f) => fs.readFileSync(path.join(__dirname, '..', 'launcher', f), 'utf8').replace(/\r\n/g, '\n');
// Une fonction de la page, de son nom jusqu'a l'accolade en colonne 0.
const fonction = (t, nom) => {
  const m = t.match(new RegExp('^(?:async )?function ' + nom + '\\((?:.*\\}$|[\\s\\S]*?^\\})', 'm'));
  assert.ok(m, 'fonction introuvable : ' + nom);
  return m[0];
};
const decoder = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
// Les balises telles qu'un navigateur les lit : nom, puis attributs entre guillemets.
const balises = (html) => [...html.matchAll(/<([a-z]+)((?:\s+[\w-]+(?:="[^"]*")?)*)\s*>/g)].map((m) => ({ nom: m[1], attrs: Object.fromEntries([...m[2].matchAll(/([\w-]+)="([^"]*)"/g)].map((a) => [a[1], decoder(a[2])])) }));
let n = 0;
const test = (nom, f) => { f(); n++; };

const entretiens = page('entretiens.html');
const mail = vm.createContext({ TYPES_MAIL: { refus: 'Refus', entretien: 'Entretien' }, URL, Date });
vm.runInContext(['esc', 'escJs', 'carteMail'].map((f) => fonction(entretiens, f)).join('\n'), mail);

test('un identifiant de mail pirate reste un identifiant', () => {
  for (const id of ["<a');window.PIRATE=1;('@x>", '<a");window.PIRATE=1;("@x>', '<a\\\');window.PIRATE=1;//@x>', '<a\n@x>', PIEGE]) {
    const recus = [], f = { PIRATE: 0 };
    const bac = vm.createContext({ window: f, event: { key: 'Enter', preventDefault() {}, stopPropagation() {} }, majSelectionRelance() {}, ouvrirMail: (x) => recus.push(x), confirmerMail: (x) => recus.push(x), rejeterMail: (x) => recus.push(x) });
    const html = mail.carteMail({ id, employeur: 'x', expediteur: 'a@b.fr', type: 'refus' }, true);
    balises(html).forEach((b) => ['onclick', 'onkeydown', 'onchange'].forEach((a) => { if (b.attrs[a]) vm.runInContext(b.attrs[a], bac); }));
    assert.strictEqual(f.PIRATE, 0, id);
    assert.ok(recus.length >= 5 && recus.every((x) => x === id), JSON.stringify(recus));
  }
});
test('une carte de mail n\'ajoute ni balise ni attribut', () => {
  const html = mail.carteMail({ id: '1', employeur: PIEGE, poste: PIEGE, sujet: PIEGE, resume: PIEGE, type: PIEGE, dateEntretien: PIEGE, indices: [PIEGE], expediteur: 'a@b.fr' }, true);
  const b = balises(html);
  assert.ok(!b.some((x) => x.nom === 'img' || x.nom === 'script' || x.attrs.onerror || x.attrs.onmouseover), html);
  assert.strictEqual(b[0].attrs['aria-label'], 'Lire le mail de ' + PIEGE);
});

const utils = page('utils.html');
const outils = vm.createContext({});
vm.runInContext(['escapeHtml', 'lienWeb', 'renderTrajet'].map((f) => fonction(utils, f)).join('\n') + '\nvar escPf = escapeHtml;', outils);
test('l\'objet d\'un mail garde ses guillemets dans son champ', () => {
  const objet = 'Poste "Chef d\'équipe" <H/F> & co';
  assert.strictEqual(balises('<input value="' + outils.escapeHtml(objet) + '">')[0].attrs.value, objet);
});
test('un champ oublie par l\'IA ne casse pas la page', () => {
  assert.strictEqual(outils.escapeHtml(undefined), '');
  assert.strictEqual(outils.escapeHtml(12), '12');
});
test('seule une adresse web devient un lien', () => {
  assert.strictEqual(outils.lienWeb('javascript:alert(1)'), '');
  assert.strictEqual(outils.lienWeb(undefined), '');
  assert.strictEqual(outils.lienWeb('https://ex.test/a'), 'https://ex.test/a');
});
test('le bandeau trajet n\'insere pas de balise', () => {
  const t = { creux: PIEGE, pointe: PIEGE };
  assert.ok(!/<img|<script/.test(outils.renderTrajet({ voiture: t, distanceKm: PIEGE, lieuPoste: PIEGE }, PIEGE)));
});

// Le coach et la correction des reponses appelaient une fonction partie dans
// chiffres.js : la page entiere s'arretait au premier message.
test('le chat et la correction d\'une reponse s\'affichent', () => {
  const revision = page('revision.html');
  const coach = vm.createContext({ CHIFFRES: require('../assets/ui/chiffres'), S: {}, SUGGESTIONS: [], ev: String, retourIAHtml: () => 'ok' });
  vm.runInContext('let _sources = new Set();\n' + revision.match(/^const (?:esc|tab) = .*$/gm).join('\n') + '\n' + ['retourIA', 'vChat'].map((f) => fonction(revision, f)).join('\n'), coach);
  const html = coach.vChat({ id: 1, sections: {}, chat: [{ role: 'moi', texte: 'J\'ai 12 ans <b>' }, { role: 'ia', texte: 'Bien' }] });
  assert.ok(html.includes('12 ans &lt;b&gt;'));
  assert.strictEqual(vm.runInContext('_sources.has("12|an")', coach), true);
  assert.strictEqual(coach.retourIA({ reponse: '40 personnes' }), 'ok');
});

// Une reponse met quelques secondes a venir. Si l'ecran a change entre-temps,
// elle ne doit pas atterrir chez un autre recruteur.
const attente = () => { let rendre; const p = new Promise((r) => { rendre = r; }); return { p, rendre: (j) => rendre({ ok: true, json: async () => j }) }; };
const ecran = () => { let els = {}; return { getElementById: (id) => els[id] || (els[id] = { value: 'x', style: {} }), refaire: () => { els = {}; } }; };
(async () => {
  for (const [ensuite, attendu] of [['B', ''], ['A', 'Pour A']]) {
    const ia = attente(), document = ecran();
    const p = vm.createContext({ document, mailOuvert: { id: 'A' }, majEtatReponse() {}, fetch: async (u) => (u === '/api/regles' ? { ok: true, json: async () => ({ contenu: 'moi' }) } : ia.p) });
    vm.runInContext(fonction(entretiens, 'genererReponse'), p);
    const fini = p.genererReponse();
    p.mailOuvert = { id: ensuite }; document.getElementById('rep-texte').value = '';   // ce que fait ouvrirMail
    ia.rendre({ texte: 'Pour A' }); await fini;
    test('brouillon du mail A, mail ' + ensuite + ' affiche', () => assert.strictEqual(document.getElementById('rep-texte').value, attendu));
  }
  const envoi = attente(), document = ecran();
  const p = vm.createContext({ document, window: { _spontEntreprises: [{ nom: 'A' }] }, setTimeout() {}, fetch: () => envoi.p });
  vm.runInContext(fonction(utils, 'confirmerEnvoi'), p);
  document.getElementById('spont-email-0').value = 'rh@a.example';
  const bouton = document.getElementById('spont-btn-0'), fini = p.confirmerEnvoi(0, {});
  document.refaire();   // recherche relancee pendant l'envoi : le numero 0 est une autre entreprise
  envoi.rendre({ ok: true, pieceJointe: 'cv.pdf' }); await fini;
  test('seule l\'entreprise qui a recu le mail est marquee', () => {
    assert.strictEqual(bouton.disabled, true);
    assert.strictEqual(document.getElementById('spont-btn-0').disabled, undefined);
  });
  console.log('interface : ' + n + ' reussis.');
})();
