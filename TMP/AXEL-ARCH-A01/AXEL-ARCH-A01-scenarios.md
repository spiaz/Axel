# AXEL-ARCH-A01 — Comparaison multicritère des scénarios d'hébergement

Référence `12f744c`. Conventions **[F] [H] [R] [REC] [Q]** : voir [rapport principal](AXEL-ARCH-A01.md) §0.
**Aucun tarif, quota ni condition contractuelle n'a été vérifié** (appels externes interdits au mandat). Toute valeur de coût ou de limite est une hypothèse
à confirmer ; la liste des vérifications est au §6. Les notes de 1 (défavorable) à 5 (favorable) sont des jugements d'auditeur, **non des mesures** ; elles servent à
discuter, pas à calculer un total faisant autorité.

## 1. Scénarios

| Code | Description | Origine |
|---|---|---|
| **A** | Hébergement centralisé, tout auto-hébergé : pile Supabase complète (11 conteneurs), API, frontends servis par l'hôte, proxy TLS | Mandat ; état de `deployment-baseline.md` étendu à la production |
| **A-min** | Variante proposée de A : PostgreSQL + API + proxy TLS (3 conteneurs), authentification minimale (brique d'identité seule ou module `identity`), pas de Studio/Realtime/Storage/PostgREST | Ajout justifié : réduit fortement le nombre de composants (voir §3) |
| **B** | Frontends sur Cloudflare, backend et base auto-hébergés (A ou A-min), accès par un tunnel sortant ou un proxy | Mandat |
| **C** | Principalement services managés : Supabase (base, authentification, fonctions), frontends sur Cloudflare | Mandat ; `ideas/managed-serverless.md` |
| **D** | Hybride : frontends sur Cloudflare, plan de données et authentification gérés, **API portable**, auto-hébergement limité au développement, à la qualification et à une copie de sauvegarde hors fournisseur | Mandat ; recommandé sous la porte G1 |

Aucun autre scénario n'est proposé : un service d'hébergement d'application (PaaS) généraliste reviendrait à C ou D avec un autre fournisseur ; la sélection du fournisseur
n'est pas l'objet du mandat.

## 2. Matrice qualitative

Notes 1–5 (5 = favorable). Les justifications suivent au §3.

| Critère | A | A-min | B | C | D |
|---|:-:|:-:|:-:|:-:|:-:|
| Nombre de composants à exploiter | 1 | 3 | 2 | 5 | 4 |
| Dépendances externes (moins = mieux) | 4 | 4 | 3 | 2 | 3 |
| Complexité de déploiement | 1 | 3 | 2 | 4 | 4 |
| Coûts directs (financiers) [H] | 4 | 4 | 4 | 3 | 3 |
| Coûts indirects (temps humain) | 1 | 3 | 2 | 5 | 4 |
| Disponibilité et résilience | 2 | 2 | 3 | 4 | 4 |
| Sécurité et confidentialité | 3 | 4 | 3 | 3 | 3 |
| Localisation et circulation des données | 5 | 5 | 4 | 2 | 3 |
| Performances attendues | 4 | 4 | 4 | 4 | 4 |
| Réversibilité et portabilité | 4 | 5 | 4 | 3 | 4 |
| Charge de maintenance | 1 | 3 | 2 | 5 | 4 |
| Compétences nécessaires | 1 | 3 | 2 | 4 | 3 |
| Capacité de reprise par un autre administrateur | 2 | 3 | 2 | 4 | 4 |

## 3. Justification critère par critère

### Nombre de composants à exploiter [H]
- **A** : 11 conteneurs de la pile Supabase [F] (`specs/deployment-baseline.md:27`) + proxy + hôte + système + mises à jour de la pile.
- **A-min** : proxy, API, base (3) + hôte. L'amincissement de la pile Supabase doit être vérifié ; sinon un fournisseur d'identité distinct.
- **B** : A ou A-min plus Cloudflare (consoles) et un tunnel ou une règle d'accès.
- **C** : zéro serveur, trois consoles (code, plateforme de données, Cloudflare) + fournisseur de courrier.
- **D** : C + une copie de sauvegarde hors fournisseur + un petit environnement auto-hébergé de qualification (déjà existant [F]).

### Dépendances externes
A et A-min dépendent surtout de l'hôte et d'un service de courrier ; B ajoute Cloudflare ; C et D ajoutent la plateforme de données (verrou fournisseur modéré : base standard,
authentification à exporter).

### Complexité de déploiement
A : ordonnancement de 11 services, mise à jour de la pile en bloc, configuration de passerelle (RBAC) à maintenir. A-min : un fichier Compose court. B : plus un tunnel.
C/D : déploiement par commande (fonctions, migrations) ; la **migration initiale n'est pas triviale** : l'exécuteur actuel exige un superutilisateur et `pg_control_system()` ;
un amorçage spécifique à la plateforme est à écrire et qualifier (`backend/docs/identity-rollout.md:19-24`) [F].

### Coûts directs [H]
Aucun montant n'est affirmé. Structure : A/A-min/B = hôte (existant ou loué) + domaine + courrier ; C/D = abonnement du plan de données avec restauration à l'instant donné (à confirmer) +
domaine + courrier. Hypothèse de travail : tous restent modestes face au coût humain ; **C/D sont plus chers en trésorerie, moins en heures**.

### Coûts indirects (humains), heures par mois en régime [H]
A 8–15 ; A-min 4–8 ; B 5–10 ; C 1–3 ; D 2–5. Elles incluent mises à jour, revue des alertes, restauration d'essai trimestrielle, gestion des comptes, incidents mineurs.
Hors développement. Hors rotation d'astreinte (aucune astreinte 24/7 n'est visée, `ideas/observability.md:16`).

