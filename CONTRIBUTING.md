# Contribuer à APOST

Le plus utile, et de loin : **signaler un site qui ne marche plus**. Les sites changent leurs pages sans prévenir, et personne ne peut les surveiller tous.

## Signaler un site cassé

1. Regarde la tuile du site dans APOST. Si elle affiche **En panne**, passe la souris dessus : la cause est écrite.
2. Vérifie que tu te connectes à ce site avec ton navigateur habituel.
3. Ouvre [un signalement](https://github.com/rhaiza93/APOST/issues/new/choose) et colle les dernières lignes de la fenêtre noire.

**Relis avant d'envoyer** : ces lignes peuvent contenir ton nom ou ton adresse. N'envoie jamais `config/config.json`, un fichier `auth*.json`, ton CV ni un journal complet.

Une faille de sécurité ne se signale pas là : suis [SECURITY.md](SECURITY.md).

## Proposer une correction

```bash
git clone https://github.com/rhaiza93/APOST.git
cd APOST
npm install
npm start
```

- Lance `npm test` avant d'envoyer (une minute, sans rien envoyer ni toucher à tes réglages). GitHub le relance de son côté.
- Une page a changé ? `node config/qa/parcours.js` les ouvre toutes dans Edge, vides puis remplies de données fictives, et signale les erreurs.
- Un sujet par proposition, le plus petit changement qui règle le problème.
- Le code, les messages et les commentaires sont en français.
- L'interface suit [launcher/DESIGN.md](launcher/DESIGN.md).

## Réparer un robot

Chaque site a son fichier dans `scripts/`. Ce qui est commun est dans `config/noyau.js` : passe par lui plutôt que de réécrire une connexion ou un envoi.

`config/envoi.test.js` exerce un envoi sur une page locale : ajoutes-y le cas que tu répares.

Pour essayer sans vider toute une recherche, `APOST_ESSAI=1` arrête le robot après une candidature. **Elle est réellement envoyée** : choisis une recherche où tu veux vraiment postuler.

```powershell
$env:APOST_ESSAI = 1; node scripts/Apost_Apec.js
```

Trois règles à garder :

- **Rien d'inventé.** Une question sans réponse sûre arrête la candidature, elle ne se devine pas.
- **Pas d'envoi compté sans preuve.** Seule une confirmation du site compte ; sinon, c'est « À vérifier ».
- **Pas de contournement par défaut.** Devant un test anti-robot, le robot rend la main.

## Ajouter un site

1. Copie le robot du site le plus proche dans `scripts/`.
2. Ajoute ses réglages dans `config/config.example.json`.
3. Déclare-le dans `launcher/launcher-server.js` (`SCRIPTS`, `BESOINS_PLATEFORMES`), `launcher/launcher-ui.js` (`PLATEFORMES`, `NOMS_SCRIPTS`), `launcher/executer-avec-resume.js` et `config/prevenir.js`.
4. Essaie une vraie candidature, puis relance le robot : il ne doit pas repostuler à la même offre.
