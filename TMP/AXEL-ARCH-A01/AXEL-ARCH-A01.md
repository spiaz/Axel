# AXEL-ARCH-A01 — Architecture applicative, infrastructure et exploitation

Rapport principal et synthèse décisionnelle. Référence analysée : `12f744c` (2026-12-23), lecture seule.
Livrables liés : [topology](AXEL-ARCH-A01-topology.md) · [scenarios](AXEL-ARCH-A01-scenarios.md) ·
[operations](AXEL-ARCH-A01-operations.md) · [roadmap](AXEL-ARCH-A01-roadmap.md) · [journal](AXEL-ARCH-A01-progress.md).

Résultat du mandat : **PARTIAL**. Toutes les sections du mandat sont traitées. Les points qui exigent une vérification
externe (tarifs, quotas, régions, conditions contractuelles, état réel des services déployés, protection de branche
GitHub) ne pouvaient pas être vérifiés sous les restrictions du mandat. Ils sont listés en §9 et traités comme hypothèses.

## 0. Conventions

| Marque | Sens |
|---|---|
| **[F]** | Fait vérifié dans le dépôt à `12f744c` (référence `chemin:ligne`). |
| **[H]** | Hypothèse ou estimation de l'auditeur, non mesurée. |
| **[R]** | Risque. |
| **[REC]** | Recommandation. |
| **[Q]** | Question ouverte. |

Limites de la méthode. Aucun test n'a été exécuté, aucun service contacté, aucun secret lu. Les qualifications citées
(« qualifié », « PASS ») sont celles que le dépôt déclare ; je ne les ai pas rejouées. Une configuration présente dans le
dépôt n'est pas tenue pour un service déployé.

## 1. Synthèse décisionnelle

1. **Le dépôt est une fondation de données et un démonstrateur, pas encore un système.** Il n'existe ni backend
   applicatif, ni Glisse, ni intégration d'authentification, ni déploiement Cloudflare. [F] `backend/README.md:5-7`,
   `apps/glisse/README.md`, `backend/docs/invariant-coverage.md:13-14` (« Apply and Save are not implemented »).
2. **Le chemin critique est la couche de commandes** (Apply/Save/Publish), qui ne figure nulle part dans le dépôt.
   Le schéma PostgreSQL pose 74 invariants et délègue explicitement au backend les obligations « APP »
   (`backend/docs/invariant-coverage.md:115-170`). C'est la plus grosse charge de travail restante, et le
   principal risque de calendrier.
3. **Un seul modèle d'autorisation est compatible avec le schéma actuel : les droits évalués par le backend.**
   Le schéma porte ses propres comptes, rôles et octrois (M08), accorde `SELECT` sur tout le schéma `axel` au rôle
   d'exécution (`backend/migrations/M10_views_guards.up.sql:230-235`) et ne définit aucune politique RLS
   (M11 active la RLS sans politique). La proposition `ideas/managed-serverless.md` (« capacités natives de Supabase,
   RLS ») suppose l'inverse. **C'est l'arbitrage structurant n°1, à trancher conjointement DB/ARCH (§8, J1).**
4. **Recommandation d'architecture cible (réversible par étapes).**
   Un **monolithe modulaire** : une seule API TypeScript écrite comme gestionnaire web-standard `Request → Response`,
   derrière deux frontends statiques (Planner, Glisse) sur Cloudflare, devant **une seule base PostgreSQL**.
   Hébergement : scénario **D (hybride)**, c'est-à-dire plan de données managé (PostgreSQL et authentification) si les
   vérifications de la porte G1 (§5) passent, sinon l'alternative **A-min** (une VM, trois conteneurs).
   Ni microservices ni fonctions par opération.
5. **Alternative crédible : A-min auto-hébergé minimal** (Caddy + API + PostgreSQL 17 sur une VM, sans pile Supabase
   complète). Elle ne s'impose que si la porte G1 échoue (résidence des données, contrat, coût).
6. **La première version opérationnelle devrait être réservée au personnel** (Planner, quelques utilisateurs nommés),
   Glisse v1 restant la référence pour les familles. Cela repousse à plus tard les points les plus sensibles (comptes
   familiaux, mineurs, révocation, RLS, notifications) sans retarder le bénéfice principal : supprimer la double saisie.
7. **Les contrôles de qualification existants sont utiles et proportionnés dans l'ensemble**, avec trois redondances
   ou excès identifiés (§7). Le défaut majeur est ailleurs : **aucune procédure de restauration n'existe**, et le
   migrateur refuse une base restaurée sur un autre cluster (`backend/migrations/README.md:85-90`, « T-17, not yet
   defined »). Sans elle, il n'y a pas de reprise après sinistre, donc pas de donnée réelle.
8. **Le facteur humain domine le coût.** Aux ordres de grandeur du club [H], le matériel et les services représentent
   quelques dizaines de francs par mois au plus, quel que soit le scénario. La différence entre scénarios se joue en heures
   de maintenance et en dépendance à une personne (§6, scénarios).

## 2. Cartographie de l'existant (résumé)

Détail et diagrammes : [topology](AXEL-ARCH-A01-topology.md).

