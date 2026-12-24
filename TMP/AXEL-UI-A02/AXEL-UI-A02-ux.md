# AXEL-UI-A02 — Audit UX détaillé du Planner

Référence : `main` = f4bf0b9 (PR #35 et #36 intégrées). Code lu : `app.js`, `view.js`, `editor.js`, `gestures.js`, `consultation.js`, `tooltip.js`,
`print-menu.js`, `i18n.js`, `styles.css`, `working.mjs`, `server.mjs`. Données : synthétiques uniquement.

**Légende des preuves.** `[V]` = vérifié (lecture du code, calcul, ou script) ; `[E]` = estimation calculée à partir du code, non mesurée sur un rendu ;
`[H]` = hypothèse sur les usages, à confirmer avec des utilisateurs. **Aucune capture n'a pu être produite** : Chromium ne démarre pas dans le bac à sable
de l'agent (`socket()` refusé, non contourné). Les maquettes sont dans `AXEL-UI-A02-mockups.html` (statiques, pas des captures du produit).

## 1. Cartographie de l'écran (mode édition, vue Ressources, jour)

```
┌ En-tête ─ logo · [Planner] · source ........................ FR EN · Se déconnecter ┐   3 contrôles
├ Barre ─ « ven. 18 déc. · Semaine saisonnière SE17 » [Semaine de travail] ‹ [sélecteur] › [PDF ▾] ┤   4
├ Actions ─ [Nouvelle activité] [Enregistrer] [Autres actions ▸]            ┤   3  (+ état « Modifications non enregistrées » sur une ligne à part)
├ Affichage ─ (Ressources|Formateurs|Groupes) (Jour|Semaine) (Compact|Détaillé) (50|75|100|150 %) ☐ Masquer…  ┤   10
│            [Filtres ▾] [chips ×] [Réinitialiser]  « Affichées · N activités »  ▸ Source  ▸ Bilan de la semaine ┤   5
├ Jours ─ lun. mar. mer. jeu. ven. sam. dim. (compteurs, « dont n alternatives »)  ┤   7
├ Avertissement ─ « Les plannings observés ne confirment ni… »
├ Grille ─ voies × heures (défilement horizontal)
└ Pied ─ fuseau · légende ≈ × ′ CP AUT · pointillés · ?
```

- `[V]` **≈ 33 contrôles interactifs visibles avant la première voie** (dénombrement par lecture du code, édition, jour, 3 semaines ou plus), dont 16 dans le seul panneau « Affichage ».
- `[E]` Hauteur d'en-têtes avant la grille : de l'ordre de 230 à 270 px (marges et paddings du CSS, à confirmer sur un rendu). Sur un écran 1366×768 la première voie
  est donc sous la mi-hauteur.
- `[V]` Largeur de la grille du jour : `(fin − début) × zoom + 60` px, avec zoom 2, 3, 4 ou 6 px/min (50, 75, 100, 150 %). Une plage 08:00–22:00 fait 1 740 px à 50 %,
  3 420 px à 100 % : **le défilement horizontal est la règle, même sur un grand écran** (le zoom par défaut est 100 %). La vue semaine impose `min-width:1200px`.

## 2. Parcours et points de friction

| # | Parcours | Étapes actuelles `[V]` | Friction |
| --- | --- | --- | --- |
| P1 | Voir le planning d'un jour | ouverture → jour dans la bande (1 clic) | Bon. Le jour courant n'est pas mis en évidence à l'ouverture : la semaine s'ouvre sur lundi `[V]` (`navigate(…, 0)`) |
| P2 | Voir la semaine d'un formateur | « Formateurs » + « Semaine » (2 clics), ou Filtres → case (3 clics) | Deux mécanismes (vue et filtre) pour la même question `[V]` ; pas de recherche par nom |
| P3 | **Créer une activité** | « Nouvelle activité » → ressource → type → début (saisie) → fin (saisie) → formateur(s) → groupe(s) → « Appliquer » → « Enregistrer » | **9 interactions au minimum** `[V]`, avec cours privé : recherche de patineur en plus. Semaine et jour préremplis, ressource, horaires et type non |
| P4 | **Modifier** (horaire, ressource) | clic tuile → panneau → « Modifier » → formulaire → « Appliquer » → « Enregistrer » ; ou glisser la tuile à la souris | Le glisser est 1 geste mais **sans aperçu de confirmation ni annulation** `[V]` (`finish` → `editor.submit`). Sur une tuile à plusieurs activités : clic, « Sélectionner pour déplacer », puis glisser |
| P5 | **Annuler / retirer** | clic tuile → panneau → « Annuler l'activité » → boîte native → disparaît | Pas de suppression définitive (voulu : modèle `cancelled`). Réactiver : « Autres actions » → « Activités annulées (n) » → clic → panneau → « Réactiver » = **5 étapes** `[V]`. Boîte `confirm()` native, hors charte |
| P6 | **Enregistrer** | « Appliquer » écrit en mémoire serveur ; « Enregistrer » écrit le fichier de travail (`.bak` créé) | Deux niveaux de sauvegarde `[V]` : l'état ne distingue pas « appliqué » de « enregistré » autrement que par une ligne de texte orange `[V]` |
| P7 | Préparer un PDF | menu PDF → orientation, pagination → action | Bon (acquis PR #35/#36). Le menu est le seul bloc à cibles de 44 px `[V]` |
| P8 | Créer une semaine / un modèle | « Autres actions » → « Nouvelle semaine » → code, lundi, mode, source | Fonctionnel ; « Autres actions » est fermé par défaut, donc la création de semaine est peu découvrable `[H]` |
| P9 | Contrôler la semaine | « Bilan de la semaine » → conflits, cours sans formateur, horaires à confirmer | Utile mais enfoui dans le panneau d'affichage, après « Source » `[V]` |

## 3. Hiérarchie visuelle, commandes, filtres, formulaires, retours d'état

### 3.1 Hiérarchie et commandes
- `[V]` **Deux boutons « primaires » côte à côte** : « Nouvelle activité » et « Enregistrer » ont la même classe `primary` (bleu plein). « Enregistrer » est grisé (opacité .55) quand rien n'est à enregistrer, ce qui reste un gros bouton bleu délavé en permanence.
- `[V]` **Éléments non cliquables habillés comme des boutons** : `.tag.active` (« Planner », « Affichées · N activités », « n activités ») partage le fond et la couleur de `.active`, utilisé aussi par les boutons Filtres, les chips de filtre et les jours de la vue semaine. L'utilisateur ne peut pas distinguer ce qui est cliquable.
- `[V]` **Panneau de détail** : jusqu'à 5 boutons de même style par activité (« Sélectionner pour déplacer », « Modifier », « Dupliquer », « Scinder », « Fusionner », « Annuler l'activité »). Aucune hiérarchie ; l'action destructive n'est pas distinguée.
- `[V]` **Groupes en lecture seule** : en vue Groupes, ni création ni modification (`options.view === 'groups'` refuse la commande dans `app.js`). Le message « La vue par groupe est en lecture seule » ne propose pas d'issue.
- `[V]` Le zoom est étiqueté `Zoom` en dur (anglais) ; le titre « Zoom » n'est pas traduit (identique en français, sans conséquence).

### 3.2 Filtres
- `[V]` Les filtres sont repliés par défaut ; les chips sélectionnés s'affichent à côté du bouton Filtres, bien. Mais « Réinitialiser » efface aussi « Masquer les ressources sans activité » (effet de bord non annoncé).
- `[V]` Les filtres (Ressources, Formateurs, Groupes, Types) coexistent avec trois vues dont l'une est la même dimension : choisir « Formateurs » en vue et filtrer un formateur sont deux gestes pour des résultats voisins.
- `[H]` Les utilisateurs cherchent une personne ou un groupe par son nom : un champ de recherche serait plus direct qu'une liste de cases.

### 3.3 Formulaires (création, modification, duplication)
- `[V]` Panneau latéral modal (450–470 px), défilant. Champs : semaine (liste), jour (liste de 7 dates longues), début et fin (**texte `HH:MM` strict**, regex `^([01]\d|2[0-3]):([0-5]\d)$`), ressource, type, formateurs et groupes (listes de cases), participants (cours privés), commentaire.
- `[V]` « 9:30 » ou « 9h30 » est refusé avec un message global « Saisissez des horaires valides avec une fin après le début », affiché **en bas du formulaire** ; aucun champ n'est marqué `aria-invalid`, le focus ne va pas au champ fautif.
- `[V]` Erreur serveur générique : « Modification refusée. Vérifiez les champs et les références. » sans indication du champ.
- `[V]` Bouton de sortie « Fermer » qui équivaut à abandonner ; il déclenche « Abandonner les modifications du formulaire ? » seulement si le formulaire a été touché (`editor.draft`). Bon.
- `[V]` La ressource n'est pas préremplie même quand un seul filtre de ressource est actif ou qu'on a cliqué dans une voie.
- `[V]` Aucune valeur par défaut de durée : la fin se saisit à chaque fois.

### 3.4 Retours d'état
- `[V]` Après une action : « Enregistrement… », « Enregistré », « Échec de l'enregistrement… » dans un `<strong role="status">` recréé à chaque rendu. `[H]` Un lecteur d'écran peut ne pas annoncer un conteneur `role=status` recréé avec son texte ; à vérifier.
- `[V]` Les tuiles modifiées portent un marqueur `+`/`✎` et un liseré ; mais rien n'indique **combien** de changements ne sont pas enregistrés.
- `[V]` Les `confirm()` natifs (annuler une activité, abandonner un formulaire, supprimer un modèle, fusion/scission, déconnexion) sont bloquants et non stylés, mais accessibles.

### 3.5 Gestion des modifications non enregistrées
- `[V]` Garde-fous existants : `beforeunload` si `dirty`/`draft`/`busy` ; confirmation à la déconnexion ; `dirty` est porté par le serveur et survit au changement de semaine et au rechargement.
- `[V]` Pas de garde en changeant de semaine ou de jour (légitime : les changements restent en mémoire serveur).
- `[V]` **Risque réel** : les changements « appliqués » mais non « enregistrés » sont perdus si le serveur s'arrête (le texte de déconnexion le dit, l'écran de travail non).
- `[V]` Aucune annulation (undo) pour un déplacement à la souris, une modification ou une fusion. Seules l'annulation d'activité (« Réactiver ») et la suppression de modèle ont un contraire.

