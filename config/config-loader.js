const path = require('path');
const fs   = require('fs');

// Racine du projet (un niveau au-dessus de scripts/)
const ROOT = path.resolve(__dirname, '..');

function chargerConfig() {
  const configPath = path.join(ROOT, 'config', 'config.json');
  if (!fs.existsSync(configPath)) {
    console.error('config/config.json introuvable. Lance le launcher pour le créer.');
    process.exit(1);
  }
  const raw = fs.readFileSync(configPath, 'utf-8');
  try {
    return JSON.parse(raw);
  } catch (e) {
    // Un JSON.parse nu affichait « Unexpected token } in JSON at position 812 »
    // et une trace de pile : sur un fichier retouché à la main, personne ne sait
    // quoi en faire. On dit où est le problème et comment s'en sortir.
    const ligne = (raw.slice(0, Number((/position (\d+)/.exec(e.message) || [])[1] || 0)).match(/\n/g) || []).length + 1;
    console.error('\x1b[31mconfig/config.json est illisible : ' + e.message + '\x1b[0m');
    console.error('  Le problème est vers la ligne ' + ligne + '. Ouvre le fichier dans un éditeur de texte,');
    console.error('  ou renomme-le : le launcher en recréera un vierge au prochain démarrage.');
    console.error('  Une sauvegarde du dernier enregistrement réussi peut exister : config/config.json.bak');
    process.exit(1);
  }
}

module.exports = { chargerConfig, ROOT };
