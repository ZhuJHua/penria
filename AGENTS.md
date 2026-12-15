# Penria Engineering Guide

## Architecture Boundaries

Single-repository Nuxt 4 (Vue 3 + Nitro v3 + Vite 8 + Tailwind CSS v4) application with strict unidirectional layering:

- `shared/` -> `server/` and `app/` (never the reverse):
  - `shared/schema/`: pure TypeScript + Zod 4 schemas. Zero DB, DOM, Vue, or Nitro imports.
  - `shared/editor/`: `schema/` & `markdown/` (pure TS + Tiptap schema, zero DB/Vue imports) and `tiptap/` (framework-agnostic Tiptap extension/doc helpers).
  - `shared/i18n/` & `shared/lib/`: isomorphic pure helpers and locale dictionaries.
- `server/` (Nitro v3 server runtime, never imported by `app/`):
  - `server/renderer/`: Shiki + KaTeX + sanitize-html server-only rendering pipeline.
  - `server/core/`: Drizzle SQLite + PostgreSQL dual drivers, Better Auth (2FA + Passkey + API Key), cache/search/storage providers, domain services, SSRF-safe setup host & probes. Database access goes through `Repository` interfaces.
  - `server/http/`, `server/middleware/`, `server/plugins/`, `server/api/`, `server/routes/`: Web-standard `Request`/`Response` HTTP handlers, security middleware (trusted IP, bounded body limits, default-enforced CSRF, redirects, security/cache headers), CSP nonce `render:html` plugin, and API/feed routes.
- `app/` (Vue 3 + Nuxt 4 UI):
  - Never imports `server/`. Data flows through Nitro `/api/*` endpoints (`useFetch` / `useAsyncData` / `$fetch`).
  - Public pages (`app/pages/` outside `admin/` and `setup.vue`) and their components must never import `@tiptap/*` or `shiki`.

## Code Style & Taste

- Keep the codebase crisp, idiomatic, and shallow. Prefer small pure functions over wrapper classes or speculative abstractions.
- **No over-defensive code**: validate untrusted inputs once at the schema/API boundary; trust TypeScript types internally. Do not add redundant runtime guards, impossible-branch checks, or boilerplate try/catch blocks.
- Keep comments minimal and high-signal (explain non-obvious invariants, never narrate what the code does).
- Format and lint with Biome (`pnpm lint`), typecheck with Nuxt/vue-tsc (`pnpm typecheck`), build with Nuxt (`pnpm build`), and test with Vitest (`pnpm test`).
