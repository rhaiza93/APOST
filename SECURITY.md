# Sécurité

## Signaler une faille

Passe par l'onglet **Security → Report a vulnerability** du dépôt, pas par une issue publique. Ne joins jamais ton `config.json`, un fichier `auth*.json` ni un journal du dossier `log/` : ils contiennent des mots de passe, des sessions ou des données personnelles.

## Ce qui est stocké, et où

| Donnée | Emplacement | Part vers |
|---|---|---|
| Mots de passe, clés IA | `config/config.json`, en clair | le site ou l'IA concernés, au moment de s'y connecter |
| Sessions des plateformes | `config/auth*.json`, `profils/` | la plateforme concernée |
| Texte du CV, règles de notation | `config/Regles.txt`, `assets/*.pdf` | les IA dont tu as collé la clé ; le PDF, les sites où tu postules |
| Suivi, lettres, entretiens | `output/` | les IA, quand un outil en a besoin |

`config.json` n'est pas chiffré : quiconque a accès à ta session Windows peut le lire. Verrouille ton poste, et n'utilise pas APOST sur un ordinateur partagé.

## Le serveur local

Le launcher n'écoute que sur `127.0.0.1`. Il refuse les requêtes venues d'un autre site ou d'un autre nom d'hôte, ne sert que les fichiers prévus et échappe tout texte lu dans une annonce avant de l'afficher.
