// Aucun test ne doit parler dans les haut-parleurs : Edge est lance sans son et
// la voix de Windows est remplacee par une simple note dans window.PAROLES.
const ARGS = ['--mute-audio'];
const taire = (contexte) => contexte.addInitScript(() => {
  window.PAROLES = [];
  const voix = {
    speaking: false, pending: false, paused: false, onvoiceschanged: null,
    speak(u) { window.PAROLES.push(String(u && u.text)); if (u && u.onend) setTimeout(() => u.onend({}), 0); },
    cancel() {}, pause() {}, resume() {}, getVoices: () => [], addEventListener() {}, removeEventListener() {},
  };
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, get: () => voix });
});
module.exports = { ARGS, taire };
