"use strict";
var csrfToken = "",
  currentUserInfo = null,
  currentPage = "overview",
  allProducts = [],
  allOrders = [],
  allCustomers = [],
  salesPeriod = "day",
  orderRefreshTimer = null;

var orderFilters = { q: "", status: "", from: "", to: "" };
var productFilters = { q: "", cat: "", state: "" };
var customerFilter = "";

var rolePerms = {
  owner: ["*"],
  admin: ["overview", "orders", "products", "customers", "messages", "emails", "settings", "audit"],
  manager: ["overview", "orders", "products", "customers", "messages"],
  fulfillment: ["overview", "orders"],
};

var $ = function (s) { return document.querySelector(s); };
var $$ = function (s) { return Array.from(document.querySelectorAll(s)); };
function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}
function money(n) { return new Intl.NumberFormat("fr-FR").format(Number(n || 0)) + " FCFA"; }
function statusLabel(s) {
  return { Pending: "En attente", Confirmed: "Confirmée", Processing: "En préparation", Shipped: "Expédiée", Delivered: "Livrée", Cancelled: "Annulée", Refunded: "Remboursée" }[s] || s;
}
function catLabel(c) {
  return { clothing: "Vêtements", watches: "Montres", sneakers: "Sneakers", accessories: "Accessoires" }[c] || c;
}
function payMethodLabel(m) {
  return { paydunya_wave: "Wave (PayDunya)", cash_on_delivery: "Paiement à la livraison", manual_transfer: "Virement / transfert manuel" }[m] || m;
}
function payStatusLabel(s) {
  return { unpaid: "Non payée", paid: "Payée / vérifiée", refunded: "Remboursée" }[s] || s;
}
function roleLabel(r) {
  return { owner: "Propriétaire", admin: "Administrateur", manager: "Gestionnaire", fulfillment: "Préparation" }[r] || r;
}
function emailKeyLabel(k) {
  return { received: "Commande reçue", confirmed: "Commande confirmée", cancelled: "Commande annulée", processing: "Commande en préparation", shipped: "Commande expédiée", delivered: "Commande livrée", payment: "Paiement reçu", needs_info: "Demande d’informations" }[k] || k;
}
var defaultEmailTemplates = {
  received: { subject: "Commande reçue", body: "Nous avons bien reçu votre commande {{number}}. Total : {{total}} FCFA. En attente de validation." },
  confirmed: { subject: "Commande confirmée", body: "Votre commande {{number}} est confirmée. Total : {{total}} FCFA." },
  cancelled: { subject: "Commande annulée", body: "Votre commande {{number}} a été annulée. {{note}}" },
  processing: { subject: "Commande en préparation", body: "Votre commande {{number}} est en cours de préparation." },
  shipped: { subject: "Commande expédiée", body: "Votre commande {{number}} a été expédiée. {{note}}" },
  delivered: { subject: "Commande livrée", body: "Votre commande {{number}} a bien été livrée. Merci pour votre confiance." },
  payment: { subject: "Paiement reçu", body: "Le paiement de votre commande {{number}} est confirmé. Total : {{total}} FCFA." },
  needs_info: { subject: "Information complémentaire demandée", body: "Merci de nous répondre au sujet de la commande {{number}} : {{note}}" },
};
var cachedEmailTemplates = null;
async function loadEmailTemplatesOnce() {
  if (cachedEmailTemplates) return cachedEmailTemplates;
  var map = Object.assign({}, defaultEmailTemplates);
  if (currentUserInfo && canAccessPage(currentUserInfo.role, "emails")) {
    try {
      var d = await api("/api/admin/emails");
      (d.templates || []).forEach(function (t) {
        if (t && t.key) map[t.key] = { subject: t.subject || "", body: t.body || "" };
      });
    } catch {}
  }
  cachedEmailTemplates = map;
  return map;
}
function buildGmailUrl(to, subject, body) {
  return "https://mail.google.com/mail/?view=cm&fs=1&to="
    + encodeURIComponent(String(to || "").trim())
    + "&su=" + encodeURIComponent(String(subject || "").trim())
    + "&body=" + encodeURIComponent(String(body || "").trim());
}
function orderTemplateKeyForStatus(status, paymentStatus, prevPaymentStatus) {
  if (paymentStatus === "paid" && prevPaymentStatus && prevPaymentStatus !== "paid" && status === "Pending") return "payment";
  return { Pending: "received", Confirmed: "confirmed", Processing: "processing", Shipped: "shipped", Delivered: "delivered", Cancelled: "cancelled", Refunded: "cancelled" }[status] || "received";
}
function formatBrandedPlainEmail(greeting, bodyLines) {
  var parts = [
    "ROYAL WEAR — MAISON DE LUXE · DAKAR",
    "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━",
    "",
    greeting || "Bonjour,",
    "",
  ];
  (Array.isArray(bodyLines) ? bodyLines : [bodyLines]).forEach(function (line) {
    if (line !== null && line !== undefined) parts.push(line);
  });
  parts.push("", "Bien cordialement,", "La Maison ROYAL WEAR", "Dakar · Sénégal");
  return parts.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
function renderPreviewEmailHtml(title, greeting, introText, detailsHtml) {
  var logoSrc = location.origin + "/assets/emblem.png";
  var paras = String(introText || "").split(/\n{2,}/).map(function (p) { return p.trim(); }).filter(Boolean).map(function (p) {
    return '<p style="margin:0 0 14px;font-size:14px;line-height:1.72;color:#30302b">' + esc(p).replace(/\n/g, "<br>") + "</p>";
  }).join("");
  return '<div style="background:#f7f7f4;padding:24px 12px;border-radius:12px;font-family:Arial,Helvetica,sans-serif;color:#171714">'
    + '<div style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #e6e5de;border-radius:14px;overflow:hidden">'
    + '<div style="padding:26px 24px 18px;text-align:center;border-bottom:1px solid #ecece5;background:#fbfbf8">'
    + '<img src="' + esc(logoSrc) + '" alt="ROYAL WEAR" width="70" style="display:block;margin:0 auto 10px;width:70px;height:auto">'
    + '<div style="font-size:19px;font-weight:800;letter-spacing:3px;color:#171714">ROYAL WEAR</div>'
    + '<div style="margin-top:5px;font-size:10px;letter-spacing:2px;color:#77776e">MAISON DE LUXE · DAKAR · DEPUIS 2026</div>'
    + "</div>"
    + '<div style="padding:24px 24px 20px">'
    + '<h2 style="margin:0 0 16px;font-size:20px;line-height:1.3;color:#171714">' + esc(title || "ROYAL WEAR") + "</h2>"
    + (greeting ? '<p style="margin:0 0 14px;font-size:14px;font-weight:600;color:#171714">' + esc(greeting) + "</p>" : "")
    + paras
    + (detailsHtml || "")
    + '<div style="margin-top:22px;padding-top:16px;border-top:1px solid #ecece5;font-size:13px;line-height:1.7;color:#4a4a43">Bien cordialement,<br><strong style="color:#171714">La Maison ROYAL WEAR</strong><br><span style="font-size:11px;color:#77776e">Dakar · Sénégal</span></div>'
    + "</div></div></div>";
}
function buildOrderEmail(o, key, note) {
  var map = cachedEmailTemplates || defaultEmailTemplates;
  var tpl = map[key] || defaultEmailTemplates[key] || { subject: "Mise à jour ROYAL WEAR — {{number}}", body: "Mise à jour de votre commande {{number}}. {{note}}" };
  var fmt = function (n) { return new Intl.NumberFormat("fr-FR").format(Number(n || 0)); };
  var total = fmt(o.total_fcfa), subtotal = fmt(o.subtotal_fcfa), shipping = fmt(o.shipping_fcfa);
  var items = o.items || [];
  var itemsText = items.map(function (it) {
    return "• " + it.product_name + " (" + it.color + (it.size ? " · " + it.size : "") + ") × " + it.quantity + " — " + fmt(it.line_total_fcfa) + " FCFA";
  }).join("\n");
  var a = o.address || {};
  var addrText = [a.street, a.zone, a.city, a.country].filter(Boolean).join(", ");
  var payText = payMethodLabel(o.payment_method);
  var stFr = statusLabel(o.status);
  var fill = function (s) {
    return String(s || "")
      .replaceAll("{{number}}", o.number || "")
      .replaceAll("{{total}}", total)
      .replaceAll("{{subtotal}}", subtotal)
      .replaceAll("{{shipping}}", shipping)
      .replaceAll("{{customer_name}}", o.customer_name || "")
      .replaceAll("{{items}}", itemsText)
      .replaceAll("{{address}}", addrText)
      .replaceAll("{{payment_method}}", payText)
      .replaceAll("{{note}}", note || "");
  };
  var subject = fill(tpl.subject).trim() || ("Commande " + (o.number || "") + " — ROYAL WEAR");
  var intro = fill(tpl.body).trim();
  var greeting = o.customer_name ? ("Bonjour " + o.customer_name + ",") : "Bonjour,";
  var lines = String(tpl.body || "").includes("{{items}}")
    ? [intro]
    : [
      intro,
      "",
      "RÉCAPITULATIF DE VOTRE COMMANDE",
      "Numéro : " + (o.number || ""),
      "Statut : " + stFr,
      "",
      itemsText,
      "",
      "Sous-total : " + subtotal + " FCFA",
      "Livraison  : " + shipping + " FCFA",
      "Total      : " + total + " FCFA",
      addrText ? ("\nAdresse de livraison : " + addrText) : null,
      "Mode de paiement     : " + payText,
    ];
  var body = formatBrandedPlainEmail(greeting, lines);
  return { subject: subject, body: body, url: buildGmailUrl(o.customer_email, subject, body) };
}
function openGmail(url) {
  var w = window.open(url, "_blank", "noopener");
  return !!w;
}
function toast(s) {
  var e = $("#toast");
  if (!e) return;
  e.textContent = s;
  e.classList.add("show");
  setTimeout(function () { e.classList.remove("show"); }, 2800);
}
function isOwnerOrAdmin() {
  return currentUserInfo && (currentUserInfo.role === "owner" || currentUserInfo.role === "admin");
}
function canAccessPage(role, page) {
  var list = rolePerms[role] || [];
  return list.includes("*") || list.includes(page);
}
function stopOrderPolling() {
  if (orderRefreshTimer) {
    clearInterval(orderRefreshTimer);
    orderRefreshTimer = null;
  }
}
async function refreshCsrf() {
  try {
    var r = await fetch("/api/auth/csrf");
    if (!r.ok) return false;
    var d = await r.json();
    if (d && d.csrfToken) {
      csrfToken = d.csrfToken;
      sessionStorage.setItem("rwcsrf", csrfToken);
      return true;
    }
  } catch {}
  return false;
}
async function api(url, opts, retried) {
  opts = Object.assign({}, opts || {});
  opts.method = opts.method || "GET";
  opts.headers = Object.assign({ "Content-Type": "application/json" }, opts.headers || {});
  if (opts.method !== "GET" && csrfToken) opts.headers["X-CSRF-Token"] = csrfToken;
  var r = await fetch(url, opts);
  var d = await r.json().catch(function () { return {}; });
  if (r.status === 401) {
    currentUserInfo = null;
    stopOrderPolling();
    $("#app").classList.add("hidden");
    $("#login-screen").classList.remove("hidden");
    throw Error("Session expirée. Reconnectez-vous.");
  }
  if (r.status === 403 && !retried && opts.method !== "GET" && /csrf/i.test(d.error || "")) {
    if (await refreshCsrf()) return api(url, opts, true);
  }
  if (!r.ok) throw Error(d.error || "Erreur serveur");
  return d;
}
function inferImageMime(file) {
  var t = String((file && file.type) || "").trim().toLowerCase();
  if (t === "image/jpg") return "image/jpeg";
  if (t === "image/jpeg" || t === "image/png" || t === "image/webp") return t;
  var name = String((file && file.name) || "").toLowerCase();
  if (/\.jpe?g$/.test(name)) return "image/jpeg";
  if (/\.png$/.test(name)) return "image/png";
  if (/\.webp$/.test(name)) return "image/webp";
  return t || "application/octet-stream";
}
async function uploadPhoto(file, retried) {
  var mime = inferImageMime(file);
  var r = await fetch("/api/admin/uploads", {
    method: "POST",
    headers: { "X-CSRF-Token": csrfToken, "Content-Type": mime },
    body: file,
  });
  var d = await r.json().catch(function () { return {}; });
  if (r.status === 401) {
    currentUserInfo = null;
    stopOrderPolling();
    $("#app").classList.add("hidden");
    $("#login-screen").classList.remove("hidden");
    throw Error("Session expirée. Reconnectez-vous.");
  }
  if (r.status === 403 && !retried && /csrf/i.test(d.error || "")) {
    if (await refreshCsrf()) return uploadPhoto(file, true);
  }
  if (!r.ok) throw Error(d.error || "Envoi de la photo impossible");
  return d.url;
}
function message(id, text) { $(id).textContent = text || ""; }

var resetToken = new URLSearchParams(location.search).get("reset");
if (resetToken) {
  $(".login-card h1").textContent = "Nouveau mot de passe.";
  $(".subcopy").textContent = "Choisissez un mot de passe solide d’au moins 12 caractères.";
  $("#login-email").closest("label").classList.add("hidden");
  $("#forgot-link").classList.add("hidden");
  $("#login-password").setAttribute("minlength", "12");
  $("#login-password").autocomplete = "new-password";
  $("#login-form button[type=submit]").firstChild.textContent = "Réinitialiser le mot de passe ";
}

$("#login-form").addEventListener("submit", async function (e) {
  e.preventDefault();
  message("#login-message", "");
  try {
    if (resetToken) {
      await api("/api/auth/reset", { method: "POST", body: JSON.stringify({ token: resetToken, password: $("#login-password").value }) });
      message("#login-message", "Mot de passe mis à jour. Vous pouvez maintenant vous connecter.");
      history.replaceState(null, "", "/admin/login");
      resetToken = null;
      $("#login-email").closest("label").classList.remove("hidden");
      $("#forgot-link").classList.remove("hidden");
      $("#login-password").removeAttribute("minlength");
      $("#login-password").autocomplete = "current-password";
      $(".login-card h1").textContent = "Connexion admin.";
      $(".subcopy").textContent = "Connectez-vous à l’espace de gestion sécurisé.";
      $("#login-form button[type=submit]").firstChild.textContent = "Connexion ";
      return;
    }
    var d = await api("/api/auth/login", { method: "POST", body: JSON.stringify({ email: $("#login-email").value, password: $("#login-password").value }) });
    csrfToken = d.csrfToken;
    sessionStorage.setItem("rwcsrf", csrfToken);
    startApp(d);
  } catch (err) {
    message("#login-message", err.message);
  }
});

$("#forgot-link").addEventListener("click", async function () {
  var email = $("#login-email").value.trim();
  if (!email) { message("#login-message", "Saisissez votre adresse email puis réessayez."); return; }
  try {
    var d = await api("/api/auth/forgot", { method: "POST", body: JSON.stringify({ email: email }) });
    message("#login-message", d.message);
  } catch (e) {
    message("#login-message", e.message);
  }
});

async function doLogout() {
  try { await api("/api/auth/logout", { method: "POST", body: "{}" }); } catch (e) {}
  csrfToken = "";
  currentUserInfo = null;
  stopOrderPolling();
  sessionStorage.removeItem("rwcsrf");
  var mb = $("#modal-backdrop");
  if (mb) mb.remove();
  $("#app").classList.add("hidden");
  $("#login-screen").classList.remove("hidden");
}
$("#logout").addEventListener("click", doLogout);
if ($("#logout-top")) $("#logout-top").addEventListener("click", doLogout);
if ($("#profile-btn")) $("#profile-btn").addEventListener("click", openAccountModal);

function startApp(u) {
  currentUserInfo = u;
  $("#login-screen").classList.add("hidden");
  $("#app").classList.remove("hidden");
  $("#profile-email").textContent = u.email || "Admin";
  $$(".owner-only").forEach(function (e) { e.classList.toggle("hidden", u.role !== "owner"); });
  $$(".side-link").forEach(function (b) {
    var page = b.dataset.page;
    var ok = canAccessPage(u.role, page) && (!b.classList.contains("owner-only") || u.role === "owner");
    b.classList.toggle("hidden", !ok);
  });
  if (canAccessPage(u.role, "messages")) {
    api("/api/admin/messages").then(function (d) { setMsgBadge(d.unread); }).catch(function () {});
  }
  if (!canAccessPage(u.role, currentPage)) currentPage = "overview";
  openPage(currentPage);
}

$$(".side-link").forEach(function (b) {
  b.addEventListener("click", function () { openPage(b.dataset.page); });
});

var pageTitles = {
  overview: "Tableau de bord",
  orders: "Commandes",
  products: "Produits",
  customers: "Clients",
  messages: "Messages",
  emails: "Modèles d’emails",
  settings: "Paramètres",
  team: "Accès & rôles",
  audit: "Journal d’activité",
};

async function openPage(name) {
  currentPage = name;
  if (name === "orders" && !orderRefreshTimer) {
    orderRefreshTimer = setInterval(function () {
      if (!currentUserInfo || currentPage !== "orders" || document.visibilityState !== "visible") return;
      if ($("#modal-backdrop")) return;
      var tb = document.querySelector("#page-content .toolbar");
      if (tb && tb.contains(document.activeElement)) return;
      ordersPage($("#page-content"));
    }, 15000);
  }
  $$(".side-link").forEach(function (b) { b.classList.toggle("active", b.dataset.page === name); });
  $("#page-title").textContent = pageTitles[name] || name;
  var c = $("#page-content");
  c.innerHTML = '<div class="empty">Chargement…</div>';
  try {
    if (name === "overview") await overview(c);
    if (name === "orders") await ordersPage(c);
    if (name === "products") await productsPage(c);
    if (name === "customers") await customersPage(c);
    if (name === "messages") await messagesPage(c);
    if (name === "emails") await emailsPage(c);
    if (name === "settings") await settingsPage(c);
    if (name === "team") await teamPage(c);
    if (name === "audit") await auditPage(c);
  } catch (e) {
    c.innerHTML = '<div class="panel empty"><b>Impossible de charger</b>' + esc(e.message) + "</div>";
  }
}

function head(title, sub, action) {
  return '<div class="page-head"><div><div class="eyebrow2">ROYAL WEAR / ' + esc(pageTitles[currentPage] || currentPage) + "</div><h1>" + title + "</h1><p>" + sub + "</p></div>" + (action || "") + "</div>";
}
function stat(label, value, sub) {
  return '<div class="stat"><div class="micro">' + label + "</div><strong>" + value + "</strong><small>" + sub + "</small></div>";
}
function barsChart(data) {
  if (!data.length) return '<div class="empty"><b>Aucune vente enregistrée</b>Dès qu’une commande est passée, le graphique se met à jour depuis la base.</div>';
  var max = Math.max.apply(null, [1].concat(data.map(function (x) { return x.revenue_fcfa; })));
  return '<div class="bars">' + data.map(function (x) {
    var h = Math.max(2, Number(x.revenue_fcfa) / max * 85);
    return '<div class="bar" style="height:' + h + '%" title="' + esc(x.day) + " : " + money(x.revenue_fcfa) + '"><span>' + esc(String(x.day || "").slice(5)) + "</span></div>";
  }).join("") + "</div>";
}
function visitsChart(data) {
  if (!data.length) return '<div class="empty"><b>Aucune visite enregistrée pour le moment</b>Le graphique se remplit dès les premières visites sur la boutique.</div>';
  var max = Math.max.apply(null, [1].concat(data.map(function (x) { return x.visits; })));
  return '<div class="bars">' + data.map(function (x) {
    var h = Math.max(3, Number(x.visits) / max * 85);
    return '<div class="bar" style="height:' + h + '%" title="' + esc(x.day) + " : " + x.visits + " visites (" + x.visitors + ' visiteurs)"><span>' + esc(String(x.day || "").slice(5)) + "</span></div>";
  }).join("") + "</div>";
}

function modal(html) {
  var old = $("#modal-backdrop");
  if (old) old.remove();
  var x = document.createElement("div");
  x.id = "modal-backdrop";
  x.className = "modal-backdrop";
  x.innerHTML = '<div class="modal">' + html + "</div>";
  var downOnBackdrop = false;
  x.addEventListener("mousedown", function (e) { downOnBackdrop = (e.target === x); });
  x.addEventListener("click", function (e) {
    if ((e.target === x && downOnBackdrop) || e.target.closest(".modal-close")) x.remove();
    downOnBackdrop = false;
  });
  document.body.appendChild(x);
  return x;
}
document.addEventListener("keydown", function (e) {
  if (e.key === "Escape") {
    var mb = $("#modal-backdrop");
    if (mb) mb.remove();
  }
});
function showModalError(x, msg) {
  var box = x.querySelector("#modal-error");
  if (!box) {
    box = document.createElement("div");
    box.id = "modal-error";
    box.className = "modal-error";
    box.setAttribute("role", "alert");
    var mEl = x.querySelector(".modal");
    if (mEl) mEl.appendChild(box);
  }
  box.textContent = msg || "";
  box.classList.toggle("show", !!msg);
  if (msg) box.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function openAccountModal() {
  var u = currentUserInfo || {};
  var x = modal(
    '<div class="modal-head"><div><div class="eyebrow2">COMPTE ADMINISTRATEUR</div><h2>Mon compte</h2></div><button class="modal-close">×</button></div>'
    + '<p style="margin:0 0 14px"><b>' + esc(u.email || "—") + '</b> · <span class="subcell" style="display:inline">' + esc(roleLabel(u.role || "")) + "</span></p>"
    + '<div class="panel-title" style="margin-bottom:8px"><h3>Changer mon mot de passe</h3></div>'
    + '<label class="field">Mot de passe actuel<input id="acc-cur-pwd" type="password" autocomplete="current-password"></label>'
    + '<label class="field">Nouveau mot de passe (8 caractères min.)<input id="acc-new-pwd" type="password" minlength="8" autocomplete="new-password"></label>'
    + '<label class="field">Confirmer le nouveau mot de passe<input id="acc-new-pwd2" type="password" minlength="8" autocomplete="new-password"></label>'
    + '<div id="modal-error" class="modal-error" role="alert"></div>'
    + '<div class="toolbar"><button type="button" class="btn lime" id="acc-save-pwd">Mettre à jour le mot de passe</button><button type="button" class="btn danger toolbar-spacer" id="acc-logout">Se déconnecter</button></div>'
  );
  x.querySelector("#acc-logout").onclick = doLogout;
  x.querySelector("#acc-save-pwd").onclick = async function () {
    showModalError(x, "");
    var cur = x.querySelector("#acc-cur-pwd").value;
    var np1 = x.querySelector("#acc-new-pwd").value;
    var np2 = x.querySelector("#acc-new-pwd2").value;
    if (!cur) return showModalError(x, "Saisissez votre mot de passe actuel.");
    if (np1.length < 8) return showModalError(x, "Le nouveau mot de passe doit contenir au moins 8 caractères.");
    if (np1 !== np2) return showModalError(x, "Les deux nouveaux mots de passe ne correspondent pas.");
    var btn = this;
    btn.disabled = true;
    try {
      await api("/api/auth/change-password", { method: "POST", body: JSON.stringify({ currentPassword: cur, newPassword: np1 }) });
      x.remove();
      toast("Mot de passe mis à jour");
    } catch (e) {
      btn.disabled = false;
      showModalError(x, e.message);
    }
  };
}

async function overview(c) {
  var d = await api("/api/admin/overview?period=" + salesPeriod), counts = d.counts || {}, a = d.analytics || {};
  $("#pending-badge").textContent = counts.Pending || 0;
  var viewedHtml = (a.top_viewed_products && a.top_viewed_products.length)
    ? '<div class="table-wrap"><table><thead><tr><th>Produit</th><th>Vues</th><th>Visiteurs</th><th>Panier</th></tr></thead><tbody>'
      + a.top_viewed_products.map(function (x) {
        return "<tr><td>" + esc(x.product_name) + "</td><td>" + x.views + "</td><td>" + x.unique_viewers + "</td><td>" + x.add_to_carts + "</td></tr>";
      }).join("") + "</tbody></table></div>"
    : '<div class="empty">Aucun produit consulté pour le moment.</div>';
  var carts = a.recent_unconverted_carts || [];
  var cartsHtml = carts.length
    ? '<div class="table-wrap"><table><thead><tr><th>Statut</th><th>Articles</th><th>Qté</th><th>Montant</th><th>Dernière activité</th></tr></thead><tbody>'
      + carts.map(function (x) {
        var itemsDesc = (x.items || []).map(function (it) {
          return esc(it.product_name) + ' <span class="subcell" style="display:inline">(' + esc(it.color) + (it.size ? " · " + esc(it.size) : "") + " × " + it.quantity + ")</span>";
        }).join("<br>");
        return "<tr><td>" + (x.abandoned ? '<span class="status pending">Abandonné</span>' : '<span class="status processing">En cours</span>') + "</td><td>" + itemsDesc + "</td><td>" + x.item_count + "</td><td>" + money(x.subtotal_fcfa) + "</td><td>" + new Date(x.updated_at).toLocaleString("fr-FR") + "</td></tr>";
      }).join("") + "</tbody></table></div>"
    : '<div class="empty">Aucun panier abandonné ou en cours.</div>';

  var headAction = '<div class="actions-cell"><button class="btn" id="refresh-overview">Actualiser</button>'
    + (isOwnerOrAdmin() ? '<button class="btn danger" id="reset-analytics">Réinitialiser les stats</button>' : "")
    + "</div>";

  c.innerHTML = '<section class="dashboard-brand"><div class="dashboard-brand-word">ROYAL <i>WEAR</i><sup>®</sup></div><div class="dashboard-brand-meta"><span>ADMINISTRATION · DAKAR</span><b>DEPUIS 2026</b></div></section>'
    + head("Tableau de bord", "Les indicateurs reflètent les commandes, visites et paniers enregistrés.", headAction)
    + '<div class="stats">'
    + stat("TOTAL COMMANDES", d.total || 0, "Toutes périodes")
    + stat("EN ATTENTE", counts.Pending || 0, "À valider")
    + stat("CONFIRMÉES", counts.Confirmed || 0, "Validées")
    + stat("CHIFFRE D’AFFAIRES", money(d.revenue_fcfa), "Paiements enregistrés")
    + '</div><div class="stats">'
    + stat("EN PRÉPARATION", counts.Processing || 0, "En cours")
    + stat("EXPÉDIÉES", counts.Shipped || 0, "En livraison")
    + stat("LIVRÉES", counts.Delivered || 0, "Terminées")
    + stat("ANNULÉES", counts.Cancelled || 0, "Annulées")
    + '</div><div class="eyebrow2" style="margin:24px 0 10px">FRÉQUENTATION · PRODUITS VUS · PANIERS ABANDONNÉS</div><div class="stats">'
    + stat("VISITEURS UNIQUES", a.unique_visitors || 0, (a.visitors_today || 0) + " aujourd’hui · " + (a.total_visits || 0) + " visites")
    + stat("PRODUITS VUS", a.product_views || 0, (a.add_to_cart_events || 0) + " ajouts panier · " + (a.checkout_starts || 0) + " débuts commande")
    + stat("PANIERS NON FINALISÉS", a.unconverted_carts_count || 0, (a.abandoned_carts_count || 0) + " abandonnés (+30 min) · " + (a.active_carts_count || 0) + " en cours")
    + stat("VALEUR PANIERS / CONVERSION", money(a.unconverted_value_fcfa || 0), "Conversion : " + (a.conversion_rate || 0) + "%")
    + '</div><div class="two-col"><div class="panel"><div class="panel-title"><h3>Visites</h3><small>' + (salesPeriod === "week" ? "12 semaines" : salesPeriod === "month" ? "12 mois" : "30 jours") + '</small></div><div class="chart-box">' + visitsChart(a.visits_series || []) + '</div></div><div class="panel"><div class="panel-title"><h3>Produits les plus vus</h3><small>PAR VUES</small></div>' + viewedHtml + '</div></div><div class="panel"><div class="panel-title"><h3>Paniers abandonnés & en cours</h3><small>POTENTIEL : ' + money(a.unconverted_value_fcfa || 0) + "</small></div>" + cartsHtml + '</div><div class="two-col"><div class="panel"><div class="panel-title"><h3>Ventes</h3><select id="sales-period"><option value="day">Par jour</option><option value="week">Par semaine</option><option value="month">Par mois</option></select></div><div class="chart-box">' + barsChart(d.sales || []) + '</div></div><div class="panel"><div class="panel-title"><h3>Meilleures ventes</h3><small>PAR QUANTITÉ</small></div>' + (d.best && d.best.length ? '<div class="table-wrap"><table><thead><tr><th>Produit</th><th>Qté</th><th>Ventes</th></tr></thead><tbody>' + d.best.map(function (x) { return "<tr><td>" + esc(x.product_name) + "</td><td>" + x.quantity + "</td><td>" + money(x.revenue_fcfa) + "</td></tr>"; }).join("") + "</tbody></table></div>" : '<div class="empty">Aucun article vendu pour le moment.</div>') + '</div></div><div class="panel" id="overview-latest"><div class="panel-title"><h3>Derniers clients & commandes</h3><button class="btn" id="go-orders">Voir les commandes</button></div>' + latestTable(d.latest || []) + "</div>";

  $("#go-orders").onclick = function () { openPage("orders"); };
  $("#refresh-overview").onclick = function () { overview(c); };
  if ($("#reset-analytics")) {
    $("#reset-analytics").onclick = async function () {
      if (!confirm("Effacer l’historique des visites, vues produits et paniers enregistrés ?")) return;
      try {
        await api("/api/admin/analytics", { method: "DELETE" });
        toast("Statistiques réinitialisées");
        overview(c);
      } catch (e) { toast(e.message); }
    };
  }
  $("#sales-period").value = salesPeriod;
  $("#sales-period").onchange = function () { salesPeriod = this.value; overview(c); };
  $("#overview-latest").addEventListener("click", function (e) {
    var tr = e.target.closest("tbody tr");
    if (tr && tr.dataset.orderId) showOrder(tr.dataset.orderId);
  });
}

function latestTable(rows) {
  return rows.length
    ? '<div class="table-wrap"><table><thead><tr><th>Commande</th><th>Client</th><th>Statut</th><th>Total</th><th>Date</th></tr></thead><tbody>'
      + rows.map(function (r) {
        return '<tr data-order-id="' + esc(r.id || "") + '" style="cursor:pointer"><td>' + esc(r.number) + "</td><td>" + esc(r.customer_name) + "</td><td>" + badge(r.status) + "</td><td>" + money(r.total_fcfa) + "</td><td>" + new Date(r.created_at).toLocaleDateString("fr-FR") + "</td></tr>";
      }).join("") + "</tbody></table></div>"
    : '<div class="empty"><b>Aucune commande client</b>Les nouvelles commandes apparaîtront ici dès qu’un client validera son panier.</div>';
}
function badge(s) { return '<span class="status ' + esc(String(s || "").toLowerCase()) + '">' + esc(statusLabel(s)) + "</span>"; }

async function ordersPage(c) {
  var params = new URLSearchParams();
  if (orderFilters.q) params.set("q", orderFilters.q);
  if (orderFilters.status) params.set("status", orderFilters.status);
  if (orderFilters.from) params.set("from", orderFilters.from);
  if (orderFilters.to) params.set("to", orderFilters.to);
  var d = await api("/api/admin/orders?" + params.toString());
  allOrders = d.orders || [];
  if (!orderFilters.status && !orderFilters.q && !orderFilters.from && !orderFilters.to) {
    $("#pending-badge").textContent = allOrders.filter(function (x) { return x.status === "Pending"; }).length;
  }
  c.innerHTML = head("Commandes", "Recherche et suivi des commandes clients.")
    + '<div class="toolbar"><input id="order-q" placeholder="N° commande, client ou email"><select id="order-status"><option value="">Tous les statuts</option>'
    + ["Pending", "Confirmed", "Processing", "Shipped", "Delivered", "Cancelled", "Refunded"].map(function (x) {
      return '<option value="' + x + '">' + esc(statusLabel(x)) + "</option>";
    }).join("")
    + '</select><input id="order-from" type="date" aria-label="Date début"><input id="order-to" type="date" aria-label="Date fin">'
    + '<button class="btn dark" id="filter-orders">Filtrer</button><button class="btn" id="reset-orders">Réinitialiser</button></div>'
    + '<div class="panel" id="orders-panel">' + latestTable(allOrders) + "</div>";

  $("#order-q").value = orderFilters.q;
  $("#order-status").value = orderFilters.status;
  $("#order-from").value = orderFilters.from;
  $("#order-to").value = orderFilters.to;

  function syncFilters() {
    orderFilters.q = $("#order-q").value.trim();
    orderFilters.status = $("#order-status").value;
    orderFilters.from = $("#order-from").value;
    orderFilters.to = $("#order-to").value;
  }
  $("#filter-orders").onclick = function () { syncFilters(); ordersPage(c); };
  $("#reset-orders").onclick = function () {
    orderFilters = { q: "", status: "", from: "", to: "" };
    ordersPage(c);
  };
  $("#order-q").onkeydown = function (e) { if (e.key === "Enter") { e.preventDefault(); syncFilters(); ordersPage(c); } };
  $("#order-status").onchange = function () { syncFilters(); ordersPage(c); };
  $("#order-from").onchange = function () { syncFilters(); ordersPage(c); };
  $("#order-to").onchange = function () { syncFilters(); ordersPage(c); };
  $("#orders-panel").addEventListener("click", function (e) {
    var tr = e.target.closest("tbody tr");
    if (tr && tr.dataset.orderId) showOrder(tr.dataset.orderId);
  });
}

async function showOrder(id) {
  try {
    await loadEmailTemplatesOnce();
    var o = (await api("/api/admin/orders/" + encodeURIComponent(id))).order;
    var a = o.address || {};
    var addr = [a.street, a.zone, a.city, a.country].filter(Boolean).join(", ");
    var initGmail = buildOrderEmail(o, orderTemplateKeyForStatus(o.status, o.payment_status, o.payment_status), "");
    var x = modal(
      '<div class="modal-head"><div><div class="eyebrow2">COMMANDE / ' + esc(o.number) + "</div><h2>" + esc(o.customer_name) + '</h2></div><button class="modal-close">×</button></div>'
      + '<div class="field-row"><div><b>' + esc(o.customer_email) + '</b><span class="subcell">' + esc(o.customer_phone) + "</span><p>" + esc(addr || "—") + "</p></div>"
      + "<div>" + badge(o.status) + "<p>" + new Date(o.created_at).toLocaleString("fr-FR") + "</p><p>Paiement · " + esc(payMethodLabel(o.payment_method)) + " / " + esc(payStatusLabel(o.payment_status)) + "</p></div></div>"
      + '<div class="panel-title"><h3>Articles</h3><b>' + money(o.total_fcfa) + '</b></div><div class="order-items">'
      + o.items.map(function (i) {
        return '<div class="order-line order-item-line">' + (i.image_url ? '<img class="order-item-photo" src="' + esc(i.image_url) + '" alt="' + esc(i.product_name) + '">' : '<div class="order-item-photo empty-photo">RW</div>') + '<span class="order-item-copy"><b>' + esc(i.product_name) + '</b><small class="subcell">' + esc(i.color) + " · " + esc(i.size || "Unique") + " × " + i.quantity + " · SKU " + esc(i.sku) + '</small><small class="subcell">' + money(i.unit_price_fcfa) + " chaque</small></span><b>" + money(i.line_total_fcfa) + "</b></div>";
      }).join("")
      + '</div><div class="order-line" style="margin-top:10px"><span>Sous-total : ' + money(o.subtotal_fcfa) + " · Livraison : " + money(o.shipping_fcfa) + "</span><b>Total : " + money(o.total_fcfa) + "</b></div>"
      + '<div class="field-row"><label class="field">Statut<select id="order-new-status">'
      + ["Pending", "Confirmed", "Processing", "Shipped", "Delivered", "Cancelled", "Refunded"].map(function (s) {
        return '<option value="' + s + '" ' + (o.status === s ? "selected" : "") + ">" + esc(statusLabel(s)) + "</option>";
      }).join("")
      + '</select></label><label class="field">Statut du paiement<select id="order-payment-status"><option value="unpaid">Non payée</option><option value="paid">Payée / vérifiée</option><option value="refunded">Remboursée</option></select></label></div>'
      + '<div class="field-row"><label class="field">Adresse (rue)<input id="order-street" value="' + esc(a.street || "") + '"></label><label class="field">Zone de livraison<input id="order-zone" value="' + esc(a.zone || "") + '"></label></div>'
      + '<div class="field-row"><label class="field">Ville<input id="order-city" value="' + esc(a.city || "") + '"></label><label class="field">Note / message client<input id="order-note" placeholder="Message facultatif pour le client"></label></div>'
      + '<div id="modal-error" class="modal-error" role="alert"></div>'
      + '<div class="toolbar">'
      + (o.status === "Pending" ? '<button class="btn lime" id="quick-confirm-order">✓ Valider & ouvrir Gmail ↗</button>' : "")
      + '<button class="btn ' + (o.status === "Pending" ? "dark" : "lime") + '" id="save-order">Enregistrer</button>'
      + '<a class="btn dark" id="open-order-gmail" href="' + esc(initGmail.url) + '" target="_blank" rel="noopener">Envoyer dans Gmail ↗</a>'
      + '<a class="btn" id="ask-info-gmail" href="' + esc(buildOrderEmail(o, "needs_info", "").url) + '" target="_blank" rel="noopener">Demander une info (Gmail) ↗</a>'
      + (isOwnerOrAdmin() ? '<button class="btn danger toolbar-spacer" id="delete-order">Supprimer la commande</button>' : "")
      + "</div>"
      + '<div class="micro" style="margin-top:8px">Emails enregistrés pour cette commande</div>'
      + ((o.email_logs && o.email_logs.length)
        ? o.email_logs.map(function (el) {
          return '<p class="subcell">' + (el.status === "sent" ? '<span class="status confirmed">Envoyé</span>' : '<span class="status cancelled">Échec</span>') + " · <b>" + esc(el.subject) + "</b> → " + esc(el.recipient) + " · " + new Date(el.created_at).toLocaleString("fr-FR") + (el.error ? " (" + esc(el.error) + ")" : "") + "</p>";
        }).join("")
        : '<p class="subcell">Utilisez les boutons « Ouvrir Gmail ↗ » ci-dessus pour envoyer directement depuis votre adresse Gmail.</p>')
      + '<div class="micro" style="margin-top:10px">Historique des statuts</div>'
      + o.history.map(function (h) {
        return '<p class="subcell">' + esc(h.old_status ? statusLabel(h.old_status) : "Nouvelle") + " → " + esc(statusLabel(h.new_status)) + " · " + new Date(h.created_at).toLocaleString("fr-FR") + " " + esc(h.note) + "</p>";
      }).join("")
    );
    x.querySelector("#order-payment-status").value = o.payment_status;
    function currentDraftOrder(forcedStatus) {
      return Object.assign({}, o, {
        status: forcedStatus || x.querySelector("#order-new-status").value,
        payment_status: x.querySelector("#order-payment-status").value,
        address: {
          street: x.querySelector("#order-street").value.trim(),
          zone: x.querySelector("#order-zone").value.trim(),
          city: x.querySelector("#order-city").value.trim(),
          country: a.country || "Senegal",
        },
      });
    }
    function syncGmailLinks() {
      var draft = currentDraftOrder(null);
      var noteVal = x.querySelector("#order-note").value.trim();
      var key = orderTemplateKeyForStatus(draft.status, draft.payment_status, o.payment_status);
      var gm = buildOrderEmail(draft, key, noteVal);
      var infoGm = buildOrderEmail(draft, "needs_info", noteVal);
      x.querySelector("#open-order-gmail").href = gm.url;
      x.querySelector("#ask-info-gmail").href = infoGm.url;
    }
    ["#order-new-status", "#order-payment-status", "#order-street", "#order-zone", "#order-city", "#order-note"].forEach(function (sel) {
      var el = x.querySelector(sel);
      if (el) { el.addEventListener("input", syncGmailLinks); el.addEventListener("change", syncGmailLinks); }
    });
    async function submitOrderUpdate(forcedStatus, btn, openGmailAfter) {
      showModalError(x, "");
      if (btn) btn.disabled = true;
      var nextStatus = forcedStatus || x.querySelector("#order-new-status").value;
      var nextPay = x.querySelector("#order-payment-status").value;
      var noteVal = x.querySelector("#order-note").value;
      var shouldOpenGmail = openGmailAfter || nextStatus !== o.status || (nextPay === "paid" && o.payment_status !== "paid");
      try {
        var res = await api("/api/admin/orders/" + encodeURIComponent(id), {
          method: "PATCH",
          body: JSON.stringify({
            status: nextStatus,
            payment_status: nextPay,
            note: noteVal,
            address: {
              street: x.querySelector("#order-street").value.trim(),
              zone: x.querySelector("#order-zone").value.trim(),
              city: x.querySelector("#order-city").value.trim(),
              country: a.country || "Senegal",
            },
          }),
        });
        var updatedOrder = (res && res.order) || currentDraftOrder(forcedStatus);
        var gmailKey = orderTemplateKeyForStatus(updatedOrder.status, updatedOrder.payment_status, o.payment_status);
        var gm = buildOrderEmail(updatedOrder, gmailKey, noteVal.trim());
        x.remove();
        if (shouldOpenGmail) {
          var opened = openGmail(gm.url);
          toast(opened ? ("Commande mise à jour · Gmail ouvert pour " + o.customer_email) : ("Commande mise à jour · Cliquez « Envoyer dans Gmail »"));
        } else {
          toast("Commande mise à jour");
        }
        openPage(currentPage);
      } catch (e) {
        if (btn) btn.disabled = false;
        showModalError(x, e.message);
      }
    }
    if (x.querySelector("#quick-confirm-order")) {
      x.querySelector("#quick-confirm-order").onclick = function () { submitOrderUpdate("Confirmed", this, true); };
    }
    x.querySelector("#save-order").onclick = function () { submitOrderUpdate(null, this, false); };
    if (x.querySelector("#delete-order")) {
      x.querySelector("#delete-order").onclick = async function () {
        if (!confirm("Supprimer définitivement la commande " + o.number + " ?")) return;
        try {
          await api("/api/admin/orders/" + encodeURIComponent(id), { method: "DELETE" });
          x.remove();
          toast("Commande supprimée");
          openPage(currentPage);
        } catch (e) {
          showModalError(x, e.message);
        }
      };
    }
  } catch (e) {
    toast(e.message);
  }
}

function productMainPhoto(p) {
  var vs = p.variants || [];
  var v = vs.find(function (x) { return x.active !== false && (x.image_url || (x.gallery && x.gallery[0])); }) || vs.find(function (x) { return x.image_url || (x.gallery && x.gallery[0]); });
  return v ? (v.image_url || (v.gallery && v.gallery[0]) || "") : "";
}

async function productsPage(c) {
  var d = await api("/api/admin/products");
  allProducts = d.products || [];
  c.innerHTML = head("Produits", "Gérez librement vos articles, prix, photos, stocks et statuts.", "<button class='btn dark' id='add-product'>+ Ajouter un produit</button>")
    + '<div class="toolbar"><input id="prod-q" placeholder="Rechercher nom, description ou SKU"><select id="prod-cat"><option value="">Toutes les catégories</option>'
    + ["clothing", "watches", "sneakers", "accessories"].map(function (v) { return '<option value="' + v + '">' + esc(catLabel(v)) + "</option>"; }).join("")
    + '</select><select id="prod-state"><option value="">Tous les états</option><option value="active">Actifs uniquement</option><option value="inactive">Désactivés uniquement</option></select>'
    + '<button class="btn" id="reset-prod-filter">Réinitialiser</button></div>'
    + '<div class="panel" id="products-table-wrap"></div>';

  $("#prod-q").value = productFilters.q;
  $("#prod-cat").value = productFilters.cat;
  $("#prod-state").value = productFilters.state;

  function renderTable() {
    var q = productFilters.q.toLowerCase();
    var rows = allProducts.filter(function (p) {
      if (productFilters.cat && p.category !== productFilters.cat) return false;
      if (productFilters.state === "active" && !p.active) return false;
      if (productFilters.state === "inactive" && p.active) return false;
      if (q) {
        var inMeta = (p.name + " " + p.description).toLowerCase().includes(q);
        var inSku = (p.variants || []).some(function (v) { return String(v.sku || "").toLowerCase().includes(q); });
        if (!inMeta && !inSku) return false;
      }
      return true;
    });
    var wrap = $("#products-table-wrap");
    if (!rows.length) {
      wrap.innerHTML = allProducts.length
        ? '<div class="empty"><b>Aucun produit correspondant</b>Modifiez votre recherche ou vos filtres.</div>'
        : '<div class="empty"><b>Aucun produit configuré</b>Ajoutez vos vrais produits et variantes SKU.</div>';
      return;
    }
    wrap.innerHTML = '<div class="table-wrap"><table><thead><tr><th>Produit</th><th>Collection</th><th>Prix</th><th>Variantes / stock</th><th>État</th><th>Actions</th></tr></thead><tbody>'
      + rows.map(function (p) {
        var av = (p.variants || []).filter(function (v) { return v.active !== false; });
        var list = av.length ? av : (p.variants || []);
        var img = productMainPhoto(p);
        var priceCell = (p.promo_fcfa && p.promo_fcfa < p.price_fcfa)
          ? money(p.promo_fcfa) + '<span class="subcell"><s>' + money(p.price_fcfa) + "</s></span>"
          : money(p.price_fcfa);
        return '<tr data-id="' + esc(p.id) + '"><td><div class="prod-cell">'
          + (img ? '<img class="prod-thumb" src="' + esc(img) + '" alt="' + esc(p.name) + '">' : '<div class="prod-thumb empty-photo">RW</div>')
          + "<div><b>" + esc(p.name) + '</b><span class="subcell">' + esc(p.description.slice(0, 65)) + "</span></div></div></td>"
          + "<td>" + esc(catLabel(p.category)) + "</td>"
          + "<td>" + priceCell + "</td>"
          + "<td>" + list.length + " var. · " + list.reduce(function (a, v) { return a + v.stock; }, 0) + " unités</td>"
          + '<td><span class="status ' + (p.active ? "confirmed" : "pending") + '">' + (p.active ? "Actif" : "Désactivé") + "</span></td>"
          + '<td><div class="actions-cell">'
          + '<button class="btn sm edit-product">Modifier</button>'
          + '<button class="btn sm toggle-product">' + (p.active ? "Désactiver" : "Activer") + "</button>"
          + '<button class="btn sm dup-product">Dupliquer</button>'
          + '<button class="btn sm danger perm-del-product">Supprimer</button>'
          + "</div></td></tr>";
      }).join("") + "</tbody></table></div>";

    wrap.querySelectorAll(".edit-product").forEach(function (b) {
      b.onclick = function () { productForm(allProducts.find(function (p) { return p.id === b.closest("tr").dataset.id; })); };
    });
    wrap.querySelectorAll(".dup-product").forEach(function (b) {
      b.onclick = function () {
        var src = allProducts.find(function (p) { return p.id === b.closest("tr").dataset.id; });
        if (!src) return;
        var copy = JSON.parse(JSON.stringify(src));
        delete copy.id;
        copy.name = (copy.name || "Produit") + " (copie)";
        copy.variants = (copy.variants || []).map(function (v) { v.sku = ""; return v; });
        productForm(copy);
      };
    });
    wrap.querySelectorAll(".toggle-product").forEach(function (b) {
      b.onclick = async function () {
        var prod = allProducts.find(function (p) { return p.id === b.closest("tr").dataset.id; });
        if (!prod) return;
        try {
          await api("/api/admin/products/" + encodeURIComponent(prod.id), {
            method: "PATCH",
            body: JSON.stringify({ active: !prod.active }),
          });
          toast(prod.active ? "Produit désactivé" : "Produit activé sur la boutique");
          productsPage(c);
        } catch (e) { toast(e.message); }
      };
    });
    wrap.querySelectorAll(".perm-del-product").forEach(function (b) {
      b.onclick = async function () {
        var prod = allProducts.find(function (p) { return p.id === b.closest("tr").dataset.id; });
        if (!prod) return;
        if (!confirm("Supprimer définitivement « " + prod.name + " » et ses variantes ?")) return;
        try {
          await api("/api/admin/products/" + encodeURIComponent(prod.id) + "?permanent=1", { method: "DELETE" });
          toast("Produit supprimé définitivement");
          productsPage(c);
        } catch (e) { toast(e.message); }
      };
    });
  }

  renderTable();
  $("#add-product").onclick = function () { productForm(null); };
  $("#prod-q").oninput = function () { productFilters.q = this.value; renderTable(); };
  $("#prod-cat").onchange = function () { productFilters.cat = this.value; renderTable(); };
  $("#prod-state").onchange = function () { productFilters.state = this.value; renderTable(); };
  $("#reset-prod-filter").onclick = function () {
    productFilters = { q: "", cat: "", state: "" };
    $("#prod-q").value = ""; $("#prod-cat").value = ""; $("#prod-state").value = "";
    renderTable();
  };
}

function productForm(p) {
  p = p || { name: "", category: "clothing", description: "", price_fcfa: 0, promo_fcfa: null, active: true, variants: [] };
  var blank = function () { return { sku: "", size: "", stock: 5, price: "" }; };
  var groups = [];
  var allVars = p.variants || [];
  var activeVars = allVars.filter(function (v) { return v.active !== false; });
  var sourceVars = activeVars.length ? activeVars : allVars;
  sourceVars.forEach(function (v) {
    var g = groups.find(function (x) { return x.color === v.color; });
    if (!g) {
      g = { color: v.color, photos: (v.gallery && v.gallery.length ? v.gallery.slice() : (v.image_url ? [v.image_url] : [])), rows: [] };
      groups.push(g);
    }
    g.rows.push({ sku: v.sku || "", size: v.size || "", stock: v.stock, price: (v.price_fcfa && v.price_fcfa !== p.price_fcfa) ? v.price_fcfa : "" });
  });
  if (!groups.length) groups.push({ color: "", photos: [], rows: [blank()] });

  var x = modal(
    '<div class="modal-head"><div><div class="eyebrow2">CATALOGUE / PRODUIT</div><h2>' + (p.id ? "Modifier le produit" : "Ajouter un produit") + '</h2></div><button class="modal-close">×</button></div>'
    + '<div class="field-row"><label class="field">Nom<input id="p-name" value="' + esc(p.name) + '"></label><label class="field">Catégorie<select id="p-category">'
    + ["clothing", "watches", "sneakers", "accessories"].map(function (v) { return '<option value="' + v + '" ' + (p.category === v ? "selected" : "") + ">" + esc(catLabel(v)) + "</option>"; }).join("")
    + '</select></label></div>'
    + '<div class="field-row"><label class="field">Prix en FCFA<input id="p-price" type="number" min="1" value="' + esc(p.price_fcfa || "") + '"></label><label class="field">Prix promo en FCFA (facultatif)<input id="p-promo" type="number" min="0" value="' + esc(p.promo_fcfa || "") + '"></label></div>'
    + '<label class="field">Description<textarea id="p-description">' + esc(p.description) + '</textarea></label>'
    + '<div class="panel-title"><h3>Couleurs, photos, tailles et stocks</h3></div><div id="p-groups"></div>'
    + '<button type="button" class="btn" id="add-color">+ Ajouter une couleur</button>'
    + '<label class="field" style="margin-top:14px"><span><input id="p-active" type="checkbox" ' + (p.active ? "checked" : "") + "> Visible sur la boutique</span></label>"
    + '<div id="modal-error" class="modal-error" role="alert"></div>'
    + '<button class="btn lime" id="save-product">Enregistrer le produit</button>'
  );

  var box = x.querySelector("#p-groups");
  function draw() {
    box.innerHTML = groups.map(function (g, gi) {
      return '<div class="panel" data-g="' + gi + '" style="padding:14px;margin-bottom:12px">'
        + '<div class="field-row"><label class="field">Couleur<input class="g-color" value="' + esc(g.color) + '" placeholder="ex. Noir"></label><div style="display:flex;align-items:end;justify-content:flex-end"><button type="button" class="btn danger g-del">Supprimer cette couleur</button></div></div>'
        + '<div class="label-mini">Photos de cette couleur (plusieurs possibles, la 1re est principale)</div>'
        + '<div style="display:flex;gap:10px;flex-wrap:wrap;margin:10px 0 12px">'
        + g.photos.map(function (u, pi) {
          return '<div style="position:relative;padding-bottom:10px"><img src="' + esc(u) + '" style="width:74px;height:90px;object-fit:contain;background:#fff;border:1px solid var(--line);border-radius:6px"><button type="button" class="ph-del" data-p="' + pi + '" style="position:absolute;top:-6px;right:-6px;width:20px;height:20px;border-radius:50%;border:0;background:#171715;color:#fff;font-size:12px;line-height:1">×</button>' + (pi ? '<button type="button" class="ph-main btn" data-p="' + pi + '" style="position:absolute;bottom:0;left:2px;right:2px;padding:1px 0;font-size:8px">Principale</button>' : '<span class="status confirmed" style="position:absolute;bottom:0;left:2px;font-size:7px;padding:2px 5px">Principale</span>') + "</div>";
        }).join("")
        + '</div><input type="file" class="g-files" multiple accept="image/jpeg,image/png,image/webp">'
        + '<div style="display:flex;gap:8px;margin:8px 0 4px"><input class="g-url-in" placeholder="Ou coller une URL image (https://... ou /uploads/...)" style="flex:1;padding:8px 10px;border:1px solid var(--line);border-radius:8px;font-size:11px"><button type="button" class="btn sm g-url-add">+ URL</button></div>'
        + '<span class="hint g-msg"></span>'
        + '<div class="table-wrap"><table style="min-width:440px"><thead><tr><th>Taille</th><th>SKU (auto si vide)</th><th>Stock</th><th>Prix (si différent)</th><th></th></tr></thead><tbody>'
        + g.rows.map(function (r, ri) {
          return '<tr data-r="' + ri + '"><td><input class="r-size" value="' + esc(r.size) + '" placeholder="M, 42… ou vide" style="width:95px"></td><td><input class="r-sku" value="' + esc(r.sku) + '" placeholder="Auto ou perso" style="width:130px"></td><td><input class="r-stock" type="number" min="0" value="' + esc(r.stock) + '" style="width:70px"></td><td><input class="r-price" type="number" min="0" value="' + esc(r.price) + '" style="width:100px"></td><td><button type="button" class="btn danger r-del">×</button></td></tr>';
        }).join("")
        + '</tbody></table></div><button type="button" class="btn r-add" style="margin-top:8px">+ Ajouter une taille</button></div>';
    }).join("");

    box.querySelectorAll("[data-g]").forEach(function (el) {
      var gi = Number(el.dataset.g), g = groups[gi];
      el.querySelector(".g-color").oninput = function () { g.color = this.value; };
      el.querySelector(".g-del").onclick = function () { groups.splice(gi, 1); if (!groups.length) groups.push({ color: "", photos: [], rows: [blank()] }); draw(); };
      el.querySelectorAll(".ph-del").forEach(function (b) { b.onclick = function () { g.photos.splice(Number(b.dataset.p), 1); draw(); }; });
      el.querySelectorAll(".ph-main").forEach(function (b) { b.onclick = function () { var u = g.photos.splice(Number(b.dataset.p), 1)[0]; g.photos.unshift(u); draw(); }; });
      el.querySelector(".g-url-add").onclick = function () {
        var u = el.querySelector(".g-url-in").value.trim();
        if (!/^(https?:\/\/|\/uploads\/)/i.test(u)) { el.querySelector(".g-msg").textContent = "URL invalide (https://... ou /uploads/...)"; return; }
        g.photos.push(u);
        draw();
      };
      el.querySelector(".g-files").onchange = async function () {
        var inp = this, msg = el.querySelector(".g-msg");
        try {
          for (var i = 0; i < inp.files.length; i++) {
            msg.textContent = "Envoi " + (i + 1) + "/" + inp.files.length + "…";
            var url = await uploadPhoto(inp.files[i]);
            g.photos.push(url);
          }
          draw();
        } catch (e) { msg.textContent = e.message; toast(e.message); }
      };
      el.querySelector(".r-add").onclick = function () { g.rows.push(blank()); draw(); };
      el.querySelectorAll("tr[data-r]").forEach(function (tr) {
        var r = g.rows[Number(tr.dataset.r)];
        tr.querySelector(".r-size").oninput = function () { r.size = this.value; };
        tr.querySelector(".r-sku").oninput = function () { r.sku = this.value; };
        tr.querySelector(".r-stock").oninput = function () { r.stock = this.value; };
        tr.querySelector(".r-price").oninput = function () { r.price = this.value; };
        tr.querySelector(".r-del").onclick = function () { g.rows.splice(Number(tr.dataset.r), 1); if (!g.rows.length) g.rows.push(blank()); draw(); };
      });
    });
  }
  draw();

  x.querySelector("#add-color").onclick = function () { groups.push({ color: "", photos: [], rows: [blank()] }); draw(); };
  x.querySelector("#save-product").onclick = async function () {
    showModalError(x, "");
    var btn = this;
    try {
      var variants = [], seen = {};
      groups.forEach(function (g) {
        var color = String(g.color).trim();
        if (!color) throw Error("Chaque groupe doit avoir une couleur.");
        g.rows.forEach(function (r) {
          var sku = String(r.sku || "").trim();
          if (sku) {
            if (seen[sku]) throw Error("SKU en double : " + sku);
            seen[sku] = 1;
          }
          var stock = Number(r.stock);
          if (!Number.isInteger(stock) || stock < 0) throw Error("Stock invalide pour " + (sku || color));
          var pr = Number(r.price);
          variants.push({
            sku: sku,
            color: color,
            size: String(r.size || "").trim(),
            stock: stock,
            price_fcfa: (Number.isInteger(pr) && pr > 0) ? pr : undefined,
            image_url: g.photos[0] || "",
            gallery: g.photos.slice(),
          });
        });
      });
      if (!variants.length) throw Error("Ajoutez au moins une variante.");
      var price = Number(x.querySelector("#p-price").value);
      if (!Number.isInteger(price) || price < 1) throw Error("Prix en FCFA requis.");
      var promo = Number(x.querySelector("#p-promo").value) || null;
      if (promo && promo >= price) throw Error("Le prix promo doit être inférieur au prix normal.");
      var data = {
        name: x.querySelector("#p-name").value.trim(),
        category: x.querySelector("#p-category").value,
        price_fcfa: price,
        promo_fcfa: promo,
        description: x.querySelector("#p-description").value,
        active: x.querySelector("#p-active").checked,
        variants: variants,
      };
      if (!data.name) throw Error("Nom du produit requis.");
      btn.disabled = true;
      btn.textContent = "Enregistrement…";
      await api(p.id ? "/api/admin/products/" + encodeURIComponent(p.id) : "/api/admin/products", {
        method: p.id ? "PUT" : "POST",
        body: JSON.stringify(data),
      });
      x.remove();
      toast("Produit enregistré");
      openPage("products");
    } catch (e) {
      btn.disabled = false;
      btn.textContent = "Enregistrer le produit";
      showModalError(x, e.message);
      toast(e.message);
    }
  };
}

async function messagesPage(c) {
  var d = await api("/api/admin/messages");
  setMsgBadge(d.unread);
  c.innerHTML = head("Messages", "Messages envoyés depuis le formulaire de contact de la boutique.")
    + '<div class="panel">' + (d.messages || []).map(function (m) {
      return '<div class="order-line msg-line" style="flex-direction:column;gap:6px;margin-bottom:10px">'
        + '<div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><b>' + esc(m.name) + '</b><span class="status ' + (m.status === "new" ? "pending" : "delivered") + '">' + (m.status === "new" ? "Nouveau" : "Lu") + "</span></div>"
        + '<span class="subcell">' + esc(m.email) + (m.phone ? " · " + esc(m.phone) : "") + " · " + esc(String(m.created_at).slice(0, 16).replace("T", " ")) + "</span>"
        + '<div style="white-space:pre-wrap;font-size:13px;line-height:1.5">' + esc(m.message) + "</div>"
        + '<div class="actions-cell"><a class="btn sm dark msg-gmail" data-mid-read="' + (m.status === "new" ? esc(m.id) : "") + '" href="' + esc(buildGmailUrl(m.email, "Re : Votre message — ROYAL WEAR", formatBrandedPlainEmail("Bonjour " + m.name + ",", ["Merci pour votre message adressé à la Maison ROYAL WEAR.", "", "[Écrivez votre réponse ici]", "", "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━", "Rappel de votre message :", m.message]))) + '" target="_blank" rel="noopener">Répondre dans Gmail ↗</a>'
        + '<button class="btn sm" data-mid="' + esc(m.id) + '" data-to="' + (m.status === "new" ? "read" : "new") + '">' + (m.status === "new" ? "Marquer comme lu" : "Marquer non lu") + "</button>"
        + '<button class="btn sm danger" data-mdel="' + esc(m.id) + '">Supprimer</button></div></div>';
    }).join("")
    + ((d.messages || []).length ? "" : '<div class="empty"><b>Aucun message</b>Les messages du formulaire de contact apparaissent ici.</div>')
    + "</div>";

  c.querySelectorAll(".msg-gmail").forEach(function (a) {
    a.onclick = function () {
      var idToRead = a.dataset.midRead;
      if (idToRead) {
        api("/api/admin/messages/" + encodeURIComponent(idToRead), { method: "PATCH", body: JSON.stringify({ status: "read" }) })
          .then(function () { if (currentPage === "messages") messagesPage(c); })
          .catch(function () {});
      }
    };
  });

  c.querySelectorAll("[data-mid]").forEach(function (b) {
    b.onclick = async function () {
      try {
        await api("/api/admin/messages/" + encodeURIComponent(b.dataset.mid), { method: "PATCH", body: JSON.stringify({ status: b.dataset.to }) });
        messagesPage(c);
      } catch (e) { toast(e.message); }
    };
  });
  c.querySelectorAll("[data-mdel]").forEach(function (b) {
    b.onclick = async function () {
      if (!confirm("Supprimer ce message ?")) return;
      try {
        await api("/api/admin/messages/" + encodeURIComponent(b.dataset.mdel), { method: "DELETE" });
        toast("Message supprimé");
        messagesPage(c);
      } catch (e) { toast(e.message); }
    };
  });
}
function setMsgBadge(n) { var b = $("#msg-badge"); if (b) { b.textContent = n || 0; b.style.display = n ? "" : "none"; } }

async function customersPage(c) {
  var d = await api("/api/admin/customers");
  allCustomers = d.customers || [];
  c.innerHTML = head("Clients", "Gestion de votre base clients.")
    + '<div class="toolbar"><input id="cust-q" placeholder="Rechercher nom, email ou téléphone"><button class="btn" id="reset-cust">Réinitialiser</button></div>'
    + '<div class="panel" id="cust-wrap"></div>';
  $("#cust-q").value = customerFilter;

  function renderCust() {
    var q = customerFilter.toLowerCase();
    var list = allCustomers.filter(function (x) {
      return !q || (x.name + " " + x.email + " " + x.phone).toLowerCase().includes(q);
    });
    var w = $("#cust-wrap");
    if (!list.length) {
      w.innerHTML = allCustomers.length
        ? '<div class="empty"><b>Aucun client trouvé</b></div>'
        : '<div class="empty"><b>Aucun client pour le moment</b>La liste se remplit automatiquement après la première commande.</div>';
      return;
    }
    w.innerHTML = '<div class="table-wrap"><table><thead><tr><th>Nom</th><th>Email / téléphone</th><th>Commandes</th><th>Total dépensé</th><th>Dernière commande</th><th>Actions</th></tr></thead><tbody>'
      + list.map(function (x) {
        return '<tr data-cid="' + esc(x.id) + '"><td>' + esc(x.name) + "</td><td>" + esc(x.email) + '<span class="subcell">' + esc(x.phone) + "</span></td><td>" + x.orders + "</td><td>" + money(x.spent_fcfa) + "</td><td>" + (x.last_order_at ? new Date(x.last_order_at).toLocaleDateString("fr-FR") : "—") + '</td><td><div class="actions-cell"><a class="btn sm dark" href="' + esc(buildGmailUrl(x.email, "ROYAL WEAR — Suivi client", formatBrandedPlainEmail("Bonjour " + x.name + ",", ["[Écrivez votre message ici]"]))) + '" target="_blank" rel="noopener">Gmail ↗</a><button class="btn sm edit-cust">Modifier</button>' + (isOwnerOrAdmin() ? '<button class="btn sm danger del-cust">Supprimer</button>' : "") + "</div></td></tr>";
      }).join("") + "</tbody></table></div>";

    w.querySelectorAll(".edit-cust").forEach(function (b) {
      b.onclick = function () {
        var cu = allCustomers.find(function (a) { return a.id === b.closest("tr").dataset.cid; });
        if (!cu) return;
        var addr = {};
        try { addr = JSON.parse(cu.address_json || "{}"); } catch {}
        var x = modal(
          '<div class="modal-head"><div><div class="eyebrow2">CLIENT</div><h2>Modifier le client</h2></div><button class="modal-close">×</button></div>'
          + '<label class="field">Nom<input id="cu-name" value="' + esc(cu.name) + '"></label>'
          + '<div class="field-row"><label class="field">Email<input id="cu-email" type="email" value="' + esc(cu.email) + '"></label><label class="field">Téléphone<input id="cu-phone" value="' + esc(cu.phone) + '"></label></div>'
          + '<div class="field-row"><label class="field">Rue / quartier<input id="cu-street" value="' + esc(addr.street || "") + '"></label><label class="field">Ville<input id="cu-city" value="' + esc(addr.city || "") + '"></label></div>'
          + '<div id="modal-error" class="modal-error" role="alert"></div>'
          + '<button class="btn lime" id="cu-save">Enregistrer</button>'
        );
        x.querySelector("#cu-save").onclick = async function () {
          showModalError(x, "");
          try {
            await api("/api/admin/customers/" + encodeURIComponent(cu.id), {
              method: "PATCH",
              body: JSON.stringify({
                name: x.querySelector("#cu-name").value.trim(),
                email: x.querySelector("#cu-email").value.trim(),
                phone: x.querySelector("#cu-phone").value.trim(),
                address: Object.assign({}, addr, { street: x.querySelector("#cu-street").value.trim(), city: x.querySelector("#cu-city").value.trim() }),
              }),
            });
            x.remove();
            toast("Client mis à jour");
            customersPage(c);
          } catch (e) { showModalError(x, e.message); }
        };
      };
    });
    w.querySelectorAll(".del-cust").forEach(function (b) {
      b.onclick = async function () {
        var cu = allCustomers.find(function (a) { return a.id === b.closest("tr").dataset.cid; });
        if (!cu || !confirm("Supprimer la fiche client de " + cu.name + " ?")) return;
        try {
          await api("/api/admin/customers/" + encodeURIComponent(cu.id), { method: "DELETE" });
          toast("Client supprimé");
          customersPage(c);
        } catch (e) { toast(e.message); }
      };
    });
  }
  renderCust();
  $("#cust-q").oninput = function () { customerFilter = this.value; renderCust(); };
  $("#reset-cust").onclick = function () { customerFilter = ""; $("#cust-q").value = ""; renderCust(); };
}

async function emailsPage(c) {
  var d = await api("/api/admin/emails"), sm = d.smtp || {}, logs = d.logs || [];
  var userMail = (currentUserInfo && currentUserInfo.email) || "";
  var logsHtml = logs.length
    ? '<div class="table-wrap"><table><thead><tr><th>Date</th><th>Commande</th><th>Destinataire</th><th>Sujet</th><th>Statut</th><th>Détail</th></tr></thead><tbody>'
      + logs.map(function (l) {
        return "<tr><td>" + new Date(l.created_at).toLocaleString("fr-FR") + "</td><td>" + esc(l.order_number || l.template_key) + "</td><td>" + esc(l.recipient) + "</td><td>" + esc(l.subject) + "</td><td>"
          + (l.status === "sent" ? '<span class="status confirmed">Envoyé</span>' : '<span class="status cancelled">Échec</span>')
          + '</td><td class="subcell" style="margin:0">' + esc(l.error || "OK") + "</td></tr>";
      }).join("") + "</tbody></table></div>"
    : '<div class="empty">Aucun envoi d’email enregistré pour le moment.</div>';

  c.innerHTML = head("Emails & Gmail", "Tous vos envois s’ouvrent en 1 clic dans Gmail avec l’adresse du destinataire et le message déjà pré-rempli.")
    + '<div class="panel"><div class="panel-title"><h3>Envoi direct via Gmail (recommandé · 1 clic)</h3><span class="status delivered">Actif</span></div>'
    + '<p class="subcell" style="margin:0">Dans <b>Commandes</b>, <b>Messages</b> et <b>Clients</b>, chaque bouton <b>Gmail ↗</b> (ainsi que la validation d’une commande) ouvre directement votre messagerie Gmail avec l’email du receveur, l’objet et le texte pré-remplis à partir des modèles ci-dessous. Aucun mot de passe SMTP n’est nécessaire.</p></div>'
    + '<div class="panel"><div class="panel-title"><h3>Modèles d’emails (utilisés pour Gmail & SMTP)</h3></div>'
    + d.templates.map(function (t) {
      return '<div class="panel-title"><h3>' + esc(emailKeyLabel(t.key)) + " <small>(" + esc(t.key) + ')</small></h3><div class="actions-cell"><button type="button" class="btn sm tpl-preview" data-key="' + esc(t.key) + '">Aperçu avec logo</button><a class="btn sm tpl-gmail" data-key="' + esc(t.key) + '" href="' + esc(buildGmailUrl(userMail, t.subject, formatBrandedPlainEmail("Bonjour,", [t.body]))) + '" target="_blank" rel="noopener">Tester dans Gmail ↗</a></div></div>'
        + '<label class="field">Objet<input class="email-subject" data-key="' + esc(t.key) + '" value="' + esc(t.subject) + '"></label>'
        + '<label class="field">Message<textarea class="email-body" data-key="' + esc(t.key) + '">' + esc(t.body) + '</textarea><span class="hint">Variables disponibles : {{number}}, {{total}}, {{subtotal}}, {{shipping}}, {{customer_name}}, {{items}}, {{address}}, {{payment_method}}, {{note}}</span></label>';
    }).join("")
    + '<button class="btn lime" id="save-emails">Enregistrer les modèles</button></div>'
    + '<div class="panel"><div class="panel-title"><h3>Optionnel · Envoi automatique en arrière-plan (SMTP)</h3><div>'
    + (d.configured ? '<span class="status delivered">SMTP connecté</span>' : '<span class="status pending">Non configuré (facultatif)</span>')
    + ' <button type="button" class="btn sm" id="fill-gmail">Pré-remplir Gmail</button></div></div>'
    + '<p class="subcell" style="margin:0 0 12px">Facultatif si vous envoyez via le bouton Gmail. Pour l’envoi automatique serveur avec Gmail, utilisez un <b>Mot de passe d’application</b> Google (16 caractères, sans espaces).</p>'
    + '<div class="field-row"><label class="field">Serveur SMTP<input id="smtp-host" value="' + esc(sm.host || "") + '" placeholder="ex. smtp.gmail.com"></label><label class="field">Port (465 SSL ou 587 STARTTLS)<input id="smtp-port" type="number" min="1" max="65535" value="' + esc(sm.port || 465) + '"></label></div>'
    + '<div class="field-row"><label class="field">Email de connexion (SMTP User)<input id="smtp-user" type="email" value="' + esc(sm.user || "") + '" placeholder="ex. boutique@gmail.com"></label><label class="field">Mot de passe d’application SMTP<input id="smtp-pass" type="password" placeholder="' + (sm.password_set ? "Déjà enregistré — laisser vide pour conserver" : "Mot de passe d’application (16 car.)") + '"></label></div>'
    + '<div class="field-row"><label class="field">Email expéditeur<input id="smtp-from" type="email" value="' + esc(sm.from || "") + '" placeholder="ex. boutique@gmail.com"></label><label class="field">Nom affiché<input id="smtp-from-name" value="' + esc(sm.from_name || "ROYAL WEAR") + '"></label></div>'
    + '<div class="toolbar"><button type="button" class="btn lime" id="save-smtp">Enregistrer la configuration SMTP</button>'
    + '<input id="test-email-to" type="email" value="' + esc(userMail) + '" placeholder="Email de test" style="max-width:250px">'
    + '<button type="button" class="btn dark" id="send-test-email">Envoyer un email de test</button></div>'
    + '<div id="smtp-test-msg" class="subcell" role="status"></div></div>'
    + '<div class="panel"><div class="panel-title"><h3>Historique des envois automatiques</h3><small>30 DERNIERS</small></div>' + logsHtml + "</div>";

  $$(".email-subject, .email-body").forEach(function (el) {
    el.addEventListener("input", function () {
      var k = el.dataset.key;
      var a = $('.tpl-gmail[data-key="' + k + '"]');
      if (a) a.href = buildGmailUrl(userMail, $('.email-subject[data-key="' + k + '"]').value, formatBrandedPlainEmail("Bonjour,", [$('.email-body[data-key="' + k + '"]').value]));
    });
  });
  $$(".tpl-preview").forEach(function (b) {
    b.onclick = function () {
      var k = b.dataset.key;
      var sub = $('.email-subject[data-key="' + k + '"]').value;
      var txt = $('.email-body[data-key="' + k + '"]').value;
      var sample = function (s) {
        return String(s || "")
          .replaceAll("{{number}}", "RW-20261213-DEMO01")
          .replaceAll("{{total}}", "102 000")
          .replaceAll("{{subtotal}}", "100 000")
          .replaceAll("{{shipping}}", "2 000")
          .replaceAll("{{customer_name}}", "Aminata Diallo")
          .replaceAll("{{items}}", "• Prada America’s Cup Noir (Noir · 42) × 1 — 75 000 FCFA")
          .replaceAll("{{address}}", "Almadies, Dakar, Sénégal")
          .replaceAll("{{payment_method}}", "Wave (PayDunya)")
          .replaceAll("{{note}}", "Votre colis sera livré entre 14h et 17h.");
      };
      modal(
        '<div class="modal-head"><div><div class="eyebrow2">APERÇU EMAIL · LOGO ROYAL WEAR</div><h2>' + esc(emailKeyLabel(k)) + '</h2></div><button class="modal-close">×</button></div>'
        + renderPreviewEmailHtml(sample(sub), "Bonjour Aminata Diallo,", sample(txt), "")
      );
    };
  });

  $("#fill-gmail").onclick = function () {
    $("#smtp-host").value = "smtp.gmail.com";
    $("#smtp-port").value = "465";
    if (!$("#smtp-user").value && userMail) $("#smtp-user").value = userMail;
    if (!$("#smtp-from").value && $("#smtp-user").value) $("#smtp-from").value = $("#smtp-user").value;
    toast("Paramètres Gmail pré-remplis — ajoutez votre mot de passe d’application");
  };
  $("#save-smtp").onclick = async function () {
    var msg = $("#smtp-test-msg");
    msg.textContent = "";
    try {
      var res = await api("/api/admin/emails/smtp", {
        method: "PUT",
        body: JSON.stringify({
          smtp_host: $("#smtp-host").value.trim(),
          smtp_port: Number($("#smtp-port").value || 465),
          smtp_user: $("#smtp-user").value.trim(),
          smtp_password: $("#smtp-pass").value,
          smtp_from: ($("#smtp-from").value || $("#smtp-user").value).trim(),
          smtp_from_name: $("#smtp-from-name").value.trim() || "ROYAL WEAR",
        }),
      });
      toast(res.configured ? "Configuration SMTP enregistrée et active" : "SMTP enregistré (mot de passe manquant)");
      emailsPage(c);
    } catch (e) {
      msg.style.color = "#b84135";
      msg.textContent = e.message;
      toast(e.message);
    }
  };
  $("#send-test-email").onclick = async function () {
    var btn = this, msg = $("#smtp-test-msg");
    btn.disabled = true;
    msg.style.color = "#77776e";
    msg.textContent = "Envoi du test SMTP…";
    try {
      var r = await api("/api/admin/emails/test", { method: "POST", body: JSON.stringify({ to: $("#test-email-to").value.trim() }) });
      msg.style.color = "#506e1e";
      msg.textContent = "Email de test envoyé avec succès à " + r.to;
      toast("Email de test envoyé");
      setTimeout(function () { if (currentPage === "emails") emailsPage(c); }, 400);
    } catch (e) {
      btn.disabled = false;
      msg.style.color = "#b84135";
      msg.textContent = e.message;
      toast(e.message);
    }
  };
  $("#save-emails").onclick = async function () {
    var keys = $$(".email-subject").map(function (x) { return x.dataset.key; });
    var templates = keys.map(function (k) {
      return { key: k, subject: $('.email-subject[data-key="' + k + '"]').value, body: $('.email-body[data-key="' + k + '"]').value };
    });
    try {
      await api("/api/admin/emails", { method: "PUT", body: JSON.stringify({ templates: templates }) });
      cachedEmailTemplates = null;
      toast("Modèles d’emails enregistrés");
    } catch (e) { toast(e.message); }
  };
}

async function settingsPage(c) {
  var d = await api("/api/admin/settings"), s = d.settings || {}, pd = d.paydunya || {};
  var zones = Array.isArray(s.delivery_zones) ? s.delivery_zones.map(function (z) { return { name: String((z && z.name) || ""), fee_fcfa: Number((z && z.fee_fcfa) || 0) }; }) : [];
  var ipnUrl = location.origin + "/api/payments/paydunya/ipn";

  c.innerHTML = head("Paramètres boutique", "Paiement Wave (PayDunya), identité, livraison et textes de la boutique.")
    + '<div class="panel"><div class="panel-title"><h3>Paiement en ligne · Wave via PayDunya (unique mode activé)</h3>'
    + (pd.configured ? '<span class="status delivered">PayDunya Wave actif (' + (pd.mode === "test" ? "Mode Test" : "Production") + ")</span>" : '<span class="status pending">Clés PayDunya à renseigner</span>')
    + '</div>'
    + '<p class="subcell" style="margin:0 0 14px">Tous les autres modes de paiement (livraison, carte, transfert manuel) sont supprimés. Collez simplement vos clés depuis votre tableau de bord <b>PayDunya</b> (Application → Clés API) pour activer immédiatement le paiement <b>Wave Sénégal</b>.</p>'
    + '<div class="field-row"><label class="field">Environnement PayDunya<select id="pd-mode"><option value="live" ' + (pd.mode !== "test" ? "selected" : "") + '>Production (Live · paiements réels)</option><option value="test" ' + (pd.mode === "test" ? "selected" : "") + '>Test / Sandbox (tests sans débit)</option></select></label>'
    + '<label class="field">Public Key (facultative)<input id="pd-public" value="' + esc(pd.public_key || "") + '" placeholder="live_public_... ou test_public_..."></label></div>'
    + '<div class="field-row"><label class="field">Master Key (PAYDUNYA-MASTER-KEY)<input id="pd-master" type="password" placeholder="' + (pd.master_key_set ? "Déjà enregistrée — laisser vide pour conserver" : "Collez votre Master Key PayDunya") + '"></label>'
    + '<label class="field">Private Key (PAYDUNYA-PRIVATE-KEY)<input id="pd-private" type="password" placeholder="' + (pd.private_key_set ? "Déjà enregistrée — laisser vide pour conserver" : "live_private_... ou test_private_...") + '"></label></div>'
    + '<div class="field-row"><label class="field">Token (PAYDUNYA-TOKEN)<input id="pd-token" type="password" placeholder="' + (pd.token_set ? "Déjà enregistré — laisser vide pour conserver" : "Collez votre Token PayDunya") + '"></label>'
    + '<label class="field">URL Callback IPN (à coller sur PayDunya si demandé)<input id="pd-ipn" value="' + esc(ipnUrl) + '" readonly></label></div>'
    + '<div class="toolbar"><button type="button" class="btn lime" id="save-paydunya">Enregistrer les clés PayDunya Wave</button>'
    + '<button type="button" class="btn" id="copy-ipn">Copier l’URL IPN</button>'
    + (pd.configured ? '<button type="button" class="btn danger" id="reset-paydunya">Effacer les clés</button>' : "")
    + '</div></div>'
    + '<div class="panel"><div class="panel-title"><h3>Identité de la boutique</h3></div>'
    + '<div class="field-row"><label class="field">Nom de la boutique<input id="s-brand" value="' + esc(s.brand_name || "ROYAL WEAR — Maison de Luxe · Depuis 2026") + '"></label><label class="field">Email de réception des commandes<input id="s-email" value="' + esc(s.orders_email || "") + '"></label></div>'
    + '<div class="field-row"><label class="field">Email de contact<input id="s-contact" value="' + esc(s.contact_email || "") + '"></label><label class="field">Téléphone / WhatsApp<input id="s-phone" value="' + esc(s.whatsapp || "") + '"></label></div>'
    + '<div class="field-row"><label class="field">Ville affichée (barre du haut)<input id="s-city" value="' + esc(s.city_label || "") + '" placeholder="DAKAR · SÉNÉGAL"></label><label class="field">Lien Instagram<input id="s-insta" value="' + esc(s.instagram_url || "") + '" placeholder="https://instagram.com/..."></label></div>'
    + '<label class="field">Frais de livraison par défaut · FCFA<input id="s-shipping" type="number" min="0" value="' + esc(s.shipping_fee_fcfa || 0) + '"><span class="hint">Utilisé uniquement si aucune zone de livraison ci-dessous n’est définie.</span></label>'
    + '<div class="field"><div class="panel-title" style="margin-bottom:8px"><h3>Zones de livraison</h3><button type="button" class="btn" id="add-zone">+ Ajouter une zone</button></div><div id="s-zones-list" style="display:grid;gap:8px"></div><span class="hint">Ex. Dakar Plateau, Almadies, Pikine, Rufisque, Hors Dakar…</span></div>'
    + '<label class="field">Conditions générales de vente et livraison<textarea id="s-terms">' + esc(s.terms || "") + "</textarea></label>"
    + '<div class="panel-title" style="margin-top:22px"><h3>Textes de la page d’accueil</h3><small>LAISSER VIDE POUR LE TEXTE PAR DÉFAUT</small></div>'
    + '<div class="field-row"><label class="field">Surtitre héros<input id="s-hero-eye" value="' + esc(s.hero_eyebrow || "") + '" placeholder="SÉLECTION DE GRANDES MAISONS · DAKAR, SÉNÉGAL"></label><label class="field">Sous-titre héros<input id="s-hero-sub" value="' + esc(s.hero_sub || "") + '" placeholder="L’élégance des grandes maisons de luxe."></label></div>'
    + '<div class="field-row"><label class="field">Titre manifeste<input id="s-man-title" value="' + esc(s.manifesto_title || "") + '" placeholder="Portez le luxe avec allure."></label><label class="field">Sous-titre manifeste<input id="s-man-sub" value="' + esc(s.manifesto_sub || "") + '" placeholder="LES PLUS GRANDES MAISONS…"></label></div>'
    + '<label class="field">Titre section Notre univers<input id="s-story-title" value="' + esc(s.story_title || "") + '" placeholder="Ancrés ici. Vus partout."></label>'
    + '<label class="field">Texte section Notre univers<textarea id="s-story-body" placeholder="ROYAL WEAR réunit à Dakar des pièces rares…">' + esc(s.story_body || "") + "</textarea></label>"
    + '<div class="micro" style="margin-bottom:14px">Paiement : Wave (PayDunya · ' + (pd.configured ? (pd.mode === "test" ? "Test" : "Production") : "Clés en attente") + ') · Transport email : ' + (d.emailConfigured ? "Configuré (SMTP TLS)" : "Gmail 1 clic") + "</div>"
    + '<button class="btn lime" id="save-settings">Enregistrer les paramètres</button></div>';

  $("#copy-ipn").onclick = function () {
    navigator.clipboard?.writeText(ipnUrl).then(function () { toast("URL IPN copiée"); }).catch(function () { toast(ipnUrl); });
  };
  $("#save-paydunya").onclick = async function () {
    try {
      var res = await api("/api/admin/payments/paydunya", {
        method: "PUT",
        body: JSON.stringify({
          mode: $("#pd-mode").value,
          public_key: $("#pd-public").value.trim(),
          master_key: $("#pd-master").value.trim(),
          private_key: $("#pd-private").value.trim(),
          token: $("#pd-token").value.trim(),
        }),
      });
      toast(res.configured ? ("PayDunya Wave activé (" + (res.mode === "test" ? "Mode Test" : "Production") + ")") : "Enregistré — renseignez Master Key, Private Key et Token pour activer");
      settingsPage(c);
    } catch (e) { toast(e.message); }
  };
  if ($("#reset-paydunya")) {
    $("#reset-paydunya").onclick = async function () {
      if (!confirm("Effacer les clés API PayDunya enregistrées ?")) return;
      try {
        await api("/api/admin/payments/paydunya", { method: "PUT", body: JSON.stringify({ reset: true }) });
        toast("Clés PayDunya effacées");
        settingsPage(c);
      } catch (e) { toast(e.message); }
    };
  }

  var zBox = $("#s-zones-list");
  function drawZones() {
    zBox.innerHTML = zones.length
      ? zones.map(function (z, i) {
        return '<div data-zi="' + i + '" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><input class="z-name" value="' + esc(z.name) + '" placeholder="Nom de la zone" style="flex:1;min-width:160px"><input class="z-fee" type="number" min="0" value="' + esc(z.fee_fcfa) + '" placeholder="Frais FCFA" style="width:140px"><button type="button" class="btn danger z-del">×</button></div>';
      }).join("")
      : '<span class="hint">Aucune zone configurée — le tarif forfaitaire par défaut ci-dessus s’applique.</span>';
    zBox.querySelectorAll("[data-zi]").forEach(function (row) {
      var i = Number(row.dataset.zi);
      row.querySelector(".z-name").oninput = function () { zones[i].name = this.value; };
      row.querySelector(".z-fee").oninput = function () { zones[i].fee_fcfa = this.value; };
      row.querySelector(".z-del").onclick = function () { zones.splice(i, 1); drawZones(); };
    });
  }
  drawZones();
  $("#add-zone").onclick = function () { zones.push({ name: "", fee_fcfa: 0 }); drawZones(); };
  $("#save-settings").onclick = async function () {
    try {
      var cleanZones = [];
      zones.forEach(function (z) {
        var n = String(z.name || "").trim(), f = Number(z.fee_fcfa);
        if (!n) throw Error("Chaque zone de livraison doit avoir un nom.");
        if (!Number.isInteger(f) || f < 0) throw Error("Frais invalide pour la zone " + n);
        cleanZones.push({ name: n, fee_fcfa: f });
      });
      var ship = Number($("#s-shipping").value);
      if (!Number.isInteger(ship) || ship < 0) throw Error("Frais de livraison par défaut invalide.");
      var settings = {
        brand_name: $("#s-brand").value,
        orders_email: $("#s-email").value,
        contact_email: $("#s-contact").value,
        whatsapp: $("#s-phone").value,
        city_label: $("#s-city").value,
        instagram_url: $("#s-insta").value,
        shipping_fee_fcfa: ship,
        delivery_zones: cleanZones,
        terms: $("#s-terms").value,
        payment_methods: ["paydunya_wave"],
        payment_instructions: "",
        hero_eyebrow: $("#s-hero-eye").value,
        hero_sub: $("#s-hero-sub").value,
        manifesto_title: $("#s-man-title").value,
        manifesto_sub: $("#s-man-sub").value,
        story_title: $("#s-story-title").value,
        story_body: $("#s-story-body").value,
      };
      await api("/api/admin/settings", { method: "PUT", body: JSON.stringify({ settings: settings }) });
      toast("Paramètres enregistrés");
      settingsPage(c);
    } catch (e) { toast(e.message); }
  };
}

async function teamPage(c) {
  var d = await api("/api/admin/users");
  c.innerHTML = head("Accès & rôles", "Comptes administrateurs gérés par le propriétaire.", "<button class='btn dark' id='add-user'>+ Ajouter un admin</button>")
    + '<div class="panel"><div class="table-wrap"><table><thead><tr><th>Email</th><th>Rôle</th><th>État</th><th>Création</th><th>Accès</th></tr></thead><tbody>'
    + (d.users || []).map(function (u) {
      return '<tr data-id="' + esc(u.id) + '"><td>' + esc(u.email) + "</td><td>" + esc(roleLabel(u.role)) + "</td><td>" + (u.active ? "Actif" : "Désactivé") + "</td><td>" + new Date(u.created_at).toLocaleDateString("fr-FR") + "</td><td>"
        + (u.role === "owner" ? '<button class="btn sm edit-owner-pwd">Mot de passe</button>' : '<button class="btn sm edit-user">Modifier</button>') + "</td></tr>";
    }).join("")
    + "</tbody></table></div></div>";

  $("#add-user").onclick = function () {
    var x = modal(
      '<div class="modal-head"><h2>Inviter un administrateur</h2><button class="modal-close">×</button></div>'
      + '<label class="field">Email<input id="u-email" type="email"></label>'
      + '<label class="field">Rôle<select id="u-role"><option value="admin">Administrateur</option><option value="manager">Gestionnaire</option><option value="fulfillment">Préparation</option></select></label>'
      + '<label class="field">Mot de passe · 8 caractères min.<input id="u-password" type="password" minlength="8"></label>'
      + '<div id="modal-error" class="modal-error" role="alert"></div>'
      + '<button class="btn lime" id="save-user">Créer le compte</button>'
    );
    x.querySelector("#save-user").onclick = async function () {
      showModalError(x, "");
      try {
        await api("/api/admin/users", {
          method: "POST",
          body: JSON.stringify({
            email: x.querySelector("#u-email").value,
            role: x.querySelector("#u-role").value,
            password: x.querySelector("#u-password").value,
          }),
        });
        x.remove();
        toast("Compte administrateur créé");
        teamPage(c);
      } catch (e) { showModalError(x, e.message); }
    };
  };

  c.querySelectorAll(".edit-owner-pwd").forEach(function (btn) {
    btn.onclick = openAccountModal;
  });

  c.querySelectorAll(".edit-user").forEach(function (btn) {
    btn.onclick = function () {
      var row = btn.closest("tr"), u = d.users.find(function (a) { return a.id === row.dataset.id; });
      if (!u) return;
      var x = modal(
        '<div class="modal-head"><h2>Modifier les accès</h2><button class="modal-close">×</button></div><p>' + esc(u.email) + "</p>"
        + '<label class="field">Rôle<select id="edit-role">' + ["admin", "manager", "fulfillment"].map(function (r) {
          return '<option value="' + r + '" ' + (u.role === r ? "selected" : "") + ">" + esc(roleLabel(r)) + "</option>";
        }).join("") + "</select></label>"
        + '<label class="field">Nouveau mot de passe (laisser vide pour conserver l’actuel)<input id="edit-password" type="password" minlength="8" placeholder="8 caractères minimum"></label>'
        + '<label class="field"><span><input id="edit-active" type="checkbox" ' + (u.active ? "checked" : "") + "> Compte actif</span></label>"
        + '<div id="modal-error" class="modal-error" role="alert"></div>'
        + '<div class="toolbar"><button class="btn lime" id="save-access">Enregistrer</button><button class="btn danger toolbar-spacer" id="delete-user">Supprimer ce compte</button></div>'
      );
      x.querySelector("#save-access").onclick = async function () {
        showModalError(x, "");
        try {
          var body = { role: x.querySelector("#edit-role").value, active: x.querySelector("#edit-active").checked };
          var np = x.querySelector("#edit-password").value;
          if (np) body.password = np;
          await api("/api/admin/users/" + encodeURIComponent(u.id), { method: "PATCH", body: JSON.stringify(body) });
          x.remove();
          toast("Accès mis à jour");
          teamPage(c);
        } catch (e) { showModalError(x, e.message); }
      };
      x.querySelector("#delete-user").onclick = async function () {
        if (!confirm("Supprimer définitivement le compte " + u.email + " ?")) return;
        try {
          await api("/api/admin/users/" + encodeURIComponent(u.id), { method: "DELETE" });
          x.remove();
          toast("Compte supprimé");
          teamPage(c);
        } catch (e) { showModalError(x, e.message); }
      };
    };
  });
}

async function auditPage(c) {
  var d = await api("/api/admin/audit");
  c.innerHTML = head("Journal d’activité", "Historique des actions administratives.")
    + '<div class="panel">' + (d.events || []).map(function (e) {
      return '<div class="order-line"><span>' + esc(e.action) + " · " + esc(e.target_type) + " " + esc(e.target_id) + '<small class="subcell">' + esc(e.admin_email || "système") + " · " + new Date(e.created_at).toLocaleString("fr-FR") + "</small></span><span>" + esc(e.details_json || "") + "</span></div>";
    }).join("") + (d.events.length ? "" : '<div class="empty">Aucune activité enregistrée.</div>') + "</div>";
}

async function boot() {
  try {
    var s = await fetch("/api/auth/status").then(function (r) { return r.json(); });
    if (!s.authenticated) return;
    if (rolePerms[s.role]) {
      await refreshCsrf();
      startApp(s);
    }
  } catch (e) { console.warn(e); }
}
boot();
