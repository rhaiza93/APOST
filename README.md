# APOST : ta recherche d'emploi, postée pour toi

Des robots lisent les offres de 14 sites, une IA les note par rapport à **ton** CV et à **tes** critères, et les candidatures partent avec une lettre écrite pour chaque offre. Tout tourne sur ton PC Windows. Gratuit, open source.

[![Voir la vidéo de présentation](docs/apercu.webp)](docs/presentation.mp4)

**[▶ La présentation complète, en vidéo](docs/presentation.mp4)** : 4 min 25, chaque écran et chaque option. La personne, les entreprises et les offres montrées sont inventées.

## Ce que fait l'appli

**Postuler**
- **12 robots postulent** : FreeWork, LinkedIn, Indeed, France Travail, La Sécu Recrute, Le Hibou, Apec, Kicklox, HelloWork, Les Jeudis, Meteojob, Freelance.com.
- **2 repèrent sans envoyer** : Welcome to the Jungle et Choisir le service public (candidature sur un site externe ou par dossier).
- **Note sur 100** pour chaque offre, avec la raison. Sous ton seuil, rien ne part : l'offre est gardée dans le suivi.
- **Ton barème**, écrit par l'IA après un questionnaire (salaire plancher, trajet, métiers refusés, lignes rouges), relisible et modifiable.
- **Ton CV, ou un CV réécrit pour chaque annonce** : 10 modèles, une page A4 contrôlée avant l'envoi. S'il échoue au contrôle, ton CV habituel part à la place.
- **Lancement programmé** : choisis l'heure et les jours, Windows s'en charge.
- Quand une offre renvoie vers le site du recruteur, elle est notée et rangée dans « à faire à la main », avec le lien.

**Suivre**
- **Candidatures** : ce qui est parti, la note, la lettre exacte, avec filtres par période, région, secteur et métier.
- **Entretiens** : salaire, trajet, pour et contre. **Réponses des recruteurs** lues dans Gmail et triées.
- **Rapport** : sites qui te réussissent, salaires réels de ton marché, compétences qui te manquent.

**Préparer et décrocher**, avec dix outils IA
- Analyser une offre, comparer des offres, adapter le CV, lettre de motivation, score ATS, candidature spontanée, portfolio, réponse au recruteur, préparation et simulation d'entretien à voix haute.
- **Révision** : une annonce devient un cours, des schémas, des BD, un quiz, des cartes mémoire, des questions d'entretien et un pitch chronométré.

| Le tableau de bord | Le choix du CV |
|---|---|
| ![Tableau de bord](docs/accueil.webp) | ![Choix du CV](docs/choix-cv.webp) |
| **Les candidatures** | **La révision** |
| ![Candidatures](docs/candidatures.webp) | ![Révision](docs/revision.webp) |

## L'IA n'a pas le droit d'inventer

