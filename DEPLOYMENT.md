# Deploiement production ROYAL WEAR (a valider avant mise en ligne)

Aucune valeur secrete ne doit etre commitee. Tout se configure dans le gestionnaire de secrets de l'hebergeur.

## Exigences hebergeur
- Node.js 24+ (`node:sqlite`), ou Docker (voir `Dockerfile`, image `node:24-slim`)
- HTTPS (TLS gere par l'hebergeur/reverse proxy)
- Volume persistant monte sur `/data` (base SQLite + photos). Sans volume, commandes et photos sont perdues a chaque redeploiement.
- UNE seule instance (SQLite : pas de mise a l'echelle horizontale)

## Variables a definir
| Variable | Role |
|---|---|
| NODE_ENV=production | active les controles d'origine stricts |
| PUBLIC_URL | URL HTTPS publique |
| ROYAL_DB_PATH | ex. /data/royalwear.sqlite |
| ROYAL_UPLOADS_DIR | ex. /data/uploads |
| ROYAL_ADMIN_EMAIL / ROYAL_ADMIN_PASSWORD | creation du compte proprietaire au 1er demarrage (12+ car.) ; retirer le mot de passe ensuite |
| SMTP_HOST, SMTP_PORT=465, SMTP_USER, SMTP_PASSWORD, SMTP_FROM | emails (TLS implicite, facultatif si Gmail 1 clic) |
| DEXPAY_MODE, DEXPAY_API_KEY, DEXPAY_API_SECRET, DEXPAY_WEBHOOK_SECRET | paiements Wave, Orange Money et Carte bancaire via DexPay (ou configurable dans Admin → Paramètres) |
| ROYAL_ORDERS_EMAIL | adresse de reception des commandes |

## Verification apres deploiement
1. `/api/health` repond et indique SMTP configure.
2. Connexion `/admin/login`.
3. Ajouter un vrai produit avec photo (verifier qu'elle survit a un redemarrage).
4. Passer une commande de test reelle (a supprimer/annuler ensuite), verifier photo + details dans l'admin, historique de statut, emails.
