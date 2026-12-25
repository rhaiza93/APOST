// ─────────────────────────────────────────────────────────────────────────────
//  APOST : affichage des fenetres noires (launcher, installation, robots)
//
//  Une seule source pour les couleurs, l'en-tete, les lignes et les bilans.
//  Regle : l'ecran montre l'utile, le fichier de log/ garde tout le detail.
//  Aucune dependance npm : ce module sert aussi AVANT la premiere installation.
//  Glyphes limites a ceux que toutes les polices de console Windows possedent
//  (√ × · █ ░ ▀ ─ │) : une coche ✓ s'affiche en carre dans l'ancienne console.
// ─────────────────────────────────────────────────────────────────────────────
const TTY = process.env.APOST_TTY === '1' || process.stdout.isTTY === true;
const COULEUR = !process.env.NO_COLOR && TTY;
const rvb = (r, v, b) => (COULEUR ? `\x1b[38;2;${r};${v};${b}m` : '');
const code = (n) => (COULEUR ? `\x1b[${n}m` : '');

const C = {
  reset: code(0), gras: code(1),
  gris: rvb(128, 137, 154), rouge: rvb(255, 107, 97), vert: rvb(74, 210, 128),
  jaune: rvb(255, 206, 31), bleu: rvb(64, 156, 255), magenta: rvb(150, 170, 255), cyan: rvb(110, 190, 255),
  blanc: rvb(240, 243, 250), fonce: rvb(84, 94, 116),
};
const peindre = (couleur, texte) => (couleur ? couleur + texte + C.reset : String(texte));
const sansCouleur = (t) => String(t).replace(/\x1b\[[0-9;]*m/g, '');
const longueur = (t) => sansCouleur(t).length;
const largeur = () => Math.max(60, Math.min(104, (process.stdout.columns || 100) - 2));
const nombre = (n) => Number(n).toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, ' ');

function duree(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return s + ' s';
  const min = Math.round(s / 60);
  if (min < 60) return min + ' min';
  return Math.floor(min / 60) + ' h' + (min % 60 ? ' ' + String(min % 60).padStart(2, '0') : '');
}

// Coupe aux espaces ; les sequences de couleur ne comptent pas dans la largeur.
function couper(texte, large) {
  const lignes = [];
  for (const brute of String(texte).split('\n')) {
    let l = '';
    for (const mot of brute.split(' ')) {
      if (l && longueur(l) + 1 + longueur(mot) > large) { lignes.push(l); l = mot; } else l = l ? l + ' ' + mot : mot;
    }
    lignes.push(l);
  }
  return lignes;
}

// ── En-tetes ─────────────────────────────────────────────────────────────────
// Le lisere « par avion » de l'accueil, en blocs de couleur.
function lisere(large) {
  if (!COULEUR) return '─'.repeat(large);
  let s = '';
  for (let i = 0; i * 3 < large; i++) s += [C.bleu, C.blanc, C.rouge, C.blanc][i % 4] + '▀▀▀'.slice(0, large - i * 3);
  return s + C.reset;
}

const LETTRES = {
  A: ['█████', '█   █', '█████', '█   █', '█   █'], P: ['█████', '█   █', '█████', '█    ', '█    '],
  O: ['█████', '█   █', '█   █', '█   █', '█████'], S: ['█████', '█    ', '█████', '    █', '█████'],
  T: ['█████', '  █  ', '  █  ', '  █  ', '  █  '],
};
function grandLogo() {
  const degrade = [[120, 190, 255], [92, 172, 255], [64, 156, 255], [28, 134, 244], [0, 113, 227]];
  return [0, 1, 2, 3, 4].map((i) => '  ' + peindre(rvb(...degrade[i]),
    [...'APOST'].map((l) => LETTRES[l][i].replace(/./g, '$&$&')).join('  ')));
}
const PETIT = ['▄▀█ █▀█ █▀█ █▀ ▀█▀', '█▀█ █▀▀ █▄█ ▄█  █ '];

function enteteLauncher(sousTitre) {
  const l = 58;
  console.log(['', '  ' + lisere(l), '', ...grandLogo(), '', '  ' + peindre(C.gris, sousTitre), '', '  ' + lisere(l), ''].join('\n'));
}

