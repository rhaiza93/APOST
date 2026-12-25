/* ============================================================
   APOST — badges d'offre
   Lire « Thales », « Ministere des Armees » ou « Digistrat consulting » dans une
   liste de 200 offres ne dit rien tant qu'on n'a pas la nature de la boite ni le
   metier vise. Ces badges repondent en un coup d'oeil aux questions qui changent
   une candidature, et servent de filtres dans « Mes candidatures ».

   Trois familles, lues dans cet ordre :
   - NATURE   : qui recrute vraiment (public, defense, grand groupe, ESN,
                intermediaire, habilitation). C'est ce qui change une decision,
                donc c'est la seule famille en couleur.
   - SECTEUR  : le domaine d'activite (sante, banque, industrie, telecom...).
                Informatif : reste gris.
   - METIER   : lu dans l'INTITULE du poste (cyber, data, cloud, dev, projet...).
                Indispensable : une offre sur huit n'a aucun nom d'employeur
                exploitable, l'intitule est alors le seul signal disponible.

   Detection : listes fermees de noms et de mots-cles, en mots ENTIERS.
   Deux exceptions assumees, et seulement sur le NOM de l'employeur :
   - `indices` : les mots qui composent le nom d'une societe de services
     (« consulting », « technologies ») ou d'un intermediaire (« recrutement »,
     « talents »). Sans eux, les trois quarts des ESN et des cabinets passaient
     au travers : ils ne sont ni cotes ni connus, mais ils se nomment tous
     pareil.
   - `titre` : cherche uniquement dans l'intitule du poste, jamais dans le nom
     de l'employeur, pour qu'une ESN nommee « Data Solutions » ne badge pas
     toutes ses offres en « Data & IA ».

   Un badge faux reste pire que pas de badge : au moindre doute, on n'ajoute pas.

   Usage :
     APOST_BADGES.pour(offre)  -> [{ cle, label, icone, ton, famille, aide }]
     APOST_BADGES.html(offre)  -> chaine HTML des puces
   ============================================================ */