| Composant | Statut | Éléments probants |
|---|---|---|
| Spécifications F1–F5, registre Q01–Q14 | Spécifié, plusieurs points « Partial/Open » | `specs/README.md`, `specs/open-questions.md` |
| Planner (démonstrateur) | **Prototype exploité** : JS natif sans dépendance, serveur Node, persistance JSON | `apps/planner/mocks/planner-dataset/` (≈168 ko d'actifs, 15 fichiers de test) |
| Planner (maquette d'origine) | Gelée par empreinte | `tests/boundary.test.mjs:11-15` |
| Glisse | **Absent** (README seul) | `apps/glisse/README.md` |
| Backend applicatif (API) | **Absent**, runtime « non choisi » | `backend/README.md:5-7` |
| Schéma PostgreSQL M01–M11 | **Qualifié sur base jetable** (PG16 et PG17), sans base hébergée | `backend/migrations/README.md`, `Makefile:21-28` |
| Importer Planner JSON | **Qualifié en essai à blanc** ; aucun pilote de base, aucune écriture | `backend/importer/README.md:7-8` |
| Environnement Supabase auto-hébergé | **Déclaré qualifié** (2026-12-13), non reproductible depuis le dépôt | `specs/deployment-baseline.md:3,12-27,56-71` |
| Hébergement Cloudflare | **Intention seule** : aucun fichier de configuration suivi | recherche `wrangler`/`pages` : aucun résultat |
| CI | Un workflow, 5 jobs et une porte ; aucun déploiement | `.github/workflows/ci.yml` |
| Sauvegarde, restauration, supervision, alertes | **Proposés, non réalisés** | `specs/deployment-baseline.md:73-79`, `ideas/observability.md` |
| Notifications, ICS, connecteurs (Cogito, J+S, Visual Planning) | **Non implémentés** ; seuls les registres Q12–Q13 en parlent | `specs/open-questions.md:38-39` |

Historique : 106 commits, 35 demandes de fusion, du 2026-12-12 au 2026-12-23 ; deux propriétaires de code
(`.github/CODEOWNERS`). [F] Le rythme est très élevé pour deux relecteurs : voir risque R-01.

## 3. Architecture applicative

### 3.1 Séparation Planner / Glisse et backend commun

- [F] Les deux applications ont des publics, des niveaux d'authentification et des volumes de données différents :
  le Planner charge les catalogues complets de coachs et de groupes pour le formulaire d'édition
  (`apps/planner/mocks/planner-dataset/README.md:169-171`), alors que le chemin en lecture seule n'envoie que ce que la
  semaine utilise (README `:267-278`).
- [REC] **Garder deux frontends déployables séparément** (cadence, droits et charge utile différents) et **un seul backend**
  (même révision publiée, mêmes droits, mêmes règles). Deux backends dupliqueraient la logique d'autorisation et
  de projection, ce qui est précisément la divergence à éviter pour des données de mineurs.
- [REC] Séparer **dans le backend** les deux surfaces (`/staff/*` et `/schedule/*`), avec des permissions distinctes. Ne pas
  utiliser le même rôle de base pour la lecture familiale et l'écriture du personnel (voir J2).

### 3.2 Monolithe modulaire contre architecture distribuée

| Critère | Monolithe modulaire (recommandé) | Fonctions par opération (`ideas/managed-serverless.md:14-15`) |
|---|---|---|
| Nombre d'artefacts à déployer/qualifier | 1 | N (publish, save, import, export, …) |
| Code transversal (auth, droits, erreurs, journaux, connexion) | Une fois | Dupliqué ou bibliothèque partagée à versionner |
| Atomicité d'un Save (verrous ordonnés, retry 40001/40P01) | Un seul chemin de code | Risque de divergence entre fonctions |
| Test local et CI | Un processus + une base | Émulation du runtime de fonctions |
| Évolutivité à l'échelle du club | Largement suffisante [H] | Sans objet |
| Reprise par un autre développeur | Un dépôt, un point d'entrée | Plus de surface à comprendre |

[REC] Un seul déployable, découpé en modules internes : `identity`, `authorisation`, `planning` (commandes, espaces de
travail), `publication`, `projection` (lecture), `import`, `export` (ICS). Aucun besoin de microservice démontré
(volumes en §6). Si l'hébergement impose des fonctions managées, déployer **une à trois** fonctions autour d'une bibliothèque
commune, pas une par opération.

### 3.3 Où se font les traitements

| Traitement | Placement actuel [F] | Placement recommandé |
|---|---|---|
| Rendu, filtres, glisser-déposer, PDF | Navigateur (`view.js`, `print.js`, impression navigateur) | Inchangé (voir §3.6) |
| Validation de contrat de la source | `contract.js`, partagé navigateur et serveur | Module partagé unique (voir §3.4) |
| Invariants d'intégrité | PostgreSQL (74 invariants, déclencheurs, contraintes) | Inchangé : base = garde-fou dur |
| Autorisation, séquence Apply/Save/Publish, idempotence | Absent (obligations « APP ») | Backend, une transaction par Save |
| Projection publiée pour Glisse | Vue `week_projection` (tête de travail seulement) | Backend ; contrat versionné ; voir J6 |
| Génération PDF | Impression navigateur (qualification : Chromium + Poppler, hors exécution) | Inchangé en P1 ; décision différée pour l'envoi par e-mail |

### 3.4 Mutualisation des règles métier

[F] Les règles existent déjà en trois endroits : JavaScript du Planner (`contract.js`, `working.mjs`), SQL (déclencheurs, vues)
et importer (qui réutilise les modules du Planner, épinglés par empreinte, `backend/importer/src/constants.mjs:14-18`).
La parité est garantie par des tests (V1–V6 de l'importer, I-01, T-12 Unicode).
[R-02] Une couche de commandes réécrite à neuf serait une **quatrième** implémentation.
[REC] Extraire (sans le réécrire) le contrat et les validations de `contract.js` dans un module partagé unique, exécuté
dans le navigateur (retour immédiat) et dans le backend (autorité). Cela mutualise aussi les libellés de participants
(forme `Prénom N.` calculée côté serveur, README `:477-480`) dont dépend la minimisation des données.
La base ne garde que l'intégrité dure.

### 3.5 Couplage importer ↔ Planner

[F] L'importer charge `contract.js`, `adapter.js` et `working.mjs` du Planner et refuse de tourner si leur empreinte change
(`planner-rules-changed`, `backend/importer/README.md:102-103`). Conséquences : toute évolution de ces trois fichiers impose
de requalifier l'importer, et la CI sélectionne l'importer pour tout changement sous `apps/`
(`.github/QUALIFICATION.md:16,26-27`).
[REC] Traiter l'importer comme un **outil de migration à usage unique**, à retirer après la bascule (sa vérification V1–V6 est
justement une preuve de bascule). Ne pas faire évoluer en parallèle les trois modules épinglés et le futur module partagé :
décider d'abord de la date de bascule (voir la feuille de route).

### 3.6 Contrats d'interface

- [F] Le contrat HTTP actuel du Planner est petit et explicite : `GET /api/weeks`, `GET /api/weeks/<code>`,
  `GET /api/resources`, `POST /api/edit`, `POST /api/save` ; version de contrat `axel-planner-preview-3`
  (`contract.js:18`, `server.mjs:136-170`). Le navigateur isole l'accès réseau dans `loader.js` (27 lignes).
- [REC] **C'est la couture de remplacement la moins coûteuse** : le futur backend sert le même contrat et change seulement
  la source d'identité (un jeton d'authentification à la place du code partagé, même en-tête `Authorization: Bearer`).
  Les modules `view`, `print`, `editor`, etc. restent inchangés. Cela préserve les développements qualifiés (§12).
- [Q] Contrat de Glisse : à définir (inexistant). Le versionner dès le départ (champ `contract` comme aujourd'hui).

### 3.7 Gestion des erreurs et des indisponibilités partielles

- [F] Planner : une réponse 401 renvoie à la saisie du code ; les erreurs réseau conservent la session ; un échec d'enregistrement
  conserve les modifications en mémoire (`app.js:30-60`, README `:255-259`). La source invalide empêche le démarrage.
- [F] Le serveur démonstrateur n'écrit aucun journal de requêtes (README `:279`), ce qui est protecteur pour la vie privée
  mais **non exploitable en diagnostic** en production.
- [REC] Distinguer dans Glisse les états déjà listés par F5 (pas d'accès, panne réseau, semaine non publiée, aucun engagement,
  choix inconnus ; `specs/family-schedule.md`) et prévoir un **mode dégradé** : en cas de panne de l'API, afficher la dernière
  version consultée avec son horodatage. Le décider avec la question hors ligne (Q10).
- [REC] Journaux minimaux structurés (identifiant de requête, composant, code d'erreur, révision), sans noms ni corps de requête.

### 3.8 Navigateurs et mobiles

- [F] Le Planner demonstrateur est conçu pour le bureau (glisser/redimensionner, `gestures.js` pour le tactile, cibles de 44 px) ;
  le PDF dépend de la boîte d'impression du navigateur, dont la mise en page varie (README `:434-470`, « Pagination and repeated header rows come from the browser's print engine », `:467`). Windows natif non pris en charge côté serveur
  (tests POSIX), sans objet pour un navigateur.
- [R-03] Sur téléphone, « Enregistrer au format PDF » est inégal selon les navigateurs. Pour les coachs qui veulent leur
  planning sur mobile, un PDF généré côté serveur ou un lien ICS est un meilleur support (phase ultérieure, §9 interopérabilité).
- [Q] Glisse v1 offre l'installation, la navigation par balayage, les filtres persistants et la lecture hors ligne
  (`specs/README.md:43-46`) : à reprendre avant remplacement, avec la sécurité du cache hors ligne (déconnexion, changement de compte).

### 3.9 Maintenabilité et reprise par d'autres développeurs

Points forts [F] : zéro dépendance d'exécution (Planner et importer), versions de Node épinglées, README par composant, suites
de tests nombreuses (237 tests côté Planner selon `.github/QUALIFICATION.md:55-56` ; ≈129 déclarations côté importer comptées par recherche textuelle ; non rejoués ici),
politique de dépôt testée (aucun marqueur privé, aucun lien symbolique).
Points faibles : volume de conception avant implémentation (42 entités, 74 invariants, vocabulaire interne : D29d, B-2, T-12, V-61…) qui
n'est lisible qu'avec les documents de correspondance ; rythme de 106 commits en 12 jours ; deux mainteneurs.
[REC] Un « document d'entrée » unique de 2 pages pour un nouveau développeur (carte des composants, comment lancer, où est
la couche manquante) et un glossaire des codes internes. Règle : tout composant ajouté a un responsable capable de
l'expliquer.

## 4. Authentification et sécurité applicative

Tableau d'état (mis en œuvre / testé / envisagé) :

| Protection | État | Éléments probants |
|---|---|---|
| Écoute loopback, refus d'un autre `Host`, d'un `Origin` étranger, des requêtes inter-sites | **Implémenté et testé** (démonstrateur) | `server.mjs:112-133`, `tests/http.test.mjs` |
| Secret partagé par processus, comparaison à temps constant, jamais en URL | **Implémenté et testé** (démonstrateur) | `server.mjs:137-138`, README `:253-259` |
| En-têtes `no-store`, CSP restrictive, `nosniff`, `no-referrer` | **Implémenté** | `server.mjs:115-122` |
| Charge utile minimale et noms abrégés (`Prénom N.`), pas d'identifiants ni de commentaires dans le PDF | **Implémenté et testé** | README `:267-278,477-480`, `tests/cp-participants-print.test.mjs` |
| Refus des fichiers non réguliers ou liens symboliques à la source | **Implémenté et testé** | `server.mjs:13-23`, `tests/boundary.test.mjs` |
| Importer : fichiers 0600/0400, répertoire 0700, pas de lien, rapport sans nom | **Implémenté et testé** | `backend/importer/README.md:10-14,66-73` |
| Rôles de base `axel_owner`, `axel_app`, `axel_import` (NOLOGIN, sans superutilisateur, sans contournement RLS) ; journal d'audit en ajout seul | **Implémenté et testé** (suite 02/07/08) | `backend/migrations/M01_foundation.up.sql:16-23`, `M10…:230-255` |
| Authentification individuelle, comptes, sessions, rôles réels | **Non implémenté.** Le démonstrateur accorde « le même accès à chaque détenteur du code » | README planner `:184-187` |
| Matrice de permissions (B-2) | **Non définie** : rôles et codes amorcés, aucune permission accordée | `M08_authorisation.up.sql:1-6,125-148` |
| Lien compte-profil, révocation à la prochaine requête | **Spécifié** (F1), non implémenté | `specs/authentication-and-access.md:37-56` |
| Politiques RLS | **Absentes** (seule M11 active la RLS, sans politique) | `backend/docs/identity-rollout.md:27-30` |
| Gestion des secrets en production | **Envisagée** (fichier 0600 hors dépôt, identifiants injectés) | `specs/deployment-baseline.md:52`, README planner `:192-197` |
| Journalisation des accès sans données personnelles | **Envisagée** (aucun journal côté démonstrateur) | `ideas/observability.md:11,26` |
| Mises à jour de sécurité | **Non traité** | — |
| Épinglage de la chaîne d'intégration | Partiel : Node épinglé ; actions GitHub par étiquette `@v6`, non par empreinte | `.github/workflows/ci.yml` |

### 4.1 Authentification et sessions

[REC] Fournisseur d'identité **interchangeable derrière `external_identity`** (M02 : l'identifiant du fournisseur reste séparé du
compte). Authentification par code ou lien à usage unique envoyé par e-mail (cohérent avec Q08, « email code or link »),
inscription publique désactivée, comptes créés sur invitation, double facteur pour les publieurs et administrateurs.
**Le jeton prouve l'identité ; l'autorisation est relue en base à chaque requête** (comptes, octrois, liens). C'est ce qui
permet de tenir « la révocation s'applique à la prochaine requête en ligne » (`specs/authentication-and-access.md:48-50`), même si le jeton reste valable.