function enteteRobot(nom, sousTitre) {
  console.log(['', '  ' + lisere(Math.min(72, largeur() - 2)), '',
    '  ' + peindre(C.bleu, PETIT[0]) + '    ' + peindre(C.gras + C.blanc, nom),
    '  ' + peindre(C.bleu, PETIT[1]) + '    ' + peindre(C.gris, sousTitre), ''].join('\n'));
}

function titreFenetre(texte) {
  if (TTY) process.stdout.write('\x1b]0;' + String(texte).replace(/[\x00-\x1f]/g, '') + '\x07');
}

// ── Lignes ───────────────────────────────────────────────────────────────────
const SIGNES = { info: ['·', 'gris'], ok: ['√', 'vert'], attn: ['!', 'jaune'], err: ['×', 'rouge'], detail: [' ', 'gris'] };
let derniereMinute = '';
let precedente = null;   // derniere ligne ecrite, si elle tient sur une rangee

// L'heure n'apparait que lorsqu'elle change : repetee a chaque ligne, elle
// prend la place du message sans rien apprendre.
function ligne(niveau, texte, flux = console.log, fois = 1) {
  const [signe, couleur] = SIGNES[niveau] || SIGNES.info;
  const d = new Date();
  const hm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  // Meme message une fois de plus : la ligne est reecrite avec son compte.
  const reprise = fois > 1 && TTY && precedente;
  const heure = reprise ? precedente : hm === derniereMinute ? '     ' : hm;
  derniereMinute = hm;
  if (reprise) process.stdout.write('\x1b[1A\r\x1b[2K');
  if (fois > 1) texte += '  ' + C.gris + '×' + fois;
  const teinte = { attn: C.jaune, err: C.rouge, detail: C.gris }[niveau] || '';
  const rangees = couper(texte, largeur() - 12);
  precedente = rangees.length === 1 ? heure : null;
  rangees.forEach((l, i) => {
    flux('  ' + (i ? '     ' : peindre(C.gris, heure)) + '  ' + (i ? ' ' : peindre(C[couleur], signe)) + '  ' + (teinte || fois > 1 ? peindre(teinte, l) + C.reset : l));
  });
}

function section(texte) {
  console.log('\n  ' + peindre(C.gras + C.blanc, texte) + ' ' + peindre(C.fonce, '─'.repeat(Math.max(3, Math.min(72, largeur() - 2) - longueur(texte) - 1))));
}

function barre(ratio, large = 24) {
  const n = Math.round(Math.max(0, Math.min(1, ratio)) * large);
  return peindre(C.bleu, '█'.repeat(n)) + peindre(C.fonce, '░'.repeat(large - n));
}

// Tableau « libelle  valeur » aligne. couleurs : { libelle: couleur }.
function fiche(paires) {
  const l = Math.max(...paires.map((p) => p[0].length)) + 3;
  for (const [cle, valeur, couleur] of paires) {
    console.log('  ' + peindre(C.gris, cle.padEnd(l)) + peindre(couleur || C.blanc, valeur));
  }
}

