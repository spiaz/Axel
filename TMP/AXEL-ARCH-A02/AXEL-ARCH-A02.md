# AXEL-ARCH-A02 — Restauration, architecture minimale, première tranche, importations récurrentes

Approfondissement de [AXEL-ARCH-A01](AXEL-ARCH-A01.md) (non modifié). Référence de code : `12f744c`. Audit documentaire et statique : aucun test exécuté,
aucune base consultée, aucun service contacté, aucune source externe consultée. Journal : [AXEL-ARCH-A02-progress.md](AXEL-ARCH-A02-progress.md).

Conventions : **[F]** fait vérifié dans le dépôt (`chemin:ligne`) · **[H]** hypothèse, estimation ou connaissance générale de PostgreSQL **à vérifier dans la documentation de la version
cible** (je n'ai pu consulter aucune source externe) · **[R]** risque · **[REC]** recommandation · **[Q]** question ouverte · **K-n** proposition d'arbitrage de ce rapport (les **J-n** renvoient à A01 §8).

Résultat : **PARTIAL**. Les quatre priorités sont traitées. Les points qui dépendent du comportement réel d'un PostgreSQL ou d'un fournisseur ne sont pas vérifiés (§6).

## 0. Synthèse (ce qu'il faut retenir)

1. **T-17 est plus profond que le seul `system_identifier`.** Le refus du migrateur est le symptôme le plus visible, mais il masque un second obstacle, plus grave : **les gardes d'insertion du schéma
   (états initiaux obligatoires) empêchent une restauration logique de données avec déclencheurs actifs** dès qu'une révision non brouillon, un espace de travail clos ou un journal de sauvegarde existe
   (§1.4). Une restauration logique exige donc une procédure d'exploitation contrôlée par le propriétaire du schéma, pas seulement un « re-lien » du marqueur.
2. **Conséquence sur A01 :** la sauvegarde **principale** doit être **physique** (instantané cohérent du système de fichiers, archivage continu ou sauvegarde du fournisseur) : elle conserve l'identifiant du
   cluster et n'a aucun problème de gardes. La sauvegarde **logique** (`pg_dump`) devient la copie de **sortie/portabilité**, dont la restauration doit être qualifiée avec la procédure de §1.7.
3. **Le contrôle d'identifiant n'a de valeur que pour les marqueurs `local_*`** (il protège `down`, qui est de toute façon refusé sur `hosted`). Proposition : un `rebind` journalisé et conditionné (K-1), puis,
   si l'on choisit un hébergement géré, un identifiant d'installation épinglé côté déploiement qui supprime la dépendance à `pg_control_system()` (K-2).
4. **A-min contre D : l'écart de charge est plus faible que dans A01** (≈ 1,3 à 1,5 fois, incidents compris, non 2 à 3 fois), et le discriminant réel est **l'authentification et l'identité de l'hôte**, pas PostgreSQL (§2). Mes estimations A01
   étaient trop basses (restauration d'essai, dépendances, support omis). Révision au §2.2.
5. **API portable** : le critère n'est pas le langage mais quatre propriétés (contrat HTTP versionné, cœur sans E/S, ports étroits, adaptateur mince). Un JavaScript ESM sans cadriciel, comme le reste du dépôt,
   les satisfait ; TypeScript reste optionnel (§2.6).
6. **Première tranche** : une tranche en deux temps, **T0a lecture** puis **T0b une écriture (déplacement d'une activité)**, réutilisant le Planner sans réécriture, avec un seul changement de contrat HTTP
   (jeton, `If-Match`) et deux nouvelles briques (écriture du plan importé en base, API). Estimation [H] : 20 à 32 jours-personne pour T0a + T0b (§3).
7. **Importer : ne pas le « retirer », le scinder.** Environ un tiers de son code est un noyau générique (lecture privée, JSON strict, hachage, rapport, archivage, double phase hors ligne puis application liée par
   empreinte) ; le reste est un adaptateur propre au format Planner, à retirer après la bascule. Le noyau est la base des importations récurrentes (§4).

## 1. Priorité 1 — Restauration et portabilité PostgreSQL

### 1.1 Mécanisme exact du contrôle [F]

| Élément | Où | Comportement |
|---|---|---|
| Table du marqueur | `backend/migrations/bootstrap.sql:11-19` | Une ligne unique : `environment` (`local_test`, `local_dev`, `hosted`) et `system_identifier` (texte) |
| Écriture | `bootstrap.sql:44-59` | Si aucune ligne n'existe, lit `pg_control_system().system_identifier` (`STRICT`, donc erreur si illisible) et insère. Si une ligne existe avec un autre environnement : erreur. Sinon : ne fait rien. La ligne n'est « jamais modifiée » (`bootstrap.sql:3-8`), mais **aucune contrainte ni déclencheur ne l'impose** (le harnais la modifie par `UPDATE`, `tests/integration/db/runner.sh:171-174`) |
| Déclenchement de l'amorçage | `migrate.sh:82-89` | `bootstrap()` retourne immédiatement si la **table** existe (`migrate.sh:40-44`), qu'elle contienne une ligne ou non |
| Contrôle | `migrate.sh:50-61` (`assert_target`) | Lit marqueur et identifiant courant dans une seule requête ; refuse si l'environnement n'est pas valide, si l'identifiant courant n'est pas numérique, si `stored ≠ live` (« belongs to another cluster »), ou si `AXEL_ENVIRONMENT` diffère |
| Commandes concernées | `migrate.sh:144-145` | `up` et `down` appellent `assert_mutable` (qui appelle `assert_target`). **`status` et `verify` ne l'appellent pas** : elles fonctionnent sur une base restaurée (`migrate.sh:136-139,146-147`) |
| Refus de `down` | `migrate.sh:112-115` | `down` refusé si l'environnement n'est pas `local_test` ou `local_dev` : donc **toujours refusé sur `hosted`, indépendamment de l'identifiant** |
| Seul consommateur côté base | `M04_import.up.sql:219-224`, `M01_foundation.up.sql:69-75` | `axel.environment()` : une importation appliquée sur `hosted` exige `backup_reference` (I-44). Il ne lit pas l'identifiant |
| Harnais de qualification | `tests/integration/db/lib/common.sh:99-107` | `assert_marker` avant chaque étape destructive : environnement `local_test` **et** identifiant égal à celui du cluster courant |
| Statut documenté | `backend/migrations/README.md:85-90` ; `backend/docs/invariant-coverage.md:182-186` | « No command to bind a marker to another cluster » ; « guard, not a security control… protects against mistakes, not against an administrator » ; procédure T-17 « not yet defined » |

### 1.2 Justification et menace couverte [H, déduite du code et des commentaires]

- Le marqueur est **une donnée à l'intérieur de la base** : elle voyage avec la base (dump, copie, restauration). Le risque visé est donc celui d'une base dont l'étiquette ne correspond plus à sa nature réelle :
  une copie d'une base jetable (`local_test`) chargée sur un cluster réel, ou l'inverse. L'identifiant du cluster **ancre l'étiquette au cluster physique** où elle a été posée.
- **Seule la direction dangereuse compte** : une étiquette `local_*` sur des données réelles autoriserait `down`, qui supprime des tables avec leurs données (`migrations/README.md:104-108`). Une étiquette `hosted`
  sur une base jetable est sans danger (plus stricte).
- **Ce que le contrôle ne fait pas** : il ne détecte pas deux copies vivantes du même marqueur dans un même environnement (aucune vérification d'« unique écrivain », I-41 est « OPS » différé,
  `invariant-coverage.md:66`) ; l'application ne le lit pas ; un administrateur peut le modifier. Il ne protège pas non plus `up` d'une façon qui compte sur `hosted` : `up` applique des migrations
  vérifiées par somme de contrôle, dans une transaction, en avant seulement.
- **Quand l'identifiant change [H, à vérifier]** : une copie **physique** (`pg_basebackup`, instantané cohérent de volume, archivage continu avec récupération à un instant donné, réplique promue) conserve l'identifiant ;
  un cluster **recréé** (`initdb` suivi de `pg_restore`, réplication logique, mise à niveau majeure par `pg_upgrade` ou par dump) en reçoit un nouveau. L'erreur bien connue « database system identifier differs »
  entre primaire et réplique confirme la première moitié.

### 1.3 Trois situations à distinguer

| Situation | Identifiant | Effet sur `migrate.sh` | Autres effets | Solution naturelle |
|---|---|---|---|---|
| **A. Même cluster** (nouvelle base, restauration d'un dump dans le même cluster ; retour à un instant donné sur place) | Identique | Aucun refus | Une copie logique dans une autre base du même cluster porte le même marqueur : deux bases « identiques » ; gardes d'insertion applicables (§1.4) | Sans objet pour T-17 ; restaurer physiquement (retour à un instant donné) ou appliquer §1.7 |
| **B. Autre cluster, même fournisseur d'infrastructure** (nouvel hôte, reprise après sinistre, répétition de restauration) | Physique : identique. Logique : **différent** | Logique : `up`/`down` refusés ; `status`/`verify` fonctionnent | Rôles globaux à recréer ; ICU/bibliothèque C éventuellement différentes ; gardes d'insertion | Physique si possible ; sinon §1.7 |
| **C. Migration vers un fournisseur géré** (chargement initial, ou sortie du fournisseur) | Toujours différent (logique) | Idem B, **plus** : `pg_control_system()` peut ne pas être exécutable (`backend/checks/hosting.sql:4` le teste), amorçage exigeant un superutilisateur (`identity-rollout.md:19-24`) | Pas de superutilisateur : `--disable-triggers` impossible ; rôles et extensions du fournisseur | Chargement par application contrôlée (importer, §4) ou §1.7 en variante sans superutilisateur |

[R] Dans toutes les situations, `up` n'est refusé qu'après coup, au moment où l'on en a besoin : une restauration réussie mais « verrouillée » transforme un incident en blocage (R-06 de A01, confirmé).

### 1.4 Le second obstacle : les gardes d'insertion rendent une restauration logique impossible avec déclencheurs actifs [F]

Le schéma impose des **états initiaux** à l'insertion. Une restauration de données (`COPY`/`INSERT`) rejoue des lignes dans leur état final, donc avec leurs déclencheurs elle échoue :

| Garde | Refus à l'insertion d'une ligne restaurée dans cet état | Référence |
|---|---|---|
| `planning_revision` | État ≠ `draft` (« a revision is created as a draft ») ; toute révision `validated`, `published` ou `discarded` | `M05_planning.up.sql:99-101` |
| `activity_version` | Insertion dans une révision non brouillon | `M06_activity.up.sql:297-301` |
| `edit_workspace` | Statut ≠ `open` à la création | `M09_workspace_audit.up.sql:153-156` |
| `workspace_command` | Commande dans un espace de travail non `open` | `M09_workspace_audit.up.sql:240-243` |
| `command_log` | Ligne `saved` dont l'espace n'est pas déjà clos avec la même tentative, ligne `applied` sans résultat `saved` : vérifiées au commit, ordre d'insertion dépendant | `M09_workspace_audit.up.sql:285-327` |
| Contraintes différées | Vérifiées à la fin de **chaque transaction de chargement** : `pg_restore` charge chaque table dans sa propre transaction (sauf `--single-transaction`), donc des vérifications croisées (listes, placement unique) peuvent échouer sur des tables encore vides [H] | `M06…:225,371,417-424`, `M04…:322-325` |

Conséquence : **une base qui n'a connu que des brouillons importés (P1 initial) se restaure, une base qui a connu une publication ou un Save ne se restaure plus** par la voie standard. C'est exactement la situation de
l'exploitation courante. Les trois remèdes :

1. **Sauvegarde physique** : pas de rejeu, donc pas de gardes.
2. **Restauration logique avec déclencheurs utilisateur désactivés** : `pg_restore --disable-triggers` exige un superutilisateur ; l'équivalent sans superutilisateur est
   `ALTER TABLE … DISABLE TRIGGER USER` exécuté **par le propriétaire** (`axel_owner`), qui garde actives les contraintes de clé étrangère (déclencheurs système) [H]. Le dépôt considère déjà que le propriétaire peut
   désactiver les déclencheurs et que les rôles d'exécution ne le peuvent pas (`invariant-coverage.md:180-182`, suite 08 ligne 99). **Aucune garde n'est donc « affaiblie » par rapport au modèle de menace du dépôt** si, et seulement si, la procédure (a) est réservée au propriétaire, (b) est précédée et suivie de contrôles, (c) réactive et **prouve** la réactivation (§1.7).
3. **Mode de restauration dans le schéma** (une variable de session qui desserre les gardes pour un rôle `axel_restore`) : **déconseillé** : modifie une vingtaine de gardes, crée une porte permanente dans le schéma, et reste inutile avec la voie 2.

### 1.5 Dépendances de portabilité [F]

| Dépendance | Référence | Risque en restauration |
|---|---|---|
| Collation ICU `und-x-icu` ; index unique `lower(name COLLATE "und-x-icu")` | `M07_template.up.sql:9-10,36` ; `backend/checks/hosting.sql:3` | Restauration **physique** vers un hôte dont la bibliothèque ICU diffère : ordre d'index invalide, `REINDEX` nécessaire ; restauration **logique** : index reconstruits sur la cible (sans risque), mais deux noms jadis distincts peuvent devenir égaux sous un Unicode plus récent (échec visible de création d'index, cf. T-12 `invariant-coverage.md:183-186`) |
| Extension `btree_gist` (optionnelle, avec repli par déclencheur) | `M01_foundation.up.sql:37-60` ; `M03_reference.up.sql:160-200` | Le mode de garde de période est enregistré dans `axel_migration.setting` (`period_guard_requested`) ; une cible sans l'extension passe en mode déclencheur : comportement équivalent mais **autre catalogue** (la comparaison de catalogue doit en tenir compte) |
| Rôles `axel_owner`, `axel_app`, `axel_import` (globaux au cluster, non inclus dans `pg_dump`) | `M01_foundation.up.sql:9-35` | À créer **avant** la restauration, avec les mêmes attributs ; sans quoi les `GRANT`/`OWNER` du dump échouent ; les rôles de connexion et leurs appartenances relèvent du déploiement (`migrations/README.md:45-47`) |
| Marqueur et `setting` (rôles créés, extension créée) | `bootstrap.sql:32-40` ; `M01…down.sql:17-35` | `down` s'appuie sur `setting` pour ne supprimer que ce qui a été créé ; sur une cible restaurée, ces valeurs décrivent un autre cluster (sans conséquence tant que `down` est interdit sur `hosted`) |
| Séquences d'identité (`creation_seq … GENERATED BY DEFAULT AS IDENTITY`) | `M05…:15`, `M07…:24` | Doivent être repositionnées ; `pg_dump` le fait, un chargement par `COPY` manuel non |
| `session_user` dans `applied_by` | `bootstrap.sql:26` | Informatif |

### 1.6 Options de restauration contrôlée

| Option | Principe | Intégrité | Superutilisateur | Coût | Verdict |
|---|---|---|---|---|---|
| **O0** — statu quo + `UPDATE` manuel du marqueur par un superutilisateur | Documenter l'opération | Aucune trace, aucune condition | Oui | Nul | **Rejeté** : c'est l'affaiblissement que le mandat veut éviter |
| **O1** — commande `rebind` journalisée et conditionnée | `migrate.sh rebind --confirm-old <id> --backup-ref <réf>` : exige `environment = hosted`, `verify` réussi, **aucun déclencheur utilisateur désactivé**, empreinte de catalogue conforme, saisie de l'ancien identifiant ; écrit `old → new`, auteur, date, référence de sauvegarde dans une table d'historique en ajout seul ; met à jour le marqueur | Forte : prouve la structure, trace l'événement | Non (le rôle de migration, propriétaire du marqueur) | ≈ 60 lignes shell + SQL + tests de refus | **Recommandée (K-1)** |
| **O2** — exclure la donnée du marqueur de la sauvegarde, puis rejouer `bootstrap.sql` | `pg_dump --exclude-table-data=axel_migration.installation` ; sur la cible, `psql -f bootstrap.sql -v environment=<env lu dans le manifeste>` : le bloc `DO` insère un marqueur lié au nouveau cluster lorsque la table est vide | Moyenne : l'environnement est saisi par l'opérateur (risque : le déclarer `local_test`) ; aucune trace | Non, **si** `pg_control_system()` est exécutable | **Aucune modification de code** ; à qualifier | **Voie transitoire pour l'exercice de P1** |
| **O3** — identifiant d'installation aléatoire **épinglé côté déploiement** | `installation_id uuid` généré à l'amorçage et copié avec les données ; l'outil exige que l'identifiant attendu fourni par la configuration de déploiement (secret de CI, par environnement) soit égal | Équivalente à l'ancrage au cluster pour la menace réelle (confusion d'environnements) ; autorise la restauration d'un `hosted` ; **supprime `pg_control_system()`** | Non | Modification de `bootstrap.sql`, `migrate.sh`, tests, et migration du marqueur existant | **Cible si l'hébergement est géré (K-2)** |
| **O4** — restauration physique uniquement | Identifiant conservé | Maximale (aucune garde touchée) | Dépend de l'hôte | Exploitation : instantanés cohérents ou archivage continu | **Voie principale (K-3)** ; non disponible en sortie de fournisseur géré |
| **O5** — mode de restauration dans le schéma | Voir §1.4(3) | Faible (porte permanente) | Non | Élevé | **Rejeté** |

**Pourquoi O1 n'affaiblit pas la garantie** : la menace couverte par l'identifiant est « étiquette `local_*` sur des données réelles ». O1 ne s'applique qu'aux marqueurs `hosted` (le refus pour `local_*`
reste intégral : on réinitialise un disque jetable) ; il remplace une comparaison automatique par **cinq conditions explicites plus une trace**. Ce qui ne peut pas être prouvé par le schéma — l'authenticité du
contenu de la sauvegarde — l'est par le manifeste de sauvegarde (§1.7, étape 1).

### 1.7 Procédure T-17 proposée (sauvegarde et restauration logiques contrôlées)

**À la sauvegarde** (cible : tâche planifiée, exécutée avec un rôle de lecture) :
1. `pg_dump -Fc` (format personnalisé) du schéma `axel` et de `axel_migration` **sans la donnée du marqueur** (`--exclude-table-data`), dans un instantané cohérent.
2. **Manifeste** à part : version PostgreSQL, version ICU, environnement du marqueur, identifiant source, `schema_migration` (version + somme), **comptes de lignes et empreintes ordonnées par clé primaire de chaque table**,
   état d'activation des déclencheurs utilisateur (`pg_trigger.tgenabled`), empreinte de catalogue (définitions, ACL). Le manifeste est chiffré et conservé avec le dump.
3. Rôles : script idempotent des rôles `axel_*` (dérivé du bloc de `M01_foundation.up.sql:9-35`), sans mot de passe ni secret.

**À la restauration** (cible : cluster vide, propriétaire du schéma disponible) :
1. Vérifier version majeure, collation `und-x-icu`, extension `btree_gist` ou mode de repli, rôles.
2. Créer la base, restaurer le **schéma** (pré-données), puis exécuter, en tant que `axel_owner`, `ALTER TABLE … DISABLE TRIGGER USER` sur les tables du schéma `axel` (liste tirée du catalogue, non codée en dur).
3. Charger les données en une transaction par table ordonnée par dépendance de clé étrangère, **sans** exclusion de contraintes de clé étrangère ; charger ensuite les contraintes, index et séquences (post-données).
4. `ALTER TABLE … ENABLE TRIGGER USER` partout ; **requête de preuve** : aucune ligne de `pg_trigger` utilisateur du schéma `axel` avec `tgenabled <> 'O'`.
5. Comparer comptes et empreintes de tables au manifeste ; comparer l'empreinte de catalogue ; exécuter `migrate.sh verify` (fonctionne avant le re-lien).
6. `migrate.sh rebind …` (O1) : écrit le marqueur lié au nouveau cluster et l'historique. **Seulement alors** `up` redevient possible (migrations manquantes éventuelles).
7. Démarrer l'API en lecture seule, vérifier une semaine publiée connue (somme du contenu de la projection), puis ouvrir l'écriture.
8. Consigner durée, écarts, version du manifeste ; détruire les copies temporaires.

**Exigence supplémentaire** : `verify` étendu au contrôle « aucun déclencheur utilisateur désactivé » (petit ajout, utile en exploitation courante : il ferme aussi la faiblesse reconnue de `invariant-coverage.md:180-182`).

[R] **La base restaurée contient des données personnelles réelles** : l'environnement de répétition doit avoir les protections de la production (accès, chiffrement, destruction). L'environnement d'intégration actuel,
prévu pour des données synthétiques (`deployment-baseline.md:80-83`), ne convient pas pour une répétition sur données réelles sans décision explicite.

### 1.8 Scénarios de qualification

Tous sur des données **synthétiques**. Réutiliser le harnais existant : le conteneur PostgreSQL 17 jetable de `run.sh pg17` (`tests/integration/db/lib/common.sh:42-64`) fournit déjà une seconde instance isolée sans port publié ;
le catalogue peut être comparé avec les instantanés existants (`tests/integration/db/lib/catalog.sql`).

| ID | Scénario | Résultat attendu |
|---|---|---|
| QR-1 | Base peuplée à **tous les états** (brouillon, `validated`, `published`, `discarded` ; espaces `open`, `saved`, `discarded`, `expired` ; journal avec `saved`, `applied`, `conflict`, `refused`), sauvegarde logique, restauration **standard** (déclencheurs actifs) | **Échec** documenté (preuve de §1.4, test de non-régression négatif) |
| QR-2 | Même base, procédure §1.7 vers un second cluster **même version majeure** | Succès ; manifeste égal ; catalogue égal ; aucun déclencheur désactivé ; `up M99` refusé avant `rebind`, accepté après |
| QR-3 | Idem vers une **autre majeure** (16 → 17, puis 17 → 18 si disponible) | Succès ; avertissements ICU examinés ; `REINDEX` documenté ; suite fonctionnelle rejouée |
| QR-4 | Restauration **physique** (copie du répertoire de données d'un conteneur arrêté, ou `pg_basebackup`) vers un second conteneur | Identifiant conservé ; `up` accepté sans `rebind` ; suites fonctionnelles passent |
| QR-5 | **Négatifs** : manifeste altéré (une ligne en moins) → échec d'empreinte ; déclencheur laissé désactivé → refus de `rebind` ; `rebind` sur marqueur `local_test` → refus ; mauvais ancien identifiant → refus ; `schema_migration` falsifiée → refus ; restauration partielle → refus | Aucun marqueur modifié dans les cas refusés (même assertion que `runner.sh`, `refused()`) |
| QR-6 | **Sans superutilisateur** : exécuter §1.7 avec un propriétaire sans attribut superutilisateur sur une cible où `pg_control_system()` n'est pas exécutable | Documenter l'échec de O2 ; valider O3 (K-2) une fois implémenté |
| QR-7 | **Cohérence applicative** : API démarrée sur la base restaurée, lecture d'une semaine publiée, **un Save** réussi, concurrence entre deux Saves | Mêmes résultats que sur la source |
| QR-8 | **Mesure** : durée totale, taille du dump, taille du manifeste, nombre d'étapes manuelles | Alimenter le RTO de A01 §10 |
| QR-9 | **Cible gérée** (quand choisie) : exécuter `backend/checks/hosting.sql` (`checks/hosting.sql:1-6`), amorçage spécifique, QR-2 sur le fournisseur | Résultat de la porte G1 |

### 1.9 Fonctionnement sans superutilisateur

| Opération | Superutilisateur ? | Remarque |
|---|---|---|
| Créer les rôles `axel_*` | Non, `CREATEROLE` | `M01…:16` déclare `NOSUPERUSER … NOBYPASSRLS` |
| `GRANT axel_owner TO current_user` | Non | Contrôle `pg_has_role(current_user,'axel_owner','SET')` (`M01…:30`), cohérent avec PostgreSQL ≥ 16 [H] |
| `CREATE EXTENSION btree_gist` | Non si l'extension est « de confiance » [H : la plupart des extensions de contrib comme `btree_gist` le sont depuis PostgreSQL 13] | Repli par déclencheur sinon (`M01…:48-56`) |
| `pg_control_system()` | **À vérifier** (`checks/hosting.sql:4` ; commentaire du harnais `common.sh:81`) | Si non exécutable : amorçage et `assert_target` échouent (« cannot be verified ») → O3 |
| `pg_dump` | Non | Lecture sur les schémas ; le rôle de sauvegarde doit lire `axel_migration` (aujourd'hui seul `axel_owner` y a accès, `M01…:64-65`) |
| `pg_restore --disable-triggers` | Oui | Remplacé par `DISABLE TRIGGER USER` du propriétaire |
| `session_replication_role` | Oui, ou droit `SET` sur le paramètre accordé [H : possible depuis PostgreSQL 15] | Non nécessaire avec la voie §1.7 |
| `PGOPTIONS=--axel.period_guard=…` | Non | **Les options de démarrage peuvent être refusées par un pooleur en mode transaction** [H] ; utiliser une connexion directe pour les migrations (`identity-rollout.md:19`) |
| Exécution de l'API | Non | Rôle de connexion membre de `axel_app` (jamais propriétaire, `invariant-coverage.md:181`) |

### 1.10 Corrections à A01 (A01 inchangé)

- A01 §4 (exploitation) faisait de la sauvegarde logique quotidienne la sauvegarde principale : **à inverser** (K-3).
- A01 proposait d'exécuter `migrate.sh verify` lors de l'exercice : exact (la commande fonctionne sur une base restaurée) mais **insuffisant** : la preuve de restauration doit inclure §1.7 étapes 4 et 5.
- A01 décrivait T-17 comme « re-lier le marqueur » : **incomplet** (§1.4).

## 2. Priorité 2 — Architecture minimale : A-min contre D

### 2.1 Recompte des composants (A01 trop optimiste)

| | A-min (A01 : « 3 conteneurs ») | D (A01 : « 0 à 1 hôte ») |
|---|---|---|
| Services exploités | Proxy TLS, API, PostgreSQL, **composant d'authentification** (4) | API (fonction ou conteneur), plan de données (PostgreSQL + authentification), Cloudflare (statique) |
| Tâches d'hôte | Mises à jour système, sauvegardes, journaux, disque, pare-feu, accès d'administration | **Exécuteur de la copie hors fournisseur** (tâche planifiée : où ?), stockage chiffré hors fournisseur |
| Dépendances externes | DNS, courrier transactionnel, sonde externe, stockage hors hôte (sauvegardes), hébergeur de l'hôte | DNS, courrier transactionnel, sonde externe, fournisseur de données, Cloudflare, fournisseur du code/CI, stockage hors fournisseur |
| Points de défaillance uniques | L'hôte (et son propriétaire) | Le fournisseur de données (contractuel), l'exécuteur de la copie |

**Conclusion** : le nombre d'éléments qui peuvent tomber en panne est du même ordre ; la différence est **qui** les maintient (soi-même contre un tiers) et **quel savoir-faire** est requis.

### 2.2 Estimations révisées (jours-personne et heures) [H]

*Méthode* : tâche × fréquence × durée, avec les bornes basse/haute ; **non mesuré**. Hors développement applicatif et hors soutien aux utilisateurs (traité à part).

**Installation initiale (une fois)**

| Tâche | A-min | D |
|---|---:|---:|
| Compte, organisation, région, facturation, accès | 1–2 h (hôte/DNS) | 2–4 h |
| Hôte : installation, durcissement, accès, mises à jour automatiques | 4–8 h | — |
| PostgreSQL épinglé, rôles, amorçage | 3–6 h | 8–16 h (**amorçage spécifique au fournisseur**, K-2) |
| Authentification (composant, courrier, redirections, MFA) | 6–12 h (composant autonome) | 4–8 h |
| Proxy TLS, DNS, Cloudflare (statique) | 4–8 h | 3–6 h |
| Sauvegarde principale + copie hors site + signal de vie | 8–14 h | 6–12 h (copie hors fournisseur) |
| Supervision, alertes, canal | 3–5 h | 3–5 h |
| Déploiement scripté et retour arrière | 6–10 h | 6–10 h |
| Exercice de restauration + runbooks (**incluant T-17**) | 12–24 h | 12–24 h |
| **Total** | **≈ 47–89 h** | **≈ 44–85 h** |

→ L'installation initiale est **comparable**. Le gain de D n'est pas à l'installation.

**Exploitation courante (par mois, en régime)**

| Tâche | A-min | D |
|---|---:|---:|
| Mises à jour système, images, PostgreSQL mineures | 1,5–3 | 0–0,5 |
| Mises à niveau majeures (amorti sur 24–36 mois) | 0,3–0,7 | 0,1–0,3 |
| Dépendances de l'API et correctifs de sécurité | 1–2 | 1–2 |
| Tri des alertes, contrôle des sauvegardes | 0,5–1 | 0,5–1 |
| Exercice de restauration trimestriel (amorti) | 1–2 | 1–2 |
| Gestion des comptes d'administration, rotation des secrets (amorti) | 0,5–1 | 0,5–1 |
| Revue de coût et de console (fournisseurs) | 0,2 | 0,5 |
| Entretien des runbooks | 0,5–1 | 0,5–1 |
| **Total** | **≈ 5,5–11** | **≈ 4–8,5** |

→ Les estimations d'A01 (A-min 4–8 ; D 2–5) étaient trop basses de **1 à 3 heures par mois** (exercice de restauration, entretien documentaire, dépendances). L'écart relatif devient **≈ 1,3 fois** par mois, **≈ 1,5 fois** incidents compris.
Le soutien aux utilisateurs (invitations, mots de passe, questions) s'ajoute dans les deux cas : **2 à 6 h/mois** selon l'adoption [H], indépendamment du scénario.

**Incidents (par an)** [H]

| | A-min | D |
|---|---|---|
| Mineurs (alerte, redémarrage, correction simple) | 4–8 × 1–3 h | 3–6 × 1–2 h |
| Majeurs (disque plein, mise à niveau échouée, perte de l'hôte, fuite d'identifiants, migration défectueuse) | 1–2 × 8–24 h | 0,5–1 × 4–12 h (dont attente du fournisseur) |
| Part nécessitant un savoir-faire système (« root ») | **Élevée** (≈ 70 %) | **Faible** (≈ 20 %) |

→ **Le discriminant est la part des incidents qui exige une personne compétente en administration système**, et non le total d'heures. D la réduit nettement ; A-min ne la réduit pas.

### 2.3 L'authentification est le vrai discriminant, pas PostgreSQL

| Option d'authentification | Composants | Charge de code | Risque | Convient à |
|---|---|---|---|---|
| Authentification du plan géré (D) | 0 à exploiter | Faible | Dépendance du fournisseur ; export des comptes à vérifier | D |
| Composant d'authentification **autonome** (conteneur) | +1 conteneur, schéma dédié, courrier | Faible à moyenne | Mises à jour, configuration subtile | A-min |
| Fournisseur d'identité externe (service OIDC) | 0 à exploiter ; coût par utilisateur [H] | Faible | Coût et dépendance ; adapté au personnel plus qu'aux familles | A-min ou D, personnel seulement |
| Authentification **dans l'API** (codes à usage unique) | 0 | **Moyenne à élevée**, code sensible (limitation de débit, jetons, rejeu, courrier) | Erreur de sécurité écrite par une petite équipe | **À éviter** |
| Proxy d'authentification devant le démonstrateur (existant) | Un fournisseur d'identité exploité par un des mainteneurs (le README du Planner référence une déconnexion de ce type : `apps/planner/mocks/planner-dataset/README.md:217`) | — | Personne-dépendant ; ne sert pas aux familles | Pont de P0 seulement |

[REC] **Découpler le choix d'authentification du choix d'hébergement de PostgreSQL**, grâce à `external_identity` (`M02_identity.up.sql:64`) : le même schéma sert les deux ; le moindre changement de fournisseur
d'identité (migrer des comptes) est un coût de **P2** (familles), pas de **P1** (personnel). Pour P1, un fournisseur d'identité réduit au personnel (≤ 15 comptes) est suffisant et réversible.

### 2.4 « A-min » : deux variantes aux risques différents

| Variante | Hôte | Dépendance dominante | Observation |
|---|---|---|---|
| **A-min-privé** | Machine d'un mainteneur ou de l'association (comme l'intégration actuelle) | **Une personne** et son réseau (R-07) | Le moins cher ; le plus fragile ; propriété de l'hôte à clarifier (`README.md:52` : « infrastructure du club ») |
| **A-min-IaaS** | Machine virtuelle louée, compte détenu par l'association | Contrat d'hébergeur (comme D) | Plus coûteux ; **mêmes dépendances contractuelles que D mais davantage d'administration** : dominée par D si G1 passe |

[REC] Si G1 échoue **et** que l'association veut garder la maîtrise : A-min-IaaS (pas A-min-privé). A-min-privé reste acceptable pour P0 et la répétition de restauration (données synthétiques).

### 2.5 Règle de décision et essai comparatif

1. **G1 négative → A-min-IaaS** (ou A-min-privé temporairement avec échéance).
2. **G1 positive, et un second administrateur capable d'administrer un système existe avant P1 → les deux sont admissibles** ; départager sur la préférence du club (coût ou maîtrise).
3. **G1 positive, aucun second administrateur système → D.**

**Essai proposé (K-4)**, **avant** de fixer P1 : déployer **la même API** deux fois sur données synthétiques — A-min (l'hôte d'intégration actuel) et D (projet géré d'essai) — et mesurer : temps d'amorçage, résultat de `hosting.sql`, QR-2 et
QR-8 (durée de restauration), latence de lecture (p95), nombre de gestes d'exploitation. Coût : 8 à 15 jours-personne [H], en grande partie réutilisable en T0. Sans cet essai, ni A01 ni A02 ne peuvent trancher sur des faits.

### 2.6 Une API portable sans imposer prématurément un langage ou un cadriciel

**Propriétés exigées** (le critère de portabilité) :

1. **Contrat HTTP d'abord** : routes, schémas JSON, erreurs (401, 403, 404, 409, 422, 429, 503), version `contract`, `If-Match`. Le contrat du Planner (`contract.js:18` ; `server.mjs:136-170`) en est le point de départ.
2. **Cœur sans entrée-sortie** : fonctions `(état, commande) → résultat` pour les règles, sans accès réseau, fichier ni horloge globale. L'horloge, les identifiants, la base et la vérification de jeton sont des **ports** passés en argument.
3. **Un seul port base de données** : `tx(fn)` avec reprise sur 40001/40P01 (`invariant-coverage.md:176-178`), mode d'isolation imposé (READ COMMITTED ou SERIALIZABLE, jamais REPEATABLE READ, `M01…:89-102`).
4. **Adaptateur mince** : une fonction `(Request) → Response` (API web standard), adaptée à Node par un petit pont, à une fonction managée ou à une autre plate-forme. Aucune route ne dépend d'un objet propre à une plate-forme.

**Langage** :

| Option | Pour | Contre | Position |
|---|---|---|---|
| **JavaScript ESM sans cadriciel** (comme le reste du dépôt), types par commentaires de documentation | Réutilise sans conversion `contract.js`, la logique du moteur et l'importer ; aucune étape de construction ; mêmes tests (`node --test`) ; Node 24 déjà épinglé | Typage statique absent sauf outil | **Défaut** |
| TypeScript avec retrait des types par l'exécution | Types ; peu d'outillage | Dépend de la prise en charge par la version de Node [H : à vérifier pour 24.24] ; frontières avec le JS existant | Acceptable si décidé après T0 |
| TypeScript avec construction | Types complets | Étape de construction, dépendance, divergences d'exécution | **À éviter en P1** |
| Autre langage | — | Perd la réutilisation du code du Planner et de l'importer | Non justifié |

**Cadriciel** : huit à douze routes ne justifient pas un cadriciel ; une table de routage suffit. Dépendance **unique** inévitable : un pilote PostgreSQL (Node n'en fournit pas). Critères de choix du pilote :
transactions explicites, désactivation des instructions préparées pour un pooleur en mode transaction [H], fonctionnement sur Node et sur l'exécution de la fonction managée visée. [Q] Choix du pilote : à trancher à T0.

**Piège de portabilité à tester tôt** [R] : une fonction managée peut limiter la durée, la mémoire ou le nombre de connexions ; **un Save transactionnel avec verrous ordonnés** doit être validé dès T0b sur la cible managée (QR-9).

### 2.7 Composants réellement indispensables à une première version opérationnelle (P1, personnel)

| Composant | Statut P1 | Justification |
|---|---|---|
| PostgreSQL (version épinglée) + schéma M01–M11 | **Indispensable** | Déjà qualifié |
| API (gestionnaire portable, un déployable) | **Indispensable** | Seule couche d'autorisation et de commandes (J1) |
| Vérification d'identité (une seule méthode) pour ≤ 15 comptes | **Indispensable** | Aucun accès individuel sans cela (`planner README:185-187`) |
| Planner (statique) | **Indispensable** | Existant |
| Point d'entrée TLS public unique | **Indispensable** | `deployment-baseline.md:54` |
| Sauvegarde **physique** + copie logique hors site + signal de vie | **Indispensable** | R-06 |
| Exercice de restauration réussi (QR-2/QR-4) | **Indispensable** | Condition de données réelles |
| Sonde externe + alerte publication/sauvegarde | **Indispensable** | `ideas/observability.md:14` |
| Déploiement scripté, retour arrière applicatif | **Indispensable** | A01 §3 |
| Courrier transactionnel (codes de connexion) | **Indispensable** si connexion par courrier | Dépendance externe unique |
| Importer (adaptateur Planner + noyau) | **Indispensable une fois** | Bascule |
| Glisse, ICS, notifications | Différé (P2/P3) | A01 §12 |
| Studio, Realtime, Storage, API de données, passerelle, pooleur | **Non requis** | Aucun usage dans le dépôt ; surface d'attaque |
| Journalisation centralisée, tableaux de bord, cache, file d'attente | Non requis | Volumes (A01 scénarios §5) |
| Environnement de préproduction permanent | Non requis | La base jetable et la **répétition de restauration** tiennent lieu de préproduction |

## 3. Priorité 3 — Première tranche verticale

**Objectif** : la plus petite chaîne fonctionnelle qui relie **le Planner existant** à **PostgreSQL via un backend**, avec autorisation et transactions réelles, sans réécrire le Planner.

### 3.1 Ce que le Planner fournit déjà (réutilisable sans réécriture) [F]

| Actif | Référence | Usage dans la tranche |
|---|---|---|
| Couture réseau unique côté navigateur | `loader.js` (27 lignes) | Remplacer la source du jeton ; ajouter `If-Match` |
| Contrat de lecture : `GET /api/weeks`, `/api/weeks/<code>`, `/api/resources` ; en-tête `contract = 'axel-planner-preview-3'` | `server.mjs:162-170` ; `contract.js:18` | Le backend **sert le même contrat** |
| Contrat d'écriture : `POST /api/edit {action, currentWeek, id, fields}` et `POST /api/save {action:'save', currentWeek}` | `server.mjs:139-160` | Idem ; première action : `update` |
| Vocabulaire de commandes (`create, update, duplicate, cancel, restore, merge, split, createWeek, createTemplate, deleteTemplate`) et sémantique **Apply / Save** (mémoire, puis fichier) | `working.mjs:314` (`apply`), `:372` (`week`), `:384` (`save`) | Correspond au modèle **espace de travail + Save** du schéma (`M09…:23-76`) |
| Validation de contrat de la source | `contract.js` (`normalizeSource`, `toWeekPayload`, `toIndex`) | Oracle de test, et sert à construire les charges utiles |
| Jeu synthétique et fixtures | `synthetic.mjs`, `backend/importer/tests/fixtures/*.json` | Données de la tranche |
| Oracle V1 (projection du plan = vue du Planner) | `backend/importer/src/project.mjs` | Base du test d'équivalence de charge utile |
| Identifiants stables des lignes de travail (UUID) | `working.mjs:validate` (`UUID`) ; `legacy_identifier` (`M03…:100-130`) | Identifiants d'activité conservés |
| Importer : plan relationnel déterministe | `transform.mjs` (`buildPlan`) | Source du chargement initial |

### 3.2 Ce qui manque (à construire) [F]

1. **Écriture du plan en base** (« apply » de l'importer) : n'existe pas (`backend/importer/README.md:7-8`). Nécessaire pour avoir des données dans la base. **C'est le premier composant de la tranche.**
2. **API** : routage, vérification d'identité, évaluation des octrois, transactions, ports (§2.6).
3. **Matrice de permissions minimale de test** (`role_permission` est vide : `M08…:1-6`) : lecture, édition de brouillon ; **fixture de test**, non décision métier B-2.
4. **Construction des charges utiles depuis la base** : la projection existante (`week_projection`, `M10…:83-121`) ne porte ni références, ni blocs/alternatives, ni totaux source ; il faut les compléter (références, `source_week_summary`).
5. **Concurrence** : ETag de révision (`planning_revision.version`, guard `M05…:121-130`) ; le contrat actuel n'a aucun champ de version.

### 3.3 Découpage

**T0a — lecture (relie le Planner en lecture seule à PostgreSQL)**

| # | Contenu | Réutilise | Nouveau |
|---|---|---|---|
| 1 | Application du plan synthétique dans une base jetable (`axel_import`) : `source_file`, `import_batch`, extraction, planification initiale, `legacy_identifier` | `buildPlan`, `buildArchival` | Écrivain SQL ordonné par dépendances (résolution des clés naturelles en UUID) |
| 2 | `GET /api/weeks`, `/api/weeks/<code>`, `/api/resources` depuis la base, mode lecture seule | Contrat | Requêtes + assemblage des charges utiles |
| 3 | Authentification par jeton ; autorisation `planning.read` relue en base à chaque requête | Schéma M08 | Vérification de jeton, évaluation des octrois |
| 4 | Planner : `loader.js` utilise le jeton ; erreurs 401/403 gérées par le code existant (`app.js:30-60`) | Interface | Quelques lignes |
| 5 | **Test d'équivalence** : le même jeu synthétique servi par le démonstrateur et par le backend produit des charges utiles égales (modulo identifiants convenus) ; la CI exécute l'importer V1 sur la base | Oracle V1 | Test de contrat |
| 6 | Test négatif d'autorisation : sans jeton, jeton invalide, compte sans octroi, octroi révoqué, octroi sur une autre section | Suite 02/08 | Tests API |
| 7 | Déploiement répétable sur l'environnement d'essai (A-min ou D, K-4) | — | Script |

**T0b — une écriture : déplacer une activité (action `update` limitée à `day`, `span`, `resource`)**

| # | Contenu | Remarque |
|---|---|---|
| 1 | `POST /api/edit {action:'update', id, fields}` : en une transaction, verrouiller la révision de brouillon, vérifier `If-Match` (version de révision), valider (types, bornes 0–1440, ressource de la section), écrire `activity_version` (`row_version + 1`) et `planning_revision.version + 1`, enregistrer le journal (§3.4) | Les gardes de la base refusent les états illicites (I-06, I-31) |
| 2 | Réponse : la semaine recalculée (le contrat renvoie déjà le paquet complet, `server.mjs:159`) avec `dirty = false` | Pas de modification de l'interface |
| 3 | `POST /api/save` : sans objet en T0b (déjà persisté) ; renvoie la semaine | À documenter dans le contrat |
| 4 | Concurrence : deux déplacements concurrents sur la même version → l'un reçoit **409** ; l'interface existante affiche « Change refused » | Ajouter un message dédié (petite modification d'interface) |
| 5 | Autorisation : `planning.edit_draft` ; un lecteur reçoit 403 ; aucun octroi sur la semaine → 404 | Tests négatifs |
| 6 | Idempotence : identifiant de tentative (`save_attempt_id`) fourni par le client ; un rejeu renvoie le même résultat (`save_attempt_outcome`, `M09…:334-345`) | Contrat : champ ou en-tête `Idempotency-Key` |
| 7 | Test différentiel : mêmes séquences de déplacements passées au moteur du Planner (oracle) et au backend → mêmes semaines | Évite une quatrième implémentation non contrôlée |
| 8 | **Preuve de restauration** de la base de la tranche (QR-2) | Lie T0 à T-17 |

### 3.4 Transactions, validations, journal — point à arbitrer (J5)

Le schéma ne permet d'écrire une ligne `command_log` « applied » qu'avec un espace de travail, une commande, un résultat `saved` et un espace clos par la même tentative
(`M09…:93-97, 291-327`). Deux conceptions pour T0b :

| Variante | Principe | Avantage | Inconvénient |
|---|---|---|---|
| **B1 — « enregistrement immédiat »** | Dans **une seule transaction** : ouvrir un espace, ajouter la commande, écrire la modification, enregistrer l'issue `saved` et clore l'espace | Simple, pas de rejeu ; `dirty` toujours faux | Perd le « non enregistré » du démonstrateur ; ≈ 4 écritures de journal par modification ; **la compatibilité avec les contraintes différées (même transaction) n'est pas vérifiée ici** [Q] |
| **B2 — Apply puis Save** (sémantique du démonstrateur et du schéma) | `/api/edit` ajoute une commande à l'espace ouvert ; la réponse est la semaine **rejouée** (état + commandes en attente) ; `/api/save` applique tout en une transaction | Fidèle à l'interface et au modèle (I-34, I-64, X-06) | Exige un **moteur de rejeu** déterministe (identifiants générés fournis, `working.mjs` utilise `randomUUID()` à l'intérieur) et des tests lourds |

[REC] **B1 pour T0b**, B2 comme tranche T1 (création, duplication, fusion, scission, semaines et modèles, qui exigent des identifiants générés, I-70). La décision relève de J5 (arbitrage DB/ARCH).

### 3.5 Moteur de règles : réutiliser sans réécrire

`openWorking` (`working.mjs:47-399`) mêle règles (validation, matérialisation, fusion, scission, copie) et persistance par fichier, dans une seule fermeture.

| Option | Principe | Avantages | Coûts et risques |
|---|---|---|---|
| **E1** — Extraire un moteur pur `createWorkingEngine(document)` ; `openWorking` devient un adaptateur de fichier | Une seule source des règles, utilisée par le démonstrateur, l'importer et le backend | Pas de quatrième implémentation (R-02) ; différentiel gratuit | Modifie `working.mjs` → **l'empreinte épinglée par l'importer change** (`constants.mjs:14-18`) : mise à jour de l'épinglage et requalification dans la même demande de fusion ; extraction ≈ 1 à 3 jours [H] ; **le moteur reconstruit le document complet** (`DB → document → moteur`), acceptable aux volumes visés |
| **E2** — Réimplémenter dans le backend uniquement `update` | Plus petit pas | Aucun changement du Planner | Divergence future ; il faudra E1 dès T1 |
| **E3** — Réimplémenter toutes les règles dans le backend | — | Indépendance | **Quatrième implémentation** ; rejeté |

[REC] **E2 pour T0b** (seule action `update`, validation de ≈ 40 lignes), protégée par le **test différentiel** contre le moteur existant ; **E1 avant T1**. Décision d'arbitrage K-5.

### 3.6 Tests nécessaires (synthèse)

| Catégorie | Contenu minimal |
|---|---|
| Contrat | Équivalence des charges utiles (T0a), schémas des erreurs, version de contrat |
| Autorisation | Absence/invalidité de jeton, absence d'octroi, révocation à la requête suivante, octroi d'une autre section, identifiant direct modifié (F1) |
| Transactions | Deux écritures concurrentes (409), rejeu idempotent, échec au milieu (rien d'écrit), reprise sur 40001/40P01 |
| Validations | Bornes de temps, ressource d'une autre organisation, activité annulée, état de révision non brouillon, liste de participants |
| Base | Suites existantes inchangées ; `axel_app` sans droit sur la table des marqueurs (suite 08) |
| Disponibilité partielle | Base indisponible → 503 et message de l'interface ; jeton expiré |
| Restauration | QR-2 sur la base de la tranche |
| Confidentialité | Aucun nom de famille ni identifiant interne dans les réponses de lecture (même propriété que `planner README:267-278,477-480`) ; journaux sans données personnelles |

### 3.7 Estimation [H] (jours-personne, large ; à recalibrer après T0a)

| Étape | Estimation |
|---|---:|
| T0a (1 à 7) | 11–18 |
| T0b (1 à 8) | 9–14 |
| Essai comparatif A-min/D (K-4), en grande partie recouvrant T0a/T0b | +4–8 |
| T1 (B2, moteur E1, création/duplication/fusion/scission) | 15–30 |

Le total T0a + T0b se situe donc à **≈ 20–32 jours-personne** ; il sert de premier étalonnage pour R-08 (A01).

## 4. Priorité 4 — Importations récurrentes

### 4.1 Trois familles à distinguer [F pour l'existant, H pour le futur]

| Famille | Fréquence | Source | Acteur | Cible | État |
|---|---|---|---|---|---|
| **Migration initiale / bascule** (`initial`, `shadow_refresh`, `final`) | Une fois, avec répétitions jusqu'à la bascule | Deux fichiers privés du démonstrateur | Administrateur technique | Toute la couche de planification initiale | Essai à blanc qualifié ; **pas d'écriture** |
| **Référentiels récurrents** (`reference_update` : patineurs, entraîneurs, groupes, inscriptions, disponibilités) | Hebdomadaire à saisonnière [H] | Exports de Cogito-Sport ou équivalent (fichiers) | Administrateur du club | Tables de référence et `legacy_identifier` | Prévu par le schéma (`M04_import.up.sql:37,52` : `purpose`, rôles de fichier `reference_list`, `registrations`, `availability`) ; **non implémenté** |
| **Recoupements** (`schedule_crosscheck`, `archive`) | Ponctuelle | Planning existant (Glisse v1/Visual Planning) | Planificateur | Comparaison seule, sans écriture dans le plan | Rôle de fichier prévu ; non implémenté |

Exigences **spécifiques aux importations récurrentes**, absentes de la bascule : **idempotence** et mise à jour par identifiant externe (`legacy_identifier(id_kind, namespace, legacy_value)`, `M03…:100-130`), **jamais par nom** (Q04) ; règles de **source de vérité** par champ ; **file de revue** humaine
avant application (le patron « essai à blanc puis application » le permet, I-46) ; rapport de différences ; **retrait** (une personne qui disparaît de l'export) ; confidentialité des fichiers ; déclenchement manuel au début.

### 4.2 Anatomie de l'importer actuel [F]

Environ 2 260 lignes de source (`backend/importer/src/` + `cli.mjs`), mesurées par `wc -l` :

| Bloc | Fichiers | Lignes | Nature |
|---|---|---:|---|
| **Noyau générique** | `files.mjs` (lecture privée, création exclusive, étape temporaire), `json.mjs` (analyse stricte, forme canonique, SHA-256), `errors.mjs`, `report.mjs`, `archival.mjs`, `cli.mjs`, structure de `run.mjs` (étapes, signaux, rapport, `verify`) | ≈ 700 | Réutilisable pour toute source de fichier |
| **Contrôle contre le schéma, sans base** | `storage.mjs` | 269 | Principe réutilisable (« second filet » avant écriture) ; règles propres au schéma actuel |
| **Adaptateur propre au format Planner** | `planner.mjs`, `project.mjs`, `transform.mjs`, `shape.mjs`, `precheck.mjs`, `reconcile.mjs`, `diagnostic.mjs` | ≈ 1 280 | Dépend de `contract.js`/`adapter.js`/`working.mjs` épinglés |

Caractéristiques de conception à conserver [F] : (a) **hors ligne par construction** (aucun pilote ni réseau ; un test noyau interdit les sockets, `tests/tools/deny-network.py`, `isolation.test.mjs`) ; (b) **liaison par empreinte** entre
l'acceptation et l'application future (`ACCEPTANCE_FORMAT`, `binding`, `run.mjs:139-157`) ; (c) refus par défaut, aucune valeur dans les messages ; (d) archivage des octets lus (`source_file`, I-48/I-59).

### 4.3 Challenge de la recommandation « retirer l'importer après bascule » (A01 §3.5)

| Argument pour conserver | Appréciation |
|---|---|
| Le plan et l'oracle V1–V6 servent de **régression de la projection** du backend (contrat d'équivalence) | **Fort** : c'est le meilleur oracle du dépôt ; le conserver tant que le contrat Planner/Glisse évolue |
| Répétitions (`shadow_refresh`) et reprise si la bascule est annulée | **Fort** jusqu'à la bascule, puis période de rétention |
| Importations récurrentes : même squelette, même archivage, même discipline | **Fort** (noyau) |
| Les fichiers d'origine doivent rester vérifiables (preuve d'intégrité de l'archive) | Moyen |

| Argument pour retirer | Appréciation |
|---|---|
| L'épinglage par empreinte gèle `contract.js`, `adapter.js` et `working.mjs` (toute évolution = requalification, `QUALIFICATION.md:16,26-27`) | **Fort** : coût réel de maintenance |
| Code mort après bascule ; surface de lecture de fichiers privés | Moyen |
| Les importations futures concernent d'autres formats | Fort **pour l'adaptateur**, non pour le noyau |

**Conclusion [REC] (K-6)** : *scinder, non retirer*.
1. Extraire le **noyau** (`files`, `json`, `errors`, `report`, `archival`, étapes de `run`) en un module d'importation générique, **sans épinglage** de modules du Planner.
2. Garder l'**adaptateur Planner** gelé jusqu'à la bascule finale **plus une période de rétention** (A01 : « essai de reprise »), puis l'étiqueter dans l'historique et le retirer de la CI.
3. **Séparer les confiances** : l'**essai à blanc** reste hors ligne et sans pilote ; l'**application** est un composant distinct (rôle `axel_import`, seul lecteur de `source_file.content`, `M10…:245-252`), qui **refuse tout plan dont l'empreinte d'acceptation ne correspond pas** au rapport accepté. Ce patron « artefact accepté, puis application liée » s'applique à toutes les importations.
4. Ne **pas** étendre l'adaptateur Planner pour d'autres sources : écrire un adaptateur par source (`cogito-csv`, …) sur le noyau.

### 4.4 Où s'exécutent les importations récurrentes

| Option | Description | Évaluation |
|---|---|---|
| **Poste de l'administrateur** (CLI) | Essai à blanc local sur fichiers privés ; application par une connexion à la base | Acceptable pour la bascule (rare) ; **donne des identifiants de base à un poste** : à limiter (identifiants de courte durée, rôle `axel_import` seul) |
| **Point d'accès de l'API** `POST /imports` | Le plan accepté et les fichiers archivés sont transmis à l'API (`import.run`) ; l'API vérifie l'empreinte et applique | **Cible pour P3** : pas d'identifiant de base sur les postes ; limites de taille de la plateforme (16 Mo par fichier, `constants.mjs`) à vérifier |
| **Tâche planifiée sur l'hôte** | Dépôt automatique d'un export | Reportée : suppose une API de la source (non supposée disponible, A01 §9) |

### 4.5 Ce que cela change dans la trajectoire (rappel pour A01 §12)

- P1 : noyau + adaptateur Planner + **application** minimale (sert aussi à T0a).
- P2 : retrait de l'adaptateur Planner **après** période de rétention ; conservation du noyau.
- P3 : adaptateur `reference_update` (Cogito, après Q13/Q04 résolus) ; file de revue.

## 5. Arbitrages proposés (K) et risques

### 5.1 Propositions d'arbitrage

| ID | Proposition | Lié à | Décideur | Délai |
|---|---|---|---|---|
| **K-1** | Concevoir et qualifier `rebind` (O1) avec historique en ajout seul, conditions de §1.6, `verify` étendu aux déclencheurs désactivés | J7, T-17 | DB + ARCH | Avant la première donnée réelle |
| **K-2** | Étudier O3 (identifiant d'installation épinglé) **si et seulement si** D est retenu ; sinon conserver l'identifiant du cluster | J3, J4 | DB + ARCH | Avec G1 |
| **K-3** | Inverser la priorité des sauvegardes : **physique principale**, logique en secours/sortie, restauration logique qualifiée selon §1.7 | J7, A01 §4 | ARCH + exploitation | Avant P1 |
| **K-4** | Essai comparatif A-min / D avec la même API sur données synthétiques (§2.5) | G1 | ARCH + club | Avant de fixer P1 |
| **K-5** | T0b : E2 (réimplémenter `update`) + test différentiel ; E1 (extraction du moteur) avant T1 ; **mise à jour coordonnée de l'épinglage de l'importer** | J5 | ARCH + DB | À T0b/T1 |
| **K-6** | Importer : scinder noyau / adaptateur ; application distincte liée par empreinte ; adaptateur Planner retiré après rétention | A01 §3.5 | ARCH | P1–P2 |
| **K-7** | Variante B1 (enregistrement immédiat dans une transaction) pour T0b ; B2 pour T1 ; confirmer la compatibilité avec les contraintes différées | J5, J9 | DB | Avant T0b |
| **K-8** | Documenter explicitement que la restauration logique **désactive** temporairement les gardes de déclencheurs, par le propriétaire seul, avec preuve de réactivation | J7 | DB + ARCH | Avec K-1 |

Ordre de priorité conjoint DB/ARCH inchangé par rapport à A01 (J7 > J3 > J1 > J2 > J5), avec **K-1/K-3/K-8 intégrés à J7**.

### 5.2 Risques (nouveaux ou précisés)

| ID | Risque | Gravité | Atténuation |
|---|---|---|---|
| R-11 | Restauration logique impossible avec gardes actives dès qu'il existe un état non initial (§1.4) | **Critique** | K-3, K-8, QR-1/QR-2 |
| R-12 | Un `rebind` mal conçu devient un contournement permanent | Élevée | Conditions strictes, historique, qualification négative QR-5 |
| R-13 | Dépendance à `pg_control_system()` sur une cible gérée | Moyenne | `hosting.sql`, K-2 |
| R-14 | Estimations de charge toujours sous-estimées | Moyenne | Recalibrage après T0a, K-4 |
| R-15 | Extraction du moteur (E1) casse l'épinglage et bloque la CI | Moyenne | Même demande de fusion : extraction, nouvelle empreinte, requalification |
| R-16 | Répétition de restauration sur données réelles dans un environnement insuffisamment protégé | Élevée | Environnement de répétition de niveau production |
| R-17 | Bascule via le poste d'un administrateur : identifiants de base sur un poste | Moyenne | Identifiants de courte durée, rôle `axel_import`, journal |
| R-18 | La tranche T0b révèle une incompatibilité entre B1 et les contraintes différées | Moyenne | K-7 avant T0b |

## 6. Incertitudes et vérifications nécessaires (non faites)

1. **Comportement exact de PostgreSQL** : conservation de `system_identifier` par chaque type de copie physique ; effet de `pg_upgrade` ; privilège par défaut sur `pg_control_system()` ; extensions « de confiance » ; droit
   `SET` sur `session_replication_role` ; effets sur les contraintes différées d'un chargement par table. Tout est [H] et doit être confirmé dans la documentation de la version cible (PostgreSQL 17.6 d'après `deployment-baseline.md:17`) **avant** de figer K-1/K-2.
2. **Fournisseur géré** : restauration physique ou logique offerte, conservation de l'identifiant, options de démarrage via le pooleur, accès `pg_dump` direct (certaines offres gratuites limitent l'accès direct [H]), amincissement d'une pile auto-hébergée.
3. **Compatibilité de B1** (espace + commande + issue + clôture dans une transaction) avec les contraintes différées de `M09` : lecture des déclencheurs favorable, **aucune exécution** ; à tester (QR/S-1).
4. **Forme exacte des charges utiles** : le paquet d'édition inclut des éléments (blocs, alternatives, totaux source) que la vue `week_projection` ne porte pas ; la fidélité sera établie par le test d'équivalence T0a.
5. **Pinning des versions de Node** : la prise en charge des types par l'exécution dans Node 24.24 est [H].
6. **Aucun test ni build n'a été exécuté** : les affirmations sur « qualifié » reprennent les documents du dépôt.

## 7. Références de code principales

`backend/migrations/bootstrap.sql:11-19,44-59` · `backend/migrations/migrate.sh:40-61,77-89,112-115,136-148` · `backend/migrations/README.md:73-110` ·
`backend/migrations/M01_foundation.up.sql:9-35,37-60` · `M04_import.up.sql:37,52,219-224` · `M05_planning.up.sql:92-135` · `M06_activity.up.sql:270-334` · `M07_template.up.sql:5-10,36` ·
`M09_workspace_audit.up.sql:23-76,93-97,146-203,205-265,268-345` · `M10_views_guards.up.sql:83-121,230-255` · `backend/checks/hosting.sql:1-6` · `backend/docs/identity-rollout.md:19-30` ·
`backend/docs/invariant-coverage.md:66-71,115-186` · `tests/integration/db/runner.sh:120-175` · `tests/integration/db/lib/common.sh:42-107` · `tests/integration/db/suite/08_privileges.sql:99-127` ·
`backend/importer/src/{run,files,json,archival,planner,project,transform,storage,constants}.mjs` · `backend/importer/README.md:7-14,66-110` ·
`apps/planner/mocks/planner-dataset/{server.mjs:112-176,working.mjs:47-399,loader.js,contract.js:18}` · `.github/QUALIFICATION.md:16,26-27`.
