// ============================================================
// APOST Launcher : interface web
// Refonte "Apple clair" : surfaces blanches, typographie Inter,
// icônes Font Awesome (servies en local via /vendor/fa/),
// visuels décoratifs générés (servis via /assets/ui/).
// Design system : voir launcher/DESIGN.md
// ============================================================

// Icônes Font Awesome : chaînes réutilisées dans les templates.
const ICON_ORBIT = '<i class="fa-solid fa-paper-plane brand-ico" aria-hidden="true"></i>';
const ICON_HELP = '<i class="fa-solid fa-circle-question" aria-hidden="true"></i>';
const ICON_GEAR = '<i class="fa-solid fa-gear" aria-hidden="true"></i>';
const ICON_CLOSE = '<i class="fa-solid fa-xmark" aria-hidden="true"></i>';
const ICON_CHECK = '<i class="fa-solid fa-check" aria-hidden="true"></i>';
const ICON_CROSS = '<i class="fa-solid fa-xmark" aria-hidden="true"></i>';
const ICON_UPLOAD = '<i class="fa-solid fa-arrow-up-from-bracket fa-lg" aria-hidden="true"></i>';
const ICON_CLOCK = '<i class="fa-regular fa-clock" aria-hidden="true"></i>';

// Favicon inline (SVG en data URI) : monogramme avion sur bleu système.
const FAVICON = "data:image/svg+xml," + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
  '<rect width="64" height="64" rx="15" fill="#0071E3"/>' +
  '<path d="M10 50 L52 32 L10 14 L20 32 Z" fill="#FFFFFF"/>' +
  '<path d="M10 50 L30 36" stroke="#0071E3" stroke-width="3" stroke-linecap="round"/>' +
  '</svg>'
);

