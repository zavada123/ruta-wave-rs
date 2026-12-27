# RutaWave for Windows

[Українською](README.md)

An unofficial YouTube Music client for Windows: its own window, a tray icon, a mini player and the
media keys. Written in Rust with [Tauri 2](https://tauri.app).

**The original:** [RutaWave](https://github.com/AratKruglik/ruta-wave) for macOS, by
[Oleksii Kruhlyk](https://github.com/AratKruglik). This is a port of that app to Windows; the logo
and colours are the original's, used under its MIT license. The port is not affiliated with or
endorsed by the original author, Google or YouTube.

**Status:** beta. Not all of it has been checked by hand on Windows yet.

## Install

Download `RutaWave_…_x64-setup.exe` from the
[releases page](https://github.com/zavada123/ruta-wave-rs/releases) and run it. Windows 10 or 11 is
needed. The installer is not signed, so Windows SmartScreen warns about it: choose "More info",
then "Run anyway".

## What it does

**Listening**

- a player bar with seeking, volume, repeat, shuffle and ratings
- a queue with drag and drop, "Play next" and saving as a playlist
- lyrics that follow the song, karaoke, related music
- the last track is brought back after a restart

**Finding**

- Home, Explore, new releases, moods and genres, charts by country
- search with suggestions and filters
- artist, album, playlist and podcast pages

**Library** (signed in with Google)

- playlists, songs, albums, artists, subscriptions and podcasts
- making and editing playlists, likes, listening history
- several profiles and brand channels

Search, browsing and playback work without signing in.

**What you do not want to hear**

- a list of songs and artists never to play: right-click a song
- disliked songs are passed over

**In Windows**

- a tray icon, a mini player, buttons under the thumbnail on the task bar
- media keys and a card in the system's media controls
- pause during calls and resume after them
- notifications of new tracks and new versions
- `rutawave://` links

The interface is in Ukrainian and English. Keyboard shortcuts are listed in Settings, under
Shortcuts.

## Privacy

Sign-in happens on Google's page in a window of its own, and the password never passes through the
app's code. The session stays in the profile of the embedded browser (WebView2) on your computer.
The app has no server of its own: it talks to YouTube Music and looks for new versions on GitHub.

Sound comes from the YouTube Music site itself, open in a hidden window, so quality and rules are
those of the site.

## Building

You need:

- [rustup](https://rustup.rs); it installs the toolchain named in `rust-toolchain.toml` by itself
- Visual Studio Build Tools with the "Desktop development with C++" workload
- Node.js 22.18 or newer and pnpm 12 (`npm install -g pnpm@12`)

```sh
pnpm install
pnpm tauri dev      # run
pnpm tauri build    # target/release/rutawave.exe and an installer in target/release/bundle/nsis/
```

Checks:

```sh
pnpm check                 # types, lint, format and interface tests
pnpm build                 # the Rust build embeds the interface, so build it first
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace     # also regenerates src/bindings.ts
cargo deny check           # needs cargo-deny
```

Layout:

| Path                  | What lives there                                             |
| --------------------- | ------------------------------------------------------------ |
| `crates/rw-domain`    | Core types, no input or output                               |
| `crates/rw-innertube` | The YouTube Music web API: pages and search                  |
| `crates/rw-player`    | The rules of playback, no input or output                    |
| `crates/rw-mediacard` | The card in Windows' media controls and the media keys       |
| `crates/rw-thumbbar`  | The buttons under the thumbnail on the task bar              |
| `player`              | The script in the hidden player page, built into `src-tauri` |
| `src-tauri`           | The Tauri app and the commands the interface may call        |
| `src`                 | The interface: React and TypeScript                          |

Only `rw-mediacard` and `rw-thumbbar` hold `unsafe` code, for calls Windows offers no other way.
The hidden player page may call one command, `player_report`, and every message it sends is
checked. The rules the code follows are in [CONTRIBUTING.md](CONTRIBUTING.md).

## Disclaimer and license

This is an independent project, not affiliated with Google or YouTube. "YouTube" and "YouTube
Music" are trademarks of Google LLC and appear here only to say what the app works with.

[MIT](LICENSE). The original RutaWave is copyright Oleksii Kruhlyk, also under the MIT license.
