# ROYAL WEAR — Since 2026

Boutique immersive ROYAL WEAR et panneau d’administration intégré.

## Lancer en local

Prérequis : Node.js 24 ou plus récent (le serveur utilise `node:sqlite`). Dans PowerShell, depuis la racine du dépôt :

```powershell
$env:ROYAL_ADMIN_EMAIL = "votre-adresse-admin@example.com"
$secure = Read-Host "Choisissez un mot de passe administrateur de 12 caractères minimum" -AsSecureString
$env:ROYAL_ADMIN_PASSWORD = [System.Net.NetworkCredential]::new("", $secure).Password
node .\outputs\royalwear-admin\server.mjs
```

Ouvrir ensuite :

- Boutique : http://localhost:4177/
- Administration : http://localhost:4177/admin/login
- Santé du serveur : http://localhost:4177/api/health

La boutique doit être servie par ce serveur pour envoyer les commandes. L’ouverture directe du fichier `outputs/index.html` ne connecte pas le panier à la base de données.

## Avant le lancement commercial

- Ajouter les vrais produits, photos, SKU, variantes et stocks dans l’administration.
- Configurer les frais et zones de livraison.
- Configurer un expéditeur SMTP vérifié et l’adresse de réception des commandes.
- Choisir un hébergement HTTPS avec stockage persistant pour SQLite et les photos.
- Un prestataire de paiement carte ou portefeuille mobile n’est pas encore intégré ; les moyens prévus sont paiement à la livraison et transfert manuel.

Les secrets de production doivent rester dans le gestionnaire de secrets de l’hébergeur. Le modèle sans valeurs réelles est dans `outputs/royalwear-admin/.env.example`.

Voir `outputs/royalwear-admin/README.md` pour les détails du serveur, des emails et des commandes.


## Local rapide

- Lancer : `.\start-local.ps1` (demande l'email et le mot de passe admin au premier demarrage).
- Catalogue initial : les 20 produits actifs et leurs photos (`outputs/seed/`) sont importés automatiquement au premier démarrage lorsque la base `work/royalwear.sqlite` est neuve.
- Tester le parcours de commande sur une base jetable : `node tests/e2e.mjs` (aucun email envoye, aucune donnee conservee).
- Deploiement : voir `DEPLOYMENT.md` (a faire plus tard).
