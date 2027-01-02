<p align="center"><img src="docs/banniere.webp" alt="APOST : 14 sites d'emploi lus, notés avec ton CV, et tes candidatures postées pour toi. 100 % gratuit"></p>

<p align="center">
  <a href="https://github.com/rhaiza93/APOST/actions/workflows/tests.yml"><img src="https://github.com/rhaiza93/APOST/actions/workflows/tests.yml/badge.svg" alt="État des tests"></a>
  <img src="https://img.shields.io/badge/Windows-10%20et%2011-0a6cff" alt="Windows 10 et 11">
  <img src="https://img.shields.io/badge/100%20%25-gratuit-ffb800" alt="100 % gratuit">
  <img src="https://img.shields.io/badge/facile-un%20double--clic-12836b" alt="Facile : un double-clic">
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-MIT-16233a" alt="Licence MIT"></a>
</p>

<p align="center">
  <a href="#guide-de-départ"><b>Guide de départ</b></a> ·
  <a href="#les-14-sites">Les 14 sites</a> ·
  <a href="#ce-que-tu-peux-faire">Ce que tu peux faire</a> ·
  <a href="#réglages-utiles">Réglages</a> ·
  <a href="#en-cas-de-souci">En cas de souci</a> ·
  <a href="#tes-données">Tes données</a>
</p>

<details>
<summary><b>In English</b></summary>
<br>
APOST is a free, open-source job application assistant that runs on your own Windows PC. It reads job ads on 14 <b>French</b> job sites, scores each one against your CV with AI, then writes a letter and applies when the score is above your threshold. It also ships ten AI tools: CV tailoring, cover letters, ATS check, interview practice and more. No account, no subscription, no server of ours.
<br><br>
The interface, the documentation and the supported sites are in French. Some sites forbid automation in their terms: read <a href="#avant-de-ten-servir">the warning</a> before using it.
</details>

APOST est un logiciel gratuit de **candidature automatique** pour Windows : il lit les offres d'emploi à ta place (LinkedIn, Indeed, France Travail, Apec, HelloWork et neuf autres sites). Une IA note chacune sur 100 par rapport à **ton** CV et à **tes** critères. Si la note dépasse ton seuil, le robot écrit une lettre pour cette offre et postule. Tout tourne sur ton PC.

> ### 100 % gratuit
> Pas d'abonnement, pas de version payante, pas de publicité, pas de compte à créer chez nous. Les 14 sites, les dix outils et la révision sont ouverts à tout le monde, et les IA conseillées ont une offre gratuite, sans carte bancaire. Le code est libre. Une seule option est payante, et elle est éteinte par défaut : 2Captcha, pour Indeed.

> ### Facile à utiliser
> Tu double-cliques, tu suis un guide en six étapes, tu cliques sur **Lancer**. Pas de ligne de commande, pas de code : si tu sais remplir un formulaire en ligne, tu sais t'en servir.

