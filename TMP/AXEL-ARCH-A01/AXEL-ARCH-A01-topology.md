# AXEL-ARCH-A01 — Cartographie des composants et architectures candidates

Référence `12f744c`. Conventions **[F] [H] [R] [REC] [Q]** : voir [rapport principal](AXEL-ARCH-A01.md) §0.
Statuts : **Spécifié** (décrit dans `specs/`), **Implémenté** (code présent), **Qualifié** (tests automatisés déclarés dans le dépôt, non rejoués ici),
**Prototype** (démonstrateur), **Envisagé** (document seulement).

## 1. Inventaire par composant

| # | Composant | Spécifié | Implémenté | Qualifié | Prototype | Envisagé seulement | Références |
|---|---|:-:|:-:|:-:|:-:|:-:|---|
| 1 | Planner : interface (consultation, édition, PDF, revue hebdomadaire) | F2, F3 | partiel | oui (Planner) | **oui** | publication, capacité | `apps/planner/mocks/planner-dataset/` ; `specs/planning-editor.md` |
| 2 | Planner : serveur de démonstration (Node, JSON, code partagé) | — | oui | oui (HTTP) | **oui** | à remplacer | `server.mjs`, `working.mjs` ; `ideas/managed-serverless.md:20` |
| 3 | Planner : maquette d'origine `planner.html` | — | oui | gelée par empreinte | oui | à retirer après bascule | `tests/boundary.test.mjs:11-15` |
| 4 | Glisse (famille, patineur) | F1, F5 | **non** | non | non | oui | `apps/glisse/README.md` |
| 5 | API Axel (couche de commandes, autorisation, projection) | F1, F3, F4 | **non** | non | non | oui, runtime non choisi | `backend/README.md:5-7` ; `backend/docs/invariant-coverage.md:13-14` |
| 6 | Schéma PostgreSQL M01–M11 | modèle logique v0.3 | oui | oui (PG16/17 jetables) | — | déploiement hébergé | `backend/migrations/` |
| 7 | Exécuteur de migrations `migrate.sh` | — | oui | oui (`runner.sh`) | — | amorçage hébergé, T-17 | `backend/migrations/README.md:49-95` |
| 8 | Importer Planner JSON (essai à blanc) | — | oui | oui (or de référence, dommages) | — | écriture réelle | `backend/importer/README.md:7-8` |
| 9 | Authentification (comptes, sessions) | F1, Q08 | **non** | non | code partagé (démonstrateur) | Supabase Auth | `specs/authentication-and-access.md` |
| 10 | Supabase auto-hébergé (intégration) | — | environnement externe | « qualifié » (A13) | — | production non décidée | `specs/deployment-baseline.md:12-27,56-71` |
| 11 | Hébergement Cloudflare (2 frontends) | Q11 | **non** (aucune config suivie) | non | — | oui | `README.md:49-56` |
| 12 | CI (sélection, base, Planner, importer, porte) | — | oui | tests de sélection | — | déploiement continu | `.github/` |
| 13 | Supervision, alertes, journaux | — | **non** | non | — | oui | `ideas/observability.md` |
| 14 | Sauvegarde, restauration | A14 | **non** (snapshots VM seulement) | non | — | oui | `specs/deployment-baseline.md:73-79` |
| 15 | Notifications, ICS, e-mail | Q12 | non | non | — | oui | `specs/poc-functional-review.md` Q12 |
| 16 | Connecteurs Cogito-Sport, J+S, Visual Planning | Q13 | non | non | — | oui | `specs/open-questions.md:39` |

## 2. Dépendances techniques

```mermaid
flowchart LR
  subgraph Navigateur
    UI[Planner UI<br/>JS natif, 0 dépendance]
    GL[Glisse<br/>à construire]
  end
  subgraph Demo[Démonstrateur actuel — prototype]
    SRV[server.mjs<br/>Node 24, 18 actifs statiques,<br/>5 routes /api]
    WRK[working.mjs<br/>JSON + .bak, 1 éditeur]
  end
  subgraph Cible[À construire]
    API[API Axel<br/>commandes, droits, projection]
  end
  subgraph Donnees[Données]
    PG[(PostgreSQL<br/>schéma axel M01–M11<br/>rôles axel_owner / axel_app / axel_import)]
  end
  IMP[Importer<br/>essai à blanc<br/>Node, 0 dépendance]
  UI -- "GET/POST /api (contrat axel-planner-preview-3)" --> SRV
  SRV --> WRK
  UI -. "même contrat, jeton d'authentification" .-> API
  GL -. "contrat de projection à définir" .-> API
  API -- "rôle de connexion membre de axel_app" --> PG
  IMP -. "épinglé par empreinte : contract.js, adapter.js, working.mjs" .-> SRV
  IMP -. "plan relationnel (aucune écriture aujourd'hui)" .-> PG
```

