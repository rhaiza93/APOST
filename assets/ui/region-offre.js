/* ============================================================
   APOST — région d'une offre
   Le champ « lieu » du suivi s'écrit d'autant de façons qu'il y a de sites :
   « Paris (75) », « COURBEVOIE », « Hauts-de-Seine, France », « 92350 Le
   Plessis-Robinson », « Ville de Paris, Île-de-France, France (Hybride) »…
   On en tire la région, pour filtrer « Mes candidatures ».

   Ordre de lecture, du plus sûr au moins sûr :
   1. un numéro de département : code postal, « (92) », « 75 - PARIS » ;
   2. un nom de région écrit en toutes lettres ;
   3. une ville connue (liste fermée : grandes villes et communes d'IDF) ;
   4. un nom de département.
   Rien de lisible : pas de région. Une région fausse est pire que pas de
   région — l'offre resterait cachée derrière un filtre qui ne la concerne pas.
   ============================================================ */
(function () {
  const REGIONS = [
    { cle: 'idf',  label: 'Île-de-France',              deps: '75 77 78 91 92 93 94 95' },
    { cle: 'ara',  label: 'Auvergne-Rhône-Alpes',       deps: '01 03 07 15 26 38 42 43 63 69 73 74' },
    { cle: 'bfc',  label: 'Bourgogne-Franche-Comté',    deps: '21 25 39 58 70 71 89 90' },
    { cle: 'bre',  label: 'Bretagne',                   deps: '22 29 35 56' },
    { cle: 'cvl',  label: 'Centre-Val de Loire',        deps: '18 28 36 37 41 45' },
    { cle: 'cor',  label: 'Corse',                      deps: '20 2a 2b' },
    { cle: 'ges',  label: 'Grand Est',                  deps: '08 10 51 52 54 55 57 67 68 88' },
    { cle: 'hdf',  label: 'Hauts-de-France',            deps: '02 59 60 62 80' },
    { cle: 'nor',  label: 'Normandie',                  deps: '14 27 50 61 76' },
    { cle: 'naq',  label: 'Nouvelle-Aquitaine',         deps: '16 17 19 23 24 33 40 47 64 79 86 87' },
    { cle: 'occ',  label: 'Occitanie',                  deps: '09 11 12 30 31 32 34 46 48 65 66 81 82' },
    { cle: 'pdl',  label: 'Pays de la Loire',           deps: '44 49 53 72 85' },
    { cle: 'pac',  label: "Provence-Alpes-Côte d'Azur", deps: '04 05 06 13 83 84' },
    { cle: 'dom',  label: 'Outre-mer',                  deps: '971 972 973 974 976 987 988' },
    { cle: 'etr',  label: 'Étranger',                   deps: '' },
    { cle: 'dist', label: 'Télétravail',                deps: '' },
  ];
  const PAR_CLE = {};
  const PAR_DEP = {};
  REGIONS.forEach(function (r) {
    PAR_CLE[r.cle] = r;
    r.deps.split(' ').filter(Boolean).forEach(function (d) { PAR_DEP[d] = r.cle; });
  });

  // Noms écrits en toutes lettres, déjà normalisés (minuscules, sans accents,
  // tirets et apostrophes en espaces). Les anciennes régions restent : certains
  // sites les affichent encore.
  const NOMS_REGION = {
    idf: ['ile de france', 'region parisienne', 'paris et peripherie', 'grand paris'],
    ara: ['auvergne rhone alpes', 'auvergne', 'rhone alpes'],
    bfc: ['bourgogne franche comte', 'bourgogne', 'franche comte'],
    bre: ['bretagne'],
    cvl: ['centre val de loire'],
    cor: ['corse'],
    ges: ['grand est', 'alsace', 'lorraine', 'champagne ardenne'],
    hdf: ['hauts de france', 'nord pas de calais', 'picardie'],
    nor: ['normandie'],
    naq: ['nouvelle aquitaine', 'aquitaine', 'poitou charentes', 'limousin'],
    occ: ['occitanie', 'midi pyrenees', 'languedoc roussillon'],
    pdl: ['pays de la loire'],
    pac: ['provence alpes cote d azur', 'provence', 'cote d azur', 'paca'],
    dom: ['guadeloupe', 'martinique', 'guyane', 'la reunion', 'reunion', 'mayotte', 'polynesie', 'papeete', 'nouvelle caledonie', 'noumea'],
    etr: ['belgique', 'suisse', 'luxembourg', 'monaco', 'allemagne', 'espagne', 'italie',
          'royaume uni', 'canada', 'quebec', 'montreal', 'pologne', 'portugal', 'pays bas', 'bruxelles', 'geneve', 'lausanne', 'londres'],
  };

  // Villes sans département dans le texte : « COURBEVOIE », « Lyon », « ISSY
  // LES MOULINEAUX ». Grandes villes de France, et les communes d'IDF qui
  // reviennent dans les offres tech.
  const VILLES = {
    idf: 'paris|la defense|courbevoie|puteaux|nanterre|issy les moulineaux|boulogne billancourt|levallois perret|'
       + 'neuilly sur seine|clichy|gennevilliers|colombes|asnieres sur seine|rueil malmaison|suresnes|saint cloud|'
       + 'sevres|meudon|chatillon|malakoff|montrouge|bagneux|clamart|le plessis robinson|chatenay malabry|antony|'
       + 'velizy villacoublay|versailles|guyancourt|montigny le bretonneux|elancourt|saint quentin en yvelines|'
       + 'trappes|les clayes sous bois|plaisir|saint germain en laye|poissy|maisons laffitte|sartrouville|'
       + 'massy|palaiseau|orsay|saclay|gif sur yvette|les ulis|courtaboeuf|evry|evry courcouronnes|'
       + 'corbeil essonnes|limours|saint denis|la plaine saint denis|saint ouen|saint ouen sur seine|pantin|'
       + 'montreuil|bagnolet|noisy le grand|aubervilliers|villepinte|bobigny|le bourget|roissy en france|'
       + 'cergy|cergy pontoise|argenteuil|charenton le pont|ivry sur seine|vitry sur seine|le kremlin bicetre|'
       + 'arcueil|cachan|villejuif|creteil|rungis|fontenay sous bois|vincennes|nogent sur marne|'
       + 'marne la vallee|champs sur marne|serris|torcy|chessy|moussy le neuf|melun|meaux|fontainebleau|'
       + 'bezons|saint mande|les mureaux|saint remy les chevreuse|lognes|montevrain|saint ouen l aumone|viroflay|'
       + 'boissy saint leger|eragny|gentilly|bures sur yvette|bussy saint georges|pontoise|la courneuve|'
       + 'fontenay aux roses|lisses|jouy en josas|maisons alfort|vanves|tremblay en france|orly|jossigny|'
       + 'bretigny sur orge|chateaufort|vaucresson|frepillon|mantes la jolie|moissy cramayel|le chesnay|'
       + 'le chesnay rocquencourt|montereau sur le jard|valenton|neuilly plaisance',
    ara: 'lyon|villeurbanne|grenoble|saint etienne|clermont ferrand|annecy|chambery|valence|meylan|'
       + 'ecully|limonest|venissieux|brignais|tassin la demi lune',
    bfc: 'dijon|besancon|belfort|montbeliard',
    bre: 'rennes|brest|lannion|vannes|lorient|saint malo|quimper|cesson sevigne',
    cvl: 'orleans|tours|bourges|chartres|blois|fleury les aubrais',
    ges: 'strasbourg|schiltigheim|metz|nancy|reims|mulhouse|colmar',
    hdf: 'lille|la chapelle d armentieres|amiens|roubaix|tourcoing|villeneuve d ascq|valenciennes|arras|lens',
    nor: 'rouen|caen|le havre|cherbourg|evreux',
    naq: 'bordeaux|merignac|pessac|gradignan|tarnos|limoges|poitiers|la rochelle|pau|bayonne|niort|angouleme|chatellerault',
    occ: 'toulouse|blagnac|balma|labege|colomiers|montpellier|nimes|perpignan|beziers|albi',
    pdl: 'nantes|saint herblain|angers|le mans|laval|saint nazaire|la roche sur yon',
    pac: 'marseille|aix en provence|nice|sophia antipolis|valbonne|cannes|toulon|avignon|antibes|biot|la ciotat',
    cor: 'ajaccio|bastia',
  };

  const NOMS_DEP = {
    '01': 'ain', '02': 'aisne', '03': 'allier', '04': 'alpes de haute provence', '05': 'hautes alpes',
    '06': 'alpes maritimes', '07': 'ardeche', '08': 'ardennes', '09': 'ariege', '10': 'aube', '11': 'aude',
    '12': 'aveyron', '13': 'bouches du rhone', '14': 'calvados', '15': 'cantal', '16': 'charente',
    '17': 'charente maritime', '18': 'cher', '19': 'correze', '21': 'cote d or', '22': 'cotes d armor',
    '23': 'creuse', '24': 'dordogne', '25': 'doubs', '26': 'drome', '27': 'eure', '28': 'eure et loir',
    '29': 'finistere', '30': 'gard', '31': 'haute garonne', '32': 'gers', '33': 'gironde', '34': 'herault',
    '35': 'ille et vilaine', '36': 'indre', '37': 'indre et loire', '38': 'isere', '39': 'jura', '40': 'landes',
    '41': 'loir et cher', '42': 'loire', '43': 'haute loire', '44': 'loire atlantique', '45': 'loiret',
    '46': 'lot', '47': 'lot et garonne', '48': 'lozere', '49': 'maine et loire', '50': 'manche', '51': 'marne',
    '52': 'haute marne', '53': 'mayenne', '54': 'meurthe et moselle', '55': 'meuse', '56': 'morbihan',
    '57': 'moselle', '58': 'nievre', '59': 'nord', '60': 'oise', '61': 'orne', '62': 'pas de calais',
    '63': 'puy de dome', '64': 'pyrenees atlantiques', '65': 'hautes pyrenees', '66': 'pyrenees orientales',
    '67': 'bas rhin', '68': 'haut rhin', '69': 'rhone', '70': 'haute saone', '71': 'saone et loire',
    '72': 'sarthe', '73': 'savoie', '74': 'haute savoie', '76': 'seine maritime', '77': 'seine et marne',
    '78': 'yvelines', '79': 'deux sevres', '80': 'somme', '81': 'tarn', '82': 'tarn et garonne', '83': 'var',
    '84': 'vaucluse', '85': 'vendee', '86': 'vienne', '87': 'haute vienne', '88': 'vosges', '89': 'yonne',
    '90': 'territoire de belfort', '91': 'essonne', '92': 'hauts de seine', '93': 'seine saint denis',
    '94': 'val de marne', '95': 'val d oise',
  };

  // Une seule liste de (nom, region), triee du plus long au plus court : sans
  // cela « marne » repondait avant « val de marne », et le 94 partait en
  // Grand Est.
  function liste(source, eclater) {
    const l = [];
    Object.keys(source).forEach(function (k) {
      const noms = eclater ? source[k].split('|') : source[k];
      noms.forEach(function (n) { l.push([n, k]); });
    });
    return l.sort(function (a, b) { return b[0].length - a[0].length; });
  }
  const L_REGION = liste(NOMS_REGION, false);
  const L_VILLE = liste(VILLES, true);
  const L_DEP = Object.keys(NOMS_DEP)
    .map(function (d) { return [NOMS_DEP[d], PAR_DEP[d]]; })
    .sort(function (a, b) { return b[0].length - a[0].length; });

  function normaliser(s) {
    return ' ' + String(s || '').toLowerCase()
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      // Les parentheses restent, mais detachees : « (À distance) » et
      // « (Paris 7ème arrondissement) » doivent se lire mot par mot.
      .replace(/[()]/g, ' $& ')
      .replace(/[^a-z0-9()]+/g, ' ')
      // « ST OUEN », « BOISSY ST LEGER » : l'abreviation des sites d'emploi
      // public, a ramener a l'ecriture des listes.
      .replace(/\bste?\b/g, function (m) { return m === 'st' ? 'saint' : 'sainte'; })
      .trim() + ' ';
  }
  function chercher(t, l) {
    for (let i = 0; i < l.length; i++) {
      if (t.indexOf(' ' + l[i][0] + ' ') >= 0) return l[i][1];
    }
    return '';
  }

  function depDuTexte(t) {
    let m = t.match(/ (9[78]\d)\d\d /) || t.match(/ (\d{2})\d{3} /);
    if (m) return m[1];
    m = t.match(/\( (\d{2}|2a|2b|9[78]\d) \)/);
    if (m) return m[1];
    // « 75 PARIS », « Paris 01 75 », « Neuilly-Plaisance - 93 » : deux chiffres
    // seuls, en tete ou en fin. Sauf derriere Paris, Lyon ou Marseille, ou
    // « PARIS 08 » est un arrondissement — le 08, ce sont les Ardennes.
    m = t.match(/^ (\d{2}) [a-z]/) || t.match(/[a-z] \d{2} (\d{2}) $/);
    if (m) return m[1];
    m = t.match(/ ([a-z]+) (\d{2}) $/);
    if (m && !/^(paris|lyon|marseille|cedex)$/.test(m[1])) return m[2];
    return '';
  }

  function cleDe(lieu) {
    const t = normaliser(lieu);
    if (t.trim() === '') return '';
    const dep = depDuTexte(t);
    if (dep && PAR_DEP[dep]) return PAR_DEP[dep];
    return chercher(t, L_REGION)
      || chercher(t, L_VILLE)
      || chercher(t, L_DEP)
      || (/ (teletravail|a distance|remote|full remote|100 remote) /.test(t) ? 'dist' : '');
  }

  window.APOST_REGION = {
    regions: REGIONS,
    region: function (cle) { return PAR_CLE[cle] || null; },
    // La cle de region d'une offre, ou '' si son lieu ne dit rien.
    cle: function (o) {
      if (!o) return '';
      if (o._region === undefined) o._region = cleDe(o.lieu);
      return o._region;
    },
    depuisTexte: cleDe,
  };
})();
