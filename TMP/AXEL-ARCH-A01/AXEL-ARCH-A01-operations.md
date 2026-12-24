# AXEL-ARCH-A01 — Exigences minimales d'exploitation et de continuité

Référence `12f744c`. Conventions **[F] [H] [R] [REC] [Q]** : voir [rapport principal](AXEL-ARCH-A01.md) §0.
Les objectifs de disponibilité et de restauration ci-dessous sont **proposés par l'auditeur, non validés par le club** : ce ne sont pas des exigences métier.
Principe : exploiter le minimum qui rend le service digne de confiance pour un club géré par des bénévoles.

## 1. État de l'existant [F]

| Besoin | Existant | Source |
|---|---|---|
| Déploiement | Aucun automatisme ; démonstrateur lancé à la main ; CI sans déploiement | `.github/workflows/ci.yml` |
| Migrations | `migrate.sh up` ; `down` réservé aux bases locales ; sur base hébergée, retour arrière = restauration (« D-ROLLBACK », non défini) | `backend/migrations/README.md:96-110` |
| Sauvegarde | Instantanés de VM et une sauvegarde de VM complète (2026-12-13). Pas de sauvegarde logique. Aucune restauration éprouvée | `specs/deployment-baseline.md:75-79` |
| Restauration | **Bloquée par conception** : une base restaurée sur un autre cluster est refusée par le migrateur tant que la procédure T-17 n'est pas définie | `backend/migrations/README.md:85-90` |
| Supervision | Proposition seulement (sondes externes, canal privé) | `ideas/observability.md` |
| Journaux | Aucun journal de requête dans le démonstrateur ; journal d'audit métier en base (ajout seul) | README planner `:279` ; `invariant-coverage.md` (I-35, I-37) |
| Certificats | Non traité (TLS prévu en frontal) | README planner `:219-223` |
| Accès d'administration | Réseau privé chiffré ; clés et identifiants non décrits (omis volontairement) | `deployment-baseline.md:3,9` |
| Documentation d'exploitation | README du démonstrateur (HTTPS non assisté) ; ligne de base de déploiement | idem |

## 2. Besoins minimaux par étape

Légende : **O** obligatoire avant la première donnée réelle ; **R** recommandé pour la première version opérationnelle ; **S** à la stabilisation ; **—** inutile à ce stade.

| Besoin | POC (synthétique) | P1 — personnel | P2 — familles |
|---|:-:|:-:|:-:|
| Déploiement scripté et reproductible | — | **O** (une commande documentée) | O |
| Retour arrière applicatif (version précédente) | — | **O** | O |
| Sauvegarde logique quotidienne chiffrée, copie hors hôte | — | **O** | O |
| Restauration éprouvée dans un environnement isolé | — | **O** (avant migration des données) | O (trimestrielle) |
| Restauration à l'instant donné | — | R | **O** si disponible sans surcoût disproportionné |
| Supervision de disponibilité (API, frontends) | — | **O** | O |
| Alerte sur échec de publication et de sauvegarde | — | **O** | O |
| Journaux applicatifs minimaux (sans données personnelles) | — | **O** | O |
| Gestion d'incident (rôles, canal, registre) | — | R | **O** |
| Renouvellement des certificats automatique + alerte | — | **O** | O |
| Revue des accès d'administration | — | **O** (à chaque départ) | O (trimestrielle) |
| Documentation d'exploitation (runbooks) | — | **O** | O |
| Transfert de responsabilités vérifié | — | R | **O** |
| Journal des changements d'infrastructure | — | R | O |
| Astreinte 24/7 | — | — | — (non visée) |

## 3. Déploiement, mise à jour et retour arrière

- **Déploiement** [REC] : une procédure unique, en une commande ou un flux de la CI déclenché à la main, qui (1) vérifie les empreintes d'images ou de paquets,
  (2) applique les migrations sur une copie récente, (3) déploie l'API, (4) publie les frontends statiques, (5) effectue une vérification de santé.
  Pas de déploiement automatique à la fusion en P1 : la fusion ne doit pas modifier la production sans décision humaine.
- **Parité de versions** [F] : la ligne de base veut les mêmes versions partout (`specs/deployment-baseline.md:29-41`). Aujourd'hui le local est en PostgreSQL 16 et l'intégration en 17.6.
  [REC] Manifeste de versions assaini dans le dépôt (sans identifiants d'exploitation), images épinglées par empreinte.
- **Migrations** [REC] : en avant seulement sur une base hébergée, précédées d'une sauvegarde vérifiée (I-44 impose déjà une référence de sauvegarde pour un import appliqué sur un marqueur hébergé,
  `backend/docs/invariant-coverage.md`). Le retour arrière est une restauration ; **il faut donc d'abord que la restauration existe** (§4).
