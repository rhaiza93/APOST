// Le serveur du launcher, lance pour de vrai dans une copie jetable : aucune
// commande Windows executee, aucun appel reseau, aucun vrai reglage lu.
const fs = require('fs');
const http = require('http');
const net = require('net');
const path = require('path');
const assert = require('assert');
const { spawn } = require('child_process');
const { ouvrir } = require('./qa/atelier');
const remplir = require('./qa/donnees');

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
let reussis = 0, rates = 0;
async function test(nom, f) {
  try { await f(); reussis++; } catch (e) { rates++; console.log('ECHEC ' + nom + '\n      ' + e.message); }
}

(async () => {
  const a = await ouvrir({ avec: remplir });
  // Requete brute : fetch interdit de choisir Host ou de couper un corps en deux.
  const brut = (chemin, { methode = 'GET', entetes = {}, morceaux = [] } = {}) => new Promise((ok, ko) => {
    const s = net.connect(a.port, '127.0.0.1');
    let t = '';
    s.on('data', (d) => { t += d; }).on('error', ko).on('close', () => ok({ statut: Number(t.split(' ')[1]), texte: t }));
    const taille = morceaux.reduce((n, m) => n + m.length, 0);
    const h = { Host: 'localhost:' + a.port, Connection: 'close', 'Content-Length': taille, ...entetes };
    s.setNoDelay(true);
    s.write(methode + ' ' + chemin + ' HTTP/1.1\r\n' + Object.entries(h).map(([k, v]) => k + ': ' + v).join('\r\n') + '\r\n\r\n');
    (async () => { for (const m of morceaux) { await pause(60); s.write(m); } })();
  });
  const poster = async (chemin, corps) => {
    const r = await fetch(a.url + chemin, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) });
    return { statut: r.status, ...(await r.json()) };
  };
  const lire = async (chemin) => (await fetch(a.url + chemin)).json();
  const config = () => JSON.parse(a.lire('config/config.json'));
  const mails = () => a.appels().filter((x) => x.type === 'mail');
  const voisin = http.createServer((req, res) => {       // un site qui coupe au milieu de sa page
    res.writeHead(200, { 'Content-Length': '5000' }); res.write('<p>debut'); setTimeout(() => res.destroy(), 50);
  });
  try {
    // ── Qui a le droit de parler au serveur ──
    await test('une page web etrangere est refusee', async () => {
      for (const h of [{ Host: 'evil.test' }, { Origin: 'https://evil.test' }, { Origin: 'null' }, { 'Sec-Fetch-Site': 'cross-site' }, { 'Sec-Fetch-Site': 'same-site' }]) {
        assert.strictEqual((await brut('/api/config', { entetes: h })).statut, 403, JSON.stringify(h));
      }
    });
    await test('aucun fichier hors des dossiers publics', async () => {
      for (const c of ['/assets/ui/../../config/config.json', '/assets/ui/..%2f..%2fconfig%2fconfig.json', '/assets/ui/..%5c..%5cconfig%5cconfig.json', '/vendor/fa/..%2f..%2f..%2fconfig/noyau.js', '/assets/ui/%00.css', '/assets/ui/%']) {
        assert.strictEqual((await brut(c)).statut, 404, c);
      }
    });
    await test('un fichier d\'habillage inchange n\'est pas renvoye', async () => {
      const un = await fetch(a.url + '/assets/ui/theme.css'), marque = un.headers.get('etag');
      assert.ok((await un.text()).length > 100 && marque);
      assert.strictEqual((await fetch(a.url + '/assets/ui/theme.css', { headers: { 'If-None-Match': marque } })).status, 304);
    });
    await test('un accent coupe entre deux paquets reste entier', async () => {
      const b = Buffer.from(JSON.stringify({ entretiens: [{ id: '1', notes: 'été' }] }));
      const i = b.indexOf(Buffer.from('é')) + 1;
      assert.strictEqual((await brut('/api/entretiens', { methode: 'POST', morceaux: [b.subarray(0, i), b.subarray(i)] })).statut, 200);
      assert.strictEqual(JSON.parse(a.lire('output/entretiens.json'))[0].notes, 'été');
    });
    await test('une demande illisible donne 400', async () => {
      assert.strictEqual((await brut('/api/config', { methode: 'POST', morceaux: [Buffer.from('{x')] })).statut, 400);
    });
    await test('des regles absentes ne vident pas le fichier', async () => {
      assert.strictEqual((await poster('/api/regles', {})).statut, 400);
      assert.strictEqual(a.lire('config/Regles.txt'), remplir.REGLES);
    });

    // ── Le suivi ──
    await test('le guide compte les offres, pas les lignes des lettres', async () => {
      const guide = await lire('/api/demarrage'), suivi = await lire('/api/csv-apercu');
      assert.strictEqual(guide.etapes.find((e) => e.cle === 'lancement').detail, suivi.nbOffres + ' offres déjà analysées.');
    });
    await test('toutes les candidatures arrivent a la page', async () => {
      const j = await lire('/api/candidatures?limite=5000');
      assert.strictEqual(j.envoyees.length, j.stats.nbEnvoyees);
    });
    await test('un lien javascript: du suivi n\'est jamais propose', async () => {
      const j = await lire('/api/candidatures?limite=5000');
      assert.ok(!j.aMain.some((o) => /^javascript/i.test(o.lien)));
    });
    await test('une offre retentee : sa derniere issue parle', async () => {
      const avant = await lire('/api/candidatures?limite=5000');
      const l = (n, c) => 'Apec;' + n + ';https://ex.test/r' + n + ';2026-12-03 10:00;;Paris;;Chef;ACME;85;;;OK;' + c + '\n';
      fs.appendFileSync(path.join(a.racine, 'output/Suivi.csv'), l(1, 'Échec') + l(2, 'Échec') + l(1, 'À vérifier') + l(2, 'Envoyée'));
      const j = await lire('/api/candidatures?limite=5000');
      assert.strictEqual(j.envoyees.length, avant.envoyees.length + 1, 'nouvelle ligne vue tout de suite');
      assert.deepStrictEqual(j.aMain.filter((o) => /\/r\d$/.test(o.lien)).map((o) => o.etat), ['À vérifier']);
      assert.strictEqual((await lire('/api/manuelles?limite=10')).total, j.stats.nbAMain, 'accueil et page : le meme total');
    });

    await test('un suivi occupe n\'est jamais annonce comme vide', async () => {
      // Un dossier a la place du fichier : illisible partout, sans dependre d'un verrou Windows.
      const suivi = path.join(a.racine, 'output/Suivi.csv');
      const notes = async () => Object.entries((await lire('/api/etats')).etats).filter(([, e]) => e.genre !== 'ancien').map(([id]) => id).join();
      const avant = await notes(); assert.ok(avant);
      fs.renameSync(suivi, suivi + '.cote'); fs.mkdirSync(suivi);
      try {
        const j = await lire('/api/csv-apercu');
        assert.ok(j.erreur && j.nbEnvoyees === undefined, JSON.stringify(j));
        assert.ok((await lire('/api/demarrage')).etapes.find((e) => e.cle === 'lancement').fait, 'le guide ne redemande pas le premier lancement');
        assert.strictEqual(await notes(), avant, 'les etats notes par les robots restent');
      } finally { fs.rmdirSync(suivi); fs.renameSync(suivi + '.cote', suivi); }
      assert.ok((await lire('/api/csv-apercu')).nbEnvoyees > 0);
    });

    // ── Lancer et planifier ──
    await test('le robot demande est celui qui part, rien d\'autre', async () => {
      const avant = a.appels().length;
      assert.strictEqual((await poster('/api/lancer', { script: 'apec & calc' })).statut, 400);
      assert.strictEqual((await poster('/api/lancer', { script: 'constructor' })).statut, 400);
      assert.strictEqual(a.appels().length, avant);
      await poster('/api/lancer', { script: 'apec', cv: 'genere', cvModele: '& calc' });
      const c = a.appels().pop();
      assert.ok(c.cmd.includes('Apost_Apec.js') && !c.cmd.includes('calc'), c.cmd);
      assert.deepStrictEqual(c.env, { APOST_CV: 'genere' });
    });
    await test('une heure ou un robot inconnus ne sont pas planifies', async () => {
      for (const d of [{ script: 'apec', heure: '99:99' }, { script: 'apec', heure: '09:00 & calc' }, { script: 'constructor', heure: '09:00' }]) {
        assert.strictEqual((await poster('/api/planification', { ...d, jours: ['LUN'], actif: true })).statut, 400, JSON.stringify(d));
      }
    });
    await test('un reglage enregistre pendant la planification est garde', async () => {
      a.consigne({ commandeLente: 300 });
      const plan = poster('/api/planification', { script: 'apec', heure: '07:30', jours: ['LUN'], actif: true });
      await pause(120);
      await poster('/api/config', { ia: { groqApiKey: 'nouvelle' } });
      assert.strictEqual((await plan).ok, true);
      assert.strictEqual(config().ia.groqApiKey, 'nouvelle');
      assert.deepStrictEqual(config().planifications.apec, { heure: '07:30', jours: ['LUN'] });
    });
    await test('une tache que Windows garde reste affichee planifiee', async () => {
      a.consigne({ commandeRatee: 'Delete' });
      assert.strictEqual((await poster('/api/planification', { script: 'apec', actif: false })).statut, 500);
      assert.ok(config().planifications.apec);
      a.consigne({ commandeRatee: 'Delete|Query', commandeLente: 300 });   // tache deja absente
      const retrait = poster('/api/planification', { script: 'apec', actif: false });
      await pause(120);
      await poster('/api/config', { apec: { password: 'nouveau' } });
      assert.strictEqual((await retrait).statut, 200);
      assert.ok(!config().planifications.apec);
      assert.strictEqual(config().apec.password, 'nouveau');
      a.consigne({});
    });
    await test('resume d\'un passage : les offres de ce robot seulement', async () => {
      // Un autre robot ecrit dans le meme suivi au meme moment.
      a.ecrire('scripts/Apost_Apec.js', "const l = (s) => s + ';1;https://x.test/' + s + ';;;;;n;;90;;;OK;Oui\\n'; require('fs').appendFileSync(process.argv[1] + '/../../output/Suivi.csv', l('Apec') + l('Indeed') + l('Indeed'));");
      a.ecrire('muet.js', "require('child_process').execFile = (...x) => x.pop()(null, '', '');");   // pas de bulle Windows
      a.ecrire('output/executions.json', '[{"script":"ap');
      await new Promise((r) => spawn(process.execPath, ['-r', path.join(a.racine, 'muet.js'), path.join(a.racine, 'launcher/executer-avec-resume.js'), 'apec'], { cwd: a.racine, stdio: 'ignore', env: { ...process.env, NODE_PATH: path.join(__dirname, '..', 'node_modules') } }).on('close', r));
      const passage = JSON.parse(a.lire('output/executions.json'))[0];
      assert.deepStrictEqual([passage.analysees, passage.envoyees], [1, 1]);
      assert.ok(a.lire('output/executions.json.illisible').endsWith('"ap'), 'historique abime : garde a cote');
    });

    // ── Ecrire a un recruteur ──
    await test('une candidature spontanee ne part jamais sans CV', async () => {
      const mail = { destinataire: 'rh@neoflore.example', objet: 'Candidature', corps: 'Bonjour, mon CV est joint.', cvObligatoire: true };
      const refus = await poster('/api/envoyer-email', mail);
      assert.ok(refus.statut === 400 && /CV est introuvable/.test(refus.erreur) && !mails().length, JSON.stringify(refus));
      const relance = await poster('/api/envoyer-email', { ...mail, cvObligatoire: undefined });
      assert.ok(relance.ok && relance.pieceJointe === null && mails().length === 1, 'une relance part, et dit que le CV manque');
      a.ecrire('assets/cv-camille.pdf', '%PDF-1.4');
      await poster('/api/config', { fichiers: { cvPdf: 'assets/cv-camille.pdf' } });
      assert.strictEqual((await poster('/api/envoyer-email', mail)).pieceJointe, 'cv-camille.pdf');
      assert.deepStrictEqual(mails().pop().pj, ['cv-camille.pdf']);
    });
    await test('une page coupee en plein milieu donne une erreur, pas une attente sans fin', async () => {
      await new Promise((r) => voisin.listen(0, '127.0.0.1', r));
      const issue = await Promise.race([poster('/api/outils/fetch-url', { url: 'http://127.0.0.1:' + voisin.address().port }), pause(4000)]);
      assert.ok(issue && /Lecture impossible/.test(issue.erreur), JSON.stringify(issue));
    });

    // ── Fichiers abimes ──
    await test('liste abimee : l\'ancienne est gardee, la coche passe', async () => {
      for (const [f, u] of [['manuelles-faites.json', '/api/manuelles/fait'], ['relances.json', '/api/relances']]) {
        a.ecrire('output/' + f, '{"faites":[{"lien":"https://x.te');
        assert.strictEqual((await poster(u, { lien: 'https://ex.test/301', action: 'classee' })).ok, true, f);
        assert.ok(a.lire('output/' + f + '.illisible').endsWith('x.te') && a.lire('output/' + f).includes('ex.test/301'), f);
      }
    });
    await test('une config abimee n\'est jamais ecrasee, et se voit', async () => {
      const bonne = a.lire('config/config.json');
      a.ecrire('config/config.json', '{ abime');
      assert.strictEqual((await poster('/api/config', { ia: {} })).statut, 500);
      assert.strictEqual(a.lire('config/config.json'), '{ abime');
      assert.ok((await lire('/api/candidatures')).erreur);
      assert.ok((await lire('/api/demarrage')).erreur);
      a.ecrire('config/config.json', bonne);
    });
    await test('des retours mail illisibles ne passent pas pour « aucune reponse »', async () => {
      a.ecrire('output/reponses.json', '{ abime');
      assert.strictEqual((await fetch(a.url + '/api/reponses')).status, 500);
    });
  } finally { voisin.close(); await a.fermer(); }
  console.log(reussis + ' reussis, ' + rates + ' echoues.');
  process.exit(rates ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