## 4. Redondances, incohérences terminologiques, informations techniques

| Constat `[V]` | Où | Recommandation |
| --- | --- | --- |
| Quatre libellés proches : « Semaine saisonnière SE17 » (titre), « Semaine ISO », « Semaine de travail » (étiquette), « Planning de travail » (section édition) | `view.js`, `i18n.js` | Un seul vocabulaire : « Semaine SE17 » ; « Semaine de travail » seulement pour l'état ; « Planning de travail » supprimé |
| Six façons de dire « vide » : « Non renseigné », « Inconnu », « Aucune affectation », « Sans affectation », « Non résolu », « Invalide dans la source » | tuiles, panneau | Garder la distinction dans « Détails techniques » ; sur la tuile : « À renseigner » `[H]` |
| « Annuler » = annuler une activité (métier) et quitter une saisie, selon le contexte ; « Fermer » sert de bouton d'abandon d'un formulaire | panneau, formulaire | Lever l'ambiguïté : « Annuler l'activité » conservé, bouton de formulaire « Fermer » conservé ; **ne pas introduire** un second « Annuler » |
| « Appliquer » / « Enregistrer » / « Créer la semaine » / « Créer le modèle » | formulaires | Cohérent ; documenter « Appliquer = dans le planning de travail, Enregistrer = dans le fichier » dans une aide courte |
| Clé en anglais non traduite : « Move or resize » | infobulle d'une tuile en édition | Traduire (« Déplacer ou redimensionner ») |
| Clé `Selected` définie deux fois (« Sélectionnée » puis « Sélectionné ») ; seule la seconde est active | `i18n.js` | Supprimer la première |
| Jargon d'import exposé : « blocs sources », « retenues pour d'éventuels indicateurs (horodatées, hors alternatives) », fuseau horaire, codes d'incertitude (`source-uncertainty: business-review`) | « Source », pied de page, détails techniques | Regrouper sous un seul « Informations techniques » replié ; pas dans le chemin quotidien |
| Légende du pied (« ≈ × ′ CP AUT … ») et avertissement « Les plannings observés ne confirment… » toujours visibles, sous la barre et sous la grille | `view.js` | Légende en infobulle d'aide ; avertissement conservé (métier) mais discret |
| Le mot « Planner » (étiquette) et le texte de source dans l'en-tête | `index.html` | Étiquette décorative, titre de l'onglet suffit ; garder la source (nature des données) |

