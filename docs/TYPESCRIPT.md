# TypeScript and React

This is the floor. It is not a Matt Pocock file. He did not publish one. Frey had no extra React rule. This file is the rule.

The TypeScript lie, the thing you do not use, is telling the checker a type it cannot see. Do not use `any`. Do not use `as` to override the checker. Do not use a non-null `!`. Do not use `@ts-ignore`, `@ts-expect-error`, or `@ts-nocheck`.

`strict` stays on. Components are functions. An effect is not a fetch loop.

The glass stack is allowed: Tailwind v4, `@tailwindcss/vite`, `next-themes`, `radix-ui`, `class-variance-authority`, `cn`, `tw-animate-css`, `lucide-react`, `@fontsource/newsreader`, `@fontsource/ibm-plex-sans`, `@fontsource/ibm-plex-mono`, and `@types/node`. shadcn components are source in `src/components/ui`. Do not add a package outside that list unless the task names it. Do not re-add the `shadcn` runtime package. The build script stays `tsc && vite build`. The dev server stays `http://127.0.0.1:1420`.
