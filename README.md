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

## Screenshots

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="res/preview_en_dark.webp">
  <source media="(prefers-color-scheme: light)" srcset="res/preview_en_light.webp">
  <img alt="Penria desktop screenshot" src="res/preview_en_light.webp">
</picture>

## Features

- **Reading** — Server-rendered pages with syntax highlighting, math formulas, Mermaid diagrams, image lightbox, table of contents, and full-text search.
- **Writing** — Rich-text and Markdown editor with separate drafts for published posts, scheduled publishing, media library, and rich content blocks.
- **Content & feeds** — Long-form posts with nested categories and tags, short-form moments, standalone pages, comments and likes, plus RSS, Atom, and sitemap feeds.
- **Access & security** — Public, unlisted, private, and password-protected posts, with TOTP 2FA, Passkeys, and optional Turnstile comment protection.
- **Appearance & fonts** — Light and dark modes, bilingual interface, code highlight themes, seasonal motifs, and custom CSS font families for reading and UI.
- **Zero-config deployment** — Starts with built-in SQLite and MiniSearch in a single `/data` volume, with optional PostgreSQL and Meilisearch support.

## Quick Start

Prebuilt multi-arch images (`linux/amd64`, `linux/arm64`) are published to Docker Hub ([`zhujhua/penria`](https://hub.docker.com/r/zhujhua/penria)) and GHCR (`ghcr.io/zhujhua/penria`).

```bash
docker compose -f docker/docker-compose.yml up -d
```

Read the one-time setup token and open `http://localhost:3000/setup`:

```bash
docker compose -f docker/docker-compose.yml exec penria cat /data/.setup-token
```

## Configuration

External services and reverse-proxy settings can be configured via `/setup`, `data/penria.config.yaml`, or environment variables (env takes precedence over YAML):

| Variable                  | Description                                              | Default                      |
| ------------------------- | -------------------------------------------------------- | ---------------------------- |
| `PENRIA_BASE_URL`         | Public site origin (e.g. `https://example.com`)          | `http://localhost:3000`      |
| `PENRIA_DATA_DIR`         | Persistent directory for DB, uploads, and config         | `./data` (`/data` in Docker) |
| `PENRIA_TRUST_PROXY`      | Trust reverse-proxy client IP & proto headers            | `false`                      |
| `PENRIA_CLIENT_IP_HEADER` | `x-forwarded-for`, `cf-connecting-ip`, or `x-real-ip`    | `x-forwarded-for`            |
| `PENRIA_DATABASE_URL`     | PostgreSQL connection URL (auto-enables Postgres driver) | SQLite (`penria.db`)         |
| `PENRIA_SEARCH_URL`       | Meilisearch URL (pair with `PENRIA_SEARCH_API_KEY`)      | MiniSearch                   |

See [`penria.config.schema.json`](./penria.config.schema.json) for all options.

- **PostgreSQL** — Use a dedicated database. Setup rejects non-empty databases without a Penria installation, and switching from SQLite does not migrate content automatically.
- **Backup** — Back up the whole data directory (including `.secret`) and any `PENRIA_AUTH_SECRET` / `auth.secret` value. Losing the active secret breaks existing 2FA (restart once with `PENRIA_RESET_2FA=true` to reset). Stop the container before copying `penria.db`, and dump PostgreSQL with `pg_dump`.
- **Single instance** — Run one Penria instance per database and data directory.

## License

[MIT](./LICENSE)
