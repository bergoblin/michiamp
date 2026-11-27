// Michiamp: the interface. It talks to the C# host through chrome.webview.
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const wv = window.chrome && window.chrome.webview;
  const post = m => { if (wv) wv.postMessage(m); else console.log("[post]", m); };
  const t = k => i18n.t(k);
  const tf = (k, s, n) => t(k).replace("%s", s == null ? "" : s).replace("%n", n == null ? "" : n);
  const store = {
    get(k, d) { try { const v = localStorage.getItem("mb." + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem("mb." + k, JSON.stringify(v)); } catch (e) { } }
  };

  const EQ_LABELS = ["60", "170", "310", "600", "1K", "3K", "6K", "12K", "14K", "16K"];
  const EQ_PRESETS = {
    flat:      [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    rock:      [5, 3, -3, -5, -2, 2, 5, 6, 6, 6],
    metal:     [6, 4, 0, -3, -1, 3, 5, 6, 5, 4],
    pop:       [-1, 3, 5, 5, 3, -1, -2, -2, -1, -1],
    dance:     [6, 5, 2, 0, 0, -3, -4, -4, 0, 0],
    classical: [0, 0, 0, 0, 0, 0, -4, -4, -4, -6],
    bass:      [7, 6, 4, 2, 0, 0, 0, 0, 0, 0],
    treble:    [0, 0, 0, 0, 0, 2, 4, 6, 7, 7],
    vocal:     [-2, -3, -3, 1, 4, 4, 3, 1, 0, -1]
  };
  const FILTERS = ["", "songs", "videos", "albums", "artists", "playlists"];
  const FILTER_KEYS = { "": "fAll", songs: "fSongs", videos: "fVideos", albums: "fAlbums", artists: "fArtists", playlists: "fPlaylists" };
  const ZOOMS = [1, 1.25, 1.5, 2];

  const S = {
    cfg: null,
    st: null,            // live state from YouTube Music
    prev: null,          // saved state from the previous session
    stAt: 0,
    mode: "compact",
    seeking: false,
    volDragging: false,
    vol: null, volAt: 0, // locally chosen volume (wins briefly over the value YouTube reports)
    remaining: store.get("remaining", false),
    marquee: store.get("marquee", false),
    mini: false,
    videoHidden: false,
    pip: false,
    fs: false,
    vizSent: null,
    pendingPlay: false,
    lyrics: { id: null, data: null, loading: false },
    queue: { items: null },
    qTab: "queue",
    search: { query: "", filter: "", data: null, loading: false },
    library: { kind: store.get("libKind", "playlists"), upKind: store.get("libUpKind", "uploads"), filter: "", data: {}, loading: {} },
    nav: [],             // open pages (album, artist, playlist)
    lists: [],           // local lists
    openList: null,
    local: null,         // { id, order, pos } of the local list being played
    localOpts: store.get("localOpts", { shuffle: false, repeat: "NONE" }),
    localAt: 0,
    fsKind: "",
    ticker: store.get("ticker", false),
    instant: store.get("instant", true),
    helpTab: "keys",
    fsPending: false,
    vizMode: store.get("vizMode", "off"),     // visualizer over the artwork: controlled by clicking it (off by default)
    fsVizMode: store.get("fsVizMode", "bars"),
    peaks: store.get("peaks", "medium"),
    titleText: "",
    eq: { on: false, pre: 0, bands: EQ_PRESETS.flat.slice(), preset: "flat" }
  };

  // ============================================================ Utilities
  const fmt = s => {
    if (!isFinite(s) || s < 0) s = 0;
    s = Math.floor(s);
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = String(s % 60).padStart(2, "0");
    return h ? `${h}:${String(m).padStart(2, "0")}:${x}` : `${m}:${x}`;
  };
  const setFill = el => {
    const min = +el.min || 0, max = +el.max || 100;
    el.style.setProperty("--p", ((el.value - min) / (max - min) * 100) + "%");
  };
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const svg = id => `<svg><use href="#${id}"/></svg>`;
  const img = (src, cls) => src ? `<img loading="lazy" src="${esc(src)}" alt=""${cls ? ` class="${cls}"` : ""}>` : `<span class="noimg"></span>`;
  let toastTimer = 0;
  const toast = text => {
    // In full screen the bar is covered: show it over the visualizer or the video instead
    if (S.fs && S.fsKind === "viz") { fsToast(text); return; }
    if (S.fs) { post("cmd:osd|" + text); return; }
    const el = $("toast");
    el.textContent = text; el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 1300);
  };
  const flash = el => { el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash"); };
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  /** State to display: the live one if there is a song, otherwise the previous session (paused). */
  function disp() {
    const st = S.st;
    if (st && st.hasTrack) return st;
    if (S.prev && S.prev.hasTrack) return Object.assign({}, S.prev, { playing: false, resumed: true });
    return st;
  }

  // ============================================================ Native menus and dialogs
  // Windows draws them, so they are not clipped even in compact bar mode.
  const pending = {};
  let tagSeq = 0;
  const clean = x => String(x == null ? "" : x).replace(/[\t\n\r]/g, " ");
  function nativeMenu(anchor, items, onPick, below) {
    const r = anchor.getBoundingClientRect();
    const tag = "m" + (++tagSeq);
    pending[tag] = onPick;
    const y = below === false ? r.top : r.bottom + 2;
    const lines = [`${Math.round(r.left)},${Math.round(y)},${tag}`]
      .concat(items.map(it => `${it.level || 0}\t${it.id || ""}\t${it.flags || ""}\t${clean(it.label)}`));
    post("nmenu:" + lines.join("\n"));
  }
  function ask(text, def, withInput) {
    return new Promise(res => {
      const tag = "p" + (++tagSeq);
      pending[tag] = res;
      post((withInput ? "prompt:" : "confirm:") + [tag, text, def || "", t("ok"), t("cancel")].map(clean).join("\t"));
    });
  }
  function onMenuPick(body) {
    const i = body.indexOf("|");
    const tag = i < 0 ? body : body.slice(0, i), id = i < 0 ? "" : body.slice(i + 1);
    const fn = pending[tag]; delete pending[tag];
    if (fn && id) fn(id);
    if (!id) document.querySelectorAll(".mb").forEach(x => x.classList.remove("on"));
  }
  function onPromptResult(body) {
    const i = body.indexOf("\t");
    const tag = body.slice(0, i), v = body.slice(i + 1);
    const fn = pending[tag]; delete pending[tag];
    if (fn) fn(v === "\u0000" ? null : v);
  }

  // ============================================================ Bar
  function renderMeta() {
    requestAnimationFrame(fitCtrl);
    const st = S.st, d = disp();
    const sub = $("subText"), login = $("loginBtn");
    login.hidden = true;
    let tt = "", ss = "";
    let subHtml = null;
    if (st && st.ad) {
      tt = t("adPlaying");
      subHtml = `<span class="adTag">AD</span>${esc(t("adHint"))}`;
    } else if (d && d.hasTrack) {
      tt = d.title || "-";
      ss = [d.artist, d.album].filter(Boolean).join(" - ");
      if (d.resumed && (!st || !st.hasTrack) && !ss) ss = t("resumeHint");
      if (d.artist || d.album) {
        const a = d.artist ? `<span class="lnk" data-kind="artist" data-b="${esc(d.artistId || "")}" title="${esc(t("goArtist"))}">${esc(d.artist)}</span>` : "";
        const al = d.album ? `<span class="lnk" data-kind="album" data-b="${esc(d.albumId || "")}" title="${esc(t("goAlbum"))}">${esc(d.album)}</span>${d.year ? ` <span class="muted">(${esc(d.year)})</span>` : ""}` : "";
        subHtml = [a, al].filter(Boolean).join(" - ");
      }
    } else if (!st || !st.ready) {
      tt = t("loading");
    } else if (st.loggedIn === false) {
      tt = t("notLogged"); login.hidden = false;
    } else {
      tt = t("nothing"); ss = t("pickMusic");
    }
    if (st && st.loggedIn === false && d && d.hasTrack) login.hidden = false;
    const tick = S.ticker && d && d.hasTrack && !(st && st.ad) ? [d.artist, d.title].filter(Boolean).join(" - ") : tt;
    if (S.titleText !== tick + "|" + S.ticker) { S.titleText = tick + "|" + S.ticker; setTitleText(tick); }
    if (subHtml != null) sub.innerHTML = subHtml; else sub.textContent = ss;
    $("titleBox").title = tt;
    sub.title = ss;
    document.title = d && d.hasTrack ? [d.artist, d.title].filter(Boolean).join(" - ") : "Michiamp";

    const im = $("artImg");
    const art = d && d.hasTrack ? d.art : "";
    if (art) {
      if (im.dataset.src !== art) { im.classList.remove("on"); im.dataset.src = art; im.src = art; }
    } else {
      im.classList.remove("on"); im.removeAttribute("src"); im.dataset.src = "";
    }

    $("playUse").setAttribute("href", d && d.playing ? "#i-pause" : "#i-play");

    const rep = S.local ? S.localOpts.repeat : ((st && st.repeat) || "NONE");
    $("repeatUse").setAttribute("href", rep === "ONE" ? "#i-repeat1" : "#i-repeat");
    $("repeatBtn").classList.toggle("on", rep !== "NONE");
    $("repeatBtn").title = t(rep === "ONE" ? "repeatOne" : rep === "ALL" ? "repeatAll" : "repeatOff");
    $("shuffleBtn").classList.toggle("on", S.local ? S.localOpts.shuffle : !!(st && st.shuffle));

    const like = st && st.like;
    $("likeBtn").hidden = !(st && st.hasTrack && like != null && st.loggedIn !== false);
    $("likeUse").setAttribute("href", like === "LIKE" ? "#i-like" : "#i-like-o");
    $("likeBtn").classList.toggle("on", like === "LIKE");
    renderFsInfo();
    $("addBtn").hidden = !(d && d.hasTrack && d.videoId);

    const v = curVol();
    const muted = !!(st && (st.muted || v === 0));
    $("volUse").setAttribute("href", muted ? "#i-mute" : "#i-vol");
    if (!S.volDragging) { $("vol").value = v; setFill($("vol")); $("fsVol").value = v; setFill($("fsVol")); }
    $("vol").title = $("fsVol").title = `${t("volume")} ${v}%`;
    $("fsVolUse").setAttribute("href", muted ? "#i-mute" : "#i-vol");

    const hasVid = !!(st && st.hasTrack && (st.avAvail || st.showVideo));
    $("avBtn").hidden = !hasVid;
    $("avBtn").classList.toggle("on", !!(st && ((st.avAvail && st.videoMode) || (!st.avAvail && st.showVideo && !S.videoHidden))));

    updatePip();
    updateViz();
  }

  function setTitleText(text) {
    const box = $("titleBox"), title = $("title");
    box.classList.remove("scroll", "ticker");
    if (S.ticker) {
      title.innerHTML = `<span class="tk">${esc(text)}</span><span class="tk">${esc(text)}</span>`;
      requestAnimationFrame(() => {
        // gap = visible width: only one copy is visible at a time, like Winamp
        const gap = Math.max(48, box.clientWidth);
        title.querySelectorAll(".tk").forEach(el => { el.style.paddingRight = gap + "px"; });
        const w = title.scrollWidth / 2;
        box.style.setProperty("--tk-t", Math.max(6, w / 45) + "s");   // ~45 px/s: comfortable reading speed
        box.classList.add("ticker");
      });
    } else {
      title.textContent = text;
      updateMarquee();
    }
  }

  function updateMarquee() {
    const box = $("titleBox"), title = $("title");
    if (S.ticker) return;
    box.classList.remove("scroll");
    if (!S.marquee) return;
    requestAnimationFrame(() => {
      const over = title.scrollWidth - box.clientWidth;
      if (over > 4) {
        box.style.setProperty("--mq-dx", -(over + 6) + "px");
        box.style.setProperty("--mq-t", Math.max(5, over / 22) + "s");
        box.classList.add("scroll");
      }
    });
  }

  function currentTime() {
    const d = disp();
    if (!d) return 0;
    let tm = d.time || 0;
    if (d.playing && d === S.st) tm += Math.min(1, (performance.now() - S.stAt) / 1000);   // do not invent progress if YouTube stops reporting
    return d.dur ? Math.min(tm, d.dur) : tm;
  }

  function tick() {
    const d = disp();
    if (d && !S.seeking) {
      const dur = d.dur || 0, cur = currentTime();
      $("cur").textContent = fmt(cur);
      $("dur").textContent = S.remaining && dur ? "-" + fmt(dur - cur) : fmt(dur);
      const seek = $("seek");
      seek.value = dur ? Math.round(cur / dur * 1000) : 0;
      setFill(seek);
      if (S.fs && S.fsKind === "viz") {
        $("fsTime").textContent = `${fmt(cur)} / ${fmt(dur)}`;
        $("fsCur").textContent = fmt(cur); $("fsDur").textContent = fmt(dur);
        if (!S.fsSeeking) { $("fsSeek").value = dur ? Math.round(cur / dur * 1000) : 0; setFill($("fsSeek")); }
        $("fsPlayUse").setAttribute("href", d.playing ? "#i-pause" : "#i-play");
      }
      if (S.mini) { $("cur").textContent = fmt(cur); }
    }
    requestAnimationFrame(tick);
  }

  // ============================================================ Video (thumbnail / full screen)
  function updatePip() {
    syncFsKind();
    const st = S.st;
    const pip = !!(st && st.hasTrack && st.showVideo && !S.videoHidden);
    if (pip !== S.pip) { S.pip = pip; post("pip:" + (pip ? 1 : 0)); $("art").classList.toggle("pipOn", pip); }
  }
  function toggleAv() {
    const st = S.st;
    if (!st || !st.hasTrack) return;
    if (S.fs) S.avAt = performance.now();   // full screen follows the switch (video ↔ visualizer)
    if (st.avAvail) {
      // The button answers at once and keeps that look (up to 4 s) while YouTube loads the other version
      post("cmd:av");
      st.videoMode = !st.videoMode;
      S.avHold = { want: st.videoMode, until: performance.now() + 4000 };
      renderMeta();
    }
    else if (st.showVideo || S.videoHidden) { S.videoHidden = !S.videoHidden; renderMeta(); }
  }
  // In full screen, show the visualizer when there is no video (audio mode, or a song without video),
  // and go back to the video when the user switches to it with V.
  let fsKindTimer = 0;
  function syncFsKind() {
    const st = S.st;
    const hasVid = () => !!(S.st && S.st.hasTrack && S.st.showVideo && !S.videoHidden);
    const recent = S.avAt && performance.now() - S.avAt < 5000;
    if (!S.fs || S.fsKind !== "video" || hasVid()) { clearTimeout(fsKindTimer); fsKindTimer = 0; }
    else if (!fsKindTimer) {
      // short wait: between songs the video can be missing for a moment
      fsKindTimer = setTimeout(() => { fsKindTimer = 0; if (S.fs && S.fsKind === "video" && !hasVid()) post("fs:viz"); }, recent ? 250 : 1500);
    }
    if (S.fs && S.fsKind === "viz" && recent && st && hasVid()) { S.avAt = 0; post("fs:1"); }
  }
  function toggleFs() {
    const st = S.st, d = disp();
    if (S.fs) post("fs:0");
    else if (st && st.hasTrack && st.showVideo && !S.videoHidden) post("fs:1");
    else if (d && d.hasTrack) post("fs:viz");      // no video: full screen visualizer
  }
  function openYtm() { post("open:https://music.youtube.com/"); }

  // Project links (About). The README "Support" section always points to the current ways to support Michiamp.
  const PROJECT_URL = "https://github.com/bergoblin/michiamp";
  $("supportBtn").onclick = () => post("open:" + PROJECT_URL + "#support");
  $("projectBtn").onclick = () => post("open:" + PROJECT_URL);

  // Mini player: the window shrinks to a small bar that can be placed anywhere
  function toggleMini() { post("mini:" + (S.mini ? 0 : 1)); }
  function toggleOnTop() {
    const on = !(S.cfg && S.cfg.alwaysOnTop);
    post("set:alwaysOnTop=" + (on ? 1 : 0));
    toast(`${t("alwaysOnTop")}: ${t(on ? "stateOn" : "stateOff")}`);
  }
  // Full screen visualizer controls
  $("fsCtl").addEventListener("click", e => {
    e.stopPropagation();
    const b = e.target.closest("button[data-fs]");
    if (!b) return;
    const a = b.dataset.fs;
    if (a === "pp") playPause(); else if (a === "next") doNext(); else if (a === "prev") doPrev(); else if (a === "exit") post("fs:0");
    else if (a === "mute") toggleMute();
    else if (a === "like") toggleLike();
    else if (a === "mode") toggleFxMenu();
  });
  $("fxMenu").addEventListener("click", e => {
    e.stopPropagation();
    const b = e.target.closest("button[data-fx]");
    if (b) { setFsViz(b.dataset.fx, false); toggleFxMenu(false); }
  });
  $("fsSeek").addEventListener("input", e => { S.fsSeeking = true; setFill(e.target); });
  $("fsSeek").addEventListener("change", e => { S.fsSeeking = false; seekFrac(+e.target.value / 1000); });
  $("fsVol").addEventListener("input", e => { S.volDragging = true; setVol(+e.target.value, true); });
  $("fsVol").addEventListener("change", () => { S.volDragging = false; });
  $("fsViz").addEventListener("wheel", e => { e.preventDefault(); setVol(curVol() + wheelVol(e), true); }, { passive: false });
  $("peaksSel").addEventListener("change", e => { S.peaks = e.target.value; store.set("peaks", S.peaks); });
  $("miniRestore").onclick = toggleMini;
  $("bar").addEventListener("mousedown", e => {
    if (!S.mini || e.button !== 0) return;
    if (e.target.closest("button, input, a, select, #titleBox")) return;   // the title is clicked for the marquee
    e.preventDefault();
    post("drag");
  });

  // Report the minimum window width that shows every control (the window cannot get narrower).
  // If the controls still do not fit (e.g. while the minimum is being applied), hide them by priority.
  const FIT_ORDER = ["balance", "likeBtn", "addBtn"];
  let lastMinW = 0;
  function fitCtrl() {
    const ctrl = $("ctrl");
    FIT_ORDER.forEach(id => $(id).classList.remove("fitHide"));
    if (S.mini || S.fs) return;
    const cw = ctrl.clientWidth;
    if (cw > 0) {
      // Measure with every optional button counted, so the minimum stays the same for songs, videos and no track
      const opt = ["avBtn", "likeBtn", "addBtn"].map(id => [$(id), $(id).hidden]);
      opt.forEach(([b]) => { b.hidden = false; });
      ctrl.style.width = "max-content";
      const need = ctrl.offsetWidth;
      ctrl.style.width = "";
      opt.forEach(([b, h]) => { b.hidden = h; });
      const minW = Math.ceil(window.innerWidth - cw + need + 8);
      if (minW !== lastMinW) { lastMinW = minW; post("minw:" + minW); }
    }
    for (const id of FIT_ORDER) {
      if (ctrl.scrollWidth <= ctrl.clientWidth + 1) break;
      $(id).classList.add("fitHide");
    }
  }

  function sendArt() {
    const a = $("art"), r = a.getBoundingClientRect();
    const rad = parseFloat(getComputedStyle(a).borderTopLeftRadius) || 0;   // the video gets the same corners as the artwork
    post(`art:${r.left.toFixed(1)},${r.top.toFixed(1)},${r.width.toFixed(1)},${r.height.toFixed(1)},${rad.toFixed(1)}`);
  }

  // ============================================================ Visualizer
  const VIZ_MODES = ["bars", "fine", "wave", "off"];
  const viz = { vals: [], peaks: [], pv: [], hold: [], t: 0, mode: "b", wave: null };
  // Full screen effects and which audio data each one requests from the bridge
  const FS_MODES = ["bars", "fine", "scope", "mirror", "radial", "area", "ripple", "led", "blackhole", "flow", "warp"];
  const DATA_OF = { bars: "bars", fine: "fine", wave: "wave", scope: "wave", mirror: "fine", radial: "fine", area: "fine", ripple: "bars", led: "bars", blackhole: "fine", flow: "bars", warp: "bars", off: "bars" };
  const MODE_NAME = { bars: "mBars", fine: "mFine", scope: "mScope", mirror: "mMirror", radial: "mRadial", area: "mArea", ripple: "mRipple", led: "mLed", blackhole: "mBlackhole", flow: "mFlow", warp: "mWarp" };
  const fsVizOn = () => S.fs && S.fsKind === "viz";
  const vizStyle = big => (big ? S.fsVizMode : S.vizMode);
  function syncVizData(force) {
    const m = DATA_OF[fsVizOn() ? S.fsVizMode : S.vizMode] || "bars";
    if (m !== S.vizData || force) { S.vizData = m; post("cmd:vizmode|" + m); viz.vals = []; viz.wave = null; }
  }
  function setFsViz(m, announce) {
    if (FS_MODES.indexOf(m) < 0) m = "bars";
    S.fsVizMode = m;
    store.set("fsVizMode", m);
    viz.rings = []; viz.parts = null; viz.stars = null; viz.hist = null;
    syncVizData();
    $("fsModeName").textContent = t(MODE_NAME[m]);
    renderFxMenu();
    if (announce) fsToast(t(MODE_NAME[m]));
  }
  function cycleFsViz(dir) {
    const i = FS_MODES.indexOf(S.fsVizMode);
    setFsViz(FS_MODES[(i + (dir || 1) + FS_MODES.length) % FS_MODES.length], true);
  }
  // Effects menu (opened from the control bar; stays open until an effect is chosen)
  function renderFxMenu() {
    const m = $("fxMenu");
    m.innerHTML = FS_MODES.map(k => `<button data-fx="${k}" class="${k === S.fsVizMode ? "on" : ""}">${esc(t(MODE_NAME[k]))}</button>`).join("") +
      `<div class="fxHint">${esc(t("fxHint"))}</div>`;
  }
  function toggleFxMenu(open) {
    S.fxOpen = open == null ? $("fxMenu").hidden : open;
    if (S.fxOpen) renderFxMenu();
    $("fxMenu").hidden = !S.fxOpen;
  }
  let fsToastT = 0;
  function fsToast(text) {
    const el = $("fsToast");
    el.textContent = text; el.hidden = false;
    el.style.animation = "none"; void el.offsetWidth; el.style.animation = "";
    clearTimeout(fsToastT); fsToastT = setTimeout(() => { el.hidden = true; }, 1400);
  }
  // Switch themes from the keyboard (T / Shift+T)
  function cycleSkin(dir) {
    if (!S.cfg) return;
    const ids = [""].concat((S.cfg.skins || []).map(x => x.id));
    const i = Math.max(0, ids.indexOf(S.cfg.skin || ""));
    const id = ids[(i + dir + ids.length) % ids.length];
    applySkin(id); post("set:skin=" + id);
    const sk = (S.cfg.skins || []).find(x => x.id === id);
    const name = t("skin").split(" (")[0] + ": " + (sk ? sk.name : t("skinDefault"));
    toast(name);
  }
  function updateViz() {
    const st = S.st;
    const fsViz = S.fs && S.fsKind === "viz";
    const on = !!(st && st.playing && document.visibilityState === "visible" &&
      (fsViz || artVizOn()));
    if (on !== S.vizSent) { S.vizSent = on; post("cmd:viz|" + (on ? 1 : 0)); if (!on) clearViz(); }
  }
  function clearCanvas(c) { const g = c.getContext("2d"); g.clearRect(0, 0, c.width, c.height); }
  function clearViz() {
    for (const c of [$("viz"), $("fsCanvas")]) c.getContext("2d").clearRect(0, 0, c.width, c.height);
    viz.vals = []; viz.peaks = []; viz.pv = []; viz.hold = []; viz.wave = null;
  }
  function cycleViz() {
    S.vizMode = VIZ_MODES[(VIZ_MODES.indexOf(S.vizMode) + 1) % VIZ_MODES.length];
    store.set("vizMode", S.vizMode);
    syncVizData();
    clearViz();
    updateViz();
    toast(t({ bars: "vizBars", fine: "vizFine", wave: "vizWave", off: "vizOff" }[S.vizMode]));
  }
  function vizColors() {
    const cs = getComputedStyle(document.documentElement);
    return [cs.getPropertyValue("--viz-a").trim() || "#40d6c4", cs.getPropertyValue("--viz-b").trim() || "#9b8cff", cs.getPropertyValue("--viz-c").trim() || "#f080c8"];
  }
  // The artwork visualizer depends only on the mode chosen by clicking
  function artVizOn() { return !S.pip && !S.mini && S.vizMode !== "off"; }
  function onVizData(body) {
    if (!S.vizSent) return;      // ignore late data (e.g. right after leaving full screen)
    const mode = body[0], hex = body.slice(1);
    const n = hex.length / 2 | 0;
    if (!n) return;
    const vals = new Array(n);
    for (let i = 0; i < n; i++) vals[i] = parseInt(hex.substr(i * 2, 2), 16) / 255;
    viz.mode = mode;
    if (mode === "w") viz.wave = vals;
    else {
      if (viz.peaks.length !== n) { viz.peaks = new Array(n).fill(0); viz.pv = new Array(n).fill(0); viz.hold = new Array(n).fill(0); }
      // Winamp-style peaks: they hold briefly, then fall with acceleration (slow / medium / fast)
      const now = performance.now(), dt = Math.min(0.1, viz.t ? (now - viz.t) / 1000 : 0);
      viz.t = now;
      const G = { vslow: 0.35, slow: 0.9, medium: 2.4, fast: 6, vfast: 14 }[S.peaks] || 2.4;   // fall acceleration (height units/s²)
      for (let i = 0; i < n; i++) {
        if (vals[i] >= viz.peaks[i]) { viz.peaks[i] = vals[i]; viz.pv[i] = 0; viz.hold[i] = now + 200; }
        else if (now > viz.hold[i]) { viz.pv[i] += G * dt; viz.peaks[i] = Math.max(vals[i], viz.peaks[i] - viz.pv[i] * dt); }
      }
      viz.vals = vals;
    }
    if (artVizOn() && !(S.fs && S.fsKind === "viz")) drawVizOn($("viz"), false);
    else clearCanvas($("viz"));
    if (S.fs && S.fsKind === "viz") drawVizOn($("fsCanvas"), true);
  }
  function drawVizOn(c, big) {
    const g = c.getContext("2d"), W = c.width, H = c.height;
    g.clearRect(0, 0, W, H);
    const style = vizStyle(big);
    const dpr = big ? (window.devicePixelRatio || 1) : 1;
    const [ca, cb, cc] = vizColors();
    const grad = g.createLinearGradient(0, H, 0, big ? H * 0.35 : 0);
    grad.addColorStop(0, ca); grad.addColorStop(0.55, cb); grad.addColorStop(1, cc);

    if (big && style === "scope") {
      const now = performance.now(), dt = Math.min(0.05, viz.ft ? (now - viz.ft) / 1000 : 0.016);
      viz.ft = now;
      FX.scope(g, W, H, [], 0, dt, now, dpr, [ca, cb, cc], viz.wave);
      return;
    }
    if (style === "wave") {
      if (!viz.wave) return;
      const w = viz.wave, n = w.length;
      g.lineWidth = big ? 3 * dpr : 2;
      g.strokeStyle = grad; g.lineJoin = "round"; g.lineCap = "round";
      if (big) { g.shadowColor = cb; g.shadowBlur = 18; }
      const mid = big ? H * 0.68 : H / 2, amp = big ? H * 0.28 : H * 0.48;
      g.beginPath();
      for (let i = 0; i < n; i++) {
        const x = i / (n - 1) * W, y = mid + (w[i] - 0.5) * 2 * amp;
        if (i) g.lineTo(x, y); else g.moveTo(x, y);
      }
      g.stroke();
      g.shadowBlur = 0;
      return;
    }
    const vals = viz.vals, n = vals.length;
    if (!n) return;
    const bass = vals.slice(0, Math.max(2, n / 6 | 0)).reduce((x, y) => x + y, 0) / Math.max(2, n / 6 | 0);

    if (style === "radial") {
      // Mirrored circular spectrum that "breathes" with the bass
      const cx = W / 2, cy = H * 0.56, base = Math.min(W, H);
      const R = base * 0.15 * (1 + bass * 0.12), L = base * 0.24;
      const spokes = n * 2, lw = Math.max(1.5 * dpr, (2 * Math.PI * R / spokes) * 0.55);
      const rg = g.createRadialGradient(cx, cy, R, cx, cy, R + L);
      rg.addColorStop(0, ca); rg.addColorStop(0.5, cb); rg.addColorStop(1, cc);
      g.strokeStyle = rg; g.lineWidth = lw; g.lineCap = "round";
      g.shadowColor = cb; g.shadowBlur = 14 * dpr;
      g.beginPath();
      for (let k = 0; k < spokes; k++) {
        const i = k < n ? k : spokes - 1 - k;
        const ang = -Math.PI / 2 + k / spokes * Math.PI * 2, len = 2 * dpr + vals[i] * L;
        const co = Math.cos(ang), si = Math.sin(ang);
        g.moveTo(cx + co * R, cy + si * R); g.lineTo(cx + co * (R + len), cy + si * (R + len));
      }
      g.stroke();
      g.shadowBlur = 0;
      g.globalAlpha = 0.5; g.lineWidth = 2 * dpr; g.strokeStyle = cb;
      g.beginPath(); g.arc(cx, cy, R - 6 * dpr, 0, Math.PI * 2); g.stroke();
      g.globalAlpha = 1;
      return;
    }

    if (style === "ripple") {
      // Rings born on each bass hit that expand outwards
      const now = performance.now(), cx = W / 2, cy = H * 0.56, base = Math.min(W, H);
      viz.rings = viz.rings || [];
      viz.bassAvg = viz.bassAvg == null ? bass : viz.bassAvg * 0.92 + bass * 0.08;
      if (bass > 0.3 && bass > viz.bassAvg * 1.18 && now - (viz.lastRing || 0) > 170) { viz.rings.push({ t: now, a: Math.min(1, bass * 1.3) }); viz.lastRing = now; }
      viz.rings = viz.rings.filter(r => now - r.t < 1800);
      const R0 = base * 0.06 * (1 + bass * 0.9);
      const core = g.createRadialGradient(cx, cy, 0, cx, cy, R0 * 2.2);
      core.addColorStop(0, cc); core.addColorStop(0.45, cb); core.addColorStop(1, "transparent");
      g.globalAlpha = 0.85; g.fillStyle = core; g.beginPath(); g.arc(cx, cy, R0 * 2.2, 0, Math.PI * 2); g.fill();
      for (const r of viz.rings) {
        const age = (now - r.t) / 1800;
        g.globalAlpha = (1 - age) * r.a;
        g.strokeStyle = age < 0.4 ? cc : cb;
        g.lineWidth = (1 + 5 * (1 - age)) * dpr;
        g.beginPath(); g.arc(cx, cy, R0 + age * base * 0.55, 0, Math.PI * 2); g.stroke();
      }
      g.globalAlpha = 1;
      return;
    }

    if (big && FX[style]) {
      const now = performance.now(), dt = Math.min(0.05, viz.ft ? (now - viz.ft) / 1000 : 0.016);
      viz.ft = now;
      FX[style](g, W, H, vals, bass, dt, now, dpr, [ca, cb, cc]);
      return;
    }

    const top = big ? H * 0.42 : 0;            // in full screen the spectrum uses the lower half
    const hMax = H - top;

    if (style === "area") {
      // Smooth filled landscape with a glowing top line
      const pts = [];
      for (let i = 0; i < n; i++) pts.push([i / (n - 1) * W, H - Math.max(1, vals[i] * hMax * 0.95)]);
      const path = () => {
        g.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < n - 1; i++) { const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2; g.quadraticCurveTo(pts[i][0], pts[i][1], mx, my); }
        g.lineTo(pts[n - 1][0], pts[n - 1][1]);
      };
      g.beginPath(); path(); g.lineTo(W, H); g.lineTo(0, H); g.closePath();
      g.globalAlpha = 0.55; g.fillStyle = grad; g.fill();
      g.globalAlpha = 1; g.beginPath(); path();
      g.strokeStyle = cc; g.lineWidth = (big ? 2.5 : 1.5) * dpr; g.shadowColor = cc; g.shadowBlur = big ? 12 * dpr : 0; g.stroke();
      g.shadowBlur = 0;
      return;
    }

    const fine = style === "fine" || style === "mirror";
    const gap = fine ? Math.max(1, W / n * 0.35) : Math.max(1, W / n * 0.12);
    const bw = W / n;

    if (style === "mirror") {
      // Bars mirrored around a center line
      const cy = big ? H * 0.66 : H / 2, hh = big ? H * 0.3 : H / 2;
      const mg = g.createLinearGradient(0, cy - hh, 0, cy + hh);
      mg.addColorStop(0, cc); mg.addColorStop(0.35, cb); mg.addColorStop(0.5, ca); mg.addColorStop(0.65, cb); mg.addColorStop(1, cc);
      g.fillStyle = mg; g.globalAlpha = 0.9;
      for (let i = 0; i < n; i++) { const h = Math.max(1, vals[i] * hh); g.fillRect(i * bw + gap / 2, cy - h, bw - gap, h * 2); }
      g.globalAlpha = 1;
      if (S.peaks === "off") return;
      g.fillStyle = cc;
      const ph = big ? 2 * dpr : 1;
      for (let i = 0; i < n; i++) { const p = viz.peaks[i] * hh; g.fillRect(i * bw + gap / 2, cy - p - ph, bw - gap, ph); g.fillRect(i * bw + gap / 2, cy + p, bw - gap, ph); }
      return;
    }

    g.globalAlpha = big ? 0.9 : 0.85;
    g.fillStyle = grad;
    for (let i = 0; i < n; i++) {
      const h = Math.max(1, vals[i] * hMax);
      g.fillRect(i * bw + gap / 2, H - h, bw - gap, h);
    }
    g.globalAlpha = 1;
    if (S.peaks === "off") return;
    g.fillStyle = cc;
    const ph = big ? 3 : (fine ? 1 : 2);
    for (let i = 0; i < n; i++) g.fillRect(i * bw + gap / 2, H - viz.peaks[i] * hMax - ph, bw - gap, ph);
  }
  // ---- Full screen effects with their own animation (particles, stars...)
  const rnd = (a, b) => a + Math.random() * (b - a);
  const FX = {
    // LED equalizer like a hi-fi system: columns of segments that light up
    led(g, W, H, vals, bass, dt, now, dpr, [ca, cb, cc]) {
      const n = vals.length, segs = 22;
      const x0 = W * 0.1, x1 = W * 0.9, yb = H * 0.86, ht = H * 0.5;
      const cw = (x1 - x0) / n, sh = ht / segs, gx = cw * 0.18, gy = sh * 0.28;
      for (let i = 0; i < n; i++) {
        const lit = Math.round(vals[i] * segs), pk = Math.min(segs - 1, Math.round(viz.peaks[i] * segs));
        for (let k = 0; k < segs; k++) {
          const f = k / (segs - 1);
          const col = f < 0.55 ? ca : f < 0.82 ? cb : cc;
          const on = k < lit || (S.peaks !== "off" && k === pk && pk > 0);
          g.globalAlpha = on ? 1 : 0.07;
          g.fillStyle = col;
          if (on) { g.shadowColor = col; g.shadowBlur = 8 * dpr; } else g.shadowBlur = 0;
          g.fillRect(x0 + i * cw + gx / 2, yb - (k + 1) * sh + gy / 2, cw - gx, sh - gy);
        }
      }
      g.shadowBlur = 0; g.globalAlpha = 1;
    },

    // Black hole: an accretion disk that spins and glows with the music around a dark event horizon
    blackhole(g, W, H, vals, bass, dt, now, dpr, [ca, cb, cc]) {
      const n = vals.length, cx = W / 2, cy = H * 0.55, base = Math.min(W, H);
      const Rh = base * 0.11 * (1 + bass * 0.08), Rmax = base * 0.46, tilt = 0.36;
      if (!viz.parts) {
        viz.parts = [];
        for (let i = 0; i < 700; i++) viz.parts.push({ a: rnd(0, Math.PI * 2), r: rnd(Rh * 1.3, Rmax), s: rnd(0.6, 1.4), z: rnd(1, 2.6) * dpr, b: i % n });
      }
      const energy = vals.reduce((x, y) => x + y, 0) / n;
      // halo
      const halo = g.createRadialGradient(cx, cy, Rh * 0.8, cx, cy, Rh * 3.2);
      halo.addColorStop(0, cc); halo.addColorStop(0.25, cb); halo.addColorStop(1, "transparent");
      g.globalAlpha = 0.25 + energy * 0.5; g.fillStyle = halo; g.beginPath(); g.arc(cx, cy, Rh * 3.2, 0, Math.PI * 2); g.fill();
      g.globalCompositeOperation = "lighter";
      const drawParts = front => {
        for (const p of viz.parts) {
          const sn = Math.sin(p.a);
          if ((sn > 0) !== front) continue;
          const v = vals[p.b % n], r = p.r * (1 + v * 0.08);
          const x = cx + Math.cos(p.a) * r, y = cy + sn * r * tilt;
          const heat = 1 - (p.r - Rh) / (Rmax - Rh);
          g.globalAlpha = Math.min(1, 0.25 + heat * 0.6 + v * 0.5);
          g.fillStyle = heat > 0.66 ? cc : heat > 0.33 ? cb : ca;
          g.fillRect(x, y, p.z * (1 + v), p.z * (1 + v));
        }
      };
      for (const p of viz.parts) {
        p.a += dt * p.s * (0.6 + energy * 2.2) * Math.pow(Rmax / p.r, 1.2) * 0.35;
        p.r -= dt * (6 + energy * 40) * dpr;
        if (p.r < Rh * 1.05) { p.r = rnd(Rmax * 0.7, Rmax); p.a = rnd(0, Math.PI * 2); }
      }
      drawParts(false);
      g.globalCompositeOperation = "source-over";
      // event horizon: black disk with a ring of light (photon ring)
      g.globalAlpha = 1; g.fillStyle = "#000";
      g.beginPath(); g.arc(cx, cy, Rh, 0, Math.PI * 2); g.fill();
      g.strokeStyle = cc; g.lineWidth = (1.5 + bass * 3) * dpr; g.shadowColor = cc; g.shadowBlur = 18 * dpr;
      g.beginPath(); g.arc(cx, cy, Rh * 1.04, 0, Math.PI * 2); g.stroke();
      g.shadowBlur = 0;
      g.globalCompositeOperation = "lighter";
      drawParts(true);
      g.globalCompositeOperation = "source-over"; g.globalAlpha = 1;
    },

    // Oscilloscope: phosphor trace with persistence over a graticule
    scope(g, W, H, vals, bass, dt, now, dpr, [ca, cb, cc], wave) {
      if (!wave) return;
      const x0 = W * 0.08, x1 = W * 0.92, y0 = H * 0.3, y1 = H * 0.86, cy = (y0 + y1) / 2, amp = (y1 - y0) * 0.46;
      // 10 × 8 graticule
      g.strokeStyle = cb; g.globalAlpha = 0.12; g.lineWidth = 1 * dpr;
      g.beginPath();
      for (let i = 0; i <= 10; i++) { const x = x0 + (x1 - x0) * i / 10; g.moveTo(x, y0); g.lineTo(x, y1); }
      for (let j = 0; j <= 8; j++) { const y = y0 + (y1 - y0) * j / 8; g.moveTo(x0, y); g.lineTo(x1, y); }
      g.stroke();
      g.globalAlpha = 0.28; g.beginPath(); g.moveTo(x0, cy); g.lineTo(x1, cy); g.moveTo((x0 + x1) / 2, y0); g.lineTo((x0 + x1) / 2, y1); g.stroke();
      // persistence: the last traces fade out
      viz.hist = viz.hist || [];
      viz.hist.push(wave.slice());
      if (viz.hist.length > 6) viz.hist.shift();
      g.lineJoin = "round"; g.lineCap = "round";
      viz.hist.forEach((w, k) => {
        const last = k === viz.hist.length - 1, n = w.length;
        g.globalAlpha = last ? 1 : 0.08 + k * 0.05;
        g.strokeStyle = last ? cc : ca;
        g.lineWidth = (last ? 2.2 : 1.4) * dpr;
        g.shadowColor = cc; g.shadowBlur = last ? 16 * dpr : 0;
        g.beginPath();
        for (let i = 0; i < n; i++) { const x = x0 + (x1 - x0) * i / (n - 1), y = cy + (w[i] - 0.5) * 2 * amp; if (i) g.lineTo(x, y); else g.moveTo(x, y); }
        g.stroke();
      });
      g.shadowBlur = 0; g.globalAlpha = 1;
    },

    // Particle flow: streams moving through a field that the music stirs
    flow(g, W, H, vals, bass, dt, now, dpr, [ca, cb, cc]) {
      const n = vals.length, energy = vals.reduce((x, y) => x + y, 0) / n;
      if (!viz.parts) { viz.parts = []; for (let i = 0; i < 900; i++) viz.parts.push({ x: rnd(0, W), y: rnd(0, H), px: 0, py: 0, b: i % n, life: rnd(0, 4) }); }
      const tt = now / 1000, f = 0.0022 / dpr, speed = (40 + energy * 520 + bass * 260) * dpr;
      const cols = [ca, cb, cc];
      g.globalCompositeOperation = "lighter"; g.lineCap = "round";
      for (const p of viz.parts) {
        p.px = p.x; p.py = p.y;
        const ang = Math.sin(p.x * f + tt * 0.35) * 2.2 + Math.cos(p.y * f * 1.3 - tt * 0.27) * 2.2 + bass * 2.5;
        const v = vals[p.b];
        p.x += Math.cos(ang) * speed * (0.4 + v) * dt;
        p.y += Math.sin(ang) * speed * (0.4 + v) * dt;
        p.life -= dt;
        if (p.life <= 0 || p.x < 0 || p.x > W || p.y < 0 || p.y > H) { p.x = rnd(0, W); p.y = rnd(0, H); p.px = p.x; p.py = p.y; p.life = rnd(2, 5); continue; }
        g.globalAlpha = Math.min(1, 0.25 + v * 0.9);
        g.strokeStyle = cols[p.b % 3];
        g.lineWidth = (1 + v * 2.5) * dpr;
        g.beginPath(); g.moveTo(p.px, p.py); g.lineTo(p.x, p.y); g.stroke();
      }
      g.globalCompositeOperation = "source-over"; g.globalAlpha = 1;
    },

    // Interstellar: light-speed travel; the music speeds up the stars
    warp(g, W, H, vals, bass, dt, now, dpr, [ca, cb, cc]) {
      const cx = W / 2, cy = H * 0.5, n = vals.length;
      const energy = vals.reduce((x, y) => x + y, 0) / n;
      if (!viz.stars) { viz.stars = []; for (let i = 0; i < 520; i++) viz.stars.push({ x: rnd(-1, 1), y: rnd(-1, 1), z: rnd(0.05, 1), c: i % 3 }); }
      const neb = g.createRadialGradient(cx, cy, 0, cx, cy, Math.max(W, H) * 0.5);
      neb.addColorStop(0, cb); neb.addColorStop(1, "transparent");
      g.globalAlpha = 0.08 + bass * 0.22; g.fillStyle = neb; g.fillRect(0, 0, W, H);
      const speed = 0.12 + energy * 1.6 + bass * 0.8;
      const cols = [ca, cb, cc], k = Math.min(W, H) * 0.9;
      g.lineCap = "round";
      for (const st of viz.stars) {
        const pz = st.z;
        st.z -= speed * dt;
        if (st.z <= 0.02) { st.x = rnd(-1, 1); st.y = rnd(-1, 1); st.z = 1; continue; }
        const x0 = cx + st.x / pz * k * 0.5, y0 = cy + st.y / pz * k * 0.5;
        const x1 = cx + st.x / st.z * k * 0.5, y1 = cy + st.y / st.z * k * 0.5;
        if (x1 < 0 || x1 > W || y1 < 0 || y1 > H) { st.x = rnd(-1, 1); st.y = rnd(-1, 1); st.z = 1; continue; }
        g.globalAlpha = Math.min(1, (1 - st.z) * 1.4);
        g.strokeStyle = cols[st.c];
        g.lineWidth = (1 - st.z) * 3 * dpr + 0.5;
        g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
      }
      g.globalAlpha = 1;
    }
  };

  function sizeFsCanvas() {
    const c = $("fsCanvas"), dpr = window.devicePixelRatio || 1;
    c.width = Math.round(innerWidth * dpr); c.height = Math.round(innerHeight * dpr);
  }
  function renderFsViz() {
    const on = S.fs && S.fsKind === "viz";
    $("fsViz").hidden = !on;
    if (!on && S.fxOpen) toggleFxMenu(false);
    if (FS_MODES.indexOf(S.fsVizMode) < 0) S.fsVizMode = S.fsVizMode === "wave" ? "scope" : "bars";   // effect that no longer exists (wave → oscilloscope, volcano → bars)
    post("cmd:vizfast|" + (on ? 1 : 0));
    syncVizData();
    $("fsModeName").textContent = t(MODE_NAME[S.fsVizMode] || "mBars");
    if (!on) return;
    fsIdleLater();
    sizeFsCanvas();
    renderFsInfo();
  }
  // Song shown in the full screen visualizer (also refreshed when the song changes while it is open)
  function renderFsInfo() {
    if (!(S.fs && S.fsKind === "viz")) return;
    const d = disp(), has = !!(d && d.hasTrack);
    $("fsTitle").textContent = has ? d.title : "";
    const album = d && d.album ? d.album + (d.year ? ` (${d.year})` : "") : "";   // same as in the bar
    $("fsSub").textContent = has ? [d.artist, album].filter(Boolean).join(" - ") : "";
    const art = d && d.art ? d.art : "img/michiamp.png";
    if ($("fsArt").getAttribute("src") !== art) $("fsArt").src = art;
    const like = S.st && S.st.like;
    $("fsLike").hidden = !(has && like != null && S.st.loggedIn !== false);
    $("fsLikeUse").setAttribute("href", like === "LIKE" ? "#i-like" : "#i-like-o");
    $("fsLike").classList.toggle("on", like === "LIKE");
  }

  // ============================================================ Modes / panels
  const PANES = { queue: "queuePanel", search: "searchPanel", lyrics: "lyricsPanel", eq: "eqPanel", settings: "settingsPanel", help: "helpPanel" };

  function setMode(m) {
    if (m === S.mode) m = "compact";   // pressing the active button goes back to the bar only
    S.mode = m;
    hideMenubar();
    renderMode();
    post("mode:" + m);
    updatePip();
  }

  function renderMode() {
    document.querySelectorAll(".tb[data-mode]").forEach(b => b.classList.toggle("on", b.dataset.mode === S.mode));
    for (const k in PANES) $(PANES[k]).hidden = S.mode !== k;
    if (S.mode === "lyrics") ensureLyrics();
    if (S.mode === "queue") { if (S.qTab === "queue" && !S.local) post("cmd:queue"); renderQueuePanel(); }
    if (S.mode === "search") {
      if (!S.nav.length) setTimeout(() => $("searchInput").focus(), 30);
      if (!S.search.data) loadLibrary();
      renderSearch();
    }
    if (S.mode === "eq") requestAnimationFrame(() => {
      drawCurve();
      // ideal height: the window adapts and snaps to it while resizing
      post("ideal:" + Math.ceil($("bar").offsetHeight + $("eqPanel").scrollHeight + 2));
    });
    if (S.mode === "help") renderHelp();
    if (S.mode === "settings") { post("skins"); renderAccount(); }
  }

  // ============================================================ Tracks (for local lists)
  function trackFromState(d) {
    return d && d.videoId ? { v: d.videoId, title: d.title || "", artist: d.artist || "", thumb: d.art || "", dur: d.dur ? fmt(d.dur) : "" } : null;
  }
  function trackFromItem(it, fallbackThumb, fallbackArtist) {
    return it && it.t && it.t.v ? { v: it.t.v, title: it.title, artist: it.sub || it.pageArtist || fallbackArtist || "", thumb: it.thumb || it.pageThumb || fallbackThumb || "", dur: it.dur || "" } : null;
  }

  // ============================================================ Local lists
  function saveLists() { post("lists:" + JSON.stringify(S.lists)); }
  function findList(id) { return S.lists.find(l => l.id === id); }

  function addTracks(list, tracks) {
    let n = 0, dup = 0;
    for (const tr of tracks) {
      if (!tr || !tr.v) continue;
      if (list.items.some(x => x.v === tr.v)) { dup++; continue; }
      list.items.push(tr); n++;
    }
    saveLists();
    if (n === 1) toast(tf("added", list.name));
    else if (n > 1) toast(tf("addedN", list.name, n));
    else if (dup) toast(tf("already", list.name));
    if (S.mode === "queue") renderQueuePanel();
  }

  async function newList(tracks, name) {
    const nm = await ask(t("newListName"), name || "", true);
    if (!nm) return null;
    const list = { id: uid(), name: nm.slice(0, 80), items: [] };
    S.lists.push(list);
    if (tracks && tracks.length) addTracks(list, tracks); else saveLists();
    if (S.mode === "queue") renderQueuePanel();
    return list;
  }

  /** "Add to..." menu with the local lists (new list at the top). */
  // "1 song" / "%n songs"
  function songCount(n) { return n === 1 ? t("nSong1") : tf("nSongs", "", n); }

  function addMenu(anchor, tracks, suggestedName) {
    tracks = (tracks || []).filter(Boolean);
    if (!tracks.length) { toast(t("nothingToAdd")); return; }
    const items = [
      { label: tracks.length > 1 ? tf("addN", "", tracks.length) : t("addToList"), flags: "h" },
      { id: "__new", label: "＋  " + t("newList") },   // local lists only live on this PC (see localNote)
    ];
    if (S.lists.length) items.push({ flags: "s", label: "-" });
    S.lists.forEach(l => items.push({ id: l.id, label: `${l.name}   (${l.items.length})` }));
    nativeMenu(anchor, items, k => {
      if (k === "__new") newList(tracks, suggestedName);
      else { const l = findList(k); if (l) addTracks(l, tracks); }
    });
  }

  // ---- local list playback (Michiamp decides the next song)
  function saveLocal() { store.set("local", S.local); }
  function localItem() {
    const l = S.local && findList(S.local.id);
    return l && l.items[S.local.order[S.local.pos]];
  }
  function buildOrder(n, first) {
    const order = Array.from({ length: n }, (_, i) => i);
    if (S.localOpts.shuffle) {
      for (let i = n - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
      if (first != null) { const k = order.indexOf(first); order.splice(k, 1); order.unshift(first); }
    }
    return order;
  }
  function localStart(id, start) {
    const l = findList(id);
    if (!l || !l.items.length) return;
    start = start || 0;
    const order = buildOrder(l.items.length, start);
    S.local = { id, order, pos: S.localOpts.shuffle ? 0 : start };
    post("cmd:local|1");
    playLocalCurrent();
  }
  function playLocalCurrent() {
    const it = localItem();
    if (!it) { localStop(); return; }
    S.localAt = performance.now();
    S.videoHidden = false;
    post("cmd:play|" + JSON.stringify({ v: it.v, l: "" }));
    saveLocal();
    renderMeta();
    if (S.mode === "queue") renderQueuePanel();
  }
  function localNext(auto) {
    if (!S.local) return;
    const n = S.local.order.length;
    if (auto && S.localOpts.repeat === "ONE") { playLocalCurrent(); return; }
    if (S.local.pos + 1 >= n) {
      if (S.localOpts.repeat !== "ALL" && auto) { saveLocal(); return; }
      S.local.order = buildOrder(n);
      S.local.pos = 0;
    } else S.local.pos++;
    playLocalCurrent();
  }
  function localPrev() {
    if (!S.local) return;
    if (currentTime() > 3) { post("cmd:seek|0"); return; }
    S.local.pos = Math.max(0, S.local.pos - 1);
    playLocalCurrent();
  }
  function localStop() {
    if (!S.local) return;
    S.local = null;
    post("cmd:local|0");
    saveLocal();
    renderMeta();
    if (S.mode === "queue") renderQueuePanel();
  }

  // ---- playback actions (shared)
  function doNext() { if (S.local) localNext(false); else post("cmd:next"); }
  function doPrev() { if (S.local) localPrev(); else post("cmd:prev"); }
  function playTarget(tg, label) {
    if (!tg || (!tg.v && !tg.l)) return;
    localStop();
    post("cmd:play|" + JSON.stringify({ v: tg.v || "", l: tg.l || "" }));
    if (label) toast("▶ " + label);
  }

  // ============================================================ Queue / My lists panel
  function renderQueuePanel() {
    document.querySelectorAll(".tab").forEach(b => b.classList.toggle("on", b.dataset.tab === S.qTab));
    $("queueView").hidden = S.qTab !== "queue";
    $("listsView").hidden = S.qTab !== "lists";
    if (S.qTab === "queue") renderQueue(); else renderLists();
  }

  function renderQueue() {
    const ol = $("queueList");
    if (S.local) {
      const l = findList(S.local.id);
      $("queueInfo").textContent = tf("localQueue", l ? l.name : "");
      $("queueSave").hidden = true;
      $("queueEmpty").hidden = true;
      if (!l) { ol.innerHTML = ""; return; }
      ol.innerHTML = S.local.order.map((idx, p) => {
        const it = l.items[idx];
        return `<li class="item${p === S.local.pos ? " sel" : ""}" data-p="${p}">
          <span class="n">${p + 1}</span>${img(it.thumb)}
          <span class="tx"><div class="t">${esc(it.title)}</div><div class="s">${esc(it.artist)}</div></span>
          <span class="d">${esc(it.dur)}</span></li>`;
      }).join("");
    } else {
      $("queueInfo").textContent = t("ytQueue");
      $("queueSave").hidden = false;
      const items = S.queue.items;
      $("queueEmpty").hidden = !(items && items.length === 0);
      if (!items) { ol.innerHTML = `<li class="state">${esc(t("loadingShort"))}</li>`; return; }
      ol.innerHTML = items.map(it => `
        <li class="item${it.sel ? " sel" : ""}" data-i="${it.i}">
          <span class="n">${it.i + 1}</span>${img(it.thumb)}
          <span class="tx"><div class="t">${esc(it.title)}</div><div class="s">${esc(it.artist)}</div></span>
          <span class="d">${esc(it.dur)}</span></li>`).join("");
    }
    const sel = ol.querySelector(".sel");
    if (sel) sel.scrollIntoView({ block: "nearest" });
  }

  function listCover(l) {
    const th = l.items.find(x => x.thumb);
    return `<span class="cover">${th ? `<img src="${esc(th.thumb)}" alt="">` : svg("i-queue")}</span>`;
  }

  function renderLists() {
    const box = $("listsView");
    const open = S.openList && findList(S.openList);
    if (!open) {
      S.openList = null;
      box.innerHTML = `<div class="paneHead"><span class="withIcon">${svg("i-pc")}${esc(t("myLists"))}</span><button class="link" data-a="new">${esc(t("newListBtn"))}</button></div>` +
        `<div class="localNote">${esc(t("localNote"))}</div>` +
        (S.lists.length ? S.lists.map(l => `
          <div class="listRow${S.local && S.local.id === l.id ? " playing" : ""}" data-l="${esc(l.id)}">
            ${listCover(l)}
            <span class="tx"><div class="t">${esc(l.name)}</div><div class="s">${esc(songCount(l.items.length))}</div></span>
            <span class="acts"><button class="cb sm" data-a="playList" title="${esc(t("play"))}">${svg("i-play")}</button></span>
          </div>`).join("") : `<div class="state">${esc(t("listsEmpty"))}</div>`);
      return;
    }
    const playingThis = S.local && S.local.id === open.id;
    const curIdx = playingThis ? S.local.order[S.local.pos] : -1;
    box.innerHTML = `
      <div class="listHead">
        <button class="cb sm" data-a="closeList" title="${esc(t("back"))}">${svg("i-back")}</button>
        <span class="name">${esc(open.name)}</span>
        <button class="btn" data-a="playList">${svg("i-play")}${esc(t("play"))}</button>
        <button class="cb sm" data-a="rename" title="${esc(t("rename"))}">${svg("i-edit")}</button>
        <button class="cb sm" data-a="delete" title="${esc(t("del"))}">${svg("i-trash")}</button>
      </div>` +
      (open.items.length ? `<ol class="list">` + open.items.map((it, i) => `
        <li class="item${i === curIdx ? " sel" : ""}" data-i="${i}">
          <span class="n">${i + 1}</span>${img(it.thumb)}
          <span class="tx"><div class="t">${esc(it.title)}</div><div class="s">${esc(it.artist)}</div></span>
          <span class="acts">
            <button class="act" data-a="up" title="${esc(t("moveUp"))}">${svg("i-up")}</button>
            <button class="act" data-a="down" title="${esc(t("moveDown"))}">${svg("i-down")}</button>
            <button class="act" data-a="remove" title="${esc(t("remove"))}">${svg("i-x")}</button>
            <span class="d">${esc(it.dur)}</span>
          </span></li>`).join("") + `</ol>` : `<div class="state">${esc(t("listEmpty"))}</div>`);
  }

  $("listsView").addEventListener("click", async e => {
    const a = e.target.closest("[data-a]"), row = e.target.closest("[data-l]"), li = e.target.closest(".item");
    const act = a && a.dataset.a;
    const open = S.openList && findList(S.openList);
    if (act === "new") { const l = await newList([]); if (l) { S.openList = l.id; renderLists(); } return; }
    if (row && !open) {
      if (act === "playList") localStart(row.dataset.l, 0);
      else { S.openList = row.dataset.l; renderLists(); $("panel").scrollTop = 0; }
      return;
    }
    if (!open) return;
    if (act === "closeList") { S.openList = null; renderLists(); return; }
    if (act === "playList") { localStart(open.id, 0); return; }
    if (act === "rename") {
      const nm = await ask(t("rename"), open.name, true);
      if (nm) { open.name = nm.slice(0, 80); saveLists(); renderLists(); }
      return;
    }
    if (act === "delete") {
      if (await ask(tf("deleteConfirm", open.name), "", false)) {
        if (S.local && S.local.id === open.id) localStop();
        S.lists = S.lists.filter(l => l !== open); S.openList = null; saveLists(); renderLists();
      }
      return;
    }
    if (!li) return;
    const i = +li.dataset.i;
    if (act === "remove" || act === "up" || act === "down") {
      const playingThis = S.local && S.local.id === open.id;
      const cur = playingThis ? open.items[S.local.order[S.local.pos]] : null;
      if (act === "remove") open.items.splice(i, 1);
      else {
        const j = act === "up" ? i - 1 : i + 1;
        if (j < 0 || j >= open.items.length) return;
        [open.items[i], open.items[j]] = [open.items[j], open.items[i]];
      }
      if (playingThis) {   // rebuild the order keeping the current song
        const ci = cur ? open.items.indexOf(cur) : -1;
        if (ci < 0) localStop();
        else { S.local.order = buildOrder(open.items.length, ci); S.local.pos = S.localOpts.shuffle ? 0 : ci; saveLocal(); }
      }
      saveLists(); renderLists();
      return;
    }
    localStart(open.id, i);
  });

  $("queueList").addEventListener("click", e => {
    const li = e.target.closest(".item");
    if (!li) return;
    if (S.local && li.dataset.p != null) { S.local.pos = +li.dataset.p; playLocalCurrent(); }
    else if (li.dataset.i != null) post("cmd:playIndex|" + li.dataset.i);
  });
  $("queueRefresh").onclick = () => { if (!S.local) post("cmd:queue"); renderQueue(); };
  $("queueSave").onclick = () => { toast(t("queueSaving")); post("cmd:queueData"); };
  document.querySelectorAll(".tab").forEach(b => { b.onclick = () => { S.qTab = b.dataset.tab; if (S.qTab === "queue" && !S.local) post("cmd:queue"); renderQueuePanel(); }; });

  async function onQueueData(d) {
    if (!d || d.error || !d.items || !d.items.length) { toast(t("searchError")); return; }
    const st = disp();
    const l = await newList(d.items, st && st.hasTrack ? st.title : "");
    if (l) { S.qTab = "lists"; S.openList = l.id; renderQueuePanel(); }
  }

  // ============================================================ Search and pages
  let resultIndex = [];
  function addIdx(it, extra) { resultIndex.push(Object.assign({}, it, extra || {})); return resultIndex.length - 1; }

  function rowHtml(it, extra) {
    const k = addIdx(it, extra);
    const canAdd = it.t && it.t.v;
    const playing = !!(it.t && it.t.v && S.st && it.t.v === S.st.videoId);
    return `<li class="item${playing ? " playing" : ""}" data-k="${k}">
      <span class="n"><span class="num">${esc(it.n || "")}</span>${svg("i-play")}${svg("i-vol")}</span>${img(it.thumb || (extra && extra.pageThumb))}
      <span class="tx"><div class="t">${esc(it.title)}</div><div class="s">${esc(it.sub)}</div></span>
      <span class="acts">${canAdd ? `<button class="act" data-a="add" title="${esc(t("addToList"))}">${svg("i-add")}</button>` : ""}<span class="d">${esc(it.dur || "")}</span></span></li>`;
  }
  function cardHtml(it) {
    const k = addIdx(it);
    return `<div class="card" data-k="${k}">${img(it.thumb)}<div class="t">${esc(it.title)}</div><div class="s">${esc(it.sub)}</div></div>`;
  }
  // Numbers only when the items have them (album, playlist); thumbnails only when they differ (not on album pages)
  function listClass(items) {
    const thumbs = new Set(items.map(it => it.thumb || ""));
    return "list" + (items.some(it => it.n) ? "" : " noNum") + (thumbs.size === 1 && items.length > 1 ? " noThumb" : "");
  }
  // Highlight the song that is playing in the lists on screen (without rebuilding them)
  function markPlaying() {
    const v = S.st && S.st.videoId;
    document.querySelectorAll("#searchResults .item[data-k]").forEach(li => {
      const it = resultIndex[+li.dataset.k];
      li.classList.toggle("playing", !!(it && it.t && it.t.v && it.t.v === v));
    });
  }
  function sectionsHtml(secs, pageThumb, pageArtist) {
    return secs.map(s => {
      const head = s.title ? `<div class="secTitle">${esc(s.title)}</div>` : "";
      if (s.cards) return head + `<div class="cards">${s.items.map(cardHtml).join("")}</div>`;
      const more = s.more ? `<button class="link moreLink" data-more="${esc(s.more)}">${esc(t("seeAll"))}</button>` : "";
      return head + `<ol class="${listClass(s.items)}">${s.items.map(it => rowHtml(it, { pageThumb, pageArtist })).join("")}</ol>` + more;
    }).join("");
  }

  function renderChips() {
    const show = !!S.search.query && !S.nav.length;
    $("chips").hidden = !show;
    if (show) $("chips").innerHTML = FILTERS.map(f => `<button class="chip${f === S.search.filter ? " on" : ""}" data-f="${f}">${esc(t(FILTER_KEYS[f]))}</button>`).join("");
  }

  function renderSearch() {
    const box = $("searchResults");
    resultIndex = [];
    $("backBtn").hidden = !S.nav.length;
    renderChips();
    if (S.nav.length) { renderPage(S.nav[S.nav.length - 1]); return; }
    const sr = S.search;
    if (sr.loading) { box.innerHTML = `<div class="state">${esc(t("searching"))}</div>`; return; }
    if (sr.data) {
      if (sr.data.error) { box.innerHTML = `<div class="state">${esc(t("searchError"))}</div>`; return; }
      const secs = sr.data.sections || [];
      box.innerHTML = secs.length ? sectionsHtml(secs) : `<div class="state">${esc(t("noResults"))}</div>`;
      return;
    }
    renderLibrary(box);
  }

  // ---- Library (empty search box): playlists, liked songs, albums, artists and uploads
  const LIB_KINDS = ["playlists", "liked", "albums", "artists", "uploads"];
  const UPLOAD_KINDS = ["uploads", "uploadAlbums", "uploadArtists"];   // uploads: songs, albums, artists
  const LIB_KEYS = { playlists: "libPlaylists", liked: "libLiked", albums: "libAlbums", artists: "libArtists", uploads: "libUploads",
                     uploadSongs: "libSongs", uploadAlbums: "libAlbums", uploadArtists: "libArtists" };
  const LIB_MAX_AGE = 5 * 60 * 1000;   // the library is fetched again after 5 minutes (new playlists, likes...)
  const isUpload = k => UPLOAD_KINDS.indexOf(k) >= 0;
  const chip = (k, on, label) => `<button class="chip${on ? " on" : ""}" data-lib="${k}">${esc(t(label))}</button>`;

  let libShown = "";   // kind and language of the library header on screen
  function renderLibrary(box) {
    const lib = S.library;
    // The header (chips and filter box) is only rebuilt when the kind changes, so typing in the filter keeps focus
    const key = lib.kind + "|" + i18n.lang;
    if (libShown !== key || !$("libList")) {
      let html = `<div class="secTitle withIcon">${svg("i-library")}${esc(t("library"))}</div>`;
      html += `<div class="chips libChips">${LIB_KINDS.map(k => chip(k === "uploads" ? lib.upKind : k, k === "uploads" ? isUpload(lib.kind) : k === lib.kind, LIB_KEYS[k])).join("")}</div>`;
      if (isUpload(lib.kind)) {
        html += `<div class="chips libChips sub">${UPLOAD_KINDS.map(k => chip(k, k === lib.kind, LIB_KEYS[k === "uploads" ? "uploadSongs" : k])).join("")}</div>`;
      }
      html += `<input id="libFilter" class="libFilter" type="search" spellcheck="false" placeholder="${esc(t("libFilter"))}" value="${esc(lib.filter)}">`;
      html += `<div id="libList"></div>`;
      box.innerHTML = html;
      libShown = key;
      $("libFilter").addEventListener("input", e => { lib.filter = e.target.value; renderLibraryList(); });
    }
    renderLibraryList();
  }
  // Items of the current kind, filtered by the text in the filter box (ignores case and accents)
  function renderLibraryList() {
    const lib = S.library, data = lib.data[lib.kind], list = $("libList");
    if (!list) return;
    resultIndex = [];
    if (S.st && S.st.loggedIn === false) { list.innerHTML = `<div class="state">${esc(t("libraryLogin"))}</div>`; return; }
    if (!data) { list.innerHTML = `<div class="state">${esc(t("loadingShort"))}</div>`; return; }
    if (data.error) { list.innerHTML = `<div class="state">${esc(t("pageError"))}</div>`; return; }
    const norm = x => String(x || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const f = norm(lib.filter).trim();
    const items = (data.items || []).filter(it => !f || norm(it.title + " " + it.sub).indexOf(f) >= 0);
    if (!items.length) {
      list.innerHTML = `<div class="state">${esc(t(f ? "noResults" : (isUpload(lib.kind) ? "libraryNoUploads" : "libraryEmpty")))}</div>`;
      return;
    }
    // Every tab uses the same list layout (songs, albums, artists, playlists)
    list.innerHTML = `<ol class="${listClass(items)}">${items.map(it => rowHtml(it)).join("")}</ol>`
      + (lib.loading[lib.kind] ? `<div class="state">${esc(t("loadingShort"))}</div>` : "");
  }
  function loadLibrary() {
    const lib = S.library, have = lib.data[lib.kind];
    if (lib.loading[lib.kind] || (have && !have.error && Date.now() - have.at < LIB_MAX_AGE)) return;
    lib.loading[lib.kind] = true;
    post("cmd:library|" + lib.kind);
  }
  function showLibrary(kind) {
    S.library.kind = kind; store.set("libKind", kind);
    if (isUpload(kind)) { S.library.upKind = kind; store.set("libUpKind", kind); }
    S.library.filter = "";
    clearSearch();
  }
  // Empty search box = library. Every way of clearing it (deleting, the ✕, Esc) ends here,
  // so a search that is still loading can never stay on screen.
  function clearSearch() {
    clearTimeout(instantTimer);
    S.nav = []; S.search.query = ""; S.search.data = null; S.search.loading = false;
    $("searchInput").value = "";
    renderSearch();
    loadLibrary();
  }

  function renderPage(pg) {
    const box = $("searchResults");
    if (pg.loading) {
      // While YouTube answers, show at once what was clicked (name and picture)
      const head = pg.title ? `<div class="bHead">${img(pg.thumb)}<div class="bt"><div class="bTitle">${esc(pg.title)}</div></div></div>` : "";
      box.innerHTML = crumbsHtml() + head + `<div class="state">${esc(t("loadingShort"))}</div>`;
      return;
    }
    const d = pg.data;
    if (!d || d.error) { box.innerHTML = crumbsHtml() + `<div class="state">${esc(t("pageError"))}</div>`; return; }
    const h = d.header;
    const tracks = (d.sections || []).filter(s => !s.cards).reduce((a, s) => a.concat(s.items), []).filter(x => x.t && x.t.v);
    let html = crumbsHtml();
    if (h) {
      const btns = `<div class="bBtns">
          ${h.play ? `<button class="btn" data-a="pagePlay">${svg("i-play")}${esc(t("play"))}</button>
          <button class="btn ghost" data-a="pageShuffle">${svg("i-shuffle")}${esc(t("shuffleBtn"))}</button>` : ""}
          ${tracks.length ? `<button class="btn ghost" data-a="pageSave">${svg("i-add")}${esc(t("saveToLists"))}</button>` : ""}
        </div>`;
      // Pages without a header from YouTube (some upload pages) only get the buttons
      const title = h.title || pg.title;
      html += title ? `<div class="bHead">${img(h.thumb || pg.thumb)}<div class="bt"><div class="bTitle">${esc(title)}</div><div class="bSub">${esc(h.sub)}</div>${btns}</div></div>`
        : `<div class="bHead plain">${btns}</div>`;
    }
    html += sectionsHtml(d.sections || [], h && h.thumb, h && h.sub);
    box.innerHTML = html || `<div class="state">${esc(t("noResults"))}</div>`;
    pg.tracks = tracks;
    // Opened from the song that is playing: bring that song into view
    if (pg.fromPlayer && !pg.shown) { pg.shown = true; const cur = box.querySelector(".item.playing"); if (cur) cur.scrollIntoView({ block: "center" }); }
  }

  // Where you are: search or library section, then each page opened (click a step to go back to it)
  function crumbsHtml() {
    const lib = S.library;
    const root = S.nav[0] && S.nav[0].fromPlayer ? `${svg("i-note")}<span>${esc(t("nowPlaying"))}</span>`
      : S.search.query
      ? `${svg("i-search")}<span>${esc(S.search.query)}</span>`
      : `${svg("i-library")}<span>${esc(t(LIB_KEYS[lib.kind === "uploads" ? "uploadSongs" : lib.kind]))}${isUpload(lib.kind) ? " · " + esc(t("libUploads")) : ""}</span>`;
    const steps = [`<button class="crumb" data-crumb="0">${root}</button>`];
    S.nav.forEach((pg, i) => {
      const name = (pg.data && pg.data.header && pg.data.header.title) || pg.title || "…";
      steps.push(i === S.nav.length - 1 ? `<span class="crumb cur">${esc(name)}</span>` : `<button class="crumb" data-crumb="${i + 1}">${esc(name)}</button>`);
    });
    return `<nav class="crumbs">${steps.join(`<span class="sep">›</span>`)}</nav>`;
  }
  function openPage(id, title, thumb) {
    if (!id) return;
    if (/^(PL|RD|OLAK|LM$)/.test(id)) id = "VL" + id;
    // title, thumb: what was clicked (used when the page does not bring its own); scroll: where to come back to
    const pg = { id, title: title || "", thumb: thumb || "", loading: true, data: null, scroll: $("panel").scrollTop };
    S.nav.push(pg);
    renderSearch();
    $("panel").scrollTop = 0;
    post("cmd:browse|" + id);
  }
  // Back to an earlier step (0 = the search results or the library), at the scroll position it had
  function goBack(level) {
    if (!S.nav.length) return;
    if (level == null) level = S.nav.length - 1;
    const left = S.nav.splice(level);
    renderSearch();
    if (left.length) $("panel").scrollTop = left[0].scroll || 0;
  }

  function activateResult(it) {
    if (!it) return;
    // Albums, artists and playlists open their page (to pick a song); only songs and videos play directly.
    // (Album rows also carry a "play" endpoint for their first track, so the page id takes priority.)
    const b = it.b || (it.t && it.t.b) || "";
    if (b) openPage(b, it.title, it.thumb);
    else if (it.t && (it.t.v || it.t.l)) playTarget(it.t, it.title);
  }

  $("searchResults").addEventListener("click", e => {
    const cr = e.target.closest("[data-crumb]");
    if (cr) { goBack(+cr.dataset.crumb); return; }
    const lk = e.target.closest("button[data-lib]");
    if (lk) { showLibrary(lk.dataset.lib); return; }
    const more = e.target.closest("[data-more]");
    if (more) { openPage(more.dataset.more); return; }
    const a = e.target.closest("[data-a]");
    const pg = S.nav[S.nav.length - 1];
    if (a && a.dataset.a === "pagePlay" && pg && pg.data && pg.data.header) { playTarget(pg.data.header.play, pg.data.header.title); return; }
    if (a && a.dataset.a === "pageShuffle" && pg && pg.data && pg.data.header) {
      playTarget(pg.data.header.play, pg.data.header.title);
      setTimeout(() => post("cmd:shuffle"), 2000);
      return;
    }
    if (a && a.dataset.a === "pageSave" && pg) {
      const h = pg.data.header || {};
      addMenu(a, (pg.tracks || []).map(x => trackFromItem(x, h.thumb, h.sub)), h.title);
      return;
    }
    const el = e.target.closest("[data-k]");
    if (!el) return;
    const it = resultIndex[+el.dataset.k];
    if (a && a.dataset.a === "add") { addMenu(a, [trackFromItem(it)]); return; }
    activateResult(it);
  });

  $("chips").addEventListener("click", e => {
    const c = e.target.closest("[data-f]");
    if (!c) return;
    S.search.filter = c.dataset.f;
    runSearch();
  });

  function runSearch() {
    const sr = S.search;
    if (!sr.query) { clearSearch(); return; }
    sr.loading = true; sr.data = null;
    renderSearch();
    post("cmd:search|" + JSON.stringify({ q: sr.query, f: sr.filter }));
  }

  $("searchForm").addEventListener("submit", e => {
    e.preventDefault();
    S.nav = [];
    S.search.query = $("searchInput").value.trim();
    runSearch();
  });
  let instantTimer = 0;
  $("searchInput").addEventListener("input", e => {
    const v = e.target.value.trim();
    if (!v) { clearSearch(); return; }
    // search as you type: waits until typing stops (does not flood the connection)
    clearTimeout(instantTimer);
    if (S.instant && v.length >= 2) instantTimer = setTimeout(() => {
      if (v === S.search.query) return;
      S.nav = []; S.search.query = v; runSearch();
    }, 420);
  });
  $("backBtn").onclick = () => goBack();
  // Rows of cards (albums, playlists) scroll sideways with the normal mouse wheel
  $("searchResults").addEventListener("wheel", e => {
    const row = e.target.closest(".cards");
    if (!row || !e.deltaY || row.scrollWidth <= row.clientWidth) return;
    const atEnd = e.deltaY > 0 ? row.scrollLeft + row.clientWidth >= row.scrollWidth - 1 : row.scrollLeft <= 0;
    if (atEnd) return;   // at the end of the row the page scrolls as usual
    e.preventDefault();
    row.scrollLeft += e.deltaY;
  }, { passive: false });
  // The mouse "back" side button also goes back in the search pages
  $("panel").addEventListener("mouseup", e => { if (e.button === 3 && S.mode === "search" && S.nav.length) { e.preventDefault(); goBack(); } });
  $("exploreBtn").onclick = openYtm;


  // ============================================================ Lyrics
  function ensureLyrics() {
    const st = S.st, box = $("lyricsText"), src = $("lyricsSource");
    if (!st || !st.hasTrack || !st.videoId) { box.className = "state"; box.textContent = t("lyricsNoTrack"); src.textContent = ""; return; }
    const L = S.lyrics;
    if (L.id === st.videoId && (L.data || L.loading)) { renderLyrics(); return; }
    L.id = st.videoId; L.data = null; L.loading = true;
    renderLyrics();
    post("cmd:lyrics|" + st.videoId);
  }
  function renderLyrics() {
    const L = S.lyrics, box = $("lyricsText"), src = $("lyricsSource");
    if (L.loading) { box.className = "state"; box.textContent = t("lyricsLoading"); src.textContent = ""; return; }
    const d = L.data;
    if (!d || d.error) { box.className = "state"; box.textContent = t("lyricsError"); src.textContent = ""; return; }
    if (!d.text) { box.className = "state"; box.textContent = t("lyricsNone"); src.textContent = ""; return; }
    box.className = ""; box.textContent = d.text; src.textContent = d.source || "";
    $("panel").scrollTop = 0;
  }

  // ============================================================ Equalizer
  function eqString() { const e = S.eq; return `${e.on ? 1 : 0}|${e.pre}|${e.bands.join(",")}|${e.preset}`; }
  function parseEq(str) {
    const p = String(str || "").split("|");
    const b = (p[2] || "").split(",").map(Number);
    S.eq.on = p[0] === "1"; S.eq.pre = +p[1] || 0;
    S.eq.bands = EQ_LABELS.map((_, i) => b[i] || 0);
    S.eq.preset = p[3] || "custom";
  }
  let eqTimer = 0;
  function sendEq() { clearTimeout(eqTimer); eqTimer = setTimeout(() => post("set:eq=" + eqString()), 60); }
  function buildEq() {
    $("eqPreset").innerHTML = Object.keys(EQ_PRESETS).concat("custom").map(k => `<option value="${k}">${esc(t("p_" + k))}</option>`).join("");
    const band = (cls, label, i) => `<div class="band ${cls}"><span class="val"></span>
      <input type="range" min="-12" max="12" step="1" data-b="${i}"><span class="lbl">${label}</span></div>`;
    $("eqSliders").innerHTML = band("pre", esc(t("preamp")), -1) + EQ_LABELS.map((l, i) => band("", l, i)).join("");
    $("eqSliders").querySelectorAll("input").forEach(inp => {
      inp.addEventListener("input", () => {
        const i = +inp.dataset.b, v = +inp.value;
        if (i < 0) S.eq.pre = v; else S.eq.bands[i] = v;
        S.eq.preset = matchPreset();
        if (!S.eq.on) S.eq.on = true;
        renderEq(); sendEq();
      });
      inp.addEventListener("dblclick", () => { inp.value = 0; inp.dispatchEvent(new Event("input")); });
    });
  }
  function matchPreset() {
    for (const k in EQ_PRESETS) if (EQ_PRESETS[k].every((v, i) => v === S.eq.bands[i])) return k;
    return "custom";
  }
  function applyPreset(k) {
    const p = EQ_PRESETS[k];
    if (!p) return;
    S.eq.bands = p.slice();
    S.eq.pre = -Math.round(Math.max(0, ...p) / 2);   // avoids clipping when bands are boosted
    S.eq.preset = k;
    S.eq.on = k !== "flat" || S.eq.on;
    renderEq(); sendEq();
  }
  function renderEq() {
    $("eqOn").checked = S.eq.on;
    $("eqPanel").classList.toggle("off", !S.eq.on);
    $("eqPreset").value = S.eq.preset;
    $("eqSliders").querySelectorAll(".band").forEach(b => {
      const inp = b.querySelector("input"), i = +inp.dataset.b;
      const v = i < 0 ? S.eq.pre : S.eq.bands[i];
      if (+inp.value !== v) inp.value = v;
      inp.style.setProperty("--p", ((v + 12) / 24 * 100) + "%");
      b.querySelector(".val").textContent = (v > 0 ? "+" : "") + v;
    });
    drawCurve();
  }
  function drawCurve() {
    const c = $("eqCurve");
    if (!c.offsetWidth) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = c.offsetWidth * dpr; c.height = c.offsetHeight * dpr;
    const g = c.getContext("2d"), W = c.width, H = c.height;
    const cs = getComputedStyle(document.documentElement);
    g.clearRect(0, 0, W, H);
    g.strokeStyle = cs.getPropertyValue("--line").trim() || "#333";
    g.lineWidth = dpr;
    g.beginPath(); g.moveTo(0, H / 2); g.lineTo(W, H / 2); g.stroke();
    const pts = S.eq.bands.map((v, i) => [W * (i + 0.5) / 10, H / 2 - (v / 12) * (H / 2 - 6 * dpr)]);
    g.strokeStyle = cs.getPropertyValue("--accent").trim() || "#9b8cff";
    g.lineWidth = 2 * dpr;
    g.beginPath();
    g.moveTo(0, pts[0][1]); g.lineTo(pts[0][0], pts[0][1]);
    for (let i = 0; i < pts.length - 1; i++) {
      const mx = (pts[i][0] + pts[i + 1][0]) / 2;
      g.bezierCurveTo(mx, pts[i][1], mx, pts[i + 1][1], pts[i + 1][0], pts[i + 1][1]);
    }
    g.lineTo(W, pts[pts.length - 1][1]);
    g.stroke();
  }

  // ============================================================ Settings
  function sendColors() {
    const cs = getComputedStyle(document.documentElement);
    // Convert to #rrggbb (themes may use rgb(), color names, etc.)
    const probe = document.createElement("i"); document.body.appendChild(probe);
    const hex = v => {
      probe.style.color = ""; probe.style.color = cs.getPropertyValue(v).trim();
      const m = getComputedStyle(probe).color.match(/\d+(\.\d+)?/g) || [];
      return m.length >= 3 ? "#" + m.slice(0, 3).map(n => (+n | 0).toString(16).padStart(2, "0")).join("") : "";
    };
    const out = ["--bg2", "--fg", "--fg2", "--accent"].map(hex).join(",");
    probe.remove();
    post("colors:" + out);
  }
  try { matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => setTimeout(sendColors, 100)); } catch (e) { }

  function applySkin(id) {
    const link = $("skinLink");
    if (!id) link.removeAttribute("href");
    else if (id.indexOf("builtin:") === 0) link.href = "themes/" + encodeURIComponent(id.slice(8));
    else if (id.indexOf("user:") === 0) link.href = "https://themes.michiamp.local/" + encodeURIComponent(id.slice(5)) + "?v=" + Date.now();
    setTimeout(() => { fitCtrl(); drawCurve(); updateMarquee(); sendColors(); sendArt(); }, 200);
  }

  const KEYS = [
    ["@spaceKey", "kPlay"], ["← →", "kSeek"], ["Shift + ← →", "kTrack"], ["↑ ↓", "kVol"], ["Shift + ↑ ↓", "kVol5"], ["M", "kMute"],
    ["S", "kShuffle"], ["R", "kRepeat"], ["V", "kVideo"], ["F · Alt + Enter", "kFull"], ["P", "kQueue"], ["Ctrl+F · /", "kSearch"], ["Alt", "kMenu"], ["F1", "kHelp"],
    ["L", "kLyrics"], ["G", "kEq"], ["Ctrl + M", "kMini"], ["Ctrl + A", "alwaysOnTop"], ["E · Shift + E", "kEffect"], ["T · Shift + T", "kTheme"], ["F5", "kReload"], ["Ctrl + = / − / 0", "kZoom"], ["Ctrl + O", "kSettings"], ["Esc", "kEsc"]
  ];
  function renderKeys() { $("keysTable").innerHTML = KEYS.map(([k, d]) => `<kbd>${esc(k[0] === "@" ? t(k.slice(1)) : k)}</kbd><span>${esc(t(d))}</span>`).join(""); }

  function onConfig(cfg) {
    const first = !S.cfg;
    const skinChanged = !S.cfg || S.cfg.skin !== cfg.skin;
    S.cfg = cfg;
    i18n.lang = cfg.resolvedLang || "es";
    i18n.apply();
    $("searchInput").placeholder = t("searchPh");
    renderKeys();
    document.querySelectorAll("[data-set]").forEach(el => { el.checked = !!cfg[el.dataset.set]; });
    document.querySelectorAll("[data-sel]").forEach(el => { el.value = String(cfg[el.dataset.sel]); });
    document.querySelectorAll("#themeSeg button").forEach(b => b.classList.toggle("on", b.dataset.theme === cfg.theme));
    const ss = $("skinSel");
    ss.innerHTML = `<option value="">${esc(t("skinDefault"))}</option>` +
      (cfg.skins || []).map(s => `<option value="${esc(s.id)}">${esc(s.name)}${s.id.indexOf("user:") === 0 ? " ✎" : ""}</option>`).join("");
    ss.value = cfg.skin || "";
    $("marqueeChk").checked = S.marquee;
    $("peaksSel").value = S.peaks;
    $("instantChk").checked = S.instant;
    $("version").textContent = `${t("versionLabel")} ${String(cfg.version || "").split("+")[0]}`;
    if (skinChanged) applySkin(cfg.skin);
    if (first || S.resetPending) parseEq(cfg.eq);
    if (S.resetPending) { S.resetPending = false; updateMarquee(); toast(t("resetDone")); }
    setTimeout(sendColors, 250);
    $("balance").value = cfg.balance || 0; renderBal();
    buildEq(); renderEq();
    renderMeta();
    if (S.mode === "lyrics") renderLyrics();
    if (S.mode === "search") renderSearch();
    if (S.mode === "queue") renderQueuePanel();
  }

  function setZoomStep(dir) {
    const cur = S.cfg ? +S.cfg.zoom || 1 : 1;
    let i = ZOOMS.indexOf(cur); if (i < 0) i = 0;
    const z = dir === 0 ? 1 : ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, i + dir))];
    if (z !== cur) { post("set:zoom=" + z); toast(`${t("size")} ${Math.round(z * 100)}%`); }
  }

  // ============================================================ Messages from the host
  function onState(st) {
    const prevId = S.st && S.st.videoId;
    const wasReady = S.st && S.st.ready;
    if (S.st && S.st.loggedIn !== st.loggedIn) S.library.data = {};   // signed in or out: the library changes
    if (S.avHold) {   // song / video switch in progress (see toggleAv)
      if (performance.now() > S.avHold.until || st.videoMode === S.avHold.want) S.avHold = null;
      else st.videoMode = S.avHold.want;
    }
    S.st = st; S.stAt = performance.now();
    if (typeof st.vol === "number" && performance.now() - S.volAt > 1500) S.vol = st.vol;
    if (st.hasTrack) S.prev = null;
    if (st.videoId !== prevId) {
      S.videoHidden = false;
      if (S.mode === "search") markPlaying();
      if (S.mode === "lyrics") ensureLyrics();
      if (S.mode === "queue" && !S.local) post("cmd:queue");
    }
    // If another song starts outside Michiamp while a local list is active, leave list mode.
    if (S.local && st.hasTrack && st.playing && st.videoId) {
      const it = localItem();
      if (it && st.videoId !== it.v && performance.now() - S.localAt > 8000) localStop();
    }
    if (st.ready && !wasReady && S.pendingPlay) { S.pendingPlay = false; post("cmd:playPause"); }
    renderMeta();
    if (S.mode === "settings") renderAccount();
  }

  function onEnded(id) {
    const it = localItem();
    if (S.local && it && (!id || id === it.v)) localNext(true);
  }

  function seekFrac(f) {
    const d = disp();
    if (!d || !d.dur) return;
    const to = Math.max(0, Math.min(d.dur - 0.5, f * d.dur));
    post("cmd:seek|" + to.toFixed(1));
    if (S.st) { S.st.time = to; S.stAt = performance.now(); }
  }
  function onHostCommand(c) {
    if (c.indexOf("seek:") === 0) { seekFrac(+c.slice(5)); return; }
    switch (c) {
      case "playPause": playPause(); break;
      case "next": doNext(); break;
      case "prev": doPrev(); break;
      case "pause": if (S.st && S.st.playing) playPause(); break;
    }
  }

  if (wv) {
    wv.addEventListener("message", e => {
      const m = typeof e.data === "string" ? e.data : "";
      if (!m) return;
      const k = m[0], body = m.slice(1);
      if (k === "V") { onVizData(body); return; }
      if (k === "W") {
        S.fs = body[0] === "1"; S.fsKind = S.fs ? (body[1] === "z" ? "viz" : "video") : "";
        renderFsViz(); updateViz();
        S.fsPending = true; setTimeout(signalFsReady, 350);
        return;
      }
      if (k === "m") { S.mini = body === "1"; document.body.classList.toggle("mini", S.mini); hideMenubar(); updateMarquee(); requestAnimationFrame(sendArt); return; }
      if (k === "O") { onMenuPick(body); return; }
      if (k === "Z") { onPromptResult(body); return; }
      if (k === "I") return;
      if (k === "N") { toast(body ? t("diagSaved") : t("diagError")); return; }
      if (k === "A") { onHostCommand(body); return; }
      if (k === "E") { onEnded(body); return; }
      if (k === "B") {
        if (S.local) post("cmd:local|1");
        syncVizData(true);
        if (S.pendingPlay) { S.pendingPlay = false; setTimeout(() => post("cmd:playPause"), 400); }
        return;
      }
      let d;
      try { d = JSON.parse(body); } catch (err) { return; }
      switch (k) {
        case "S": onState(d); break;
        case "P": S.prev = d; restoreLocal(); renderMeta(); break;
        case "C": onConfig(d); break;
        case "M": S.lists = Array.isArray(d) ? d : []; restoreLocal(); if (S.mode === "queue") renderQueuePanel(); break;
        case "L": if (d.videoId === S.lyrics.id) { S.lyrics.loading = false; S.lyrics.data = d; if (S.mode === "lyrics") renderLyrics(); } break;
        case "Q": S.queue.items = d; if (S.mode === "queue" && !S.local) renderQueue(); break;
        case "H": if (d.query === S.search.query && (d.filter || "") === S.search.filter) { S.search.loading = false; S.search.data = d; if (S.mode === "search") renderSearch(); } break;
        case "Y": {
          const k = d.kind || "playlists";
          S.library.loading[k] = !!d.partial;   // big libraries arrive in parts
          d.at = Date.now();
          S.library.data[k] = d;
          if (S.mode === "search" && !S.search.data && !S.nav.length) renderSearch();
          break;
        }
        case "G": { const pg = S.nav.find(p => p.id === d.id && p.loading); if (pg) { pg.loading = false; pg.data = d; if (S.mode === "search") renderSearch(); } break; }
        case "U": onQueueData(d); break;
        case "K": handleKey({ key: d.k, v: +d.v || 0, shiftKey: !!d.s, altKey: !!d.a, ctrlKey: !!d.c, preventDefault() { } }); break;
      }
    });
  }

  /** On startup: if the last song belonged to a local list, resume that list. */
  let localRestored = false;
  function restoreLocal() {
    if (localRestored || !S.lists.length) return;
    const saved = store.get("local", null);
    const d = disp();
    if (!saved || !d || !d.videoId) return;
    localRestored = true;
    const l = findList(saved.id);
    if (!l || !saved.order || saved.order.length !== l.items.length) return;
    const it = l.items[saved.order[saved.pos]];
    if (it && it.v === d.videoId) { S.local = saved; S.localAt = performance.now(); post("cmd:local|1"); renderMeta(); }
  }

  // ============================================================ Actions
  function playPause() {
    const st = S.st;
    if (!st || !st.ready) { S.pendingPlay = true; return; }
    post("cmd:playPause");
    if (st.hasTrack) { st.playing = !st.playing; renderMeta(); fsFlash(st.playing); }
  }
  // In full screen: ▶ / ⏸ in the center for a moment (the action just done, like YouTube)
  function fsFlash(playing) {
    if (!S.fs) return;
    if (S.fsKind !== "viz") { post("cmd:flash|" + (playing ? 1 : 0)); return; }
    const f = $("fsFlash");
    $("fsFlashUse").setAttribute("href", playing ? "#i-play" : "#i-pause");
    f.classList.remove("show"); void f.offsetWidth; f.classList.add("show");
  }
  function seekBy(d) {
    const st = S.st;
    if (!st || !st.hasTrack) return;
    const to = Math.max(0, Math.min((st.dur || 1e9) - 1, currentTime() + d));
    post("cmd:seek|" + to.toFixed(1));
    st.time = to; S.stAt = performance.now();
  }
  function setVol(v, showToast) {
    v = Math.max(0, Math.min(100, Math.round(v)));   // 1 % steps, no wrap-around
    S.vol = v; S.volAt = performance.now();
    if (S.st) S.st.muted = false;
    post("cmd:vol|" + v);
    if (showToast) toast(`${t("tVol")} ${v}%`);
    renderMeta();
  }
  // Mouse wheel volume step: 2 % per notch (a bit more than the arrow keys, so it does not take many turns), Shift: 5 %.
  // With Shift held, Windows turns the wheel into horizontal scrolling, so deltaX is used too.
  function wheelVol(e) {
    const d = e.deltaY || e.deltaX;
    return (d < 0 ? 1 : -1) * (e.shiftKey ? 5 : 2);
  }
  function curVol() {
    if (S.vol != null) return S.vol;
    return S.st && typeof S.st.vol === "number" ? S.st.vol : 100;
  }
  function cycleRepeat() {
    const order = { NONE: "ALL", ALL: "ONE", ONE: "NONE" };
    let next;
    if (S.local) { next = order[S.localOpts.repeat]; S.localOpts.repeat = next; store.set("localOpts", S.localOpts); }
    else { const st = S.st; next = order[(st && st.repeat) || "NONE"]; post("cmd:repeat|" + next); if (st) st.repeat = next; }
    toast(t(next === "ONE" ? "tRepOne" : next === "ALL" ? "tRepAll" : "tRepOff"));
    renderMeta();
  }
  function shuffle() {
    if (S.local) {
      S.localOpts.shuffle = !S.localOpts.shuffle; store.set("localOpts", S.localOpts);
      const l = findList(S.local.id), cur = S.local.order[S.local.pos];
      if (l) { S.local.order = buildOrder(l.items.length, cur); S.local.pos = S.localOpts.shuffle ? 0 : cur; saveLocal(); }
      toast(S.localOpts.shuffle ? t("tShuffle") : t("shuffle").split(" (")[0] + ": off");
      renderMeta();
      if (S.mode === "queue") renderQueuePanel();
      return;
    }
    post("cmd:shuffle");
    flash($("shuffleBtn"));
    toast(t("tShuffle"));
  }
  function toggleLike() {
    const st = S.st;
    if (!st || !st.hasTrack) return;
    post("cmd:like");
    st.like = st.like === "LIKE" ? "INDIFFERENT" : "LIKE";
    renderMeta();
  }
  function toggleMute() {
    post("cmd:mute");
    if (S.st) { S.st.muted = !S.st.muted; toast(S.st.muted ? t("tMuted") : `${t("tVol")} ${curVol()}%`); }
    renderMeta();
  }

  // ============================================================ UI events
  $("playBtn").onclick = playPause;
  $("prevBtn").onclick = doPrev;
  $("nextBtn").onclick = doNext;
  $("shuffleBtn").onclick = shuffle;
  $("repeatBtn").onclick = cycleRepeat;
  $("likeBtn").onclick = toggleLike;
  $("addBtn").onclick = e => addMenu(e.currentTarget, [trackFromState(disp())]);
  $("muteBtn").onclick = toggleMute;
  $("avBtn").onclick = toggleAv;
  $("loginBtn").onclick = () => post("login");
  async function signOut() {
    if (await ask(t("signOutConfirm"), "", false)) post("logout");
  }
  $("accountBtn").onclick = () => { if (S.st && S.st.loggedIn) signOut(); else post("login"); };
  function renderAccount() {
    const li = !!(S.st && S.st.loggedIn);
    $("accountState").textContent = t(li ? "signedIn" : "signedOut");
    $("accountBtn").textContent = t(li ? "signOut" : "login");
  }
  $("dur").onclick = () => { S.remaining = !S.remaining; store.set("remaining", S.remaining); };
  // Click on the artwork: switch the visualizer mode (bars → thin → wave → off). Full screen: F or Alt+Enter.
  $("art").addEventListener("click", () => { if (!S.pip) cycleViz(); });
  // Click on the full screen visualizer: pause / play at once (no double click, so there is no wait)
  $("fsViz").addEventListener("click", () => {
    if (S.fxOpen) { toggleFxMenu(false); return; }      // with the effects menu open, a click only closes it
    playPause();
  });
  $("titleBox").addEventListener("click", () => {
    S.ticker = !S.ticker; store.set("ticker", S.ticker); S.titleText = ""; renderMeta();
  });
  $("sub").addEventListener("click", e => {
    const l = e.target.closest(".lnk");
    if (!l) return;
    if (S.mode !== "search") setMode("search");
    // Artist or album of the song that is playing: straight to its page
    if (l.dataset.b) { S.nav = []; openPage(l.dataset.b, l.textContent); S.nav[0].fromPlayer = true; renderSearch(); }
    else {
      S.nav = [];
      S.search.query = l.textContent; S.search.filter = l.dataset.kind === "album" ? "albums" : "artists";
      $("searchInput").value = S.search.query;
      runSearch();
    }
  });
  document.querySelectorAll(".tb[data-mode]").forEach(b => { b.onclick = () => setMode(b.dataset.mode); });

  const seek = $("seek");
  seek.addEventListener("input", () => {
    S.seeking = true; setFill(seek);
    const d = disp();
    if (d && d.dur) $("cur").textContent = fmt(seek.value / 1000 * d.dur);
  });
  seek.addEventListener("change", () => {
    const d = disp();
    if (d && d.dur) {
      const to = seek.value / 1000 * d.dur;
      post("cmd:seek|" + to.toFixed(1));
      d.time = to; S.stAt = performance.now();
      if (S.prev && d.resumed) S.prev.time = to;
    }
    S.seeking = false;
  });

  const vol = $("vol");
  vol.addEventListener("input", () => { S.volDragging = true; setVol(+vol.value, false); });
  vol.addEventListener("change", () => { S.volDragging = false; });
  $("bar").addEventListener("wheel", e => {
    e.preventDefault();
    if (e.ctrlKey) { setZoomStep(e.deltaY < 0 ? 1 : -1); return; }
    setVol(curVol() + wheelVol(e), true);
  }, { passive: false });

  // Equalizer
  $("eqOn").addEventListener("change", e => { S.eq.on = e.target.checked; renderEq(); sendEq(); });
  function balText(v) { return v === 0 ? t("balCenter") : (v < 0 ? "L " + (-v) : "R " + v); }
  function renderBal() {
    // Fill from the center (Winamp style)
    const el = $("balance"), v = +el.value, a = 50 + Math.min(0, v) / 2, b = 50 + Math.max(0, v) / 2;
    el.style.setProperty("--a", a + "%"); el.style.setProperty("--b", b + "%");
    el.title = t("balance") + ": " + balText(v);
  }
  let balTimer = 0;
  let balDrag = false;
  $("balance").addEventListener("pointerdown", () => { balDrag = true; });
  window.addEventListener("pointerup", () => { balDrag = false; });
  function setBal(v) {
    v = Math.max(-100, Math.min(100, v));
    $("balance").value = v;
    renderBal(); toast(t("balance").split(" (")[0] + ": " + balText(v));
    clearTimeout(balTimer); balTimer = setTimeout(() => post("set:balance=" + v), 60);
  }
  $("balance").addEventListener("input", e => {
    let v = +e.target.value;
    // Very light snap to the center, only while dragging (the wheel allows 1-step adjustments near the center)
    if (balDrag && Math.abs(v) <= 4) v = 0;
    setBal(v);
  });
  $("balance").addEventListener("wheel", e => {
    e.preventDefault(); e.stopPropagation();
    setBal(+$("balance").value + (e.deltaY < 0 ? 1 : -1));
  }, { passive: false });
  $("balance").addEventListener("dblclick", e => { e.target.value = 0; e.target.dispatchEvent(new Event("input")); });
  $("eqPreset").addEventListener("change", e => applyPreset(e.target.value));
  $("eqReset").onclick = () => { applyPreset("flat"); S.eq.pre = 0; renderEq(); sendEq(); };

  // Settings
  document.querySelectorAll("[data-set]").forEach(el => {
    el.addEventListener("change", () => post(`set:${el.dataset.set}=${el.checked ? 1 : 0}`));
  });
  document.querySelectorAll("[data-sel]").forEach(el => {
    el.addEventListener("change", () => post(`set:${el.dataset.sel}=${el.value}`));
  });
  document.querySelectorAll("#themeSeg button").forEach(b => { b.onclick = () => post("set:theme=" + b.dataset.theme); });
  $("skinSel").addEventListener("change", e => { applySkin(e.target.value); post("set:skin=" + e.target.value); });
  $("openThemes").onclick = () => post("openThemes");
  $("marqueeChk").addEventListener("change", e => { S.marquee = e.target.checked; store.set("marquee", S.marquee); updateMarquee(); });
  $("audioQualityBtn").onclick = openYtm;
  $("instantChk").addEventListener("change", e => { S.instant = e.target.checked; store.set("instant", S.instant); });
  $("reloadBtn").onclick = () => { post("reload"); toast(t("reloading")); };
  $("resetBtn").onclick = async () => {
    if (!(await ask(t("resetConfirm"), "", false))) return;
    // Preferences stored by the interface itself
    ["marquee", "ticker", "instant", "vizMode", "fsVizMode", "remaining", "peaks"].forEach(k => { try { localStorage.removeItem("mb." + k); } catch (e) { } });
    S.marquee = false; S.ticker = false; S.instant = true; S.remaining = false; S.vizMode = "off"; S.fsVizMode = "bars"; S.peaks = "medium";
    post("cmd:vizmode|bars");
    S.resetPending = true;
    post("reset");
  };
  $("quitBtn").onclick = () => post("quit");

  $("artImg").addEventListener("load", e => e.target.classList.add("on"));
  $("artImg").addEventListener("error", e => e.target.classList.remove("on"));
  // Tell the host the interface has settled (so it can remove the transition cover)
  function signalFsReady() {
    if (!S.fsPending) return;
    S.fsPending = false;
    requestAnimationFrame(() => requestAnimationFrame(() => post("fsready")));
  }
  window.addEventListener("resize", () => { fitCtrl(); updateMarquee(); drawCurve(); sendArt(); sizeFsCanvas(); signalFsReady(); });
  let fsIdle = 0;
  function fsIdleLater() {
    clearTimeout(fsIdle);
    fsIdle = setTimeout(function hide() {
      if (S.fxOpen || $("fsCtl").matches(":hover")) { fsIdle = setTimeout(hide, 800); return; }   // do not hide while in use
      $("fsViz").classList.add("idle");
    }, 2200);
  }
  $("fsViz").addEventListener("mousemove", () => {
    $("fsViz").classList.remove("idle");
    fsIdleLater();
  });
  document.addEventListener("visibilitychange", updateViz);

  // ============================================================ Menu bar (Alt)
  // The menu bar takes its own space above the controls: the window grows by its height while it is shown
  function menubarSpace(on) {
    if (document.body.classList.contains("menuOn") === on) return;
    document.body.classList.toggle("menuOn", on);
    post("barh:" + Math.round($("bar").getBoundingClientRect().height));
    requestAnimationFrame(sendArt);
  }
  function showMenubar() { if (S.mini || S.fs) return; $("menubar").hidden = false; menubarSpace(true); }
  function hideMenubar() {
    $("menubar").hidden = true; document.querySelectorAll(".mb").forEach(b => b.classList.remove("on"));
    menubarSpace(false);
  }
  function toggleMenubar() { if ($("menubar").hidden) showMenubar(); else hideMenubar(); }

  function menuItems(which) {
    const st = S.st, d = disp();
    const z = S.cfg ? +S.cfg.zoom || 1 : 1;
    const rep = S.local ? S.localOpts.repeat : ((st && st.repeat) || "NONE");
    const has = !!(d && d.hasTrack);
    const c = b => (b ? "c" : "");
    switch (which) {
      case "file": return [
        { id: "settings", label: t("settings").split(" (")[0] + "  (Ctrl+O)" }, { flags: "s" },
        S.st && S.st.loggedIn ? { id: "logout", label: t("signOut") } : { id: "login", label: t("login") }, { flags: "s" },
        { id: "quit", label: t("quit") }];
      case "view": return [
        { id: "compact", label: t("mCompact"), flags: c(S.mode === "compact") },
        { id: "queue", label: t("queue"), flags: c(S.mode === "queue") },
        { id: "search", label: t("search"), flags: c(S.mode === "search") },
        { id: "lyrics", label: t("lyrics"), flags: c(S.mode === "lyrics") },
        { id: "eq", label: t("eq"), flags: c(S.mode === "eq") }, { flags: "s" },
        { id: "mini", label: t("miniPlayer") + "  (Ctrl+M)", flags: c(S.mini) },
        { label: t("size") }, ...ZOOMS.map(v => ({ level: 1, id: "zoom:" + v, label: Math.round(v * 100) + " %", flags: c(v === z) })),
        { id: "fs", label: t("fullscreen"), flags: has ? "" : "d" },
        { id: "top", label: t("alwaysOnTop") + "  (Ctrl+A)", flags: c(S.cfg && S.cfg.alwaysOnTop) }];
      case "play": return [
        { id: "pp", label: t("playPause"), flags: has ? "" : "d" }, { id: "prev", label: t("prev") }, { id: "next", label: t("next") }, { flags: "s" },
        { id: "shuffle", label: t("shuffle"), flags: c(S.local ? S.localOpts.shuffle : st && st.shuffle) },
        { label: t("mRepeat") },
        { level: 1, id: "rep:NONE", label: t("tRepOff"), flags: c(rep === "NONE") },
        { level: 1, id: "rep:ALL", label: t("tRepAll"), flags: c(rep === "ALL") },
        { level: 1, id: "rep:ONE", label: t("tRepOne"), flags: c(rep === "ONE") },
        { id: "mute", label: t("mute") }, { flags: "s" },
        { id: "add", label: t("addToList") + "…", flags: has && d.videoId ? "" : "d" },
        { id: "like", label: t("like"), flags: (st && st.hasTrack && st.like != null && st.loggedIn !== false ? "" : "d") + c(st && st.like === "LIKE") }];
      case "help": return [
        { id: "keys", label: t("shortcuts") }, { id: "faq", label: t("faq") }, { flags: "s" }, { id: "about", label: t("about") }];
    }
    return [];
  }
  function onMenuCommand(id) {
    if (id.indexOf("zoom:") === 0) { post("set:zoom=" + id.slice(5)); return; }
    if (id.indexOf("rep:") === 0) {
      const want = id.slice(4);
      if (S.local) { S.localOpts.repeat = want; store.set("localOpts", S.localOpts); renderMeta(); }
      else { post("cmd:repeat|" + want); if (S.st) S.st.repeat = want; renderMeta(); }
      return;
    }
    switch (id) {
      case "mini": toggleMini(); break;
      case "reload": post("reload"); break;
      case "settings": setMode("settings"); break;
      case "diag": post("cmd:diag"); break;
      case "quit": post("quit"); break;
      case "compact": if (S.mode !== "compact") setMode(S.mode); break;
      case "queue": case "search": case "lyrics": case "eq": if (S.mode !== id) setMode(id); break;
      case "fs": toggleFs(); break;
      case "top": toggleOnTop(); break;
      case "pp": playPause(); break;
      case "prev": doPrev(); break;
      case "next": doNext(); break;
      case "shuffle": shuffle(); break;
      case "mute": toggleMute(); break;
      case "add": addMenu($("addBtn").hidden ? $("titleBox") : $("addBtn"), [trackFromState(disp())]); break;
      case "like": toggleLike(); break;
      case "keys": openHelp("keys"); break;
      case "faq": openHelp("faq"); break;
      case "about": openHelp("about"); break;
      case "login": post("login"); break;
      case "logout": signOut(); break;
    }
  }
  document.querySelectorAll(".mb").forEach(b => {
    b.onclick = () => {
      document.querySelectorAll(".mb").forEach(x => x.classList.toggle("on", x === b));
      nativeMenu(b, menuItems(b.dataset.menu), id => { hideMenubar(); onMenuCommand(id); });
    };
  });
  document.addEventListener("mousedown", e => { if (!$("menubar").hidden && !e.target.closest("#menubar")) hideMenubar(); });

  // ============================================================ Help
  const FAQ = ["Login", "Ads", "Quality", "Lists", "Data", "Themes", "Keys", "Broken", "Uninstall"];
  function renderHelp() {
    $("helpTitle").textContent = t(S.helpTab === "keys" ? "shortcuts" : S.helpTab);
    $("helpKeys").hidden = S.helpTab !== "keys";
    $("faqList").hidden = S.helpTab !== "faq";
    $("helpAbout").hidden = S.helpTab !== "about";
    if (S.helpTab === "keys") renderKeys();
    if (S.helpTab === "faq") renderFaq();
    $("panel").scrollTop = 0;
    // Recommended size to see the whole section; the window adapts and snaps to it
    requestAnimationFrame(() => {
      const hp = $("helpPanel");
      hp.classList.add("measure");                 // measure without the large-window centering
      const h = Math.ceil($("bar").offsetHeight + hp.scrollHeight + 2);
      hp.classList.remove("measure");
      post("ideal:" + h + "|1");
    });
  }
  function openHelp(tab) {
    S.helpTab = tab;
    if (S.mode !== "help") setMode("help"); else renderHelp();
  }
  document.querySelectorAll("[data-open-help]").forEach(b => { b.onclick = () => openHelp(b.dataset.openHelp); });

  function renderFaq() {
    $("faqList").innerHTML = FAQ.map(k => `<details><summary>${esc(t("q" + k))}</summary><p>${esc(t("a" + k))}</p></details>`).join("");
  }

  // ============================================================ Keyboard
  function handleKey(e) {
    const k = e.key, low = (k || "").toLowerCase();
    if (low === "escape") {
      if (S.fxOpen) { toggleFxMenu(false); return; }
      if (!$("menubar").hidden) { hideMenubar(); return; }
      if (S.fs) post("fs:0");
      else if (S.mode === "search" && S.nav.length) goBack();
      else if (S.mode !== "compact") setMode(S.mode);
      return;
    }
    if (e.altKey && k === "Enter") { e.preventDefault(); toggleFs(); return; }   // like Windows Media Player
    if (S.mode === "search" && S.nav.length && ((e.altKey && k === "ArrowLeft") || k === "Backspace")) { e.preventDefault(); goBack(); return; }
    if (k === "__pp") { playPause(); return; }            // full screen controls
    if (k === "__next") { doNext(); return; }
    if (k === "__prev") { doPrev(); return; }
    if (k === "__mute") { toggleMute(); return; }
    if (k === "__like") { toggleLike(); return; }
    if (k === "__vol") { setVol(e.v, true); return; }
    if (k === "__volBy") { setVol(curVol() + e.v, true); return; }
    if (k === "F1") { e.preventDefault(); openHelp("keys"); return; }
    if (k === "F5") { e.preventDefault(); post("reload"); toast(t("reloading")); return; }
    if (e.ctrlKey && e.shiftKey && k === "F12") { e.preventDefault(); post("cmd:diag"); return; }   // diagnostics (hidden shortcut)
    if (e.ctrlKey && low === "m") { e.preventDefault(); toggleMini(); return; }
    if (e.ctrlKey && low === "a") { e.preventDefault(); toggleOnTop(); return; }   // like Winamp
    if (e.ctrlKey && low === "o") { e.preventDefault(); setMode("settings"); return; }   // settings (again: back to the bar)
    if (e.ctrlKey && low === "f") { e.preventDefault(); if (S.mode !== "search") setMode("search"); else $("searchInput").focus(); return; }
    if (e.ctrlKey && (k === "=" || k === "+")) { e.preventDefault(); setZoomStep(1); return; }
    if (e.ctrlKey && k === "-") { e.preventDefault(); setZoomStep(-1); return; }
    if (e.ctrlKey && k === "0") { e.preventDefault(); setZoomStep(0); return; }
    if (e.ctrlKey || e.altKey) return;
    switch (k) {
      case " ": e.preventDefault(); playPause(); return;
      case "ArrowRight": e.preventDefault(); if (e.shiftKey) doNext(); else seekBy(5); return;
      case "ArrowLeft": e.preventDefault(); if (e.shiftKey) doPrev(); else seekBy(-5); return;
      case "ArrowUp": e.preventDefault(); setVol(curVol() + (e.shiftKey ? 5 : 1), true); return;      // Shift: 5 % steps
      case "ArrowDown": e.preventDefault(); setVol(curVol() - (e.shiftKey ? 5 : 1), true); return;
      case "/": e.preventDefault(); if (S.mode !== "search") setMode("search"); else $("searchInput").focus(); return;
    }
    switch (low) {
      case "m": toggleMute(); break;
      case "s": shuffle(); break;
      case "r": cycleRepeat(); break;
      case "v": toggleAv(); break;
      case "f": toggleFs(); break;
      case "p": setMode("queue"); break;
      case "e":   // visualizer effect: all effects in full screen, the artwork modes otherwise
        if (S.fs && S.fsKind === "viz") cycleFsViz(e.shiftKey ? -1 : 1);
        else if (!S.pip) cycleViz();
        break;
      case "t": cycleSkin(e.shiftKey ? -1 : 1); break;
      case "l": setMode("lyrics"); break;
      case "g": setMode("eq"); break;
    }
  }
  let altAlone = false;
  document.addEventListener("keydown", e => {
    if (e.key === "Alt") { altAlone = true; e.preventDefault(); return; }
    altAlone = false;
    const tag = (e.target.tagName || "").toLowerCase();
    const typing = tag === "select" || (tag === "input" && e.target.type !== "range" && e.target.type !== "checkbox");
    if (typing && e.key !== "Escape" && e.key !== "F5" && e.key !== "F12") return;   // F5 and diagnostics work even while typing
    if (typing && e.key === "Escape" && e.target.value) {   // Esc first empties the search or filter box
      if (e.target.id === "searchInput") { clearSearch(); return; }
      if (e.target.id === "libFilter") { e.target.value = ""; S.library.filter = ""; renderLibraryList(); return; }
    }
    handleKey(e);
  });
  document.addEventListener("keyup", e => {
    if (e.key === "Alt") { e.preventDefault(); if (altAlone) toggleMenubar(); altAlone = false; }
  });

  // ============================================================ Startup
  i18n.lang = (navigator.language || "es").slice(0, 2);
  if (!I18N[i18n.lang]) i18n.lang = "en";
  i18n.apply();
  renderKeys();
  buildEq(); renderEq();
  renderMeta();
  renderMode();
  setFill(vol);
  requestAnimationFrame(tick);
  post("barh:" + Math.round($("bar").getBoundingClientRect().height));
  sendArt();
  post("ready");
})();
