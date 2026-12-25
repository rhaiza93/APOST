/* ─────────────────────────────────────────────────────────────────────────────
   Modeles de CV : source unique.

   Le meme fichier sert des deux cotes :
     - dans le navigateur (Utilitaires IA > Adapter mon CV), charge par une
       balise <script> et expose window.ApostCvModeles ;
     - dans Node (robots de candidature), charge par require() pour fabriquer un
       CV taille sur l'annonce avant de le joindre a la candidature.

   Sans cette mise en commun, le CV telecharge depuis l'application et le CV
   envoye par un robot auraient fini par diverger : deux catalogues, deux mises
   en page, deux corrections a faire a chaque retouche.
   ────────────────────────────────────────────────────────────────────────── */
(function (racine, definir) {
  var api = definir();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else racine.ApostCvModeles = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // ── Catalogue ──────────────────────────────────────────────────────────────
  // `layout` decide de la structure de la page, pas seulement de la couleur :
  // deux modeles de familles differentes ne se ressemblent pas une fois imprimes.
  //   aside     : colonne laterale claire a gauche, en-tete pleine largeur
  //   bandeau   : bande verticale foncee sur toute la hauteur
  //   colonne   : une seule colonne, en-tete plat
  //   entete    : en-tete graphique, corps sur deux colonnes 62/38
  //   editorial : nom en tres grand, grille de magazine
  //   frise     : experiences en frise verticale
  var CV_TEMPLATES = [
    {
      id: 'moderne', nom: 'Moderne', pitch: 'Colonne latérale claire, en-tête dégradé',
      layout: 'aside', police: 'sans',
      accent: '#6C4CF0', encre: '#231F38', entete: ['#241F3B', '#3F3480'],
    },
    {
      id: 'nova', nom: 'Nova', pitch: "Bande verticale foncée, médaillon d'initiales",
      layout: 'bandeau', police: 'sans',
      accent: '#8B5CF6', encre: '#1B1533', entete: ['#1E1B3A', '#4C2E8F'],
    },
    {
      id: 'minimal', nom: 'Minimal', pitch: 'Noir et blanc, filets fins, tout par la typo',
      layout: 'colonne', police: 'sans', clair: true,
      accent: '#111827', encre: '#111827', entete: ['#FFFFFF', '#FFFFFF'],
    },
    {
      id: 'editorial', nom: 'Éditorial', pitch: 'Nom en très grand, grille de magazine',
      layout: 'editorial', police: 'sans', clair: true,
      accent: '#E11D48', encre: '#1C1917', entete: ['#FFFFFF', '#FFFFFF'],
    },
    {
      id: 'tech', nom: 'Tech', pitch: 'Frise verticale, libellés en chasse fixe',
      layout: 'frise', police: 'mono',
      accent: '#0EA5E9', encre: '#0B2136', entete: ['#08192B', '#0F3D63'],
    },
    {
      id: 'elegant', nom: 'Élégant', pitch: 'Serif racé, filets doubles, très sobre',
      layout: 'editorial', police: 'serif', clair: true,
      accent: '#0F766E', encre: '#134E4A', entete: ['#FFFFFF', '#FFFFFF'],
    },
    {
      id: 'corporate', nom: 'Corporate', pitch: 'Bleu marine, colonne latérale, classique',
      layout: 'aside', police: 'sans',
      accent: '#1D4ED8', encre: '#172554', entete: ['#152048', '#1E3A8A'],
    },
    {
      id: 'audace', nom: 'Audace', pitch: 'En-tête en diagonale, couleurs franches',
      layout: 'entete', police: 'sans',
      accent: '#DB2777', encre: '#500724', entete: ['#831843', '#DB2777'],
    },
    {
      id: 'solaire', nom: 'Solaire', pitch: 'En-tête chaud, pastilles pleines',
      layout: 'entete', police: 'sans', chipsPleines: true,
      accent: '#EA580C', encre: '#431407', entete: ['#7C2D12', '#F97316'],
    },
    {
      id: 'ardoise', nom: 'Ardoise', pitch: 'Bande ardoise, gris chauds, très pro',
      layout: 'bandeau', police: 'serif',
      accent: '#475569', encre: '#0F172A', entete: ['#111827', '#334155'],
    },
  ];

  var PAR_DEFAUT = 'moderne';

  function templateParId(id) {
    for (var i = 0; i < CV_TEMPLATES.length; i++) {
      if (CV_TEMPLATES[i].id === id) return CV_TEMPLATES[i];
    }
    return CV_TEMPLATES[0];
  }

  // ── Outils ─────────────────────────────────────────────────────────────────
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // Teintes derivees de l'accent, calculees en dur : color-mix() et les
  // variables CSS ne survivent pas toujours a l'impression PDF.
  function melange(hex, vers, ratio) {
    var lire = function (h) {
      return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
    };
    var a = lire(hex), b = lire(vers);
    var m = function (x, y) { return Math.round(x + (y - x) * ratio); };
    return '#' + [m(a[0], b[0]), m(a[1], b[1]), m(a[2], b[2])].map(function (v) {
      return v.toString(16).padStart(2, '0');
    }).join('');
  }

  function initiales(nom) {
    var mots = String(nom || '').trim().split(/\s+/).filter(Boolean);
    if (!mots.length) return '';
    return mots.slice(0, 2).map(function (m) { return m.charAt(0); }).join('').toUpperCase();
  }

  var PILES = {
    sans: "'Segoe UI', -apple-system, BlinkMacSystemFont, Roboto, 'Helvetica Neue', Arial, sans-serif",
    serif: "Georgia, 'Iowan Old Style', 'Times New Roman', serif",
    mono: "'Segoe UI', -apple-system, Roboto, Arial, sans-serif",
  };
  var PILE_TITRES = {
    sans: null,
    serif: "Georgia, 'Iowan Old Style', 'Times New Roman', serif",
    mono: "Consolas, 'SFMono-Regular', 'Cascadia Mono', Menlo, monospace",
  };

  // ── Construction du document ───────────────────────────────────────────────
  // `d`   : le CV structure renvoye par l'IA
  // `inf` : l'identite lue dans Regles.txt (nom, tel, mail, adresse), qui sert
  //         de filet quand l'IA n'a pas rempli le bloc contact.
  // ── Nom du candidat en tete du CV ───────────────────────────────────────────
  // Signale le 18/11/2026 : le CV genere ne portait pas toujours le prenom ET
  // le nom. Le nom renvoye par l'IA passait avant celui lu dans le CV source ;
  // quand elle ne rendait que le prenom (ou rien), le nom disparaissait.
  // Regle : le nom lu dans le CV source d'abord, un nom complet (2 mots ou
  // plus) l'emporte toujours sur un prenom seul.
  var PARTICULES = /^(de|du|des|la|le|d'|van|von|da|di|el|al|ben|bin)$/i;
  function capitaliserNom(n) {
    return String(n || '').trim().replace(/\s+/g, ' ').split(' ').map(function (mot) {
      return mot.split('-').map(function (p) {
        // Seules les parties ecrites tout en minuscules sont corrigees : une
        // capitale volontaire (LE GOFF, McDonald) est conservee.
        if (!p || p !== p.toLowerCase() || PARTICULES.test(p)) return p;
        return p.charAt(0).toUpperCase() + p.slice(1);
      }).join('-');
    }).join(' ');
  }
  function nomCandidat(d, inf) {
    var source = capitaliserNom((inf || {}).nom);
    var parIa = capitaliserNom((d || {}).nom);
    var complet = function (n) { return n.split(' ').filter(Boolean).length >= 2; };
    if (complet(source)) return source;
    if (complet(parIa)) return parIa;
    return source || parIa;
  }

  // ── Nettoyage des donnees de l'IA avant mise en page ───────────────────────
  // Signale le 18/11/2026 : selon les emojis et les textes rendus par l'IA, le
  // CV pouvait casser. Emojis : la police n'a pas toujours le glyphe (carre
  // vide) ou les dessine en couleur. Textes : une puce interminable ou trop
  // d'experiences poussaient le CV au-dela de ce que l'ajustement a une page
  // sait absorber. On retire les emojis et on plafonne chaque champ sur le
  // budget deja demande a l'IA, en coupant a un mot avec « … ».
  var RE_EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{1F1E6}-\u{1F1FF}\u{FE0E}\u{FE0F}\u{200D}\u{20E3}\u{E0020}-\u{E007F}]/gu;
  function propreTexte(s, max) {
    var t = String(s == null ? '' : s)
      .replace(RE_EMOJI, '')
      .replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '')
      .replace(/\s+/g, ' ')
      .replace(/^[\s•·\-–—*]+/, '')
      .replace(/[–—]/g, '-')
      .replace(/(\d) (?=\d{3}(?!\d))/g, '$1\u00a0') // « 1 000 » ne se coupe pas
      .trim();
    // « Inconnu », « Non precise » : un champ vide vaut mieux sur un CV.
    if (/^(inconnue?|non (pr[ée]cis|renseign|communiqu|sp[ée]cifi)\S*|n\/?a|null|undefined|aucune?|-+)(\s*\(.*\))?$/i.test(t)) return '';
    // Trop long : la parenthese part en premier, c'est un detail.
    if (max && t.length > max) t = t.replace(/\s*\([^()]*\)/g, '').trim();
    if (max && t.length > max) {
      // Une phrase entiere plutot qu'un texte coupe : des points de suspension
      // sur un CV se voient tout de suite.
      var finPhrase = t.slice(0, max).lastIndexOf('. ');
      if (finPhrase > max * 0.45) return t.slice(0, finPhrase + 1);
      var coupe = t.slice(0, max - 1);
      var espace = coupe.lastIndexOf(' ');
      t = (espace > max * 0.6 ? coupe.slice(0, espace) : coupe).replace(/[\s,;:.\-]+$/, '') + '…';
    }
    return t;
  }
  function propreListe(l, maxElems, maxCar) {
    return (Array.isArray(l) ? l : [])
      .map(function (x) { return propreTexte(x, maxCar); })
      .filter(Boolean)
      .slice(0, maxElems);
  }
  function assainirCv(d) {
    d = d || {};
    var c = d.contact || {};
    return {
      nom: propreTexte(d.nom, 60),
      titre: propreTexte(d.titre, 90),
      accroche: propreTexte(d.accroche, 320),
      contact: {
        tel: propreTexte(c.tel, 30), email: propreTexte(c.email, 70),
        lieu: propreTexte(c.lieu, 60), linkedin: propreTexte(c.linkedin, 90),
      },
      competences: propreListe(d.competences, 12, 45),
      outils: propreListe(d.outils, 8, 35),
      langues: (Array.isArray(d.langues) ? d.langues : []).slice(0, 5).map(function (l) {
        return { langue: propreTexte(l && l.langue, 25), niveau: propreTexte(l && l.niveau, 30) };
      }).filter(function (l) { return l.langue; }),
      experiences: (Array.isArray(d.experiences) ? d.experiences : []).slice(0, 10).map(function (e, i) {
        e = e || {};
        return {
          poste: propreTexte(e.poste, 90), entreprise: propreTexte(e.entreprise, 70),
          dates: propreTexte(e.dates, 40), lieu: propreTexte(e.lieu, 40),
          points: propreListe(e.points, i < 3 ? 3 : 1, 170),
        };
      }).filter(function (e) { return e.poste || e.entreprise; }),
      formations: (Array.isArray(d.formations) ? d.formations : []).slice(0, 4).map(function (f) {
        f = f || {};
        return { intitule: propreTexte(f.intitule, 110), etablissement: propreTexte(f.etablissement, 70), annee: propreTexte(f.annee, 15) };
      }).filter(function (f) { return f.intitule; }),
      certifications: propreListe(d.certifications, 4, 70),
      motsClesAts: propreListe(d.motsClesAts, 20, 40),
    };
  }

  // ── Alleger un CV trop long ────────────────────────────────────────────────
  // Plutot que de reduire le texte jusqu'a l'illisible, on retire du detail par
  // paliers. Aucun poste, aucun diplome n'est jamais supprime : seulement des
  // puces et des pastilles, en commencant par les moins utiles.
  var PALIERS = [
    null,
    { competences: 10, outils: 8, recentes: 3, puces: 2, anciennes: 1 },
    { competences: 9, outils: 6, recentes: 3, puces: 2, anciennes: 0 },
    { competences: 8, outils: 5, recentes: 2, puces: 2, anciennes: 0 },
    { competences: 6, outils: 4, recentes: 2, puces: 1, anciennes: 0 },
  ];
  function allegerCv(d, niveau) {
    var c = assainirCv(d);
    var p = PALIERS[niveau];
    if (!p) return c;
    c.competences = c.competences.slice(0, p.competences);
    c.outils = c.outils.slice(0, p.outils);
    c.experiences.forEach(function (e, i) {
      e.points = e.points.slice(0, i < p.recentes ? p.puces : p.anciennes);
    });
    return c;
  }

  function construireCvHtml(d, inf, templateId) {
    d = assainirCv(d);
    inf = inf || {};
    var t = templateParId(templateId || PAR_DEFAUT);
    var A = t.accent;
    var ENCRE = t.encre;

    var chipFond = t.chipsPleines ? melange(A, '#ffffff', 0.82) : melange(A, '#ffffff', 0.91);
    var chipBord = melange(A, '#ffffff', t.chipsPleines ? 0.55 : 0.76);
    var chipTexte = melange(A, '#000000', 0.30);
    var filet = t.clair ? melange(ENCRE, '#ffffff', 0.86) : '#E7E7EE';
    var douxTexte = melange(ENCRE, '#ffffff', 0.25);
    var sourdine = melange(ENCRE, '#ffffff', 0.38);

    // Les coordonnees lues dans le CV source priment sur celles de l'IA, qui
    // peut les omettre ou les deformer ; l'IA ne fait que completer.
    var ia = d.contact || {};
    var contact = {
      tel: inf.tel || ia.tel || '',
      email: inf.mail || ia.email || '',
      lieu: inf.adresse || ia.lieu || '',
      linkedin: ia.linkedin || '',
    };
    var nom = nomCandidat(d, inf);
    // Un nom compose ne se coupe pas sur son trait d'union.
    var nomHtml = nom.split(' ').map(function (m) { return '<span class="insecable">' + esc(m) + '</span>'; }).join(' ');

    // ── Fragments ────────────────────────────────────────────────────────────
    var chips = function (liste, cls) {
      return (liste || []).map(function (x) {
        return '<span class="chip' + (cls ? ' ' + cls : '') + '">' + esc(x) + '</span>';
      }).join('');
    };
    var lignesContact = [contact.tel, contact.email, contact.lieu, contact.linkedin]
      .filter(Boolean)
      .map(function (x) { return '<span>' + esc(x) + '</span>'; })
      .join('');

    var langues = (d.langues || []).map(function (l) {
      return '<li><span>' + esc(l.langue) + '</span><em>' + esc(l.niveau) + '</em></li>';
    }).join('');
    var certifs = (d.certifications || []).map(function (x) {
      return '<li>' + esc(x) + '</li>';
    }).join('');
    var formations = (d.formations || []).map(function (f) {
      var second = [f.etablissement, f.annee].filter(Boolean).map(esc).join(' &middot; ');
      return '<div class="form"><b>' + esc(f.intitule) + '</b>'
        + (second ? '<span>' + second + '</span>' : '') + '</div>';
    }).join('');

    var experiences = (d.experiences || []).map(function (e) {
      var puces = (e.points || []).filter(Boolean);
      var lieu = e.lieu ? ' &middot; ' + esc(e.lieu) : '';
      return '<article class="xp">'
        + '<div class="xp-tete"><h4>' + esc(e.poste) + '</h4>'
        + '<span class="xp-dates">' + esc(e.dates) + '</span></div>'
        + '<div class="xp-sous">' + esc(e.entreprise) + lieu + '</div>'
        + (puces.length ? '<ul>' + puces.map(function (p) { return '<li>' + esc(p) + '</li>'; }).join('') + '</ul>' : '')
        + '</article>';
    }).join('');

    var titreSection = function (libelle) { return '<h3 class="sec">' + esc(libelle) + '</h3>'; };
    var bloc = function (libelle, contenu) {
      return contenu ? '<section>' + titreSection(libelle) + contenu + '</section>' : '';
    };

    var secAccroche = d.accroche ? '<section><p class="accroche">' + esc(d.accroche) + '</p></section>' : '';
    var secComp = bloc('Compétences', (d.competences || []).length ? '<div class="chips">' + chips(d.competences) + '</div>' : '');
    var secOutils = bloc('Outils', (d.outils || []).length ? '<div class="chips">' + chips(d.outils, 'creux') + '</div>' : '');
    var secCompOutils = bloc('Compétences',
      ((d.competences || []).length || (d.outils || []).length)
        ? '<div class="chips">' + chips(d.competences) + chips(d.outils, 'creux') + '</div>' : '');
    var secLang = bloc('Langues', langues ? '<ul class="langues">' + langues + '</ul>' : '');
    var secCert = bloc('Certifications', certifs ? '<ul class="certifs">' + certifs + '</ul>' : '');
    var secExp = bloc('Expériences', experiences);
    var secForm = bloc('Formation', formations);

    var enteteContenu = '<h1>' + nomHtml + '</h1>'
      + (d.titre ? '<div class="role">' + esc(d.titre) + '</div>' : '')
      + (lignesContact ? '<div class="contacts">' + lignesContact + '</div>' : '');

    // ── Corps, selon la structure du modele ──────────────────────────────────
    var corps;
    if (t.layout === 'aside') {
      corps = '<header class="tete">' + enteteContenu + '</header>'
        + '<div class="corps aside">'
        + '<aside class="cv-side">' + secComp + secOutils + secLang + secCert + '</aside>'
        + '<main class="cv-main">' + secAccroche + secExp + secForm + '</main>'
        + '</div>';
    } else if (t.layout === 'bandeau') {
      corps = '<div class="corps bandeau">'
        + '<aside class="cv-side">'
        + '<div class="medaillon">' + esc(initiales(nom)) + '</div>'
        + '<h1>' + nomHtml + '</h1>'
        + (d.titre ? '<div class="role">' + esc(d.titre) + '</div>' : '')
        + (lignesContact ? '<div class="contacts">' + lignesContact + '</div>' : '')
        + secComp + secOutils + secLang
        + '</aside>'
        + '<main class="cv-main">' + secAccroche + secExp + secForm + secCert + '</main>'
        + '</div>';
    } else if (t.layout === 'colonne') {
      corps = '<header class="tete">' + enteteContenu + '</header>'
        + '<div class="corps colonne"><main class="cv-main">'
        + secAccroche + secCompOutils + secExp
        + '<div class="duo"><div>' + secForm + '</div><div>' + secLang + secCert + '</div></div>'
        + '</main></div>';
    } else if (t.layout === 'entete') {
      corps = '<header class="tete tete-diag">' + enteteContenu + '</header>'
        + '<div class="corps entete">'
        + '<main class="cv-main">' + secAccroche + secExp + '</main>'
        + '<aside class="cv-side">' + secComp + secOutils + secForm + secLang + secCert + '</aside>'
        + '</div>';
    } else if (t.layout === 'frise') {
      corps = '<header class="tete">' + enteteContenu + '</header>'
        + '<div class="corps colonne"><main class="cv-main">'
        + secAccroche + secCompOutils
        + (experiences ? '<section>' + titreSection('Parcours') + '<div class="frise">' + experiences + '</div></section>' : '')
        + '<div class="duo"><div>' + secForm + secCert + '</div><div>' + secLang + '</div></div>'
        + '</main></div>';
    } else { // editorial
      corps = '<header class="tete tete-edito">'
        + '<h1>' + nomHtml + '</h1>'
        + (d.titre ? '<div class="role">' + esc(d.titre) + '</div>' : '')
        + (lignesContact ? '<div class="contacts">' + lignesContact + '</div>' : '')
        + '</header>'
        + '<div class="corps editorial">'
        + '<main class="cv-main">' + secAccroche + secExp + '</main>'
        + '<aside class="cv-side">' + secComp + secOutils + secForm + secLang + secCert + '</aside>'
        + '</div>';
    }

    var pile = PILES[t.police] || PILES.sans;
    var pileTitres = PILE_TITRES[t.police] || pile;
    var pileEtiquettes = t.police === 'mono' ? PILE_TITRES.mono : pileTitres;

    return '<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8">'
      + '<meta name="viewport" content="width=device-width,initial-scale=1">'
      + '<title>CV ' + esc(nom) + '</title><style>'
      + css(t, { A: A, ENCRE: ENCRE, chipFond: chipFond, chipBord: chipBord, chipTexte: chipTexte,
                 filet: filet, douxTexte: douxTexte, sourdine: sourdine,
                 pile: pile, pileTitres: pileTitres, pileEtiquettes: pileEtiquettes })
      + '</style></head><body><div class="cv"><div class="cv-inner">'
      + corps
      + '</div></div>' + SCRIPT_TENUE + '</body></html>';
  }

  // ── Feuille de style ───────────────────────────────────────────────────────
  function css(t, c) {
    var degrade = 'linear-gradient(125deg, ' + t.entete[0] + ', ' + t.entete[1] + ')';

    var base = [
      '@page { size: A4; margin: 0; }',
      // Aucun mot, adresse ou lien ne doit sortir de sa colonne.
      '.cv, .cv * { overflow-wrap: anywhere; word-break: normal; min-width: 0; }',
      '.chip { max-width: 100%; }',
      '.insecable { white-space: nowrap; }',
      '*, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }',
      'html, body { background: #ECECF1; }',
      'body { font-family: ' + c.pile + '; color: ' + melange(c.ENCRE, '#ffffff', 0.18) + ';',
      '  line-height: 1.5; font-size: 12px; -webkit-print-color-adjust: exact; print-color-adjust: exact;',
      '  -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility; }',

      /* Une page A4, une seule : la boite est figee a la taille de la feuille et
         le contenu est mis a l'echelle pour y tenir (script en bas de page). */
      '.cv { width: 210mm; height: 296.6mm; margin: 12mm auto; background: #fff;',
      '  box-shadow: 0 14px 44px rgba(0,0,0,.16); overflow: hidden; }',
      '.cv-inner { width: 210mm; transform-origin: top left; --air: 0mm; }',

      /* En-tete */
      '.tete { background: ' + degrade + '; color: #fff; padding: 13mm 15mm 11mm; }',
      '.tete h1 { font-family: ' + c.pileTitres + '; font-size: 27px; font-weight: 800;',
      '  letter-spacing: -0.015em; line-height: 1.1; }',
      '.tete .role { color: rgba(255,255,255,.87); font-weight: 600; font-size: 14px; margin-top: 2mm; }',
      '.tete .contacts { margin-top: 5mm; font-size: 10.5px; color: rgba(255,255,255,.9);',
      '  display: flex; flex-wrap: wrap; gap: 1mm 6mm; }',
      '.tete .contacts span { display: inline-block; overflow-wrap: anywhere; }',

      /* Corps */
      '.corps { display: block; }',
      '.cv-main { padding: 10mm 15mm; }',
      '.cv-side { padding: 10mm 15mm; }',
      'section { margin-bottom: calc(7mm + var(--air)); }',
      'section:last-child { margin-bottom: 0; }',

      /* Titres de rubrique */
      'h3.sec { font-family: ' + c.pileEtiquettes + '; font-size: 9.5px; text-transform: uppercase;',
      '  letter-spacing: .16em; font-weight: 700; color: ' + c.A + '; margin: 0 0 3mm;',
      '  padding-bottom: 1.5mm; border-bottom: 1.5px solid ' + c.filet + '; }',

      /* Accroche */
      '.accroche { font-size: 11.5px; color: ' + c.douxTexte + '; border-left: 2.5px solid ' + c.A + ';',
      '  padding-left: 4mm; line-height: 1.62; }',

      /* Pastilles de competences */
      '.chips { display: flex; flex-wrap: wrap; gap: 1.5mm; }',
      '.chip { display: inline-block; background: ' + c.chipFond + '; border: 1px solid ' + c.chipBord + ';',
      '  color: ' + c.chipTexte + '; padding: 1mm 2.6mm; border-radius: 3mm; font-size: 10px; line-height: 1.35; }',
      '.chip.creux { background: transparent; color: ' + c.douxTexte + '; border-color: ' + c.filet + '; }',

      /* Experiences */
      '.xp { margin-bottom: calc(5mm + var(--air) * .5); break-inside: avoid; page-break-inside: avoid; }',
      '.xp:last-child { margin-bottom: 0; }',
      '.xp-tete { display: flex; justify-content: space-between; align-items: baseline; gap: 4mm; }',
      '.xp h4 { font-family: ' + c.pileTitres + '; font-size: 13px; font-weight: 700; color: ' + c.ENCRE + '; line-height: 1.28; }',
      '.xp-dates { font-size: 10px; color: ' + c.sourdine + '; white-space: nowrap; flex-shrink: 0; font-variant-numeric: tabular-nums; }',
      '.xp-sous { font-size: 11px; color: ' + c.A + '; font-weight: 600; margin: .5mm 0 1.5mm; }',
      '.xp ul { list-style: none; }',
      '.xp li { position: relative; padding-left: 4mm; font-size: 11px; color: ' + c.douxTexte + ';',
      '  margin-bottom: 1mm; line-height: 1.5; }',
      '.xp li:last-child { margin-bottom: 0; }',
      '.xp li::before { content: ""; position: absolute; left: 0; top: 2.2mm; width: 1.4mm; height: 1.4mm;',
      '  border-radius: 50%; background: ' + c.A + '; }',

      /* Langues, certifications, formation */
      'ul.langues { list-style: none; }',
      /* Sans min-width:0, un libelle long deborde sur le niveau au lieu de passer a la ligne. */
      'ul.langues li { display: flex; justify-content: space-between; align-items: baseline; gap: 3mm;',
      '  font-size: 11px; padding: 1mm 0; border-bottom: 1px dashed ' + c.filet + '; }',
      'ul.langues li:last-child { border-bottom: none; }',
      'ul.langues li > span { flex: 0 0 auto; max-width: 60%; }',
      'ul.langues em { color: ' + c.A + '; font-style: normal; font-weight: 600; flex: 0 1 auto; text-align: right; }',
      'ul.certifs { list-style: none; }',
      'ul.certifs li { font-size: 10.5px; padding: 1mm 0 1mm 4mm; position: relative;',
      '  color: ' + c.douxTexte + '; line-height: 1.45; }',
      'ul.certifs li::before { content: ""; position: absolute; left: 0; top: 2.4mm; width: 1.5mm; height: 1.5mm;',
      '  border-radius: 50%; background: ' + c.A + '; }',
      '.form { margin-bottom: 3mm; font-size: 11px; break-inside: avoid; }',
      '.form:last-child { margin-bottom: 0; }',
      '.form b { display: block; color: ' + c.ENCRE + '; font-weight: 700; line-height: 1.35; }',
      '.form span { color: ' + c.sourdine + '; font-size: 10px; }',

      /* Deux colonnes de bas de page */
      '.duo { display: grid; grid-template-columns: 50% 50%; }',
      '.duo > div:first-child { padding-right: 6mm; }',
      '.duo > div:last-child { padding-left: 6mm; }',

      '@media print { html, body { background: #fff; } .cv { margin: 0; box-shadow: none; } }',
    ];

    // ── Variations de structure ───────────────────────────────────────────────
    var parLayout = {
      aside: [
        // Le fond de la colonne laterale et son filet sont peints sur la feuille
        // elle-meme, pas sur la colonne : posee sur la colonne, la teinte
        // s'arretait a la derniere rubrique et laissait un bas de page blanc
        // coupe en deux.
        '.cv { background: linear-gradient(to right, ' + melange(c.A, '#ffffff', 0.965) + ' 0 calc(33% - 1px), '
          + c.filet + ' calc(33% - 1px) 33%, #fff 33%); }',
        '.corps.aside { display: grid; grid-template-columns: 33% 67%; align-items: start; }',
        '.corps.aside .cv-side { padding: 10mm 8mm 10mm 15mm; }',
        '.corps.aside .cv-main { padding-left: 8mm; }',
      ],
      bandeau: [
        // La bande doit descendre jusqu'en bas de la feuille. Deux pixels de
        // moins que la page : a la hauteur exacte, le calage de fin de page
        // croyait deborder et reduisait tout le CV de 0,6 %, ce qui decollait
        // justement la bande du bas.
        // Le fond est peint sur la feuille pour aller jusqu'au bord du papier.
        // Un bloc plein, pas un degrade transparent : certains lecteurs PDF
        // (pdf.js, celui de Firefox) peignaient la page entiere en rose.
        '.cv, .cv-inner { position: relative; }',
        '.cv::before { content: ""; position: absolute; left: 0; top: 0; bottom: 0; width: 36%; background: ' + degrade + '; }',
        '.corps.bandeau { display: grid; grid-template-columns: 36% 64%; align-items: stretch; min-height: calc(296.6mm - 2px); }',
        '.corps.bandeau .cv-side { color: #fff; padding: 14mm 9mm 12mm 12mm; }',
        '.corps.bandeau .cv-side h1 { font-family: ' + c.pileTitres + '; font-size: 21px; font-weight: 800;',
        '  line-height: 1.14; letter-spacing: -.01em; }',
        '.corps.bandeau .cv-side .role { font-size: 12px; font-weight: 600; color: rgba(255,255,255,.82); margin-top: 1.5mm; }',
        '.corps.bandeau .cv-side .contacts { display: block; margin: 5mm 0 8mm; font-size: 10px; color: rgba(255,255,255,.85); }',
        '.corps.bandeau .cv-side .contacts span { display: block; padding: .7mm 0; overflow-wrap: anywhere; }',
        '.corps.bandeau .cv-side h3.sec { color: rgba(255,255,255,.72); border-bottom-color: rgba(255,255,255,.22); }',
        '.corps.bandeau .cv-side .chip { background: rgba(255,255,255,.13); border-color: rgba(255,255,255,.2); color: #fff; }',
        '.corps.bandeau .cv-side .chip.creux { background: transparent; color: rgba(255,255,255,.8); }',
        '.corps.bandeau .cv-side ul.langues li { border-bottom-color: rgba(255,255,255,.16); color: rgba(255,255,255,.92); }',
        '.corps.bandeau .cv-side ul.langues em { color: #fff; }',
        '.medaillon { width: 17mm; height: 17mm; border-radius: 50%; background: rgba(255,255,255,.14);',
        '  border: 1.5px solid rgba(255,255,255,.35); display: flex; align-items: center; justify-content: center;',
        '  font-size: 17px; font-weight: 800; letter-spacing: .04em; color: #fff; margin-bottom: 5mm; }',
        '.corps.bandeau .cv-main { padding: 14mm 15mm 12mm 10mm; }',
      ],
      colonne: [
        '.corps.colonne .cv-main { padding: 9mm 15mm 12mm; }',
      ],
      entete: [
        // Coupe franche en diagonale : un clip-path taille le fond lui-meme.
        // Une bande blanche posee par-dessus laissait un coin de couleur depasser
        // du cote oppose a la pente.
        '.tete-diag { padding-bottom: 15mm; clip-path: polygon(0 0, 100% 0, 100% 100%, 0 calc(100% - 9mm)); }',
        '.corps.entete { display: grid; grid-template-columns: 62% 38%; align-items: start; }',
        '.corps.entete .cv-main { padding: 8mm 8mm 10mm 15mm; }',
        '.corps.entete .cv-side { padding: 8mm 15mm 10mm 8mm; border-left: 1px solid ' + c.filet + '; }',
      ],
      editorial: [
        '.tete-edito { background: #fff; color: ' + c.ENCRE + '; padding: 16mm 15mm 7mm;',
        '  border-bottom: 2.5px solid ' + c.A + '; }',
        '.tete-edito h1 { font-family: ' + c.pileTitres + '; font-size: 44px; font-weight: 800;',
        '  letter-spacing: -.035em; line-height: .98; }',
        '.tete-edito .role { color: ' + c.A + '; font-size: 13px; font-weight: 700; margin-top: 3mm;',
        '  text-transform: uppercase; letter-spacing: .13em; }',
        '.tete-edito .contacts { margin-top: 5mm; font-size: 10.5px; color: ' + c.sourdine + ';',
        '  display: flex; flex-wrap: wrap; gap: 1mm 5mm; }',
        '.tete-edito .contacts span::after { content: ""; }',
        '.corps.editorial { display: grid; grid-template-columns: 63% 37%; align-items: start; }',
        '.corps.editorial .cv-main { padding: 9mm 8mm 10mm 15mm; }',
        '.corps.editorial .cv-side { padding: 9mm 15mm 10mm 8mm; border-left: 1px solid ' + c.filet + '; }',
      ],
      frise: [
        '.frise { position: relative; padding-left: 6mm; }',
        '.frise::before { content: ""; position: absolute; left: 1.4mm; top: 1.5mm; bottom: 1.5mm; width: 1px;',
        '  background: ' + melange(c.A, '#ffffff', 0.6) + '; }',
        '.frise .xp::before { content: ""; position: absolute; left: -6mm; top: 1.6mm; width: 2.8mm; height: 2.8mm;',
        '  border-radius: 50%; background: #fff; border: 1.4px solid ' + c.A + '; }',
        '.frise .xp { position: relative; }',
        '.corps.colonne .cv-main { padding: 9mm 15mm 12mm; }',
      ],
    };

    // ── Variations de style ───────────────────────────────────────────────────
    var parModele = [];
    if (t.clair) {
      // Modeles sans aplat : la hierarchie tient a la typo et aux filets.
      parModele.push('.tete { background: #fff; color: ' + c.ENCRE + '; padding: 15mm 15mm 6mm;'
        + ' border-bottom: 1px solid ' + c.filet + '; }');
      parModele.push('.tete .role { color: ' + c.A + '; }');
      parModele.push('.tete .contacts { color: ' + c.sourdine + '; }');
    }
    if (t.id === 'minimal') {
      parModele.push('.tete { padding-bottom: 5mm; border-bottom: 2px solid ' + c.ENCRE + '; }');
      parModele.push('.tete h1 { font-size: 30px; letter-spacing: -.025em; }');
      parModele.push('.tete .role { font-size: 12.5px; text-transform: uppercase; letter-spacing: .18em; font-weight: 700; }');
      // Pas de pastilles : une liste separee par des points, plus calme.
      parModele.push('.chips { display: block; font-size: 11px; color: ' + c.douxTexte + '; line-height: 1.75; }');
      parModele.push('.chip { background: none; border: 0; padding: 0; margin-right: 2.2mm; font-size: 11px; color: ' + c.douxTexte + '; }');
      // Le point separateur porte ses propres marges : une espace dans content
      // serait avalee par la mise en page inline, et les mots se colleraient.
      parModele.push('.chip::after { content: "\\00b7"; margin-left: 2.2mm; color: ' + melange(c.ENCRE, '#ffffff', 0.72) + '; }');
      parModele.push('.chips .chip:last-child { margin-right: 0; }');
      parModele.push('.chips .chip:last-child::after { content: ""; margin: 0; }');
      parModele.push('h3.sec { color: ' + c.ENCRE + '; border-bottom-color: ' + c.ENCRE + '; border-bottom-width: 1px; }');
      parModele.push('.accroche { border-left: 0; padding-left: 0; font-size: 12px; }');
      parModele.push('.xp li::before { background: ' + melange(c.ENCRE, '#ffffff', 0.55) + '; }');
    }
    if (t.id === 'editorial') {
      parModele.push('h3.sec { letter-spacing: .2em; border-bottom-width: 1px; }');
      parModele.push('.accroche { border-left: 0; padding-left: 0; font-size: 13px; line-height: 1.55;'
        + ' color: ' + c.ENCRE + '; font-weight: 500; }');
      parModele.push('.xp h4 { font-size: 13.5px; }');
    }
    if (t.id === 'elegant') {
      parModele.push('.tete-edito h1 { font-size: 38px; font-weight: 700; letter-spacing: -.02em; }');
      parModele.push('.tete-edito { border-bottom: 1px solid ' + c.A + '; box-shadow: 0 3px 0 -1.5px ' + melange(c.A, '#ffffff', 0.7) + '; }');
      parModele.push('.tete-edito .role { text-transform: none; letter-spacing: .02em; font-style: italic; font-weight: 600; font-size: 14px; }');
      parModele.push('.accroche { font-style: italic; border-left-width: 1.5px; }');
      parModele.push('h3.sec { font-weight: 600; letter-spacing: .18em; }');
    }
    if (t.id === 'tech') {
      parModele.push('.tete .contacts, .xp-dates { font-family: ' + PILE_TITRES.mono + '; }');
      parModele.push('.xp-dates { font-size: 9.5px; letter-spacing: -.01em; }');
      parModele.push('.chip { border-radius: 1.2mm; font-family: ' + PILE_TITRES.mono + '; font-size: 9.5px; }');
    }
    if (t.id === 'ardoise') {
      parModele.push('.corps.bandeau .cv-side .role { font-style: italic; }');
      parModele.push('h3.sec { font-family: ' + PILES.sans + '; }');
      // Georgia est large : a 21px, un nom compose passait a la ligne sur le
      // trait d'union, ce qui coupe le nom en deux dans la bande.
      parModele.push('.corps.bandeau .cv-side h1 { font-size: 19px; }');
    }
    if (t.chipsPleines) {
      parModele.push('.chip { border-radius: 1.5mm; font-weight: 600; }');
    }

    return base.concat(parLayout[t.layout] || []).concat(parModele).join('\n');
  }

  // ── Tenir sur une page ─────────────────────────────────────────────────────
  // On elargit le contenu de 1/k puis on le reduit de k : le texte devient plus
  // petit mais la mise en page garde la largeur de la feuille (une simple
  // reduction laisserait une bande blanche a droite). Elargir raccourcit encore
  // la colonne, donc on repete jusqu'a convergence. A l'inverse, un CV court
  // laisse un grand vide en bas : on redistribue alors l'espace entre les
  // rubriques plutot que de le laisser s'accumuler sous la derniere ligne.
  var SCRIPT_TENUE = '<scr' + 'ipt>(function () {\n'
    + '  var page = document.querySelector(".cv");\n'
    + '  var inner = document.querySelector(".cv-inner");\n'
    + '  if (!page || !inner) return;\n'
    + '  var MINI = 0.62;\n'
    + '  function poser(k, largeur) {\n'
    + '    inner.style.width = (largeur / k) + "px";\n'
    + '    inner.style.transform = k < 1 ? "scale(" + k + ")" : "none";\n'
    + '    return inner.scrollHeight * k;\n'
    + '  }\n'
    + '  function ajuster() {\n'
    + '    page.style.height = ""; page.style.overflow = "";\n'
    + '    inner.style.setProperty("--air", "0mm");\n'
    + '    var dispo = page.clientHeight - 1;\n'
    + '    var largeur = page.clientWidth;\n'
    + '    var k = 1, h = poser(k, largeur);\n'
    + '    for (var i = 0; i < 8 && h > dispo && k > MINI; i++) {\n'
    + '      k = Math.max(MINI, k * (dispo / h) * 0.995);\n'
    + '      h = poser(k, largeur);\n'
    + '    }\n'
    + '    for (var j = 0; j < 6 && k < 1; j++) {\n'
    + '      var essai = Math.min(1, k * 1.03);\n'
    + '      if (poser(essai, largeur) > dispo) { poser(k, largeur); break; }\n'
    + '      k = essai;\n'
    + '    }\n'
    + '    if (k >= 1) {\n'
    + '      for (var a = 1; a <= 10; a++) {\n'
    + '        inner.style.setProperty("--air", a + "mm");\n'
    + '        if (poser(1, largeur) > dispo) { inner.style.setProperty("--air", (a - 1) + "mm"); poser(1, largeur); break; }\n'
    + '      }\n'
    + '    }\n'
    + '    h = inner.scrollHeight * (k < 1 ? k : 1);\n'
    + '    if (h > dispo && k <= MINI) { page.style.height = "auto"; page.style.overflow = "visible"; }\n'
    + '    return { echelle: k, hauteur: h, dispo: dispo };\n'
    + '  }\n'
    + '  window.__cvFit = ajuster;\n'
    + '  ajuster();\n'
    + '  window.addEventListener("beforeprint", ajuster);\n'
    + '})();</scr' + 'ipt>';

  // ── Apercu pour les selecteurs de modele ───────────────────────────────────
  // Une vignette dessinee en CSS pur : elle donne la structure du modele
  // (bande, colonnes, frise) sans avoir a rendre un vrai CV dans une iframe.
  function apercuHtml(t) {
    var A = t.accent;
    var fond = t.clair ? '#FFFFFF' : t.entete[0];
    var trait = function (style) { return '<i style="position:absolute;border-radius:2px;' + style + '"></i>'; };
    var gris = '#D7D7DE', grisClair = '#E7E7ED';
    var deg = 'linear-gradient(125deg,' + t.entete[0] + ',' + t.entete[1] + ')';

    if (t.layout === 'bandeau') {
      return '<span style="position:absolute;inset:0;background:#fff"></span>'
        + '<span style="position:absolute;left:0;top:0;bottom:0;width:36%;background:' + deg + '"></span>'
        + trait('left:7px;top:9px;width:14px;height:14px;border-radius:50%;background:rgba(255,255,255,.35)')
        + trait('left:7px;top:28px;width:24px;height:4px;background:rgba(255,255,255,.8)')
        + trait('left:7px;top:36px;width:17px;height:3px;background:rgba(255,255,255,.45)')
        + trait('left:7px;top:50px;width:21px;height:3px;background:' + A + ';opacity:.9')
        + trait('left:44%;top:14px;right:9px;height:4px;background:' + A)
        + trait('left:44%;top:24px;right:9px;height:3px;background:' + gris)
        + trait('left:44%;top:32px;right:16px;height:3px;background:' + grisClair)
        + trait('left:44%;top:46px;right:9px;height:3px;background:' + gris)
        + trait('left:44%;top:54px;right:20px;height:3px;background:' + grisClair);
    }
    if (t.layout === 'aside') {
      return '<span style="position:absolute;inset:0;background:#fff"></span>'
        + '<span style="position:absolute;left:0;right:0;top:0;height:34%;background:' + deg + '"></span>'
        + trait('left:9px;top:11px;width:34px;height:5px;background:rgba(255,255,255,.9)')
        + trait('left:9px;top:21px;width:22px;height:3px;background:rgba(255,255,255,.5)')
        + '<span style="position:absolute;left:0;top:34%;bottom:0;width:32%;background:' + melange(A, '#ffffff', 0.94) + '"></span>'
        + trait('left:8px;top:42px;width:18px;height:3px;background:' + A)
        + trait('left:8px;top:50px;width:14px;height:3px;background:' + gris)
        + trait('left:8px;top:58px;width:16px;height:3px;background:' + grisClair)
        + trait('left:38%;top:42px;right:9px;height:3px;background:' + A)
        + trait('left:38%;top:50px;right:9px;height:3px;background:' + gris)
        + trait('left:38%;top:58px;right:18px;height:3px;background:' + grisClair);
    }
    if (t.layout === 'entete') {
      return '<span style="position:absolute;inset:0;background:#fff"></span>'
        + '<span style="position:absolute;left:0;right:0;top:0;height:38%;background:' + deg + ';clip-path:polygon(0 0,100% 0,100% 78%,0 100%)"></span>'
        + trait('left:9px;top:11px;width:36px;height:5px;background:rgba(255,255,255,.9)')
        + trait('left:9px;top:21px;width:20px;height:3px;background:rgba(255,255,255,.5)')
        + trait('left:9px;top:46px;width:38%;height:3px;background:' + A)
        + trait('left:9px;top:54px;width:44%;height:3px;background:' + gris)
        + trait('left:9px;top:62px;width:36%;height:3px;background:' + grisClair)
        + trait('right:9px;top:46px;width:26%;height:3px;background:' + A)
        + trait('right:9px;top:54px;width:22%;height:3px;background:' + gris);
    }
    if (t.layout === 'frise') {
      return '<span style="position:absolute;inset:0;background:#fff"></span>'
        + '<span style="position:absolute;left:0;right:0;top:0;height:30%;background:' + deg + '"></span>'
        + trait('left:9px;top:10px;width:34px;height:5px;background:rgba(255,255,255,.9)')
        + trait('left:9px;top:20px;width:20px;height:3px;background:rgba(255,255,255,.5)')
        + trait('left:12px;top:38px;bottom:9px;width:1px;background:' + melange(A, '#ffffff', 0.5) + ';border-radius:0')
        + trait('left:9px;top:40px;width:7px;height:7px;border-radius:50%;background:' + A)
        + trait('left:9px;top:56px;width:7px;height:7px;border-radius:50%;background:' + A + ';opacity:.55')
        + trait('left:23px;top:40px;right:9px;height:3px;background:' + gris)
        + trait('left:23px;top:48px;right:20px;height:3px;background:' + grisClair)
        + trait('left:23px;top:56px;right:9px;height:3px;background:' + gris)
        + trait('left:23px;top:64px;right:24px;height:3px;background:' + grisClair);
    }
    if (t.layout === 'editorial') {
      return '<span style="position:absolute;inset:0;background:' + fond + '"></span>'
        + trait('left:9px;top:13px;right:9px;height:9px;background:' + melange(t.encre, '#ffffff', 0.12))
        + trait('left:9px;top:26px;width:30%;height:3px;background:' + A)
        + trait('left:9px;top:34px;right:9px;height:2px;background:' + A + ';border-radius:0')
        + trait('left:9px;top:44px;width:44%;height:3px;background:' + gris)
        + trait('left:9px;top:52px;width:50%;height:3px;background:' + grisClair)
        + trait('left:9px;top:60px;width:40%;height:3px;background:' + grisClair)
        + trait('right:9px;top:44px;width:24%;height:3px;background:' + gris)
        + trait('right:9px;top:52px;width:20%;height:3px;background:' + grisClair);
    }
    // colonne
    return '<span style="position:absolute;inset:0;background:' + fond + '"></span>'
      + trait('left:9px;top:12px;width:40%;height:6px;background:' + melange(t.encre, '#ffffff', 0.15))
      + trait('left:9px;top:23px;width:26%;height:3px;background:' + A)
      + trait('left:9px;top:32px;right:9px;height:2px;background:' + melange(t.encre, '#ffffff', 0.25) + ';border-radius:0')
      + trait('left:9px;top:42px;right:9px;height:3px;background:' + gris)
      + trait('left:9px;top:50px;right:18px;height:3px;background:' + grisClair)
      + trait('left:9px;top:60px;right:9px;height:3px;background:' + gris)
      + trait('left:9px;top:68px;right:26px;height:3px;background:' + grisClair);
  }

  // ── Le prompt qui produit le CV ────────────────────────────────────────────
  // Ecrit une fois pour toutes ici : les Utilitaires IA et les robots doivent
  // produire exactement le meme CV a partir de la meme annonce.
  function promptCvCible(regles, offre) {
    return [
      "Tu es un expert du CV et des filtres ATS. Voici le CV actuel du candidat, seule source de verite :",
      '',
      regles,
      '',
      '---',
      "Offre ciblee :",
      offre,
      '',
      '---',
      "REALIGNE ce CV sur l'offre. Regles absolues :",
      "1. N'invente RIEN : aucun employeur, outil, diplome, certification ou chiffre qui ne soit deja dans le CV source.",
      "2. N'OUBLIE AUCUNE experience : reprends TOUTES les experiences professionnelles, de la plus recente a la plus ancienne.",
      "3. Tu peux reordonner les competences (les plus pertinentes d'abord), reformuler les puces et reprendre le vocabulaire exact de l'offre (mots-cles ATS).",
      "4. Le titre et l'accroche visent le poste de l'offre, en restant fideles au parcours reel.",
      "5. Chaque puce d'experience commence par un verbe d'action a l'infinitif ou au participe (pilote, deploye, industrialise...), porte un resultat mesurable quand le CV source en donne un, et evite les formules creuses (« bonne maitrise de », « participation active a »).",
      "6. Le champ \"nom\" contient le PRENOM ET LE NOM complets du candidat, recopies exactement du CV source. Jamais le prenom seul, jamais un titre.",
      "7. UNE SEULE PAGE A4. Budget a respecter : accroche de 2 phrases (280 caracteres max) ; 8 a 12 competences ; 8 outils maximum ; les 3 experiences les plus recentes ont 2 a 3 puces, les plus anciennes 1 puce de synthese ; chaque puce fait 140 caracteres maximum ; 4 certifications maximum. Coupe le superflu, jamais un fait.",
      "8. \"certifications\" : UNIQUEMENT les certifications que le CV source annonce comme obtenues par le candidat. Une norme connue, un audit mene ou une demarche pilotee n'est PAS une certification obtenue. S'il n'y en a pas, tableau vide.",
      "9. Ne change jamais le sens d'une mission : piloter une demarche de certification n'est pas certifier, participer n'est pas diriger. Garde l'intitule de poste et l'employeur du CV source.",
      "10. Information absente du CV source : chaine vide. N'ecris jamais « inconnu » ni « non precise ».",
      "11. Dates recopiees telles quelles, au format « Mai 2021 - 2025 », en gardant la mention « actuel » quand elle y est. Competences et outils : 1 a 4 mots, sans parentheses. Niveau de langue : 3 mots maximum.",
      '',
      "Reponds UNIQUEMENT par un JSON valide, sans texte autour et sans balises de code, de cette forme exacte :",
      '{"nom":"","titre":"titre de poste aligne sur l\'offre","accroche":"2 phrases orientees offre, 280 caracteres max","contact":{"tel":"","email":"","lieu":"","linkedin":""},"competences":["8 a 12, les plus pertinentes d\'abord"],"outils":["8 max"],"langues":[{"langue":"","niveau":""}],"experiences":[{"poste":"","entreprise":"","dates":"","lieu":"","points":["2-3 puces pour les 3 plus recentes, 1 pour les plus anciennes, 140 caracteres max chacune"]}],"formations":[{"intitule":"","etablissement":"","annee":""}],"certifications":["4 max"],"motsClesAts":["mots-cles de l\'offre effectivement integres"]}',
      '',
      'Rappel : le tableau "experiences" contient TOUTES les experiences du CV source, sans exception, meme reduites a une puce.',
    ].join('\n');
  }

  return {
    CV_TEMPLATES: CV_TEMPLATES,
    PAR_DEFAUT: PAR_DEFAUT,
    templateParId: templateParId,
    construireCvHtml: construireCvHtml,
    nomCandidat: nomCandidat,
    assainirCv: assainirCv,
    allegerCv: allegerCv,
    NB_PALIERS: PALIERS.length,
    apercuHtml: apercuHtml,
    promptCvCible: promptCvCible,
  };
});