// ============================================================
// CSS : identité visuelle "Apple clair" (voir DESIGN.md)
// ============================================================
const CSS = `
  /* Transitions douces entre pages (crossfade natif, navigateurs compatibles) */
  @view-transition { navigation: auto; }

  * { box-sizing: border-box; }
  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after { animation-duration: 0.01ms !important; transition-duration: 0.01ms !important; }
  }

  html, body { height: 100%; }
  body {
    margin: 0; background: var(--bg); color: var(--ink);
    font-family: var(--sans); line-height: 1.5;
    -webkit-font-smoothing: antialiased;
    display: flex; flex-direction: column; overflow: hidden;
  }

  /* ---- Coquille : sidebar / contenu ---- */
  .shell {
    flex: 1; min-height: 0;
    display: grid; grid-template-columns: var(--rail-w) minmax(0, 1fr);
    width: 100%;
  }
  /* Le rail respire un peu plus large : a 232 px, les libelles et les lignes
     « a faire a la main » se serraient jusqu'a l'ellipse des le premier nom
     d'entreprise. */
  :root { --rail-w: 268px; }
  @media (max-width: 1180px) { :root { --rail-w: 248px; } }
  /* Petite largeur : le rail devient un bandeau qui passe a la ligne. Il ne
     defile pas lateralement — une barre horizontale a cet endroit se voit
     comme un defaut, et les liens caches ne sont jamais retrouves. */
  /* Selecteurs prefixes par « .shell » : ce bloc est ecrit AVANT les regles de
     base du rail, qui l'emportaient a specificite egale (le rail restait une
     colonne pleine hauteur et poussait le tableau de bord hors de l'ecran). */
  @media (max-width: 860px) {
    .shell { grid-template-columns: 1fr; }
    .shell > .sidebar {
      position: static; height: auto; overflow: visible;
      flex-direction: row; flex-wrap: wrap; align-items: center; gap: 6px;
      border-right: none; border-bottom: 1px solid var(--line); padding: 10px 14px;
    }
    .shell .side-sec, .shell .side-donate { display: none; }
    .shell .side-brand { padding: 0 8px 0 2px; border-bottom: none; margin: 0; }
    .shell .side-link { width: auto; white-space: nowrap; padding: 8px 12px; }
    .shell .side-link::before { display: none; }
  }

  /* ---- Sidebar ----
     Regle de base : le rail ne defile jamais, ni verticalement ni
     horizontalement. Ce qui varie avec la hauteur d'ecran, c'est le nombre de
     lignes montrees dans « A faire a la main » (calcule dans le script), pas
     une barre de defilement. */
  .sidebar {
    display: flex; flex-direction: column; gap: 3px;
    padding: 20px 16px 16px; border-right: 1px solid var(--line);
    background: var(--surface);
    position: sticky; top: 0; height: 100dvh; overflow: hidden;
    view-transition-name: apost-sidebar;
  }
  /* La topbar reste stable elle aussi pendant le crossfade de page */
  .topbar { view-transition-name: apost-topbar; }
  .side-brand {
    display: flex; align-items: center; gap: 11px;
    padding: 0 8px 16px; margin-bottom: 4px;
    border-bottom: 1px solid var(--line);
  }
  /* Icones SVG integrees : aucune dependance a une bibliotheque externe,
     l'outil reste lisible meme sans connexion. */
  .brand-ico { color: var(--accent); font-size: 19px; flex-shrink: 0; }
  .brand-name { font-weight: 700; font-size: 16.5px; letter-spacing: -0.015em; line-height: 1.2; }
  .brand-name em { font-style: normal; color: var(--muted); font-weight: 500; }
  /* Intitule de section : un simple palier typographique suffit a separer les
     trois blocs, le filet en plus ajoutait une ligne de bruit tous les
     quatre liens. */
  .side-sec {
    font-size: 10.5px; letter-spacing: 0.08em; text-transform: uppercase; font-weight: 600;
    color: var(--muted-2); margin: 14px 0 4px; padding: 0 12px;
  }
  .side-sec:first-of-type { margin-top: 8px; }
  .side-link {
    position: relative;
    display: flex; align-items: center; gap: 12px; width: 100%; text-align: left;
    background: none; border: none; border-radius: 10px;
    padding: 9px 12px; color: var(--muted); font-family: var(--sans);
    font-weight: 500; font-size: 14px; letter-spacing: -0.005em; cursor: pointer; text-decoration: none;
    transition: background var(--dur) var(--ease), color var(--dur) var(--ease);
  }
  .side-link i { width: 19px; text-align: center; font-size: 14.5px; color: var(--muted-2); transition: color var(--dur) var(--ease); }
  .side-link:hover { background: var(--surface-2); color: var(--ink); }
  .side-link:hover i { color: var(--ink); }
  .side-link:active { background: var(--line); }
  .side-link.active { background: var(--accent-soft); color: var(--accent-fg); font-weight: 600; }
  .side-link.active i { color: var(--accent-fg); }
  /* Un filet vertical marque la page courante : la pastille bleue seule se
     confond avec l'etat survole quand le curseur passe dessus. */
  .side-link::before {
    content: ''; position: absolute; left: 0; top: 50%; transform: translateY(-50%);
    width: 3px; height: 0; border-radius: 0 3px 3px 0; background: var(--accent);
    transition: height var(--dur) var(--ease-out);
  }
  .side-link.active::before { height: 18px; }
  /* Bloc de don resserre : il ne doit jamais pousser la page a defiler. */
  .side-donate { margin-top: auto; padding: 12px 4px 0; flex-shrink: 0; }
  /* ---- Rappel « a faire a la main », dans le rail ----
     Il vit dans le rail, pas dans la colonne centrale : celle-ci tient tout
     juste dans un ecran de 1080 px, un bloc de plus y aurait fait apparaitre
     une barre de defilement. Le rail, lui, a de la place perdue entre les
     liens et la carte de don, et defile pour son propre compte. */
  .rail-manuel {
    --manuel-h: 104px;         /* hauteur d'une ligne, sert au defilement */
    --manuel-lignes: 2;
    /* Encadre comme une carte : c'est une pile de taches, pas un troisieme
       menu de navigation, et rien ne le disait visuellement. */
    margin: 16px 0 0;
    padding: 10px 8px 10px;
    background: var(--surface-2);
    border: 1px solid var(--line);
    border-radius: 14px;
    /* Le nombre de lignes montrees est calcule sur la place reellement libre
       (voir « ajusterLignes » dans le script) : le bloc tombe toujours juste,
       donc le rail n'a jamais besoin d'une barre de defilement. */
    flex-shrink: 0;
  }
  .rail-manuel[hidden] { display: none; }
  .manuel-tete {
    display: flex; align-items: center; justify-content: space-between; gap: 6px;
    margin: 0 0 8px; padding: 0 6px;
  }
  .manuel-tete h2 {
    margin: 0; font-size: 10.5px; letter-spacing: 0.08em; text-transform: uppercase;
    font-weight: 600; color: var(--muted-2); white-space: nowrap;
  }
  .manuel-nb {
    flex-shrink: 0;
    font-size: 11px; font-weight: 700; color: var(--accent-fg);
    background: var(--accent-soft); border-radius: var(--r-pill); padding: 2px 8px;
  }
  .manuel-vue {
    height: calc(var(--manuel-h) * var(--manuel-lignes));
    overflow: hidden; position: relative;
    border: 1px solid var(--line); border-radius: 10px;
    background: var(--surface);
  }
  /* Les deux voiles disent que la liste continue au-dela du cadre, sans
     ajouter de fleche ni de compteur a lire. */
  .manuel-vue::before, .manuel-vue::after {
    content: ''; position: absolute; left: 0; right: 0; height: 12px;
    pointer-events: none; z-index: 1;
  }
  .manuel-vue::before { top: 0; background: linear-gradient(var(--surface), rgba(255,255,255,0)); }
  .manuel-vue::after { bottom: 0; background: linear-gradient(rgba(255,255,255,0), var(--surface)); }
  .manuel-piste {
    list-style: none; margin: 0; padding: 0;
    transition: transform 620ms var(--ease-out);
    will-change: transform;
  }
  .manuel-item {
    height: var(--manuel-h); padding: 10px 11px;
    display: flex; flex-direction: column; gap: 3px; justify-content: center;
    border-bottom: 1px solid var(--line);
    transition: background var(--dur) var(--ease);
  }
  .manuel-item:hover { background: var(--surface-2); }
  .manuel-item:last-child { border-bottom: none; }
  .manuel-haut { display: flex; align-items: flex-start; gap: 8px; min-width: 0; }
  .manuel-score {
    flex-shrink: 0; min-width: 28px; text-align: center;
    font-size: 11px; font-weight: 700; color: var(--accent-fg);
    background: var(--accent-soft); border-radius: 6px; padding: 2px 5px;
  }
  .manuel-lien {
    color: var(--ink); text-decoration: none; font-size: 13px; font-weight: 600;
    line-height: 1.3; min-width: 0; letter-spacing: -0.005em;
    display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
  }
  .manuel-lien:hover { color: var(--accent-fg); text-decoration: underline; }
  /* L'employeur a sa propre ligne : partage avec les boutons, il tombait a
     « Ail… » des le premier nom d'entreprise un peu long. */
  .manuel-meta {
    font-size: 11.5px; color: var(--muted); padding-left: 36px;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .manuel-bas { display: flex; align-items: center; gap: 6px; justify-content: flex-end; margin-top: 2px; }
  .manuel-fait, .manuel-non {
    flex-shrink: 0; border: none; cursor: pointer; font-family: var(--sans);
    border-radius: var(--r-pill); line-height: 1;
    transition: background var(--dur) var(--ease), color var(--dur) var(--ease), transform 100ms var(--ease);
  }
  /* « J'ai postule » est l'action utile de la ligne : elle prend la couleur de
     l'accent au survol pour se distinguer du simple rejet. */
  .manuel-fait {
    display: inline-flex; align-items: center; gap: 5px;
    background: var(--surface-2); color: var(--ink);
    font-size: 11.5px; font-weight: 600; padding: 6px 11px;
  }
  .manuel-fait:hover { background: var(--accent-soft); color: var(--accent-fg); }
  .manuel-non {
    background: none; color: var(--muted-2); font-size: 12px;
    width: 24px; height: 24px; display: inline-flex; align-items: center; justify-content: center;
  }
  .manuel-non:hover { background: var(--red-soft); color: var(--red-fg); }
  .manuel-fait:active, .manuel-non:active { transform: scale(.94); }
  .manuel-vide {
    padding: 16px 12px; font-size: 12px; color: var(--muted); text-align: center;
    display: flex; flex-direction: column; align-items: center; gap: 6px;
  }
  .manuel-vide i { font-size: 15px; color: var(--green-fg); }

  /* Ecrans courts (1366x768 et compagnie) : le rail se resserre au lieu de
     laisser tomber la liste des offres a faire a la main. On rogne ce qui ne
     porte pas d'information — interlignes, marges, sous-titre du don — et
     jamais la taille du texte, qui doit rester lisible partout. */
  @media (max-height: 940px) {
    .sidebar { padding: 14px 14px 12px; gap: 1px; }
    .side-brand { padding-bottom: 12px; margin-bottom: 2px; }
    .side-sec { margin: 10px 0 3px; }
    .side-sec:first-of-type { margin-top: 5px; }
    .side-link { padding: 7px 12px; }
    .rail-manuel { margin-top: 10px; }
  }
  /* Le nombre de lignes est fixe par le script d'apres la place libre. Ces
     deux garde-fous couvrent le premier rendu et les cas ou la liste n'a
     franchement pas sa place. */
  @media (max-height: 820px) { .rail-manuel { --manuel-lignes: 1; } }
  @media (max-height: 620px) { .rail-manuel { display: none !important; } }
  /* Rail horizontal sur petite largeur : la liste n'y a pas sa place. */
  @media (max-width: 860px) { .rail-manuel { display: none !important; } }

  /* ---- Contenu central + barre du haut ---- */
  .content { display: flex; flex-direction: column; min-width: 0; }
  .topbar {
    display: flex; align-items: center; justify-content: space-between; gap: 14px;
    padding: 14px clamp(16px, 2.4vw, 32px); flex-shrink: 0;
    border-bottom: 1px solid var(--line);
    background: rgba(251,251,253,.92);
    position: sticky; top: 0; z-index: 20;
  }
  .search {
    flex: 1; max-width: 560px; display: flex; align-items: center; gap: 10px;
    background: var(--surface); border: 1px solid var(--line-strong); border-radius: var(--r-pill);
    padding: 9px 18px;
    transition: border-color var(--dur) var(--ease), box-shadow var(--dur) var(--ease);
  }
  .search:focus-within { border-color: var(--accent); box-shadow: var(--halo); }
  .search i { color: var(--muted-2); font-size: 13px; }
  .search input {
    flex: 1; border: none; outline: none; background: transparent;
    font-family: var(--sans); font-size: 13.5px; color: var(--ink);
  }
  .search input::placeholder { color: var(--muted-2); }
  .topbar-actions { display: flex; gap: 9px; align-items: center; flex-wrap: wrap; }
  /* Telephone : la recherche prend toute la ligne, les deux boutons dessous. */
  @media (max-width: 600px) {
    .topbar { flex-wrap: wrap; }
    .topbar .search { flex: 1 1 100%; }
    .topbar-actions { flex: 1 1 100%; justify-content: flex-end; }
  }
  .pill-btn {
    display: inline-flex; align-items: center; gap: 8px;
    padding: 8px 16px; border-radius: var(--r-pill); border: 1px solid transparent;
    background: var(--surface-2); color: var(--ink); cursor: pointer;
    font-family: var(--sans); font-weight: 500; font-size: 13px;
    transition: background var(--dur) var(--ease), transform 100ms ease-out;
  }
  .pill-btn:hover { background: var(--line); }
  .pill-btn:active { transform: scale(.97); }
  .pill-btn i { color: var(--muted); font-size: 13px; }
  .pill-btn.primary { background: var(--accent); color: #fff; }
  .pill-btn.primary i { color: #fff; }
  .pill-btn.primary:hover { background: var(--accent-hover); }
  /* Les liens de la nav laterale sont des <a> : sans eux dans cette liste, la
     navigation au clavier n'affichait aucun anneau de focus. */
  :where(a, button, input, textarea, select, [tabindex]):focus-visible {
    outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 6px;
  }

  /* ---- Zone principale ---- */
  main {
    flex: 1; min-height: 0;
    display: flex; flex-direction: column;
    gap: clamp(4px, 0.45vh, 6px);
    padding: clamp(5px, 0.6vh, 8px) clamp(16px, 2.4vw, 32px) 2px;
    /* Plus large qu'avant : a 1920 px la grille passe de quatre a cinq
       colonnes, donc de trois rangees a deux, et tout tient sans defiler. */
    width: 100%; max-width: 1560px; margin: 0 auto;
  }

  /* ---- Motion : entrées en fondu montant ---- */
  @keyframes rise { from { opacity: 0; transform: translateY(12px); } to { opacity: 1; transform: translateY(0); } }
  @keyframes riseSm { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }

  /* Après la première page vue dans l'onglet, on coupe les entrées animées :
     la navigation reste fluide (crossfade) sans rejouer les slides. */

  /* ---- Colonne droite : activité récente ---- */
  .rightcol {
    display: flex; flex-direction: column; gap: 16px;
    padding: clamp(18px, 2.6vh, 30px) clamp(16px, 1.6vw, 26px) 30px 0;
  }
  .panel {
    background: var(--surface); border: 1px solid var(--line); border-radius: var(--r-lg);
    box-shadow: var(--shadow-sm); padding: 20px;
    opacity: 0; animation: rise 0.6s var(--ease-out) 0.3s both;
  }
  .mini-passage { transition: background var(--dur) var(--ease-out), transform 100ms ease-out; }
  .mini-passage:active { transform: scale(.99); }
  .mini-passage .mini-ico { transition: transform var(--dur) var(--ease-out); }
  .mini-passage:hover .mini-ico { transform: scale(1.08); }
  .panel-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 14px; }
  .panel-title { font-size: 15px; font-weight: 600; letter-spacing: -0.01em; margin: 0; }
  .panel-link {
    background: none; border: none; color: var(--accent); font-family: var(--sans);
    font-size: 12.5px; font-weight: 500; cursor: pointer; padding: 0;
  }
  .panel-link:hover { text-decoration: underline; }
  .panel-illu {
    width: 100%; height: 110px; object-fit: cover; border-radius: 12px;
    display: block; margin-bottom: 14px;
  }
  .etat-row {
    display: flex; align-items: center; gap: 10px; cursor: pointer;
    background: var(--surface-2); border: none; border-radius: var(--r-md);
    padding: 10px 13px; width: 100%; text-align: left;
    font-family: var(--sans); font-size: 12.5px; font-weight: 500; color: var(--muted);
    transition: background var(--dur) var(--ease), color var(--dur) var(--ease);
  }
  .etat-row:hover { background: var(--line); color: var(--ink); }
  .etat-row + .etat-row { margin-top: 6px; }

  .mini-passage {
    display: flex; align-items: center; gap: 12px; padding: 10px 4px;
    cursor: pointer; border-radius: var(--r-sm);
  }
  .mini-passage:hover { background: var(--surface-2); }
  .mini-passage + .mini-passage { border-top: 1px solid var(--line); }
  .mini-ico {
    width: 34px; height: 34px; border-radius: 10px; flex-shrink: 0;
    display: flex; align-items: center; justify-content: center; font-size: 13px;
    background: var(--accent-soft); color: var(--accent);
  }
  .mini-txt { flex: 1; min-width: 0; }
  .mini-script { font-size: 13px; font-weight: 600; line-height: 1.25; }
  .mini-detail { font-size: 11.5px; color: var(--muted); margin-top: 1px; }
  .mini-date { font-size: 11px; color: var(--muted-2); flex-shrink: 0; }
  .mini-vide { font-size: 12.5px; color: var(--muted-2); text-align: center; padding: 8px 0 4px; }

  footer.footer {
    flex-shrink: 0; text-align: center; color: var(--muted-2); font-size: 11px;
    padding: 0 20px 2px; line-height: 1.3;
  }

  /* ---- Historique des passages ---- */
  .passage {
    display: flex; align-items: center; gap: 14px; padding: 13px 15px;
    border: 1px solid var(--line); border-radius: var(--r-md); margin-bottom: 8px;
    background: var(--surface);
  }
  .passage-quand { width: 150px; flex-shrink: 0; }
  .passage-script { font-size: 13px; font-weight: 600; }
  .passage-date { font-size: 12px; color: var(--muted-2); margin-top: 2px; }
  /* Une colonne par chiffre : les passages se comparent de haut en bas. */
  .passage-chiffres { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 8px; flex: 1; }
  .passage-c.moy { grid-column: 6; }
  .passage-c { text-align: right; }
  .passage-c b { display: block; font-size: 17px; font-weight: 700; letter-spacing: -0.01em; line-height: 1.1; }
  .passage-c span { font-size: 12px; color: var(--muted-2); white-space: nowrap; }
  .passage-c.env b { color: var(--green-fg); }
  .passage-c.ana b { color: var(--ink); }
  .passage-c.seu b { color: var(--muted); }
  .passage-c.man b { color: var(--amber-fg); }
  .passage-c.ech b { color: var(--red-fg); }
  .passage-duree { width: 48px; text-align: right; font-size: 12px; color: var(--muted-2); flex-shrink: 0; }
  @media (max-width: 620px) { .passage { flex-wrap: wrap; } }

  /* ---- Modale de planification ---- */
  .modal.planif { max-width: 470px; }

  /* ── Assistant de generation des regles ─────────────────────────────────── */
  .modal.assist { max-width: 620px; display: flex; flex-direction: column; max-height: 88dvh; }

  /* Fil d'etapes : indique ou l'on en est sans jamais promettre un temps. */
  .assist-fil {
    display: flex; gap: 6px; list-style: none; margin: 16px 0 4px; padding: 0;
    font-size: 12px; font-weight: 600; color: var(--muted);
  }
  .assist-fil li {
    display: flex; align-items: center; gap: 7px; flex: 1;
    padding: 8px 10px; border-radius: var(--r-sm); background: var(--surface-2);
    transition: background var(--dur) var(--ease), color var(--dur) var(--ease);
  }
  .assist-fil-n {
    display: grid; place-items: center; width: 18px; height: 18px; flex-shrink: 0;
    border-radius: 50%; background: var(--line-strong); color: #FFF; font-size: 11px;
  }
  .assist-fil li.actif { background: var(--accent-soft); color: var(--accent-fg); }
  .assist-fil li.actif .assist-fil-n { background: var(--accent); }
  .assist-fil li.faite { color: var(--green-fg); }
  .assist-fil li.faite .assist-fil-n { background: var(--green-fg); }

  .assist-corps { flex: 1; overflow-y: auto; margin: 14px 0 4px; min-height: 180px; }

  .assist-carte {
    border: 1px solid var(--line); border-radius: var(--r-md);
    padding: 14px 16px; margin-bottom: 10px; background: var(--surface);
  }
  .assist-carte.bien { border-color: var(--green-line); background: var(--green-soft); }
  .assist-carte.souci { border-color: var(--red-line); background: var(--red-soft); }
  .assist-carte-titre { font-size: 14px; font-weight: 600; margin: 0 0 4px; color: var(--ink); }
  .assist-carte p { margin: 0; font-size: 13px; line-height: 1.6; color: var(--muted); }

  /* Le questionnaire avance section par section : le titre dit ou l'on en est
     sans obliger a compter les questions restantes. */
  .assist-section-tete { margin: 2px 0 14px; }
  .assist-section-n {
    display: block; font-size: 11px; font-weight: 600; letter-spacing: .06em;
    text-transform: uppercase; color: var(--muted-2, #6F6F74);
  }
  .assist-section-tete h3 {
    margin: 3px 0 0; font-size: 19px; font-weight: 600;
    letter-spacing: -.01em; color: var(--ink);
  }

  .assist-q { margin-bottom: 16px; }
  .assist-q-l { display: block; font-size: 14px; font-weight: 600; color: var(--ink); margin-bottom: 3px; }
  /* Deux marques discretes : ce qui est indispensable au bareme, et ce que
     l'IA est allee chercher dans le CV plutot que dans le questionnaire type. */
  .assist-req, .assist-q-badge {
    display: inline-block; margin-left: 7px; padding: 1px 7px; border-radius: var(--r-pill);
    font-size: 10.5px; font-weight: 600; letter-spacing: .02em; vertical-align: 1px;
  }
  .assist-req { background: var(--amber-soft); color: var(--amber-fg); }
  .assist-q-badge { background: var(--accent-soft); color: var(--accent-fg); }
  .assist-q-aide { display: block; font-size: 12.5px; color: var(--muted); line-height: 1.55; margin-bottom: 7px; }
  .assist-q input, .assist-q textarea {
    width: 100%; box-sizing: border-box; font: inherit; font-size: 14px;
    padding: 9px 11px; border: 1px solid var(--line-strong); border-radius: var(--r-sm);
    background: var(--surface); color: var(--ink);
    transition: border-color var(--dur) var(--ease), box-shadow var(--dur) var(--ease);
  }
  .assist-q textarea { min-height: 74px; resize: vertical; line-height: 1.55; }
  .assist-q input:focus, .assist-q textarea:focus {
    outline: none; border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft);
  }
  .assist-q-ex { display: block; font-size: 12px; color: var(--muted-2, #6F6F74); margin-top: 5px; font-style: italic; }

  .assist-apercu {
    width: 100%; box-sizing: border-box; min-height: 260px; resize: vertical;
    font-family: var(--mono); font-size: 12px; line-height: 1.6;
    padding: 12px; border: 1px solid var(--line-strong); border-radius: var(--r-sm);
    background: var(--surface-2); color: var(--ink);
  }

  .assist-pied {
    display: flex; align-items: center; gap: 10px;
    padding-top: 14px; border-top: 1px solid var(--line);
  }
  .assist-etat { flex: 1; font-size: 13px; color: var(--muted); min-height: 18px; }
  .assist-etat.souci { color: var(--red-fg); }
  .assist-etat.bien { color: var(--green-fg); }

  /* Attente : une pulsation d'opacite, pas de rotation ni de saut de taille. */
  .assist-attente { display: inline-flex; align-items: center; gap: 8px; }
  .assist-attente::before {
    content: ''; width: 8px; height: 8px; border-radius: 50%; background: var(--accent);
    animation: assist-pulse 1.1s var(--ease-in-out) infinite;
  }
  @keyframes assist-pulse { 0%, 100% { opacity: .25; } 50% { opacity: 1; } }
  @media (prefers-reduced-motion: reduce) {
    .assist-attente::before { animation: none; opacity: .7; }
  }

  .btn-assistant {
    display: inline-flex; align-items: center; gap: 7px;
    padding: 8px 15px; border: 1px solid var(--accent); border-radius: var(--r-pill);
    background: var(--accent-soft); color: var(--accent-fg);
    font: inherit; font-size: 13px; font-weight: 600; cursor: pointer;
    transition: background var(--dur) var(--ease), border-color var(--dur) var(--ease);
  }
  .btn-assistant:hover { background: var(--accent-line); }
  .btn-assistant:disabled { opacity: .55; cursor: not-allowed; }

  /* ── Guide de demarrage ─────────────────────────────────────────────────── */
  /* Le launcher s'ouvre sur quatorze tuiles pretes a cliquer alors qu'aucune ne
     peut rien faire tant qu'une cle IA n'est pas collee. Cette banniere dit par
     quoi commencer ; elle se retire d'elle-meme une fois l'installation faite. */
  .guide-banniere {
    display: flex; align-items: center; gap: 20px; flex-wrap: wrap;
    margin: 0 0 26px; padding: 18px 22px;
    border: 1px solid var(--accent-line); border-radius: var(--r-lg);
    background: var(--surface);
    box-shadow: var(--shadow-sm);
  }
  .guide-banniere[hidden] { display: none; }
  .guide-b-txt { flex: 1; min-width: 250px; }
  .guide-b-kicker {
    font-size: 11px; font-weight: 600; letter-spacing: .06em;
    text-transform: uppercase; color: var(--accent-fg);
  }
  .guide-b-titre { margin: 5px 0 3px; font-size: 17px; font-weight: 600; letter-spacing: -.01em; color: var(--ink); }
  .guide-b-sous { margin: 0; font-size: 13px; line-height: 1.55; color: var(--muted); }
  .guide-b-jauge {
    width: 100%; height: 5px; margin-top: 12px; border-radius: 3px;
    background: var(--piste); overflow: hidden;
  }
  .guide-b-jauge span {
    display: block; height: 100%; background: var(--accent);
    transform: scaleX(0); transform-origin: left;
    transition: transform 420ms var(--ease);
  }

  .modal.guide { max-width: 700px; }
  .guide-avancement {
    display: flex; align-items: baseline; gap: 8px; margin-top: 18px;
    font-size: 13px; color: var(--muted);
  }
  .guide-avancement strong { font-size: 22px; font-weight: 600; color: var(--ink); letter-spacing: -.02em; }

  .guide-etapes { list-style: none; margin: 12px 0 0; padding: 0; display: flex; flex-direction: column; gap: 7px; }
  .guide-etape {
    display: flex; gap: 14px; padding: 8px 16px;
    border: 1px solid var(--line); border-radius: var(--r-md); background: var(--surface);
  }
  /* Ce qui est fait s'efface : l'oeil va a l'etape suivante. */
  .guide-etape.faite { background: var(--surface-2); }
  .guide-etape.suivante { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }
  .guide-n {
    display: grid; place-items: center; width: 26px; height: 26px; flex-shrink: 0;
    border-radius: 50%; background: var(--line-strong); color: #FFF;
    font-size: 12px; font-weight: 600;
  }
  .guide-etape.faite .guide-n { background: var(--green-fg); }
  .guide-etape.suivante .guide-n { background: var(--accent); }
  .guide-corps { flex: 1; min-width: 0; }
  .guide-titre { margin: 0; padding: 3px 0; font-size: 14.5px; font-weight: 600; color: var(--ink); cursor: pointer; }
  .guide-titre::marker { color: var(--muted-2); font-size: 11px; }
  .guide-etat { margin-left: 8px; font-size: 12.5px; font-weight: 500; color: var(--green-fg); }
  .guide-pourquoi { margin: 5px 0 0; font-size: 13px; line-height: 1.6; color: var(--muted); }
  .guide-detail { display: block; margin-top: 6px; font-size: 12.5px; color: var(--muted-2, #6F6F74); }
  .guide-etape.faite .guide-detail { color: var(--green-fg); font-weight: 500; }
  .guide-aller { margin-top: 11px; }
  .guide-pied { margin: 12px 0 0; font-size: 12.5px; line-height: 1.6; color: var(--muted-2, #6F6F74); }

  /* Surbrillance : le guide envoie quelque part, l'endroit se signale de
     lui-meme au lieu de laisser chercher dans quatre onglets de reglages. */
  .surbrillance { animation: surbrillance 2.4s var(--ease) 1; border-radius: var(--r-md); }
  @keyframes surbrillance {
    0%, 100% { box-shadow: 0 0 0 0 rgba(0,113,227,0); }
    12%, 62% { box-shadow: 0 0 0 4px rgba(0,113,227,.3); }
  }
  @media (prefers-reduced-motion: reduce) {
    .surbrillance { animation: none; box-shadow: 0 0 0 4px rgba(0,113,227,.3); }
    .guide-b-jauge span { transition: none; }
  }

  /* ── Aide contextuelle par champ ────────────────────────────────────────── */
  /* Discret au repos, lisible au survol : l'aide ne doit pas concurrencer le
     libelle du champ, mais rester trouvable sans chercher. */
  .aide-btn {
    display: inline-grid; place-items: center;
    width: 16px; height: 16px; margin-left: 6px; padding: 0;
    border: 1px solid var(--line-strong); border-radius: 50%;
    background: transparent; color: var(--muted);
    font: inherit; font-size: 10px; font-weight: 700; line-height: 1;
    cursor: pointer; vertical-align: middle; flex-shrink: 0;
    transition: background var(--dur) var(--ease), color var(--dur) var(--ease), border-color var(--dur) var(--ease);
  }
  .aide-ligne { display: inline-flex; align-items: center; }
  .aide-btn:hover { background: var(--accent); border-color: var(--accent); color: #FFF; }
  .aide-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

  .modal.aide { max-width: 500px; }
  .aide-bloc { margin-top: 16px; }
  .aide-bloc-t {
    display: flex; align-items: center; gap: 7px;
    font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em;
    color: var(--muted); margin: 0 0 5px;
  }
  .aide-bloc p { margin: 0; font-size: 14px; line-height: 1.65; color: var(--ink); }
  .aide-exemple {
    display: block; margin-top: 8px; padding: 9px 11px;
    background: var(--surface-2); border-radius: var(--r-sm);
    font-family: var(--mono); font-size: 12.5px; color: var(--ink);
    word-break: break-all;
  }
  .aide-note {
    margin-top: 16px; padding: 11px 13px;
    background: var(--amber-soft); border-radius: var(--r-sm);
    font-size: 13px; line-height: 1.6; color: var(--amber-fg);
  }
  .planif-avert {
    display: flex; gap: 12px; align-items: flex-start;
    background: var(--amber-soft); border: 1px solid var(--amber-line);
    border-radius: var(--r-md); padding: 13px 15px; margin: 18px 0 20px;
  }
  .planif-avert-ico { color: var(--amber-fg); font-size: 15px; line-height: 1.4; flex-shrink: 0; }
  .planif-avert b { display: block; font-size: 13px; color: var(--amber-fg); line-height: 1.4; }
  .planif-avert span { display: block; font-size: 12px; color: var(--muted); line-height: 1.5; margin-top: 4px; }

  .planif-champ { display: flex; flex-direction: column; gap: 8px; margin-bottom: 18px; }
  .planif-champ > label { font-size: 13px; font-weight: 600; color: var(--ink); }
  .planif-cases { display: flex; flex-wrap: wrap; gap: 8px 22px; }
  .planif-case { display: flex; align-items: center; gap: 9px; font-size: 13px; font-weight: 500; color: var(--ink); cursor: pointer; }
  .planif-case input { width: 17px; height: 17px; margin: 0; }
  .planif-case:has(input:disabled) { color: var(--muted); cursor: default; }
  .planif-heure-input {
    background: var(--surface); border: 1px solid var(--line-strong); color: var(--ink);
    padding: 12px 14px; border-radius: var(--r-md); font-family: var(--mono);
    font-size: 21px; font-weight: 600; width: 100%;
  }
  .planif-heure-input:focus { outline: none; border-color: var(--accent); box-shadow: var(--halo); }

  /* Boutons plutôt qu'un menu déroulant : le natif ne se laisse pas styler */
  .planif-raccourcis { display: flex; gap: 7px; margin-bottom: 9px; }
  .planif-raccourcis button {
    flex: 1; background: var(--surface-2); border: none;
    color: var(--muted); border-radius: var(--r-pill); padding: 7px 8px;
    font-family: var(--sans); font-size: 12px; font-weight: 500; cursor: pointer;
    transition: background var(--dur) var(--ease), color var(--dur) var(--ease);
  }
  .planif-raccourcis button:hover { color: var(--ink); background: var(--line); }

  .planif-jours { display: flex; gap: 6px; }
  .planif-jours button {
    flex: 1; aspect-ratio: 1; min-width: 0;
    background: var(--surface-2); border: none;
    color: var(--muted); border-radius: 50%;
    font-family: var(--sans); font-size: 13px; font-weight: 600; cursor: pointer;
    transition: background var(--dur) var(--ease), color var(--dur) var(--ease);
    display: flex; align-items: center; justify-content: center;
  }
  .planif-jours button:hover { color: var(--ink); background: var(--line); }
  .planif-jours button.on { color: #fff; background: var(--accent); }
  #planif-jours-txt { margin-top: 8px; }

  .planif-msg { font-size: 12px; min-height: 17px; margin: 0 0 4px; }
  .planif-actions { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 18px; }
  .btn-planif-supprimer {
    background: var(--red-soft); border: none; color: var(--red-fg);
    border-radius: var(--r-pill); padding: 10px 16px; font-size: 12px; font-weight: 600;
    cursor: pointer; font-family: var(--sans); transition: background var(--dur) var(--ease);
  }
  .btn-planif-supprimer:hover { background: #FFDCD9; }

  /* ---- Modales ---- */
  .modal-overlay {
    position: fixed; inset: 0; background: rgba(0, 0, 0, 0.35);
    display: none; align-items: center; justify-content: center; padding: 3vh 16px;
    z-index: 50;
  }
  .modal-overlay.open { display: flex; }
  /* Aide et assistant s'ouvrent DEPUIS les Reglages : declares avant lui dans
     le document, a z-index egal ils passaient dessous et paraissaient morts. */
  #modal-aide, #modal-regles { z-index: 60; }
  @keyframes modalIn { from { opacity: 0; transform: scale(0.98); } to { opacity: 1; transform: scale(1); } }
  .modal {
    background: var(--surface); border: 1px solid var(--line); border-radius: 20px;
    max-width: 620px; width: 100%; max-height: 92dvh; overflow-y: auto; padding: 30px;
    position: relative; animation: modalIn 0.2s var(--ease);
    box-shadow: var(--shadow-lg);
  }
  .modal-close {
    position: absolute; top: 18px; right: 18px; width: 32px; height: 32px; border-radius: 50%;
    background: var(--surface-2); border: none; color: var(--muted); cursor: pointer;
    display: flex; align-items: center; justify-content: center; font-size: 14px;
    transition: background var(--dur) var(--ease), color var(--dur) var(--ease);
    z-index: 2;
  }
  .modal-close:hover { background: var(--line); color: var(--ink); }
  /* Le bouton fermer occupe 50px depuis le bord droit (32px de large a 18px du
     bord) : en reserver 34 laissait un titre long passer dessous. */
  .modal h2 { font-size: 21px; font-weight: 700; letter-spacing: -0.01em; margin: 0 0 6px; padding-right: 56px; }
  .modal h3 { font-size: 14px; font-weight: 600; margin: 22px 0 9px; color: var(--ink); }
  .modal-intro { color: var(--muted); font-size: 14px; line-height: 1.6; margin: 0 0 6px; }
  .modal-intro code, .prereq-files code {
    font-family: var(--mono); background: var(--surface-2); padding: 1px 6px; border-radius: 5px; font-size: 12px; color: var(--ink);
  }

  .prereq-list { display: flex; flex-direction: column; gap: 7px; margin: 15px 0; }
  .prereq-item {
    display: flex; align-items: center; gap: 11px; font-size: 13px;
    padding: 10px 13px; border-radius: var(--r-sm);
    border: 1px solid transparent; color: var(--ink);
  }
  /* Ce qui est en place reste neutre, avec sa coche verte : seul ce qui manque prend un fond. */
  .prereq-item.ok, .prereq-item.libre { background: var(--surface-2); }
  .prereq-item.ko { background: var(--red-soft); border-color: var(--red-line); }
  .prereq-item.libre .dot { color: var(--muted); }
  .prereq-nom { flex: 1; }
  .prereq-nom small { display: block; margin-top: 2px; font-size: 12.5px; font-weight: 400; color: var(--muted); }
  .prereq-item .btn-secondary { background: var(--surface); }
  .prereq-item .dot {
    width: 22px; height: 22px; border-radius: 50%;
    display: flex; align-items: center; justify-content: center; flex-shrink: 0;
  }
  .prereq-item .dot i { font-size: 11px; }
  .prereq-item.ok .dot { background: var(--green); color: #fff; }
  .prereq-item.ko .dot { background: var(--red); color: #fff; }
  .prereq-item.ko { font-weight: 600; }
  .code-block { font-family: var(--mono); font-size: 13px; background: var(--ink); border-radius: var(--r-md); padding: 14px 16px; overflow-x: auto; color: #7EE2B8; }
  .prereq-files, .prereq-order { padding-left: 20px; color: var(--muted); font-size: 13px; line-height: 1.75; }
  .prereq-order em { color: var(--ink); font-style: normal; font-weight: 600; }

  /* ---- Réglages : grande fiche avec navigation latérale ---- */
  /* Plus large : les cartes se rangent alors en deux colonnes et l'onglet
     Plateformes passe de douze rangees a six, soit la moitie du defilement. */
  .modal.reglages {
    max-width: min(1340px, 94vw); padding: 0; display: flex; flex-direction: column; overflow: hidden;
    height: min(92dvh, 820px);
  }
  .reglages-tete { padding: 24px 30px 16px; border-bottom: 1px solid var(--line); flex-shrink: 0; }
  .reglages-corps { flex: 1; min-height: 0; display: flex; }
  .reglages-nav {
    width: 216px; flex-shrink: 0; border-right: 1px solid var(--line);
    padding: 16px 12px; display: flex; flex-direction: column; gap: 2px; overflow-y: auto;
    background: var(--bg);
  }
  .reglages-nav-btn {
    display: flex; align-items: center; gap: 10px; width: 100%; text-align: left;
    background: none; border: none; border-radius: var(--r-md);
    padding: 10px 12px; color: var(--muted); font-family: var(--sans);
    font-weight: 500; font-size: 13px; cursor: pointer;
    transition: background var(--dur) var(--ease), color var(--dur) var(--ease);
  }
  .reglages-nav-btn .tab-icon { font-size: 14px; width: 20px; text-align: center; color: var(--muted-2); transition: color var(--dur) var(--ease); }
  .reglages-nav-btn:hover { color: var(--ink); background: var(--surface-2); }
  .reglages-nav-btn.active { color: var(--accent-fg); background: var(--accent-soft); font-weight: 600; }
  .reglages-nav-btn.active .tab-icon { color: var(--accent-fg); }
  .reglages-contenu { flex: 1; min-width: 0; overflow-y: auto; padding: 22px 28px 26px; }
  .reglages-pied {
    flex-shrink: 0; display: flex; align-items: center; justify-content: flex-end; gap: 14px;
    padding: 14px 28px; border-top: 1px solid var(--line); background: var(--bg);
  }
  #btn-abandonner, .a-garder #btn-suite-guide, #btn-suite-guide[hidden] { display: none; }
  .a-garder #btn-abandonner { display: inline-flex; }
  @media (max-width: 780px) {
    .modal.reglages { height: 94dvh; }
    .reglages-corps { flex-direction: column; }
    .reglages-nav {
      width: 100%; flex-direction: row; overflow-x: auto; overflow-y: hidden;
      border-right: none; border-bottom: 1px solid var(--line); padding: 10px 12px;
    }
    .reglages-nav-btn { white-space: nowrap; width: auto; }
  }

  /* Deux colonnes de cartes : une liste unique de 12 sections pleine largeur
     obligeait a derouler pour savoir ce qui existe, et etirait chaque champ sur
     900 px pour y saisir une URL. */
  .config-panel { display: none; }
  .config-panel.active {
    display: grid; animation: panelFade 0.25s var(--ease);
    /* Deux colonnes larges plutot que trois etroites : a 325 px, un libelle
       comme « Note minimum pour postuler » se cassait
       sur trois lignes et la carte devenait illisible. */
    grid-template-columns: repeat(auto-fit, minmax(440px, 1fr));
    gap: 14px; align-items: start;
  }
  /* Les cartes d'introduction et les grands editeurs gardent la largeur pleine. */
  .config-panel .config-section.info,
  .config-panel .config-section[data-large] { grid-column: 1 / -1; }
  /* La carte choisie prend toute la largeur : elle est seule a l'ecran.
     Vaut pour les quatre onglets, qui suivent tous le meme principe : une
     rangee de pastilles en haut, une seule carte ouverte en dessous. */
  .config-panel .config-section[data-pf]:not([hidden]) { grid-column: 1 / -1; }
  /* .config-section pose display:flex, qui l'emporte sur la regle navigateur
     de [hidden] : sans cette ligne, masquer une carte ne la masque pas. */
  .config-panel .config-section[hidden] { display: none; }
  .config-panel .pf-choix { grid-column: 1 / -1; }
  /* La case « Afficher les mots de passe » suit la carte ouverte, pas une
     demi-colonne vide a cote d'elle. Elle est aussi un <label>, donc soumise a
     la regle qui empile les libelles au-dessus des champs : on la remet en
     ligne, case puis texte, cales a gauche. */
  .config-panel label.voir-mdp {
    grid-column: 1 / -1; flex-direction: row; align-items: center; justify-self: start;
  }
  @keyframes panelFade { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: translateY(0); } }

  .config-panel label { display: flex; flex-direction: column; gap: 7px; font-size: 13px; color: var(--ink); font-weight: 600; }
  .config-panel input, .config-panel textarea {
    background: var(--surface); border: 1px solid var(--line-strong); color: var(--ink);
    padding: 10px 13px; border-radius: var(--r-md); font-family: var(--sans); font-size: 13.5px; width: 100%;
    font-weight: 400; transition: border-color var(--dur) var(--ease), box-shadow var(--dur) var(--ease);
  }
  .config-panel input:focus, .config-panel textarea:focus { outline: none; border-color: var(--accent); box-shadow: var(--halo); }
  .config-grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 13px 16px; }
  @media (max-width: 680px) { .config-grid2 { grid-template-columns: 1fr; } }

  .config-section {
    border: 1px solid var(--line); border-radius: 15px; padding: 16px 17px;
    display: flex; flex-direction: column; gap: 12px; background: var(--surface);
    transition: border-color var(--dur) var(--ease);
    /* La carte se mesure elle-meme : dans une colonne etroite, ses deux champs
       cote a cote repassent l'un sous l'autre au lieu d'ecraser les libelles. */
    container-type: inline-size;
  }
  @container (max-width: 430px) {
    .config-grid2 { grid-template-columns: 1fr; }
  }
  .config-section:focus-within { border-color: var(--line-strong); }
  .config-section.info { border-color: var(--accent-line); background: var(--accent-soft); }
  details.config-section { display: block; }
  details.config-section > summary, .cles-secours > summary { cursor: pointer; display: list-item; }
  details.config-section[open] > * + * { margin-top: 12px; }
  .cles-secours > summary { font-size: 13px; font-weight: 600; color: var(--accent-fg); padding: 4px 0; }
  .cles-secours[open] > * + * { margin-top: 10px; }
  /* Une seule ligne de titre : le nom, a quoi il sert, son etat. Autoriser le
     retour a la ligne renvoyait la pastille d'etat seule sous le titre. */
  .config-section-title {
    font-size: 14px; font-weight: 600; color: var(--ink);
    display: flex; align-items: center; gap: 8px; flex-wrap: nowrap; line-height: 1.3;
  }

  /* Chaque carte porte la couleur et le monogramme de sa plateforme, les memes
     que sur le tableau de bord : on cherche « la carte orange de FreeWork »
     au lieu de lire onze titres a la file. */
  /* Un fond tres legerement teinte, pas un bandeau colore sur le cote : la
     pastille suffit a identifier la plateforme, et la carte reste sobre. */
  .config-section[data-pf] { background: color-mix(in srgb, var(--hue, var(--accent)) 4%, var(--surface)); }
  .pf-pastille {
    width: 26px; height: 26px; border-radius: 8px; flex-shrink: 0;
    display: inline-flex; align-items: center; justify-content: center;
    font-size: 11px; font-weight: 700; letter-spacing: 0.01em;
    color: var(--hue-fort, var(--accent-fg));
    background: color-mix(in srgb, var(--hue, var(--accent)) 16%, #fff);
  }

  /* ---- Selecteur de plateforme : une carte a la fois ----
     Douze cartes empilees demandaient quatre ecrans de defilement pour savoir
     ce qui existe. Une rangee de pastilles, une carte affichee : on choisit,
     on remplit, la pastille passe au vert. */
  .pf-choix { display: flex; flex-wrap: wrap; gap: 8px; }
  .pf-chip {
    display: inline-flex; align-items: center; gap: 8px;
    padding: 6px 12px 6px 7px; border-radius: var(--r-pill);
    border: 1px solid var(--line); background: var(--surface);
    font-family: var(--sans); font-size: 12.5px; font-weight: 500; color: var(--ink);
    cursor: pointer; transition: border-color var(--dur) var(--ease), background var(--dur) var(--ease);
  }
  .pf-chip:hover { border-color: var(--line-strong); background: var(--surface-2); }
  .pf-chip.active {
    border-color: var(--hue-fort, var(--accent));
    background: color-mix(in srgb, var(--hue, var(--accent)) 12%, #fff);
    font-weight: 600;
  }
  .pf-chip .pf-pastille { width: 22px; height: 22px; border-radius: 7px; font-size: 10px; }
  .pf-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--line-strong); flex-shrink: 0; }
  .pf-dot.ok { background: var(--green); }
  .pf-dot.todo { background: var(--amber); }

  /* Les trois recherches d'une plateforme, empilees et clairement hierarchisees. */
  .urls-recherche { display: flex; flex-direction: column; gap: 10px; }
  .oblig, .facult {
    margin-left: 8px; font-size: 10.5px; font-weight: 600; letter-spacing: 0.02em;
    border-radius: 6px; padding: 2px 7px; vertical-align: middle;
  }
  .oblig { color: var(--accent-fg); background: var(--accent-soft); }
  .facult { color: var(--muted); background: var(--surface-2); }

  /* ── Le CV envoyé : le tien, ou un CV écrit pour l'annonce ──
     Un interrupteur plutôt qu'une case à cocher : le réglage a deux états qui
     se valent, aucun n'est « l'exception ». On lit dans quel mode on est sans
     avoir à comprendre ce que « coché » voudrait dire. */
  .cv-envoi {
    margin-top: 14px; padding: 12px 14px; border-radius: var(--r-sm);
    border: 1px solid var(--line); background: var(--surface-2);
  }
  /* Portee sur .config-panel : sans cela, la regle generique
     « .config-panel label { flex-direction: column } » l'emporte et empile
     l'interrupteur au-dessus de son texte. */
  .config-panel label.cv-bascule {
    display: flex; flex-direction: row; align-items: flex-start; gap: 11px;
    cursor: pointer; margin: 0;
  }
  .cv-bascule input { position: absolute; opacity: 0; width: 0; height: 0; }
  .cv-piste {
    flex-shrink: 0; width: 40px; height: 23px; border-radius: var(--r-pill);
    background: var(--line-strong); position: relative; margin-top: 1px;
    transition: background var(--dur) var(--ease);
  }
  .cv-piste::after {
    content: ''; position: absolute; top: 2.5px; left: 2.5px; width: 18px; height: 18px;
    border-radius: 50%; background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,.28);
    transition: transform var(--dur) var(--ease);
  }
  .cv-bascule input:checked + .cv-piste { background: var(--accent); }
  .cv-bascule input:checked + .cv-piste::after { transform: translateX(17px); }
  .cv-bascule input:focus-visible + .cv-piste { outline: 2px solid var(--accent); outline-offset: 2px; }
  .cv-bascule-txt { font-size: 13px; font-weight: 600; color: var(--ink); line-height: 1.4; }
  .cv-bascule-txt i {
    display: block; margin-top: 3px; font-style: normal;
    font-size: 12px; font-weight: 400; color: var(--muted); line-height: 1.5;
  }
  /* Le choix du modèle n'a de sens qu'une fois l'interrupteur allumé. */
  .config-panel label.cv-modele {
    display: none; margin: 12px 0 0; gap: 0;
    font-size: 12.5px; font-weight: 600; color: var(--ink);
  }
  .cv-envoi:has(input:checked) label.cv-modele { display: block; }
  .cv-modele select {
    display: block; width: 100%; margin-top: 6px; padding: 9px 11px;
    border: 1px solid var(--line-strong); border-radius: var(--r-sm);
    background: var(--surface); font-family: var(--sans); font-size: 13px; color: var(--ink);
  }

  /* ---- Choix du CV au lancement ---- */
  .modal.choix-cv { max-width: 860px; }
  .choix-cv-corps { display: grid; grid-template-columns: minmax(0, 1fr) 340px; gap: 26px; margin-top: 18px; }
  .choix-cv fieldset { border: 0; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
  .choix-cv legend { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .choix-carte {
    display: flex; gap: 12px; align-items: flex-start; padding: 15px 16px; cursor: pointer;
    border: 1px solid var(--line-strong); border-radius: var(--r-md); background: var(--surface);
    transition: border-color var(--dur) var(--ease), background var(--dur) var(--ease);
  }
  .choix-carte:hover { background: var(--surface-2); }
  .choix-carte:has(input:checked) { border-color: var(--accent); background: var(--accent-soft); }
  .choix-carte:has(input:focus-visible) { outline: 2px solid var(--accent); outline-offset: 2px; }
  .choix-carte input { accent-color: var(--accent); width: 17px; height: 17px; margin: 2px 0 0; flex-shrink: 0; }
  .choix-carte b { display: block; font-size: 14.5px; font-weight: 600; }
  .choix-carte span { display: block; font-size: 13px; line-height: 1.5; color: var(--muted); margin-top: 3px; overflow-wrap: anywhere; }
  .choix-modele { margin-top: 14px; }
  .choix-modele[hidden] { display: none; }
  .choix-modele label { font-size: 13px; font-weight: 600; }
  .choix-modele select {
    display: block; width: 100%; margin-top: 6px; padding: 10px 12px; font: inherit; font-size: 13.5px; font-weight: 400;
    border: 1px solid var(--line-strong); border-radius: var(--r-sm); background: var(--surface); color: var(--ink);
  }
  .choix-lien { background: none; border: 0; padding: 0; margin-top: 11px; color: var(--accent-fg); font: inherit; font-size: 13px; cursor: pointer; }
  .choix-lien:hover { text-decoration: underline; }
  .choix-lien:disabled { color: var(--muted); cursor: wait; text-decoration: none; }
  .choix-feuille {
    position: relative; width: 340px; height: 481px; overflow: hidden; background: #fff;
    border: 1px solid var(--line); border-radius: var(--r-sm); box-shadow: var(--shadow-sm);
  }
  .choix-feuille iframe { border: 0; position: absolute; inset: 0; width: 100%; height: 100%; }
  /* 794 x 1123 px = une feuille A4, ramenee a la largeur du cadre. */
  .choix-feuille iframe.a4 { width: 794px; height: 1123px; transform: scale(.4282); transform-origin: top left; }
  .choix-attente {
    position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; text-align: center;
    padding: 24px; font-size: 13px; line-height: 1.5; color: var(--muted); background: var(--surface-2);
  }
  .choix-attente[hidden] { display: none; }
  .choix-legende { font-size: 12px; line-height: 1.45; color: var(--muted); margin: 9px 0 0; min-height: 34px; }
  .prereq-plus > summary { margin-top: 10px; cursor: pointer; font-size: 13.5px; font-weight: 600; color: var(--accent-fg); }
  .choix-pied { display: flex; justify-content: flex-end; gap: 10px; margin-top: 20px; }
  .choix-pied button { border: 0; border-radius: var(--r-pill); padding: 10px 20px; font: inherit; font-size: 14px; font-weight: 500; cursor: pointer; }
  .choix-pied .secondaire { background: var(--surface-2); color: var(--ink); }
  .choix-pied .principal { background: var(--accent); color: #fff; }
  .choix-pied .principal:hover { background: var(--accent-hover); }
  @media (max-width: 800px) {
    .choix-cv-corps { grid-template-columns: minmax(0, 1fr); }
    .choix-feuille { margin: 0 auto; }
  }

  @media (max-width: 440px) { .choix-feuille { zoom: .85; } }

  /* Etat d'une carte et compteur d'onglet : le coup d'oeil qui dit ou il reste
     du travail, sans avoir a ouvrir chaque page. */
  .section-etat {
    margin-left: auto; font-size: 11px; font-weight: 600; white-space: nowrap;
    border-radius: var(--r-pill); padding: 3px 9px;
  }
  .section-etat.ok { background: var(--green-soft); color: var(--green-fg); }
  .section-etat.todo { background: var(--amber-soft); color: var(--amber-fg); }
  .section-etat.opt { background: var(--surface-2); color: var(--muted); }
  .nav-etat {
    margin-left: auto; min-width: 19px; height: 19px; padding: 0 5px;
    display: inline-flex; align-items: center; justify-content: center;
    border-radius: var(--r-pill); font-size: 11px; font-weight: 700;
  }
  .nav-etat.todo { background: var(--amber-soft); color: var(--amber-fg); }
  .nav-etat.ok { background: var(--green-soft); color: var(--green-fg); }

  /* Aide sous un champ : dit exactement ce qu'on attend */
  /* Toujours visible : la faire apparaitre au survol faisait bouger toute la
     grille des que la souris traversait la fenetre. Rien ne doit changer de
     taille sous le curseur. */
  .aide {
    display: block; font-size: 12px; color: var(--muted); font-weight: 400;
    line-height: 1.5; margin-top: 5px;
  }
  .aide code {
    font-family: var(--mono); font-size: 11px; background: var(--surface-2);
    padding: 1px 5px; border-radius: 4px; color: var(--ink);
  }
  .aide a { color: var(--accent-fg); text-decoration: none; }
  .aide a:hover { text-decoration: underline; }
  .config-desc { font-size: 12.5px; color: var(--muted); line-height: 1.55; margin: 0; }
  .config-desc a, .config-hint a { color: var(--accent-fg); text-decoration: none; }
  .config-desc a:hover, .config-hint a:hover { text-decoration: underline; }
  .config-desc strong { color: var(--ink); font-weight: 600; }
  /* Rappel du compte a creer sur le site, en tete de chaque carte
     plateforme : la candidature part avec le CV et le profil du site, pas
     seulement avec ce qui est regle ici. */
  .config-compte {
    display: flex; align-items: flex-start; gap: 9px;
    margin: 0 0 12px; padding: 9px 12px;
    background: var(--surface-2); border-radius: var(--r-sm);
    font-size: 12.5px; line-height: 1.45; color: var(--muted);
  }
  .config-compte i { color: var(--accent-fg); font-size: 13px; margin-top: 2px; flex-shrink: 0; }
  .config-compte strong { color: var(--ink); font-weight: 600; }

  .config-hint { font-size: 12px; color: var(--muted-2); margin: 0; line-height: 1.55; }
  .config-hint code { font-family: var(--mono); background: var(--surface-2); padding: 1px 5px; border-radius: 4px; }

  .badge-usage {
    display: inline-flex; align-items: center; gap: 5px;
    font-size: 10.5px; letter-spacing: 0.02em; font-weight: 600;
    color: var(--green-fg); background: var(--green-soft);
    border-radius: 6px; padding: 3px 8px;
    /* Se laisse retrecir plutot que de renvoyer la pastille d'etat a la ligne
       suivante : le titre et son etat restent sur la meme ligne. */
    min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .badge-requis {
    font-size: 10.5px; letter-spacing: 0.02em; font-weight: 600;
    color: var(--amber-fg); background: var(--amber-soft);
    border-radius: 6px; padding: 3px 8px;
  }
  /* Pendant sobre de « Requis » : dit qu'on peut passer son chemin, et reste
     affiche meme quand la carte est remplie. */
  .badge-facultatif {
    font-size: 10.5px; letter-spacing: 0.02em; font-weight: 600; white-space: nowrap;
    color: var(--muted); background: var(--surface-2);
    border-radius: 6px; padding: 3px 8px;
  }
  .voir-mdp { display: flex; align-items: center; gap: 7px; font-size: 12px; color: var(--muted); font-weight: 500; cursor: pointer; user-select: none; }
  .voir-mdp input { width: auto; accent-color: var(--accent); }

  .dropzone {
    border: 1.5px dashed var(--line-strong); border-radius: 15px; padding: 24px 18px; text-align: center;
    cursor: pointer; background: var(--bg);
    transition: border-color var(--dur) var(--ease), background var(--dur) var(--ease);
    display: flex; flex-direction: column; align-items: center; gap: 8px;
  }
  .dropzone:hover { border-color: var(--accent); background: var(--accent-soft); }
  .dropzone.dragover { border-color: var(--accent); background: var(--accent-soft); }
  .dropzone-icon { color: var(--muted-2); transition: color var(--dur) var(--ease); }
  .dropzone:hover .dropzone-icon { color: var(--accent); }
  .dropzone-text { font-size: 13px; color: var(--muted); }
  .dropzone-link { color: var(--accent); font-weight: 600; }
  .dropzone-current { font-family: var(--mono); font-size: 12px; color: var(--green-fg); min-height: 15px; }

  .regles-textarea { min-height: 170px; font-family: var(--mono) !important; font-size: 12px !important; line-height: 1.6; resize: vertical; }

  .csv-cols { display: flex; flex-wrap: wrap; gap: 6px; }
  .csv-cols code { font-family: var(--mono); font-size: 11px; background: var(--surface-2); padding: 3px 8px; border-radius: 6px; color: var(--muted); }

  .fichier-actions { display: flex; align-items: center; justify-content: flex-end; gap: 13px; flex-wrap: wrap; }
  .fichier-status, .config-status { font-size: 13px; color: var(--green-fg); }
  .fichier-status.ko, .config-status.ko { color: var(--red-fg); }
  .config-status.attn { color: var(--amber-fg); }
  .config-status { flex: 1; min-width: 0; line-height: 1.4; }
  .btn-secondary {
    background: var(--surface-2); color: var(--ink); border: none; border-radius: var(--r-pill);
    padding: 9px 16px; font-weight: 500; font-size: 13px; cursor: pointer;
    transition: background var(--dur) var(--ease), transform 100ms ease-out;
    font-family: var(--sans);
  }
  .btn-secondary:hover { background: var(--line); }

  /* Action principale du bloc Regles : doit se voir immediatement */
  .btn-enregistrer {
    display: inline-flex; align-items: center; gap: 8px;
    background: var(--accent); color: #fff; border: none; border-radius: var(--r-pill);
    padding: 11px 20px; font-weight: 700; font-size: 13.5px; cursor: pointer;
    font-family: var(--sans); letter-spacing: 0.01em;
    box-shadow: var(--shadow-sm);
    transition: filter var(--dur) var(--ease), transform 120ms ease-out, box-shadow var(--dur) var(--ease);
  }
  .btn-enregistrer i { font-size: 12px; }
  .btn-enregistrer:hover {
    filter: brightness(1.07); transform: translateY(-1px);
    box-shadow: var(--shadow-md);
  }
  .btn-enregistrer:active { transform: scale(.97); }
  .btn-secondary:active { transform: scale(.97); }
  .btn-primary {
    background: var(--accent); color: #fff; border: none; border-radius: var(--r-pill);
    padding: 11px 24px; font-weight: 600; font-size: 14px; cursor: pointer;
    transition: background var(--dur) var(--ease), transform 100ms ease-out;
    font-family: var(--sans);
  }
  .btn-primary:hover { background: var(--accent-hover); }
  .btn-primary:active { transform: scale(.97); }

  /* Surfaces du navigateur aux couleurs d'APOST plutot qu'aux reglages par defaut. */
  ::selection { background: var(--accent-soft); color: var(--ink); }
  input, textarea { caret-color: var(--accent); }
  html { scrollbar-color: var(--line-strong) transparent; scrollbar-width: thin; }
  ::-webkit-scrollbar { width: 9px; height: 9px; }
  ::-webkit-scrollbar-track { background: transparent; }
  ::-webkit-scrollbar-thumb { background: var(--line-strong); border-radius: 5px; }
  ::-webkit-scrollbar-thumb:hover { background: var(--muted-2); }

  /* ══════════ Accueil « Bureau de poste » ══════════ */
  /* La colonne centrale defile pour son compte si l'ecran est court : le rail,
     lui, ne bouge jamais. */
  .content { height: 100dvh; overflow-y: auto; }
  main { flex: none; gap: 0; padding: 18px clamp(16px, 2.4vw, 32px) 20px; max-width: 1480px; }
  .topbar { background: var(--bg); border-bottom: none; padding-bottom: 0; padding-top: 18px; position: static; }
  .rail-manuel { background: none; border: none; padding: 0; }
  .manuel-tete { padding: 0 10px; }
  .manuel-tete h2 { font-size: 13px; letter-spacing: 0; text-transform: none; font-weight: 700; color: var(--ink); }
  .manuel-nb { background: var(--ink); color: #fff; }
  .manuel-vue { border: none; border-radius: 8px; }
  .manuel-score { background: var(--jaune-soft); color: var(--ink); }
  .side-donate { padding: 12px 0 0; }

  /* ---- Le pli : une enveloppe par avion, timbree, obliteree ---- */
  .pli {
    position: relative; display: flex; align-items: stretch; justify-content: space-between; gap: 24px;
    border: 9px solid transparent; border-radius: 18px;
    background: linear-gradient(var(--surface), var(--surface)) padding-box, var(--avion) border-box;
    box-shadow: var(--shadow-md); min-height: 196px;
  }
  .pli-txt { padding: 22px 0 20px clamp(18px, 2.2vw, 32px); display: flex; flex-direction: column; justify-content: center; min-width: 0; }
  .pli h1 { margin: 0; font-size: clamp(27px, 2.7vw, 50px); }
  .pli-sous { margin: 8px 0 0; font-size: 16px; color: var(--muted); }
  .pli-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 14px; margin-top: 18px; }
  .btn-suite {
    display: inline-flex; align-items: center; min-height: 44px; padding: 0 22px; border-radius: 980px;
    background: var(--accent); color: #fff; font-weight: 600; font-size: 15px; text-decoration: none;
    transition: background var(--dur) var(--ease), transform 100ms ease-out;
  }
  .btn-suite[hidden] { display: none; }
  .btn-suite:hover { background: var(--accent-hover); }
  .btn-suite:active { transform: scale(.98); }
  .pli-info {
    display: inline-flex; align-items: center; gap: 8px; min-height: 36px; padding: 0 8px; border: none; border-radius: 6px;
    background: none; color: var(--muted); font: 500 13.5px/1.3 var(--sans); text-align: left; cursor: pointer;
  }
  a.pli-info { text-decoration: none; }
  .avis { position: fixed; z-index: 60; left: 50%; bottom: 20px; transform: translateX(-50%); display: flex; align-items: center; gap: 14px; max-width: min(620px, calc(100vw - 32px)); padding: 12px 18px; border-radius: 12px; background: var(--ink); color: #fff; font-size: 14px; line-height: 1.4; box-shadow: var(--shadow-lg); }
  .avis:empty { display: none; }
  .avis button { border: none; background: none; padding: 6px; color: #8EC5FF; font: inherit; font-weight: 600; cursor: pointer; white-space: nowrap; }
  .pli-info:hover { color: var(--ink); background: var(--surface-2); }
  .etat-dot { width: 9px; height: 9px; border-radius: 50%; flex-shrink: 0; background: var(--line-strong); }
  .etat-dot.ok { background: var(--green); }
  .etat-dot.ko { background: var(--red); }

  .affranchi { position: relative; flex: 0 0 350px; align-self: stretch; }
  .affranchi .ombre { position: absolute; right: 18px; top: 14px; filter: drop-shadow(0 2px 3px rgba(21,22,58,.22)); }
  .affranchi .timbre { --d: 5px; width: 118px; height: 144px; padding: 13px; display: block; }
  .affranchi .timbre svg { display: block; width: 100%; height: 100%; }
  .cachet { position: absolute; right: 116px; top: 24px; width: 236px; height: 140px; color: var(--accent); opacity: 0; mix-blend-mode: multiply; transform: rotate(-9deg); pointer-events: none; }
  .cachet.pose { opacity: .88; animation: frappe .5s cubic-bezier(.16,1,.3,1) .35s backwards; }
  @keyframes frappe { 0% { opacity: 0; transform: rotate(-3deg) scale(1.7); filter: blur(3px); } 55% { opacity: 1; transform: rotate(-10deg) scale(.96); filter: none; } 100% { opacity: .88; transform: rotate(-9deg) scale(1); } }
  html.no-entrance .cachet.pose { animation: none; }
  .cachet text { font-family: var(--sans); font-weight: 700; fill: currentColor; }

  /* ---- Le registre des plateformes ---- */
  .groupe-tete { display: flex; align-items: baseline; gap: 12px; margin: 24px 2px 10px; min-width: 0; }
  .groupe-tete h2 { margin: 0; font-size: 19px; color: var(--ink); white-space: nowrap; }
  /* Une cause de panne tient sur deux lignes : elle monte dans la marge au lieu
     de pousser les tuiles sous le curseur. */
  .groupe-sub { font-size: 13.5px; color: var(--muted); min-width: 0; line-height: 1.35; height: 1.35em; display: flex; align-items: flex-end; align-self: flex-end; margin-bottom: 2px; }
  @media (max-width: 860px) { .groupe-sub { height: auto; } }
  .recherche-vide { margin: 24px 2px; color: var(--muted); }
  .recherche-vide button { border: none; background: none; padding: 4px; color: var(--accent-fg); font: inherit; font-weight: 600; cursor: pointer; text-decoration: underline; }
  .tuiles {
    display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px;
  }
  .tuile {
    display: grid; grid-template-columns: 38px minmax(0, 1fr) auto; align-items: center; gap: 0 12px;
    padding: 11px 12px 11px 14px; min-height: 66px; background: var(--surface); border: 1px solid var(--line); border-radius: 14px; box-shadow: var(--shadow-sm);
    transition: border-color var(--dur) var(--ease), box-shadow var(--dur) var(--ease);
  }
  .tuile:hover, .tuile:focus-within { border-color: color-mix(in srgb, var(--hue, var(--accent)) 60%, #fff); box-shadow: var(--shadow-md); }
  .mono-badge.timbre { width: 38px; height: 42px; display: grid; place-items: center; font-weight: 750; font-size: 14px; background: color-mix(in srgb, var(--hue, var(--accent)) 24%, #fff); color: var(--hue-fort, var(--accent-fg)); }
  .tuile h3 { margin: 0; font-size: 15px; font-weight: 700; line-height: 1.2; color: var(--ink); }
  .tuile > p { display: none; margin: 0; }
  .tuile-etat { display: inline-flex; align-items: center; gap: 6px; margin-top: 3px; padding: 0; font-size: 12.5px; color: var(--muted); max-width: 100%; }
  .tuile-etat .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--line-strong); flex-shrink: 0; }
  /* L'heure programmee prend la place de la date, qui reste dans l'infobulle. */
  @media (max-width: 1800px) { .tuile:has(.btn-planif.actif) .tuile-quand { display: none; } }
  .tuile-etat.ok .dot { background: var(--green); }
  .tuile-etat.encours .dot { background: var(--accent); }
  .tuile-etat.interrompu .dot { background: var(--amber); }
  .tuile-etat.panne { color: var(--red-fg); font-weight: 600; }
  .tuile-etat.panne .dot { background: var(--red); }
  .tuile-etat.manque { color: var(--amber-fg); font-weight: 600; cursor: pointer; text-decoration: underline; }
  .tuile-etat.manque .dot { background: var(--amber); }
  .tuile-pied { display: flex; align-items: center; gap: 4px; }
  .btn-lancer, .btn-planif {
    display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 34px; border-radius: 7px; cursor: pointer;
    font-family: var(--sans); font-size: 13.5px; font-weight: 700;
    transition: background var(--dur) var(--ease), color var(--dur) var(--ease), transform 100ms ease-out;
  }
  .btn-lancer { padding: 0 13px; background: var(--accent-soft); color: var(--accent-fg); border: none; border-radius: 980px; }
  .btn-lancer:hover, .tuile:hover .btn-lancer, .btn-lancer:focus-visible { background: var(--accent); color: #fff; }
  .btn-lancer:active { transform: scale(.96); }
  .btn-lancer:disabled { opacity: .6; cursor: wait; }
  .btn-planif { min-width: 34px; padding: 0 8px; background: none; border: none; color: var(--muted-2); }
  .btn-planif i { font-size: 15px; }
  .btn-planif:hover { background: rgba(21,22,58,.08); color: var(--ink); }
  .btn-planif.actif { color: var(--accent-fg); background: var(--accent-soft); }
  .planif-heure:empty { display: none; }
  .tuile.bientot .mono-badge.timbre { background: var(--line); }
  .tuile.bientot, .tuile.bientot:hover { box-shadow: none; border-color: var(--line); background: none; }
  .tuile.bientot h3 { color: var(--muted); }
  .footer { padding-top: 14px !important; font-size: 13px !important; text-align: left !important; padding-left: 2px !important; }

  @media (min-height: 980px) and (min-width: 1200px) {
    .pli { min-height: 250px; } .pli-txt { padding-left: 40px; }
    .guide-banniere:not([hidden]) ~ .pli { min-height: 208px; }
    .affranchi .timbre { width: 142px; height: 174px; } .cachet { width: 270px; height: 160px; right: 142px; top: 32px; }
    .groupe-tete { margin-top: 32px; margin-bottom: 14px; }
    .guide-banniere:not([hidden]) ~ .groupe-tete { margin-top: 26px; }
    .tuile { min-height: 86px; padding-left: 18px; padding-right: 16px; }
    .tuile h3 { font-size: 16.5px; } .tuile-etat { font-size: 13.5px; }
    .mono-badge.timbre { width: 44px; height: 50px; } .tuile { grid-template-columns: 44px minmax(0, 1fr) auto; }
    .btn-lancer, .btn-planif { height: 40px; }
  }
  @media (max-width: 1120px) { .tuiles { grid-template-columns: repeat(2, minmax(0, 1fr)); } .affranchi { flex-basis: 240px; } .cachet { right: 96px; } }
  /* Fenêtre étroite : le cachet passait sur les boutons. */
  @media (min-width: 641px) and (max-width: 940px) { .cachet { width: 150px; height: 90px; } }
  .tuile-etat, .tuile-etat span { white-space: nowrap; }
  @media (max-height: 900px) {
    main { padding-top: 14px; }
    .pli { min-height: 172px; }
    .pli-txt { padding-top: 14px; padding-bottom: 12px; }
    .pli-actions { margin-top: 12px; }
    .affranchi .timbre { width: 104px; height: 128px; }
    .cachet { top: 14px; }
    .groupe-tete { margin: 16px 2px 8px; }
    .tuile { min-height: 58px; padding-top: 7px; padding-bottom: 7px; }
    .footer { display: none; }
  }
  /* Ecran court (portable a 125 %) : l'accueil tient sans defiler, et le bouton
     principal d'une fenetre ne passe plus sous le bord. */
  @media (max-height: 790px) and (min-width: 861px) {
    .topbar { padding-top: 12px; }
    main { padding-top: 12px; padding-bottom: 6px; }
    .pli { min-height: 164px; }
    .groupe-tete { margin: 10px 2px 5px; }
    .tuiles { gap: 8px; }
    .tuile { min-height: 52px; padding-top: 4px; padding-bottom: 4px; }
    .modal { padding: 22px 28px; }
    .planif-avert { margin: 12px 0 14px; padding: 10px 14px; }
    .planif-champ { margin-bottom: 12px; }
    .planif-actions { margin-top: 10px; }
    .choix-cv-corps { margin-top: 12px; }
    .choix-pied { margin-top: 8px; }
  }
  /* Guide affiche : une rangee de plus au-dessus de l'enveloppe, le reste se serre. */
  @media (max-height: 1100px) and (min-width: 861px) {
    .guide-banniere { padding: 11px 18px; margin-bottom: 12px; }
    .guide-b-jauge { display: none; }
  }
  @media (max-height: 979px) and (min-width: 861px) {
    .guide-banniere:not([hidden]) ~ .pli { min-height: 164px; }
    .guide-banniere:not([hidden]) ~ .pli .pli-txt { padding-top: 8px; padding-bottom: 8px; }
    .guide-banniere:not([hidden]) ~ .pli .pli-sous { margin-top: 4px; }
    .guide-banniere:not([hidden]) ~ .pli .pli-actions { margin-top: 8px; row-gap: 4px; }
    .guide-banniere:not([hidden]) ~ .groupe-tete { margin: 8px 2px 4px; }
  }
  @media (max-height: 900px) and (min-width: 861px) {
    .guide-banniere:not([hidden]) ~ .tuiles .tuile { min-height: 48px; padding-top: 3px; padding-bottom: 3px; }
  }
  /* A 1280 px, « La Sécu Recrute » passait sur deux lignes. */
  @media (min-width: 1121px) and (max-width: 1340px) { .tuile { padding-left: 11px; padding-right: 10px; column-gap: 9px; } .tuile h3 { font-size: 14px; } }
  /* Panneau profil ouvert sur un portable : le registre n'a plus que 870 px. */
  @media (min-width: 1481px) and (max-width: 1700px) {
    body.a-profil .pli h1 { font-size: 29px; }
    body.a-profil .affranchi { flex-basis: 320px; }
    @media (min-height: 980px) { body.a-profil .affranchi { flex-basis: 400px; } }
    body.a-profil .tuile { padding-left: 11px; padding-right: 10px; column-gap: 9px; }
    body.a-profil .tuile h3 { font-size: 14px; }
    body.a-profil .tuile-etat { font-size: 12px; }
    body.a-profil .btn-lancer { padding: 0 10px; }
    body.a-profil .btn-planif { min-width: 28px; padding: 0 5px; }
    body.a-profil .tuile-pied { gap: 2px; }
  }
  @media (max-width: 860px) {
    body { overflow: auto; }
    .shell { display: block; }
    .content { height: auto; overflow: visible; }
    .shell > .sidebar { border-bottom: none; }
    .shell .side-link { padding: 9px 11px; }
    .groupe-tete { flex-wrap: wrap; gap: 2px 12px; }
  }
  @media (max-width: 700px) {
    .tuiles { grid-template-columns: 1fr; }
    .tuile { padding-top: 13px; padding-bottom: 13px; }
    .tuile > p { display: block; grid-column: 2 / -1; margin-top: 7px; font-size: 13.5px; line-height: 1.4; color: var(--muted); }
    .btn-lancer, .btn-planif { height: 44px; }
    .affranchi { position: absolute; right: 0; top: 0; width: 100px; height: 110px; }
    .affranchi .ombre { right: 10px; top: 10px; }
    .affranchi .timbre { width: 62px; height: 76px; padding: 8px; --d: 3.5px; }
    .cachet { width: 130px; height: 78px; right: 64px; top: 14px; }
    .pli { min-height: 0; }
    .pli-txt { padding: 88px 18px 18px; }
    .pli h1 { font-size: 30px; }
  }
`;

