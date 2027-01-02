# APOST : design system

Un mélange voulu par l'utilisateur (25/12/2026) : le **socle clair d'origine** (blanc, bleu,
Inter, pastilles rondes, cartes douces) et **une idée** du « Bureau de poste » : postuler,
c'est poster. Une version tout en jaune a été jugée trop éloignée du produit : ne pas y revenir.

## Où ça vit

- `assets/ui/theme.css` : **seule source** des couleurs, polices et composants communs,
  chargée après le `<style>` de chaque page. Pas de `:root` dans les pages.
- `assets/ui/fonts.css` : Inter (dépendance npm) et Archivo (`fonts/`, licence OFL).
- `assets/ui/don.js` + `don.webp` : fenêtre « Un petit café ? », à chaque lancement.
  L'image est une image de synthèse, aucune personne réelle.
- `launcher-ui.js` : mise en page de l'accueil. `profil-panel.js` : panneau « Mon profil ».
- `scripts/Generation_CR.js` : le rapport est autonome, il recopie les tokens.

## Couleurs

| Token | Valeur | Rôle |
|---|---|---|
| `--accent` | `#0071E3` | action principale, sélection, liens, focus |
| `--accent-soft` | `#EAF3FF` | fond d'un élément sélectionné, bouton « Lancer » |
| `--ink` / `--muted` | `#1D1D1F` / `#5D6068` | texte |
| `--bg` / `--surface` | `#F6F8FC` / `#FFFFFF` | fond / cartes |
| `--accent-line`, `--green-line`, `--amber-line`, `--red-line`, `--purple-line` | pâles | contour d'un fond `-soft` |
| `--piste` / `--halo` | `#E3E9F4` / bleu à 14 % | rail d'une jauge, bouton désactivé / champ en saisie |
| `--jaune` | `#FFCE1F` | le grand timbre ; version pâle pour le café. Rien d'autre |

Jamais de `rgba(...)` ou de code couleur écrit dans une page : il existe un token.
Chaque plateforme garde sa couleur (`--hue`), sur son timbre uniquement.

## État des robots

La tuile dit comment s'est passé le dernier passage : `Réussi` (vert), `En panne` (rouge), `Interrompu`
(ambre), `En cours` (bleu), `Lancé` (résultat inconnu) ou `Jamais lancé` (gris). Le mot porte l'information, la couleur l'appuie.
La cause est dans l'infobulle et dans la légende du groupe. Règles : `config/etats.js`.

## Composants

- Largeur des pages internes : `--page` (1320 px), la même partout. Le titre ne bouge pas d'un écran à l'autre.
- Boutons : un seul bleu plein par zone. Le secondaire est blanc avec un filet, 13 px. Le document prêt
  à télécharger prend `.btn-copy.fort`. Désactivé : fond `--piste`, jamais une simple opacité.
- Filtres à gauche, recherche à droite (`.barre-liste`, `.rech`), sur une seule ligne.
- Fiche d'offre : le poste, les faits sans boîte (seule la nature de l'employeur garde sa pastille),
  l'avis de l'IA, puis les actions. La lettre s'ouvre sous la ligne d'actions.
- Ce qui est fait ou en place s'efface (fond neutre, coche verte). Ce qui manque prend la couleur.
- Liste vide ou erreur : `.vide`, icône ronde, titre, une phrase. Rouge seulement pour une erreur.
- Graphiques (rapport, schémas de Révision) : une seule teinte bleue. Vert, ambre et gris seulement
  pour une tranche de score, avec les seuils du cachet (85 et 70).
- Texte d'interface : 12 px au moins.

## Fenêtres noires

Tout passe par `config/cli.js` (couleurs, en-tête, lignes, étapes, fiche de fin) : pas de
`console.log` coloré dans un robot, seulement `log`, `logOk`, `logWarn`, `logErr`, `logTitre`.
L’écran montre l’utile, `log/` garde tout. Signes admis : `√ × ! ·`. Aperçu hors terminal : `APOST_TTY=1`.

## Règles

- Inter pour lire ; Archivo élargi pour la marque et les h1 seulement.
- Ce qui vient de la poste : le pli de l'accueil (liseré, timbre, cachet daté du dernier
  envoi), la dentelure des pictogrammes, le score en cachet, un liseré de 5 px en haut des pages.
- L'accueil et « Mon profil » ne défilent pas (vérifié de 1280×720 à 1920×1080, avec et sans le guide de démarrage). Le profil
  ouvre une rubrique à la fois et se resserre par paliers.
- Pas de titre bicolore, pas de capitales espacées, pas de dégradé décoratif.
- Tout mouvement s'arrête avec `prefers-reduced-motion`.
- Emoji fonctionnels des Utilitaires (🔴 🟡 🟢 ⭐) : lus par le code, ne pas y toucher.
