<picture>
  <source media="(prefers-color-scheme: dark)" srcset="res/social_dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="res/social_light.svg">
  <img alt="penria" src="res/social_light.svg">
</picture>

<p align="center"><a href="README.zh.md">简体中文</a> | English</p>

<p align="center">
  <a href="https://hub.docker.com/r/zhujhua/penria" target="_blank">Docker Hub</a> |
  <a href="https://github.com/ZhuJHua/penria/releases" target="_blank">Releases</a>
</p>

<p align="center">
  <img src="https://img.shields.io/docker/pulls/zhujhua/penria?style=for-the-badge&color=ff7070">
  <img src="https://img.shields.io/github/stars/ZhuJHua/penria?style=for-the-badge&color=965f8a">
  <img
    src="https://img.shields.io/github/v/release/ZhuJHua/penria?style=for-the-badge&color=4f5e7f"
  >
  <img src="https://img.shields.io/github/license/ZhuJHua/penria?style=for-the-badge&color=4ac6b7">
</p>

---

Penria pairs a distraction-free, server-rendered reading surface with a focused Tiptap writing desk. It boots with zero external dependencies on Node 24's native SQLite, and plugs into an existing PostgreSQL or Meilisearch when you want them.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="res/preview_en_dark.webp">
  <source media="(prefers-color-scheme: light)" srcset="res/preview_en_light.webp">
  <img alt="Penria desktop preview" src="res/preview_en_light.webp">
</picture>

## Features

- **Minimal SSR reader** — Server-rendered HTML with server-only Shiki syntax highlighting (full bundled language support and 5 selectable code themes), KaTeX math, adaptive Mermaid diagrams, a native `<dialog>` image lightbox, desktop TOC/sidebar rail, and `⌘K` / `Ctrl K` search. `@tiptap/*` and `shiki` never enter public client bundles.
- **Refined motion & seasonal motifs** — Native View Transitions with post-title morphing, light/dark/system themes with circular reveal, bilingual UI (`zh-CN` / `en`), and optional solar/lunar seasonal motifs (Christmas, Spring Festival, Dragon Boat, Mid-Autumn) — all respecting `prefers-reduced-motion`.
- **Focused writing desk** — Rich-text and Markdown editing powered by Tiptap, with isolated draft snapshots for published posts, scheduled publishing, Sharp-backed media library management, rich blocks (audio, video, attachments, callouts, details, tabs, columns, tables, task lists), and live preview.
- **Posts, Moments & Pages** — Long-form posts with nested categories, tags, archives, comments (with moderation policies), and likes; a short-form moments stream; standalone custom pages; plus RSS/Atom (latest 20 posts, summary or full-text) and sitemap feeds.
- **Access control & security** — Public, unlisted, private, and password-protected posts; Better Auth with TOTP 2FA, recovery codes, and Passkeys; CSP nonces, CSRF protection, structured analytics/head settings, and optional Cloudflare Turnstile on comments.
- **Progressive infrastructure** — Start with built-in SQLite and MiniSearch in a single `/data` volume, or connect PostgreSQL and Meilisearch via `/setup` or environment variables.
- **Custom typography** — Uses a zero-download system font stack by default, with independent reading and UI slots supporting uploaded fonts (`TTF`/`OTF`/`WOFF2` auto-subsetted via `cn-font-split`, with variable-font weight tuning), cross-slot reuse, or manual CSS `font-family` stacks.

## Quick Start

### Docker Compose (Recommended)

