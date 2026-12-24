# AXEL-UI-A02 — Propositions hiérarchisées et plan incrémental

Phase 1 : **audit et propositions uniquement**. Rien n'est implémenté avant arbitrage. Constats et preuves : `AXEL-UI-A02-ux.md` (`[V]` vérifié, `[E]` estimé, `[H]` hypothèse).

Contraintes tenues par tout le plan : JavaScript natif, aucune dépendance ni framework ; CSP `style-src 'self'` (pas de style injecté) ; modèle de données, API, statuts, authentification
inchangés ; couleurs métier (huit tons) et PDF des PR #35 et #36 inchangés ; données synthétiques ; aucune hypothèse sur l'architecture backend ou la base de données.

## 1. Matrice de priorisation

Bénéfice : H/M/B (utilisateur). Complexité : S (≤ ½ j), M (≈ 1–2 j), L (> 2 j). Risque de régression : B/M/H. « Backend » : indépendant de l'architecture future ? (oui pour toutes les lignes ci-dessous).

| Id | Proposition | Constat | Bénéfice | Complexité | Risque | Incr. |
| --- | --- | --- | --- | --- | --- | --- |
| Q1 | Contraste : heures de l'axe (4,18:1 → ≥ 4,5:1) ; bordures des champs ≥ 3:1 | UX §5.2 `[V]` | M | S | B | I0 |
| Q2 | Traduire « Move or resize » ; retirer la clé `Selected` dupliquée | UX §4 `[V]` | B | S | B | I0 |
| Q3 | Étiquettes non cliquables (`.tag`) sans l'aspect bouton `.active` | UX §3.1 `[V]` | M | S | B | I0 |
| Q4 | Vocabulaire unique (Semaine SE17 / Semaine de travail) ; suppression de « Planning de travail » | UX §4 `[V]` | M | S | B | I0 |
| Q5 | Une seule action primaire : « Nouvelle activité » ; « Enregistrer » secondaire, primaire seulement s'il y a des changements | UX §3.1 `[V]` | H | S | B | I1 |
| Q6 | Indicateur persistant « ● n modifications non enregistrées » à côté d'« Enregistrer » + raccourci Ctrl+S | UX §3.4, 3.5 `[V]` | H | S | B | I1 |
| Q7 | « Rétablir » immédiat (bandeau) après annulation d'une activité, à la place de la boîte `confirm()` | UX §3.4, 6 `[V]` | H | M | M | I1 |
| Q8 | « Annuler le déplacement » (bandeau) après un glisser, en renvoyant les champs d'origine (commande `update` existante) | UX §6 `[V]` | H | M | M | I1 |
| Q9 | Panneau d'activité : « Modifier » primaire ; « Dupliquer » secondaire ; « Scinder », « Fusionner », « Annuler l'activité » dans « Plus » (action destructive distincte) | UX §3.1 `[V]` | M | S–M | B | I1 |
| Q10 | Accès direct aux « Activités annulées (n) » (hors « Autres actions ») | UX §2 P5 `[V]` | M | S | B | I1 |
| Q11 | Saisie d'horaire tolérante : `9:30`, `9h30`, `930` normalisés en `09:30` (côté formulaire seulement, contrat inchangé) | UX §3.3 `[V]` | M | S | B | I2 |
| Q12 | Formulaire : fin = début + 60 min par défaut (`[H]` durée usuelle) ; ressource préremplie si une seule ressource filtrée ; focus sur le premier champ ; erreur par champ (`aria-invalid`, focus sur le champ fautif) | UX §3.3 `[V]` | H | M | M | I2 |
| Q13 | Création depuis une voie : bouton « + » dans l'étiquette de voie (clavier et souris) qui préremplit ressource (ou formateur) et jour | UX §2 P3 `[V]` | H | M | M | I2 |
| Q14 | Ouvrir la semaine sur le jour courant s'il appartient à la semaine ; bouton « Aujourd'hui » | UX §2 P1 `[V]` | M | S | B | I2 |
| Q15 | Panneau « Affichage » : regrouper densité, zoom, « masquer les ressources vides » dans un menu replié ; vue/période restent visibles | UX §1 `[V]` | H | M | M | I3 |
| Q16 | « Informations » replié : Source, Bilan de la semaine, légende, fuseau, avertissement ; message métier conservé en ligne discrète | UX §4 `[V]` | M | M | M | I3 |
| Q17 | Petit écran (< 900 px) : barre à deux niveaux, cibles ≥ 44 px pour les actions principales, « Affichage » en disclosure | UX §5 `[V]` | M `[H]` | M | M | I3 |
| Q18 | Zoom « Ajuster à la largeur » en plus des quatre zooms | UX §1 `[E]` | M | M | M | I4 |
| Q19 | Recherche par nom (formateur, groupe, ressource) à la place de la liste de cases dans les filtres | UX §3.2 `[H]` | M | L | M | I4 |
| Q20 | « Réinitialiser » n'efface plus « masquer les ressources vides » ou le dit | UX §3.2 `[V]` | B | S | B | I0 |