[![Aperçu animé d'APOST](docs/apercu.webp)](https://rhaiza93.github.io/APOST/)

<p align="center"><b><a href="https://rhaiza93.github.io/APOST/">▶ Regarder la présentation complète (2 min 30, avec les chapitres)</a></b><br>
<sub>La personne, les entreprises et les offres montrées sont inventées.</sub></p>

## Comment ça marche

```mermaid
flowchart LR
  A["Ta recherche<br>sur un site"] --> B["Le robot lit<br>chaque offre"]
  B --> C{"L'IA la note<br>sur 100"}
  C -- "sous ton seuil" --> D["Gardée dans le suivi,<br>rien n'est envoyé"]
  C -- "au-dessus" --> E["Lettre écrite<br>et contrôlée"]
  E --> F["Candidature envoyée"]
  E -- "site du recruteur" --> G["À finir à la main,<br>lettre prête"]
```

## Guide de départ

Six étapes, à faire une seule fois. Ensuite, un double-clic suffit.

### 1. Installe APOST

Il te faut **Windows 10 ou 11**, **Microsoft Edge**, **Google Chrome** et **[Node.js](https://nodejs.org)** en version LTS (garde les choix par défaut à l'installation).

Récupère ensuite APOST, au choix :

- **Sans rien connaître à Git** : bouton vert **Code** en haut de cette page, puis **Download ZIP**. Clic droit sur le fichier, **Extraire tout**.
- **Avec Git** : `git clone https://github.com/rhaiza93/APOST.git`

Ouvre le dossier et double-clique sur **`lancer-launcher.bat`**. La première fois, les modules s'installent tout seuls. Ton navigateur s'ouvre ensuite sur `http://localhost:4173`.

![Installation : un double-clic, les modules s'installent, la page s'ouvre](docs/vues/installer.webp)

> [!NOTE]
> Garde la fenêtre noire ouverte pendant que tu utilises APOST : la fermer arrête l'appli.

### 2. Suis le guide intégré

Il s'ouvre tout seul au premier démarrage. Chaque étape ouvre le bon réglage et se coche une fois faite.

![Le guide de démarrage et ses six étapes](docs/vues/guide.webp)

### 3. Colle une clé IA gratuite

C'est elle qui lit les offres. **Une seule suffit pour commencer** ; avec plusieurs, elles se relaient quand l'une atteint sa limite du jour.

| Service | Où créer la clé |
|---|---|
| **Mistral** | [console.mistral.ai](https://console.mistral.ai/api-keys) |
| **Groq** | [console.groq.com](https://console.groq.com/keys) |
| **Gemini** | [aistudio.google.com](https://aistudio.google.com/apikey) |
| OpenRouter, Z.ai, SiliconFlow | en renfort, sur leur site |

Dans APOST : **Réglages › IA & services**, colle la clé, enregistre.

### 4. Dépose ton CV et écris ton barème

Dans **Réglages › Profil & fichiers** :

1. **Dépose ton CV en PDF.** Il doit venir d'un éditeur (Word, Canva…) : un scan est une image, l'IA ne peut pas le lire.
2. Clique sur **Générer mes règles avec l'IA**. Un questionnaire te demande ton salaire plancher, ton trajet maximum, le télétravail, les métiers que tu refuses et tes lignes rouges.
3. **Relis le résultat et corrige-le.** C'est ce texte qui décide de la note de chaque offre.

![Le barème, écrit par l'IA et modifiable](docs/vues/bareme.webp)

### 5. Prépare un premier site

Commence par **un seul**, celui que tu utilises déjà.

1. **Réglages › Comptes** : tes identifiants pour ce site.
2. Va sur le site, fais ta recherche avec tes filtres (métier, lieu, contrat), puis **copie l'adresse de la page de résultats**.
3. **Réglages › Plateformes & seuils** : colle cette adresse et choisis ton seuil. **70** est un bon départ, **85** ne garde que les offres très proches de ton profil.

Pour LinkedIn, pas d'adresse à coller : tape simplement le métier et le lieu.

![Les réglages de chaque site : recherches et seuil](docs/vues/sites.webp)

### 6. Lance ton premier robot

Clique sur **Lancer**. Selon le site, APOST te demande quel CV envoyer, puis une fenêtre s'ouvre et tu suis tout en direct.

![Un robot au travail : note, raison, candidature envoyée](docs/vues/robot.webp)

> [!TIP]
> Reste devant la première fois. Certains sites demandent de te connecter une fois à la main dans la fenêtre du robot. Lis les premières lettres dans **Mes candidatures** : si une note te surprend, ajuste ton barème.

**Pour arrêter un robot**, ferme sa fenêtre. S'il était en plein envoi, l'offre est notée « À vérifier » et ne repart jamais toute seule.

## Les 14 sites

| Site | Compte à renseigner | Ce que fait le robot |
|---|---|---|
| **Apec** | Apec | Postule, avec ton CV et un mot court |
| **FreeWork** | FreeWork | Postule, avec le CV de ton compte |
| **France Travail** | France Travail et Gmail | Postule, et lit lui-même le code de connexion reçu par e-mail |
| **Freelance.com** | Freelance.com | Postule, avec ton tarif et ta disponibilité |
| **HelloWork** | LinkedIn | Postule, CV et lettre joints |
| **Indeed** | Gmail | Postule. Un test anti-robot peut apparaître : le robot attend que tu le résolves |
| **Kicklox** | LinkedIn | Postule, avec CV, tarif et message |
| **La Sécu Recrute** | aucun | Postule quand l'offre le permet |
| **Le Hibou** | LinkedIn | Postule, lettre et questions comprises |
| **Les Jeudis** | LinkedIn | Postule, CV et lettre joints |
| **LinkedIn** | LinkedIn | « Candidature simplifiée », avec un plafond par jour |
| **Meteojob** | LinkedIn | Postule sur les offres « Candidature facile » |
| **Welcome to the Jungle** | LinkedIn | Repère, note et prépare la lettre. Tu envoies |
| **Choisir le service public** | aucun | Repère et note. Tu envoies |

« LinkedIn » dans la colonne du compte veut dire que le robot utilise le bouton « Se connecter avec LinkedIn » du site.

Beaucoup d'offres renvoient vers le site du recruteur. APOST ne postule pas là-bas : il garde l'offre, le lien et la lettre dans **À postuler à la main**.

## Ce que tu peux faire

### Choisir le CV envoyé

Le tien, ou un CV réécrit avec les mots de chaque annonce : dix modèles, avec aperçu. Il tient sur une page A4, contrôlée avant l'envoi. Au moindre doute, c'est ton CV habituel qui part.

![Le choix du CV avant un lancement](docs/vues/choix-cv.webp)

### Programmer un passage

L'horloge à côté d'un site règle l'heure et les jours. Windows lance le robot, à condition que l'ordinateur soit allumé et ta session ouverte. À la fin, une notification te dit combien de candidatures sont parties, ou si le passage a raté. Tu peux aussi recevoir ce résumé par e-mail.

![Programmer un robot le matin](docs/vues/planifier.webp)

### Suivre tes candidatures

| Ce qui est parti, avec la lettre exacte | Ce qu'il reste à finir à la main |
|---|---|
| ![Candidatures envoyées](docs/vues/candidatures.webp) | ![Offres à postuler à la main](docs/vues/a-la-main.webp) |
| **Les réponses des recruteurs, lues dans Gmail et triées** | **Le rapport : sites efficaces, salaires de ton marché** |
| ![Réponses des recruteurs](docs/vues/reponses.webp) | ![Le rapport](docs/vues/rapport.webp) |

### Relancer au bon moment

Dix jours après l'envoi, une candidature sans réponse passe dans **À relancer**, avec un message prêt à copier. APOST n'écrit à personne à ta place : c'est toi qui l'envoies.

![Candidatures à relancer](docs/vues/relances.webp)

### Savoir si un robot marche encore

Chaque tuile affiche son dernier passage : **Réussi**, **En panne**, **Interrompu** ou **Jamais lancé**. Passe la souris dessus pour lire la cause.

### Préparer la suite, avec dix outils IA

| Étudier une offre | Préparer ta candidature | Décrocher l'entretien |
|---|---|---|
| Analyser une offre et ses signaux d'alerte | Adapter ton CV | Répondre à un recruteur |
| Comparer deux ou trois offres | Lettre de motivation | Préparer l'entretien |
| | Score ATS, le tri automatique des CV | Simuler l'entretien à voix haute |
| | Candidature spontanée | |
| | Portfolio en ligne | |

<details>
<summary><b>Voir les outils en images</b></summary>
<br>

| | |
|---|---|
| ![Analyser une offre](docs/vues/analyser.webp) | ![Lettre de motivation](docs/vues/lettre.webp) |
| ![Score ATS](docs/vues/ats.webp) | ![Simulation d'entretien](docs/vues/simulation.webp) |

</details>

### Réviser le poste

Colle une annonce : elle devient un cours, des schémas, des BD de mise en situation, un quiz, des cartes mémoire, des questions d'entretien et un pitch chronométré.

![La révision : questions d'entretien](docs/vues/revision.webp)

## L'IA n'a pas le droit d'inventer

Les modèles gratuits brodent volontiers (« j'ai réduit les coûts de 30 % »). Le leur interdire ne suffit pas, donc le programme vérifie :

| Où | Ce qui est contrôlé |
|---|---|
| **Lettres** | Une phrase qui cite un chiffre, une certification ou des coordonnées absents du CV et de l'annonce est retirée |
| **CV adapté** | Employeur, diplôme ou date inconnus : ton CV habituel part à la place |
| **Formulaires** | Pas de réponse sûre à une question : la candidature t'est laissée |
| **Révision, entretien** | Les chiffres non vérifiés sont surlignés |

Ce contrôle porte surtout sur les chiffres et les noms. Une phrase vague mais flatteuse peut passer : relis les premières lettres.

## Réglages utiles

| Réglage | Où | À savoir |
|---|---|---|
| **Seuil** | Plateformes & seuils | Trop de candidatures hors sujet ? Monte-le. Presque rien ne part ? Baisse-le de 5 |
| **Trois recherches par site** | Plateformes & seuils | Un métier par recherche donne de meilleurs résultats qu'une recherche fourre-tout |
| **Plafond LinkedIn** | Plateformes & seuils | 25 par jour au départ, 50 au maximum. Reste raisonnable, ton compte est en jeu |
| **Téléphone** | Profil & fichiers | Demandé par beaucoup de formulaires |
| **Tarif et disponibilité** | Plateformes & seuils | Pour les sites freelance |
| **Gmail** | Comptes | Il faut un [mot de passe d'application](https://myaccount.google.com/apppasswords), pas ton mot de passe habituel |

**Mettre à jour** : avec le ZIP, bouton **Mettre à jour depuis un zip** dans les Réglages. Avec Git, `git pull` puis `npm install`. Tes réglages, ton CV et ton suivi sont conservés.

## En cas de souci

<details>
<summary><b>La fenêtre noire se ferme ou affiche une erreur au démarrage</b></summary>
<br>
Vérifie que Node.js est installé en version LTS, puis relance. Le détail est dans <code>log/installation.log</code>.
</details>

<details>
<summary><b>Le robot n'arrive pas à se connecter</b></summary>
<br>
Relance-le et connecte-toi à la main dans la fenêtre qu'il ouvre, y compris un éventuel code. La session est gardée pour les fois suivantes. Vérifie aussi tes identifiants dans <b>Réglages › Comptes</b>.
</details>

<details>
<summary><b>« Aucune nouvelle annonce à traiter »</b></summary>
<br>
Toutes les offres de ta recherche sont déjà dans ton suivi. Élargis tes filtres sur le site et colle la nouvelle adresse, ou ajoute une deuxième recherche.
</details>

<details>
<summary><b>Rien ne part, tout est « sous le seuil »</b></summary>
<br>
Lis la raison donnée sous chaque note. Si elle est injuste, corrige ton barème ; si elle est juste, change ta recherche ou baisse un peu ton seuil.
</details>

<details>
<summary><b>« Plus aucune IA disponible »</b></summary>
<br>
Les offres gratuites ont un quota par jour. Relance demain, ou ajoute une deuxième clé : elles se relaient. Si une ligne dit « clé refusée » ou « modèle introuvable », corrige-la dans <b>Réglages › IA & services</b>.
</details>

<details>
<summary><b>Une candidature est « À vérifier »</b></summary>
<br>
Le robot a cliqué sur envoyer mais n'a pas vu de confirmation. Ouvre l'offre pour regarder. APOST ne la renverra pas, pour éviter un doublon.
</details>

<details>
<summary><b>Un site ne marche plus du tout</b></summary>
<br>
Il a sans doute changé ses pages. Sa tuile affiche « En panne » : passe la souris dessus pour lire la cause. Puis <a href="https://github.com/rhaiza93/APOST/issues/new/choose">signale-le</a> avec les dernières lignes affichées. <b>Relis-les avant de coller</b> : elles peuvent contenir ton adresse.
</details>

## Avant de t'en servir

> [!WARNING]
> **Les conditions de certains sites interdisent l'automatisation**, LinkedIn et Indeed notamment. Ton compte peut être limité ou fermé. Garde des volumes raisonnables.
>
> L'option 2Captcha contourne une protection d'Indeed. Elle est éteinte par défaut : l'allumer est ton choix et ta responsabilité.

- **Les candidatures partent en ton nom.** Tu réponds de ce qui est envoyé.
- **Les sites changent.** Un robot peut cesser de fonctionner du jour au lendemain.
- **La même offre sur deux sites n'est pas détectée** : tu peux postuler deux fois chez le même employeur.

## Tes données

Aucun serveur APOST : rien n'est collecté. Voici ce qui sort de ton PC, parce que l'outil ne peut pas faire sans :

| Donnée | Part vers |
|---|---|
| Texte de ton CV, tes règles, les annonces | **Les IA dont tu as collé la clé.** Les offres gratuites peuvent s'en servir pour s'entraîner : lis leurs conditions |
| Ton CV et tes lettres | Les sites où tu postules |
| Tes identifiants | Le site concerné, pour s'y connecter |
| Le nom d'une entreprise ou d'un lieu | DuckDuckGo et Google Maps, quand un outil fait une recherche |
| Les CAPTCHA d'Indeed | 2Captcha, seulement si tu as allumé cette option dans les Réglages (éteinte par défaut) |
| Le résumé d'un passage programmé | Ta propre adresse Gmail, si tu as coché l'e-mail |

> [!IMPORTANT]
> Mots de passe et clés sont dans `config/config.json`, **non chiffré**. N'utilise pas APOST sur un ordinateur partagé et n'envoie jamais ce fichier à quelqu'un.

Ce fichier, tes sessions, ton CV et ton suivi sont exclus du dépôt. Détails et signalement d'une faille : [SECURITY.md](SECURITY.md).

## Pour les développeurs

Node.js et Playwright, sans framework ni étape de compilation. Le serveur n'écoute que `127.0.0.1`.

| Dossier | Contenu |
|---|---|
| `launcher/` | le serveur local et les pages |
| `scripts/` | un robot par site, la lecture des réponses et le rapport |
| `config/noyau.js` | ce que les robots partagent : IA et relais, formulaires, sessions, preuve d'envoi, suivi |
| `config/lettre-sure.js`, `config/cv-cible.js` | les contrôles avant l'envoi |
| `assets/ui/` | thème, modèles de CV, éléments communs |

```bash
npm test
```

GitHub Actions lance ces tests à chaque envoi, avec la syntaxe des scripts et les failles connues des dépendances. L'envoi des robots y est essayé sur des pages locales, jamais sur les vrais sites : il faudrait de vrais comptes. Pour en essayer un sans vider toute une recherche, `APOST_ESSAI=1` l'arrête après une candidature, **réellement envoyée**.

Pour ajouter un site, pars du robot le plus proche dans `scripts/`. La marche à suivre est dans [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

[MIT](LICENSE). Police Archivo sous [SIL OFL](assets/ui/fonts/OFL.txt). APOST n'est affilié à aucun des sites cités.
