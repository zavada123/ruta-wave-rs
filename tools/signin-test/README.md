# Google sign-in test

A throwaway tool that answers one question: does Google allow signing in to YouTube Music inside
WebView2 on this PC? Run it with `cargo run --release` from this folder and sign in yourself.

The webview is InPrivate, so no session is kept. The result goes to
`target/release/rutawave-signin-result.txt` and holds no cookie values.

It will be removed once the app has its own sign-in.
