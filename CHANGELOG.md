# Changelog

All notable changes to Michiamp are documented here. The project follows [Semantic Versioning](https://semver.org/).

## [0.9.2] - 2026-11-26

### Fixed
- The window could get stuck at a screen edge or corner while dragging it (it snapped back and would not come away), mostly with smooth, high-precision mice. Moving it is fluid again and it only snaps when you get close to an edge.
- Full screen video: the volume percentage (and other messages) now shows even while the controls are hidden. With some videos it only appeared after moving the mouse.
- German: the Settings tooltip shows "Strg+O".

## [0.9.1] - 2026-11-26

### Added
- Library (Search with an empty box): your YouTube Music playlists, liked songs, albums and artists, plus your uploads by songs, albums and artists, with a filter box. Long lists load completely, page by page.
- Ctrl+A toggles Always on top (like Winamp).
- The album year is shown in the full screen visualizer, as in the bar.
- Search pages: breadcrumb (search or library > album > ...) to jump back to any step; Back, Alt+Left, Backspace and the mouse back button go back to where you were in the list.
- The song that is playing is highlighted in search results, the library and album pages; album pages show track numbers without repeated covers.
- Like button in full screen (visualizer and video).

### Changed
- "Keep running in tray when closed" is now off by default (closing the window quits Michiamp; existing settings are kept).
- Ctrl+O opens Settings. The Z X C B shortcuts were removed (Space and Shift + arrows already do the same).
- The interface size (zoom) no longer changes the size of the mini player.
- The Alt menu bar no longer covers the controls: the window grows a little while it is shown.
- Full screen opened from the mini player opens on its monitor, and Esc goes back to the mini player.
- Shift + mouse wheel changes the volume in 5 % steps (2 % without Shift).
- The video thumbnail stays visible while the Alt menu bar is shown.

### Fixed
- The window no longer grows, and the artwork no longer shifts, after minimizing to the taskbar and restoring it (with monitors at different scaling).
- Closing the sign-in window without signing in no longer reloads YouTube Music and pauses the music. After signing in, playback comes back on the same song and position.
- Leaving the mini player (also through full screen) brings the window back at its exact size, even across monitors with different scaling.
- The "My theme" template created by early versions in Spanish is replaced with the English one (only if it was never edited).
- The full screen visualizer now updates the artwork and title when the song changes.
- Switching quickly between full screen and the mini player could leave the visualizer stuck in a normal window.
- Clearing the search box (deleting, the ✕ or Esc) always goes back to the library; before, a search that was still loading or Esc could leave old results on screen.
- Album, artist and playlist pages show their name and picture at once while they load.
- Every Library tab uses the same list layout (songs, albums, artists, playlists); rows of cards in search and artist pages scroll with the mouse wheel.
- YouTube's untranslated "Shuffle all" row on artist and upload pages is replaced with Michiamp's Play and Shuffle buttons.
- Artist and album links, and the artwork visualizer switch, are disabled in the mini player; clicking the title turns the marquee on and off there too.
- The artist and album links of the bar open their YouTube Music pages again (the album page shows the song that is playing), and the album year is back and stays visible. YouTube had changed the player bar, so this now comes from the song's own data.
- The song / video button answers at once and keeps that state while YouTube loads the other version (the switch itself is one single click again, as precise as before).
- The video thumbnail over the artwork has evenly rounded corners in the theme's shape, and the artwork underneath is hidden, so no edge of it shows at the corners.
- Moving the window between monitors with Win+Shift+arrows, or after maximizing or minimizing, no longer leaves it bigger: Michiamp keeps the size you chose and gives it back after Windows moves the window.
- Artist and album are separated with a hyphen ("Artist - Album").
- Text: long dashes replaced with normal hyphens.

## [0.9.0] - 2026-11-26 - First public release

### Player
- Compact Winamp-style bar: artwork, title, artist, album and year, progress, volume and L/R balance.
- Play/pause, previous/next, shuffle, repeat (off / all / one), like, mute; global media keys.
- Mini player (Ctrl+M) that can be placed anywhere and snaps to screen edges; *Always on top*.
- System tray: keeps playing when closed; right-click shows a compact themed player with a draggable progress bar.
- Window snapping to screen edges and corners at any size; a minimum width that always shows every control (also the default width), magnetic minimum width and ideal height while resizing, and the same size across monitors with different scaling; interface sizes 100-200 % that never leave the screen.

### Music
- Search with filters, album/artist/playlist pages (albums open their track list instead of playing right away).
- Queue, lyrics, and local lists saved on the PC (clearly separated from YouTube Music playlists).
- Resume the last song where it stopped.

### Sound and visuals
- 10-band equalizer with presets and preamp.
- Artwork visualizer (bars / thin lines / wave / off) with 5 peak fall speeds.
- Full screen visualizer with 11 effects, play/pause by clicking, effects menu and E / Shift+E shortcuts.
- Full screen video with controls and captions (CC).
- Volume in full screen (slider, mouse wheel, ↑ ↓) with an on-screen percentage.
- 11 built-in themes, user CSS themes, light/dark/system mode; T / Shift+T to switch themes.

### Other
- 10 interface languages.
- Help (shortcuts, FAQ, about), troubleshooting (reload YouTube Music, restore defaults), hidden diagnostics (Ctrl+Shift+F12).
- Per-user installer without administrator rights; Start menu and Desktop shortcuts.
