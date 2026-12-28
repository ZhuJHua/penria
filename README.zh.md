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

---

Penria 将克制、专注阅读的 SSR 公开站点与顺手的 Tiptap 写作台融为一体。默认基于 Node 24 原生 SQLite 零依赖启动，需要时可接入已有的 PostgreSQL 与 Meilisearch。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="res/preview_zh_dark.webp">
  <source media="(prefers-color-scheme: light)" srcset="res/preview_zh_light.webp">
  <img alt="Penria 桌面端预览" src="res/preview_zh_light.webp">
</picture>

## 特性

- **极简 SSR 阅读体验** — 服务端渲染 HTML，内置服务端全语言 Shiki 代码高亮（提供 5 套可选配色主题）、KaTeX 公式、自适应 Mermaid 图表、原生 `<dialog>` 灯箱、桌面端目录/侧栏与 `⌘K` / `Ctrl K` 全站搜索；`@tiptap/*` 与 `shiki` 严格隔离，绝不进入公开页客户端产物。
- **克制的动效与节庆氛围** — 基于原生 View Transitions 的公开页过渡与文章标题形变、明暗/跟随系统主题圆形扩散切换、中英双语界面（`zh-CN` / `en`），以及可选的公历/农历节庆氛围主题（圣诞、春节、端午、中秋），全程尊重系统减弱动态效果偏好。
- **专注的写作台** — 基于 Tiptap 的富文本 / Markdown 编辑体验，支持已发布文章独立草稿快照、定时发布、基于 Sharp 的媒体库管理、富内容块（音频、视频、附件、提示框、折叠块、标签页、多栏、表格、任务列表）与实时预览。
- **文章、随记与独立页面** — 支持多级分类、标签、归档、评论（含审核策略）与点赞的长文、轻量时光机随记、自定义独立页面，内置 RSS / Atom（最新 20 篇，可选摘要或全文输出）与 Sitemap。
- **可见性与安全** — 支持公开、仅链接可见、私密与密码保护文章；基于 Better Auth 提供 TOTP 两步验证、恢复码与 Passkey；默认启用 CSP Nonce、CSRF 校验、结构化站点分析/头部配置与可选 Cloudflare Turnstile 评论防护。
- **渐进式基础设施** — 单 `/data` 目录即可用内置 SQLite 与 MiniSearch 跑起来，也可通过 `/setup` 向导或环境变量无缝接入 PostgreSQL 与 Meilisearch。
- **自定义字体排版** — 默认采用零额外下载的系统字体栈，支持为正文与界面分别上传字体（`TTF`/`OTF`/`WOFF2`，内置 `cn-font-split` 自动分片并支持可变字体字重调节）、跨槽位复用，或直接填写手动 CSS `font-family`。

## 快速开始

### Docker Compose（推荐）

