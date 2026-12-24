# AXEL-UI-A02 — journal

Référence : `main` = f4bf0b9. Phase 1 : audit et propositions, aucun changement applicatif.

- [x] 1. Base : branche `main` à jour, aucun fichier suivi modifié.
- [x] 2. Lecture du code d'interface (app, view, editor, gestures, consultation, tooltip, print-menu, i18n, styles, working).
- [x] 3. Parcours P1–P9 reconstitués, points de friction (UX §2).
- [x] 4. Hiérarchie, commandes, filtres, formulaires, retours d'état, modifications non enregistrées (UX §3).
- [x] 5. Terminologie, redondances, informations techniques (UX §4) ; script de contrôle des traductions : 1 clé réellement non traduite, 1 clé dupliquée.
- [x] 6. Écrans et accessibilité (UX §5) ; contrastes calculés : 2 écarts.
- [x] 7. Propositions Q1–Q20 hiérarchisées, plan I0–I4 avec critères de recette (roadmap).
- [x] 8. Maquettes statiques `AXEL-UI-A02-mockups.html`.
- [ ] 9. Captures annotées : IMPOSSIBLE dans l'environnement de l'agent (Chromium `socket()` refusé). À produire par l'utilisateur si souhaité.
- [ ] 10. Copie vers l'échange : BLOCAGE (worktree en lecture seule).

Décisions de l'agent (réversibles) : livrables en français ; documents à la racine du dépôt, non suivis ; pas d'enregistrement automatique proposé (hors périmètre ARCH/DB) ;
cible « contrôles visibles » fixée à ≈ 25 après recomptage (33 aujourd'hui, en-tête et bande des jours compris).
Prochaine action : l'utilisateur arbitre D1–D4 et les incréments, fait valider les maquettes ; puis mandat d'implémentation de I0.

## Publication vers l'échange (préparée, non exécutée : worktree en lecture seule pour l'agent)
- [x] Confidentialité : aucun chemin privé, nom d'utilisateur, adresse, jeton ni donnée personnelle dans les cinq livrables (recherche par motifs) ; données synthétiques.
- [x] Maquettes autonomes : un seul fichier, CSS en ligne, aucun script, lien, image, police ni URL externe ; polices système (Arial). S'ouvre hors ligne.
- [x] Empreintes : `AXEL-UI-A02.SHA256SUMS` à la racine du dépôt (non suivi), à copier sous le nom `SHA256SUMS`.
- [x] Périmètre I0 : `AXEL-UI-A02-roadmap.md` §6.
- [ ] Copie : à exécuter par l'utilisateur (commande ci-dessous). Commit et push de `exchange/ai-reports` : sur autorisation explicite seulement.

```sh
R=~/projects/Axel-cc; X=~/projects/Axel-exchange; D=$X/TMP/AXEL-UI-A02
git -C "$X" branch --show-current                    # exchange/ai-reports
mkdir -p "$D" && cd "$R" && cp AXEL-UI-A02.md AXEL-UI-A02-progress.md AXEL-UI-A02-ux.md \
  AXEL-UI-A02-roadmap.md AXEL-UI-A02-mockups.html "$D"/ && cp AXEL-UI-A02.SHA256SUMS "$D"/SHA256SUMS
(cd "$D" && sha256sum -c SHA256SUMS && ls -1)         # 5 x OK
git -C "$X" status --short                            # seul TMP/AXEL-UI-A02/ apparaît
```
Ne jamais fusionner `exchange/ai-reports` dans `main`, ni l'inverse.
