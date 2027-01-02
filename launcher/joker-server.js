// ═══════════════════════════════════════════════════════════════════════════
//  Joker : un navigateur miniature piloté depuis la page /joker.
//  On ouvre n'importe quel site (une adresse, ou un nom comme « SNCF
//  recrutement ») ; l'agent (joker-agent.js) va seul jusqu'au formulaire.
//  Le mode manuel reste : on lit le formulaire affiché, l'IA propose une
//  réponse par champ, et rien n'est rempli avant la validation du candidat.
// ═══════════════════════════════════════════════════════════════════════════
const path = require('path');
const fs = require('fs');
const { creerAgent } = require('./joker-agent');
const { ecrireFichier, lireJson } = require('../config/fichiers');

let _agent = null;
const LARGEUR = 1280, HAUTEUR = 800;

// Une seule session à la fois : le Joker suit l'onglet le plus récent, parce
// que beaucoup de sites ouvrent le formulaire dans un nouvel onglet.
const S = { nav: null, ctx: null, page: null, champs: [], ouverture: null, capture: null };

// Ces champs-là restent au candidat : le Joker ne les propose ni ne les remplit.
const SENSIBLE = /mot de passe|password|passwd|iban|\bbic\b|s[ée]curit[ée] sociale|n°\s*ss\b|num[ée]ro de s[ée]cu|carte (bancaire|vitale|d.identit)|cvv|cryptogramme|passeport|captcha|code de v[ée]rification|code re[çc]u/i;
// Cases d'acceptation (CGU, RGPD, newsletter) : à cocher par le candidat lui-même.
const ACCORD = /accepte|consens|conditions g[ée]n[ée]rales|cgu|rgpd|politique de confidentialit|newsletter|offres commerciales|partenaires|j.ai lu/i;

function cheminSession(ROOT) { return path.join(ROOT, 'config', 'auth-joker.json'); }
function cheminMemoire(ROOT) { return path.join(ROOT, 'output', 'joker-reponses.json'); }

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

// « 3 à 5 ans » → [3, 5] ; « Plus de 10 ans » → [11, 99] ; « Moins de 2 ans » → [0, 1].
function tranche(option) {
  const t = norm(option), n = (t.match(/\d+/g) || []).map(Number);
  if (!n.length || !/an/.test(t)) return null;
  if (/plus de|\+|au dela|superieur/.test(t) || /\d\s*\+/.test(option)) return [n[0] + (/plus de|superieur/.test(t) ? 1 : 0), 99];
  if (/moins de|inferieur/.test(t)) return [0, n[0] - 1];
  if (n.length >= 2) return [n[0], n[1]];
  return [n[0], n[0]];
}

function lireMemoire(ROOT) {
  return lireJson(cheminMemoire(ROOT), {}) || {};
}
function ecrireMemoire(ROOT, m) {
  fs.mkdirSync(path.dirname(cheminMemoire(ROOT)), { recursive: true });
  ecrireFichier(cheminMemoire(ROOT), JSON.stringify(m, null, 2));
}

async function demarrer(ROOT) {
  if (S.ctx) return;
  const { chromium } = require('playwright');
  try { S.nav = await chromium.launch({ headless: true, channel: 'msedge' }); }
  catch (e) { S.nav = await chromium.launch({ headless: true }); }
  const opts = { locale: 'fr-FR', viewport: { width: LARGEUR, height: HAUTEUR }, acceptDownloads: false };
  // Les connexions faites dans le Joker sont gardées d'une fois sur l'autre.
  if (fs.existsSync(cheminSession(ROOT))) opts.storageState = cheminSession(ROOT);
  try { S.ctx = await S.nav.newContext(opts); }
  catch (e) { delete opts.storageState; S.ctx = await S.nav.newContext(opts); }
  S.ctx.on('page', (p) => { S.page = p; S.champs = []; p.on('close', () => { if (S.page === p) S.page = S.ctx.pages().slice(-1)[0] || null; }); });
  S.page = await S.ctx.newPage();
  S.nav.on('disconnected', () => { S.nav = null; S.ctx = null; S.page = null; S.champs = []; });
}

async function garderSession(ROOT) {
  if (!S.ctx) return;
  try { await S.ctx.storageState({ path: cheminSession(ROOT) }); } catch (e) { /* session en cours de fermeture */ }
}