(function () {
  if (window.APOST_BADGES) return;

  // ── Normalisation ────────────────────────────────────────────────────────
  // « THALES SIX GTS FRANCE », « Ministère des Armées », « CHU de Nantes » :
  // on ramene tout a une chaine minuscule sans accent, entouree d'espaces, pour
  // que la recherche d'un mot soit toujours une recherche de mot ENTIER
  // (« free » ne doit pas matcher « freelance »).
  function norm(s) {
    return ' ' + String(s == null ? '' : s)
      .toLowerCase()
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim() + ' ';
  }

  // Les robots ecrivent « Null » ou laissent le champ vide quand le site
  // n'affiche pas d'employeur. Traiter ces mots comme un nom ferait matcher
  // n'importe quoi et, surtout, ferait croire a une detection.
  // Meme chose pour « Entreprises Informatique » ou « Entreprises Logistique » :
  // ce sont les rubriques d'un salon de recrutement, pas des societes. Les lire
  // comme un nom faisait badger cent offres « ESN » sans qu'aucune ne le soit.
  const EMPLOYEUR_VIDE = [' null ', ' n a ', ' na ', ' none ', ' inconnu ', ' non precise ', ' '];
  function employeurUtile(champ) {
    if (EMPLOYEUR_VIDE.indexOf(champ) >= 0) return false;
    if (/^ entreprises? /.test(champ)) return false;
    return true;
  }

  // Un mot de la liste peut etre { mot, sauf } : « CEA » designe le
  // Commissariat a l'energie atomique, sauf chez « CEA Assurances ». Les sigles
  // courts sont ambigus, on les desamorce au cas par cas plutot que de les
  // retirer et perdre les vraies detections.
  function contient(champ, mots) {
    for (let i = 0; i < mots.length; i++) {
      const m = mots[i];
      const mot = typeof m === 'string' ? m : m.mot;
      if (champ.indexOf(' ' + mot + ' ') < 0) continue;
      if (typeof m !== 'string' && contient(champ, m.sauf)) continue;
      return true;
    }
    return false;
  }

  // Un grand groupe se nomme en tete : « Crédit Agricole Personal Finance »,
  // « Airbus Defence and Space ». Le chercher plus loin badge a tort les boites
  // qui citent un grand nom en suffixe (« Devoteam | Google Cloud Partner »).
  function tete(employeur) {
    return String(employeur == null ? '' : employeur).split(/[|/(,]|\s[-–—]\s|\bchez\b/)[0];
  }

  // ── Categories ───────────────────────────────────────────────────────────
  // employeurs : cherche dans le nom de l'employeur seul.
  // indices    : mots qui composent le nom d'une societe de ce type.
  // texte      : cherche dans employeur + intitule du poste.
  // titre      : cherche dans l'intitule du poste seul.
  // profond    : cherche en plus dans la justification de l'IA (mots sans
  //              ambiguite uniquement, sinon on badge n'importe quoi).
  const CATS = [
    // ══════════════ NATURE : ce qui change une decision ══════════════
    {
      cle: 'habilitation', label: 'Habilitation', icone: 'fa-user-shield', ton: 'rouge', famille: 'nature',
      aide: "L'offre parle d'habilitation (Confidentiel / Secret Défense, ZRR) : nationalité et délai d'instruction à vérifier.",
      profond: true,
      texte: [
        'habilitation', 'habilitable', 'habilite', 'habilitee', 'habilitations',
        'secret defense', 'confidentiel defense', 'zone a regime restrictif', 'zrr',
        'security clearance', 'clearance', 'ressortissant ue', 'nationalite francaise',
      ],
    },
    {
      cle: 'defense', label: 'Défense & armée', icone: 'fa-shield-halved', ton: 'ardoise', famille: 'nature',
      aide: "Armées, DGA ou industriel de l'armement.",
      employeurs: [
        'thales', 'dassault', 'naval group', 'knds', 'nexter', 'arquus', 'mbda',
        'arianegroup', 'ariane group', 'roxel', 'eurenco', 'cilas', 'exail', 'ecm',
        'sagem', 'hensoldt', 'rheinmetall', 'leonardo', 'bae systems', 'lockheed',
        'raytheon', 'northrop', 'general dynamics', 'saab', 'kongsberg', 'elbit',
        'cs group', 'preligens', 'safran electronics defense', 'texelis', 'delair',
        'atlantic industries', 'sopra steria defense', 'chapsvision', 'glimps',
      ],
      texte: [
        'armee', 'armees', 'ministere des armees', 'marine nationale', 'armee de terre',
        'armee de l air', 'legion etrangere', 'gendarmerie', 'dga',
        'direction generale de l armement', 'defense', 'defence', 'militaire',
        'militaires', 'armement', 'otan', 'nato', 'dgse', 'dgsi', 'comcyber',
        'service de sante des armees', 'souverainete', 'souverain',
      ],
    },
    {
      cle: 'public', label: 'Secteur public', icone: 'fa-landmark', ton: 'bleu', famille: 'nature',
      aide: 'État, collectivité, hôpital ou établissement public : process plus long, paiement fiable.',
      employeurs: [
        'ministere', 'ministeres', 'prefecture', 'sous prefecture', 'mairie', 'ville de',
        'commune de', 'metropole', 'communaute d agglomeration', 'communaute de communes',
        'conseil departemental', 'conseil regional', 'departement de', 'region',
        'chu', 'chru', 'ch de', 'hopital', 'hopitaux', 'aphp', 'ap hp', 'ehpad',
        'rectorat', 'academie de', 'universite', 'ecole nationale', 'ecole polytechnique',
        'cnrs', 'inserm', 'inria', 'inrae', 'ifremer', 'irsn', 'onera', 'cnes',
        { mot: 'cea', sauf: ['assurance', 'assurances', 'courtage'] },
        'ign', 'meteo france', 'ademe', 'anssi', 'anfr', 'ansm', 'anses', 'insee',
        'dgfip', 'douane', 'douanes', 'police nationale', 'sdis', 'onf', 'cerema',
        'cpam', 'caf', 'urssaf', 'cnaf', 'cnam', 'msa', 'carsat', 'ars', 'cnav',
        'pole emploi', 'france travail', 'education nationale', 'assemblee nationale',
        'senat', 'cour des comptes', 'banque de france', 'caisse des depots',
        'bpifrance', 'la poste', 'la banque postale', 'sncf', 'ratp', 'edf', 'enedis',
        'rte', 'grdf', 'grtgaz', 'orano', 'andra', 'aeroports de paris', 'adp',
        'voies navigables de france', 'vnf', 'ofb', 'dgac', 'ministere des armees',
        'dinum', 'agence nationale', 'etablissement francais du sang', 'efs',
        'agence regionale de sante', 'conseil d etat', 'ena', 'insa', 'cnam iut',
      ],
      texte: [
        'fonction publique', 'collectivite territoriale', 'etablissement public',
        'service public', 'administration centrale', 'prefectoral', 'interministeriel',
      ],
    },
    {
      cle: 'groupe', label: 'Grand groupe', icone: 'fa-building', ton: 'violet', famille: 'nature',
      aide: 'Grand compte (CAC 40 / SBF 120 / big tech) : structure lourde, délais de paiement encadrés.',
      enTete: true,
      employeurs: [
        // Industrie & energie
        'airbus', 'safran', 'thales', 'dassault', 'dassault systemes', 'alstom',
        'renault', 'stellantis', 'peugeot', 'citroen', 'valeo', 'forvia', 'faurecia',
        'plastic omnium', 'michelin', 'saint gobain', 'legrand', 'schneider electric',
        'air liquide', 'arkema', 'solvay', 'imerys', 'eramet', 'vallourec', 'nexans',
        'totalenergies', 'total', 'engie', 'edf', 'veolia', 'suez', 'orano', 'framatome',
        // BTP & transport
        'vinci', 'bouygues', 'eiffage', 'spie', 'colas', 'nge', 'cma cgm', 'geodis',
        'sncf', 'ratp', 'adp', 'air france', 'transdev', 'keolis', 'dhl', 'fedex', 'ups',
        'fayat', 'razel bec', 'demathieu bard',
        // Conso & luxe
        'lvmh', 'hermes', 'kering', 'chanel', 'l oreal', 'loreal', 'danone', 'nestle',
        'pernod ricard', 'carrefour', 'auchan', 'leclerc', 'intermarche', 'lidl',
        'decathlon', 'leroy merlin', 'adeo', 'kingfisher', 'castorama', 'ikea',
        'sodexo', 'elior', 'accor', 'jcdecaux', 'publicis', 'havas', 'teleperformance',
        'bic', 'seb', 'lactalis', 'bel', 'savencia', 'bonduelle',
        // Sante & pharma
        'sanofi', 'servier', 'ipsen', 'biomerieux', 'pierre fabre', 'urgo', 'pfizer',
        'novartis', 'astrazeneca', 'roche', 'gsk', 'msd', 'johnson johnson', 'bayer',
        // Telecom & media
        'orange', 'sfr', 'altice', 'bouygues telecom', 'free', 'iliad', 'vivendi',
        'canal', 'tf1', 'm6', 'france televisions', 'radio france', 'ubisoft',
        // Tech
        'amazon', 'aws', 'google', 'microsoft', 'apple', 'meta', 'ibm', 'oracle', 'sap',
        'salesforce', 'cisco', 'intel', 'nvidia', 'dell', 'hewlett packard', 'hpe',
        { mot: 'hp', sauf: ['ap hp', 'aphp'] },
        'samsung', 'sony', 'siemens', 'bosch', 'abb', 'criteo', 'worldline', 'atos',
        'capgemini', 'sopra steria', 'accenture', 'deloitte', 'kpmg', 'ey', 'pwc',
        'la poste', 'bnp paribas', 'societe generale', 'credit agricole', 'axa',
        'credit mutuel', 'bpce', 'natixis', 'covea', 'allianz', 'generali',
      ],
    },
    {
      cle: 'esn', label: 'ESN & conseil IT', icone: 'fa-briefcase', ton: 'ambre', famille: 'nature',
      aide: "Société de services : le client final est ailleurs, la mission peut changer.",
      employeurs: [
        'capgemini', 'sopra steria', 'sopra', 'sogeti', 'atos', 'eviden', 'cgi',
        'accenture', 'alten', 'akka', 'akkodis', 'altran', 'assystem', 'expleo',
        'devoteam', 'inetum', 'gfi', 'astek', 'sii', 'ausy', 'talan', 'onepoint',
        'neurones', 'umanis', 'sqli', 'keyrus', 'micropole', 'wavestone', 'econocom',
        'segula', 'ortec', 'apside', 'cegedim', 'hardis', 'niji', 'klanik', 'ippon',
        'zenika', 'octo technology', 'xebia', 'business decision', 'infotel',
        'sword group', 'aubay', 'open', 'itesoft', 'cs group', 'davidson', 'mindquest',
        'lynx rh', 'nexton', 'consort', 'metsys', 'synergie informatique',
        // Les ESN de taille moyenne, rencontrees dans le suivi et invisibles
        // autrement : ni cotees, ni connues, mais bien des societes de services.
        'digistrat', 'keoni', 'cat amania', 'catamania', 'exalt', 'atlanse', 'teamis',
        'smartpoint', 'cheops', 'syd', 'clostera', 'beezen', 'aleysia', 'etixway',
        'deodis', 'sariel', 'omicrone', 'adonys', 'avanda', 'adone', 'cbx',
        'proxiad', 'viveris', 'sogelink', 'ekium', 'akeance', 'positive thinking',
        'nextedia', 'synchrone', 'itnovem', 'wemanity', 'meritis', 'sfeir', 'younup',
        'cellenza', 'infeeny', 'aneo', 'headmind', 'almond', 'i tracing', 'oteria',
        'advens', 'orange cyberdefense', 'intrinsec', 'synetis', 'digitemis',
        'squad', 'harmonie technologie', 'formind', 'nomios', 'axians', 'ncs',
      ],
      // Une societe de services francaise sur deux se nomme « X Consulting »,
      // « Y Technologies » ou « Z Ingenierie ». Ces mots-la, dans le NOM, sont
      // le signal le plus fiable dont on dispose pour les milliers d'ESN que
      // personne ne connait.
      indices: [
        'consulting', 'consultants', 'technologies', 'technology',
        'informatique', 'ingenierie', 'engineering', 'softway', 'software',
        'it services', 'digital services', 'infogerance', 'infrastructures',
        // « Conseil » designe aussi bien une SSII qu'un conseil departemental
        // ou regional : sans cette reserve, toutes les collectivites passaient
        // en ESN.
        { mot: 'conseil', sauf: ['departemental', 'departementale', 'regional', 'regionale', 'general', 'generale', 'municipal', 'd etat', 'constitutionnel', 'economique'] },
      ],
      texte: ['esn', 'ssii', 'societe de conseil', 'cabinet de conseil', 'assistance technique'],
    },
    {
      cle: 'recrutement', label: 'Intermédiaire', icone: 'fa-user-tie', ton: 'ambre', famille: 'nature',
      aide: "Cabinet de recrutement, intérim ou plateforme : ce n'est pas l'employeur final.",
      employeurs: [
        'adecco', 'randstad', 'manpower', 'proman', 'synergie', 'crit', 'actual',
        'start people', 'supplay', 'temporis', 'expectra', 'hays', 'michael page',
        'page personnel', 'robert half', 'robert walters', 'fed it', 'fed finance',
        'walters people', 'approach people', 'lincoln', 'huntertech', 'externatic',
        'urban linker', 'seyos', 'freelance com', 'malt', 'comet', 'club freelance',
        'mindquest', 'silkhom', 'skillspotting', 'talent up', 'aksis', 'gi group',
        'kicklox', 'lhh', 'nextgen rh', 'storm group', 'easy partner', 'signe',
        'le mercato de l emploi', 'mercato de l emploi', 'red hot talents', 'deloitte recrutement',
        'gitec', 'menway', 'kelly services', 'sthree', 'computer futures', 'huxley',
        'progressive', 'nigel frank', 'darwin recruitment', 'talentis', 'winsearch',
        'fyte', 'morgan philips', 'spring', 'hunteed', 'cooptalis', 'talents handicap',
      ],
      // Meme logique que pour les ESN : un cabinet se nomme presque toujours
      // avec l'un de ces mots. « Groupe Talents Handicap », « NEXTGEN RH »,
      // « Le Mercato de l'Emploi » etaient invisibles sans cela.
      indices: [
        'recrutement', 'recruitment', 'recruiting', 'recruteur', 'talent', 'talents',
        'rh', 'interim', 'staffing', 'sourcing', 'chasseur', 'chasseurs', 'headhunt',
        'cabinet', 'emploi', 'jobs', 'career', 'careers', 'people', 'search',
      ],
      texte: [
        'cabinet de recrutement', 'agence d interim', 'interim', 'chasseur de tetes',
        'client confidentiel', 'notre client', 'pour le compte de',
      ],
    },

    // ══════════════ SECTEUR : le domaine d'activite ══════════════
    {
      cle: 'sante', label: 'Santé', icone: 'fa-heart-pulse', ton: 'gris', famille: 'secteur',
      aide: 'Santé, hôpital ou dispositif médical : données sensibles (HDS, RGPD).',
      employeurs: [
        'chu', 'chru', 'hopital', 'hopitaux', 'aphp', 'ap hp', 'clinique', 'ramsay',
        'elsan', 'vivalto', 'korian', 'orpea', 'doctolib', 'lifen', 'dedalus',
        'maincare', 'softway medical', 'enovacom', 'biomerieux', 'sanofi', 'ansm',
        'ehpad', 'ars', 'efs', 'institut curie', 'gustave roussy', 'institut pasteur',
        'unicancer', 'mutualite francaise', 'harmonie mutuelle', 'mgen', 'malakoff humanis',
        'servier', 'ipsen', 'pierre fabre', 'urgo', 'pfizer', 'novartis', 'astrazeneca',
        'roche', 'gsk', 'msd', 'bayer', 'air liquide sante', 'withings', 'alan',
      ],
      texte: [
        'hospitalier', 'hospitaliere', 'sante', 'medical', 'medicale', 'medicaux',
        'hds', 'dmp', 'e sante', 'esante', 'pharmaceutique', 'pharma', 'biotech',
        'soignant', 'soins', 'patient', 'patients', 'clinique', 'medico social',
      ],
    },
    {
      cle: 'banque', label: 'Banque & assurance', icone: 'fa-building-columns', ton: 'gris', famille: 'secteur',
      aide: 'Banque, assurance ou mutuelle : conformité forte, onboarding long.',
      employeurs: [
        'bnp paribas', 'bnp', 'societe generale', 'credit agricole', 'ca gip', 'lcl',
        'cic', 'credit mutuel', 'banque populaire', 'caisse d epargne', 'bpce',
        'natixis', 'hsbc', 'boursorama', 'la banque postale', 'oney', 'cetelem',
        'axa', 'allianz', 'generali', 'maif', 'macif', 'matmut', 'mma', 'groupama',
        'covea', 'cnp assurances', 'swiss life', 'aviva', 'april', 'malakoff humanis',
        'ag2r', 'klesia', 'harmonie mutuelle', 'mgen', 'amundi', 'euronext',
        'worldline', 'edenred', 'ingenico', 'visa', 'mastercard', 'societe generale cib',
        'euro information', 'euro informations', 'banque de france', 'bpifrance',
        'caisse des depots', 'carrefour banque', 'floa', 'younited', 'qonto', 'lydia',
        'sg', 'arkea', 'credit mutuel arkea', 'milleis', 'oddo', 'rothschild',
      ],
      texte: [
        'banque', 'bancaire', 'assurance', 'assurances', 'assureur', 'mutuelle',
        'fintech', 'assurtech', 'monetique', 'paiement', 'paiements', 'credit',
        'asset management', 'gestion d actifs', 'trading', 'marches financiers',
        // Les intitules de la finance de marche ne nomment jamais « banque » :
        // ils disent « Murex », « BA ALM Tresorerie » ou « Quant FO Equity ».
        'finance de marche', 'murex', 'quant', 'alm', 'tresorerie', 'reassurance',
        'front office', 'back office', 'middle office', 'produits derives',
        'produits structures', 'pnl', 'risk', 'kyc', 'lcb ft', 'sepa', 'swift',
      ],
    },
    {
      cle: 'aero', label: 'Aéro & spatial', icone: 'fa-rocket', ton: 'gris', famille: 'secteur',
      aide: 'Aéronautique, spatial ou défense aérienne.',
      employeurs: [
        'airbus', 'ariane', 'arianegroup', 'safran', 'thales alenia', 'cnes', 'onera',
        'dassault aviation', 'latecoere', 'daher', 'figeac aero', 'liebherr aerospace',
        'sabena technics', 'air france industries', 'atr', 'boeing', 'embraer',
        'mecachrome', 'satys', 'lisi aerospace', 'aubert duval', 'exotrail',
        'unseenlabs', 'loft orbital', 'hemeria', 'anywaves', 'thales avionics',
        'dgac', 'aeroports de paris', 'air france', 'transavia', 'eurocontrol',
      ],
      texte: ['aeronautique', 'aerospatial', 'aerospace', 'spatial', 'satellite', 'avionique', 'aerien'],
    },
    {
      cle: 'energie', label: 'Énergie & nucléaire', icone: 'fa-atom', ton: 'gris', famille: 'secteur',
      aide: 'Énergie, nucléaire ou réseaux : environnements très normés.',
      employeurs: [
        'edf', 'enedis', 'rte', 'engie', 'grdf', 'grtgaz', 'orano', 'framatome',
        { mot: 'cea', sauf: ['assurance', 'assurances', 'courtage'] },
        'andra', 'irsn', 'assystem', 'totalenergies', 'total', 'veolia', 'suez',
        'westinghouse', 'vattenfall', 'iberdrola', 'neoen', 'voltalia', 'akuo',
        'fayat energie services', 'dalkia', 'teréga', 'terega', 'storengy', 'elicio',
      ],
      texte: ['nucleaire', 'nuclear', 'photovoltaique', 'eolien', 'hydrogene', 'energie', 'energies', 'smart grid'],
    },
    {
      cle: 'industrie', label: 'Industrie', icone: 'fa-industry', ton: 'gris', famille: 'secteur',
      aide: 'Industrie et production : usines, automatisme, supply chain技.',
      employeurs: [
        'renault', 'stellantis', 'peugeot', 'citroen', 'valeo', 'forvia', 'faurecia',
        'plastic omnium', 'michelin', 'saint gobain', 'legrand', 'schneider electric',
        'alstom', 'arkema', 'solvay', 'imerys', 'eramet', 'vallourec', 'nexans',
        'seb', 'bic', 'somfy', 'gerflor', 'tarkett', 'lisi', 'ugitech', 'aperam',
        'arcelormittal', 'constellium', 'sidel', 'fives', 'manitou', 'haulotte',
        'lactalis', 'bel', 'savencia', 'bonduelle', 'sodiaal', 'avril', 'roquette',
      ],
      texte: [
        'industriel', 'industrielle', 'industrie', 'usine', 'usines', 'production',
        'automatisme', 'automatismes', 'automaticien', 'maintenance industrielle',
        'agroalimentaire', 'chimie', 'metallurgie', 'plasturgie', 'ot ', 'scada',
      ],
    },
    {
      cle: 'btp', label: 'BTP & immobilier', icone: 'fa-helmet-safety', ton: 'gris', famille: 'secteur',
      aide: 'Construction, travaux publics ou immobilier.',
      employeurs: [
        'vinci', 'bouygues construction', 'bouygues batiment', 'eiffage', 'spie batignolles',
        'colas', 'nge', 'demathieu bard', 'razel bec', 'fayat', 'leon grosse',
        'nexity', 'icade', 'unibail', 'gecina', 'altarea', 'kaufman broad', 'bpd marignan',
        'foncia', 'nexity property', 'ca immobilier', 'action logement', 'cdc habitat',
      ],
      texte: ['batiment', 'travaux publics', 'construction', 'chantier', 'chantiers', 'immobilier', 'bim', 'genie civil'],
    },
    {
      cle: 'telecom', label: 'Télécom', icone: 'fa-tower-cell', ton: 'gris', famille: 'secteur',
      aide: 'Opérateur ou infrastructure télécom : réseaux, fibre, mobile.',
      employeurs: [
        'orange', 'sfr', 'altice', 'bouygues telecom', 'free', 'iliad', 'circet',
        'sogetrel', 'scopelec', 'axians', 'nokia', 'ericsson', 'huawei', 'zte',
        'covage', 'axione', 'tdf', 'cellnex', 'american tower', 'arcep', 'anfr',
        'orange business', 'colt', 'zayo', 'eutelsat', 'ses', 'intelsat',
      ],
      texte: ['telecom', 'telecoms', 'telecommunication', 'telecommunications', 'fibre', 'ftth', 'lte', 'ran ', 'operateur'],
    },
    {
      cle: 'transport', label: 'Transport & logistique', icone: 'fa-truck-fast', ton: 'gris', famille: 'secteur',
      aide: 'Transport, logistique ou supply chain.',
      employeurs: [
        'sncf', 'ratp', 'transdev', 'keolis', 'geodis', 'cma cgm', 'dhl', 'fedex',
        'ups', 'chronopost', 'colissimo', 'dachser', 'kuehne nagel', 'db schenker',
        'gefco', 'stef', 'norbert dentressangle', 'xpo', 'ceva logistics', 'id logistics',
        'bollore logistics', 'ports de paris', 'haropa', 'voies navigables de france',
      ],
      texte: ['logistique', 'supply chain', 'entrepot', 'entrepots', 'transport', 'ferroviaire', 'maritime', 'portuaire', 'wms'],
    },
    {
      cle: 'commerce', label: 'Commerce & luxe', icone: 'fa-bag-shopping', ton: 'gris', famille: 'secteur',
      aide: 'Distribution, e-commerce, luxe ou grande consommation.',
      employeurs: [
        'carrefour', 'auchan', 'leclerc', 'intermarche', 'lidl', 'aldi', 'casino',
        'monoprix', 'franprix', 'systeme u', 'cora', 'decathlon', 'leroy merlin',
        'adeo', 'castorama', 'ikea', 'fnac', 'darty', 'boulanger', 'but', 'conforama',
        'lvmh', 'hermes', 'kering', 'chanel', 'l oreal', 'loreal', 'dior', 'cartier',
        'sephora', 'zara', 'inditex', 'h m', 'kiabi', 'veepee', 'cdiscount', 'showroomprive',
        'amazon', 'shein', 'zalando', 'back market', 'mirakl', 'la redoute',
      ],
      texte: ['retail', 'distribution', 'e commerce', 'ecommerce', 'grande distribution', 'magasin', 'magasins', 'luxe', 'omnicanal'],
    },
    {
      cle: 'recherche', label: 'Éducation & recherche', icone: 'fa-graduation-cap', ton: 'gris', famille: 'secteur',
      aide: 'Université, école, laboratoire ou organisme de recherche.',
      employeurs: [
        'universite', 'cnrs', 'inserm', 'inria', 'inrae', 'ifremer', 'onera', 'cea',
        'institut pasteur', 'institut curie', 'ecole polytechnique', 'centrale',
        'insa', 'ensam', 'mines paris', 'telecom paris', 'epita', 'epitech', 'esiea',
        'hec', 'essec', 'edhec', 'em lyon', 'skema', 'kedge', 'neoma', 'audencia',
        'ionis', 'galileo global education', 'studialis', 'cned', 'cnam', 'afpa',
        'uimm', 'openclassrooms', 'simplon', 'wild code school',
      ],
      texte: ['universitaire', 'laboratoire', 'recherche', 'enseignement', 'formation', 'pedagogique', 'doctorant', 'academique'],
    },
    {
      cle: 'audit', label: 'Conseil & audit', icone: 'fa-chart-line', ton: 'gris', famille: 'secteur',
      aide: 'Cabinet de conseil en stratégie, audit ou organisation.',
      employeurs: [
        'deloitte', 'kpmg', 'ey', 'ernst young', 'pwc', 'mazars', 'forvis mazars',
        'grant thornton', 'bdo', 'rsm', 'mckinsey', 'bcg', 'boston consulting',
        'bain', 'roland berger', 'oliver wyman', 'kearney', 'strategy',
        'wavestone', 'sia partners', 'eurogroup', 'julhiet sterwen', 'colombus',
        'accuracy', 'alvarez marsal', 'eight advisory', 'apave', 'bureau veritas',
        'socotec', 'dekra', 'afnor', 'lne',
      ],
      texte: ['audit', 'auditeur', 'strategie', 'certification', 'accompagnement au changement'],
    },

    // ══════════════ METIER : lu dans l'intitule du poste ══════════════
    {
      cle: 'cyber', label: 'Cybersécurité', icone: 'fa-lock', ton: 'gris', famille: 'metier',
      aide: "L'intitulé porte sur la sécurité des systèmes d'information.",
      titre: [
        'cybersecurite', 'cybersecurity', 'cyber', 'securite', 'security', 'ssi',
        'rssi', 'ciso', 'soc', 'siem', 'pentest', 'pentester', 'redteam', 'red team',
        'blueteam', 'blue team', 'iam', 'pam', 'grc', 'ebios', 'iso 27001', 'nis2',
        'forensic', 'forensique', 'cert', 'csirt', 'edr', 'xdr', 'dlp', 'devsecops',
        'cryptographie', 'cryptologie', 'intrusion', 'vulnerabilite', 'vulnerabilites',
        'conformite', 'rgpd', 'dpo', 'secops',
      ],
    },
    {
      cle: 'data', label: 'Data & IA', icone: 'fa-database', ton: 'gris', famille: 'metier',
      aide: "L'intitulé porte sur la donnée, la BI ou l'intelligence artificielle.",
      titre: [
        'data', 'donnee', 'donnees', 'bi', 'business intelligence', 'datawarehouse',
        'datalake', 'dataviz', 'big data', 'analytics', 'statisticien', 'statisticienne',
        'ia', 'intelligence artificielle', 'machine learning', 'deep learning', 'llm',
        'mlops', 'scientist', 'dataiku', 'snowflake', 'databricks', 'power bi',
        'talend', 'informatica', 'etl', 'datamining', 'gouvernance des donnees',
      ],
    },
    {
      cle: 'cloud', label: 'Cloud & DevOps', icone: 'fa-cloud', ton: 'gris', famille: 'metier',
      aide: "L'intitulé porte sur le cloud, l'automatisation ou la plateforme.",
      titre: [
        'cloud', 'devops', 'sre', 'kubernetes', 'k8s', 'docker', 'terraform', 'ansible',
        'aws', 'azure', 'gcp', 'openshift', 'ci cd', 'cicd', 'finops', 'platform',
        'plateforme', 'sysops', 'iac', 'openstack', 'vmware cloud',
      ],
    },
    {
      cle: 'dev', label: 'Développement', icone: 'fa-code', ton: 'gris', famille: 'metier',
      aide: "L'intitulé porte sur le développement logiciel.",
      titre: [
        'developpeur', 'developpeuse', 'developpement', 'developer', 'fullstack',
        'full stack', 'backend', 'back end', 'frontend', 'front end', 'java', 'python',
        'php', 'javascript', 'typescript', 'react', 'angular', 'vue', 'node', 'nodejs',
        'net', 'dotnet', 'symfony', 'laravel', 'ruby', 'golang', 'rust', 'scala',
        'mobile', 'ios', 'android', 'flutter', 'software engineer', 'tech lead',
        'lead technique', 'concepteur', 'conceptrice', 'programmeur', 'sap abap',
      ],
    },
    {
      cle: 'infra', label: 'Infra & réseaux', icone: 'fa-server', ton: 'gris', famille: 'metier',
      aide: "L'intitulé porte sur les systèmes, les réseaux ou l'exploitation.",
      titre: [
        'infrastructure', 'infrastructures', 'infra', 'reseau', 'reseaux', 'network',
        'systeme', 'systemes', 'system', 'administrateur', 'administratrice', 'sysadmin',
        'exploitation', 'virtualisation', 'vmware', 'citrix', 'windows', 'linux', 'unix',
        'stockage', 'storage', 'datacenter', 'san', 'nas', 'active directory', 'm365',
        'office 365', 'messagerie', 'sauvegarde', 'backup', 'wan', 'lan', 'firewall',
      ],
    },
    {
      cle: 'projet', label: 'Gestion de projet', icone: 'fa-diagram-project', ton: 'gris', famille: 'metier',
      aide: "L'intitulé porte sur le pilotage de projet ou de produit.",
      titre: [
        'chef de projet', 'cheffe de projet', 'chefs de projet', 'project manager',
        'programme', 'pmo', 'product owner', 'product manager', 'scrum master',
        'coordinateur', 'coordinatrice', 'pilotage', 'pilote', 'moa', 'amoa', 'moe',
        'business analyst', 'analyste fonctionnel', 'fonctionnel', 'delivery manager',
        'portefeuille de projets', 'maitrise d ouvrage', 'maitrise d oeuvre',
      ],
    },
    {
      cle: 'transfo', label: 'Transformation', icone: 'fa-arrows-spin', ton: 'gris', famille: 'metier',
      aide: "L'intitulé porte sur la transformation, l'organisation ou la gouvernance.",
      titre: [
        'transformation', 'digitale', 'digital', 'digitalisation', 'numerique',
        'conduite du changement', 'organisation', 'gouvernance', 'processus',
        'lean', 'agilite', 'agile', 'coach agile', 'innovation', 'strategie',
        'schema directeur', 'urbanisation', 'architecte d entreprise',
      ],
    },
    {
      cle: 'support', label: 'Support & proximité', icone: 'fa-headset', ton: 'gris', famille: 'metier',
      aide: "L'intitulé porte sur le support utilisateur ou le poste de travail.",
      titre: [
        'support', 'assistance', 'helpdesk', 'help desk', 'service desk', 'hotline',
        'technicien', 'technicienne', 'proximite', 'poste de travail', 'incident',
        'incidents', 'itsm', 'servicenow', 'n1', 'n2', 'n3', 'utilisateurs',
      ],
    },
    {
      cle: 'erp', label: 'ERP & progiciels', icone: 'fa-cubes', ton: 'gris', famille: 'metier',
      aide: "L'intitulé porte sur un progiciel du marché (SAP, Salesforce, ServiceNow…).",
      titre: [
        'sap', 'salesforce', 'servicenow', 'oracle', 'dynamics', 'workday', 'sage',
        'cegid', 'peoplesoft', 'siebel', 'jd edwards', 'infor', 'ifs', 'odoo',
        'sharepoint', 'sailpoint', 'okta', 'mulesoft', 'pega', 'appian', 'murex',
        'sopra banking', 'cegedim', 'mainframe', 'as400', 'cobol', 'progiciel',
        'erp', 'crm', 'pgi', 'sirh', 'gmao',
      ],
    },
    {
      cle: 'qa', label: 'Test & qualité', icone: 'fa-vial-circle-check', ton: 'gris', famille: 'metier',
      aide: "L'intitulé porte sur la recette, le test ou l'automatisation des tests.",
      titre: [
        'test', 'tests', 'testeur', 'testeuse', 'qa', 'recette', 'recettes',
        'automation', 'qualification', 'tosca', 'selenium', 'cypress', 'homologation',
        'validation', 'qualite logicielle',
      ],
    },
    {
      cle: 'design', label: 'Design & UX', icone: 'fa-pen-ruler', ton: 'gris', famille: 'metier',
      aide: "L'intitulé porte sur l'expérience utilisateur ou le design d'interface.",
      titre: [
        'ux', 'ui', 'designer', 'design', 'ergonome', 'ergonomie', 'graphiste',
        'accessibilite', 'rgaa', 'maquettage', 'webdesign',
      ],
    },
    {
      cle: 'direction', label: 'Direction & management', icone: 'fa-user-gear', ton: 'gris', famille: 'metier',
      aide: "L'intitulé porte un rôle d'encadrement ou de direction.",
      titre: [
        'directeur', 'directrice', 'direction', 'dsi', 'cto', 'cio', 'ciso', 'daf',
        'head of', 'manager', 'management', 'responsable', 'adjoint', 'adjointe',
        'chef de service', 'chef de pole', 'chef de departement', 'encadrement',
      ],
    },
  ];

  const PAR_CLE = {};
  CATS.forEach(function (c) { PAR_CLE[c.cle] = c; });

  const FAMILLES = [
    { cle: 'nature', label: 'Qui recrute' },
    { cle: 'secteur', label: 'Secteur' },
    { cle: 'metier', label: 'Métier' },
  ];

  // ── Detection ────────────────────────────────────────────────────────────
  const CACHE = new WeakMap();

  function pour(offre) {
    if (!offre || typeof offre !== 'object') return [];
    const memo = CACHE.get(offre);
    if (memo) return memo;

    const emp = norm(offre.employeur);
    const empUtile = employeurUtile(emp);
    const empTete = norm(tete(offre.employeur));
    const titre = norm(offre.nom);
    const texte = norm(offre.employeur + ' ' + offre.nom);
    const profond = norm(offre.employeur + ' ' + offre.nom + ' ' + (offre.justification || ''));

    const trouves = CATS.filter(function (c) {
      const champ = c.enTete ? empTete : emp;
      if (empUtile && c.employeurs && champ.trim() && contient(champ, c.employeurs)) return true;
      if (empUtile && c.indices && contient(emp, c.indices)) return true;
      if (c.titre && contient(titre, c.titre)) return true;
      if (c.texte && contient(c.profond ? profond : texte, c.texte)) return true;
      return false;
    });

    CACHE.set(offre, trouves);
    return trouves;
  }

  // ── Rendu ────────────────────────────────────────────────────────────────
  function ech(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // Au-dela de cinq puces la ligne devient du bruit : on garde les plus
  // decisives (l'ordre de CATS est deja l'ordre d'importance, nature d'abord)
  // et on resume le reste dans une puce « +n » qui detaille au survol.
  function html(offre, max) {
    const tous = pour(offre);
    if (!tous.length) return '';
    const n = max || 5;
    const vus = tous.slice(0, n);
    const reste = tous.slice(n);

    let out = vus.map(function (c) {
      return '<span class="bdg t-' + c.ton + '" title="' + ech(c.aide) + '">'
        + '<i class="fa-solid ' + c.icone + '" aria-hidden="true"></i>' + ech(c.label) + '</span>';
    }).join('');

    if (reste.length) {
      out += '<span class="bdg t-gris" title="' + ech(reste.map(function (c) { return c.label; }).join(' · ')) + '">+' + reste.length + '</span>';
    }
    return out;
  }

  // ── Styles ───────────────────────────────────────────────────────────────
  // La couleur est reservee aux categories qui changent une decision ; le
  // secteur et le metier restent gris, comme les puces voisines.
  const CSS = `
  .bdgs { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 11px; }
  .bdg {
    font-size: 11.5px; font-weight: 500; letter-spacing: -0.005em;
    padding: 4px 10px; border-radius: var(--r-pill, 980px);
    display: inline-flex; align-items: center; gap: 6px; white-space: nowrap;
    border: 1px solid transparent; cursor: default;
  }
  .bdg i { font-size: 10px; }
  .bdg.t-gris    { background: var(--surface-2, #F5F5F7); color: var(--muted, #6E6E73); border-color: var(--line, #E8E8ED); }
  .bdg.t-gris i  { color: var(--muted-2, #6F6F74); }
  .bdg.t-bleu    { background: var(--accent-soft, #EAF3FF); color: var(--accent-fg, #0062C4); }
  .bdg.t-ambre   { background: var(--amber-soft, #FFF4E3); color: var(--amber-fg, #99640A); }
  .bdg.t-rouge   { background: var(--red-soft, #FFECEB);  color: var(--red-fg, #C4291D); }
  .bdg.t-ardoise { background: #EDEFF3; color: #3C4658; }
  .bdg.t-violet  { background: #F1EEFD; color: #5A45B8; }

  `;
  // La barre de filtres n'est pas ici : elle appartient a la page qui la porte
  // (candidatures.html). Ce module fournit la matiere — les categories et les
  // puces des cartes — pas le mobilier de l'ecran.

  const style = document.createElement('style');
  style.textContent = CSS;
  (document.head || document.documentElement).appendChild(style);

  window.APOST_BADGES = {
    cats: CATS,
    familles: FAMILLES,
    categorie: function (cle) { return PAR_CLE[cle] || null; },
    pour: pour,
    cles: function (offre) { return pour(offre).map(function (c) { return c.cle; }); },
    a: function (offre, cle) { return pour(offre).some(function (c) { return c.cle === cle; }); },
    html: html,
  };
})();
