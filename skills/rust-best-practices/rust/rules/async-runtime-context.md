# Enter a Tokio Runtime Handle Before Calling Reactor APIs From Sync Threads

Never call Tokio reactor APIs (`TcpListener::from_std`, `tokio::time::interval`, `tokio::spawn`, `tokio::net::*`) synchronously from an OS/GUI main thread or desktop `setup()` hook without entering a `tokio::runtime::Handle` first (`let _enter = handle.enter();`).

## Why

GUI frameworks (Tauri, GTK, Cocoa, Win32) invoke `setup()` on a plain OS thread with no active Tokio reactor context. Calling reactor-bound APIs there panics at cold boot with *"there is no reactor running, must be called from the context of a Tokio 1.x runtime"*. That crash is invisible if your tests only run under `#[tokio::test]`, which silently supplies a reactor.

## Rule

1. **Enter the runtime explicitly** before calling any Tokio reactor API from a synchronous entry point:
   ```rust
   let _enter = handle.enter();
   let listener = tokio::net::TcpListener::from_std(std_listener)?;
   handle.spawn(serve(listener));
   ```
2. **Test `setup()`-reachable functions with a plain synchronous `#[test]`** (not `#[tokio::test]`), passing a `tokio::runtime::Handle` built inside the test, so a missing `handle.enter()` fails in CI immediately.
3. **Blocking work & locks in async code:** Follow the existing dedicated rules — do not duplicate them here:
   - Blocking HTTP (`reqwest::blocking`), heavy synchronous crypto, or CPU work in async workers → see `async-spawn-blocking.md`.
   - Synchronous filesystem walks in async tasks → see `async-tokio-fs.md`.
   - Holding a `Mutex` across `.await` or blocking work → see `async-no-lock-await.md`.