// ── Nettoyage des messages ───────────────────────────────────────────────────
const ACCENTS = [
  [/\b([Aa])nalysee(s?)\b/g, '$1nalysée$2'], [/\b([Cc])ollectee(s?)\b/g, '$1ollectée$2'], [/\b([Tt])raitee(s?)\b/g, '$1raitée$2'],
  [/\b([Ii])gnoree(s?)\b/g, '$1gnorée$2'], [/\b([Ee])nvoyee(s?)\b/g, '$1nvoyée$2'], [/\b([Ee])nregistree(s?)\b/g, '$1nregistrée$2'],
  [/\b([Cc])onnectee(s?)\b/g, '$1onnectée$2'], [/\bdeja\b/g, 'déjà'], [/\bDeja\b/g, 'Déjà'], [/\bechec(s?)\b/g, 'échec$1'], [/\bEchec(s?)\b/g, 'Échec$1'],
  [/\b([Rr])esultat(s?)\b/g, '$1ésultat$2'], [/\b([Tt])rouvee(s?)\b/g, '$1rouvée$2'], [/\b([Rr])estauree(s?)\b/g, '$1estaurée$2'], [/\b([Rr])eussie(s?)\b/g, '$1éussie$2'],
  [/\b([Tt])erminee(s?)\b/g, '$1erminée$2'], [/\b([Cc])onfirmee(s?)\b/g, '$1onfirmée$2'], [/\b([Dd])emande :/g, '$1emandé :'], [/\bdebit\b/g, 'débit'], [/\bcles\b/g, 'clés'],
  [/\bhebergee(s?)\b/g, 'hébergée$1'], [/\bselectionne\b/g, 'sélectionné'], [/\bcaracteres\b/g, 'caractères'], [/\bVous etes\b/g, 'Vous êtes'], [/\bMessage pose\b/g, 'Message posé'],
  [/\ba faire a la main\b/gi, 'à faire à la main'], [/\ba la main\b/g, 'à la main'], [/\bon passe a\b/g, 'on passe à'], [/\bNavigateur ferme\b/g, 'Navigateur fermé'], [/\bconserve tel quel\b/g, 'conservé tel quel'],
];
function nettoyer(texte) {
  let t = String(texte).replace(/^\s+|\s+$/g, '');
  // La trace de Playwright reste dans le fichier de log, pas a l'ecran.
  t = t.split(/\n\s*Call log:/)[0].trim();
  if (/Target (page|closed)[^\n]*closed|browser has been closed/i.test(t)) t = t.replace(/[\w.]+: Target page, context or browser has been closed|Target closed/i, 'la fenêtre du navigateur a été fermée');
  t = t.replace(/\b[\w]+\.[\w]+: Timeout (\d+)\d{3}ms exceeded\.?/g, 'la page n’a pas répondu en $1 s');
  t = t.replace(/\[ID \d+\]\s*/g, '').replace(/\[(Onglet \d+) \| ID \d+\]/g, '$1 :');
  // Libelles lus sur la page, coupes en morceaux d'un mot.
  if (t.includes('\n') && t.length < 320) t = t.split('\n').map((l) => l.trim()).filter((l) => l && l !== '·').join(' · ');
  const n = /(\d+)[^\d]*\(s\)/.exec(sansCouleur(t));
  if (n) t = t.replace(/\(s\)/g, Number(n[1]) > 1 ? 's' : '');
  for (const [re, par] of ACCENTS) t = t.replace(re, par);
  // Une adresse de recherche fait trois lignes : le site suffit a l'ecran.
  t = t.replace(/https?:\/\/(?:www\.)?([^\/\s]+)\/\S{40,}/g, '$1/…');
  return t.replace(/^[a-zà-ÿ]/, (l) => l.toUpperCase());
}

// ── Ecran d'un robot ─────────────────────────────────────────────────────────
const NOMS = { FranceTravail: 'France Travail', LaSecu: 'La Sécu Recrute', LeHibou: 'Le Hibou', LesJeudis: 'Les Jeudis', ServicePublic: 'Choisir le service public', WTTJ: 'Welcome to the Jungle', Reponses: 'Réponses des recruteurs', Rapport: 'Rapport' };