### 4.2 Autorisation et séparation des rôles

[F] Le modèle de données prévoit des octrois bornés (organisation, section, semaine, coach), refuse les octrois aux comptes
système et exige une raison pour la portée « organisation » (`M08…:81-121`). [Q] La matrice reste à décider (B-2) ; elle conditionne
la première version. [REC] Commencer avec trois rôles effectifs au plus (éditeur, publieur, administrateur) et une lecture
en lecture seule pour le personnel ; ne pas implémenter de portée « semaine » ou « coach » avant besoin réel.

### 4.3 Articulation avec PostgreSQL et Supabase

[REC] Le schéma `axel` et le schéma `axel_migration` **ne sont jamais exposés à l'API de données de Supabase**
(`backend/docs/identity-rollout.md:27-28`), et le backend se connecte avec un rôle de connexion membre de `axel_app`.
L'authentification (jeton) est vérifiée par le backend ; la base ne voit que le rôle d'exécution.
Conséquence : PostgREST, Storage, Realtime et Studio ne servent pas à Axel. Les désactiver dans une pile auto-hébergée, ou ne pas
les exposer dans la pile managée, réduit la surface d'attaque (voir §11, composants supprimables).

### 4.4 Exposition réseau, secrets, mises à jour

- [F] La ligne de base interdit de publier la passerelle Supabase « en bloc » (`specs/deployment-baseline.md:54`).
- [REC] Un seul point d'entrée public (le backend, derrière le TLS), tout le reste privé. Aucun secret privilégié dans un frontend.
  Secrets dans un coffre géré ou des fichiers 0600 hors dépôt, rotation documentée, inventaire tenu à jour (voir
  [operations](AXEL-ARCH-A01-operations.md) §7).
