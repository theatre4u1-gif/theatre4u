/* ============================================================================
   Theatre4u / ArtsTracker - embeddable inventory widget
   ----------------------------------------------------------------------------
   Lets any arts program show its PUBLIC, listed items on its own website.
   Reads only public data (a profile the program has made public + items the
   program has listed on the Exchange). No private inventory is ever exposed.

   Embed on any site (WordPress, Wix, Squarespace, Google Sites, school CMS):

     <div id="t4u-widget"></div>
     <script src="https://theatre4u.org/widget.js"
             data-org="your-program-slug"
             data-target="t4u-widget"></script>

   Options (all optional except data-org):
     data-org     the program slug (from My Profile -> Public Profile URL)
     data-target  id of the container to render into (else renders inline)
     data-limit   items per page (default 12)
     data-title   heading text (default "Available from <program name>")
     data-brand   "theatre4u" or "artstracker" (else inferred from script host)
     data-mode    "rent" to show only items listed for rent (Pro and up)

   Every plan: a grid of listed items that links to the program's page.
   Pro and up: search + categories, item details open inside the widget so
   visitors stay on the program's site, and a "Request this item" form that
   emails the program (its address is never shown).

   Data comes from the public-listings edge function. If that is unavailable
   the widget falls back to the basic grid read straight from public data.
   Kept ASCII-only (non-ASCII written as \u escapes) so it renders correctly
   even on host pages that are not UTF-8.
   ============================================================================ */
