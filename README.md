# JITALCRM

CRM privé et installable (PC + mobile) pour Andy, Francesca et Younes.

## Lancer en local

```bash
python3 -m http.server 8137   # puis ouvrir http://localhost:8137
```

L'application doit être servie en HTTPS (ou `localhost`) : le chiffrement, l'installation et la connexion à Drive en dépendent.

## Principe : chacun son CRM, personne n'est admin sur personne

- Chaque personne crée son compte (prénom, identifiant, e-mail, mot de passe) et en est l'unique administrateur.
- Les données de chacun sont chiffrées (AES-256-GCM, clé dérivée PBKDF2 310 000 tours de l'identifiant + mot de passe). Sans eux, personne ne peut les lire, y compris l'équipe technique. Aucune récupération possible en cas d'oubli.
- Le CRM de Francesca porte les contacts clients (nom, prénom, téléphone, e-mail, nom du projet…). Chaque compte dispose du même outil.

## Fonctions

- **Clients** et **projets** (lien en ligne cliquable, par ex. `gabon-conect.vercel.app`), commandes, livraisons, messages (WhatsApp / SMS / e-mail).
- **Devis** : formule (vitrine, option 2, boutique…), nombre de pages, options, remise, prix imposé, acompte ; texte prérempli modifiable (les `{mots}` se remplissent tout seuls) ou page blanche ; aperçu / PDF ; envoi ; accepté → commande.
- **Prospection** : import CSV/JSON (GitalServe, Maps…), uniquement les commerces sans site web.
- **Drive** : deux boutons discrets en haut — enregistrer sur son propre Drive (dossier caché de l'application, coffre déjà chiffré) et réinitialiser (envoi vérifié sur Drive, puis effacement de l'appareil). « Restaurer depuis mon Drive » sur l'écran de connexion.
- Exemple traitable fourni à chaque nouveau compte : *Gabon Connect Service*, sans prix.
- Application installable (PWA), mode hors ligne, verrouillage automatique.

## Brancher Google Drive (une seule fois)

Créer dans Google Cloud Console un « ID client OAuth » de type *Application Web* (origine = l'adresse de JITALCRM, API Google Drive activée), puis le saisir dans l'application (icône Drive) ou dans `js/config.js`. Chacun se connecte ensuite avec son propre compte Google. Scope demandé : `drive.appdata` uniquement.

## Règle d'or pour GitHub

Ne jamais déposer de données clients dans le dépôt : il ne contient que le code. `bureau.html` est une page décor publique, sans aucune donnée.

## À venir

1. **Espace commun en temps réel** (les trois voient et modifient les mêmes projets : nom, commande, avancement, livraison — sans données personnelles des clients).
2. Confirmation par e-mail et synchronisation chiffrée PC ↔ mobile.
3. Connexion directe à GitalServe, assistant IA, recherche Google Maps automatisée.
