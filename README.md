<p align="center">
  <img src="docs/logo.png" width="128" alt="Michiamp logo">
</p>

<h1 align="center">Michiamp</h1>

<p align="center">
  A lightweight, Winamp-inspired desktop player for <b>YouTube Music</b> on Windows.<br>
  Compact bar, themes, equalizer, full screen visualizers, and it lives in your system tray.
</p>

<p align="center">
  <a href="https://github.com/bergoblin/michiamp/releases/latest"><b>⬇ Download for Windows</b></a>
  &nbsp;·&nbsp; <a href="#features">Features</a>
  &nbsp;·&nbsp; <a href="#keyboard-shortcuts">Shortcuts</a>
  &nbsp;·&nbsp; <a href="#faq">FAQ</a>
  &nbsp;·&nbsp; <a href="#support">Support</a>
</p>

<p align="center">
  <img src="docs/screenshots/player.png" width="640" alt="Michiamp main player bar">
</p>

> **Unofficial app.** Michiamp is an independent project and is not affiliated with, endorsed by or sponsored by Google.
> YouTube and YouTube Music are trademarks of Google LLC. You use it with your own YouTube Music account.

---

## Why Michiamp?

Keeping a browser tab open just to listen to music is heavy and clumsy. Michiamp gives you a small, fast,
keyboard-friendly player that feels like the classic desktop players, while the music comes from your own
YouTube Music account (Premium works too: no ads).

## Features

- **Compact player bar** with artwork, title, artist, album and year, progress, volume, a Stop button and the audio format
  (kbps / kHz) of the song. Opens in about a second.
- **System tray**: left-click shows or hides the window, right-click opens a menu with play / pause, stop, previous and next.
  Optionally, Michiamp keeps playing in the tray when you close the window (Settings).
- **Windows taskbar**: the song in the window title, previous / play / stop / next buttons under the window preview,
  and the song progress on its icon.
- **Mini player (Ctrl+M)**: a tiny bar you can place anywhere; works with *Always on top*.
- **Snapping**: the window sticks to screen edges and corners, at any size; the window never gets so narrow that controls disappear, and while resizing it sticks to that minimum width and to the ideal height of each panel. It keeps the same size when moved between monitors with different scaling.
- **Search** with filters (songs, videos, albums, artists, playlists) and album/artist/playlist pages inside the app.
- **Library**: with an empty search box, your YouTube Music playlists, liked songs, albums and artists, plus your own uploads (songs, albums, artists) with a quick filter.
- **Queue** and **playlists of your YouTube Music account**: save songs with the + button, and a Winamp-style editor to change the order (drag the songs), remove, rename, change privacy or delete. Signed out,
  local lists saved on your PC, which you can upload to your account later.
- **Share** a song or a playlist with the share window of Windows (your apps, nearby devices, copy the link).
- **Lyrics** from YouTube Music.
- **Updates in one click:** it tells you when there is a new version, and you decide when to install it. Every update is signed.
- **10-band equalizer** with presets, your own presets (load / save / delete) and **AUTO** (remembers the equalizer of each song,
  album or artist), plus **L/R balance**.
- **Visualizer** over the artwork (click to switch bars / thin lines / wave / off) with Winamp-style falling peaks.
- **Full screen visualizer** with 11 effects: bars, thin lines, oscilloscope, mirror, circle, landscape,
  pulses, LED equalizer, stargazing cat
  (Michiamp's cat listens to the night sky: a giant ringed planet, a black hole that bends the light around it, the real moon with the phase of tonight, shooting stars on the beat; without music it falls asleep), particle flow and interstellar.
- **Video**: thumbnail over the artwork, full screen with controls and **captions (CC)** when the video has them.
- **Full screen controls** like YouTube Music's: seek bar, stop, the song with like / dislike, a ⋮ menu (song radio,
  save to playlist, liked songs, album, artist, lyrics, share, video quality), repeat and shuffle keys, volume (slider, mouse wheel or ↑ ↓) with an on-screen percentage.
- **13 themes** (Default, Michiamp, Voxel, Classic Amp, Modern Amp, Inferno, Hazard Suit, Circuit, Retro 98, Blue Sky, Glass,
  Nord, Synthwave) + light/dark/system mode, and you can **create your own** with a simple CSS file.
- **Global shortcuts** you can choose, media keys, start with Windows, interface sizes from 100 % to 200 %.
- **10 languages**: English, Spanish, Portuguese, French, German, Italian, Russian, Japanese, Chinese and Korean.

<p align="center">
  <img src="docs/screenshots/stargazing-cat.jpg" width="98%" alt="Stargazing cat visualizer">
</p>
<p align="center">
  <img src="docs/screenshots/fullscreen-led.jpg" width="49%" alt="LED equalizer visualizer">
  <img src="docs/screenshots/fullscreen-scope.jpg" width="49%" alt="Oscilloscope visualizer">
</p>

<p align="center">
  <img src="docs/screenshots/themes.png" width="820" alt="The built-in themes">
</p>

<p align="center">
  <img src="docs/screenshots/playlists.png" width="420" alt="Playlist editor with your YouTube Music playlists">
  &nbsp;
  <img src="docs/screenshots/equalizer.png" width="420" alt="Equalizer with presets, AUTO and MEM">
</p>
<p align="center">
  <img src="docs/screenshots/update.png" width="480" alt="A new version is announced in the player, with an Update button">
  &nbsp;
  <img src="docs/screenshots/mini-player.png" width="360" alt="Mini player">
</p>

## Download and install