- [REC] Mises à jour : en géré, déléguées au fournisseur ; en auto-hébergé, cadence mensuelle documentée (système, images
  épinglées par empreinte) et trimestrielle pour la pile complémentaire, avec requalification (coût caché, voir scénarios).

### 4.5 Imports, exports et mineurs

- [F] Le dépôt est **public** ; les identifiants d'exploitation sont volontairement omis (`specs/deployment-baseline.md:3`). Les
  fichiers sources contiennent des données réelles à garder hors dépôt, et la base archive le contenu brut des fichiers importés
  (`source_file.content`, lisible par `axel_import` seulement).
- [R-04] Cette archive place dans la base les données réelles complètes (noms) des fichiers d'origine : toute sauvegarde de la base les contient. Le périmètre de
  sensibilité d'une sauvegarde est donc **celui de toutes les données personnelles**, pas celui de la seule projection minimisée. À arbitrer
  avec DB (J10) : conserver l'archive en base, la chiffrer séparément ou la tenir hors base.
- [REC] Exports : PDF côté client (déjà sans identifiants ni noms de famille). ICS : si des flux d'agenda sont fournis, utiliser des
  URL à jeton non devinable, révocables, par personne ou par famille ; ce sont des secrets de lecture (risque de fuite par partage
  de lien). Les inclure dans la révocation (F1). Q12 reste ouvert.
