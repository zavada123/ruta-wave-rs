# RutaWave in Rust

An unofficial YouTube Music client for Windows, written in Rust with [Tauri 2](https://tauri.app).
It is a port of [RutaWave](https://github.com/AratKruglik/ruta-wave), a macOS client by Oleksii
Kruhlyk. The logo and colours are RutaWave's, used under its MIT license. This port is not
affiliated with or endorsed by its author, Google or YouTube.

**Status:** beta. Guest mode and signing in with Google, browsing, search, the library and
playlists, likes, the queue, lyrics, a list of songs and artists never to play, the tray, the mini
player and Windows' media controls are built. Not all of it has been checked by hand on Windows
yet. The interface is in Ukrainian and English.

## Install

Take the installer from the [releases page](https://github.com/zavada123/ruta-wave-rs/releases).
It is not signed, so Windows SmartScreen warns about it: choose "More info", then "Run anyway".

## Building

- Windows 10 or 11 with the WebView2 runtime (part of Windows 11)
- [rustup](https://rustup.rs); it installs the toolchain named in `rust-toolchain.toml` by itself
- Visual Studio Build Tools with the "Desktop development with C++" workload
- Node.js 22.18 or newer and pnpm 12 (`npm install -g pnpm@12`)

Then:

```sh
pnpm install
pnpm tauri dev
```

`pnpm tauri build` produces `target/release/rutawave.exe` and an installer in
`target/release/bundle/nsis/`.

## Checks

```sh
pnpm check                 # types, lint, format and interface tests
pnpm build                 # the Rust build embeds the interface, so build it first
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace     # also regenerates src/bindings.ts
cargo deny check           # needs cargo-deny
```

## Layout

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

Sound comes from the music site itself, loaded in a window that stays hidden. That page may call
one command, `player_report`, and every message it sends is checked before it is used.

The rules the code follows are in [CONTRIBUTING.md](CONTRIBUTING.md).

## Disclaimer

This is an independent project. It is not affiliated with, endorsed by or sponsored by Google or
YouTube. "YouTube" and "YouTube Music" are trademarks of Google LLC and appear here only to say
what the app works with.

## License

[MIT](LICENSE). The original RutaWave is copyright Oleksii Kruhlyk, also under the MIT license.