function ecranRobot(cle, mesurer) {
  const nom = NOMS[cle] || cle || 'Robot';
  const debut = Date.now();
  let ouvert = false, bilan = null, page = false, repetee = '', fois = 0, erreurs = 0;

  const ouvrir = () => {
    if (ouvert) return;
    ouvert = true;
    const cv = { genere: 'CV adapté à chaque offre', mien: 'Ton CV' }[process.env.APOST_CV];
    enteteRobot(nom, [process.env.APOST_PLANIFIE ? 'Lancement programmé' : '', cv, 'pour arrêter, ferme cette fenêtre'].filter(Boolean).join('  ·  '));
    titreFenetre('APOST · ' + nom);
    process.on('exit', clore);
  };
  const solder = () => {
    if (fois > 1 && !TTY) ligne('detail', '… ' + fois + ' fois de suite');
    if (fois > 1) page = false;
    repetee = ''; fois = 0;
  };

  function dire(niveau, brut) {
    ouvrir();
    const t = nettoyer(brut);
    const nu = sansCouleur(t);
    // Lignes vides, filets et cadres : la mise en page s'en charge.
    if (/^(──+ ?Recherche|[─═=]{3,} ?(Bilan|R[ée]sum[ée]))/.test(nu)) return titre(brut);
    if (!nu || /^[\s─━═╔╚╝╗┌└┐┘│=*_-]+$/.test(nu)) return;
    if (/^Pagination via/.test(nu) || /^=+ APOST : .*=+$/.test(nu)) return;
    if (bilan && lireBilan(nu)) return;
    const envoi = /^>>>\s*(.+?)\s*<<<$/.exec(nu);
    if (envoi) { solder(); return ligne('ok', peindre(C.gras + C.vert, 'Candidature envoyée') + '  ' + envoi[1].replace(/^CANDIDATURE [^:]*:\s*/i, '')); }
    const score = /^Score\s*:\s*(\d+)\s*(?:%|\/\s*100)\s*[—:·-]*\s*(.*)$/.exec(nu);
    if (score) {
      solder(); page = false;
      // Le robot connait son seuil : sa couleur prime sur l'echelle generale.
      const v = Number(score[1]);
      const teinte = t.includes(C.vert) && C.vert ? C.vert : t.includes(C.rouge) && C.rouge ? C.gris : v >= 80 ? C.vert : v >= 65 ? C.jaune : C.gris;
      return ligne('info', peindre(C.gras + teinte, score[1] + '/100') + (score[2] ? '  ' + score[2] : ''));
    }
    if (/^[√✓✔]\s*/.test(nu)) { niveau = 'ok'; brut = nu.replace(/^[√✓✔]\s*/, ''); return dire('ok', brut); }
    const alerte = /^(⚠️?|⛔|❌)\s*/.exec(nu);
    if (alerte && niveau !== 'err') { niveau = 'attn'; brut = nu.slice(alerte[0].length); } else brut = t;
    if (niveau === 'err') erreurs++;
    const signature = niveau + nu.replace(/https?:\S+/g, '');
    const flux = niveau === 'err' || niveau === 'attn' ? console.error : console.log;
    if (signature === repetee) { fois++; if (TTY) ligne(niveau, brut, flux, fois); return; }
    solder(); repetee = signature; fois = 1;
    // « Page 1, Page 2… » : une seule ligne, reecrite sur place.
    const estPage = niveau === 'info' && /^Page \d+ :/.test(nu) && longueur(nu) < largeur() - 12;
    if (estPage && page && TTY) process.stdout.write('\x1b[1A\r\x1b[2K');
    page = estPage;
    ligne(niveau, brut, flux);
  }

  // Chaque robot ecrivait son bilan a sa facon : on n'en retient que les
  // nombres, rendus en une fiche identique pour tous a la fermeture.
  function lireBilan(nu) {
    if (/^(Résultats dans|\d+ annonces? traitées? en)/.test(nu)) return true;
    const a = /^([^:\d]{3,40}?)\s*:\s*(\d+)$/.exec(nu), b = /^[─\s]*(\d+) ([^:]{4,90})$/.exec(nu);
    if (!a && !b) return false;
    const cleBilan = (a ? a[1] : b[2]).replace(/^Candidatures env\.$/, 'Candidatures envoyées').replace(/ \(.*\)$| — .*$/g, '').trim();
    bilan.push([cleBilan.charAt(0).toUpperCase() + cleBilan.slice(1), Number(a ? a[2] : b[1])]);
    return true;
  }

  function titre(brut) {
    ouvrir(); solder();
    const nu = sansCouleur(nettoyer(brut)).replace(/^[\s─━═=]+|[\s─━═=]+$/g, '');
    if (/^APOST : /.test(nu)) return;                       // deja dans l'en-tete
    if (/^(Bilan|R[ée]sum[ée])\b/.test(nu)) { bilan = bilan || []; return; }
    if (/^>>>/.test(nu)) return dire('ok', brut);
    if (/^Recherche \d/.test(nu)) return section(nu);
    ligne('info', peindre(C.gras + C.blanc, nu));
  }

  function annonce(a) {
    ouvrir(); solder();
    const lib = String(a.libelle || '');
    const onglet = /\[(Onglet \d+)\]/.exec(lib);
    const nomAnnonce = /https?:/.test(lib) ? (onglet ? onglet[1] : '') : lib.replace(/\s+/g, ' ').slice(0, 78);
    page = false;
    console.log('');
    const tete = '  ' + peindre(C.bleu + C.gras, a.n + '/' + a.total + (a.partiel ? '+' : '')) + '  ' + peindre(C.gras + C.blanc, nomAnnonce);
    const suite = [a.reste ? 'reste ' + (a.partiel ? 'au moins ' : '') + a.reste : a.partiel ? 'autres pages à lire' : 'dernière annonce', a.fin ? 'fin ' + (a.partiel ? 'pas avant ' : 'vers ') + a.fin : ''].filter(Boolean).join('  ·  ');
    const etat = (a.partiel ? '' : barre(a.n / a.total) + '  ') + peindre(C.gris, suite);
    // Sans titre connu (l'adresse seulement), une ligne suffit.
    if (nomAnnonce) { console.log(tete); console.log('  ' + etat); } else console.log(tete + etat);
    titreFenetre(a.n + '/' + a.total + (a.partiel ? '+' : '') + ' · ' + nom);
  }

  function clore(codeSortie) {
    solder();
    const secours = !bilan || !bilan.length;
    let paires = bilan || [];
    if (secours && mesurer) { try { paires = mesurer(new Date(debut)) || []; } catch (e) { paires = []; } }
    const rang = (p) => (/envoyée/i.test(p[0]) ? 0 : 1);
    paires = paires.map((p, i) => [p, i]).sort((x, y) => rang(x[0]) - rang(y[0]) || x[1] - y[1]).map((x) => x[0]);
    section(nom + (codeSortie ? ' s’est arrêté sur une erreur' : ' a terminé') + ' en ' + duree(Date.now() - debut));
    console.log('');
    if (paires.length && !paires.some((p) => p[1])) console.log('  Aucune nouvelle offre cette fois.\n');
    else if (paires.length) {
      fiche(paires.map(([k, v]) => [k, nombre(v), !v ? C.gris : /envoyée/i.test(k) ? C.gras + C.vert : /échec|illisible|injoignable/i.test(k) ? C.rouge : C.blanc]));
      console.log('');
    }
    if (erreurs || codeSortie) console.log('  ' + peindre(C.gris, 'Détail des erreurs dans le dossier log/') + '\n');
    titreFenetre((codeSortie ? '× ' : '√ ') + nom);
  }

  return { dire, titre, annonce };
}

