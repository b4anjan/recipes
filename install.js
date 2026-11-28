/* Install Mohanika's Kitchen as a phone app. Loaded on every page.
   - Registers sw.js on every page (the browser only offers "Install app" once the page it
     is on is controlled by a service worker; before, only the recipe pages registered it).
   - Shows an install banner at the top of the page (not floating, so it never covers the
     cooking timers, the music button or the alarm):
       Android Chrome / Brave / Edge / Samsung: "Install" opens the browser's own install dialog.
       iPhone / iPad (Safari, Chrome, Brave): steps for Share → Add to Home Screen.
       Android Firefox: steps for the ⋮ menu → Install.
   - × hides the banner for 30 days. The "Install app" button in the top bar stays, so it can
     be installed any time.
   - Once installed, nothing shows. If the app is uninstalled later, Chrome starts offering
     the install again and the banner comes back.
   - Opened from the home-screen icon, everything stays hidden. */
(() => {
  const HIDE_KEY = "mk-install-hide";   // time (ms) until which the banner stays hidden
  const DONE_KEY = "mk-installed";      // "1" after the browser reports the app was installed
  const HIDE_DAYS = 30;
  const ls = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} },
  };

  try { if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {}); } catch (e) {}

  const standalone = (window.matchMedia && matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true;
  if (standalone) { ls.set(DONE_KEY, "1"); return; }

  const ua = navigator.userAgent || "";
  const isIOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/.test(ua);
  const hasPrompt = "onbeforeinstallprompt" in window;    // Chromium browsers
  let deferred = null;                                      // Chrome's saved install prompt
  let mode = null;                                          // "prompt" | "ios" | "menu"

  const shareIcon = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M8 7l4-4 4 4"/><path d="M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1"/></svg>';
  const phoneIcon = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="2" width="12" height="20" rx="3"/><path d="M12 7v7M9 11l3 3 3-3M10.5 18.5h3"/></svg>';
  const plusIcon = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8v8M8 12h8"/></svg>';

  const css = `
.mk-install{display:none;padding:calc(12px + env(safe-area-inset-top,0px)) max(14px,env(safe-area-inset-right,0px)) 12px max(14px,env(safe-area-inset-left,0px));
  background:var(--surface,#fff);border-bottom:1px solid var(--line,#dfe3d6);color:var(--fg,#1d221c);font:15px/1.45 var(--body,system-ui,sans-serif)}
.mk-install.show{display:block;animation:mkIn .25s ease-out}
@keyframes mkIn{from{opacity:0;transform:translateY(-8px)}to{opacity:1;transform:none}}
.mk-install .row{max-width:1040px;margin:0 auto;display:flex;align-items:center;gap:12px}
.mk-install img{width:44px;height:44px;border-radius:11px;flex:none}
.mk-install .txt{flex:1;min-width:0}
.mk-install b{display:block;font:800 1rem/1.25 var(--display,system-ui,sans-serif);text-wrap:balance}
.mk-install .sub{color:var(--muted,#5d665a);font-size:.86rem}
.mk-install .go{flex:none;border:0;border-radius:999px;padding:9px 16px;background:var(--lime,#3f7a19);color:var(--on-accent,#fff);font:700 .9rem var(--display,system-ui,sans-serif);cursor:pointer}
.mk-install .x{flex:none;width:36px;height:36px;margin-right:-6px;border:0;border-radius:50%;background:transparent;color:var(--muted,#5d665a);font-size:22px;line-height:1;cursor:pointer}
.mk-install .x:hover{background:var(--line,#dfe3d6)}
.mk-install ol{max-width:1040px;margin:10px auto 0;padding:10px 14px 10px 34px;background:var(--bg,#f6f7f2);border-radius:12px;font-size:.92rem}
.mk-install ol li+li{margin-top:4px}
.mk-install .ico{display:inline-flex;vertical-align:-4px;color:var(--lime,#3f7a19)}
.mk-install button:focus-visible,.mk-inst-btn:focus-visible{outline:3px solid var(--corn,#f2b705);outline-offset:2px}
.mk-inst-btn{display:none;align-items:center;gap:6px;font:700 .95rem var(--body,system-ui,sans-serif);color:var(--lime,#3f7a19);
  background:transparent;border:1px solid var(--line,#dfe3d6);border-radius:12px;padding:9px 12px;cursor:pointer;white-space:nowrap}
@media (max-width:429px){.mk-inst-btn{padding:9px}.mk-inst-btn span{display:none}}
.mk-inst-btn.show{display:inline-flex}
.mk-topgroup{display:flex;align-items:center;gap:8px}
@media (prefers-reduced-motion: reduce){.mk-install.show{animation:none}}`;

  function build() {
    const style = document.createElement("style");
    style.textContent = css;
    document.head.appendChild(style);

    // Banner at the very top of the page.
    const bar = document.createElement("section");
    bar.className = "mk-install";
    bar.setAttribute("aria-label", "Install the app");
    bar.innerHTML = `<div class="row">
        <img src="images/icon-192.png" alt="">
        <div class="txt"><b>Mohanika's Kitchen app</b><span class="sub"></span></div>
        <button type="button" class="go">Install</button>
        <button type="button" class="x" aria-label="Hide for 30 days" title="Hide for 30 days">×</button>
      </div>`;
    document.body.insertBefore(bar, document.body.firstChild);
    // Recipe pages pad the body; pull the banner out to the screen edges on every page.
    const cs = getComputedStyle(document.body);
    bar.style.margin = `-${cs.paddingTop} -${cs.paddingRight} ${cs.paddingTop === "0px" ? "4px" : cs.paddingTop} -${cs.paddingLeft}`;

    // "Install app" button in the top bar. Home: inside the nav. Recipe pages: next to Share.
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "mk-inst-btn";
    btn.innerHTML = `${phoneIcon}<span>Install app</span>`;
    btn.setAttribute("aria-label", "Install app");
    btn.title = "Install app";
    const share = document.getElementById("shareBtn");
    const nav = document.querySelector(".topbar nav");
    if (share) {
      const g = document.createElement("div");
      g.className = "mk-topgroup";
      share.parentNode.insertBefore(g, share);
      g.appendChild(btn); g.appendChild(share);
    } else if (nav) {
      nav.classList.add("mk-topgroup");
      nav.insertBefore(btn, nav.firstChild);
    }

    bar.querySelector(".x").addEventListener("click", () => {
      ls.set(HIDE_KEY, String(Date.now() + HIDE_DAYS * 864e5));
      bar.classList.remove("show");
    });
    bar.querySelector(".go").addEventListener("click", install);
    btn.addEventListener("click", () => {
      if (mode === "prompt") return install();
      // iPhone / Firefox: bring the banner back with its steps open and scroll to it.
      fill(); bar.classList.add("show");
      window.scrollTo({ top: 0, behavior: "smooth" });
      bar.querySelector(".x").focus({ preventScroll: true });
    });
    return { bar, btn };
  }

  let ui = null;
  function fill() {
    const sub = ui.bar.querySelector(".sub"), go = ui.bar.querySelector(".go");
    const old = ui.bar.querySelector("ol"); if (old) old.remove();
    if (mode === "prompt") {
      sub.textContent = "Opens full screen and works with no signal.";
      go.style.display = "";
      return;
    }
    go.style.display = "none";
    sub.textContent = "Add it to your home screen in two taps:";
    const ol = document.createElement("ol");
    ol.innerHTML = mode === "ios"
      ? `<li>Tap <span class="ico">${shareIcon}</span> <b style="display:inline">Share</b> (bottom of the screen in Safari, top right in Chrome)</li>
         <li>Scroll down and tap <span class="ico">${plusIcon}</span> <b style="display:inline">Add to Home Screen</b></li>`
      : `<li>Tap the browser menu <b style="display:inline">⋮</b></li>
         <li>Tap <b style="display:inline">Install</b> or <b style="display:inline">Add to Home screen</b></li>`;
    ui.bar.appendChild(ol);
  }

  function hiddenByUser() { return Number(ls.get(HIDE_KEY) || 0) > Date.now(); }

  function show(m) {
    mode = m;
    if (!ui) ui = build();
    fill();
    ui.btn.classList.add("show");
    if (!hiddenByUser() && ls.get(DONE_KEY) !== "1") ui.bar.classList.add("show");
  }

  function hideAll() {
    if (!ui) return;
    ui.bar.classList.remove("show");
    ui.btn.classList.remove("show");
  }

  async function install() {
    if (!deferred) return;
    const d = deferred; deferred = null;
    try {
      d.prompt();
      const choice = await d.userChoice;
      if (choice && choice.outcome === "accepted") { ls.set(DONE_KEY, "1"); hideAll(); }
    } catch (e) {}
  }

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();             // keep Chrome's mini-bar away; our banner offers it instead
    deferred = e;
    ls.del(DONE_KEY);               // Chrome only offers this when the app is NOT installed
    const go = () => show("prompt");
    if (document.body) go(); else document.addEventListener("DOMContentLoaded", go);
  });

  window.addEventListener("appinstalled", () => { ls.set(DONE_KEY, "1"); deferred = null; hideAll(); });

  function start() {
    if (isIOS) return show("ios");
    if (isAndroid && !hasPrompt) return show("menu");   // Firefox for Android
    // Chromium: wait for beforeinstallprompt above. If it never fires, the app is already
    // installed (or the browser can't install), so nothing is shown.
  }
  if (document.body) start(); else document.addEventListener("DOMContentLoaded", start);
})();
