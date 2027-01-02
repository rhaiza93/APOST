// ═══════════════════════════════════════════════════════════════════════════
//  Agent du Joker : il va seul jusqu'au formulaire de candidature.
//  À chaque étape, il lit la page (texte et éléments cliquables), demande à
//  l'IA quoi faire, l'exécute, et recommence. Il crée le compte quand le site
//  l'exige, lit le code de confirmation dans Gmail, remplit le formulaire.
//  Il s'arrête et rend la main pour un captcha, une information que le CV ne
//  donne pas, et avant le clic qui envoie la candidature.
// ═══════════════════════════════════════════════════════════════════════════
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { ecrireFichier, lireJson } = require('../config/fichiers');

const ETAPES_MAX = 45;
const VERBE = { cliquer: 'Clic sur', remplir: 'Rempli', choisir: 'Choisi dans', cocher: 'Coché', joindre_cv: 'CV joint à', touche: 'Touche', defiler: 'Défilement', aller: 'Ouverture de', attendre: 'Attente', code_email: 'Code saisi dans', lien_email: 'Lien de confirmation ouvert' };

function cheminComptes(ROOT) { return path.join(ROOT, 'config', 'auth-joker-comptes.json'); }
function lireComptes(ROOT) { return lireJson(cheminComptes(ROOT), {}) || {}; }
function ecrireComptes(ROOT, c) { ecrireFichier(cheminComptes(ROOT), JSON.stringify(c, null, 2)); }

// emploi.sncf.com et compte.sncf.com partagent le même compte : on range par
// domaine principal.
function domaine(url) {
  try { const h = new URL(url).hostname.replace(/^www\./, '').split('.'); return h.slice(-2).join('.'); } catch (e) { return ''; }
}
// Assez fort pour les règles les plus exigeantes (majuscule, chiffre, symbole).
function nouveauMotDePasse() {
  const b = crypto.randomBytes(12).toString('base64').replace(/[+/=]/g, '');
  return b.slice(0, 6) + 'A' + b.slice(6, 10) + 'z7!' + b.slice(10, 13);
}

// ── Lecture de la page, exécutée dans chaque cadre ─────────────────────────
function lireElements(debut) {
  const propre = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const court = (s, n) => { s = propre(s); return s.length > n ? s.slice(0, n) + '…' : s; };
  const visible = (el) => { const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false; const st = getComputedStyle(el); return st.visibility !== 'hidden' && st.display !== 'none' && +st.opacity !== 0; };
  const libelle = (el) => {
    if (el.getAttribute('aria-label')) return el.getAttribute('aria-label');
    const lb = el.getAttribute('aria-labelledby');
    if (lb) { const t = lb.split(/\s+/).map((i) => (document.getElementById(i) || {}).textContent || '').join(' '); if (propre(t)) return t; }
    if (el.id) { const l = document.querySelector('label[for="' + CSS.escape(el.id) + '"]'); if (l && propre(l.textContent)) return l.textContent; }
    const p = el.closest('label'); if (p && propre(p.textContent)) return p.textContent;
    if (el.placeholder) return el.placeholder;
    let n = el.parentElement;
    for (let k = 0; k < 3 && n; k++, n = n.parentElement) { const t = propre(n.innerText); if (t && t.length < 120) return t; }
    return el.name || el.id || '';
  };
  const SEL = 'a[href], button, input, textarea, select, summary, [role=button], [role=link], [role=option], [role=checkbox], [role=radio], [role=combobox], [role=tab], [role=menuitem], [role=switch], [onclick], label';
  const out = [];
  let n = debut;
  const vus = new Set();
  for (const el of document.querySelectorAll(SEL)) {
    if (out.length >= 160) break;
    const tag = el.tagName.toLowerCase();
    const type = (el.type || '').toLowerCase();
    if (tag === 'input' && ['hidden', 'image'].includes(type)) continue;
    // Un champ fichier est souvent caché derrière un bouton « Joindre ».
    if (!(tag === 'input' && type === 'file') && !visible(el)) continue;
    if (tag === 'label') {
      const c = el.control || el.querySelector('input');
      if (!c || visible(c)) continue; // le champ lui-même est déjà listé
    }
    if (vus.has(el)) continue;
    vus.add(el);
    el.setAttribute('data-joker-i', String(n));
    let d = '[' + n + '] ';
    if (tag === 'input' || tag === 'textarea' || tag === 'select') {
      d += (tag === 'input' ? 'champ ' + (type || 'text') : tag === 'select' ? 'liste' : 'zone de texte') + ' « ' + court(libelle(el), 90) + ' »';
      if (el.required || el.getAttribute('aria-required') === 'true') d += ' obligatoire';
      if (tag === 'select') d += ' options: ' + [...el.options].slice(0, 14).map((o) => court(o.text, 30)).join(' | ') + (el.selectedIndex > 0 ? ' (choisi: ' + court(el.options[el.selectedIndex].text, 30) + ')' : '');
      else if (type === 'checkbox' || type === 'radio') d += el.checked ? ' (coché)' : ' (non coché)';
      else if (type === 'password') d += el.value ? ' (déjà rempli)' : ' (vide)';
      else if (type === 'file') d += el.files && el.files.length ? ' (fichier joint)' : ' (aucun fichier)';
      else d += el.value ? ' valeur: « ' + court(el.value, 50) + ' »' : ' (vide)';
    } else {
      const role = el.getAttribute('role') || (tag === 'a' ? 'lien' : tag === 'label' ? 'case' : 'bouton');
      const t = court(el.innerText || el.value || el.getAttribute('aria-label') || el.title || (el.querySelector('img') || {}).alt || '', 80);
      if (!t) continue;
      d += role + ' « ' + t + ' »';
      if (el.getAttribute('aria-expanded')) d += el.getAttribute('aria-expanded') === 'true' ? ' (ouvert)' : ' (fermé)';
      if (el.getAttribute('aria-checked')) d += el.getAttribute('aria-checked') === 'true' ? ' (coché)' : ' (non coché)';
      if (el.disabled || el.getAttribute('aria-disabled') === 'true') d += ' (désactivé)';
    }
    const r = el.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight) d += ' [hors écran]';
    out.push(d);
    n++;
  }
  const captcha = !!document.querySelector('iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="turnstile"], iframe[title*="captcha" i], .g-recaptcha, .h-captcha, #captcha');
  const mdp = [...document.querySelectorAll('input[type=password]')].some(visible);
  return { mdp, elements: out, fin: n, texte: propre(document.body ? document.body.innerText : '').slice(0, 2500), captcha };
}

