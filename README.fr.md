# Proof CI

[English](README.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [Español](README.es.md) | **Français** | [Português (Brasil)](README.pt-BR.md)

![Proof CI réduit la facture de CI d’environ 90 %. Pour 1 000 mises à jour de pull requests, la facture GitHub passe de 180 à 10 dollars et celle de Vercel (projet pilote) de 70 à 14 dollars. Le total passe de 250 à 24 dollars.](assets/hero.png)

**Économisez le coût des tests que GitHub Actions relance alors qu’ils viennent de réussir sur votre machine de confiance.**

Avec Proof CI, les développeurs et les agents de programmation peuvent signer les résultats des tests locaux au moment du commit sur une machine enregistrée. GitHub Actions vérifie la signature en quelques secondes et évite de répéter l’installation, la compilation et les tests. Dans nos dépôts, nous avons ainsi réduit les dépenses de CI hébergée d’environ 90 %, et même de plus de 99 % pour les matrices de tests les plus lourdes.

[Pourquoi utiliser Proof CI](#pourquoi-utiliser-proof-ci) | [Économies possibles](#économies-possibles) | [Fonctionnement](#fonctionnement) | [Modèle de confiance](#modèle-de-confiance) | [Démarrage rapide](#ajouter-proof-ci-à-un-autre-projet) | [Commandes](#commandes)

## Pourquoi utiliser Proof CI

Autrefois, la facture de l’intégration continue (CI) hébergée passait facilement inaperçue. Quand on écrit et publie le code à la main, le nombre quotidien de commits et de pull requests (PR) reste modeste, même dans une équipe active. Relancer tous les tests sur GitHub à chaque mise à jour valait donc la dépense.

Les agents de programmation ont changé la donne. Quand ils écrivent des correctifs, résolvent des échecs de tests, ouvrent et mettent à jour des PR, un seul dépôt peut compter des centaines de commits et de mises à jour de PR par jour. Le coût de la CI hébergée augmente au rythme de leur activité.

Désactiver la CI serait risqué. À ce rythme, les contrôles automatiques sont indispensables pour préserver la stabilité du code. Les tests restent nécessaires, mais une fois qu’ils ont réussi sur votre machine, vous pouvez éviter de payer une seconde exécution dans le cloud.

Proof CI confie une partie de la vérification aux machines que vous payez déjà et auxquelles vous faites confiance. Dans la branche de base, enregistrez une politique de confiance qui liste les clés de signature, les commandes de test et les environnements autorisés. Lorsqu’un agent ou un développeur crée un commit sur une machine enregistrée, un hook Git exécute les contrôles approuvés et ajoute un reçu signé au message du commit. GitHub Actions vérifie la signature en quelques secondes et évite de refaire le travail. La CI habituelle prend automatiquement le relais si la PR provient d’un fork, si la clé est inconnue, si le reçu a expiré, si la base a changé ou si des fichiers protégés ont été modifiés.

Dans ce dépôt, la PR de la version 0.3.0 a [évité les six tâches de test](https://github.com/ObservedObserver/proof-ci/actions/runs/51255915911) après une vérification du reçu en 8 secondes.

## Économies possibles

### GitHub Actions

![Comparaison des minutes facturées par GitHub. Avec Proof CI, les durées de 10, 30 et 60 minutes passent toutes à 1 minute, soit des économies de 90 %, 96,7 % et 98,3 %.](assets/savings.png)

GitHub facture chaque tâche à la minute entière. La vérification d’un reçu prend quelques secondes. GitHub facture donc une minute sous Linux, que votre suite de tests dure dix minutes ou deux heures.

Quand des agents envoient des modifications toute la journée, il suffit parfois d’une semaine ou deux pour atteindre 1 000 exécutions de CI sur des PR, bien avant la fin de l’année. Voici le coût de 1 000 mises à jour de PR dans un dépôt privé.

| CI à chaque mise à jour | Sans Proof CI | Avec un reçu valide | Économie |
| --- | ---: | ---: | ---: |
| 10 min sous Linux | $60 | $6 | 90% |
| 30 min sous Linux | $180 | $6 | 96.7% |
| 60 min sous Linux | $360 | $6 | 98.3% |
| 60 min sur chacun des systèmes Linux, Windows et macOS | $4,680 | $6 | 99.87% |

Ces calculs reposent sur les [tarifs publics de GitHub](https://docs.github.com/en/billing/reference/actions-runner-pricing) de décembre 2026, avant déduction des minutes incluses dans le forfait. La minute coûte 0,006 dollar sous Linux, 0,010 sous Windows et 0,062 sous macOS. La dernière ligne suppose qu’une seule exécution locale réussie sur une machine de confiance couvre les trois plateformes. Ce cas convient aux équipes dont les agents valident déjà chaque plateforme dans des environnements locaux isolés. Si vous dépendez de la CI pour les autres plateformes, conservez ces tâches sur GitHub et économisez sur celle que vous testez en local. Ce choix se fait pour chaque contrôle.

Les économies réelles dépendent du nombre d’exécutions accompagnées d’un reçu valide. Le coût reste inchangé pour les exécutions sans reçu valide et les contrôles que vous conservez sur GitHub. Dans les dépôts publics où les runners standard sont gratuits, vous gagnez du temps sur l’attente et l’exécution.

### Vercel (projet pilote)

Vercel facture aussi les builds à la minute entière, [à partir de 0,014 dollar par minute](https://vercel.com/docs/pricing) sur une machine standard. Le [projet pilote de prévisualisation](docs/vercel.md) génère les aperçus des PR en brouillon sur votre machine et envoie le résultat à Vercel, qui traite uniquement le transfert. Nous estimons ce traitement à une minute facturée. Un build de cinq minutes passe alors de 0,070 à 0,014 dollar, soit 80 % d’économie. Le pilote lance aussi deux courtes tâches GitHub à chaque push, pour environ 0,004 dollar au total. Dès que la PR est prête pour la revue, Vercel reprend les builds à partir des sources.

La facture en haut de page regroupe les deux services pour 1 000 mises à jour comprenant chacune 30 minutes de CI sous Linux et cinq minutes de prévisualisation d’un brouillon. La part de GitHub passe de 180 à 10 dollars, dont 6 pour les reçus et 4 pour les aperçus. Celle de Vercel passe de 70 à 14 dollars.

## Fonctionnement

![Au moment du commit, les tests s’exécutent en local et leur réussite est signée. Après le push, GitHub vérifie la signature. Si elle est valide, la CI complète est évitée et 1 minute est facturée. Sinon, la CI complète s’exécute comme d’habitude.](assets/how-it-works.png)

Le reçu fait partie du message du commit. Vous n’avez donc aucun service à héberger ni aucun reçu à envoyer à un système externe. Dans GitHub Actions, le vérificateur examine directement l’événement GitHub et les objets Git locaux sans jamais exécuter le code de la PR.

Le reçu occupe une seule ligne du message du commit. Cet exemple vient de la version 0.3.0 et la signature a été abrégée.

```text
Proof-CI: v2.unit.0.0.1798003467.DstEDKUH5F...UZLLBA
```

La signature couvre le dépôt, le contrôle, le commit de base, l’arborescence des fichiers, la politique, la clé, l’environnement, l’horodatage et le résultat. La moindre divergence déclenche toute la CI. Le [protocole des reçus](docs/protocol.md) détaille les règles.

### Quels commits peuvent éviter la CI

![Avant le démarrage de la CI, Proof CI vérifie pour chaque commit que le signataire est de confiance, que la version de la CI est à jour et que le code est identique. Si les trois conditions sont remplies, la CI est évitée et 1 minute est facturée. Sinon, la CI complète s’exécute.](assets/routing.png)

Proof CI examine chaque commit de la PR en amont de votre CI habituelle. Un seul contrôle en échec suffit pour lancer toute la CI. La confiance s’accorde à chaque signataire, ce qui permet aux développeurs autorisés et aux autres de travailler dans le même dépôt.

**Chaque reçu est lié à une version de la CI.** La confiance accordée au signataire ne suffit pas. Le reçu enregistre précisément le commit de base et la politique utilisés lors des tests. Si le workflow, la commande de test ou tout autre élément de la branche de base a changé depuis, le reçu ne correspond plus et la dernière version de la CI s’exécute intégralement. Un résultat obtenu avec une ancienne configuration ne permet donc pas de valider les nouveaux contrôles.

## Fonctionnalités

![Sur GitHub Actions, un reçu valide évite l’installation, la compilation et les tests, ce qui ramène 30 minutes à 1 minute. Avec le pilote Vercel, la génération locale des aperçus des brouillons ramène 5 minutes à 1 minute. Signature automatique, CI de secours, résultats JSON pour les agents et aucun service à héberger.](assets/features.png)

Proof CI nécessite uniquement Node.js 22 ou ultérieur et Git, sans dépendances à l’exécution. La CLI fonctionne sans jeton d’API GitHub et la CI ne détient aucun secret de signature.

## Modèle de confiance

Proof CI repose sur une délégation explicite de confiance et ne fournit pas d’attestation à distance. La signature prouve que le titulaire d’une clé autorisée a attesté la réussite d’un contrôle pour une arborescence, une base et une politique précises. Elle ne peut pas prouver de manière indépendante ce qui a réellement été exécuté sur la machine du signataire.

N’enregistrez que les personnes et les machines auxquelles vous faites confiance pour fournir cette attestation. Conservez sur GitHub les contrôles propres à une plateforme, ceux liés aux publications et ceux qui touchent à la sécurité. Les PR issues de forks déclenchent toujours la CI complète dans le cloud. Consultez le [guide de sécurité](SECURITY.md) avant d’autoriser la désactivation de contrôles sur présentation d’un reçu.

## Ajouter Proof CI à un autre projet

Installez d’abord un paquet de la CLI que vous avez vérifié. Dans le dépôt de Proof CI, placez-vous sur le tag `v0.3.0`, exécutez `npm pack` puis installez le paquet globalement avec `npm install --global ./proof-ci-0.3.0.tgz`. Dans un projet Node dont le dépôt distant origin est sur GitHub et qui contient un fichier de verrouillage npm, lancez la commande suivante.

```sh
proof-ci init --tree --workflow
```

Examinez la politique et le [workflow](docs/github-actions.md) générés. Vérifiez que les commandes locales et de secours correspondent à votre suite de tests. Fusionnez la PR de configuration via la CI habituelle, puis exécutez `git fetch origin main` et `proof-ci install` dans chaque clone de confiance. Si vous avez déjà un workflow de tests, omettez `--workflow` et intégrez le vérificateur à la tâche existante.

Le [guide des hooks Git](docs/hooks.md) explique comment activer la signature des arborescences par contrôle et enregistrer les clés des développeurs. Après installation, vous et vos agents pouvez créer des commits, les pousser et ouvrir des PR comme d’habitude. Un court champ en fin de message (trailer Git) transporte le résultat signé. Les contrôles qui dépendent de l’identité exacte du commit peuvent utiliser le mode suivant.

## Mode lié au commit exact

Dans un projet que vous contrôlez, initialisez la politique avec le nom exact du dépôt GitHub.

```sh
proof-ci init example/widget
```

La commande crée au besoin une clé privée locale et écrit dans `.proof-ci.json` votre clé publique, un contrôle `unit`, votre système d’exploitation actuel, l’architecture du processeur et la version exacte de Node. Examinez la commande générée (par défaut `node --test`), assurez-vous qu’elle échoue si aucun test n’est détecté et gardez les commandes locales et de CI synchronisées.

Créez un commit pour la politique et [installez le workflow](docs/github-actions.md) sur la branche cible en passant par la CI habituelle. Ensuite, sur une branche dont l’historique contient le dernier commit de base, validez vos changements dans un commit, préparez les dépendances et exécutez les commandes suivantes.

```sh
git fetch origin main
proof-ci run unit --base origin/main
proof-ci verify unit --base origin/main
```

`run` envoie les journaux de test en continu sur stderr et écrit un unique commentaire HTML sur stdout. Collez ce commentaire sur une ligne distincte dans la description de la PR. Il contient un reçu public signé lié au commit concerné. Chaque nouveau commit nécessite donc un nouveau reçu. Si le reçu manque, a expiré ou est invalide, la CI habituelle reste active.

Pour un essai entièrement local, indiquez une branche de base locale contenant des commits, par exemple `--base main`. La CLI ne pousse jamais de branches et ne modifie aucune PR.

## Commandes

| Commande | Fonction |
| --- | --- |
| `proof-ci init [OWNER/REPO] [--tree] [--workflow]` | Déduit le dépôt GitHub à partir d’origin. Peut aussi activer les trailers et générer un workflow. |
| `proof-ci install [CHECK...] [--base REF] [--manual]` | Configure les contrôles automatiques avec `unit` et `origin/main` par défaut. |
| `proof-ci uninstall` | Supprime le hook géré par Proof CI et la configuration locale. |
| `proof-ci prepare` | Exécute ou réutilise les contrôles des changements indexés avant le commit et produit du JSON pour les [agents](docs/agents.md). |
| `proof-ci status` | Vérifie les trailers du HEAD actuel par rapport à la base locale configurée et renvoie du JSON. |
| `proof-ci keygen` | Crée une clé de signature si nécessaire et écrit uniquement la clé publique sur stdout. |
| `proof-ci run CHECK --base REF` | Lance un contrôle approuvé depuis la racine du dépôt Git, signe le résultat en cas de réussite et affiche le marqueur. |
| `proof-ci verify CHECK --base REF` | Vérifie le reçu en cache par rapport à la copie de travail actuelle. Un code de sortie non nul indique que le reçu est inutilisable. |
| `proof-ci marker CHECK --base REF` | Vérifie le reçu en cache et l’affiche sous forme de marqueur de commentaire pour la PR. |
| `proof-ci body CHECK --base REF` | Lit la description de la PR sur stdin, remplace le marqueur du contrôle et écrit la description mise à jour sur stdout. |

La clé de signature par défaut se trouve dans `~/.proof-ci/signing.pem`. Pour utiliser une clé dédiée, faites pointer `PROOF_CI_KEY` vers un fichier privé **en dehors de la copie de travail**. Les reçus sont mis en cache dans `proof-ci/` à l’intérieur du répertoire Git, ce qui garde les fichiers générés hors de l’arborescence de travail.

## Aperçus Vercel facultatifs

Vous pouvez aussi [configurer les aperçus des brouillons](docs/vercel.md) pour un site statique ou un projet Next.js de confiance. Un hook pre-push distinct lance dans Docker le build d’un instantané du commit. Un workflow de la branche principale publie un lien vers l’aperçu et le statut du commit. Si aucun aperçu ne correspond ou si la PR est prête pour la revue, Vercel reprend le build. Ce pilote nécessite un accès à GitHub et à Vercel depuis la machine de développement et fonctionne indépendamment du workflow des reçus de tests.

## Développer Proof CI

Dans un clone de confiance de ce dépôt, avec Node 22 ou ultérieur et Git, exécutez la commande suivante.

```sh
npm run setup
```

Les tests et le hook fonctionnent sans installation globale ni dépendances. La commande facultative `npm run typecheck` nécessite d’abord `npm ci`. La configuration installe dans le répertoire Git un hook de commit provenant de la copie locale de `origin/main`. Si la politique de base ne reconnaît pas votre clé ou votre environnement, la commande affiche une demande publique d’enregistrement à soumettre pour examen. Une fois la demande fusionnée, récupérez la base à jour et relancez la configuration. Ne partagez jamais votre clé privée. Les personnes sans appareil enregistré peuvent exécuter `npm test` et s’appuyer sur la CI habituelle.

Pour les PR du même dépôt à destination de `main`, [notre workflow](.github/workflows/test.yml) vérifie le reçu avant d’allouer les ressources de la matrice de tests. Une tâche distincte vérifie systématiquement les types. Les PR issues de forks, les reçus absents ou invalides et les modifications protégées déclenchent les six tâches. Chaque push vers `main` lance des tests indépendants sous Linux, Windows et macOS Intel avec Node 22 et 24, car une réussite locale ne garantit pas le bon fonctionnement sur toutes les plateformes.

## Pour aller plus loin

- [Intégration à GitHub Actions](docs/github-actions.md) présente l’installation, l’automatisation et le fonctionnement de la CI de secours.
- [Protocole des reçus et politique](docs/protocol.md) précise les données d’entrée et les règles d’acceptation.
- [Intégration des agents](docs/agents.md) décrit les commandes d’état au format JSON et les consignes du dépôt destinées aux agents de programmation.
- [Journal des modifications](CHANGELOG.md) répertorie les versions et les notes de mise à niveau.
- [Sécurité](SECURITY.md) traite de la conservation des clés, de la revue et des limites du système.

Distribué sous licence [Apache-2.0](LICENSE).