### Disponibilité et résilience
A, A-min : un seul hôte = point de défaillance unique, redémarrage et restauration à la main. B : frontends hors panne de l'hôte, mais l'API reste unique. C : redondance du fournisseur
(niveau à vérifier, voir §6), dépendance à sa disponibilité. D : mêmes avantages que C, plus la possibilité de reconstituer un service minimal depuis la copie.
Repli commun quel que soit le scénario : PDF de la dernière publication ; Glisse v1 reste la référence au démarrage.

### Sécurité et confidentialité
A : grande surface (passerelle, pooleur, Studio, Realtime, Storage, Edge Runtime) à durcir ; ligne de base interdit déjà la publication « en bloc » (`deployment-baseline.md:54`).
A-min : surface réduite, mais patching des couches (système, runtime, base) à la charge du club. C/D : correctifs gérés par le fournisseur, mais **les données de mineurs sont chez un tiers** (région,
sous-traitants, accès du fournisseur, contrat) : voir porte G1.

### Localisation et circulation des données
A/A-min : sous contrôle direct. B : les frontends sont statiques (aucune donnée personnelle) ; la circulation passe par un tunnel Cloudflare si utilisé (à vérifier : le trafic transite par Cloudflare).
C/D : dépend de la région choisie ; l'accès administrateur du fournisseur est un facteur. **À trancher avant toute donnée réelle.**

### Performances attendues
Non discriminantes : le volume est faible (§5). Latence : A/A-min/B dépendent de la liaison de l'hôte ; C/D de la région. La contrainte « visible en 5 minutes » (`specs/family-schedule.md`, Q10)
se satisfait d'un rafraîchissement périodique.

### Réversibilité et portabilité
Base PostgreSQL standard dans tous les cas (`pg_dump`). Le point d'attention de C/D est l'authentification (comptes) ; atténuation : `external_identity` sépare l'identifiant du fournisseur du compte
(M02) [F]. L'API en gestionnaire web-standard limite l'attache au runtime (fonction managée ou conteneur).

### Charge de maintenance, compétences, reprise
A : administration système, conteneurs, base, pile complète, TLS, sauvegarde ; profil rare dans une association. C/D : surtout gestion de comptes, migrations et surveillance ; reprise possible par un
développeur web généraliste avec une documentation d'exploitation. B/A-min : intermédiaires.

## 4. Points forts et points faibles par scénario

| | Pour | Contre |
|---|---|---|
| **A** | Maîtrise complète ; environnement déjà qualifié [F] ; pas d'abonnement | Charge maximale ; hôte unique ; restauration non éprouvée ; mise à jour de pile complexe ; dépendance à la personne qui détient l'hôte |
| **A-min** | Simple à raisonner, peu de surface, coût minimal, portable | Toujours un hôte à administrer ; l'authentification à construire ou assembler ; aucune pile qualifiée aujourd'hui |
| **B** | Frontends robustes et rapides ; origine non exposée si tunnel sortant | Deux consoles + hôte ; la charge d'A demeure |
| **C** | Moins d'opérations ; correctifs et sauvegardes gérés ; reprise facile | Dépendance fournisseur ; données de mineurs chez un tiers ; limites de fonctions (durée, mémoire) pour des transactions longues ; verrou d'authentification ; schéma à adapter (bootstrap) |
| **D** | Conserve les avantages de C, borne le verrou (copie hors fournisseur, API portable), garde l'environnement existant pour la qualification | Plus de pièces que C ; discipline de copie de sauvegarde ; cohérence documentaire à tenir |

