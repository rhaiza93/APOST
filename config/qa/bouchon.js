// Chargé avant le launcher par atelier.js (node -r). Rien ne sort du PC et rien
// ne se lance : chaque commande est notée au lieu d'être exécutée, chaque
// serveur distant est remplacé par une réponse écrite d'avance.
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const DOSSIER = process.env.APOST_QA_DOSSIER;
const noter = (type, quoi) => fs.appendFileSync(path.join(DOSSIER, 'appels.jsonl'), JSON.stringify({ type, ...quoi }) + '\n');
// Relu à chaque appel : un test peut changer la réponse en cours de route.
const consigne = () => { try { return JSON.parse(fs.readFileSync(path.join(DOSSIER, 'consigne.json'), 'utf8')); } catch (e) { return {}; } };

const cp = require('child_process');
const faux = (type) => (cmd, ...suite) => {
  const args = Array.isArray(suite[0]) ? suite.shift() : undefined;
  const fin = suite.find((x) => typeof x === 'function');
  const o = suite.find((x) => x && typeof x === 'object') || {};
  noter(type, { cmd, args, env: Object.fromEntries(Object.entries(o.env || {}).filter(([k]) => /^APOST_CV/.test(k))) });
  const c = consigne();
  const rate = c.commandeRatee && new RegExp(c.commandeRatee).test(cmd);
  if (fin) setTimeout(() => fin(rate ? new Error('refusé') : null, '', rate ? 'Accès refusé.' : ''), c.commandeLente || 0);
  return new EventEmitter();
};
cp.exec = faux('exec'); cp.execFile = faux('execFile'); cp.spawn = faux('spawn');
cp.execFileSync = (cmd, args) => { noter('execFileSync', { cmd, args }); return ''; };

const local = (h) => !h || /^(localhost|127\.0\.0\.1|::1)$/.test(String(h));
for (const nom of ['http', 'https']) {
  const m = require(nom), vrai = m.request;
  m.request = function (a, b, c) {
    const o = typeof a === 'string' || a instanceof URL ? Object.assign({}, (({ hostname, pathname, search, protocol }) => ({ hostname, path: pathname + search, protocol }))(new URL(a)), typeof b === 'object' ? b : {}) : a;
    const hote = o.hostname || String(o.host || '').split(':')[0];
    if (local(hote)) return vrai.apply(m, arguments);
    const rappel = [a, b, c].find((x) => typeof x === 'function');
    const q = new EventEmitter(); let corps = '';
    q.write = (d) => { corps += d; }; q.setTimeout = () => q; q.destroy = (e) => { if (e) q.emit('error', e); }; q.setHeader = () => {};
    q.end = (d) => {
      if (d) corps += d;
      let prompt = ''; try { prompt = JSON.parse(corps).messages.slice(-1)[0].content; } catch (e) { /* pas un appel IA */ }
      noter('reseau', { hote, chemin: o.path, prompt });
      setTimeout(() => {
        const r = prompt && (consigne().ia || []).find((x) => prompt.includes(x.si));
        if (!r) return q.emit('error', Object.assign(new Error('getaddrinfo ENOTFOUND ' + hote), { code: 'ENOTFOUND' }));
        const rep = new EventEmitter(); rep.statusCode = 200; rep.headers = {}; rep.setEncoding = () => {}; rep.resume = () => {};
        if (rappel) rappel(rep); q.emit('response', rep);
        rep.emit('data', Buffer.from(JSON.stringify({ choices: [{ message: { content: typeof r.texte === 'string' ? r.texte : JSON.stringify(r.texte) } }] }))); rep.emit('end');
      }, 10);
    };
    return q;
  };
  m.get = function () { const q = m.request.apply(m, arguments); q.end(); return q; };
}
// E-mail et messagerie : noté, jamais envoyé.
try { require('nodemailer').createTransport = (o) => ({ sendMail: async (x) => { noter('mail', { a: x.to, objet: x.subject, pj: (x.attachments || []).map((p) => p.filename), auth: o.auth && o.auth.user }); } }); } catch (e) { /* module absent */ }
try { require('imapflow').ImapFlow = class { async connect() { throw new Error('messagerie coupée (test)'); } async logout() {} close() {} }; } catch (e) { /* module absent */ }
