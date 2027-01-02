// Fonctions d'envoi des robots, exercees sur des pages HTML locales.
const { chargerRobot, navigateur, ouvrir } = require('./qa/banc');
const N = require('./noyau');
let ok = 0, ko = 0;
const t = (nom, vrai, vu) => { if (vrai) ok++; else { ko++; console.log('  ECHEC ' + nom + (vu === undefined ? '' : ' : ' + JSON.stringify(vu))); } };

// Formulaire dont le clic d'envoi execute « suite » ; n compte les envois.
const formulaire = (suite, avant = '') => `<!doctype html><meta charset=utf-8><body><h1>Postuler</h1>${avant}
<label for=l>Lettre de motivation</label><textarea id=l></textarea>
<button type=button onclick="window.n=(window.n||0)+1;${suite}">Envoyer ma candidature</button><p id=r></p></body>`;
const dire = (texte, ms = 0) => `setTimeout(()=>{document.getElementById('r').innerText='${texte}'},${ms})`;
const remplacer = (texte, ms = 0) => `setTimeout(()=>{document.body.innerText='${texte}'},${ms})`;

(async () => {
  const nav = await navigateur();
  if (!nav) { console.log('envoi : aucun navigateur, pages locales non testees'); return; }
  try {
    const essai = async (url, html, fn) => {
      const page = await ouvrir(nav, url, html);
      try { const issue = await fn(page); return { issue, n: await page.evaluate(() => window.n || 0).catch(() => null) }; }
      finally { await page.context().close(); }
    };

    // ── La Secu Recrute ──
    const laSecu = async () => {
      const ls = chargerRobot('LaSecuRecrute');
      const secu = (html) => essai('https://www.lasecurecrute.fr/formulaire-de-candidature.html', html, (p) => ls('remplirEtEnvoyerCandidature')(p, 'Bonjour, voici ma lettre.', { nom: 'Poste' }));
      let r = await secu(formulaire(remplacer('Votre candidature a bien été envoyée.', 600)));
      t('LaSecu : confirmation lue', r.issue === 'envoyee', r);
      r = await secu(formulaire(remplacer("Votre candidature n\\'a pas pu être envoyée.")));
      t('LaSecu : un refus ne vaut pas un envoi', r.issue !== 'envoyee', r);
      r = await secu(formulaire('', '<p>Votre candidature sera transmise au recruteur.</p>'));
      t('LaSecu : une phrase deja la avant le clic ne prouve rien', r.issue !== 'envoyee', r);
    };

    // ── France Travail ──
    const franceTravail = async () => {
      const ft = chargerRobot('FranceTravail');
      const fra = (html) => essai('https://candidat.francetravail.fr/postuler', html, (p) => ft('remplirEtEnvoyerCandidature')(p, 'Bonjour, voici ma lettre.'));
      let r = await fra(formulaire(remplacer('Votre candidature a bien été envoyée.')));
      t('FranceTravail : confirmation lue', r.issue === true, r);
      r = await fra(formulaire(dire('Votre candidature a bien été envoyée.', 1200)));
      t('FranceTravail : confirmation lente lue', r.issue === true && r.n === 1, r);
      r = await fra(formulaire(dire('Votre candidature a bien été envoyée.', 1200), '<p>Veuillez relire votre lettre avant envoi.</p>'));
      t('FranceTravail : une consigne fixe ne fait pas envoyer deux fois', r.issue === true && r.n === 1, r);
      r = await fra(formulaire('', '<p>Veuillez relire votre lettre avant envoi.</p>'));
      t('FranceTravail : sans reponse du site, à vérifier et jamais renvoyee', r.issue === 'inconnue' && r.n === 1, r);
      r = await fra(formulaire(dire('Veuillez confirmer la validité de vos coordonnées.')));
      t('FranceTravail : une vraie demande du site relance une fois', r.issue === false && r.n === 2, r);
    };

    // ── Formulaires qui s'ouvrent lentement ──
    const pagesLentes = async () => {
      const tard = (html, ms) => `setTimeout(()=>document.body.insertAdjacentHTML('beforeend',${JSON.stringify(html).replace(/"/g, '&quot;')}),${ms})`;
      let p = await ouvrir(nav, 'https://exemple.test/', `<body onload="${tard('<p id=x>la</p>', 900)}"></body>`);
      t('un element lent est attendu', await N.visibleSous(p.locator('#x'), 4000) === true);
      t('un element absent ne bloque pas', await N.visibleSous(p.locator('#y'), 300) === false);
      await p.context().close();
      const kx = chargerRobot('Kicklox');
      kx('remplirModale = async () => true');
      const modale = '<div class=ReactModal__Content><button onclick="document.body.innerText=\'Félicitations, votre candidature a bien été prise en compte !\'">Postuler</button></div>';
      let r = await essai('https://www.kicklox.com/mission/1', `<body><button class=Mission__actionApply onclick="${tard(modale, 1500)}">Postuler à cette offre</button></body>`, (q) => kx('postuler')(q, {}, 'Bonjour', ''));
      t('Kicklox : fenêtre lente attendue', r.issue.ok === true, r);
      const ap = chargerRobot('Apec');
      ap('remplirFormulaireCandidature = async () => true'); ap('envoyerCandidature = async () => \'envoyee\'');
      r = await essai('https://www.apec.fr/offre', `<body><a class=btn-primary href="#postuler-a-une-offre" onclick="${tard('<div class=poursuivez-candidature><button onclick="setTimeout(()=>{document.body.innerHTML=\'<div id=candidature_cards>formulaire</div>\'},1200)">Poursuivre</button></div>', 1200)}">Postuler</a></body>`, (q) => ap('postuler')(q, { lienPostuler: 'x' }, 'Bonjour', ''));
      t('Apec : pages lentes attendues', r.issue.ok === true, r);
    };

    // ── LinkedIn : questions de la fenetre de candidature ──
    const linkedIn = async () => {
      const dialogue = (corps) => `<body><div role=dialog>${corps}<button onclick="window.choix=[...document.querySelectorAll('select')].map(s=>s.value).join();window.n=1;document.body.innerText='Votre candidature a été envoyée.'">Envoyer la candidature</button></div></body>`;
      const q1 = '<label for=s>Niveau d\'anglais</label><select id=s><option>Sélectionner</option><option>Débutant</option><option> Courant </option></select>';
      const lk = chargerRobot('Linkedin', { ia: async () => '{"reponse":"Courant"}' });
      let r = await essai('https://www.linkedin.com/jobs/view/1', dialogue(q1), async (q) => [await lk('remplirCandidatureLinkedIn')(q, '', 1).catch(N.aLaMain(() => {})), await q.evaluate(() => window.choix)]);
      t('LinkedIn : la réponse de l\'IA est choisie', r.issue[0] === 'Envoyée' && r.issue[1] === 'Courant', r);
      const muet = chargerRobot('Linkedin', { ia: async () => '{}' });
      r = await essai('https://www.linkedin.com/jobs/view/1', dialogue('<label for=i>Combien d\'années ?</label><input id=i type=number>'), (q) => muet('remplirCandidatureLinkedIn')(q, '', 1).catch(N.aLaMain(() => {})));
      t('LinkedIn : IA muette, rien n\'est envoyé', /^À faire manuellement/.test(r.issue) && !r.n, r);
    };

    // Cote a cote, chacun dans ses onglets : l'un apres l'autre, c'etait 40 secondes.
    await Promise.all([laSecu(), franceTravail(), pagesLentes(), linkedIn()]);
  } finally { await nav.close(); }
  console.log(ok + ' reussis, ' + ko + ' echoues.');
  if (ko) process.exitCode = 1;
})();
