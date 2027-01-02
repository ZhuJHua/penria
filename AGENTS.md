# Penria Engineering Guide

## Architecture Boundaries

pnpm workspace with one Nuxt 4 (Vue 3 + Nitro v3 + Vite 8 + Tailwind CSS v4) application and one component package, with strict unidirectional layering:

- `shared/` -> `server/` and `app/` (never the reverse):
  - `shared/schema/`: pure TypeScript + Zod 4 schemas. Zero DB, DOM, Vue, or Nitro imports.
  - `shared/contracts/`: single source of truth for wire DTOs shared between Nitro HTTP handlers and Nuxt `app/`.
  - `shared/editor/`: `schema/`, `markdown/`, and `tiptap/` (pure framework-agnostic Tiptap schema/doc helpers; browser NodeViews live in `app/lib/editor/`).
  - `shared/i18n/` & `shared/lib/`: isomorphic pure helpers (zero DOM/Window) and locale dictionaries. Admin, setup, and editor copy lives in `*.admin.json` and is read through `#shared/i18n/admin`; public code imports `#shared/i18n` only.
- `packages/ui/` (`@penria/ui`, the Penria design language as a source-only Vue package on Reka UI, used by `app/` only):
  - Never depends on app code, stores, routing, or i18n: text arrives through `UiProvider` labels or props, navigation through slots and attributes. Its own `package.json` and `tsconfig.json` enforce this.
  - Owns design tokens (`src/styles/theme.css` for fixed values, `tokens.css` for values that change with the color theme), base styles, motion, and every Reka import. `app/` imports `@penria/ui`, never `reka-ui`.
  - Dialogs are fully controlled: `v-model:open`, or `:open` with `@close` when open derives from other state.
- `server/` (Nitro v3 server runtime, never imported by `app/`):
  - `server/renderer/`: Shiki + KaTeX + sanitize-html server-only rendering pipeline.
  - `server/core/`: Drizzle SQLite + PostgreSQL dual drivers, Better Auth (2FA + Passkey), cache/search/storage providers, domain services, SSRF-safe setup host & probes. Database access goes through `Repository` interfaces.
  - `server/http/`, `server/middleware/`, `server/plugins/`, `server/api/`, `server/routes/`: Web-standard `Request`/`Response` HTTP handlers, security middleware (trusted IP, bounded body limits, default-enforced CSRF, redirects, security/cache headers), CSP nonce `render:html` plugin, and API/feed routes.
- `app/` (Vue 3 + Nuxt 4 UI):
  - Never imports `server/`. Data flows through Nitro `/api/*` endpoints (`useRequestFetch` / `useAsyncData` / `$fetch`).
  - Public pages (`app/pages/` outside `admin/` and `setup.vue`), `app/app.vue`, `app/error.vue`, `app/layouts/public.vue`, `app/components/{app,public}/`, `app/composables/`, and `app/utils/` must never import `@tiptap/*`, `shiki`, or `~/lib/editor`. Public chunks must also stay free of Zod: import `#shared/schema` there as types only.

## Code Style & Taste

- Keep the codebase crisp, idiomatic, and shallow. Prefer small pure functions over wrapper classes or speculative abstractions.
- **No over-defensive code**: validate untrusted inputs once at the schema/API boundary; trust TypeScript types internally. Do not add redundant runtime guards, impossible-branch checks, or boilerplate try/catch blocks.
- Use the type scale (`text-meta`, `text-heading-md`, `type-meta`), control sizes (`min-h-control`), radii, and durations (`duration-fast`) from `@penria/ui`; do not write pixel font sizes. Add a token only when a value is shared.
- Keep comments minimal and high-signal (explain non-obvious invariants, never narrate what the code does).
- Format and lint with Biome (`pnpm lint`), typecheck with Nuxt/vue-tsc (`pnpm typecheck`), build with Nuxt (`pnpm build`), and test with Vitest (`pnpm test`).
