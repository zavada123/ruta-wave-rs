<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" width="112" height="112" alt="RutaWave logo">
</p>

<h1 align="center">RutaWave for Windows</h1>

<p align="center"><b>YouTube Music in a real Windows app: its own window, tray, mini player and media keys.</b></p>

<p align="center">
  <a href="README.md"><img alt="English" src="https://img.shields.io/badge/English-E8253F?style=for-the-badge"></a>
  <a href="README.uk.md"><img alt="Українська" src="https://img.shields.io/badge/%D0%A3%D0%BA%D1%80%D0%B0%D1%97%D0%BD%D1%81%D1%8C%D0%BA%D0%B0-3b3b3b?style=for-the-badge"></a>
</p>

<p align="center">
  <a href="https://github.com/zavada123/ruta-wave-rs/releases"><img alt="Release" src="https://img.shields.io/github/v/release/zavada123/ruta-wave-rs?include_prereleases&label=release&color=E8253F"></a>
  <a href="https://github.com/zavada123/ruta-wave-rs/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/zavada123/ruta-wave-rs/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <img alt="Windows 10 and 11" src="https://img.shields.io/badge/Windows-10_%7C_11-0078D4">
  <img alt="Rust and Tauri 2" src="https://img.shields.io/badge/Rust-Tauri_2-000000?logo=rust&logoColor=white">
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-green"></a>
</p>

<p align="center">
  <a href="https://github.com/zavada123/ruta-wave-rs/releases"><b>⬇️ Download for Windows</b></a>
</p>

<p align="center">
  <img src="docs/screenshots/en/home.jpg" width="92%" alt="Home screen">
</p>

> [!NOTE]
> This is a Windows port of **[RutaWave](https://github.com/AratKruglik/ruta-wave)**, the macOS
> client by **[Oleksii Kruhlyk](https://github.com/AratKruglik)**. The idea, the design, the logo and
> the colours are his, used under the MIT license. The port is not affiliated with or endorsed by
> the original author, Google or YouTube.

> [!WARNING]
> Beta: not everything has been checked by hand on Windows yet.

## ✨ Features

| 🎧 Listening                                        | 🧭 Finding                                 |
| --------------------------------------------------- | ------------------------------------------ |
| Seeking, volume, repeat, shuffle, like and dislike  | Home, Explore, new releases, moods, genres |
| Queue with drag and drop, "Play next", save as list | Charts by country                          |
| Synced lyrics, karaoke, related music               | Search with suggestions and filters        |
| The last track is back after a restart              | Artist, album, playlist and podcast pages  |

| 📚 Library (signed in with Google)               | 🪟 In Windows                        |
| ------------------------------------------------ | ------------------------------------ |
| Playlists, songs, albums, artists, subscriptions | Tray icon and mini player            |
| Creating and editing playlists, likes, history   | Buttons under the task bar thumbnail |
| Podcasts and "Episodes for Later"                | Media keys and the system media card |
| Several profiles and brand channels              | Pause during calls, resume after     |

**🚫 Never hear it again.** Right-click a song to block the song or its artist. Disliked songs are
passed over too.

Search, browsing and playback work without signing in. The interface is in **English and
Ukrainian**.

<p align="center">
  <img src="docs/screenshots/en/player.jpg" width="49%" alt="Player page with synced lyrics">
  <img src="docs/screenshots/en/blocklist.jpg" width="49%" alt="The list of songs and artists never to play">
</p>

<p align="center">
  <img src="docs/screenshots/en/mini.jpg" width="320" alt="Mini player">
</p>

<p align="center"><sub>The screenshots show made-up demo data.</sub></p>

## ⬇️ Install

1. Download `RutaWave_…_x64-setup.exe` from the
   [releases page](https://github.com/zavada123/ruta-wave-rs/releases).
2. Run it. The installer is not signed, so Windows SmartScreen warns about it: choose **More info**,
   then **Run anyway**.

Windows 10 or 11 with the WebView2 runtime (part of Windows 11).

## 🔒 Privacy

- Sign-in happens on Google's page in a window of its own; the password never passes through the
  app's code.
- The session stays in the profile of the embedded browser (WebView2) on your computer.
- The app has no server of its own. It talks to YouTube Music and looks for new versions on GitHub.
- Sound comes from the YouTube Music site itself, open in a hidden window, so quality and rules are
  those of the site.

## 🛠️ Building

<details>
<summary>Requirements, commands and layout</summary>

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

</details>

## ⚖️ License

[MIT](LICENSE). The original RutaWave is copyright Oleksii Kruhlyk, also under the MIT license.

This is an independent project, not affiliated with Google or YouTube. "YouTube" and "YouTube
Music" are trademarks of Google LLC and appear here only to say what the app works with.
