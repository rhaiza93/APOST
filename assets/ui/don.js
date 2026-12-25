/* ============================================================
   APOST — fenetre « un petit cafe ? »
   S'ouvre a chaque lancement sur l'accueil, et par tout element [data-don].
   La photo (don.webp) est une image de synthese : un carlin en manque de cafe.
   Neige, vapeur et lueur du lampadaire sont animees par-dessus.
   ============================================================ */
(function () {
  if (window.apostDon) return;
  var LIEN = 'https://www.paypal.com/donate?business=rhaizapro%40gmail.com&currency_code=EUR';
  var QR = {"n":43,"d":"M3 3h7v1h-7zM11 3h2v1h-2zM14 3h1v1h-1zM16 3h5v1h-5zM22 3h1v1h-1zM24 3h1v1h-1zM26 3h1v1h-1zM28 3h4v1h-4zM33 3h7v1h-7zM3 4h1v1h-1zM9 4h1v1h-1zM14 4h1v1h-1zM16 4h1v1h-1zM18 4h1v1h-1zM21 4h2v1h-2zM24 4h2v1h-2zM27 4h3v1h-3zM31 4h1v1h-1zM33 4h1v1h-1zM39 4h1v1h-1zM3 5h1v1h-1zM5 5h3v1h-3zM9 5h1v1h-1zM12 5h1v1h-1zM15 5h1v1h-1zM17 5h2v1h-2zM20 5h2v1h-2zM23 5h2v1h-2zM27 5h1v1h-1zM31 5h1v1h-1zM33 5h1v1h-1zM35 5h3v1h-3zM39 5h1v1h-1zM3 6h1v1h-1zM5 6h3v1h-3zM9 6h1v1h-1zM11 6h2v1h-2zM14 6h1v1h-1zM17 6h2v1h-2zM21 6h1v1h-1zM28 6h3v1h-3zM33 6h1v1h-1zM35 6h3v1h-3zM39 6h1v1h-1zM3 7h1v1h-1zM5 7h3v1h-3zM9 7h1v1h-1zM11 7h1v1h-1zM13 7h1v1h-1zM15 7h4v1h-4zM21 7h1v1h-1zM26 7h1v1h-1zM29 7h3v1h-3zM33 7h1v1h-1zM35 7h3v1h-3zM39 7h1v1h-1zM3 8h1v1h-1zM9 8h1v1h-1zM11 8h1v1h-1zM14 8h2v1h-2zM18 8h2v1h-2zM22 8h1v1h-1zM24 8h1v1h-1zM27 8h1v1h-1zM31 8h1v1h-1zM33 8h1v1h-1zM39 8h1v1h-1zM3 9h7v1h-7zM11 9h1v1h-1zM13 9h1v1h-1zM15 9h1v1h-1zM17 9h1v1h-1zM19 9h1v1h-1zM21 9h1v1h-1zM23 9h1v1h-1zM25 9h1v1h-1zM27 9h1v1h-1zM29 9h1v1h-1zM31 9h1v1h-1zM33 9h7v1h-7zM11 10h1v1h-1zM18 10h5v1h-5zM24 10h1v1h-1zM26 10h2v1h-2zM29 10h3v1h-3zM3 11h1v1h-1zM7 11h1v1h-1zM9 11h4v1h-4zM14 11h2v1h-2zM19 11h1v1h-1zM22 11h4v1h-4zM27 11h1v1h-1zM30 11h1v1h-1zM32 11h5v1h-5zM39 11h1v1h-1zM4 12h1v1h-1zM6 12h3v1h-3zM10 12h4v1h-4zM16 12h1v1h-1zM20 12h1v1h-1zM22 12h1v1h-1zM24 12h3v1h-3zM28 12h4v1h-4zM35 12h1v1h-1zM38 12h1v1h-1zM4 13h2v1h-2zM9 13h1v1h-1zM11 13h1v1h-1zM13 13h1v1h-1zM15 13h1v1h-1zM18 13h1v1h-1zM21 13h1v1h-1zM23 13h1v1h-1zM26 13h2v1h-2zM30 13h2v1h-2zM37 13h1v1h-1zM3 14h1v1h-1zM6 14h1v1h-1zM8 14h1v1h-1zM11 14h2v1h-2zM14 14h2v1h-2zM17 14h4v1h-4zM23 14h5v1h-5zM29 14h1v1h-1zM33 14h1v1h-1zM37 14h2v1h-2zM3 15h1v1h-1zM5 15h2v1h-2zM8 15h2v1h-2zM12 15h4v1h-4zM17 15h1v1h-1zM20 15h1v1h-1zM24 15h2v1h-2zM27 15h1v1h-1zM30 15h4v1h-4zM36 15h4v1h-4zM3 16h2v1h-2zM6 16h2v1h-2zM11 16h1v1h-1zM15 16h5v1h-5zM21 16h1v1h-1zM24 16h1v1h-1zM26 16h1v1h-1zM29 16h4v1h-4zM35 16h2v1h-2zM3 17h2v1h-2zM6 17h2v1h-2zM9 17h3v1h-3zM14 17h1v1h-1zM16 17h1v1h-1zM18 17h2v1h-2zM23 17h5v1h-5zM29 17h2v1h-2zM34 17h4v1h-4zM3 18h2v1h-2zM7 18h1v1h-1zM10 18h4v1h-4zM17 18h4v1h-4zM23 18h2v1h-2zM27 18h1v1h-1zM29 18h3v1h-3zM33 18h3v1h-3zM37 18h3v1h-3zM3 19h5v1h-5zM9 19h1v1h-1zM11 19h1v1h-1zM15 19h4v1h-4zM21 19h2v1h-2zM25 19h3v1h-3zM29 19h1v1h-1zM32 19h2v1h-2zM36 19h2v1h-2zM3 20h6v1h-6zM12 20h2v1h-2zM15 20h3v1h-3zM19 20h1v1h-1zM21 20h1v1h-1zM23 20h1v1h-1zM25 20h2v1h-2zM29 20h2v1h-2zM34 20h2v1h-2zM38 20h1v1h-1zM8 21h2v1h-2zM12 21h1v1h-1zM14 21h3v1h-3zM19 21h3v1h-3zM23 21h4v1h-4zM29 21h3v1h-3zM36 21h2v1h-2zM3 22h1v1h-1zM6 22h3v1h-3zM11 22h1v1h-1zM14 22h2v1h-2zM17 22h1v1h-1zM20 22h2v1h-2zM23 22h2v1h-2zM30 22h1v1h-1zM33 22h2v1h-2zM37 22h2v1h-2zM4 23h2v1h-2zM9 23h8v1h-8zM18 23h1v1h-1zM20 23h1v1h-1zM22 23h1v1h-1zM24 23h2v1h-2zM27 23h1v1h-1zM29 23h2v1h-2zM32 23h3v1h-3zM36 23h2v1h-2zM3 24h1v1h-1zM5 24h1v1h-1zM10 24h1v1h-1zM14 24h2v1h-2zM18 24h3v1h-3zM24 24h9v1h-9zM34 24h2v1h-2zM38 24h1v1h-1zM5 25h2v1h-2zM8 25h3v1h-3zM13 25h1v1h-1zM15 25h5v1h-5zM21 25h1v1h-1zM26 25h6v1h-6zM33 25h5v1h-5zM4 26h3v1h-3zM8 26h1v1h-1zM11 26h2v1h-2zM19 26h1v1h-1zM22 26h1v1h-1zM24 26h1v1h-1zM26 26h2v1h-2zM30 26h2v1h-2zM34 26h2v1h-2zM37 26h1v1h-1zM3 27h1v1h-1zM8 27h4v1h-4zM13 27h2v1h-2zM17 27h1v1h-1zM19 27h1v1h-1zM22 27h5v1h-5zM32 27h2v1h-2zM36 27h2v1h-2zM3 28h6v1h-6zM10 28h1v1h-1zM13 28h1v1h-1zM17 28h1v1h-1zM21 28h1v1h-1zM26 28h1v1h-1zM29 28h3v1h-3zM34 28h2v1h-2zM5 29h2v1h-2zM8 29h2v1h-2zM12 29h5v1h-5zM18 29h1v1h-1zM24 29h1v1h-1zM26 29h1v1h-1zM28 29h3v1h-3zM34 29h1v1h-1zM36 29h1v1h-1zM5 30h4v1h-4zM13 30h3v1h-3zM17 30h5v1h-5zM23 30h3v1h-3zM30 30h2v1h-2zM33 30h2v1h-2zM37 30h3v1h-3zM3 31h2v1h-2zM6 31h1v1h-1zM8 31h4v1h-4zM13 31h4v1h-4zM19 31h2v1h-2zM22 31h4v1h-4zM27 31h1v1h-1zM30 31h6v1h-6zM37 31h2v1h-2zM11 32h1v1h-1zM13 32h2v1h-2zM16 32h4v1h-4zM26 32h1v1h-1zM28 32h4v1h-4zM35 32h1v1h-1zM3 33h7v1h-7zM11 33h1v1h-1zM13 33h1v1h-1zM15 33h1v1h-1zM18 33h1v1h-1zM20 33h1v1h-1zM23 33h1v1h-1zM25 33h4v1h-4zM31 33h1v1h-1zM33 33h1v1h-1zM35 33h1v1h-1zM3 34h1v1h-1zM9 34h1v1h-1zM12 34h1v1h-1zM18 34h1v1h-1zM20 34h5v1h-5zM27 34h1v1h-1zM29 34h1v1h-1zM31 34h1v1h-1zM35 34h3v1h-3zM3 35h1v1h-1zM5 35h3v1h-3zM9 35h1v1h-1zM11 35h2v1h-2zM15 35h2v1h-2zM18 35h1v1h-1zM21 35h1v1h-1zM23 35h4v1h-4zM31 35h7v1h-7zM39 35h1v1h-1zM3 36h1v1h-1zM5 36h3v1h-3zM9 36h1v1h-1zM13 36h2v1h-2zM17 36h1v1h-1zM19 36h1v1h-1zM26 36h1v1h-1zM28 36h1v1h-1zM31 36h1v1h-1zM33 36h2v1h-2zM36 36h2v1h-2zM39 36h1v1h-1zM3 37h1v1h-1zM5 37h3v1h-3zM9 37h1v1h-1zM12 37h1v1h-1zM15 37h1v1h-1zM17 37h1v1h-1zM19 37h1v1h-1zM23 37h2v1h-2zM26 37h3v1h-3zM32 37h2v1h-2zM3 38h1v1h-1zM9 38h1v1h-1zM13 38h5v1h-5zM20 38h5v1h-5zM26 38h2v1h-2zM29 38h2v1h-2zM32 38h1v1h-1zM35 38h4v1h-4zM3 39h7v1h-7zM11 39h1v1h-1zM13 39h1v1h-1zM18 39h4v1h-4zM24 39h1v1h-1zM27 39h1v1h-1zM30 39h1v1h-1zM32 39h3v1h-3zM37 39h3v1h-3z"};

  var CSS = `
  .don { width: min(720px, calc(100vw - 24px)); max-height: calc(100dvh - 24px); padding: 0; border: none;
    margin: auto; border-radius: 22px; background: #fff; color: #1D1D1F; overflow: hidden auto;
    font-family: 'Inter', 'Segoe UI', sans-serif; box-shadow: 0 30px 80px rgba(10,16,32,.45); }
  .don:focus { outline: none; }
  .don[open] { animation: don-entre .42s cubic-bezier(.16,1,.3,1); }
  .don::backdrop { background: rgba(14,20,34,.6); }
  .don[open]::backdrop { animation: don-voile .3s ease-out; }
  @keyframes don-entre { from { opacity: 0; transform: translateY(18px) scale(.97); } }
  @keyframes don-voile { from { opacity: 0; } }

  .don-scene { position: relative; overflow: hidden; background: #0E1626; height: min(408px, calc(100dvh - 300px)); min-height: 190px; }
  .don-plan { position: absolute; left: 0; right: 0; top: 50%; aspect-ratio: 1024 / 580; transform: translateY(-50%); }
  .don-cam { position: absolute; inset: 0; transform-origin: 45% 40%; animation: don-cam 16s ease-in-out infinite alternate; }
  .don-cam img { display: block; width: 100%; height: 100%; object-fit: cover; }
  .don-lueur { position: absolute; left: 26%; top: -25%; width: 30%; aspect-ratio: 1; border-radius: 50%; mix-blend-mode: screen;
    background: radial-gradient(circle, rgba(255,170,70,.6), rgba(255,140,40,.18) 38%, transparent 68%); animation: don-lueur 5.5s linear infinite; }
  .don-vap { position: absolute; left: 51%; top: 42%; width: 6%; height: 19%; border-radius: 50%; opacity: 0; filter: blur(5px);
    background: radial-gradient(closest-side, rgba(255,255,255,.75), transparent); animation: don-vap 4.2s ease-out infinite; }
  .don-vap + .don-vap { left: 54%; animation-delay: -1.4s; }
  .don-vap + .don-vap + .don-vap { left: 57%; animation-delay: -2.8s; }
  .don-neige { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
  @keyframes don-cam { from { transform: scale(1); } to { transform: scale(1.06); } }
  @keyframes don-lueur { 0%,100% { opacity: .75; } 22% { opacity: .95; } 24% { opacity: .55; } 26% { opacity: .9; } 60% { opacity: .7; } 78% { opacity: 1; } }
  @keyframes don-vap { 0% { opacity: 0; transform: translateY(18%) scale(.6); } 28% { opacity: .7; } 100% { opacity: 0; transform: translate(26%, -95%) scale(1.7) rotate(14deg); } }

  .don-bas { display: grid; grid-template-columns: 1fr auto; gap: 28px; align-items: center; padding: 22px 28px 24px; }
  .don h2 { margin: 0; font: 750 25px/1.1 'Archivo', 'Inter', sans-serif; font-stretch: 112%; letter-spacing: -.02em; }
  .don p { margin: 10px 0 0; font-size: 15px; line-height: 1.5; color: #4F525B; text-wrap: pretty; }
  .don-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin-top: 16px; }
  .don-oui { display: inline-flex; align-items: center; min-height: 44px; padding: 0 22px; border-radius: 980px; background: #0071E3; color: #fff;
    font-weight: 600; font-size: 15px; text-decoration: none; transition: background .17s, transform .1s ease-out; }
  .don-oui:hover { background: #0062C4; } .don-oui:active { transform: scale(.98); }
  .don-non { min-height: 44px; padding: 0 16px; border: none; border-radius: 980px; background: none; color: #4F525B; font: 500 15px/1 'Inter', sans-serif; cursor: pointer; }
  .don-non:hover { background: #F4F6FA; color: #1D1D1F; }
  .don :focus-visible { outline: 3px solid #0071E3; outline-offset: 2px; }
  .don-qr { width: 132px; text-align: center; font-size: 12.5px; color: #5D6068; }
  .don-qr svg { display: block; width: 132px; height: 132px; margin-bottom: 7px; }
  @media (max-width: 620px) {
    .don-qr { display: none; } .don-bas { grid-template-columns: 1fr; padding: 20px; } .don h2 { font-size: 22px; }
    .don-scene { height: auto; aspect-ratio: 1024 / 580; }
  }
  @media (prefers-reduced-motion: reduce) { .don, .don::backdrop, .don-cam, .don-lueur, .don-vap { animation: none !important; } }
  `;

  var SCENE = '<div class="don-scene"><div class="don-plan"><div class="don-cam">' +
    '<img src="/assets/ui/don.webp" width="1024" height="580" alt="Un carlin en bonnet et grosse écharpe, langue pendante, devant une tasse de café plus grosse que sa tête, dans une rue enneigée">' +
    '<i class="don-lueur"></i><i class="don-vap"></i><i class="don-vap"></i><i class="don-vap"></i></div></div><canvas class="don-neige"></canvas></div>';

  // Neige sur trois profondeurs : fine et lente au loin, large et floue devant.
  function neiger(boite) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var c = boite.querySelector('.don-neige'), x = c.getContext('2d'), k = Math.min(2, window.devicePixelRatio || 1);
    var L = c.width = c.clientWidth * k, H = c.height = c.clientHeight * k, avant = 0;
    var flocons = Array.from({ length: 85 }, function (_, i) {
      var z = i < 6 ? 1 : i < 32 ? .5 : .22;
      return { x: Math.random() * L, y: Math.random() * H, z: z, r: (z === 1 ? 4.5 : z === .5 ? 1.8 : 1) * k * (.7 + Math.random() * .6), p: Math.random() * 6.3 };
    });
    (function image(t) {
      if (!boite.open) return;
      var dt = Math.min(50, t - avant || 16) / 1000; avant = t;
      x.clearRect(0, 0, L, H);
      flocons.forEach(function (f) {
        f.y += (24 + 85 * f.z) * k * dt; f.x += (Math.sin(t / 1400 + f.p) * 12 - 9) * k * dt * (.5 + f.z);
        if (f.y > H + 12) { f.y = -12; f.x = Math.random() * L; } if (f.x < -12) f.x = L + 10;
        var g = x.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r * 1.5), a = f.z === 1 ? .42 : .8;
        g.addColorStop(0, 'rgba(255,255,255,' + a + ')'); g.addColorStop(1, 'rgba(255,255,255,0)');
        x.fillStyle = g; x.beginPath(); x.arc(f.x, f.y, f.r * 1.5, 0, 6.3); x.fill();
      });
      requestAnimationFrame(image);
    })(performance.now());
  }

  var boite = null;
  function creer() {
    var st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    boite = document.createElement('dialog');
    boite.className = 'don'; boite.autofocus = true; boite.tabIndex = -1; boite.setAttribute('aria-labelledby', 'don-titre');
    boite.innerHTML = SCENE +
      '<div class="don-bas"><div>' +
        '<h2 id="don-titre">T’aurais pas un petit café ?</h2>' +
        '<p>Grâce à APOST, trouver du taff devient plus facile. S’il t’a donné un coup de main, une petite poignée d’euros serait bien sympathique : de quoi me tenir chaud jusqu’à la prochaine mise à jour.</p>' +
        '<div class="don-actions"><a class="don-oui" href="' + LIEN + '" target="_blank" rel="noopener">Offrir un café</a>' +
        '<button type="button" class="don-non">Plus tard</button></div>' +
      '</div><div class="don-qr"><svg viewBox="0 0 ' + QR.n + ' ' + QR.n + '" shape-rendering="crispEdges" role="img" aria-label="QR code du lien PayPal"><path fill="#fff" d="M0 0h' + QR.n + 'v' + QR.n + 'H0z"/><path fill="#1D1D1F" d="' + QR.d + '"/></svg>Scanne pour PayPal</div></div>';
    document.body.appendChild(boite);
    boite.querySelector('.don-non').addEventListener('click', function () { boite.close(); });
    boite.querySelector('.don-oui').addEventListener('click', function () { boite.close(); });
    boite.addEventListener('click', function (e) { if (e.target === boite) boite.close(); });
  }
  function ouvrir() {
    if (!boite) creer();
    if (!boite.open) { boite.showModal(); neiger(boite); }
  }
  window.apostDon = { ouvrir: ouvrir };

  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-don]');
    if (b) { e.preventDefault(); ouvrir(); }
  });

  // Une fois a chaque lancement d'APOST : le serveur donne un numero par demarrage.
  if (location.pathname === '/') {
    var lancement = String(window.APOST_LANCEMENT || '');
    var vu = '';
    try { vu = localStorage.getItem('apostDonLancement'); } catch (e) {}
    if (!lancement || vu !== lancement) setTimeout(function () {
      // Jamais par-dessus une fenetre que l'utilisateur vient d'ouvrir.
      if (document.querySelector('.modal-overlay.open')) return;
      try { localStorage.setItem('apostDonLancement', lancement); } catch (e) {}
      ouvrir();
    }, 1400);
  }
})();
