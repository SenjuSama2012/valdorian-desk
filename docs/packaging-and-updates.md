# Packaging Valdorian Desk, and updates from Forjo

A short guide for shipping the desk on this Omarchy machine, and for letting the app ask Forjo whether a newer build exists. Nothing in this file is built yet. It describes the config that is already in the repo, and the steps that would come next.

Forgejo is the Git server already used by this desk. The remote is your self-hosted Forgejo server (`$FORGEJO_BASE`). Issues and files work the same way they do on GitHub. The update feed is just two files on that server. Do not invent a second host.

This machine’s Rust is `rustc 1.98.1`. The updater plugin’s current docs ask for Rust 1.94 or newer, so the toolchain is new enough. There is no release binary in the tree yet. `src-tauri/target/release/valdorian-desk-host` is not there.

## What the config says today

`src-tauri/tauri.conf.json` is the only Tauri config. There is no `tauri.conf.json5`.

| Field | Value | What it means |
| --- | --- | --- |
| `productName` | `Valdorian Desk` | The name on the window and on a future bundle |
| `version` | `0.1.0` | The version the updater will compare. Cargo.toml repeats `0.1.0` |
| `identifier` | `valdorian.desk` | The app id |
| `bundle.active` | `false` | Do not wrap the binary in an installer |
| `beforeBuildCommand` | `bun run build` from the repo root | `tsc`, then the Vite build, into `dist/` |
| `frontendDist` | `../dist` | The glass that gets sealed into the binary |

There is no `bundle.targets` list, no Linux section, and no `plugins.updater` block. The host crate depends on `tauri` 2 and `tauri-plugin-opener` 2. It does not depend on `tauri-plugin-updater`. The npm side has `@tauri-apps/cli` 2 and `@tauri-apps/api` 2. It does not have `@tauri-apps/plugin-updater`.

The package script is `"tauri": "tauri"`. From the repo root, the two build commands are the same CLI:

```bash
bun run tauri build
cargo tauri build
```

`cargo tauri` only works if the Tauri CLI is on `PATH`. `bun run tauri build` uses the CLI this repo already installed. Prefer that one.

## Where a build lands

`bundle.active` is `false`, so a build does not produce an AppImage, a deb, or an rpm. It compiles the host and leaves a bare binary:

```text
src-tauri/target/release/valdorian-desk-host
```

The name comes from `src-tauri/Cargo.toml` (`name = "valdorian-desk-host"`), not from the product name. The glass is inside that file because the `custom-protocol` feature is on. You do not ship the `dist/` folder next to it.

Turn bundling on when you want an installer. On Linux, Tauri’s own targets are deb, rpm, and AppImage. AppImage is the one the updater knows how to replace. The files then land here:

```text
src-tauri/target/release/bundle/appimage/
```

With updater artifacts turned on, that folder holds the AppImage and a sibling `.sig` file. Read the real file name after the first build. Do not guess it. The product name has a space, and the version is in the name.

AppImage bundling needs extra tools on the build machine (`linuxdeploy`, `patchelf`, and the rest of Tauri’s AppImage kit). If those are missing, the binary still builds and the AppImage step fails. That is a tooling gap, not a desk bug.

Do not build the AppImage on a brand-new distro if you also want it to run on an older one. glibc only goes forward. This Omarchy box is the machine you run, so building here is fine for this machine. It is a poor build farm for older Arch installs.

## The updater, in plain words

An update is three things:

1. A small JSON file that says “version X is current.”
2. A signature, so the app can tell the file was signed with your key.
3. A download URL for the new AppImage.

The app already knows its own version (`0.1.0` today). It fetches the JSON. If the version in the JSON is newer, it downloads the AppImage, checks the signature, replaces itself, and restarts. The signature check cannot be turned off. If you lose the private key, already-installed copies cannot accept a new update. Keep the private key out of the repo.

The public key goes in `tauri.conf.json`. The private key stays in an env var while you build:

```bash
bunx tauri signer generate -w ~/.tauri/valdorian-desk.key
export TAURI_SIGNING_PRIVATE_KEY="$HOME/.tauri/valdorian-desk.key"
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD=""
```

`.env` files do not feed this variable. Export it in the shell that runs the build.

The JSON the app expects for a static file looks like this. `signature` is the text inside the `.sig` file, not a path.

```json
{
  "version": "0.2.0",
  "notes": "What changed.",
  "pub_date": "2026-12-03T00:00:00Z",
  "platforms": {
    "linux-x86_64": {
      "signature": "the contents of the .sig file",
      "url": "https://<forgejo-host>/<owner>/<repo>/releases/download/v0.2.0/Valdorian.Desk.AppImage"
    }
  }
}
```

`version` must be semver (`0.2.0` or `v0.2.0`). `platforms` uses `linux-x86_64` for this PC. The required fields are `version`, the platform `url`, and the platform `signature`.

The endpoint URL can include `{{current_version}}`, `{{target}}`, and `{{arch}}`. A single static `latest.json` does not need them.

### Forjo can host it

The updater does not care that the URL is GitHub. It cares that a GET returns that JSON, and that the download URL returns the AppImage. Forjo releases are enough:

- Attach `latest.json`, the AppImage, and the `.sig` to a release.
- Point `plugins.updater.endpoints` at a URL that always returns the latest JSON.

A raw file on a branch also works, if you overwrite `latest.json` on each release. Open the URL in a browser once before you put it in the config. Forjo’s raw path and its “latest release” path are not the same string on every version. The one that shows the JSON in the browser is the one you keep.

Two traps on this server:

