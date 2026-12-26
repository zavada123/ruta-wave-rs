# Code rules

## Rust

- The lint set in the root `Cargo.toml` applies to every crate, and CI treats warnings as errors.
- `unsafe` is forbidden. Code that must call Windows APIs directly gets a crate of its own, with a
  `SAFETY:` comment on every block.
- No `unwrap`, `expect`, `panic!` or unchecked indexing outside tests.
- Everything from the network or a web page is untrusted. Check it where it enters and give it a
  type that cannot hold a bad value, as `crates/rw-domain` does for identifiers.
- Cookies and tokens are never written to a log or an error message.

## TypeScript

- The compiler runs with every strictness option on.
- No `any`, no type assertions (`as`), no non-null `!`, no `@ts-ignore` or `@ts-expect-error`.
  Narrow a value or validate it instead.
- ESLint comments cannot switch a rule off.
- Types shared with Rust come only from `src/bindings.ts`, which `cargo test` generates. Never edit
  it by hand.

## Adding a command

1. Write it in `src-tauri/src/ipc.rs` and add it to `collect_commands!`.
2. Add its name to the list in `src-tauri/build.rs`.
3. Grant `allow-<command-name>` in `src-tauri/capabilities/main.json`.
4. Run `cargo test` and commit the new `src/bindings.ts`.

A window that shows a remote page is never given a capability.

## Dependencies

Versions are locked by `Cargo.lock` and `pnpm-lock.yaml`, both committed. `cargo deny check` and
`pnpm audit` run in CI. Add a dependency only when it removes more risk or work than it brings.
