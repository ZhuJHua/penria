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

## ✨ 功能

- **极简阅读体验**：服务端渲染页面，内置 Shiki 代码高亮、KaTeX 公式、Mermaid 图表与图片灯箱，编辑器代码不进入公开页产物。
- **专注写作台**：基于 Tiptap 的富文本与 Markdown 编辑器，支持已发布文章独立草稿快照、媒体库及富内容块（音频、视频、提示框、折叠块、标签页与多栏）。
- **文章、随记与页面**：支持多级分类与标签的长文、轻量时光机随记、自定义独立页面，以及 RSS、Atom 与 Sitemap 订阅。
- **可见性与安全**：支持公开、仅链接可见、私密与密码保护文章；内置 Better Auth（TOTP 两步验证与 Passkey）、CSP Nonce、CSRF 防护及可选 Turnstile。
- **渐进式基础设施**：默认零配置启动（SQLite、内存缓存与 MiniSearch），需要时可平滑切换至 PostgreSQL、Redis / Valkey 与 Meilisearch。
- **自定义字体**：后台直接上传正文与界面字体，内置 `cn-font-split` 自动分片按需加载，兼顾中文字体观感与加载速度。

## 🚀 快速开始

### Docker Compose

Docker Hub 提供 `linux/amd64` 与 `linux/arm64` 双架构镜像 [`zhujhua/penria`](https://hub.docker.com/r/zhujhua/penria)：

```bash
docker compose -f docker/docker-compose.yml up -d
```

读取一次性初始化口令后，打开 `http://localhost:3000/setup` 完成配置：

```bash
docker compose -f docker/docker-compose.yml exec penria cat /data/.setup-token
```

### 本地开发

需要 **Node.js >= 24.15** 与 **pnpm 12**（`corepack enable`）：

```bash
pnpm install
pnpm dev
```

打开 `http://localhost:3000/setup`，输入 `data/.setup-token` 中的口令即可初始化。

## ⚙️ 配置

Penria 开箱零配置可用。外部服务与反代参数可通过 `/setup` 向导、`data/penria.config.yaml` 或环境变量配置（环境变量优先级高于 YAML）：

| 环境变量                  | 说明                                                 | 默认值                          |
| ------------------------- | ---------------------------------------------------- | ------------------------------- |
| `PENRIA_BASE_URL`         | 站点对外访问地址（如 `https://example.com`）         | `http://localhost:3000`         |
| `PENRIA_DATA_DIR`         | 数据库、上传媒体、字体与配置持久化目录               | `./data`（Docker 中为 `/data`） |
| `PENRIA_TRUST_PROXY`      | 是否信任反向代理传递的协议与客户端 IP 请求头         | `false`                         |
| `PENRIA_CLIENT_IP_HEADER` | `x-forwarded-for` / `cf-connecting-ip` / `x-real-ip` | `x-forwarded-for`               |
| `PENRIA_DATABASE_URL`     | PostgreSQL 连接串（配置后自动切换为 PG）             | 内置 SQLite（`penria.db`）      |
| `PENRIA_CACHE_URL`        | Redis / Valkey 连接串（自动接管缓存与认证存储）      | 进程内存缓存                    |
| `PENRIA_SEARCH_URL`       | Meilisearch 地址（配合 `PENRIA_SEARCH_API_KEY`）     | 内置 MiniSearch                 |

完整配置字段定义见 [`penria.config.schema.json`](./penria.config.schema.json)。

## 🤝 贡献者

<a href="https://github.com/ZhuJHua/penria/graphs/contributors">
  <img alt="Contributors" src="https://contrib.rocks/image?repo=ZhuJHua/penria">
</a>