function creerAgent(S, outils) {
  const { ROOT, noyau, lireConfig, garderSession } = outils;
  // savoir[site] : ce que le candidat a dit de son compte sur ce site
  // (« creer », « manuel » s'il se connecte lui-même, « inconnu »).
  const A = { actif: false, journal: [], pause: null, objectif: '', reponses: [], arret: false, debut: null, etape: 0, savoir: {} };

  const noter = (type, texte) => { A.journal.push({ t: new Date().toISOString(), type, texte: String(texte).slice(0, 600) }); A.journal = A.journal.slice(-150); };

  async function lirePage() {
    const p = S.page;
    const cadres = p.frames();
    let elements = [], texte = '', captcha = false, mdp = false, n = 0;
    const cadreDe = {};
    for (let k = 0; k < cadres.length; k++) {
      try {
        const r = await cadres[k].evaluate(lireElements, n);
        for (let i = n; i < r.fin; i++) cadreDe[i] = k;
        if (r.elements.length && k > 0) elements.push('— dans un cadre intégré :');
        elements = elements.concat(r.elements);
        if (k === 0 || r.elements.length) texte += (texte ? '\n' : '') + r.texte;
        captcha = captcha || r.captcha;
        mdp = mdp || r.mdp;
        n = r.fin;
      } catch (e) { /* cadre en chargement ou d'une autre origine */ }
    }
    return { url: p.url(), titre: await p.title().catch(() => ''), elements: elements.slice(0, 220), texte: texte.slice(0, 3500), captcha, mdp, cadreDe };
  }

  function contexteCandidat(cfg, cv, regles) {
    const id = noyau.identiteCandidat(regles + '\n' + cv);
    const morceaux = String(id.nom || '').split(/\s+/);
    return {
      prenom: morceaux[0] || '', nom: morceaux.slice(1).join(' '),
      email: ((cfg.gmail && cfg.gmail.email) || id.email || '').toLowerCase(),
      telephone: (cfg.linkedin && cfg.linkedin.telephone) || id.telephone || '',
    };
  }

  // Code ou lien de confirmation reçu depuis le début de l'inscription.
  async function lireMail(cfg, site) {
    const g = cfg.gmail || {};
    if (!g.email || !g.appPassword) throw new Error('Gmail n\'est pas configuré dans les Réglages : je ne peux pas lire le code.');
    const { ImapFlow } = require('imapflow');
    const nomSite = site.split('.')[0];
    const depuis = new Date((A.debut || Date.now()) - 2 * 60000);
    for (let essai = 0; essai < 12 && !A.arret; essai++) {
      const client = new ImapFlow({ host: 'imap.gmail.com', port: 993, secure: true, auth: { user: g.email, pass: g.appPassword }, logger: false });
      try {
        await client.connect();
        const lock = await client.getMailboxLock('INBOX');
        try {
          const uids = (await client.search({ since: depuis }, { uid: true })) || [];
          for (const uid of uids.sort((a, b) => b - a).slice(0, 10)) {
            const m = await client.fetchOne(uid, { envelope: true, source: true, internalDate: true }, { uid: true });
            if (!m || (m.internalDate && new Date(m.internalDate) < depuis)) continue;
            const de = (m.envelope.from || []).map((f) => f.address || '').join(' ').toLowerCase();
            const sujet = m.envelope.subject || '';
            if (!de.includes(nomSite) && !sujet.toLowerCase().includes(nomSite)) continue;
            const corps = m.source.toString().replace(/=\r?\n/g, '').replace(/=3D/g, '=');
            const code = (sujet.match(/\b(\d{4,8})\b/) || corps.match(/code[^\d<]{0,60}?(\d{4,8})\b/i) || corps.match(/>\s*(\d{4,8})\s*</) || [])[1];
            const lien = (corps.match(/https?:\/\/[^\s"'<>]+(?:activ|confirm|verif|valid|token)[^\s"'<>]*/i) || [])[0];
            if (code || lien) return { code, lien: lien && lien.replace(/&amp;/g, '&') };
          }
        } finally { lock.release(); }
      } catch (e) {
        if (/auth/i.test(e.message)) throw new Error('Gmail refuse la connexion : vérifie le mot de passe d\'application.');
      } finally { await client.logout().catch(() => {}); }
      await new Promise((ok) => setTimeout(ok, 5000));
    }
    return null;
  }

  async function executer(a, page, cadreDe, cfg, compte) {
    const i = parseInt(a.i, 10);
    const cadre = Number.isFinite(i) ? page.frames()[cadreDe[i]] : null;
    const loc = cadre ? cadre.locator('[data-joker-i="' + i + '"]').first() : null;
    if (['cliquer', 'remplir', 'choisir', 'cocher', 'joindre_cv', 'code_email'].includes(a.type) && !loc) throw new Error('élément [' + a.i + '] introuvable');
    // Les secrets ne passent jamais par l'IA : elle écrit des repères.
    const valeur = String(a.valeur == null ? '' : a.valeur)
      .replace(/\{\{EMAIL\}\}/g, compte.email).replace(/\{\{MOT_DE_PASSE\}\}/g, () => compte.motDePasse());
    switch (a.type) {
      case 'cliquer':
        await loc.scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
        await loc.click({ timeout: 5000 }).catch(() => loc.click({ timeout: 3000, force: true })).catch(() => loc.dispatchEvent('click'));
        break;
      case 'remplir':
        await loc.fill(valeur, { timeout: 5000 }).catch(async () => { await loc.click({ timeout: 3000, force: true }); await page.keyboard.press('Control+A'); await page.keyboard.type(valeur, { delay: 20 }); });
        await loc.dispatchEvent('blur').catch(() => {});
        break;
      case 'choisir':
        // Une liste « maison » n'est pas un <select> : elle s'ouvre d'un clic.
        if (!(await loc.evaluate((e) => e.tagName === 'SELECT').catch(() => false))) { await loc.click({ timeout: 5000, force: true }); break; }
        await loc.selectOption({ label: valeur }, { timeout: 5000 }).catch(async () => {
          const opts = await loc.evaluate((s) => [...s.options].map((o) => o.text.trim()));
          const k = noyau.apparierOption(opts, valeur);
          if (k < 0) throw new Error('option « ' + valeur + ' » absente');
          await loc.selectOption({ index: k }, { timeout: 5000 });
        });
        break;
      case 'cocher':
        if (/^(non|false|0|decocher|décocher)$/i.test(valeur)) await loc.uncheck({ force: true, timeout: 5000 }).catch(() => loc.click({ force: true }));
        else await loc.check({ force: true, timeout: 5000 }).catch(() => loc.click({ force: true }));
        break;
      case 'joindre_cv': {
        const p = noyau.cheminCv(cfg, ROOT);
        if (!fs.existsSync(p)) throw new Error('aucun CV déposé dans les Réglages');
        await loc.setInputFiles(p, { timeout: 5000 });
        break;
      }
      case 'touche': {
        const t = ['Enter', 'Tab', 'Escape', 'ArrowDown', 'ArrowUp'].includes(valeur) ? valeur : 'Enter';
        await page.keyboard.press(t);
        break;
      }
      case 'defiler': await page.mouse.wheel(0, /haut/i.test(valeur) ? -700 : 700); break;
      case 'aller': if (/^https?:\/\//.test(a.url || valeur)) await page.goto(a.url || valeur, { waitUntil: 'commit', timeout: 30000 }); break;
      case 'attendre': await page.waitForTimeout(2500); break;
      case 'code_email': case 'lien_email': {
        noter('info', 'Je lis ta boîte Gmail…');
        const m = await lireMail(cfg, domaine(page.url()));
        if (!m) throw new Error('aucun e-mail de confirmation reçu');
        if (a.type === 'code_email') {
          if (!m.code) throw new Error('e-mail reçu, mais sans code');
          await loc.fill(m.code, { timeout: 5000 }).catch(async () => { await loc.click({ force: true }); await page.keyboard.type(m.code, { delay: 60 }); });
          noter('action', 'Code de confirmation saisi.');
        } else {
          if (!m.lien) throw new Error('e-mail reçu, mais sans lien de confirmation');
          await page.goto(m.lien, { waitUntil: 'commit', timeout: 30000 });
          noter('action', 'Lien de confirmation ouvert.');
        }
        break;
      }
      default: throw new Error('action inconnue « ' + a.type + ' »');
    }
  }

  async function boucle() {
    const cfg = lireConfig();
    let cv = '', regles = '';
    try { const p = noyau.cheminCv(cfg, ROOT); if (fs.existsSync(p)) cv = await noyau.lireTextePdf(p); } catch (e) {}
    try { regles = fs.readFileSync(path.join(ROOT, (cfg.fichiers && cfg.fichiers.regles) || 'config/Regles.txt'), 'utf-8'); } catch (e) {}
    const moi = contexteCandidat(cfg, cv, regles);
    const historique = [];
    let memeEtat = 0, dernierEtat = '';

    while (A.actif && !A.arret && A.etape < ETAPES_MAX) {
      if (A.pause) { await new Promise((ok) => setTimeout(ok, 500)); continue; }
      const page = S.page;
      if (!page || page.isClosed()) { noter('erreur', 'Le navigateur est fermé.'); break; }
      A.etape++;
      await page.waitForLoadState('domcontentloaded', { timeout: 10000 }).catch(() => {});
      await page.waitForTimeout(800);
      let etat;
      try { etat = await lirePage(); } catch (e) { noter('erreur', 'Lecture de la page impossible : ' + e.message); await page.waitForTimeout(1500); continue; }

      const site = domaine(etat.url);
      const comptes = lireComptes(ROOT);
      const compte = {
        email: (comptes[site] && comptes[site].email) || moi.email,
        motDePasse: () => {
          // Créé au premier usage, gardé localement pour les fois suivantes.
          const c = lireComptes(ROOT);
          if (!c[site] && !['creer', 'inconnu'].includes(A.savoir[site])) throw new Error('tu ne m\'as pas dit de créer un compte sur ' + site);
          if (!c[site]) { c[site] = { email: moi.email, motDePasse: nouveauMotDePasse(), creeLe: new Date().toISOString(), url: etat.url }; ecrireComptes(ROOT, c); noter('info', 'Compte enregistré pour ' + site + ' (identifiants dans « Comptes du Joker »).'); }
          return c[site].motDePasse;
        },
      };

      if (etat.captcha) {
        A.pause = { type: 'captcha', message: 'Un captcha est affiché : résous-le dans l\'aperçu, puis clique sur Continuer.' };
        noter('pause', A.pause.message);
        continue;
      }

      // Un champ mot de passe sur un site dont on ne sait rien : se connecter
      // ou s'inscrire, seul le candidat le sait. On ne devine pas.
      if (etat.mdp && !comptes[site] && !A.savoir[site]) {
        A.pause = { type: 'compte', site, message: 'As-tu déjà un compte sur ' + site + ' ?' };
        noter('pause', A.pause.message);
        continue;
      }

      const signature = etat.url + '|' + etat.elements.length + '|' + etat.texte.slice(0, 300);
      memeEtat = signature === dernierEtat ? memeEtat + 1 : 0;
      dernierEtat = signature;
      if (memeEtat >= 3) {
        A.pause = { type: 'bloque', message: 'Je tourne en rond sur cette page. Fais l\'étape toi-même dans l\'aperçu, puis Continuer.' };
        noter('pause', A.pause.message);
        memeEtat = 0;
        continue;
      }

      const prompt = 'Tu pilotes un navigateur pour un candidat qui veut postuler en ligne. Tu vois la page sous forme de texte et d\'éléments numérotés.\n\n'
        + 'OBJECTIF : ' + (A.objectif || 'postuler à l\'offre affichée ; si la page est un site carrières, trouver l\'offre la plus proche du profil et y postuler') + '\n\n'
        + 'CANDIDAT : prénom ' + moi.prenom + ', nom ' + moi.nom + ', e-mail {{EMAIL}}, téléphone ' + moi.telephone + '\n'
        + 'COMPTE SUR ' + site + ' : ' + (comptes[site] ? 'connu : connecte-toi avec {{EMAIL}} et {{MOT_DE_PASSE}}. Si le site les refuse, statut « question »'
          : A.savoir[site] === 'creer' ? 'le candidat n\'en a pas : crée-le avec {{EMAIL}} et {{MOT_DE_PASSE}}'
          : A.savoir[site] === 'inconnu' ? 'le candidat ne sait pas s\'il en a un : essaie de le créer avec {{EMAIL}} et {{MOT_DE_PASSE}} ; si le site répond que l\'e-mail est déjà utilisé, statut « question » et demande-lui'
          : A.savoir[site] === 'manuel' ? 'le candidat se connecte lui-même : ne tape aucun identifiant ; s\'il n\'est toujours pas connecté, statut « question »'
          : 'on ne sait pas encore ; n\'écris aucun identifiant') + '\n'
        + (A.reponses.length ? 'RÉPONSES DONNÉES PAR LE CANDIDAT :\n' + A.reponses.map((r) => '- ' + r).join('\n') + '\n' : '')
        + '\nCV (extrait) :\n' + cv.slice(0, 3500) + '\n\n'
        + 'ACTIONS DÉJÀ FAITES :\n' + (historique.slice(-14).join('\n') || 'aucune') + '\n\n'
        + 'PAGE ACTUELLE : ' + etat.url + ' — « ' + etat.titre + ' »\nTEXTE :\n' + etat.texte + '\n\nÉLÉMENTS :\n' + etat.elements.join('\n') + '\n\n'
        + 'Règles :\n'
        + '- Bandeau de cookies : « Continuer sans accepter » ou « Tout refuser » s\'il existe, sinon le bouton qui ferme.\n'
        + '- Écris {{EMAIL}} et {{MOT_DE_PASSE}} tels quels : ils sont remplacés au moment de taper. N\'invente jamais de mot de passe.\n'
        + '- À l\'inscription, coche les conditions d\'utilisation obligatoires, jamais la newsletter ni les offres partenaires.\n'
        + '- Code reçu par e-mail : action code_email sur le champ du code. Lien de confirmation à cliquer dans un e-mail : action lien_email.\n'
        + '- Remplis uniquement avec le CV et l\'identité. Une information obligatoire absente (date de naissance, adresse, prétentions, disponibilité…) : statut « question » et demande-la dans message. N\'invente rien.\n'
        + '- Civilité, genre, nationalité, situation de handicap : ne les déduis jamais du prénom ni du CV. Facultatif : laisse vide. Obligatoire : statut « question ».\n'
        + '- Question ouverte (motivation, « pourquoi nous rejoindre ») : rédige 3 à 5 phrases sincères à la première personne, tirées du CV et de l\'offre, sans chiffre absent du CV.\n'
        + '- Champ CV ou fichier : joindre_cv.\n'
        + '- Dans le doute sur ce que seul le candidat sait (quelle offre parmi plusieurs proches, mobilité, permis, disponibilité, salaire, une condition particulière à accepter), ne devine pas : statut « question », avec dans choix les réponses fermées possibles (Oui, Non, les options d\'une liste), jamais un format à remplir.\n'
        + '- Le bouton qui ENVOIE la candidature (formulaire rempli, « Envoyer ma candidature », « Valider ma candidature », « Postuler » final) : ne clique pas, statut « pret_a_envoyer » avec son numéro dans i. Les boutons « Postuler » qui ouvrent le formulaire, « Suivant », « Créer mon compte », « Se connecter » : clique-les.\n'
        + '- Plusieurs remplissages possibles par étape, mais au plus UN clic, en dernière action.\n'
        + '- Un élément [hors écran] se clique quand même ; une liste maison s\'ouvre d\'un clic, ses options apparaissent à l\'étape suivante.\n'
        + '- Candidature envoyée et confirmée à l\'écran : statut « termine ».\n'
        + 'Réponds avec ce JSON :\n{"pensee":"ce que tu vois et ce que tu fais, une phrase","actions":[{"type":"cliquer | remplir | choisir | cocher | joindre_cv | touche | defiler | aller | attendre | code_email | lien_email","i":0,"valeur":""}],"statut":"continuer | question | pret_a_envoyer | termine | bloque","i_envoi":null,"message":"pour le candidat, si statut n\'est pas continuer","choix":["réponses possibles, si statut question"]}';

      let j;
      try {
        const brut = await noyau.appelIA(prompt, { ia: cfg.ia || {}, json: true, maxTokens: 2500, temperature: 0.2, prefere: 'Groq', log: require('../config/cli').service('Joker') });
        j = noyau.parseJsonIA(brut);
        if (!j) throw new Error('réponse illisible');
      } catch (e) {
        noter('erreur', 'IA : ' + e.message);
        if (/quota|limit|429/i.test(e.message)) { A.pause = { type: 'bloque', message: 'L\'IA a atteint sa limite. Attends un peu, puis Continuer.' }; continue; }
        await page.waitForTimeout(2000);
        continue;
      }
      if (j.pensee) noter('pensee', j.pensee);

      const actions = (Array.isArray(j.actions) ? j.actions : []).slice(0, 12);
      let navigue = false;
      for (const a of actions) {
        if (A.arret || !a || !a.type) break;
        const desc = a.type + (a.i != null ? ' [' + a.i + ']' : '') + (a.valeur ? ' « ' + (/MOT_DE_PASSE/.test(a.valeur) ? '••••••' : String(a.valeur).slice(0, 60)) + ' »' : '');
        const el = etat.elements.find((e) => e.startsWith('[' + a.i + '] '));
        try {
          await executer(a, page, etat.cadreDe, cfg, compte);
          // Pour le candidat : « Rempli « Prénom » : Camille », sans les numéros internes.
          const cible = el ? (el.match(/« (.*?) »/) || [])[1] || '' : '';
          const v = a.valeur && a.type !== 'cliquer' ? (/MOT_DE_PASSE/.test(a.valeur) ? '••••••' : String(a.valeur).replace('{{EMAIL}}', compte.email).slice(0, 70)) : '';
          noter('action', (VERBE[a.type] || a.type) + (cible ? ' « ' + cible.slice(0, 60) + ' »' : '') + (v && a.type !== 'joindre_cv' ? ' : ' + v : ''));
          historique.push('OK ' + desc + (el ? ' sur ' + el.slice(0, 90) : '') + ' (page ' + etat.url.slice(0, 80) + ')');
        } catch (e) {
          const m = String(e.message).split('\n')[0].slice(0, 120);
          noter('erreur', desc + ' : ' + m);
          historique.push('ÉCHEC ' + desc + ' : ' + m);
          break;
        }
        if (['cliquer', 'aller', 'touche', 'lien_email'].includes(a.type)) { navigue = true; break; }
      }
      garderSession(ROOT);

      // Après un clic, la page a changé : un statut « question » ou « bloque »
      // décidé sur l'ancienne page n'a plus de sens (il attendait un code
      // de confirmation que le site ne demandait pas).
      let statut = String(j.statut || 'continuer');
      if (navigue && (statut === 'question' || statut === 'bloque')) statut = 'continuer';
      if (statut === 'pret_a_envoyer') {
        A.pause = { type: 'envoi', i: j.i_envoi, cadreDe: etat.cadreDe, message: j.message || 'Le formulaire est rempli. Vérifie dans l\'aperçu, puis envoie.' };
        noter('pause', A.pause.message);
      } else if (statut === 'question' || statut === 'bloque') {
        A.pause = { type: statut, message: j.message || 'J\'ai besoin de toi pour continuer.', choix: (Array.isArray(j.choix) ? j.choix : []).map((c) => String(c).slice(0, 80)).filter((c) => c && !/^r[ée]ponses possibles/i.test(c)).slice(0, 5) };
        noter('pause', A.pause.message);
      } else if (statut === 'termine') {
        noter('fin', j.message || 'Candidature envoyée.');
        break;
      }
    }
    if (A.etape >= ETAPES_MAX) noter('fin', 'Arrêt après ' + ETAPES_MAX + ' étapes. Reprends la main dans l\'aperçu, ou relance le Joker.');
    if (A.arret) noter('fin', 'Arrêté.');
    A.actif = false; A.pause = null;
  }

  return {
    demarrer(objectif) {
      if (A.actif) throw new Error('Le Joker est déjà en route.');
      if (!S.page || S.page.isClosed()) throw new Error('Ouvre d\'abord un site.');
      Object.assign(A, { actif: true, arret: false, pause: null, journal: [], reponses: [], savoir: {}, etape: 0, objectif: String(objectif || '').slice(0, 300), debut: Date.now() });
      noter('info', 'C\'est parti' + (A.objectif ? ' : ' + A.objectif : '') + '.');
      boucle().catch((e) => { noter('erreur', e.message); A.actif = false; A.pause = null; });
    },
    arreter() { A.arret = true; A.pause = null; },
    async continuer(reponse, identifiants) {
      if (!A.pause) return;
      const p = A.pause;
      if (p.type === 'compte') {
        if (reponse === 'identifiants') {
          const email = String((identifiants && identifiants.email) || '').trim(), mdp = String((identifiants && identifiants.motDePasse) || '');
          if (!email || !mdp) throw new Error('Donne l\'e-mail et le mot de passe du compte.');
          const c = lireComptes(ROOT);
          c[p.site] = { email, motDePasse: mdp, creeLe: new Date().toISOString(), fourni: true };
          ecrireComptes(ROOT, c);
          noter('info', 'Je me connecte avec ton compte ' + email + '.');
        } else if (['creer', 'manuel', 'inconnu'].includes(reponse)) {
          A.savoir[p.site] = reponse;
          noter('info', reponse === 'creer' ? 'Je crée ton compte.' : reponse === 'manuel' ? 'Connecte-toi dans l\'aperçu, je reprends ensuite.' : 'J\'essaie de créer le compte ; si ton e-mail est déjà inscrit, je te redemande.');
        } else throw new Error('Réponse inattendue.');
        // Il se connecte lui-même : on attend qu'il le dise.
        A.pause = reponse === 'manuel' ? { type: 'bloque', message: 'Connecte-toi dans l\'aperçu, puis clique sur Continuer.' } : null;
        return;
      }
      if (p.type === 'envoi' && reponse === '__envoyer__') {
        const i = parseInt(p.i, 10);
        const cadre = Number.isFinite(i) && S.page ? S.page.frames()[p.cadreDe[i]] : null;
        if (!cadre) throw new Error('Je ne retrouve pas le bouton d\'envoi : clique-le toi-même dans l\'aperçu.');
        await cadre.locator('[data-joker-i="' + i + '"]').first().click({ timeout: 5000 }).catch(() => cadre.locator('[data-joker-i="' + i + '"]').first().click({ force: true, timeout: 3000 }));
        noter('action', 'Candidature envoyée à ta demande.');
      } else if (reponse && reponse !== '__envoyer__') {
        A.reponses.push(String(reponse).slice(0, 500));
        noter('info', 'Ta réponse : ' + String(reponse).slice(0, 200));
      }
      A.pause = null;
    },
    etat() { return { actif: A.actif, pause: A.pause && { type: A.pause.type, message: A.pause.message, choix: A.pause.choix || [], site: A.pause.site || '' }, journal: A.journal, etape: A.etape }; },
    comptes() { return Object.entries(lireComptes(ROOT)).map(([site, c]) => ({ site, email: c.email, motDePasse: c.motDePasse, creeLe: c.creeLe })); },
  };
}

module.exports = { creerAgent };