Lecture. Les flèches pleines existent ; les flèches pointillées sont des intentions ou des couplages de test. [F]

**Dépendances fonctionnelles critiques [F].** Planner → contrat de données `contract.js` (partagé navigateur/serveur) ; importer → trois modules du
Planner (couplage par empreinte, `backend/importer/src/constants.mjs:14-18`) ; schéma → rôle propriétaire pour migrer et amorçage requérant un
superutilisateur (`backend/migrations/README.md:33-34`, `backend/docs/identity-rollout.md:19-24`) ; CI → Node 24.24.0, Docker, image PostgreSQL 17 tirée
à la demande ; qualification PDF → Chromium et Poppler (hors CI, hors exécution).

## 3. Hypothèses relatives à l'infrastructure de déploiement (documentées, non vérifiées)

| Hypothèse du dépôt | Source | État |
|---|---|---|
| Glisse et Planner tournent sur Cloudflare pour le POC | `README.md:51-52`, Q11 | Intention ; aucun fichier de déploiement |
| Le backend Axel tourne sur « l'infrastructure du club » à côté de Supabase | `README.md:52-53` | Hôte non décrit |
| Supabase : VM dédiée, pile Docker Compose, 11 conteneurs, PostgreSQL 17.6, GoTrue 2.199.0, Envoy RBAC, Supavisor | `deployment-baseline.md:9,14-27` | Déclaré qualifié le 2026-12-13 ; accès par réseau privé chiffré seulement ; aucun point d'entrée public qualifié |
| Développement : seconde VM Debian 13 (4 vCPU, 8 Go, 60 Go) | `deployment-baseline.md:83` | Proposé |
| Aucune base d'intégration ne doit servir de base jetable | `deployment-baseline.md:10,79` | Règle |
| Sauvegarde VM terminée le 2026-12-13 ; restauration isolée **non faite** | `deployment-baseline.md:75-77` | Fait établi : la sauvegarde n'est pas une preuve de restauration |
| HTTPS public, redirections d'authentification, CORS : à définir | `deployment-baseline.md:54,89` | Ouvert |

## 4. Architectures candidates

### 4.1 Cible recommandée (« monolithe modulaire »)

```mermaid
flowchart TB
  subgraph Cloudflare[Statique — Cloudflare]
    P[Planner<br/>fichiers statiques]
    G[Glisse<br/>fichiers statiques]
  end
  subgraph Axel[API Axel — un seul déployable]
    direction TB
    H[Gestionnaire web-standard<br/>Request → Response]
    ID[identity<br/>vérifie le jeton]
    AZ[authorisation<br/>relit les octrois en base]
    PL[planning<br/>commandes, Save idempotent]
    PU[publication<br/>transition de révision]
    PR[projection<br/>lecture minimisée, ETag]
    IM[import<br/>outil de bascule]
    EX[export<br/>ICS, plus tard]
    H --> ID --> AZ
    AZ --> PL
    AZ --> PU
    AZ --> PR
    AZ --> EX
    IM
  end
  IDP[Fournisseur d'identité<br/>code ou lien par courriel]
  DB[(PostgreSQL<br/>un seul schéma axel)]
  MON[Supervision externe<br/>+ alerte de publication]
  P -- HTTPS + jeton --> H
  G -- HTTPS + jeton --> H
  ID -.-> IDP
  PL --> DB
  PU --> DB
  PR --> DB
  AZ --> DB
  H -. santé sans donnée personnelle .-> MON
```