(function () {
  "use strict";
  var SB_URL = "https://ldmmphwivnnboyhlxipl.supabase.co";
  var FN_URL = SB_URL + "/functions/v1/public-listings";
  // Public anon key - safe to expose by design; restricted to public data by
  // row-level security (same key the public profile page already uses).
  var SB_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxkbW1waHdpdm5uYm95aGx4aXBsIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjQxODA2MDUsImV4cCI6MjA3OTc1NjYwNX0.U2acfM5Ew7leACj4TWEy7EKwHi92270B1lt78dEjEfA";

  var script = document.currentScript;
  if (!script) { var s = document.getElementsByTagName("script"); script = s[s.length - 1]; }
  var slug  = (script.getAttribute("data-org") || "").trim().toLowerCase();
  var limit = parseInt(script.getAttribute("data-limit") || "12", 10) || 12;
  var title = script.getAttribute("data-title") || "";
  var mode  = (script.getAttribute("data-mode") || "").toLowerCase() === "rent" ? "rent" : "all";
  var brand = (script.getAttribute("data-brand") || "").toLowerCase();
  if (!brand) brand = /artstracker/i.test((script.src || "") + location.hostname) ? "artstracker" : "theatre4u";
  var BRAND = brand === "artstracker"
    ? { name: "ArtsTracker", url: "https://artstracker.org", mark: "https://artstracker.org/logo-mark-artstracker.png" }
    : { name: "Theatre4u",  url: "https://theatre4u.org",  mark: "https://theatre4u.org/logo-mark-theatre4u.png" };

  var host = script.getAttribute("data-target") && document.getElementById(script.getAttribute("data-target"));
  if (!host) { host = document.createElement("div"); script.parentNode.insertBefore(host, script.nextSibling); }

  function esc(s){ return String(s == null ? "" : s).replace(/[&<>"']/g, function(c){ return {"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]; }); }
  function note(t){ return '<div style="font:14px/1.5 system-ui,sans-serif;color:#8a8378;padding:12px 0">' + esc(t) + '</div>'; }
  // For CSS url('...'): percent-encode anything that could end the url() or the
  // style attribute, so an image address can never inject CSS.
  function cssUrl(u){ return String(u || "").replace(/['"()\\\s<>]/g, function(c){ return "%" + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0"); }); }
  function num(v){ var n = Number(v); return isFinite(n) ? n : 0; }
  function money(v){ var n = num(v); return "$" + (n % 1 ? n.toFixed(2) : String(n)); }
  function api(path){
    return fetch(SB_URL + "/rest/v1/" + path, { headers: { apikey: SB_KEY, Authorization: "Bearer " + SB_KEY } })
      .then(function(r){ return r.ok ? r.json() : []; }).catch(function(){ return []; });
  }
  function rpc(fn, body){
    return fetch(SB_URL + "/rest/v1/rpc/" + fn, {
      method: "POST",
      headers: { apikey: SB_KEY, Authorization: "Bearer " + SB_KEY, "Content-Type": "application/json" },
      body: JSON.stringify(body)
    }).then(function(r){ return r.ok ? r.json() : []; }).catch(function(){ return []; });
  }
  function isRent(it){ return it.mkt === "For Rent" || it.mkt === "Rent or Sale"; }
  function isSale(it){ return it.mkt === "For Sale" || it.mkt === "Rent or Sale"; }
  function priceOf(it){
    if (it.mkt === "For Loan") return "Free to borrow";
    var p = [];
    if (isRent(it) && num(it.rent) > 0) p.push(money(it.rent) + " rent");
    if (isSale(it) && num(it.sale) > 0) p.push(money(it.sale) + " sale");
    return p.join("  \u00b7  ") || (it.mkt || "");
  }
  function imagesOf(it){
    var out = [];
    if (it.img) out.push(it.img);
    if (Array.isArray(it.images)) it.images.forEach(function(x){
      var u = typeof x === "string" ? x : (x && x.url);
      if (u && out.indexOf(u) < 0) out.push(u);
    });
    return out.filter(function(u){ return /^https:\/\//i.test(u); });
  }
  function catLabel(c){ c = String(c || "other"); return c.charAt(0).toUpperCase() + c.slice(1).replace(/[_-]+/g, " "); }

  // Inject brand font + scoped styles once.
  function ensureAssets(){
    if (document.getElementById("t4uw-assets")) return;
    var link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "https://fonts.googleapis.com/css2?family=Playfair+Display:wght@600;700&display=swap";
    document.head.appendChild(link);
    var st = document.createElement("style");
    st.id = "t4uw-assets";
    st.textContent = [
      ".t4uw-root{font-family:'DM Sans',system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:#2a2520;max-width:1000px;margin:0 auto;box-sizing:border-box}",
      ".t4uw-root *,.t4uw-modal *{box-sizing:border-box}",
      ".t4uw-head{display:flex;align-items:flex-end;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:10px}",
      ".t4uw-title{font-family:'Playfair Display',Georgia,'Times New Roman',serif;font-size:23px;font-weight:700;line-height:1.15;margin:0;color:#1a0f00}",
      ".t4uw-btn{display:inline-block;font:700 13px/1.2 inherit;font-family:inherit;color:#1a0f00;background:linear-gradient(135deg,#e2ba4e,#c69a33);padding:9px 17px;border:0;border-radius:999px;text-decoration:none;white-space:nowrap;box-shadow:0 1px 2px rgba(0,0,0,.14);cursor:pointer;transition:filter .15s}",
      ".t4uw-btn:hover{filter:brightness(1.06)}.t4uw-btn[disabled]{opacity:.6;cursor:default}",
      ".t4uw-btn.ghost{background:#f6f1e7;box-shadow:none;border:1px solid #e6dcc6}",
      ".t4uw-rule{height:2px;background:linear-gradient(90deg,#d4a843,rgba(212,168,67,0));border-radius:2px;margin-bottom:14px}",
      ".t4uw-tools{display:flex;gap:10px;flex-wrap:wrap;margin-bottom:14px}",
      ".t4uw-tools input,.t4uw-tools select,.t4uw-form input,.t4uw-form textarea{font:14px/1.4 inherit;font-family:inherit;color:#2a2520;background:#fff;border:1px solid #e2d9c6;border-radius:10px;padding:9px 12px;min-width:0}",
      ".t4uw-tools input{flex:1 1 200px}.t4uw-tools select{flex:0 1 200px}",
      ".t4uw-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:16px}",
      ".t4uw-card{display:flex;flex-direction:column;background:#fff;border:1px solid #ece7dd;border-radius:14px;overflow:hidden;text-decoration:none;color:inherit;box-shadow:0 1px 3px rgba(26,15,0,.06);transition:transform .16s ease,box-shadow .16s ease,border-color .16s ease;cursor:pointer;text-align:left;padding:0;font:inherit;width:100%}",
      ".t4uw-card:hover,.t4uw-card:focus-visible{transform:translateY(-3px);box-shadow:0 12px 26px rgba(26,15,0,.13);border-color:#e6cf95}",
      ".t4uw-img{aspect-ratio:1/1;background:#f6f1e7 center/cover no-repeat}",
      ".t4uw-ph{aspect-ratio:1/1;background:linear-gradient(135deg,rgba(212,168,67,.20),rgba(212,168,67,.05));display:flex;align-items:center;justify-content:center;font-size:34px}",
      ".t4uw-cbody{padding:11px 12px 13px}",
      ".t4uw-name{font-weight:700;font-size:14px;line-height:1.25;color:#2a2520;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".t4uw-meta{font-size:12px;color:#a37f2c;font-weight:600;margin-top:3px}",
      ".t4uw-empty{border:1px dashed #e2d9c6;border-radius:14px;padding:22px;text-align:center;color:#8a8378;font-size:14px}",
      ".t4uw-more{text-align:center;margin-top:16px}",
      ".t4uw-foot{margin-top:16px;display:flex;align-items:center;gap:6px;font-size:11px;color:#9a9488}",
      ".t4uw-foot img{height:15px;width:auto;vertical-align:middle;opacity:.92}",
      ".t4uw-foot a{color:#a37f2c;text-decoration:none;font-weight:700}",
      ".t4uw-modal{position:fixed;inset:0;z-index:2147483000;background:rgba(26,15,0,.55);display:flex;align-items:center;justify-content:center;padding:16px;font-family:'DM Sans',system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:#2a2520}",
      ".t4uw-dlg{background:#fff;border-radius:16px;max-width:760px;width:100%;max-height:92vh;overflow:auto;box-shadow:0 20px 60px rgba(0,0,0,.3);position:relative}",
      ".t4uw-x{position:absolute;top:10px;right:10px;width:36px;height:36px;border-radius:50%;border:0;background:rgba(255,255,255,.92);font-size:20px;line-height:36px;cursor:pointer;color:#2a2520;z-index:1}",
      ".t4uw-dgrid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr)}",
      "@media (max-width:640px){.t4uw-dgrid{grid-template-columns:1fr}}",
      ".t4uw-main{aspect-ratio:1/1;background:#f6f1e7 center/contain no-repeat}",
      ".t4uw-thumbs{display:flex;gap:6px;padding:8px;flex-wrap:wrap}",
      ".t4uw-thumbs button{width:52px;height:52px;border:2px solid transparent;border-radius:8px;background:#f6f1e7 center/cover no-repeat;cursor:pointer;padding:0}",
      ".t4uw-thumbs button[aria-current=true]{border-color:#d4a843}",
      ".t4uw-dbody{padding:22px 22px 24px}",
      ".t4uw-dbody h4{font-family:'Playfair Display',Georgia,serif;font-size:22px;margin:0 0 6px;color:#1a0f00;padding-right:30px}",
      ".t4uw-price{font-size:16px;font-weight:700;color:#2d6e3a;margin-bottom:10px}",
      ".t4uw-facts{font-size:13px;color:#5a4a38;margin:0 0 12px;padding:0;list-style:none}",
      ".t4uw-facts li{padding:3px 0;border-bottom:1px solid #f1ebdf}",
      ".t4uw-desc{font-size:14px;line-height:1.55;white-space:pre-wrap;margin:0 0 16px;color:#3a332c}",
      ".t4uw-form{display:grid;gap:9px;margin-top:6px}",
      ".t4uw-form label{font-size:12px;font-weight:700;color:#5a4a38;display:grid;gap:4px}",
      ".t4uw-form textarea{min-height:84px;resize:vertical}",
      ".t4uw-hp{position:absolute!important;left:-9999px!important;width:1px;height:1px;overflow:hidden}",
      ".t4uw-msg{font-size:13px;padding:10px 12px;border-radius:10px;margin-top:4px}",
      ".t4uw-msg.ok{background:#eaf5ec;color:#2d6e3a}.t4uw-msg.err{background:#fbecec;color:#8c1a2a}",
      ".t4uw-fine{font-size:11px;color:#9a9488;margin-top:2px}"
    ].join("");
    document.head.appendChild(st);
  }

  if (!slug) { host.innerHTML = note("Add data-org=\"your-program-slug\" to the embed code."); return; }
  ensureAssets();
  host.innerHTML = note("Loading\u2026");

  var pageUrl = BRAND.url + "/#/org/" + encodeURIComponent(slug);
  var state = { org: null, items: [], features: { rental: false, inquiry: false }, q: "", cat: "", shown: limit };

  // 1) Preferred source: the public-listings function (knows the plan's features).
  fetch(FN_URL + "?org=" + encodeURIComponent(slug))
    .then(function(r){
      return r.json().then(function(j){ return { status: r.status, j: j }; }, function(){ return { status: r.status, j: null }; });
    })
    .then(function(res){
      if (res.status === 200 && res.j && res.j.org) {
        state.org = res.j.org; state.items = res.j.items || []; state.features = res.j.features || state.features;
        return draw();
      }
      if (res.status === 404 && res.j && res.j.error === "not_found") { host.innerHTML = ""; return; } // private or unknown
      return fallback();
    })
    .catch(fallback);

  // 2) Fallback: the basic grid straight from public data. Visitors may only read
  // a fixed set of columns; asking for any other column makes the request fail,
  // so the org comes from get_public_org and only public item columns are named.
  // Hiding items a teacher has not approved is enforced by row security.
  function fallback(){
    rpc("get_public_org", { p_slug: slug }).then(function(orgs){
      var org = orgs && orgs[0];
      if (!org) { host.innerHTML = ""; return; }
      var q = "items?org_id=eq." + encodeURIComponent(org.id)
        + "&mkt=not.in.(" + encodeURIComponent('"Not Listed","Private"') + ")"
        + "&avail=eq." + encodeURIComponent("In Stock")
        + "&select=name,category,img,images,mkt,rent,sale,condition,display_id"
        + "&order=added.desc&limit=" + limit;
      api(q).then(function(items){ state.org = org; state.items = items || []; state.shown = limit; draw(); });
    });
  }

  function visible(){
    var rental = state.features.rental;
    var q = state.q.toLowerCase();
    return state.items.filter(function(it){
      if (rental && mode === "rent" && !isRent(it)) return false;
      if (state.cat && (it.category || "other") !== state.cat) return false;
      if (q && (String(it.name || "") + " " + String(it.category || "") + " " + String(it.size || "")).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
  }

  function draw(){
    var org = state.org, rental = state.features.rental;
    var head = title || ((rental && mode === "rent" ? "Rent from " : "Available from ") + org.name);
    var h = '<div class="t4uw-root">';
    h += '<div class="t4uw-head"><h3 class="t4uw-title">' + esc(head) + '</h3>'
       + '<a class="t4uw-btn" href="' + pageUrl + '" target="_blank" rel="noopener">See full page \u2192</a></div>';
    h += '<div class="t4uw-rule"></div>';

    var pool = rental && mode === "rent" ? state.items.filter(isRent) : state.items;
    if (rental && pool.length > 6) {
      var cats = [];
      pool.forEach(function(it){ var c = it.category || "other"; if (cats.indexOf(c) < 0) cats.push(c); });
      cats.sort();
      h += '<div class="t4uw-tools"><input type="search" class="t4uw-q" placeholder="Search items" aria-label="Search items" value="' + esc(state.q) + '">';
      if (cats.length > 1) {
        h += '<select class="t4uw-cat" aria-label="Category"><option value="">All categories</option>';
        cats.forEach(function(c){ h += '<option value="' + esc(c) + '"' + (state.cat === c ? " selected" : "") + '>' + esc(catLabel(c)) + '</option>'; });
        h += '</select>';
      }
      h += '</div>';
    }
    h += '<div class="t4uw-list"></div>';
    h += '<div class="t4uw-foot"><img src="' + BRAND.mark + '" alt="" onerror="this.style.display=\'none\'"> Powered by '
       + '<a href="' + BRAND.url + '" target="_blank" rel="noopener">' + BRAND.name + '</a></div>';
    h += '</div>';
    host.innerHTML = h;

    var qi = host.querySelector(".t4uw-q"), ci = host.querySelector(".t4uw-cat");
    if (qi) qi.addEventListener("input", function(){ state.q = qi.value; state.shown = limit; drawList(); });
    if (ci) ci.addEventListener("change", function(){ state.cat = ci.value; state.shown = limit; drawList(); });
    drawList();
  }

  function drawList(){
    var box = host.querySelector(".t4uw-list"), rental = state.features.rental;
    var list = visible(), h = "";
    if (!state.items.length) {
      h = '<div class="t4uw-empty">This program has not listed items for sharing yet. '
        + '<a href="' + pageUrl + '" target="_blank" rel="noopener" style="color:#a37f2c;font-weight:700;text-decoration:none">Visit their page \u2192</a></div>';
    } else if (!list.length) {
      h = '<div class="t4uw-empty">No items match. Try a different search or category.</div>';
    } else {
      h = '<div class="t4uw-grid">';
      list.slice(0, state.shown).forEach(function(it, i){
        var img = imagesOf(it)[0] || "";
        var inner = (img ? '<div class="t4uw-img" style="background-image:url(\'' + cssUrl(img) + '\')"></div>' : '<div class="t4uw-ph">\ud83c\udfad</div>')
          + '<div class="t4uw-cbody"><div class="t4uw-name">' + esc(it.name) + '</div><div class="t4uw-meta">' + esc(priceOf(it)) + '</div></div>';
        if (rental) {
          h += '<button type="button" class="t4uw-card" data-i="' + i + '" aria-label="' + esc(it.name) + ', details">' + inner + '</button>';
        } else {
          var link = it.display_id ? (BRAND.url + "/#/item/" + encodeURIComponent(it.display_id)) : pageUrl;
          h += '<a class="t4uw-card" href="' + link + '" target="_blank" rel="noopener">' + inner + '</a>';
        }
      });
      h += '</div>';
      if (list.length > state.shown) h += '<div class="t4uw-more"><button type="button" class="t4uw-btn ghost">Show more (' + (list.length - state.shown) + ')</button></div>';
    }
    box.innerHTML = h;
    var more = box.querySelector(".t4uw-more button");
    if (more) more.addEventListener("click", function(){ state.shown += limit; drawList(); });
    if (rental) Array.prototype.forEach.call(box.querySelectorAll("button.t4uw-card"), function(b){
      b.addEventListener("click", function(){ openItem(list[Number(b.getAttribute("data-i"))], b); });
    });
  }

  // -- Item details + request form, shown over the program's own page ---------
  function openItem(it, opener){
    if (!it) return;
    var imgs = imagesOf(it), canAsk = state.features.inquiry && it.id;
    var wrap = document.createElement("div");
    wrap.className = "t4uw-modal";
    var facts = [];
    if (isRent(it) && num(it.deposit) > 0) facts.push("Deposit: " + money(it.deposit));
    if (it.size && it.size !== "N/A") facts.push("Size: " + it.size);
    if (it.condition) facts.push("Condition: " + it.condition);
    if (num(it.qty) > 1) facts.push("Quantity: " + num(it.qty));
    if (it.category) facts.push("Category: " + catLabel(it.category));
    if (it.display_id) facts.push("Item #: " + it.display_id);
    var h = '<div class="t4uw-dlg" role="dialog" aria-modal="true" aria-labelledby="t4uw-dt">'
      + '<button type="button" class="t4uw-x" aria-label="Close">\u00d7</button><div class="t4uw-dgrid"><div>'
      + (imgs.length ? '<div class="t4uw-main" style="background-image:url(\'' + cssUrl(imgs[0]) + '\')" role="img" aria-label="' + esc(it.name) + '"></div>' : '<div class="t4uw-ph" style="font-size:64px">\ud83c\udfad</div>');
    if (imgs.length > 1) {
      h += '<div class="t4uw-thumbs">';
      imgs.forEach(function(u, i){ h += '<button type="button" data-u="' + esc(u) + '" aria-label="Photo ' + (i + 1) + '"' + (i ? "" : ' aria-current="true"') + ' style="background-image:url(\'' + cssUrl(u) + '\')"></button>'; });
      h += '</div>';
    }
    h += '</div><div class="t4uw-dbody"><h4 id="t4uw-dt">' + esc(it.name) + '</h4>'
      + '<div class="t4uw-price">' + esc(priceOf(it)) + '</div>'
      + (facts.length ? '<ul class="t4uw-facts">' + facts.map(function(f){ return "<li>" + esc(f) + "</li>"; }).join("") + '</ul>' : "")
      + (it.description ? '<p class="t4uw-desc">' + esc(it.description) + '</p>' : "");
    if (canAsk) {
      h += '<form class="t4uw-form" novalidate><div style="font-weight:700;font-size:15px">Request this item</div>'
        + '<label>Your name<input name="name" autocomplete="name" required maxlength="100"></label>'
        + '<label>Email<input name="email" type="email" autocomplete="email" required maxlength="200"></label>'
        + '<label>Phone (optional)<input name="phone" type="tel" autocomplete="tel" maxlength="40"></label>'
        + '<label>Dates you need it<input name="dates" maxlength="120" placeholder="e.g. March 6 \u2013 March 22"></label>'
        + '<label>Message<textarea name="message" maxlength="2000" placeholder="Show, quantity, sizes, pickup\u2026"></textarea></label>'
        + '<div class="t4uw-hp" aria-hidden="true"><label>Website<input name="website" tabindex="-1" autocomplete="off"></label></div>'
        + '<button type="submit" class="t4uw-btn">Send request</button>'
        + '<div class="t4uw-fine">Your request goes to ' + esc(state.org.name) + ' by email so they can reply to you. Sent with ' + esc(BRAND.name) + '.</div>'
        + '<div class="t4uw-msg" role="status" hidden></div></form>';
    } else {
      var link = it.display_id ? (BRAND.url + "/#/item/" + encodeURIComponent(it.display_id)) : pageUrl;
      h += '<a class="t4uw-btn" href="' + link + '" target="_blank" rel="noopener">View on ' + esc(BRAND.name) + ' \u2192</a>';
    }
    h += '</div></div></div>';
    wrap.innerHTML = h;
    document.body.appendChild(wrap);
    var openedAt = Date.now();
    var prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function close(){
      document.removeEventListener("keydown", onKey, true);
      document.body.style.overflow = prevOverflow;
      if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
      if (opener && opener.focus) opener.focus();
    }
    function onKey(e){
      if (e.key === "Escape") { e.preventDefault(); close(); return; }
      if (e.key === "Tab") { // keep focus inside the dialog
        var f = wrap.querySelectorAll("button,input,textarea,select,a[href]");
        f = Array.prototype.filter.call(f, function(el){ return !el.closest(".t4uw-hp") && !el.disabled; });
        if (!f.length) return;
        var first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    }
    document.addEventListener("keydown", onKey, true);
    wrap.addEventListener("click", function(e){ if (e.target === wrap) close(); });
    wrap.querySelector(".t4uw-x").addEventListener("click", close);
    Array.prototype.forEach.call(wrap.querySelectorAll(".t4uw-thumbs button"), function(b){
      b.addEventListener("click", function(){
        wrap.querySelector(".t4uw-main").style.backgroundImage = "url('" + cssUrl(b.getAttribute("data-u")) + "')";
        Array.prototype.forEach.call(wrap.querySelectorAll(".t4uw-thumbs button"), function(x){ x.removeAttribute("aria-current"); });
        b.setAttribute("aria-current", "true");
      });
    });
    wrap.querySelector(".t4uw-x").focus();

    var form = wrap.querySelector(".t4uw-form");
    if (!form) return;
    form.addEventListener("submit", function(e){
      e.preventDefault();
      var msg = form.querySelector(".t4uw-msg"), btn = form.querySelector("button[type=submit]");
      function show(t, ok){ msg.hidden = false; msg.className = "t4uw-msg " + (ok ? "ok" : "err"); msg.textContent = t; }
      var v = function(n){ return (form.elements[n] && form.elements[n].value || "").trim(); };
      if (!v("name") || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v("email"))) return show("Please add your name and a valid email.", false);
      btn.disabled = true; btn.textContent = "Sending\u2026";
      fetch(FN_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
        org: slug, item_id: it.id, name: v("name"), email: v("email"), phone: v("phone"), dates: v("dates"),
        message: v("message"), website: v("website"), elapsed_ms: Date.now() - openedAt
      }) })
        .then(function(r){ return r.json().catch(function(){ return {}; }).then(function(j){ return { ok: r.ok, j: j }; }); })
        .then(function(res){
          if (res.ok && res.j && res.j.ok) {
            show("Request sent. " + state.org.name + " will reply to you by email.", true);
            Array.prototype.forEach.call(form.querySelectorAll("input,textarea"), function(el){ el.disabled = true; });
            btn.textContent = "Sent";
          } else {
            show((res.j && res.j.error) || "We couldn't send your request. Please try again later.", false);
            btn.disabled = false; btn.textContent = "Send request";
          }
        })
        .catch(function(){ show("We couldn't send your request. Please check your connection and try again.", false); btn.disabled = false; btn.textContent = "Send request"; });
    });
  }
})();
