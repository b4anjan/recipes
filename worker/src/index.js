/* Mohanika's Kitchen API (Cloudflare Worker).
 *
 * Public, no sign-in:
 *   POST /api/recipes          anyone sends a recipe; it is saved as "pending" (not shown anywhere yet)
 *   GET  /api/recipes          approved recipes, short form, for the home page
 *   GET  /api/recipes/:id      one approved recipe, full form, for recipe.html
 *   GET  /photos/:id.jpg       photo of an approved recipe
 * Admin only (header  Authorization: Bearer <ADMIN_KEY>):
 *   GET    /api/admin/recipes?status=pending|approved
 *   GET    /api/admin/photo/:id          photo of any recipe, pending included
 *   POST   /api/admin/recipes/:id/approve
 *   POST   /api/admin/recipes/:id/unpublish   (back to pending, nothing deleted)
 *   DELETE /api/admin/recipes/:id        recipe and its photo, gone for good
 *
 * Nothing about the visitor is stored: no email, no account, no IP address. The IP is only used,
 * in memory, by Cloudflare's rate limiter to stop one person flooding the form.
 */

// ---------- The fixed vocabulary (same lists as create.html) ----------
const COURSE = ["starter", "main", "side", "dessert", "drink", "snack", "sauce", "bread"];
const WHEN = ["breakfast", "lunch", "dinner", "latenight", "gamenight", "party", "festival", "quick", "kids", "mealprep"];
const DIET = ["veg", "vegan", "gf", "df", "egg"];
const SPICE = ["none", "mild", "medium", "hot"];
const CUISINE = ["Nepali", "Indian", "Tibetan", "Newari", "Chinese", "Thai", "Mexican", "American", "Italian", "Middle Eastern", "Fusion", "Other"];
const UNITS = ["", "g", "kg", "ml", "l", "tsp", "tbsp", "cup", "oz", "lb", "pinch", "clove", "piece", "can", "to taste"];
const HEAT = ["off", "low", "medlow", "med", "medhigh", "high"];
const STIR = ["", "No stirring", "Stir once", "Every few minutes", "Every minute", "Every 30 seconds", "Constantly"];

const MAX_BODY = 3_500_000;       // whole request, photo included
const MAX_PHOTO = 2_500_000;      // bytes after decoding
const MAX_PENDING = 300;          // safety valve if someone floods the queue

// ---------- Small helpers ----------
const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", ...headers } });
const fail = (status, error) => json({ ok: false, error }, status);

function cors(req, env) {
  const origin = req.headers.get("origin") || "";
  const allowed = (env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean);
  const h = { "vary": "origin" };
  if (allowed.includes(origin)) {
    h["access-control-allow-origin"] = origin;
    h["access-control-allow-methods"] = "GET, POST, DELETE, OPTIONS";
    h["access-control-allow-headers"] = "content-type, authorization";
    h["access-control-max-age"] = "86400";
  }
  return h;
}
function withHeaders(res, extra) {
  const r = new Response(res.body, res);
  for (const [k, v] of Object.entries(extra)) r.headers.set(k, v);
  r.headers.set("x-content-type-options", "nosniff");
  return r;
}

function newId() {
  const abc = "abcdefghjkmnpqrstuvwxyz23456789";        // no look-alike letters
  const b = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(b, x => abc[x % abc.length]).join("");
}

// Clean text: trim, collapse runs of spaces, drop control characters, cap the length.
function text(v, max, { multiline = false } = {}) {
  if (typeof v !== "string" && typeof v !== "number") return "";
  let s = String(v).normalize("NFC").replace(multiline ? /[\u0000-\u0009\u000B-\u001F\u007F]/g : /[\u0000-\u001F\u007F]/g, "");
  s = multiline ? s.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n") : s.replace(/\s+/g, " ");
  return s.trim().slice(0, max);
}
const pick = (v, list, dflt = "") => (list.includes(v) ? v : dflt);
const pickMany = (v, list) => (Array.isArray(v) ? [...new Set(v.filter(x => list.includes(x)))] : []);
const intIn = (v, lo, hi) => { const n = Number(v); return Number.isInteger(n) && n >= lo && n <= hi ? n : null; };

