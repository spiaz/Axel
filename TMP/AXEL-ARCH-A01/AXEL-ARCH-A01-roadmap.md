# AXEL-ARCH-A01 — Trajectoire recommandée et décisions à arbitrer

Référence `12f744c`. Conventions **[F] [H] [R] [REC] [Q]** : voir [rapport principal](AXEL-ARCH-A01.md) §0.
Aucune durée n'est promise : les estimations de charge sont des ordres de grandeur d'auditeur [H], à recalibrer après la première tranche (R-08).

## 1. Principes de trajectoire

1. **Valeur d'abord, sensibilité ensuite.** Ouvrir le service au personnel (quelques utilisateurs nommés) avant les familles (comptes, mineurs, révocation).
2. **Tranche verticale.** Une opération complète de bout en bout (lire, déplacer une activité, enregistrer, publier) avant d'élargir.
3. **Pas de donnée réelle sans restauration éprouvée.**
4. **Conserver le qualifié.** Le Planner garde ses modules ; seule sa couture réseau change (`loader.js` + serveur). Le schéma M01–M11 n'est pas réécrit.
5. **Chaque étape se termine par un état exploitable et un repli** (Glisse v1, PDF).
6. **Décisions réversibles prises tôt, structurantes prises sur preuves.**

## 2. Étapes

### P0 — POC actuel (état au 2026-12-23)