- The updater refuses plain `http://` in a release build unless `dangerousInsecureTransportProtocol` is `true`. If your self-hosted Forgejo instance on a local LAN uses plain HTTP, either give Forgejo HTTPS, or set that flag and treat the LAN as trusted. Do not set the flag and then point the app at the public internet.
- A private repo does not answer an anonymous GET. The simple feed is a public release, or a public `updates` branch. A token in the URL will leak. If the repo must stay private, the Rust side of the plugin can add a request header. Do not put the token in the glass.

The download itself is done by Rust, not by the webview. The current CSP (`connect-src` limited to Tauri’s ipc) does not have to grow for the updater.

## What to install on Omarchy

Arch does not install AppImages, debs, or rpms with `pacman`. Pick one install path. Do not stack them. Two copies will fight over which one is “the” desk.

| Path | Where it lives | How it updates |
| --- | --- | --- |
| AppImage in the home directory | Something like `~/.local/bin/valdorian-desk.AppImage`, plus a `.desktop` file | The in-app updater can replace this file. This is the path that matches Tauri’s updater |
| Bare binary | `~/.local/bin/valdorian-desk-host` | You copy a new binary yourself. The updater plugin does not install a bare binary |
| Local pacman package | `/usr/bin`, owned by pacman | `makepkg` and `pacman -U`. The in-app updater should not write there |
| AUR | The public Arch User Repository | Wrong home for a private desk. Tauri’s AUR page assumes a public GitHub release |

Runtime libraries still come from Arch even for an AppImage of a Tauri app. The window needs WebKitGTK 4.1 (`webkit2gtk-4.1`) and GTK 3. If the window fails with a missing `.so`, install that library. Do not vendor WebKit into the desk.

A user-level `.desktop` file is enough to show the app in the Omarchy launcher. It does not need root. Point `Exec` at the AppImage and `Icon` at a png you actually have. `chmod +x` the AppImage or the launcher will do nothing.

A local PKGBUILD, if you want pacman later, should `depends` on `webkit2gtk-4.1`, `gtk3`, and the rest of the usual Tauri set (`cairo`, `gdk-pixbuf2`, `glib2`, `pango`). Build with `bun run tauri build`. Install the binary from `src-tauri/target/release/`, or the deb’s extracted files, into `${pkgdir}`. That package updates when you rebuild it. It is not the Update button.

## The smallest path that actually updates

Do these in order. Stop if a step’s file is missing. Do not add the plugin until the signed AppImage and the JSON both open from this machine.

### 1. Build a signed AppImage

Bump `version` in `src-tauri/tauri.conf.json` for every release. The updater compares that string.

```json
{
  "bundle": {
    "active": true,
    "targets": ["appimage"],
    "createUpdaterArtifacts": true
  }
}
```

`"targets": ["appimage"]` keeps deb and rpm off this box. Then:

```bash
export TAURI_SIGNING_PRIVATE_KEY="$HOME/.tauri/valdorian-desk.key"
bun run tauri build
```

Confirm both files exist under `src-tauri/target/release/bundle/appimage/`: the AppImage and the `.sig`.

### 2. Put the feed on Forjo

Create a release tag, for example `v0.2.0`. Upload:

- the AppImage
- the `.sig` is not the download; paste its text into `latest.json`
- `latest.json` itself, as a release file, so the URL does not move

`latest.json` uses the static shape above. `url` is the Forjo download URL of that AppImage. `signature` is the `.sig` file’s text.

### 3. Teach the app where to look

This is the change that is not made yet. It needs two packages the desk does not have: `tauri-plugin-updater` on the Rust side, and `@tauri-apps/plugin-updater` on the glass. The project rule is that those get added only when the task names them. This guide names them. Do not add them until you are ready to build the button.

The window that actually starts is `src-tauri/src/main.rs`. Register the plugin on that builder. `src-tauri/src/lib.rs` has a second `run()` used as the mobile entry. A plugin only on `lib.rs` will not update the desktop window.

```json
{
  "plugins": {
    "updater": {
      "pubkey": "THE PUBLIC KEY TEXT",
      "endpoints": [
        "https://<forgejo-host>/<owner>/<repo>/releases/download/latest/latest.json"
      ],
      "dangerousInsecureTransportProtocol": true
    }
  }
}
```

Replace the endpoint with the URL that returned JSON in a browser. Drop `dangerousInsecureTransportProtocol` if that URL is `https://`.

### 4. A button in Settings

Settings is the room that already holds text size, date format, and military time. The button belongs there, not on the music bar and not in the board list.

The glass calls `check()` from `@tauri-apps/plugin-updater`. If it returns an update, call `downloadAndInstall()`, then `relaunch()` from `@tauri-apps/plugin-process`. If `check()` returns nothing, the button says the desk is current. If the GET fails, show the error. Do not invent a version.

```ts
import { check } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";

const update = await check();
if (update) {
  await update.downloadAndInstall();
  await relaunch();
}
```

`plugin-process` is a third package, only for the restart. Name it in the task that builds the button.

The first installed copy must already contain the plugin. An old binary cannot grow an Update button by being told about Forjo. Ship one signed AppImage that knows the endpoint. Every later release is a higher `version`, a new AppImage, a new `.sig`, and a rewritten `latest.json`.

## What not to do

- Do not point the updater at the Git repo itself. It does not read commits. It reads the JSON.
- Do not commit the private key, and do not put a Forjo token in the endpoint URL.
- Do not let pacman and the updater manage the same file.
- Do not turn on `dangerousInsecureTransportProtocol` and then use a public URL.
- Do not add the plugin packages until a task asks for the button. This file is the map, not the build.
