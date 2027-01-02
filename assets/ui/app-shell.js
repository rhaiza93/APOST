/* ============================================================
   APOST — coquille d'application partagée
   Injecte la sidebar de navigation FIXE sur les pages Utilitaires IA et
   Entretiens. La sidebar est en position: fixed (voir app-shell.css) : elle
   n'entre pas dans le flux, donc son injection ne provoque aucun saut.
   ============================================================ */
(function () {
  if (window.__apostShell) return;
  window.__apostShell = true;


  function construire() {
    if (document.querySelector('.appnav')) return;

    const chemin = location.pathname.replace(/\/+$/, '') || '/';

    const nav = document.createElement('aside');
    nav.className = 'appnav';
    nav.innerHTML =
      '<div class="appnav-brand"><i class="fa-solid fa-paper-plane" aria-hidden="true"></i><span>APOST</span></div>' +
      '<p class="appnav-sec">Vue d\'ensemble</p>' +
      '<a class="appnav-link" data-path="/" href="/"><i class="fa-solid fa-table-columns" aria-hidden="true"></i> Tableau de bord</a>' +
      '<a class="appnav-link" data-path="/utils" href="/utils"><i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i> Utilitaires IA</a>' +
      '<a class="appnav-link" data-path="/entretiens" href="/entretiens"><i class="fa-regular fa-calendar-days" aria-hidden="true"></i> Entretiens</a>' +
      '<a class="appnav-link" data-path="/revision" href="/revision"><i class="fa-solid fa-graduation-cap" aria-hidden="true"></i> Révision</a>' +
      '<p class="appnav-sec">Suivi</p>' +
      '<a class="appnav-link" data-path="/candidatures" href="/candidatures"><i class="fa-solid fa-paper-plane" aria-hidden="true"></i> Mes candidatures</a>' +
      '<button class="appnav-link" data-action="rapport"><i class="fa-solid fa-chart-simple" aria-hidden="true"></i> Générer le rapport</button>' +
      '<button class="appnav-link" data-action="voir-rapport"><i class="fa-regular fa-eye" aria-hidden="true"></i> Voir le rapport</button>' +
      '<button class="appnav-link" data-action="ouvrir-csv"><i class="fa-solid fa-file-csv" aria-hidden="true"></i> Ouvrir Suivi.csv</button>' +
      '<div class="appnav-donate">' +
        '<a class="rail-don" data-don href="https://www.paypal.com/donate?business=rhaizapro%40gmail.com&currency_code=EUR" target="_blank" rel="noopener"><svg viewBox="0 0 34 34" fill="none" aria-hidden="true"><path d="M6 14h19v9a7 7 0 0 1-7 7h-5a7 7 0 0 1-7-7z" fill="#1D1D1F"/><path d="M25 16.5h2a3.5 3.5 0 0 1 0 8h-2.4" stroke="#1D1D1F" stroke-width="2.4"/><path d="M8 14h15" stroke="#FFCE1F" stroke-width="3" stroke-linecap="round"/><path class="vap" d="M12 9c-2-2 2-3 0-5.5" stroke="#B98A00" stroke-width="2" stroke-linecap="round"/><path class="vap" d="M19 9c-2-2 2-3 0-5.5" stroke="#B98A00" stroke-width="2" stroke-linecap="round"/></svg><b>Offrir un café</b><span>APOST est gratuit</span></a>' +
      '</div>';

    // Marque le lien actif selon l'URL courante
    nav.querySelectorAll('.appnav-link[data-path]').forEach(function (a) {
      if (a.getAttribute('data-path') === chemin) { a.classList.add('active'); a.setAttribute('aria-current', 'page'); }
    });

    // Actions de suivi : appels directs aux endpoints du serveur local. Le
    // resultat se dit sous le bouton : un clic sans effet visible passait pour une panne.
    const dire = function (b, texte, duree) {
      let el = document.getElementById('appnav-message');
      if (!el) {
        el = document.createElement('p'); el.id = 'appnav-message'; el.setAttribute('role', 'status');
        el.style.cssText = 'margin:4px 12px;font-size:12.5px;line-height:1.45;';
      }
      b.insertAdjacentElement('afterend', el);
      el.textContent = texte;
      clearTimeout(el._fin);
      el._fin = setTimeout(function () { el.textContent = ''; }, duree || 6000);
    };
    const poster = function (b, adresse, corps, repli) {
      return fetch(adresse, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps || {}) })
        .then(function (r) { return r.json(); })
        .then(function (j) { if (!j.ok) dire(b, j.erreur || repli); return !!j.ok; })
        .catch(function () { dire(b, 'APOST est arrêté : relance lancer-launcher.bat.'); return false; });
    };
    nav.querySelectorAll('.appnav-link[data-action]').forEach(function (b) {
      b.addEventListener('click', function () {
        const act = b.getAttribute('data-action');
        if (act === 'rapport') {
          dire(b, 'Rapport en préparation, il va s’ouvrir…', 5000);
          poster(b, '/api/lancer', { script: 'rapport' }, 'Le rapport n’a pas démarré.').then(function (ok) {
            if (ok) setTimeout(function () { poster(b, '/api/ouvrir-rapport', null, 'Pas encore de rapport.'); }, 4000);
          });
        } else if (act === 'voir-rapport') {
          poster(b, '/api/ouvrir-rapport', null, 'Pas encore de rapport : clique sur « Générer le rapport ».');
        } else if (act === 'ouvrir-csv') {
          poster(b, '/api/ouvrir-csv', null, 'Pas encore de suivi : lance un robot.');
        }
      });
    });

    // Sidebar fixe : on la place en tête du body (utile pour l'ordre au clavier
    // et pour l'affichage horizontal sur mobile). Aucun reparent du contenu.
    document.body.insertBefore(nav, document.body.firstChild);

    // Fenetre ouverte : Tab restait libre de filer dans la page derriere. Et le
    // focus revient d'ou il vient a la fermeture.
    const voiles = [].slice.call(document.querySelectorAll('.overlay'));
    let retour = null;
    const suivre = new MutationObserver(function () {
      const ouvert = voiles.some(function (v) { return v.classList.contains('on'); });
      if (ouvert === nav.inert) return;
      if (ouvert) retour = document.activeElement && !document.activeElement.closest('.overlay') ? document.activeElement : retour;
      [].forEach.call(document.body.children, function (c) { if (!c.classList.contains('overlay') && c.id !== 'bandeau-echec') c.inert = ouvert; });
      const haut = voiles.filter(function (v) { return v.classList.contains('on'); }).pop();
      if (haut && !haut.contains(document.activeElement)) { const b = haut.querySelector('button, input, textarea'); if (b) b.focus({ preventScroll: true }); }
      if (!ouvert && retour && retour.isConnected) retour.focus({ preventScroll: true });
    });
    voiles.forEach(function (v) { suivre.observe(v, { attributes: true, attributeFilter: ['class'] }); });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', construire);
  } else {
    construire();
  }
})();
