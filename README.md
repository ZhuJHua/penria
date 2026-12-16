# Penria

Penria is a modern, minimalist, self-hosted personal blog built with Nuxt 4, Vue 3, Nitro v3, TypeScript, and SQLite or PostgreSQL. It pairs a clean, server-rendered public reading experience with a focused Tiptap writing desk, progressive infrastructure, and full data ownership in a single data directory.

## Highlights

- **Clean SSR public reader**: Server-rendered Nuxt 4 / Vue 3 pages with static HTML pre-rendering and server-only Shiki syntax highlighting — editor (`@tiptap/vue-3`) and `shiki` code stay strictly out of public bundles.
- **Tiptap writing desk**: Focused rich-text and Markdown editing with draft snapshots, media management, and instant preview.
- **Posts, Moments & Custom Pages**: Long-form articles with nested categories and tags, short-form moments stream, standalone custom pages, plus RSS, Atom, and sitemap feeds.
- **Visibility & password protection**: Public, unlisted, private, and password-protected posts with per-post unlock cookies.
- **KaTeX & Mermaid**: Native math typesetting and diagram rendering out of the box.
- **Zero-config to scale**: Boots immediately with Node 24 native SQLite, in-memory cache, and MiniSearch; optionally connect PostgreSQL, Redis / Valkey, and Meilisearch via the `/setup` wizard.
- **Account security**: Built on Better Auth with TOTP two-factor authentication, Passkeys, and optional Cloudflare Turnstile comment protection.
- **Custom font subsetting**: Upload custom fonts in admin settings with automatic subsetting (`cn-font-split`) for fast CJK and Latin typography.

## Quick Start

### Local Development

Requires **Node.js >= 24.15** and **pnpm 12** (`corepack enable`).

```bash
pnpm install
pnpm dev
```

Open `http://localhost:3000/setup` and enter the one-time setup token generated at `data/.setup-token` to create the admin account and finish setup.

### Docker Compose

Pull the prebuilt multi-arch image (`zhujhua/penria:latest`, `linux/amd64` + `linux/arm64`):

```bash
docker compose -f docker/docker-compose.yml up -d
```

_(Append `--build` to build locally from source instead.)_

Read the generated one-time setup token from the container volume:

```bash
docker compose -f docker/docker-compose.yml exec penria cat /data/.setup-token
```

Then visit `http://localhost:3000/setup` to complete initial configuration.

## Project Layout

```text
shared/   Zod 4 schemas, shared wire contracts, Tiptap doc schema & Markdown converter, i18n, and isomorphic helpers
server/   Nitro v3 API/feed routes, security middleware, Shiki/KaTeX renderer, Drizzle repositories (SQLite / PostgreSQL), auth, and domain services
app/      Nuxt 4 / Vue 3 public reader, admin dashboard, @tiptap/vue-3 writing desk, and /setup wizard
tests/    Architecture boundary, built-bundle isolation, and live Nitro SSR runtime tests
drizzle/  SQLite and PostgreSQL database migrations
docker/   Multi-stage production Dockerfile (.output/) and Compose setup
```

## License

[MIT](./LICENSE)