- **Retour arrière applicatif** : conserver la version précédente de l'API et des frontends statiques (déploiements immuables) ; revenir en une commande. Une migration incompatible avec la
  version précédente est interdite (compatibilité d'une version en arrière), sinon le retour arrière applicatif est impossible.
- **Fenêtres** : mises à jour hors des périodes de publication (veille de semaine) ; annonce au personnel.

## 4. Sauvegarde et restauration

1. **Sauvegarde logique quotidienne** (`pg_dump` du schéma `axel`, rôles et marqueur inclus), chiffrée, conservée sur un support **indépendant du fournisseur et de l'hôte** ; rétention proposée : 7 quotidiennes, 4 hebdomadaires, 6 mensuelles [H] (à aligner sur Q10 : planification trois mois, données personnelles trois ans après la fin de la relation, `specs/open-questions.md:31`).
2. **Plan de données managé** : activer la restauration à l'instant donné si le niveau l'offre et si le coût est proportionné ; la copie logique reste nécessaire (sortie du fournisseur).
3. **Exercice de restauration** dans un environnement isolé, **avant la première donnée réelle**, puis trimestriel : restaurer, exécuter `migrate.sh verify`, comparer les effectifs de tables et
   une semaine publiée connue, relever le temps passé. Consigner le résultat (RTO mesuré).
4. **Procédure T-17 à définir** [F/R-06] : le migrateur refuse une base dont le marqueur porte l'identifiant d'un autre cluster (`backend/migrations/README.md:85-90`). Sans décision (re-lier le marqueur par une
   opération d'administration contrôlée, sans affaiblir le garde-fou), toute restauration sur un nouvel hôte échoue. **Point de blocage de P1 ; arbitrage DB/ARCH (J7).**
5. **Sauvegarde de la configuration** : manifeste de versions, fichiers de déploiement non secrets (dépôt), inventaire des secrets (hors dépôt) avec responsable et date de rotation.
6. **Sensibilité** [R-04] : la base archive le contenu brut des fichiers sources importés ; chaque sauvegarde est donc aussi sensible que les données d'origine. Chiffrer, limiter les accès, journaliser les restaurations.
7. **Objectifs proposés** [H] : voir §9.

## 5. Surveillance, alertes, journalisation, diagnostic

- [F] La proposition `ideas/observability.md` va dans le bon sens : sondes externes sur les frontends et un point de santé sans donnée personnelle, un canal privé unique, alertes dédupliquées, pas de surveillance humaine permanente, pas d'agent résident.
  [F] Rétention des journaux sur l'offre gratuite d'un fournisseur : un jour (`observability.md:11`) : insuffisant pour un diagnostic après un week-end.
- [REC] Minimum en P1 :
  1. Sonde de disponibilité externe sur l'API (santé), Planner, Glisse ; alerte et notification de rétablissement.
  2. **Alerte sur échec de publication** (une santé « verte » ne prouve rien, `observability.md:14`) : l'API journalise un code d'événement ; une alerte part sur échec ou sur absence de publication attendue.
  3. **Signal de vie de la sauvegarde** : une sauvegarde manquante déclenche une alerte (inverse d'un échec visible).
  4. Alerte d'expiration de certificat à 14 jours.
  5. Journaux applicatifs structurés : horodatage, composant, environnement, code d'erreur, identifiant de corrélation, révision déployée. **Jamais** de noms, de jetons, de corps de requête, d'identifiants privés.
  6. Conservation des journaux au moins 14 jours [H], dans un système à accès restreint (référence seulement dans les alertes).
- [REC] Les alertes envoyées hors système (canal de messagerie) sont assainies ; le dépôt est public, aucune charge d'incident brute n'y est publiée (`observability.md:37`).
- [R] Dépendance à des agents d'IA personnels pour le tri des incidents : acceptable comme **option**, jamais comme condition de continuité. Pas d'accès de production non supervisé.

## 6. Gestion des incidents

Version minimale en P1, deux niveaux seulement :

| Niveau | Exemple | Réponse attendue [H] |
|---|---|---|
| Majeur | Publication impossible un jeudi soir ; accès non autorisé suspecté ; données exposées | Dans l'heure ouvrée suivante ; information du personnel ; décision de repli (PDF, Glisse v1) |
| Mineur | Lenteur, erreur isolée, alerte de sauvegarde | Sous 2 jours ouvrés |

Registre d'incident (public assaini si utile ; version détaillée en privé) : date, symptôme, impact, cause, correction, action préventive. **Violation de données** : procédure du club à définir
avec son conseil (notification, mineurs), hors mandat technique : à préparer avant P2 (Q: responsable de la protection des données).

## 7. Accès d'administration, secrets, certificats

- **Comptes détenus par l'association** (Cloudflare, plateforme de données, dépôt de code, domaine, courrier) avec au moins **deux administrateurs nominatifs**, double facteur, aucun compte partagé.
- **Accès privilégié** : séparation des rôles (développement ≠ production) ; accès de production par demande, journalisé ; aucune clé privilégiée dans un frontend (`specs/deployment-baseline.md:52`).
- **Secrets** : coffre géré ou fichiers 0600 hors dépôt injectés à l'exécution (le démonstrateur le fait déjà, README `:192-197`) ; inventaire (nom, usage, responsable, date de rotation) ; rotation après chaque départ d'administrateur et au moins annuelle [H].
- **Certificats** : renouvellement automatique par la plateforme (frontal géré) ou le proxy ; alerte d'expiration.
- **Départ d'un administrateur** : procédure de retrait des accès en moins d'un jour ouvré (liste de contrôle).
- **Accès « de secours »** : jeu d'identifiants de dernier recours scellé, détenu par deux personnes, test annuel.

## 8. Documentation d'exploitation et transfert

| Document | Contenu minimal | Où |
|---|---|---|
| Runbook de déploiement et de retour arrière | commandes, vérifications, critères d'abandon | dépôt (sans identifiants) |
| Runbook de restauration | étapes, temps mesurés, T-17, vérification d'intégrité | dépôt (sans identifiants) |
| Inventaire des comptes, secrets et propriétaires | liste, rôles, dates | **hors dépôt public**, coffre de l'association |
| Carte d'architecture d'une page | composants, flux, responsabilités | dépôt |
| Procédure d'arrivée et de départ d'un administrateur | liste de contrôle | hors dépôt public |
| Registre de décisions d'exploitation | choix, date, motif | dépôt |

**Critère de transfert** [REC] : une personne qui n'a pas construit le système, munie des documents, restaure une sauvegarde dans un environnement isolé et déploie la version courante, sans l'aide du mainteneur, en un temps
convenu. Cet essai est un livrable de P1.

## 9. Objectifs proportionnés (proposés, non validés)

| Usage | Disponibilité mensuelle | RPO | RTO | Commentaire |
|---|---|---|---|---|
| POC | aucun | aucun | aucun | Données synthétiques |
| P1, outil de personnel (≈10 personnes, usage hebdomadaire concentré) | 99 % (≈7 h) | 24 h | 1 jour ouvré | Les modifications perdues sont refaites ; le planning publié survit en PDF |
| P2, familles (lecture quotidienne) | 99,5 % en semaine, 99 % ailleurs [H] | 24 h (≤ 1 h avec restauration à l'instant donné) | 4 h ouvrées | La fraîcheur de 5 minutes (Q10) est un objectif de diffusion, non de disponibilité |

Hypothèses : le club tolère une indisponibilité de quelques heures hors des fenêtres de publication ; Glisse v1 ou le dernier PDF assurent le repli. **À valider avec le club** (Q07, Q10, Q11).

## 10. Continuité en cas d'indisponibilité du mainteneur principal

| Scénario | Mesure minimale |
|---|---|
| Absence de quelques jours | Le service continue ; alertes reçues par au moins deux personnes ; publication possible par un second publieur formé |
| Absence de plusieurs semaines | Second administrateur formé, comptes détenus par l'association, runbooks testés, mises à jour mensuelles faisables par lui |
| Départ définitif | Transfert des comptes et du dépôt à l'association (organisation de dépôt, non compte personnel) ; essai de reprise par un tiers ; plan de repli : service minimal depuis la sauvegarde, ou retour à Glisse v1 + PDF |
| Perte de l'hôte (scénarios A, A-min, B) | Restauration sur un nouvel hôte depuis la sauvegarde hors hôte (T-17 !) |
| Défaillance du fournisseur géré (C, D) | Reconstruction d'un service minimal depuis la copie logique ; délai à mesurer lors des exercices |

[R-07] Aujourd'hui [F], deux personnes détiennent les droits de propriétaire de code (`.github/CODEOWNERS`) et les contacts d'exploitation proposés sont les deux mêmes (`ideas/observability.md:7`). Le facteur de bus est deux et il s'agit des deux mêmes personnes pour le code, l'hôte et l'astreinte.
[REC] Avant P2, désigner au moins un administrateur non développeur pour les comptes et un second responsable d'exploitation.

## 11. Distinguer POC et service quotidien : synthèse

- **POC** : données synthétiques ; pas de sauvegarde exigée ; pas de supervision ; redémarrage à la main. C'est ce qui existe.
- **Service quotidien** : tout ce qui est marqué **O** en P1 ci-dessus **avant** de charger la moindre donnée réelle. Aucun de ces points n'est du superflu ; chacun répond à un risque listé (R-06, R-07, R-10).
- **Ne pas faire** (disproportionné) : cluster haute disponibilité, système de journalisation propre, tableaux de bord permanents, astreinte 24/7, plan de continuité formalisé de grande entreprise.