- [REC] Mineurs : pas de compte propre en première phase (conforme à `specs/poc-functional-review.md`, Q08) ; une famille voit uniquement
  les profils liés ; la vue de groupe n'expose que le prénom et les champs nécessaires (Q09, à confirmer) ; aucune donnée médicale.

## 5. Scénarios d'hébergement (synthèse)

Comparaison complète : [scenarios](AXEL-ARCH-A01-scenarios.md).

| Scénario | Composants à exploiter [H] | Heures/mois en régime [H] | Verdict |
|---|---:|---:|---|
| A — Tout auto-hébergé (pile Supabase complète) | 11 conteneurs + proxy + hôte | 8–15 | Non recommandé comme cible : charge et dépendance à une personne |
| **A-min — Auto-hébergé minimal** (variante proposée) | 3 conteneurs + hôte | 4–8 | **Alternative crédible** si la porte G1 échoue |
| B — Frontends Cloudflare, backend auto-hébergé | A ou A-min + tunnel/proxy | 5–10 | Intermédiaire ; garde l'essentiel de la charge A |
| C — Principalement Supabase géré | 0 serveur, 3 consoles | 1–3 | Meilleur pour la reprise, sous réserve de G1 |
| **D — Hybride** : frontends Cloudflare, données et authentification gérées, API portable, auto-hébergé seulement pour développement, qualification et copie de sauvegarde | 0–1 hôte | 2–5 | **Cible recommandée, sous condition G1** |

**Porte G1 (décision de conformité et de coût avant toute donnée réelle).** Le plan de données managé n'est retenu que si les
vérifications suivantes, aujourd'hui non faites, sont positives : région d'hébergement en Suisse ou dans l'UE couvrant les données de
mineurs et contrat de traitement acceptable pour le club ; niveau de sauvegarde (restauration à un instant donné) et rétention ; comportement
d'un projet gratuit inactif (mise en pause) et limites de ressources ; plafond de coût mensuel accepté par le club ; export complet des
comptes et des données (sortie). Si l'un échoue, retenir A-min.

## 6. Dimensionnement et coûts (ordres de grandeur)

Détail et hypothèses dans [scenarios](AXEL-ARCH-A01-scenarios.md) §5. Données réelles absentes : trois hypothèses de charge.

| Hypothèse [H] | Patineurs | Familles actives | Personnel connecté | Lectures de semaine par famille et par semaine |
|---|---:|---:|---:|---:|
| Petite | 150 | 100 | 10 | 5 |
| Moyenne | 400 | 300 | 25 | 8 |
| Grande | 1 000 | 700 | 40 | 12 |

- **Calcul.** Une semaine de planning compte de l'ordre de 100 à 200 activités [F : la maquette d'origine en contient 134,
  `apps/planner/mocks/planner.html`], soit quelques dizaines de ko en JSON et de l'ordre de 10 ko compressés [H]. Même
  l'hypothèse Grande représente moins de 10 Go de transfert par an et moins de 100 requêtes de lecture par minute à la pointe
  de publication [H]. Le stockage de la base reste très en deçà du Go par saison, y compris le journal d'audit, hors archives
  de fichiers source (plafond de 16 Mo par fichier, `constants.mjs:LIMITS`).
- **Conclusion** [H] : toute instance modeste, y compris le niveau gratuit ou d'entrée d'un fournisseur, suffit. **Le dimensionnement
  n'est pas un critère de choix.** Les critères sont la reprise, la sécurité et la restauration.
- **Coûts financiers.** Non chiffrés ici : aucune tarification n'a été vérifiée (hors mandat). À obtenir : tarif d'entrée du plan
  de données managé avec sauvegarde à l'instant donné, tarif d'un hôte virtuel de 2 vCPU et 4 Go, coût du domaine, du service de
  courrier transactionnel et de la supervision. Hypothèse de travail : le coût mensuel total, tous scénarios confondus, reste faible
  par rapport au coût humain.
