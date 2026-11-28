# Changelog

## 2026-11-28: recipes shared by visitors (sharing switches on once the Worker is deployed)
- Until then: the "Share your own recipe" card shows a Coming soon badge; the form works (draft, preview, checks) with a Coming soon note, and Send explains that sending opens soon.
- `create.html`: open form (no sign-in) in the site's fixed recipe format, live preview, draft kept on the phone, sends to the review queue.
- `recipe.html?id=…`: page for approved visitor recipes with Start cooking, timers, servings scaling, heat and stir badges.
- `admin.html`: Mohan's review page (admin key): Waiting / Live, approve, unpublish, delete (photo included).
- Home page: category filters (what / when), approved visitor recipes with "Shared by", "Share your own recipe" card.
- Cloudflare backend: Worker API (`worker/`), D1 database, R2 photos; deployed by Cloudflare Workers Builds.

## 2026-11-28: real phone app and offline mode
- Service worker now registered on every page (the home page never registered it, so phones only got a home-screen shortcut with a browser badge, not an installed app).
- `sw.js`: network first for pages and site files; each opened page is saved on the phone and opens with no signal; unseen pages show the new `offline.html` (lists saved recipes, reloads when back online). Weak Wi-Fi: saved page after 4 s. Timer notifications unchanged.
- New `install.js`: install banner at the top of every page (Android: browser install dialog; iPhone: Share → Add to Home Screen steps; Android Firefox: ⋮ menu steps). × hides it 30 days; phone icon in the top bar reopens it; hidden once installed; returns if uninstalled.
- `manifest.webmanifest`: added `id`, `categories`, separate "any" and "maskable" icons, and long-press shortcuts to each recipe.
- README: new "Phone app and offline" section; adding-a-recipe steps mention the shortcut and `install.js`.

## 2026-10-28
- Background music with a play/pause button on every page (`music.js`).