// ---------- Check and tidy a submitted recipe. Returns {recipe} or {error}. ----------
function clean(r) {
  if (!r || typeof r !== "object") return { error: "No recipe was sent." };
  const out = {
    v: 1,
    by: { name: text(r.by?.name, 60), from: text(r.by?.from, 40), link: text(r.by?.link, 120) },
    title: text(r.title, 60),
    local: text(r.local, 40),
    desc: text(r.desc, 200),
    course: pick(r.course, COURSE),
    when: pickMany(r.when, WHEN),
    cuisine: pick(r.cuisine, CUISINE),
    spice: pick(r.spice, SPICE, "mild"),
    diet: pickMany(r.diet, DIET),
    prep: intIn(r.prep, 0, 1440),
    cook: intIn(r.cook, 0, 1440),
    serves: intIn(r.serves, 1, 50),
    ing: (Array.isArray(r.ing) ? r.ing : []).slice(0, 40).map(g => ({
      amt: text(g?.amt, 12), unit: pick(g?.unit, UNITS), name: text(g?.name, 80), note: text(g?.note, 80)
    })).filter(g => g.name),
    steps: (Array.isArray(r.steps) ? r.steps : []).slice(0, 30).map(s => ({
      t: text(s?.t, 50), d: text(s?.d, 600, { multiline: true }), heat: pick(s?.heat, HEAT, "off"),
      stir: pick(s?.stir, STIR), min: intIn(s?.min, 1, 600) ?? ""
    })).filter(s => s.t || s.d),
    tips: text(r.tips, 600, { multiline: true })
  };
  // Only keep a link that is an @handle or a normal web address (no javascript: or other schemes).
  const link = out.by.link;
  if (link && !/^@?[\w.]{2,30}$/.test(link) && !/^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/[^\s<>"']*)?$/i.test(link)) out.by.link = "";

  if (!out.by.name) return { error: "Please add your name." };
  if (!out.title) return { error: "Please add a recipe name." };
  if (out.desc.length < 20) return { error: "Please add a short description (at least 20 characters)." };
  if (!out.course) return { error: "Please choose what the dish is (starter, main…)." };
  if (out.prep === null || out.cook === null || out.serves === null) return { error: "Please add prep time, cook time and servings." };
  if (out.ing.length < 2) return { error: "Please add at least 2 ingredients." };
  const complete = out.steps.filter(s => s.t && s.d.length >= 10);
  if (complete.length < 2 || complete.length !== out.steps.length) return { error: "Each step needs a short title and what to do (at least 2 steps)." };
  if (r.agree !== true) return { error: "Please tick that you're happy to share this recipe." };
  return { recipe: out };
}
const tagsOf = r => [r.course, ...r.when, ...r.diet, (r.prep + r.cook) <= 30 ? "quick" : ""].filter(Boolean).filter((t, i, a) => a.indexOf(t) === i).join(" ");

// Photo arrives as a data URL made on the phone (already shrunk). Accept JPEG, PNG or WebP only.
function decodePhoto(dataUrl) {
  if (!dataUrl) return { bytes: null };
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl));
  if (!m) return { error: "That photo couldn't be read. Try a JPEG or PNG." };
  let bin;
  try { bin = atob(m[2]); } catch { return { error: "That photo couldn't be read." }; }
  if (bin.length > MAX_PHOTO) return { error: "That photo is too large." };
  const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
  const jpeg = bytes[0] === 0xFF && bytes[1] === 0xD8;
  const png = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47;
  const webp = bin.slice(0, 4) === "RIFF" && bin.slice(8, 12) === "WEBP";
  if (!(jpeg || png || webp)) return { error: "That file isn't a photo." };
  return { bytes, type: jpeg ? "image/jpeg" : png ? "image/png" : "image/webp" };
}