// ============================================================
// JS : logique de l'UI (le fond animé Three.js a été retiré
// au profit du visuel statique généré, plus sobre et plus léger)
// ============================================================
// Numero de ce demarrage : la popup cafe revient a chaque lancement.
const LANCEMENT = Date.now();
const CV_MODELES_LISTE = require('../assets/ui/cv-modeles.js').CV_TEMPLATES;
const CV_PLATEFORMES = require('../config/cv-cible').PLATEFORMES;

const JS = `
// ---------- Compteur animé (life sur les KPIs) ----------
// Monte de 0 à la valeur cible avec un easeOutCubic. Respecte reduced-motion.
function animerNombre(el, cible) {
  if (!el) return;
  cible = Number(cible) || 0;
  const reduit = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // « 13 798 » plutot que « 13798 » : separateur de milliers a la francaise.
  const fr = function (n) { return Number(n).toLocaleString('fr-FR'); };
  if (reduit || cible <= 0) { el.textContent = fr(cible); return; }
  const duree = 900, t0 = performance.now();
  function tick(now) {
    const p = Math.min(1, (now - t0) / duree);
    const e = 1 - Math.pow(1 - p, 3);
    el.textContent = fr(Math.round(e * cible));
    if (p < 1) requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

// ---------- Donnees des tuiles ----------
// « besoins » liste les reglages sans lesquels le robot s'arretera des la
// premiere seconde. La tuile le dit avant le lancement plutot que de laisser
// l'utilisateur ouvrir un terminal pour y lire un message d'erreur.
const PLATEFORMES = [
  { id: 'freework', titre: 'FreeWork', mono: 'FW', hue: '#FF8A6B', hueFort: '#C94C2A', mode: 'auto',
    besoins: ['freework.email', 'freework.password', 'freework.jobsUrl'],
    desc: "Lit les offres, les note avec ton CV, et postule à celles qui collent." },
  { id: 'linkedin', titre: 'LinkedIn', mono: 'in', hue: '#6CA8FF', hueFort: '#0A66C2', mode: 'auto',
    besoins: ['linkedin.email', 'linkedin.password', 'linkedin.motsCles'],
    desc: "Candidature simplifiée, avec un plafond par jour qui protège ton compte." },
  { id: 'indeed', titre: 'Indeed', mono: 'id', hue: '#5B8DEF', hueFort: '#2557A7', mode: 'auto',
    besoins: ['indeed.jobsUrl'],
    desc: "Postule pour toi. Indeed <strong>peut</strong> demander un test anti-robot : le robot attend alors que tu le résolves." },
  { id: 'francetravail', titre: 'France Travail', mono: 'FT', hue: '#8A97FF', hueFort: '#4F5BD5', mode: 'auto',
    besoins: ['francetravail.identifiant', 'francetravail.password', 'francetravail.jobsUrl'],
    desc: "Se connecte à ton espace, lit le code par e-mail, postule avec une lettre." },
  { id: 'lasecu', titre: 'La Sécu Recrute', mono: 'LS', hue: '#FF7A9E', hueFort: '#D6336C', mode: 'auto',
    besoins: ['lasecu.jobsUrl'],
    desc: "Sécurité sociale. Postule si l'offre le permet, sinon la note pour toi." },
  { id: 'lehibou', titre: 'Le Hibou', mono: 'LH', hue: '#C9A2FF', hueFort: '#7C4DCC', mode: 'auto',
    besoins: ['linkedin.email', 'linkedin.password', 'lehibou.jobsUrl'],
    desc: "Missions freelance avec TJM. Lettre et questions écrites par l'IA." },
  { id: 'apec', titre: 'Apec', mono: 'Ap', hue: '#8E96D6', hueFort: '#232558', mode: 'auto',
    besoins: ['apec.identifiant', 'apec.password', 'apec.jobsUrl'],
    desc: "Offres cadres. Postule depuis l'Apec avec ton CV et un mot court." },
  { id: 'kicklox', titre: 'Kicklox', mono: 'Kx', hue: '#7DE0C4', hueFort: '#12836B', mode: 'auto',
    besoins: ['linkedin.email', 'linkedin.password', 'kicklox.jobsUrl'],
    desc: "Missions freelance et CDI. CV, tarif et message remplis par l'IA." },
  { id: 'hellowork', titre: 'HelloWork', mono: 'HW', hue: '#43D9A3', hueFort: '#0B855C', mode: 'auto',
    besoins: ['linkedin.email', 'linkedin.password', 'hellowork.jobsUrl'],
    desc: "Connexion via LinkedIn, ton CV et une lettre joints, puis candidature." },
  { id: 'lesjeudis', titre: 'Les Jeudis', mono: 'LJ', hue: '#9BC4FF', hueFort: '#1B4F9C', mode: 'auto',
    besoins: ['linkedin.email', 'linkedin.password', 'lesjeudis.jobsUrl'],
    desc: "Offres IT. Candidature rapide avec CV et lettre en PDF joints." },
  { id: 'meteojob', titre: 'Meteojob', mono: 'MJ', hue: '#FFB067', hueFort: '#B4530A', mode: 'auto',
    besoins: ['linkedin.email', 'linkedin.password', 'meteojob.jobsUrl'],
    desc: "Postule sur les offres « Candidature facile », message écrit pour l'annonce." },
  { id: 'freelancecom', titre: 'Freelance.com', mono: 'f.', hue: '#5AC8FA', hueFort: '#0B6FA4', mode: 'auto',
    besoins: ['freelancecom.email', 'freelancecom.password', 'freelancecom.jobsUrl'],
    desc: "Missions freelance. Postule avec ton tarif et ta date de disponibilité." },
  { id: 'wttj', titre: 'Welcome To The Jungle', mono: 'W.', hue: '#FFD166', hueFort: '#A16600', mode: 'veille',
    besoins: ['linkedin.email', 'linkedin.password'],
    desc: "Repère et note les offres, prépare la lettre. L'envoi reste à ta main." },
  { id: 'servicepublic', titre: 'Service public', mono: 'SP', hue: '#8AA9FF', hueFort: '#000091', mode: 'veille',
    besoins: ['servicepublic.jobsUrl'],
    desc: "Emploi public : note les offres, marque celles à candidater. Aucun compte." },
];

// ---------- Rendu des tuiles, groupees par usage ----------
function tuileHtml(p, i) {
  // Une plateforme annoncee mais pas encore automatisee : la tuile existe, dit
  // franchement qu'elle ne fait rien pour l'instant, et ne propose pas de
  // bouton qui echouerait.
  const etat = p.bientot
    ? '<span class="tuile-etat">Bientôt</span>'
    : '<span class="tuile-etat" data-etat="' + p.id + '"><span class="dot"></span><span>Vérification…</span></span>';
  const actions = p.bientot ? '' :
    '<button class="btn-planif" data-planif="' + p.id + '" title="Programmer un lancement automatique" aria-label="Programmer ' + p.titre + '">${ICON_CLOCK}<span class="planif-heure"></span></button>' +
    '<button class="btn-lancer" data-script="' + p.id + '" aria-label="Lancer ' + p.titre + '">Lancer</button>';
  return '<div class="tuile' + (p.bientot ? ' bientot' : '') + '" data-plateforme="' + p.id + '"' + (p.bientot ? '' : ' style="--hue:' + p.hue + ';--hue-fort:' + p.hueFort + '"') + '>' +
    '<div class="mono-badge timbre" aria-hidden="true">' + p.mono + '</div>' +
    '<div class="tuile-id"><h3>' + p.titre + '</h3>' + etat + '</div>' +
    '<div class="tuile-pied">' + actions + '</div>' +
    '<p>' + p.desc + '</p>' +
  '</div>';
}
const autos = PLATEFORMES.filter(function (p) { return p.mode === 'auto'; });
const veilles = PLATEFORMES.filter(function (p) { return p.mode !== 'auto'; });
document.getElementById('tuiles-auto').innerHTML = autos.map(tuileHtml).join('');
document.getElementById('tuiles-veille').innerHTML = veilles.map(function (p, i) { return tuileHtml(p, i + autos.length); }).join('');
// Le Joker n'a ni robot ni réglage : sa tuile ouvre la page /joker, où l'on
// navigue soi-même sur n'importe quel site et où l'IA remplit le formulaire.
document.getElementById('tuiles-veille').insertAdjacentHTML('beforeend',
  // Grise tant que le Joker est en phase de tests.
  '<div class="tuile bientot">' +
    '<div class="mono-badge timbre" aria-hidden="true">JK</div>' +
    '<div class="tuile-id"><h3>Joker</h3><span class="tuile-etat">En test</span></div>' +
    '<div class="tuile-pied"></div>' +
    '<p>N’importe quel autre site : il trouve l’offre, crée ton compte, remplit tout, et attend ton feu vert pour envoyer.</p>' +
  '</div>');
// Une ligne de registre dit le nom et l'etat. Ce que fait le robot se lit dans
// la legende du groupe, au survol ou au clavier, a une place qui ne bouge pas.
document.querySelectorAll('.tuiles').forEach(function (grille) {
  const legende = grille.previousElementSibling.querySelector('.groupe-sub');
  const defaut = legende.textContent;
  const montrer = function (e) {
    const t = e.target.closest('.tuile');
    if (!t) return;
    const etat = t.querySelector('.tuile-etat.panne, .tuile-etat.interrompu');
    legende.textContent = t.querySelector('h3').textContent + ' : ' + (etat ? etat.dataset.cause : t.querySelector('p').textContent);
  };
  const rendre = function () { legende.textContent = defaut; };
  grille.addEventListener('mouseover', montrer); grille.addEventListener('focusin', montrer);
  grille.addEventListener('mouseleave', rendre); grille.addEventListener('focusout', rendre);
});

// ---------- Etat de configuration de chaque plateforme ----------
// Un libelle par champ manquant, dans les mots des Reglages : « URL de
// recherche » et « Compte LinkedIn » se retrouvent tels quels a l'ecran
// d'a cote, ce qui evite d'avoir a deviner ou aller.
let _manques = {};   // plateforme -> [{ cle, nom }] encore a remplir, relu a chaque enregistrement
const LIBELLE_BESOIN = {
  'linkedin.motsCles': 'Métier à rechercher',
  'linkedin.email': 'Compte LinkedIn', 'linkedin.password': 'Compte LinkedIn',
  'freework.email': 'Compte FreeWork', 'freework.password': 'Compte FreeWork',
  'freelancecom.email': 'Compte Freelance.com', 'freelancecom.password': 'Compte Freelance.com',
  'francetravail.identifiant': 'Compte France Travail', 'francetravail.password': 'Compte France Travail',
  'kicklox.email': 'Compte Kicklox', 'kicklox.password': 'Compte Kicklox',
  'apec.identifiant': 'Compte Apec', 'apec.password': 'Compte Apec',
  'lesjeudis.email': 'Compte Les Jeudis', 'lesjeudis.password': 'Compte Les Jeudis',
  'meteojob.email': 'Compte Meteojob', 'meteojob.password': 'Compte Meteojob',
};
function ongletDuBesoin(cle) {
  return /\.(jobsUrl|motsCles)$/.test(cle) ? 'plateformes' : 'comptes';
}
// Un besoin « URL de recherche » est satisfait des qu'UNE des trois cases est
// remplie : n'importe laquelle suffit a lancer le robot, la n°1 n'a rien de
// special une fois enregistree.
function valeurRemplie(config, cle) {
  const p = cle.split('.');
  const cles = /\.jobsUrl$/.test(cle) ? [p[1], p[1] + '2', p[1] + '3'] : [p[1]];
  return cles.some(function (c) {
    const v = config[p[0]] && config[p[0]][c];
    return v !== undefined && v !== null && String(v).trim() !== '';
  });
}
// La pastille dit comment s'est passe le dernier passage, et quand.
const ETATS = { ancien: 'Lancé', ok: 'Réussi', panne: 'En panne', encours: 'En cours', interrompu: 'Interrompu' };
function jourCourt(iso) {
  const d = new Date(iso), n = new Date();
  if (isNaN(d)) return '';
  const ecart = Math.round((new Date(n.getFullYear(), n.getMonth(), n.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
  return ecart === 0 ? d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : ecart === 1 ? 'hier' : d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' });
}
// Un robot tourne dans sa propre fenetre : l'etat se relit au retour sur la page.
document.addEventListener('visibilitychange', function () { if (!document.hidden) majEtatsPlateformes(); });
async function majEtatsPlateformes() {
  const config = await fetch('/api/config').then(function (r) { return r.json(); }).catch(function () { return null; });
  if (!config) return;
  const lus = await fetch('/api/etats').then(function (r) { return r.json(); }).catch(function () { return {}; });
  const etats = lus.etats || {};
  _liens = lus.liens || {};
  const rempli = function (cle) { return valeurRemplie(config, cle); };
  _cleIA = ['mistral', 'groq', 'gemini', 'openrouter', 'zai', 'siliconflow'].some(function (n) { return rempli('ia.' + n + 'ApiKey'); });
  PLATEFORMES.forEach(function (p) {
    if (p.bientot) return;
    const badge = document.querySelector('[data-etat="' + p.id + '"]');
    if (!badge) return;
    // Un lien que le robot refusera (autre site, page sans filtre) compte comme manquant.
    const manquants = (p.besoins || []).filter(function (c) { return !rempli(c) || (_liens[p.id] && /\.jobsUrl$/.test(c)); });
    const texte = badge.querySelector('span:last-child');
    delete _manques[p.id];
    if (!manquants.length) {
      const e = etats[p.id];
      badge.className = 'tuile-etat ' + (e ? e.genre : 'jamais');
      texte.textContent = e ? ETATS[e.genre] : 'Jamais lancé';
      if (e && /^(ok|ancien)$/.test(e.genre)) texte.insertAdjacentHTML('beforeend', '<span class="tuile-quand"> · ' + jourCourt(e.quand) + '</span>');
      badge.title = e ? (e.genre === 'encours' ? '' : 'Dernier passage, ' + new Date(e.quand).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) + '. ') + e.detail : 'Les réglages sont prêts, il ne reste qu’à le lancer.';
      badge.dataset.cause = e ? e.detail : '';
      if (e && (e.genre === 'panne' || e.genre === 'interrompu')) return rendreCliquable(badge, function () { expliquerEtat(p, e); });
      badge.removeAttribute('role');
      badge.removeAttribute('tabindex');
      badge.onclick = null;
      badge.onkeydown = null;
      return;
    }
    const noms = [];
    manquants.forEach(function (c) {
      const n = LIBELLE_BESOIN[c] || (/\.jobsUrl$/.test(c) ? (_liens[p.id] ? 'Lien à corriger' : 'Lien de recherche') : c);
      if (noms.indexOf(n) < 0) noms.push(n);
    });
    _manques[p.id] = { cle: manquants[0], noms: noms };
    badge.className = 'tuile-etat manque';
    // Une tuile fait 230 px : « A renseigner : Compte LinkedIn » y finissait en
    // points de suspension. Le nom seul tient, la phrase entiere va dans
    // l'infobulle, et au-dela d'un manque on annonce le nombre.
    texte.textContent = noms.length === 1 ? noms[0] : noms.length + ' réglages à faire';
    badge.title = 'À renseigner dans les Réglages : ' + noms.join(', ') + (_liens[p.id] ? ' (' + _liens[p.id] + ')' : '');
    // onclick plutot qu'addEventListener : la fonction est rejouee apres
    // chaque enregistrement, et des ecouteurs empiles ouvriraient les
    // Reglages plusieurs fois d'affilee.
    const ouvrir = function () { allerAuManque(p.id, 'Pour utiliser ' + p.titre + ', '); };
    rendreCliquable(badge, ouvrir);
  });
  suivreRobots(Object.keys(etats).some(function (id) { return etats[id] && etats[id].genre === 'encours'; }));
}
function rendreCliquable(el, action) {
  el.setAttribute('role', 'button');
  el.setAttribute('tabindex', '0');
  el.onclick = action;
  el.onkeydown = function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); action(); } };
}
// La fenetre du robot ne cache pas toujours cette page : « visibilitychange » ne
// suffit pas. Tant qu'un robot tourne, l'etat se relit toutes les 15 secondes.
let _suivi = null, _suiviJusque = 0;
function suivreRobots(actif) {
  clearTimeout(_suivi);
  if (actif || Date.now() < _suiviJusque) _suivi = setTimeout(function () { if (document.hidden) suivreRobots(true); else majEtatsPlateformes(); }, 15000);
}
// Que s'est-il passe, et que faire : la cause etait dans une infobulle.
function expliquerEtat(p, e) {
  const connexion = /^Connexion/.test(e.detail);
  document.getElementById('aide-titre').textContent = p.titre + ' : ' + (e.genre === 'panne' ? 'le robot n’a pas pu travailler' : 'passage interrompu');
  document.getElementById('aide-contenu').innerHTML =
    '<p>' + echapper(e.detail) + '</p>' +
    '<p class="config-desc">Passage du ' + new Date(e.quand).toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' }) + '. ' +
    (e.genre === 'panne' ? 'Si cela recommence, le site a peut-être changé ses pages.' : 'Les offres déjà lues sont gardées : il reprendra les autres.') + '</p>' +
    '<div class="choix-pied">' + (connexion ? '<button type="button" class="secondaire" id="etat-compte">Vérifier le compte</button>' : '') +
    '<button type="button" class="principal" id="etat-relancer">Relancer</button></div>';
  const fermer = function () { document.getElementById('modal-aide').classList.remove('open'); };
  document.getElementById('etat-relancer').onclick = function () { fermer(); document.querySelector('[data-script="' + p.id + '"]').click(); };
  if (connexion) document.getElementById('etat-compte').onclick = function () {
    fermer();
    const c = p.besoins.find(function (b) { return ongletDuBesoin(b) === 'comptes'; }) || 'linkedin.email';
    guideAller('comptes', '[name="' + c + '"]', null, p.titre + ' : vérifie l’adresse et le mot de passe.');
  };
  ouvrirModal('modal-aide');
}
window.addEventListener('focus', function () { majEtatsPlateformes(); });

// Un robot sans cle IA ou sans compte s'arrete a la premiere seconde, dans une
// fenetre noire. On emmene au reglage qui manque au lieu de le lancer.
let _cleIA = true, _vise = null, _liens = {};
function allerAuManque(id, debut) {
  const m = _manques[id];
  const champ = m ? m.cle : 'ia.mistralApiKey';
  const quoi = m ? 'remplis : ' + m.noms.map(function (n) { return n.charAt(0).toLowerCase() + n.slice(1); }).join(' et ') : 'colle une clé IA';
  _vise = m ? id : null;
  return guideAller(m ? ongletDuBesoin(champ) : 'ia', '[name="' + champ + '"]', null, debut + quoi + '.');
}
function pretOuReglages(id, debut) {
  const p = PLATEFORMES.find(function (x) { return x.id === id; });
  if (!p || (_cleIA && !_manques[id])) return true;
  allerAuManque(id, debut + p.titre + ', ');
  return false;
}

// ---------- Message bref, avec un retour arriere possible ----------
let _avisFin = null;
function avis(texte, libelle, action) {
  const el = document.getElementById('avis');
  clearTimeout(_avisFin);
  el.textContent = texte;
  const fermer = function () { el.textContent = ''; };
  if (action) {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = libelle;
    b.onclick = function () { fermer(); action(); };
    el.appendChild(b);
  }
  // Le survol ou le focus laisse le temps de lire et de cliquer.
  const partir = function () { if (el.matches(':hover, :focus-within')) _avisFin = setTimeout(partir, 1500); else fermer(); };
  _avisFin = setTimeout(partir, action ? 8000 : 6000);
}

// ---------- Lancement d'un script ----------
async function lancerScript(bouton, script, choix) {
  bouton.disabled = true;
  const texteOriginal = bouton.innerHTML;
  bouton.textContent = script === 'rapport' ? 'Ouverture…' : 'Lancé';
  try {
    const rep = await fetch('/api/lancer', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({ script: script }, choix || {})),
    });
    if (!rep.ok) throw new Error();
  } catch (e) {
    bouton.disabled = false; bouton.innerHTML = texteOriginal;
    avis('Rien n’a été lancé : APOST est arrêté. Relance lancer-launcher.bat.');
    return;
  }
  if (script !== 'rapport') {
    avis((NOMS_SCRIPTS[script] || 'Le robot') + ' démarre dans sa fenêtre. Laisse-la ouverte, la fermer l’arrête.');
    _suiviJusque = Date.now() + 90000;
    setTimeout(majEtatsPlateformes, 4000);
  }
  setTimeout(function () { bouton.disabled = false; bouton.innerHTML = texteOriginal; }, 1600);
  if (script === 'rapport') {
    setTimeout(async function () {
      await fetch('/api/ouvrir-rapport', { method: 'POST' }).catch(function () {});
    }, 4000);
  }
}
document.querySelectorAll('[data-script]').forEach(function (btn) {
  btn.addEventListener('click', function () {
    if (!pretOuReglages(btn.dataset.script, 'Avant de lancer ')) return;
    if (CV_SCRIPTS.indexOf(btn.dataset.script) >= 0) ouvrirChoixCv(btn, btn.dataset.script);
    else lancerScript(btn, btn.dataset.script);
  });
});

// ---------- Mon CV ou un CV par offre ? ----------
// Demande a chaque lancement, sur les seules plateformes ou le robot joint un
// fichier. Le choix ne vaut que pour ce passage : les Reglages gardent la main
// sur les lancements programmes.
const CV_SCRIPTS = ${JSON.stringify(CV_PLATEFORMES)};
const choixCv = { bouton: null, script: '', monCv: '', demande: 0 };
const elCv = function (id) { return document.getElementById(id); };
function cvVoulu() { return elCv('cv-genere').checked ? 'genere' : 'mien'; }
function attenteCv(texte) {
  elCv('cv-attente').hidden = !texte;
  elCv('cv-attente').textContent = texte || '';
}
async function montrerCv(regenerer) {
  const n = ++choixCv.demande;
  const cadre = elCv('cv-cadre');
  const genere = cvVoulu() === 'genere';
  elCv('cv-modele-bloc').hidden = !genere;
  elCv('cv-legende').textContent = '';
  cadre.removeAttribute('srcdoc');
  cadre.removeAttribute('src');
  if (!genere) {
    cadre.className = '';
    cadre.removeAttribute('sandbox');
    if (!choixCv.monCv) {
      attenteCv('Aucun CV déposé.');
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'choix-lien'; b.textContent = 'Déposer mon CV';
      b.addEventListener('click', function () { elCv('modal-cv').classList.remove('open'); GUIDE_TEXTES.cv.aller(); });
      elCv('cv-attente').append(' ', b);
      return;
    }
    attenteCv('');
    cadre.src = '/api/cv/mien#toolbar=0&navpanes=0&view=Fit';
    elCv('cv-legende').textContent = 'Le même fichier part avec chaque candidature.';
    return;
  }
  attenteCv(regenerer ? 'L’IA réécrit ton CV pour ta dernière candidature. Environ 30 secondes.' : 'Préparation de l’aperçu…');
  elCv('cv-regenerer').disabled = !!regenerer;
  const r = await fetch('/api/cv/apercu?modele=' + encodeURIComponent(elCv('cv-modele').value), { method: regenerer ? 'POST' : 'GET' })
    .then(function (x) { return x.json(); }).catch(function () { return { ok: false, erreur: 'le launcher ne répond pas' }; });
  if (regenerer) elCv('cv-regenerer').disabled = false;
  if (n !== choixCv.demande) return;   // un autre modele a ete choisi entre-temps
  if (!r.ok) return attenteCv('Aperçu impossible : ' + r.erreur);
  attenteCv('');
  cadre.className = 'a4';
  cadre.setAttribute('sandbox', 'allow-scripts');
  cadre.srcdoc = r.html.replace('</head>', '<style>html,body{overflow:hidden}.cv{margin:0!important;box-shadow:none!important}</style></head>');
  elCv('cv-legende').textContent = r.exemple
    ? 'Candidat fictif, pour montrer le modèle.'
    : 'Exemple avec ton parcours, pour l’offre « ' + r.poste + ' ».';
}
async function ouvrirChoixCv(bouton, script) {
  choixCv.bouton = bouton;
  choixCv.script = script;
  elCv('cv-titre').textContent = 'Quel CV envoyer sur ' + (NOMS_SCRIPTS[script] || script) + ' ?';
  const r = await fetch('/api/cv/choix?script=' + encodeURIComponent(script)).then(function (x) { return x.json(); }).catch(function () { return {}; });
  choixCv.monCv = r.monCv || '';
  elCv('cv-nom').textContent = r.monCv || 'Aucun CV déposé dans les Réglages.';
  elCv('cv-genere').checked = !!r.genere;
  elCv('cv-mien').checked = !r.genere;
  if (r.modele) elCv('cv-modele').value = r.modele;
  ouvrirModal('modal-cv');
  elCv(r.genere ? 'cv-genere' : 'cv-mien').focus();
  montrerCv();
}
['cv-genere', 'cv-mien', 'cv-modele'].forEach(function (id) { elCv(id).addEventListener('change', function () { montrerCv(); }); });
elCv('cv-regenerer').addEventListener('click', function () { montrerCv(true); });
elCv('cv-lancer').addEventListener('click', function () {
  const cv = cvVoulu();
  elCv('modal-cv').classList.remove('open');
  lancerScript(choixCv.bouton, choixCv.script, { cv: cv, cvModele: elCv('cv-modele').value });
  choixCv.bouton.focus();
});
document.getElementById('btn-utils').addEventListener('click', function () { window.location.href = '/utils'; });
majEtatsPlateformes();

// ---------- Recherche : filtre des tuiles plateformes ----------
// Le titre d'un groupe vide disparait avec lui : laisser « Veille seule » seul
// au milieu de la page ferait croire a un resultat.
const champRecherche = document.getElementById('recherche-plateformes');
if (champRecherche) {
  champRecherche.addEventListener('input', function () {
    const simple = function (s) { return s.toLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g, ''); };
    const q = simple(champRecherche.value.trim());
    let trouvees = 0;
    [['tuiles-auto', 'tete-auto'], ['tuiles-veille', 'tete-veille']].forEach(function (paire) {
      const grille = document.getElementById(paire[0]);
      const tete = document.getElementById(paire[1]);
      if (!grille) return;
      let visibles = 0;
      grille.querySelectorAll('.tuile').forEach(function (t) {
        const titre = (t.querySelector('h3') || {}).textContent || '';
        const texte = (t.querySelector('p') || {}).textContent || '';
        const garde = !q || simple(titre + ' ' + texte).indexOf(q) >= 0;
        t.style.display = garde ? '' : 'none';
        if (garde) visibles++;
      });
      grille.style.display = visibles ? '' : 'none';
      if (tete) tete.style.display = visibles ? '' : 'none';
      trouvees += visibles;
    });
    document.getElementById('recherche-vide').hidden = trouvees > 0;
  });
}

document.getElementById('recherche-effacer').addEventListener('click', function () {
  champRecherche.value = '';
  champRecherche.dispatchEvent(new Event('input'));
  champRecherche.focus();
});

// ---------- Bilan des lancements ----------
const NOMS_SCRIPTS = { freework:'FreeWork', linkedin:'LinkedIn', indeed:'Indeed', wttj:'Welcome To The Jungle',
  francetravail:'France Travail', lasecu:'La Sécu Recrute', lehibou:'Le Hibou', kicklox:'Kicklox', apec:'Apec', hellowork:'HelloWork',
  lesjeudis:'Les Jeudis', meteojob:'Meteojob', freelancecom:'Freelance.com', servicepublic:'Choisir le service public',
  reponses:'Lecture des réponses', rapport:'Rapport' };

async function chargerPassages() {
  const r = await fetch('/api/executions').then(function (x) { return x.json(); }).catch(function () { return { executions: [] }; });
  const liste = r.executions || [];

  // Le compteur de candidatures vient du CSV (voir chargerSuivi) : l'historique
  // des passages ne couvre que les lancements planifies et sous-estimerait le total.

  if (!liste.length) return;

  // Colonne droite : les 4 derniers passages en raccourci
  const mini = document.getElementById('passages-mini');
  if (mini) {
    mini.innerHTML = liste.slice(0, 4).map(function (e) {
      const dt = new Date(e.debut);
      return '<div class="mini-passage" role="button" tabindex="0">' +
        '<span class="mini-ico"><i class="fa-solid fa-robot" aria-hidden="true"></i></span>' +
        '<div class="mini-txt">' +
          '<div class="mini-script">' + (NOMS_SCRIPTS[e.script] || e.script) + '</div>' +
          '<div class="mini-detail">' + e.envoyees + ' envoyée' + (e.envoyees > 1 ? 's' : '') + ' · ' + e.analysees + ' analysée' + (e.analysees > 1 ? 's' : '') + '</div>' +
        '</div>' +
        '<span class="mini-date">' + dt.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' }) + '</span>' +
      '</div>';
    }).join('');
    mini.querySelectorAll('.mini-passage').forEach(function (el) {
      rendreCliquable(el, function () { ouvrirModal('modal-passages'); });
    });
  }

  const d = liste[0];
  const quand = new Date(d.debut);
  const ecart = Math.round((Date.now() - quand.getTime()) / 60000);
  const relatif = ecart < 60 ? 'il y a ' + ecart + ' min'
    : ecart < 1440 ? 'il y a ' + Math.round(ecart / 60) + ' h'
    : 'le ' + quand.toLocaleDateString('fr-FR');
  document.getElementById('passage-texte').textContent =
    (NOMS_SCRIPTS[d.script] || d.script) + ' : ' + d.envoyees + ' envoyée' + (d.envoyees > 1 ? 's' : '') +
    ' sur ' + d.analysees + ', ' + relatif;
  document.getElementById('passage-ligne').style.display = 'flex';

  document.getElementById('passages-liste').innerHTML = liste.map(function (e) {
    const dt = new Date(e.debut);
    const min = Math.floor(e.dureeSec / 60);
    return '<div class="passage">' +
      '<div class="passage-quand">' +
        '<div class="passage-script">' + (NOMS_SCRIPTS[e.script] || e.script) + '</div>' +
        '<div class="passage-date">' + dt.toLocaleDateString('fr-FR') + ' ' + dt.toLocaleTimeString('fr-FR', {hour:'2-digit',minute:'2-digit'}) + '</div>' +
      '</div>' +
      '<div class="passage-chiffres">' +
        '<div class="passage-c ana"><b>' + e.analysees + '</b><span>analysées</span></div>' +
        '<div class="passage-c env"><b>' + e.envoyees + '</b><span>envoyées</span></div>' +
        '<div class="passage-c seu"><b>' + e.sousSeuil + '</b><span>sous seuil</span></div>' +
        '<div class="passage-c man"><b>' + e.manuelles + '</b><span>à la main</span></div>' +
        (e.echecs ? '<div class="passage-c ech"><b>' + e.echecs + '</b><span>échecs</span></div>' : '') +
        (e.scoreMoyen !== null && e.scoreMoyen !== undefined ? '<div class="passage-c moy"><b>' + e.scoreMoyen + '</b><span>score moy.</span></div>' : '') +
      '</div>' +
      '<div class="passage-duree">' + (min ? min + ' min' : e.dureeSec + ' s') + '</div>' +
    '</div>';
  }).join('');
}
chargerPassages();
document.getElementById('passage-ligne').addEventListener('click', function () { ouvrirModal('modal-passages'); });
const btnPassagesTout = document.getElementById('btn-passages-tout');
if (btnPassagesTout) btnPassagesTout.addEventListener('click', function () { ouvrirModal('modal-passages'); });

// ---------- Planification des lancements ----------
let _planifs = {};
let _planifScript = null;
let _prevenir = { bulle: true, mail: false }, _gmailPret = false;

async function chargerPlanifications() {
  try {
    const r = await fetch('/api/planification').then(x => x.json());
    _planifs = r.planifications || {};
    _prevenir = r.prevenir || _prevenir; _gmailPret = !!r.gmail;
  } catch (e) { _planifs = {}; }
  document.querySelectorAll('[data-planif]').forEach(function (btn) {
    const p = _planifs[btn.dataset.planif];
    const label = btn.querySelector('.planif-heure');
    if (p) {
      btn.classList.add('actif');
      label.textContent = p.heure;
      const j = Array.isArray(p.jours) ? p.jours : [];
      const detail = j.length === 7 ? 'tous les jours'
        : j.length === 5 && j.indexOf('SAM') < 0 && j.indexOf('DIM') < 0 ? 'en semaine'
        : j.length ? j.length + ' jour' + (j.length > 1 ? 's' : '') + ' par semaine'
        : '';
      btn.title = 'Lancement automatique à ' + p.heure + (detail ? ', ' + detail : '') + '. Clique pour modifier.';
    } else {
      btn.classList.remove('actif');
      label.textContent = '';
      btn.title = 'Programmer un lancement automatique';
    }
  });
}
chargerPlanifications();

const JOURS_ORDRE = ['LUN','MAR','MER','JEU','VEN','SAM','DIM'];
const JOURS_NOM = { LUN:'lundi', MAR:'mardi', MER:'mercredi', JEU:'jeudi', VEN:'vendredi', SAM:'samedi', DIM:'dimanche' };
let _planifJours = ['LUN','MAR','MER','JEU','VEN','SAM','DIM'];

function majAffichageJours() {
  document.querySelectorAll('#planif-jours button').forEach(function (b) {
    const on = _planifJours.indexOf(b.dataset.jour) >= 0;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on);
    b.setAttribute('aria-label', JOURS_NOM[b.dataset.jour]);
    b.title = JOURS_NOM[b.dataset.jour];
  });
  const txt = document.getElementById('planif-jours-txt');
  const n = _planifJours.length;
  const valider = document.getElementById('planif-valider');
  if (n === 0) {
    txt.textContent = 'Choisis au moins un jour.';
    txt.style.color = 'var(--red)';
    valider.disabled = true; valider.style.opacity = '0.45';
  } else {
    txt.style.color = '';
    valider.disabled = false; valider.style.opacity = '';
    if (n === 7) txt.textContent = 'Tous les jours de la semaine.';
    else {
      const ordonnes = JOURS_ORDRE.filter(function (j) { return _planifJours.indexOf(j) >= 0; });
      const noms = ordonnes.map(function (j) { return JOURS_NOM[j]; });
      txt.textContent = n === 1 ? 'Chaque ' + noms[0] + '.'
        : 'Chaque ' + noms.slice(0, -1).join(', ') + ' et ' + noms[noms.length - 1] + '.';
    }
  }
}
function setPlanifJours(liste) { _planifJours = liste.slice(); majAffichageJours(); }

document.querySelectorAll('#planif-jours button').forEach(function (b) {
  b.addEventListener('click', function () {
    const j = b.dataset.jour;
    const i = _planifJours.indexOf(j);
    if (i >= 0) _planifJours.splice(i, 1); else _planifJours.push(j);
    majAffichageJours();
  });
});
document.querySelectorAll('[data-preset]').forEach(function (b) {
  b.addEventListener('click', function () {
    const p = b.dataset.preset;
    if (p === 'TOUS') setPlanifJours(JOURS_ORDRE);
    else if (p === 'SEMAINE') setPlanifJours(['LUN','MAR','MER','JEU','VEN']);
    else setPlanifJours(['SAM','DIM']);
  });
});

document.querySelectorAll('[data-planif]').forEach(function (btn) {
  btn.addEventListener('click', function () {
    if (!_planifs[btn.dataset.planif] && !pretOuReglages(btn.dataset.planif, 'Avant de programmer ')) return;
    _planifScript = btn.dataset.planif;
    const nom = (PLATEFORMES.find(function (p) { return p.id === _planifScript; }) || {}).titre || _planifScript;
    const existante = _planifs[_planifScript];
    document.getElementById('planif-titre').textContent = existante
      ? 'Lancement automatique : ' + nom
      : 'Programmer : ' + nom;
    document.getElementById('planif-heure').value = existante ? existante.heure : '07:30';
    setPlanifJours(existante && Array.isArray(existante.jours) && existante.jours.length
      ? existante.jours : JOURS_ORDRE);
    document.getElementById('planif-supprimer').style.display = existante ? 'inline-flex' : 'none';
    document.getElementById('planif-valider').textContent = existante ? 'Enregistrer' : 'Programmer';
    const msg = document.getElementById('planif-msg');
    msg.textContent = ''; msg.style.color = '';
    document.getElementById('planif-bulle').checked = _prevenir.bulle;
    const mail = document.getElementById('planif-mail');
    mail.checked = _prevenir.mail && _gmailPret; mail.disabled = !_gmailPret;
    document.getElementById('planif-mail-aide').textContent = _gmailPret ? 'Ce choix vaut pour tous les lancements programmés.' : 'Pour l’e-mail, renseigne d’abord Gmail dans Réglages, Comptes.';
    ouvrirModal('modal-planif');
  });
});

async function envoyerPlanification(actif) {
  const msg = document.getElementById('planif-msg');
  msg.textContent = actif ? 'Création de la tâche…' : 'Suppression…';
  msg.style.color = '';
  const reponse = await fetch('/api/planification', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      script: _planifScript, actif: actif,
      heure: document.getElementById('planif-heure').value,
      jours: _planifJours,
      prevenir: { bulle: document.getElementById('planif-bulle').checked, mail: document.getElementById('planif-mail').checked },
    }),
  }).then(function (r) { return r.json(); }).catch(function () { return { erreur: 'Le serveur ne répond pas.' }; });

  if (reponse.ok) {
    msg.style.color = 'var(--green)';
    msg.textContent = actif ? 'Programmé ✓' : 'Lancement automatique désactivé ✓';
    await chargerPlanifications();
    setTimeout(function () { document.getElementById('modal-planif').classList.remove('open'); }, 900);
  } else {
    msg.style.color = 'var(--red)';
    msg.textContent = reponse.erreur || 'Échec.';
  }
}
document.getElementById('planif-valider').addEventListener('click', function () { envoyerPlanification(true); });
document.getElementById('planif-supprimer').addEventListener('click', function () {
  const nom = (PLATEFORMES.find(function (p) { return p.id === _planifScript; }) || {}).titre || _planifScript;
  if (confirm('Supprimer le lancement automatique de ' + nom + ' ?')) envoyerPlanification(false);
});
document.getElementById('btn-entretiens').addEventListener('click', function () { window.location.href = '/entretiens'; });

// ---------- Suivi : nombre d'offres + acces rapides ----------
// Le cachet porte la date du dernier envoi, comme une vraie obliteration.
function obliterer(date) {
  const m = String(date || '').match(/^(\\d{4})-(\\d{2})-(\\d{2})(?:[ T](\\d{2}:\\d{2}))?/);
  if (!m) return;
  const mois = ['JANV', 'FÉVR', 'MARS', 'AVR', 'MAI', 'JUIN', 'JUIL', 'AOÛT', 'SEPT', 'OCT', 'NOV', 'DÉC'][Number(m[2]) - 1];
  document.getElementById('cachet-jour').textContent = m[3] + ' ' + mois;
  document.getElementById('cachet-an').textContent = m[1];
  document.getElementById('cachet-heure').textContent = (m[4] || '').replace(':', ' h ');
  document.getElementById('cachet').classList.add('pose');
}
(async function chargerSuivi() {
  const info = await fetch('/api/csv-apercu').then(function (r) { return r.json(); }).catch(function () { return { existe: false }; });
  const nEl = document.getElementById('stat-offres');
  const lEl = document.getElementById('stat-legende');
  if (info.existe) {
    animerNombre(nEl, info.nbOffres);
    lEl.textContent = info.nbOffres > 1 ? 'offres lues et notées' : 'offre lue et notée';
    obliterer(info.derniere);
    // Candidatures parties : compte reel du CSV, toutes plateformes confondues
    const kpiEnv = document.getElementById('kpi-envoyees');
    if (kpiEnv && typeof info.nbEnvoyees === 'number') animerNombre(kpiEnv, info.nbEnvoyees);
  } else if (info.erreur) {
    document.getElementById('kpi-envoyees').textContent = '?';
    nEl.textContent = '';
    lEl.textContent = info.erreur;
  } else {
    document.getElementById('kpi-envoyees').textContent = '0';
    nEl.textContent = '';
    lEl.textContent = 'Lance une plateforme pour poster la première.';
  }
})();
// ---------- Rappel de relance ----------
fetch('/api/relances?limite=1').then(function (r) { return r.json(); }).then(function (j) {
  if (!j.total) return;
  document.getElementById('relances-texte').textContent = j.total.toLocaleString('fr-FR') + ' à relancer';
  const l = document.getElementById('relances-ligne');
  l.title = 'Candidatures envoyées il y a 10 à 45 jours, sans réponse';
  l.hidden = false;
}).catch(function () {});
// ---------- Rappel « a faire a la main » ----------
// Les robots finissent tout, sauf les offres hebergees chez le recruteur. Ce
// sont les seules qui reclament encore du temps : le rail en fait defiler les
// mieux notees, et deux boutons les retirent definitivement de la liste.
(function rappelManuel() {
  const bloc = document.getElementById('rail-manuel');
  const piste = document.getElementById('manuel-piste');
  const vue = document.getElementById('manuel-vue');
  const nbEl = document.getElementById('manuel-nb');
  if (!bloc || !piste || !vue) return;

  const LIMITE = 12;
  const PAUSE_MS = 4200;
  const reduit = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let offres = [];
  let total = 0;
  let index = 0;
  let minuteur = null;
  let enCours = false;
  // Le bloc reste affiche une fois qu'il a servi : vide apres avoir tout traite
  // il dit « plus rien a faire », ce qui est une bonne nouvelle a montrer.
  let actif = false;

  function echapper(v) {
    return String(v == null ? '' : v).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function nombreCss(nom, defaut) {
    const v = parseInt(getComputedStyle(bloc).getPropertyValue(nom), 10);
    return isNaN(v) ? defaut : v;
  }
  function visibles() { return Math.max(1, nombreCss('--manuel-lignes', 2)); }
  function hauteurLigne() { return nombreCss('--manuel-h', 104); }

  // Le rail ne defile pas : c'est la liste qui s'adapte a la place restante.
  // La place utilisable, c'est ce que la vitre occupe deja plus le vide laisse
  // au-dessus de la carte de don (poussee en bas par « margin-top: auto »).
  // On mesure sans rien deplacer : Chrome ne recalcule pas la hauteur d'un
  // enfant dans la meme tache quand on change une variable CSS heritee, une
  // mesure « vitre remise a zero » renverrait l'ancienne valeur.
  const MAX_LIGNES = 4;
  const MARGE = 4;             // l'ecart de la colonne flex, sinon ca deborde
  const H_MIN = 104;           /* hauteur juste pour titre + employeur + boutons */
  const H_MAX = 128;           /* au-dela, la ligne parait vide au milieu */
  function ajusterLignes() {
    const carte = document.querySelector('.side-donate');
    if (!carte) return;
    bloc.hidden = false;                       // mesurer exige un bloc affiche
    // Largeur reduite ou fenetre minuscule : la feuille de style a deja retire
    // le bloc, il n'y a rien a calculer.
    if (getComputedStyle(bloc).display === 'none') { bloc.hidden = !actif; return; }
    const libre = vue.getBoundingClientRect().height
      + carte.getBoundingClientRect().top - bloc.getBoundingClientRect().bottom - MARGE;
    const n = Math.min(MAX_LIGNES, Math.floor(libre / H_MIN));
    // Moins d'une ligne entiere : mieux vaut pas de liste du tout qu'une ligne
    // coupee en deux ou une carte de don rognee.
    bloc.hidden = n < 1 || !actif;
    if (n < 1) { bloc.style.removeProperty('--manuel-h'); return; }
    // Le reste de la place va dans les lignes elles-memes plutot qu'en trou
    // blanc au-dessus de la carte de don, mais sans les etirer a l'infini.
    bloc.style.setProperty('--manuel-h', Math.min(H_MAX, Math.floor(libre / n)) + 'px');
    bloc.style.setProperty('--manuel-lignes', String(n));
  }

  // « Paris, Paris » : plusieurs robots concatenent la ville et sa region, qui
  // portent parfois le meme nom. Deux fois le meme mot dans une colonne de
  // 200 px coute la place du reste.
  function lieuCourt(v) {
    const vus = [];
    String(v || '').split(',').forEach(function (p) {
      const t = p.trim();
      if (t && vus.indexOf(t) < 0) vus.push(t);
    });
    return vus.join(', ');
  }

  function ligneHtml(o) {
    const meta = [o.employeur, lieuCourt(o.lieu)].filter(Boolean).join(' · ');
    return '<li class="manuel-item">'
      + '<div class="manuel-haut">'
        + '<span class="manuel-score">' + (o.score || '–') + '</span>'
        + '<a class="manuel-lien" href="' + echapper(o.lien) + '" target="_blank" rel="noopener"'
        + ' title="' + echapper(o.nom) + '">' + echapper(o.nom) + '</a>'
      + '</div>'
      + '<div class="manuel-meta" title="' + echapper(meta) + '">' + echapper(meta) + '</div>'
      + '<div class="manuel-bas">'
        + '<button type="button" class="manuel-fait" data-lien="' + echapper(o.lien) + '" data-action="postulee"'
        + ' title="Retirer de la liste : candidature envoyée"><i class="fa-solid fa-check" aria-hidden="true"></i>J\\'ai postulé</button>'
        + '<button type="button" class="manuel-non" data-lien="' + echapper(o.lien) + '" data-action="ignoree"'
        + ' title="Ne plus proposer cette offre" aria-label="Ne plus proposer : ' + echapper(o.nom) + '">${ICON_CROSS}</button>'
      + '</div>'
    + '</li>';
  }

  function rendre() {
    const cta = document.getElementById('cta-manuel');
    cta.hidden = !total;
    cta.textContent = total > 1 ? 'Reprendre ' + total.toLocaleString('fr-FR') + ' offres à la main' : 'Reprendre 1 offre à la main';
    ajusterLignes();
    const v = visibles();
    if (!offres.length) {
      piste.style.transition = 'none';
      piste.style.transform = 'translateY(0)';
      piste.innerHTML = '<li class="manuel-vide"><i class="fa-solid fa-circle-check" aria-hidden="true"></i>Plus rien à faire à la main.</li>';
      nbEl.textContent = '0';
      return;
    }
    // La piste porte une copie des premieres lignes : arrivee en bas, elle
    // repart sur ce double, ce qui evite le retour en arriere visible.
    const boucle = offres.length > v ? offres.concat(offres.slice(0, v)) : offres;
    piste.innerHTML = boucle.map(ligneHtml).join('');
    nbEl.textContent = total.toLocaleString('fr-FR');
    nbEl.title = total + (total > 1 ? ' offres restent' : ' offre reste') + ' à faire à la main';
    index = 0;
    piste.style.transition = 'none';
    piste.style.transform = 'translateY(0)';
    void piste.offsetHeight;          // force le rendu avant de rendre la transition
    piste.style.transition = '';
    relancer();
  }

  function avancer() {
    const v = visibles();
    if (offres.length <= v) return;
    index++;
    piste.style.transform = 'translateY(-' + (index * hauteurLigne()) + 'px)';
    if (index >= offres.length) {
      // On est sur la copie : on revient au debut sans animation, au pixel pres
      // au meme endroit, donc sans rien qui saute a l'oeil.
      setTimeout(function () {
        piste.style.transition = 'none';
        index = 0;
        piste.style.transform = 'translateY(0)';
        void piste.offsetHeight;
        piste.style.transition = '';
      }, 640);
    }
  }

  function relancer() {
    arreter();
    if (reduit || offres.length <= visibles()) return;
    minuteur = setInterval(avancer, PAUSE_MS);
  }
  function arreter() { if (minuteur) { clearInterval(minuteur); minuteur = null; } }

  // Le survol et le clavier figent la liste : sans cela, l'offre qu'on vise
  // glisse sous le curseur au moment du clic.
  bloc.addEventListener('mouseenter', arreter);
  bloc.addEventListener('mouseleave', relancer);
  bloc.addEventListener('focusin', arreter);
  bloc.addEventListener('focusout', relancer);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) arreter(); else relancer();
  });

  piste.addEventListener('click', async function (e) {
    const btn = e.target.closest('.manuel-fait, .manuel-non');
    if (!btn) return;
    const lien = btn.dataset.lien;
    if (!lien) return;
    const offre = offres.find(function (o) { return o.lien === lien; });
    const noter = function (action) {
      return fetch('/api/manuelles/fait', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lien: lien, action: action }) })
        .then(function (r) { if (!r.ok) throw new Error(r.status); });
    };
    const remettre = function () {
      if (offres.some(function (o) { return o.lien === lien; })) return;
      offres.unshift(offre); total++; rendre();
    };
    btn.disabled = true;
    // Retrait immediat : l'attente du serveur ne doit pas se voir.
    offres = offres.filter(function (o) { return o.lien !== lien; });
    total = Math.max(0, total - 1);
    rendre();
    const suivant = piste.querySelector('.' + btn.classList[0]);
    if (suivant) suivant.focus({ preventScroll: true });
    try { await noter(btn.dataset.action); }
    catch (err) { remettre(); avis('Pas enregistré : APOST est arrêté, relance-le.'); return; }
    avis((btn.dataset.action === 'ignoree' ? 'Offre écartée : ' : 'Notée comme postulée : ') + offre.nom + '.', 'Annuler', function () {
      noter('annuler').then(remettre).catch(function () { avis('Annulation impossible : APOST est arrêté, relance-le.'); });
    });
    if (offres.length <= visibles() && total > offres.length) charger();
  });

  async function charger() {
    if (enCours) return;
    enCours = true;
    const r = await fetch('/api/manuelles?limite=' + LIMITE)
      .then(function (x) { return x.json(); })
      .catch(function () { return null; });
    enCours = false;
    // Suivi.csv absent ou illisible : le rail garde le silence plutot que
    // d'afficher un bloc vide au premier lancement.
    if (!r || !Array.isArray(r.offres) || !r.offres.length) { bloc.hidden = !actif; return; }
    offres = r.offres;
    total = r.total || offres.length;
    actif = true;
    bloc.hidden = false;
    rendre();
  }

  // Fenetre redimensionnee : on recalcule le nombre de lignes qui tiennent,
  // sinon le rail se remettrait a deborder des qu'on reduit la hauteur.
  let minuteurTaille = null;
  function replacer() {
    clearTimeout(minuteurTaille);
    minuteurTaille = setTimeout(function () { if (offres.length) rendre(); else ajusterLignes(); }, 150);
  }
  window.addEventListener('resize', replacer);
  // La carte de don fixe le plancher du calcul : tant que la police d'Inter
  // n'est pas la, elle occupe une hauteur differente et le rail se croyait a
  // l'etroit. On refait le compte quand elle bouge pour de bon.
  if (window.ResizeObserver) {
    const carte = document.querySelector('.side-donate');
    if (carte) new ResizeObserver(replacer).observe(carte);
  }
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(replacer);

  charger();
  // Un robot vient peut-etre de tourner dans sa fenetre de terminal : au retour
  // sur le launcher, la liste se remet a jour.
  window.addEventListener('focus', function () { if (!offres.length) charger(); });
})();

async function ouvrirDepuisRail(bouton, adresse, repli) {
  const r = await fetch(adresse, { method: 'POST' }).then(function (x) { return x.json(); }).catch(function () { return { erreur: 'APOST est arrêté, relance-le.' }; });
  let el = document.getElementById('rail-message');
  if (!el) {
    el = document.createElement('p');
    el.id = 'rail-message';
    el.setAttribute('role', 'status');
    el.style.cssText = 'margin:6px 10px;font-size:12.5px;line-height:1.45;';
    bouton.insertAdjacentElement('afterend', el);
  }
  el.textContent = r.ok ? '' : (r.erreur || repli);
  setTimeout(function () { el.textContent = ''; }, 6000);
}
document.getElementById('btn-open-csv-rail').addEventListener('click', function () { ouvrirDepuisRail(this, '/api/ouvrir-csv', 'Pas encore de suivi : lance un robot.'); });
document.getElementById('btn-open-rapport-rail').addEventListener('click', function () { ouvrirDepuisRail(this, '/api/ouvrir-rapport', 'Pas encore de rapport.'); });

// ---------- Prerequis : liste + pastille d'etat dans le rail ----------
const LISTE_PREREQUIS = [
  { cle: 'navigateur_chrome', label: 'Google Chrome', aide: 'À installer : les robots s’en servent.' },
  { cle: 'navigateur_edge', label: 'Microsoft Edge', aide: 'À installer : les robots s’en servent.' },
  { cle: 'node_modules_playwright', label: 'Module qui pilote le navigateur', aide: 'Ferme APOST et relance lancer-launcher.bat : il l’installe.' },
  { cle: 'node_modules_pdfkit', label: 'Module qui écrit les PDF', aide: 'Ferme APOST et relance lancer-launcher.bat : il l’installe.' },
  { cle: 'config_json', label: 'Fichier des réglages', aide: 'Ferme APOST et relance-le : il sera recréé.' },
  { cle: 'cv_pdf', label: 'Ton CV en PDF', etape: 'cv' },
  { cle: 'regles_txt', label: 'Tes règles de notation', etape: 'regles' },
  { cle: 'suivi_csv', label: 'Suivi des offres', attente: 'Se crée tout seul au premier lancement.' },
];
async function verifierPrerequis() {
  const res = await fetch('/api/verification').then(function (r) { return r.json(); }).catch(function () { return {}; });
  const toutOk = LISTE_PREREQUIS.every(function (it) { return it.cle === 'suivi_csv' || !!res[it.cle]; });
  const dot = document.getElementById('statut-dot');
  const txt = document.getElementById('statut-texte');
  dot.className = 'etat-dot ' + (toutOk ? 'ok' : 'ko');
  txt.textContent = toutOk ? 'Prérequis au complet' : 'Prérequis à vérifier';
  return res;
}
verifierPrerequis();

async function ouvrirPrerequis() {
  ouvrirModal('modal-prereq');
  const res = await verifierPrerequis();
  document.getElementById('prereq-list').innerHTML = LISTE_PREREQUIS.map(function (it) {
    const ok = !!res[it.cle];
    const libre = !ok && it.attente;
    return '<div class="prereq-item ' + (ok ? 'ok' : libre ? 'libre' : 'ko') + '"><span class="dot">' + (ok ? '${ICON_CHECK}' : libre ? '${ICON_CLOCK}' : '${ICON_CROSS}') + '</span><span class="prereq-nom">' + it.label +
      (ok ? '' : '<small>' + (it.attente || it.aide || 'À faire.') + '</small>') + '</span>' +
      (!ok && it.etape ? '<button type="button" class="btn-secondary" data-prereq="' + it.etape + '">' + GUIDE_TEXTES[it.etape].bouton + '</button>' : '') + '</div>';
  }).join('');
  document.querySelectorAll('[data-prereq]').forEach(function (b) {
    b.addEventListener('click', function () { document.getElementById('modal-prereq').classList.remove('open'); GUIDE_TEXTES[b.dataset.prereq].aller(); });
  });
}
document.getElementById('prereq-guide').addEventListener('click', function () {
  document.getElementById('modal-prereq').classList.remove('open');
  ouvrirModal('modal-guide');
});
document.getElementById('btn-prereq').addEventListener('click', ouvrirPrerequis);
document.getElementById('statut-ligne').addEventListener('click', ouvrirPrerequis);

// ---------- Modales : ouverture / fermeture ----------
function ouvrirModal(id) { document.getElementById(id).classList.add('open'); }
// Fenetre ouverte : le reste de la page sort du parcours clavier, et le focus y
// revient a la fermeture, quelle que soit la facon de fermer.
(function () {
  const page = document.querySelector('.shell');
  let retour = null;
  const suivre = new MutationObserver(function () {
    const ouvertes = document.querySelectorAll('.modal-overlay.open');
    if (ouvertes.length && !page.inert) {
      retour = document.activeElement;
      page.inert = true;
    } else if (!ouvertes.length && page.inert) {
      page.inert = false;
      if (retour && retour.focus) retour.focus();
    }
    const haut = ouvertes[ouvertes.length - 1];
    if (haut && !haut.contains(document.activeElement)) { const b = haut.querySelector('[data-close], button, input'); if (b) b.focus({ preventScroll: true }); }
  });
  document.querySelectorAll('.modal-overlay').forEach(function (m) { suivre.observe(m, { attributes: true, attributeFilter: ['class'] }); });
})();
// Echap ou un clic a cote effacait sans un mot une cle ou un mot de passe tape
// mais pas enregistre : les Reglages demandent alors quoi en faire.
function fermerModale(m) {
  if (m.id === 'modal-config' && reglagesModifies()) {
    document.getElementById('reglages-pied').classList.add('a-garder');
    direReglages('Tu as des changements non enregistrés.', 'attn');
    document.getElementById('btn-garder').focus();
    return;
  }
  m.classList.remove('open');
}
document.querySelectorAll('[data-close]').forEach(function (btn) {
  btn.addEventListener('click', function () { fermerModale(btn.closest('.modal-overlay')); });
});
document.querySelectorAll('.modal-overlay').forEach(function (overlay) {
  // Le clic doit commencer sur le fond : une selection de texte qui deborde de
  // la fenetre la fermait.
  let surFond = false;
  overlay.addEventListener('mousedown', function (e) { surFond = e.target === overlay; });
  overlay.addEventListener('click', function (e) { if (surFond && e.target === overlay) fermerModale(overlay); });
});
// Une seule fenetre a la fois : l'aide d'un champ s'ouvre par-dessus les Reglages.
document.addEventListener('keydown', function (e) {
  if (e.key !== 'Escape') return;
  const ouvertes = [].slice.call(document.querySelectorAll('.modal-overlay.open'));
  const haut = ouvertes.find(function (m) { return m.contains(document.activeElement); }) || ouvertes[ouvertes.length - 1];
  if (haut) fermerModale(haut);
});
window.addEventListener('beforeunload', function (e) { if (reglagesModifies()) e.preventDefault(); });

// Un enregistrement refuse ne doit jamais s'afficher « Enregistré ».
async function enregistrer(adresse, corps, statusEl) {
  statusEl.textContent = 'Enregistrement...';
  statusEl.classList.remove('ko', 'attn');
  try {
    const r = await fetch(adresse, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) });
    if (!r.ok) throw new Error((await r.json().catch(function () { return {}; })).erreur || 'erreur ' + r.status);
  } catch (e) {
    statusEl.classList.add('ko');
    statusEl.textContent = 'Non enregistré : ' + (e.message === 'Failed to fetch' ? 'APOST est arrêté, relance-le.' : e.message);
    return false;
  }
  statusEl.textContent = 'Enregistré ✓';
  setTimeout(function () { if (statusEl.textContent === 'Enregistré ✓') statusEl.textContent = ''; }, 2500);
  return true;
}

// ---------- Reglages : y a-t-il quelque chose a enregistrer ? ----------
let _reglagesLus = null, _reglesLues = '';
function direReglages(texte, genre) {
  const el = document.getElementById('config-status');
  el.className = 'config-status ' + (genre || '');
  el.textContent = texte;
}
function etatReglages() {
  return [].map.call(document.querySelectorAll('#form-config input[name], #form-config select[name]'), function (c) {
    return c.type === 'checkbox' ? c.checked : c.value;
  }).join('\\n') + '\\n' + document.getElementById('regles-textarea').value;
}
function reglagesModifies() {
  return _reglagesLus !== null && document.getElementById('modal-config').classList.contains('open') && etatReglages() !== _reglagesLus;
}
function reglagesAJour() {
  _reglagesLus = etatReglages();
  _reglesLues = document.getElementById('regles-textarea').value;
  document.getElementById('reglages-pied').classList.remove('a-garder');
}
document.getElementById('btn-abandonner').addEventListener('click', function () {
  document.getElementById('regles-textarea').value = reglesDisque;
  reglagesAJour();
  direReglages('');
  document.getElementById('modal-config').classList.remove('open');
});

// ---------- Reglages : navigation entre groupes ----------
function activerOngletReglages(nom) {
  document.querySelectorAll('.reglages-nav-btn').forEach(function (t) { t.classList.toggle('active', t.dataset.tab === nom); t.setAttribute('aria-pressed', t.dataset.tab === nom); });
  document.querySelectorAll('.config-panel').forEach(function (p) { p.classList.toggle('active', p.dataset.panel === nom); });
}
document.querySelectorAll('.reglages-nav-btn').forEach(function (tab) {
  tab.addEventListener('click', function () { activerOngletReglages(tab.dataset.tab); });
});

// ---------- Reglages : une carte a la fois ----------
// Construit la rangee de pastilles a partir des cartes presentes, puis
// n'affiche que la carte choisie. La pastille porte l'etat : verte quand tout
// est rempli, ambre quand il manque quelque chose.
// Le meme mecanisme sert aux quatre onglets : ce qui rendait Plateformes
// lisible (une rangee de pastilles, une seule carte ouverte) valait tout
// autant pour Comptes, IA & services et Profil & fichiers, ou il fallait
// sinon parcourir la page pour savoir ce qui existe.
function nomDeCarte(carte) {
  const titre = carte.querySelector('.config-section-title');
  if (!titre) return '';
  return [].slice.call(titre.childNodes)
    .filter(function (n) { return n.nodeType === 3; })
    .map(function (n) { return n.textContent; }).join('').trim();
}

function montrerCarte(panneau, nom) {
  if (!panneau) return;
  panneau.querySelectorAll('.config-section[data-pf]').forEach(function (c) {
    c.hidden = nomDeCarte(c) !== nom;
  });
  panneau.querySelectorAll('.pf-chip').forEach(function (b) {
    b.classList.toggle('active', b.dataset.pfNom === nom);
    b.setAttribute('aria-pressed', b.dataset.pfNom === nom);
  });
  majPuces(panneau);
}

// Sans argument, remet a jour les pastilles des quatre onglets d'un coup :
// c'est ce dont a besoin majEtatsReglages apres chaque frappe.
function majPuces(panneau) {
  const panneaux = panneau ? [panneau] : [].slice.call(document.querySelectorAll('.config-panel'));
  panneaux.forEach(function (p) {
    const cartes = [].slice.call(p.querySelectorAll('.config-section[data-pf]'));
    p.querySelectorAll('.pf-chip').forEach(function (b) {
      const carte = cartes.find(function (c) { return nomDeCarte(c) === b.dataset.pfNom; });
      const dot = b.querySelector('.pf-dot');
      if (!carte || !dot) return;
      const etat = carte.querySelector('.section-etat');
      // Trois etats distincts, pas deux : « facultatif et vide » n'est pas
      // « complet ». Le tenir pour vert affichait une pastille verte sur une
      // carte ou rien n'avait ete saisi.
      const classe = !etat ? '' : etat.classList.contains('todo') ? 'todo'
        : etat.classList.contains('ok') ? 'ok' : '';
      dot.className = 'pf-dot' + (classe ? ' ' + classe : '');
      dot.title = classe === 'todo' ? 'Il manque un réglage'
        : classe === 'ok' ? 'Complet' : 'Pas utilisé';
    });
  });
}

function construireChoixCartes() {
  document.querySelectorAll('.config-panel').forEach(function (panneau) {
    if (panneau.querySelector('.pf-choix')) return;
    const cartes = [].slice.call(panneau.querySelectorAll('.config-section[data-pf]'));
    // Une seule carte : la rangee de pastilles n'apprendrait rien.
    if (cartes.length < 2) return;

    const barre = document.createElement('div');
    barre.className = 'pf-choix';
    barre.innerHTML = cartes.map(function (c) {
      const nom = nomDeCarte(c);
      // data-chip abrege l'etiquette quand le titre de la carte est long
      // (« Compte France Travail » tient mal dans une pastille).
      const court = c.getAttribute('data-chip') || nom;
      const pastille = c.querySelector('.pf-pastille');
      return '<button type="button" class="pf-chip" data-pf-nom="' + nom.replace(/"/g, '&quot;') + '" style="' + (c.getAttribute('style') || '') + '">' +
        '<span class="pf-pastille">' + (pastille ? pastille.textContent : '') + '</span>' +
        '<span>' + court + '</span><span class="pf-dot"></span></button>';
    }).join('');
    cartes[0].parentNode.insertBefore(barre, cartes[0]);

    barre.querySelectorAll('.pf-chip').forEach(function (b) {
      b.addEventListener('click', function () { montrerCarte(panneau, b.dataset.pfNom); });
    });
    montrerCarte(panneau, nomDeCarte(cartes[0]));
  });
}

// Une carte facultative le reste une fois remplie : la mention vit dans le
// titre, a cote du nom, pas dans le badge d'etat qui, lui, change.
function marquerFacultative(titre, optionnelle) {
  const existante = titre.querySelector('.badge-facultatif');
  if (!optionnelle) { if (existante) existante.remove(); return; }
  if (existante) return;
  const pastille = document.createElement('span');
  pastille.className = 'badge-facultatif';
  pastille.textContent = 'Facultatif';
  titre.insertBefore(pastille, titre.querySelector('.badge-usage') || titre.querySelector('.section-etat'));
}

// ---------- Reglages : etat de chaque carte, d'un coup d'oeil ----------
// Une pastille par carte et un compteur par onglet : on voit ce qui est
// complet, ce qui manque et ou aller, sans avoir a derouler les quatre pages.
function majEtatsReglages() {
  document.querySelectorAll('.reglages-nav-btn').forEach(function (tab) {
    const panneau = document.querySelector('.config-panel[data-panel="' + tab.dataset.tab + '"]');
    if (!panneau) return;
    let aFaire = 0, total = 0;
    // Comptes et plateformes : on ne remplit que ce qu'on utilise. « 13 a faire »
    // laissait croire qu'il fallait regler tous les sites.
    const auChoix = /^(comptes|plateformes)$/.test(tab.dataset.tab);
    let prets = 0;

    panneau.querySelectorAll('.config-section').forEach(function (section) {
      if (section.classList.contains('info')) return;
      // Les champs marques data-opt (tarif propose, date de disponibilite) ne
      // comptent pas : vides, ils ont un comportement par defaut voulu, et les
      // faire clignoter en ambre reviendrait a signaler un probleme inexistant.
      const champs = [].slice.call(section.querySelectorAll('input[name], textarea[name]'))
        .filter(function (c) { return !c.hasAttribute('data-opt'); });
      let badge = section.querySelector('.section-etat');
      const titre = section.querySelector('.config-section-title');
      if (!titre) return;
      if (!badge) {
        badge = document.createElement('span');
        badge.className = 'section-etat';
        titre.appendChild(badge);
      }
      const optionnelle = section.hasAttribute('data-optionnel');
      marquerFacultative(titre, optionnelle);

      // Cartes sans champ obligatoire : elles restaient grises meme une fois
      // renseignees, comme s'il y manquait quelque chose.
      //  - data-etat-champ pointe l'element temoin quand le contenu n'est pas
      //    un champ nomme (le CV depose, l'editeur de regles) ;
      //  - sinon on regarde les champs data-opt, seuls presents sur les cartes
      //    entierement facultatives (2Captcha, fichiers de sortie).
      // Vertes une fois remplies, « Facultatif » tant qu'elles sont vides, et
      // jamais comptees dans le compteur de l'onglet.
      if (!champs.length) {
        const temoin = section.getAttribute('data-etat-champ');
        const optionnels = [].slice.call(section.querySelectorAll('input[name], textarea[name]'));
        let rempli = null;
        if (temoin) {
          const el = document.querySelector(temoin);
          const brut = el ? (el.value !== undefined ? el.value : el.textContent) : '';
          rempli = String(brut || '').trim() !== '';
        } else if (optionnels.length) {
          // Une bascule eteinte ou un nombre livre par defaut n'est pas une carte remplie.
          rempli = optionnels.some(function (c) { return c.type === 'checkbox' ? c.checked : c.type !== 'number' && String(c.value || '').trim() !== ''; });
        }
        // Rien a mesurer du tout, ou facultatif et vide : la marque du titre
        // dit deja ce qu'il faut, un badge de plus n'ajouterait rien.
        if (rempli === null || !rempli) { badge.remove(); return; }
        badge.className = 'section-etat ok';
        badge.textContent = 'Complet';
        return;
      }

      const remplis = champs.filter(function (c) {
        if (String(c.value || '').trim() !== '') return true;
        // Recherche n°1 vide mais n°2 ou n°3 renseignee : le robot a bien un
        // lien a parcourir, la carte ne doit donc pas passer en ambre.
        const groupe = c.closest('.urls-recherche');
        return !!groupe && [].slice.call(groupe.querySelectorAll('input'))
          .some(function (a) { return String(a.value || '').trim() !== ''; });
      }).length;
      // Les cles IA se suffisent a une : afficher « 1/3 » en ambre laisserait
      // croire a un reglage incomplet alors que tout fonctionne.
      const requis = Number(section.getAttribute('data-min')) || champs.length;
      const complet = remplis >= requis;
      const saisis = champs.filter(function (c) { return c.type !== 'number'; });
      const commencee = saisis.some(function (c) { return String(c.value || '').trim() !== ''; });
      if (auChoix && !saisis.length) { badge.remove(); return; }

      if (complet) {
        badge.className = 'section-etat ok';
        badge.textContent = 'Complet';
      } else if (optionnelle) {
        // « Facultatif » est deja ecrit dans le titre : un second badge a
        // droite ne faisait que le repeter.
        badge.remove();
      } else if (auChoix && !commencee && !complet) {
        badge.className = 'section-etat opt';
        badge.textContent = 'Pas utilisé';
      } else {
        badge.className = 'section-etat todo';
        badge.textContent = remplis ? 'À compléter (' + remplis + '/' + champs.length + ')' : 'À remplir';
      }
      if (!optionnelle) {
        total++;
        if (complet) prets++;
        else if (!auChoix || commencee) aFaire++;
      }
    });

    let compteur = tab.querySelector('.nav-etat');
    if (!compteur) {
      compteur = document.createElement('span');
      compteur.className = 'nav-etat';
      tab.appendChild(compteur);
    }
    if (!total) { compteur.remove(); return; }
    if (auChoix && !prets && !aFaire) aFaire = 1;
    compteur.textContent = aFaire ? aFaire : '✓';
    compteur.className = 'nav-etat' + (aFaire ? ' todo' : ' ok');
    compteur.title = !aFaire ? 'C’est bon' : auChoix && !prets ? 'Il en faut au moins un' : aFaire + ' à compléter';
  });
  majPuces();
}

// ---------- Reglages : chargement de la config ----------
async function chargerReglages() {
  const config = await fetch('/api/config').then(function (r) { return r.json(); }).catch(function () { return {}; });
  document.querySelectorAll('#form-config input[name], #form-config select[name]').forEach(function (champElem) {
    const parts = champElem.name.split('.');
    const section = parts[0], champ = parts[1];
    if (!config[section] || config[section][champ] === undefined) {
      // Abandonne puis rouvert : l'ecran remontre ce qui est enregistre, pas la saisie abandonnee.
      if (champElem.type !== 'checkbox' && champElem.tagName === 'INPUT') champElem.value = '';
      return;
    }
    const valeur = config[section][champ];
    // Un interrupteur porte un booleen, pas une chaine : lui poser .value
    // laisserait toutes les bascules eteintes quelle que soit la config.
    if (champElem.type === 'checkbox') champElem.checked = valeur === true || valeur === 'true';
    else { champElem.value = valeur; champElem.dataset.charge = valeur; }
  });

  const presents = await fetch('/api/verification').then(function (r) { return r.json(); }).catch(function () { return {}; });
  document.getElementById('cv-current').textContent = (presents.cv_pdf && config.fichiers && config.fichiers.cvPdf)
    ? 'Actuellement : ' + config.fichiers.cvPdf : '';

  const regles = await fetch('/api/regles').then(function (r) { return r.json(); }).catch(function () { return { contenu: '' }; });
  // Un texte modifie mais pas encore enregistre survit a la fermeture.
  const zoneRegles = document.getElementById('regles-textarea');
  if (!zoneRegles.value || zoneRegles.value === reglesDisque) { zoneRegles.value = regles.contenu || ''; reglesDisque = zoneRegles.value; }

  // Les boutons d'aide sont greffes une fois les champs presents dans la page.
  greffrerAides();
  construireChoixCartes();
  const secours = document.getElementById('cles-secours');
  if ([].some.call(secours.querySelectorAll('input'), function (c) { return c.value; })) secours.open = true;
  majEtatsReglages();
  reglagesAJour();

  const csvInfo = await fetch('/api/csv-apercu').then(function (r) { return r.json(); }).catch(function () { return { existe: false }; });
  document.getElementById('csv-status').textContent = csvInfo.existe
    ? csvInfo.nbOffres + ' offre(s) déjà enregistrée(s)' : csvInfo.erreur || 'Pas encore créé';
}

// Ouverture, eventuellement sur un onglet precis : c'est ce qu'appelle la
// pastille « A renseigner » d'une tuile du tableau de bord.
async function ouvrirReglages(onglet) {
  ouvrirModal('modal-config');
  if (onglet) activerOngletReglages(onglet);
  await chargerReglages();
}
document.getElementById('btn-config').addEventListener('click', function () { direReglages(''); _vise = null; ouvrirReglages(); });
document.getElementById('form-config').addEventListener('input', majEtatsReglages);

// ---------- Reglages : enregistrement ----------
// On repart de la config existante. Un champ vide par l'utilisateur est efface,
// sauf les nombres (seuils, plafonds) et les noms de fichiers.
document.getElementById('form-config').addEventListener('submit', async function (e) {
  e.preventDefault();
  // Un champ refuse dans un onglet cache bloquait l'enregistrement sans un mot.
  const fautif = this.querySelector('input:invalid, select:invalid');
  if (fautif) {
    activerOngletReglages(fautif.closest('.config-panel').dataset.panel);
    const carte = fautif.closest('[data-pf]');
    if (carte && !fautif.getClientRects().length) montrerCarte(fautif.closest('.config-panel'), nomDeCarte(carte));
    direReglages('Non enregistré : ' + (fautif.type === 'email' ? 'cette adresse e-mail est incomplète.' : 'cette valeur est hors limites.'), 'ko');
    setTimeout(function () { fautif.focus(); fautif.reportValidity(); }, 60);
    return;
  }
  const config = await fetch('/api/config').then(function (r) { return r.json(); }).catch(function () { return {}; });
  document.querySelectorAll('#form-config input[name], #form-config select[name]').forEach(function (champElem) {
    const parts = champElem.name.split('.');
    const section = parts[0], champ = parts[1];
    // Un interrupteur eteint est une valeur, pas un champ vide : il doit
    // s'enregistrer, sinon on ne pourrait plus jamais l'eteindre.
    if (champElem.type === 'checkbox') {
      if (!config[section]) config[section] = {};
      config[section][champ] = champElem.checked;
      return;
    }
    const brut = champElem.value.trim();
    // Les recherches 2 et 3 doivent pouvoir etre retirees : sans cette
    // exception, on saurait en ajouter une mais jamais en enlever.
    const effacable = /\.jobsUrl[23]$/.test(champElem.name);
    if (brut === '' && !effacable && !champElem.dataset.charge) return;
    // Un seuil ou un nom de fichier vide n'a pas de sens : l'ancien revient.
    if (brut === '' && (champElem.type === 'number' || section === 'fichiers')) { champElem.value = champElem.dataset.charge || ''; return; }
    if (!config[section]) config[section] = {};
    config[section][champ] = (champElem.type === 'number' && brut !== '') ? Number(brut) : champElem.value;
    champElem.dataset.charge = champElem.value;
  });
  const statusEl = document.getElementById('config-status');
  if (!(await enregistrer('/api/config', config, statusEl))) return;
  // « Enregistré » s'affichait alors que les regles modifiees dans le meme
  // ecran ne l'etaient pas : elles avaient leur propre bouton.
  const regles = document.getElementById('regles-textarea').value;
  if (regles !== reglesDisque) {
    if (!(await enregistrer('/api/regles', { contenu: regles }, statusEl))) return;
    reglesDisque = regles;
  }
  const enPartant = document.getElementById('reglages-pied').classList.contains('a-garder');
  reglagesAJour();
  if (enPartant) { document.getElementById('modal-config').classList.remove('open'); majEtatsPlateformes(); }
  else proposerSuite();

  // Le tableau de bord derriere la fenetre reflete aussitot ce qui vient
  // d'etre enregistre : l'etat des prerequis (les tuiles : proposerSuite).
  verifierPrerequis();
  majEtatsReglages();
});

// ---------- Afficher / masquer les mots de passe par panneau ----------
document.querySelectorAll('[data-voir-mdp]').forEach(function (caseVoir) {
  caseVoir.addEventListener('change', function () {
    const panneau = caseVoir.closest('.config-panel');
    panneau.querySelectorAll('input[data-secret]').forEach(function (input) {
      input.type = caseVoir.checked ? 'text' : 'password';
    });
  });
});

// ---------- Glisser-deposer du CV ----------
const dropzone = document.getElementById('cv-dropzone');
const cvInput = document.getElementById('cv-input');
async function envoyerCv(fichier) {
  if (!fichier || !/\\.pdf$/i.test(fichier.name)) {
    document.getElementById('cv-current').textContent = 'Seuls les fichiers PDF sont acceptés.';
    return;
  }
  document.getElementById('cv-current').textContent = 'Envoi en cours...';
  const donneesBase64 = await new Promise(function (resolve, reject) {
    const reader = new FileReader();
    reader.onload = function () { resolve(reader.result.split(',')[1]); };
    reader.onerror = reject;
    reader.readAsDataURL(fichier);
  });
  const reponse = await fetch('/api/upload-cv', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ nomFichier: fichier.name, donneesBase64: donneesBase64 }),
  }).then(function (r) { return r.json(); }).catch(function () { return { erreur: "Échec de l'envoi." }; });
  document.getElementById('cv-current').textContent = reponse.ok
    ? '✓ CV mis à jour : ' + reponse.nomFichier : (reponse.erreur || "Échec de l'envoi.");
  if (reponse.ok) { proposerSuite(); verifierPrerequis(); window.dispatchEvent(new Event('apost-cv')); }
  // La pastille de la carte CV se lit sur ce texte : sans ce rappel, elle
  // resterait grise jusqu'a la prochaine ouverture des Reglages.
  majEtatsReglages();
}
dropzone.addEventListener('click', function () { cvInput.click(); });
dropzone.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); cvInput.click(); } });
cvInput.addEventListener('click', function (e) { e.stopPropagation(); });
cvInput.addEventListener('change', function () { envoyerCv(cvInput.files[0]); });
['dragenter', 'dragover'].forEach(function (evt) {
  dropzone.addEventListener(evt, function (e) { e.preventDefault(); dropzone.classList.add('dragover'); });
});
['dragleave', 'drop'].forEach(function (evt) {
  dropzone.addEventListener(evt, function (e) { e.preventDefault(); dropzone.classList.remove('dragover'); });
});
dropzone.addEventListener('drop', function (e) { envoyerCv(e.dataTransfer.files[0]); });

// ---------- Regles.txt ----------
var reglesDisque = '';
document.getElementById('btn-save-regles').addEventListener('click', async function () {
  const statusEl = document.getElementById('regles-status');
  const contenu = document.getElementById('regles-textarea').value;
  if (!(await enregistrer('/api/regles', { contenu: contenu }, statusEl))) return;
  reglesDisque = contenu;
  // Les champs des autres onglets, eux, attendent toujours leur bouton.
  if (_reglagesLus !== null) _reglagesLus = _reglagesLus.slice(0, _reglagesLus.length - _reglesLues.length) + contenu;
  _reglesLues = contenu;
  proposerSuite();
});

// ---------- Ouvrir Suivi.csv / rapport.html depuis les reglages ----------
document.getElementById('btn-open-csv').addEventListener('click', async function () {
  const statusEl = document.getElementById('csv-status');
  const reponse = await fetch('/api/ouvrir-csv', { method: 'POST' }).then(function (r) { return r.json(); }).catch(function () { return {}; });
  if (reponse.erreur) statusEl.textContent = reponse.erreur;
});
document.getElementById('btn-open-rapport-config').addEventListener('click', async function () {
  const statusEl = document.getElementById('rapport-status');
  const reponse = await fetch('/api/ouvrir-rapport', { method: 'POST' }).then(function (r) { return r.json(); }).catch(function () { return {}; });
  statusEl.textContent = reponse.erreur || 'Ouvert ✓';
  setTimeout(function () { statusEl.textContent = ''; }, 2500);
});

// ---------- Mise a jour depuis un zip ----------
document.getElementById('btn-maj').addEventListener('click', function () {
  document.getElementById('maj-zip').click();
});
document.getElementById('maj-zip').addEventListener('change', async function () {
  const fichier = this.files && this.files[0];
  this.value = '';
  if (!fichier) return;
  const statusEl = document.getElementById('maj-status');
  const bouton = document.getElementById('btn-maj');
  bouton.disabled = true;
  statusEl.style.color = '';
  statusEl.textContent = 'Mise à jour en cours… (jusqu’à quelques minutes si des modules sont à installer)';
  try {
    const r = await fetch('/api/mise-a-jour', { method: 'POST', headers: { 'Content-Type': 'application/zip' }, body: fichier });
    const d = await r.json().catch(function () { return {}; });
    if (!r.ok || d.erreur) throw new Error(d.erreur || 'HTTP ' + r.status);
    let msg = 'Mise à jour faite : ' + d.modifies + ' fichier(s) remplacé(s), ' + d.ajoutes + ' ajouté(s).';
    if (d.npm && !d.npm.ok) msg += ' Installation des modules échouée : relance lancer-launcher.bat.';
    else if (d.npm) msg += ' Modules installés.';
    statusEl.textContent = msg + ' Ferme le launcher et relance-le.';
  } catch (e) {
    statusEl.style.color = 'var(--red-fg, #d33)';
    statusEl.textContent = 'Échec : ' + e.message;
  } finally {
    bouton.disabled = false;
  }
});

// ---------- Prompt IA pour generer Regles.txt ----------
// Le meme questionnaire que l'assistant integre, pour qui prefere le derouler
// dans Claude, ChatGPT ou Mistral. Les deux chemins doivent produire un fichier
// de meme profondeur : un bareme chiffre en tranches, pas des appreciations.
const PROMPT_REGLES_IA = [
  'Tu es un expert du recrutement IT et freelance. Aide-moi a construire mon fichier « Regles.txt », qui sert a un outil automatise pour noter chaque offre d\\'emploi de 0 a 100 selon mon profil.',
  '',
  'DEROULEMENT',
  'Pose-moi les questions ci-dessous une par une, en attendant ma reponse a chaque fois. Ne passe jamais plusieurs questions d\\'un coup. Si une reponse est vague ou tient en un mot, demande-moi de preciser avant de continuer : un bareme construit sur des reponses molles ne vaut rien.',
  '',
  'PARTIE 1 : mon identite',
  '1. Mon prenom et mon nom',
  '2. Mon numero de telephone',
  '3. Mon adresse e-mail',
  '4. Ma ville ou region de residence',
  '',
  'PARTIE 2 : ma remuneration et mon statut',
  '5. Le statut que je cherche (CDI, freelance, portage, CDD), et ceux que j\\'accepte quand meme',
  '6. Le montant en dessous duquel je refuse sans discuter, en TJM et/ou en salaire brut annuel',
  '7. Le montant a partir duquel une offre devient vraiment interessante',
  '8. Ce qu\\'il faut faire quand l\\'annonce n\\'affiche aucun salaire',
  '',
  'PARTIE 3 : lieu, trajet et teletravail',
  '9. D\\'ou je pars le matin, et le temps de trajet maximum que j\\'accepte, porte a porte',
  '10. Les villes ou zones que j\\'accepte, et celles que je refuse meme bien payees',
  '11. Le teletravail minimum, le rythme ideal, et si le 100 % sur site est redhibitoire',
  '12. Les deplacements et astreintes que j\\'accepte, et ceux que je refuse',
  '',
  'PARTIE 4 : le poste que je vise',
  '13. Les intitules que je vise, et ceux qui doivent etre traites comme equivalents',
  '14. Les intitules que je refuse d\\'office, meme bien payes',
  '15. Les missions ou technologies que je ne veux plus faire',
  '16. Le management, l\\'avant-vente, le budget : ce que je veux, ce que j\\'accepte, ce que je refuse',
  '17. Mon metier actuel, mon nombre d\\'annees d\\'experience, mes competences et mes certifications',
  '18. Les missions que j\\'ai reellement menees, avec un resultat concret quand c\\'est possible',
  '',
  'PARTIE 5 : le contexte de travail',
  '19. Le type d\\'employeur qui me convient (ESN, client final, editeur, startup, grand groupe, public) et celui qui me fait fuir',
  '20. Les secteurs que je privilegie, ceux que j\\'evite, et pourquoi',
  '',
  'PARTIE 6 : mes lignes rouges',
  '21. Mon niveau reel d\\'anglais a l\\'ecrit et a l\\'oral, et ce que ca change',
  '22. Les diplomes, certifications et habilitations que j\\'ai, que je prepare, ou que je n\\'aurai pas',
  '23. Tout ce qui me ferait refuser une offre au premier coup d\\'oeil',
  '24. Ma disponibilite et mon preavis',
  '',
  'PARTIE 7 : ce qui doit peser le plus',
  '25. Parmi experience, metier, competences techniques, missions deja menees, secteur et savoir-etre : les deux qui doivent peser le plus, et celui qui doit peser le moins',
  '26. Les deux ou trois realisations de mon parcours qui doivent compter a chaque fois',
  '27. Ce qui me fait dire « celle-la, je la veux » en lisant une annonce',
  '',
  'PARTIE 8 : mon CV',
  '28. Demande-moi de coller mon CV complet en texte brut',
  '',
  'CE QUE TU DOIS PRODUIRE',
  'Quand tu as toutes mes reponses, genere le fichier complet, pret a copier-coller dans un fichier texte. Respecte exactement cette structure et ces intitules, car un programme les relit automatiquement :',
  '',
  'IDENTITE',
  'Nom : <prenom et nom>',
  'Telephone : <numero>',
  'E-mail : <adresse>',
  'Adresse : <ville ou region de depart>',
  'Statut recherche : <et ce qui est accepte a defaut>',
  'Disponibilite : <date ou delai, preavis>',
  '',
  'PROFIL DE REFERENCE',
  'Metier vise, intitules acceptes comme equivalents, intitules a refuser, annees d\\'experience, competences coeur de metier, competences secondaires, competences a developper, secteurs connus, langues.',
  '',
  'BAREME DE SCORING SUR 100 POINTS',
  'Sept criteres, dont le dernier est une deduction. Repartis les points selon ce que j\\'ai dit peser le plus et le moins, en restant proche de cette base : experience 20, metier 20, competences techniques 25, missions deja realisees 15, secteur 5, savoir-etre 5, contraintes -10.',
  'Pour chaque critere, ecris ce qu\\'il faut chercher dans le texte de l\\'offre en nommant les formulations reellement employees par les annonces, un bareme chiffre en tranches (« 18-20 points si..., 12-17 si..., 5-11 si..., 0-4 si... ») et jamais une appreciation vague, puis quoi faire quand l\\'offre ne dit rien sur ce critere. Nomme mes technologies, mes intitules et mes secteurs un par un : le programme ne connait rien d\\'autre que ce fichier.',
  '',
  'SIGNAUX POSITIFS',
  'Ce qui doit faire monter la note : les elements qui reprennent exactement mes realisations marquantes, ce que j\\'ai decrit comme un coup de coeur, la remuneration au-dessus de ma cible, le teletravail ideal. Chiffre chaque bonus, sans jamais depasser 100 au total.',
  '',
  'PENALITES',
  'Ce qui retire des points sans ecarter l\\'offre : trajet au-dela de mon maximum, technologies dont je ne veux plus, langue exigee au-dela de mon niveau, certification demandee que je n\\'ai pas, deplacements ou astreintes mal toleres. Chiffre chaque penalite.',
  '',
  'EXCLUSIONS AUTOMATIQUES',
  'Les cas ou l\\'offre est ecartee d\\'emblee : remuneration sous mon plancher, statut refuse, intitule refuse, zone refusee, contrainte redhibitoire. Ecris pour chacun la formulation a reperer dans l\\'annonce, et precise que le score ne depasse alors pas 20 et que la justification doit nommer l\\'exclusion declenchee.',
  '',
  'QUAND L\\'OFFRE NE DIT RIEN',
  'Salaire absent, teletravail non precise, lieu vague, duree inconnue : dis pour chacun s\\'il faut rester neutre, penaliser legerement, ou estimer. Interdit d\\'inventer une information absente de l\\'annonce.',
  '',
  'SEUILS DE DECISION',
  'Ce que chaque tranche de score signifie concretement, en quatre ou cinq paliers, avec l\\'action correspondante.',
  '',
  'CONSIGNES DE NOTATION',
  'Cinq a huit regles courtes : ne pas confondre la presence d\\'un mot-cle et une vraie competence, tenir compte du niveau de seniorite reel derriere l\\'intitule, se mefier des annonces d\\'ESN qui listent tout le catalogue, justifier chaque score par des elements cites de l\\'offre, ne jamais compenser une exclusion par un bon score ailleurs.',
  '',
  'CV DE REFERENCE',
  'Mon CV complet en texte brut, recopie tel quel, sans resume ni reformulation.',
  '',
  'CONSIGNES DE REDACTION',
  'Ecris en francais clair, en phrases courtes, sans jargon inutile. Du texte brut : pas de tableau, pas de markdown, pas d\\'asterisques, des tirets pour les listes. Reprends mes reponses telles que je te les ai donnees, sans rien inventer ni extrapoler. Si je n\\'ai pas repondu a une question, ecris « non renseigne » et dis comment noter en son absence, plutot que de combler par une supposition.'
].join('\\n');

// ---------- Aide contextuelle : un bouton par champ des Reglages ----------
// Pilote par un dictionnaire plutot que par 38 modifications dans le HTML :
// ajouter un champ plus tard ne demande qu'une entree ici.
// Chaque entree dit QUOI mettre, COMMENT l'obtenir, et donne un EXEMPLE.
var AIDE_URL_RECHERCHE = function (site, adresse, exemple) {
  return {
    quoi: "L'adresse de ta page de resultats, filtres compris. Le robot ouvre exactement cette page et lit les offres qui s'y trouvent : ce que tu ne vois pas ici, il ne le verra pas non plus.",
    comment: "Va sur " + site + ", applique tes filtres (metier, lieu, type de contrat, teletravail), lance la recherche, puis copie l'adresse complete depuis la barre du navigateur et colle-la ici.",
    exemple: exemple,
    adresse: adresse,
  };
};
var AIDE_SEUIL = function (quoiAuDessus) {
  return {
    quoi: "Le score sur 100 a partir duquel le robot " + quoiAuDessus + ". En dessous, l'offre est seulement enregistree dans Suivi.csv, sans rien envoyer.",
    comment: "Commence a 70 et ajuste apres quelques passages : si tu recois trop d'offres hors sujet, monte a 80. Si le robot ne postule presque jamais, descends a 60. Le score vient de tes regles de matching.",
    exemple: "70",
  };
};

var AIDES = {
  'freework.email': { quoi: "L'adresse e-mail de ton compte FreeWork.", comment: "La meme que celle avec laquelle tu te connectes sur free-work.com. Le robot s'en sert pour ouvrir ta session et postuler en ton nom.", exemple: "prenom.nom@exemple.fr" },
  'freework.password': { quoi: "Le mot de passe de ton compte FreeWork.", comment: "Il reste sur ton ordinateur, dans config/config.json, qui n'est jamais envoye sur GitHub. Si la connexion echoue, le robot te laisse 3 minutes pour la terminer a la main.", exemple: "" },
  'freework.jobsUrl': AIDE_URL_RECHERCHE("free-work.com, onglet Missions", "free-work.com", "https://www.free-work.com/fr/tech-it/jobs?contracts=contractor&locations=fr~ile-de-france~~"),
  'freework.scoreThresholdLettre': AIDE_SEUIL("redige une lettre et postule"),

  'linkedin.email': { quoi: "L'adresse e-mail de ton compte LinkedIn.", comment: "LinkedIn demande souvent un code de verification a la premiere connexion. Renseigne aussi ton compte Gmail plus bas : le robot ira lire le code tout seul.", exemple: "prenom.nom@exemple.fr" },
  'linkedin.password': { quoi: "Le mot de passe de ton compte LinkedIn.", comment: "Stocke uniquement sur ton ordinateur. Si LinkedIn demande une verification que le robot ne sait pas passer, il te laisse la main dans le navigateur.", exemple: "" },
  'linkedin.telephone': { quoi: "Ton numero de telephone, tel qu'il doit apparaitre dans les candidatures LinkedIn.", comment: "Les formulaires Candidature Simplifiee le demandent presque toujours. Ecris-le comme tu le donnerais a un recruteur.", exemple: "06 12 34 56 78" },
  'linkedin.motsCles': { quoi: "Le metier ou les mots-cles que le robot tape dans la recherche LinkedIn.", comment: "Il ne garde que les offres en Candidature simplifiee. Un intitule precis donne de meilleurs resultats qu'une liste de mots.", exemple: 'assistant administratif' },
  'linkedin.lieu': { quoi: "La ville ou la region de la recherche LinkedIn.", comment: "Laisse vide pour chercher partout ou LinkedIn te situe.", exemple: 'Lyon' },
  'linkedin.scoreThresholdCandidature': AIDE_SEUIL("envoie une Candidature Simplifiee"),
  'linkedin.maxCandidaturesParJour': { quoi: "Le nombre maximum de candidatures envoyees en un seul passage.", comment: "LinkedIn limite les envois et peut restreindre un compte qui postule trop vite. 25 par jour est un rythme que le site tolere bien. Le robot s'arrete des que le plafond est atteint.", exemple: "25" },

  'francetravail.identifiant': { quoi: "Ton identifiant France Travail.", comment: "C'est en general ton adresse e-mail, ou ton numero d'identifiant a 11 caracteres. Le meme que sur candidat.francetravail.fr.", exemple: "prenom.nom@exemple.fr" },
  'francetravail.password': { quoi: "Ton mot de passe France Travail.", comment: "Le site envoie un code de securite par e-mail a chaque connexion. Renseigne ton compte Gmail plus bas pour que le robot aille le chercher seul.", exemple: "" },
  'francetravail.jobsUrl': AIDE_URL_RECHERCHE("candidat.francetravail.fr, page Offres d'emploi", "candidat.francetravail.fr", "https://candidat.francetravail.fr/offres/recherche?lieux=11R&motsCles=rssi&rayon=10"),
  'francetravail.scoreThresholdCandidature': AIDE_SEUIL("postule directement sur France Travail"),

  'freelancecom.email': { quoi: "L'adresse e-mail de ton compte Freelance.com.", comment: "Celle de plateforme.freelance.com. La connexion passe par un controle anti-robot invisible : rien de special a faire de ton cote.", exemple: "prenom.nom@exemple.fr" },
  'freelancecom.password': { quoi: "Le mot de passe de ton compte Freelance.com.", comment: "Stocke uniquement sur ton ordinateur.", exemple: "" },
  'freelancecom.jobsUrl': AIDE_URL_RECHERCHE("plateforme.freelance.com, Recherche de missions", "plateforme.freelance.com", "https://plateforme.freelance.com/freelance/missions/search?q=cybersecurite&remotes=60"),
  'freelancecom.scoreThresholdCandidature': AIDE_SEUIL("envoie ta candidature"),
  'freelancecom.tjmPropose': { quoi: "Le tarif journalier inscrit sur chaque candidature Freelance.com.", comment: "Laisse vide pour garder celui de ton profil Freelance.com. Renseigne-le seulement si tu veux proposer autre chose que ton tarif habituel.", exemple: "600" },
  'freelancecom.disponibilite': { quoi: "La date a partir de laquelle tu peux commencer une mission.", comment: "Laisse vide et le robot inscrira la date du jour ou il postule, ce qui revient a dire disponible immediatement. Formats acceptes : JJ/MM/AAAA ou AAAA-MM-JJ.", exemple: "15/09/2026" },

  'indeed.jobsUrl': AIDE_URL_RECHERCHE("fr.indeed.com", "fr.indeed.com", "https://fr.indeed.com/jobs?q=rssi&l=Paris&fromage=7"),
  'indeed.scoreThresholdLettre': AIDE_SEUIL("prepare une lettre et postule"),
  'indeed.captchaApiKey': { quoi: "Une cle 2Captcha, pour resoudre les controles anti-robot d'Indeed.", comment: "Elle ne sert que si l'interrupteur au-dessus est allume. C'est le seul service payant du projet, et il est facultatif : sans lui, le robot te laisse resoudre le controle a la main dans le navigateur. Cle a creer sur 2captcha.com.", exemple: "" },

  'lasecu.jobsUrl': AIDE_URL_RECHERCHE("lasecurecrute.fr", "lasecurecrute.fr", "https://www.lasecurecrute.fr/recherche?famillesMetier=ITD&regions=11&typesContrat=CDI"),
  'lasecu.scoreThresholdCandidature': AIDE_SEUIL("remplit le formulaire et postule"),

  'lehibou.jobsUrl': AIDE_URL_RECHERCHE("lehibou.com", "lehibou.com", "https://www.lehibou.com/missions-freelance?search=cybersecurite"),
  'lehibou.scoreThresholdCandidature': AIDE_SEUIL("postule a la mission"),

  'apec.identifiant': { quoi: "L'adresse e-mail de ton espace candidat Apec.", comment: "La meme que sur apec.fr, bouton « Mon espace ». Le robot s'en sert pour ouvrir ta session et postuler en ton nom.", exemple: "prenom.nom@exemple.fr" },
  'apec.password': { quoi: "Le mot de passe de ton espace candidat Apec.", comment: "Stocke uniquement sur ton ordinateur, dans config/config.json. Si l'Apec met ses conditions generales a jour, le robot s'arrete et te laisse les accepter toi-meme : c'est un accord juridique.", exemple: "" },
  'apec.jobsUrl': AIDE_URL_RECHERCHE("apec.fr, Rechercher une offre", "apec.fr", "https://www.apec.fr/candidat/recherche-emploi.html/emploi?lieux=711&motsCles=rssi&salaireMinimum=60"),
  'apec.scoreThresholdCandidature': AIDE_SEUIL("postule a l'offre depuis l'Apec"),

  'kicklox.jobsUrl': AIDE_URL_RECHERCHE("app.kicklox.com, page Offres", "app.kicklox.com", "https://app.kicklox.com/missions?query=cybersecurite"),
  'kicklox.scoreThresholdCandidature': AIDE_SEUIL("postule a la mission"),
  'kicklox.tjmPropose': { quoi: "Le tarif journalier inscrit sur chaque candidature Kicklox.", comment: "Laisse vide et le robot garde le tarif que Kicklox prerempli depuis ton profil ; s'il n'y en a aucun, il propose le haut de la fourchette annoncee par la mission et l'ecrit dans le journal. Renseigne un montant pour imposer le tien.", exemple: "600" },
  'kicklox.email': { quoi: "L'adresse e-mail de ton compte Kicklox.", comment: "Facultatif : la connexion passe normalement par LinkedIn. Ne remplis ces deux champs que si tu t'es inscrit sur Kicklox avec un mot de passe, pour servir de secours quand LinkedIn demande une verification.", exemple: "prenom.nom@exemple.fr" },
  'kicklox.password': { quoi: "Le mot de passe de ton compte Kicklox.", comment: "Facultatif, utilise seulement si la connexion LinkedIn echoue. Stocke uniquement sur ton ordinateur, dans config/config.json.", exemple: "" },

  'hellowork.jobsUrl': AIDE_URL_RECHERCHE("hellowork.com", "hellowork.com", "https://www.hellowork.com/fr-fr/emploi/recherche.html?k=rssi&l=Paris"),
  'hellowork.scoreThresholdCandidature': AIDE_SEUIL("postule a l'offre"),

  'lesjeudis.jobsUrl': AIDE_URL_RECHERCHE("lesjeudis.com, page Offres d'emploi", "lesjeudis.com", "https://lesjeudis.com/jobs?search=cybersecurite&geo_location=Ile-de-France%2C+France"),
  'lesjeudis.scoreThresholdCandidature': AIDE_SEUIL("postule a l'offre depuis Les Jeudis"),
  'lesjeudis.email': { quoi: "L'adresse e-mail de ton compte Les Jeudis.", comment: "Facultatif : la connexion passe normalement par LinkedIn. Ne remplis ces deux champs que si tu t'es inscrit sur lesjeudis.com avec un mot de passe, pour servir de secours quand LinkedIn demande une verification.", exemple: "prenom.nom@exemple.fr" },
  'lesjeudis.password': { quoi: "Le mot de passe de ton compte Les Jeudis.", comment: "Facultatif, utilise seulement si la connexion LinkedIn echoue. Stocke uniquement sur ton ordinateur, dans config/config.json.", exemple: "" },

  'meteojob.jobsUrl': AIDE_URL_RECHERCHE("meteojob.com, page Offres d'emploi", "meteojob.com", "https://www.meteojob.com/jobs/search?what=cybersecurite&where=Ile-de-France"),
  'meteojob.scoreThresholdCandidature': AIDE_SEUIL("postule a l'offre depuis Meteojob"),
  'meteojob.email': { quoi: "L'adresse e-mail de ton compte Meteojob.", comment: "Facultatif : la connexion passe normalement par LinkedIn. Ne remplis ces deux champs que si tu t'es inscrit sur meteojob.com avec un mot de passe, pour servir de secours quand LinkedIn demande une verification.", exemple: "prenom.nom@exemple.fr" },
  'meteojob.password': { quoi: "Le mot de passe de ton compte Meteojob.", comment: "Facultatif, utilise seulement si la connexion LinkedIn echoue. Stocke uniquement sur ton ordinateur, dans config/config.json.", exemple: "" },

  'wttj.scoreThresholdLettre': { quoi: "Le score a partir duquel une offre Welcome to the Jungle est signalee comme interessante.", comment: "Ce robot ne postule jamais : les candidatures passent par des sites externes. Il repere, note, et prepare une lettre que tu enverras toi-meme. Le seuil sert donc a trier ce qui merite ton temps.", exemple: "70" },

  'servicepublic.jobsUrl': AIDE_URL_RECHERCHE("choisirleservicepublic.gouv.fr, page Nos offres", "choisirleservicepublic.gouv.fr", "https://choisirleservicepublic.gouv.fr/nos-offres/filtres/localisation/208/domaine/3522/"),
  'servicepublic.scoreThresholdLettre': { quoi: "Le score a partir duquel une offre du service public est marquee « a candidater ».", comment: "Ce robot ne postule jamais : chaque administration a son propre formulaire, et beaucoup demandent un envoi par e-mail. Il repere, note, prepare la lettre, et le suivi indique ou envoyer le dossier. Le seuil sert a trier ce qui merite ton temps.", exemple: "70" },
  'servicepublic.maxOffresParPassage': { quoi: "Le nombre d'offres analysees a chaque lancement.", comment: "Le site publie plus de mille offres par domaine : sans plafond, un passage durerait des heures et epuiserait le quota IA du jour. Les offres deja enregistrees etant sautees, le lancement suivant reprend la ou celui-ci s'est arrete. Soixante est un bon rythme.", exemple: "60" },

  'ia.groqApiKey': { quoi: "Ta cle Groq, essayee en deuxieme.", comment: "Gratuite. Cree un compte sur console.groq.com, va dans API Keys, cree une cle et colle-la ici. Utile quand Mistral atteint son quota du jour.", exemple: "gsk_..." },
  'ia.mistralApiKey': { quoi: "Ta cle Mistral, le fournisseur d'IA essaye en premier.", comment: "Gratuite. Cree un compte sur console.mistral.ai, onglet API Keys. Une seule des trois cles suffit pour faire tourner le projet, les autres servent de secours quand la premiere atteint sa limite.", exemple: "" },
  'ia.geminiApiKey': { quoi: "Ta cle Google Gemini, essayee en troisieme.", comment: "Gratuite. Va sur aistudio.google.com/apikey, cree une cle et colle-la ici.", exemple: "AIza..." },
  'ia.openrouterApiKey': { quoi: "Ta cle OpenRouter, essayee en quatrieme.", comment: "Gratuite, sans carte. Connecte-toi sur openrouter.ai (Google ou GitHub), menu Keys, Create key. Environ 50 requetes par jour sur les modeles gratuits.", exemple: "sk-or-v1-..." },
  'ia.zaiApiKey': { quoi: "Ta cle Z.ai (modele GLM Flash), essayee en cinquieme.", comment: "Gratuite, sans carte. Cree un compte sur z.ai, puis API Keys. Service heberge en Chine : ton CV et les annonces y sont envoyes pour l'analyse.", exemple: "" },
  'ia.siliconflowApiKey': { quoi: "Ta cle SiliconFlow, essayee en dernier recours.", comment: "Gratuite, sans carte. Cree un compte sur cloud.siliconflow.com, puis API Keys. Seuls les petits modeles sont gratuits. Service heberge en Chine.", exemple: "sk-..." },

  'gmail.email': { quoi: "L'adresse Gmail que le robot consulte.", comment: "Elle sert a deux choses : lire les codes de connexion envoyes par LinkedIn et France Travail, et reperer les reponses des recruteurs pour les remonter dans le suivi.", exemple: "prenom.nom@gmail.com" },
  'gmail.appPassword': { quoi: "Un mot de passe d'application Google, PAS ton mot de passe Gmail habituel.", comment: "Va sur myaccount.google.com/apppasswords, cree un mot de passe d'application, et colle ici le code de 16 caracteres. Google le donne par groupes de 4 : les espaces n'ont pas d'importance. Il ne donne acces qu'a la lecture des messages, et tu peux le revoquer a tout moment.", exemple: "abcd efgh ijkl mnop", note: "La validation en deux etapes doit etre activee sur ton compte Google, sinon la page des mots de passe d'application n'apparait pas." },


  'fichiers.rapportHtml': { quoi: "Le fichier ou le tableau de bord est genere.", comment: "Un chemin relatif au dossier du projet. Laisse la valeur par defaut sauf si tu veux ranger le rapport ailleurs.", exemple: "output/rapport.html" },
};

function ouvrirAide(nomChamp, libelle) {
  var a = AIDES[nomChamp];
  if (!a) return;
  document.getElementById('aide-titre').textContent = libelle || nomChamp;
  var h = '<div class="aide-bloc"><p class="aide-bloc-t"><i class="fa-solid fa-circle-info"></i> Ce que c’est</p><p>' + echapper(a.quoi) + '</p></div>';
  h += '<div class="aide-bloc"><p class="aide-bloc-t"><i class="fa-solid fa-list-check"></i> Comment le remplir</p><p>' + echapper(a.comment) + '</p></div>';
  if (a.exemple) h += '<div class="aide-bloc"><p class="aide-bloc-t"><i class="fa-solid fa-quote-left"></i> Exemple</p><span class="aide-exemple">' + echapper(a.exemple) + '</span></div>';
  if (a.note) h += '<p class="aide-note"><i class="fa-solid fa-triangle-exclamation"></i> ' + echapper(a.note) + '</p>';
  document.getElementById('aide-contenu').innerHTML = h;
  document.getElementById('modal-aide').classList.add('open');
}

// Injection : on parcourt les champs une fois la page prete, et on greffe le
// bouton sur le libelle qui les contient.
function greffrerAides() {
  Object.keys(AIDES).forEach(function (nom) {
    var champ = document.querySelector('[name="' + nom + '"]');
    if (!champ) return;
    var label = champ.closest('label');
    if (!label || label.querySelector('.aide-btn')) return;
    var libelle = (label.childNodes[0] && label.childNodes[0].textContent || nom).trim();
    // Un libelle designe le premier bouton ou champ qu'il contient : des que « ? » est
    // greffe, cliquer le libelle ouvrait l'aide et le champ n'avait plus de nom.
    if (!champ.id) champ.id = 'champ-' + nom.replace(/\\W/g, '-');
    label.htmlFor = champ.id;
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'aide-btn';
    b.textContent = '?';
    b.title = 'Aide : ' + libelle;
    b.setAttribute('aria-label', 'Aide sur le champ ' + libelle);
    b.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      ouvrirAide(nom, libelle);
    });
    // Le label est une colonne flex : insere tel quel, le bouton prendrait sa
    // propre ligne sous le libelle. On les reunit dans une meme ligne flex.
    var texte = null;
    for (var i = 0; i < label.childNodes.length; i++) {
      var n = label.childNodes[i];
      if (n.nodeType === 3 && n.textContent.trim()) { texte = n; break; }
    }
    if (texte) {
      var ligne = document.createElement('span');
      ligne.className = 'aide-ligne';
      label.insertBefore(ligne, texte);
      ligne.appendChild(texte);
      ligne.appendChild(b);
    } else if (champ.parentNode === label) {
      label.insertBefore(b, champ);
    } else {
      label.appendChild(b);
    }
  });
  rangerBadgesLabel();
}

// Le label est une colonne flex : une pastille « obligatoire » posee a la
// suite du libelle prend toute une ligne et s'etire sur la largeur. On la
// ramene sur la ligne du libelle, a cote du bouton d'aide quand il existe.
function rangerBadgesLabel() {
  document.querySelectorAll('#form-config label .oblig, #form-config label .facult').forEach(function (badge) {
    const label = badge.closest('label');
    if (!label) return;
    let ligne = label.querySelector('.aide-ligne');
    if (!ligne) {
      let texte = null;
      for (let i = 0; i < label.childNodes.length; i++) {
        const n = label.childNodes[i];
        if (n.nodeType === 3 && n.textContent.trim()) { texte = n; break; }
      }
      if (!texte) return;
      ligne = document.createElement('span');
      ligne.className = 'aide-ligne';
      label.insertBefore(ligne, texte);
      ligne.appendChild(texte);
    }
    if (badge.parentNode !== ligne) {
      const bouton = ligne.querySelector('.aide-btn');
      if (bouton) ligne.insertBefore(badge, bouton);
      else ligne.appendChild(badge);
    }
  });
}

// ---------- Assistant : l'IA lit le CV, puis pose ses questions ----------
// L'ordre compte : tant que le CV n'est pas lu, aucune question n'est posee.
// C'est ce qui evite qu'on te redemande ton metier ou ton experience.
var assist = { etape: 0, sections: [], page: 0, reponses: {}, regles: '', forcer: false };

function assistEtat(texte, genre) {
  var el = document.getElementById('assist-etat');
  el.className = 'assist-etat' + (genre ? ' ' + genre : '');
  el.innerHTML = genre === 'attente'
    ? '<span class="assist-attente">' + texte + '</span>'
    : texte;
}

function assistFil(n) {
  document.querySelectorAll('#assist-fil li').forEach(function (li) {
    var e = Number(li.dataset.etape);
    li.classList.toggle('actif', e === n);
    li.classList.toggle('faite', e < n);
  });
}

function assistBouton(libelle, actif) {
  var b = document.getElementById('assist-suite');
  b.innerHTML = libelle;
  b.disabled = !actif;
}

function echapper(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Etape 1 : verifier que le CV est lisible avant toute chose.
async function assistEtape1() {
  // Rouvert en cours de questionnaire : on reprend ou il en etait.
  if (assist.etape >= 2 && assist.sections.length) {
    assist.etape = 2;
    document.getElementById('assist-retour').hidden = false;
    assistFil(2);
    assistPage();
    return;
  }
  assist.etape = 1;
  assistFil(1);
  document.getElementById('assist-retour').hidden = true;
  assistBouton('Lecture du CV...', false);
  assistEtat('Lecture de ton CV', 'attente');
  document.getElementById('assist-corps').innerHTML = '';

  var r = await fetch('/api/regles/cv').then(function (x) { return x.json(); })
    .catch(function () { return { ok: false, raison: 'Le launcher ne répond pas.' }; });

  if (!r.ok) {
    document.getElementById('assist-corps').innerHTML =
      '<div class="assist-carte souci"><p class="assist-carte-titre">Impossible de lire ton CV</p><p>' +
      echapper(r.raison) + '</p></div>' +
      '<div class="assist-carte"><p class="assist-carte-titre">Ce qu\\'il faut faire</p>' +
      '<p>Ferme cette fenêtre, dépose ton CV en PDF dans la section « Ton CV » juste au-dessus, puis relance l\\'assistant. ' +
      'Si ton CV est un scan ou une image, réexporte-le depuis Word ou ton éditeur pour qu\\'il contienne du vrai texte.</p></div>';
    assistEtat('', '');
    assistBouton('<i class="fa-solid fa-rotate-right"></i> Réessayer', true);
    return;
  }

  document.getElementById('assist-corps').innerHTML =
    '<div class="assist-carte bien"><p class="assist-carte-titre">CV lu : ' + echapper(r.nomFichier) + '</p>' +
    '<p>' + r.caracteres + ' caractères de texte extraits. L\\'IA va les lire avant de te poser la moindre question.</p></div>' +
    '<div class="assist-carte"><p class="assist-carte-titre">Début du texte extrait</p><p>' +
    echapper(r.apercu).replace(/\\n/g, ' · ') + '…</p></div>';
  assistEtat('', '');
  assistBouton('<i class="fa-solid fa-arrow-right"></i> L\\'IA lit mon CV et prépare ses questions', true);
}

// Etape 2 : le questionnaire. Un socle de questions toujours posees, plus ce
// que l'IA trouve de particulier dans le CV. L'ensemble est trop long pour une
// seule page : il defile section par section, sinon on abandonne au milieu.
async function assistEtape2() {
  assistBouton('Analyse en cours...', false);
  assistEtat('L\\'IA lit ton CV et prépare ses questions', 'attente');

  var r = await fetch('/api/regles/questions', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
  }).then(function (x) { return x.json(); })
    .catch(function () { return { erreur: 'Le launcher ne répond pas.' }; });

  if (r.erreur || !r.sections || !r.sections.length) {
    assistEtat(echapper(r.erreur || 'Réponse inattendue.'), 'souci');
    assistBouton('<i class="fa-solid fa-rotate-right"></i> Réessayer', true);
    return;
  }

  assist.etape = 2;
  assist.sections = r.sections;
  assist.page = 0;
  assist.reponses = {};
  assist.intro = r;
  assistFil(2);
  assistPage();
}

document.addEventListener('input', function (e) { if (String(e.target.id).indexOf('assist-r-') === 0) assistMemoriser(); });

function assistToutesQuestions() {
  return assist.sections.reduce(function (acc, s) { return acc.concat(s.questions); }, []);
}

// Ce qui est saisi reste saisi : on revient volontiers en arriere corriger une
// reponse une fois la question suivante lue.
function assistMemoriser() {
  var sec = assist.sections[assist.page];
  if (!sec) return;
  sec.questions.forEach(function (q) {
    var el = document.getElementById('assist-r-' + q.id);
    if (el) assist.reponses[q.id] = el.value.trim();
  });
}

function assistPage() {
  var sec = assist.sections[assist.page];
  if (!sec) return;
  var toutes = assistToutesQuestions();
  var derniere = assist.page === assist.sections.length - 1;
  assist.forcer = false;

  var html = '';
  if (assist.page === 0 && assist.intro) {
    var nbIa = assist.intro.nbIa || 0;
    html += '<div class="assist-carte bien"><p class="assist-carte-titre">Ton CV a été lu</p>' +
      '<p>' + assist.intro.cvCaracteres + ' caractères analysés. ' + toutes.length +
      ' questions réparties en ' + assist.sections.length + ' étapes' +
      (nbIa ? ', dont ' + nbIa + (nbIa > 1 ? ' tirées' : ' tirée') + ' de ton parcours' : '') +
      '. Elles portent sur ce qu\\'un CV ne dit jamais : ce que tu refuses, ce que tu vises, ce qui doit peser le plus.</p></div>';
    if (assist.intro.avertissement) {
      html += '<div class="assist-carte"><p class="assist-carte-titre">À savoir</p><p>' +
        echapper(assist.intro.avertissement) + '</p></div>';
    }
  }

  html += '<div class="assist-section-tete">' +
    '<span class="assist-section-n">Étape ' + (assist.page + 1) + ' sur ' + assist.sections.length + '</span>' +
    '<h3>' + echapper(sec.nom) + '</h3></div>';

  sec.questions.forEach(function (q) {
    var id = 'assist-r-' + q.id;
    var valeur = echapper(assist.reponses[q.id] || '');
    var champ = q.format === 'long'
      ? '<textarea id="' + id + '" rows="3">' + valeur + '</textarea>'
      : '<input type="text" id="' + id + '" value="' + valeur + '">';
    html += '<div class="assist-q">' +
      '<label class="assist-q-l" for="' + id + '">' + echapper(q.question) +
      (q.requis ? '<span class="assist-req">nécessaire</span>' : '') +
      (q.source === 'ia' ? '<span class="assist-q-badge">tirée de ton CV</span>' : '') +
      '</label>' +
      (q.aide ? '<span class="assist-q-aide">' + echapper(q.aide) + '</span>' : '') +
      champ +
      (q.exemple ? '<span class="assist-q-ex">Exemple : ' + echapper(q.exemple) + '</span>' : '') +
      '</div>';
  });

  document.getElementById('assist-corps').innerHTML = html;
  document.getElementById('assist-corps').scrollTop = 0;
  document.getElementById('assist-retour').hidden = false;
  assistProgression();
  assistBouton(derniere
    ? '<i class="fa-solid fa-wand-magic-sparkles"></i> Rédiger mes règles'
    : '<i class="fa-solid fa-arrow-right"></i> ' + echapper(assist.sections[assist.page + 1].nom), true);
}

// Un compteur plutot qu'un pourcentage : il dit ce qui reste et ce que ca
// change, la ou « 40 % » ne dit rien.
function assistProgression() {
  var toutes = assistToutesQuestions();
  var remplies = toutes.filter(function (q) { return (assist.reponses[q.id] || '').trim(); }).length;
  assistEtat(remplies + ' réponse' + (remplies > 1 ? 's' : '') + ' sur ' + toutes.length +
    ' : plus tu détailles, plus les scores te ressemblent.', '');
}

// Bloquer une fois, pas deux : les questions marquees « nécessaire » font
// vraiment la difference, mais personne ne doit rester coince sur une reponse
// qu'il n'a pas.
function assistSuivant() {
  assistMemoriser();
  var sec = assist.sections[assist.page];
  var oubliees = sec.questions.filter(function (q) { return q.requis && !(assist.reponses[q.id] || '').trim(); });
  if (oubliees.length && !assist.forcer) {
    assist.forcer = true;
    assistEtat('Il reste ' + oubliees.length + ' question' + (oubliees.length > 1 ? 's marquées' : ' marquée') +
      ' « nécessaire » sur cette étape. Sans réponse, le barème reste vague. Réponds, ou reclique pour passer outre.', 'souci');
    return;
  }
  if (assist.page < assist.sections.length - 1) {
    assist.page++;
    assistPage();
    return;
  }
  assistEtape3();
}

function assistPrecedent() {
  if (assist.etape === 3) { assist.etape = 2; assistFil(2); assistPage(); return; }
  if (assist.etape === 2) {
    assistMemoriser();
    if (assist.page > 0) { assist.page--; assistPage(); return; }
    assist.etape = 1;
  }
  return assistEtape1();
}

// Etape 3 : le fichier, relisible et modifiable avant enregistrement.
async function assistEtape3() {
  var reponses = assistToutesQuestions()
    .map(function (q) { return { question: q.question, reponse: assist.reponses[q.id] || '' }; })
    .filter(function (r) { return r.reponse; });
  if (reponses.length === 0) {
    assistEtat('Réponds à au moins une question : sans rien, le barème ne vaudrait rien.', 'souci');
    return;
  }

  assistBouton('Rédaction...', false);
  assistEtat('Rédaction de ton fichier de règles', 'attente');

  var r = await fetch('/api/regles/generer', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reponses: reponses }),
  }).then(function (x) { return x.json(); })
    .catch(function () { return { erreur: 'Le launcher ne répond pas.' }; });

  if (r.erreur || !r.regles) {
    assistEtat(echapper(r.erreur || 'Réponse inattendue.'), 'souci');
    assistBouton('<i class="fa-solid fa-rotate-right"></i> Réessayer', true);
    return;
  }

  assist.etape = 3;
  assist.regles = r.regles;
  assistFil(3);
  document.getElementById('assist-corps').innerHTML =
    '<div class="assist-carte"><p class="assist-carte-titre">Relis avant d\\'enregistrer</p>' +
    '<p>Tu peux corriger directement ci-dessous. Ton CV a été recollé tel quel en fin de fichier, ' +
    'sans passer par l\\'IA : le scoring a besoin du texte exact.</p></div>' +
    '<textarea class="assist-apercu" id="assist-resultat"></textarea>';
  document.getElementById('assist-resultat').value = r.regles;
  document.getElementById('assist-corps').scrollTop = 0;
  assistEtat(r.regles.length + ' caractères générés.', 'bien');
  assistBouton('<i class="fa-solid fa-floppy-disk"></i> Utiliser ces règles', true);
}

function assistTerminer() {
  var el = document.getElementById('assist-resultat');
  document.getElementById('regles-textarea').value = el ? el.value : assist.regles;
  document.getElementById('modal-regles').classList.remove('open');
  var s = document.getElementById('regles-status');
  s.textContent = 'Règles générées : relis-les puis clique sur « Enregistrer mes règles ».';
  document.getElementById('regles-textarea').scrollIntoView({ behavior: 'smooth', block: 'center' });
  setTimeout(function () { s.textContent = ''; }, 9000);
}

document.getElementById('btn-assistant-regles').addEventListener('click', function () {
  document.getElementById('modal-regles').classList.add('open');
  assistEtape1();
});

document.getElementById('assist-suite').addEventListener('click', function () {
  if (assist.etape === 1) return assistEtape2();
  if (assist.etape === 2) return assistSuivant();
  if (assist.etape === 3) return assistTerminer();
  return assistEtape1();
});

document.getElementById('assist-retour').addEventListener('click', assistPrecedent);

document.getElementById('btn-copy-prompt').addEventListener('click', async function () {
  const statusEl = document.getElementById('prompt-status');
  try {
    await navigator.clipboard.writeText(PROMPT_REGLES_IA);
    statusEl.textContent = 'Copié ✓ : colle-le dans ton IA préférée';
  } catch (e) {
    statusEl.textContent = 'Copie automatique impossible, sélectionne le texte manuellement.';
  }
  setTimeout(function () { statusEl.textContent = ''; }, 4000);
});

// ---------- Guide de demarrage ----------
// Le premier ecran montre quatorze plateformes pretes a lancer, alors que rien ne
// peut tourner tant qu'une cle IA n'est pas collee : c'est invisible, et il n'y
// avait aucun moyen de le deviner. Le guide dit dans quel ordre s'y prendre, ce
// que chaque etape sert a obtenir, et emmene directement au bon reglage.
const GUIDE_TEXTES = {
  ia: {
    pourquoi: "C'est l'IA qui lit chaque annonce, la compare à ton CV et lui attribue sa note : sans clé, aucun robot ne démarre. Une clé, c'est un long mot de passe que le service te donne. Mistral est gratuit et suffit pour commencer : le lien pour la créer est à côté du champ.",
    bouton: 'Coller une clé',
    aller: function () { return guideAller('ia', 'input[name="ia.mistralApiKey"]'); },
  },
  cv: {
    pourquoi: "Il part en pièce jointe à chaque candidature, et son texte sert de référence à toutes les notes. Un PDF exporté depuis ton éditeur, pas un scan : l'IA doit pouvoir en lire le texte.",
    bouton: 'Déposer mon CV',
    aller: function () { return guideAller('profil', '#cv-dropzone'); },
  },
  regles: {
    pourquoi: "Le barème sur 100 points qui décide de tout : ce qui te vaut des points, ce qui t'en retire, ce qui écarte une offre d'emblée. L'assistant lit ton CV, puis pose les questions qu'un CV ne tranche pas : rémunération plancher, trajet maximum, métiers refusés, lignes rouges. C'est l'étape la plus longue et celle qui change le plus les résultats.",
    bouton: "Ouvrir l'assistant",
    aller: function () { return guideAller('profil', '#regles-textarea', '#btn-assistant-regles'); },
  },
  comptes: {
    pourquoi: "Le robot se connecte en ton nom et postule depuis ton compte du site. Un compte LinkedIn en ouvre six à lui seul. Pour Gmail il faut un mot de passe d'application, pas ton mot de passe habituel : il sert à lire les codes de connexion et les réponses des recruteurs.",
    bouton: 'Renseigner un compte',
    aller: function () { return guideAller('comptes', 'input[name="linkedin.email"]'); },
  },
  plateformes: {
    pourquoi: "Fais ta recherche sur le site comme tu le ferais à la main, avec tes filtres, puis colle l'adresse de la page de résultats : le robot parcourt exactement cette liste. Le seuil décide à partir de quelle note il postule : 70 est un bon point de départ.",
    bouton: 'Régler une plateforme',
    aller: function () { return guideAller('plateformes', 'input[name="freework.jobsUrl"]'); },
  },
  lancement: {
    pourquoi: "Clique sur « Lancer » à côté d'une plateforme prête. Une fenêtre noire s'ouvre et tout y défile en direct : offres lues, notes, candidatures envoyées. Laisse-la ouverte jusqu'au bout. Pour arrêter le robot, ferme-la.",
    bouton: 'Voir les plateformes',
    aller: function () {
      document.querySelectorAll('.modal-overlay.open').forEach(function (m) { m.classList.remove('open'); });
      const t = document.getElementById('tuiles-auto');
      if (!t) return;
      t.scrollIntoView({ behavior: 'smooth', block: 'center' });
      surbriller(t);
    },
  },
};

// Un anneau qui bat deux fois, puis plus rien : de quoi retrouver l'endroit sans
// laisser une marque permanente sur la page.
function surbriller(el) {
  if (!el) return;
  el.classList.remove('surbrillance');
  void el.offsetWidth;
  el.classList.add('surbrillance');
  setTimeout(function () { el.classList.remove('surbrillance'); }, 2600);
}

async function guideAller(onglet, selecteur, selecteurFocus, message) {
  document.getElementById('modal-guide').classList.remove('open');
  await ouvrirReglages(onglet);
  direReglages(message || '', 'attn');
  const cible = document.querySelector(selecteur);
  const carte = cible ? cible.closest('.config-section') : null;
  const panneau = document.querySelector('.config-panel[data-panel="' + onglet + '"]');
  // Les reglages n'affichent qu'une carte a la fois : sans cela, on atterrirait
  // sur le bon onglet avec la bonne carte repliee.
  if (carte && panneau) montrerCarte(panneau, nomDeCarte(carte));
  setTimeout(function () {
    const focus = (selecteurFocus && document.querySelector(selecteurFocus)) || cible;
    if (!focus) return;
    focus.scrollIntoView({ behavior: 'smooth', block: 'center' });
    surbriller(focus);
    focus.focus({ preventScroll: true });
  }, 140);
}

function rendreGuide(d) {
  const liste = document.getElementById('guide-liste');
  const restantes = d.total - d.faites;
  document.getElementById('guide-avancement').innerHTML =
    '<strong>' + d.faites + ' / ' + d.total + '</strong><span>' +
    (d.termine ? 'tout est en place : les robots peuvent tourner.'
      : restantes === 1 ? 'une étape et tout est prêt.'
      : restantes + ' étapes avant le premier lancement.') + '</span>';

  liste.innerHTML = d.etapes.map(function (e, i) {
    const t = GUIDE_TEXTES[e.cle] || {};
    const suivante = !e.fait && e.cle === d.prochaine;
    return '<li class="guide-etape' + (e.fait ? ' faite' : '') + (suivante ? ' suivante' : '') + '">' +
      '<span class="guide-n">' + (e.fait ? '<i class="fa-solid fa-check" aria-hidden="true"></i>' : (i + 1)) + '</span>' +
      '<details class="guide-corps" name="guide"' + (suivante ? ' open' : '') + '>' +
      '<summary class="guide-titre">' + echapper(e.titre) + (e.fait ? '<span class="guide-etat">' + echapper(e.detail) + '</span>' : '') + '</summary>' +
      '<p class="guide-pourquoi">' + echapper(t.pourquoi || '') + '</p>' +
      (e.fait || suivante ? '' : '<span class="guide-detail">' + echapper(e.detail) + '</span>') +
      '<div class="guide-aller"><button type="button" class="' + (suivante ? 'btn-assistant' : 'btn-secondary') +
      '" data-guide="' + e.cle + '">' + echapper(e.fait ? 'Revoir' : (t.bouton || 'Y aller')) + '</button></div>' +
      '</details></li>';
  }).join('');

  liste.querySelectorAll('[data-guide]').forEach(function (b) {
    b.addEventListener('click', function () {
      const t = GUIDE_TEXTES[b.dataset.guide];
      if (t && t.aller) t.aller();
    });
  });

  const banniere = document.getElementById('guide-banniere');
  banniere.hidden = d.termine;
  if (!d.termine) {
    const prochaine = d.etapes.find(function (e) { return !e.fait; });
    document.getElementById('guide-b-titre').textContent = prochaine
      ? 'À faire maintenant : ' + prochaine.titre.charAt(0).toLowerCase() + prochaine.titre.slice(1)
      : 'Prépare APOST';
    document.getElementById('guide-b-sous').textContent = prochaine
      ? prochaine.detail
      : '';
    document.getElementById('guide-b-jauge').style.transform = 'scaleX(' + (d.faites / d.total) + ')';
  }
}

async function chargerGuide(ouvrirSiPremiereFois) {
  const d = await fetch('/api/demarrage').then(function (r) { return r.json(); }).catch(function () { return null; });
  if (!d || !d.etapes) return null;
  rendreGuide(d);
  // Ouvert une seule fois tout seul : au premier lancement, quand il reste
  // quelque chose a faire. Ensuite la banniere et le rail suffisent, et le
  // guide ne se rappelle plus a personne.
  if (!ouvrirSiPremiereFois || d.termine) return d;
  try {
    if (localStorage.getItem('apostGuideVu')) return d;
    localStorage.setItem('apostGuideVu', '1');
  } catch (e) { return d; }
  ouvrirModal('modal-guide');
  return d;
}

// Apres un enregistrement, le pied des Reglages propose l'etape suivante du
// guide : sans elle, il fallait fermer, retrouver la banniere et rouvrir le guide.
async function proposerSuite() {
  const b = document.getElementById('btn-suite-guide');
  b.hidden = true;
  await majEtatsPlateformes();
  const d = await chargerGuide(false);
  // Un lien refuse par le robot se dit ici, pas dans sa fenetre noire.
  const rejet = PLATEFORMES.find(function (p) { return _liens[p.id]; });
  if (rejet) direReglages('Enregistré, mais le lien ' + rejet.titre + ' ne marchera pas : ' + _liens[rejet.id] + '.', 'attn');
  const p = _vise && PLATEFORMES.find(function (x) { return x.id === _vise; });
  if (rejet && p === rejet) return;
  if (p && (_manques[p.id] || !_cleIA)) {
    b.textContent = 'Continuer avec ' + p.titre;
    b.onclick = function () { b.hidden = true; allerAuManque(p.id, 'Pour utiliser ' + p.titre + ', '); };
    b.hidden = false;
    return;
  }
  if (!d || d.termine) return;
  const e = d.etapes.find(function (x) { return !x.fait; });
  b.textContent = 'Étape suivante : ' + e.titre.charAt(0).toLowerCase() + e.titre.slice(1);
  b.onclick = function () { b.hidden = true; if (!reglagesModifies()) GUIDE_TEXTES[e.cle].aller(); else fermerModale(document.getElementById('modal-config')); };
  b.hidden = false;
}

document.getElementById('btn-guide').addEventListener('click', function () { ouvrirModal('modal-guide'); });
document.getElementById('btn-guide-rail').addEventListener('click', function () { ouvrirModal('modal-guide'); });

// Une cle collee ou un CV depose doit se voir dans le guide sans recharger la
// page : on relit l'etat des que les reglages ou l'assistant se referment.
['modal-config', 'modal-regles'].forEach(function (id) {
  const el = document.getElementById(id);
  if (!el || typeof MutationObserver === 'undefined') return;
  new MutationObserver(function () {
    if (!el.classList.contains('open')) chargerGuide(false);
  }).observe(el, { attributes: true, attributeFilter: ['class'] });
});
// Un robot vient peut-etre de tourner dans sa fenetre de terminal.
window.addEventListener('focus', function () { chargerGuide(false); });

chargerGuide(true);
window.apostDeposerCv = function () { GUIDE_TEXTES.cv.aller(); };
`;

