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
      if (a.getAttribute('data-path') === chemin) a.classList.add('active');
    });

    // Actions de suivi : appels directs aux endpoints du serveur local
    nav.querySelectorAll('.appnav-link[data-action]').forEach(function (b) {
      b.addEventListener('click', function () {
        const act = b.getAttribute('data-action');
        if (act === 'rapport') {
          fetch('/api/lancer', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ script: 'rapport' }) }).catch(function () {});
          setTimeout(function () { fetch('/api/ouvrir-rapport', { method: 'POST' }).catch(function () {}); }, 4000);
        } else if (act === 'voir-rapport') {
          fetch('/api/ouvrir-rapport', { method: 'POST' }).catch(function () {});
        } else if (act === 'ouvrir-csv') {
          fetch('/api/ouvrir-csv', { method: 'POST' }).catch(function () {});
        }
      });
    });

    // Sidebar fixe : on la place en tête du body (utile pour l'ordre au clavier
    // et pour l'affichage horizontal sur mobile). Aucun reparent du contenu.
    document.body.insertBefore(nav, document.body.firstChild);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', construire);
  } else {
    construire();
  }
})();
