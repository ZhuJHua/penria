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

## ✨ Features

- **Minimal SSR reader**: server-rendered pages with Shiki syntax highlighting, KaTeX math, Mermaid diagrams and an image lightbox, keeping editor code out of public bundles.
- **Focused writing desk**: Tiptap rich-text and Markdown editor with isolated draft snapshots, media management and rich blocks (audio, video, callouts, details, tabs and columns).
- **Posts, moments & pages**: long-form posts with nested categories and tags, a lightweight moments stream, custom pages, plus RSS, Atom and sitemap feeds.
- **Visibility & security**: public, unlisted, private and password-protected posts, TOTP 2FA and Passkeys via Better Auth, CSP nonces, CSRF protection and optional Turnstile.
- **Progressive infrastructure**: zero-config SQLite, in-memory cache and MiniSearch out of the box, with optional PostgreSQL, Redis / Valkey and Meilisearch.
- **Custom typography**: upload reading and UI fonts in settings with automatic `cn-font-split` subsetting for fast CJK and Latin loading.

## 🚀 Quick Start

### Docker Compose

Prebuilt multi-arch images (`linux/amd64`, `linux/arm64`) are published as [`zhujhua/penria`](https://hub.docker.com/r/zhujhua/penria):

```bash
docker compose -f docker/docker-compose.yml up -d
```

Read the one-time setup token and open `http://localhost:3000/setup`:

```bash
docker compose -f docker/docker-compose.yml exec penria cat /data/.setup-token
```

### Local Development

Requires **Node.js >= 24.15** and **pnpm 12** (`corepack enable`):

```bash
pnpm install
pnpm dev
```

Open `http://localhost:3000/setup` and enter the token from `data/.setup-token`.

## ⚙️ Configuration

Penria works out of the box with zero configuration. External services and proxy settings can be configured via `/setup`, `data/penria.config.yaml`, or environment variables (env overrides YAML):

| Variable                  | Description                                                  | Default                      |
| ------------------------- | ------------------------------------------------------------ | ---------------------------- |
| `PENRIA_BASE_URL`         | Public site origin (e.g. `https://example.com`)              | `http://localhost:3000`      |
| `PENRIA_DATA_DIR`         | Persistent directory for DB, uploads, fonts and config       | `./data` (`/data` in Docker) |
| `PENRIA_TRUST_PROXY`      | Trust reverse-proxy client IP and proto headers              | `false`                      |
| `PENRIA_CLIENT_IP_HEADER` | `x-forwarded-for`, `cf-connecting-ip`, or `x-real-ip`        | `x-forwarded-for`            |
| `PENRIA_DATABASE_URL`     | PostgreSQL connection URL (auto-enables Postgres)            | SQLite (`penria.db`)         |
| `PENRIA_CACHE_URL`        | Redis / Valkey URL (auto-enables Redis cache & auth storage) | In-memory                    |
| `PENRIA_SEARCH_URL`       | Meilisearch URL (pair with `PENRIA_SEARCH_API_KEY`)          | MiniSearch                   |

See [`penria.config.schema.json`](./penria.config.schema.json) for the full YAML schema.

## 🤝 Contributors

<a href="https://github.com/ZhuJHua/penria/graphs/contributors">
  <img alt="Contributors" src="https://contrib.rocks/image?repo=ZhuJHua/penria">
</a>