Contenu [F] : démonstrateur Planner (consultation, édition de brouillons, PDF), schéma M01–M11 qualifié sur base jetable, importer à blanc, CI sélective, intégration Supabase déclarée qualifiée.
**Critères de sortie**
- Essai utilisateur du Planner concluant (temps gagné, erreurs, besoin d'aide ; `specs/workshop.md`).
- Décisions métier minimales : matrice de permissions B-2, rétention B-3, politique d'approbation Q07.
- **Porte G1 tranchée** (hébergement des données) ; scénario D ou A-min retenu.
- Arbitrages J1, J3, J4, J7 pris (rapport principal §8).

### P1 — Première version opérationnelle : outil du personnel

| Lot | Contenu | Remarque |
|---|---|---|
| L1 | Squelette d'API (gestionnaire `Request → Response`, jeton, relecture des octrois, journaux minimaux, santé) + déploiement scripté | Une base, un déployable |
| L2 | Tranche verticale : lecture d'une semaine (contrat du Planner inchangé), Save idempotent d'un déplacement, publication d'une révision | Valide les obligations « APP » (I-31..I-35, I-64) avant d'étendre |
| L3 | Authentification du personnel (invitation, code à usage unique, double facteur pour publieurs/administrateurs) ; rôles minimaux | Dépend de B-2 |
| L4 | Bascule des données par l'importer en mode final ; V1–V6 passés sur copie ; plan de retour | Dépend de la restauration |
| L5 | Sauvegarde, **restauration éprouvée**, procédure T-17, supervision, alerte de publication, runbooks | Condition d'entrée de L4 |
| L6 | Module de règles partagé (extrait de `contract.js`) utilisé par le navigateur et l'API | Évite la quatrième implémentation |
| L7 | Frontends statiques déployés (Planner), jeton à la place du code partagé | Couture `loader.js` |

**Prérequis** : G1 ; B-2 ; B-3 ; amorçage hébergé du schéma ; version de PostgreSQL fixée et parité local/CI/déploiement ; deux administrateurs ; comptes détenus par l'association.
**Critères de passage vers P2**
1. Restauration réussie par une personne autre que le mainteneur, dans un temps mesuré ≤ RTO proposé.
2. Une semaine complète éditée et publiée par le personnel sans intervention de base de données (critère `specs/workshop.md`).
3. Tests d'autorisation négatifs (lecture, écriture, publication sans droit) passés sur l'API, non seulement sur la base.
4. Supervision et alertes éprouvées par simulation (panne, publication en échec, sauvegarde manquante).
5. Aucun écart de projection (V1) sur les semaines migrées.

### P2 — Stabilisation et ouverture aux familles

| Lot | Contenu |
|---|---|
| S1 | Glisse v2 en lecture seule : semaine, jour, filtres, état d'accès, mode dégradé ; contrat de projection versionné ; ETag |
| S2 | Comptes famille : invitation, lien compte-profil, révocation à la prochaine requête, tests négatifs (F1) |
| S3 | Fraîcheur de 5 minutes mesurée ; décision hors ligne (Q10) |
| S4 | ICS à jetons révocables ; PDF dans Glisse |
| S5 | Responsable d'exploitation non développeur ; exercices d'incident ; restauration trimestrielle |
| S6 | Retrait de l'importer et de l'épinglage ; archivage de la maquette |

**Prérequis** : Q04 (identifiant stable des patineurs), Q08 (qui invite, qui révoque), Q09 (champs visibles), Q10 (rétention) tranchées ; avis du club sur les données de mineurs.
**Critères de passage vers P3** : essai pilote avec un groupe de familles ; aucun accès inter-famille constaté aux tests (changement d'identifiant direct inclus) ; charge de support mesurée et acceptée ; budget annuel validé.

### P3 — Extensions fonctionnelles

Notifications (Q12), demandes de leçons privées (Q05), connecteurs fichiers vers Cogito-Sport et autres sources (Q13), PDF généré par le serveur (envoi par courrier), présence et absences, facturation (Q14).
Chaque extension est **décidée séparément** avec propriétaire, coût d'exploitation et critère d'arrêt ; aucune n'est un prérequis des étapes précédentes.

## 3. Ce qui est préservé

| Actif qualifié | Traitement |
|---|---|
| Interface Planner (consultation, édition, PDF, revue hebdomadaire, libellés) | Conservée ; seule la couche `loader.js`/serveur change |
| Contrat `axel-planner-preview-3` et sa validation | Conservé comme base du contrat de l'API ; versionné |
| Schéma M01–M11, migrations, suites SQL, qualification PG16/17 | Conservés ; amorçage hébergé à ajouter |
| Importer | Conservé jusqu'à la bascule, puis retiré (S6) |
| CI et qualification sélective | Conservées ; deux simplifications proposées (rapport §7.2) |
| Politique de frontière du dépôt (aucun marqueur privé, aucune donnée non synthétique) | Conservée et étendue au backend |

## 4. Alternative crédible de trajectoire

**« Démonstrateur durci » comme pont** (si la couche de commandes prend du retard) : exploiter le Planner actuel (serveur Node, JSON, authentification du proxy, sauvegarde du fichier) pour un petit nombre d'éditeurs, **un éditeur à la fois**, sans base de données, le temps de construire L1–L5.
Avantages : valeur immédiate, aucune migration de données. Limites [F] : un seul processus, un éditeur, un onglet ; une sauvegarde unique (`.bak`) ; aucun accès individuel dans le code (`apps/planner/mocks/planner-dataset/README.md:98,185-187`) ; aucun journal d'audit.
À n'envisager que pour des données **pseudonymisées ou synthétiques**, avec autorisation explicite (README `:224-228`), et avec une date limite. Ce n'est pas une architecture cible.

## 5. Décisions à arbitrer

### 5.1 Décisions ARCH seules

| ID | Décision | Délai | Réversibilité |
|---|---|---|---|
| A-1 | Scénario d'hébergement (D ou A-min) via G1 | Avant toute donnée réelle | Données de mineurs : quasi irréversible une fois déposées |
| A-2 | Forme de l'API (un déployable, gestionnaire portable) | Avant L1 | Réversible si respecté |
| A-3 | Fournisseur d'identité et mode de connexion (code par courrier) | Avant L3 | Structurant (comptes) |
| A-4 | Date de bascule et retrait de l'importer | Avant L4 | Réversible jusqu'à la bascule |
| A-5 | Module de règles partagé | Avant L2 | Réversible |
| A-6 | Hébergement de la supervision et canal d'alerte | Avant L5 | Réversible |
| A-7 | Propriété des comptes et du dépôt (association) | Avant P1 | Réversible, urgent |
| A-8 | CI : retirer le job de fumée redondant ; rendre `CI gate` obligatoire ; épingler les actions par empreinte | Immédiat | Réversible |

### 5.2 Décisions conjointes DB/ARCH

J1 à J10 : voir le tableau du rapport principal §8 (autorisation, rôles d'exécution, amorçage hébergé, version de PostgreSQL, espace de travail côté serveur, projection, **restauration T-17**, identité,
audit, archive des sources). Priorité : **J7 > J3 > J1 > J2 > J5**. J7 conditionne toute donnée réelle ; J3 conditionne le scénario D.

### 5.3 Décisions métier à obtenir du club (hors compétence technique)

B-2 (matrice de permissions), B-3 (durées de rétention), Q07 (approbation), Q08 (invitation, révocation, comptes de mineurs), Q09 (champs visibles), Q10 (rétention, hors ligne), Q11 (propriété et maintenance),
budget annuel de fonctionnement, responsable de la protection des données, niveau de service accepté.

## 6. Analyse contradictoire : arguments contre la recommandation

| # | Argument contraire | Réponse / résidu |
|---|---|---|
| 1 | « Les données de mineurs ne doivent pas quitter l'infrastructure du club. » | Valable. C'est la **porte G1** ; A-min reste prévu. Le résidu est de savoir si le club saura exploiter A-min dans la durée (R-07). |
| 2 | « Supabase géré crée un verrou fournisseur et un coût récurrent croissant. » | Atténué (base standard, `external_identity`, API portable, copie logique hors fournisseur). Le coût de sortie des comptes reste à mesurer. |
| 3 | « Le projet gratuit d'un fournisseur ne convient pas à une exploitation quotidienne (mise en pause, rétention d'un jour des journaux, sauvegardes limitées). » | Exact [F pour la rétention : `ideas/observability.md:11`]. La recommandation suppose un plan payant avec restauration à l'instant donné, à confirmer. |
| 4 | « L'environnement auto-hébergé qualifié est un investissement déjà fait. » | Conservé pour le développement, la qualification et la répétition de restauration ; pas retenu comme production d'une pile complète à onze conteneurs. |
| 5 | « Trois consoles (code, données, Cloudflare) sont plus compliquées pour des bénévoles que tout sur une machine. » | Possible. Le coût réel est l'administration de comptes (peu de gestes) face à la maintenance d'une machine (nombreux gestes, urgents). À comparer sur une période d'essai. |
| 6 | « Les fonctions managées limitent durée, mémoire et connexions ; un Save transactionnel pourrait en souffrir. » | Risque réel pour la tranche L2. D'où l'API portable : le même code tourne dans un conteneur si les limites gênent. À tester tôt. |
| 7 | « Le schéma est surdimensionné pour un club (42 entités, 74 invariants, rejeu déterministe, espaces de travail). » | Partiellement admis : voir « différer » (rapport §11). La décision de retrait ou de report appartient à l'audit des données (J5, J9), pas à celui-ci. |
| 8 | « Mieux vaut commencer par le démonstrateur durci que par une couche de commandes lourde. » | Option §4 retenue comme pont, pas comme cible : la sécurité individuelle, l'audit et la concurrence manquent. |
| 9 | « Une API unique est un point de défaillance unique. » | Vrai ; acceptable à cette échelle (§5 scénarios), avec repli PDF/Glisse v1. Les microservices n'ajouteraient pas de résilience sans redondance de la base. |
| 10 | « Le client lourd en JS natif sans cadriciel est difficile à faire reprendre. » | Le choix est un atout (aucune dépendance, tests nombreux), mais 168 ko de modules sans typage ni bundler demandent un guide d'entrée ; à documenter. Pas de réécriture recommandée. |
| 11 | « Le rythme de développement actuel (106 commits en 12 jours) prouve que l'équipe peut aller vite : pourquoi ne pas tout construire d'un coup ? » | La vitesse n'est pas la contrainte ; la **relecture** et la **reprise** le sont (R-01). La tranche verticale limite la dette de compréhension. |
| 12 | « Sans exigences validées, toute cible est prématurée. » | Admis : c'est pourquoi les décisions structurantes sont liées à des portes (G1, B-2, B-3) et les objectifs de service sont explicitement proposés, non validés. |

## 7. Questions ouvertes principales

- Q : Qui possède et administre l'hôte de l'intégration, et sous quelle convention avec le club ?
- Q : Le club accepte-t-il un fournisseur géré pour des données de mineurs, et sous quelles conditions ?
- Q : Quel budget annuel de fonctionnement et quel temps bénévole le club peut-il engager ?
- Q : Qui est le second administrateur non développeur ?
- Q : La vue de groupe de Glisse sera-t-elle publique pour l'offre (non personnelle) ? (conditionne un instantané statique et le mode dégradé).
- Q : Quand le Planner du démonstrateur cesse-t-il d'être utilisé en conditions réelles, et avec quelles données ? (voir `ideas/postgresql-data-architecture.md:7`.)