async function isAdmin(req, env) {
  const h = req.headers.get("authorization") || "";
  const given = h.startsWith("Bearer ") ? h.slice(7) : "";
  const real = env.ADMIN_KEY || "";
  if (!given || real.length < 24) return false;
  const enc = new TextEncoder();
  // Hash both first so the comparison takes the same time whatever the key length.
  const [a, b] = await Promise.all([crypto.subtle.digest("SHA-256", enc.encode(given)), crypto.subtle.digest("SHA-256", enc.encode(real))]);
  return crypto.subtle.timingSafeEqual(a, b);
}
async function limited(binding, key) {
  if (!binding) return false;                       // local tests without the binding
  try { const { success } = await binding.limit({ key }); return !success; } catch { return false; }
}

const summary = row => {
  const r = JSON.parse(row.data);
  return {
    id: row.id, title: row.title, creator: row.creator, from: r.by.from, desc: r.desc, local: r.local,
    course: r.course, tags: row.tags, cuisine: r.cuisine, spice: r.spice, prep: r.prep, cook: r.cook, serves: r.serves,
    photo: row.photo ? `photos/${row.id}` : null, approvedAt: row.approved_at
  };
};
const full = (row, admin) => ({ ...JSON.parse(row.data), id: row.id, status: row.status, createdAt: row.created_at, approvedAt: row.approved_at,
  photo: row.photo ? (admin ? `api/admin/photo/${row.id}` : `photos/${row.id}`) : null });