- **Coût humain.** Estimations de l'auditeur (non mesurées) : voir les fourchettes du tableau ci-dessus. Elles supposent un
  administrateur formé ; sans second administrateur, le coût réel est la perte de service lors de son absence.

## 7. Cycle de développement et qualification

### 7.1 Organisation et Git

[F] Monorepo (`apps/glisse`, `apps/planner`, `backend`, `specs`, `tests/integration`), branches de sujet, demandes de fusion,
`main` protégée contre les poussées directes (`AGENTS.md:18-25`, déclaré ; non vérifié sur GitHub, l'accès m'est interdit).
[F] La porte `CI gate` est proposée comme contrôle requis, mais la décision d'ajouter ce contrôle aux contrôles requis est
laissée aux propriétaires (`.github/QUALIFICATION.md:43-44`).
[REC] Rendre `CI gate` obligatoire. Garder le dépôt monorepo (deux frontends, un backend, un schéma qui bougent ensemble).

### 7.2 Contrôles réellement utiles et redondances

| Contrôle | Utilité | Remarque |
|---|---|---|
| Qualification du schéma PG16/17 (montée, descente, instantané du catalogue, suites, concurrence) | **Élevée** | Vérifie des propriétés que seul un vrai PostgreSQL établit (verrous, concurrence, privilèges) |
| Importer : or de référence, dommages, isolation, pannes | **Élevée tant que la migration n'a pas eu lieu** | À retirer avec l'importer |
| Suites Planner (237 tests) incl. frontière du dépôt | **Élevée** | Protège la confidentialité par contenu, pas par répertoire |
| Sélection de qualification par fichiers modifiés + porte | **Moyenne** | Environ 500 lignes de méta-contrôle avec leurs tests ; économise surtout du temps d'attente. À figer, ne plus étendre |
| `database` (fumée) en plus de `database-qualification pg16` | **Faible : redondant** | Les deux sont sélectionnés par les mêmes chemins (`select-qualification.mjs`, règles `MIGRATIONS` et `DATABASE`), et la fumée est incluse dans la qualification complète. Supprimer de la CI de PR, garder `make test` en local |
| Suite Planner exécutée deux fois quand l'importer est sélectionné | **Faible** | Documenté et conservé volontairement (`QUALIFICATION.md:52-59`) ; coût faible, ne pas traiter |
| Matrice PG16 et PG17 | **À réexaminer** | La cible déclarée est 17.6 (`deployment-baseline.md:17,39-41`) et le local est en 16 (`compose.yaml:3`). Quand la cible est fixée, qualifier la cible plus, au plus, une version de repli |
| Recette PDF Chromium + Poppler | **Utile, mais hors CI** | Le PDF est le livrable principal du Planner ; une régression de mise en page passe inaperçue en CI. Ajouter un déclenchement manuel ou nocturne, pas sur chaque PR |
| Validation du workflow (actionlint) | Manuelle (`QUALIFICATION.md:61-69`) | Suffisant à ce stade |

Manques [F/R] : aucun test de bout en bout (API + navigateur) puisque l'API n'existe pas ; pas de test de restauration ; pas de
vérification d'épinglage des images ni de la version du schéma contre la base hébergée ; actions GitHub non épinglées par empreinte (R-05, faible).

### 7.3 Reproductibilité, dépendances, séparation des environnements

- [F] Le local ne démarre que PostgreSQL 16 ; la pile Supabase n'est pas dans le dépôt (`README.md:26-28`). La parité de versions
  voulue par `deployment-baseline.md:29-41` n'est pas atteinte. [REC] Fixer d'abord la cible (§5), puis passer `compose.yaml`
  à la version retenue, épinglée par empreinte, et capturer le manifeste de versions assaini.
- [F] Séparation prévue : intégration (Supabase), développement (VM distincte), production future ; l'environnement d'intégration
  ne doit pas servir de base jetable (`deployment-baseline.md:10,79`). [REC] Garder ce principe ; ajouter **production** comme
  environnement distinct seulement à la décision G1.
- [F] Zéro dépendance côté Planner et importer : bon pour la chaîne d'approvisionnement ; le futur backend en introduira (pilote de
  base, vérification de jeton). [REC] Limiter à 2 ou 3 dépendances directes, fichier de verrouillage, mises à jour mensuelles par une demande de fusion.

## 8. Coordination avec AXEL-DB-A01 : décisions à arbitrer conjointement

Je n'ai ni cherché ni reproduit les conclusions de l'autre audit. Ci-dessous, les points de frontière où ma position dépend
d'une décision de données.

