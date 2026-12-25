// node config/csv.test.js : les champs multi-lignes ne doivent pas creer d'offres fantomes.
const assert = require('assert');
const { analyserCsv } = require('./csv');
const l = analyserCsv('\uFEFFnom;lettre\n"RSSI ; Paris";"Bonjour,\n\nVoici ""ma"" lettre"\r\nPMO;\n');
assert.deepStrictEqual(l, [['nom', 'lettre'], ['RSSI ; Paris', 'Bonjour,\n\nVoici "ma" lettre'], ['PMO', '']]);
console.log('csv : ok');