## 5. Hypothèses de dimensionnement

Données réelles absentes. Trois hypothèses de charge, **toutes [H]** :

| | Petite | Moyenne | Grande |
|---|---:|---:|---:|
| Patineurs | 150 | 400 | 1 000 |
| Familles actives | 100 | 300 | 700 |
| Personnel et coachs avec accès | 10 | 25 | 40 |
| Semaines publiées par saison | 40 | 40 | 40 |
| Lectures de semaine / famille / semaine | 5 | 8 | 12 |
| Activités par semaine (ordre de grandeur) [F : maquette = 134] | 130 | 200 | 400 |

Calculs d'ordre de grandeur [H] :

- **Charge utile d'une semaine** : 100–400 activités × 300–500 octets ≈ 30–200 ko en JSON, 5–30 ko compressés.
- **Trafic annuel de lecture** (Grande) : 700 × 12 × 40 × 30 ko ≈ 10 Go ; (Petite) ≈ 0,5 Go. Négligeable pour tout fournisseur.
- **Pointe** : après une publication, 10 à 20 % des familles consultent en quelques minutes ; (Grande) ≈ 70–140 consultations en 5 minutes, soit moins de 1 requête/s en moyenne,
  quelques requêtes/s en pointe. Avec rafraîchissement toutes les 5 minutes des vues ouvertes (`specs/family-schedule.md`), quelques dizaines de requêtes simultanées au plus.
- **Écritures** : édition par quelques personnes, quelques centaines d'enregistrements par semaine ; l'archive de sources est limitée à 16 Mo par fichier (`backend/importer/src/constants.mjs`).
- **Stockage de la base** : quelques dizaines de Mo par saison hors archives de sources ; < 1 Go même en incluant le journal d'audit et les archives sur plusieurs saisons.
- **Calcul** : une instance de 1–2 vCPU et 1–2 Go suffit largement ; aucune mise en cache applicative n'est nécessaire au-delà de l'ETag HTTP.

Conclusion [H] : **le dimensionnement n'est pas un critère de décision.** À réviser dès que des chiffres réels (effectifs, fréquence de consultation) existent.

## 6. Éléments à vérifier à l'extérieur (non traités)

1. Région, sous-traitants, contrat de traitement des données du plan de données managé, adéquation pour des données de mineurs en Suisse.
2. Niveau de sauvegarde (restauration à l'instant donné, rétention), politique d'inactivité (mise en pause d'un projet gratuit), limites de connexions, de durée de fonction.
3. Tarifs de : plan de données, hôte virtuel, domaine, courrier transactionnel, supervision externe.
4. Conditions du tunnel de Cloudflare (nature du trafic, données en transit, limites).
5. Possibilité d'amincir la pile Supabase auto-hébergée (désactiver Studio, Realtime, Storage, PostgREST, Edge Runtime) sans perdre l'authentification ; support de cette configuration.
6. Export des comptes (algorithme de hachage des mots de passe, identifiants) vers un autre fournisseur ou vers un module `identity`.
7. Engagement de disponibilité des services (SLA) et historique d'incidents des fournisseurs retenus.
8. Statut juridique du club, signataire du contrat, propriétaire des comptes.

## 7. Recommandation et conditions

1. **Cible : D**, sous réserve des vérifications 1, 2 et 3.
2. **Repli : A-min**, si 1, 2 ou 3 échoue.
3. **Ne pas promouvoir A (pile complète) en production** : elle n'apporte rien que A-min ne donne et multiplie les composants (le dépôt n'utilise ni Storage, ni Realtime, ni l'API de données sur le schéma `axel`).
4. Quel que soit le choix : API en gestionnaire `Request → Response`, base standard sans extension propriétaire, sauvegarde logique quotidienne copiée hors fournisseur,
   comptes (code source, hébergeur, plateforme de données, domaine) détenus par l'association avec au moins deux administrateurs.
5. Décision à arbitrer avec DB : J3 (amorçage hébergé), J4 (version et extensions), J7 (restauration).