// ── Etapes (demarrage, installation) ─────────────────────────────────────────
// Une ligne par etape, animee tant qu'elle dure. Hors terminal : une seule
// ligne, a la fin.
function etape(nomEtape) {
  const t0 = Date.now();
  let ratio = null, note = '', minuteur = null, i = 0;
  const tete = (signe, couleur) => '  ' + peindre(couleur, signe) + '  ' + peindre(C.blanc, nomEtape.padEnd(24));
  const dessiner = () => {
    const l = 24, p = i++ % (l + 8);
    const vague = [...Array(l)].map((_, k) => (k <= p && k > p - 8 ? peindre(C.bleu, '█') : peindre(C.fonce, '░'))).join('');
    process.stdout.write('\r' + tete('·', C.bleu) + (ratio === null ? vague : barre(ratio, l)) + '  '
      + peindre(C.gris, [ratio === null ? '' : Math.round(ratio * 100) + ' %', note, duree(Date.now() - t0)].filter(Boolean).join('  ')) + '\x1b[K');
  };
  if (TTY) { process.stdout.write('\x1b[?25l'); dessiner(); minuteur = setInterval(dessiner, 90); }
  const finir = (signe, couleur, texte) => {
    clearInterval(minuteur);
    console.log((TTY ? '\r' : '') + tete(signe, couleur) + peindre(C.gris, texte || '') + (TTY ? '\x1b[K\x1b[?25h' : ''));
  };
  return {
    avancer(r, n) { if (r !== undefined && r !== null) ratio = r; if (n !== undefined) note = n; },
    ok: (texte) => finir('√', C.vert, texte),
    attention: (texte) => finir('!', C.jaune, texte),
    echec: (texte) => finir('×', C.rouge, texte),
  };
}

// Messages internes du launcher : « [profil]  texte ».
const service = (nom) => (m) => ligne('info', peindre(C.gris, nom + '  ') + nettoyer(m));

module.exports = { C, TTY, peindre, sansCouleur, nettoyer, nombre, duree, lisere, enteteLauncher, enteteRobot, titreFenetre, ligne, section, barre, fiche, ecranRobot, etape, service };
