# AXEL-UI-A02 — Audit UX du Planner et propositions (phase 1)

**Résultat : PASS (audit et propositions).** Aucune modification applicative, aucun commit ni push. Référence : `main` = f4bf0b9 (PR #35 et #36 intégrées).
Documents : `AXEL-UI-A02-ux.md` (audit détaillé), `AXEL-UI-A02-roadmap.md` (priorisation, plan incrémental, critères de recette),
`AXEL-UI-A02-mockups.html` (maquettes statiques), `AXEL-UI-A02-progress.md` (journal).

## 1. Méthode et limites
- Lecture complète du code d'interface (`app.js`, `view.js`, `editor.js`, `gestures.js`, `consultation.js`, `tooltip.js`, `print-menu.js`, `i18n.js`, `styles.css`, `working.mjs`), calculs de contraste, script de contrôle des traductions. Données synthétiques seulement.
- **Pas de captures** : Chromium ne démarre pas dans le bac à sable de l'agent (`socket()` refusé, non contourné). Les maquettes remplacent les captures annotées et ne sont pas des rendus du produit.
- Chaque constat est marqué : `[V]` vérifié, `[E]` estimé par calcul, `[H]` hypothèse d'usage. Les hypothèses (H1–H6) et la façon de les confirmer sont dans l'audit §8.

## 2. Constats principaux (vérifiés)
1. **Surcharge de la barre de travail** : ≈ 33 contrôles visibles avant la première voie (dont 16 dans le panneau « Affichage »), pour un écran dont l'information utile est la grille.
2. **Création lente** : 9 interactions au minimum (ressource, type, deux horaires saisis, formateurs, groupes, Appliquer, Enregistrer) ; seuls la semaine et le jour sont préremplis ; horaire strict `HH:MM` (« 9h30 » refusé, erreur globale en bas de formulaire).
3. **Pas de retour arrière** : le glisser-déposer s'applique immédiatement ; l'annulation d'activité demande une boîte native à l'aller et 5 étapes pour rétablir ; aucun undo d'une modification.
4. **Enregistrement à deux niveaux peu lisible** : « Appliquer » (mémoire) puis « Enregistrer » (fichier) ; deux boutons « primaires » côte à côte ; état « non enregistré » réduit à une ligne de texte, sans nombre.
5. **Affordance** : des étiquettes non cliquables ont l'aspect des boutons actifs ; le panneau d'activité aligne jusqu'à 5–6 boutons de même poids, l'action destructive comprise.
6. **Terminologie** : « Semaine saisonnière / ISO / de travail » et « Planning de travail » ; six façons de dire « vide » ; une infobulle en anglais en français (« Move or resize ») ; une clé dupliquée.
7. **Informations techniques exposées** dans le chemin quotidien : fidélité de la source, fuseau, légende de symboles, avertissement permanent.
8. **Accessibilité** : bases solides (boutons natifs, `<dialog>`, infobulle au focus, alternative clavier au glisser) ; deux écarts de contraste : heures de l'axe 4,18:1 (introduit par l'harmonisation de la PR #36) et bordures de champs 1,31:1 ; cibles tactiles ~33 px hors menu PDF.
9. **Petits écrans** : la grille impose le défilement horizontal même à 50 % ; le panneau « Affichage » ne se réorganise pas.

Acquis préservés : couleurs métier (huit tons), PDF et impression, alternative au glisser, garde `beforeunload`, confirmation de déconnexion.

## 3. Propositions (détail et matrice : `AXEL-UI-A02-roadmap.md`)
| Incrément | Contenu | Bénéfice | Risque |
| --- | --- | --- | --- |
| I0 | Contraste, traduction, étiquettes non cliquables, vocabulaire, « Réinitialiser » | M | faible |
| I1 | Une action primaire, compteur de modifications, Ctrl+S, « Rétablir » et « Annuler le déplacement », hiérarchie du panneau, accès aux activités annulées | élevé | moyen |
| I2 | Saisie d'horaire tolérante, défauts de formulaire, erreurs par champ, création depuis une voie, jour courant | élevé | moyen |
| I3 | Barre allégée (≈ 33 → ≈ 25 contrôles), « Affichage » et « Informations » repliés, petits écrans | moyen à élevé | moyen |
| I4 | Zoom « ajuster », recherche par nom ; vue Groupes éditable si arbitré | moyen | moyen |

Toutes les propositions sont indépendantes de l'architecture backend : mêmes commandes, même API, même modèle, aucune dépendance.

## 4. Arbitrages demandés
- **D1** enregistrement automatique (fusion Appliquer/Enregistrer) : non proposé, touche au serveur et relève de l'ARCH/DB.
- **D2** édition en vue Groupes : refusée aujourd'hui, raison métier à confirmer.
- **D3** suppression définitive : non proposée (le modèle ne connaît que l'annulation).
- **D4** durée par défaut (60 min = hypothèse).
- Retenir ou non I1 à I4, et faire valider les maquettes par un responsable de planning et un formateur.

## 5. Limites
Pas de rendu navigateur donc pas de mesure de hauteur d'en-tête ni de captures ; estimations `[E]` à confirmer. Aucun usage réel observé : les hypothèses H1–H6 restent des hypothèses.
Aucun test, aucune qualification relancée (aucun code modifié).

## 6. État Git
Branche `main`, aucun fichier suivi modifié. Cinq fichiers non suivis ajoutés : `AXEL-UI-A02.md`, `-ux.md`, `-roadmap.md`, `-progress.md`, `-mockups.html`. Pas de commit ni de push.
Exchange : non copié (worktree en lecture seule pour l'agent, `touch` refusé).