// ============================================================
// Le CV envoyé, plateforme par plateforme
// ============================================================
// Deux réglages par robot : l'interrupteur (mon CV / un CV écrit pour l'annonce)
// et, quand il est allumé, le modèle du CV généré. Le catalogue de modèles est
// celui de assets/ui/cv-modeles.js : ajouter un modèle là-bas le fait apparaître
// ici, dans les Utilitaires IA et dans les robots, sans autre modification.


function blocCvGenere(cle) {
  const options = CV_MODELES_LISTE
    .map((t) => `<option value="${t.id}">${t.nom} : ${t.pitch}</option>`)
    .join('');
  return `
            <div class="cv-envoi">
              <label class="cv-bascule">
                <input type="checkbox" name="${cle}.cvGenere" data-opt>
                <span class="cv-piste" aria-hidden="true"></span>
                <span class="cv-bascule-txt">Générer un CV pour chaque annonce
                  <i>Éteint : le robot joint le CV déposé dans <strong>Profil et fichiers</strong>. Allumé : avant chaque candidature, l'IA réécrit ton CV pour l'offre (compétences réordonnées, vocabulaire de l'annonce, titre aligné sur le poste), l'exporte en PDF et joint celui-là. Rien n'est inventé : la matière reste ton CV. Compte une trentaine de secondes de plus par candidature.</i>
                </span>
              </label>
              <label class="cv-modele">Modèle du CV généré
                <select name="${cle}.cvTemplate" data-opt>${options}</select>
                <span class="aide">Le rendu est celui de <strong>Utilitaires IA → Adapter mon CV</strong> : tu peux y voir chaque modèle avant de choisir.</span>
              </label>
            </div>`;
}

