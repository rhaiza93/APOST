// Pannes et reprises : coupures, acces simultanes, IA en panne, robot fige.
// Lancer avec :  node config/fiabilite.test.js
// Rien ne touche a tes fichiers : une copie du noyau tourne dans un dossier temporaire.
process.env.APOST_IA_INTERVALLE_MS = '1';
const fs = require('fs'), os = require('os'), path = require('path'), https = require('https');
const { spawnSync } = require('child_process');
const { EventEmitter } = require('events');
const N = require('./noyau');
const { analyserCsv, lireSuivi } = require('./csv');
const { lireJson } = require('./fichiers');

let ok = 0, ko = 0;
const t = (nom, vrai, vu) => { if (vrai) ok++; else { ko++; console.log('  ECHEC ' + nom + (vu === undefined ? '' : ' : ' + JSON.stringify(vu))); } };
const TETE = 'Source;ID_offre;Lien offre;date_scrap;TJM;lieu;duree;nom;Employeur;score;justification;lettre_motivation;etat_traitement;candidature';
const H = TETE.split(';');
const offre = (lien, plus) => ({ Source: 'Apec', 'Lien offre': lien, nom: 'Comptable', etat_traitement: 'OK', candidature: 'Non', ...plus });
const dossiers = [];
const nouveau = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'apost-')); dossiers.push(d); return d; };

// Une installation jetable : le vrai noyau, un faux robot, un suivi fictif.
function installation() {
  const d = nouveau();
  for (const x of ['config', 'scripts', 'output', 'log']) fs.mkdirSync(path.join(d, x));
  for (const f of fs.readdirSync(__dirname)) if (/\.js$/.test(f) && !/\.test\.js$/.test(f)) fs.copyFileSync(path.join(__dirname, f), path.join(d, 'config', f));
  fs.mkdirSync(path.join(d, 'assets', 'ui'), { recursive: true });
  fs.copyFileSync(path.join(__dirname, '..', 'assets', 'ui', 'chiffres.js'), path.join(d, 'assets', 'ui', 'chiffres.js'));
  return { d, suivi: path.join(d, 'output', 'Suivi.csv'), clics: path.join(d, 'log', 'Apec.envois.json') };
}
function robot(i, code = '', env = {}) {
  const f = path.join(i.d, 'scripts', 'Apost_Apec.js');
  fs.writeFileSync(f, "const noyau = require('../config/noyau'); const j = noyau.creerJournal('Apec');\n" + code);
  const r = spawnSync(process.execPath, [f], { encoding: 'utf-8', timeout: 30000, env: { ...process.env, ...env } });
  return { code: r.status, texte: r.stdout + r.stderr };
}
const lignesDe = (f) => analyserCsv(fs.readFileSync(f, 'utf-8'));
const finDe = (f, lien) => { const l = lignesDe(f).filter((x) => x[2] === lien).pop(); return l && l[13]; };
const COUPURE = "process.kill(process.pid, 'SIGKILL');";
const clic = (lien, onglet = '') => `noyau.offreEnCours(${JSON.stringify(offre(lien))}, '${onglet}'); noyau.clicEnvoi('${onglet}');`;
const verrouille = (f, faire) => { fs.chmodSync(f, 0o444); try { return faire(); } finally { fs.chmodSync(f, 0o666); } };

