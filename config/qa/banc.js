// Banc d'essai des robots : charge un script de scripts/ sans lancer son
// programme principal, avec une config, une IA et un journal fictifs, et sert
// des pages HTML locales a la place des vrais sites. Utilise par les tests seuls.
const fs = require('fs'), os = require('os'), path = require('path');
const noyau = require('../noyau');
const { ARGS } = require('./muet');
const DOSSIER = path.join(__dirname, '..', '..', 'scripts');
// Lettres, sessions, profils : ce qu'un robot ecrit part dans un dossier jetable.
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'apost-banc-'));
process.on('exit', () => { try { fs.rmSync(ROOT, { recursive: true, force: true }); } catch (e) { /* Windows le videra */ } });

const REGLES = ['REGLES DE CALCUL', 'Bareme fictif.', '', 'CV DE REFERENCE : Camille Moreau', 'camille.moreau@example.fr, 06 12 34 56 78',
  'Cheffe de projet informatique depuis 2018.'].join('\n');
const CONFIG = {
  ia: {}, fichiers: { csv: 'output/inexistant-test.csv', regles: 'config/inexistant-test.txt' },
  gmail: { email: 'camille.moreau@example.fr' }, linkedin: { email: 'camille.moreau@example.fr', password: 'x', telephone: '0612345678', motsCles: 'chef de projet' },
};
for (const cle of ['freework', 'indeed', 'francetravail', 'lasecu', 'lehibou', 'kicklox', 'apec', 'hellowork', 'lesjeudis', 'meteojob', 'freelancecom', 'wttj', 'servicepublic']) CONFIG[cle] = {};

// Rend « lire » : lire('maFonction') donne la fonction du robot, lire('X = 3') la change.
function chargerRobot(nom, { ia = async () => '{}', config = {}, noyau: plus = {} } = {}) {
  const fichier = path.join(DOSSIER, 'Apost_' + nom + '.js');
  const source = fs.readFileSync(fichier, 'utf8').split(/^\(async \(\) => \{/m)[0];
  const journal = [];
  const dire = (niveau) => (...a) => { journal.push(niveau + ' ' + a.join(' ')); };
  const faux = {
    ...noyau, lireRegles: () => REGLES, appelIA: ia,
    creerJournal: () => ({ log: dire('info'), logOk: dire('ok'), logWarn: dire('attn'), logErr: dire('err'), logDetail: dire('detail'), logTitre: dire('titre') }),
    ecrireCsvBrut: () => true, urlsPlateforme: () => ['https://exemple.test/recherche'],
    preuveEnvoi: (page, avant, o = {}) => noyau.preuveEnvoi(page, avant, { ...o, attente: (o.attente || 20000) / 8 }),
    ...plus,
  };
  const exiger = (m) => (/config-loader/.test(m) ? { chargerConfig: () => ({ ...CONFIG, ...config }), ROOT }
    : /\/noyau(\.js)?$/.test(m) ? faux : require(m.startsWith('.') ? path.resolve(DOSSIER, m) : m));
  const lire = new Function('require', '__dirname', '__filename', 'process', source + '\nreturn (x) => eval(x);')(exiger, DOSSIER, fichier, process);
  return Object.assign(lire, { journal });
}

// Un navigateur invisible, ou null si la machine n'en a pas.
async function navigateur() {
  const { chromium } = require('playwright');
  for (const channel of ['msedge', 'chrome', undefined]) {
    try { return await chromium.launch({ channel, headless: true, args: ARGS }); } catch (e) { /* suivant */ }
  }
  return null;
}

// Ouvre « html » comme s'il venait de « url ». Aucune requete ne sort du PC, et
// les pauses fixes des robots sont raccourcies.
async function ouvrir(nav, url, html) {
  const ctx = await nav.newContext();
  await ctx.route('**/*', (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: typeof html === 'function' ? html(r.request()) : html }));
  const page = await ctx.newPage();
  const attendre = page.waitForTimeout.bind(page);
  page.waitForTimeout = (ms) => attendre(ms / 8);
  await page.goto(url);
  return page;
}

module.exports = { chargerRobot, navigateur, ouvrir, ROOT };
