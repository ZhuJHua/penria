<picture>
  <source media="(prefers-color-scheme: dark)" srcset="res/social_dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="res/social_light.svg">
  <img alt="penria" src="res/social_light.svg">
</picture>

<p align="center">简体中文 | <a href="README.md">English</a></p>

<p align="center">
  <a href="https://hub.docker.com/r/zhujhua/penria" target="_blank">Docker Hub</a>丨<a
    href="https://github.com/ZhuJHua/penria/releases"
    target="_blank"
    >Releases</a
  >
</p>

<p align="center">
  <img src="https://img.shields.io/docker/pulls/zhujhua/penria?style=for-the-badge&color=ff7070">
  <img src="https://img.shields.io/github/stars/ZhuJHua/penria?style=for-the-badge&color=965f8a">
  <img
    src="https://img.shields.io/github/v/release/ZhuJHua/penria?style=for-the-badge&color=4f5e7f"
  >
  <img src="https://img.shields.io/github/license/ZhuJHua/penria?style=for-the-badge&color=4ac6b7">
</p>

## 截图

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="res/preview_zh_dark.webp">
  <source media="(prefers-color-scheme: light)" srcset="res/preview_zh_light.webp">
  <img alt="Penria 桌面端截图" src="res/preview_zh_light.webp">
</picture>

## 功能

- **阅读体验**：服务端渲染，支持代码高亮、数学公式、Mermaid 图表、图片灯箱、文章目录与全站搜索。
- **写作与编辑**：富文本与 Markdown 编辑，支持已发布文章独立草稿、定时发布、媒体库与常用富内容块。
- **文章、随记与页面**：长文支持多级分类与标签，内置轻量随记、独立页面、评论点赞，以及 RSS、Atom 与 Sitemap。
- **权限与安全**：支持公开、仅链接可见、私密与密码保护文章，提供 TOTP 两步验证、Passkey 与可选 Turnstile 评论防护。
- **外观与字体**：浅色与深色模式、中英双语界面、代码配色主题、节庆氛围主题，以及自定义 CSS / 系统字体名称。
- **零依赖部署**：单 `/data` 目录即可基于内置 SQLite 与 MiniSearch 运行，需要时可接入 PostgreSQL 与 Meilisearch。

## 快速开始

预构建的 `linux/amd64` 与 `linux/arm64` 镜像同步发布至 Docker Hub（[`zhujhua/penria`](https://hub.docker.com/r/zhujhua/penria)）与 GHCR（`ghcr.io/zhujhua/penria`）：

```bash
docker compose -f docker/docker-compose.yml up -d
```

读取一次性初始化口令后，浏览器打开 `http://localhost:3000/setup` 完成配置：

```bash
docker compose -f docker/docker-compose.yml exec penria cat /data/.setup-token
```

## 配置说明

可通过 `/setup` 向导、`data/penria.config.yaml` 或环境变量接入外部服务与反向代理（环境变量优先级高于 YAML）：

| 环境变量                  | 说明                                                                   | 默认值                          |
| ------------------------- | ---------------------------------------------------------------------- | ------------------------------- |
| `PENRIA_BASE_URL`         | 站点对外访问地址（如 `https://example.com`）                           | `http://localhost:3000`         |
| `PENRIA_DATA_DIR`         | 数据库、媒体与配置持久化目录                                           | `./data`（Docker 中为 `/data`） |
| `PENRIA_TRUST_PROXY`      | 是否信任反向代理传递的协议与客户端 IP 请求头                           | `false`                         |
| `PENRIA_CLIENT_IP_HEADER` | 客户端 IP 请求头：`x-forwarded-for` / `cf-connecting-ip` / `x-real-ip` | `x-forwarded-for`               |
| `PENRIA_DATABASE_URL`     | PostgreSQL 连接串（配置后自动切换为 PG 驱动）                          | 内置 SQLite（`penria.db`）      |
| `PENRIA_SEARCH_URL`       | Meilisearch 地址（配合 `PENRIA_SEARCH_API_KEY`）                       | 内置 MiniSearch                 |

完整字段见 [`penria.config.schema.json`](./penria.config.schema.json)。

- **PostgreSQL**：请单独建库；安装向导会拒绝非空且未安装 Penria 的数据库，从 SQLite 切换不会自动迁移数据。
- **备份**：备份整个数据目录（含 `.secret`）及自定义 `PENRIA_AUTH_SECRET` / `auth.secret`；丢失当前密钥会导致现有 2FA 失效（可临时设置 `PENRIA_RESET_2FA=true` 重启重置）。复制 `penria.db` 前先停容器，使用 PostgreSQL 时另用 `pg_dump` 导出。
- **单实例运行**：同一个数据库和数据目录只运行一个 Penria 实例。

## 开源协议

[MIT](./LICENSE)