Les modèles gratuits brodent volontiers (« j'ai réduit les coûts de 30 % »). La consigne ne suffit pas, donc le programme vérifie :

- **Lettres** : une phrase qui cite un chiffre ou des coordonnées absents du CV et de l'annonce est retirée avant l'envoi.
- **CV adapté** : employeur, diplôme ou date inconnus du CV d'origine, et c'est ton CV habituel qui part.
- **Formulaires** : une question sans réponse sûre arrête la candidature.
- **Révision et entretien** : les chiffres non vérifiés sont surlignés.

Ce contrôle porte surtout sur les chiffres et les noms. Une phrase vague mais flatteuse peut passer : relis les premières lettres.

## Installer

Il faut Windows 10 ou 11, [Node.js](https://nodejs.org) (version LTS), Microsoft Edge et Google Chrome.

```bash
git clone https://github.com/rhaiza93/APOST.git
```

Double-clique sur **`lancer-launcher.bat`**. La première fois, il installe les modules et crée une configuration vierge ; ensuite, la page `http://localhost:4173` s'ouvre directement. En cas de souci : `log/installation.log`.

Le **guide de démarrage** s'ouvre tout seul et déroule six étapes :

1. **Une clé IA gratuite** : [Mistral](https://console.mistral.ai/api-keys), [Groq](https://console.groq.com/keys), [Gemini](https://aistudio.google.com/apikey), OpenRouter, Z.ai ou SiliconFlow. Une seule suffit ; avec plusieurs, elles se relaient quand un quota est atteint.
2. **Ton CV en PDF**, exporté d'un éditeur (pas un scan).
3. **Tes règles de notation**, avec le questionnaire.
4. **Le compte** d'au moins un site.
5. **Ta recherche** : fais-la sur le site avec tes filtres, colle son adresse (jusqu'à trois par site) et choisis ton seuil. 70 est un bon départ.
6. **Le premier lancement.** Reste devant : c'est le moment de vérifier les notes et les lettres.

Pour Gmail, il faut un [mot de passe d'application](https://myaccount.google.com/apppasswords), pas ton mot de passe habituel.

## Avant de t'en servir

- **Les conditions de certains sites interdisent l'automatisation**, LinkedIn et Indeed notamment. Ton compte peut être limité ou fermé. Garde des volumes raisonnables ; les plafonds quotidiens sont là pour ça.
- **Les candidatures partent en ton nom.** Tu réponds de ce qui est envoyé.
- **Les sites changent.** Un robot peut cesser de fonctionner du jour au lendemain : il s'arrête et le dit.
- **L'ordinateur doit être allumé** à l'heure programmée.

## Tes données

Aucun serveur APOST : rien n'est collecté. Voici ce qui sort de ton PC, parce que l'outil ne peut pas faire sans :

- le texte de ton CV, de tes règles et des annonces, vers **les IA dont tu as collé la clé** (les offres gratuites peuvent utiliser ces textes pour s'entraîner : lis leurs conditions) ;
- ton CV et tes lettres, vers **les sites où tu postules** ;
- tes identifiants, vers le site concerné, pour s'y connecter ;
- le nom d'une entreprise ou d'un lieu, vers **DuckDuckGo** et **Google Maps**, quand un outil fait une recherche ;
- les CAPTCHA d'Indeed, vers **2Captcha**, seulement si tu as rempli cette clé.

Mots de passe et clés sont dans `config/config.json`, **non chiffré**. Ce fichier, tes sessions, ton CV et ton suivi sont exclus du dépôt par `.gitignore`. Détails et signalement d'une faille : [SECURITY.md](SECURITY.md).

## Sous le capot

Node.js et Playwright, sans framework ni étape de compilation. Serveur local sur `127.0.0.1` uniquement.

| Dossier | Contenu |
|---|---|
| `launcher/` | le serveur local et les pages |
| `scripts/` | un robot par site, plus la lecture des réponses et le rapport |
| `config/noyau.js` | ce que les robots partagent : IA et relais, formulaires, sessions, journal, suivi |
| `config/lettre-sure.js`, `config/cv-cible.js` | les contrôles avant l'envoi |
| `assets/ui/` | thème, modèles de CV, éléments communs |

## Tests

```bash
npm test
```

Lecture du suivi, console, contrôle du CV et des lettres, noyau. GitHub Actions les lance à chaque envoi, avec la syntaxe de tous les scripts et les failles connues des dépendances. Les robots eux-mêmes ne sont pas testés automatiquement : il faudrait de vrais comptes.

## Contribuer

Une issue avec le nom du site et les dernières lignes affichées par le robot suffit souvent. **Relis-les avant de coller** : elles peuvent contenir ton adresse. Pour un nouveau site, pars du robot le plus proche dans `scripts/`.

## Licence

[MIT](LICENSE). Police Archivo sous [SIL OFL](assets/ui/fonts/OFL.txt). APOST n'est affilié à aucun des sites cités.
