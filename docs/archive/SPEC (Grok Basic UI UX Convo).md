# UI Rebuild Spec: shadcn/ui + Tailwind v4 tokens + next-themes (Tauri · Vite · React · **Bun only**)

Handoff for Grok Build 2.0. **Do not improvise outside this spec. Nothing here has been run against your repo.** Every command, config and code block below was exercised in a scratch Vite + Bun project (`bun run build` passed, tokens compiled to utilities). Tauri-specific parts (CSP, window theme) were checked against docs only, not run.

## 0. Verified facts and decisions

Verified 2026-12-03 (live docs + registry + scratch build under Bun 1.4.4):

| Item | Verified value | Source |
|---|---|---|
| shadcn CLI | `shadcn@4.24.0` | https://ui.shadcn.com/docs/cli |
| Tailwind / Vite plugin | `tailwindcss@4.3.5`, `@tailwindcss/vite@4.3.5` (no `postcss`, no `autoprefixer`, no `tailwind.config.*`) | https://tailwindcss.com/docs/installation/using-vite |
| Animation | `tw-animate-css@1.4.0` via `@import "tw-animate-css"`. `tailwindcss-animate` is deprecated (Mar 19 2025) | https://ui.shadcn.com/docs/tailwind-v4 |
| Radix | unified `radix-ui@1.8.1`; generated files do `import { Slot } from "radix-ui"` (not `@radix-ui/react-*`) | registry `radix-nova/button.json` |
| Class helper | registry components now `import { cn } from "cn"` (shadcn's own `cn@0.5.2`, MIT, 0 deps, a drop-in for clsx + tailwind-merge). `shadcn init`/`add` install it | https://ui.shadcn.com/docs/cli#migrate |
| Others pulled by init | `class-variance-authority@0.7.1`, `lucide-react@1.87.0`, `radix-ui`, `tw-animate-css`, `cn`, **`shadcn`** (runtime, for `@import "shadcn/tailwind.css"`), `@fontsource-variable/geist` | scratch `init` diff |
| next-themes | `0.4.6`; peer deps only `react`/`react-dom` (^16.8–^19), zero transitive deps; framework-agnostic ("works with Gatsby/CRA", provider is plain React Context + inline script) | https://github.com/pacocoursey/next-themes |
| Vite / React / TS (current `create-vite`) | Vite 8.4.1, `@vitejs/plugin-react` 6.x, React 19.3.1, **TypeScript 7.0.2** | scratch |
| Tauri | `@tauri-apps/api@2.13.0`, config schema 2.13.0 | https://v2.tauri.app/reference/javascript/api/namespacewindow/ |
| Bun | 1.4.4. `bun install` writes text `bun.lock` (default since 1.2); commit it | https://bun.com/docs/pm/lockfile |

**Decisions (and why)**

1. **Bun is the only package manager.** The shadcn docs give `bunx --bun shadcn@latest init|add|…` as the Bun form (https://ui.shadcn.com/docs/installation/vite). `--bun` goes **before** the package name (https://bun.com/docs/pm/bunx) and forces the Bun runtime instead of Node. shadcn auto-detected Bun in the scratch project (wrote `bun.lock`, no `package-lock.json`).
   - Box quirk: on the machine this spec was verified on, `bunx` was a pnpm shim that failed with `Script not found "shadcn@latest"`. `bun x --bun shadcn@latest …` is the identical built-in form and worked. If `bunx` errors that way for you, use `bun x --bun`.
2. **next-themes, not the custom provider.** Reasons: you asked for it; it is one tiny dep with no transitive deps; and the registry's `sonner` component imports `useTheme` from `next-themes` itself, so keeping it means zero edits to generated files. A dependency-free fallback is in **Appendix A** (swap = delete `next-themes`, replace one file, patch one import in `sonner.tsx`). The shadcn Vite doc's own ~60-line provider is https://ui.shadcn.com/docs/dark-mode/vite.
3. **`shadcn eject` right after `init`** to remove the `shadcn` runtime dependency; the CSS it provided (custom `data-open:` variants, accordion keyframes, `no-scrollbar`, etc.) is inlined into `src/styles/shadcn-base.css` (https://ui.shadcn.com/docs/cli#eject). Irreversible by design: you own the file.
4. **Keep `cn` (the package).** The stock registry output imports `from "cn"` directly, so removing it means rewriting every generated file after every `add`. It replaces two deps (`clsx` + `tailwind-merge`) with one. If you refuse it later: `bunx --bun shadcn@latest` has no reverse migration; you would sed `from "cn"` → `from "@/lib/utils"` after each `add`. Not recommended.
5. **Token mapping.** shadcn's `accent` means "hover/selected surface" (neutral), not brand colour. Rebinding it would break hovers in every component. So: **`primary` = brand accent**; `accent` stays shadcn-semantic; **`danger`** is the new canonical red and shadcn's `destructive` utility is aliased to it in `@theme inline`. New tokens: `surface`, `surface-foreground`, `surface-raised`, `success|warning|info|danger` (+`-foreground`), `overlay`, and gradient tokens.
6. **w40k is a third next-themes theme** (`light | dark | w40k | system`), applied as class `theme-w40k` on `<html>`. It is inherently dark: `@custom-variant dark` matches `.dark *` **and** `.theme-w40k *`, so `dark:` utilities still work. Theme classes must live on `<html>` only (derived tokens like `--sidebar-primary: var(--primary)` resolve there).
7. **Registry style: `radix-nova`** (init default for `--base radix --preset nova`, lucide icons). The `base` options are `base | radix | aria` (CLI help). Radix is chosen because you asked for radix-style shadcn and `sidebar`/`sonner` are verified there.
8. **TypeScript 7 removed `baseUrl`.** The shadcn Vite doc still tells you to add `baseUrl`; with the current `create-vite` template (TS 7.0.2) that fails with `TS5102`. Use `paths` only (relative to the tsconfig). `shadcn init` and `shadcn add` work without `baseUrl` (verified).
9. **Tailwind v4 needs modern webviews** (Chrome 111 / Safari 16.4 / Firefox 128, https://tailwindcss.com/docs/compatibility). Tauri's Vite guide suggests `build.target` `safari13`; set it to `safari16.4` / `chrome111` (done in §2.1). Linux WebKitGTK and older macOS can be below that floor; test on every platform you ship.

---

## 1. Packages (Bun only)

### 1.1 Delete foreign lockfiles and stale config first

```bash
rm -f package-lock.json npm-shrinkwrap.json yarn.lock pnpm-lock.yaml bun.lockb
rm -rf node_modules
# also remove any "packageManager" field that names npm/yarn/pnpm from package.json
rm -f tailwind.config.js tailwind.config.ts tailwind.config.cjs postcss.config.js postcss.config.cjs postcss.config.mjs
```

### 1.2 Remove checklist (generic: we have not seen `package.json`)

List candidates, then remove only what is present **and** no longer used after the gut:

```bash
bun -e 'const p=await Bun.file("package.json").json(); const all={...p.dependencies,...p.devDependencies}; const bad=/^(@mui\/|@chakra-ui\/|antd$|@ant-design\/|@mantine\/|@fluentui\/|@blueprintjs\/|@headlessui\/|@emotion\/|styled-components$|sass$|less$|stylus$|bootstrap$|react-bootstrap$|@radix-ui\/|postcss$|autoprefixer$|@tailwindcss\/postcss$|tailwindcss-animate$|clsx$|tailwind-merge$|classnames$|next-themes$)/; console.log(Object.keys(all).filter(k=>bad.test(k)).join("\n"))'
```

- Old UI kits / CSS-in-JS / preprocessors: remove (`bun remove <name> …`).
- `@radix-ui/react-*`: remove (shadcn now imports unified `radix-ui`).
- `postcss`, `autoprefixer`, `@tailwindcss/postcss`: remove (Tailwind v4 via `@tailwindcss/vite`, https://tailwindcss.com/docs/installation/using-vite).
- `tailwindcss-animate`: remove (replaced by `tw-animate-css`).
- `clsx`, `tailwind-merge`, `classnames`: remove once nothing imports them (`rg -n "from \"(clsx|tailwind-merge|classnames)\"" src`). `cn` replaces them.
- `next-themes`: ignore here; it is added back in §1.3.
- Any old theme provider, `styled`/`css` helpers, global SCSS: delete the source files too.

Example (edit the list to what the command above printed):

```bash
bun remove @radix-ui/react-slot postcss autoprefixer tailwindcss-animate
```

### 1.3 Add

```bash
bun install                                      # creates bun.lock
bun add tailwindcss @tailwindcss/vite
bun add -d @types/node
bun add next-themes
bun add @tauri-apps/api                          # skip if already present
bun add -d @tauri-apps/cli                       # skip if already present
```

Then initialise shadcn through **bunx with `--bun`** (never `npx`/`pnpm dlx`/`npm exec`):

```bash
bunx --bun shadcn@latest init --base radix --preset nova --yes
bunx --bun shadcn@latest eject --yes            # drops the `shadcn` runtime dep, inlines its CSS
```

`init` will also add: `radix-ui`, `class-variance-authority`, `lucide-react`, `tw-animate-css`, `cn`, `@fontsource-variable/geist`. Remove the font (we use system fonts, tokens in §2.3):

```bash
bun remove @fontsource-variable/geist
```

Expected final runtime deps: `react react-dom tailwindcss @tailwindcss/vite radix-ui class-variance-authority lucide-react tw-animate-css cn next-themes sonner @tauri-apps/api` (+ whatever blocks add, §3). Dev: `typescript vite @vitejs/plugin-react @types/node @types/react @types/react-dom @tauri-apps/cli`. **No `shadcn`, no `postcss`, no `@radix-ui/*`.**

### 1.4 `package.json` scripts and Tauri hooks

```jsonc
// package.json "scripts"
{
  "dev": "vite",
  "build": "tsc -b && vite build",
  "preview": "vite preview",
  "tauri": "tauri",
  "check:ui": "bash scripts/check-ui.sh"
}
```

`src-tauri/tauri.conf.json` `build` section becomes Bun. The Tauri Vite guide shows this pattern with `npm run dev`/`npm run build` (https://v2.tauri.app/start/frontend/vite/); the hooks are plain shell strings, so the Bun equivalents are direct. Bun is not listed in that guide, so treat this as unverified-by-Tauri but mechanically identical:

```json
{
  "build": {
    "beforeDevCommand": "bun run dev",
    "beforeBuildCommand": "bun run build",
    "devUrl": "http://localhost:1420",
    "frontendDist": "../dist"
  }
}
```

Keep `devUrl` port equal to `server.port` in `vite.config.ts` (1420 below; change both if your app already uses another). Run the app with `bun run tauri dev` / `bun run tauri build`.

CI: use `bun install --frozen-lockfile` instead of `npm ci`/`pnpm i --frozen-lockfile`.

---

## 2. Files and code

### 2.1 Tree (new/changed only)

```
.
├─ AGENTS.md                          # §4.1
├─ .cursor/rules/bun-and-source.mdc   # §4.2
├─ .cursor/rules/ui-tokens.mdc        # §4.2
├─ .grok/config.toml                  # §4.3 (permission rules)
├─ .grok/skills/add-ui-component/SKILL.md   # §4.4
├─ bun.lock                           # committed
├─ components.json
├─ index.html                         # pre-paint theme script
├─ vite.config.ts
├─ tsconfig.json  tsconfig.app.json   # `paths` only (no baseUrl)
├─ scripts/check-ui.sh                # §5 acceptance
├─ src-tauri/
│  ├─ tauri.conf.json                 # hooks, CSP
│  └─ capabilities/default.json       # + core:window:allow-set-theme
└─ src/
   ├─ main.tsx
   ├─ lib/utils.ts                    # export { cn } from "cn"  (written by init)
   ├─ styles/
   │  ├─ globals.css                  # imports + @theme inline + utilities (CLI target)
   │  ├─ shadcn-base.css              # vendored from `shadcn eject` — do not hand-edit
   │  └─ themes/
   │     ├─ default.css               # :root + .dark
   │     └─ w40k.css                  # .theme-w40k (token stub)
   └─ components/
      ├─ theme-provider.tsx
      ├─ mode-toggle.tsx
      └─ ui/…                         # shadcn-generated source
```

### 2.2 `vite.config.ts`

(Tauri's recommended Vite settings from https://v2.tauri.app/start/frontend/vite/ plus the Tailwind plugin and alias. `build.target` raised to Tailwind v4's browser floor.)

```ts
import path from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

const host = process.env.TAURI_DEV_HOST

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "./src") } },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: "ws", host, port: 1421 } : undefined,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  envPrefix: ["VITE_", "TAURI_ENV_*"],
  build: {
    // Tailwind v4 floor: Chrome 111 / Safari 16.4 / Firefox 128 (tailwindcss.com/docs/compatibility)
    target: process.env.TAURI_ENV_PLATFORM === "windows" ? "chrome111" : "safari16.4",
    minify: !process.env.TAURI_ENV_DEBUG,
    sourcemap: !!process.env.TAURI_ENV_DEBUG,
  },
})
```

### 2.3 tsconfig (paths only; **no `baseUrl`**, TS 7 rejects it)

`tsconfig.json`: add

```json
"compilerOptions": { "paths": { "@/*": ["./src/*"] } }
```

`tsconfig.app.json` → inside `compilerOptions`: `"paths": { "@/*": ["./src/*"] },` (if your TS is < 7 and already has `baseUrl`, leave it).

### 2.4 `components.json`

Written by `init`; then change only `tailwind.css`. Fields verified against https://ui.shadcn.com/docs/components-json (`tailwind.config` stays `""` for Tailwind v4; `style`/`baseColor`/`cssVariables` cannot be changed after init).

```json
{
  "$schema": "https://ui.shadcn.com/schema.json",
  "style": "radix-nova",
  "rsc": false,
  "tsx": true,
  "tailwind": {
    "config": "",
    "css": "src/styles/globals.css",
    "baseColor": "neutral",
    "cssVariables": true,
    "prefix": ""
  },
  "iconLibrary": "lucide",
  "rtl": false,
  "aliases": {
    "components": "@/components",
    "utils": "@/lib/utils",
    "ui": "@/components/ui",
    "lib": "@/lib",
    "hooks": "@/hooks"
  },
  "menuColor": "default",
  "menuAccent": "subtle",
  "registries": {}
}
```

Keep `"registries": {}` (only the default `@shadcn` registry). Do not add third-party registries without approval (see rules).

### 2.5 `src/styles/globals.css`

After `eject`, move the ejected block (everything `init` wrote between the `@import "tw-animate-css";` line and the `@custom-variant dark …` line, i.e. the `/* ejected from shadcn@… */` section) **verbatim** into `src/styles/shadcn-base.css` (it runs from the `/* ejected from shadcn@… */` comment down to the line before `@import "@fontsource-variable/geist";`; it contains several `@theme inline`, `@custom-variant` and `@utility` blocks, keep them all; `init`'s own token `@theme inline`, `:root`, `.dark`, `@layer base` are discarded because §2.5–2.7 replace them), delete the old `src/index.css`/`App.css`, and make `globals.css` exactly this. (OKLCH variable convention and `@theme inline` are from https://ui.shadcn.com/docs/theming; `inline` makes utilities use `var(--token)` directly so a `.theme-w40k` override re-themes at runtime, https://tailwindcss.com/docs/theme.)

```css
@import "tailwindcss";
@import "tw-animate-css";
@import "./shadcn-base.css";      /* vendored from `shadcn eject` – do not hand-edit */
@import "./themes/default.css";   /* :root + .dark tokens                          */
@import "./themes/w40k.css";      /* .theme-w40k token stub                         */

/* dark: variant fires for .dark AND any theme that is inherently dark */
@custom-variant dark (&:is(.dark *, .theme-w40k *));

@theme inline {
  /* shadcn core */
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-card: var(--card);
  --color-card-foreground: var(--card-foreground);
  --color-popover: var(--popover);
  --color-popover-foreground: var(--popover-foreground);
  --color-primary: var(--primary);
  --color-primary-foreground: var(--primary-foreground);
  --color-secondary: var(--secondary);
  --color-secondary-foreground: var(--secondary-foreground);
  --color-muted: var(--muted);
  --color-muted-foreground: var(--muted-foreground);
  --color-accent: var(--accent);
  --color-accent-foreground: var(--accent-foreground);
  --color-destructive: var(--danger);          /* shadcn "destructive" follows our danger token */
  --color-destructive-foreground: var(--danger-foreground);
  --color-border: var(--border);
  --color-input: var(--input);
  --color-ring: var(--ring);
  --color-chart-1: var(--chart-1);
  --color-chart-2: var(--chart-2);
  --color-chart-3: var(--chart-3);
  --color-chart-4: var(--chart-4);
  --color-chart-5: var(--chart-5);
  --color-sidebar: var(--sidebar);
  --color-sidebar-foreground: var(--sidebar-foreground);
  --color-sidebar-primary: var(--sidebar-primary);
  --color-sidebar-primary-foreground: var(--sidebar-primary-foreground);
  --color-sidebar-accent: var(--sidebar-accent);
  --color-sidebar-accent-foreground: var(--sidebar-accent-foreground);
  --color-sidebar-border: var(--sidebar-border);
  --color-sidebar-ring: var(--sidebar-ring);

  /* custom semantic tokens */
  --color-surface: var(--surface);
  --color-surface-foreground: var(--surface-foreground);
  --color-surface-raised: var(--surface-raised);
  --color-danger: var(--danger);
  --color-danger-foreground: var(--danger-foreground);
  --color-success: var(--success);
  --color-success-foreground: var(--success-foreground);
  --color-warning: var(--warning);
  --color-warning-foreground: var(--warning-foreground);
  --color-info: var(--info);
  --color-info-foreground: var(--info-foreground);
  --color-overlay: var(--overlay);

  /* radius scale derives from --radius */
  --radius-sm: calc(var(--radius) * 0.6);
  --radius-md: calc(var(--radius) * 0.8);
  --radius-lg: var(--radius);
  --radius-xl: calc(var(--radius) * 1.4);
  --radius-2xl: calc(var(--radius) * 1.8);
  --radius-3xl: calc(var(--radius) * 2.2);
  --radius-4xl: calc(var(--radius) * 2.6);

  /* fonts */
  --font-sans: var(--font-body);
  --font-heading: var(--font-display);
  --font-mono: var(--font-code);
}

/* Gradients: plain CSS layered on surfaces, driven by tokens */
@utility bg-gradient-app     { background-image: var(--gradient-app); }
@utility bg-gradient-surface { background-image: var(--gradient-sheen), var(--gradient-surface); }
@utility bg-gradient-primary { background-image: var(--gradient-primary); }

@layer base {
  * { @apply border-border outline-ring/50; }
  html { @apply font-sans; color-scheme: light; }
  html.dark { color-scheme: dark; }
  body { @apply bg-background text-foreground bg-gradient-app bg-fixed; }
}
```

### 2.6 `src/styles/themes/default.css` (light + dark)

```css
:root {
  --radius: 0.625rem;
  --font-body: ui-sans-serif, system-ui, "Segoe UI", sans-serif;
  --font-display: var(--font-body);
  --font-code: ui-monospace, "JetBrains Mono", Consolas, monospace;

  --background: oklch(1 0 0);
  --foreground: oklch(0.145 0 0);
  --card: oklch(1 0 0);
  --card-foreground: oklch(0.145 0 0);
  --popover: oklch(1 0 0);
  --popover-foreground: oklch(0.145 0 0);
  --primary: oklch(0.55 0.2 265);            /* brand accent */
  --primary-foreground: oklch(0.985 0 0);
  --secondary: oklch(0.97 0 0);
  --secondary-foreground: oklch(0.205 0 0);
  --muted: oklch(0.97 0 0);
  --muted-foreground: oklch(0.556 0 0);
  --accent: oklch(0.97 0 0);                 /* shadcn: hover/selected surface */
  --accent-foreground: oklch(0.205 0 0);
  --border: oklch(0.922 0 0);
  --input: oklch(0.922 0 0);
  --ring: oklch(0.55 0.2 265 / 50%);

  --overlay: oklch(0 0 0 / 10%);
  --surface: oklch(0.985 0 0);
  --surface-foreground: oklch(0.145 0 0);
  --surface-raised: oklch(1 0 0);
  --danger: oklch(0.577 0.245 27.325);
  --danger-foreground: oklch(0.985 0 0);
  --success: oklch(0.62 0.17 150);
  --success-foreground: oklch(0.985 0 0);
  --warning: oklch(0.8 0.16 80);
  --warning-foreground: oklch(0.28 0.07 60);
  --info: oklch(0.62 0.15 240);
  --info-foreground: oklch(0.985 0 0);

  --chart-1: oklch(0.55 0.2 265);
  --chart-2: oklch(0.62 0.17 150);
  --chart-3: oklch(0.8 0.16 80);
  --chart-4: oklch(0.62 0.15 240);
  --chart-5: oklch(0.577 0.245 27.325);

  --sidebar: oklch(0.985 0 0);
  --sidebar-foreground: oklch(0.145 0 0);
  --sidebar-primary: var(--primary);
  --sidebar-primary-foreground: var(--primary-foreground);
  --sidebar-accent: oklch(0.97 0 0);
  --sidebar-accent-foreground: oklch(0.205 0 0);
  --sidebar-border: oklch(0.922 0 0);
  --sidebar-ring: var(--ring);

  --gradient-app: linear-gradient(180deg, var(--background), color-mix(in oklab, var(--background) 94%, var(--primary)));
  --gradient-surface: linear-gradient(180deg, var(--surface-raised), var(--surface));
  --gradient-sheen: linear-gradient(135deg, color-mix(in oklab, var(--primary) 6%, transparent), transparent 55%);
  --gradient-primary: linear-gradient(135deg, var(--primary), color-mix(in oklab, var(--primary) 70%, black));
}

.dark {
  --background: oklch(0.145 0 0);
  --foreground: oklch(0.985 0 0);
  --card: oklch(0.205 0 0);
  --card-foreground: oklch(0.985 0 0);
  --popover: oklch(0.205 0 0);
  --popover-foreground: oklch(0.985 0 0);
  --primary: oklch(0.68 0.17 265);
  --primary-foreground: oklch(0.145 0 0);
  --secondary: oklch(0.269 0 0);
  --secondary-foreground: oklch(0.985 0 0);
  --muted: oklch(0.269 0 0);
  --muted-foreground: oklch(0.708 0 0);
  --accent: oklch(0.269 0 0);
  --accent-foreground: oklch(0.985 0 0);
  --border: oklch(1 0 0 / 10%);
  --input: oklch(1 0 0 / 15%);
  --ring: oklch(0.68 0.17 265 / 50%);

  --overlay: oklch(0 0 0 / 60%);
  --surface: oklch(0.18 0 0);
  --surface-foreground: oklch(0.985 0 0);
  --surface-raised: oklch(0.23 0 0);
  --danger: oklch(0.704 0.191 22.216);
  --danger-foreground: oklch(0.145 0 0);
  --success: oklch(0.72 0.17 150);
  --success-foreground: oklch(0.145 0 0);
  --warning: oklch(0.84 0.15 85);
  --warning-foreground: oklch(0.2 0.05 60);
  --info: oklch(0.72 0.13 240);
  --info-foreground: oklch(0.145 0 0);

  --chart-1: oklch(0.68 0.17 265);
  --chart-2: oklch(0.72 0.17 150);
  --chart-3: oklch(0.84 0.15 85);
  --chart-4: oklch(0.72 0.13 240);
  --chart-5: oklch(0.704 0.191 22.216);

  --sidebar: oklch(0.205 0 0);
  --sidebar-foreground: oklch(0.985 0 0);
  --sidebar-accent: oklch(0.269 0 0);
  --sidebar-accent-foreground: oklch(0.985 0 0);
  --sidebar-border: oklch(1 0 0 / 10%);
}
```

### 2.7 `src/styles/themes/w40k.css` (token stub: swap by tokens only)

```css
/* STUB – tokens only. No selectors other than .theme-w40k. Inherently dark. */
.theme-w40k {
  color-scheme: dark;
  --radius: 0.125rem;
  --font-display: "Cinzel", Georgia, serif;

  --background: oklch(0.14 0.01 60);
  --foreground: oklch(0.92 0.03 85);
  --card: oklch(0.19 0.012 60);
  --card-foreground: oklch(0.92 0.03 85);
  --popover: oklch(0.19 0.012 60);
  --popover-foreground: oklch(0.92 0.03 85);
  --primary: oklch(0.78 0.13 85);           /* aurum gold */
  --primary-foreground: oklch(0.16 0.02 60);
  --secondary: oklch(0.26 0.03 25);         /* oxblood */
  --secondary-foreground: oklch(0.92 0.03 85);
  --muted: oklch(0.24 0.012 60);
  --muted-foreground: oklch(0.68 0.03 80);
  --accent: oklch(0.3 0.04 25);
  --accent-foreground: oklch(0.92 0.03 85);
  --border: oklch(0.78 0.13 85 / 25%);
  --input: oklch(0.78 0.13 85 / 20%);
  --ring: oklch(0.78 0.13 85 / 60%);

  --overlay: oklch(0 0 0 / 70%);
  --surface: oklch(0.17 0.012 60);
  --surface-foreground: oklch(0.92 0.03 85);
  --surface-raised: oklch(0.22 0.015 60);
  --danger: oklch(0.6 0.22 27);
  --danger-foreground: oklch(0.97 0.01 85);
  --success: oklch(0.65 0.14 150);
  --success-foreground: oklch(0.14 0.01 60);
  --warning: oklch(0.8 0.15 75);
  --warning-foreground: oklch(0.16 0.02 60);
  --info: oklch(0.65 0.1 230);
  --info-foreground: oklch(0.14 0.01 60);

  --chart-1: oklch(0.78 0.13 85);
  --chart-2: oklch(0.6 0.22 27);
  --chart-3: oklch(0.65 0.14 150);
  --chart-4: oklch(0.65 0.1 230);
  --chart-5: oklch(0.7 0.05 80);

  --sidebar: oklch(0.12 0.01 60);
  --sidebar-foreground: oklch(0.92 0.03 85);
  --sidebar-accent: oklch(0.26 0.03 25);
  --sidebar-accent-foreground: oklch(0.92 0.03 85);
  --sidebar-border: oklch(0.78 0.13 85 / 25%);

  --gradient-app: radial-gradient(120% 80% at 50% 0%, oklch(0.2 0.03 40), var(--background));
  --gradient-surface: linear-gradient(180deg, var(--surface-raised), var(--surface));
  --gradient-sheen: linear-gradient(135deg, color-mix(in oklab, var(--primary) 10%, transparent), transparent 50%);
  --gradient-primary: linear-gradient(135deg, var(--primary), oklch(0.6 0.12 70));
}
```

Adding any future theme = one new `src/styles/themes/<name>.css` with a `.theme-<name>` block, one `@import` in `globals.css`, one entry in `CLASS_MAP` (provider) and in the `index.html` script. **No component edits.**

### 2.8 `index.html`: pre-paint script (no dark-mode flash)

Add inside `<head>`, before the module script. Why it is here and not only in React: in a Vite SPA the webview paints `index.html` before React mounts; next-themes' own injected script is rendered at runtime by React, which Tauri cannot hash for CSP (Tauri hashes inline scripts **in the bundled HTML at compile time**, https://v2.tauri.app/security/csp/). A static inline script in `index.html` is hashed automatically and runs before first paint.

```html
<script>
  (function () {
    try {
      var map = { light: "light", dark: "dark", w40k: "theme-w40k" };
      var t = localStorage.getItem("app-theme") || "system";
      if (t === "system") t = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
      var cls = map[t] || "light";
      var el = document.documentElement;
      el.classList.add(cls);
      el.style.colorScheme = cls === "light" ? "light" : "dark";
    } catch (e) {}
  })();
</script>
```

Keep the `map` identical to `CLASS_MAP` in `theme-provider.tsx` and the `app-theme` key identical to `storageKey`.

### 2.9 `src/components/theme-provider.tsx` (next-themes + Tauri window sync)

next-themes `attribute="class"` + `value` map writes `light | dark | theme-w40k` to `<html>`; `themes`/`value`/`storageKey` props per its README. `setTheme(null)` follows the OS; on Linux/macOS `setTheme` is app-wide; it needs `core:window:allow-set-theme` (not in `core:window:default`) (https://v2.tauri.app/reference/javascript/api/namespacewindow/).

```tsx
import { useEffect } from "react"
import { ThemeProvider as NextThemesProvider, useTheme } from "next-themes"

/** Maps next-themes theme names -> class written on <html>. Keep in sync with index.html. */
const CLASS_MAP = { light: "light", dark: "dark", w40k: "theme-w40k" } as const

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  return (
    <NextThemesProvider
      attribute="class"
      themes={["light", "dark", "w40k"]}
      value={CLASS_MAP}
      defaultTheme="system"
      enableSystem
      storageKey="app-theme"
      disableTransitionOnChange
    >
      <TauriThemeSync />
      {children}
    </NextThemesProvider>
  )
}

/** Keeps the native window chrome (title bar, scrollbars) in step with the app theme. */
function TauriThemeSync() {
  const { theme, resolvedTheme } = useTheme()
  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return // plain browser / vite dev
    void import("@tauri-apps/api/window").then(({ getCurrentWindow }) => {
      const win = getCurrentWindow()
      if (theme === "system") return win.setTheme(null)
      return win.setTheme(resolvedTheme === "light" ? "light" : "dark")
    })
  }, [theme, resolvedTheme])
  return null
}

export { useTheme }
```

### 2.10 `src/components/mode-toggle.tsx`

```tsx
import { Moon, Sun, Swords } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useTheme } from "@/components/theme-provider"

const ORDER = ["light", "dark", "w40k"] as const

export function ModeToggle() {
  const { theme, resolvedTheme, setTheme } = useTheme()
  const current = theme === "system" ? resolvedTheme : theme
  const next = ORDER[(ORDER.indexOf(current as (typeof ORDER)[number]) + 1) % ORDER.length]
  return (
    <Button variant="outline" size="icon" onClick={() => setTheme(next)} aria-label={`Switch to ${next} theme`}>
      {current === "light" ? <Sun /> : current === "dark" ? <Moon /> : <Swords />}
    </Button>
  )
}
```

### 2.11 `src/main.tsx`

```tsx
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "@/styles/globals.css"
import { ThemeProvider } from "@/components/theme-provider"
import { Toaster } from "@/components/ui/sonner"
import App from "./App"

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <App />
      <Toaster />
    </ThemeProvider>
  </StrictMode>
)
```

### 2.12 Tauri: capability, CSP, optional no-flash window

`src-tauri/capabilities/default.json`: add to `permissions`:

```json
"core:window:allow-set-theme"
```

`src-tauri/tauri.conf.json` → `app.security.csp` (starting point derived from Tauri's example; tighten to your app; https://v2.tauri.app/security/csp/). `script-src` is deliberately absent so `default-src 'self'` applies and **no `'unsafe-inline'` for scripts** is needed (Tauri injects hashes for the `index.html` script). `style-src` needs `'unsafe-inline'` because Radix and `sonner` set inline styles/`<style>`.

```json
"csp": {
  "default-src": "'self' customprotocol: asset:",
  "connect-src": "ipc: http://ipc.localhost",
  "img-src": "'self' asset: http://asset.localhost blob: data:",
  "style-src": "'self' 'unsafe-inline'"
}
```

Verify after the first `bun run tauri dev`: open devtools; there must be **no CSP violation** for the theme script. If dev HMR is blocked, add `ws://localhost:1420` to `connect-src` for dev only. (Not run here: no Tauri toolchain on the verification box.)

Optional (removes any residual white flash on window creation): in `tauri.conf.json` set the window `"visible": false`, add `"core:window:allow-show"` to the capability, and at the end of `main.tsx`:

```ts
if ("__TAURI_INTERNALS__" in window) {
  void import("@tauri-apps/api/window").then(({ getCurrentWindow }) =>
    requestAnimationFrame(() => void getCurrentWindow().show()))
}
```

Tauri `app.windows[].theme` only sets the *initial* window theme and only on Windows/macOS; the runtime sync in §2.9 covers the rest.

---

## 3. Starter blocks (scaffolds for a desktop shell)

All dry-run verified against the `radix-nova` registry (`--dry-run` lists files and deps before writing). Blocks live at https://ui.shadcn.com/blocks. Run **one at a time**, review `git diff`, run `bun run check:ui`, commit.

| Purpose | Command | Notes (verified) |
|---|---|---|
| **App shell: collapsible-to-icons sidebar, breadcrumb header, user menu, team switcher** (primary pick) | `bunx --bun shadcn@latest add sidebar-07` | 17 files, adds only `cn` (already present). Pulls `sidebar, sheet, tooltip, dropdown-menu, avatar, collapsible, breadcrumb, separator, input, skeleton, button`, `hooks/use-mobile.ts` |
| Shell variant: inset sidebar + secondary nav | `bunx --bun shadcn@latest add sidebar-08` | 17 files |
| Shell variant: sticky site header + search | `bunx --bun shadcn@latest add sidebar-16` | 20 files |
| Settings / lock / first-run screen | `bunx --bun shadcn@latest add login-03` | 7 files: `card, field, input, label, button, separator`. (`login-04` is the two-column variant) |
| Command palette (⌘K) | `bunx --bun shadcn@latest add command` | adds `cmdk` |
| Resizable split panes (list/detail) | `bunx --bun shadcn@latest add resizable` | adds `react-resizable-panels` |
| Primitives you will want | `bunx --bun shadcn@latest add dialog sheet tabs table empty field sonner` | `sonner` adds `sonner` + uses `next-themes` (already installed) |

Skip `dashboard-01` unless you actually want charts and a data grid: it adds 11 deps (`recharts, vaul, sonner, next-themes, @dnd-kit/*, @tanstack/react-table, zod`) and 33 files.

**Mandatory post-add patch (token purity).** Generated `dialog.tsx` and `sheet.tsx` contain `bg-black/10` for the backdrop. Replace with the token:

```bash
rg -l "bg-black/" src/components/ui | xargs sed -i 's#bg-black/[0-9]*#bg-overlay#g'
```

(`--overlay` is defined in the theme files above.) Everything else the scratch run generated (button, sonner, sidebar-07, login-03, dialog, sheet, command, resizable, table, tabs, empty, field) passed the hardcoded-colour check.

---

## 4. Agent rules and skill (Bun-only, source-in-repo, token-only)

**Which file does which agent read** (verified):
- **Grok Build** reads `AGENTS.md` (also `.grok/rules/*.md`, `CLAUDE.md`). It reads plain `*.md` in `.cursor/rules/` but **does not load `.mdc` files at all** (https://docs.grok.com/build/features/project-rules). So `AGENTS.md` is the canonical file and must be self-sufficient.
- **Cursor** reads `.cursor/rules/*.mdc` (frontmatter `description`, `globs`, `alwaysApply`; plain `.md` there is ignored) **and** `AGENTS.md` (https://cursor.com/docs/rules).
- Skills: Grok discovers `./.grok/skills/<name>/SKILL.md` (also `.agents/skills/`, `.cursor/skills/`) (https://docs.grok.com/build/features/skills-plugins-marketplaces). Check what Grok loaded with `grok inspect`.
- Project permission rules (hard deny of npm/yarn/pnpm) go in `.grok/config.toml` (https://docs.grok.com/build/features/permissions; `deny` beats `allow`).

### 4.1 `AGENTS.md` (repo root)

```markdown
# AGENTS.md

Desktop app: Rust backend (rusqlite) + Tauri v2 window + Vite + React 19 + TypeScript + Tailwind v4 + shadcn/ui (source copied into repo).

## Package manager: Bun ONLY
- Use `bun install`, `bun add <pkg>`, `bun add -d <pkg>`, `bun remove <pkg>`, `bun run <script>`, `bunx --bun <pkg>` (or `bun x --bun <pkg>`).
- NEVER run `npm`, `npx`, `yarn`, `pnpm`, `corepack`, `npm exec`, `pnpm dlx` — not in shell, not in scripts, not in CI, not in docs you write.
- NEVER create or commit `package-lock.json`, `npm-shrinkwrap.json`, `yarn.lock`, `pnpm-lock.yaml`, `bun.lockb`. `bun.lock` is the only lockfile and MUST be committed with any dependency change.
- The shadcn CLI is ALWAYS invoked as `bunx --bun shadcn@latest <cmd>`.
- Tauri hooks stay `"beforeDevCommand": "bun run dev"` and `"beforeBuildCommand": "bun run build"`. Run the app with `bun run tauri dev|build`.
- CI installs with `bun install --frozen-lockfile`.

## Source in repo, minimal dependencies
- UI components are source files under `src/components/ui/`, added with `bunx --bun shadcn@latest add <name>`. Do not hand-write what a shadcn component already provides. Do not install a component library, icon pack, or animation lib as an npm package.
- Before ANY `bun add`: say why, list its transitive deps (`bun info <pkg>`), and get the user's approval. Prefer writing 20 lines over adding a package. Never add a dependency to avoid reading docs.
- No opaque installs: no `curl | sh`, no `bunx <unknown-pkg>`, no postinstall-script packages, no third-party shadcn registries or `add <url>` without explicit approval. `components.json` `registries` stays `{}`.
- Do not re-add the `shadcn` runtime package (we ran `shadcn eject`). Do not re-add `postcss`, `autoprefixer`, `tailwindcss-animate`, `@radix-ui/react-*`, CSS-in-JS, or Sass.
- After every `shadcn add`: read the diff, then run `bun run check:ui`.

## Theming: tokens only
- Colours, radii, fonts, shadows, gradients come from CSS variables in `src/styles/themes/*.css`, mapped to Tailwind in `src/styles/globals.css` (`@theme inline`).
- In components use semantic utilities only: `bg-background text-foreground bg-card bg-surface bg-muted text-muted-foreground bg-primary text-primary-foreground bg-secondary border-border ring-ring bg-overlay bg-danger text-danger-foreground bg-success bg-warning bg-info bg-gradient-surface bg-gradient-primary`.
- FORBIDDEN outside `src/styles/`: hex/rgb/hsl/oklch literals, Tailwind palette colours (`bg-red-500`, `text-zinc-400`, `bg-black/50`, `text-white` ...), inline `style={{color: ...}}` with a literal colour.
- Need a new colour? Add the variable to `default.css` (`:root` AND `.dark`) AND every other theme file (`w40k.css`), then map it in `@theme inline`. Never branch on theme in components (`theme === "w40k"` is forbidden outside `theme-provider.tsx`).
- Gradients are plain CSS via tokens (`--gradient-*`) and the `bg-gradient-*` utilities. No gradient npm packages, no images.
- Themes: `light`, `dark`, `w40k` (class `theme-w40k` on `<html>`). New theme = new `themes/<name>.css` + one `@import` + one entry in `CLASS_MAP` and the `index.html` pre-paint script. Zero component edits.
- Do not hand-edit `src/styles/shadcn-base.css` (vendored from `shadcn eject`).

## Definition of done
`bun run check:ui` passes (lockfiles, no npm/npx, banned deps, no hardcoded colours, build).
```

### 4.2 Cursor rules (`.cursor/rules/*.mdc`)

`.cursor/rules/bun-and-source.mdc`

```markdown
---
description: Bun-only package management and source-in-repo dependency policy
alwaysApply: true
---

- Bun only. Allowed: `bun install`, `bun add`, `bun add -d`, `bun remove`, `bun run`, `bunx --bun`. Forbidden: `npm`, `npx`, `yarn`, `pnpm`, `corepack` (shell, scripts, CI, docs).
- Never create `package-lock.json`, `yarn.lock`, `pnpm-lock.yaml`, `bun.lockb`. Always commit `bun.lock` with dependency changes.
- shadcn CLI: `bunx --bun shadcn@latest <init|add|eject|info|search>` only. UI components are copied source in `src/components/ui/`; never import a UI kit from npm.
- Ask before every `bun add`. No `curl | sh`, no unknown `bunx` packages, no third-party shadcn registries or `add <url>`. Do not re-add `shadcn`, `postcss`, `autoprefixer`, `tailwindcss-animate`, `@radix-ui/react-*`.
- Tauri hooks stay `bun run dev` / `bun run build`.
- Finish with `bun run check:ui`.
- Full policy: see AGENTS.md.
```

`.cursor/rules/ui-tokens.mdc`

```markdown
---
description: Token-only theming for React UI files
globs: src/**/*.tsx,src/**/*.ts
alwaysApply: false
---

- No hardcoded colours in components: no hex/rgb/hsl/oklch literals, no Tailwind palette classes (`bg-red-500`, `text-zinc-400`, `bg-black/50`, `text-white`).
- Use semantic utilities: `bg-background bg-card bg-surface bg-muted bg-primary text-primary-foreground border-border ring-ring bg-overlay bg-danger bg-success bg-warning bg-info bg-gradient-surface`.
- New colour = new CSS variable in `src/styles/themes/default.css` (`:root` and `.dark`) and `w40k.css`, mapped in `src/styles/globals.css` `@theme inline`. Never in a component.
- Never branch on the theme name in components. Theme logic lives only in `src/components/theme-provider.tsx`.
- `src/components/ui/*` is shadcn-generated source: edit minimally; keep it token-only.
```

### 4.3 `.grok/config.toml` (hard guardrails for Grok Build)

Project permission rules are supported in `.grok/config.toml` (docs above); `deny` > `ask` > `allow`. Rule syntax `tool = "bash"`, `pattern = "…"`. (Rule format taken from the docs; not executed here.)

```toml
[permission]
rules = [
  { action = "deny", tool = "bash", pattern = "npm *" },
  { action = "deny", tool = "bash", pattern = "npx *" },
  { action = "deny", tool = "bash", pattern = "yarn *" },
  { action = "deny", tool = "bash", pattern = "pnpm *" },
  { action = "deny", tool = "bash", pattern = "corepack *" },
  { action = "ask",  tool = "bash", pattern = "bun add *" },
  { action = "ask",  tool = "bash", pattern = "bunx *" },
  { action = "ask",  tool = "bash", pattern = "bun x *" },
]
```

(`ask` on `bunx` means every `shadcn add` prompts you once; that is the intended "no opaque installs" gate. Delete the last two lines if you find it noisy.)

### 4.4 Skill: `.grok/skills/add-ui-component/SKILL.md`

Frontmatter fields per the docs (`name`, `description`, `when-to-use`, `paths`). Outline with full text:

```markdown
---
name: add-ui-component
description: Add or update a shadcn/ui component or block in this repo using Bun, keeping source-in-repo, minimal dependencies, and token-only theming.
when-to-use: user asks for a new UI component, block, screen scaffold, theme change, or color change; any edit under src/components or src/styles.
---

# add-ui-component

## Preconditions
1. `bun.lock` exists; no `package-lock.json`, `yarn.lock`, `pnpm-lock.yaml`. If present, stop and tell the user.
2. Working tree committed (the CLI overwrites with `-o`).

## Procedure
1. Check if a shadcn component/block exists: `bunx --bun shadcn@latest search @shadcn -q "<term>"` (or browse https://ui.shadcn.com/blocks). Prefer it over hand-writing.
2. Preview: `bunx --bun shadcn@latest add <name> --dry-run`. Read the file list and the `Dependencies` list.
3. If `Dependencies` contains anything beyond `cn`, `radix-ui`, `class-variance-authority`, `lucide-react`, `tw-animate-css`, `next-themes`, `sonner`: STOP and ask the user (name each package and why it is needed).
4. Apply: `bunx --bun shadcn@latest add <name>`. Never use `-o`/`--overwrite` without approval. Never pass a URL or `@private/...` registry.
5. Token patch: replace any hardcoded colour (`bg-black/*`, `text-white`, palette classes, literals) with a token utility (`bg-overlay`, `text-primary-foreground`, ...). New colour => add the variable to `themes/default.css` (:root + .dark) and `themes/w40k.css`, then map it in `globals.css` `@theme inline`.
6. Verify: `bun run check:ui`. Fix every FAIL before reporting.
7. Commit `bun.lock` together with `package.json` if either changed.

## Never
- Run npm/npx/yarn/pnpm, create other lockfiles, re-add `shadcn`, `postcss`, `@radix-ui/*`, `tailwindcss-animate`.
- Branch on theme name inside components.
- Edit `src/styles/shadcn-base.css`.
```

---

## 5. Acceptance script: `scripts/check-ui.sh`

Needs `bun`, `rg` (ripgrep), `git`. Exit 0 = pass. (This exact script was run in the scratch project; the two Tauri-hook FAILs it printed there are expected only when `src-tauri/tauri.conf.json` is absent.)

```bash
#!/usr/bin/env bash
# Acceptance checks for the UI rebuild. Needs: bun, rg (ripgrep), git. Exit 1 on any failure.
set -u
fail=0
bad() { echo "FAIL: $1"; fail=1; }
ok()  { echo "ok:   $1"; }

# 1. Bun only: no other lockfiles, bun.lock present + tracked
for f in package-lock.json npm-shrinkwrap.json yarn.lock pnpm-lock.yaml bun.lockb; do
  [ -e "$f" ] && bad "found $f (delete it)"
done
[ -f bun.lock ] || bad "bun.lock missing (run: bun install)"
if git rev-parse --git-dir >/dev/null 2>&1; then
  git ls-files --error-unmatch bun.lock >/dev/null 2>&1 || bad "bun.lock is not committed"
  git check-ignore -q bun.lock && bad "bun.lock is gitignored"
fi

# 2. No npm/npx/yarn/pnpm invocations in scripts, Tauri config, CI, helper scripts
paths=()
for p in package.json src-tauri/tauri.conf.json .github scripts; do [ -e "$p" ] && paths+=("$p"); done
if rg -n -w '(npm|npx|yarn|pnpm)' "${paths[@]}" --glob '!scripts/check-ui.sh' --glob '!bun.lock'; then
  bad "npm/npx/yarn/pnpm referenced above"
else ok "no npm/npx/yarn/pnpm in package.json, tauri.conf.json, .github, scripts"; fi
rg -q '"beforeDevCommand": "bun run dev"' src-tauri/tauri.conf.json 2>/dev/null || bad "beforeDevCommand must be \"bun run dev\""
rg -q '"beforeBuildCommand": "bun run build"' src-tauri/tauri.conf.json 2>/dev/null || bad "beforeBuildCommand must be \"bun run build\""

# 3. Dependency hygiene
bun -e '
const p = await Bun.file("package.json").json();
const all = { ...p.dependencies, ...p.devDependencies };
const banned = /^(@radix-ui\/|tailwindcss-animate$|postcss$|autoprefixer$|@tailwindcss\/postcss$|styled-components$|@emotion\/|@mui\/|@chakra-ui\/|antd$|@mantine\/|sass$|less$|shadcn$|clsx$|tailwind-merge$)/;
const hits = Object.keys(all).filter(k => banned.test(k));
if (hits.length) { console.log("FAIL: banned deps present: " + hits.join(", ")); process.exit(1); }
' || fail=1
ls tailwind.config.* postcss.config.* 2>/dev/null && bad "tailwind/postcss config file present (v4 needs none)"

# 4. Token-only theming: no hardcoded colors outside src/styles
if rg -n -P '(#[0-9a-fA-F]{3,8}\b|\b(rgba?|hsla?|oklch|oklab)\(|\b(bg|text|border|ring|fill|stroke|from|to|via|outline|shadow|divide|decoration|accent|caret)-(white|black|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone)(-\d+)?(/\d+)?\b)' src -g '*.tsx' -g '*.ts' -g '*.css' -g '!src/styles/**'; then
  bad "hardcoded colors above: use semantic tokens (bg-primary, text-danger, bg-overlay ...)"
else ok "no hardcoded colors outside src/styles"; fi

# 5. Theme blocks live only in src/styles/themes
if rg -n -g '*.tsx' -g '*.ts' 'theme-w40k|data-theme' src --glob '!src/components/theme-provider.tsx'; then
  bad "theme names referenced outside theme-provider.tsx"
else ok "components are theme-agnostic"; fi

# 6. Build
bun run build >/dev/null 2>&1 && ok "bun run build" || bad "bun run build failed"
exit $fail
```

---

## 6. Execution checklist for the agent

Work on a new branch. Commit after each numbered step. Do not skip the acceptance check on each.

1. **Baseline.** `git switch -c ui-rebuild`. Record current `package.json`. Accept: branch exists, tree clean.
2. **Lockfiles + stale config (§1.1).** Run the `rm` commands. Accept: `ls package-lock.json yarn.lock pnpm-lock.yaml bun.lockb tailwind.config.* postcss.config.* 2>&1` shows only "No such file".
3. **Bun install + remove list (§1.2).** `bun install`; run the candidate listing; `bun remove` what is present and unused; delete old UI source/CSS (old components, providers, SCSS, CSS-in-JS). Accept: `bun run build` may fail until step 8; the candidate listing prints nothing except `next-themes`/`clsx`/`tailwind-merge` if still imported.
4. **Add deps (§1.3).** Run the `bun add` lines. Accept: `bun.lock` exists; `grep -c '"tailwindcss"' package.json` = 1.
5. **Config (§2.2–2.4).** Write `vite.config.ts`, tsconfig `paths`, then `bunx --bun shadcn@latest init --base radix --preset nova --yes`, `bunx --bun shadcn@latest eject --yes`, `bun remove @fontsource-variable/geist`, set `components.json` `tailwind.css` to `src/styles/globals.css`. Accept: `bunx --bun shadcn@latest info` prints `tailwindCss src/styles/globals.css`, `importAlias @`, `base radix`; `package.json` has no `"shadcn"`.
6. **Styles (§2.5–2.7).** Move ejected block to `src/styles/shadcn-base.css`; create `globals.css`, `themes/default.css`, `themes/w40k.css`; delete `src/index.css` and `src/App.css`. Accept: `bun run build` succeeds once `main.tsx` imports `@/styles/globals.css` (step 7).
7. **Theme wiring (§2.8–2.11).** Add the `index.html` script, `theme-provider.tsx`, `mode-toggle.tsx`, `main.tsx`; `bunx --bun shadcn@latest add button sonner dropdown-menu`. Accept: `bun run dev` in a browser: toggling light/dark/w40k changes `<html>` class to `light|dark|theme-w40k`; hard refresh in each theme shows **no flash** (throttle CPU 6x in devtools to confirm); localStorage `app-theme` set.
8. **Tauri wiring (§1.4, §2.12).** Set `beforeDevCommand`/`beforeBuildCommand` to `bun run dev`/`bun run build`; add CSP; add `core:window:allow-set-theme`; confirm `devUrl` port = Vite port. Accept: `bun run tauri dev` launches; switching theme changes the native window theme (title bar) on Windows/macOS; no CSP errors in devtools; theme persists across restart.
9. **Blocks (§3).** `bunx --bun shadcn@latest add sidebar-07` (then optional blocks one by one), apply the `bg-overlay` patch, wire the shell into `App.tsx`. Accept: `bun run check:ui` passes after each block; `git diff package.json` shows only expected additions.
10. **Rules + guardrails (§4).** Create `AGENTS.md`, both `.mdc` files, `.grok/config.toml`, `.grok/skills/add-ui-component/SKILL.md`, `scripts/check-ui.sh`, and the `check:ui` script. Accept: `grok inspect` lists `AGENTS.md` and the skill; in Grok Build, a prompt "run npm install" is refused or blocked by the deny rule; both `.mdc` rules appear in Cursor's rules settings.
11. **Theme-swap proof.** In devtools set `document.documentElement.className = "theme-w40k"`: whole app re-colours (gold accent, dark, 2px radius). Then edit **only** `themes/w40k.css` (e.g. `--primary`) and confirm HMR changes the UI with **zero** component diffs: `git diff --stat src/components` empty.
12. **Final gate.** `bun run check:ui` exits 0 (this covers: no foreign lockfiles, `bun.lock` committed, no npm/npx/yarn/pnpm in `package.json`/`tauri.conf.json`/`.github`/`scripts`, Tauri hooks are `bun run …`, no banned deps incl. `shadcn`, `@radix-ui/*`, `postcss`, no hardcoded colours outside `src/styles`, no theme-name branching in components, `bun run build`). Then `bun run tauri build` succeeds on each target OS; open the packaged app and re-check the flash and the CSP.
13. **Commit + PR.** `git add -A` (must include `bun.lock`), commit, and report: dependency diff, the output of `check:ui`, and any CSP/platform issues found.

---

## Appendix A: dependency-free provider (the shadcn Vite alternative, extended)

Use only if you decide to drop `next-themes` (https://ui.shadcn.com/docs/dark-mode/vite is the base; this version adds the third theme, system tracking and Tauri sync, and typechecked clean in the scratch build). Steps: `bun remove next-themes`; replace `src/components/theme-provider.tsx` with the code below; in `src/components/ui/sonner.tsx` change `import { useTheme } from "next-themes"` to `import { useTheme } from "@/components/theme-provider"`. Keep the `index.html` script and CSS unchanged. **Caveat:** `shadcn add` re-lists `next-themes` as a dependency of `sonner` and `dashboard-01` and will re-install it; re-run the sonner patch and `bun remove next-themes` after each such add.

```tsx
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react"

export type Theme = "light" | "dark" | "w40k" | "system"
const STORAGE_KEY = "app-theme"
const CLASS_MAP = { light: "light", dark: "dark", w40k: "theme-w40k" } as const
const ALL_CLASSES = Object.values(CLASS_MAP)

type Ctx = { theme: Theme; resolvedTheme: "light" | "dark" | "w40k"; setTheme: (t: Theme) => void }
const ThemeContext = createContext<Ctx | undefined>(undefined)

const systemTheme = () =>
  window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"
const read = (): Theme => (localStorage.getItem(STORAGE_KEY) as Theme | null) ?? "system"

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(read)
  const [sys, setSys] = useState<"light" | "dark">(systemTheme)

  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)")
    const on = () => setSys(mq.matches ? "dark" : "light")
    mq.addEventListener("change", on)
    return () => mq.removeEventListener("change", on)
  }, [])

  const resolvedTheme = theme === "system" ? sys : theme

  useEffect(() => {
    const el = document.documentElement
    el.classList.remove(...ALL_CLASSES)
    el.classList.add(CLASS_MAP[resolvedTheme])
    el.style.colorScheme = resolvedTheme === "light" ? "light" : "dark"
  }, [resolvedTheme])

  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return
    void import("@tauri-apps/api/window").then(({ getCurrentWindow }) =>
      getCurrentWindow().setTheme(theme === "system" ? null : resolvedTheme === "light" ? "light" : "dark")
    )
  }, [theme, resolvedTheme])

  const setTheme = useCallback((t: Theme) => {
    localStorage.setItem(STORAGE_KEY, t)
    setThemeState(t)
  }, [])

  const value = useMemo(() => ({ theme, resolvedTheme, setTheme }), [theme, resolvedTheme, setTheme])
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme() {
  const ctx = useContext(ThemeContext)
  if (!ctx) throw new Error("useTheme must be used within <ThemeProvider>")
  return ctx
}
```