// ---------- Routes ----------
async function route(req, env, ctx) {
  const url = new URL(req.url);
  const p = url.pathname.replace(/\/+$/, "") || "/";
  const ip = req.headers.get("cf-connecting-ip") || "local";

  if (p === "/api/health") return json({ ok: true });

  // Public: approved list
  if (p === "/api/recipes" && req.method === "GET") {
    const { results } = await env.DB.prepare(
      "SELECT id, title, creator, tags, data, photo, approved_at FROM recipes WHERE status = 'approved' ORDER BY approved_at DESC LIMIT 500"
    ).all();
    return json({ ok: true, recipes: results.map(summary) }, 200, { "cache-control": "public, max-age=60" });
  }

  // Public: one approved recipe
  let m = /^\/api\/recipes\/([a-z0-9]{6,16})$/.exec(p);
  if (m && req.method === "GET") {
    const row = await env.DB.prepare("SELECT * FROM recipes WHERE id = ? AND status = 'approved'").bind(m[1]).first();
    if (!row) return fail(404, "This recipe isn't available.");
    return json({ ok: true, recipe: full(row, false) }, 200, { "cache-control": "public, max-age=60" });
  }

  // Public: send a recipe
  if (p === "/api/recipes" && req.method === "POST") {
    if (await limited(env.SUBMIT_LIMIT, "submit:" + ip)) return fail(429, "Too many recipes sent in a minute. Please wait and try again.");
    const len = Number(req.headers.get("content-length") || 0);
    if (len > MAX_BODY) return fail(413, "That's too large to send. Try a smaller photo.");
    let body;
    try { const raw = await req.text(); if (raw.length > MAX_BODY) return fail(413, "That's too large to send."); body = JSON.parse(raw); }
    catch { return fail(400, "That didn't arrive in one piece. Please try again."); }
    if (body.website) return json({ ok: true, id: newId() });          // hidden field only bots fill in
    const { recipe, error } = clean(body.recipe);
    if (error) return fail(400, error);
    const photo = decodePhoto(body.recipe?.photo);
    if (photo.error) return fail(400, photo.error);
    if (photo.bytes && body.recipe?.photoOk !== true) return fail(400, "Please tick that you took the photo or have permission to share it.");
    const pending = await env.DB.prepare("SELECT COUNT(*) AS n FROM recipes WHERE status = 'pending'").first();
    if (pending && pending.n >= MAX_PENDING) return fail(503, "We have a lot of recipes waiting for review. Please try again in a few days.");

    const id = newId(), now = Date.now();
    if (photo.bytes) await env.PHOTOS.put(`r/${id}`, photo.bytes, { httpMetadata: { contentType: photo.type } });
    await env.DB.prepare("INSERT INTO recipes (id, status, title, creator, tags, data, photo, created_at) VALUES (?, 'pending', ?, ?, ?, ?, ?, ?)")
      .bind(id, recipe.title, recipe.by.name, tagsOf(recipe), JSON.stringify(recipe), photo.bytes ? `r/${id}` : null, now).run();
    return json({ ok: true, id }, 201);
  }

  // Public: photo of an approved recipe
  m = /^\/photos\/([a-z0-9]{6,16})$/.exec(p);
  if (m && req.method === "GET") {
    const row = await env.DB.prepare("SELECT photo FROM recipes WHERE id = ? AND status = 'approved'").bind(m[1]).first();
    if (!row || !row.photo) return new Response("Not found", { status: 404 });
    const obj = await env.PHOTOS.get(row.photo);
    if (!obj) return new Response("Not found", { status: 404 });
    return new Response(obj.body, { headers: {
      "content-type": obj.httpMetadata?.contentType || "image/jpeg",
      "cache-control": "public, max-age=86400", etag: obj.httpEtag } });
  }

  // ---------- Admin ----------
  if (p.startsWith("/api/admin/")) {
    if (await limited(env.ADMIN_LIMIT, "admin:" + ip)) return fail(429, "Too many tries. Wait a minute.");
    if (!(await isAdmin(req, env))) return fail(401, "Wrong admin key.");

    if (p === "/api/admin/recipes" && req.method === "GET") {
      const status = url.searchParams.get("status") === "approved" ? "approved" : "pending";
      const { results } = await env.DB.prepare(
        `SELECT * FROM recipes WHERE status = ? ORDER BY ${status === "approved" ? "approved_at" : "created_at"} DESC LIMIT 500`
      ).bind(status).all();
      const counts = await env.DB.prepare("SELECT status, COUNT(*) AS n FROM recipes GROUP BY status").all();
      return json({ ok: true, recipes: results.map(r => full(r, true)),
        counts: Object.fromEntries(counts.results.map(c => [c.status, c.n])) }, 200, { "cache-control": "no-store" });
    }
    m = /^\/api\/admin\/photo\/([a-z0-9]{6,16})$/.exec(p);
    if (m && req.method === "GET") {
      const row = await env.DB.prepare("SELECT photo FROM recipes WHERE id = ?").bind(m[1]).first();
      const obj = row?.photo ? await env.PHOTOS.get(row.photo) : null;
      if (!obj) return new Response("Not found", { status: 404 });
      return new Response(obj.body, { headers: { "content-type": obj.httpMetadata?.contentType || "image/jpeg", "cache-control": "no-store" } });
    }
    m = /^\/api\/admin\/recipes\/([a-z0-9]{6,16})(?:\/(approve|unpublish))?$/.exec(p);
    if (m) {
      const [, id, action] = m;
      if (req.method === "POST" && action === "approve") {
        const r = await env.DB.prepare("UPDATE recipes SET status = 'approved', approved_at = ? WHERE id = ?").bind(Date.now(), id).run();
        return r.meta.changes ? json({ ok: true }) : fail(404, "Recipe not found.");
      }
      if (req.method === "POST" && action === "unpublish") {
        const r = await env.DB.prepare("UPDATE recipes SET status = 'pending', approved_at = NULL WHERE id = ?").bind(id).run();
        return r.meta.changes ? json({ ok: true }) : fail(404, "Recipe not found.");
      }
      if (req.method === "DELETE" && !action) {
        const row = await env.DB.prepare("SELECT photo FROM recipes WHERE id = ?").bind(id).first();
        if (!row) return fail(404, "Recipe not found.");
        if (row.photo) await env.PHOTOS.delete(row.photo);
        await env.DB.prepare("DELETE FROM recipes WHERE id = ?").bind(id).run();
        return json({ ok: true });
      }
    }
    return fail(404, "Unknown admin request.");
  }

  return fail(404, "Not found.");
}

export default {
  async fetch(req, env, ctx) {
    const h = cors(req, env);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
    try {
      return withHeaders(await route(req, env, ctx), h);
    } catch (err) {
      console.error(err && err.stack || err);
      return withHeaders(fail(500, "Something went wrong on our side. Please try again."), h);
    }
  }
};