## 5. Tailles d'écran et accessibilité

### 5.1 Adaptation `[V]` sauf mention
- Points de rupture : 600, 850 et 900 px seulement. Sous 850 px : en-tête compacté, bande des jours en défilement ; sous 900 px : menu PDF en flux. Le panneau « Affichage » ne se réorganise pas (16 contrôles qui passent à la ligne).
- Grille : défilement horizontal (voir §1) ; la colonne des voies reste collée (`position:sticky`) : 148 px, 112 px sous 600 px, soit environ 29 % d'un écran de 390 px.
- Le glisser est réservé à la souris (`pointerType === 'mouse'`) : sur tablette et téléphone, le déplacement passe par le formulaire (alternative au glissement présente, bon pour WCAG 2.5.7).
- `[H]` Les responsables travaillent sur ordinateur (1366 ou 1920 px) et les formateurs consultent sur téléphone : à valider.

### 5.2 Accessibilité
- Positif `[V]` : boutons natifs partout (clavier), `<dialog>` natif avec `aria-label`, infobulle disponible au focus et fermée par Échap, `lang` mis à jour, cibles de 44 px dans le menu PDF et le sélecteur de participants, états non portés par la seule couleur (pointillés + texte « Alternative », « ? »).
- Contrastes calculés `[V]` : texte de `small`/`p` `#557184` sur blanc 5,15:1, sur fond de page 4,85:1, sur bascule `#edf4f8` 4,63:1 (conformes à 4,5:1). **Échecs** :
  - heures de l'axe `#557184` sur l'en-tête gris `#e4e8ee` : **4,18:1** (< 4,5:1). Introduit par l'harmonisation de la PR #36 ; correction triviale.
  - bordures de champs, sélecteurs et boutons blancs `#d4e3ec` sur blanc : **1,31:1** (< 3:1, critère 1.4.11 composants d'interface).
  - barre d'incertitude `#b57019` sur fond orange : 3,36:1 (suffisant pour un indicateur graphique, avec le « ? » en texte).
- Cibles tactiles `[E]` : boutons de la barre à ~33 px de haut (7 px de marge + 13 px de corps), en dessous du confort de 44 px ; conformes au minimum de 24 px (WCAG 2.5.8).
- Focus visible : règle explicite seulement pour `.tile:focus` ; le reste repose sur l'anneau natif du navigateur (non retiré, donc présent) `[V]`.
- Aucune animation ni transition `[V]` (`prefers-reduced-motion` sans objet).

## 6. Ergonomie de la création, modification, suppression

Ce que fait bien l'existant `[V]` : alternative clavier au glisser ; fenêtre d'abandon de saisie ; confirmation de l'annulation ; duplication qui ne copie pas les participants comme confirmés ;
détection des erreurs de format ; état « Modifié/Créé » sur la tuile.

Ce qui coûte du temps ou fait peur :
1. **Créer** : 9 interactions, aucune valeur par défaut contextuelle (ressource, heure), saisie d'horaires stricte.
2. **Déplacer à la souris** : application immédiate, sans aperçu de l'état final ni retour arrière ; une erreur de glissement vers la mauvaise voie s'écrit directement dans le planning de travail.
3. **Retirer / rétablir** : confirmation native à l'aller, parcours de 5 étapes au retour ; pas de « Rétablir » immédiat.
4. **Enregistrer** : deux niveaux sans repère visible de ce qui est perdu en cas d'arrêt.
5. **Modifier plusieurs activités d'une tuile** : numérotation `#1`, `#2` à lire dans le panneau.

## 7. Maquettes et propositions

Voir `AXEL-UI-A02-mockups.html` : (A) barre actuelle vs barre proposée, (B) panneau d'activité avec une action principale, (C) barre d'enregistrement visible avec compteur, (D) « Rétablir » après annulation.
Wireframes de la barre proposée :

```
Aujourd'hui  ‹  Semaine SE17  ›   [Jour | Semaine]   [Ressources | Formateurs | Groupes]   [Filtres ▾]  [Affichage ▾]  [PDF ▾]
[+ Nouvelle activité]                                            ● 3 modifications non enregistrées  [Enregistrer]  Ctrl+S
```
« Affichage ▾ » regroupe densité, zoom et « masquer les ressources vides » ; « Plus ▾ » (ou « Informations ») regroupe Source, Bilan de la semaine, légende, fuseau.
Cible `[E]` : de 33 à environ 25 contrôles visibles (en-tête et bande des jours compris), et un en-tête sensiblement moins haut (à mesurer sur rendu).

## 8. Hypothèses à confirmer (non vérifiées)

| # | Hypothèse | Comment la confirmer |
| --- | --- | --- |
| H1 | Les responsables travaillent surtout sur ordinateur, les formateurs consultent surtout sur téléphone | Questionner 3 à 5 utilisateurs ; mesurer sur données synthétiques avec les deux profils |
| H2 | Les créations d'activité sont plus fréquentes que les déplacements | Observation d'une semaine de travail réelle (hors outil) |
| H3 | Source, bilan et légende sont peu consultés au quotidien | Même observation |
| H4 | Le double niveau « Appliquer / Enregistrer » est voulu et compris | Question directe ; sinon décision D1 |
| H5 | Les mots « Non renseigné / Inconnu » ont un sens métier distinct pour les utilisateurs | Atelier de vocabulaire |
| H6 | La vue Groupes est en lecture seule pour une raison métier | Question à l'équipe (décision D2) |
