// Michiamp: the interface. It talks to the C# host through chrome.webview.
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const wv = window.chrome && window.chrome.webview;
  const post = m => { if (wv) wv.postMessage(m); else console.log("[post]", m); };
  const t = k => i18n.t(k);
  const tf = (k, s, n) => t(k).replace("%s", s == null ? "" : s).replace("%n", n == null ? "" : n);
  // Text for searching: no case and no accents
  const normText = x => String(x || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const store = {
    get(k, d) { try { const v = localStorage.getItem("mb." + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem("mb." + k, JSON.stringify(v)); } catch (e) { } }
  };

  const USED_BEFORE = (() => { try { return Object.keys(localStorage).some(k => k.indexOf("mb.") === 0); } catch (e) { return true; } })();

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
    pl: { lists: null, loading: false, error: false, at: 0, openId: "", open: null },   // playlists of the account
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
    nativeMenuAt(r.left, below === false ? r.top : r.bottom + 2, items, onPick, below === false);
  }
  // up: the menu opens above the point (for controls at the bottom of the screen)
  function nativeMenuAt(x, y, items, onPick, up) {
    const tag = "m" + (++tagSeq);
    pending[tag] = onPick;
    const lines = [`${Math.round(x)},${Math.round(y)},${tag}${up ? ",up" : ""}`]
      .concat(items.map(it => `${it.level || 0}\t${it.id || ""}\t${it.flags || ""}\t${clean(it.label)}`));
    post("nmenu:" + lines.join("\n"));
  }
  function ask(text, def, withInput) {
    return new Promise(res => {
      const tag = "p" + (++tagSeq);
      pending[tag] = res;
      post((withInput ? "prompt:" : "confirm:") + [tag, text.replace(/\n/g, "\u2028"), def || "", t("ok"), t("cancel")].map(clean).join("\t"));   // U+2028: line break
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
    if (S.titleText !== tt + "|" + S.ticker) { S.titleText = tt + "|" + S.ticker; setTitleText(tt); }   // the artist is already below
    if (subHtml != null) sub.innerHTML = subHtml; else sub.textContent = ss;
    renderUpdate();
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
    setKey($("repeatBtn"), rep === "ALL", rep === "ONE");
    $("repeatBtn").title = t(rep === "ONE" ? "repeatOne" : rep === "ALL" ? "repeatAll" : "repeatOff");
    setKey($("shuffleBtn"), S.local ? S.localOpts.shuffle : !!(st && st.shuffle), false);

    const like = st && st.like;
    $("rateBtns").hidden = !(st && st.hasTrack && like != null && st.loggedIn !== false);
    $("likeUse").setAttribute("href", like === "LIKE" ? "#i-like" : "#i-like-o");
    $("likeBtn").classList.toggle("on", like === "LIKE");
    pressed($("likeBtn"), like === "LIKE"); pressed($("dislikeBtn"), like === "DISLIKE");
    $("dislikeUse").setAttribute("href", like === "DISLIKE" ? "#i-dislike" : "#i-dislike-o");
    $("dislikeBtn").classList.toggle("on", like === "DISLIKE");
    renderFsInfo();
    $("addBtn").hidden = $("shareBtn").hidden = !(d && d.hasTrack && d.videoId);

    const v = curVol();
    const muted = !!(st && (st.muted || v === 0));
    $("volUse").setAttribute("href", muted ? "#i-mute" : "#i-vol");
    if (!S.volDragging) { $("vol").value = v; setFill($("vol")); $("fsVol").value = v; setFill($("fsVol")); }
    $("vol").title = $("fsVol").title = `${t("volume")} ${v}%`;
    $("fsVolUse").setAttribute("href", muted ? "#i-mute" : "#i-vol");

    const hasVid = !!(st && st.hasTrack && (st.avAvail || st.showVideo));
    $("avBtn").hidden = !hasVid;
    $("avBtn").classList.toggle("on", !!(st && ((st.avAvail && st.videoMode) || (!st.avAvail && st.showVideo && !S.videoHidden))));

    markPlayingList();
    updatePip();
    updateViz();
  }

  // ---- New version: the notice takes the line of the artist, once per version. The rest of the bar works as always.
  // It goes away with the next song (at least 20 s on screen) or with the X, and a dot stays on the Settings button.
  const UPD_SECONDS = 20;
  let updHtml = "", updShown = 0, updSong = null;
  const updFor = (key, v) => t(key).replace("{0}", v);
  function updNotice() {
    const u = S.upd, st = S.st;
    if (!u || S.mini || S.fs || !$("loginBtn").hidden || (st && st.ad)) return "";   // signing in goes first
    const x = `<button class="updX" data-upd="seen" title="${esc(t("updHide"))}" aria-label="${esc(t("updHide"))}">✕</button>`;
    const text = s => `<span id="updText">${esc(s)}</span>`;
    if (u.state === "down") return text(updFor("updDown", u.found || "")) + `<span id="updBar"><i></i></span><span id="updPct"></span><button class="link" data-upd="cancel">${esc(t("cancel"))}</button>`;
    if (u.state === "install") return text(updFor("updInstall", u.found));
    if (u.state === "fail") return `<span id="updText" title="${esc(updFor("updFail", u.now))}">${esc(t("updFailed"))}</span><button class="btn" data-upd="go">${esc(t("updRetry"))}</button>` + x;
    if (u.state === "ready" && u.found && !u.seen)
      return text(updFor("updReady", u.found)) + `<button class="btn" data-upd="go">${esc(t(u.portable ? "updGet" : "updGo"))}</button><button class="link" data-upd="notes">${esc(t("updNews"))}</button>` + x;
    return "";
  }
  function renderUpdate() {
    const box = $("upd"), html = updNotice(), u = S.upd;
    if (html !== updHtml) { updHtml = html; box.innerHTML = html; }
    box.hidden = !html;
    $("sub").classList.toggle("upd", !!html);
    if (html && u.state === "down") { $("updBar").firstElementChild.style.width = u.percent + "%"; $("updPct").textContent = u.percent + " %"; }
    if (html) fitUpdate();
  }
  // Narrow window or long language: a shorter text, then without "What's new"; the text is cut last
  function fitUpdate() {
    const u = S.upd, text = $("updText"), notes = $("upd").querySelector("[data-upd=notes]");
    if (!notes) return;
    const cut = () => text.scrollWidth > text.clientWidth + 1;
    notes.hidden = false;
    text.textContent = text.title = updFor("updReady", u.found);
    if (cut()) text.textContent = t("versionLabel") + " " + u.found;
    if (cut()) notes.hidden = true;
  }
  setInterval(() => {
    if (!S.upd || S.upd.state !== "ready" || $("upd").hidden || document.hidden) return;
    const id = (S.st && S.st.videoId) || "";
    if (!updSong) updSong = id;
    if ($("upd").matches(":hover, :focus-within")) return;
    if (++updShown >= UPD_SECONDS && id && id !== updSong) updateAct("seen");
  }, 1000);
  function updateAct(what) {
    if (what === "seen" && S.upd) { S.upd.seen = true; if (S.upd.state === "fail") S.upd.state = S.upd.found ? "ready" : "idle"; onUpdate(S.upd); }
    post("update:" + what);
  }
  function onUpdate(u) {
    if (!S.upd || S.upd.found !== u.found) { updShown = 0; updSong = null; }
    S.upd = u;
    const has = u.state !== "off" && !!u.found, busy = u.state === "down" || u.state === "install" || u.state === "checking";
    const gear = document.querySelector(".tb[data-mode=settings]");
    gear.classList.toggle("dot", has);
    gear.title = has ? updFor("updReady", u.found) : t("settings");
    $("updSet").hidden = u.state === "off";
    $("updNow").textContent = "Michiamp " + u.now;
    const last = u.last ? new Date(u.last).toLocaleString(i18n.lang, { dateStyle: "medium", timeStyle: "short" }) : "";
    $("updState").textContent = u.state === "checking" ? t("updChecking") : u.state === "nocheck" ? t("updNoCheck") : u.state === "down" ? updFor("updDown", u.found) + " " + u.percent + " %" :
      u.state === "install" ? updFor("updInstall", u.found) : u.state === "fail" ? updFor("updFail", u.now) : has ? updFor("updNew", u.found) : last ? updFor("updOk", last) : t("updNoYet");
    $("updNotes").hidden = !has || busy;
    const b = $("updBtn"), go = has && u.state !== "nocheck" && u.state !== "checking";
    b.textContent = u.state === "down" ? t("cancel") : go ? t(u.portable ? "updGet" : "updGo") : t("updCheck");
    b.classList.toggle("ghost", !go || u.state === "down");
    b.disabled = u.state === "checking" || u.state === "install";
    b.dataset.upd = u.state === "down" ? "cancel" : go ? "go" : "check";
    renderUpdate();
  }
  $("upd").addEventListener("click", e => { const b = e.target.closest("[data-upd]"); if (b) updateAct(b.dataset.upd); });
  $("updBtn").onclick = e => updateAct(e.currentTarget.dataset.upd);
  $("updNotes").onclick = () => updateAct("notes");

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
      renderFmt();
      const seek = $("seek");
      seek.value = dur ? Math.round(cur / dur * 1000) : 0;
      seek.setAttribute("aria-valuetext", fmt(cur));
      setFill(seek);
      if (S.fs && S.fsKind === "viz") {
        $("fsTime").textContent = `${fmt(cur)} / ${fmt(dur)}`;
        if (!S.fsSeeking) $("fsCur").textContent = fmt(cur);
        $("fsDur").textContent = fmt(dur);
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
    else if (a === "stop") doStop();
    else if (a === "mute") toggleMute();
    else if (a === "like") toggleLike();
    else if (a === "dislike") toggleDislike();
    else if (a === "repeat") cycleRepeat();
    else if (a === "shuffle") shuffle();
    else if (a === "av") toggleAv();
    else if (a === "more") { const r = b.getBoundingClientRect(); moreMenu(r.left, r.top, false); }
    else if (a === "mode") toggleFxMenu();
  });
  $("fxMenu").addEventListener("click", e => {
    e.stopPropagation();
    const b = e.target.closest("button[data-fx]");
    if (b) { setFsViz(b.dataset.fx, false); toggleFxMenu(false); }
  });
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
  const FIT_ORDER = ["balance", "stopBtn", "shareBtn", "rateBtns", "addBtn"];
  let lastMinW = 0;
  function fitCtrl() {
    const ctrl = $("ctrl");
    FIT_ORDER.forEach(id => $(id).classList.remove("fitHide"));
    if (S.mini || S.fs) return;
    const cw = ctrl.clientWidth;
    if (cw > 0) {
      // Measure with every optional button counted, so the minimum stays the same for songs, videos and no track
      const opt = ["avBtn", "rateBtns", "shareBtn", "addBtn"].map(id => [$(id), $(id).hidden]);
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
  const FS_MODES = ["bars", "fine", "scope", "mirror", "radial", "area", "ripple", "led", "stargaze", "flow", "warp"];
  const DATA_OF = { bars: "bars", fine: "fine", wave: "wave", scope: "wave", mirror: "fine", radial: "fine", area: "fine", ripple: "bars", led: "bars", stargaze: "fine", flow: "bars", warp: "bars", off: "bars" };
  const MODE_NAME = { bars: "mBars", fine: "mFine", scope: "mScope", mirror: "mMirror", radial: "mRadial", area: "mArea", ripple: "mRipple", led: "mLed", stargaze: "mStargaze", flow: "mFlow", warp: "mWarp" };
  // Effects that move by themselves: drawn on every screen refresh (smooth), not only when audio data arrives
  const SMOOTH_FX = { stargaze: 1 };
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
    viz.rings = []; viz.parts = null; viz.stars = null; viz.hist = null; viz.scene = null;
    syncVizData();
    kickFxLoop();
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
    if (st && st.playing) S.playedAt = performance.now();
    if (on !== S.vizSent) { S.vizSent = on; post("cmd:viz|" + (on ? 1 : 0)); if (!on) clearViz(); }
    kickFxLoop();
  }
  let fxRaf = 0, fxLast = 0;
  // The stargazing scene goes on without music (the cat falls asleep), but drawn less often
  const fxLoopOn = () => fsVizOn() && !!SMOOTH_FX[S.fsVizMode] && (S.vizSent || (S.fsVizMode === "stargaze" && document.visibilityState === "visible"));
  function fxLoop(now) {
    fxRaf = 0;
    if (!fxLoopOn()) return;
    if (S.vizSent || !(now - fxLast < 45)) { fxLast = now; drawVizOn($("fsCanvas"), true); }
    fxRaf = requestAnimationFrame(fxLoop);
  }
  function kickFxLoop() { if (!fxRaf && fxLoopOn()) fxRaf = requestAnimationFrame(fxLoop); }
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
    if (S.fs && S.fsKind === "viz") { if (SMOOTH_FX[S.fsVizMode]) kickFxLoop(); else drawVizOn($("fsCanvas"), true); }
  }
  const SILENCE = new Array(48).fill(0);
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
    const vals = !viz.vals.length && style === "stargaze" ? SILENCE : viz.vals, n = vals.length;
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

    stargaze(g, W, H, vals, bass, dt, now, dpr, cols) { stargaze(g, W, H, vals, bass, dt, now, dpr, cols); },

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

  // ---- Music measures for the stargazing cat
  // bass / treble / energy from the spectrum, and "kick": 1 on a beat (the bass jumps clearly above its
  // recent average: kick drum, bass hits), falling to 0 in about a third of a second
  function beat(vals, bass, dt) {
    const n = vals.length;
    const energy = vals.reduce((x, y) => x + y, 0) / n;
    const t0 = Math.floor(n * 0.66), treble = vals.slice(t0).reduce((x, y) => x + y, 0) / Math.max(1, n - t0);
    viz.bAvg = viz.bAvg == null ? bass : viz.bAvg + (bass - viz.bAvg) * Math.min(1, dt * 3);
    viz.kick = Math.max(0, (viz.kick || 0) - dt * 3.2);
    viz.since = (viz.since || 0) + dt;
    let hit = 0;
    if (bass > 0.2 && bass > viz.bAvg * 1.3 + 0.04 && viz.since > 0.22) {
      hit = Math.min(1, 0.35 + (bass - viz.bAvg) * 4);   // strength of this beat
      viz.kick = 1; viz.since = 0;
    }
    return { energy, treble, hit, kick: viz.kick };
  }

  // The black hole in the sky of the stargazing cat, small and far away (bh-gl.js): drawn apart, 30 times per second at
  // most, and copied to c. Until it is ready (or without WebGL 2) the scene shows a picture of it.
  let bhFar;           // undefined: not tried yet; null: not available
  function farHole(S, px, m, dt) {
    if (bhFar === undefined) {
      const cv = document.createElement("canvas"), c = document.createElement("canvas");
      let gl = null;
      try { gl = window.MichiBlackHole ? window.MichiBlackHole.create(cv) : null; } catch (e) { gl = null; }
      bhFar = gl && { gl, cv, c, on: false, t: 0, phase: 40, flow: 0 };
    }
    const F = bhFar;
    if (!F) return null;
    if (F.gl.lost()) { bhFar = null; return null; }
    const h = Math.max(120, Math.round(px)), w = Math.round(h * 16 / 9);
    if (F.cv.width !== w || F.cv.height !== h) { F.cv.width = F.c.width = w; F.cv.height = F.c.height = h; F.on = false; }
    F.phase += dt * (1.1 + m.energy * 2.4 + m.kick * 1.5); F.flow += dt * (0.6 + m.energy * 1.5); F.t += dt;
    if (F.t > 0.03) {
      F.t = 0;
      const ok = F.gl.draw({ phase: F.phase, flow: F.flow, kick: m.kick * 0.6, energy: m.energy * 0.7, time: F.phase * 0.6 });
      if (ok === false) { bhFar = null; return null; }
      if (ok && F.gl.ready()) { F.c.getContext("2d").drawImage(F.cv, 0, 0); F.on = true; }
    }
    return F.on ? F.c : null;
  }
  // ---- Stargazing cat: Michiamp's cat sits on a hill with its headphones on and looks at the sky while it
  // listens. A giant ringed planet rises close behind the mountains (it turns very, very slowly, with its rings), a small
  // blue planet and a small black hole hang far away (the black hole flashes with strong bass), the moon has the
  // real phase of tonight, faint shooting stars cross the far sky on the beat and now and
  // then a comet drifts slowly by. Fireflies float over the grass. The cat has a life of its own (see CAT_CELLS).
  // The giant planet turns once every 4 hours of the clock (Saturn takes 10 and a half), so it shows another side to
  // whoever leaves Michiamp open, or comes back later
  const PLANET_DAY = 4 * 3600 * 1000;
  const planetSkin = { img: null, data: null };          // img/planet.webp: longitude across; latitude down, from the pole to a little under the equator
  function planetMap() {
    if (!planetSkin.img) { planetSkin.img = new Image(); planetSkin.img.src = "img/planet.webp"; }
    const im = planetSkin.img;
    if (!planetSkin.data && im.complete && im.naturalWidth) {
      const c = document.createElement("canvas"); c.width = im.naturalWidth; c.height = im.naturalHeight;
      const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(im, 0, 0); planetSkin.data = g.getImageData(0, 0, c.width, c.height);
    }
    return planetSkin.data;
  }
  // The part of the sphere in sight. Where each of its points falls on the map is worked out once; the picture is made
  // a few rows per frame in a second canvas, and they are swapped when it is whole. Its axis is the one of the rings
  function planetFace(GP, W, H) {
    const y0 = Math.max(0, Math.floor(GP.y - GP.r)), w = Math.ceil(Math.min(W, GP.x + GP.r)), h = Math.ceil(H * 0.86 - y0), q = Math.max(0.75, H / 1100);
    const cw = Math.ceil(w / q), ch = Math.ceil(h / q), lon = new Float32Array(cw * ch), lat = new Float32Array(cw * ch);
    const inc = Math.asin(GP.flat), ci = Math.cos(inc), si = Math.sin(inc), ct = Math.cos(GP.tilt), st = -Math.sin(GP.tilt);
    for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) {
      const a = (i * q - GP.x) / GP.r, b = (y0 + j * q - GP.y) / GP.r, d = a * a + b * b, k = j * cw + i;
      if (d >= 1.02) { lat[k] = -1; continue; }
      const X = a * ct - b * st, Y = a * st + b * ct, z = Math.sqrt(Math.max(0, 1 - d));
      lat[k] = Math.min(0.999, (0.5 - Math.asin(Math.max(-1, Math.min(1, z * si - Y * ci))) / Math.PI) / 0.56);
      lon[k] = Math.atan2(X, Y * si + z * ci) / 6.28318;
    }
    const bufs = [0, 1].map(() => { const c = document.createElement("canvas"); c.width = cw; c.height = ch; return c; });
    const im = bufs[0].getContext("2d").createImageData(cw, ch), D = im.data;
    let front = null, back = 0, row = 0, turn = 0;
    const rows = (M, n) => {
      const T = M.data, mw = M.width, mh = M.height, end = Math.min(ch, row + n);
      if (!row) turn = Date.now() % PLANET_DAY / PLANET_DAY;
      for (let k = row * cw; k < end * cw; k++) {
        const o = k * 4; if (lat[k] < 0) { D[o + 3] = 0; continue; }
        let u = (lon[k] - turn) % 1; if (u < 0) u += 1;
        u *= mw; const v = Math.min(mh - 1.01, lat[k] * mh), ux = Math.min(mw - 1, u | 0), vy = v | 0, fu = u - ux, fv = v - vy;
        const p = (vy * mw + ux) * 4, p1 = (vy * mw + (ux + 1) % mw) * 4, p2 = p + mw * 4, p3 = p1 + mw * 4;
        for (let m = 0; m < 3; m++) { const t = T[p + m] + (T[p1 + m] - T[p + m]) * fu, l = T[p2 + m] + (T[p3 + m] - T[p2 + m]) * fu; D[o + m] = t + (l - t) * fv; }
        D[o + 3] = 255;
      }
      row = end;
      if (row < ch) return;
      bufs[back].getContext("2d").putImageData(im, 0, 0); front = bufs[back]; back = 1 - back; row = 0;
    };
    return g => {
      const M = planetMap();
      if (M) rows(M, front ? Math.ceil(ch / 60) : ch);              // the first time, all of it
      if (front) { g.save(); g.beginPath(); g.arc(GP.x, GP.y, GP.r, 0, Math.PI * 2); g.clip(); g.drawImage(front, 0, y0, cw * q, ch * q); g.restore(); }
    };
  }
  // Real constellations, as they are seen from the southern half of the world: the Southern Cross with its two
  // pointers, and Orion (looking north, upside down) or Scorpius, which are never up together. No lines: they are
  // there for those who know them. Each star: right ascension (hours), declination, magnitude, color
  const CONST = {
    cross: { ra: 12.52, dec: -60.1, k: 12.5, flip: 1, stars: [[12.443, -63.099, 0.8], [12.795, -59.689, 1.25], [12.519, -57.113, 1.6, "255,160,120"], [12.252, -58.749, 2.8], [12.356, -60.401, 3.6, "255,196,140"],
      [14.660, -60.834, -0.3, "255,240,210"], [14.064, -60.373, 0.6]] },
    orion: { ra: 5.58, dec: 0, k: 9.6, flip: -1, stars: [[5.919, 7.407, 0.5, "255,160,120"], [5.242, -8.202, 0.1], [5.419, 6.350, 1.6], [5.533, -0.299, 2.2], [5.604, -1.202, 1.7], [5.679, -1.943, 1.8], [5.796, -9.670, 2.1],
      [5.586, 9.934, 3.4], [5.591, -5.910, 2.8], [5.588, -5.39, 2.9, "255,190,220"], [5.587, -4.6, 3.8]] },
    scorpius: { ra: 16.85, dec: -32, k: 8.4, flip: 1, stars: [[16.490, -26.432, 1.0, "255,160,120"], [16.091, -19.805, 2.6], [16.006, -22.622, 2.3], [15.981, -26.114, 2.9], [16.353, -25.593, 2.9], [16.598, -28.216, 2.8],
      [16.836, -34.293, 2.3, "255,196,140"], [16.864, -38.047, 3.0], [16.910, -42.361, 3.6, "255,196,140"], [17.203, -43.239, 3.3], [17.622, -42.998, 1.9], [17.793, -40.127, 3.0], [17.708, -39.030, 2.4], [17.560, -37.104, 1.6], [17.513, -37.296, 2.7]] }
  };
  function placeConst(name, cx, cy, u) {
    const C = CONST[name], rad = Math.PI / 180, d0 = C.dec * rad;
    return C.stars.map(([ra, dec, mag, col]) => {
      const a = (ra - C.ra) * 15 * rad, d = dec * rad, c = Math.sin(d0) * Math.sin(d) + Math.cos(d0) * Math.cos(d) * Math.cos(a), k = C.flip * C.k * u / rad / c;
      return { name, x: cx - k * Math.cos(d) * Math.sin(a), y: cy - k * (Math.cos(d0) * Math.sin(d) - Math.sin(d0) * Math.cos(d) * Math.cos(a)),
               z: Math.max(1.05, 2.5 - mag * 0.42) * u, col: col || "190,214,255", p: rnd(0, 6.3), a: Math.max(0.6, 1 - mag * 0.07) };
    });
  }
  function drawConst(g, S, T, treble, dt) {
    // Orion or Scorpius, one for each song; one fades out as the other comes in
    const id = S.song || ""; let h = 0; for (let i = 0; i < id.length; i++) h = h * 31 + id.charCodeAt(i) | 0;
    const want = h & 1 ? 1 : 0;
    S.south = S.south == null ? want : S.south + Math.max(-dt / 4, Math.min(dt / 4, want - S.south));
    for (const s of S.consts) {
      const on = s.name === "cross" ? 1 : s.name === "orion" ? 1 - S.south : S.south;
      if (on <= 0) continue;
      const tw = on * s.a * (0.88 + 0.12 * Math.sin(T * 1.7 + s.p) + treble * 0.15 * Math.sin(T * 9 + s.p));
      g.globalAlpha = Math.min(1, 0.55 * tw); g.drawImage(glowSprite(s.col), s.x - s.z * 3.4, s.y - s.z * 3.4, s.z * 6.8, s.z * 6.8);
      g.globalAlpha = Math.min(1, tw); g.fillStyle = "#fff"; g.beginPath(); g.arc(s.x, s.y, s.z * 0.8, 0, Math.PI * 2); g.fill();
    }
    g.globalAlpha = 1;
  }
  // Is that place of the sky on the lit part of the moon?
  function onLitMoon(mo, p, x, y) {
    const dx = (x - mo.x) / mo.r, dy = (y - mo.y) / mo.r;
    if (p < 0 || dx * dx + dy * dy >= 1) return false;
    const k = Math.cos(p * Math.PI * 2) * Math.sqrt(1 - dy * dy);
    return p < 0.5 ? dx > k : dx < -k;
  }
  function stargazeSetup(W, H) {
    const u = H / 810, rand = (a, b) => a + Math.random() * (b - a);
    const S = { W, H, u, meteors: [], en: 0, bhFlash: 0, comet: null, cometT: rnd(10, 60), song: null, fall: 0, ringA: rnd(0, 6.3), moonP: -1 };
    S.horizon = H * 0.74;
    S.catX = W * 0.25; S.catY = H * 0.8;
    S.hillY = x => Math.min(S.catY + 46 * u * Math.pow((x - S.catX) / (W * 0.3), 2), H * 0.93);
    const canvas = () => { const c = document.createElement("canvas"); c.width = W; c.height = H; return c; };

    // Sky (drawn once): gradient, milky way, faint stars
    const sky = canvas();
    let g = sky.getContext("2d");
    const gr = g.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, "#03030c"); gr.addColorStop(0.45, "#0b0a24"); gr.addColorStop(0.72, "#251440"); gr.addColorStop(1, "#08050f");
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 2600; i++) {                               // milky way: a band of fine dust across the sky
      const t = Math.random(), x = t * W, yc = H * (0.62 - 0.5 * t), y = yc + (Math.random() + Math.random() - 1) * H * 0.09;
      g.globalAlpha = rand(0.05, 0.3); g.fillStyle = Math.random() < 0.2 ? "#c9b8ff" : "#ffffff";
      g.fillRect(x, y, rand(0.6, 1.6) * u, rand(0.6, 1.6) * u);
    }
    const mw = g.createLinearGradient(0, H * 0.62, W, H * 0.12);
    mw.addColorStop(0, "rgba(120,90,200,0)"); mw.addColorStop(0.5, "rgba(150,120,230,0.07)"); mw.addColorStop(1, "rgba(120,90,200,0)");
    g.globalAlpha = 1; g.fillStyle = mw; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 900; i++) { g.globalAlpha = rand(0.15, 0.6); g.fillStyle = "#fff"; const z = rand(0.6, 1.4) * u; g.fillRect(rand(0, W), rand(0, S.horizon), z, z); }
    g.globalAlpha = 1;
    S.sky = sky;

    // The giant planet, close: rising behind the mountains on the left, only its top visible. Its bands follow its
    // rings. Its shadows and the even bands of the rings are drawn once; its skin turns, and so do the clumps in the rings.
    const GP = S.gp = { r: 540 * u, x: W * 0.03, y: H * 1.06, tilt: -0.44, flat: 0.17 };
    GP.face = planetFace(GP, W, H);
    const body = document.createElement("canvas"); body.width = body.height = Math.ceil(GP.r * 2 + 8);
    {
      const p = body.getContext("2d"), m = body.width / 2, r = GP.r;
      // It is night: the planet is dim, lit only from the upper right (a bright crescent), with a thin haze on the rim
      p.fillStyle = "rgba(24,14,48,0.45)"; p.beginPath(); p.arc(m, m, r, 0, Math.PI * 2); p.fill();
      const sh = p.createRadialGradient(m + r * 0.7, m - r * 0.7, r * 0.05, m + r * 0.35, m - r * 0.35, r * 1.4);
      sh.addColorStop(0, "rgba(255,246,225,0.22)"); sh.addColorStop(0.3, "rgba(0,0,0,0)"); sh.addColorStop(0.62, "rgba(10,6,25,0.6)"); sh.addColorStop(1, "rgba(5,3,14,0.95)");
      p.globalAlpha = 1; p.fillStyle = sh; p.beginPath(); p.arc(m, m, r, 0, Math.PI * 2); p.fill();
      const rim = p.createRadialGradient(m, m, r * 0.95, m, m, r);
      rim.addColorStop(0, "rgba(255,228,185,0)"); rim.addColorStop(1, "rgba(255,228,185,0.3)");
      p.fillStyle = rim; p.fill();
    }
    // Rings: even bands (with a dark gap) drawn once, behind and in front of the planet
    const ringCols = ["#efe3c8", "#cdb893", "#ad9774", "#f5ecda", "#bfa982"];
    GP.bands = [];
    for (let rr = 1.4; rr < 2.15; rr += rand(0.006, 0.02)) {
      if (rr > 1.76 && rr < 1.82) continue;                      // the big gap
      GP.bands.push({ r: rr, w: rand(3, 10) * u, a: rand(0.05, 0.2) * (rr > 2.02 ? (2.15 - rr) / 0.13 : 1), c: ringCols[Math.random() * ringCols.length | 0] });
    }
    GP.clumps = [];
    for (let i = 0; i < 70; i++) GP.clumps.push({ r: rand(1.42, 2.1), w: rand(5, 16) * u, a0: rand(0, 6.3), len: rand(0.04, 0.2), a: rand(0.04, 0.12), dark: Math.random() < 0.4 });
    const ringsBack = canvas(), ringsFront = canvas();
    const ringHalf = (front, clumpsAt) => {
      g.save(); g.translate(GP.x, GP.y); g.rotate(GP.tilt); g.scale(1, GP.flat);
      g.beginPath(); g.rect(-W * 4, front ? 0 : -W * 4, W * 8, W * 4); g.clip();
      if (clumpsAt == null) for (const b of GP.bands) { g.globalAlpha = b.a; g.strokeStyle = b.c; g.lineWidth = b.w; g.beginPath(); g.arc(0, 0, GP.r * b.r, 0, Math.PI * 2); g.stroke(); }
      else for (const c of GP.clumps) {
        const a = c.a0 + clumpsAt * Math.pow(1.4 / c.r, 1.5);        // inner ring particles go round faster
        g.globalAlpha = c.a; g.strokeStyle = c.dark ? "#1a1222" : "#fff6e2"; g.lineWidth = c.w;
        g.beginPath(); g.arc(0, 0, GP.r * c.r, a, a + c.len); g.stroke();
      }
      g.restore(); g.globalAlpha = 1;
    };
    g = ringsBack.getContext("2d"); ringHalf(false);
    g = ringsFront.getContext("2d"); ringHalf(true);
    Object.assign(GP, { body, ringsBack, ringsFront });
    S.ringHalf = (gg, front, at) => { const keep = g; g = gg; ringHalf(front, at); g = keep; };

    // Land in three layers, from far to near: two mountain ridges and the hill. The ground of each is drawn once; its
    // pines (and the grass of the hill) are drawn every frame, because the wind moves them.
    const ridgeY = (x, base, amp, seed) => base - amp * (0.5 + 0.3 * Math.sin(x / (170 * u) + seed) + 0.2 * Math.sin(x / (61 * u) + seed * 2));
    S.windDir = Math.random() < 0.5 ? 1 : -1;                      // the wind always blows the same way
    const layer = (col, yOf, trees, grass) => {
      const c = document.createElement("canvas"), y0 = Math.floor(S.horizon - 80 * u);
      c.width = W; c.height = Math.max(1, Math.ceil(H - y0));
      const p = c.getContext("2d");
      p.translate(0, -y0); p.fillStyle = col; p.beginPath(); p.moveTo(0, H);
      for (let x = 0; x <= W + 8 * u; x += 8 * u) p.lineTo(x, yOf(x));
      p.lineTo(W, H); p.closePath(); p.fill();
      return { img: c, y0, col, trees: trees.map(([x, y, h]) => ({ x, y, h, p: rand(0, 6.3) })), grass: grass || [] };
    };
    const farPines = (n, base, amp, seed, k) => Array.from({ length: n }, () => { const x = rand(W * 0.3, W); return [x, ridgeY(x, base, amp, seed) + 3 * u, rand(10, 26) * u * k]; });
    const grass = Array.from({ length: 160 }, () => { const x = rand(0, W * 0.75); return { x, y: S.hillY(x) + 2 * u, h: rand(6, 16) * u, a: rand(-4, 4) * u, b: rand(-6, 6) * u }; });
    const r1 = S.horizon, r2 = S.horizon + 25 * u;
    S.layers = [
      layer("#1a1030", x => ridgeY(x, r1, 70 * u, 1), farPines(40, r1, 70 * u, 1, 0.8)),
      layer("#120b22", x => ridgeY(x, r2, 45 * u, 4), farPines(30, r2, 45 * u, 4, 1.3)),
      layer("#07050d", S.hillY, [], grass)
    ];
    // Near pines, drawn bough by bough: a giant one next to the cat (its top is out of sight) and a few more
    S.boughs = boughSprites(u);
    S.pines = [[0.535, 150], [0.47, 280], [0.505, 205], [0.93, 170], [0.9, 240], [0.07, 740]].map(([fx, fh]) => nearPine(W * fx, S.hillY(W * fx) + 8 * u, fh * u, u));
    S.leaves = []; S.leafT = rnd(5, 20);
    // Satellites cross now and then; a train of new ones (a row of dots, like Starlink's), very rarely
    S.sats = []; S.satT = rnd(20, 90); S.trainT = rnd(180, 720);

    // Twinkling stars (drawn every frame)
    S.stars = [];
    for (let i = 0; i < 170; i++) S.stars.push({ x: rand(0, W), y: rand(0, S.horizon * 0.95), z: rand(1, 2.4) * u, p: rand(0, 6.3), s: rand(0.5, 2.5), c: Math.random() < 0.25 ? "#bcd2ff" : Math.random() < 0.2 ? "#ffd9b0" : "#ffffff" });
    S.consts = [...placeConst("cross", W * 0.72, H * 0.325, u), ...placeConst("orion", W * 0.425, H * 0.17, u), ...placeConst("scorpius", W * 0.425, H * 0.17, u)];
    const near = (a, d) => S.consts.some(b => Math.hypot(a.x - b.x, a.y - b.y) < d * u);
    S.stars = S.stars.filter(a => !near(a, 13));                    // nothing that could be taken for one of theirs
    for (const a of S.stars) if (near(a, 70)) a.z = Math.min(a.z, 1.2 * u);
    // The small blue planet (no rings)
    {
      const r = 20 * u, c = document.createElement("canvas"); c.width = c.height = Math.ceil(r * 2 + 4);
      const p = c.getContext("2d"), m = c.width / 2;
      p.beginPath(); p.arc(m, m, r, 0, Math.PI * 2); p.clip();
      const pg = p.createLinearGradient(m - r, m - r, m + r, m + r); pg.addColorStop(0, "#a6dcff"); pg.addColorStop(1, "#2b4f8f");
      p.fillStyle = pg; p.fillRect(0, 0, c.width, c.height);
      for (let i = 0; i < 6; i++) { p.globalAlpha = rand(0.08, 0.2); p.fillStyle = "#fff"; p.fillRect(0, m - r + Math.random() * 2 * r, c.width, rand(1, 3) * u); }
      const sh = p.createRadialGradient(m + r * 0.4, m - r * 0.4, r * 0.1, m, m, r * 1.05);
      sh.addColorStop(0, "rgba(255,255,255,0.15)"); sh.addColorStop(0.6, "rgba(0,0,0,0)"); sh.addColorStop(1, "rgba(0,0,0,0.75)");
      p.globalAlpha = 1; p.fillStyle = sh; p.fillRect(0, 0, c.width, c.height);
      S.blue = { x: W * 0.5, y: H * 0.3, r, img: c };
    }
    // The side of the moon that the Earth sees, from the map of NASA (img/moon.webp); drawMoon lights it by its phase
    const mr = 54 * u, mc = document.createElement("canvas"); mc.width = mc.height = Math.ceil(mr * 2 + 4);
    const mg = mc.getContext("2d"), mm = mc.width / 2, mi = new Image();
    mg.fillStyle = "#b9b4a8"; mg.beginPath(); mg.arc(mm, mm, mr, 0, Math.PI * 2); mg.fill();   // until it loads
    mi.onload = () => { mg.imageSmoothingQuality = "high"; mg.clearRect(0, 0, mc.width, mc.height); const q = mr * 1.006; mg.drawImage(mi, mm - q, mm - q, q * 2, q * 2); };   // (the picture has a thin empty edge)
    mi.src = "img/moon.webp";
    S.moon = { x: W * 0.86, y: H * 0.24, r: mr, img: mc };
    // The small black hole far away
    S.bh = { x: W * 0.64, y: H * 0.14, w: 132 * u };
    S.bhImg = new Image(); S.bhImg.src = "img/blackhole-small.webp";
    // Fireflies: tiny dots that wander slowly over the grass and blink
    S.flies = [];
    for (let i = 0; i < 24; i++) {
      const x = rand(0, W);
      S.flies.push({ x, y: rand(Math.max(S.horizon + 30 * u, S.hillY(x) - 70 * u), H * 0.97), ax: rand(20, 60) * u, ay: rand(8, 26) * u,
                     fx: rand(0.05, 0.16), fy: rand(0.1, 0.3), p: rand(0, 6.3), bf: rand(0.5, 1.3), bp: rand(0, 6.3), z: rand(1.1, 2) * u });
    }
    return S;
  }
  // The wind at a place: a soft breeze with gusts that travel across the land, so the trees bend one after another
  function windAt(S, x, T) {
    const s = x / (S.W * 0.55) * S.windDir - T * 0.16;             // the gusts move with the wind
    const gust = Math.max(0, Math.sin(s * 6.28) * 0.6 + Math.sin(s * 2.7 + 1.3) * 0.5);
    return 0.25 + 0.75 * gust * gust;
  }
  // Boughs of the near pines, drawn once: a stem that sags, twigs on both sides and needles on every twig. Dark, with
  // the moonlight (from the right) on the upper needles. Two sets: 0 in the shade, 1 in the light
  function boughSprites(u) {
    const L = 150 * u, w = Math.ceil(L * 1.08), h = Math.ceil(L * 0.62), y0 = h * 0.36;
    return [0, 1].map(lit => Array.from({ length: 4 }, () => {
      // thousands of tiny strokes: drawn without the graphics card (faster for this), then copied once
      const work = document.createElement("canvas"), c = document.createElement("canvas"); work.width = c.width = w; work.height = c.height = h;
      const g = work.getContext("2d", { willReadFrequently: true }); g.lineCap = "round";
      const stem = k => [k * L, y0 + L * (0.10 * k * k - 0.03 * Math.sin(k * 3.1))];
      const needles = (x0, yy0, x1, y1, len, side) => {
        const n = Math.max(6, Math.round(Math.hypot(x1 - x0, y1 - yy0) / (1.5 * u))), dir = Math.atan2(y1 - yy0, x1 - x0);
        for (let i = 0; i <= n; i++) for (const s of [-1, 1]) {
          const k = i / n, x = x0 + (x1 - x0) * k, y = yy0 + (y1 - yy0) * k, a = dir + s * rnd(0.45, 0.95), q = len * rnd(0.7, 1.15) * (1 - 0.35 * k);
          const up = -Math.sin(a), glow = lit * Math.max(0, up) * (0.35 + 0.65 * k) * (side < 0 ? 1 : 0.45);
          g.strokeStyle = glow > 0.12 && Math.random() < 0.75 ? `rgb(${14 + 40 * glow | 0},${20 + 56 * glow | 0},${28 + 62 * glow | 0})` : Math.random() < 0.5 ? "#080a11" : "#0c1118";
          g.lineWidth = rnd(0.7, 1.15) * u; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); g.stroke();
        }
      };
      const twigs = 15;
      for (let i = twigs - 1; i >= 0; i--) for (const s of [1, -1]) {
        const k = 0.06 + 0.9 * (i + rnd(-0.3, 0.3)) / twigs, [x, y] = stem(k), a = s * rnd(0.55, 0.85) + (s > 0 ? 0.12 : 0.1), q = L * (s > 0 ? 0.30 : 0.17) * (1 - 0.72 * k) * rnd(0.8, 1.15);
        const x1 = x + Math.cos(a) * q, y1 = y + Math.sin(a) * q;
        g.strokeStyle = "#07080d"; g.lineWidth = 1.5 * u; g.beginPath(); g.moveTo(x, y); g.lineTo(x1, y1); g.stroke();
        needles(x, y, x1, y1, L * 0.05, s);
      }
      g.strokeStyle = "#0a0908"; g.lineWidth = 3 * u; g.beginPath(); g.moveTo(...stem(0)); for (let k = 0.1; k <= 1; k += 0.1) g.lineTo(...stem(k)); g.stroke();
      const e = stem(0.86), f = stem(1); needles(e[0], e[1], f[0], f[1], L * 0.05, -1);
      c.getContext("2d").drawImage(work, 0, 0);
      return { img: c, y0, L };
    }));
  }
  // Where the boughs of a near pine go, from the lowest up (the upper ones cover the ones below)
  function nearPine(x, y, h, u) {
    const n = Math.round(26 + h / (13 * u)), list = [];
    for (let i = 0; i < n; i++) {
      const f = 0.1 + 0.9 * Math.pow(i / (n - 1), 0.92), len = h * (0.012 + 0.2 * Math.pow(1 - f, 0.78));
      for (const s of i % 2 ? [-1, 1] : [1, -1])
        list.push({ f: f + rnd(-0.008, 0.008), s, len: len * rnd(0.82, 1.12), a: 0.34 - 0.95 * Math.pow(f, 2.2) + rnd(-0.09, 0.09), v: Math.random() * 4 | 0, p: rnd(0, 6.3) });
      // boughs that point towards us: short and hanging, they fill the middle
      list.push({ f, s: Math.random() < 0.5 ? 1 : -1, len: len * rnd(0.45, 0.7), a: rnd(0.7, 1.15) - 0.8 * f * f, v: Math.random() * 4 | 0, p: rnd(0, 6.3) });
    }
    return { x, y, h, p: rnd(0, 6.3), list };
  }
  const moonLight = S => (S.moonP < 0 ? 1 : Math.pow((1 - Math.cos(S.moonP * Math.PI * 2)) / 2, 0.8));   // 0 new moon, 1 full
  function drawNearPine(g, S, t, u, T) {
    const ml = moonLight(S);
    const wd = windAt(S, t.x, T), bend = S.windDir * (wd * 0.028 + 0.004 * Math.sin(T * (0.7 + 60 * u / t.h) + t.p));
    const at = f => t.x + bend * t.h * Math.pow(f, 1.8);
    // trunk: wider at the ground, with a little light on the right
    const w = t.h * 0.021 + 1.5 * u, side = (s, k) => { for (let i = 0; i <= 8; i++) { const f = (s > 0 ? i : 8 - i) / 8; g.lineTo(at(f) + s * k * (w * (1 - f) + (f < 0.05 ? w * 0.5 : 0)), t.y - f * t.h); } };
    g.fillStyle = "#0a080b"; g.beginPath(); side(1, 1); side(-1, 1); g.fill();
    g.strokeStyle = "#15111a"; g.lineWidth = Math.max(1, w * 0.16); g.beginPath();
    for (let i = 0; i <= 5; i++) { const f = i / 5 * 0.4; g[i ? "lineTo" : "moveTo"](at(f) + w * 0.62 * (1 - f) + (i ? 0 : w * 0.3), t.y - f * t.h); }
    g.stroke();
    for (const b of t.list) {
      const y = t.y - b.f * t.h;
      if (y < -b.len) continue;                                     // above the screen
      const sp = S.boughs[0][b.v], k = b.len / sp.L;
      // the wind lifts the boughs on the side it blows to and presses the others against the tree; all of them tremble
      const a = b.a - S.windDir * b.s * wd * 0.07 + (0.012 + 0.03 * wd) * Math.sin(T * 1.9 + b.p + b.f * 5) + bend * b.s * b.f;
      g.save(); g.translate(at(b.f), y); g.scale(b.s * k, k); g.rotate(a); g.drawImage(sp.img, 0, -sp.y0);
      if (b.s > 0 && ml > 0.05) { const li = S.boughs[1][b.v]; g.globalAlpha = ml; g.drawImage(li.img, 0, -li.y0); }   // moonlight, from the right
      g.restore();
    }
  }
  // A far pine, only its shape: its top leans with the wind and whose branches tremble a little. bend: how far its top goes (of its height)
  function drawPine(g, px, py, h, u, bend, T, ph) {
    const tiers = 6, w = h * 0.36;
    const at = y => px + bend * h * Math.pow((py - y) / h, 1.8);   // the trunk's place at that height
    const L = [], R = [];
    for (let i = 0; i < tiers; i++) {
      const y = py - h * (0.12 + 0.85 * i / tiers), tw = w * (1 - i / tiers) * 0.5 + u, k = Math.sin(T * 2.3 + ph + i * 1.1) * Math.abs(bend) * h * 0.07;
      const x = at(y), y2 = y - h * 0.6 / tiers;
      L.push([x - tw + k, y + h * 0.02], [at(y2) - tw * 0.4, y2]); R.push([x + tw + k, y + h * 0.02], [at(y2) + tw * 0.4, y2]);
    }
    g.moveTo(px - w * 0.06, py); g.lineTo(px - w * 0.06, py - h * 0.12);
    for (const q of L) g.lineTo(q[0], q[1]);
    g.lineTo(at(py - h), py - h);
    for (let i = tiers - 1; i >= 0; i--) { g.lineTo(R[i * 2 + 1][0], R[i * 2 + 1][1]); g.lineTo(R[i * 2][0], R[i * 2][1]); }
    g.lineTo(px + w * 0.06, py - h * 0.12); g.lineTo(px + w * 0.06, py); g.closePath();
  }
  function drawLand(g, S, u, T, dt) {
    const lean = (x, h, ph) => S.windDir * (windAt(S, x, T) * 0.05 + 0.006 * Math.sin(T * (1.1 + 40 * u / h) + ph));
    for (const l of S.layers) {
      g.drawImage(l.img, 0, l.y0);
      g.fillStyle = l.col; g.beginPath();
      for (const t of l.trees) drawPine(g, t.x, t.y, t.h, u, lean(t.x, t.h, t.p), T, t.p);
      g.fill();
      if (!l.grass.length) continue;
      for (const t of S.pines) drawNearPine(g, S, t, u, T);
      g.strokeStyle = l.col; g.lineWidth = 2 * u; g.lineCap = "round"; g.beginPath();
      for (const b of l.grass) {
        const k = S.windDir * windAt(S, b.x, T) * b.h * 0.45 + Math.sin(T * 2.6 + b.x) * b.h * 0.05;
        g.moveTo(b.x, b.y); g.quadraticCurveTo(b.x + b.a + k * 0.3, b.y - b.h * 0.6, b.x + b.b + k, b.y - b.h);
      }
      g.stroke();
    }
    // Now and then a gust takes a few leaves off one of the near pines: they flutter down with the wind
    S.leafT -= dt;
    if (S.leafT <= 0) {
      S.leafT = rnd(12, 45);
      const near = S.pines, t = near[Math.random() < 0.5 ? near.length - 1 : Math.random() * near.length | 0];
      for (let i = 1 + (Math.random() * 3 | 0); i > 0; i--) {
        const f = rnd(0.2, t.h > S.H * 0.6 ? 0.5 : 0.8);
        S.leaves.push({ x: t.x + rnd(-0.16, 0.16) * (1 - f) * t.h, y: t.y - f * t.h, vy: rnd(13, 22) * u, sp: rnd(0.8, 1.3), p: rnd(0, 6.3), z: rnd(2.8, 4.2) * u, t: -rnd(0, 1.2), down: 0 });
      }
    }
    g.fillStyle = "#6b7a5e";
    S.leaves = S.leaves.filter(l => {
      l.t += dt;
      if (l.t < 0) return true;                                     // they do not all come off at once
      if (!l.down) {
        l.x += (S.windDir * (18 + 55 * windAt(S, l.x, T)) * l.sp + Math.sin(l.t * 2.4 + l.p) * 16) * u * dt;
        l.y += l.vy * (1 + 0.5 * Math.sin(l.t * 4.8 + l.p)) * dt;
        if (l.y >= S.hillY(l.x) + 3 * u) l.down = l.t;
      }
      const rest = l.down ? (l.t - l.down) / 4 : 0;                 // on the ground it fades away
      g.globalAlpha = 0.85 * Math.min(1, l.t * 3) * (1 - rest);
      const a = (l.down || l.t) * 2.2 + l.p;
      g.beginPath(); g.ellipse(l.x, l.y, l.z, l.z * (0.2 + 0.3 * Math.abs(Math.sin(a * 1.3))), a, 0, Math.PI * 2); g.fill();
      return rest < 1 && l.x > -20 * u && l.x < S.W + 20 * u;
    });
    g.globalAlpha = 1;
  }
  // Satellites: steady dots that cross the sky in a straight line; many fade out half way, when they enter the
  // Earth's shadow. They are near the Earth, so they pass in front of the moon and the planets.
  function drawSats(g, S, W, u, dt) {
    const launch = n => {
      const dir = Math.random() < 0.5 ? 1 : -1, v = rnd(42, 62) * u, slope = rnd(-0.22, 0.22), y = S.horizon * (slope > 0 ? rnd(0.08, 0.4) : rnd(0.35, 0.65));
      S.sats.push({ x: dir > 0 ? -5 * u : W + 5 * u, y, vx: dir * v, vy: slope * v, n, gap: rnd(9, 12) * u / v, a: n > 1 ? 0.6 : rnd(0.55, 0.95),
                    end: Math.random() < 0.6 ? rnd(0.45, 0.85) * W / v : 1e9, t: 0 });
    };
    if (!S.sats.length) {
      S.satT -= dt; S.trainT -= dt;
      if (S.trainT <= 0) { S.trainT = rnd(600, 1500); launch(18 + (Math.random() * 9 | 0)); }
      else if (S.satT <= 0) { S.satT = rnd(60, 180); launch(1); }
    }
    S.sats = S.sats.filter(s => {
      s.t += dt;
      let alive = false;
      for (let i = 0; i < s.n; i++) {
        const t = s.t - i * s.gap;                                   // each one follows the same path a moment later
        if (t < 0) { alive = true; continue; }
        const x = s.x + s.vx * t, y = s.y + s.vy * t, a = s.a * Math.max(0, Math.min(1, (s.end - t) / 2.5));
        if (x < -10 * u || x > W + 10 * u || y < -10 * u || a <= 0) continue;
        alive = true;
        // against the bright side of the moon it is only a dark dot; over the dark side the sun still lights it
        const dark = onLitMoon(S.moon, S.moonP, x, y);
        g.fillStyle = dark ? "#1b1822" : "#f4f7ff";
        g.globalAlpha = a * (dark ? 0.95 : s.n > 1 ? 0.8 + 0.2 * Math.sin(i * 2.4) : 1); g.beginPath(); g.arc(x, y, (s.n > 1 ? 1 : 1.35) * u, 0, Math.PI * 2); g.fill();
      }
      return alive;
    });
    g.globalAlpha = 1;
  }
  const glowImgs = {};
  function glowSprite(rgb) {
    if (!glowImgs[rgb]) {
      const c = document.createElement("canvas"); c.width = c.height = 32;
      const x = c.getContext("2d"), gr = x.createRadialGradient(16, 16, 0, 16, 16, 16);
      gr.addColorStop(0, `rgba(${rgb},1)`); gr.addColorStop(0.3, `rgba(${rgb},0.5)`); gr.addColorStop(1, `rgba(${rgb},0)`);
      x.fillStyle = gr; x.fillRect(0, 0, 32, 32);
      glowImgs[rgb] = c;
    }
    return glowImgs[rgb];
  }
  // Real phase of the moon at that time: 0 new, 0.25 first quarter, 0.5 full, 0.75 last quarter. Main terms of
  // Meeus, "Astronomical Algorithms", chapter 48: angle between the moon and the sun as seen from the Earth
  function moonPhase(ms) {
    const T = (ms / 86400000 + 2440587.5 - 2451545) / 36525, sin = a => Math.sin(a * Math.PI / 180);
    const D = 297.8501921 + 445267.1114034 * T, M = 357.5291092 + 35999.0502909 * T, N = 134.9633964 + 477198.8675055 * T;
    const a = D + 6.289 * sin(N) - 2.1 * sin(M) + 1.274 * sin(2 * D - N) + 0.658 * sin(2 * D) + 0.214 * sin(2 * N) + 0.11 * sin(D);
    return ((a / 360) % 1 + 1) % 1;
  }
  function drawMoon(g, mo, p, glow) {
    const { x, y, r, img } = mo, k = Math.cos(p * Math.PI * 2), waxing = p < 0.5, lit = (1 - k) / 2;
    // The dark part is solid, with no stars through it, and the Earth lights it a little (more when the moon is thin)
    g.fillStyle = "#0d0c1f"; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    // The glow is in the air, in front of the moon too: the dark part is never darker than the sky around it
    const halo = g.createRadialGradient(x, y, r * 0.9, x, y, r * 3.2);
    halo.addColorStop(0, `rgba(255,248,220,${0.03 + 0.3 * lit + glow * 0.08 * lit})`); halo.addColorStop(1, "rgba(255,248,220,0)");
    g.fillStyle = halo; g.beginPath(); g.arc(x, y, r * 3.2, 0, Math.PI * 2); g.fill();
    g.globalAlpha = 0.11 * (1 - lit); g.drawImage(img, x - img.width / 2, y - img.height / 2); g.globalAlpha = 1;
    if (lit < 0.005) return;
    g.save();
    g.beginPath();
    g.arc(x, y, r, -Math.PI / 2, Math.PI / 2, !waxing);                                     // the lit half
    const a = Math.abs(k) * r;
    if (waxing) g.ellipse(x, y, a, r, 0, Math.PI / 2, -Math.PI / 2, k > 0);                 // terminator
    else g.ellipse(x, y, a, r, 0, Math.PI / 2, -Math.PI / 2, k < 0);
    g.closePath(); g.clip();
    g.drawImage(img, x - img.width / 2, y - img.height / 2);
    g.restore();
  }
  // A comet: bright head, a wide curved dust tail and a thin straight blue tail
  function drawComet(g, c, u, m) {
    const sp = Math.hypot(c.vx, c.vy), bx = -c.vx / sp, by = -c.vy / sp;                    // backwards along its path
    const fade = Math.min(1, c.t / 3) * (0.75 + 0.25 * m.energy);
    const side = c.vx < 0 ? 1 : -1, L = 280 * u, ca = Math.cos(0.22), sa = side * Math.sin(0.22), dx = bx * ca - by * sa, dy = bx * sa + by * ca;   // dust tail bends a little
    const ex = c.x + dx * L, ey = c.y + dy * L, nx = -dy * side, ny = dx * side;
    g.save(); g.globalCompositeOperation = "lighter";
    const dg = g.createLinearGradient(c.x, c.y, ex, ey);
    dg.addColorStop(0, `rgba(255,236,210,${0.45 * fade})`); dg.addColorStop(0.4, `rgba(255,214,180,${0.16 * fade})`); dg.addColorStop(1, "rgba(255,200,170,0)");
    g.fillStyle = dg; g.beginPath(); g.moveTo(c.x + nx * 3 * u, c.y + ny * 3 * u);
    g.quadraticCurveTo(c.x + bx * L * 0.5 + nx * 14 * u, c.y + by * L * 0.5 + ny * 14 * u, ex + nx * 30 * u, ey + ny * 30 * u);
    g.lineTo(ex - nx * 8 * u, ey - ny * 8 * u);
    g.quadraticCurveTo(c.x + bx * L * 0.5 - nx * 4 * u, c.y + by * L * 0.5 - ny * 4 * u, c.x - nx * 3 * u, c.y - ny * 3 * u);
    g.closePath(); g.fill();
    const ig = g.createLinearGradient(c.x, c.y, c.x + bx * L * 1.2, c.y + by * L * 1.2);
    ig.addColorStop(0, `rgba(150,200,255,${0.45 * fade})`); ig.addColorStop(1, "rgba(150,200,255,0)");
    g.strokeStyle = ig; g.lineWidth = 1.6 * u; g.beginPath(); g.moveTo(c.x, c.y); g.lineTo(c.x + bx * L * 1.2, c.y + by * L * 1.2); g.stroke();
    g.globalAlpha = 0.85 * fade; g.drawImage(glowSprite("255,240,220"), c.x - 16 * u, c.y - 16 * u, 32 * u, 32 * u);
    g.globalAlpha = fade; g.fillStyle = "#fff"; g.beginPath(); g.arc(c.x, c.y, 2.2 * u, 0, Math.PI * 2); g.fill();
    g.restore();
  }
  const playingId = () => (S.st && S.st.videoId) || "";
  function stargaze(g, W, H, vals, bass, dt, now, dpr, [ca, cb, cc]) {
    let S = viz.scene;
    if (!S || S.W !== W || S.H !== H) S = viz.scene = stargazeSetup(W, H);
    const u = S.u, m = beat(vals, bass, dt), T = now / 1000;
    S.en += (m.energy - S.en) * Math.min(1, dt * 1.5);
    g.drawImage(S.sky, 0, 0);
    // twinkling stars: faster and brighter with the treble
    for (const s of S.stars) {
      const tw = 0.45 + 0.35 * Math.sin(T * s.s + s.p) + m.treble * 0.7 * Math.max(0, Math.sin(T * (6 + s.s * 4) + s.p * 3));
      g.globalAlpha = Math.max(0.05, Math.min(1, tw)); g.fillStyle = s.c;
      g.fillRect(s.x, s.y, s.z, s.z);
      if (tw > 0.95) { g.globalAlpha = (tw - 0.95) * 4; g.fillRect(s.x - s.z * 1.5, s.y + s.z / 2 - 0.5, s.z * 4, 1); g.fillRect(s.x + s.z / 2 - 0.5, s.y - s.z * 1.5, 1, s.z * 4); }
    }
    g.globalAlpha = 1;
    // shooting stars, far away: on some beats, slow and faint. They fall almost parallel, as in a real shower, in
    // a direction of its own for each song; now and then one goes another way
    const song = playingId();
    if (S.song !== song) { S.song = song; const a = rnd(0.3, 0.95); S.fall = Math.random() < 0.5 ? a : Math.PI - a; }
    drawConst(g, S, T, m.treble, dt);
    const spawn = str => {
      if (S.meteors.length >= 5) return;
      const ang = Math.random() < 0.12 ? rnd(0.2, Math.PI - 0.2) : S.fall + rnd(-0.1, 0.1), sp = (230 + str * 150) * u;
      S.meteors.push({ x: rnd(W * 0.05, W * 0.95), y: rnd(0, S.horizon * 0.45), vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp,
                       len: (55 + str * 55) * u, life: rnd(1.1, 1.7), t: 0, w: (0.8 + str * 0.5) * Math.max(1, u), a: 0.3 + str * 0.25,
                       col: [ca, cb, cc][Math.random() * 3 | 0] });
    };
    if (m.hit > 0.5 && Math.random() < 0.45) { spawn(m.hit); if (m.hit > 0.9 && m.energy > 0.5) spawn(m.hit * 0.8); }
    // a comet now and then, crossing the sky very slowly: from either side, at any height, up or down, big or small
    S.cometT -= dt;
    if (!S.comet && S.cometT <= 0) {
      const dir = Math.random() < 0.5 ? 1 : -1, y = rnd(0.1, 0.5), vx = rnd(24, 40) * u;
      S.comet = { x: dir > 0 ? -60 * u : W + 60 * u, y: y * H, vx: dir * vx, vy: vx * rnd(0.04, 0.24) * (y < 0.27 ? 1 : -1), k: rnd(0.6, 1.25), t: 0 };
    }
    if (S.comet) {
      const c = S.comet;
      c.t += dt; c.x += c.vx * dt; c.y += c.vy * dt;
      const out = 420 * u * c.k;                                    // its tail is out of sight too
      if ((c.vx < 0 ? c.x < -out : c.x > W + out) || c.y < -220 * u) { S.comet = null; S.cometT = rnd(60, 180); } else drawComet(g, c, u * c.k, m);
    }
    // the black hole, very far away: its gas turns, it glows with the music and flashes on strong bass
    if (m.hit > 0.55 && bass > 0.45) S.bhFlash = Math.max(S.bhFlash, Math.min(1, m.hit));
    S.bhFlash = Math.max(0, S.bhFlash - dt * 2.2);
    const bh = S.bh, bw = bh.w, holeH = bw * 0.105 / 0.147;          // height of the picture for that size of the shadow
    const live = farHole(S, holeH * 2, m, dt);
    if (live || (S.bhImg.complete && S.bhImg.naturalWidth)) {
      const fl = S.bhFlash * S.bhFlash * 0.6;
      // a faint warm halo, the black shadow over it, and the black hole, dimmed by the distance
      g.globalCompositeOperation = "lighter";
      g.globalAlpha = 0.08 + 0.06 * m.energy + 0.06 * m.kick; g.drawImage(glowSprite("255,176,92"), bh.x - bw * 0.55, bh.y - bw * 0.36, bw * 1.1, bw * 0.72);
      g.globalCompositeOperation = "source-over"; g.globalAlpha = 1;
      g.fillStyle = "#000"; g.beginPath(); g.arc(bh.x, bh.y, bw * 0.105, 0, Math.PI * 2); g.fill();
      g.globalCompositeOperation = "lighter";
      g.globalAlpha = Math.min(1, 0.72 + 0.12 * m.energy + 0.5 * fl);
      if (live) { const hw = holeH * live.width / live.height; g.drawImage(live, bh.x - hw / 2, bh.y - holeH * 0.5673, hw, holeH); }
      else { const ih = bw * S.bhImg.naturalHeight / S.bhImg.naturalWidth; g.drawImage(S.bhImg, bh.x - bw / 2, bh.y - ih * (112 / 216), bw, ih); }
      if (fl > 0.01) {
        // the flash: a soft burst and a thin cross of light from the bright side of the disk
        const fx = bh.x - bw * 0.16, fy = bh.y + bw * 0.01;
        g.globalAlpha = 0.55 * fl; g.drawImage(glowSprite("255,214,160"), fx - bw * 0.35, fy - bw * 0.35, bw * 0.7, bw * 0.7);
        for (const [lx, ly] of [[bw * 0.75, 1.4 * u], [1.4 * u, bw * 0.3]]) {
          const lgr = g.createRadialGradient(fx, fy, 0, fx, fy, Math.max(lx, ly));
          lgr.addColorStop(0, "rgba(255,240,215,0.9)"); lgr.addColorStop(1, "rgba(255,240,215,0)");
          g.globalAlpha = fl; g.fillStyle = lgr; g.fillRect(fx - lx, fy - ly, lx * 2, ly * 2);
        }
      }
      g.globalCompositeOperation = "source-over"; g.globalAlpha = 1;
    }
    // the small blue planet with a faint haze
    const bl = S.blue, by2 = bl.y + Math.sin(T * 0.02) * 6 * u;
    g.globalAlpha = 0.35; g.drawImage(glowSprite("150,200,255"), bl.x - bl.r * 1.8, by2 - bl.r * 1.8, bl.r * 3.6, bl.r * 3.6); g.globalAlpha = 1;
    g.drawImage(bl.img, bl.x - bl.img.width / 2, by2 - bl.img.height / 2);
    S.moonP = moonPhase(Date.now());                                 // the moon of tonight
    drawMoon(g, S.moon, S.moonP, m.energy);
    // the giant planet and its rings; clumps in the rings go round very slowly (those behind it are hidden by it)
    S.ringA -= dt * 0.012;                                         // the same way the planet turns
    const gp = S.gp;
    g.drawImage(gp.ringsBack, 0, 0);
    gp.face(g);
    g.drawImage(gp.body, gp.x - gp.body.width / 2, gp.y - gp.body.height / 2);
    g.drawImage(gp.ringsFront, 0, 0);
    g.save(); g.beginPath(); g.rect(0, 0, W, H); g.arc(gp.x, gp.y, gp.r, 0, Math.PI * 2); g.clip("evenodd");
    S.ringHalf(g, false, S.ringA);
    g.restore();
    S.ringHalf(g, true, S.ringA);
    // Near the Earth, so in front of the moon and every planet: satellites, and the shooting stars (they burn in the air)
    drawSats(g, S, W, u, dt);
    g.globalCompositeOperation = "lighter"; g.lineCap = "round";
    S.meteors = S.meteors.filter(mt => {
      mt.t += dt; mt.x += mt.vx * dt; mt.y += mt.vy * dt;
      const a = mt.a * Math.sin(Math.PI * Math.min(1, mt.t / mt.life)), sp = Math.hypot(mt.vx, mt.vy);
      const tx = mt.x - mt.vx / sp * mt.len, ty = mt.y - mt.vy / sp * mt.len;
      const lg = g.createLinearGradient(mt.x, mt.y, tx, ty);
      lg.addColorStop(0, "rgba(255,255,255,1)"); lg.addColorStop(0.3, mt.col); lg.addColorStop(1, "rgba(0,0,0,0)");
      g.globalAlpha = a; g.strokeStyle = lg; g.lineWidth = mt.w;
      g.beginPath(); g.moveTo(mt.x, mt.y); g.lineTo(tx, ty); g.stroke();
      return mt.t < mt.life;
    });
    g.globalCompositeOperation = "source-over"; g.globalAlpha = 1;
    // land with its trees in the wind, and fireflies over the grass
    drawLand(g, S, u, T, dt);
    g.globalCompositeOperation = "lighter";
    for (const f of S.flies) {
      const x = f.x + Math.sin(T * f.fx * 6.28 + f.p) * f.ax + Math.sin(T * f.fx * 2.7 + f.p * 2) * f.ax * 0.4;
      const y = f.y + Math.sin(T * f.fy * 6.28 + f.p * 1.7) * f.ay;
      const b = Math.pow(Math.max(0, Math.sin(T * f.bf * 3.14 + f.bp)), 3) * (0.75 + 0.35 * S.en);
      if (b < 0.02) continue;
      g.globalAlpha = Math.min(1, b * 0.8); g.drawImage(glowSprite("214,255,120"), x - f.z * 5, y - f.z * 5, f.z * 10, f.z * 10);
      g.globalAlpha = Math.min(1, b); g.fillStyle = "#f4ffc8"; g.fillRect(x - f.z / 2, y - f.z / 2, f.z, f.z);
    }
    g.globalCompositeOperation = "source-over"; g.globalAlpha = 1;
    drawCat(g, S, m, dt, now, cc);
  }
  // ---- The cat: hand-made pictures played like a cartoon, 12 per second, always whole (never blended).
  // img/cat.webp holds the pictures in cells of 256 px, 10 per row, in this order. a: looking at the sky,
  // b: ahead, c: at the viewer, d: down, e: back, f: licks a paw, g: scratches, h: kneads, i: lies down,
  // j: lying with its eyes open, k: falls asleep, l: wakes up with a yawn.
  const CAT_SIZE = 0.7;   // small in front of the sky, but its face can still be read at 1080p (1: 72 px at 810p)
  const CAT_CELLS = ("a1 a2 a3 b2 b3 b4 b5 b6 c2 c3 c4 c5 c6 d2 d3 d4 d5 d6 e2 e3 e4 e5 e6 f2 f3 f4 f5 f6 f7 f8 " +
    "g1 g2 g3 g4 g5 g6 g7 h3 h5 i3 i4 i5 i6 i7 i8 i9 i10 j2 k2 k4 l3 l4 l5 k5 k6").split(" ");
  const CAT_ROW = 10, CAT_FPS = 12, CAT_SLEEP = 60 * 1000;   // goes to sleep after a minute without music
  const catImg = new Image();
  // A script is a list of pictures: "a1" one tick, "a1*20" twenty ticks
  const script = t => t.split(" ").flatMap(x => { const [c, n] = x.split("*"); return new Array(n ? +n : 1).fill(c); });
  const ticks = (a, b) => Math.round(rnd(a, b) * CAT_FPS);
  const back = t => t.split(" ").reverse().join(" ");
  // Looks somewhere: the head turns, stays there (it blinks only sometimes) and turns back to the sky
  function catLook(turn, k, half, closed) {
    const blink = Math.random() < 0.55 ? ` ${half} ${closed}*2 ${half}` : "";
    return `${turn} ${k}*${ticks(1.2, 2.4)}${blink} ${k}*${ticks(0.8, 2)} ${back(turn)}`;
  }
  const CAT_DOWN = "b2 b3 b4*3 i3 i4 i5 i6 i7 i8 i9";
  const CAT_ACTS = {
    ahead: [3, () => catLook("b2 b3", "b4", "b5", "b6")],
    viewer: [3, () => catLook("c2 c3", "c4", "c5", "c6")],
    down: [1, () => catLook("d2 d3", "d4", "d5", "d6")],
    behind: [2, () => catLook("c2 c3 e2 e3", "e4", "e5", "e6")],
    lick: [3, () => "f2 f3 f4" + " f5*2 f6*2 f5*2 f6*2 f4*3".repeat(Math.round(rnd(2, 4))) + " f7 f3 f8"],
    scratch: [2, () => "g1 g2 g3" + " g4 g5".repeat(Math.round(rnd(6, 11))) + " g6 g7"],
    knead: [3, () => "a1*2" + " h3*3 a1 h5*3 a1".repeat(Math.round(rnd(4, 9))) + " a2 a3*4 a2"],
    lie: [2, () => CAT_DOWN]
  };
  // What the cat does next. pose: "sit", "lie" or "sleep"
  function catNext(c, quiet) {
    const sleepy = quiet > CAT_SLEEP;
    if (c.pose === "sleep") {
      if (sleepy) return "k4*12 k5*5 k6*14 k5*5";                                           // slow breathing
      c.pose = "lie"; c.lieT = rnd(5, 9);
      return `k4*4 l3*2 l4*14 l3*2 l5*2 i10*8`;
    }
    if (c.pose === "lie") {
      if (sleepy) { c.pose = "sleep"; return "i10*18 k2*4"; }
      if (c.lieT <= 0) { c.pose = "sit"; return back(CAT_DOWN); }
      return `j2*${ticks(2, 5)} i10*${Math.random() < 0.6 ? 2 : ticks(0.6, 1)}`;        // awake: the eyes only close for a moment
    }
    if (sleepy) { c.pose = "lie"; return "a2 a3*8 a2 " + CAT_DOWN; }
    // Sitting: mostly calm, looking at the sky; between two actions there is always a quiet moment
    const calm = `a1*${ticks(2.5, 6.5)}`, r = Math.random();
    if (c.acted || r < 0.5) {
      c.acted = false;
      return calm + (r < 0.32 ? " a2 a3*2 a2" : r < 0.45 ? ` a2 a3*${ticks(0.6, 1)} a2` : "") + " a1*6";
    }
    c.acted = true;
    const names = Object.keys(CAT_ACTS).filter(k => k !== c.last && (k !== "lie" || !quiet));   // lies down to listen, only with music
    let pick = Math.random() * names.reduce((n, k) => n + CAT_ACTS[k][0], 0);
    c.last = names.find(k => (pick -= CAT_ACTS[k][0]) < 0) || names[0];
    if (c.last === "lie") { c.pose = "lie"; c.lieT = rnd(20, 45); }
    return CAT_ACTS[c.last][1]();
  }
  function drawCat(g, sc, m, dt, now, color) {
    const u = sc.u, live = !!(S.st && S.st.playing), c = viz.cat || (viz.cat = { t: 0, q: [], notes: [], noteT: 0, zs: [], zT: 0, lieT: 0, since: now });
    let quiet = live ? 0 : now - (S.playedAt || c.since);
    if (quiet < 1500) quiet = 0;                                    // the gap between two songs is not a pause
    if (!c.pose) c.pose = quiet > CAT_SLEEP ? "sleep" : "sit";
    c.lieT -= dt; c.t += dt * CAT_FPS;
    while (c.t >= 1 || !c.cell) {
      if (!c.q.length) c.q = script(catNext(c, quiet));
      c.cell = c.q.shift(); c.t = Math.max(0, c.t - 1);
    }
    if (!catImg.src) catImg.src = "img/cat.webp";
    if (!catImg.complete || !catImg.naturalWidth) return;
    if (!sc.cat) {                                                    // all the pictures at the size of this screen, once
      const w = Math.round(72 * CAT_SIZE * u / 383 * 512), rows = Math.ceil(CAT_CELLS.length / CAT_ROW), cv = document.createElement("canvas");
      cv.width = w * CAT_ROW; cv.height = w * rows;
      const cg = cv.getContext("2d"); cg.imageSmoothingQuality = "high";
      CAT_CELLS.forEach((_, i) => { const x = i % CAT_ROW, y = i / CAT_ROW | 0; cg.drawImage(catImg, x * 256, y * 256, 256, 256, x * w, y * w, w, w); });
      // the same pictures as shadows of the night, to darken it when there is little moon
      const dark = document.createElement("canvas"); dark.width = cv.width; dark.height = cv.height;
      const dg = dark.getContext("2d"); dg.drawImage(cv, 0, 0); dg.globalCompositeOperation = "source-in"; dg.fillStyle = "#080820"; dg.fillRect(0, 0, dark.width, dark.height);
      sc.cat = { w, img: cv, dark };
    }
    const w = sc.cat.w, i = CAT_CELLS.indexOf(c.cell);
    const sx = i % CAT_ROW * w, sy = (i / CAT_ROW | 0) * w, x = Math.round(sc.catX - w * 200 / 512), y = Math.round(sc.catY + 3.6 * CAT_SIZE * u - w * 469.5 / 512);
    g.drawImage(sc.cat.img, sx, sy, w, w, x, y, w, w);
    // the moon lights it: bright under a full moon, in the dark with a new one
    g.globalAlpha = 0.62 * (1 - moonLight(sc)); g.drawImage(sc.cat.dark, sx, sy, w, w, x, y, w, w); g.globalAlpha = 1;
    // little music notes rise from it all the time while music plays, a bit sooner on strong beats
    const low = "ijkl".includes(c.cell[0]), hy = sc.catY - (low ? 50 : 76) * CAT_SIZE * u;
    c.noteT -= dt * (m.hit > 0.7 ? 6 : 1);
    if (!quiet && c.noteT <= 0) {
      c.noteT = rnd(0.7, 1.2); c.notes.push({ x: rnd(-14, 14), t: 0, s: Math.random() < 0.5 ? "\u266a" : "\u266b", d: rnd(-1, 1) });
    }
    g.textAlign = "center"; g.fillStyle = color; g.font = `${15 * u}px "Segoe UI Symbol", "Segoe UI", sans-serif`;
    c.notes = c.notes.filter(n => (n.t += dt) < 1.8);
    for (const n of c.notes) { g.globalAlpha = Math.min(1, n.t * 6) * (1 - n.t / 1.8); g.fillText(n.s, sc.catX + (n.x + n.d * 10 * n.t) * u, hy - 26 * n.t * u); }
    // zzz above it a couple of seconds after it falls asleep, only without music: they rise slowly, growing and swaying
    const asleep = quiet > 0 && c.pose === "sleep" && /^k[456]$/.test(c.cell);
    c.zT = asleep ? c.zT - dt : 1.5;
    if (asleep && c.zT <= 0) { c.zT = 1.3; c.zs.push(0); }
    c.zs = c.zs.map(z => z + dt).filter(z => z < 3.6);
    g.fillStyle = "#cfc6ff";
    for (const z of c.zs) {
      const k = z / 3.6;
      g.globalAlpha = 0.9 * Math.min(1, z * 3) * (1 - k); g.font = `bold ${(8 + 9 * k) * u}px "Segoe UI", sans-serif`;
      g.fillText("z", sc.catX + (12 * CAT_SIZE + 24 * k + 4 * Math.sin(z * 2)) * u, sc.catY - (44 * CAT_SIZE + 42 * k) * u);
    }
    g.globalAlpha = 1;
  }

  function sizeFsCanvas() {
    const dpr = window.devicePixelRatio || 1;
    const c = $("fsCanvas"), w = Math.round(innerWidth * dpr), h = Math.round(innerHeight * dpr);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  }
  function renderFsViz() {
    const on = S.fs && S.fsKind === "viz";
    $("fsViz").hidden = !on;
    if (!on && S.fxOpen) toggleFxMenu(false);
    // effect that no longer exists: wave → oscilloscope, gravity assist and black hole → stargazing cat, volcano → bars
    if (FS_MODES.indexOf(S.fsVizMode) < 0) S.fsVizMode = { wave: "scope", slingshot: "stargaze", blackhole: "stargaze" }[S.fsVizMode] || "bars";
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
    // The song in the bar too, next to like / dislike, like YouTube Music: "Artist • Album • Year"
    $("fsBarTitle").textContent = has ? d.title : "";
    $("fsBarSub").textContent = has ? [d.artist, d.album, d.year].filter(Boolean).join(" • ") : "";
    if ($("fsBarArt").getAttribute("src") !== art) $("fsBarArt").src = art;
    $("fsBarInfo").hidden = !has;
    const like = S.st && S.st.like;
    $("fsRate").hidden = !(has && like != null && S.st.loggedIn !== false);
    $("fsLikeUse").setAttribute("href", like === "LIKE" ? "#i-like" : "#i-like-o");
    $("fsLikeUse").parentNode.parentNode.classList.toggle("on", like === "LIKE");
    $("fsDislikeUse").setAttribute("href", like === "DISLIKE" ? "#i-dislike" : "#i-dislike-o");
    $("fsDislikeUse").parentNode.parentNode.classList.toggle("on", like === "DISLIKE");
    const rep = S.local ? S.localOpts.repeat : ((S.st && S.st.repeat) || "NONE");
    setKey($("fsRepeat"), rep === "ALL", rep === "ONE");
    $("fsRepeat").title = t(rep === "ONE" ? "repeatOne" : rep === "ALL" ? "repeatAll" : "repeatOff");
    setKey($("fsShuffle"), S.local ? S.localOpts.shuffle : !!(S.st && S.st.shuffle), false);
    $("fsAv").hidden = !(has && S.st && S.st.avAvail);   // switch to the video when the song has one
  }

  // More options of the song in full screen (⋮), like YouTube Music. x / y: where to open the menu, in this page's
  // pixels (the video controls send theirs, at 100 %: the interface zoom is taken into account)
  function moreMenu(x, y, video) {
    const d = disp();
    if (!d || !d.hasTrack) return;
    const liked = S.st && S.st.like === "LIKE";
    const items = [
      { id: "radio", label: t("moreRadio"), flags: d.videoId ? "" : "d" },
      { id: "save", label: t("plSave") + "…", flags: d.videoId ? "" : "d" }
    ];
    if (signedIn() && S.st.like != null) items.push({ id: "like", label: t(liked ? "moreUnlike" : "moreLike") });
    items.push({ flags: "s", label: "-" },
      { id: "album", label: t("goAlbum"), flags: d.album || d.albumId ? "" : "d" },
      { id: "artist", label: t("goArtist"), flags: d.artist || d.artistId ? "" : "d" },
      { id: "lyrics", label: t("moreLyrics") },
      { id: "share", label: t("share") + "…", flags: d.videoId ? "" : "d" });
    if (video) {
      const cur = (S.cfg && S.cfg.videoQuality) || "auto";
      items.push({ flags: "s", label: "-" }, { label: t("videoQuality") });
      [["auto", "Auto"], ["hd1080", "1080p"], ["hd720", "720p"], ["large", "480p"], ["medium", "360p"], ["small", "240p"]]
        .forEach(([q, l]) => items.push({ level: 1, id: "q:" + q, label: l, flags: q === cur ? "c" : "" }));
    }
    nativeMenuAt(x, y, items, id => {
      if (id === "share") { shareItem(d.title, d.artist, "watch?v=" + encodeURIComponent(d.videoId)); return; }
      if (id === "radio") { post("cmd:play|" + JSON.stringify({ v: d.videoId, l: "RDAMVM" + d.videoId })); return; }
      if (id === "save") { addMenuAt(x, y, true, [trackFromState(d)], d.title); return; }   // stays in full screen
      if (id === "like") { toggleLike(); return; }
      if (id.indexOf("q:") === 0) { post("set:videoQuality=" + id.slice(2)); return; }
      post("fs:0");
      if (id === "lyrics") { if (S.mode !== "lyrics") setMode("lyrics"); return; }
      openFromPlayer(id, id === "album" ? d.albumId : d.artistId, id === "album" ? d.album : d.artist);
    }, true);
  }
  // Share a song or a playlist with the share window of Windows (it also copies the link). Without it, the link is copied
  let shareLink = "";
  function shareItem(title, sub, path) {
    shareLink = "https://music.youtube.com/" + path;
    post("share:" + [shareLink, [title, sub].filter(Boolean).join(" - ") || "Michiamp"].map(clean).join("\t"));
  }
  // Artist or album of the song that is playing: straight to its page (or a search when its page is not known)
  function openFromPlayer(kind, browseId, name) {
    if (S.mode !== "search") setMode("search");
    S.nav = [];
    if (browseId) { openPage(browseId, name); S.nav[0].fromPlayer = true; renderSearch(); return; }
    S.search.query = name || ""; S.search.filter = kind === "album" ? "albums" : "artists";
    $("searchInput").value = S.search.query;
    runSearch();
  }

  // ============================================================ Modes / panels
  // ---- Guided tour: the first time Michiamp opens, and from Settings. A balloon next to each group of controls explains
  // it in a few words, with its panel open behind, and then the functions that are easy to miss.
  const TOUR = [
    { t: "tu0", icon: "" },
    { t: "tu1", on: ["prevBtn", "repeatBtn"], icon: "i-play", keys: ["@spaceKey", "Shift + ← →"] },
    { t: "tu2", on: ["titleBox", "sub"], also: "art", icon: "i-note" },
    { t: "tu3", on: ["rateBtns", "shareBtn"], icon: "i-like" },
    { t: "tu4", on: ["volWrap"], icon: "i-vol", keys: ["↑ ↓", "M"] },
    { t: "tu5", on: ["#tools [data-mode=search]", "#tools [data-mode=queue]"], icon: "i-library", keys: ["Ctrl + F", "L", "P"] },
    { t: "tuEq", on: [".eqKeys", "eqPresets"], mode: "eq", icon: "i-eq", keys: ["G"] },
    { t: "tu6", on: ["#tools [data-mode=settings]"], mode: "settings", icon: "i-settings", keys: ["Ctrl + O", "T", "F1"] },
    { t: "tu8", icon: "i-star", list: [["F", "tuFull"], ["Ctrl + M", "tuMini"], ["J", "tuJump"], ["T", "tuTheme"], ["F1", "tuKeys"]] }
  ];
  // The first time a visualizer opens in full screen: what is not in sight there
  const FS_TOUR = [
    { t: "tf1", on: ["#fsCtl [data-fs=mode]"], icon: "i-eq", keys: ["E"] },
    { t: "tf2", on: ["#fsCtl [data-fs=prev]", "#fsCtl [data-fs=pp]", "#fsCtl [data-fs=next]"], icon: "i-play", keys: ["@spaceKey", "Shift + ← →", "T"] },
    { t: "tf3", on: ["#fsCtl [data-fs=exit]"], icon: "i-exitfs", keys: ["Esc", "F", "V"] }
  ];
  let steps = TOUR;
  const tourEl = k => $(k) || document.querySelector(k);
  const kbd = k => `<kbd>${esc(k[0] === "@" ? t(k.slice(1)) : k)}</kbd>`;
  function startTour() {
    if (S.mini || S.fs) return;
    store.set("tour", 1);
    steps = TOUR; S.tour = 0; S.tourFrom = S.mode;
    hideMenubar();
    document.body.classList.add("touring");                          // shows every button, also without a song
    $("tour").hidden = false;
    renderTour();
  }
  function startFsTour() {
    if (S.tour != null || !S.fs || S.fsKind !== "viz") return;
    store.set("fsTour", 1);
    steps = FS_TOUR; S.tour = 0;
    $("fsViz").classList.remove("idle");
    $("tour").hidden = false;
    renderTour();
  }
  function endTour() {
    if (S.tour == null) return;
    S.tour = null;
    document.body.classList.remove("touring");
    $("tour").hidden = true;
    if (steps === FS_TOUR) { fsIdleLater(); return; }
    setMode(S.tourFrom === "settings" && S.mode !== "settings" ? "settings" : S.mode);   // back to Settings, or to the bar only
    renderMeta();
  }
  function renderTour() {
    const i = S.tour, s = steps[i], last = i === steps.length - 1, m = s.mode || "search";
    if (steps === TOUR && S.mode !== m) { S.mode = m; renderMode(); post("mode:" + m); }
    $("tourCard").innerHTML = `
      <div class="tuIcon">${s.icon ? svg(s.icon) : `<img src="img/michiamp.png" alt="">`}</div>
      <div class="tuTx"><h3>${esc(t(s.t))}</h3><p>${esc(t(s.t + "d")).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")}</p>` +
        (s.keys ? `<div class="tuKeys">${s.keys.map(kbd).join("")}</div>` : "") +
        (s.list ? `<ul class="tuList">${s.list.map(([k, d]) => `<li>${kbd(k)}<span>${esc(t(d))}</span></li>`).join("")}</ul>` : "") + `</div>`;
    $("tourDots").innerHTML = steps.map((_, k) => `<i class="${k === i ? "on" : ""}"></i>`).join("");
    $("tourSkip").textContent = t("tourSkip"); $("tourSkip").style.visibility = last ? "hidden" : "";
    $("tourBack").textContent = t("back"); $("tourBack").hidden = !i;
    $("tourNext").textContent = t(last ? "tourDone" : i || steps === FS_TOUR ? "tourNext" : "tourStart");
    placeTour();
    $("tourNext").focus();
  }
  // The light around the controls, and the arrow of the card under it
  function placeTour() {
    if (S.tour == null) return;
    const ring = $("tourRing"), els = (steps[S.tour].on || []).map(tourEl).filter(e => e && e.offsetWidth), bar = $("bar").getBoundingClientRect();
    const box = $("tourPane"), bw = box.offsetWidth, bh = box.offsetHeight;
    const at = (x, y) => { box.style.left = Math.max(10, Math.min(innerWidth - bw - 10, x)) + "px"; box.style.top = Math.max(6, Math.min(innerHeight - bh - 8, y)) + "px"; };
    ring.hidden = !els.length; $("tourRing2").hidden = !steps[S.tour].also; $("tour").classList.toggle("point", !!els.length);
    const all = `M0 0H${innerWidth}V${innerHeight}H0Z`, hole = (l, tp, w, h, q) =>
      `M${l + q} ${tp}h${w - 2 * q}a${q} ${q} 0 0 1 ${q} ${q}v${h - 2 * q}a${q} ${q} 0 0 1 ${-q} ${q}h${2 * q - w}a${q} ${q} 0 0 1 ${-q} ${-q}v${2 * q - h}a${q} ${q} 0 0 1 ${q} ${-q}z`;
    if (!els.length) { $("tourDim").style.clipPath = "none"; at((innerWidth - bw) / 2, (innerHeight - bh) / 2); return; }
    const r = els.map(e => e.getBoundingClientRect()), pad = 5;
    const l = Math.max(2, Math.min(...r.map(x => x.left)) - pad), tp = Math.max(2, Math.min(...r.map(x => x.top)) - pad);
    const rt = Math.min(innerWidth - 2, Math.max(...r.map(x => x.right)) + pad), b = Math.min((els[0].closest("#bar") ? bar.bottom : innerHeight) - 2, Math.max(...r.map(x => x.bottom)) + pad);
    const put = (el, x, y, w, h) => { Object.assign(el.style, { left: x + "px", top: y + "px", width: w + "px", height: h + "px" }); return hole(x, y, w, h, 10); };
    let clear = put(ring, l, tp, rt - l, b - tp);
    if (steps[S.tour].also) { const a = $(steps[S.tour].also).getBoundingClientRect(); clear += put($("tourRing2"), a.left - 5, a.top - 5, a.width + 10, a.height + 10); }
    $("tourDim").style.clipPath = `path(evenodd, "${all}${clear}")`;
    const mid = (l + rt) / 2;
    const above = tp > innerHeight / 2;                                // under the controls, or over them at the bottom of the screen
    $("tour").classList.toggle("above", above);
    at(mid - Math.min(bw / 2, 90), above ? tp - bh - 13 : b + 13);     // a little to the right
    box.style.setProperty("--tu-x", Math.max(18, Math.min(bw - 18, mid - parseFloat(box.style.left))) + "px");
  }
  function stepTour(d) {
    if (S.tour == null) return;
    const n = S.tour + d;
    if (n >= steps.length) endTour(); else if (n >= 0) { S.tour = n; renderTour(); }
  }
  $("tourNext").onclick = () => stepTour(1);
  $("tourBack").onclick = () => stepTour(-1);
  $("tourSkip").onclick = endTour;
  $("tourBtn").onclick = () => { store.set("fsTour", 0); startTour(); };   // the one of the full screen comes back too
  window.addEventListener("resize", () => requestAnimationFrame(placeTour));
  window.addEventListener("keydown", e => {                             // before the shortcuts of the player
    if (S.tour == null) return;
    e.stopImmediatePropagation();
    const press = e.key === "Enter" || e.key === " ";
    if (e.key === "Tab" || (press && e.target.closest && e.target.closest("#tour button"))) return;
    e.preventDefault();
    if (e.key === "Escape") endTour(); else if (press || e.key === "ArrowRight") stepTour(1); else if (e.key === "ArrowLeft") stepTour(-1);
  }, true);

  // ---- Global shortcuts (Help, Keyboard shortcuts). Windows registers them in the host; here they are shown and recorded
  const HOTKEYS = [["playPause", "hkPlay"], ["next", "hkNext"], ["prev", "hkPrev"], ["stop", "hkStop"], ["volUp", "hkVolUp"], ["volDown", "hkVolDown"], ["like", "hkLike"], ["show", "hkShow"]];
  const HK_NAMES = { 33: "PgUp", 34: "PgDn", 35: "End", 36: "Home", 37: "←", 38: "↑", 39: "→", 40: "↓", 45: "Ins", 46: "Del", 106: "Num *", 107: "Num +", 109: "Num -", 110: "Num .", 111: "Num /" };
  function hkKeyName(c) {
    if (c === 32) return t("spaceKey");
    if ((c >= 48 && c <= 57) || (c >= 65 && c <= 90)) return String.fromCharCode(c);
    if (c >= 96 && c <= 105) return "Num " + (c - 96);
    if (c >= 112 && c <= 135) return "F" + (c - 111);
    return HK_NAMES[c] || "";
  }
  const hkText = k => { const [m, c] = k.split("-").map(Number); return [m & 2 && "Ctrl", m & 1 && "Alt", m & 4 && "Shift", m & 8 && "Win", hkKeyName(c)].filter(Boolean).join(" + "); };
  const hkMap = () => Object.fromEntries(((S.cfg && S.cfg.hotkeyList) || "").split(",").filter(Boolean).map(x => x.split(":")));
  function hkSave(map) { post("set:hotkeyList=" + Object.keys(map).map(a => a + ":" + map[a]).join(",")); }

  function renderHotkeys() {
    const box = $("hotkeys"), map = hkMap(), busy = (S.cfg.hotkeysBusy || "").split(",");
    box.hidden = !S.cfg.hotkeys;
    box.innerHTML = `<div class="row muted small"><span>${esc(t("hkHint"))}</span><button class="link" data-hkreset>${esc(t("resetBtn"))}</button></div>` + HOTKEYS.map(([a, name]) => {
      const rec = S.hkRec === a, key = map[a], bad = !rec && key && busy.includes(a);
      const msg = rec ? S.hkMsg || t("hkKeys") : bad ? t("hkBusy").replace("{0}", hkText(key)) : "";
      return `<div class="row hkRow"><span class="lt"><span>${esc(t(name))}</span>${msg ? `<small class="desc${bad || (rec && S.hkMsg) ? " bad" : ""}" role="status">${esc(msg)}</small>` : ""}</span>` +
        `<span class="rowCtl"><button class="btn ghost hkKey${rec ? " rec" : ""}${bad ? " bad" : ""}" data-hk="${a}" aria-label="${esc(t(name) + ": " + (key ? hkText(key) : t("hkNone")))}">${esc(rec ? t("hkPress") : key ? hkText(key) : t("hkNone"))}</button>` +
        `<button class="cb sm" data-hkoff="${a}" title="${esc(t("hkClear"))}" aria-label="${esc(t("hkClear") + ": " + t(name))}"${key && !rec ? "" : ' style="visibility:hidden"'}><svg><use href="#i-x"/></svg></button></span></div>`;
    }).join("");
  }
  function hkRecord(a) {   // null: stops recording
    if (!a && !S.hkRec) return;
    const last = S.hkRec;
    S.hkRec = a; S.hkMsg = "";
    post("hkrec:" + (a ? 1 : 0));
    renderHotkeys();
    const b = document.querySelector(`[data-hk="${a || last}"]`);
    if (b) b.focus({ preventScroll: true });
  }
  $("hotkeys").addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.hk) hkRecord(b.dataset.hk);
    else if (b.dataset.hkoff) { const map = hkMap(); delete map[b.dataset.hkoff]; hkSave(map); }
    else post("set:hotkeyList=default");
  });
  document.addEventListener("mousedown", e => { if (S.hkRec && !(e.target.closest && e.target.closest("[data-hk]"))) hkRecord(null); }, true);
  window.addEventListener("blur", () => hkRecord(null));
  window.addEventListener("keydown", e => {
    if (!S.hkRec) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.key === "Escape") { hkRecord(null); return; }
    const c = e.keyCode;
    if (e.repeat || (c >= 16 && c <= 18) || c === 91 || c === 92) return;   // Shift, Ctrl, Alt, Win: waits for the key
    const mods = (e.altKey ? 1 : 0) + (e.ctrlKey ? 2 : 0) + (e.shiftKey ? 4 : 0) + (e.metaKey ? 8 : 0);
    const two = (mods & (mods - 1)) !== 0, fn = c >= 112 && c <= 135;
    // One modifier alone would take Ctrl + C or Alt + Tab from the other apps; F1 to F24 are fine with one (not Alt + F4)
    if (!hkKeyName(c) || !(two || (fn && mods && !(mods === 1 && c === 115)))) { S.hkMsg = t("hkBad"); renderHotkeys(); return; }
    const key = mods + "-" + c, map = hkMap(), a = S.hkRec, other = HOTKEYS.find(x => x[0] !== a && map[x[0]] === key);
    if (other) { S.hkMsg = t("hkTwice").replace("{0}", hkText(key)).replace("{1}", t(other[1])); renderHotkeys(); return; }
    map[a] = key;
    hkRecord(null);
    hkSave(map);
  }, true);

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
    document.querySelectorAll(".tb[data-mode]").forEach(b => { b.classList.toggle("on", b.dataset.mode === S.mode); pressed(b, b.dataset.mode === S.mode); });
    for (const k in PANES) $(PANES[k]).hidden = S.mode !== k;
    if (S.mode === "lyrics") ensureLyrics();
    if (S.mode === "queue") { if (S.qTab === "queue" && !S.local) post("cmd:queue"); renderQueuePanel(); }
    if (S.mode === "search") {
      if (!S.nav.length && S.tour == null) setTimeout(() => $("searchInput").focus(), 30);
      if (!S.search.data) loadLibrary();
      renderSearch();
    }
    if (S.mode === "eq") requestAnimationFrame(() => {
      drawCurve();
      if (S.tour != null) return;                                      // the window keeps its size during the tour
      // ideal height: the window adapts and snaps to it while resizing
      post("ideal:" + Math.ceil($("bar").offsetHeight + $("eqPanel").scrollHeight + 2));
    });
    if (S.mode === "help") renderHelp();
    if (S.mode === "settings") {
      post("skins"); renderAccount();
      if (S.upd && S.upd.found && !$("updSet").hidden) $("updSet").scrollIntoView();   // the dot on the button leads here
    }
  }

  // ============================================================ Tracks (for local lists)
  function trackFromState(d) {
    return d && d.videoId ? { v: d.videoId, title: d.title || "", artist: d.artist || "", thumb: d.art || "", dur: d.dur ? fmt(d.dur) : "" } : null;
  }
  function trackFromItem(it, fallbackThumb, fallbackArtist) {
    return it && it.t && it.t.v ? { v: it.t.v, title: it.title, artist: it.sub || it.pageArtist || fallbackArtist || "", thumb: it.thumb || it.pageThumb || fallbackThumb || "", dur: it.dur || "" } : null;
  }

  // ============================================================ Local lists
  // Lists read from the file: whatever is not a list or a song is left out, the rest is kept
  function cleanLists(d) {
    const str = x => (typeof x === "string" || typeof x === "number" ? String(x) : ""), ids = new Set();
    return (Array.isArray(d) ? d : []).filter(l => l && typeof l === "object" && Array.isArray(l.items)).map(l => {
      let id = str(l.id);
      if (!id || ids.has(id)) id = uid();
      ids.add(id);
      const items = l.items.filter(x => x && /^[\w-]{6,20}$/.test(str(x.v)))
        .map(x => Object.assign({}, x, { v: str(x.v), title: str(x.title), artist: str(x.artist), dur: str(x.dur), thumb: str(x.thumb) }));
      return Object.assign({}, l, { id, name: str(l.name) || "?", items });
    });
  }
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

  // "1 song" / "%n songs"
  function songCount(n) { return n === 1 ? t("nSong1") : tf("nSongs", "", n); }

  /** Local lists menu (signed out, or as a backup when the account's playlists can't be read). */
  function localAddMenu(x, y, up, tracks, suggestedName) {
    const items = [
      { label: tracks.length > 1 ? tf("addN", "", tracks.length) : t("myLists"), flags: "h" },
      { id: "__new", label: "＋  " + t("newList") },   // local lists only live on this PC
    ];
    if (S.lists.length) items.push({ flags: "s", label: "-" });
    S.lists.forEach(l => items.push({ id: l.id, label: `${l.name}   (${l.items.length})` }));
    nativeMenuAt(x, y, items, k => {
      if (k === "__new") newList(tracks, suggestedName);
      else { const l = findList(k); if (l) addTracks(l, tracks); }
    }, up);
  }

  // ============================================================ Playlists of the YouTube Music account
  // Requests go to the page of YouTube Music (see playlistOp in the bridge); each one gets one answer.
  const plWait = {};
  let plSeq = 0;
  function plCall(op, args, ms) {
    return new Promise(res => {
      const rq = ++plSeq;
      const timer = setTimeout(() => { delete plWait[rq]; res({ ok: false, error: "timeout" }); }, ms || 30000);
      plWait[rq] = d => { clearTimeout(timer); res(d); };
      post("cmd:pl|" + JSON.stringify(Object.assign({ op, rq }, args || {})));
    });
  }
  function onPlAnswer(d) { const fn = d && plWait[d.rq]; if (fn) { delete plWait[d.rq]; fn(d); } }
  const signedIn = () => !!(S.st && S.st.loggedIn === true);
  const PRIV_KEYS = { PRIVATE: "plPrivate", UNLISTED: "plUnlisted", PUBLIC: "plPublic" };
  // After a change, the list of playlists (covers, counts) is read again when it is next shown
  function plChanged() { S.pl.at = 0; if (S.mode === "queue" && S.qTab === "lists") loadPl(); }

  /** "Save to playlist": the account's playlists (new playlist at the top), with a check on the ones that
   *  already have the song, like YouTube Music. */
  function addMenu(anchor, tracks, suggestedName) {
    const r = anchor.getBoundingClientRect();
    addMenuAt(r.left, r.bottom + 2, false, tracks, suggestedName);
  }
  let plMenuBusy = false;
  async function addMenuAt(x, y, up, tracks, suggestedName) {
    tracks = (tracks || []).filter(Boolean);
    if (!tracks.length) { toast(t("nothingToAdd")); return; }
    if (!signedIn()) { localAddMenu(x, y, up, tracks, suggestedName); return; }
    if (plMenuBusy) return;
    plMenuBusy = true;
    const ids = tracks.map(x => x.v);
    const slow = setTimeout(() => toast(t("plLoading")), 700);
    const d = await plCall("lists", { videoIds: ids.slice(0, 200) }, 15000);
    clearTimeout(slow);
    plMenuBusy = false;
    if (!d.ok) { toast(t("plError")); localAddMenu(x, y, up, tracks, suggestedName); return; }   // backup: this PC
    const items = [
      { label: tracks.length > 1 ? tf("plSaveN", "", tracks.length) : t("plSave"), flags: "h" },
      { id: "__new", label: "＋  " + t("plNew") }
    ];
    if (d.lists.length) items.push({ flags: "s", label: "-" });
    d.lists.forEach(l => items.push({ id: "p:" + l.id, label: l.title, flags: l.has === "ALL" ? "c" : "" }));
    nativeMenuAt(x, y, items, async k => {
      if (k === "__new") { plCreate(tracks, suggestedName); return; }
      const l = d.lists.find(x => "p:" + x.id === k);
      if (!l) return;
      if (l.has === "ALL") { toast(tf("plAlready", l.title)); return; }
      const r = await plCall("add", { id: l.id, videoIds: ids }, 60000);
      if (!r.ok) { toast(tf("plAddError", l.title)); return; }
      if (r.skipped) toast(tf("plAddedSkip", l.title));   // some were already there and were left out
      else if (r.added === 1) toast(tf("plAdded", l.title));
      else if (r.added > 1) toast(tf("plAddedN", l.title, r.added));
      else toast(tf("plAlready", l.title));
      plChanged();
      if (S.pl.open && S.pl.open.id === l.id) plOpen(l.id);
    }, up);
  }
  async function plCreate(tracks, suggestedName) {
    const nm = await ask(t("plNewName"), suggestedName || "", true);
    if (!nm) return null;
    const ids = (tracks || []).filter(Boolean).map(x => x.v);
    const r = await plCall("create", { title: nm.slice(0, 150), privacy: "PRIVATE", videoIds: ids }, 60000);
    if (!r.ok) { toast(t("plCreateError")); return null; }
    toast(ids.length ? tf("plCreatedN", nm, ids.length) : tf("plCreated", nm));
    plChanged();
    return r.id;
  }
  async function loadPl() {
    if (S.pl.loading) return;
    S.pl.loading = true; S.pl.error = false;
    const st = disp();
    const d = await plCall("lists", { videoIds: st && st.videoId ? [st.videoId] : [], full: true }, 20000);
    S.pl.loading = false;
    if (d.ok) { S.pl.lists = d.lists; S.pl.at = Date.now(); } else S.pl.error = true;
    if (S.mode === "queue" && S.qTab === "lists") renderLists();
  }
  async function plOpen(id) {
    S.pl.openId = id;
    if (!S.pl.open || S.pl.open.id !== id) S.pl.open = { id, loading: true, items: [] };
    S.pl.open.loading = true;
    renderLists();
    const d = await plCall("items", { id }, 60000);
    if (S.pl.openId !== id) return;
    const known = (S.pl.lists || []).find(x => x.id === id) || {};
    S.pl.open = d.ok ? Object.assign({ privacy: known.privacy || "" }, d.list, { title: d.list.title || known.title || "" })
                     : { id, title: known.title || "", items: [], error: true };
    renderLists();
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
    if (currentTime() > 3) { seekTo(0); return; }
    S.seekHold = null;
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
  // Each of these ends a jump that was still on its way (S.seekHold); otherwise the bar stayed where that jump was going
  function doNext() { S.seekHold = null; if (S.local) localNext(false); else post("cmd:next"); }
  // Stop, like classic players: pause and back to the start of the song
  function doStop() { S.seekHold = null; post("cmd:stop"); holdBar(0); }
  // Previous: back to the start of the song, or to the song before during its first seconds
  function doPrev() {
    if (S.local) { localPrev(); return; }
    if (currentTime() > 3) { seekTo(0); return; }
    S.seekHold = null; post("cmd:prev");
  }
  function playTarget(tg, label) {
    if (!tg || (!tg.v && !tg.l)) return;
    localStop();
    S.seekHold = null;
    post("cmd:play|" + JSON.stringify({ v: tg.v || "", l: tg.l || "" }));
    if (label) toast("▶ " + label);
  }

  // The play button of a playlist, album or local list: while that list is the one playing it is lit and pauses / resumes
  const listId = l => String(l || "").replace(/^VL/, "");
  const isPlayingList = l => (S.local ? "local:" + S.local.id === l : !!(l && S.st && S.st.hasTrack && listId(S.st.list) === listId(l)));
  function playListBtn(l, act, small) {
    const on = isPlayingList(l), d = disp(), pause = on && !!(d && d.playing), text = esc(t(pause ? "pause" : "play"));
    return `<button class="${small ? "cb sm" : "btn"}${on ? " on" : ""}" data-a="${act}" data-pll="${esc(l || "")}" title="${text}">${svg(pause ? "i-pause" : "i-play")}${small ? "" : `<span>${text}</span>`}</button>`;
  }
  function markPlayingList() {
    document.querySelectorAll("[data-pll]").forEach(b => {
      const h = document.createElement("div");
      h.innerHTML = playListBtn(b.dataset.pll, b.dataset.a, b.classList.contains("cb"));
      if (h.firstChild.outerHTML !== b.outerHTML) b.replaceWith(h.firstChild);
    });
  }
  // Click on one of them: true when that list was already the one playing
  function pausedList(l) { if (!isPlayingList(l)) return false; playPause(); markPlayingList(); return true; }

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
    applyJump();
    const sel = ol.querySelector(".sel:not([hidden])");
    if (sel && !S.jump) sel.scrollIntoView({ block: "nearest" });
  }

  // Jump to a song of the queue (J), like classic players: type part of its name, Enter plays the first match
  function openJump() {
    S.jump = true;
    S.qTab = "queue";
    if (S.mode !== "queue") setMode("queue"); else renderQueuePanel();
    const f = $("queueFilter");
    f.hidden = false; f.placeholder = t("jumpPh");
    f.focus(); f.select();
  }
  function closeJump() {
    S.jump = false;
    const f = $("queueFilter");
    f.value = ""; f.hidden = true;
    applyJump();
    const sel = $("queueList").querySelector(".sel");
    if (sel) sel.scrollIntoView({ block: "nearest" });
  }
  function applyJump() {
    const f = $("queueFilter"), words = normText(S.jump ? f.value : "").split(" ").filter(Boolean);
    $("queueList").querySelectorAll("li.item").forEach(li => { li.hidden = words.length > 0 && !words.every(w => normText(li.textContent).indexOf(w) >= 0); });
  }
  $("queueFilter").addEventListener("input", applyJump);
  $("queueFilter").addEventListener("keydown", e => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const li = $("queueList").querySelector("li.item:not([hidden])");
    if (li) { li.click(); closeJump(); }
  });

  // Audio format of the song (kbps, kHz), from what YouTube Music is sending
  function renderFmt() {
    const el = $("fmt"), f = S.st && S.st.hasTrack && !S.st.ad ? S.st.fmt : null;
    el.hidden = !f;
    if (!f) return;
    const txt = `${f.kbps} kbps · ${Number(f.khz).toLocaleString(i18n.lang)} kHz`;
    if (el.textContent !== txt) el.textContent = txt;
    el.title = tf("fmtTip", f.codec + " · " + (f.ch === 1 ? "mono" : "stereo"));
  }

  // Health of the connection with YouTube Music (see the bridge): a notice in Settings when YouTube changed
  // something and Michiamp is using a backup way, or when a function stopped working. A state is only shown
  // when it lasts, so a song that is still loading does not count.
  let healthTimer = 0;
  function onHealth(d) {
    const v = Object.values(d || {});
    const st = v.indexOf("fail") >= 0 ? "fail" : v.indexOf("alt") >= 0 ? "alt" : "ok";
    clearTimeout(healthTimer);
    healthTimer = setTimeout(() => {
      S.health = st;
      renderHealth();
      if (st === "fail" && !S.healthWarned) { S.healthWarned = true; toast(t("hFail")); }
    }, st === "ok" ? 0 : 8000);
  }
  function renderHealth() {
    const el = $("ytmHealth"), st = S.health || "ok";
    el.hidden = st === "ok";
    el.textContent = st === "fail" ? t("hFail") : st === "alt" ? t("hAlt") : "";
    el.classList.toggle("bad", st === "fail");
  }

  function listCover(l) {
    const th = l.items.find(x => x.thumb);
    return `<span class="cover">${th ? `<img src="${esc(th.thumb)}" alt="">` : svg("i-queue")}</span>`;
  }

  // Local lists (this PC). With an account they are shown under its playlists, ready to be uploaded.
  function localRows(upload) {
    if (!S.lists.length) return upload ? "" : `<div class="state">${esc(t("listsEmpty"))}</div>`;
    return S.lists.map(l => `
          <div class="listRow${S.local && S.local.id === l.id ? " playing" : ""}" data-l="${esc(l.id)}">
            ${listCover(l)}
            <span class="tx"><div class="t">${esc(l.name)}</div><div class="s">${esc(songCount(l.items.length))}</div></span>
            <span class="acts">${upload ? `<button class="cb sm" data-a="upload" title="${esc(t("plUpload"))}">${svg("i-upload")}</button>` : ""}<button class="cb sm" data-a="rename" title="${esc(t("rename"))}">${svg("i-edit")}</button><button class="cb sm" data-a="delete" title="${esc(t("del"))}">${svg("i-trash")}</button>${playListBtn("local:" + l.id, "playList", true)}</span>
          </div>`).join("");
  }
  function plSub(l) {
    const priv = PRIV_KEYS[l.privacy] ? t(PRIV_KEYS[l.privacy]) : "";
    return [priv, l.sub].filter(Boolean).join(" • ");
  }
  function renderPlOverview(box) {
    if (!S.pl.lists && !S.pl.loading && !S.pl.error) loadPl();
    else if (S.pl.lists && Date.now() - S.pl.at > 60000 && !S.pl.loading) loadPl();   // new playlists made elsewhere
    const lists = S.pl.lists;
    let html = `<div class="paneHead"><span class="withIcon">${svg("i-library")}${esc(t("plMine"))}</span>` +
      `<span class="headBtns"><button class="link" data-a="plNew">${esc("＋ " + t("plNew"))}</button><button class="cb sm" data-a="plRefresh" title="${esc(t("refresh"))}" aria-label="${esc(t("refresh"))}"><svg><use href="#i-refresh"/></svg></button></span></div>`;
    if (!lists) html += `<div class="state">${esc(S.pl.error ? t("plError") : t("loadingShort"))}</div>`;
    else if (!lists.length) html += `<div class="state">${esc(t("plEmpty"))}</div>`;
    else html += lists.map(l => `
          <div class="listRow" data-pl="${esc(l.id)}">
            <span class="cover">${l.thumb ? `<img src="${esc(l.thumb)}" alt="">` : svg("i-queue")}</span>
            <span class="tx"><div class="t">${esc(l.title)}</div><div class="s">${esc(plSub(l))}</div></span>
            <span class="acts"><button class="cb sm" data-a="plRename" title="${esc(t("rename"))}">${svg("i-edit")}</button><button class="cb sm" data-a="plDelete" title="${esc(t("plDelete"))}">${svg("i-trash")}</button>${playListBtn(l.id, "plPlay", true)}</span>
          </div>`).join("");
    if (S.lists.length) {
      html += `<div class="paneHead sub"><span class="withIcon">${svg("i-pc")}${esc(t("myLists"))}</span></div>` +
        `<div class="localNote">${esc(t("plLocalNote"))}</div>` + localRows(true);
    }
    box.innerHTML = html;
  }
  // Editor of one playlist, like the list editors of classic players: move, remove, rename, privacy, delete
  function renderPlEditor(box) {
    const o = S.pl.open || { id: S.pl.openId, items: [], loading: true };
    const cur = S.st && S.st.videoId;
    const priv = PRIV_KEYS[o.privacy] ? t(PRIV_KEYS[o.privacy]) : t("plPrivacy");
    let html = `
      <div class="listHead">
        <button class="cb sm" data-a="plBack" title="${esc(t("back"))}">${svg("i-back")}</button>
        <span class="name">${esc(o.title || "")}</span>
        ${playListBtn(o.id, "plPlay")}
        <button class="link" data-a="plPrivacy" title="${esc(t("plPrivacy"))}">${esc(priv)}</button>
        <button class="cb sm" data-a="plRename" title="${esc(t("rename"))}">${svg("i-edit")}</button>
        <button class="cb sm" data-a="plDelete" title="${esc(t("plDelete"))}">${svg("i-trash")}</button>
      </div>`;
    if (o.loading && !o.items.length) html += `<div class="state">${esc(t("loadingShort"))}</div>`;
    else if (o.error) html += `<div class="state">${esc(t("plError"))}</div>`;
    else if (!o.items.length) html += `<div class="state">${esc(t("listEmpty"))}</div>`;
    else html += `<ol class="list">` + o.items.map((it, i) => `
        <li class="item${it.v === cur ? " sel" : ""}" data-i="${i}">
          <span class="n">${i + 1}</span>${img(it.thumb)}
          <span class="tx"><div class="t">${esc(it.title)}</div><div class="s">${esc(it.artist)}</div></span>
          <span class="acts">${it.set ? `
            <button class="act" data-a="plUp" title="${esc(t("moveUp"))}">${svg("i-up")}</button>
            <button class="act" data-a="plDown" title="${esc(t("moveDown"))}">${svg("i-down")}</button>
            <button class="act" data-a="plRemove" title="${esc(t("remove"))}">${svg("i-trash")}</button>` : ""}
            <span class="d">${esc(it.dur)}</span>
          </span></li>`).join("") + `</ol>`;
    box.innerHTML = html;
  }
  // Rename or delete a playlist of the account (it always asks first). They resolve to the new name / true, or null.
  async function plRename(id, title) {
    const nm = ((await ask(t("rename"), title || "", true)) || "").trim().slice(0, 150);
    if (!nm || nm === title) return null;
    const r = await plCall("rename", { id, title: nm });
    if (!r.ok) { toast(t("plEditError")); return null; }
    const l = (S.pl.lists || []).find(x => x.id === id); if (l) l.title = nm;
    if (S.pl.open && S.pl.open.id === id) S.pl.open.title = nm;
    plTouched();
    return nm;
  }
  async function plDelete(id, title) {
    if (!(await ask(tf("plDeleteConfirm", title || ""), "", false))) return null;
    const r = await plCall("delete", { id });
    if (!r.ok) { toast(t("plEditError")); return null; }
    toast(tf("plDeleted", title || ""));
    S.pl.lists = (S.pl.lists || []).filter(x => x.id !== id);
    if (S.pl.openId === id) { S.pl.openId = ""; S.pl.open = null; }
    plTouched();
    return true;
  }
  function plTouched() {
    delete S.library.data.playlists;                                // read again when the library is next shown
    if (S.mode === "queue" && S.qTab === "lists") renderLists();
    plChanged();
  }
  // Account playlist actions (from the lists panel). Returns true when the click was one of them.
  async function plClick(e) {
    const a = e.target.closest("[data-a]"), act = a && a.dataset.a, row = e.target.closest("[data-pl]");
    if (act === "plNew") { const id = await plCreate([], ""); if (id) plOpen(id); return true; }
    if (act === "plRefresh") { loadPl(); return true; }
    if (row) {
      const id = row.dataset.pl;
      const title = (S.pl.lists || []).filter(x => x.id === id).map(x => x.title)[0] || "";
      if (act === "plPlay") { if (!pausedList(id)) playTarget({ l: id }, title); }
      else if (act === "plRename") await plRename(id, title);
      else if (act === "plDelete") await plDelete(id, title);
      else { plOpen(id); $("panel").scrollTop = 0; }
      return true;
    }
    if (act === "upload") { plUpload(findList(e.target.closest("[data-l]").dataset.l)); return true; }
    const o = S.pl.openId && S.pl.open;
    if (!o || !signedIn()) return false;
    if (act === "plBack") { S.pl.openId = ""; S.pl.open = null; renderLists(); return true; }
    if (act === "plPlay") { if (!pausedList(o.id)) playTarget({ l: o.id }, o.title); return true; }
    if (act === "plRename") { await plRename(o.id, o.title); return true; }
    if (act === "plPrivacy") {
      const items = [{ label: t("plPrivacy"), flags: "h" }].concat(["PRIVATE", "UNLISTED", "PUBLIC"].map(p => ({ id: p, label: t(PRIV_KEYS[p]), flags: o.privacy === p ? "c" : "" })));
      nativeMenu(a, items, async p => {
        const r = await plCall("privacy", { id: o.id, privacy: p });
        if (!r.ok) { toast(t("plEditError")); return; }
        o.privacy = p; toast(t(PRIV_KEYS[p])); renderLists(); plChanged();
      });
      return true;
    }
    if (act === "plDelete") { await plDelete(o.id, o.title); return true; }
    const li = e.target.closest(".item");
    if (!li) return false;
    const i = +li.dataset.i, it = o.items[i];
    if (!it) return true;
    if (act === "plRemove") {
      const r = await plCall("remove", { id: o.id, v: it.v, set: it.set });
      if (!r.ok) { toast(t("plEditError")); return true; }
      o.items.splice(o.items.indexOf(it), 1); renderLists(); plChanged();
      return true;
    }
    if (act === "plUp" || act === "plDown") {
      const j = act === "plUp" ? i - 1 : i + 1;
      if (j < 0 || j >= o.items.length) return true;
      // YouTube moves an entry "before" another one: up = before the previous; down = before the one after next
      const before = act === "plUp" ? o.items[j].set : (o.items[i + 2] ? o.items[i + 2].set : "");
      [o.items[i], o.items[j]] = [o.items[j], o.items[i]];
      renderLists();
      const r = await plCall("move", { id: o.id, set: it.set, before });
      if (!r.ok) { toast(t("plEditError")); plOpen(o.id); }
      return true;
    }
    playTarget({ v: it.v, l: o.id }, it.title);
    return true;
  }
  // A local list to the account: a new private playlist with its songs (the local copy can then be removed)
  async function plUpload(l) {
    if (!l) return;
    if (!l.items.length) { toast(t("listEmpty")); return; }
    toast(t("plUploading"));
    const r = await plCall("create", { title: l.name.slice(0, 150), privacy: "PRIVATE", videoIds: l.items.map(x => x.v) }, 90000);
    if (!r.ok) { toast(t("plCreateError")); return; }
    toast(tf("plCreatedN", l.name, l.items.length));
    plChanged();
    if (await ask(tf("plUploadedDel", l.name), "", false)) {
      if (S.local && S.local.id === l.id) localStop();
      S.lists = S.lists.filter(x => x !== l); saveLists();
    }
    renderLists();
  }

  function renderLists() {
    const box = $("listsView");
    const open = S.openList && findList(S.openList);
    if (!open) {
      S.openList = null;
      if (signedIn()) { if (S.pl.openId) renderPlEditor(box); else renderPlOverview(box); return; }
      box.innerHTML = `<div class="paneHead"><span class="withIcon">${svg("i-pc")}${esc(t("myLists"))}</span><button class="link" data-a="new">${esc(t("newListBtn"))}</button></div>` +
        `<div class="localNote">${esc(t("plSignIn"))}</div>` + localRows(false);
      return;
    }
    const playingThis = S.local && S.local.id === open.id;
    const curIdx = playingThis ? S.local.order[S.local.pos] : -1;
    box.innerHTML = `
      <div class="listHead">
        <button class="cb sm" data-a="closeList" title="${esc(t("back"))}">${svg("i-back")}</button>
        <span class="name">${esc(open.name)}</span>
        ${playListBtn("local:" + open.id, "playList")}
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
            <button class="act" data-a="remove" title="${esc(t("remove"))}">${svg("i-trash")}</button>
            <span class="d">${esc(it.dur)}</span>
          </span></li>`).join("") + `</ol>` : `<div class="state">${esc(t("listEmpty"))}</div>`);
  }

  async function localRename(l) {
    const nm = l && ((await ask(t("rename"), l.name, true)) || "").trim();
    if (nm) { l.name = nm.slice(0, 80); saveLists(); renderLists(); }
  }
  async function localDelete(l) {
    if (!l || !(await ask(tf("deleteConfirm", l.name), "", false))) return;
    if (S.local && S.local.id === l.id) localStop();
    S.lists = S.lists.filter(x => x !== l);
    if (S.openList === l.id) S.openList = null;
    saveLists(); renderLists();
  }
  // A local list changed: if it is playing, keep going from the same song
  function localEdited(l, change) {
    const playing = S.local && S.local.id === l.id, cur = playing ? l.items[S.local.order[S.local.pos]] : null;
    change();
    if (playing) {
      const ci = cur ? l.items.indexOf(cur) : -1;
      if (ci < 0) localStop();
      else { S.local.order = buildOrder(l.items.length, ci); S.local.pos = S.localOpts.shuffle ? 0 : ci; saveLocal(); }
    }
    saveLists(); renderLists();
  }

  $("listsView").addEventListener("click", async e => {
    if (!S.openList && signedIn() && await plClick(e)) return;
    const a = e.target.closest("[data-a]"), row = e.target.closest("[data-l]"), li = e.target.closest(".item");
    const act = a && a.dataset.a;
    const open = S.openList && findList(S.openList);
    if (act === "new") { const l = await newList([]); if (l) { S.openList = l.id; renderLists(); } return; }
    if (row && !open) {
      if (act === "playList") { if (!pausedList("local:" + row.dataset.l)) localStart(row.dataset.l, 0); }
      else if (act === "rename") localRename(findList(row.dataset.l));
      else if (act === "delete") localDelete(findList(row.dataset.l));
      else { S.openList = row.dataset.l; renderLists(); $("panel").scrollTop = 0; }
      return;
    }
    if (!open) return;
    if (act === "closeList") { S.openList = null; renderLists(); return; }
    if (act === "playList") { if (!pausedList("local:" + open.id)) localStart(open.id, 0); return; }
    if (act === "rename") { localRename(open); return; }
    if (act === "delete") { localDelete(open); return; }
    if (!li) return;
    const i = +li.dataset.i;
    if (act === "remove" || act === "up" || act === "down") {
      const j = act === "up" ? i - 1 : i + 1;
      if (act !== "remove" && (j < 0 || j >= open.items.length)) return;
      localEdited(open, () => {
        if (act === "remove") open.items.splice(i, 1);
        else [open.items[i], open.items[j]] = [open.items[j], open.items[i]];
      });
      return;
    }
    localStart(open.id, i);
  });

  // ---- Change the order of a list by dragging its songs. can(li): whether that row can move; drop(from, to): the song
  // at place `from` was let go at place `to` (counted without it)
  function dragSort(box, can, drop) {
    let d = null, muteClick = 0;
    const line = document.createElement("div");
    line.className = "dropLine";
    const stop = () => {
      if (!d) return;
      if (d.on) { d.li.classList.remove("dragging"); document.body.classList.remove("sorting"); line.remove(); cancelAnimationFrame(d.raf); }
      d = null;
    };
    const place = () => {
      const rows = Array.from(d.ol.querySelectorAll(":scope > .item"));
      let k = rows.findIndex(x => { const r = x.getBoundingClientRect(); return d.y < r.top + r.height / 2; });
      if (k < 0) k = rows.length;
      d.k = k;
      const o = d.ol.getBoundingClientRect(), r = (rows[k] || rows[rows.length - 1]).getBoundingClientRect();
      line.style.top = Math.round((rows[k] ? r.top : r.bottom) - o.top) + "px";
    };
    const scroll = () => {                                            // near the edges the list moves by itself
      if (!d || !d.on) return;
      if (!d.li.isConnected) { stop(); return; }                      // the list was drawn again meanwhile
      const p = $("panel"), r = p.getBoundingClientRect(), up = r.top + 48 - d.y, down = d.y - (r.bottom - 48);
      if (up > 0) p.scrollTop -= Math.min(14, up / 3); else if (down > 0) p.scrollTop += Math.min(14, down / 3);
      place();
      d.raf = requestAnimationFrame(scroll);
    };
    box.addEventListener("dragstart", e => e.preventDefault());
    box.addEventListener("pointerdown", e => {
      const li = e.target.closest(".item");
      if (e.button || e.pointerType === "touch" || !li || e.target.closest("button") || !can(li)) return;
      d = { li, ol: li.parentNode, y0: e.clientY, y: e.clientY, id: e.pointerId, on: false };
    });
    window.addEventListener("pointermove", e => {
      if (!d || e.pointerId !== d.id) return;
      d.y = e.clientY;
      if (d.on || Math.abs(d.y - d.y0) < 6) return;
      d.on = true; d.li.classList.add("dragging"); document.body.classList.add("sorting"); d.ol.appendChild(line);
      scroll();
    });
    window.addEventListener("pointerup", e => {
      if (!d || e.pointerId !== d.id) return;
      if (!d.on) { d = null; return; }
      const from = Array.from(d.ol.querySelectorAll(":scope > .item")).indexOf(d.li), to = d.k > from ? d.k - 1 : d.k, ok = d.li.isConnected;
      muteClick = performance.now();
      stop();
      if (ok && from >= 0 && to !== from) drop(from, to);
    });
    window.addEventListener("pointercancel", stop);
    window.addEventListener("blur", stop);
    // letting go is not a click on the song
    window.addEventListener("click", e => { if (muteClick && performance.now() - muteClick < 80) { e.stopPropagation(); e.preventDefault(); } muteClick = 0; }, true);
  }
  const moveItem = (a, from, to) => a.splice(to, 0, a.splice(from, 1)[0]);
  // YouTube moves an entry "before" another one (none: to the end)
  const plMove = (id, items, to) => plCall("move", { id, set: items[to].set, before: items[to + 1] ? items[to + 1].set : "" });
  dragSort($("listsView"), li => li.dataset.i != null && (S.openList ? true : !!(S.pl.open && !S.pl.open.loading && S.pl.open.items[+li.dataset.i] && S.pl.open.items[+li.dataset.i].set)), async (from, to) => {
    const l = S.openList && findList(S.openList);
    if (l) { localEdited(l, () => moveItem(l.items, from, to)); return; }
    const o = S.pl.open;
    moveItem(o.items, from, to); renderLists();
    const r = await plMove(o.id, o.items, to);
    if (!r.ok) { toast(t("plEditError")); plOpen(o.id); }
  });
  // In the page of a playlist of the user
  dragSort($("searchResults"), li => { const it = resultIndex[+li.dataset.k]; return !!(it && it.set); }, async (from, to) => {
    const pg = S.nav[S.nav.length - 1], s = pg && pg.data && pg.data.sections.find(x => x.items.some(it => it.set));
    if (!s) return;
    if (pg.data.more) to = Math.min(to, s.items.length - 2);          // only the first songs are shown: after the last one there are others
    if (to === from) return;
    const before = s.items.slice(), show = () => { const top = $("panel").scrollTop; if (S.mode === "search" && S.nav[S.nav.length - 1] === pg) { renderSearch(); $("panel").scrollTop = top; } };
    moveItem(s.items, from, to); show();
    const r = await plMove(pg.id.replace(/^VL/, ""), s.items, to);
    if (!r.ok) { toast(t("plEditError")); s.items = before; show(); }
  });

  $("queueList").addEventListener("click", e => {
    const li = e.target.closest(".item");
    if (!li) return;
    if (S.local && li.dataset.p != null) { S.local.pos = +li.dataset.p; playLocalCurrent(); }
    else if (li.dataset.i != null) { S.seekHold = null; post("cmd:playIndex|" + li.dataset.i); }
  });
  $("queueRefresh").onclick = () => {
    if (S.local) { renderQueue(); toast(t("tQueue")); return; }
    S.queueAsked = true; $("queueRefresh").classList.add("busy");
    post("cmd:queue");
    setTimeout(() => { if (S.queueAsked) { S.queueAsked = false; $("queueRefresh").classList.remove("busy"); toast(t("searchError")); } }, 8000);
  };
  $("queueSave").onclick = () => { toast(t("queueSaving")); post("cmd:queueData"); };
  document.querySelectorAll(".tab").forEach(b => { b.onclick = () => { S.qTab = b.dataset.tab; if (S.qTab === "queue" && !S.local) post("cmd:queue"); renderQueuePanel(); }; });

  async function onQueueData(d) {
    if (!d || d.error || !d.items || !d.items.length) { toast(t("searchError")); return; }
    const st = disp(), name = st && st.hasTrack ? st.title : "";
    if (signedIn()) {   // a playlist of the account; signed out, a local list
      const id = await plCreate(d.items, name);
      if (id) { S.qTab = "lists"; S.openList = null; renderQueuePanel(); plOpen(id); }
      return;
    }
    const l = await newList(d.items, name);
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
      <span class="acts">${canAdd ? `<button class="act" data-a="add" title="${esc(t("plSave"))}">${svg("i-add")}</button>` : ""}${it.set || it.liked ? `<button class="act keep" data-a="unlist" title="${esc(t(it.liked ? "moreUnlike" : "remove"))}">${svg("i-trash")}</button>` : ""}<span class="d">${esc(it.dur || "")}</span></span></li>`;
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
    const f = normText(lib.filter).trim();
    const items = (data.items || []).filter(it => !f || normText(it.title + " " + it.sub).indexOf(f) >= 0);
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

  // A playlist of the user: YouTube says so, or it is in the list of the ones that can be edited
  const isOwnPage = pg => /^VLPL/.test(pg.id) && !!pg.data && (!!pg.data.own || (S.pl.lists || []).some(l => "VL" + l.id === pg.id));
  async function pageAction(act, pg) {
    const id = pg.id.slice(2), title = (pg.data.header && pg.data.header.title) || pg.title || "";
    if (act === "pageShare") { shareItem(title, "", "playlist?list=" + encodeURIComponent(id)); return; }
    if (act === "pageRename") {
      const nm = await plRename(id, title);
      if (nm) { pg.title = nm; if (pg.data.header) pg.data.header.title = nm; if (S.mode === "search") renderSearch(); }
      return;
    }
    if (await plDelete(id, title)) {
      const i = S.nav.indexOf(pg);
      if (i >= 0) goBack(i);
      if (S.mode === "search" && !S.search.query && !S.nav.length) { loadLibrary(); renderSearch(); }
    }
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
    let html = crumbsHtml();
    if (h) {
      // Play (shuffle and saving are already in the player), and what can be done with a playlist
      const own = isOwnPage(pg), pl = /^VLPL/.test(pg.id);
      const btns = h.play ? `<div class="bBtns">${playListBtn(h.play.l, "pagePlay")}` +
        (own ? `<button class="cb sm" data-a="pageRename" title="${esc(t("rename"))}">${svg("i-edit")}</button><button class="cb sm" data-a="pageDelete" title="${esc(t("plDelete"))}">${svg("i-trash")}</button>` : "") +
        (pl ? `<button class="cb sm" data-a="pageShare" title="${esc(t("share"))}">${svg("i-share")}</button>` : "") + `</div>` : "";
      // Pages without a header from YouTube (some upload pages) only get the button
      const title = h.title || pg.title;
      html += title ? `<div class="bHead">${img(h.thumb || pg.thumb)}<div class="bt"><div class="bTitle">${esc(title)}</div><div class="bSub">${esc(h.sub)}</div>${btns}</div></div>`
        : `<div class="bHead plain">${btns}</div>`;
    }
    html += sectionsHtml(d.sections || [], h && h.thumb, h && h.sub);
    box.innerHTML = html || `<div class="state">${esc(t("noResults"))}</div>`;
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

  // Liked songs (in the library, or the page of that playlist): taking a song out is removing its like. It is easy to
  // put back, so it is not asked: it can be undone
  const unliked = new Set();                                         // taken out while the library is still loading
  async function unlike(pg, it, btn) {
    const list = () => { const s = pg ? pg.data.sections.find(x => x.items.some(y => y.liked)) : S.library.data.liked; return (s && s.items) || []; };
    const show = () => {
      if (S.mode !== "search" || S.nav[S.nav.length - 1] !== pg) return;
      const top = $("panel").scrollTop;
      if (pg) renderSearch(); else if (S.library.kind === "liked" && !S.search.data) renderLibraryList();
      $("panel").scrollTop = top;
    };
    btn.disabled = true;
    const r = await plCall("like", { v: it.v, on: false });
    if (!r.ok) { btn.disabled = false; toast(t("plEditError")); return; }
    unliked.add(it.v);
    const items = list(), i = items.findIndex(y => y.v === it.v), song = i < 0 ? it : items.splice(i, 1)[0];
    if (pg) delete S.library.data.liked;
    show();
    undoable(tf("unliked", song.title), async () => {
      const u = await plCall("like", { v: song.v, on: true });
      if (!u.ok) { toast(t("plEditError")); return; }
      unliked.delete(song.v);
      const now = list();
      if (!now.some(y => y.v === song.v)) now.splice(Math.max(0, Math.min(i, now.length)), 0, song);
      show();
    });
  }
  let undoT = 0;
  function undoable(text, undo) {
    clearTimeout(undoT);
    $("undoText").textContent = text; $("undo").hidden = false;
    $("undoBtn").onclick = () => { clearTimeout(undoT); $("undo").hidden = true; undo(); };
    undoT = setTimeout(() => { $("undo").hidden = true; }, 7000);
  }
  // Take a song out of one of the user's playlists, from the page of the playlist
  async function unlist(pg, it, btn) {
    if (btn.disabled) return;
    if (it.liked) { unlike(pg, it, btn); return; }
    if (!pg || !pg.data) return;
    btn.disabled = true;
    const id = pg.id.replace(/^VL/, "");
    const r = await plCall("remove", { id, v: it.v, set: it.set });
    if (!r.ok) { btn.disabled = false; toast(t("plEditError")); return; }
    for (const s of pg.data.sections) s.items = s.items.filter(x => x.set !== it.set);
    const top = $("panel").scrollTop;
    if (S.mode === "search" && S.nav[S.nav.length - 1] === pg) { renderSearch(); $("panel").scrollTop = top; }
    plChanged();
    if (S.pl.open && S.pl.open.id === id) plOpen(id);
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
    if (a && a.dataset.a === "pagePlay" && pg && pg.data && pg.data.header) { if (!pausedList(pg.data.header.play.l)) playTarget(pg.data.header.play, pg.data.header.title); return; }
    if (a && /^page(Rename|Delete|Share)$/.test(a.dataset.a) && pg && pg.data) { pageAction(a.dataset.a, pg); return; }
    const el = e.target.closest("[data-k]");
    if (!el) return;
    const it = resultIndex[+el.dataset.k];
    if (a && a.dataset.a === "add") { addMenu(a, [trackFromItem(it)]); return; }
    if (a && a.dataset.a === "unlist") { unlist(pg, it, a); return; }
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
  // Presets of the user (saved on this PC) and AUTO: while it is on, the equalizer set for a song is remembered for
  // that song (or its album or artist, from the menu) and gives way to the user's normal one when something else plays.
  S.eqUser = store.get("eqUser", []);
  S.eqAutoOn = store.get("eqAutoOn", false);
  S.eqAuto = store.get("eqAuto", {});
  // The user's normal equalizer while the one of a song is loaded. Saved, so closing Michiamp then does not lose it.
  S.eqBase = store.get("eqBase", null);
  if (S.eqBase) S.eqFrom = "song";
  const copyEq = e => ({ pre: e.pre, bands: e.bands.slice(), preset: e.preset });
  const autoActive = () => S.eq.on && S.eqAutoOn;                      // ON rules: with the equalizer off, AUTO and MEM rest
  function turnEq(on) { S.eq.on = on; autoEq(); sendEq(); }
  function setEqFrom(f) {
    if (f && !S.eqFrom) S.eqBase = copyEq(S.eq);
    if (!f) S.eqBase = null;
    S.eqFrom = f;
    store.set("eqBase", S.eqBase);
  }
  // Every change of the user goes through here. With AUTO on it belongs to the song that is playing (or to its album or
  // artist, when that is the one loaded); with AUTO or the equalizer off it is the user's normal equalizer.
  function changeEq(change) {
    const k = autoKeys(S.st), f = autoActive() && (k[S.eqFrom] ? S.eqFrom : k.song ? "song" : null);
    setEqFrom(f || null);
    change();
    if (f) { S.eqAuto[k[f]] = copyEq(S.eq); store.set("eqAuto", S.eqAuto); }
    renderEq(); sendEq();
  }
  const presetName = k => EQ_PRESETS[k] ? t("p_" + k) : ((S.eqUser.find(p => p.id === k) || {}).name || t("p_custom"));
  function buildEq() {
    const band = (cls, label, i) => `<div class="band ${cls}"><span class="val"></span>
      <input type="range" min="-12" max="12" step="1" data-b="${i}" aria-label="${label}${i < 0 ? "" : " Hz"}"><span class="lbl">${label}</span></div>`;
    $("eqSliders").innerHTML = band("pre", esc(t("preamp")), -1) + EQ_LABELS.map((l, i) => band("", l, i)).join("");
    $("eqSliders").querySelectorAll("input").forEach(inp => {
      inp.addEventListener("input", () => {
        const i = +inp.dataset.b, v = +inp.value;
        if (!S.eq.on) turnEq(true);
        changeEq(() => {
          if (i < 0) S.eq.pre = v; else S.eq.bands[i] = v;
          S.eq.preset = matchPreset();
        });
      });
      inp.addEventListener("dblclick", () => { inp.value = 0; inp.dispatchEvent(new Event("input")); });
    });
  }
  function matchPreset() {
    const same = b => b.every((v, i) => v === S.eq.bands[i]);
    const cur = S.eqUser.find(p => p.id === S.eq.preset);
    if (cur && same(cur.bands) && cur.pre === S.eq.pre) return cur.id;
    for (const k in EQ_PRESETS) if (same(EQ_PRESETS[k])) return k;
    const u = S.eqUser.find(p => same(p.bands) && p.pre === S.eq.pre);
    return u ? u.id : "custom";
  }
  function applyPreset(k) {
    const p = EQ_PRESETS[k], u = S.eqUser.find(x => x.id === k);
    if (!p && !u) return;
    if (!S.eq.on && k !== "flat") turnEq(true);
    changeEq(() => {
      S.eq.bands = (p || u.bands).slice();
      S.eq.pre = u ? u.pre : -Math.round(Math.max(0, ...p) / 2);   // avoids clipping when bands are boosted
      S.eq.preset = k;
    });
  }
  // ---- AUTO: which saved equalizer belongs to the song that is playing (song first, then album, then artist)
  const autoKeys = st => {
    if (!st || !st.hasTrack || !st.videoId) return {};
    const n = x => normText(x).trim();
    return {
      song: "s:" + st.videoId,
      album: st.albumId ? "a:" + st.albumId : (st.album ? "a:" + n(st.artist) + "|" + n(st.album) : ""),
      artist: st.artistId ? "r:" + st.artistId : (st.artist ? "r:" + n(st.artist) : "")
    };
  };
  function autoEq() {
    const k = autoKeys(S.st);
    let from = null, saved = null;
    if (autoActive()) for (const f of ["song", "album", "artist"]) if (k[f] && S.eqAuto[k[f]]) { from = f; saved = S.eqAuto[k[f]]; break; }
    if (saved) {
      setEqFrom(from);
      Object.assign(S.eq, { pre: saved.pre, bands: saved.bands.slice(), preset: saved.preset || "custom" });
      if (!EQ_PRESETS[S.eq.preset] && !S.eqUser.some(p => p.id === S.eq.preset)) S.eq.preset = matchPreset();
      renderEq(); sendEq();
    } else if (S.eqFrom) {
      if (S.eqBase) Object.assign(S.eq, copyEq(S.eqBase));
      setEqFrom(null);
      renderEq(); sendEq();
    } else renderEq();                                                 // MEM depends on the song
  }
  function eqMenu(anchor) {
    const k = autoKeys(S.st), cur = S.eqUser.find(p => p.id === S.eq.preset);
    const items = [{ label: t("eqLoad") }];
    if (S.eqUser.length) {
      items.push({ level: 1, flags: "h", label: t("eqMine") });
      S.eqUser.forEach(p => items.push({ level: 1, id: "load:" + p.id, label: p.name, flags: S.eq.preset === p.id ? "c" : "" }));
      items.push({ level: 1, flags: "s", label: "-" });
      items.push({ level: 1, flags: "h", label: t("eqBuiltIn") });
    }
    Object.keys(EQ_PRESETS).forEach(p => items.push({ level: 1, id: "load:" + p, label: t("p_" + p), flags: S.eq.preset === p ? "c" : "" }));
    items.push({ label: t("eqSave") });
    items.push({ level: 1, id: "new", label: t("eqSaveNew") });
    if (cur) items.push({ level: 1, id: "replace", label: tf("eqReplace", cur.name) });
    items.push({ level: 1, flags: "s", label: "-" }, { level: 1, flags: "h", label: t("eqAutoHead") });
    [["song", "eqForSong"], ["album", "eqForAlbum"], ["artist", "eqForArtist"]].forEach(([f, key]) => items.push({ level: 1, id: "auto:" + f, label: t(key), flags: k[f] && S.eq.on ? "" : "d" }));
    const autos = ["song", "album", "artist"].filter(f => k[f] && S.eqAuto[k[f]]), total = Object.keys(S.eqAuto).length;
    items.push({ label: t("eqDelete"), flags: S.eqUser.length || autos.length ? "" : "d" });
    S.eqUser.forEach(p => items.push({ level: 1, id: "del:" + p.id, label: tf("eqDelPreset", p.name) }));
    if (S.eqUser.length && autos.length) items.push({ level: 1, flags: "s", label: "-" });
    autos.forEach(f => items.push({ level: 1, id: "delauto:" + f, label: t(f === "song" ? "eqDelAutoSong" : f === "album" ? "eqDelAutoAlbum" : "eqDelAutoArtist") }));
    items.push({ flags: "s", label: "-" }, { label: t("eqReset") });
    items.push({ level: 1, id: "flat", label: t("eqFlat") }, { level: 1, flags: "s", label: "-" });
    items.push({ level: 1, id: "clearauto", label: tf("eqClearAuto", "", total), flags: total ? "" : "d" });
    nativeMenu(anchor, items, id => eqMenuPick(id, k, cur));
  }
  async function eqMenuPick(id, k, cur) {
    if (id.indexOf("load:") === 0) { applyPreset(id.slice(5)); return; }
    if (id === "flat") { applyPreset("flat"); return; }
    if (id === "new") {
      const name = ((await ask(t("eqNamePrompt"), presetName(S.eq.preset) === t("p_custom") ? "" : presetName(S.eq.preset), true)) || "").trim().slice(0, 40);
      if (!name) return;
      const p = { id: "u-" + uid().slice(-8).toLowerCase().replace(/[^a-z0-9]/g, ""), name, pre: S.eq.pre, bands: S.eq.bands.slice() };
      S.eqUser.push(p); store.set("eqUser", S.eqUser);
      S.eq.preset = p.id; renderEq(); sendEq(); toast(t("tEqSaved"));
      return;
    }
    if (id === "replace" && cur) {
      cur.pre = S.eq.pre; cur.bands = S.eq.bands.slice(); store.set("eqUser", S.eqUser); toast(t("tEqSaved"));
      return;
    }
    if (id.indexOf("auto:") === 0) {
      const f = id.slice(5);
      if (!k[f]) return;
      S.eqAuto[k[f]] = copyEq(S.eq);
      // For the whole album or artist: it replaces the one this song had, which would win over it
      if (f !== "song") delete S.eqAuto[k.song];
      if (f === "artist") delete S.eqAuto[k.album];
      store.set("eqAuto", S.eqAuto);
      if (!S.eqAutoOn) { S.eqAutoOn = true; store.set("eqAutoOn", true); }
      setEqFrom(f);
      renderEq(); toast(eqScope("eqMem", f));
      return;
    }
    if (id.indexOf("del:") === 0) {
      const p = S.eqUser.find(x => x.id === id.slice(4));
      if (!p || !(await ask(tf("eqDelConfirm", p.name)))) return;
      S.eqUser = S.eqUser.filter(x => x !== p); store.set("eqUser", S.eqUser);
      if (S.eq.preset === p.id) S.eq.preset = matchPreset();
      renderEq(); sendEq();
      return;
    }
    if (id === "clearauto") { clearAuto(); return; }
    if (id.indexOf("delauto:") === 0) {
      forgetAuto(id.slice(8), k);
    }
  }
  const eqScope = (key, f) => t(key + f[0].toUpperCase() + f.slice(1));   // eqMemSong, eqMemAlbum, eqMemArtist...
  // Deletes what AUTO keeps for this song, album or artist, which goes back to the next one or to the normal equalizer
  function forgetAuto(f, k) {
    const key = k[f], old = S.eqAuto[key];
    if (!old) return;
    const put = v => { if (v) S.eqAuto[key] = v; else delete S.eqAuto[key]; store.set("eqAuto", S.eqAuto); autoEq(); renderEq(); };
    put(null);
    undoable(eqScope("eqGone", f), () => put(old));
  }
  // Everything AUTO keeps. The question says how many of each: keys start with s: (song), a: (album) or r: (artist)
  async function clearAuto() {
    const keys = Object.keys(S.eqAuto), detail = [["s:", "fSongs"], ["a:", "fAlbums"], ["r:", "fArtists"]]
      .map(([p, name]) => [t(name), keys.filter(x => x.indexOf(p) === 0).length]).filter(x => x[1]).map(x => x.join(": ")).join(" · ");
    if (!(await ask(tf("eqClearConfirm", "", keys.length) + "\n" + detail))) return;
    S.eqAuto = {}; store.set("eqAuto", S.eqAuto);
    autoEq(); renderEq(); toast(t("eqCleared"));
  }
  function renderEq() {
    setKey($("eqOn"), S.eq.on, false);
    setKey($("eqAuto"), autoActive(), false);
    $("eqAuto").setAttribute("aria-disabled", String(!S.eq.on));
    $("eqAuto").title = t(S.eq.on ? "eqAutoT" : "eqOnFirst");
    $("eqPanel").classList.toggle("off", !S.eq.on);
    // MEM: lit when what plays has its own equalizer
    const mem = $("eqMem"), can = autoActive() && !!autoKeys(S.st).song;
    setKey(mem, !!S.eqFrom, false);
    mem.setAttribute("aria-disabled", String(!can));
    mem.setAttribute("aria-pressed", String(!!S.eqFrom));
    mem.title = !autoActive() ? t(S.eq.on ? "eqMemOff" : "eqOnFirst") : S.eqFrom ? eqScope("eqMem", S.eqFrom) + ". " + t("eqMemClick") : t("eqMemSave");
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
    ["S", "kShuffle"], ["R", "kRepeat"], ["V", "kVideo"], ["F · Alt + Enter", "kFull"], ["P", "kQueue"], ["Ctrl+F · /", "kSearch"], ["J", "kJump"], ["Alt", "kMenu"], ["F1", "kHelp"],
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
    $("queueFilter").placeholder = t("jumpPh");
    renderKeys();
    renderHealth();
    $("seek").setAttribute("aria-label", t("seekBar")); $("fsSeek").setAttribute("aria-label", t("seekBar"));
    document.querySelectorAll("#settingsPanel .row select").forEach(el => el.setAttribute("aria-label", el.closest(".row").querySelector(".lt > span").textContent));
    if (S.upd) onUpdate(S.upd);
    document.querySelectorAll("[data-set]").forEach(el => { el.checked = !!cfg[el.dataset.set]; });
    document.querySelectorAll("[data-sel]").forEach(el => { el.value = String(cfg[el.dataset.sel]); });
    document.querySelectorAll("#themeSeg button").forEach(b => b.classList.toggle("on", b.dataset.theme === cfg.theme));
    renderHotkeys();
    const ss = $("skinSel");
    ss.innerHTML = `<option value="">${esc(t("skinDefault"))}</option>` +
      (cfg.skins || []).map(s => `<option value="${esc(s.id)}">${esc(s.name)}${s.id.indexOf("user:") === 0 ? " ✎" : ""}</option>`).join("");
    ss.value = cfg.skin || "";
    $("marqueeChk").checked = S.marquee;
    $("peaksSel").value = S.peaks;
    $("instantChk").checked = S.instant;
    $("version").textContent = `${t("versionLabel")} ${String(cfg.version || "").split("+")[0]}`;
    if (skinChanged) applySkin(cfg.skin);
    // The tour, only the first time ever: whoever already used Michiamp finds it in Settings
    if (first && !store.get("tour", 0)) {
      if (USED_BEFORE) store.set("tour", 1); else setTimeout(startTour, 700);
    }
    if (S.resetPending) { S.eqAutoOn = false; store.set("eqAutoOn", false); setEqFrom(null); }   // what AUTO saved is kept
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
    const hold = S.seekHold;
    if (hold) {
      const exp = hold.to + (st.playing ? (performance.now() - hold.at) / 1000 : 0);
      if (st.videoId !== hold.id || performance.now() > hold.until || (st.time > hold.to - 2 && st.time < exp + 2)) S.seekHold = null;
      else st.time = Math.min(st.dur || exp, exp);                 // still the old time: keep showing where it is going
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
    // Another song, or its album and artist, which can arrive a moment later
    const eqKeys = Object.values(autoKeys(st)).join("|");
    if (eqKeys && eqKeys !== S.eqKeys) { S.eqKeys = eqKeys; autoEq(); }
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

  // Jump to a second of the song. Until YouTube reports a time near it (it can take a moment while it loads that
  // part), states that still carry the old time do not move the bar back: that made it jump around.
  function seekTo(to) {
    const d = disp();
    if (!d || !d.dur) return;
    to = Math.max(0, Math.min(d.dur - 0.5, to));
    post("cmd:seek|" + to.toFixed(1));
    holdBar(to);
    if (S.prev && d.resumed) S.prev.time = to;
  }
  function holdBar(to) {
    const d = disp();
    if (!d) return;
    S.seekHold = { to, id: d.videoId, at: performance.now(), until: performance.now() + 4000 };
    d.time = to; S.stAt = performance.now();
  }
  function seekFrac(f) {
    const d = disp();
    if (d && d.dur) seekTo(f * d.dur);
  }
  function onHostCommand(c) {
    if (c.indexOf("seek:") === 0) { seekFrac(+c.slice(5)); return; }
    switch (c) {
      case "playPause": playPause(); break;
      case "next": doNext(); break;
      case "prev": doPrev(); break;
      case "stop": doStop(); break;
      case "pause": if (S.st && S.st.playing) playPause(); break;
      case "volUp": setVol(curVol() + 5, true); break;
      case "volDown": setVol(curVol() - 5, true); break;
      case "like": toggleLike(); break;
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
        renderFsViz(); updateViz(); renderUpdate();
        if (S.fsKind === "viz" && !store.get("fsTour", 0)) setTimeout(startFsTour, 1200);
        S.fsPending = true; setTimeout(signalFsReady, 350);
        return;
      }
      if (k === "m" || k === "W") endTour();
      if (k === "m") { S.mini = body === "1"; document.body.classList.toggle("mini", S.mini); renderUpdate(); hideMenubar(); updateMarquee(); requestAnimationFrame(sendArt); return; }
      if (k === "O") { onMenuPick(body); return; }
      if (k === "Z") { onPromptResult(body); return; }
      if (k === "I") return;
      if (k === "n") { if (shareLink) { post("copy:" + shareLink); toast(t("moreCopied")); } return; }   // no share window in this Windows: the link is copied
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
        case "h": onHealth(d); break;
        case "u": onUpdate(d); break;
        case "P": S.prev = d; restoreLocal(); renderMeta(); break;
        case "C": onConfig(d); break;
        case "M": S.lists = cleanLists(d); restoreLocal(); if (S.mode === "queue") renderQueuePanel(); break;
        case "L": if (d.videoId === S.lyrics.id) { S.lyrics.loading = false; S.lyrics.data = d; if (S.mode === "lyrics") renderLyrics(); } break;
        case "Q":
          S.queue.items = d; if (S.mode === "queue" && !S.local) renderQueue();
          if (S.queueAsked) { S.queueAsked = false; setTimeout(() => $("queueRefresh").classList.remove("busy"), 500); toast(t("tQueue")); }
          break;
        case "H": if (d.query === S.search.query && (d.filter || "") === S.search.filter) { S.search.loading = false; S.search.data = d; if (S.mode === "search") renderSearch(); } break;
        case "Y": {
          const k = d.kind || "playlists";
          S.library.loading[k] = !!d.partial;   // big libraries arrive in parts
          d.at = Date.now();
          if (k === "liked") { d.items = (d.items || []).filter(x => !unliked.has(x.v)); if (!d.partial) unliked.clear(); }
          S.library.data[k] = d;
          if (S.mode === "search" && !S.search.data && !S.nav.length) renderSearch();
          break;
        }
        case "G": { const pg = S.nav.find(p => p.id === d.id && p.loading); if (pg) { pg.loading = false; pg.data = d; if (S.mode === "search") renderSearch(); } break; }
        case "U": onQueueData(d); break;
        case "a": onPlAnswer(d); break;
        case "K": handleKey({ key: d.k, v: d.v && typeof d.v === "object" ? d.v : +d.v || 0, shiftKey: !!d.s, altKey: !!d.a, ctrlKey: !!d.c, preventDefault() { } }); break;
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
    seekTo(Math.max(0, Math.min((st.dur || 1e9) - 1, currentTime() + d)));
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
    blinkKey($("shuffleBtn"));   // YouTube Music shuffles the queue once: the light confirms it
    toast(t("tShuffle"));
  }
  function toggleLike() { rate("LIKE"); }
  function toggleDislike() { rate("DISLIKE"); }
  // Like / dislike: pressing the active one clears it, like on YouTube Music
  function rate(kind) {
    const st = S.st;
    if (!st || !st.hasTrack) return;
    post(kind === "LIKE" ? "cmd:like" : "cmd:dislike");
    st.like = st.like === kind ? "INDIFFERENT" : kind;
    renderMeta();
  }
  // LED key state (shuffle, repeat); the light blinks once when it changes
  const pressed = (el, on) => el.setAttribute("aria-pressed", String(!!on));   // for screen readers
  function setKey(el, on, one) {
    const was = el.className;
    el.classList.toggle("on", !!on);
    el.classList.toggle("one", !!one);
    if (was !== el.className && el.dataset.ready) blinkKey(el);
    el.dataset.ready = "1";
    pressed(el, on || one);
  }
  function blinkKey(el) { el.classList.remove("blink"); void el.offsetWidth; el.classList.add("blink"); }
  function toggleMute() {
    post("cmd:mute");
    if (S.st) { S.st.muted = !S.st.muted; toast(S.st.muted ? t("tMuted") : `${t("tVol")} ${curVol()}%`); }
    renderMeta();
  }

  // ============================================================ UI events
  $("playBtn").onclick = playPause;
  $("prevBtn").onclick = doPrev;
  $("nextBtn").onclick = doNext;
  $("stopBtn").onclick = doStop;
  $("shuffleBtn").onclick = shuffle;
  $("repeatBtn").onclick = cycleRepeat;
  $("likeBtn").onclick = toggleLike;
  $("dislikeBtn").onclick = toggleDislike;
  $("shareBtn").onclick = () => {
    const d = disp();
    if (d && d.videoId) shareItem(d.title, d.artist, "watch?v=" + encodeURIComponent(d.videoId));
  };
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
  // Click on the full screen visualizer: pause / play at once (without waiting to see if a double click follows).
  // Double click: leave full screen, like YouTube (its two clicks pause and resume, so playback goes on).
  $("fsViz").addEventListener("click", () => {
    if (S.fxOpen) { toggleFxMenu(false); return; }      // with the effects menu open, a click only closes it
    playPause();
  });
  $("fsViz").addEventListener("dblclick", e => {
    if (e.target.closest("#fsCtl, #fxMenu") || !S.fs) return;
    post("fs:0");
  });
  $("titleBox").addEventListener("click", () => {
    S.ticker = !S.ticker; store.set("ticker", S.ticker); S.titleText = ""; renderMeta();
  });
  $("sub").addEventListener("click", e => {
    const l = e.target.closest(".lnk");
    if (!l) return;
    openFromPlayer(l.dataset.kind, l.dataset.b, l.textContent);
  });
  document.querySelectorAll(".tb[data-mode]").forEach(b => { b.onclick = () => setMode(b.dataset.mode); });

  // Progress bars (main and mini window, full screen). The mouse is handled here and not by the slider itself, which
  // leaves room for its round handle and so landed a few pixels away from the pointer (several % on a short bar).
  // While the bar is pressed the song's progress does not move it; on release it jumps once, to where it was let go.
  const seekBar = (el, flag, onMove) => {
    let frac = 0;
    const at = e => {
      const r = el.getBoundingClientRect();
      frac = r.width ? Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) : 0;
      el.value = Math.round(frac * 1000); setFill(el); onMove(frac);
    };
    const drop = () => { S[flag] = false; };
    el.addEventListener("mousedown", e => e.preventDefault());        // no dragging by the slider itself
    el.addEventListener("pointerdown", e => { if (e.button) return; e.preventDefault(); S[flag] = true; el.setPointerCapture(e.pointerId); at(e); });
    el.addEventListener("pointermove", e => { if (S[flag]) at(e); });
    el.addEventListener("pointerup", e => { if (!S[flag]) return; at(e); drop(); seekFrac(frac); });
    el.addEventListener("pointercancel", drop);
    el.addEventListener("lostpointercapture", drop);
    el.addEventListener("change", () => { drop(); seekFrac(+el.value / 1000); });   // keyboard
  };
  const seek = $("seek");
  seekBar(seek, "seeking", f => {
    const d = disp();
    if (d && d.dur) $("cur").textContent = fmt(f * d.dur);
  });
  seekBar($("fsSeek"), "fsSeeking", f => {
    const d = disp();
    if (d && d.dur) $("fsCur").textContent = fmt(f * d.dur);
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
  $("eqOn").onclick = () => turnEq(!S.eq.on);
  $("eqAuto").onclick = () => {
    if (!S.eq.on) { toast(t("eqOnFirst")); return; }
    S.eqAutoOn = !S.eqAutoOn; store.set("eqAutoOn", S.eqAutoOn); autoEq();
  };
  $("eqPresets").onclick = e => eqMenu(e.currentTarget);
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
  $("eqMem").onclick = () => {
    const k = autoKeys(S.st);
    if (!autoActive()) toast(t(S.eq.on ? "eqMemOff" : "eqOnFirst"));
    else if (S.eqFrom) forgetAuto(S.eqFrom, k);
    else if (k.song) eqMenuPick("auto:song", k);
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
  window.addEventListener("resize", () => { fitCtrl(); renderUpdate(); updateMarquee(); drawCurve(); sendArt(); sizeFsCanvas(); signalFsReady(); });
  let fsIdle = 0;
  function fsIdleLater() {
    clearTimeout(fsIdle);
    fsIdle = setTimeout(function hide() {
      if (S.fxOpen || S.tour != null || $("fsCtl").matches(":hover")) { fsIdle = setTimeout(hide, 800); return; }   // do not hide while in use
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
        { id: "add", label: t("plSave") + "…", flags: has && d.videoId ? "" : "d" },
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
    if (k === "__exitFs") { if (S.fs) post("fs:0"); return; }
    if (k === "__next") { doNext(); return; }
    if (k === "__prev") { doPrev(); return; }
    if (k === "__mute") { toggleMute(); return; }
    if (k === "__like") { toggleLike(); return; }
    if (k === "__dislike") { toggleDislike(); return; }
    if (k === "__repeat") { cycleRepeat(); return; }
    if (k === "__shuffle") { shuffle(); return; }
    if (k === "__av") { toggleAv(); return; }
    if (k === "__more" && e.v) { const z = (S.cfg && S.cfg.zoom) || 1; moreMenu(e.v.x / z, e.v.y / z, true); return; }
    if (k === "__vol") { setVol(e.v, true); return; }
    if (k === "__volBy") { setVol(curVol() + e.v, true); return; }
    if (k === "F1") { e.preventDefault(); openHelp("keys"); return; }
    if (k === "F5") { e.preventDefault(); post("reload"); toast(t("reloading")); return; }
    if (e.ctrlKey && e.shiftKey && k === "F12") { e.preventDefault(); post("cmd:diag"); return; }   // diagnostics (hidden shortcut)
    if (e.ctrlKey && low === "m") { e.preventDefault(); toggleMini(); return; }
    if (e.ctrlKey && low === "a") { e.preventDefault(); toggleOnTop(); return; }   // like Winamp
    if (e.ctrlKey && low === "o") { e.preventDefault(); setMode("settings"); return; }   // settings (again: back to the bar)
    if (e.ctrlKey && low === "f") {   // always a new search: the box is emptied and focused
      e.preventDefault();
      if (S.mode !== "search") setMode("search");
      if ($("searchInput").value || S.search.query || S.nav.length) clearSearch();
      $("searchInput").focus();
      return;
    }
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
      case "j": e.preventDefault(); openJump(); break;   // the J itself must not be typed into the box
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
    const newSearch = e.ctrlKey && !e.altKey && String(e.key).toLowerCase() === "f";   // Ctrl+F works even while typing
    if (typing && !newSearch && e.key !== "Escape" && e.key !== "F5" && e.key !== "F12") return;   // F5 and diagnostics work even while typing
    if (typing && e.key === "Escape" && e.target.id === "queueFilter") { closeJump(); return; }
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