| ID | Décision à arbitrer | Position ARCH (provisoire) | Pourquoi c'est commun |
|---|---|---|---|
| J1 | Lieu de l'autorisation : backend (octrois M08) ou RLS/PostgREST | Backend ; schéma `axel` jamais exposé | Détermine le schéma, les politiques et le runtime |
| J2 | Rôles d'exécution : un seul `axel_app` ou séparés lecture/écriture ; rôles de connexion ; compatibilité avec le pooleur et `SET LOCAL ROLE` | Séparer lecture familiale et écriture personnel si le coût reste faible | Moindre privilège ; obligations d'isolation (REPEATABLE READ refusé) |
| J3 | Amorçage sur une base gérée sans superutilisateur ; `pg_control_system()` ; création des rôles | Amorçage spécifique au fournisseur, sans affaiblir le marqueur | Le migrateur actuel exige un superutilisateur (`identity-rollout.md:19-24`) |
| J4 | Version de PostgreSQL (16/17) et extensions (`btree_gist`, collation ICU `und-x-icu`) | Une version cible, une de repli au plus | Parité local/CI/déploiement |
| J5 | Espace de travail côté serveur ou brouillon côté client ; granularité de Save ; périmètre du journal de commandes | Brouillon client + un Save idempotent, si cela satisfait I-34/I-64 | Charge du backend, écritures par action, rétention |
| J6 | Contrat de projection publiée (vues, instantané, ETag) et cadence de fraîcheur de 5 minutes | Contrat versionné ; lecture mise en cache ; invalidation à la publication | Charge, mode dégradé, sécurité des vues |
| J7 | Sauvegarde, restauration, **procédure T-17** (marqueur `system_identifier`), rétention Q10 | Prioritaire : sans procédure de restauration, pas de donnée réelle | Conflit documenté entre restauration et migrateur |
| J8 | Identité : `account`/`external_identity`/`person` face à l'authentification du fournisseur ; invitation ; mineurs | Fournisseur interchangeable via `external_identity` | Migration de comptes coûteuse si mal choisie |
| J9 | Contenu et rétention du journal d'audit (`before`/`after`) face aux données personnelles | Minimiser ; durée à fixer (B-3) | Conformité et taille |
| J10 | Archive des fichiers sources en base (`source_file.content`) : conservation, chiffrement, sauvegardes | À décider ; sinon la sauvegarde contient toutes les données personnelles | Sensibilité des sauvegardes (R-04) |

## 9. Interopérabilité

[F] Aucun connecteur n'existe. Q13 (propriété des données, échanges autorisés avec Cogito-Sport, J+S/BDNS, Visual Planning) reste
ouverte et la ligne de base n'a « aucune dépendance externe en direct » (`specs/poc-functional-review.md`, Q13).
[REC] Principe : **fichier d'abord, API ensuite, jamais l'inverse.**

| Système | Rôle | Intégration recommandée | Repli |
|---|---|---|---|
| Cogito-Sport (inscriptions, probable source de vérité des personnes) | Identités et inscriptions | Export CSV périodique vers l'importer (M04 `source_*`), correspondance par identifiant externe (`legacy_identifier`), jamais par nom | Saisie d'un fichier CSV synthétique/réel par un administrateur |
| J+S / BDNS | Déclarations fédérales | Hors périmètre d'Axel ; export de données depuis Axel seulement si besoin avéré | Saisie manuelle actuelle |
| Visual Planning | Planning existant, à confirmer | Lecture seule via fichier ; ne pas écrire dans l'outil | Import du fichier du Planner (déjà couvert par l'importer) |
| PDF | Diffusion | Client (existant) ; serveur seulement si l'envoi par e-mail est requis (Q12) | Impression navigateur |
| ICS | Diffusion | Flux généré par le backend à partir de la projection, jetons révocables | Absent en P1 |
| Notifications aux familles | Alertes | Après stabilisation ; canal et fournisseur à décider (Q08/Q12) ; Telegram uniquement pour les alertes d'exploitation | Aucune en P1 |

Responsabilités : **connecteur** = lecture d'un format externe vers un fichier ou un lot (aucune logique métier) ; **importer** =
transformation, vérifications, archivage, aucune écriture hors lot (existant) ; **backend** = autorisation, application dans le
schéma, audit. Aucune API externe n'est supposée disponible.

## 10. Exploitation et continuité (résumé)

Détail : [operations](AXEL-ARCH-A01-operations.md). Objectifs proposés (non validés par le club) :