1. Go to **[Releases](https://github.com/bergoblin/michiamp/releases/latest)** and download
   **`Michiamp-<version>-setup.exe`**.
2. Run it and follow the wizard. No administrator rights are needed: Michiamp is installed for your user in
   `%LOCALAPPDATA%\Programs\Michiamp`, with a Start menu shortcut and (optionally) a Desktop shortcut.
3. Open Michiamp and sign in with your Google account (optional, but needed for your playlists, likes and Premium).

**Portable version:** download `Michiamp-<version>-win-x64.zip`, extract it and run `app\Michiamp.exe`
(or `Install.cmd` to install it without the wizard).

**Requirements:** Windows 10 or 11 (64-bit). Michiamp uses the Microsoft Edge WebView2 Runtime, which is already
part of Windows 11. You do not need to install .NET.

**Uninstall:** Windows Settings → Apps → Michiamp → Uninstall. A window lets you choose what to
remove: the app only (your data is kept for next time), or also its sign-in, settings or local lists.

> Windows may show a *"Windows protected your PC"* (SmartScreen) message because the app is new and not yet
> code-signed. Click **More info → Run anyway**. You can check the download against the SHA-256 published with each release.
> **Official downloads only come from this repository.**

## Keyboard shortcuts

| Key | Action |
|---|---|
| Space | Play / pause |
| J | Jump to a song in the queue |
| ← / → | Back / forward 5 s |
| Shift + ← / → | Previous / next song |
| ↑ / ↓ | Volume ±1 % (Shift: ±5 %) |
| M | Mute |
| S / R | Shuffle / repeat (off → all → one) |
| V | Audio / video |
| F · Alt+Enter | Full screen (double click inside it to leave) |
| Ctrl + M | Mini player |
| Ctrl + A | Always on top |
| Ctrl + O | Settings |
| E / Shift + E | Next / previous visualizer effect |
| T / Shift + T | Next / previous theme |
| P · Ctrl + F · L · G | Queue · Search · Lyrics · Equalizer |
| Ctrl + = / − / 0 | Interface size |
| F5 | Reload YouTube Music |
| Alt | Classic menu bar |
| F1 | Help |
| Esc | Back to the bar / exit full screen |

## Themes

**Settings → Theme → Open folder** opens `%APPDATA%\Michiamp\themes`. Every `.css` file there shows up in the theme
list. Start from the included `my-theme.css` template: it documents every color variable.
See [`src/web/themes`](src/web/themes) for more elaborate examples.

## FAQ

**Do I need YouTube Music Premium?** No. Without Premium, YouTube Music shows its usual ads. Michiamp does not block ads.

**Where is my data?** Settings, local lists and themes are in `%APPDATA%\Michiamp`; the YouTube Music session and
cache are in `%LOCALAPPDATA%\Michiamp`. The developer receives nothing: Michiamp only talks to YouTube Music (Google), and
Microsoft Edge WebView2, a part of Windows, may send data to Microsoft according to your Windows settings. See the
[privacy policy](PRIVACY.md).

**Where are my playlists saved?** When you are signed in, in your YouTube Music account (the same playlists you see
on YouTube Music). Signed out, Michiamp uses local lists that only live on your PC (`playlists.json`); Queue (P) →
Playlists has a button to upload each one to your account.

**Something stopped working.** YouTube sometimes changes its site. Try **Settings → Troubleshooting → Reload YouTube
Music** (F5). If it still fails, press **Ctrl + Shift + F12** to save a diagnostics file to your Desktop and attach it
to a new [issue](https://github.com/bergoblin/michiamp/issues). It contains no passwords or cookies.

## Building from source

Requirements: Windows 10/11 and the [.NET 10 SDK](https://dotnet.microsoft.com/download).

- **Install from source:** double-click `install.cmd` (builds and installs for the current user).
- **Release files:** double-click `build-release.cmd`. It produces in `dist\` the installer
  `Michiamp-<version>-setup.exe` (requires [Inno Setup](https://jrsoftware.org/isinfo.php):
  `winget install JRSoftware.InnoSetup`) and the portable `Michiamp-<version>-win-x64.zip`
  (self-contained, single-file exe), each with a `.sha256` file.
- **Microsoft Store package:** double-click `build-store.cmd`. It produces `dist\Michiamp-<version>-store.msix` and
  `Michiamp-<version>-store-test.zip`, to try it on a PC with Developer Mode.

### How it works

- **C# / .NET 10 (WinForms) + WebView2.** `src/MainForm.cs` handles the window, tray, mini player, snapping,
  full screen, global media keys and settings.
- **Interface:** `src/web/index.html`, `style.css` and `app.js` (HTML/CSS/JavaScript, Web Audio visualizers).
- **Bridge:** `src/web/bridge.js` is injected into music.youtube.com, which runs hidden in its own WebView2. It reads
  the player state, runs commands, applies the equalizer and reads the queue, search, library and lyrics.
  If YouTube changes its site, this is usually the file to adjust.

## Support

Michiamp is free and will stay free. If it is useful to you, you can support its development:

- ⭐ **Star this repository**: it helps other people find it.
- 🐛 **Report bugs and ideas** in [Issues](https://github.com/bergoblin/michiamp/issues).
- 💜 **Sponsor**: GitHub Sponsors is coming soon. Thank you!

Support is always voluntary: no features are locked.

## Contributing

Bug reports, ideas and translations are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) before sending code.

## License

Michiamp is free software released under the **[GNU General Public License v3.0](LICENSE)**.
Third-party material is listed in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

The **Michiamp name, logo and the Bergoblin stamp** are not covered by the license and may not be used to identify
modified versions or other products without permission.

---

<p align="center">Made with ☕ and a grumpy cat by <b>Bergoblin</b> · Lima, Peru</p>