Principes. [REC]
1. **Un déployable, des modules internes.** Les modules ne s'appellent pas par le réseau.
2. **Gestionnaire portable.** Signature `Request → Response` ; l'adaptateur (conteneur Node, fonction managée) est mince et remplaçable.
3. **Une transaction par Save**, verrous ordonnés, reprise sur 40001 et 40P01, idempotence par identifiant de tentative
   (`backend/docs/invariant-coverage.md:140-177`).
4. **L'autorisation est relue en base** à chaque requête ; le jeton ne porte que l'identité.
5. **Aucune exposition de l'API de données de la plateforme** sur le schéma `axel`.
6. **Contrat versionné** (`contract` dans chaque réponse, comme `axel-planner-preview-3`).
7. **Module de règles partagé** navigateur/serveur extrait de `contract.js` (pas de quatrième implémentation).

### 4.2 Alternative crédible : auto-hébergé minimal (A-min)

```mermaid
flowchart TB
  C[Caddy ou équivalent<br/>TLS automatique, unique point public]
  A[Conteneur API Axel]
  D[(PostgreSQL 17 épinglé)]
  F[Frontends statiques<br/>servis par Caddy ou Cloudflare]
  B[Copie chiffrée hors hôte<br/>pg_dump quotidien]
  C --> A --> D
  C --> F
  D -.-> B
```

Trois conteneurs sur une VM ; l'authentification est assurée soit par un service d'identité léger (une seule brique d'authentification de la pile Supabase,
par exemple), soit par le module `identity` de l'API (codes à usage unique) avec un envoi de courrier transactionnel. Pas de passerelle, pas de pooleur
si la connexion est locale, pas de Studio, pas de Realtime, pas de Storage. [H : réduction de ≈11 à 3 conteneurs ; la faisabilité d'un amincissement de la pile Supabase
est à vérifier, sinon un fournisseur d'identité séparé.]

### 4.3 Architectures écartées ou différées

| Architecture | Raison |
|---|---|
| Microservices (un service par domaine) | Aucun besoin démontré (volumes §6 du rapport) ; coûts de déploiement, de contrat et de diagnostic ; rompt l'atomicité de Save |
| Une fonction par opération métier (`ideas/managed-serverless.md:14`) | Admissible à condition de **partager** le code transversal et de ne pas dépasser 1 à 3 fonctions ; sinon duplication |
| Accès direct du navigateur aux tables via l'API de données de la plateforme (RLS) | Incompatible avec le schéma actuel (pas de politiques RLS, `SELECT` large pour `axel_app`) ; à reconsidérer seulement si J1 est tranché en sa faveur |
| Service de messagerie, cache distribué, file d'attente, moteur de recherche | Aucun besoin mesuré ; lecture hebdomadaire sur une base unique |
| Application mobile native | Glisse v1 est une application web ; PWA (installation, hors ligne) à qualifier d'abord |

## 5. Frontières et responsabilités (matrice)

| Responsabilité | Navigateur | API | Base | Importer |
|---|:-:|:-:|:-:|:-:|
| Rendu, interactions, PDF | **oui** | — | — | — |
| Validation de forme et retour immédiat | oui (module partagé) | oui (autorité) | — | oui (réutilise) |
| Authentification | — (formulaire) | vérifie le jeton | — | — |
| Autorisation (octrois, liens famille) | — | **oui** | refuse les écritures illicites par rôle | — |
| Intégrité (unicité, états, immuabilité, audit) | — | — | **oui** | vérifie à blanc |
| Atomicité d'un Save, concurrence | — | orchestre | garantit | — |
| Minimisation des réponses | — | **oui** | vues sans libellés | — |
| Archivage des fichiers sources | — | — | stocke | **oui** |

## 6. Principales conclusions de cartographie

1. Trois blocs seulement existent réellement : interface Planner (prototype), schéma (qualifié), importer (à blanc). Tout le reste est à construire.
2. Le seul point de contact entre bloc 1 et bloc 2 est l'importer, qui lit des fichiers privés : **il n'y a aucun chemin d'exécution de l'interface vers la base.**
3. Le couplage le plus risqué est le triangle Planner ↔ importer ↔ schéma (empreintes, parité de règles) ; il est acceptable tant que l'importer est un outil de bascule.
4. La couche manquante (API) est au centre de **toutes** les décisions ouvertes : hébergement, authentification, droits, exploitation.
