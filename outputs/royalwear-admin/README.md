# ROYAL WEAR store and admin

## Local start

Requires Node.js 24 or newer (built-in node:sqlite; no npm packages).

From PowerShell, in the project folder:

    $env:ROYAL_ADMIN_EMAIL = "your-admin-email@example.com"
    $secure = Read-Host "Create the first owner password (12+ characters)" -AsSecureString
    $env:ROYAL_ADMIN_PASSWORD = [System.Net.NetworkCredential]::new("", $secure).Password
    node .\outputs\royalwear-admin\server.mjs

On the first run, the server provisions the owner account and creates the SQLite database at work\royalwear.sqlite. Once provisioned, the owner credentials remain in the database; later starts do not reset the password. Open http://localhost:4177/ for the shop and http://localhost:4177/admin/login for administration.

Keep the database, SMTP settings and admin password out of source control. Set ROYAL_DB_PATH to a persistent volume in deployment. Use HTTPS and NODE_ENV=production behind a TLS reverse proxy. Configure PUBLIC_URL to the public HTTPS origin.

## Real transactional email

Email notifications are sent over SMTP with implicit TLS on port 465. Set SMTP_HOST, SMTP_PORT=465, SMTP_USER, SMTP_PASSWORD, SMTP_FROM (an address verified by the mail provider), and optionally ROYAL_ORDERS_EMAIL. You can also set the orders inbox from Store Settings. The health endpoint and admin settings page report whether transport configuration exists. A status change is still recorded if email is unavailable; the API response/log reports that it was not sent.

## Commerce and catalog

The admin product editor writes products, real SKU variants, color/size combinations, per-variant prices, stock, and image URLs/galleries to SQLite. The storefront loads only active database products from /api/store/products; unconfigured visual concepts stay preview-only and cannot be added to the bag. Checkout validates available SKU stock in an immediate SQLite transaction, decrements inventory, records the pending order and customer, and accepts an Idempotency-Key to prevent duplicate orders.

The configured payment methods currently support cash on delivery and manual transfer. There is no card/wallet gateway connected yet. Do not advertise online card payment until a payment provider account, API credentials, callback URL and settlement details have been configured and verified.

## Operational limits before launch

The administration and SQLite workflow are real, but external service setup is required before live operations: first owner credentials, a verified SMTP sender and inbox, HTTPS hosting with persistent storage, real products/photos/SKUs/stock, shipping zones and fees, and a selected payment provider if online payments are required. The dashboard starts empty; it does not generate sample sales or customers.