// ============================================================
// HTML de la page
// ============================================================
function chargerHtml() {
  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="theme-color" content="#FFCE1F">
<title>APOST : Launcher</title>
<script>try{if(sessionStorage.getItem('apostSeen'))document.documentElement.className+=' no-entrance';else sessionStorage.setItem('apostSeen','1');}catch(e){}</script>
<link rel="icon" type="image/svg+xml" href="${FAVICON}">
<link rel="preload" href="/assets/ui/fonts/archivo.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/assets/ui/fonts.css">
<link rel="stylesheet" href="/vendor/fa/css/all.min.css">
<script src="/assets/ui/profil-panel.js?v=4" defer></script>
<style>${CSS}</style>
<!-- Apres le CSS de la page : la choregraphie de navigation est partagee par
     les quatre ecrans et doit pouvoir reprendre la main sur leurs reglages. -->
<link rel="stylesheet" href="/assets/ui/theme.css?v=1">
<script>window.APOST_LANCEMENT = ${LANCEMENT};</script>
<script src="/assets/ui/don.js?v=3" defer></script>
<link rel="stylesheet" href="/assets/ui/transitions.css?v=4">
</head>
<body>

<div class="shell">

  <aside class="sidebar">
    <div class="side-brand">
      ${ICON_ORBIT}
      <span class="brand-name">APOST</span>
    </div>

    <p class="side-sec">Vue d'ensemble</p>
    <a class="side-link active" href="/"><i class="fa-solid fa-table-columns" aria-hidden="true"></i> Tableau de bord</a>
    <button class="side-link" id="btn-utils"><i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i> Utilitaires IA</button>
    <button class="side-link" id="btn-entretiens"><i class="fa-regular fa-calendar-days" aria-hidden="true"></i> Entretiens</button>
    <a class="side-link" href="/revision"><i class="fa-solid fa-graduation-cap" aria-hidden="true"></i> Révision</a>

    <p class="side-sec">Suivi</p>
    <a class="side-link" href="/candidatures"><i class="fa-solid fa-paper-plane" aria-hidden="true"></i> Mes candidatures</a>
    <button class="side-link" data-script="rapport"><i class="fa-solid fa-chart-simple" aria-hidden="true"></i> Générer le rapport</button>
    <button class="side-link" id="btn-open-rapport-rail"><i class="fa-regular fa-eye" aria-hidden="true"></i> Voir le rapport</button>
    <button class="side-link" id="btn-open-csv-rail"><i class="fa-solid fa-file-csv" aria-hidden="true"></i> Ouvrir Suivi.csv</button>
    <button class="side-link" id="btn-guide-rail"><i class="fa-solid fa-compass" aria-hidden="true"></i> Guide de démarrage</button>

    <section class="rail-manuel" id="rail-manuel" hidden>
      <div class="manuel-tete">
        <h2>À faire à la main</h2>
        <span class="manuel-nb" id="manuel-nb"></span>
      </div>
      <div class="manuel-vue" id="manuel-vue">
        <ul class="manuel-piste" id="manuel-piste"></ul>
      </div>
    </section>

    <div class="side-donate"><a class="rail-don" data-don href="https://www.paypal.com/donate?business=rhaizapro%40gmail.com&currency_code=EUR" target="_blank" rel="noopener"><svg viewBox="0 0 34 34" fill="none" aria-hidden="true"><path d="M6 14h19v9a7 7 0 0 1-7 7h-5a7 7 0 0 1-7-7z" fill="#1D1D1F"/><path d="M25 16.5h2a3.5 3.5 0 0 1 0 8h-2.4" stroke="#1D1D1F" stroke-width="2.4"/><path d="M8 14h15" stroke="#FFCE1F" stroke-width="3" stroke-linecap="round"/><path class="vap" d="M12 9c-2-2 2-3 0-5.5" stroke="#B98A00" stroke-width="2" stroke-linecap="round"/><path class="vap" d="M19 9c-2-2 2-3 0-5.5" stroke="#B98A00" stroke-width="2" stroke-linecap="round"/></svg><b>Offrir un café</b><span>APOST est gratuit</span></a></div>
  </aside>

  <div class="content">
    <header class="topbar">
      <label class="search">
        <i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
        <input type="text" id="recherche-plateformes" aria-label="Rechercher une plateforme" placeholder="Rechercher une plateforme…" autocomplete="off">
      </label>
      <div class="topbar-actions">
        <button class="pill-btn" id="btn-prereq">${ICON_HELP} Aide &amp; prérequis</button>
        <button class="pill-btn" id="btn-config">${ICON_GEAR} Réglages</button>
      </div>
    </header>

    <main>
      <section class="guide-banniere" id="guide-banniere" hidden>
        <div class="guide-b-txt">
          <p class="guide-b-titre" id="guide-b-titre">Prépare APOST</p>
          <p class="guide-b-sous" id="guide-b-sous"></p>
          <div class="guide-b-jauge"><span id="guide-b-jauge"></span></div>
        </div>
        <button class="pill-btn primary" id="btn-guide">${ICON_HELP} Ouvrir le guide</button>
      </section>

      <section class="pli">
        <div class="pli-txt">
          <h1><span id="kpi-envoyees">…</span> candidatures postées</h1>
          <p class="pli-sous"><span id="stat-offres"></span> <span id="stat-legende">Lecture du suivi…</span></p>
          <div class="pli-actions">
            <a class="btn-suite" id="cta-manuel" href="/candidatures#a-la-main" hidden></a>
            <a class="pli-info" id="relances-ligne" href="/candidatures#relances" hidden><i class="fa-regular fa-hourglass-half" aria-hidden="true"></i><span id="relances-texte"></span></a>
            <button class="pli-info" id="statut-ligne"><span class="etat-dot" id="statut-dot"></span><span id="statut-texte">Vérification…</span></button>
            <button class="pli-info" id="passage-ligne" style="display:none"><i class="fa-solid fa-clock-rotate-left" aria-hidden="true"></i><span id="passage-texte"></span></button>
          </div>
        </div>
        <div class="affranchi" aria-hidden="true">
          <div class="ombre"><div class="timbre"><svg viewBox="0 0 92 118"><rect width="92" height="118" fill="#15163A"/><path d="M12 62 80 24 62 84 45 68z" fill="#fff"/><path d="M80 24 45 68l-2 20 9-13z" fill="#AEB6D1"/><path d="M0 98c16-9 30 7 46 0s30-8 46 0v20H0z" fill="#2A35C9"/><path d="M0 107c16-9 30 7 46 0s30-8 46 0v11H0z" fill="#D8321F"/></svg></div></div>
          <svg class="cachet" id="cachet" viewBox="0 0 236 140" fill="none" stroke="currentColor" stroke-width="2.6">
            <defs><path id="arc-haut" d="M113 70a53 53 0 0 1 106 0"/><path id="arc-bas" d="M104 70a62 62 0 0 0 124 0"/></defs>
            <circle cx="166" cy="70" r="66"/><circle cx="166" cy="70" r="46" stroke-width="1.8"/>
            <g stroke-linecap="round"><path d="M2 38q12-9 24 0t24 0 24 0 24 0"/><path d="M2 58q12-9 24 0t24 0 24 0 22 0"/><path d="M2 78q12-9 24 0t24 0 24 0 22 0"/><path d="M2 98q12-9 24 0t24 0 24 0 26 0"/></g>
            <g stroke="none" text-anchor="middle"><text font-size="12.5" letter-spacing="1.6"><textPath href="#arc-haut" startOffset="50%">BUREAU APOST</textPath></text><text font-size="11.5" letter-spacing="1.2"><textPath href="#arc-bas" startOffset="50%">DERNIER ENVOI</textPath></text>
              <text id="cachet-jour" x="166" y="64" font-size="21" font-weight="800"></text><text id="cachet-an" x="166" y="81" font-size="14"></text><text id="cachet-heure" x="166" y="97" font-size="12.5"></text></g>
          </svg>
        </div>
      </section>

      <p class="recherche-vide" id="recherche-vide" role="status" hidden>Aucun de ces sites ne correspond. <button type="button" id="recherche-effacer">Revoir tous les sites</button></p>
      <div class="groupe-tete" id="tete-auto">
        <h2>Postulent à ta place</h2>
        <span class="groupe-sub">Ils lisent les offres, les notent et envoient la candidature.</span>
      </div>
      <div class="tuiles" id="tuiles-auto"></div>

      <div class="groupe-tete" id="tete-veille">
        <h2>Repèrent sans envoyer</h2>
        <span class="groupe-sub">Ils notent l’offre et préparent la lettre, c’est toi qui postules.</span>
      </div>
      <div class="tuiles" id="tuiles-veille"></div>

      <footer class="footer">Chaque robot s'ouvre dans sa propre fenêtre noire : laisse-la ouverte, la fermer l'arrête.</footer>
    </main>
  </div>

</div>

<!-- Modale Guide de démarrage -->
<div class="modal-overlay" id="modal-guide">
  <div class="modal guide" role="dialog" aria-modal="true" aria-labelledby="guide-modal-titre">
    <button class="modal-close" data-close aria-label="Fermer">${ICON_CLOSE}</button>
    <h2 id="guide-modal-titre">Guide de démarrage</h2>
    <p class="modal-intro">Six étapes, à faire une fois : compte une demi-heure. Chacune se coche toute seule.</p>
    <div class="guide-avancement" id="guide-avancement"></div>
    <ol class="guide-etapes" id="guide-liste"></ol>
    <p class="guide-pied">Mots de passe et clés restent sur ton ordinateur, dans <code>config/</code>. Le texte de ton CV et des annonces est envoyé aux IA dont tu as collé la clé, et ton CV aux sites où tu postules.</p>
  </div>
</div>

<!-- Modale Choix du CV -->
<div class="modal-overlay" id="modal-cv">
  <div class="modal choix-cv" role="dialog" aria-modal="true" aria-labelledby="cv-titre">
    <button class="modal-close" data-close aria-label="Fermer">${ICON_CLOSE}</button>
    <h2 id="cv-titre">Quel CV envoyer ?</h2>
    <div class="choix-cv-corps">
      <div>
        <fieldset>
          <legend>CV à joindre</legend>
          <label class="choix-carte"><input type="radio" name="choix-cv" id="cv-mien" value="mien">
            <div><b>Mon CV</b><span id="cv-nom"></span></div></label>
          <label class="choix-carte"><input type="radio" name="choix-cv" id="cv-genere" value="genere">
            <div><b>Un CV adapté à chaque offre</b><span>L’IA réécrit ton CV avec les mots de l’annonce, à partir de ton vrai parcours. Environ 30 secondes de plus par candidature.</span></div></label>
        </fieldset>
        <div class="choix-modele" id="cv-modele-bloc" hidden>
          <label>Modèle<select id="cv-modele">${CV_MODELES_LISTE.map((t) => '<option value="' + t.id + '">' + t.nom + ' : ' + t.pitch + '</option>').join('')}</select></label>
          <button type="button" class="choix-lien" id="cv-regenerer">Refaire l’aperçu avec ma dernière candidature</button>
          <p class="choix-legende">Chaque CV est contrôlé avant l’envoi : une page A4, rien qui dépasse, aucun employeur ni diplôme absent du tien. S’il échoue, ton CV habituel part à la place.</p>
        </div>
      </div>
      <div>
        <div class="choix-feuille"><iframe id="cv-cadre" title="Aperçu du CV"></iframe><div class="choix-attente" id="cv-attente" role="status"></div></div>
        <p class="choix-legende" id="cv-legende"></p>
      </div>
    </div>
    <div class="choix-pied">
      <button type="button" class="secondaire" data-close>Annuler</button>
      <button type="button" class="principal" id="cv-lancer">Lancer le robot</button>
    </div>
  </div>
</div>

<!-- Modale Prérequis -->
<div class="modal-overlay" id="modal-prereq">
  <div class="modal" role="dialog" aria-modal="true" aria-label="Aide et prérequis">
    <button class="modal-close" data-close aria-label="Fermer">${ICON_CLOSE}</button>
    <h2>Aide &amp; prérequis</h2>
    <p class="modal-intro">Ce qu'il faut avoir en place avant de lancer quoi que ce soit.</p>

    <div class="prereq-list" id="prereq-list"></div>

    <p class="modal-intro">Par où commencer : <button type="button" class="choix-lien" id="prereq-guide">le guide de démarrage</button> t'emmène au bon réglage, étape par étape.</p>

    <details class="prereq-plus">
    <summary>Détails techniques</summary>
    <h3>Navigateurs requis</h3>
    <p class="modal-intro"><strong>Google Chrome</strong> et <strong>Microsoft Edge</strong> doivent être installés sur le poste : les scripts pilotent un vrai navigateur pour naviguer et postuler comme un humain.</p>

    <h3>Installer les modules à la main</h3>
    <p class="modal-intro">Inutile en temps normal : <code>lancer-launcher.bat</code> s'en occupe.</p>
    <pre class="code-block">npm install playwright pdfkit
npx playwright install chromium</pre>

    <h3>Fichiers attendus</h3>
    <ul class="prereq-files">
      <li><code>config.json</code> : généré automatiquement, à remplir via le bouton Réglages</li>
      <li><code>Regles.txt</code> : tes règles de notation et ton CV en texte</li>
      <li>Le PDF de ton CV (déposé via les Réglages, onglet Profil &amp; fichiers)</li>
      <li><code>Suivi.csv</code> : créé automatiquement au premier lancement</li>
    </ul>

    <h3>Ordre conseillé</h3>
    <ol class="prereq-order">
      <li><em>Réglages</em> : comptes, clés IA, seuils</li>
      <li>Une plateforme au choix (chacune se connecte toute seule si besoin)</li>
      <li><em>Générer le rapport</em>, à tout moment, pour visualiser les résultats</li>
    </ol>
    </details>
  </div>
</div>

<!-- Modale Historique des passages -->
<div class="modal-overlay" id="modal-passages">
  <div class="modal" style="max-width:760px" role="dialog" aria-modal="true" aria-label="Historique des lancements">
    <button class="modal-close" data-close aria-label="Fermer">${ICON_CLOSE}</button>
    <h2>Historique des lancements</h2>
    <p class="modal-intro">Ce que chaque passage a réellement produit, mesuré sur <code>Suivi.csv</code>.</p>
    <div id="passages-liste" style="margin-top:20px"></div>
  </div>
</div>

<!-- Modale Planification -->
<div class="modal-overlay" id="modal-aide">
  <div class="modal aide" role="dialog" aria-modal="true" aria-labelledby="aide-titre">
    <button class="modal-close" data-close aria-label="Fermer">${ICON_CLOSE}</button>
    <h2 id="aide-titre"></h2>
    <div id="aide-contenu"></div>
  </div>
</div>

<div class="modal-overlay" id="modal-regles">
  <div class="modal assist" role="dialog" aria-modal="true" aria-labelledby="assist-titre">
    <button class="modal-close" data-close aria-label="Fermer">${ICON_CLOSE}</button>
    <h2 id="assist-titre">Générer mes règles</h2>
    <p class="modal-intro">L'IA lit ton CV, puis le questionnaire reprend ce qu'un CV ne dit jamais : ce que tu refuses, ce que tu vises, ce qui doit peser le plus. Compte une dizaine de minutes : c'est ce temps-là qui décide de la qualité de tous les scores à venir.</p>

    <ol class="assist-fil" id="assist-fil">
      <li data-etape="1"><span class="assist-fil-n">1</span> Lecture du CV</li>
      <li data-etape="2"><span class="assist-fil-n">2</span> Le questionnaire</li>
      <li data-etape="3"><span class="assist-fil-n">3</span> Relecture</li>
    </ol>

    <div class="assist-corps" id="assist-corps"></div>

    <div class="assist-pied">
      <span class="assist-etat" id="assist-etat" role="status" aria-live="polite"></span>
      <button type="button" class="btn-secondary" id="assist-retour" hidden>Retour</button>
      <button type="button" class="btn-enregistrer" id="assist-suite"><i class="fa-solid fa-arrow-right" aria-hidden="true"></i> Commencer</button>
    </div>
  </div>
</div>

<div class="modal-overlay" id="modal-planif">
  <div class="modal planif" role="dialog" aria-modal="true" aria-labelledby="planif-titre">
    <button class="modal-close" data-close aria-label="Fermer">${ICON_CLOSE}</button>
    <h2 id="planif-titre">Programmer un lancement</h2>
    <p class="modal-intro">Windows lancera le robot tout seul, même si le launcher est fermé.</p>

    <div class="planif-avert">
      <span class="planif-avert-ico"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i></span>
      <div>
        <b>L'ordinateur doit être allumé et ouvert à cette heure-là.</b>
        <span>S'il est éteint ou en veille, le lancement est sauté jusqu'au lendemain.</span>
      </div>
    </div>

    <div class="planif-champ">
      <label for="planif-heure">À quelle heure ?</label>
      <input type="time" id="planif-heure" value="07:30" class="planif-heure-input">
    </div>

    <div class="planif-champ">
      <label id="planif-l-jours">Quels jours ?</label>
      <div class="planif-raccourcis">
        <button type="button" data-preset="TOUS">Tous les jours</button>
        <button type="button" data-preset="SEMAINE">Semaine</button>
        <button type="button" data-preset="WEEKEND">Week-end</button>
      </div>
      <div class="planif-jours" id="planif-jours" role="group" aria-labelledby="planif-l-jours">
        <button type="button" data-jour="LUN">L</button>
        <button type="button" data-jour="MAR">M</button>
        <button type="button" data-jour="MER">M</button>
        <button type="button" data-jour="JEU">J</button>
        <button type="button" data-jour="VEN">V</button>
        <button type="button" data-jour="SAM">S</button>
        <button type="button" data-jour="DIM">D</button>
      </div>
      <span class="aide" id="planif-jours-txt"></span>
    </div>

    <div class="planif-champ">
      <label>Te prévenir à la fin ?</label>
      <div class="planif-cases">
        <label class="planif-case"><input type="checkbox" id="planif-bulle"> Notification Windows</label>
        <label class="planif-case"><input type="checkbox" id="planif-mail"> E-mail à moi-même</label>
      </div>
      <span class="aide" id="planif-mail-aide"></span>
    </div>

    <p class="planif-msg" id="planif-msg" role="status"></p>

    <div class="planif-actions">
      <button class="btn-planif-supprimer" id="planif-supprimer" style="display:none">Supprimer la planification</button>
      <button class="btn-primary" id="planif-valider">Programmer</button>
    </div>
  </div>
</div>

<!-- Modale Réglages -->
<div class="modal-overlay" id="modal-config">
  <div class="modal reglages" role="dialog" aria-modal="true" aria-label="Réglages">
    <button class="modal-close" data-close aria-label="Fermer">${ICON_CLOSE}</button>
    <div class="reglages-tete">
      <h2>Réglages</h2>
      <p class="modal-intro">Tout ce qui est sensible reste sur ton ordinateur, dans <code>config.json</code>. Vider un champ l'efface, sauf les seuils, les plafonds et les noms de fichiers, qui gardent leur valeur.</p>
    </div>

    <form id="form-config" novalidate class="reglages-corps" style="display:flex;flex:1;min-height:0;flex-direction:column;">
    <div class="reglages-corps" style="flex:1;min-height:0;">
      <nav class="reglages-nav">
        <button type="button" class="reglages-nav-btn active" data-tab="profil"><span class="tab-icon"><i class="fa-solid fa-user" aria-hidden="true"></i></span> Profil &amp; fichiers</button>
        <button type="button" class="reglages-nav-btn" data-tab="comptes"><span class="tab-icon"><i class="fa-solid fa-key" aria-hidden="true"></i></span> Comptes</button>
        <button type="button" class="reglages-nav-btn" data-tab="ia"><span class="tab-icon"><i class="fa-solid fa-robot" aria-hidden="true"></i></span> IA &amp; services</button>
        <button type="button" class="reglages-nav-btn" data-tab="plateformes"><span class="tab-icon"><i class="fa-solid fa-rocket" aria-hidden="true"></i></span> Plateformes &amp; seuils</button>
      </nav>

      <div class="reglages-contenu">

        <!-- ===== 1. PROFIL & FICHIERS ===== -->
        <div class="config-panel active" data-panel="profil">
          <div class="config-section" data-pf data-chip="Téléphone" style="--hue:#8FD6B4;--hue-fort:#12836B">
            <div class="config-section-title"><span class="pf-pastille">Tel</span>Ton téléphone <span class="badge-usage">Utilisé par : formulaires de candidature</span></div>
            <p class="config-desc">Certains formulaires (LinkedIn notamment) demandent un numéro : les scripts le remplissent automatiquement.</p>
            <label>Téléphone<input type="text" name="linkedin.telephone" placeholder="0601020304"><span class="aide">Sans espaces ni indicatif. Recopié tel quel dans les formulaires qui le demandent.</span></label>
          </div>

          <div class="config-section" data-pf data-chip="CV" data-etat-champ="#cv-current" style="--hue:#8AB6FF;--hue-fort:#2557A7">
            <div class="config-section-title"><span class="pf-pastille">CV</span>Ton CV (PDF) <span class="badge-usage">Utilisé par : toutes les plateformes</span></div>
            <p class="config-desc">C'est le fichier joint à chaque candidature. Dépose-le ici, rien d'autre à faire.</p>
            <div class="dropzone" id="cv-dropzone" role="button" tabindex="0" aria-label="Choisir ton CV en PDF">
              <input type="file" id="cv-input" accept=".pdf" hidden>
              <div class="dropzone-icon">${ICON_UPLOAD}</div>
              <div class="dropzone-text">Glisse ton CV (PDF) ici, ou <span class="dropzone-link">clique pour choisir un fichier</span></div>
              <div class="dropzone-current" id="cv-current"></div>
            </div>
          </div>

          <div class="config-section" data-large data-pf data-chip="Règles" data-etat-champ="#regles-textarea" style="--hue:#C9A2FF;--hue-fort:#7C4DCC">
            <div class="config-section-title"><span class="pf-pastille">Rg</span>Tes règles de notation <span class="badge-usage">Utilisé par : la note de chaque offre</span></div>
            <p class="config-desc">Le texte que l'IA suit pour comparer chaque offre à ton profil : ton barème sur 100 points et ton CV en texte brut.</p>
            <textarea id="regles-textarea" class="regles-textarea" aria-label="Tes règles de notation" placeholder="Colle ici tes règles de notation et ton CV en texte..."></textarea>
            <div class="fichier-actions">
              <span class="fichier-status" id="regles-status"></span>
              <span class="fichier-status" id="prompt-status"></span>
              <button type="button" class="btn-secondary" id="btn-copy-prompt">Copier le prompt (IA externe)</button>
              <button type="button" class="btn-assistant" id="btn-assistant-regles"><i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i> Générer mes règles avec l'IA</button>
              <button type="button" class="btn-enregistrer" id="btn-save-regles"><i class="fa-solid fa-floppy-disk" aria-hidden="true"></i> Enregistrer mes règles</button>
            </div>
            <p class="config-hint">L'assistant lit d'abord ton CV (il faut donc l'avoir déposé juste au-dessus), puis déroule un questionnaire en sept étapes : rémunération, trajet, télétravail, intitulés visés et refusés, lignes rouges, et ce qui doit peser le plus dans la note. Il y ajoute les questions que ton parcours appelle en propre. Le fichier produit est relisible et modifiable avant enregistrement. Le bouton « Copier le prompt » reste disponible si tu préfères passer par une IA externe.</p>
          </div>

          <div class="config-section" data-optionnel data-pf data-chip="Sorties" style="--hue:#9AA6B2;--hue-fort:#4A5561">
            <div class="config-section-title"><span class="pf-pastille">Fs</span>Fichiers de sortie</div>
            <p class="config-desc"><strong>Suivi.csv</strong> enregistre chaque offre analysée (score, lettre, état). <strong>rapport.html</strong> est le tableau de bord visuel, régénéré via la carte Rapport. Colonnes du CSV :</p>
            <div class="csv-cols">
              <code>Source</code><code>ID_offre</code><code>Lien offre</code><code>date_scrap</code><code>TJM</code>
              <code>lieu</code><code>duree</code><code>nom</code><code>Employeur</code><code>score</code>
              <code>justification</code><code>lettre_motivation</code><code>etat_traitement</code><code>candidature</code>
            </div>
            <label>Où enregistrer le rapport<input type="text" name="fichiers.rapportHtml" data-opt placeholder="output/rapport.html"><span class="aide">Chemin depuis le dossier du projet. Laisse <code>output/rapport.html</code> si tu ne sais pas.</span></label>
            <div class="fichier-actions">
              <span class="fichier-status" id="csv-status"></span>
              <span class="fichier-status" id="rapport-status"></span>
              <button type="button" class="btn-secondary" id="btn-open-csv">Ouvrir Suivi.csv</button>
              <button type="button" class="btn-secondary" id="btn-open-rapport-config">Ouvrir le rapport</button>
            </div>
          </div>

          <div class="config-section">
            <div class="config-section-title">Mettre à jour APOST</div>
            <p class="config-desc">Choisis le zip de la nouvelle version qu'on t'a envoyé. Le programme est remplacé ; <strong>ta config, tes clés, ton CV, tes règles, tes sessions et ton suivi ne sont jamais touchés</strong>. Relance ensuite le launcher.</p>
            <input type="file" id="maj-zip" accept=".zip,application/zip" hidden>
            <div class="fichier-actions">
              <span class="fichier-status" id="maj-status"></span>
              <button type="button" class="btn-secondary" id="btn-maj">Mettre à jour depuis un zip</button>
            </div>
          </div>
        </div>

        <!-- ===== 2. COMPTES ===== -->
        <div class="config-panel" data-panel="comptes">
          <div class="config-section info">
            <div class="config-section-title">Un compte, plusieurs plateformes</div>
            <p class="config-desc"><strong>Remplis seulement les comptes des sites que tu utilises.</strong> Le badge vert dit quels robots s'en servent. Tout reste sur ton ordinateur.</p>
          </div>

          <div class="config-section" data-pf data-chip="LinkedIn" style="--hue:#6CA8FF;--hue-fort:#0A66C2">
            <div class="config-section-title"><span class="pf-pastille">in</span>Compte LinkedIn <span class="badge-usage">Utilisé par : LinkedIn, WTTJ, Le Hibou, Kicklox, HelloWork, Les Jeudis, Meteojob</span></div>
            <p class="config-desc">Sert à la candidature simplifiée LinkedIn, et de porte d'entrée pour WTTJ, Le Hibou, Kicklox, HelloWork, Les Jeudis et Meteojob (connexion via LinkedIn).</p>
            <div class="config-grid2">
              <label>Adresse e-mail<input type="email" name="linkedin.email" placeholder="ton@email.com"><span class="aide">Celle avec laquelle tu te connectes à LinkedIn.</span></label>
              <label>Mot de passe<input type="password" name="linkedin.password" data-secret placeholder="••••••••"><span class="aide">Stocké en clair dans <code>config.json</code>, sur ton ordinateur uniquement.</span></label>
            </div>
          </div>

          <div class="config-section" data-pf data-chip="FreeWork" style="--hue:#FF8A6B;--hue-fort:#C94C2A">
            <div class="config-section-title"><span class="pf-pastille">FW</span>Compte FreeWork <span class="badge-usage">Utilisé par : FreeWork</span></div>
            <p class="config-desc">Exactement les mêmes identifiants que sur <a href="https://www.free-work.com" target="_blank" rel="noopener">free-work.com</a>.</p>
            <div class="config-grid2">
              <label>Adresse e-mail<input type="email" name="freework.email" placeholder="ton@email.com"><span class="aide">Le compte que tu utilises sur free-work.com.</span></label>
              <label>Mot de passe<input type="password" name="freework.password" data-secret placeholder="••••••••"><span class="aide">Différent de celui de LinkedIn si tu en as choisi un autre.</span></label>
            </div>
          </div>

          <div class="config-section" data-pf data-chip="Freelance.com" style="--hue:#5AC8FA;--hue-fort:#0B6FA4">
            <div class="config-section-title"><span class="pf-pastille">f.</span>Compte Freelance.com <span class="badge-usage">Utilisé par : Freelance.com</span></div>
            <p class="config-desc">Les identifiants de <a href="https://plateforme.freelance.com/connexion" target="_blank" rel="noopener">plateforme.freelance.com</a>. Le CV utilisé pour postuler est celui déjà déposé sur ton profil du site, pas celui d'APOST.</p>
            <div class="config-grid2">
              <label>Adresse e-mail<input type="email" name="freelancecom.email" placeholder="ton@email.com"><span class="aide">Le compte que tu utilises sur plateforme.freelance.com.</span></label>
              <label>Mot de passe<input type="password" name="freelancecom.password" data-secret placeholder="••••••••"><span class="aide">Celui de ton espace freelance.</span></label>
            </div>
          </div>

          <div class="config-section" data-pf data-chip="Apec" style="--hue:#8E96D6;--hue-fort:#232558">
            <div class="config-section-title"><span class="pf-pastille">Ap</span>Compte Apec <span class="badge-usage">Utilisé par : Apec</span></div>
            <p class="config-desc">Les identifiants de ton espace candidat sur <a href="https://www.apec.fr" target="_blank" rel="noopener">apec.fr</a>. Le robot se connecte par le bouton « Mon espace », comme toi.</p>
            <div class="config-grid2">
              <label>Adresse e-mail<input type="email" name="apec.identifiant" placeholder="ton@email.com"><span class="aide">Celle avec laquelle tu te connectes à l'Apec.</span></label>
              <label>Mot de passe<input type="password" name="apec.password" data-secret placeholder="••••••••"><span class="aide">Stocké en clair dans <code>config.json</code>, sur ton ordinateur uniquement.</span></label>
            </div>
          </div>

          <div class="config-section" data-optionnel data-pf data-chip="Kicklox" style="--hue:#7DE0C4;--hue-fort:#12836B">
            <div class="config-section-title"><span class="pf-pastille">Kx</span>Compte Kicklox <span class="badge-usage">Utilisé par : Kicklox</span></div>
            <p class="config-desc">Kicklox se connecte normalement avec ton compte LinkedIn ci-dessus : ces deux champs ne servent que de secours, si tu t'es inscrit sur <a href="https://app.kicklox.com/login" target="_blank" rel="noopener">app.kicklox.com</a> avec un mot de passe. Laisse-les vides sinon.</p>
            <div class="config-grid2">
              <label>Adresse e-mail<input type="email" name="kicklox.email" placeholder="ton@email.com"><span class="aide">Facultatif : seulement si tu as un mot de passe Kicklox.</span></label>
              <label>Mot de passe<input type="password" name="kicklox.password" data-secret placeholder="••••••••"><span class="aide">Utilisé uniquement si la connexion LinkedIn échoue.</span></label>
            </div>
          </div>

          <div class="config-section" data-optionnel data-pf data-chip="Les Jeudis" style="--hue:#9BC4FF;--hue-fort:#1B4F9C">
            <div class="config-section-title"><span class="pf-pastille">LJ</span>Compte Les Jeudis <span class="badge-usage">Utilisé par : Les Jeudis</span></div>
            <p class="config-desc">Les Jeudis se connecte normalement avec ton compte LinkedIn ci-dessus : ces deux champs ne servent que de secours, si tu t'es inscrit sur <a href="https://lesjeudis.com/user/login" target="_blank" rel="noopener">lesjeudis.com</a> avec un mot de passe. Laisse-les vides sinon.</p>
            <div class="config-grid2">
              <label>Adresse e-mail<input type="email" name="lesjeudis.email" placeholder="ton@email.com"><span class="aide">Facultatif : seulement si tu as un mot de passe Les Jeudis.</span></label>
              <label>Mot de passe<input type="password" name="lesjeudis.password" data-secret placeholder="••••••••"><span class="aide">Utilisé uniquement si la connexion LinkedIn échoue.</span></label>
            </div>
          </div>

          <div class="config-section" data-optionnel data-pf data-chip="Meteojob" style="--hue:#FFB067;--hue-fort:#B4530A">
            <div class="config-section-title"><span class="pf-pastille">MJ</span>Compte Meteojob <span class="badge-usage">Utilisé par : Meteojob</span></div>
            <p class="config-desc">Meteojob se connecte normalement avec ton compte LinkedIn ci-dessus : ces deux champs ne servent que de secours, si tu t'es inscrit sur <a href="https://www.meteojob.com/candidate/signin" target="_blank" rel="noopener">meteojob.com</a> avec un mot de passe. Laisse-les vides sinon.</p>
            <div class="config-grid2">
              <label>Adresse e-mail<input type="email" name="meteojob.email" placeholder="ton@email.com"><span class="aide">Facultatif : seulement si tu as un mot de passe Meteojob.</span></label>
              <label>Mot de passe<input type="password" name="meteojob.password" data-secret placeholder="••••••••"><span class="aide">Utilisé uniquement si la connexion LinkedIn échoue.</span></label>
            </div>
          </div>

          <div class="config-section" data-pf data-chip="France Travail" style="--hue:#8A97FF;--hue-fort:#4F5BD5">
            <div class="config-section-title"><span class="pf-pastille">FT</span>Compte France Travail <span class="badge-usage">Utilisé par : France Travail</span></div>
            <p class="config-desc">Ton <strong>identifiant</strong> est ton numéro France Travail à 11 chiffres (reçu à l'inscription, présent sur tous les courriers). À la connexion, le code de sécurité envoyé par e-mail est lu automatiquement grâce au compte Gmail ci-dessous.</p>
            <div class="config-grid2">
              <label>Identifiant<input type="text" name="francetravail.identifiant" placeholder="10123456789"><span class="aide">Ton numéro France Travail à 11 chiffres. Il figure en haut de tous leurs courriers.</span></label>
              <label>Mot de passe<input type="password" name="francetravail.password" data-secret placeholder="••••••••"><span class="aide">Celui de ton espace candidat.</span></label>
            </div>
          </div>

          <div class="config-section" data-optionnel data-pf data-chip="Gmail" style="--hue:#EA6A5F;--hue-fort:#B3261E">
            <div class="config-section-title"><span class="pf-pastille">M</span>Gmail (lecture des codes) <span class="badge-usage">Utilisé par : Indeed (connexion), France Travail (code 2FA)</span></div>
            <p class="config-desc">Indeed et France Travail envoient des codes de connexion par e-mail : ce compte permet aux scripts d'aller les lire tout seuls dans ta boîte, <strong>sans jamais toucher à ton vrai mot de passe Google</strong>.</p>
            <div class="config-grid2">
              <label>Adresse Gmail<input type="email" name="gmail.email" placeholder="ton@gmail.com"><span class="aide">La boîte qui reçoit les codes de connexion Indeed et France Travail.</span></label>
              <label>Mot de passe d'application<input type="password" name="gmail.appPassword" data-secret placeholder="abcd efgh ijkl mnop"><span class="aide">16 caractères, avec ou sans espaces. Ce n'est pas ton mot de passe Google : la marche à suivre est juste en dessous.</span></label>
            </div>
            <p class="config-hint">
              Ce n'est PAS ton mot de passe Google habituel. Pour en créer un :
              1. va sur <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noopener">myaccount.google.com/apppasswords</a> (validation en 2 étapes déjà activée) ;
              2. donne-lui un nom (ex : "APOST") et clique sur Créer ;
              3. copie ici le code à 16 caractères affiché, avec ou sans espaces.
              Il ne sert qu'à <strong>lire</strong> ta boîte (IMAP), rien d'autre.
            </p>
          </div>

          <label class="voir-mdp"><input type="checkbox" data-voir-mdp> Afficher les mots de passe de cette page</label>
        </div>

        <!-- ===== 3. IA & SERVICES ===== -->
        <div class="config-panel" data-panel="ia">
          <div class="config-section info">
            <div class="config-section-title">Comment ça marche ?</div>
            <p class="config-desc"><strong>Une seule clé suffit</strong> pour que tout fonctionne (scores, lettres, veille, entretien...). Les autres servent de <strong>secours automatique</strong> si la première est saturée. Toutes sont <strong>gratuites</strong>. Ordre d'essai : Mistral, Groq, Gemini, OpenRouter, Z.ai, puis SiliconFlow.</p>
          </div>

          <div class="config-section" data-min="1" data-pf style="--hue:#7DA0FF;--hue-fort:#3B5BDB">
            <div class="config-section-title"><span class="pf-pastille">IA</span>Clés IA <span class="badge-usage">Utilisé par : notes, lettres, utilitaires</span></div>
            <label>Clé Mistral<input type="password" name="ia.mistralApiKey" data-secret><span class="aide">Essayée en premier. Gratuite.</span></label>
            <p class="config-hint">Créée en 30 secondes sur <a href="https://console.mistral.ai/api-keys" target="_blank" rel="noopener">console.mistral.ai/api-keys</a> via "Create new key".</p>
            <details class="cles-secours" id="cles-secours">
            <summary>Ajouter une autre clé (Groq, Gemini, OpenRouter, Z.ai, SiliconFlow)</summary>
            <label>Clé Groq<input type="password" name="ia.groqApiKey" data-secret placeholder="gsk_..."><span class="aide">Sert de secours quand Mistral atteint sa limite du jour. Commence par <code>gsk_</code>. Gratuite.</span></label>
            <p class="config-hint">Gratuit. Direction <a href="https://console.groq.com/keys" target="_blank" rel="noopener">console.groq.com/keys</a>, connexion via Google ou GitHub, puis "Create API Key". Elle commence par <code>gsk_</code>.</p>
            <label>Clé Gemini<input type="password" name="ia.geminiApiKey" data-secret placeholder="AIza..."><span class="aide">Troisième secours. Gratuite, sans carte bancaire.</span></label>
            <p class="config-hint">100% gratuit. Sur <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a>, un clic sur "Create API key" suffit.</p>
            <label>Clé OpenRouter<input type="password" name="ia.openrouterApiKey" data-secret placeholder="sk-or-v1-..."><span class="aide">Quatrième secours. Gratuite, sans carte (environ 50 requêtes par jour).</span></label>
            <p class="config-hint">Sur <a href="https://openrouter.ai/keys" target="_blank" rel="noopener">openrouter.ai/keys</a>, connexion via Google ou GitHub, puis "Create key".</p>
            <label>Clé Z.ai<input type="password" name="ia.zaiApiKey" data-secret><span class="aide">Cinquième secours (modèle GLM Flash). Gratuite, sans carte. Hébergé en Chine.</span></label>
            <p class="config-hint">Sur <a href="https://z.ai" target="_blank" rel="noopener">z.ai</a>, crée un compte puis une clé dans "API Keys".</p>
            <label>Clé SiliconFlow<input type="password" name="ia.siliconflowApiKey" data-secret placeholder="sk-..."><span class="aide">Dernier secours (petits modèles Qwen gratuits). Sans carte. Hébergé en Chine.</span></label>
            <p class="config-hint">Sur <a href="https://cloud.siliconflow.com" target="_blank" rel="noopener">cloud.siliconflow.com</a>, crée un compte puis une clé dans "API Keys".</p>
            </details>
          </div>

          <div class="config-section" data-optionnel data-pf data-chip="2Captcha" style="--hue:#FFC46B;--hue-fort:#A16600">
            <div class="config-section-title"><span class="pf-pastille">2C</span>2Captcha <span class="badge-usage">Utilisé par : Indeed</span></div>
            <p class="config-desc">Quand Indeed affiche un test anti-robot, le robot met la fenêtre au premier plan, attend que tu le résolves, puis reprend. C'est le réglage de départ, et il est gratuit.</p>
            <label class="cv-bascule">
              <input type="checkbox" name="indeed.captchaAuto" data-opt>
              <span class="cv-piste" aria-hidden="true"></span>
              <span class="cv-bascule-txt">Faire résoudre les tests par 2Captcha
                <i>Éteint par défaut. <strong>Allumé, tu contournes une protection d'Indeed, ce que ses conditions interdisent : ton compte peut être limité ou fermé.</strong> Service payant de <a href="https://2captcha.com" target="_blank" rel="noopener">2captcha.com</a>, à activer sous ta responsabilité.</i>
              </span>
            </label>
            <label>Clé 2Captcha<input type="password" name="indeed.captchaApiKey" data-opt data-secret><span class="aide">Utilisée seulement si l'interrupteur est allumé.</span></label>
          </div>

          <label class="voir-mdp"><input type="checkbox" data-voir-mdp> Afficher les clés de cette page</label>
        </div>

        <!-- ===== 4. PLATEFORMES & SEUILS ===== -->
        <div class="config-panel" data-panel="plateformes">
          <details class="config-section info">
            <summary class="config-section-title">Comment marchent les recherches, les seuils et ton compte sur chaque site</summary>
            <p class="config-desc" style="margin-bottom:2px">Chaque plateforme accepte <strong>jusqu'à trois recherches</strong>. Une seule est nécessaire ; les deux autres évitent d'avoir à changer le lien quand tu veux suivre plusieurs angles en même temps (un autre métier, une autre région, une autre fourchette de salaire). <strong>Le robot les parcourt toutes dans le même passage</strong> et ne traite qu'une fois une offre présente dans plusieurs recherches.</p>
            <p class="config-desc">Chaque offre reçoit un <strong>score de 0 à 100</strong> selon tes règles. Au-dessus du seuil de la plateforme, le robot postule (ou génère une lettre pour les plateformes en veille). En dessous, l'offre est juste enregistrée dans le suivi. <strong>Recommandation générale : 70.</strong></p>
            <div class="config-section-title">Un compte à jour sur chaque site</div>
            <p class="config-desc">Le robot ne remplace pas ton profil, il s'en sert. Sur presque toutes ces plateformes, la candidature part avec le <strong>CV et les informations enregistrés sur ton compte du site</strong>, pas seulement avec ce qui est réglé ici. Crée le compte, dépose ton CV, renseigne le profil au maximum : compétences, expériences, disponibilité, prétentions. C'est ce qui décide de la qualité de la candidature envoyée, et ce qui évite au robot de buter sur un champ obligatoire resté vide.</p>
          </details>

          <div class="config-section" data-pf style="--hue:#FF8A6B;--hue-fort:#C94C2A">
            <div class="config-section-title"><span class="pf-pastille">FW</span>FreeWork <span class="badge-usage">Compte : FreeWork</span></div>
            <p class="config-desc">Sur <a href="https://www.free-work.com/fr/tech-it/jobs" target="_blank" rel="noopener">free-work.com, rubrique Emplois</a>, applique tes filtres puis copie l'URL complète de la page de résultats.</p>
            <p class="config-compte"><i class="fa-solid fa-user-check" aria-hidden="true"></i><span><strong>Compte free-work.com nécessaire.</strong> Le robot postule en ton nom : un profil complet, un CV à jour, ton TJM et ta disponibilité renseignés donnent des candidatures nettement plus solides.</span></p>
            <div class="urls-recherche"><label>Recherche n°1<span class="oblig">obligatoire</span><input type="text" name="freework.jobsUrl" placeholder="https://www.free-work.com/fr/tech-it/jobs?..."><span class="aide">Fais ta recherche sur le site avec tes filtres, puis copie l'adresse complète depuis la barre du navigateur.</span></label><label>Recherche n°2<span class="facult">facultatif</span><input type="text" name="freework.jobsUrl2" data-opt placeholder="Une autre recherche à parcourir dans le même passage"></label><label>Recherche n°3<span class="facult">facultatif</span><input type="text" name="freework.jobsUrl3" data-opt placeholder="Une autre recherche à parcourir dans le même passage"></label></div>
            <label>Note minimum pour postuler<input type="number" min="0" max="100" name="freework.scoreThresholdLettre" placeholder="70"><span class="aide">Le robot postule à partir de ce score sur 100. En dessous, l'offre est seulement enregistrée. Conseillé : 70.</span></label>
          </div>

          <div class="config-section" data-pf style="--hue:#6CA8FF;--hue-fort:#0A66C2">
            <div class="config-section-title"><span class="pf-pastille">in</span>LinkedIn <span class="badge-usage">Compte : LinkedIn</span></div>
            <p class="config-desc">Candidature simplifiée uniquement. Le <strong>plafond quotidien</strong> protège ton compte d'une restriction : <strong>ne dépasse pas 25 par jour</strong>.</p>
            <p class="config-compte"><i class="fa-solid fa-user-check" aria-hidden="true"></i><span><strong>Compte LinkedIn nécessaire.</strong> La Candidature Simplifiée reprend ton profil et le CV qui y est déposé : un profil complet et un CV à jour comptent ici plus que la lettre.</span></p>
            <div class="config-grid2">
              <label>Métier à rechercher<span class="oblig">obligatoire</span><input type="text" name="linkedin.motsCles" placeholder="assistant administratif"><span class="aide">Ce que tu taperais dans la recherche d'emploi LinkedIn.</span></label>
              <label>Lieu<span class="facult">facultatif</span><input type="text" name="linkedin.lieu" data-opt placeholder="Lyon"><span class="aide">Ville ou région.</span></label>
              <label>Note minimum pour postuler<input type="number" min="0" max="100" name="linkedin.scoreThresholdCandidature" placeholder="80"><span class="aide">Le robot postule à partir de ce score sur 100. En dessous, l'offre est seulement enregistrée. Conseillé : 80.</span></label>
              <label>Candidatures maximum par jour<input type="number" min="1" max="50" name="linkedin.maxCandidaturesParJour" placeholder="25"><span class="aide">Au-delà de 25 par jour, LinkedIn peut restreindre le compte. Ne monte pas plus haut.</span></label>
            </div>
${blocCvGenere('linkedin')}
          </div>

          <div class="config-section" data-pf style="--hue:#5B8DEF;--hue-fort:#2557A7">
            <div class="config-section-title"><span class="pf-pastille">id</span>Indeed <span class="badge-usage">Comptes : Gmail (+ 2Captcha en option)</span></div>
            <p class="config-desc">Sur <a href="https://fr.indeed.com" target="_blank" rel="noopener">fr.indeed.com</a>, applique tes filtres puis copie l'URL complète des résultats. Le robot postule via Indeed Apply.</p>
            <p class="config-compte"><i class="fa-solid fa-user-check" aria-hidden="true"></i><span><strong>Compte Indeed nécessaire.</strong> Indeed Apply envoie le CV déposé sur ton compte et préremplit ses questions depuis ton profil : garde les deux à jour.</span></p>
            <div class="urls-recherche"><label>Recherche n°1<span class="oblig">obligatoire</span><input type="text" name="indeed.jobsUrl" placeholder="https://fr.indeed.com/jobs?q=...&l=..."><span class="aide">Fais ta recherche sur le site avec tes filtres, puis copie l'adresse complète depuis la barre du navigateur.</span></label><label>Recherche n°2<span class="facult">facultatif</span><input type="text" name="indeed.jobsUrl2" data-opt placeholder="Une autre recherche à parcourir dans le même passage"></label><label>Recherche n°3<span class="facult">facultatif</span><input type="text" name="indeed.jobsUrl3" data-opt placeholder="Une autre recherche à parcourir dans le même passage"></label></div>
            <label>Note minimum pour postuler<input type="number" min="0" max="100" name="indeed.scoreThresholdLettre" placeholder="85"><span class="aide">Le robot postule à partir de ce score sur 100. En dessous, l'offre est seulement enregistrée. Conseillé : 85.</span></label>
${blocCvGenere('indeed')}
          </div>

          <div class="config-section" data-pf style="--hue:#8A97FF;--hue-fort:#4F5BD5">
            <div class="config-section-title"><span class="pf-pastille">FT</span>France Travail <span class="badge-usage">Comptes : France Travail + Gmail</span></div>
            <p class="config-desc">Sur <a href="https://candidat.francetravail.fr/offres/recherche" target="_blank" rel="noopener">francetravail.fr, Rechercher un emploi</a>, applique tes filtres puis copie l'URL. Les candidatures "site externe" sont marquées dans le CSV pour que tu postules à la main.</p>
            <p class="config-compte"><i class="fa-solid fa-user-check" aria-hidden="true"></i><span><strong>Espace candidat France Travail nécessaire.</strong> Ton profil et le CV qui y est enregistré accompagnent chaque candidature : complète-les avant de lancer.</span></p>
            <div class="urls-recherche"><label>Recherche n°1<span class="oblig">obligatoire</span><input type="text" name="francetravail.jobsUrl" placeholder="https://candidat.francetravail.fr/offres/recherche?..."><span class="aide">Fais ta recherche sur le site avec tes filtres, puis copie l'adresse complète depuis la barre du navigateur.</span></label><label>Recherche n°2<span class="facult">facultatif</span><input type="text" name="francetravail.jobsUrl2" data-opt placeholder="Une autre recherche à parcourir dans le même passage"></label><label>Recherche n°3<span class="facult">facultatif</span><input type="text" name="francetravail.jobsUrl3" data-opt placeholder="Une autre recherche à parcourir dans le même passage"></label></div>
            <label>Note minimum pour postuler<input type="number" min="0" max="100" name="francetravail.scoreThresholdCandidature" placeholder="70"><span class="aide">Le robot postule à partir de ce score sur 100. En dessous, l'offre est seulement enregistrée. Conseillé : 70.</span></label>
${blocCvGenere('francetravail')}
          </div>

          <div class="config-section" data-pf style="--hue:#FF7A9E;--hue-fort:#D6336C">
            <div class="config-section-title"><span class="pf-pastille">LS</span>La Sécu Recrute <span class="badge-usage">Aucun compte nécessaire</span></div>
            <p class="config-desc">Sur <a href="https://www.lasecurecrute.fr/recherche" target="_blank" rel="noopener">lasecurecrute.fr, Rechercher</a>, applique tes filtres puis copie l'URL. La candidature se fait par formulaire, sans compte. Les offres sans bouton Postuler sont marquées "à faire manuellement".</p>
            <p class="config-compte"><i class="fa-solid fa-user-check" aria-hidden="true"></i><span><strong>Aucun compte à créer ici.</strong> Le formulaire est rempli à partir de ton CV et de tes règles : ce sont eux qu'il faut soigner pour cette plateforme.</span></p>
            <div class="urls-recherche"><label>Recherche n°1<span class="oblig">obligatoire</span><input type="text" name="lasecu.jobsUrl" placeholder="https://www.lasecurecrute.fr/recherche?..."><span class="aide">Fais ta recherche sur le site avec tes filtres, puis copie l'adresse complète depuis la barre du navigateur.</span></label><label>Recherche n°2<span class="facult">facultatif</span><input type="text" name="lasecu.jobsUrl2" data-opt placeholder="Une autre recherche à parcourir dans le même passage"></label><label>Recherche n°3<span class="facult">facultatif</span><input type="text" name="lasecu.jobsUrl3" data-opt placeholder="Une autre recherche à parcourir dans le même passage"></label></div>
            <label>Note minimum pour postuler<input type="number" min="0" max="100" name="lasecu.scoreThresholdCandidature" placeholder="70"><span class="aide">Le robot postule à partir de ce score sur 100. En dessous, l'offre est seulement enregistrée. Conseillé : 70.</span></label>
${blocCvGenere('lasecu')}
          </div>

          <div class="config-section" data-pf style="--hue:#C9A2FF;--hue-fort:#7C4DCC">
            <div class="config-section-title"><span class="pf-pastille">LH</span>Le Hibou <span class="badge-usage">Compte : LinkedIn</span></div>
            <p class="config-desc">Sur <a href="https://www.lehibou.com/recherche/annonces" target="_blank" rel="noopener">lehibou.com, Rechercher</a>, applique tes filtres (TJM, titre, lieu, télétravail...) puis copie l'URL. Lettre et questions de présélection remplies par l'IA.</p>
            <p class="config-compte"><i class="fa-solid fa-user-check" aria-hidden="true"></i><span><strong>Compte Le Hibou nécessaire</strong> (créé via LinkedIn). Le client consulte ton profil freelance : TJM, compétences et missions renseignés pèsent autant que la lettre.</span></p>
            <div class="urls-recherche"><label>Recherche n°1<span class="oblig">obligatoire</span><input type="text" name="lehibou.jobsUrl" placeholder="https://www.lehibou.com/recherche/annonces?..."><span class="aide">Fais ta recherche sur le site avec tes filtres, puis copie l'adresse complète depuis la barre du navigateur.</span></label><label>Recherche n°2<span class="facult">facultatif</span><input type="text" name="lehibou.jobsUrl2" data-opt placeholder="Une autre recherche à parcourir dans le même passage"></label><label>Recherche n°3<span class="facult">facultatif</span><input type="text" name="lehibou.jobsUrl3" data-opt placeholder="Une autre recherche à parcourir dans le même passage"></label></div>
            <label>Note minimum pour postuler<input type="number" min="0" max="100" name="lehibou.scoreThresholdCandidature" placeholder="70"><span class="aide">Le robot postule à partir de ce score sur 100. En dessous, l'offre est seulement enregistrée. Conseillé : 70.</span></label>
          </div>

          <div class="config-section" data-pf style="--hue:#8E96D6;--hue-fort:#232558">
            <div class="config-section-title"><span class="pf-pastille">Ap</span>Apec <span class="badge-usage">Compte : Apec</span></div>
            <p class="config-desc">Sur <a href="https://www.apec.fr/candidat/recherche-emploi.html/emploi" target="_blank" rel="noopener">apec.fr, Rechercher une offre</a>, applique tes filtres (métier, lieu, salaire...) puis copie l'URL. Le robot postule <strong>depuis l'Apec</strong> avec ton CV et un message de 500 caractères maximum. Les offres qui renvoient vers le site de l'entreprise sont notées « à faire à la main » dans le suivi.</p>
            <p class="config-compte"><i class="fa-solid fa-user-check" aria-hidden="true"></i><span><strong>Espace candidat Apec nécessaire.</strong> Le robot joint en priorité le CV déposé sur ton compte : dépose-le et complète ton profil, sinon la candidature part plus pauvre.</span></p>
            <div class="urls-recherche"><label>Recherche n°1<span class="oblig">obligatoire</span><input type="text" name="apec.jobsUrl" placeholder="https://www.apec.fr/candidat/recherche-emploi.html/emploi?..."><span class="aide">Fais ta recherche sur le site avec tes filtres, puis copie l'adresse complète depuis la barre du navigateur.</span></label><label>Recherche n°2<span class="facult">facultatif</span><input type="text" name="apec.jobsUrl2" data-opt placeholder="Une autre recherche à parcourir dans le même passage"></label><label>Recherche n°3<span class="facult">facultatif</span><input type="text" name="apec.jobsUrl3" data-opt placeholder="Une autre recherche à parcourir dans le même passage"></label></div>
            <label>Note minimum pour postuler<input type="number" min="0" max="100" name="apec.scoreThresholdCandidature" placeholder="70"><span class="aide">Le robot postule à partir de ce score sur 100. En dessous, l'offre est seulement enregistrée. Conseillé : 70.</span></label>
${blocCvGenere('apec')}
            <p class="config-hint">Les cookies non essentiels sont refusés à chaque passage. Si l'Apec met ses conditions générales à jour, le robot s'arrête : c'est à toi de les accepter.</p>
          </div>

          <div class="config-section" data-pf style="--hue:#7DE0C4;--hue-fort:#12836B">
            <div class="config-section-title"><span class="pf-pastille">Kx</span>Kicklox <span class="badge-usage">Compte : LinkedIn</span></div>
            <p class="config-desc">Sur <a href="https://app.kicklox.com/missions" target="_blank" rel="noopener">app.kicklox.com, page Offres</a>, applique tes filtres (catégorie, compétences, localisation, type de contrat...) puis copie l'URL. Le robot parcourt toutes les pages de résultats, analyse chaque mission, puis remplit la candidature : CV joint, tarif, cases à cocher et message (limité à 500 caractères par le site).</p>
            <p class="config-compte"><i class="fa-solid fa-user-check" aria-hidden="true"></i><span><strong>Compte Kicklox nécessaire</strong> (créé via LinkedIn). La fenêtre de candidature se préremplit depuis ton profil : CV, TJM et compétences complétés évitent les champs laissés vides.</span></p>
            <div class="urls-recherche"><label>Recherche n°1<span class="oblig">obligatoire</span><input type="text" name="kicklox.jobsUrl" placeholder="https://app.kicklox.com/missions?..."><span class="aide">Fais ta recherche sur le site avec tes filtres, puis copie l'adresse complète depuis la barre du navigateur.</span></label><label>Recherche n°2<span class="facult">facultatif</span><input type="text" name="kicklox.jobsUrl2" data-opt placeholder="Une autre recherche à parcourir dans le même passage"></label><label>Recherche n°3<span class="facult">facultatif</span><input type="text" name="kicklox.jobsUrl3" data-opt placeholder="Une autre recherche à parcourir dans le même passage"></label></div>
            <label>Note minimum pour postuler<input type="number" min="0" max="100" name="kicklox.scoreThresholdCandidature" placeholder="70"><span class="aide">Le robot postule à partir de ce score sur 100. En dessous, l'offre est seulement enregistrée. Conseillé : 70.</span></label>
            <label>TJM proposé<input type="number" min="0" step="10" name="kicklox.tjmPropose" data-opt placeholder="600"><span class="aide">Vide = le robot garde le tarif prérempli par Kicklox ; sinon il propose le haut de la fourchette de l'annonce.</span></label>
${blocCvGenere('kicklox')}
            <p class="config-hint">Le bouton rouge « Masquer cette offre » n'est jamais cliqué. Une mission déjà traitée n'est jamais reprise, et celles qui n'ont plus de bouton Postuler sont notées « Déjà postulé » dans le suivi.</p>
          </div>

          <div class="config-section" data-pf style="--hue:#5AC8FA;--hue-fort:#0B6FA4">
            <div class="config-section-title"><span class="pf-pastille">f.</span>Freelance.com <span class="badge-usage">Compte : Freelance.com</span></div>
            <p class="config-desc">Sur <a href="https://plateforme.freelance.com/freelance/missions/search" target="_blank" rel="noopener">plateforme.freelance.com, Recherche de missions</a>, applique tes filtres (mot-clé, secteur, télétravail, TJM) puis copie l'URL complète de la page de résultats.</p>
            <p class="config-compte"><i class="fa-solid fa-user-check" aria-hidden="true"></i><span><strong>Compte Freelance.com nécessaire.</strong> C'est le CV de ton profil qui part, pas celui d'APOST : tiens-le à jour, avec ton TJM et tes compétences.</span></p>
            <div class="urls-recherche"><label>Recherche n°1<span class="oblig">obligatoire</span><input type="text" name="freelancecom.jobsUrl" placeholder="https://plateforme.freelance.com/freelance/missions/search?q=..."><span class="aide">Fais ta recherche sur le site avec tes filtres, puis copie l'adresse complète depuis la barre du navigateur.</span></label><label>Recherche n°2<span class="facult">facultatif</span><input type="text" name="freelancecom.jobsUrl2" data-opt placeholder="Une autre recherche à parcourir dans le même passage"></label><label>Recherche n°3<span class="facult">facultatif</span><input type="text" name="freelancecom.jobsUrl3" data-opt placeholder="Une autre recherche à parcourir dans le même passage"></label></div>
            <label>Note minimum pour postuler<input type="number" min="0" max="100" name="freelancecom.scoreThresholdCandidature" placeholder="70"><span class="aide">Le robot postule à partir de ce score sur 100. En dessous, l'offre est seulement enregistrée. Conseillé : 70.</span></label>
            <div class="config-grid2">
              <label>TJM proposé<input type="number" min="0" step="10" name="freelancecom.tjmPropose" data-opt placeholder="600"><span class="aide">Le tarif inscrit sur chaque candidature. Vide = le robot garde celui de ton profil Freelance.com.</span></label>
              <label>Date de disponibilité<input type="text" name="freelancecom.disponibilite" data-opt placeholder="JJ/MM/AAAA"><span class="aide">Vide = la date du jour où le robot postule, autrement dit « dès que possible ».</span></label>
            </div>
            <p class="config-hint">Le formulaire de Freelance.com ne comporte pas de champ lettre de motivation : la candidature envoie ton TJM, ta date de disponibilité et le CV de ton profil. La lettre est quand même rédigée et enregistrée dans le suivi, pour le rapport et pour répondre au recruteur ensuite. Le numéro de page, lui, n'apparaît pas dans l'URL : le robot parcourt la pagination tout seul.</p>
          </div>

          <div class="config-section" data-pf style="--hue:#FFD166;--hue-fort:#A16600">
            <div class="config-section-title"><span class="pf-pastille">W.</span>Welcome To The Jungle <span class="badge-usage">Compte : LinkedIn</span> <span class="badge-usage">Mode veille</span></div>
            <p class="config-desc">WTTJ renvoie vers le site du recruteur, donc pas de candidature automatique. Au-dessus du seuil, une lettre est générée dans les logs, prête à copier pour postuler toi-même.</p>
            <p class="config-compte"><i class="fa-solid fa-user-check" aria-hidden="true"></i><span><strong>Compte Welcome To The Jungle nécessaire</strong> (créé via LinkedIn). Il sert à lire les offres qui te correspondent : plus ton profil est renseigné, plus la sélection est juste.</span></p>
            <label>Seuil de génération de lettre<input type="number" min="0" max="100" name="wttj.scoreThresholdLettre" placeholder="70"><span class="aide">Au-dessus de ce score, une lettre est rédigée et affichée dans le terminal, prête à copier.</span></label>
          </div>

          <div class="config-section" data-pf style="--hue:#8AA9FF;--hue-fort:#000091">
            <div class="config-section-title"><span class="pf-pastille">SP</span>Choisir le service public <span class="badge-usage">Aucun compte nécessaire</span> <span class="badge-usage">Mode veille</span></div>
            <p class="config-desc">Le portail officiel de l'emploi public : État, hôpitaux, collectivités. Sur <a href="https://choisirleservicepublic.gouv.fr/nos-offres/" target="_blank" rel="noopener">choisirleservicepublic.gouv.fr, page Nos offres</a>, applique tes filtres (<strong>Domaine</strong>, <strong>Localisation</strong>, catégorie, nature de l'emploi, télétravail...) puis copie l'URL complète des résultats. Le robot parcourt <strong>toutes les pages</strong>, lit chaque fiche en entier (missions, profil, catégorie, conditions particulières) et la note.</p>
            <p class="config-hint"><strong>Passe par les filtres, pas par la barre de recherche.</strong> Le mot-clé tapé dans la barre ne s'inscrit pas dans l'adresse : une URL copiée après une recherche par mot-clé ramène les 60 000 offres du portail, tous métiers confondus. Une bonne adresse contient <code>/nos-offres/filtres/…</code>. Le tri fin, c'est l'IA qui le fait ensuite, offre par offre.</p>
            <p class="config-compte"><i class="fa-solid fa-user-check" aria-hidden="true"></i><span><strong>Aucun compte à créer ici.</strong> Ce robot ne postule jamais : chaque administration a son propre formulaire, et beaucoup demandent un dossier par e-mail. Les offres au-dessus du seuil sont marquées <strong>« à candidater »</strong> dans le suivi, avec la date limite et l'adresse où envoyer ton dossier.</span></p>
            <div class="urls-recherche"><label>Recherche n°1<span class="oblig">obligatoire</span><input type="text" name="servicepublic.jobsUrl" placeholder="https://choisirleservicepublic.gouv.fr/nos-offres/filtres/..."><span class="aide">Fais ta recherche sur le site avec tes filtres, puis copie l'adresse complète depuis la barre du navigateur.</span></label><label>Recherche n°2<span class="facult">facultatif</span><input type="text" name="servicepublic.jobsUrl2" data-opt placeholder="Une autre recherche à parcourir dans le même passage"></label><label>Recherche n°3<span class="facult">facultatif</span><input type="text" name="servicepublic.jobsUrl3" data-opt placeholder="Une autre recherche à parcourir dans le même passage"></label></div>
            <div class="config-grid2">
              <label>Seuil pour marquer « à candidater »<input type="number" min="0" max="100" name="servicepublic.scoreThresholdLettre" placeholder="70"><span class="aide">Au-dessus de ce score, la lettre est rédigée et l'offre passe en « à candidater ». En dessous, elle est seulement enregistrée. Conseillé : 70.</span></label>
              <label>Offres analysées par lancement<input type="number" min="10" max="300" name="servicepublic.maxOffresParPassage" data-opt placeholder="60"><span class="aide">Le site publie plus de mille offres par domaine. Les offres déjà vues étant sautées, chaque lancement avance dans la liste.</span></label>
            </div>
            <p class="config-hint">Les offres sans rémunération affichée ne sont pas pénalisées : la grille indiciaire n'est presque jamais publiée. En revanche, une nationalité française exigée, une habilitation Secret ou un concours obligatoire sont signalés dans la justification.</p>
          </div>

          <div class="config-section" data-pf style="--hue:#43D9A3;--hue-fort:#0B855C">
            <div class="config-section-title"><span class="pf-pastille">HW</span>HelloWork <span class="badge-usage">Compte : LinkedIn</span></div>
            <p class="config-desc">Sur <a href="https://www.hellowork.com/fr-fr/emploi/recherche.html" target="_blank" rel="noopener">hellowork.com, Rechercher</a>, applique tes filtres (contrat, secteur, lieu...) puis copie l'URL. Connexion automatique via ton compte LinkedIn. CV uploadé et lettre de motivation rédigée par l'IA.</p>
            <p class="config-compte"><i class="fa-solid fa-user-check" aria-hidden="true"></i><span><strong>Compte HelloWork nécessaire</strong> (créé via LinkedIn). Complète le profil et dépose un CV : le formulaire de candidature s'appuie dessus.</span></p>
            <div class="urls-recherche"><label>Recherche n°1<span class="oblig">obligatoire</span><input type="text" name="hellowork.jobsUrl" placeholder="https://www.hellowork.com/fr-fr/emploi/recherche.html?k=..."><span class="aide">Fais ta recherche sur le site avec tes filtres, puis copie l'adresse complète depuis la barre du navigateur.</span></label><label>Recherche n°2<span class="facult">facultatif</span><input type="text" name="hellowork.jobsUrl2" data-opt placeholder="Une autre recherche à parcourir dans le même passage"></label><label>Recherche n°3<span class="facult">facultatif</span><input type="text" name="hellowork.jobsUrl3" data-opt placeholder="Une autre recherche à parcourir dans le même passage"></label></div>
            <label>Note minimum pour postuler<input type="number" min="0" max="100" name="hellowork.scoreThresholdCandidature" placeholder="70"><span class="aide">Le robot postule à partir de ce score sur 100. En dessous, l'offre est seulement enregistrée. Conseillé : 70.</span></label>
${blocCvGenere('hellowork')}
          </div>

          <div class="config-section" data-pf style="--hue:#9BC4FF;--hue-fort:#1B4F9C">
            <div class="config-section-title"><span class="pf-pastille">LJ</span>Les Jeudis <span class="badge-usage">Compte : LinkedIn</span></div>
            <p class="config-desc">Sur <a href="https://lesjeudis.com/jobs" target="_blank" rel="noopener">lesjeudis.com, Offres d'emploi</a>, applique tes filtres (métier, lieu, contrat, télétravail...) puis copie l'URL. Connexion via LinkedIn. Sur les offres marquées <strong>« Application rapide »</strong>, le robot remplit l'assistant en trois étapes et joint ton CV avec une lettre de motivation générée en PDF.</p>
            <p class="config-compte"><i class="fa-solid fa-user-check" aria-hidden="true"></i><span><strong>Compte Les Jeudis nécessaire</strong> (créé via LinkedIn). L'assistant préremplit tes coordonnées depuis le compte : prénom, nom, e-mail et téléphone doivent y être justes.</span></p>
            <div class="urls-recherche"><label>Recherche n°1<span class="oblig">obligatoire</span><input type="text" name="lesjeudis.jobsUrl" placeholder="https://lesjeudis.com/jobs?search=..."><span class="aide">Fais ta recherche sur le site avec tes filtres, puis copie l'adresse complète depuis la barre du navigateur.</span></label><label>Recherche n°2<span class="facult">facultatif</span><input type="text" name="lesjeudis.jobsUrl2" data-opt placeholder="Une autre recherche à parcourir dans le même passage"></label><label>Recherche n°3<span class="facult">facultatif</span><input type="text" name="lesjeudis.jobsUrl3" data-opt placeholder="Une autre recherche à parcourir dans le même passage"></label></div>
            <label>Note minimum pour postuler<input type="number" min="0" max="100" name="lesjeudis.scoreThresholdCandidature" placeholder="70"><span class="aide">Le robot postule à partir de ce score sur 100. En dessous, l'offre est seulement enregistrée. Conseillé : 70.</span></label>
            <p class="config-hint">Les offres marquées « Postuler » renvoient vers le site du recruteur : comme sur Welcome To The Jungle, elles sont quand même analysées et notées, la lettre est écrite et gardée dans le suivi, et la candidature est marquée « à faire à la main ».</p>
          </div>

          <div class="config-section" data-pf style="--hue:#FFB067;--hue-fort:#B4530A">
            <div class="config-section-title"><span class="pf-pastille">MJ</span>Meteojob <span class="badge-usage">Compte : LinkedIn</span></div>
            <p class="config-desc">Sur <a href="https://www.meteojob.com/jobs/search" target="_blank" rel="noopener">meteojob.com, Offres d'emploi</a>, applique tes filtres (métier, lieu, contrat, télétravail...) puis copie l'URL. Connexion via LinkedIn. Sur les annonces marquées <strong>« Candidature facile »</strong>, le robot joint le CV de ton compte et écrit un <strong>message au recruteur propre à l'annonce</strong>, puis envoie.</p>
            <p class="config-compte"><i class="fa-solid fa-user-check" aria-hidden="true"></i><span><strong>Compte Meteojob nécessaire</strong> (créé via LinkedIn). La candidature joint le CV déposé sur ton compte : dépose-le et complète ton profil avant de lancer.</span></p>
            <div class="urls-recherche"><label>Recherche n°1<span class="oblig">obligatoire</span><input type="text" name="meteojob.jobsUrl" placeholder="https://www.meteojob.com/jobs/search?..."><span class="aide">Fais ta recherche sur le site avec tes filtres, puis copie l'adresse complète depuis la barre du navigateur.</span></label><label>Recherche n°2<span class="facult">facultatif</span><input type="text" name="meteojob.jobsUrl2" data-opt placeholder="Une autre recherche à parcourir dans le même passage"></label><label>Recherche n°3<span class="facult">facultatif</span><input type="text" name="meteojob.jobsUrl3" data-opt placeholder="Une autre recherche à parcourir dans le même passage"></label></div>
            <label>Note minimum pour postuler<input type="number" min="0" max="100" name="meteojob.scoreThresholdCandidature" placeholder="70"><span class="aide">Le robot postule à partir de ce score sur 100. En dessous, l'offre est seulement enregistrée. Conseillé : 70.</span></label>
${blocCvGenere('meteojob')}
            <p class="config-hint">Les autres annonces renvoient vers le site du recruteur : elles sont quand même analysées et notées, le message est gardé dans le suivi, et la candidature est marquée « à faire à la main ». Meteojob protège sa connexion et son envoi par un contrôle anti-robot invisible : s'il demande une action, le robot te laisse la main dans la fenêtre ouverte.</p>
          </div>
          <!-- La candidature spontanee n'a pas de reglages ici : nombre
               d'entreprises, zone et secteurs sont demandes dans Utilitaires IA
               au moment de lancer l'outil, qui ne lit jamais config.json. Deux
               endroits pour un meme reglage, dont un sans effet, valait mieux
               qu'un seul : celui qui sert. -->
        </div>

      </div><!-- /reglages-contenu -->
    </div><!-- /reglages-corps interne -->

    <div class="reglages-pied" id="reglages-pied">
      <span class="config-status" id="config-status" role="status"></span>
      <button type="button" class="btn-secondary" id="btn-suite-guide" hidden></button>
      <button type="button" class="btn-secondary" id="btn-abandonner">Abandonner</button>
      <button type="submit" class="btn-primary" id="btn-garder">Enregistrer</button>
    </div>
    </form>
  </div>
</div>

<div class="avis" id="avis" role="status"></div>

<script type="module">
${JS}
</script>
</body>
</html>`;
}

module.exports = { chargerHtml };
