# Changelog

All notable changes to Michiamp are documented here. The project follows [Semantic Versioning](https://semver.org/).

## [0.9.4] - 2026-12-21

### Added
- New full screen effect, Stargazing cat: Michiamp's cat sits on a hill with its orange headphones and looks at the night sky while it listens. A giant ringed planet rises close behind the mountains and its rings turn very slowly; a small blue planet and a black hole hang far away; the gravity of the black hole bends the light of the gas that turns around it, and it flashes on strong bass. The moon goes from new to full and back to new over each song, and the cat and the pines get brighter or darker with it. Faint shooting stars cross the far sky on the beat, in a direction of its own for each song, a comet drifts slowly by now and then from either side, the treble makes the stars twinkle and fireflies float over the grass among the pines (one of them giant), which sway in a light wind and rarely let go of a few leaves. Now and then a satellite crosses the sky and, very rarely, a whole train of them. The cat is animated by hand, picture by picture, and does what it likes: it looks at the sky, ahead, at you or over its shoulder, blinks, closes its eyes to get into the song, licks a paw, scratches, kneads the ground and sometimes lies down to listen, with little notes rising above it while the music plays. After a minute without music it falls asleep, and it wakes up with a yawn when the music comes back.
- Share button (also in the ⋮ menu and on playlist pages): it opens the share window of Windows, with your apps and copying the link.
- Your playlists: drag the songs to change their order, on the page of the playlist and in Queue → Playlists (local lists too). On its page, each song also has an icon to take it out.
- Liked songs (Library, or the page of that playlist): an icon on each song removes its like, with Undo for a few seconds.
- Your playlists can be renamed and deleted (it asks first) from the list of playlists and from their own page, without opening the editor.
- New logo and app icon, with the same cat and headphones, also in the installer.

### Changed
- Player bar: like, save to playlist and share are now together; video and volume stay on the right.
- The audio data for the visualizers comes more often in full screen (50 times per second instead of 30), so effects react faster to the music.
- Full screen: on narrow screens the song in the control bar hides instead of being cut off.
- The mini player opens where the window is, instead of always in the bottom right corner; from there you move it wherever you like.
- Playlist, album and artist pages no longer have buttons to shuffle or save the page: both are already in the player.

### Fixed
- Progress bar (main window, mini player and full screen): moving it to another part of the song could do nothing, jump back for a moment or land somewhere else. The bar now holds where you let it go until YouTube Music gets there, and Michiamp checks that the jump really happened. A click now lands exactly where the pointer is (on a short bar it could be several % away), pressing previous right after moving the bar no longer leaves it halfway, and position and length come from YouTube's player instead of the media element, which can keep counting from the song before.
- Play on a playlist page (Liked music, your playlists, any playlist) could start a radio of similar songs instead of the playlist itself. Play now plays the playlist in its order, and albums play from their own play button.
- Help: the list of keyboard shortcuts was shown as one long row instead of a list (since 0.9.3).

### Security and data
- Local playlists: if their file gets damaged, Michiamp goes back to the previous version instead of starting empty, and keeps the damaged file aside. If only one list is wrong, the others are kept.
- Sign-in window: links that open another window only stay in it when they are from Google (the rest go to your browser), and an address bar always shows the site you are on.
- Messages from the YouTube Music page are no longer accepted by default (only the one about leaving the page).
- Builds use an exact version of WebView2, so the same code always gives the same app.

### Removed
- The Black hole and Gravity assist effects: the black hole, drawn anew, now hangs in the sky of the Stargazing cat. If one of them was your effect, you will see the cat.
- The YouTube Music button next to the search box (YouTube Music can still be opened from Settings, for the audio quality).

## [0.9.3] - 2026-12-13

### Added
- New full screen effect, Gravity assist: a black hole seen almost edge-on, with the light of its disk bent over and under it. A ship with a spinning wheel (artificial gravity) falls in, is captured and fights its way out: it burns two strap-on boosters one after the other, drops each one when it is empty (they spiral into the black hole) and breaks free with its main engine. It follows the beat: every bass hit flares the black hole, sends out a ripple and pushes the engines.
- Double click in full screen (visualizer or video) leaves full screen, like YouTube.
- Ctrl+F always starts a new search: the box is emptied and ready to type, even if it had an older search.
- Stop button (pause and back to the start of the song), like classic players. Also in the tray menu.
- Audio format next to the time: kbps and kHz of the audio YouTube Music is sending (codec and channels in its tooltip).
- J jumps to a song in the queue: type part of its name and press Enter.
- Windows taskbar: previous / play / stop / next buttons under the window preview, and the song progress on the icon (yellow when paused).
- Backup ways into YouTube Music: if YouTube changes a small part of its site (a button, the queue, the song data, the layout of search results or pages), Michiamp switches to another way to do the same thing, so it keeps working until an update. Settings → Troubleshooting shows a short notice when this happens, and the diagnostics file (Ctrl+Shift+F12) lists which parts use a backup way.

- Dislike button next to Like (as on YouTube Music), in the bar and in full screen.
- The window title shows the song ("Artist - Title - Michiamp"), so it appears on the taskbar, its preview and Alt+Tab.
- Equalizer presets menu: load, save and delete your own presets. AUTO loads an equalizer saved for a song, album or artist when it plays, and gives back your usual one with the next song (a small tag shows where it came from).
- Full screen controls like YouTube Music's, for video and for the visualizer: progress on top; previous, play / pause, stop, next and the time; the song (cover, title, "artist • album • year") with like / dislike and a ⋮ menu (song radio, save to playlist, add to / remove from liked songs, go to album, go to artist, lyrics, share (copies the link), and video quality for videos); volume, captions, repeat, shuffle, song / video switch and exit.
- Playlists of your YouTube Music account, like YouTube Music's "Save to playlist": the + button (and the + of search results, albums and the ⋮ menu) lists your playlists and makes new ones. Songs already in a playlist are not added twice (YouTube Music checks it, and knows that a music video and its song are the same track).
- Playlist editor in Queue (P) → Playlists: open a playlist to play it, move songs up or down, remove them, rename it, change its privacy (private, unlisted, public) or delete it. "Save as playlist" saves the queue to your account.

### Changed
- The tray icon menu (right click) is a simple menu now: play / pause, stop, previous, next, show / hide and quit.
- The player bar is laid out like classic players: previous, play / pause, stop and next together, and shuffle and repeat as keys with a light (repeat all: light on; repeat one: split light and a "1"). The light blinks once when it changes. The window is not wider than in 0.9.2.
- The equalizer's On switch is now an ON key with a light, next to the new AUTO key.
- Local lists are only used when you are signed out (or as a backup if your playlists can't be read). Lists you already have stay under Queue (P) → Playlists, each with a button to upload it to your account (then you can remove the copy on the PC).

### Fixed
- Search without a filter showed only the top result: YouTube Music now returns those results as one mixed list (songs, albums, artists, playlists...), and Michiamp shows all of them again.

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
