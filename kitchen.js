/* Shared by create.html (live preview), admin.html (review) and recipe.html.
   The fixed vocabulary every visitor recipe uses, the API address, and the recipe preview.
   The same lists live in worker/src/index.js; change both together. */
(() => {
const COURSE = [["starter","🥟","Starter"],["main","🍛","Main"],["side","🥗","Side"],["dessert","🍮","Dessert"],["drink","🥤","Drink"],["snack","🥨","Snack"],["sauce","🌶️","Sauce & pickle"],["bread","🫓","Bread & rice"]];
const WHEN = [["breakfast","☀️","Breakfast"],["lunch","🥪","Lunch"],["dinner","🌙","Dinner"],["latenight","🦉","Late night"],["gamenight","🏟️","Game night"],["party","🎉","Party"],["festival","🪔","Festival"],["quick","⚡","Quick (under 30 min)"],["kids","🧒","Kids love it"],["mealprep","📦","Meal prep"]];
const DIET = [["veg","Vegetarian"],["vegan","Vegan"],["gf","Gluten-free"],["df","Dairy-free"],["egg","Contains egg"]];
const SPICE = [["none","None"],["mild","Mild"],["medium","Medium"],["hot","Hot"]];
const CUISINE = ["Nepali","Indian","Tibetan","Newari","Chinese","Thai","Mexican","American","Italian","Middle Eastern","Fusion","Other"];
const UNITS = ["","g","kg","ml","l","tsp","tbsp","cup","oz","lb","pinch","clove","piece","can","to taste"];
const HEAT = [["off","Off",0],["low","Low",1],["medlow","Med-low",2],["med","Medium",3],["medhigh","Med-high",4],["high","High",5]];
const HEATL = {off:"Heat off",low:"Low",medlow:"Medium-low",med:"Medium",medhigh:"Medium-high",high:"High"};
const STIR = ["No stirring","Stir once","Every few minutes","Every minute","Every 30 seconds","Constantly"];

/* Where the recipe API lives. Local tests use the Worker running on this computer. */
const API = /^(localhost|127\.0\.0\.1)$/.test(location.hostname)
  ? "http://localhost:8787/"
  : "https://mohanikas-kitchen-api.WORKERS_SUBDOMAIN.workers.dev/";
/* Until the Worker's real address is filled in above, recipe sharing stays switched off on the site. */
const READY = !API.includes("WORKERS_SUBDOMAIN");

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]));
const lbl = (list, v) => (list.find(x => x[0] === v) || [])[2] || (list.find(x => x[0] === v) || [])[1] || "";
function heatBadge(h) {
  const n = (HEAT.find(x => x[0] === h) || [0,0,0])[2];
  return `<span class="hb ${n ? "" : "off"}"><span class="bars" aria-hidden="true">${[1,2,3,4,5].map(k => `<i class="${k <= n ? "on" : ""}"></i>`).join("")}</span>${HEATL[h] || "Heat off"}</span>`;
}
/* Photo addresses come from the phone (data:) or our own API/blob; anything else is ignored. */
const safeImg = u => (/^(data:image\/(jpeg|png|webp);base64,|blob:|https?:\/\/)[^"'()\s]*$/.test(u || "") ? u : "");

/* The recipe as it will look, from the form's data. R.photo may be a data:, blob: or https: address. */
function previewHTML(R) {
  const total = (+R.prep || 0) + (+R.cook || 0);
  const tags = [lbl(COURSE, R.course), R.cuisine, ...R.when.map(w => lbl(WHEN, w))].filter(Boolean);
  const link = R.by.link.trim();
  const linkHtml = link ? (/^@?[\w.]{2,30}$/.test(link) ? ` · <span>@${esc(link.replace(/^@/, ""))}</span>` : ` · <span>${esc(link.replace(/^https?:\/\//, ""))}</span>`) : "";
  const ings = R.ing.filter(g => g.name.trim());
  const steps = R.steps.filter(s => s.t.trim() || s.d.trim());
  const tips = R.tips.split("\n").map(t => t.trim()).filter(Boolean);
  return `
    <p class="by">Created by <strong>${esc(R.by.name.trim() || "Your name")}</strong>${R.by.from.trim() ? ` · ${esc(R.by.from.trim())}` : ""}${linkHtml}</p>
    <div class="tags">${tags.length ? tags.map(t => `<span class="tag">${esc(t)}</span>`).join("") : `<span class="tag" style="color:var(--muted)">Category</span>`}</div>
    <h2 class="title">${esc(R.title.trim() || "Your recipe name")}</h2>
    ${R.local.trim() ? `<div class="local">${esc(R.local)}</div>` : ""}
    <p class="desc">${esc(R.desc.trim() || "Your short description shows here.")}</p>
    <div class="facts">
      ${R.prep !== "" ? `<span>Prep ${+R.prep} min</span>` : ""}${R.cook !== "" ? `<span>Cook ${+R.cook} min</span>` : ""}
      ${total ? `<span>Total ${total} min</span>` : ""}${+R.serves ? `<span>Serves ${+R.serves}</span>` : ""}
      ${R.spice && R.spice !== "none" ? `<span class="sp">${esc(lbl(SPICE, R.spice))}</span>` : ""}
      ${R.diet.map(d => `<span class="dt">${esc(lbl(DIET, d))}</span>`).join("")}
    </div>
    <div class="hero ${R.photo ? "has" : ""}" style="${safeImg(R.photo) ? `background-image:url('${safeImg(R.photo)}')` : ""}">${R.photo ? "" : "Your photo"}</div>
    <span class="start">▶ Start cooking</span>
    <h3>Ingredients</h3>
    ${ings.length ? `<ul class="ing">${ings.map(g => `<li><span class="amt">${esc([g.amt, g.unit].filter(Boolean).join(" ")) || "&nbsp;"}</span><span>${esc(g.name)}${g.note.trim() ? ` <span class="nt">${esc(g.note)}</span>` : ""}</span></li>`).join("")}</ul>` : `<p class="empty">Your ingredients show here.</p>`}
    <h3>Steps</h3>
    ${steps.length ? `<ol class="steps">${steps.map(s => `<li><h4>${esc(s.t.trim() || "Step title")}</h4>
        <div class="meta-row">${heatBadge(s.heat)}${s.stir ? `<span class="stircue">${esc(s.stir)}</span>` : ""}${+s.min ? `<span class="tmr">⏱ ${+s.min} min timer</span>` : ""}</div>
        <p>${esc(s.d)}</p></li>`).join("")}</ol>` : `<p class="empty">Your steps show here.</p>`}
    ${tips.length ? `<h3>Tips</h3><ul class="tips">${tips.map(t => `<li>${esc(t)}</li>`).join("")}</ul>` : ""}`;
}


window.MK = { READY, COURSE, WHEN, DIET, SPICE, CUISINE, UNITS, HEAT, HEATL, STIR, API, esc, lbl, heatBadge, safeImg, previewHTML };
})();