async function fermer(ROOT) {
  await garderSession(ROOT);
  const nav = S.nav;
  S.nav = null; S.ctx = null; S.page = null; S.champs = [];
  if (nav) await nav.close().catch(() => {});
}

// « SNCF recrutement » n'est pas une adresse : on prend le premier résultat
// d'une recherche Bing. DuckDuckGo répond à un navigateur sans fenêtre par un
// test « sélectionne les canards », que le Joker n'a pas à passer.
async function resoudre(cible) {
  const t = String(cible || '').trim();
  if (/^https?:\/\//i.test(t)) return t;
  if (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(t)) return 'https://' + t;
  const p = await S.ctx.newPage();
  try {
    await p.goto('https://www.bing.com/search?setlang=fr&q=' + encodeURIComponent(t), { waitUntil: 'domcontentloaded', timeout: 20000 });
    const href = await p.$$eval('li.b_algo h2 a', (as) => (as.find((a) => a.href) || {}).href || '').catch(() => '');
    if (!href) throw new Error('Aucun résultat pour « ' + t + ' ». Colle directement l\'adresse du site.');
    // Le lien passe par bing.com/ck/a : la vraie adresse est dans u=a1<base64>.
    const u = new URL(href).searchParams.get('u') || '';
    if (/^a1/.test(u)) {
      try { return Buffer.from(u.slice(2).replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf-8'); } catch (e) {}
    }
    return href;
  } finally {
    await p.close().catch(() => {});
  }
}

async function ouvrir(ROOT, cible) {
  await demarrer(ROOT);
  const adresse = await resoudre(cible);
  if (!S.page || S.page.isClosed()) S.page = await S.ctx.newPage();
  S.champs = [];
  // emploi.sncf.com s'affiche vite mais ses traceurs retardent la fin du
  // chargement au-delà de 30 s : on rend la main dès que la page arrive.
  await S.page.goto(adresse, { waitUntil: 'commit', timeout: 30000 });
  await S.page.waitForLoadState('domcontentloaded', { timeout: 15000 }).catch(() => {});
  return { url: S.page.url() };
}

async function capture() {
  if (!S.page || S.page.isClosed()) return null;
  // La page interroge en boucle : une capture en cours sert aux appels suivants.
  if (!S.capture) {
    S.capture = S.page.screenshot({ type: 'jpeg', quality: 60, timeout: 8000 })
      .finally(() => { S.capture = null; });
  }
  return S.capture;
}

async function action(ROOT, a) {
  if (!S.page || S.page.isClosed()) throw new Error('Aucun site ouvert.');
  const p = S.page;
  const x = Math.max(0, Math.min(LARGEUR, +a.x || 0)), y = Math.max(0, Math.min(HAUTEUR, +a.y || 0));
  switch (a.type) {
    case 'clic': await p.mouse.click(x, y); S.champs = []; break;
    case 'texte': await p.keyboard.type(String(a.texte || '').slice(0, 5000)); break;
    case 'touche': {
      const ok = ['Enter', 'Backspace', 'Delete', 'Tab', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown', 'Shift+Tab'];
      if (ok.includes(a.touche)) await p.keyboard.press(a.touche);
      break;
    }
    case 'defiler': await p.mouse.move(x, y); await p.mouse.wheel(0, Math.max(-3000, Math.min(3000, +a.dy || 0))); break;
    case 'retour': await p.goBack({ timeout: 15000 }).catch(() => {}); S.champs = []; break;
    case 'recharger': await p.reload({ timeout: 30000 }).catch(() => {}); S.champs = []; break;
    default: throw new Error('Action inconnue');
  }
  garderSession(ROOT);
  return { url: p.url() };
}

// ── Lecture du formulaire ───────────────────────────────────────────────────
// Exécuté dans chaque cadre de la page : les formulaires de candidature
// (Taleo, Workday, SmartRecruiters…) vivent souvent dans une iframe.
function lireChampsDansPage(prefixe) {
  const visible = (el) => { const r = el.getBoundingClientRect(); const st = getComputedStyle(el); return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none'; };
  // L'astérisque d'obligation est rendu à part, via « requis ».
  const propre = (s) => String(s || '').replace(/\s+/g, ' ').trim().replace(/\s*\*+$/, '').slice(0, 200);
  const libelle = (el) => {
    if (el.getAttribute('aria-label')) return propre(el.getAttribute('aria-label'));
    const lb = el.getAttribute('aria-labelledby');
    if (lb) { const t = lb.split(/\s+/).map((i) => (document.getElementById(i) || {}).textContent || '').join(' '); if (propre(t)) return propre(t); }
    if (el.id) { const l = document.querySelector('label[for="' + CSS.escape(el.id) + '"]'); if (l && propre(l.textContent)) return propre(l.textContent); }
    const parent = el.closest('label'); if (parent && propre(parent.textContent)) return propre(parent.textContent);
    if (el.placeholder) return propre(el.placeholder);
    // À défaut, le texte du bloc qui entoure le champ.
    let n = el.parentElement;
    for (let k = 0; k < 4 && n; k++, n = n.parentElement) { const t = propre(n.innerText); if (t && t.length < 160) return t; }
    return propre(el.name || el.id || '');
  };
  const champs = [];
  const groupes = {};
  let i = 0;
  document.querySelectorAll('input, textarea, select').forEach((el) => {
    const type = el.tagName === 'SELECT' ? 'select' : el.tagName === 'TEXTAREA' ? 'textarea' : (el.type || 'text').toLowerCase();
    if (['hidden', 'submit', 'button', 'image', 'reset', 'search'].includes(type)) return;
    if (el.disabled || el.readOnly) return;
    // Les boutons « Joindre un fichier » cachent souvent le vrai champ.
    if (type !== 'file' && !visible(el)) return;
    if (type === 'radio') {
      const nom = el.name || ('r' + i);
      const opt = propre((el.id && document.querySelector('label[for="' + CSS.escape(el.id) + '"]') || {}).textContent) || propre(el.closest('label') && el.closest('label').textContent) || el.value;
      if (!groupes[nom]) {
        const id = prefixe + '_' + (i++);
        const fs = el.closest('fieldset'); const lg = fs && fs.querySelector('legend');
        let q = lg ? propre(lg.textContent) : '';
        if (!q) { let n = el.parentElement; for (let k = 0; k < 5 && n; k++, n = n.parentElement) { if (n.querySelectorAll('input[type=radio][name="' + CSS.escape(nom) + '"]').length > 1) { q = propre(n.innerText).slice(0, 160); break; } } }
        groupes[nom] = { id, type: 'radio', label: q || nom, options: [], requis: el.required, valeur: '' };
        champs.push(groupes[nom]);
      }
      const g = groupes[nom];
      el.setAttribute('data-joker', g.id + '_' + g.options.length);
      g.options.push(opt);
      if (el.checked) g.valeur = opt;
      return;
    }
    const id = prefixe + '_' + (i++);
    el.setAttribute('data-joker', id);
    const c = { id, type, label: libelle(el), requis: el.required || el.getAttribute('aria-required') === 'true', valeur: '' };
    // L'option vide (« -- Sélectionner -- ») n'est pas un choix.
    if (type === 'select') { c.options = [...el.options].filter((o) => o.value !== '' && propre(o.text)).map((o) => propre(o.text)).filter((t) => !/^(s[ée]lectionne[rz]?|choisi(r|ssez)|veuillez)\b/i.test(t.replace(/^[-\s]+/, ''))); c.valeur = el.selectedIndex > 0 ? propre(el.options[el.selectedIndex].text) : ''; }
    else if (type === 'checkbox') c.valeur = el.checked ? 'oui' : 'non';
    else if (type === 'file') c.valeur = el.files && el.files.length ? el.files[0].name : '';
    else c.valeur = propre(el.value);
    champs.push(c);
  });
  return { champs, texte: String(document.body ? document.body.innerText : '').replace(/\s+/g, ' ').slice(0, 5000), titre: document.title };
}

async function analyser(ROOT, noyau, lireConfig) {
  if (!S.page || S.page.isClosed()) throw new Error('Aucun site ouvert.');
  const cadres = S.page.frames();
  let champs = [], texte = '', titre = '';
  for (let k = 0; k < cadres.length; k++) {
    try {
      const r = await cadres[k].evaluate(lireChampsDansPage, 'f' + k);
      r.champs.forEach((c) => { c.cadre = k; });
      champs = champs.concat(r.champs);
      if (k === 0) { texte = r.texte; titre = r.titre; } else if (r.champs.length) texte += '\n' + r.texte;
    } catch (e) { /* cadre d'une autre origine encore en chargement */ }
  }
  champs = champs.slice(0, 60);
  champs.forEach((c) => {
    if (c.type === 'password' || SENSIBLE.test(c.label)) c.sensible = true;
    else if (c.type === 'checkbox' && ACCORD.test(c.label)) c.accord = true;
  });
  S.champs = champs;
  if (!champs.length) return { champs: [], titre, url: S.page.url() };

  // Sources : CV, règles (où vivent nom, téléphone, e-mail), réglages, et
  // les réponses déjà validées sur d'autres sites.
  const cfg = lireConfig();
  let cv = '', regles = '';
  try { const p = noyau.cheminCv(cfg, ROOT); if (fs.existsSync(p)) cv = await noyau.lireTextePdf(p); } catch (e) {}
  try { regles = fs.readFileSync(path.join(ROOT, (cfg.fichiers && cfg.fichiers.regles) || 'config/Regles.txt'), 'utf-8'); } catch (e) {}
  const id = noyau.identiteCandidat(regles + '\n' + cv);
  const tel = (cfg.linkedin && cfg.linkedin.telephone) || id.telephone || '';
  const memoire = lireMemoire(ROOT);
  const aRemplir = champs.filter((c) => !c.sensible && !c.accord);

  const souvenirs = {};
  aRemplir.forEach((c) => { const m = memoire[norm(c.label)]; if (m && m.valeur) souvenirs[c.id] = m.valeur; });

  let propositions = {};
  const aDemander = aRemplir.filter((c) => !souvenirs[c.id] && c.type !== 'file');
  if (aDemander.length) {
    const prompt = 'Tu aides un candidat à remplir un formulaire de candidature en ligne.\n\n'
      + 'IDENTITÉ : nom ' + (id.nom || 'inconnu') + ', e-mail ' + (id.email ? id.email.toLowerCase() : 'inconnu') + ', téléphone ' + (tel || 'inconnu') + '\n\n'
      + 'CV :\n' + cv.slice(0, 7000) + '\n\n'
      + 'PAGE (titre « ' + titre + ' ») :\n' + texte.slice(0, 3000) + '\n\n'
      + 'CHAMPS DU FORMULAIRE :\n' + aDemander.map((c) => c.id + ' | ' + c.type + ' | « ' + c.label + ' »' + (c.options ? ' | options : ' + c.options.join(' / ') : '') + (c.requis ? ' | obligatoire' : '')).join('\n') + '\n\n'
      + 'Règles :\n'
      + '- Uniquement ce que disent l\'identité et le CV. N\'invente rien : si l\'information manque (date de naissance, adresse, prétentions, disponibilité…), valeur vide et note « à compléter ».\n'
      + '- Prénom et nom séparés quand le formulaire les sépare.\n'
      + '- select et radio : la valeur est exactement l\'une des options, ou vide.\n'
      + '- checkbox : « oui » ou « non ».\n'
      + '- Années d\'expérience : le nombre exact que donne le CV, puis la tranche qui le contient (9 ans va dans « 6 à 10 ans », pas dans « plus de 10 ans »).\n'
      + '- Question ouverte (motivation, présentation) : 3 à 5 phrases sincères tirées du CV et de la page, à la première personne, sans chiffre absent du CV.\n'
      + '- Tout en français, sauf si le formulaire est en anglais.\n'
      + 'Réponds avec ce JSON : {"reponses":[{"id":"","valeur":"","source":"identite | cv | redige | inconnu","note":"courte remarque, ou vide"}]}';
    try {
      const brut = await noyau.appelIA(prompt, { ia: cfg.ia || {}, json: true, maxTokens: 3000, temperature: 0.3, log: require('../config/cli').service('Joker') });
      const j = noyau.parseJsonIA(brut) || {};
      const liste = Array.isArray(j.reponses) ? j.reponses : (Object.values(j).find(Array.isArray) || []);
      liste.forEach((r) => { if (r && r.id) propositions[r.id] = r; });
    } catch (e) {
      champs.erreurIA = e.message;
    }
  }

  const cvPath = (() => { try { return noyau.cheminCv(cfg, ROOT); } catch (e) { return ''; } })();
  const mAns = cv.match(/(\d{1,2})\s*\+?\s*ans d.exp[ée]rience/i);
  const annees = mAns ? parseInt(mAns[1], 10) : null;
  champs.forEach((c) => {
    if (c.sensible) { c.proposition = ''; c.note = 'À remplir toi-même dans le navigateur.'; return; }
    if (c.accord) { c.proposition = ''; c.note = 'Case d\'acceptation : à toi de la cocher si tu es d\'accord.'; return; }
    if (c.type === 'file') {
      const cvOk = cvPath && fs.existsSync(cvPath);
      const estCv = /cv|curriculum|resume|r[ée]sum[ée]/i.test(c.label) || !/lettre|motivation|cover|photo|dipl/i.test(c.label);
      c.proposition = cvOk && estCv ? 'CV' : '';
      c.note = cvOk && estCv ? 'Joindre ' + path.basename(cvPath) : 'Fichier à joindre toi-même.';
      c.source = 'cv';
      return;
    }
    if (souvenirs[c.id]) { c.proposition = souvenirs[c.id]; c.source = 'memoire'; c.note = 'Déjà validé sur un autre site.'; return; }
    const r = propositions[c.id] || {};
    let v = r.valeur == null ? '' : String(r.valeur).trim();
    if (c.options && v) { const k = noyau.apparierOption(c.options, v); v = k >= 0 ? c.options[k] : ''; }
    // L'IA classait « 9 ans » dans « Plus de 10 ans » malgré la consigne : la
    // tranche se choisit ici, à partir du chiffre écrit dans le CV.
    if (c.options && annees != null && /exp[ée]rience/i.test(c.label)) {
      const t = c.options.find((o) => { const b = tranche(o); return b && annees >= b[0] && annees <= b[1]; });
      if (t) v = t;
    }
    if (c.type === 'checkbox') v = /^(oui|yes|true|1)$/i.test(v) ? 'oui' : v ? 'non' : '';
    c.proposition = v;
    c.source = norm(r.source || (v ? 'cv' : 'inconnu')).split(' ')[0];
    if (c.type === 'email') v = v.toLowerCase();
    c.note = r.note || (v ? '' : 'À compléter.');
  });
  return { champs, titre, url: S.page.url(), erreurIA: champs.erreurIA || '' };
}

// ── Remplissage, champ par champ, après validation ─────────────────────────
async function remplir(ROOT, noyau, lireConfig, demandes) {
  if (!S.page || S.page.isClosed()) throw new Error('Aucun site ouvert.');
  const cfg = lireConfig();
  const memoire = lireMemoire(ROOT);
  const resultats = [];
  for (const d of (Array.isArray(demandes) ? demandes : [])) {
    const c = S.champs.find((x) => x.id === d.id);
    if (!c) { resultats.push({ id: d.id, ok: false, erreur: 'Champ introuvable : relis le formulaire.' }); continue; }
    if (c.sensible) { resultats.push({ id: c.id, ok: false, erreur: 'Champ sensible : remplis-le toi-même.' }); continue; }
    const cadre = S.page.frames()[c.cadre];
    const valeur = String(d.valeur == null ? '' : d.valeur);
    try {
      if (!cadre) throw new Error('Le cadre du formulaire a changé : relis le formulaire.');
      if (c.type === 'radio') {
        const k = c.options.indexOf(valeur);
        if (k < 0) throw new Error('Option inconnue.');
        await cadre.locator('[data-joker="' + c.id + '_' + k + '"]').check({ force: true, timeout: 5000 });
      } else {
        const el = cadre.locator('[data-joker="' + c.id + '"]');
        if (c.type === 'select') {
          await el.selectOption({ label: valeur }, { timeout: 5000 }).catch(() => el.selectOption(valeur, { timeout: 5000 }));
        } else if (c.type === 'checkbox') {
          if (valeur === 'oui') await el.check({ force: true, timeout: 5000 }); else await el.uncheck({ force: true, timeout: 5000 });
        } else if (c.type === 'file') {
          const p = noyau.cheminCv(cfg, ROOT);
          if (valeur !== 'CV' || !fs.existsSync(p)) throw new Error('Aucun CV à joindre.');
          await el.setInputFiles(p, { timeout: 5000 });
        } else {
          await el.fill(valeur, { timeout: 5000 });
          // Certains formulaires ne valident un champ qu'à la sortie.
          await el.dispatchEvent('blur').catch(() => {});
        }
      }
      // Seules les réponses courtes servent ailleurs : une lettre de
      // motivation écrite pour la SNCF n'a rien à faire chez un autre recruteur.
      if (c.type !== 'file' && c.type !== 'textarea' && !c.accord && valeur && valeur.length <= 120 && norm(c.label)) memoire[norm(c.label)] = { valeur, libelle: c.label, le: new Date().toISOString() };
      resultats.push({ id: c.id, ok: true });
    } catch (e) {
      resultats.push({ id: c.id, ok: false, erreur: String(e.message || e).split('\n')[0].slice(0, 160) });
    }
  }
  ecrireMemoire(ROOT, memoire);
  garderSession(ROOT);
  return { resultats };
}

// Routes /joker et /api/joker/*. Rend true quand la requête est traitée.
async function gererJoker(req, res, url, outils) {
  const { ROOT, noyau, lireConfig, lireCorpsJson, envoyerJson } = outils;
  const p = url.pathname;
  if (req.method === 'GET' && p === '/joker') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(fs.readFileSync(path.join(__dirname, 'joker.html'), 'utf-8'));
    return true;
  }
  if (!p.startsWith('/api/joker/')) return false;
  try {
    if (req.method === 'GET' && p === '/api/joker/ecran') {
      const img = await capture();
      if (!img) { res.writeHead(204); res.end(); return true; }
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store', 'X-Url': encodeURIComponent(S.page ? S.page.url() : '') });
      res.end(img);
      return true;
    }
    if (req.method === 'GET' && p === '/api/joker/etat') { envoyerJson(res, 200, { ouvert: !!(S.page && !S.page.isClosed()), url: S.page && !S.page.isClosed() ? S.page.url() : '', largeur: LARGEUR, hauteur: HAUTEUR }); return true; }
    if (req.method === 'POST' && p === '/api/joker/ouvrir') { const b = await lireCorpsJson(req); if (!String(b.cible || '').trim()) throw new Error('Donne une adresse ou un nom de site.'); envoyerJson(res, 200, await ouvrir(ROOT, b.cible)); return true; }
    if (req.method === 'POST' && p === '/api/joker/action') { envoyerJson(res, 200, await action(ROOT, await lireCorpsJson(req))); return true; }
    if (req.method === 'POST' && p === '/api/joker/analyser') { envoyerJson(res, 200, await analyser(ROOT, noyau, lireConfig)); return true; }
    if (req.method === 'POST' && p === '/api/joker/remplir') { const b = await lireCorpsJson(req); envoyerJson(res, 200, await remplir(ROOT, noyau, lireConfig, b.champs)); return true; }
    if (req.method === 'POST' && p === '/api/joker/fermer') { if (_agent) _agent.arreter(); await fermer(ROOT); envoyerJson(res, 200, { ok: true }); return true; }
    // L'agent : il va seul jusqu'au formulaire.
    const agent = _agent || (_agent = creerAgent(S, { ROOT, noyau, lireConfig, garderSession: () => garderSession(ROOT) }));
    if (req.method === 'GET' && p === '/api/joker/agent') { envoyerJson(res, 200, agent.etat()); return true; }
    if (req.method === 'POST' && p === '/api/joker/agent/lancer') { const b = await lireCorpsJson(req); agent.demarrer(b.objectif); envoyerJson(res, 200, agent.etat()); return true; }
    if (req.method === 'POST' && p === '/api/joker/agent/arreter') { agent.arreter(); envoyerJson(res, 200, agent.etat()); return true; }
    if (req.method === 'POST' && p === '/api/joker/agent/continuer') { const b = await lireCorpsJson(req); await agent.continuer(b.reponse, b.identifiants); envoyerJson(res, 200, agent.etat()); return true; }
    if (req.method === 'GET' && p === '/api/joker/comptes') { envoyerJson(res, 200, { comptes: agent.comptes() }); return true; }
  } catch (e) {
    envoyerJson(res, 500, { erreur: String(e.message || e).split('\n')[0].slice(0, 300) });
    return true;
  }
  return false;
}

module.exports = { gererJoker, fermer };
