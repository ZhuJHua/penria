# Penria

Penria is a modern, minimalist, self-hosted personal blog built with Astro, React islands, TypeScript, and SQLite or PostgreSQL. It pairs a fast, zero-React public reading experience with a focused Tiptap writing desk, progressive infrastructure, and full data ownership in a single data directory.

## Highlights

- **Zero-React public reader**: Server-rendered Astro pages with static HTML pre-rendering and Shiki syntax highlighting — no editor or React runtime shipped to public readers.
- **Tiptap writing desk**: Focused rich-text and Markdown editing with draft snapshots, media management, and instant preview.
- **Posts, Moments & Custom Pages**: Long-form articles with nested categories and tags, short-form moments stream, standalone custom pages, plus RSS, Atom, and sitemap feeds.
- **Visibility & password protection**: Public, unlisted, private, and password-protected posts with per-post unlock cookies.
- **KaTeX & Mermaid**: Native math typesetting and diagram rendering out of the box.
- **Zero-config to scale**: Boots immediately with Node 24 native SQLite, in-memory cache, and MiniSearch; optionally connect PostgreSQL, Redis / Valkey, and Meilisearch via the `/setup` wizard (and S3-compatible storage via config or environment variables).
- **Account security**: Built on Better Auth with TOTP two-factor authentication, Passkeys, scoped API keys, and optional Cloudflare Turnstile comment protection.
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

```bash
docker compose -f docker/docker-compose.yml up -d --build
```

Read the generated one-time setup token from the container volume:

```bash
docker compose -f docker/docker-compose.yml exec penria cat /data/.setup-token
```

Then visit `http://localhost:3000/setup` to complete initial configuration.

## Workspace Layout

```text
packages/
  schema/   @penria/schema — Zod 4 schemas, DTOs, and config JSON Schema (framework-free)
  editor/   @penria/editor — Tiptap schema, static HTML renderer, Markdown converter, and React editor
  core/     @penria/core   — Repositories (SQLite / PostgreSQL), providers, auth, and domain services
apps/
  web/      @penria/web    — Astro SSR reader, API routes, setup wizard, and React admin islands
docker/     Multi-stage production Dockerfile and Compose setup
```

## License

[MIT](./LICENSE)
