# AXEL-ARCH-A02 — Journal de progression

Référence code : `12f744c` (inchangée). Rapport A01 (publié sur la branche d'échange au commit `fe2135a`, présent dans l'objet Git local) : **non modifié**.
Mandat : P1 restauration/portabilité (T-17), P2 A-min contre D, P3 première tranche verticale, P4 importations récurrentes.
Audit documentaire et statique. Aucun test exécuté, aucune base consultée, aucun service ni source externe consulté. Aucun commit, push, PR ni fusion.

## État final : PARTIAL

| Étape | État |
|---|---|
| Lecture : `bootstrap.sql`, `migrate.sh`, M01 (rôles, extensions), M04 (I-44, tables d'importation), M05 (révision), M06 (versions, gardes), M07 (ICU), M09 (espaces, commandes, journal), M10 (vue, droits), `runner.sh`, `common.sh`, suite 08, `hosting.sql` | fait |
| Lecture : `working.mjs` (moteur de commandes), `server.mjs`, `loader.js`, importer (`run`, `planner`, `archival`, `constants`, début de `transform`, `files`), README importer | fait |
| P1 T-17 : mécanisme, justification, trois situations, options O0–O5, procédure, qualification QR-1…QR-9, contraintes sans superutilisateur | fait (`AXEL-ARCH-A02.md` §1) |
| P2 A-min contre D : recompte, estimations révisées, authentification, variantes d'hôte, règle de décision, API portable, composants indispensables | fait (§2) |
| P3 tranche T0a/T0b : réutilisation, manques, découpage, transactions (B1/B2), moteur (E1/E2/E3), tests, estimation | fait (§3) |
| P4 importations : familles, anatomie de l'importer, challenge du retrait, exécution | fait (§4) |
| Arbitrages K-1…K-8, risques R-11…R-18, incertitudes | fait (§5–6) |
| Passe contradictoire | faite (voir ci-dessous) |
| Contrôle de confidentialité (aucun nom, chemin local, secret) | fait : aucun motif détecté dans A02 |

## Décisions de méthode (réversibles, consignées)

- Livrables écrits à la racine du worktree, non versionnés et non indexés. Rien n'est copié vers `Axel-exchange` (autorisation requise).
- Toutes les affirmations sur le comportement de PostgreSQL ou d'un fournisseur sont marquées **[H]** (aucune source externe autorisée) ; elles sont listées au §6 du rapport.
- Les estimations (heures, jours-personne) sont des bornes d'auditeur, non mesurées ; recalibrage prévu après T0a.
- Le modèle de données n'est analysé qu'aux frontières (marqueur, gardes d'insertion, rôles) pour rester indépendant d'AXEL-DB-A01.

## Découvertes principales (à porter à l'arbitrage DB/ARCH)

1. **Le marqueur d'installation n'est lu que par `migrate.sh` (`up`/`down`) et le harnais** ; l'application ne le lit pas ; `status`/`verify` fonctionnent après une restauration ; `down` est de toute façon refusé sur `hosted`.
2. **Les gardes d'insertion** (`M05:99-101`, `M06:297-301`, `M09:153-156,240-243,285-327`) **empêchent une restauration logique avec déclencheurs actifs** dès qu'il existe un état non initial. Ce second obstacle de T-17 n'était pas identifié dans A01.
3. **Les sauvegardes physiques** conservent l'identifiant et évitent le problème ; la copie logique devient la voie de sortie, à qualifier (procédure §1.7, scénarios QR-1…QR-9).
4. **Les estimations de maintenance d'A01 étaient trop basses** de 1 à 3 h/mois ; l'écart A-min/D est d'environ 1,3 fois par mois (1,5 fois incidents compris). Le discriminant est la part des incidents exigeant une compétence système et l'authentification.
5. **Le démonstrateur applique déjà la sémantique Apply/Save** du schéma ; `loader.js` est la couture ; le contrat est petit ; la première tranche est réalisable sans réécrire le Planner.
6. **L'importer doit être scindé** (noyau générique ≈ 700 lignes à conserver, adaptateur Planner ≈ 1 280 lignes à retirer après rétention), plutôt que retiré.

## Passe contradictoire finale (corrections faites)

- Citations de lignes vérifiées par recherche (README du Planner, `working.mjs`, M04, M09) et corrigées.
- Ratio de charge A-min/D rendu cohérent entre la synthèse et le tableau.
- Conclusions fragiles signalées : O1 ne devient sûr qu'après confirmation du comportement réel de `system_identifier`, `pg_control_system()` et des contraintes différées ; la variante B1 n'a pas été exécutée.
- Points qui pourraient renverser une recommandation : un fournisseur géré qui conserve l'identifiant (restauration physique) rendrait O3 inutile ; un `pg_restore` qui passe sur les gardes (contrairement à l'analyse du code) changerait le niveau de R-11.

## Suite possible (sur autorisation explicite)

1. Relecture, puis copie vers `Axel-exchange/TMP/AXEL-ARCH-A02/`.
2. Commit et push de la branche d'échange : **non fait**.
3. Qualification effective des scénarios QR-1/QR-2 (hors périmètre de ce mandat, qui interdit l'accès aux bases).