**Décisions à arbitrer (hors périmètre technique)**
- **D1** — Fusionner « Appliquer » et « Enregistrer » (enregistrement automatique) ? Touche au serveur et à la fiabilité du fichier de travail : **non proposé**, à décider avec l'ARCH/DB.
- **D2** — Autoriser la création et la modification en vue Groupes ? Aujourd'hui refusé par `app.js` ; raison métier inconnue.
- **D3** — Suppression définitive d'une activité ? Le modèle ne connaît que l'annulation (`cancelled`) : **non proposé**.
- **D4** — Durée par défaut d'une activité (Q12) : 60 min est une hypothèse.

## 2. Plan incrémental

Chaque incrément : une PR, mergeable seule, sans dépendance vers le suivant. Ordre conseillé : I0 → I1 → I2 → I3 → I4. Après chacun : recette utilisateur courte (§4).

### I0 — Corrections sans débat (Q1, Q2, Q3, Q4, Q20)
- Fichiers probables : `styles.css`, `i18n.js`, `view.js` (libellés).
- Tests : un test de contraste (calcul des couleurs de la feuille de style) ; test « aucune clé non traduite » (script de l'audit en test) ; adaptation des assertions sur les libellés.
- Critères de recette :
  - rapport de contraste ≥ 4,5:1 pour les heures de l'axe et ≥ 3:1 pour les bordures de champs, mesuré par le test ;
  - en français, aucune infobulle ni libellé de l'interface en anglais sur la vue jour en édition ;
  - un clic sur une étiquette « Affichées · N » ne se présente pas comme un bouton (pas de style `.active`).

### I1 — Sécurité de l'édition (Q5, Q6, Q7, Q8, Q9, Q10)
- Fichiers probables : `view.js`, `app.js`, `gestures.js`, `styles.css`, `i18n.js`.
- Principe : réutiliser les commandes existantes (`cancel`/`restore`, `update` avec les champs d'origine), mémoriser **uniquement côté page** la dernière action annulable, bandeau avec `role=status`, Échap/clic ailleurs sans effet de bord ; aucun nouveau point d'API.
- Tests : DOM factice existant (`tests/app.test.mjs`) pour bandeau, un seul bouton primaire, compteur de modifications, Ctrl+S, annulation de déplacement renvoyant les champs d'origine ; `tests/visual-feedback.test.mjs` pour le panneau.
- Critères de recette :
  - annuler une activité : une action, aucune boîte native, « Rétablir » ramène l'activité à l'identique (champs, participants, commentaire) ;
  - déplacer une tuile puis « Annuler le déplacement » restitue ressource, horaire et formateurs d'origine ; le planning de travail est identique avant/après (comparaison des champs) ;
  - jamais deux boutons primaires dans la barre d'actions ; « Enregistrer » devient primaire quand il y a des modifications, avec le nombre ;
  - Ctrl+S enregistre (même effet que le bouton) et n'ouvre pas la boîte « Enregistrer sous » du navigateur ;
  - un utilisateur retrouve les activités annulées en un clic.

### I2 — Création et saisie plus rapides (Q11, Q12, Q13, Q14)
- Fichiers probables : `editor.js`, `view.js`, `app.js`.
- Tests : unité de la normalisation d'horaires (`9:30`, `9h30`, `930`, `24:00` fin, valeurs refusées) ; formulaire : défauts, focus, erreurs par champ ; navigation : jour courant, bouton « Aujourd'hui ».
- Critères de recette :
  - créer une activité depuis une voie : **≤ 6 interactions** (contre 9 aujourd'hui), mesurées par une procédure pas à pas sur données synthétiques ;
  - une saisie `9h30` est acceptée ; `25:00` est refusée avec le champ fautif signalé et focalisé ;
  - le contrat de données et l'API restent inchangés (tests `contract` et `working` inchangés et verts) ;
  - la durée par défaut n'écrase jamais une valeur saisie.

### I3 — Barre allégée et petits écrans (Q15, Q16, Q17)
- Fichiers probables : `view.js`, `styles.css`, `i18n.js`.
- Tests : structure du DOM (nombre de contrôles visibles) ; aucune fonctionnalité retirée (tous les contrôles restent atteignables) ; gabarits de largeur 360, 768, 1366 et 1920 px (recette Chromium par l'utilisateur).
- Critères de recette :
  - **≤ 25 contrôles visibles** avant la première voie en édition, en-tête et bande des jours compris (contre ≈ 33, soit −25 %) ;
  - tout ce qui était accessible l'est encore, en ≤ 2 clics (zoom, densité, Source, Bilan, légende) ;
  - à 390 px de large : pas de défilement horizontal de la barre ; cibles des actions principales ≥ 44 px ;
  - PDF et impression strictement inchangés (tests `print*` verts, `make planner-pdf-qualify` sans écart).

### I4 — Optionnel, après usage réel (Q18, Q19 ; D2 si arbitré)
À ne lancer qu'après observation (hypothèses H1 à H3, voir UX §8).

## 3. Risques de régression et parades

| Risque | Parade |
| --- | --- |
| Les tests lisent la structure du DOM (libellés, ordre) | Mettre à jour les tests avec chaque incrément, ne jamais les supprimer sans équivalent |
| Les gestes (glisser/redimensionner) entrent en conflit avec un nouveau « + » ou un clic sur la voie | Ne pas brancher de geste sur la piste ; « + » est un bouton dans l'étiquette de voie |
| Un bandeau « Rétablir » restaure un état périmé (autre onglet, serveur redémarré) | Annulation valable tant que la page n'a pas rechargé ; refus serveur → message existant ; un seul niveau d'annulation |
| Perte de couleur métier | Aucune modification des variables `--tone-*` ; test de non-régression des huit tons (déjà couvert par `print.test.mjs`) |
| Traductions manquantes | Test « aucune clé non traduite » (I0) |
| Accessibilité dégradée par les nouveaux composants | Boutons natifs, `role=status` pour les bandeaux, cibles ≥ 44 px, contraste testé |

## 4. Qualification récurrente et recette

À chaque incrément :
1. `node --test apps/planner/mocks/planner-dataset/tests/*.test.mjs` ; `make importer-qualify` et `make selection-test` si le périmètre CI le demande.
2. `make planner-pdf-qualify` lorsque `styles.css` ou `print.js` bougent (hors bac à sable de l'agent).
3. Recette humaine courte, sur données synthétiques, navigateurs Chromium et Firefox : parcours P3 à P6 de `AXEL-UI-A02-ux.md` §2, largeurs 390, 768, 1366, 1920 px, clavier seul, zoom navigateur 200 %.
4. Mesures avant/après : nombre d'interactions pour P3, étapes pour rétablir (P5), nombre de contrôles visibles ; consignées dans le rapport de l'incrément.
5. Aucune donnée réelle dans la recette ; la recette sur données réelles denses de AXEL-UI-A01 reste une réserve distincte.

## 5. Suite proposée

1. Arbitrer D1 à D4 et la liste des incréments retenus.
2. Faire valider les maquettes (`AXEL-UI-A02-mockups.html`) par un responsable de planning et un formateur (5 à 10 minutes chacun), ce qui tranche H1 à H6.
3. Lancer I0 (une PR courte), puis I1.

## 6. Périmètre exact de l'incrément I0

**But :** corrections sans débat de visibilité, de langue et d'affordance. Aucun changement de comportement métier, de données, d'API ni de PDF. Une PR courte (≈ 40 lignes ajoutées, moins de 10 retirées, estimation), à lancer après un mandat explicite.
Tous les fichiers sont sous `apps/planner/mocks/planner-dataset/`.

### 6.1 Contenu
| Id | Changement | Fichier et endroit | Valeur cible |
| --- | --- | --- | --- |
| Q1a | Heures de l'axe lisibles sur l'en-tête gris | `styles.css` : nouvelle règle `.time-header .axis small{color:#3f5668}` dans le bloc `@media screen` final | 6,23:1 sur `#e4e8ee` (4,18:1 aujourd'hui) |
| Q1b | Bordure des champs de saisie identifiable | `styles.css` : `input,select,textarea{border-color:#7b91a4}` dans le bloc `@media screen` final (boutons inchangés : leur texte les identifie) | 3,27:1 sur blanc (1,31:1 aujourd'hui) |
| Q3 | Étiquettes non cliquables distinctes des boutons actifs | `styles.css` : `.tag.active{background:#fff;border:1px solid #aab6c2;color:#3f5668}` (concerne `index.html` « Planner », `view.js` l.108, 146, 481, 778) | texte 7:1 ; plus de fond `.active` sur un élément non cliquable |
| Q2a | Infobulle d'édition traduite | `i18n.js` : `'Move or resize': 'Déplacer ou redimensionner'` | clé présente en français |
| Q2b | Clé dupliquée | `i18n.js` : retirer la première `Selected: 'Sélectionnée'` (la seconde, `Sélectionné`, est déjà la seule active ; aucun changement visible) | 0 doublon |
| Q4a | Libellé redondant de la section d'édition | `view.js` l.738 : `t('Working schedule') + ' · ' + count(all.length)` devient `count(all.length)` ; `i18n.js` : retirer la clé `Working schedule` devenue inutilisée (la clé `Working schedule · Edit` de l'en-tête reste) | « 12 activités » |
| Q20 | « Réinitialiser » n'efface plus « Masquer les ressources sans activité » | `view.js` l.465 : retirer `options.hideEmpty = false` | case inchangée après réinitialisation |

**Hors I0 (volontairement) :** `Semaine saisonnière` et `Semaine ISO` (les tests et le métier s'appuient sur « Seasonal week CODE » ; renommage soumis à la décision **D5**, vocabulaire à valider avec les utilisateurs) ;
`print.js`, `print-*.css` et le bloc `@media print` ; `editor.js`, `gestures.js`, `working.mjs`, `contract.js`, `server.mjs` ; les variables `--tone-*` ; toute logique d'enregistrement.

### 6.2 Tests
- **Nouveau** `tests/accessibility.test.mjs` : calcule le rapport de contraste à partir du texte de `styles.css` pour la règle de l'axe (≥ 4,5:1), la bordure des champs (≥ 3:1 sur `#fff`) et `.tag.active` (≥ 4,5:1) ; vérifie que `.tag.active` n'a pas le fond de `.active`.
- **Nouveau** `tests/i18n.test.mjs` : (1) aucune clé du dictionnaire définie deux fois ; (2) chaque libellé passé à `t('…')` dans `view.js`, `editor.js`, `app.js`, `print.js`, `print-menu.js` a une entrée française, sauf liste d'exceptions identiques en français : `Type`, `Participants`, `Alternative`, `Source`, `Orientation`, `Portrait`, `Pagination`.
- **Modifié** `tests/app.test.mjs` : (a) après « Réinitialiser », la case « Masquer les ressources sans activité » reste cochée et les filtres sont vidés ; (b) en édition, la section affiche « N activités » sans « Planning de travail » ; (c) les éléments `.tag.active` n'ont pas de gestionnaire de clic.
- Inchangés et verts : tous les autres tests (260 aujourd'hui), dont `print*.test.mjs`.

### 6.3 Critères de recette
1. `node --test` : 260 tests existants + les nouveaux, 0 échec ; `git diff --check` propre ; aucun fichier hors §6.1 modifié (`git diff --name-only` = `styles.css`, `i18n.js`, `view.js`, `tests/app.test.mjs` + 2 tests nouveaux).
2. Contrastes : axe ≥ 4,5:1 ; bordure des champs ≥ 3:1 (test automatique, valeurs ci-dessus).
3. En français, vue jour en édition, survol d'une tuile non sélectionnée : l'infobulle indique « Déplacer ou redimensionner » (plus aucun texte anglais) ; en anglais : inchangé.
4. Réinitialiser les filtres laisse la case « Masquer les ressources sans activité » dans son état.
5. « Planner », « Affichées · N activités » et le compteur du panneau ne ressemblent plus à un bouton actif ; Filtres, jours de la semaine et pastilles de filtre restent bleu pâle.
6. Sans régression visuelle : tons métier, PDF (`make planner-pdf-qualify` par l'utilisateur, hors bac à sable ; 18 scénarios inchangés) et impression ; recette humaine de 5 minutes, Chromium et Firefox, 3 largeurs (390, 1366, 1920 px), jeu synthétique.
7. Retour arrière : `git revert` de la PR, sans migration.

### 6.4 Décision préalable
**D5** — « Semaine saisonnière » / « Semaine SE17 » : conserver tel quel (I0 ne touche pas) ou renommer ; à trancher avec un responsable de planning.