(async () => {
  // ── Ecritures interrompues ──
  {
    const d = nouveau(), csv = path.join(d, 'Suivi.csv');
    fs.writeFileSync(csv, TETE + '\nApec;1;https://x.test/1');          // derniere ligne sans retour
    N.ecrireLigneCsv(csv, H, offre('https://x.test/2'));
    t('ligne ajoutee apres une fin sans retour', lignesDe(csv).some((l) => l[2] === 'https://x.test/2'), lignesDe(csv));

    fs.writeFileSync(csv, TETE + '\nApec;1;https://x.test/1;;;;;;;;;"Bonjour,\nje vous ec');
    t('guillemet reste ouvert : repere', N.reparerSuivi(csv) === true);
    N.ecrireLigneCsv(csv, H, offre('https://x.test/2'));
    t('la ligne suivante n\'est plus avalee', lignesDe(csv).length === 3, lignesDe(csv).length);
    t('suivi sain laisse tel quel', N.reparerSuivi(csv) === false);
    fs.writeFileSync(csv, TETE + '\nIndeed;1;https://x.test/1;;;;;;;;;"Bonjour, coup');   // un autre robot, coupe pendant que celui-ci tourne
    N.ecrireLigneCsv(csv, H, offre('https://x.test/2'));
    t('lettre coupee en cours de passage : l\'offre suivante reste lisible', lignesDe(csv).length === 3, lignesDe(csv));

    fs.writeFileSync(csv, Buffer.concat([Buffer.from(TETE + '\n'), Buffer.alloc(40)]));
    N.reparerSuivi(csv);
    t('zeros d\'une coupure de courant retires', fs.readFileSync(csv, 'utf-8') === TETE + '\n');

    const vrai = fs.renameSync, f = path.join(d, 'config.json');
    let refus = 2;
    fs.writeFileSync(f, 'ancien');
    fs.renameSync = (...a) => { if (refus-- > 0) { const e = new Error('tenu'); e.code = 'EPERM'; throw e; } return vrai(...a); };
    try { N.ecrireFichier(f, 'nouveau'); } finally { fs.renameSync = vrai; }
    t('remplacement retente quand le fichier est tenu', refus === -1 && fs.readFileSync(f, 'utf-8') === 'nouveau' && !fs.readdirSync(d).some((x) => /\.tmp$/.test(x)), refus);

    const j = path.join(d, 'liste.json'), dire = console.error;
    fs.writeFileSync(j, '{"faites":[{"lien":"x"');
    console.error = () => {};
    try { t('fichier abime : copie gardee avant la valeur par defaut', lireJson(j, null) === null && fs.readFileSync(j + '.illisible', 'utf-8').includes('"x"')); } finally { console.error = dire; }
    t('fichier absent : valeur par defaut', lireJson(path.join(d, 'absent.json'), 7) === 7);
    // Tenu par un autre programme : rendre une liste vide la ferait enregistrer par-dessus.
    const occupe = path.join(d, 'occupe.json'), lire = fs.readFileSync;
    fs.writeFileSync(occupe, '{"faites":[1,2]}');
    const tenir = (fois, fn) => { fs.readFileSync = (...a) => { if (a[0] === occupe && fois-- > 0) throw Object.assign(new Error('occupe'), { code: 'EBUSY' }); return lire(...a); }; try { return fn(); } catch (e) { return e.message; } finally { fs.readFileSync = lire; } };
    t('fichier occupe un instant : lu quand meme', tenir(2, () => lireJson(occupe, {}).faites.length) === 2);
    t('fichier occupe longtemps : refus, jamais une liste vide', /occupé par un autre programme/.test(tenir(99, () => lireJson(occupe, {}))));

    const fsync = fs.fsyncSync; let forces = 0;
    fs.fsyncSync = (x) => { forces++; return fsync(x); };
    try { N.ecrireFichier(f, 'a'); N.ecrireLigneCsv(csv, H, offre('https://x.test/3')); } finally { fs.fsyncSync = fsync; }
    t('contenu force sur le disque', forces === 2, forces);

    // Deux robots au premier lancement : entre le test et la creation, l'autre a ecrit.
    const neuf = path.join(d, 'Neuf.csv'), existe = fs.existsSync;
    fs.writeFileSync(neuf, TETE + '\nIndeed;1;https://x.test/autre;;;;;;;;;;OK;Oui\n');
    fs.existsSync = (x) => (x === neuf ? false : existe(x));
    try { N.ecrireLigneCsv(neuf, H, offre('https://x.test/4')); } finally { fs.existsSync = existe; }
    t('la ligne de l\'autre robot survit', lignesDe(neuf).length === 3, lignesDe(neuf).length);
  }
  {
    const i = installation();
    fs.writeFileSync(i.suivi, TETE + '\n');
    fs.writeFileSync(path.join(i.d, 'output', 'Suivi.en-attente.csv.999999'), 'Apec;1;https://x.test/mis-de-cote;;;;;;;;;;OK;Oui\n');
    const r = robot(i);
    t('attente d\'un robot tue : recollee', finDe(i.suivi, 'https://x.test/mis-de-cote') === 'Oui' && !fs.readdirSync(path.join(i.d, 'output')).some((f) => /en-attente/.test(f)), r);

    const attente = path.join(i.d, 'output', 'Suivi.en-attente.csv.999999');
    const lettre = 'Apec;2;https://x.test/5;;;;;"Poste ""B""";;80;;"Bonjour,\n\nVoici.";OK;Oui', notee = 'Apec;1;https://x.test/4;;;;;;;;;;OK;Oui';
    fs.writeFileSync(i.suivi, TETE + '\n' + notee + '\n');
    fs.writeFileSync(attente, notee + '\n' + lettre + '\n');
    robot(i);
    t('recollage interrompu : offre entiere, sans doublon', fs.readFileSync(i.suivi, 'utf-8') === TETE + '\n' + notee + '\n' + lettre + '\n', fs.readFileSync(i.suivi, 'utf-8'));
    fs.writeFileSync(attente, notee.replace('/4', '/6') + '\n');
    const bloque = verrouille(i.suivi, () => robot(i, "console.log('IL PART');"));
    t('des offres a recoller et un suivi verrouille : le robot ne part pas', bloque.code === 1 && !/IL PART/.test(bloque.texte), bloque);
    robot(i);
    t('... et elles rejoignent le suivi ensuite', finDe(i.suivi, 'https://x.test/6') === 'Oui');

    fs.writeFileSync(i.suivi, TETE.replace(/;/g, ',') + '\nApec,1,https://x.test/1,,,,,,,,,,OK,Oui\n');
    const v = robot(i);
    t('suivi reenregistre avec des virgules : le robot ne part pas', v.code === 1 && /postulerait deux fois/.test(v.texte), v);
    fs.writeFileSync(i.suivi, '\ufeff' + TETE + ';Ma note\r\nApec;1;https://x.test/1;;;;;;;;;;OK;Oui;rappeler\r\n');
    t('colonne ajoutee a la fin : accepte', robot(i).code === 0);
  }
  // ── Jamais deux candidatures ──
  {
    const i = installation(), lien = 'https://x.test/offre/12';
    fs.writeFileSync(i.suivi, TETE + '\nApec;1;' + lien + ';;;;;;;;;;OK;Échec\n');
    fs.writeFileSync(i.clics, JSON.stringify([offre(lien)]));
    robot(i);
    t('echec d\'hier, retente, coupe apres le clic : a verifier', finDe(i.suivi, lien) === 'À vérifier', finDe(i.suivi, lien));
    for (const issue of ['KO;Non compatible', 'Expirée;Non', ';']) {
      fs.writeFileSync(i.suivi, TETE + '\nApec;1;' + lien + ';;;;;;;;;;' + issue + '\n');
      robot(i, clic(lien) + COUPURE);
      robot(i); robot(i);
      t('ancienne ligne « ' + issue + ' », retentee puis coupee : a verifier, une seule fois', lignesDe(i.suivi).filter((l) => l[13] === 'À vérifier').length === 1, lignesDe(i.suivi));
    }
    fs.writeFileSync(i.suivi, TETE + '\n');
    robot(i, clic(lien) + COUPURE);
    const parti = verrouille(i.suivi, () => robot(i, "console.log('IL PART');"));
    t('envoi interrompu et suivi verrouille : le robot ne part pas', parti.code === 1 && !/IL PART/.test(parti.texte), parti);
    robot(i);
    t('... et l\'envoi rejoint le suivi ensuite', finDe(i.suivi, lien) === 'À vérifier', finDe(i.suivi, lien));
    fs.writeFileSync(i.suivi, TETE + '\nApec;1;' + lien + ';;;;;;;;;;OK;Oui\n');
    fs.writeFileSync(i.clics, JSON.stringify([offre(lien)]));
    robot(i);
    t('deja notee envoyee : rien a ajouter', lignesDe(i.suivi).length === 2);

    fs.writeFileSync(i.clics, '[{"Lien off');
    const r = robot(i);
    t('journal d\'envois abime : garde et signale', fs.existsSync(i.clics + '.illisible') && /vérifie sur le site/.test(r.texte), r);

    t('lien entier seulement', N.porteLien('Apec;1;' + lien + ';x', lien) && !N.porteLien('Apec;1;' + lien + '3;x', lien));
    t('lien avec point-virgule', N.porteLien('a;https://x.test/a,b;c', 'https://x.test/a;b') && N.porteLien('a;"https://x.test/a;b";c', 'https://x.test/a;b'));

    // Deux onglets : la ligne de /offre/123 ne doit pas solder le clic de /offre/12.
    fs.writeFileSync(i.suivi, TETE + '\n');
    robot(i, `const o = (l) => ({ Source: 'FreeWork', 'Lien offre': l, nom: 'x' });
      noyau.offreEnCours(o('${lien}'), 'a'); noyau.clicEnvoi('a');
      noyau.ecrireLigneCsv(${JSON.stringify(i.suivi)}, ${JSON.stringify(H)}, { ...o('${lien}3'), candidature: 'Oui' });
      process.exit(0);`);
    t('le clic de l\'autre onglet n\'est pas oublie', finDe(i.suivi, lien) === 'À vérifier', lignesDe(i.suivi).length);
  }

  // ── Un seul exemplaire ──
  {
    const i = installation(), verrou = path.join(i.d, 'log', 'Apec.verrou');
    fs.writeFileSync(verrou, '');
    t('verrou en cours de pose : l\'autre robot passe devant', robot(i).code === 1);
    fs.utimesSync(verrou, new Date(Date.now() - 60000), new Date(Date.now() - 60000));
    t('vieux verrou vide : repris', robot(i).code === 0);
    const tuer = process.kill;
    fs.mkdirSync(path.join(__dirname, '..', 'log'), { recursive: true });
    const ici = path.join(__dirname, '..', 'log', 'TestFiabilite.verrou');
    fs.writeFileSync(ici, '4321');
    process.kill = () => { const e = new Error('refuse'); e.code = 'EPERM'; throw e; };
    try { t('robot lance en administrateur : bien vivant', N.prendreVerrou('TestFiabilite') === false); } finally { process.kill = tuer; fs.rmSync(ici, { force: true }); }
  }
  // ── IA en panne ou qui limite ──
  {
    const vrai = https.request;
    let appels = [];
    // scenario : hote -> [statut, corps, en-tetes] ou fonction
    const brancher = (scenario) => {
      appels = [];
      https.request = (options, recu) => {
        const req = new EventEmitter();
        let detruit = false;
        Object.assign(req, { setTimeout() {}, write() {}, destroy(e) { detruit = true; if (e) req.emit('error', e); } });
        req.end = () => setImmediate(() => {
          appels.push(options.hostname);
          const [statut, corps, entetes] = scenario[options.hostname](appels.filter((h) => h === options.hostname).length);
          const rs = new EventEmitter();
          Object.assign(rs, { statusCode: statut, headers: entetes || {}, setEncoding() {} });
          recu(rs);
          if (corps === 'goutte') { const g = setInterval(() => { if (detruit) clearInterval(g); else rs.emit('data', ' '); }, 20); return; }
          rs.emit('data', corps); rs.emit('end');
        });
        return req;
      };
    };
    const bien = () => [200, JSON.stringify({ choices: [{ message: { content: '{"score":80}' } }] })];
    const MISTRAL = 'api.mistral.ai', GROQ = 'api.groq.com', GEMINI = 'generativelanguage.googleapis.com';
    const demander = (ia, plus) => N.appelIA('note en json', { ia, ...plus });
    const nb = (h) => appels.filter((x) => x === h).length;
    try {
      brancher({ [MISTRAL]: () => [200, 'goutte'] });
      const t0 = Date.now();
      const e = await N.requeteHttps({ hostname: MISTRAL }, '', 150).catch((x) => x);
      t('reponse au compte-gouttes : coupee', /Delai depasse/.test(e.message) && Date.now() - t0 < 2000, e.message);

      brancher({ [MISTRAL]: () => [404, '{"error":{"message":"model not found"}}'], [GROQ]: bien });
      const ia = { mistralApiKey: 'a', mistralModel: 'retire', groqApiKey: 'b' };
      for (let i = 0; i < 5; i++) await demander(ia);
      t('modele retire : un seul appel perdu, pas un par offre', nb(MISTRAL) === 1 && nb(GROQ) === 5, appels);
      brancher({ [MISTRAL]: bien, [GROQ]: bien });
      await demander({ ...ia, mistralModel: 'corrige' });
      t('reglage corrige : repris sans redemarrer le launcher', nb(MISTRAL) === 1, appels);

      brancher({ [GEMINI]: () => [400, '{"error":{"message":"API key not valid. Please pass a valid API key."}}'], [GROQ]: bien });
      for (let i = 0; i < 3; i++) await demander({ geminiApiKey: 'fausse', groqApiKey: 'b' }, { prefere: 'Gemini' });
      t('cle Gemini refusee : un seul appel perdu', nb(GEMINI) === 1, appels);

      // Les deux limitees a la minute : on attend la fin de la premiere pause.
      const limite = (n) => (n === 1 ? [429, '{"error":{"message":"requests per minute"}}', { 'retry-after': '1' }] : bien());
      brancher({ [MISTRAL]: limite, [GROQ]: limite });
      const iaB = { mistralApiKey: 'c', groqApiKey: 'd' };
      await demander(iaB, { relances: 0 }).catch(() => {});
      brancher({ [MISTRAL]: bien, [GROQ]: bien });
      const t1 = Date.now();
      await demander(iaB, { relances: 0 });
      t('apres une limite, le fournisseur libre repond', appels.length === 1 && Date.now() - t1 < 1500, appels);
    } finally { https.request = vrai; }

    // Box qui redemarre : la seule IA se tait, puis revient. Le robot patiente au lieu d'abandonner la nuit.
    const i = installation();
    const muette = `const https = require('https'), { EventEmitter } = require('events'); let n = 0;
      https.request = (o, recu) => { const q = new EventEmitter(); Object.assign(q, { setTimeout() {}, write() {}, destroy() {} });
        q.end = () => setImmediate(() => { if (++n < 5) return q.emit('error', Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }));
          const r = new EventEmitter(); Object.assign(r, { statusCode: 200, headers: {}, setEncoding() {} }); recu(r); r.emit('data', JSON.stringify({ choices: [{ message: { content: '{"score":80}' } }] })); r.emit('end'); });
        return q; };
      (async () => { for (let k = 0; k < 6; k++) try { await noyau.appelIA('note en json', { ia: { mistralApiKey: 'k' }, relances: 0 }); console.log('REPONSE'); } catch (e) { /* offre perdue */ } process.exit(0); })();`;
    const r = robot(i, muette, { APOST_IA_ATTENTE_MS: '30' });
    t('IA muette puis revenue : le robot continue', /REPONSE/.test(r.texte) && r.code === 0, r);
  }
  // ── Robot fige, connexion coupee ──
  {
    let arret = 0;
    const v = N.veilleur(3, () => { arret++; });
    v.battre(); v.battre(); v.vu(); v.battre(); v.battre();
    t('un message remet le silence a zero', arret === 0);
    v.battre();
    t('trois battements sans rien : arret', arret === 1);

    const i = installation();
    fs.writeFileSync(i.suivi, TETE + '\n');
    const r = robot(i, `const p = noyau.creerProgression(j); p.prevoir(50); let n = 0;
      try { for (; n < 50; n++) { p.suivante('offre ' + n); j.logErr('page.goto: net::ERR_INTERNET_DISCONNECTED at https://x.test'); } } catch (e) { console.log('ARRET ' + n + ' ' + e.message); }`);
    t('internet coupe : arret apres trois annonces', /ARRET 3 La connexion internet est coupée/.test(r.texte), r.texte.slice(-300));
  }
  // ── Reponses des recruteurs, fausse boite mail ──
  {
    const i = installation(), faux = path.join(i.d, 'node_modules', 'imapflow'), sortie = path.join(i.d, 'output', 'reponses.json');
    fs.mkdirSync(faux, { recursive: true });
    fs.copyFileSync(path.join(__dirname, '..', 'scripts', 'Apost_Reponses.js'), path.join(i.d, 'scripts', 'Apost_Reponses.js'));
    fs.writeFileSync(path.join(i.d, 'config', 'config.json'), JSON.stringify({ gmail: { email: 'camille@x.test', appPassword: 'x' }, ia: {}, fichiers: {} }));
    fs.writeFileSync(i.suivi, TETE + '\nApec;1;https://x.test/1;' + new Date().toISOString().slice(0, 10) + ' 08:00;;;;Comptable;ACME;90;;;OK;Oui\n');
    fs.writeFileSync(path.join(faux, 'index.js'), `let n = 0, nb = Number(process.env.NB); const mail = (uid) => ({ uid, internalDate: new Date(), envelope: { messageId: '<' + uid + '>', subject: 'Promo ' + uid, from: [{ address: 'x@boutique.test' }] } });
      exports.ImapFlow = class { async connect() {} async getMailboxLock() { return { release() {} }; } async search() { return Array.from({ length: nb }, (_, k) => k + 1); }
        async *fetch(uids) { for (const u of uids) yield mail(u); }
        async fetchOne(uid) { if (process.env.PANNE) throw new Error('coupure'); n++; return { ...mail(uid), source: Buffer.from('Subject: x\\r\\n\\r\\nrien') }; }
        async logout() { console.log('TELECHARGES ' + n); } };`);
    const lancer = (env) => { const r = spawnSync(process.execPath, [path.join(i.d, 'scripts', 'Apost_Reponses.js')], { encoding: 'utf-8', timeout: 30000, env: { ...process.env, ...env } }); return { code: r.status, n: Number((r.stdout.match(/TELECHARGES (\d+)/) || [])[1]), texte: r.stdout + r.stderr }; };
    const un = lancer({ NB: '3500' }), deux = lancer({ NB: '3502' });
    t('premier passage : tout est lu', un.n === 3500, un);
    t('passage suivant : les nouveaux mails seulement', deux.n === 2 && deux.code === 0, deux);
    t('coupure : le passage se dit rate', lancer({ NB: '3510', PANNE: '1' }).code === 1);
    fs.writeFileSync(sortie, '{"reponses":[{"id":"a');
    lancer({ NB: '1' });
    t('reponses.json abime : garde a cote', fs.existsSync(sortie + '.illisible'));
  }

  // ── Un passage coupe en route se dit rate ──
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'scripts')).filter((x) => /^Apost_.*\.js$/.test(x) && x !== 'Apost_Reponses.js')) {
    const s = fs.readFileSync(path.join(__dirname, '..', 'scripts', f), 'utf-8');
    t(f + ' : code d\'erreur a la sortie', /logErr\('Erreur[^\n]*err\.message\);\s*process\.exitCode = 1/.test(s));
  }

  // ── Limiteur d'appels, lecture du courrier ──
  {
    const lim = N.creerLimiteur(1, 200), t0 = Date.now(), departs = [];
    const fins = await Promise.all([1, 2, 3].map(() => lim(async () => { departs.push(Date.now() - t0); }).then(() => Date.now() - t0)));
    t('la pause espace les appels sans retenir la reponse', fins[0] < 150 && departs[1] >= 190 && departs[2] >= 380, { fins, departs });
    await lim(async () => { throw new Error('x'); }).catch(() => {});
    t('un echec libere la place', await lim(async () => 'libre') === 'libre');
    const demandes = [];
    const client = { async* fetch(liste, quoi) { demandes.push(quoi); for (const u of liste) yield { uid: Number(u), envelope: {} }; } };
    const tetes = await N.lireEnTetes(client, Array.from({ length: 450 }, (_, k) => k + 1));
    t('450 mails : 3 demandes, sans contenu, du plus recent au plus ancien', demandes.length === 3 && demandes.every((x) => !x.source) && tetes.length === 450 && tetes[0].uid === 450 && tetes[449].uid === 1, demandes);
  }

  // ── Attendre un element ──
  {
    let vu;
    const arrive = { waitFor: (o) => { vu = o; return Promise.resolve(); } }, absent = { waitFor: () => Promise.reject(new Error('Timeout')) };
    t('element attendu jusqu\'au delai', await N.visibleSous(arrive, 6000) === true && vu.state === 'visible' && vu.timeout === 6000, vu);
    t('element absent : non, sans erreur', await N.visibleSous(absent, 10) === false);
  }

  // ── Lecture du suivi ──
  {
    const f = path.join(nouveau(), 'Suivi.csv');
    fs.writeFileSync(f, TETE + '\r\nApec;1;"a;""b""\nc";x\r\n');
    const un = lireSuivi(f);
    t('champ entre guillemets', un[1][2] === 'a;"b"\nc' && un[1][3] === 'x', un[1]);
    t('fichier inchange : meme lecture', lireSuivi(f) === un);
    fs.appendFileSync(f, 'Apec;2;d;y\n');
    t('fichier modifie : relu', lireSuivi(f).length === 3);
    fs.appendFileSync(f, 'Apec;3;d;z\n');
    const lire = fs.readFileSync; let dit = '';
    fs.readFileSync = () => { throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' }); };
    try { lireSuivi(f); } catch (e) { dit = e.message; } finally { fs.readFileSync = lire; }
    t('suivi occupe : une phrase, pas un code', /^Suivi\.csv est occupé/.test(dit), dit);
    t('suivi libere : relu en entier', lireSuivi(f).length === 4);
  }

  for (const d of dossiers) fs.rmSync(d, { recursive: true, force: true });
  console.log(ok + ' reussis, ' + ko + ' echoues.');
  process.exit(ko ? 1 : 0);
})();
