// ─────────────────────────────────────────────────────────────────────────────
//  Prevenir apres un passage programme : une notification Windows, et un e-mail
//  a soi-meme si l'option est cochee. Un echec ici n'arrete jamais rien.
// ─────────────────────────────────────────────────────────────────────────────
const { execFile } = require('child_process');

const NOMS = { freework: 'FreeWork', linkedin: 'LinkedIn', indeed: 'Indeed', wttj: 'Welcome to the Jungle', francetravail: 'France Travail', lasecu: 'La Sécu Recrute', lehibou: 'Le Hibou', kicklox: 'Kicklox', apec: 'Apec', hellowork: 'HelloWork', lesjeudis: 'Les Jeudis', meteojob: 'Meteojob', freelancecom: 'Freelance.com', servicepublic: 'Choisir le service public', reponses: 'Réponses des recruteurs', rapport: 'Rapport' };
const n = (x, un, des) => x + ' ' + (x > 1 ? des : un);

function resumer(e, etat) {
  const nom = NOMS[e.script] || e.script;
  if (etat && etat.genre === 'panne') return { titre: nom + ' : passage raté', texte: etat.detail };
  if (e.codeSortie) return { titre: nom + ' : passage raté', texte: 'Le robot s’est arrêté sur une erreur. Le détail est dans le dossier log/.' };
  if (etat && etat.genre === 'interrompu') return { titre: nom + ' : passage interrompu', texte: etat.detail };
  if (e.script === 'reponses' || e.script === 'rapport') return { titre: nom + ' : c’est fait', texte: 'Ouvre APOST pour regarder.' };
  if (!e.analysees) return { titre: nom + ' : rien de nouveau', texte: 'Aucune nouvelle offre dans tes recherches.' };
  const suite = [n(e.analysees, 'offre lue', 'offres lues')];
  if (e.manuelles) suite.push(e.manuelles + ' à finir à la main');
  if (e.echecs) suite.push(n(e.echecs, 'échec', 'échecs'));
  return { titre: nom + ' : ' + n(e.envoyees, 'candidature envoyée', 'candidatures envoyées'), texte: suite.join(', ') + '.' };
}

// Le texte passe par l'environnement, jamais dans la commande.
const BULLE = `
[Windows.UI.Notifications.ToastNotificationManager,Windows.UI.Notifications,ContentType=WindowsRuntime] | Out-Null
$x = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)
$t = $x.GetElementsByTagName('text')
$t.Item(0).AppendChild($x.CreateTextNode($env:APOST_TITRE)) | Out-Null
$t.Item(1).AppendChild($x.CreateTextNode($env:APOST_TEXTE)) | Out-Null
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe').Show([Windows.UI.Notifications.ToastNotification]::new($x))`;
function bulle({ titre, texte }) {
  if (process.platform !== 'win32') return Promise.resolve(false);
  return new Promise((ok) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(BULLE, 'utf16le').toString('base64')],
    { timeout: 20000, windowsHide: true, env: { ...process.env, APOST_TITRE: 'APOST · ' + titre, APOST_TEXTE: texte } }, (err) => ok(!err)));
}

async function courrier({ titre, texte }, gmail, transport) {
  if (!gmail || !gmail.email || !gmail.appPassword) return false;
  const t = transport || require('nodemailer').createTransport({ service: 'gmail', auth: { user: gmail.email, pass: String(gmail.appPassword).replace(/\s/g, '') }, connectionTimeout: 15000, socketTimeout: 20000 });
  await t.sendMail({ from: gmail.email, to: gmail.email, subject: 'APOST · ' + titre, text: texte + '\n\nLe détail est dans APOST, page « Mes candidatures ».' });
  return true;
}

async function prevenir(entree, etat, config, { transport, montrer = bulle } = {}) {
  const choix = (config && config.prevenir) || {};
  const r = resumer(entree, etat);
  const fait = { bulle: false, mail: false };
  if (choix.bulle !== false) fait.bulle = await montrer(r).catch(() => false);
  if (choix.mail === true) {
    try { fait.mail = await courrier(r, config.gmail, transport); } catch (e) { console.error('  Résumé par e-mail non envoyé : ' + e.message); }
  }
  return fait;
}

module.exports = { prevenir, resumer };
