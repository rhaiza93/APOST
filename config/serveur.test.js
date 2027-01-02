// Le launcher face aux fichiers abimes, aux accents coupes et aux enregistrements
// simultanes. Lancer avec :  node config/serveur.test.js
// Un vrai serveur, sur une copie jetable et un port libre. Aucune commande
// Windows n'est lancee : schtasks et PowerShell sont remplaces.
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { spawn } = require('child_process');

const RACINE = path.join(__dirname, '..');
let ok = 0, ko = 0;
const t = (nom, vrai, vu) => { if (vrai) ok++; else { ko++; console.log('  ECHEC ' + nom + (vu === undefined ? '' : ' : ' + JSON.stringify(vu))); } };
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const portLibre = () => new Promise((r) => { const s = http.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });

(async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'apost-serveur-'));
  for (const x of ['config', 'launcher', 'assets/ui']) fs.cpSync(path.join(RACINE, x), path.join(d, x), { recursive: true, filter: (f) => !/(^|[\\/])(config\.json|auth[^\\/]*\.json|Regles\.txt)|\.(test\.js|tmp|bak)$/.test(f.slice(RACINE.length)) });
  fs.mkdirSync(path.join(d, 'output'));
  const ici = (...x) => path.join(d, ...x), lire = (...x) => JSON.parse(fs.readFileSync(ici(...x), 'utf-8'));
  fs.copyFileSync(ici('config', 'config.example.json'), ici('config', 'config.json'));
  fs.writeFileSync(ici('faux.js'), "const c = require('child_process'); const lent = (...a) => { const f = a.pop(); setTimeout(() => f(null, '', ''), 500); }; c.exec = lent; c.execFile = lent; c.spawn = () => { throw new Error('interdit'); };");
  const TETE = 'Source;ID_offre;Lien offre;date_scrap;TJM;lieu;duree;nom;Employeur;score;justification;lettre_motivation;etat_traitement;candidature';
  const suivi = ici('output', 'Suivi.csv');
  fs.writeFileSync(suivi, '\ufeff' + TETE + '\nApec;1;https://x.test/1;2026-12-01 10:00;;Paris;;Comptable;ACME;90;ok;"Bonjour,\nje postule.\nCamille";OK;Oui\n');

  const port = await portLibre(), B = 'http://127.0.0.1:' + port;
  const serveur = spawn(process.execPath, ['-r', ici('faux.js'), ici('launcher', 'launcher-server.js')], {
    cwd: d, stdio: 'ignore', env: { ...process.env, APOST_PORT: String(port), APOST_SANS_NAVIGATEUR: '1', NODE_PATH: path.join(RACINE, 'node_modules') },
  });
  const voisin = http.createServer((req, res) => {       // un site qui coupe au milieu de sa page
    res.writeHead(200, { 'Content-Length': '5000' }); res.write('<p>debut'); setTimeout(() => res.destroy(), 50);
  });
  const get = (u) => fetch(B + u).then((r) => r.json());
  const post = (u, corps) => fetch(B + u, { method: 'POST', body: JSON.stringify(corps) }).then(async (r) => ({ statut: r.status, ...(await r.json()) }));
  try {
    for (let i = 0; i < 600 && !(await fetch(B + '/api/config').catch(() => null)); i++) await pause(30);

    t('une offre comptee une fois, sa lettre ne compte pas', JSON.stringify(await get('/api/demarrage')).includes('1 offre déjà analysée'));
    t('compteur de l\'accueil', (await get('/api/csv-apercu')).nbEnvoyees === 1);
    fs.appendFileSync(suivi, 'Apec;2;https://x.test/2;2026-12-02 10:00;;Paris;;Juriste;ACME;80;;;OK;Oui\n');
    t('nouvelle ligne vue tout de suite', (await get('/api/csv-apercu')).nbEnvoyees === 2);

    // Une offre retentee a plusieurs lignes : la derniere parle, et un envoi abouti la retire.
    const r = (n, c) => 'Apec;' + n + ';https://x.test/r' + n + ';2026-12-03 10:00;;Paris;;Chef;ACME;85;;;OK;' + c + '\n';
    fs.appendFileSync(suivi, r(1, 'Échec') + r(2, 'Échec') + r(3, 'Manuelle') + r(1, 'À vérifier') + r(2, 'Envoyée'));
    const mes = await get('/api/candidatures?limite=100'), accueil = await get('/api/manuelles?limite=10');
    t('a la main : « Échec » ne cache pas « À vérifier », une offre partie n\'y est plus', mes.aMain.map((o) => o.etat).join() === 'Manuelle,À vérifier' || mes.aMain.map((o) => o.etat).join() === 'À vérifier,Manuelle', mes.aMain);
    t('accueil et page Candidatures : le meme total', accueil.total === 2 && mes.stats.nbAMain === 2, accueil.total);

    // Un « é » coupe entre deux paquets.
    const octets = Buffer.from(JSON.stringify({ gmail: { email: 'hélène@x.test' } })), coupe = octets.indexOf(0xC3) + 1;
    await new Promise((fini, rate) => {
      const r = http.request(B + '/api/config', { method: 'POST', headers: { 'Content-Length': octets.length } }, (x) => { x.resume(); x.on('end', fini); });
      r.on('error', rate); r.setNoDelay(true); r.write(octets.subarray(0, coupe)); setTimeout(() => r.end(octets.subarray(coupe)), 120);
    });
    t('accent a cheval sur deux paquets', lire('config', 'config.json').gmail.email === 'hélène@x.test', lire('config', 'config.json').gmail.email);

    const planif = post('/api/planification', { script: 'apec', actif: false });
    await pause(150);
    await post('/api/config', { apec: { password: 'nouveau' } });
    await planif;
    t('reglage enregistre pendant une planification : garde', lire('config', 'config.json').apec.password === 'nouveau', lire('config', 'config.json').apec.password);

    for (const [f, u] of [['manuelles-faites.json', '/api/manuelles/fait'], ['relances.json', '/api/relances']]) {
      fs.writeFileSync(ici('output', f), '{"faites":[{"lien":"https://x.te');
      const r = await post(u, { lien: 'https://x.test/1', action: 'classee' });
      t(f + ' abime : l\'ancien est garde, la coche passe', r.ok === true && fs.readFileSync(ici('output', f + '.illisible'), 'utf-8').endsWith('x.te') && /x\.test\/1/.test(fs.readFileSync(ici('output', f), 'utf-8')), r);
    }

    await new Promise((r) => voisin.listen(0, '127.0.0.1', r));
    const issue = await Promise.race([post('/api/outils/fetch-url', { url: 'http://127.0.0.1:' + voisin.address().port }), pause(4000).then(() => null)]);
    t('page coupee en plein milieu : une erreur, pas une attente sans fin', issue && /Lecture impossible/.test(issue.erreur), issue);

    const u = B + '/assets/ui/theme.css', un = await fetch(u), marque = un.headers.get('etag');
    const deux = await fetch(u, { headers: { 'If-None-Match': marque || 'x' } });
    t('fichier d\'habillage inchange : pas renvoye', (await un.text()).length > 100 && deux.status === 304, deux.status);

    // Passage programme pendant qu'un autre robot ecrit dans le meme suivi.
    fs.mkdirSync(ici('scripts'), { recursive: true });
    fs.writeFileSync(ici('scripts', 'Apost_Apec.js'), "const l = (s) => s + ';1;https://x.test/' + s + ';;;;;n;;90;;;OK;Oui\\n'; require('fs').appendFileSync(process.argv[1] + '/../../output/Suivi.csv', l('Apec') + l('Indeed') + l('Indeed'));");
    fs.writeFileSync(ici('muet.js'), "require('child_process').execFile = (...a) => a.pop()(null, '', '');");   // pas de bulle Windows
    fs.writeFileSync(ici('output', 'executions.json'), '[{"script":"ap');
    await new Promise((r) => spawn(process.execPath, ['-r', ici('muet.js'), ici('launcher', 'executer-avec-resume.js'), 'apec'], { cwd: d, stdio: 'ignore', env: { ...process.env, NODE_PATH: path.join(RACINE, 'node_modules') } }).on('close', r));
    const passage = lire('output', 'executions.json')[0];
    t('resume : les offres de ce robot seulement', passage.analysees === 1 && passage.envoyees === 1, passage);
    t('historique abime : garde a cote', fs.existsSync(ici('output', 'executions.json.illisible')));
  } catch (e) { t('serveur : ' + e.stack, false); }

  voisin.close(); serveur.kill();
  await pause(200);
  fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 });
  console.log(ok + ' reussis, ' + ko + ' echoues.');
  process.exit(ko ? 1 : 0);
})();