Prebuilt multi-arch images (`linux/amd64`, `linux/arm64`) are published to Docker Hub ([`zhujhua/penria`](https://hub.docker.com/r/zhujhua/penria)) and GHCR (`ghcr.io/zhujhua/penria`).

```bash
docker compose -f docker/docker-compose.yml up -d
```

Read the one-time setup token from the container volume:

```bash
docker compose -f docker/docker-compose.yml exec penria cat /data/.setup-token
```

Open `http://localhost:3000/setup` to configure the site and create the admin account.

### Local Development

Requires **Node.js >= 24.15** and **pnpm 12** (`corepack enable`).

```bash
pnpm install
pnpm dev
```

Visit `http://localhost:3000/setup` and enter the token from `data/.setup-token`.

## Infrastructure & Configuration

Penria works out of the box with zero configuration. To wire external services or reverse-proxy settings, use the `/setup` wizard, `data/penria.config.yaml`, or environment variables (env takes precedence over YAML):

| Variable                                       | Description                                                                       | Default                      |
| ---------------------------------------------- | --------------------------------------------------------------------------------- | ---------------------------- |
| `PENRIA_BASE_URL`                              | Public site origin (e.g. `https://example.com`)                                   | `http://localhost:3000`      |
| `PENRIA_DATA_DIR`                              | Persistent directory for DB, uploads, fonts, and config                           | `./data` (`/data` in Docker) |
| `PENRIA_TRUST_PROXY`                           | Trust reverse-proxy client IP & proto headers                                     | `false`                      |
| `PENRIA_CLIENT_IP_HEADER`                      | `x-forwarded-for`, `cf-connecting-ip`, or `x-real-ip`                             | `x-forwarded-for`            |
| `PENRIA_DATABASE_URL`                          | PostgreSQL URL (auto-enables Postgres; optional `*_SSL_MODE` / `*_MIGRATION_URL`) | SQLite (`penria.db`)         |
| `PENRIA_SEARCH_URL`                            | Meilisearch URL (pair with `PENRIA_SEARCH_API_KEY`)                               | MiniSearch                   |
| `PENRIA_AUTH_SECRET`                           | Fixed signing/encryption secret (overrides auto-generated `.secret`)              | Auto-generated `.secret`     |
| `PENRIA_ADMIN_EMAIL` / `PENRIA_ADMIN_PASSWORD` | Bootstrap initial admin account non-interactively (skips `/setup` on an empty DB) | Unset                        |

See [`penria.config.schema.json`](./penria.config.schema.json) for the complete YAML schema.

**PostgreSQL** — Give Penria its own database. Setup rejects non-empty databases without a Penria installation. Content is not copied from SQLite when you switch.

**Backup** — Keep the whole data directory, including uploads, fonts, and `.secret`. If you set `PENRIA_AUTH_SECRET` or `auth.secret`, keep that value too. Losing the active secret breaks existing 2FA (restart once with `PENRIA_RESET_2FA=true` to reset 2FA if lost). Stop the container before copying `penria.db`. With PostgreSQL, also dump the database with `pg_dump`.

Run a single Penria instance per database and data directory.

## Architecture

Single-repository Nuxt 4 application with strict unidirectional layering (`shared/` → `server/` & `app/`):

```text
shared/   Zod 4 schemas, wire contracts, Tiptap & Markdown helpers, i18n, pure theme/font/motif libs
server/   Nitro v3 API/feed routes, security middleware, Shiki/KaTeX renderer, Drizzle repos (SQLite/PG), services
app/      Nuxt 4 / Vue 3 (Pinia + Tailwind CSS v4) public reader, admin workspace, Tiptap editor, and /setup wizard
tests/    Static & built-bundle architecture boundary guards, plus live Nitro SSR integration tests
drizzle/  SQLite and PostgreSQL schema migrations
docker/   Multi-stage production Dockerfile and Compose configuration
```

### Verification Commands

```bash
pnpm lint       # Biome check
pnpm typecheck  # Nuxt + server/shared/node/tests tsconfigs
pnpm build      # Production build (.output/)
pnpm test       # Vitest unit, contract, built-bundle boundary & Nitro SSR tests
```

Run `pnpm build` before `pnpm test` so the built-bundle boundary and live Nitro SSR suites execute. Set `PENRIA_TEST_POSTGRES_URL` to include the PostgreSQL repository contract tests.

## License

[MIT](./LICENSE)
