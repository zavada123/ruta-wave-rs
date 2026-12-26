# RutaWave in Rust

An unofficial YouTube Music client for Windows, written in Rust with [Tauri 2](https://tauri.app).
It is a port of [RutaWave](https://github.com/AratKruglik/ruta-wave), a macOS client by Oleksii
Kruhlyk. The logo and colours are RutaWave's, used under its MIT license. This port is not
affiliated with or endorsed by its author, Google or YouTube.

**Status:** early. The window layout, guest mode, signing in with Google, Home, Explore, charts
and search work. Album, artist, playlist and podcast pages, the library and playback are not
built yet.

## Requirements

- Windows 10 or 11 with the WebView2 runtime (part of Windows 11)
- [rustup](https://rustup.rs); it installs the toolchain named in `rust-toolchain.toml` by itself
- Visual Studio Build Tools with the "Desktop development with C++" workload
- Node.js 22.18 or newer and pnpm 12 (`npm install -g pnpm@12`)

## Run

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

| Path               | What lives there                                      |
| ------------------ | ----------------------------------------------------- |
| `crates/rw-domain` | Core types, no input or output                        |
| `src-tauri`        | The Tauri app and the commands the interface may call |
| `src`              | The interface: React and TypeScript                   |

The rules the code follows are in [CONTRIBUTING.md](CONTRIBUTING.md).

## Disclaimer

This is an independent project. It is not affiliated with, endorsed by or sponsored by Google or
YouTube. "YouTube" and "YouTube Music" are trademarks of Google LLC and appear here only to say
what the app works with.

## License

[MIT](LICENSE). The original RutaWave is copyright Oleksii Kruhlyk, also under the MIT license.
