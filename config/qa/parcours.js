// Parcours manuel de toutes les pages dans Edge, avec les donnees piegees :
//   node config/qa/parcours.js [dossier des captures]
// Affiche erreurs de console, reponses en echec, textes executes, debordements.
const path = require('path');
const { ouvrir } = require('./atelier');
const { chromium } = require('playwright');
const { ARGS, taire } = require('./muet');
const captures = process.argv[2];
(async () => {
  const nav = await chromium.launch({ channel: 'msedge', headless: true, args: ARGS });
  let soucis = 0;
  for (const [phase, avec] of [['vide', undefined], ['riche', require('./donnees')]]) {
    const a = await ouvrir({ polices: true, avec });
    try {
      const ctx = await nav.newContext({ viewport: { width: 1536, height: 730 } });
      await taire(ctx);
      await ctx.route((u) => /^http/.test(u.href) && u.hostname !== 'localhost', (r) => r.abort());
      for (const page of ['/', '/candidatures', '/entretiens', '/revision', '/utils', '/joker']) {
        const p = await ctx.newPage(), notes = [];
        p.on('pageerror', (e) => notes.push('erreur : ' + e.message));
        p.on('console', (m) => { if (m.type() === 'error') notes.push('console : ' + m.text().slice(0, 160)); });
        p.on('response', (r) => { if (r.status() >= 400) notes.push(r.status() + ' ' + r.url()); });
        await p.goto(a.url + page); await p.waitForTimeout(page === '/' ? 2000 : 800);
        if (captures) await p.screenshot({ path: path.join(captures, phase + '-' + (page.slice(1) || 'accueil') + '.png') });
        const vu = await p.evaluate(() => ({ pirate: !!window.PIRATE, large: document.documentElement.scrollWidth > innerWidth, liens: [...document.querySelectorAll('a[href^="javascript:" i]')].length }));
        if (vu.pirate) notes.push('un texte a ete execute');
        if (vu.large) notes.push('la page deborde en largeur');
        if (vu.liens) notes.push('lien javascript:');
        console.log((notes.length ? 'KO ' : 'ok ') + phase + ' ' + page + (notes.length ? '\n   ' + notes.join('\n   ') : ''));
        soucis += notes.length;
        await p.close();
      }
      await ctx.close();
    } finally { await a.fermer(); }
  }
  await nav.close();
  process.exit(soucis ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
