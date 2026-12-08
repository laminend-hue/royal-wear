// Test de bout en bout LOCAL. Base temporaire jetable, aucun SMTP, aucun email reel.
// Usage: node tests/e2e.mjs
import { spawn } from "node:child_process";
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import crypto from "node:crypto";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rw-e2e-"));
const port = 4999, base = `http://localhost:${port}`;
const pwd = crypto.randomBytes(12).toString("hex"), email = "test-admin@example.invalid";
const env = { ...process.env, PORT: String(port), ROYAL_DB_PATH: path.join(tmp, "db.sqlite"), ROYAL_UPLOADS_DIR: path.join(tmp, "up"), ROYAL_ADMIN_EMAIL: email, ROYAL_ADMIN_PASSWORD: pwd };
for (const k of ["SMTP_HOST","SMTP_USER","SMTP_PASSWORD","SMTP_FROM","ROYAL_ORDERS_EMAIL","NODE_ENV"]) delete env[k];
const srv = spawn(process.execPath, ["outputs/royalwear-admin/server.mjs"], { env, stdio: ["ignore","pipe","pipe"] });
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const hdr = { "Content-Type": "application/json", Origin: base };
const j = async (p, o = {}) => { const r = await fetch(base + p, { ...o, headers: { ...hdr, ...(o.headers||{}) } }); let b = null; try { b = await r.json(); } catch {} return { r, b }; };
try {
  for (let i = 0; i < 50; i++) { try { await fetch(base + "/api/health"); break; } catch { await new Promise(r => setTimeout(r, 200)); } }
  ok((await j("/api/health")).b?.ok, "health");
  const bad = await j("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password: "wrong" }) });
  ok(bad.r.status === 401, "mauvais mot de passe refuse");
  const lg = await j("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password: pwd }) });
  ok(lg.r.status === 200, "connexion admin");
  const cookie = lg.r.headers.get("set-cookie").split(";")[0]; const A = { Cookie: cookie, "X-CSRF-Token": lg.b.csrfToken };
  ok((await j("/api/admin/products", { method: "POST", body: "{}" })).r.status !== 201, "creation produit sans session refusee");
  const empty = await j("/api/store/products"); ok(!(empty.b.products||[]).length, "catalogue vide au depart (aucune donnee fictive)");
  const ov0 = (await j("/api/admin/overview", { headers: A })).b;
  ok(ov0.analytics && ov0.analytics.total_visits === 0 && ov0.analytics.unique_visitors === 0 && ov0.analytics.product_views === 0 && ov0.analytics.unconverted_carts_count === 0, "analytics demarre a zero");
  const pr = await j("/api/admin/products", { method: "POST", headers: A, body: JSON.stringify({ name: "TEST produit", category: "clothing", price_fcfa: 10000, variants: [{ sku: "TEST-N-M", color: "Noir", size: "M", stock: 2, image_url: "https://example.invalid/a.jpg" }, { sku: "TEST-N-L", color: "Noir", size: "L", stock: 0 }] }) });
  ok(pr.r.status === 201, "produit + variantes crees"); const vs = pr.b.product.variants, vM = vs.find(v => v.sku === "TEST-N-M");
  await j("/api/admin/settings", { method: "PUT", headers: A, body: JSON.stringify({ settings: { shipping_fee_fcfa: 2000 } }) });
  const order = (qty, key) => j("/api/orders", { method: "POST", headers: { "Idempotency-Key": key }, body: JSON.stringify({ items: [{ variant_id: vM.id, quantity: qty }], customer: { name: "Client Test", email: "client@example.invalid", phone: "770000000" }, address: { street: "1 rue test", city: "Dakar" }, payment_method: "cash_on_delivery" }) });
  ok((await order(3, "k0")).r.status === 409, "stock insuffisant refuse");
  const o1 = await order(2, "k1"); ok(o1.r.status === 201 && o1.b.order.total_fcfa === 22000, "commande creee, total = 2x10000 + 2000 livraison");
  ok((await order(2, "k1")).b?.duplicate === true, "idempotence (pas de doublon)");
  ok((await order(1, "k2")).r.status === 409, "stock epuise apres commande");
  const list = await j("/api/admin/orders", { headers: A }); const oid = list.b.orders[0].id;
  const det = (await j("/api/admin/orders/" + oid, { headers: A })).b.order;
  ok(det.items[0].sku === "TEST-N-M" && det.items[0].image_url, "admin: details article + photo + SKU");
  const st = await j("/api/admin/orders/" + oid, { method: "PATCH", headers: A, body: JSON.stringify({ status: "Confirmed", note: "ok" }) });
  ok(st.r.status === 200, "changement de statut");
  const det2 = (await j("/api/admin/orders/" + oid, { headers: A })).b.order; ok(JSON.stringify(det2).includes("Confirmed") && JSON.stringify(det2).includes("Pending"), "historique de statut");
  ok((await j("/api/admin/orders/" + oid, { method: "PATCH", headers: { Cookie: cookie }, body: JSON.stringify({ status: "Shipped" }) })).r.status === 403, "CSRF requis");
  const ca = await j("/api/admin/orders/" + oid, { method: "PATCH", headers: A, body: JSON.stringify({ status: "Cancelled" }) });
  const p2 = (await j("/api/admin/products", { headers: A })).b.products[0].variants.find(v => v.sku === "TEST-N-M");
  ok(ca.r.status === 200 && p2.stock === 2, "annulation restitue le stock");
  const pub = await j("/api/store/products"); ok((pub.b.products||[]).some(p => p.name === "TEST produit"), "produit admin visible sur la boutique");
  ok((await j("/api/contact", { method: "POST", body: JSON.stringify({ name: "Visiteur", email: "v@example.invalid", message: "Bonjour test" }) })).r.status === 201, "message de contact envoye depuis la boutique");
  ok((await j("/api/contact", { method: "POST", body: JSON.stringify({ name: "", email: "x", message: "" }) })).r.status === 400, "message invalide refuse");
  const ms = await j("/api/admin/messages", { headers: A }); ok(ms.b.messages.length === 1 && ms.b.unread === 1, "message visible dans l'admin (non lu)");
  await j("/api/admin/messages/" + ms.b.messages[0].id, { method: "PATCH", headers: A, body: JSON.stringify({ status: "read" }) });
  ok((await j("/api/admin/messages", { headers: A })).b.unread === 0, "marquer comme lu");
  ok((await j("/api/admin/messages")).r.status === 401 || (await j("/api/admin/messages")).r.status === 403, "messages non accessibles sans session");  // multi-couleurs, plusieurs photos par couleur, promo, retrait de variante
  const png = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000001e221bc330000000049454e44ae426082", "hex");
  const up = async () => (await fetch(base + "/api/admin/uploads", { method: "POST", headers: { "Content-Type": "image/png", Origin: base, Cookie: cookie, "X-CSRF-Token": lg.b.csrfToken }, body: png })).json();
  const u1 = await up(), u2 = await up(), u3 = await up(); ok(u1.url && u2.url && u3.url, "upload de plusieurs photos");
  ok((await fetch(base + u1.url)).status === 200, "photo uploadee servie par le serveur");
  const mp = await j("/api/admin/products", { method: "POST", headers: A, body: JSON.stringify({ name: "TEST multi", category: "sneakers", price_fcfa: 20000, promo_fcfa: 15000, variants: [
    { sku: "M-BLK-40", color: "Noir", size: "40", stock: 5, image_url: u1.url, gallery: [u1.url, u2.url] },
    { sku: "M-BLK-41", color: "Noir", size: "41", stock: 5, image_url: u1.url, gallery: [u1.url, u2.url] },
    { sku: "M-WHT-40", color: "Blanc", size: "40", stock: 3, image_url: u3.url, gallery: [u3.url] }] }) });
  ok(mp.r.status === 201, "produit multi-couleurs cree");
  const sp = (await j("/api/store/products")).b.products.find(p => p.name === "TEST multi");
  const noir = sp.variants.find(v => v.sku === "M-BLK-40"), blanc = sp.variants.find(v => v.sku === "M-WHT-40");
  ok(noir.gallery.length === 2 && blanc.gallery.length === 1 && noir.gallery[0] !== blanc.gallery[0], "boutique: galerie differente par couleur");
  ok(noir.unit_price_fcfa === 15000, "boutique: prix promo applique");
  const op = await j("/api/orders", { method: "POST", headers: { "Idempotency-Key": "promo1" }, body: JSON.stringify({ items: [{ variant_id: noir.id, quantity: 2 }], customer: { name: "C", email: "c@example.invalid", phone: "1" }, address: { street: "s", city: "Dakar" } }) });
  ok(op.b.order.total_fcfa === 30000 + 2000, "commande: prix promo + livraison");
  const upd = await j("/api/admin/products/" + mp.b.product.id, { method: "PUT", headers: A, body: JSON.stringify({ name: "TEST multi", category: "sneakers", price_fcfa: 20000, promo_fcfa: 15000, active: true, variants: [{ sku: "M-BLK-40", color: "Noir", size: "40", stock: 9, image_url: u1.url, gallery: [u1.url] }] }) });
  const sp2 = (await j("/api/store/products")).b.products.find(p => p.name === "TEST multi");
  ok(upd.r.status === 200 && sp2.variants.length === 1 && sp2.variants[0].stock === 9, "modification: variante retiree masquee sur boutique, stock mis a jour");
  const badPromo = await j("/api/admin/products", { method: "POST", headers: A, body: JSON.stringify({ name: "BadPromo", category: "clothing", price_fcfa: 10000, promo_fcfa: 12000, variants: [{ sku: "BP-1", color: "Noir", size: "M", stock: 1 }] }) });
  ok(badPromo.r.status === 400, "promo >= prix de base refusee");
  const inact = await j("/api/admin/products", { method: "POST", headers: A, body: JSON.stringify({ name: "Brouillon", category: "clothing", price_fcfa: 10000, active: false, variants: [{ sku: "DR-1", color: "Noir", size: "M", stock: 1 }] }) });
  ok(inact.r.status === 201 && !(await j("/api/store/products")).b.products.some(p => p.name === "Brouillon"), "produit inactif cree reste masque de la boutique");
  ok(!!(await j("/api/admin/overview", { headers: A })).b.latest[0]?.id, "overview.latest inclut id commande");
  await j("/api/admin/settings", { method: "PUT", headers: A, body: JSON.stringify({ settings: { delivery_zones: [{ name: "Dakar Plateau", fee_fcfa: 1500 }, { name: "Almadies", fee_fcfa: 3000 }] } }) });
  const badZone = await j("/api/orders", { method: "POST", headers: { "Idempotency-Key": "zone-bad" }, body: JSON.stringify({ items: [{ variant_id: noir.id, quantity: 1 }], customer: { name: "Z", email: "z@example.invalid", phone: "771112233" }, address: { street: "Rue 1", city: "Dakar", zone: "Inconnue" }, payment_method: "cash_on_delivery" }) });
  ok(badZone.r.status === 400, "zone de livraison invalide refusee");
  const okZone = await j("/api/orders", { method: "POST", headers: { "Idempotency-Key": "zone-ok" }, body: JSON.stringify({ items: [{ variant_id: noir.id, quantity: 1 }], customer: { name: "Z", email: "z@example.invalid", phone: "771112233" }, address: { street: "Rue 1", city: "Dakar", zone: "Almadies" }, payment_method: "cash_on_delivery" }) });
  ok(okZone.r.status === 201 && okZone.b.order.total_fcfa === 15000 + 3000, "zone de livraison applique son tarif");
  await j("/api/admin/settings", { method: "PUT", headers: A, body: JSON.stringify({ settings: { delivery_zones: [], shipping_fee_fcfa: 2500 } }) });
  const fallbackZone = await j("/api/orders", { method: "POST", headers: { "Idempotency-Key": "zone-fb" }, body: JSON.stringify({ items: [{ variant_id: noir.id, quantity: 1 }], customer: { name: "Z2", email: "z2@example.invalid", phone: "771112234" }, address: { street: "Rue 2", city: "Dakar" }, payment_method: "cash_on_delivery" }) });
  ok(fallbackZone.r.status === 201 && fallbackZone.b.order.total_fcfa === 15000 + 2500, "sans zone, fallback sur shipping_fee_fcfa");
  const ev = (body) => j("/api/analytics/event", { method: "POST", body: JSON.stringify(body) });
  ok((await ev({ visitor_id: "x", type: "page_view" })).r.status === 400, "evenement analytics visitor_id invalide refuse");
  ok((await ev({ visitor_id: "visitor-alpha-0001", type: "hack" })).r.status === 400, "type analytics invalide refuse");
  await ev({ visitor_id: "visitor-alpha-0001", type: "page_view" });
  await ev({ visitor_id: "visitor-alpha-0001", type: "product_view", product_id: mp.b.product.id });
  await ev({ visitor_id: "visitor-alpha-0001", type: "add_to_cart", product_id: mp.b.product.id, cart: [{ variant_id: noir.id, quantity: 2 }] });
  await ev({ visitor_id: "visitor-alpha-0001", type: "checkout_start", cart: [{ variant_id: noir.id, quantity: 2 }] });
  await ev({ visitor_id: "visitor-beta-0002", type: "page_view" });
  await ev({ visitor_id: "visitor-beta-0002", type: "product_view", product_id: mp.b.product.id });
  await ev({ visitor_id: "visitor-beta-0002", type: "add_to_cart", product_id: mp.b.product.id, cart: [{ variant_id: noir.id, quantity: 1 }] });
  const ordBeta = await j("/api/orders", { method: "POST", headers: { "Idempotency-Key": "beta-1" }, body: JSON.stringify({ visitor_id: "visitor-beta-0002", items: [{ variant_id: noir.id, quantity: 1 }], customer: { name: "Beta", email: "beta@example.invalid", phone: "772223344" }, address: { street: "Rue B", city: "Dakar" }, payment_method: "cash_on_delivery" }) });
  ok(ordBeta.r.status === 201, "commande visiteur beta enregistree");
  await ev({ visitor_id: "visitor-gamma-0003", type: "page_view" });
  await ev({ visitor_id: "visitor-gamma-0003", type: "add_to_cart", product_id: mp.b.product.id, cart: [{ variant_id: noir.id, quantity: 1 }] });
  await ev({ visitor_id: "visitor-gamma-0003", type: "cart_sync", cart: [] });
  const ov1 = (await j("/api/admin/overview", { headers: A })).b.analytics;
  ok(ov1.total_visits === 3 && ov1.unique_visitors === 3, "compteur visites et visiteurs uniques exact (3/3)");
  ok(ov1.product_views === 2 && ov1.add_to_cart_events === 3 && ov1.checkout_starts === 1, "compteurs vues produits, ajouts panier et debuts commande exacts");
  ok(ov1.unconverted_carts_count === 1 && ov1.recent_unconverted_carts.length === 1 && ov1.recent_unconverted_carts[0].subtotal_fcfa === 30000, "seul le panier non finalise du visiteur 1 apparait (30000 FCFA)");
  ok(ov1.top_viewed_products.length >= 1 && ov1.top_viewed_products[0].views === 2, "produits les plus vus remonte bien TEST multi");
  ok(ov1.conversion_rate > 0, "taux de conversion calcule > 0");
  const cssRes = await fetch(base + "/admin/admin.css");
  ok(cssRes.status === 200 && (cssRes.headers.get("content-type") || "").includes("text/css"), "GET /admin/admin.css sert bien du CSS");
  for (const p of ["/", "/admin/login"]) {
    const r = await fetch(base + p);
    const csp = r.headers.get("content-security-policy") || "";
    ok(r.status === 200 && csp.includes("fonts.googleapis.com") && csp.includes("fonts.gstatic.com"), "CSP Google Fonts OK sur " + p);
  }
  for (const p of ["/assets/royalwear-opening.mp4", "/store.js", "/assets/emblem.png", "/assets/logo.jpg", "/assets/logo-transparent.png"]) { const r = await fetch(base + p); ok(r.status === 200, "GET " + p); }
  for (const p of ["/assets/hero-luxury.jpg", "/assets/royal-texture.jpg", "/assets/manifesto-luxury.jpg", "/assets/story-luxury.jpg"]) { const r = await fetch(base + p); ok(r.status === 200 && (r.headers.get("content-type") || "").includes("image/jpeg"), "GET " + p + " (image/jpeg)"); }
  // Admin CRUD freedom tests
  const reuse = await j("/api/admin/products", { method: "POST", headers: A, body: JSON.stringify({ name: "SKU Reutilise", category: "accessories", price_fcfa: 5000, variants: [{ sku: "M-BLK-41", color: "Noir", size: "", stock: 3, image_url: u2.url, gallery: [u2.url] }] }) });
  ok(reuse.r.status === 201, "SKU retire reutilisable sur un autre produit");
  const tOff = await j("/api/admin/products/" + reuse.b.product.id, { method: "PATCH", headers: A, body: JSON.stringify({ active: false }) });
  const tListOff = (await j("/api/store/products")).b.products;
  ok(tOff.r.status === 200 && tOff.b.product.variants.length === 1 && !tListOff.some(x => x.id === reuse.b.product.id), "PATCH desactive produit en gardant ses variantes");
  const tOn = await j("/api/admin/products/" + reuse.b.product.id, { method: "PATCH", headers: A, body: JSON.stringify({ active: true }) });
  const tListOn = (await j("/api/store/products")).b.products;
  ok(tOn.r.status === 200 && tListOn.some(x => x.id === reuse.b.product.id), "PATCH reactive produit sur boutique");
  const permDel = await j("/api/admin/products/" + reuse.b.product.id + "?permanent=1", { method: "DELETE", headers: A });
  ok(permDel.r.status === 200 && !(await j("/api/admin/products", { headers: A })).b.products.some(x => x.id === reuse.b.product.id), "DELETE permanent=1 supprime produit definitivement");
  const reopen = await j("/api/admin/orders/" + oid, { method: "PATCH", headers: A, body: JSON.stringify({ status: "Confirmed", note: "reouverture" }) });
  const vAfterReopen = (await j("/api/admin/products", { headers: A })).b.products.find(x => x.name === "TEST produit").variants.find(v => v.sku === "TEST-N-M");
  ok(reopen.r.status === 200 && vAfterReopen.stock === 0, "reouverture commande annulee re-deduit le stock");
  const delOrd = await j("/api/admin/orders/" + oid, { method: "DELETE", headers: A });
  const vAfterDelOrd = (await j("/api/admin/products", { headers: A })).b.products.find(x => x.name === "TEST produit").variants.find(v => v.sku === "TEST-N-M");
  ok(delOrd.r.status === 200 && vAfterDelOrd.stock === 2, "suppression commande restitue le stock");
  const delMsg = await j("/api/admin/messages/" + ms.b.messages[0].id, { method: "DELETE", headers: A });
  ok(delMsg.r.status === 200 && (await j("/api/admin/messages", { headers: A })).b.messages.length === 0, "DELETE message supprime message");
  const custs = (await j("/api/admin/customers", { headers: A })).b.customers;
  const custWithOrder = custs.find(x => x.orders > 0);
  const custFree = custs.find(x => x.orders === 0);
  const patchCust = await j("/api/admin/customers/" + custFree.id, { method: "PATCH", headers: A, body: JSON.stringify({ name: "Client Modifie", phone: "779999999" }) });
  ok(patchCust.r.status === 200 && patchCust.b.customer.name === "Client Modifie", "PATCH client modifie fiche client");
  ok((await j("/api/admin/customers/" + custWithOrder.id, { method: "DELETE", headers: A })).r.status === 409, "DELETE client avec commande refuse (409)");
  ok((await j("/api/admin/customers/" + custFree.id, { method: "DELETE", headers: A })).r.status === 200, "DELETE client sans commande OK");
  const pwd2 = "NewAdminPass99";
  ok((await j("/api/auth/change-password", { method: "POST", headers: A, body: JSON.stringify({ currentPassword: pwd, newPassword: pwd2 }) })).r.status === 200, "changement mot de passe admin");
  ok((await j("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password: pwd }) })).r.status === 401, "ancien mot de passe refuse");
  const lg2 = await j("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password: pwd2 }) });
  ok(lg2.r.status === 200, "connexion avec nouveau mot de passe OK");
  const A2 = { Cookie: lg2.r.headers.get("set-cookie").split(";")[0], "X-CSRF-Token": lg2.b.csrfToken };
  ok((await j("/api/admin/analytics", { method: "DELETE", headers: A2 })).r.status === 200, "DELETE analytics reinitialise stats");
  const ov2 = (await j("/api/admin/overview", { headers: A2 })).b.analytics;
  ok(ov2.total_visits === 0 && ov2.unconverted_carts_count === 0, "analytics bien a zero apres reset");
} catch (e) { console.error(e); fails++; }
srv.kill(); await new Promise(r => setTimeout(r, 500)); fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails ? `${fails} ECHEC(S)` : "TOUT OK"); process.exit(fails ? 1 : 0);