预构建的 `linux/amd64` 与 `linux/arm64` 双架构镜像同步发布至 Docker Hub（[`zhujhua/penria`](https://hub.docker.com/r/zhujhua/penria)）与 GHCR（`ghcr.io/zhujhua/penria`）：

```bash
docker compose -f docker/docker-compose.yml up -d
```

从数据卷读取一次性初始化口令：

```bash
docker compose -f docker/docker-compose.yml exec penria cat /data/.setup-token
```

浏览器打开 `http://localhost:3000/setup` 完成站点初始化与管理员创建。

### 本地开发

需要 **Node.js >= 24.15** 与 **pnpm 12**（`corepack enable`）：

```bash
pnpm install
pnpm dev
```

打开 `http://localhost:3000/setup`，输入 `data/.setup-token` 中的口令即可完成配置。

## 基础设施与配置

Penria 开箱零配置可用。如需接入外部服务或配置反向代理，可通过 `/setup` 向导、`data/penria.config.yaml` 或环境变量完成（环境变量优先级高于 YAML）：

| 环境变量                                       | 说明                                                                           | 默认值                          |
| ---------------------------------------------- | ------------------------------------------------------------------------------ | ------------------------------- |
| `PENRIA_BASE_URL`                              | 站点对外访问地址（如 `https://example.com`）                                   | `http://localhost:3000`         |
| `PENRIA_DATA_DIR`                              | 数据库、上传媒体、字体与配置持久化目录                                         | `./data`（Docker 中为 `/data`） |
| `PENRIA_TRUST_PROXY`                           | 是否信任反向代理传递的协议与客户端 IP 请求头                                   | `false`                         |
| `PENRIA_CLIENT_IP_HEADER`                      | 客户端 IP 请求头：`x-forwarded-for` / `cf-connecting-ip` / `x-real-ip`         | `x-forwarded-for`               |
| `PENRIA_DATABASE_URL`                          | PostgreSQL 连接串（自动切换为 PG 驱动；可选 `*_SSL_MODE` / `*_MIGRATION_URL`） | 内置 SQLite（`penria.db`）      |
| `PENRIA_SEARCH_URL`                            | Meilisearch 地址（配合 `PENRIA_SEARCH_API_KEY`）                               | 内置 MiniSearch                 |
| `PENRIA_AUTH_SECRET`                           | 固定签名/加密密钥（覆盖自动生成的 `.secret`）                                  | 自动生成 `.secret`              |
| `PENRIA_ADMIN_EMAIL` / `PENRIA_ADMIN_PASSWORD` | 空库启动时非交互创建初始管理员（跳过 `/setup`）                                | 未设置                          |

完整配置字段定义见 [`penria.config.schema.json`](./penria.config.schema.json)。

**PostgreSQL**：请给 Penria 单独建一个数据库。安装向导会拒绝非空且未安装 Penria 的数据库。从 SQLite 切换过来时，原有内容不会自动迁移。

**备份**：备份整个数据目录，包括上传文件、字体和 `.secret`。如果设置了 `PENRIA_AUTH_SECRET` 或 `auth.secret`，也要保存其值。丢失当前密钥会导致已开启的两步验证失效（若不慎丢失，可临时设置 `PENRIA_RESET_2FA=true` 重启一次以清除 2FA）。复制 `penria.db` 前先停止容器。使用 PostgreSQL 时，还要用 `pg_dump` 导出数据库。

同一个数据库和数据目录只运行一个 Penria 实例。

## 目录架构

单仓 Nuxt 4 全栈结构，保持严格单向依赖（`shared/` → `server/` 与 `app/`）：

```text
shared/   Zod 4 校验、共享 Wire DTO、Tiptap 与 Markdown 工具、i18n、纯函数主题/字体/节庆库
server/   Nitro v3 API/Feed 路由、安全中间件、Shiki/KaTeX 渲染管线、Drizzle 双驱动仓储与领域服务
app/      Nuxt 4 / Vue 3（Pinia + Tailwind CSS v4）公开阅读端、管理后台、Tiptap 写作台与 /setup 向导
tests/    静态与客户端产物架构边界守卫、真实 Nitro SSR 运行态集成测试
drizzle/  SQLite 与 PostgreSQL 数据库迁移
docker/   多阶段生产 Dockerfile 与 Compose 编排
```

### 常用开发命令

```bash
pnpm lint       # Biome 代码检查
pnpm typecheck  # 覆盖 Nuxt + server / shared / node / tests 全部 tsconfig
pnpm build      # 生产构建（输出至 .output/）
pnpm test       # Vitest 单元测试、仓储契约、产物边界守卫与真实 Nitro SSR 测试
```

请先执行 `pnpm build` 再运行 `pnpm test`，以确保产物边界守卫与真实 Nitro SSR 集成测试一并执行。配置 `PENRIA_TEST_POSTGRES_URL` 后还会运行 PostgreSQL 仓储契约测试。

## 开源协议

[MIT](./LICENSE)