| Besoin | POC | Première version (personnel) | Service quotidien (familles) |
|---|---|---|---|
| Disponibilité mensuelle | Aucune | 99 % (≈7 h d'arrêt toléré) | 99,5 % en période de publication |
| Perte de données maximale (RPO) | Sans objet (synthétique) | 24 h | ≤ 1 h si restauration à l'instant donné disponible, sinon 24 h |
| Durée de reprise (RTO) | Sans objet | 1 jour ouvré | 4 h ouvrées |
| Repli | — | PDF de la dernière publication, Glisse v1 | Dernier état consulté, PDF |

## 11. Analyse contradictoire

Pour chaque choix : besoin, solution la plus simple, alternatives, limites, coût du changement. Détail des arguments contre en
[roadmap](AXEL-ARCH-A01-roadmap.md) §6.

| Choix | Besoin réel | Solution la plus simple | Réversibilité |
|---|---|---|---|
| Frontends sur Cloudflare | Distribuer deux applications statiques | Fichiers statiques derrière TLS | **Réversible** (bas coût) |
| Backend unique | Appliquer droits et transactions | Un service | **Réversible** si l'interface reste un gestionnaire `Request → Response` |
| PostgreSQL | Intégrité, concurrence, audit | Déjà retenu et qualifié | **Structurant** (schéma, identifiants UUID) |
| Autorisation côté backend | Mineurs, révocation immédiate | Évaluer les octrois à chaque requête | **Structurant** (J1) |
| Fournisseur d'identité | Comptes sur invitation | Courrier + code à usage unique | **Structurant** pour les comptes (migration), mais découplé par `external_identity` |
| Supabase (géré) | Fournir base et authentification sans serveur à maintenir | Pas de Supabase : base managée quelconque et fournisseur d'identité séparé | **Moyen** : base portable (`pg_dump`), migration des comptes à prévoir |
| Hébergement de données de mineurs | Confiance, droit applicable | Région CH/UE avec contrat | **Quasi irréversible** une fois les données déposées |
| PDF côté client | Produire des feuilles | Impression navigateur | **Réversible** |

**Composants à supprimer, différer ou remplacer par du natif :**
- *Supprimer* : Realtime (la fraîcheur de 5 minutes se satisfait d'un rafraîchissement périodique avec ETag), Storage (le PDF est produit côté client,
  l'archive source est en base), Studio public, PostgREST sur les tables Axel.
- *Différer* : moteur de rejeu déterministe (X-06) et conservation étendue du journal de commandes tant que Save n'est pas livré et
  que B-3 n'est pas décidé ; portées d'octroi « semaine » et « coach » ; notifications ; réservation de leçons privées ; PDF serveur.
- *Remplacer par du natif* : l'authentification par le fournisseur d'identité du plan géré (pas d'écriture maison de mots de passe),
  les sauvegardes à l'instant donné du fournisseur (pas de script maison de WAL), les certificats automatiques de la plateforme.
- *Retirer après bascule* : importer et son épinglage par empreinte ; maquette `planner.html` figée.

## 12. Architecture cible et trajectoire (résumé)

Détail, critères de passage et dépendances : [roadmap](AXEL-ARCH-A01-roadmap.md).

| Étape | Contenu | Critère de passage |
|---|---|---|
| P0 — POC actuel | Démonstrateur, schéma, importer à blanc | Essai utilisateur concluant ; B-2 et B-3 décidées ; G1 tranchée |
| P1 — Première version opérationnelle (personnel) | Tranche verticale backend (lecture, un Save de bout en bout, publication) ; authentification du personnel ; bascule des données par l'importer ; sauvegarde et restauration éprouvées | Restauration réussie dans un environnement isolé ; deux administrateurs formés ; supervision en place |
| P2 — Stabilisation | Glisse v2 lecture seule, comptes familiaux, révocation, fraîcheur de 5 minutes, ICS | Tests d'autorisation négatifs passés ; essai famille pilote |
| P3 — Extensions | Notifications, demandes de leçons privées, connecteurs, PDF serveur | Décision Q12/Q13/Q14 avec budget et responsables |

Aucune refonte n'est recommandée : le Planner garde ses modules et ne change que sa couture réseau (§3.6) ; le schéma M01–M11 est
conservé ; seul ce qui manque (couche de commandes, authentification, déploiement, exploitation) est à construire.

## 13. Principaux risques

| ID | Risque | Gravité | Atténuation |
|---|---|---|---|
| R-01 | Rythme de développement supérieur à la capacité de relecture de deux personnes ; compréhension concentrée | Élevée | Document d'entrée, glossaire, rythme de revue explicite, limiter les nouveaux concepts avant P1 |
| R-02 | Quatrième implémentation des règles (Planner, SQL, importer, backend) | Moyenne | Module partagé unique (§3.4) |
| R-03 | PDF mobile inégal | Faible | Lien ICS/PDF serveur en P3 |
| R-04 | Archive des sources en base : toute sauvegarde contient des données personnelles complètes | Élevée | J10 ; chiffrement des sauvegardes ; accès restreint |
| R-05 | Actions GitHub non épinglées par empreinte | Faible | Épingler à la prochaine révision de CI |
| R-06 | Aucune restauration éprouvée ; migrateur refuse la base restaurée ailleurs | **Critique avant donnée réelle** | Procédure T-17 et exercice de restauration (J7) |
| R-07 | Dépendance à une personne pour l'hôte, les comptes (Cloudflare, GitHub, fournisseur) et les secrets | Élevée | Comptes détenus par l'association, au moins deux administrateurs, coffre partagé |
| R-08 | Couche de commandes sous-estimée (74 invariants, obligations APP) | Élevée | Tranche verticale d'abord ; estimation après la première tranche |
| R-09 | Hébergement des données de mineurs hors du cadre souhaité par le club | Élevée | Porte G1 ; pas de donnée réelle avant |
| R-10 | Absence de journaux exploitables en production | Moyenne | Journaux minimaux structurés (§3.7) |

## 14. Questions ouvertes nécessitant une vérification externe

- Tarifs, quotas, régions, politique de pause, sauvegardes à l'instant donné, conditions contractuelles de Supabase et de Cloudflare ;
  disponibilité et conditions de tunnel Cloudflare ; tarif et limites d'un service de supervision externe (UptimeRobot) : **non vérifiés**.
- Propriétaire, emplacement et conditions de l'hôte de l'environnement d'intégration (« infrastructure du club », `README.md:52`) :
  non documentés dans le dépôt, par choix de confidentialité.
- Protection réelle de `main` et contrôles requis sur GitHub : non vérifiables ici.
- État réel des services déployés (démonstrateur privé, environnement d'intégration) : seulement décrits par des documents.
- Budget, responsables, niveau de service attendu : décisions du club (Q07, Q11, Q14).
- Droit applicable aux données de mineurs (loi fédérale sur la protection des données) : avis juridique du club, hors mandat.
