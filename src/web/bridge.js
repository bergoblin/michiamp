// Michiamp: bridge injected into music.youtube.com (which runs hidden).
// It reads the player state and runs commands, the equalizer/visualizer (Web Audio),
// queue, search, library and lyrics.
/* global ytcfg */   // provided by the YouTube Music page
// If YouTube changes its site and something breaks, this is the file to adjust.
//
// Messages to the host (first character = type):
//   B startup · S state · T tray · R resume · L lyrics · Q queue · H search · Y library
//   V visualizer · F full screen · K key (in video mode) · G page (album/artist/playlist)
//   E song ended (local list mode) · U full queue (to save it) · X diagnostics · D playback stalled
//   (K also carries the full screen control actions: __pp, __prev, __next, __exitFs...)
(() => {
  "use strict";
  if (window.top !== window) return;
  if (location.hostname !== "music.youtube.com") return;
  if (window.__mb) return;

  const post = m => { try { window.chrome.webview.postMessage(m); } catch (e) { } };
  const q = s => document.querySelector(s);
  const qa = s => Array.from(document.querySelectorAll(s));
  const txt = el => (el ? el.textContent.replace(/\s+/g, " ").trim() : "");
  const player = () => document.getElementById("movie_player");
  const video = () => q("video.video-stream") || q("video");
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  // Health of each way into YouTube Music: "ok" = the usual way works, "alt" = a backup way was needed,
  // "fail" = nothing worked. When YouTube changes something small, the backup ways keep Michiamp working
  // until an update; the host shows a short notice in Settings and the diagnostics file lists the details.
  const health = {};
  const mark = (k, how) => { health[k] = how; };
  let healthSent = "", altQueue = [];
  const altLike = {};

  // Prevents the "Leave site?" prompt when Michiamp navigates.
  window.addEventListener("beforeunload", e => { e.stopImmediatePropagation(); }, true);

  // ------------------------------------------------------------ Resume where playback left off
  // The host opens .../watch?v=ID&list=...&mb_resume=SECONDS. When YouTube tries to start
  // the song, we pause it and jump to the saved second.
  const params = new URLSearchParams(location.search);
  let resumeAt = params.has("mb_resume") && isFinite(+params.get("mb_resume")) ? +params.get("mb_resume") : null;
  let userIntent = false;

  const adOn = () => { const mp = player(); return !!(mp && mp.classList && mp.classList.contains("ad-showing")); };
  // Position and length of the song. YouTube's player knows them; the media element can keep counting from the
  // song before (it is reused between songs), so it is only the backup, and the source while an ad plays.
  function clock() {
    const v = video(), mp = player();
    const vd = v && isFinite(v.duration) ? v.duration : 0, own = { time: v ? v.currentTime : 0, dur: vd };
    if (v && adOn()) return own;
    try {
      const time = mp.getCurrentTime(), dur = mp.getDuration();
      if (isFinite(time) && dur > 0) return { time, dur };
    } catch (e) { }
    return own;
  }

  // Jump to a second. Through YouTube's player when it can (it keeps its own state right), then checked a few
  // times: YouTube sometimes ignores a jump while it is busy loading, so it is asked again until it gets there.
  // Another jump, another song or previous / next end the checks.
  let seekSeq = 0;
  function seekTo(sec) {
    sec = Math.max(0, +sec || 0);
    if (adOn()) return;                                             // ads are never skipped or moved
    const seq = ++seekSeq, id = currentId(), at = performance.now();
    const go = direct => {
      const mp = player(), v = video();
      try { if (!direct && mp && mp.seekTo) { mp.seekTo(sec, true); return; } } catch (e) { }
      if (v) try { v.currentTime = sec; } catch (e) { }
    };
    go(false);
    const first = video();
    if (first) first.addEventListener("seeked", () => setTimeout(report, 0), { once: true });
    [400, 1000, 1900, 3000].forEach((ms, n) => setTimeout(() => {
      if (seq !== seekSeq || currentId() !== id || adOn()) return;
      const v = video(), c = clock();
      const there = c.time > sec - 2.5 && c.time < sec + (performance.now() - at) / 1000 + 2.5;
      if (there) { seekSeq++; report(); return; }
      if (v && v.seeking) return;                                   // on its way: look again later
      // Last try: the media itself, only when it counts the same time as the player
      go(n === 3 && !!v && Math.abs(v.currentTime - c.time) < 1);
    }, ms));
  }

  document.addEventListener("play", e => {
    const v = e.target;
    if (!(v instanceof HTMLMediaElement)) return;
    if (resumeAt != null && !userIntent) {
      let t = resumeAt;
      resumeAt = null;
      const goOn = params.has("mb_play");                           // the page closed by itself while it was playing
      if (!goOn) v.pause();
      if (v.duration && t > v.duration - 5) t = 0;
      setTimeout(() => seekTo(t), 80);
      if (!goOn) setTimeout(() => {
        if (!v.paused && !userIntent) { try { player().pauseVideo(); } catch (err) { v.pause(); } }
      }, 700);
    }
    if (actx && actx.state !== "running") actx.resume().catch(() => { });
    if (eq.on || vizOn || balance) ensureGraph();
    applyQuality();
  }, true);

  // After a failure the song goes on by itself; if YouTube does not start it, it is asked to
  if (params.has("mb_play")) {
    let n = 0;
    const wait = setInterval(() => {
      if (resumeAt == null || userIntent || ++n > 30) { clearInterval(wait); return; }
      if (n > 4) try { player().playVideo(); } catch (e) { }
    }, 1000);
  }

  // ------------------------------------------------------------ Styles
  // mb-solo: only the video is visible (thumbnail or full screen). mb-full adds the full screen controls.
  const CSS = `
    html.mb-solo, html.mb-solo body { background: #000 !important; overflow: hidden !important; }
    html.mb-solo body * { visibility: hidden !important; }
    html.mb-solo video {
      visibility: visible !important; display: block !important;
      position: fixed !important; left: 0 !important; top: 0 !important; right: auto !important; bottom: auto !important;
      width: 100vw !important; height: 100vh !important; margin: 0 !important;
      object-fit: contain !important; z-index: 2147483647 !important; background: #000 !important;
    }
    html.mb-thumb video { object-fit: cover !important; }
    html.mb-solo .mb-anc {
      transform: none !important; filter: none !important; backdrop-filter: none !important;
      perspective: none !important; contain: none !important; will-change: auto !important;
      clip-path: none !important; mask: none !important;
    }
    html.mb-solo ytmusic-popup-container, html.mb-solo tp-yt-iron-overlay-backdrop { display: none !important; }
    html.mb-nocursor, html.mb-nocursor * { cursor: none !important; }

    /* Controls over the full screen video */
    #mb-ctl, #mb-ctl *, #mb-cc, #mb-cc *, #mb-osd, #mb-flash, #mb-flash *, #mb-keep { visibility: visible !important; }
    /* Always something drawn over the picture of the full screen video: otherwise Chromium hands the video to a
       direct overlay and changes outside the picture (the volume message over the black bars of a letterboxed
       video) were not shown until the controls came back. It sits in the center, which is always inside the
       picture whatever its shape: 2 px of black at 1 %, invisible over dark video and a couple of levels over white. */
    #mb-keep {
      display: none; position: fixed; left: 50%; top: 50%; width: 2px; height: 2px; margin: -1px 0 0 -1px; z-index: 2147483647;
      background: rgba(0,0,0,.01); pointer-events: none;
    }
    html.mb-full #mb-keep { display: block; }
    #mb-ctl {
      display: none; position: fixed; left: 0; right: 0; bottom: 0; z-index: 2147483647;
      padding: 40px 24px 14px; font: 13px "Segoe UI", system-ui, sans-serif; color: #fff;
      background: linear-gradient(transparent, rgba(0,0,0,.82)); transition: opacity .25s; user-select: none;
    }
    html.mb-full #mb-ctl { display: block; }
    html.mb-nocursor #mb-ctl { opacity: 0; pointer-events: none; }
    #mb-ctl .mb-row { display: flex; align-items: center; gap: 6px; }
    #mb-ctl .mb-t { font-variant-numeric: tabular-nums; color: #c9c9d2; font-size: 12px; margin: 0 8px; white-space: nowrap; }
    #mb-ctl .mb-seek { flex: 1; height: 16px; display: flex; align-items: center; cursor: pointer; }
    #mb-ctl .mb-track { position: relative; flex: 1; height: 4px; border-radius: 2px; background: rgba(255,255,255,.28); }
    #mb-ctl .mb-seek:hover .mb-track { height: 6px; }
    #mb-ctl .mb-fill { position: absolute; left: 0; top: 0; bottom: 0; border-radius: 2px; background: var(--mb-accent, #9b8cff); }
    #mb-ctl .mb-btns { margin-top: 6px; }
    #mb-ctl button {
      all: unset; box-sizing: border-box; width: 36px; height: 36px; border-radius: 50%; flex: none;
      display: grid; place-items: center; cursor: pointer; color: #fff; position: relative;
    }
    #mb-ctl button:hover { background: rgba(255,255,255,.16); }
    #mb-ctl button.mb-play { width: 44px; height: 44px; background: #fff; color: #000; }
    #mb-ctl button.mb-play:hover { background: var(--mb-accent, #9b8cff); color: #fff; }
    #mb-ctl button.mb-on { color: var(--mb-accent, #9b8cff); }
    #mb-ctl [hidden] { display: none !important; }
    #mb-ctl svg { width: 22px; height: 22px; fill: currentColor; }
    #mb-ctl .mb-sm svg { width: 19px; height: 19px; }
    #mb-ctl .mb-mid { flex: 1; min-width: 0; display: flex; align-items: center; justify-content: center; gap: 10px; }
    #mb-ctl .mb-art { width: 71px; height: 40px; flex: none; border-radius: 3px; object-fit: cover; background: #333; }
    #mb-ctl .mb-meta { min-width: 0; max-width: 46%; line-height: 1.3; }
    #mb-ctl .mb-title { font-size: 13.5px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #mb-ctl .mb-sub { font-size: 12px; color: #c9c9d2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #mb-ctl .mb-rate { display: inline-flex; border-radius: 16px; background: rgba(255,255,255,.08); flex: none; }
    #mb-ctl .mb-rate button { width: 32px; height: 30px; }
    #mb-ctl .mb-rate button + button { border-left: 1px solid rgba(255,255,255,.15); border-radius: 0 15px 15px 0; }
    #mb-ctl .mb-rate button:first-child { border-radius: 15px 0 0 15px; }
    #mb-ctl .mb-more { background: rgba(255,255,255,.1); }
    #mb-ctl .mb-vol { width: 90px; height: 16px; display: flex; align-items: center; cursor: pointer; flex: none; }
    #mb-ctl .mb-vol:hover .mb-track { height: 6px; }
    /* Repeat and shuffle as keys with a light, like in Michiamp's bar */
    #mb-ctl .mb-keys { display: inline-flex; gap: 2px; padding: 2px; border-radius: 7px; background: rgba(255,255,255,.06); border: 1px solid rgba(255,255,255,.12); flex: none; }
    #mb-ctl .mb-keys button { width: 32px; height: 28px; border-radius: 5px; color: #c9c9d2; }
    #mb-ctl .mb-keys svg { width: 16px; height: 16px; margin-top: 4px; }
    #mb-ctl .mb-led { position: absolute; top: 3px; left: 50%; width: 12px; height: 3px; margin-left: -6px; border-radius: 2px; background: rgba(255,255,255,.2); }
    #mb-ctl .mb-keys .mb-lit, #mb-ctl .mb-keys .mb-one { color: #fff; }
    #mb-ctl .mb-lit .mb-led, #mb-ctl .mb-one .mb-led { background: var(--mb-accent, #9b8cff); box-shadow: 0 0 6px var(--mb-accent, #9b8cff); }
    #mb-ctl .mb-one .mb-led { width: 5px; }
    #mb-ctl .mb-one .mb-led::after { content: ""; position: absolute; left: 7px; top: 0; width: 5px; height: 3px; border-radius: 2px; background: var(--mb-accent, #9b8cff); box-shadow: 0 0 6px var(--mb-accent, #9b8cff); }
    #mb-ctl .mb-n1 { display: none; position: absolute; right: 3px; bottom: 2px; font: 700 8px/1 Consolas, monospace; color: var(--mb-accent, #9b8cff); }
    #mb-ctl .mb-one .mb-n1 { display: block; }
    #mb-flash {
      position: fixed; left: 50%; top: 50%; width: 84px; height: 84px; margin: -42px 0 0 -42px; border-radius: 50%; z-index: 2147483647;
      display: none; place-items: center; background: rgba(0,0,0,.55); color: #fff; pointer-events: none; opacity: 0;
    }
    html.mb-full #mb-flash { display: grid; }
    #mb-flash svg { width: 44px; height: 44px; fill: currentColor; }
    #mb-flash.mb-show { animation: mbFlash .6s ease-out; }
    @keyframes mbFlash { from { opacity: 1; transform: scale(.85); } to { opacity: 0; transform: scale(1.25); } }
    #mb-osd {
      display: none; position: fixed; right: 4vw; top: 6vh; z-index: 2147483647; padding: 8px 18px; border-radius: 20px;
      background: rgba(0,0,0,.6); color: #fff; font: 15px "Segoe UI", system-ui, sans-serif; pointer-events: none;
      opacity: 0; transition: opacity .15s; will-change: opacity;
    }
    html.mb-full #mb-osd { display: block; }
    #mb-osd.mb-show { opacity: 1; }
    #mb-cc {
      display: none; position: fixed; left: 50%; bottom: 120px; transform: translateX(-50%); z-index: 2147483646;
      max-width: 80vw; text-align: center; pointer-events: none; transition: bottom .25s;
      font: 600 clamp(18px, 2.6vw, 34px)/1.3 "Segoe UI", system-ui, sans-serif; color: #fff;
    }
    #mb-cc span { background: rgba(0,0,0,.72); padding: 2px 10px; border-radius: 4px; box-decoration-break: clone; -webkit-box-decoration-break: clone; white-space: pre-line; }
    html.mb-full #mb-cc.mb-show { display: block; }
    html.mb-nocursor #mb-cc { bottom: 48px; }
  `;
  function addStyle() {
    const parent = document.head || document.documentElement;
    if (!parent || document.getElementById("mb-style")) return;
    const st = document.createElement("style");
    st.id = "mb-style";
    st.textContent = CSS;
    parent.appendChild(st);
  }
  function markAncestors() {
    if (!document.documentElement.classList.contains("mb-solo")) return;
    let el = video();
    if (!el) return;
    while ((el = el.parentElement) && el !== document.body) {
      if (!el.classList.contains("mb-anc")) el.classList.add("mb-anc");
    }
  }

  let view = "solo";
  // Tells the host when the video has adapted to full screen (so it can be shown without jumps).
  function signalFull() {
    if (view !== "full") return;
    requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => post("J"), 30)));
  }
  window.addEventListener("resize", signalFull);
  // Hide the pointer in full screen after a short idle time
  let idleTimer = 0;
  document.addEventListener("mousemove", () => {
    document.documentElement.classList.remove("mb-nocursor");
    clearTimeout(idleTimer);
    if (view === "full") idleTimer = setTimeout(hideIdle, 2500);
  }, true);
  function hideIdle() {
    const c = document.getElementById("mb-ctl");
    if (c && c.matches(":hover")) { idleTimer = setTimeout(hideIdle, 1000); return; }   // do not hide while in use
    document.documentElement.classList.add("mb-nocursor");
  }
  function setView(v) {
    view = v;
    if (v === "full") { signalFull(); clearTimeout(idleTimer); idleTimer = setTimeout(hideIdle, 2500); }
    else { clearTimeout(idleTimer); if (document.documentElement) document.documentElement.classList.remove("mb-nocursor"); }
    const root = document.documentElement;
    if (!root) return;
    root.classList.add("mb-solo");   // the page itself is never shown: only its video
    root.classList.toggle("mb-thumb", v === "solo");
    root.classList.toggle("mb-full", v === "full");
    if (v === "full") { ensureCtl(); updateCtl(); }
    markAncestors();
    setTimeout(() => window.dispatchEvent(new Event("resize")), 60);
  }

  // In video mode, keys and double clicks are handled by Michiamp (not YouTube).
  document.addEventListener("keydown", e => {
    if (!e.isTrusted) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    post("K" + JSON.stringify({ k: e.key, s: e.shiftKey, a: e.altKey, c: e.ctrlKey }));
  }, true);
  const inCtl = e => !!(e.target && e.target.closest && e.target.closest("#mb-ctl"));
  document.addEventListener("click", e => {
    if (!e.isTrusted || inCtl(e)) return;   // clicks from the bridge itself and from its controls must go through
    e.preventDefault();
    e.stopImmediatePropagation();
    if (view === "full") act("pp");          // full screen video: a click pauses / resumes at once
  }, true);
  // Double clicks never reach YouTube (it would open its own full screen). In Michiamp's full screen a double
  // click leaves it, like YouTube (not on its controls); entering full screen is F or Alt+Enter.
  document.addEventListener("dblclick", e => {
    if (!e.isTrusted) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (view === "full" && !inCtl(e)) act("exitFs");
  }, true);

  // ------------------------------------------------------------ Full screen controls (video)
  const ICON = {
    prev: "M6 6h2v12H6zM9.5 12l8.5 6V6z", next: "M16 6h2v12h-2zM6 18l8.5-6L6 6z",
    play: "M8 5v14l11-7z", pause: "M6 5h4v14H6zM14 5h4v14h-4z",
    cc: "M19 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm-8 7H9.5v-.5h-2v3h2V13H11v1a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1zm7 0h-1.5v-.5h-2v3h2V13H18v1a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1z",
    exit: "M5 16h3v3h2v-5H5zm3-8H5v2h5V5H8zm6 11h2v-3h3v-2h-5zm2-11V5h-2v5h5V8z",
    vol: "M4 9v6h4l5 4V5L8 9zm11.5-1.3v2.1a2.5 2.5 0 0 1 0 4.4v2.1a4.5 4.5 0 0 0 0-8.6z",
    like: "M2 21h4V9H2zm20-11a2 2 0 0 0-2-2h-6.3l1-4.6v-.3c0-.4-.2-.8-.4-1.1L13.2 1 6.6 7.6c-.4.4-.6.9-.6 1.4v10a2 2 0 0 0 2 2h9c.8 0 1.5-.5 1.8-1.2l3-7.1c.1-.2.2-.5.2-.7z",
    likeO: "M9 21h9c.8 0 1.5-.5 1.8-1.2l3-7.1c.1-.2.2-.5.2-.7v-2a2 2 0 0 0-2-2h-6.3l1-4.6v-.3c0-.4-.2-.8-.4-1.1L14.2 1 7.6 7.6C7.2 8 7 8.5 7 9v10a2 2 0 0 0 2 2zM9 9l4.3-4.3L12 10h9v2l-3 7H9zM1 9h4v12H1z",
    mute: "M4 9v6h4l5 4V5L8 9zm12.6 3 2.7-2.7-1.4-1.4-2.7 2.7-2.7-2.7-1.4 1.4 2.7 2.7-2.7 2.7 1.4 1.4 2.7-2.7 2.7 2.7 1.4-1.4z",
    stop: "M6.5 6.5h11v11h-11z",
    shuffle: "M10.6 9.2 5.4 4 4 5.4l5.2 5.2zM14.5 4l2 2L4 18.6 5.4 20 18 7.5l2 2V4zm.3 9.4-1.4 1.4 3.1 3.1-2 2.1H20v-5.5l-2 2z",
    repeat: "M7 7h10v3l4-4-4-4v3H5v6h2zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2z",
    more: "M12 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm0 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm0 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4z",
    note: "M12 3v10.6A4 4 0 1 0 14 17V7h4V3z"
  };
  ICON.dislike = ICON.like; ICON.dislikeO = ICON.likeO;   // the same hand, turned upside down (see ico)
  // YouTube Music enforces Trusted Types: no innerHTML, everything is built with DOM APIs
  const NS = "http://www.w3.org/2000/svg";
  function ico(k) {
    const sv = document.createElementNS(NS, "svg");
    sv.setAttribute("viewBox", "0 0 24 24");
    const pa = document.createElementNS(NS, "path");
    pa.setAttribute("d", ICON[k]);
    if (k.indexOf("dislike") === 0) pa.setAttribute("transform", "rotate(180 12 12)");
    sv.appendChild(pa);
    return sv;
  }
  function el(tag, props, kids) {
    const e = document.createElement(tag);
    for (const k in props || {}) {
      if (k === "text") e.textContent = props[k];
      else if (k === "cls") e.className = props[k];
      else e.setAttribute(k, props[k]);
    }
    for (const c of kids || []) e.appendChild(c);
    return e;
  }
  const fmt = s => { s = Math.max(0, s | 0); return s >= 3600 ? `${s / 3600 | 0}:${String(s / 60 % 60 | 0).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}` : `${s / 60 | 0}:${String(s % 60).padStart(2, "0")}`; };
  // Actions go through Michiamp (so local lists and the rest of the logic are respected)
  const act = (name, v) => post("K" + JSON.stringify({ k: "__" + name, v: v }));
  let ctlTimer = 0, seeking = false, volDrag = false;

  function ensureCtl() {
    if (document.getElementById("mb-ctl") || !document.body) return;
    const c = document.createElement("div");
    c.id = "mb-ctl";
    const btn = (a, icon, extra) => el("button", Object.assign({ "data-a": a }, extra || {}), [ico(icon)]);
    const key = (a, icon, id) => el("button", { "data-a": a, id }, [el("i", { cls: "mb-led" }), ico(icon), el("b", { cls: "mb-n1", text: "1" })]);
    const ccb = btn("cc", "cc", { id: "mb-ccb", cls: "mb-sm" });
    ccb.hidden = true;
    // Same layout as YouTube Music's full screen: progress on top; playback and time; the song with
    // like / dislike and more options; volume, captions, repeat / shuffle, song / video and exit
    c.appendChild(el("div", { cls: "mb-row" }, [
      el("div", { cls: "mb-seek", id: "mb-seek" }, [el("div", { cls: "mb-track" }, [el("div", { cls: "mb-fill", id: "mb-fill" })])])
    ]));
    c.appendChild(el("div", { cls: "mb-row mb-btns" }, [
      btn("prev", "prev"), btn("pp", "play", { cls: "mb-play", id: "mb-pp" }), btn("stop", "stop", { cls: "mb-sm" }), btn("next", "next"),
      el("span", { cls: "mb-t", id: "mb-time", text: "0:00 / 0:00" }),
      el("div", { cls: "mb-mid" }, [
        el("img", { cls: "mb-art", id: "mb-art", alt: "" }),
        el("div", { cls: "mb-meta" }, [el("div", { cls: "mb-title", id: "mb-ttl" }), el("div", { cls: "mb-sub", id: "mb-sub" })]),
        el("span", { cls: "mb-rate", id: "mb-rate" }, [btn("like", "likeO", { id: "mb-like", cls: "mb-sm" }), btn("dislike", "dislikeO", { id: "mb-dislike", cls: "mb-sm" })]),
        btn("more", "more", { cls: "mb-more mb-sm", id: "mb-more" })
      ]),
      el("div", { cls: "mb-vol", id: "mb-vol" }, [el("div", { cls: "mb-track" }, [el("div", { cls: "mb-fill", id: "mb-vfill" })])]),
      btn("mute", "vol", { id: "mb-mute", cls: "mb-sm" }), ccb,
      el("span", { cls: "mb-keys" }, [key("repeat", "repeat", "mb-rep"), key("shuffle", "shuffle", "mb-shuf")]),
      btn("av", "note", { id: "mb-av", cls: "mb-sm" }), btn("exit", "exit", { cls: "mb-sm" })
    ]));
    document.body.appendChild(c);
    const cc = document.createElement("div");
    cc.id = "mb-cc";
    document.body.appendChild(cc);
    c.addEventListener("click", e => {
      const b = e.target.closest("button[data-a]");
      if (!b) return;
      const a = b.dataset.a;
      if (a === "exit") post("F");
      else if (a === "cc") toggleCaptions();
      else if (a === "stop") stop();
      else if (a === "more") { const r = b.getBoundingClientRect(); act("more", { x: Math.round(r.left), y: Math.round(r.top) }); }
      else act(a);
      setTimeout(updateCtl, 200);
    });
    const sk = c.querySelector("#mb-seek");
    // Dragging only moves the bar; the song jumps once, where it is let go
    const seekAt = e => {
      const r = sk.getBoundingClientRect(), f = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
      c.querySelector("#mb-fill").style.width = (f * 100) + "%";
      return f;
    };
    sk.addEventListener("pointerdown", e => { if (e.button) return; seeking = true; sk.setPointerCapture(e.pointerId); seekAt(e); });
    sk.addEventListener("pointermove", e => { if (seeking) seekAt(e); });
    sk.addEventListener("pointerup", e => {
      if (!seeking) return;
      seeking = false;
      const d = clock().dur;
      if (d) seekTo(seekAt(e) * d);
    });
    sk.addEventListener("lostpointercapture", () => { seeking = false; });
    // Volume: changed through Michiamp, which shows the percentage
    const vs = c.querySelector("#mb-vol");
    const volAt = e => {
      const r = vs.getBoundingClientRect();
      const n = Math.round(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * 100);
      c.querySelector("#mb-vfill").style.width = n + "%";
      act("vol", n);
    };
    vs.addEventListener("pointerdown", e => { volDrag = true; vs.setPointerCapture(e.pointerId); volAt(e); });
    vs.addEventListener("pointermove", e => { if (volDrag) volAt(e); });
    vs.addEventListener("pointerup", () => { volDrag = false; });
    const osd = document.createElement("div");
    osd.id = "mb-osd";
    document.body.appendChild(osd);
    const fl = document.createElement("div");
    fl.id = "mb-flash";
    document.body.appendChild(fl);
    const keep = document.createElement("div");
    keep.id = "mb-keep";
    document.body.appendChild(keep);
    clearInterval(ctlTimer);
    ctlTimer = setInterval(() => { if (view === "full") { updateCtl(); updateCaptionText(); } }, 250);
  }

  function updateCtl() {
    const c = document.getElementById("mb-ctl");
    if (!c) return;
    const v = video(), mp = player();
    // The song (from the same data as Michiamp's bar, with its backups)
    let st = null;
    try { st = readState(); } catch (e) { }
    const { time: cur, dur: d } = clock();
    c.querySelector("#mb-time").textContent = `${fmt(cur)} / ${fmt(d)}`;
    if (!seeking) c.querySelector("#mb-fill").style.width = (d ? cur / d * 100 : 0) + "%";
    const playing = v ? !v.paused : !!(st && st.playing);
    const pp = c.querySelector("#mb-pp");
    if (pp.dataset.st !== String(playing)) { pp.dataset.st = String(playing); pp.replaceChildren(ico(playing ? "pause" : "play")); }
    c.querySelector("#mb-ttl").textContent = st ? st.title : "";
    c.querySelector("#mb-sub").textContent = st ? [st.artist, st.album, st.year].filter(Boolean).join(" • ") : "";   // like YouTube Music
    const art = c.querySelector("#mb-art");
    if (st && st.art && art.getAttribute("src") !== st.art) art.setAttribute("src", st.art);
    art.hidden = !(st && st.art);
    let vol = readVolume(mp), muted = false;
    try { muted = !!(mp && mp.isMuted && mp.isMuted()); } catch (e) { }
    if (vol == null) vol = 100;
    if (!volDrag) c.querySelector("#mb-vfill").style.width = vol + "%";
    // Like / dislike (only when signed in)
    const ls = st ? st.like : null;
    c.querySelector("#mb-rate").hidden = ls == null || (st && st.loggedIn === false);
    for (const [id, kind] of [["#mb-like", "LIKE"], ["#mb-dislike", "DISLIKE"]]) {
      const b = c.querySelector(id), on = ls === kind, icon = (kind === "LIKE" ? "like" : "dislike") + (on ? "" : "O");
      if (b.dataset.st !== icon) { b.dataset.st = icon; b.replaceChildren(ico(icon)); b.classList.toggle("mb-on", on); }
    }
    const mb = c.querySelector("#mb-mute"), mk = muted || vol === 0 ? "mute" : "vol";
    if (mb.dataset.st !== mk) { mb.dataset.st = mk; mb.replaceChildren(ico(mk)); }
    const ccb = c.querySelector("#mb-ccb");
    const has = captionTracks().length > 0;
    ccb.hidden = !has;
    ccb.classList.toggle("mb-on", has && ccOn);
    // Repeat (off / all / one) and shuffle lights, and the switch back to the song (audio)
    const rep = readRepeat(), rb = c.querySelector("#mb-rep");
    rb.classList.toggle("mb-lit", rep === "ALL");
    rb.classList.toggle("mb-one", rep === "ONE");
    c.querySelector("#mb-shuf").classList.toggle("mb-lit", !!(st && st.shuffle));
    c.querySelector("#mb-av").hidden = !(st && st.avAvail);
  }

  // Play / pause feedback in the center of the full screen video (the action just done, like YouTube)
  function flashPlay(willPlay) {
    const f = document.getElementById("mb-flash");
    if (!f) return;
    f.replaceChildren(ico(willPlay ? "play" : "pause"));
    f.classList.remove("mb-show"); void f.offsetWidth; f.classList.add("mb-show");
  }
  // Short messages from Michiamp (volume %, repeat, theme...) shown over the full screen video
  let osdTimer = 0;
  function showOsd(text) {
    const o = document.getElementById("mb-osd");
    if (!o) return;
    o.textContent = String(text || "").slice(0, 120);
    o.classList.add("mb-show");
    clearTimeout(osdTimer); osdTimer = setTimeout(() => o.classList.remove("mb-show"), 1300);
  }
  // Mouse wheel over the full screen video: volume
  document.addEventListener("wheel", e => {
    if (view !== "full" || !e.isTrusted) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const d = e.deltaY || e.deltaX;   // with Shift, Windows sends horizontal scrolling
    act("volBy", (d < 0 ? 1 : -1) * (e.shiftKey ? 5 : 2));
  }, { capture: true, passive: false });

  // ---- Captions (CC): read from the YouTube player and drawn on our own layer
  let ccOn = false;
  function captionTracks() {
    try {
      const pr = player().getPlayerResponse();
      const r = pr && pr.captions && pr.captions.playerCaptionsTracklistRenderer;
      return (r && r.captionTracks) || [];
    } catch (e) { return []; }
  }
  function pickTrack(tracks) {
    const want = (navigator.language || "en").slice(0, 2);
    return tracks.find(t => (t.languageCode || "").slice(0, 2) === want && t.kind !== "asr") ||
      tracks.find(t => (t.languageCode || "").slice(0, 2) === want) ||
      tracks.find(t => t.kind !== "asr") || tracks[0];
  }
  function toggleCaptions() {
    const p = player(), tracks = captionTracks();
    if (!p || !tracks.length) return;
    ccOn = !ccOn;
    try {
      if (ccOn) {
        p.loadModule && p.loadModule("captions");
        const t = pickTrack(tracks);
        if (p.setOption && t) p.setOption("captions", "track", { languageCode: t.languageCode });
      } else {
        if (p.setOption) p.setOption("captions", "track", {});
        p.unloadModule && p.unloadModule("captions");
      }
    } catch (e) { }
    updateCaptionText();
  }
  function updateCaptionText() {
    const box = document.getElementById("mb-cc");
    if (!box) return;
    const lines = ccOn ? qa(".ytp-caption-window-container .caption-visual-line, .ytp-caption-window-container .ytp-caption-segment")
      .filter(el => !el.classList.contains("caption-visual-line") || !el.querySelector(".ytp-caption-segment")) : [];
    const textNow = lines.map(el => el.textContent.trim()).filter(Boolean).join("\n");
    if (box.dataset.t !== textNow) { box.dataset.t = textNow; box.replaceChildren(...(textNow ? [el("span", { text: textNow })] : [])); }
    box.classList.toggle("mb-show", !!textNow);
  }
  document.addEventListener("loadedmetadata", () => { if (ccOn) { ccOn = false; toggleCaptions(); } }, true);   // keep CC on when the video changes

  // ------------------------------------------------------------ Equalizer and visualizer (Web Audio)
  const EQ_FREQ = [60, 170, 310, 600, 1000, 3000, 6000, 12000, 14000, 16000];
  const eq = { on: false, pre: 0, bands: EQ_FREQ.map(() => 0) };
  let panner = null, balance = 0;
  let actx = null, preGain = null, filters = null, analyser = null, volGain = null, hooked = null, vizOn = false, vizTimer = 0, vizMode = "bars", vizFast = false;

  function ensureGraph() {
    const v = video();
    if (!v) return false;
    if (hooked === v) return true;
    try {
      if (!actx) {
        actx = new AudioContext({ latencyHint: "playback" });
        actx.onstatechange = keepAudio;
        preGain = actx.createGain();
        filters = EQ_FREQ.map((f, i) => {
          const b = actx.createBiquadFilter();
          b.type = i === 0 ? "lowshelf" : i === EQ_FREQ.length - 1 ? "highshelf" : "peaking";
          b.frequency.value = f;
          b.Q.value = 1.1;
          b.gain.value = 0;
          return b;
        });
        analyser = actx.createAnalyser();
        analyser.fftSize = 1024;
        analyser.smoothingTimeConstant = 0.72;
        volGain = actx.createGain();
        panner = actx.createStereoPanner();
        let node = preGain;
        for (const b of filters) { node.connect(b); node = b; }
        node.connect(panner);
        panner.connect(analyser);
        analyser.connect(volGain);           // the visualizer does not depend on the volume
        volGain.connect(actx.destination);
      }
      const src = actx.createMediaElementSource(v);
      src.connect(preGain);
      hooked = v;
      applyEq();
      applyFineVol();
      if (panner) panner.pan.value = balance / 100;
      if (actx.state !== "running") actx.resume().catch(() => { });
      return true;
    } catch (e) {
      return false;
    }
  }

  // Windows can take the audio away for a moment (its process closed, a device was unplugged) and the equalizer stops
  // with the song frozen: it is started again while the song should be playing
  let audioTries = 0;
  function keepAudio() {
    if (actx.state === "running") { audioTries = 0; return; }
    setTimeout(() => {
      const v = video();
      if (actx.state === "running" || !v || v.paused) return;
      if (++audioTries > 8) { audioTries = 0; post("!"); return; }
      actx.resume().catch(() => { });
      keepAudio();
    }, 500);
  }
  // Without the equalizer it is the song itself that fails. YouTube gets some seconds to load it again on its own
  document.addEventListener("error", e => {
    const v = e.target;
    if (!(v instanceof HTMLMediaElement) || v.paused || !v.error || !/AUDIO_RENDERER/.test(v.error.message)) return;
    setTimeout(() => { if (v.error && v === video()) post("!"); }, 3000);
  }, true);

  function applyEq() {
    if (!actx) return;
    const t = actx.currentTime;
    preGain.gain.setTargetAtTime(eq.on ? Math.pow(10, eq.pre / 20) : 1, t, 0.02);
    filters.forEach((b, i) => b.gain.setTargetAtTime(eq.on ? (eq.bands[i] || 0) : 0, t, 0.02));
  }

  function setEq(str) {
    // "1|-3|5,3,-3,-5,-2,2,5,6,6,6|preset"
    const p = String(str || "").split("|");
    eq.on = p[0] === "1";
    eq.pre = Math.max(-12, Math.min(12, +p[1] || 0));
    const b = (p[2] || "").split(",").map(Number);
    eq.bands = EQ_FREQ.map((_, i) => Math.max(-12, Math.min(12, b[i] || 0)));
    if (eq.on) ensureGraph();
    applyEq();
  }

  // Log-scale spectrum (40 Hz - 16 kHz) or waveform, 0-255 as hex.
  // Format: "V" + mode (b = bars, f = fine, w = wave) + data.
  const vizBuf = new Uint8Array(512);
  const hex2 = m => (m < 16 ? "0" : "") + m.toString(16);
  function vizFrame() {
    const v = video();
    if (!analyser || !v || v.paused) return;
    if (vizMode === "wave") {
      analyser.getByteTimeDomainData(vizBuf);
      let out = "";
      const N = 96, step = Math.floor(analyser.fftSize / N) || 1;
      for (let i = 0; i < N; i++) out += hex2(vizBuf[Math.min(vizBuf.length - 1, i * step)]);
      post("Vw" + out);
      return;
    }
    analyser.getByteFrequencyData(vizBuf);
    const binHz = actx.sampleRate / analyser.fftSize;
    const N = vizMode === "fine" ? 48 : 20, lo = Math.log(40), hi = Math.log(16000);
    let out = "";
    for (let i = 0; i < N; i++) {
      const a = Math.max(1, Math.floor(Math.exp(lo + (hi - lo) * i / N) / binHz));
      const b = Math.max(a + 1, Math.floor(Math.exp(lo + (hi - lo) * (i + 1) / N) / binHz));
      let m = 0;
      for (let k = a; k < b && k < vizBuf.length; k++) if (vizBuf[k] > m) m = vizBuf[k];
      out += hex2(m);
    }
    post("V" + (vizMode === "fine" ? "f" : "b") + out);
  }
  function setViz(on) {
    vizOn = on;
    clearInterval(vizTimer);
    vizTimer = 0;
    if (on && ensureGraph()) vizTimer = setInterval(vizFrame, vizFast ? 20 : 40);   // full screen: 50 per second
  }

  // ------------------------------------------------------------ Video quality
  let quality = "auto";
  function applyQuality() {
    const mp = player();
    if (!mp || !mp.setPlaybackQualityRange) return;
    try {
      if (quality === "auto") mp.setPlaybackQualityRange("auto", "auto");
      else { mp.setPlaybackQualityRange(quality, quality); if (mp.setPlaybackQuality) mp.setPlaybackQuality(quality); }
    } catch (e) { }
  }

  // ------------------------------------------------------------ State reading
  let localRepeat = "NONE";

  function readRepeat() {
    const bar = q("ytmusic-player-bar");
    if (!bar) return localRepeat;
    const cands = [bar.getAttribute("repeat-mode"), bar.getAttribute("repeat-mode_"), bar.repeatMode_, bar.repeatMode];
    for (const c of cands) {
      const m = typeof c === "string" && c.match(/NONE|ALL|ONE/);
      if (m) return (localRepeat = m[0]);
    }
    const b = q("ytmusic-player-bar .repeat");
    const lab = b ? ((b.getAttribute("aria-label") || "") + " " + (b.getAttribute("title") || "")).toLowerCase() : "";
    if (/\b(one|una|uma|1)\b/.test(lab)) return (localRepeat = "ONE");
    if (/\b(all|todo|todas|tudo)\b/.test(lab)) return (localRepeat = "ALL");
    if (/(off|desactiv|desativ|no repetir|não repetir)/.test(lab)) return (localRepeat = "NONE");
    return localRepeat;
  }

  // Year, artist page and album page of the song that is playing. They come from the song's data in the
  // queue (works for uploads too), found by its id and remembered, so they do not come and go while the
  // queue redraws. The links of the player bar are only a fallback.
  const linkCache = new Map();
  function songLinks(videoId) {
    if (videoId && linkCache.has(videoId)) return linkCache.get(videoId);
    let year = "", artistId = "", albumId = "";
    const all = qa("ytmusic-player-queue ytmusic-player-queue-item");
    const it = (videoId && all.find(x => { const d = itemData(x); return d && d.videoId === videoId; }))
      || all.find(x => x.hasAttribute("selected"));
    const d = it && itemData(it);
    if (d && (!videoId || d.videoId === videoId)) {
      for (const r of (d.longBylineText && d.longBylineText.runs) || []) {
        const be = r.navigationEndpoint && r.navigationEndpoint.browseEndpoint;
        const id = (be && be.browseId) || "", type = findKey(be || {}, "pageType") || "";
        if (id && !artistId && (/ARTIST|USER_CHANNEL/.test(type) || /^UC/.test(id))) artistId = id;
        else if (id && !albumId && (/ALBUM/.test(type) || /^MPRE/.test(id))) albumId = id;
        else if (!id && !year && /^(19|20)\d{2}$/.test((r.text || "").trim())) year = r.text.trim();
      }
    }
    for (const a of qa("ytmusic-player-bar a[href]")) {
      const h = a.getAttribute("href") || "";
      let m = h.match(/(?:channel|browse)\/(UC[\w-]+)/);
      if (m && !artistId) artistId = m[1];
      m = h.match(/browse\/(MPRE[\w-]+)/);
      if (m && !albumId) albumId = m[1];
    }
    const out = { year, artistId, albumId };
    if (videoId && d && d.videoId === videoId) {   // the song's own data: final
      if (linkCache.size > 300) linkCache.clear();
      linkCache.set(videoId, out);
    }
    return out;
  }

  function readAv() {
    const pl = q("ytmusic-player");
    const mode = pl ? (pl.getAttribute("playback-mode") || "") : "";
    const el = q("ytmusic-av-toggle");
    const avail = !!(el && !el.hasAttribute("hidden") && !el.hasAttribute("toggle-disabled") && getComputedStyle(el).display !== "none");
    let videoMode = mode === "OMV_PREFERRED";
    if (!mode && el) {
      const btns = el.querySelectorAll("button, tp-yt-paper-button, [role=button]");
      if (btns.length >= 2) videoMode = btns[1].getAttribute("aria-pressed") === "true" || btns[1].classList.contains("selected");
    }
    return { avail, mode, videoMode, el };
  }

  // Audio format YouTube is sending (like the kbps / kHz boxes of classic players): the stream in use, from
  // the player's own statistics, looked up in the song's list of formats. Read at most every few seconds.
  let fmtCache = { id: "", at: 0, val: null };
  function audioFmt(mp, videoId) {
    if (!mp || !videoId) return null;
    const now = Date.now();
    if (fmtCache.id === videoId && now - fmtCache.at < 4000) return fmtCache.val;
    let val = null;
    try {
      const stats = mp.getStatsForNerds && mp.getStatsForNerds();
      const m = /\((\d+)\)\s*$/.exec((stats && stats.codecs) || "");
      const pr = m && mp.getPlayerResponse && mp.getPlayerResponse();
      const f = pr && pr.streamingData && (pr.streamingData.adaptiveFormats || []).find(x => x.itag === +m[1]);
      if (f && /^audio/.test(f.mimeType || "")) {
        const codec = /opus/.test(f.mimeType) ? "Opus" : /mp4a/.test(f.mimeType) ? "AAC" : (f.mimeType.split(";")[0].split("/")[1] || "").toUpperCase();
        const kbps = Math.round((f.averageBitrate || f.bitrate || 0) / 1000), khz = Math.round((+f.audioSampleRate || 0) / 100) / 10;
        if (kbps && khz) val = { kbps, khz, ch: f.audioChannels || 2, codec };
      }
    } catch (e) { }
    fmtCache = { id: videoId, at: now, val };
    return val;
  }

  function readState() {
    const v = video();
    const mp = player();
    const md = navigator.mediaSession && navigator.mediaSession.metadata;
    const bar = q("ytmusic-player-bar");

    let title = (md && md.title) || "";
    let artist = (md && md.artist) || "";
    const album = (md && md.album) || "";
    let art = "";
    if (md && md.artwork && md.artwork.length) art = md.artwork[md.artwork.length - 1].src || "";
    if (!title && bar) title = txt(bar.querySelector(".title"));
    let vd = null;
    try { vd = mp && mp.getVideoData ? mp.getVideoData() : null; } catch (e) { }
    // Backup: the player's own data when the page does not publish the song
    if (!title && vd && vd.title) title = vd.title;
    if (!artist && vd && vd.author) artist = vd.author;

    let videoId = (vd && vd.video_id) || "", list = "", mvt = "", vol = null, muted = false;
    try { if (mp && mp.getPlaylistId) list = mp.getPlaylistId() || ""; } catch (e) { }
    if (!list) list = new URLSearchParams(location.search).get("list") || "";
    try { const pr = mp && mp.getPlayerResponse && mp.getPlayerResponse(); mvt = (pr && pr.videoDetails && pr.videoDetails.musicVideoType) || ""; } catch (e) { }
    vol = readVolume(mp);
    try { if (mp && mp.isMuted) muted = !!mp.isMuted(); } catch (e) { }

    let loggedIn = null;
    try { if (window.ytcfg && ytcfg.get) loggedIn = !!ytcfg.get("LOGGED_IN"); } catch (e) { }

    const { time: curTime, dur } = clock();
    const hasTrack = !!(title && (v || mp) && (dur > 0 || videoId));
    if (hasTrack) mark("song", md && md.title ? "ok" : "alt");
    else if (videoId) mark("song", "fail");
    const av = readAv();
    const shuffleBtn = bar && bar.querySelector(".shuffle");
    const ad = !!(mp && mp.classList && mp.classList.contains("ad-showing"));
    const { year, artistId, albumId } = songLinks(videoId);
    const likeEl = likeRenderer();
    let playing = !!(v && !v.paused && !v.ended);
    if (!v) { try { playing = mp.getPlayerState() === 1; } catch (e) { } }

    return {
      ready: !!(bar || q("ytmusic-app")),
      loggedIn, hasTrack,
      title, artist, album, art, videoId, list,
      playing,
      time: Math.round(curTime * 10) / 10,
      dur: Math.round(dur * 10) / 10,
      vol, muted,
      repeat: readRepeat(),
      shuffle: !!(shuffleBtn && (shuffleBtn.getAttribute("aria-pressed") === "true" || (bar && bar.hasAttribute("shuffle-on")))),
      like: likeEl && altLike[videoId] == null ? (likeEl.getAttribute("like-status") || "INDIFFERENT") : (altLike[videoId] || (likeEl ? "INDIFFERENT" : null)),
      showVideo: !!(v && v.videoWidth > 0 && (ad || (mvt !== "MUSIC_VIDEO_TYPE_ATV" && av.mode !== "ATV_PREFERRED"))),
      ad, artistId, albumId, year,
      fmt: audioFmt(mp, videoId),
      avAvail: av.avail,
      videoMode: av.videoMode
    };
  }

  let lastJson = "", lastTray = "", lastResume = 0, lastId = "", lastCT = -1, stall = 0;
  function report() {
    let s;
    try { s = readState(); } catch (e) { return; }
    const json = JSON.stringify(s);
    if (json !== lastJson) { lastJson = json; post("S" + json); }
    const hs = JSON.stringify(health);
    if (hs !== healthSent) { healthSent = hs; post("h" + hs); }
    const clean = x => String(x || "").replace(/\|/g, "/");
    const tray = (s.playing ? "1" : "0") + "|" + (s.hasTrack ? clean(s.title) + "|" + clean(s.artist) : "|");
    if (tray !== lastTray) { lastTray = tray; post("T" + tray); }
    const now = Date.now();
    if (s.hasTrack && s.videoId && (now - lastResume > 5000 || s.videoId !== lastId)) {
      lastResume = now;
      lastId = s.videoId;
      post("R" + s.videoId + "|" + s.list + "|" + s.time);
    }
    if (eq.on || vizOn || balance) ensureGraph();   // in case YouTube replaced the video element
    // If it is "playing" but time does not advance while hidden, ask the host to wake the page up.
    const v = video();
    if (v && !v.paused && !v.ended && v.currentTime === lastCT && document.visibilityState === "hidden") {
      if (++stall === 6) post("D");
    } else stall = 0;
    lastCT = v ? v.currentTime : -1;
    guardLocal();
    const root = document.documentElement;
    if (root && !root.classList.contains("mb-solo")) setView(view);
    addStyle();
    markAncestors();
    dismissYouThere();
  }

  // Closes the "Are you still there?" prompt that pauses the music after a while.
  function dismissYouThere() {
    const d = q("ytmusic-you-there-renderer");
    if (d && d.offsetParent !== null) {
      const b = d.querySelector("button, tp-yt-paper-button, yt-button-renderer");
      if (b) b.click();
    }
  }

  // ------------------------------------------------------------ Player commands
  function click(sel) {
    const el = q(sel);
    if (el) { el.click(); return true; }
    return false;
  }

  function playPause() {
    userIntent = true;
    const v = video();
    if (resumeAt != null) {
      const t = resumeAt;
      resumeAt = null;
      seekTo(t);
      setTimeout(() => { try { player().playVideo(); } catch (e) { if (v) v.play(); } }, 120);
      return;
    }
    if (click("ytmusic-player-bar #play-pause-button")) { mark("play", "ok"); return; }
    // Backups: the media element, then the player itself
    mark("play", "alt");
    if (v) { if (v.paused) v.play(); else v.pause(); return; }
    try { const mp = player(); if (mp.getPlayerState() === 1) mp.pauseVideo(); else mp.playVideo(); } catch (e) { mark("play", "fail"); }
  }
  // Stop, like classic players: pause and go back to the start of the song
  function stop() {
    userIntent = true;
    resumeAt = null;
    const v = video();
    try { const mp = player(); if (mp && mp.pauseVideo) mp.pauseVideo(); else if (v) v.pause(); } catch (e) { if (v) v.pause(); }
    if (v && !v.paused) v.pause();
    seekTo(0);
    setTimeout(report, 150);
  }
  function skip(dir) {
    navSeq++; seekSeq++; userIntent = true; resumeAt = null;
    if (click(dir > 0 ? "ytmusic-player-bar .next-button" : "ytmusic-player-bar .previous-button")) { mark("skip", "ok"); return; }
    try { const mp = player(); if (dir > 0) mp.nextVideo(); else mp.previousVideo(); mark("skip", "alt"); } catch (e) { mark("skip", "fail"); }
  }

  // Volume: YouTube only accepts integers; a fractional value is rounded up
  // and the remainder is applied with a fine Web Audio gain (when available).
  let wantVol = null;
  function applyFineVol() {
    if (!volGain) return;
    const yt = wantVol == null ? 0 : Math.ceil(wantVol);
    const g = wantVol == null || yt === 0 ? 1 : wantVol / yt;
    volGain.gain.setTargetAtTime(g, actx.currentTime, 0.015);
  }
  function setVolume(n) {
    n = Math.max(0, Math.min(100, Math.round(+n || 0)));
    const yt = Math.ceil(n);
    wantVol = n;
    if (n !== yt) ensureGraph();
    applyFineVol();
    const mp = player();
    try { if (mp && mp.setVolume) mp.setVolume(yt); if (mp && n > 0 && mp.isMuted && mp.isMuted()) mp.unMute(); } catch (e) { }
    const slider = q("ytmusic-player-bar #volume-slider");
    if (slider) { try { slider.value = yt; } catch (e) { } }
  }
  function readVolume(mp) {
    let v = null;
    try { if (mp && mp.getVolume) v = Math.round(mp.getVolume()); } catch (e) { }
    if (v == null) return wantVol;
    if (wantVol != null && Math.ceil(wantVol) === v) return wantVol;
    // the volume was changed from YouTube Music: adopt it
    if (wantVol != null) { wantVol = null; applyFineVol(); }
    return v;
  }

  function toggleMute() {
    const mp = player();
    try { if (mp.isMuted()) mp.unMute(); else mp.mute(); } catch (e) { }
  }

  async function setRepeat(target) {
    const order = ["NONE", "ALL", "ONE"];
    if (order.indexOf(target) < 0) target = order[(order.indexOf(readRepeat()) + 1) % 3];
    // Each click advances one step (off → all → one). Wait for YouTube to confirm the change
    // before clicking again, so it does not overshoot.
    for (let i = 0; i < 4 && readRepeat() !== target; i++) {
      const before = readRepeat();
      if (!click("ytmusic-player-bar .repeat")) { mark("repeat", "fail"); break; }
      mark("repeat", "ok");
      let changed = false;
      for (let w = 0; w < 10 && !changed; w++) { await sleep(80); changed = readRepeat() !== before; }
      if (!changed) localRepeat = order[(order.indexOf(before) + 1) % 3];   // no readable attribute: keep count ourselves
    }
    report();
  }

  // The page has several player bars: use the like button that actually has a status
  function likeRenderer() {
    const all = qa("ytmusic-player-bar ytmusic-like-button-renderer");
    return all.find(e => e.hasAttribute("like-status")) || all[0] || q("ytmusic-like-button-renderer[like-status]") || null;
  }
  // Like / dislike: YouTube Music's like service, or as a backup its own button. Pressing the active one clears it.
  // The button is the backup because in the hidden page it can go on showing the old state after a click: the like was
  // saved but not seen, and the next clicks took it away and gave it again. altLike keeps what was chosen here.
  let rateLast = Promise.resolve();
  function rate(kind) {
    const id = currentId(), lb = likeRenderer();
    if (!id) return;
    const was = altLike[id], now = was != null ? was : ((lb && lb.getAttribute("like-status")) || "INDIFFERENT");
    const next = now === kind ? "INDIFFERENT" : kind;
    altLike[id] = next;                                                // seen at once, before YouTube answers
    report();
    rateLast = rateLast.then(async () => {                             // one after another: the last click is the one that stays
      if (altLike[id] !== next) return;                                // changed again meanwhile
      try {
        await innertube(next === "LIKE" ? "like/like" : next === "DISLIKE" ? "like/dislike" : "like/removelike", { target: { videoId: id } }, true);
        mark("like", "ok");
      } catch (e) {
        const el = likeRenderer(), b = el && el.querySelector(kind === "LIKE" ? "#button-shape-like button, button.like, .like button" : "#button-shape-dislike button, button.dislike, .dislike button");
        if (altLike[id] === next) { if (was == null) delete altLike[id]; else altLike[id] = was; }
        if (b && currentId() === id) { b.click(); mark("like", "alt"); } else mark("like", "fail");
        report();
      }
    });
  }

  // Song / video switch: one click on YouTube's own button (a second click would switch back).
  // The result is kept for the diagnostics file (Ctrl+Shift+F12).
  let avLog = [];
  function toggleAv() {
    const av = readAv();
    if (!av.avail || !av.el) { avLog = [{ t: Date.now(), skip: "unavailable" }]; if (!av.el) mark("av", "fail"); return; }
    const want = !av.videoMode;
    const btns = av.el.querySelectorAll("button, tp-yt-paper-button, [role=button]");
    if (btns.length < 2) { avLog = [{ t: Date.now(), skip: "no-buttons" }]; mark("av", "fail"); return; }
    mark("av", "ok");
    btns[want ? 1 : 0].click();
    avLog = [{ t: Date.now(), from: av.mode, want: want ? "video" : "song" }];
    setTimeout(() => { const now = readAv(); avLog.push({ t: Date.now(), after: now.mode, ok: now.videoMode === want }); }, 1500);
  }

  // ------------------------------------------------------------ Play queue
  function queueItems() {
    return qa("ytmusic-player-queue ytmusic-player-queue-item").filter(it => !it.closest("#counterpart-renderer"));
  }
  function sendQueue() {
    const dom = queueItems();
    if (!dom.length && currentId()) { sendQueueAlt(); return; }
    if (dom.length) { mark("queue", "ok"); altQueue = []; }
    const items = dom.map((it, i) => {
      const img = it.querySelector("img");
      let thumb = img && img.src && !img.src.startsWith("data:") ? img.src : "";
      if (!thumb) {
        // Queue images load lazily when visible; in the hidden page they almost never are
        const d = itemData(it);
        const th = d && d.thumbnail && d.thumbnail.thumbnails;
        if (th && th.length) thumb = (th.find(x => x.width >= 60) || th[th.length - 1]).url || "";
      }
      return {
        i,
        title: txt(it.querySelector(".song-title")),
        artist: txt(it.querySelector(".byline")),
        dur: txt(it.querySelector(".duration")),
        thumb,
        sel: it.hasAttribute("selected") || it.getAttribute("play-button-state") === "playing" || it.getAttribute("play-button-state") === "paused"
      };
    });
    post("Q" + JSON.stringify(items));
  }
  // Backup queue: when the page's queue cannot be read, ask YouTube Music for the list that is playing
  async function sendQueueAlt() {
    try {
      const mp = player(), videoId = currentId();
      let list = "";
      try { list = mp.getPlaylistId() || ""; } catch (e) { }
      const res = await innertube("next", list ? { videoId, playlistId: list } : { videoId }, true);
      altQueue = collect(res, "playlistPanelVideoRenderer").filter(r => r.videoId).map(r => ({ v: r.videoId, l: list }));
      const rows = collect(res, "playlistPanelVideoRenderer").filter(r => r.videoId).map((r, i) => ({
        i, title: runsText(r.title), artist: runsText(r.shortBylineText), dur: runsText(r.lengthText), thumb: thumbOf(r.thumbnail || {}), sel: r.videoId === videoId
      }));
      mark("queue", rows.length ? "alt" : "fail");
      post("Q" + JSON.stringify(rows));
    } catch (e) { mark("queue", "fail"); }
  }
  function itemData(it) {
    const d = it.data || (it.__data && it.__data.data) || (it.polymerController && it.polymerController.data) || null;
    return d && d.playlistPanelVideoRenderer ? d.playlistPanelVideoRenderer : d;
  }
  function realClick(el) {
    if (!el) return;
    const r = el.getBoundingClientRect(), o = { bubbles: true, cancelable: true, composed: true, clientX: r.left + 4, clientY: r.top + 4, view: window };
    for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
      try { el.dispatchEvent(type.indexOf("pointer") === 0 ? new PointerEvent(type, o) : new MouseEvent(type, o)); } catch (e) { }
    }
  }
  function playQueueIndex(i) {
    const it = queueItems()[+i];
    if (!it) {
      // Backup queue: let the player jump to that position, or open that song in its list
      const alt = altQueue[+i];
      if (!alt) return;
      navSeq++; userIntent = true; resumeAt = null; blockAuto = false;
      try { player().playVideoAt(+i); } catch (e) {
        try { (q("ytmusic-app") || document.body).dispatchEvent(new CustomEvent("yt-navigate", { bubbles: true, composed: true, detail: { endpoint: { watchEndpoint: { videoId: alt.v, playlistId: alt.l || undefined } } } })); } catch (e2) { }
      }
      setTimeout(sendQueue, 1500);
      return;
    }
    const seq = ++navSeq;
    userIntent = true;
    resumeAt = null;
    blockAuto = false;
    const d = itemData(it);
    const ep = d && d.navigationEndpoint;
    const vid = (d && d.videoId) || (ep && ep.watchEndpoint && ep.watchEndpoint.videoId) || "";
    expectId = vid;
    if (vid && vid === currentId()) { seekTo(0); try { player().playVideo(); } catch (e) { } return; }
    let sent = false;
    if (ep && ep.watchEndpoint) {
      try { (q("ytmusic-app") || document.body).dispatchEvent(new CustomEvent("yt-navigate", { bubbles: true, composed: true, detail: { endpoint: ep } })); sent = true; } catch (e) { }
    }
    if (!sent) realClick(it.querySelector("ytmusic-play-button-renderer") || it.querySelector(".song-info") || it);
    // Plan B: if the song did not change, send a "real" click to the item play button
    setTimeout(() => {
      if (seq !== navSeq || (vid && currentId() === vid)) return;
      realClick(it.querySelector("ytmusic-play-button-renderer") || it.querySelector(".song-info") || it);
    }, 1200);
    setTimeout(sendQueue, 900);
    setTimeout(sendQueue, 2200);
  }

  // ------------------------------------------------------------ InnerTube (YouTube Music internal API)
  function findKey(obj, key, depth) {
    depth = depth || 0;
    if (!obj || typeof obj !== "object" || depth > 30) return null;
    if (Object.prototype.hasOwnProperty.call(obj, key)) return obj[key];
    for (const k in obj) {
      const r = findKey(obj[k], key, depth + 1);
      if (r) return r;
    }
    return null;
  }
  function collect(obj, key, out, depth) {
    out = out || [];
    depth = depth || 0;
    if (!obj || typeof obj !== "object" || depth > 30) return out;
    if (Object.prototype.hasOwnProperty.call(obj, key)) { out.push(obj[key]); return out; }
    for (const k in obj) collect(obj[k], key, out, depth + 1);
    return out;
  }
  const runsText = r => (r && r.runs ? r.runs.map(x => x.text).join("") : (r && r.simpleText) || "");

  function cookie(name) {
    const m = document.cookie.match(new RegExp("(?:^|; )" + name.replace(/[.$?*|{}()[\]\\/+^]/g, "\\$&") + "=([^;]*)"));
    return m ? decodeURIComponent(m[1]) : "";
  }
  async function authHeader() {
    const sapisid = cookie("SAPISID") || cookie("__Secure-3PAPISID");
    if (!sapisid || !crypto.subtle) return null;
    const ts = Math.floor(Date.now() / 1000);
    const data = new TextEncoder().encode(ts + " " + sapisid + " " + location.origin);
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-1", data))).map(b => b.toString(16).padStart(2, "0")).join("");
    return "SAPISIDHASH " + ts + "_" + hash;
  }

  async function innertube(endpoint, body, auth, query) {
    const ctx = ytcfg.get("INNERTUBE_CONTEXT");
    const headers = { "Content-Type": "application/json" };
    if (auth) {
      const a = await authHeader();
      if (a) {
        // The account the page is using: there can be several signed in, or a channel of the account
        const index = String(ytcfg.get("SESSION_INDEX") || "0"), channel = ytcfg.get("DELEGATED_SESSION_ID");
        headers.Authorization = a; headers["X-Origin"] = location.origin; headers["X-Goog-AuthUser"] = /^\d{1,2}$/.test(index) ? index : "0";
        if (channel && /^\d+$/.test(channel)) headers["X-Goog-PageId"] = channel;
      }
    }
    const res = await fetch(`/youtubei/v1/${endpoint}?prettyPrint=false${query || ""}`, {
      method: "POST",
      credentials: auth ? "include" : "omit",
      headers,
      signal: AbortSignal.timeout(30000),                              // without an answer, a panel would wait forever
      body: JSON.stringify(Object.assign({ context: ctx }, body))
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res.json();
  }

  function thumbOf(r) {
    const t = findKey(r, "thumbnails");
    if (!t || !t.length) return "";
    const best = t.find(x => x.width >= 90) || t[t.length - 1];
    return best.url || "";
  }

  // Like findKey, but not inside menus: their "Start radio", "Play next"... are not what the item plays
  function findOwn(obj, key, depth) {
    depth = depth || 0;
    if (!obj || typeof obj !== "object" || depth > 30) return null;
    if (Object.prototype.hasOwnProperty.call(obj, key)) return obj[key];
    for (const k in obj) {
      if (/menu/i.test(k)) continue;
      const r = findOwn(obj[k], key, depth + 1);
      if (r) return r;
    }
    return null;
  }
  function targetOf(r) {
    const we = findOwn(r, "watchEndpoint");
    if (we && we.videoId) return { v: we.videoId, l: we.playlistId || "" };
    const wpe = findOwn(r, "watchPlaylistEndpoint");
    if (wpe && wpe.playlistId) return { l: wpe.playlistId };
    if (r.playlistItemData && r.playlistItemData.videoId) return { v: r.playlistItemData.videoId };
    const be = r.navigationEndpoint && r.navigationEndpoint.browseEndpoint;
    if (be && be.browseId) {
      if (be.browseId.indexOf("VL") === 0) return { l: be.browseId.slice(2) };
      return { b: be.browseId };
    }
    return null;
  }

  function browseIdOf(r) {
    const be = r && r.navigationEndpoint && r.navigationEndpoint.browseEndpoint;
    return be && be.browseId ? be.browseId : "";
  }
  function listItem(r) {
    const cols = (r.flexColumns || []).map(c => runsText(c.musicResponsiveListItemFlexColumnRenderer && c.musicResponsiveListItemFlexColumnRenderer.text));
    const fixed = (r.fixedColumns || []).map(c => runsText(c.musicResponsiveListItemFixedColumnRenderer && c.musicResponsiveListItemFixedColumnRenderer.text));
    const idx = r.index ? runsText(r.index) : "";
    return { title: cols[0] || "", sub: cols.slice(1).filter(Boolean).join(" • "), dur: fixed[0] || "", n: idx,
             thumb: thumbOf(r.thumbnail || {}), t: targetOf(r), b: browseIdOf(r) };
  }
  function twoRowItem(r) {
    return { title: runsText(r.title), sub: runsText(r.subtitle), thumb: thumbOf(r.thumbnailRenderer || r), t: targetOf(r), b: browseIdOf(r), card: 1 };
  }

  // Search filters (same parameters YouTube Music uses)
  const SEARCH_PARAMS = {
    songs: "EgWKAQIIAWoMEA4QChADEAQQCRAF",
    videos: "EgWKAQIQAWoMEA4QChADEAQQCRAF",
    albums: "EgWKAQIYAWoMEA4QChADEAQQCRAF",
    artists: "EgWKAQIgAWoMEA4QChADEAQQCRAF",
    playlists: "EgWKAQIoAWoMEA4QChADEAQQCRAF"
  };
  async function search(arg) {
    let query = arg, filter = "";
    try { const o = JSON.parse(arg); query = o.q; filter = o.f || ""; } catch (e) { }
    const out = { query, filter, sections: [] };
    try {
      const body = { query };
      if (SEARCH_PARAMS[filter]) body.params = SEARCH_PARAMS[filter];
      const res = await innertube("search", body, true);
      const list = findKey(res, "tabbedSearchResultsRenderer") || res;
      const sl = findKey(list, "sectionListRenderer");
      let flat = null;
      for (const c of (sl && sl.contents) || []) {
        if (c.musicCardShelfRenderer) {
          const r = c.musicCardShelfRenderer;
          const run0 = r.title && r.title.runs ? r.title.runs[0] : null;
          const top = { title: runsText(r.title), sub: runsText(r.subtitle), thumb: thumbOf(r.thumbnail || r), t: targetOf(run0 || r) || targetOf(r) };
          top.b = (run0 && browseIdOf(run0)) || browseIdOf(r) || (top.t && top.t.b) || "";
          if (top.t && top.t.b && !top.t.v && !top.t.l) top.t = targetOf(r.buttons || {}) || null;
          const more = collect(r.contents || [], "musicResponsiveListItemRenderer").map(listItem);
          out.sections.push({ title: runsText(r.header && findKey(r.header, "title")) || "", items: [top].concat(more).filter(x => x.title && x.t) });
        } else if (c.musicShelfRenderer) {
          const r = c.musicShelfRenderer;
          const items = (r.contents || []).map(x => x.musicResponsiveListItemRenderer).filter(Boolean).map(listItem).filter(x => x.title && x.t);
          if (items.length) out.sections.push({ title: runsText(r.title), items });
        } else if (c.itemSectionRenderer) {
          // Since late 2026 the unfiltered search is one flat list (songs, albums, artists... mixed by relevance),
          // one result per section: join consecutive ones into a single list without a title
          const items = collect(c.itemSectionRenderer.contents || [], "musicResponsiveListItemRenderer").map(listItem).filter(x => x.title && x.t);
          if (!items.length) continue;
          if (!flat) { flat = { title: "", items: [] }; out.sections.push(flat); }
          flat.items.push(...items);
        }
      }
      // Backup: YouTube changed the layout of the results; show every song, album or artist found in them
      if (!out.sections.length) {
        out.sections = anyItems(res);
        if (out.sections.length) mark("search", "alt");
      } else mark("search", "ok");
    } catch (e) {
      out.error = String(e && e.message || e);
    }
    post("H" + JSON.stringify(out));
  }

  // The user's library in YouTube Music: playlists, liked songs, albums, artists and uploads
  const LIBRARY = {
    playlists: "FEmusic_liked_playlists",
    liked: "VLLM",                                   // the "Liked music" playlist
    albums: "FEmusic_liked_albums",
    artists: "FEmusic_library_corpus_track_artists",
    uploads: "FEmusic_library_privately_owned_tracks",
    uploadAlbums: "FEmusic_library_privately_owned_releases",
    uploadArtists: "FEmusic_library_privately_owned_artists"
  };
  const libItems = res => {
    const cards = collect(res, "musicTwoRowItemRenderer").map(twoRowItem).filter(x => x.title && (x.t || x.b));
    return cards.length ? cards : collect(res, "musicResponsiveListItemRenderer").map(listItem).filter(x => x.title && (x.t || x.b) && !isShuffleRow(x));
  };
  // Token for the next page of a long list (two formats are in use)
  function nextPage(res) {
    const cmd = findKey(res, "continuationCommand");
    if (cmd && cmd.token) return { body: { continuation: cmd.token } };
    const ncd = findKey(res, "nextContinuationData");
    if (ncd && ncd.continuation) { const c = encodeURIComponent(ncd.continuation); return { body: {}, query: `&ctoken=${c}&continuation=${c}&type=next` }; }
    return null;
  }
  async function library(kind) {
    if (!LIBRARY[kind]) kind = "playlists";
    const read = r => {
      const items = libItems(r);
      if (kind === "liked") for (const x of items) if (x.t && x.t.v) { x.v = x.t.v; x.liked = true; }   // can be taken out
      return items;
    };
    const out = { kind, items: [] };
    try {
      let res = await innertube("browse", { browseId: LIBRARY[kind] }, true);
      out.items = read(res);
      // Long lists (e.g. whole albums uploaded from CDs) come in pages: show the first one at once, then the rest
      const seen = new Set(out.items.map(x => (x.t && x.t.v) || x.b || x.title));
      for (let page = 1, next = nextPage(res); next && page < 50; page++, next = nextPage(res)) {
        post("Y" + JSON.stringify(Object.assign({ partial: true }, out)));
        res = await innertube("browse", next.body, true, next.query);
        const more = read(res).filter(x => { const k = (x.t && x.t.v) || x.b || x.title; if (seen.has(k)) return false; seen.add(k); return true; });
        if (!more.length) break;
        out.items = out.items.concat(more);
      }
    } catch (e) {
      if (!out.items.length) out.error = String(e && e.message || e);
    }
    post("Y" + JSON.stringify(out));
  }

  // Album, artist or playlist page.
  // YouTube's "Shuffle all" row: plays a whole list, has no song of its own and no page to open
  const isShuffleRow = x => !!(x.t && !x.t.v && x.t.l && !x.b && !x.dur);
  // Backup reader for any answer whose layout Michiamp does not know: every song row and every card in it
  function anyItems(res) {
    const rows = collect(res, "musicResponsiveListItemRenderer").map(listItem).filter(x => x.title && (x.t || x.b) && !isShuffleRow(x));
    const cards = collect(res, "musicTwoRowItemRenderer").map(twoRowItem).filter(x => x.title && (x.t || x.b));
    const out = [];
    if (rows.length) out.push({ title: "", items: rows });
    if (cards.length) out.push({ title: "", items: cards, cards: true });
    return out;
  }
  async function browsePage(id) {
    const out = { id, header: null, sections: [] };
    try {
      const res = await innertube("browse", { browseId: id }, true);
      // Playlists of the user: each song carries the id of its entry (set), needed to take it out
      const own = /^VLPL/.test(id) && !!findKey(res, "musicEditablePlaylistDetailHeaderRenderer");
      if (own) out.own = true;
      const row = r => {
        const it = listItem(r), set = /^VLPL/.test(id) && r.playlistItemData && r.playlistItemData.playlistSetVideoId;
        if (set && (own || /ACTION_REMOVE_VIDEO/.test(JSON.stringify(r.menu || {})))) { it.set = set; it.v = r.playlistItemData.videoId || (it.t && it.t.v) || ""; }
        if (id === "VLLM") { it.v = (r.playlistItemData && r.playlistItemData.videoId) || (it.t && it.t.v) || ""; it.liked = !!it.v; }   // taken out by removing its like
        return it;
      };
      const hdr = findKey(res, "musicImmersiveHeaderRenderer") || findKey(res, "musicResponsiveHeaderRenderer")
        || findKey(res, "musicDetailHeaderRenderer") || findKey(res, "musicVisualHeaderRenderer");
      if (hdr) {
        // What "Play" plays: the playlist itself (VL... pages); else the header's own play button. Never an
        // endpoint from its menu, and never a radio (RD...): those play other, similar songs.
        const wpe = findOwn(hdr, "watchPlaylistEndpoint"), we = findOwn(hdr, "watchEndpoint");
        const ok = l => !!l && !/^RD/.test(l);
        out.header = {
          title: runsText(hdr.title),
          sub: [runsText(hdr.subtitle), runsText(hdr.straplineTextOne), runsText(hdr.secondSubtitle)].filter(Boolean).join(" • "),
          thumb: thumbOf(hdr.thumbnail || hdr.foregroundThumbnail || {}),
          play: /^VL/.test(id) ? { l: id.slice(2) }
            : wpe && ok(wpe.playlistId) ? { l: wpe.playlistId }
            : we && we.videoId && (!we.playlistId || ok(we.playlistId)) ? { v: we.videoId, l: we.playlistId || "" } : null
        };
      }
      let shuffleAll = "";
      for (const sl of collect(res, "sectionListRenderer")) {
        for (const c of sl.contents || []) {
          const shelf = c.musicShelfRenderer || c.musicPlaylistShelfRenderer;
          if (shelf) {
            let items = (shelf.contents || []).map(x => x.musicResponsiveListItemRenderer).filter(Boolean).map(row).filter(x => x.title && (x.t || x.b));
            // YouTube's own "Shuffle all" row: Michiamp's Play/Shuffle buttons replace it
            const action = items.find(isShuffleRow);
            if (action) { shuffleAll = shuffleAll || action.t.l; items = items.filter(x => x !== action); }
            if (items.some(x => x.set)) { out.own = true; out.more = !!nextPage(shelf); }
            if (items.length) out.sections.push({ title: runsText(shelf.title), items, more: findKey(shelf.bottomEndpoint || {}, "browseId") || "" });
          } else if (c.musicCarouselShelfRenderer) {
            const r = c.musicCarouselShelfRenderer;
            const items = (r.contents || []).map(x => x.musicTwoRowItemRenderer ? twoRowItem(x.musicTwoRowItemRenderer)
              : x.musicResponsiveListItemRenderer ? listItem(x.musicResponsiveListItemRenderer) : null).filter(x => x && x.title && (x.t || x.b));
            const title = runsText(findKey(r.header || {}, "title"));
            if (items.length) out.sections.push({ title, items, cards: items.some(x => x.card) });
          }
        }
      }
      if (!out.sections.length) {
        out.sections = anyItems(res);
        if (out.sections.length) mark("pages", "alt");
      } else mark("pages", "ok");
      // Page without a "play" button in its header: use the "Shuffle all" list or the first song's list
      const first = out.sections.length && out.sections[0].items.find(x => x.t && x.t.l && !/^RD/.test(x.t.l));
      const play = shuffleAll ? { l: shuffleAll } : (first ? { l: first.t.l } : null);
      if (!out.header && play) out.header = { title: "", sub: "", thumb: "", play };
      else if (out.header && !out.header.play) out.header.play = play;
    } catch (e) {
      out.error = String(e && e.message || e);
    }
    post("G" + JSON.stringify(out));
  }

  // Full queue (to save it as a local list).
  async function queueData() {
    const out = { items: [] };
    try {
      const mp = player();
      const videoId = mp.getVideoData().video_id;
      let list = "";
      try { list = mp.getPlaylistId() || ""; } catch (e) { }
      const res = await innertube("next", list ? { videoId, playlistId: list } : { videoId }, true);
      out.items = collect(res, "playlistPanelVideoRenderer").map(r => ({
        v: r.videoId, title: runsText(r.title), artist: runsText(r.shortBylineText), dur: runsText(r.lengthText), thumb: thumbOf(r.thumbnail || {})
      })).filter(x => x.v && x.title);
    } catch (e) {
      out.error = String(e && e.message || e);
    }
    post("U" + JSON.stringify(out));
  }

  // ------------------------------------------------------------ Playlists of the YouTube Music account
  // Same calls YouTube Music makes for "Save to playlist", "New playlist" and its playlist editor. Each request
  // from Michiamp carries a number (rq) and gets one "a" answer: { rq, ok, ... } or { rq, ok: false, error }.
  const PRIVACY = ["PRIVATE", "UNLISTED", "PUBLIC"];
  const privacyOf = s => { const m = /(PRIVATE|UNLISTED|PUBLIC)/.exec(String(s || "")); return m ? m[1] : ""; };
  const plId = id => String(id || "").replace(/^VL/, "");
  async function editPlaylist(id, actions) {
    const res = await innertube("browse/edit_playlist", { playlistId: plId(id), actions }, true);
    if (!res || res.status !== "STATUS_SUCCEEDED") throw new Error((res && res.status) || "edit failed");
    return res;
  }
  // The user's own playlists (the ones that can be edited). has: whether they already have the songs
  // (ALL / SOME / NONE), like the check marks of YouTube Music's dialog.
  async function myPlaylists(videoIds, full) {
    let lists = [], primary = false;
    try {
      const res = await innertube("playlist/get_add_to_playlist", { videoIds: videoIds || [], excludeWatchLater: true }, true);
      primary = !!findKey(res, "addToPlaylistRenderer");
      lists = collect(res, "playlistAddToOptionRenderer").map(r => ({
        id: plId(r.playlistId), title: runsText(r.title), privacy: privacyOf(findKey(r, "iconType")),
        has: r.containsSelectedVideos || ""   // YouTube Music stopped sending it (Dec 2026): "" = not known
      })).filter(x => x.id && x.title && x.id !== "LM");   // "Liked music" is changed with the like button
    } catch (e) { }
    let lib = [], libOk = false;
    if (full || !primary) {
      // The library adds covers and song counts; it is also the backup when the dialog's list did not come
      try {
        const res = await innertube("browse", { browseId: LIBRARY.playlists }, true);
        libOk = true;
        lib = libItems(res).map(x => ({ id: plId(x.b || (x.t && x.t.l)), title: x.title, sub: x.sub, thumb: x.thumb }))
          .filter(x => /^PL/.test(x.id));
        // The user's own playlists are the ones YouTube offers to delete (in their ⋮ menu)
        const own = new Set(collect(res, "musicTwoRowItemRenderer").filter(r => /deletePlaylistEndpoint|"DELETE"/.test(JSON.stringify(r.menu || {})))
          .map(r => plId(browseIdOf(r))));
        if (own.size) lib = lib.filter(x => own.has(x.id));
      } catch (e) { }
    }
    if (primary) {
      mark("playlists", "ok");
      for (const l of lists) { const m = lib.find(x => x.id === l.id); if (m) { l.thumb = m.thumb; l.sub = m.sub; } }
      return { lists, alt: false };
    }
    // Backup: the library does not say which playlists are the user's own; others' can fail when edited
    if (libOk) { if (videoIds && videoIds.length) mark("playlists", "alt"); return { lists: lib.map(x => Object.assign({ has: "" }, x)), alt: true }; }
    mark("playlists", "fail");
    throw new Error("no playlists");
  }
  // Every song of a playlist, with the id YouTube gives each entry (needed to move or remove it)
  async function playlistItems(id) {
    const out = { id: plId(id), title: "", sub: "", items: [] };
    let res = await innertube("browse", { browseId: "VL" + plId(id) }, true);
    const hdr = findKey(res, "musicResponsiveHeaderRenderer") || findKey(res, "musicDetailHeaderRenderer") || findKey(res, "musicEditablePlaylistDetailHeaderRenderer");
    if (hdr) {
      out.title = runsText(hdr.title || findKey(hdr, "title"));
      out.sub = [runsText(hdr.subtitle), runsText(hdr.secondSubtitle)].filter(Boolean).join(" • ");
    }
    out.privacy = privacyOf(JSON.stringify(findKey(res, "privacy") || findKey(res, "privacyStatus") || ""));
    const seen = new Set();
    // Only the playlist's own entries: they carry the id of the entry (playlistSetVideoId). The page also has
    // a "Suggestions" shelf below, whose songs do not.
    const take = r => {
      const rows = collect(r, "musicResponsiveListItemRenderer");
      let n = 0;
      for (const x of rows) {
        const d = x.playlistItemData || {}, it = listItem(x);
        const v = d.videoId || (it.t && it.t.v);
        if (!v || !it.title || !d.playlistSetVideoId) continue;
        const key = d.playlistSetVideoId;
        if (seen.has(key)) continue;
        seen.add(key); n++;
        const cols = (x.flexColumns || []).map(c => runsText(c.musicResponsiveListItemFlexColumnRenderer && c.musicResponsiveListItemFlexColumnRenderer.text));
        out.items.push({ v, set: d.playlistSetVideoId, title: it.title, artist: cols[1] || "", thumb: it.thumb, dur: it.dur });
      }
      return n;
    };
    take(res);
    // The next page of the playlist's own shelf (not of the suggestions)
    const shelf = findKey(res, "musicPlaylistShelfRenderer");
    for (let page = 1, next = nextPage(shelf || res); next && page < 60; page++, next = nextPage(res)) {
      res = await innertube("browse", next.body, true, next.query);
      if (!take(res)) break;
    }
    return out;
  }
  async function playlistOp(json) {
    let o;
    try { o = JSON.parse(json); } catch (e) { return; }
    const out = { rq: o.rq, op: o.op, ok: true };
    const ids = (Array.isArray(o.videoIds) ? o.videoIds : []).filter(v => /^[\w-]{6,20}$/.test(v));
    try {
      switch (o.op) {
        case "lists": Object.assign(out, await myPlaylists(ids, !!o.full)); break;
        case "items": out.list = await playlistItems(o.id); break;
        case "create": {
          const privacy = PRIVACY.indexOf(o.privacy) >= 0 ? o.privacy : "PRIVATE";
          const res = await innertube("playlist/create", { title: String(o.title || "").slice(0, 150), description: "", privacyStatus: privacy, videoIds: ids }, true);
          if (!res || !res.playlistId) throw new Error("create failed");
          out.id = plId(res.playlistId); out.added = ids.length;
          break;
        }
        case "add": {
          // Like YouTube Music: it checks for songs already in the playlist itself (it also knows that a music
          // video and its song are the same track). Only one song: "already there". Several with some already
          // there: added again telling it to drop the repeated ones (its "Skip duplicates" button).
          out.added = 0; out.dup = 0;
          for (let i = 0; i < ids.length; i += 50) {
            const part = ids.slice(i, i + 50);
            const acts = opt => part.map(v => ({ action: "ACTION_ADD_VIDEO", addedVideoId: v, dedupeOption: opt }));
            const res = await innertube("browse/edit_playlist", { playlistId: plId(o.id), actions: acts("DEDUPE_OPTION_CHECK") }, true);
            if (res && res.status === "STATUS_SUCCEEDED") { out.added += part.length; continue; }
            if (part.length === 1 && !findKey(res, "confirmDialogEndpoint")) { out.dup++; continue; }
            await editPlaylist(o.id, acts("DEDUPE_OPTION_DROP_DUPLICATE"));
            out.skipped = true;
          }
          break;
        }
        case "rename": await editPlaylist(o.id, [{ action: "ACTION_SET_PLAYLIST_NAME", playlistName: String(o.title || "").slice(0, 150) }]); break;
        case "privacy":
          if (PRIVACY.indexOf(o.privacy) < 0) throw new Error("bad privacy");
          await editPlaylist(o.id, [{ action: "ACTION_SET_PLAYLIST_PRIVACY", playlistPrivacy: o.privacy }]);
          break;
        case "remove": await editPlaylist(o.id, [{ action: "ACTION_REMOVE_VIDEO", setVideoId: o.set, removedVideoId: o.v }]); break;
        case "move": {
          const a = { action: "ACTION_MOVE_VIDEO_BEFORE", setVideoId: o.set };
          if (o.before) a.movedSetVideoIdSuccessor = o.before;   // none: to the end
          await editPlaylist(o.id, [a]);
          break;
        }
        case "like":
          if (!/^[\w-]{6,20}$/.test(o.v || "")) throw new Error("bad id");
          await innertube(o.on ? "like/like" : "like/removelike", { target: { videoId: o.v } }, true);
          if (o.v === currentId()) { altLike[o.v] = o.on ? "LIKE" : "INDIFFERENT"; report(); }   // the button of the song that is playing
          break;
        case "delete": await innertube("playlist/delete", { playlistId: plId(o.id) }, true); break;
        default: throw new Error("unknown op");
      }
    } catch (e) {
      out.ok = false;
      out.error = String(e && e.message || e);
    }
    post("a" + JSON.stringify(out));
  }

  // Local list mode: Michiamp decides what plays next; if YouTube starts another song
  // on its own (autoplay radio), pause it until the next list song arrives.
  let localMode = false, expectId = "", blockAuto = false;
  let navSeq = 0;   // every playback command invalidates pending "plan B" fallbacks
  document.addEventListener("ended", e => {
    if (!localMode || !(e.target instanceof HTMLMediaElement)) return;
    blockAuto = true;
    post("E" + currentId());
  }, true);
  function guardLocal() {
    if (!localMode || !blockAuto) return;
    const id = currentId();
    if (id && id !== expectId) {
      const v = video();
      if (v && !v.paused) { try { player().pauseVideo(); } catch (e) { v.pause(); } }
    }
  }

  function currentId() {
    try { return player().getVideoData().video_id || ""; } catch (e) { return ""; }
  }

  // Plays without reloading the page when possible; otherwise navigates to /watch.
  function playTarget(json) {
    let t;
    try { t = JSON.parse(json); } catch (e) { return; }
    if (!t || (!t.v && !t.l)) return;
    userIntent = true;
    resumeAt = null;
    expectId = t.v || "";
    blockAuto = false;
    const seq = ++navSeq;
    const before = currentId();
    if (t.v && t.v === before) {
      seekTo(0);
      try { player().playVideo(); } catch (e) { const v = video(); if (v) v.play(); }
      return;
    }
    const endpoint = t.v ? { watchEndpoint: { videoId: t.v, playlistId: t.l || undefined } } : { watchPlaylistEndpoint: { playlistId: t.l } };
    try {
      const app = q("ytmusic-app") || document.body;
      app.dispatchEvent(new CustomEvent("yt-navigate", { bubbles: true, composed: true, detail: { endpoint } }));
    } catch (e) { }
    // If in-app navigation did not work, plan B: load /watch, unless something else was requested meanwhile.
    let seen = false;
    const watch = setInterval(() => { const n = currentId(); if (t.v ? n === t.v : (n && n !== before)) seen = true; }, 200);
    setTimeout(() => {
      clearInterval(watch);
      if (seq !== navSeq || seen) return;
      const now = currentId();
      const ok = t.v ? now === t.v : (now && now !== before);
      if (!ok) {
        const p = new URLSearchParams();
        if (t.v) p.set("v", t.v);
        if (t.l) p.set("list", t.l);
        location.href = "/watch?" + p.toString();
      }
    }, 2500);
  }

  function diag() {
    const pick = (sel, max) => {
      const el = q(sel);
      if (!el) return null;
      let h = el.outerHTML.replace(/<img[^>]*>/g, "<img>").replace(/\s(src|srcset|href)="[^"]*"/g, "");
      return h.length > max ? h.slice(0, max) + "…[cut]" : h;
    };
    const bar = q("ytmusic-player-bar"), pl = q("ytmusic-player"), v = video();
    const out = {
      url: location.pathname + location.search,
      visibility: document.visibilityState,
      state: (() => { try { return readState(); } catch (e) { return String(e); } })(),
      audio: actx ? actx.state : "no-graph",
      avLog,
      health,
      media: v ? { paused: v.paused, readyState: v.readyState, time: v.currentTime, volume: v.volume, w: v.videoWidth } : null,
      barAttrs: bar ? Array.from(bar.attributes).map(a => a.name + "=" + a.value) : null,
      playerAttrs: pl ? Array.from(pl.attributes).map(a => a.name + "=" + a.value) : null,
      repeatProps: bar ? { repeatMode_: String(bar.repeatMode_), repeatMode: String(bar.repeatMode) } : null,
      html: {
        playerBarRight: pick("ytmusic-player-bar #right-controls", 20000) || pick("ytmusic-player-bar", 30000),
        avToggle: pick("ytmusic-av-toggle", 8000),
        queueFirst: pick("ytmusic-player-queue ytmusic-player-queue-item", 8000),
        dialog: pick("tp-yt-paper-dialog:not([aria-hidden=true])", 60000) || pick("ytmusic-settings-page", 60000)
      }
    };
    // The page can show the address of the account (its menu or settings)
    post("X" + JSON.stringify(out, null, 1).replace(/[\w.+-]+(@|%40)[\w-]+(\.[\w-]+)+/g, "[email]"));
  }

  // ------------------------------------------------------------ Lyrics (from YouTube Music)
  function lyricsFromDom() {
    const shelf = q("ytmusic-player-page ytmusic-description-shelf-renderer");
    if (!shelf) return null;
    const d = shelf.querySelector(".description");
    const text = d ? d.innerText.trim() : "";
    return text ? { text, source: txt(shelf.querySelector(".footer")) } : null;
  }

  async function lyrics(videoId) {
    const out = { videoId, text: "", source: "" };
    try {
      const next = await innertube("next", { videoId, isAudioOnly: true }, false);
      let browseId = null;
      for (const tab of findKey(next, "tabs") || []) {
        const id = findKey(tab, "browseId");
        if (typeof id === "string" && id.indexOf("MPLY") === 0) browseId = id;
      }
      if (browseId) {
        const br = await innertube("browse", { browseId }, false);
        const shelf = findKey(br, "musicDescriptionShelfRenderer");
        if (shelf) {
          out.text = runsText(shelf.description).trim();
          out.source = runsText(shelf.footer).trim();
        }
      }
    } catch (e) {
      const dom = lyricsFromDom();
      if (dom) { out.text = dom.text; out.source = dom.source; }
      else out.error = String(e && e.message || e);
    }
    post("L" + JSON.stringify(out));
  }

  // ------------------------------------------------------------ API for the host
  window.__mb = {
    cmd(name, arg) {
      switch (name) {
        case "playPause": playPause(); break;
        case "pause": { const v = video(); if (v && !v.paused) playPause(); break; }
        case "colors": { const c = String(arg || "").split(","); if (c[3] && document.documentElement) document.documentElement.style.setProperty("--mb-accent", c[3]); break; }
        case "next": skip(1); break;
        case "prev": skip(-1); break;
        case "stop": stop(); break;
        case "seek": if (resumeAt != null) resumeAt = +arg; else seekTo(arg); break;
        case "vol": setVolume(arg); break;
        case "mute": toggleMute(); break;
        case "osd": showOsd(arg); break;
        case "flash": flashPlay(arg === "1"); break;
        case "shuffle": mark("shuffle", click("ytmusic-player-bar .shuffle") ? "ok" : "fail"); setTimeout(sendQueue, 900); break;
        case "repeat": setRepeat(arg); break;
        case "like": rate("LIKE"); break;
        case "dislike": rate("DISLIKE"); break;
        case "av": toggleAv(); break;
        case "view": setView(arg); break;
        case "eq": setEq(arg); break;
        case "viz": setViz(arg === "1"); break;
        case "balance": balance = Math.max(-100, Math.min(100, +arg || 0)); if (balance) ensureGraph(); if (panner) panner.pan.value = balance / 100; break;
        case "vizmode": vizMode = ["bars", "fine", "wave"].indexOf(arg) >= 0 ? arg : "bars"; break;
        case "vizfast": vizFast = arg === "1"; if (vizOn) setViz(true); break;
        case "quality": quality = arg || "auto"; applyQuality(); break;
        case "queue": sendQueue(); break;
        case "playIndex": playQueueIndex(arg); break;
        case "search": search(arg); break;
        case "library": library(arg); break;
        case "play": playTarget(arg); break;
        case "lyrics": lyrics(arg); break;
        case "diag": diag(); break;
        case "browse": browsePage(arg); break;
        case "queueData": queueData(); break;
        case "pl": playlistOp(arg); break;
        case "local": localMode = arg === "1"; if (!localMode) blockAuto = false; break;
      }
      setTimeout(report, 150);
    }
  };

  // ------------------------------------------------------------ Startup
  addStyle();
  setView("solo");
  function sendIcon() {
    let best = "", size = 0;
    for (const l of qa("link[rel~='icon'], link[rel='apple-touch-icon']")) {
      const sz = parseInt((l.getAttribute("sizes") || "0").split("x")[0], 10) || (l.rel.indexOf("apple") >= 0 ? 180 : 16);
      if (l.href && sz > size) { size = sz; best = l.href; }
    }
    if (best) post("I" + best);
  }

  const start = () => {
    addStyle();
    setView(view);
    post("B");
    setTimeout(sendIcon, 800);
    report();
    setInterval(report, 500);
    document.addEventListener("pause", report, true);
    document.addEventListener("loadedmetadata", () => { applyQuality(); report(); }, true);
    document.addEventListener("playing", () => guardLocal(), true);
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
