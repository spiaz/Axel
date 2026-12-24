# AXEL-ARCH-A01 — Journal de progression

Référence analysée : `12f744c` (HEAD détachée, worktree `Axel-arch`). Mandat : audit de l'architecture applicative,
de l'hébergement, de la sécurité applicative et de l'exploitation. Lecture seule du dépôt ; seuls les livrables
`AXEL-ARCH-A01*.md` ont été créés (non versionnés, non indexés).

## État final : PARTIAL (tous les livrables rédigés ; vérifications externes impossibles sous les restrictions)

| Étape | État |
|---|---|
| 0. Prise de contexte (CLAUDE.local.md chargé, HEAD détachée, arbre propre) | fait |
| 1. Lecture racine : README, AGENTS, Makefile, compose, CI, QUALIFICATION, CODEOWNERS | fait |
| 2. Specs (README, deployment-baseline, auth, open-questions, publication, family-schedule, planning-editor, poc-functional-review, weekly-preparation, workshop, début d'acceptance) et `ideas/` (3 propositions) | fait |
| 3. backend : README migrations, importer (README, planner.mjs, constants), docs (identity-rollout, invariant-coverage), M08 et grants M10, `checks/hosting.sql` | fait |
| 4. Planner : README, server.mjs, loader/adapter, working (début), app.js (début), boundary.test | fait (lecture ciblée ; `contract.js`, `view.js`, `print.js`, `editor.js` non relus en détail) |
| 5. CI : workflow, `select-qualification.mjs`, début de `check-gate.mjs`, QUALIFICATION.md | fait |
| 6. Rédaction : rapport, topologie, scénarios, exploitation, feuille de route | fait |
| 7. Passe contradictoire finale | fait (voir ci-dessous) |
| 8. Contrôle de confidentialité pour transfert | fait : aucune identité, aucun chemin local, aucun secret dans les 6 fichiers ; pas de copie vers `Axel-exchange` (non demandé : le mandat prépare seulement le transfert) |
| 9. Commit, push, PR | **non effectué** (interdit) |

## Décisions de méthode (réversibles, consignées)

- Aucun service contacté, aucune installation, **aucun test exécuté** (une exécution écrirait des résultats dans des répertoires ignorés ; hors périmètre « documentaire »).
  Les statuts « qualifié » reprennent ce que le dépôt déclare.
- Tarifs, quotas, régions, conditions contractuelles et protection de branche GitHub : non vérifiés (`gh` et appels externes interdits). Listés comme éléments à vérifier.
- Le modèle de données (M01–M11) n'est traité qu'aux frontières (rôles, droits, restauration, backend) pour rester indépendant d'AXEL-DB-A01. Les points communs sont listés en J1–J10.
- Noms de personnes et identifiants privés omis des livrables (les rôles sont décrits par fonction).
- Les notes de la matrice des scénarios et les heures/mois sont des jugements d'auditeur, étiquetés [H].

## Passe contradictoire finale (corrections faites)

- Citations de lignes vérifiées par recherche et corrigées (README du Planner, M08, `identity-rollout.md`, `deployment-baseline.md`).
- Compte de tests Planner remplacé par la valeur publiée par le dépôt (237, `.github/QUALIFICATION.md:55-56`) ; le compte de l'importer reste approximatif, signalé comme tel.
- Revue des arguments contraires à la recommandation D : 12 arguments traités dans `roadmap` §6 ; résidus : exploitabilité d'A-min par des bénévoles (R-07), coût de sortie des comptes, limites des fonctions managées pour un Save transactionnel (à tester dès L2).
- Points que je n'ai **pas** pu confirmer et qui pourraient changer la recommandation : région et contrat du plan de données managé (G1), faisabilité d'un amincissement de la pile Supabase, état réel de la protection de `main`.

## Limites de l'analyse

- Lecture partielle de `contract.js`, `view.js`, `print.js`, `editor.js`, `working.mjs` (au-delà de l'en-tête), des suites SQL et de `invariant-coverage.md` (lignes 80–95 non relues) : les conclusions portent sur l'architecture, non sur la correction de ces modules.
- Aucune mesure de performance, de charge ou de coût.
- Pas de revue juridique (protection des données, mineurs).

## Livrables

- `AXEL-ARCH-A01.md` (rapport principal)
- `AXEL-ARCH-A01-topology.md`
- `AXEL-ARCH-A01-scenarios.md`
- `AXEL-ARCH-A01-operations.md`
- `AXEL-ARCH-A01-roadmap.md`
- `AXEL-ARCH-A01-progress.md` (ce journal)

## Suite possible (sur autorisation explicite)

1. Copie des rapports dans `Axel-exchange/TMP/AXEL-ARCH-A01/` après relecture par l'utilisateur.
2. Commit et push de la branche `exchange/ai-reports` : **non fait**, nécessite une autorisation.
3. Arbitrage conjoint avec AXEL-DB-A01 sur J1, J3, J7 en priorité.
