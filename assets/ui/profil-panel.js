/* ============================================================
   APOST — panneau « Mon profil »
   Ce que l'IA a compris du candidat a partir de son CV et de ses regles.
   C'est exactement la lecture qui sert a noter les offres : la montrer permet
   de verifier que le robot a bien compris avant de le laisser postuler.
   S'injecte a droite du dashboard.
   ============================================================ */
(function () {
  if (window.__apostProfil) return;
  window.__apostProfil = true;

  const CSS = `
  .profilpan {
    position: fixed; top: 0; right: 0; width: 336px; height: 100dvh;
    overflow: hidden auto; z-index: 40; display: flex; flex-direction: column;
    background: var(--surface, #fff); border-left: 1px solid var(--line, #E8E8ED);
    padding: 18px 20px 14px; font-size: 13px;
  }
  .profilpan::-webkit-scrollbar { width: 8px; }
  .profilpan::-webkit-scrollbar-thumb { background: var(--line-strong, #D2D2D7); border-radius: 980px; border: 2px solid var(--surface, #fff); }
  .profilpan::-webkit-scrollbar-thumb:hover { background: #B8B8BF; }

  /* Un seul niveau decale, jamais deux : .shell ET .content compteraient la
     largeur du panneau deux fois et feraient defiler la page en largeur. */
  body.a-profil { overflow-x: hidden; }
  body.a-profil .content { padding-right: 336px; }
  @media (max-width: 1480px) {
    .profilpan { display: none; }
    body.a-profil .content { padding-right: 0; }
  }

  /* ── En-tete ── */
  .pp-tete { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 18px; }
  .pp-tete h2 { font-size: 14px; font-weight: 600; letter-spacing: -0.01em; color: var(--ink, #1D1D1F); }
  .pp-refaire {
    font-size: 11.5px; font-weight: 500; color: var(--muted, #6E6E73); cursor: pointer; font-family: inherit;
    display: inline-flex; align-items: center; gap: 6px; padding: 5px 11px; border-radius: 980px;
    border: 1px solid var(--line, #E8E8ED); background: var(--surface-2, #F5F5F7);
    transition: background 180ms cubic-bezier(.25,.1,.25,1), color 180ms;
  }
  .pp-refaire:hover { background: var(--accent-soft); color: var(--ink, #1D1D1F); }
  .pp-refaire:active { transform: scale(.97); }
  .pp-refaire[disabled] { opacity: .55; cursor: default; }

  /* ── Identite ── */
  .pp-id { display: flex; gap: 13px; align-items: center; margin-bottom: 14px; }
  .pp-ava {
    width: 52px; height: 52px; border-radius: 50%; flex: 0 0 52px;
    background: var(--accent-soft, #EAF3FF); color: var(--accent-fg, #0062C4);
    display: flex; align-items: center; justify-content: center;
    font-size: 18px; font-weight: 600; letter-spacing: -0.02em;
    overflow: hidden; position: relative;
  }
  /* La photo se pose PAR-DESSUS les initiales : si elle manque, le script la
     retire et le cercle garde son texte sans avoir bouge. */
  .pp-ava img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .pp-nom { font-size: 15px; font-weight: 600; letter-spacing: -0.015em; line-height: 1.25; color: var(--ink, #1D1D1F); }
  .pp-titre { color: var(--muted, #6E6E73); font-size: 12px; line-height: 1.45; margin-top: 3px; }

  .pp-meta { display: flex; flex-direction: column; gap: 6px; margin-bottom: 16px; }
  .pp-lien {
    display: flex; align-items: center; gap: 9px; color: var(--muted, #6E6E73);
    font-size: 12px; text-decoration: none; transition: color 180ms;
  }
  .pp-lien i { width: 13px; text-align: center; color: var(--muted-2, #6F6F74); font-size: 11px; }
  a.pp-lien:hover { color: var(--accent-fg, #0062C4); }

  /* ── Faits saillants ── */
  .pp-faits { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 4px; }
  .pp-fait {
    font-size: 11.5px; font-weight: 500; padding: 5px 11px; border-radius: 980px;
    background: var(--surface-2, #F5F5F7); border: 1px solid var(--line, #E8E8ED);
    color: var(--ink, #1D1D1F); white-space: nowrap;
  }

  /* ── Sections repliables ──
     Libelles en casse normale : sept intitules en capitales espacees les uns
     sous les autres crient tous pareil et on ne lit plus rien. */
  .pp-sec { border-top: 1px solid var(--line, #E8E8ED); }
  .pp-sec:first-of-type { margin-top: 14px; }
  .pp-sec > summary {
    list-style: none; cursor: pointer; padding: 10px 0;
    display: flex; align-items: center; gap: 8px;
    font-size: 12.5px; font-weight: 600; letter-spacing: -0.005em; color: var(--ink, #1D1D1F);
  }
  .pp-sec > summary::-webkit-details-marker { display: none; }
  .pp-sec > summary:hover { color: var(--accent-fg, #0062C4); }
  .pp-nb {
    font-size: 10.5px; font-weight: 600; color: var(--muted-2, #6F6F74);
    background: var(--surface-2, #F5F5F7); border-radius: 980px; padding: 1px 7px;
    font-variant-numeric: tabular-nums;
  }
  .pp-sec > summary::after {
    content: '\\f078'; font-family: 'Font Awesome 6 Free'; font-weight: 900; font-size: 8px;
    color: var(--muted-2, #6F6F74); margin-left: auto;
    transition: transform 180ms cubic-bezier(.25,.1,.25,1);
  }
  .pp-sec[open] > summary::after { transform: rotate(180deg); }
  .pp-puces { display: flex; flex-wrap: wrap; gap: 5px; padding-bottom: 14px; }
  .pp-puce {
    font-size: 11.5px; line-height: 1.35; padding: 5px 10px; border-radius: 8px;
    background: var(--surface-2, #F5F5F7); border: 1px solid var(--line, #E8E8ED);
    color: var(--ink, #1D1D1F);
  }
  /* Les metiers compatibles sont la cible du robot : ils meritent l'accent. */
  .pp-puce.cible { background: var(--accent-soft, #EAF3FF); border-color: transparent; color: var(--accent-fg, #0062C4); font-weight: 500; }
  .pp-puce.rouge { background: var(--red-soft, #FFECEB); border-color: transparent; color: var(--red-fg, #C4291D); }

  /* Tout tient sans defiler : une rubrique ouverte a la fois, et le contenu se
     resserre par paliers selon la hauteur de l'ecran (voir ajuster). */
  .pp-serre .pp-id { margin-bottom: 10px; } .pp-serre .pp-meta { margin-bottom: 10px; gap: 4px; }
  .pp-serre .pp-tete { margin-bottom: 10px; }
  .pp-serre .pp-sec > summary { padding: 7px 0; }
  .pp-serre .pp-puces { gap: 4px; padding-bottom: 9px; } .pp-serre .pp-puce { padding: 3px 8px; font-size: 11.5px; }
  .pp-serre .pp-fait { padding: 3px 9px; } .pp-serre .pp-source { display: none; }
  .pp-texte .pp-puces { display: block; line-height: 1.5; }
  .pp-texte .pp-puce, .pp-texte .pp-puce.cible, .pp-texte .pp-puce.rouge { display: inline; padding: 0; border: none; background: none; font-size: 12px; }
  .pp-texte .pp-puce:not(:last-child)::after { content: ', '; color: var(--muted-2); }
  .pp-mini .pp-faits, .pp-mini .pp-meta { display: none; }
  .pp-mini .pp-sec > summary { padding: 5px 0; }

  .pp-source { margin-top: auto; padding-top: 11px; border-top: 1px solid var(--line, #E8E8ED);
    font-size: 11px; line-height: 1.5; color: var(--muted-2, #6F6F74); }
  .pp-vide { color: var(--muted-2, #6F6F74); font-size: 12.5px; line-height: 1.6; }
  .pp-gen {
    width: 100%; margin-top: 12px; padding: 10px; border-radius: 980px; cursor: pointer; font-family: inherit;
    border: none; background: var(--accent, #0071E3); color: #fff; font-size: 13px; font-weight: 500;
    transition: background 180ms, transform 100ms ease-out;
  }
  .pp-gen:hover { background: var(--accent-hover, #0077ED); }
  .pp-gen:active { transform: scale(.97); }
  @media (prefers-reduced-motion: reduce) { .profilpan * { transition-duration: .01ms !important; } }
  `;

  // Lue par l'IA dans le CV : « site.fr » ouvrait une page d'APOST, et rien
  // d'autre qu'une adresse web ne doit devenir un lien.
  function adresseWeb(u) { return /^https?:\/\//i.test(u) ? u : 'https://' + u; }
  function ech(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function initiales(nom) {
    const m = String(nom || '').trim().split(/\s+/).filter(Boolean);
    if (!m.length) return '?';
    return (m[0][0] + (m.length > 1 ? m[m.length - 1][0] : '')).toUpperCase();
  }
  // L'IA rend parfois « RSSI.Chef de projet.Security Manager » : des points
  // colles se lisent comme une faute de frappe, pas comme une enumeration.
  function titreLisible(t) {
    return String(t || '')
      .split(/\s*[.·|/]\s*/).map(function (x) { return x.trim(); }).filter(Boolean)
      .join(' · ');
  }
  function section(titre, liste, ouvert, classe) {
    if (!liste || !liste.length) return '';
    return '<details class="pp-sec" name="profil"' + (ouvert ? ' open' : '') + '>'
      + '<summary>' + ech(titre) + '<span class="pp-nb">' + liste.length + '</span></summary>'
      + '<div class="pp-puces">'
      + liste.map(function (v) { return '<span class="pp-puce' + (classe ? ' ' + classe : '') + '">' + ech(v) + '</span>'; }).join('')
      + '</div></details>';
  }

  function ajuster(pan) {
    ['', 'pp-serre', 'pp-serre pp-texte', 'pp-serre pp-texte pp-mini'].some(function (c) {
      pan.className = 'profilpan ' + c;
      return pan.scrollHeight <= pan.clientHeight;
    });
  }

  function rendre(pan, p) {
    pan.innerHTML =
      '<div class="pp-tete"><h2>Mon profil</h2>'
      + '<button class="pp-refaire" id="pp-refaire"><i class="fa-solid fa-arrows-rotate"></i> Actualiser</button></div>'
      + '<div class="pp-id">'
        + '<div class="pp-ava">' + ech(initiales(p.nom))
          + (p.photo ? '<img src="/api/profil/photo" alt="" onerror="this.remove()">' : '')
        + '</div>'
        + '<div><div class="pp-nom">' + ech(p.nom || 'Profil') + '</div>'
        + '<div class="pp-titre">' + ech(titreLisible(p.titre)) + '</div></div>'
      + '</div>'
      + '<div class="pp-meta">'
        + (p.localisation ? '<span class="pp-lien"><i class="fa-solid fa-location-dot"></i>' + ech(p.localisation) + '</span>' : '')
        + (p.email ? '<a class="pp-lien" href="mailto:' + ech(p.email) + '"><i class="fa-regular fa-envelope"></i>' + ech(p.email) + '</a>' : '')
        + (p.linkedin ? '<a class="pp-lien" href="' + ech(adresseWeb(p.linkedin)) + '" target="_blank" rel="noopener"><i class="fa-brands fa-linkedin"></i>' + ech(p.linkedin.replace(/^https?:\/\/(www\.)?/, '')) + '</a>' : '')
        + (p.site ? '<a class="pp-lien" href="' + ech(adresseWeb(p.site)) + '" target="_blank" rel="noopener"><i class="fa-solid fa-globe"></i>' + ech(p.site.replace(/^https?:\/\/(www\.)?/, '')) + '</a>' : '')
      + '</div>'
      + (p.badges && p.badges.length
          ? '<div class="pp-faits">' + p.badges.map(function (b) { return '<span class="pp-fait">' + ech(b) + '</span>'; }).join('') + '</div>'
          : '')
      + section('Métiers compatibles', p.metiersCompatibles, true, 'cible')
      + section('Compétences', p.competences)
      + section('Secteurs connus', p.secteurs)
      + section('Soft skills', p.softSkills)
      + section('Formation', p.formation)
      + section('Langues', p.langues)
      + section("Exclus d'office", p.exclus, false, 'rouge')
      + '<p class="pp-source">Lu par l\'IA dans ton CV et tes règles de notation. C\'est cette lecture qui sert à noter les offres.</p>';

    ajuster(pan);
    const btn = pan.querySelector('#pp-refaire');
    if (btn) btn.addEventListener('click', function () { charger(pan, true); });
  }

  function rendreVide(pan, message) {
    // Sans CV, « Analyser mon CV » ne pouvait qu'echouer.
    const sansCv = /^Dépose ton CV/.test(message) && window.apostDeposerCv;
    pan.innerHTML = '<div class="pp-tete"><h2>Mon profil</h2></div>'
      + '<p class="pp-vide">' + ech(message) + '</p>'
      + '<button class="pp-gen" id="pp-gen">' + (sansCv ? 'Déposer mon CV' : 'Analyser mon CV') + '</button>';
    pan.querySelector('#pp-gen').addEventListener('click', function () { if (sansCv) window.apostDeposerCv(); else charger(pan, true); });
  }

  function charger(pan, refaire) {
    pan.querySelectorAll('#pp-refaire, #pp-gen').forEach(function (b) {
      b.disabled = true;
      b.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Lecture du CV…';
    });
    fetch('/api/profil' + (refaire ? '?refaire=1' : ''))
      .then(function (r) { return r.json(); })
      .then(function (j) {
        // Le serveur dit s'il y a une photo : sans cette information, le
        // panneau demandait /api/profil/photo a tous les coups et laissait un
        // 404 rouge dans la console a chaque ouverture du tableau de bord.
        if (j && j.ok && j.profil) rendre(pan, Object.assign({ photo: !!j.photo }, j.profil));
        else rendreVide(pan, j && j.erreur ? j.erreur : 'Profil indisponible.');
      })
      .catch(function (e) { rendreVide(pan, 'APOST est arrêté : relance lancer-launcher.bat.'); });
  }

  function construire() {
    if (document.querySelector('.profilpan')) return;
    const st = document.createElement('style');
    st.textContent = CSS;
    document.head.appendChild(st);

    const pan = document.createElement('aside');
    pan.className = 'profilpan';
    pan.setAttribute('aria-label', 'Mon profil');
    pan.innerHTML = '<div class="pp-tete"><h2>Mon profil</h2></div><p class="pp-vide">Lecture du profil…</p>';
    document.body.appendChild(pan);
    document.body.classList.add('a-profil');
    // « toggle » ne remonte pas : on l'ecoute en capture.
    pan.addEventListener('toggle', function () { ajuster(pan); }, true);
    window.addEventListener('resize', function () { ajuster(pan); });
    charger(pan, false);
    // Le CV vient d'etre depose : on propose de le lire, sans depenser un appel IA d'office.
    window.addEventListener('apost-cv', function () { if (pan.querySelector('#pp-gen')) rendreVide(pan, 'Ton CV est déposé. L\'IA peut maintenant le lire.'); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', construire);
  else construire();
})();
