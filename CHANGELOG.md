# Changelog

All notable changes to Penria are documented in this file.

## [0.4.2] - 2026-12-29

### Performance

- **ui**: Replace view transitions with lightweight native motion ([#26](https://github.com/ZhuJHua/penria/pull/26))

### Refactor

- **fonts**: [**breaking**] Remove custom font uploads and slim Docker image on Alpine ([#27](https://github.com/ZhuJHua/penria/pull/27))

### Upgrade Notes

- **Custom font uploads removed ([#27](https://github.com/ZhuJHua/penria/pull/27))**: Server-side font file uploads and `cn-font-split` subsetting have been removed while manual CSS `font-family` configuration is preserved. Previously uploaded font slots fall back automatically to system defaults on read (no database migration needed), and any existing `/data/fonts` directory is harmlessly ignored and can be deleted manually.
- **Alpine Docker runtime ([#27](https://github.com/ZhuJHua/penria/pull/27))**: The production image now runs on `alpine:3.23` (`musl`, omitting `npm`/`yarn`/`corepack`), reducing compressed image size by ~29%.

## [0.4.1] - 2026-12-28

### Performance

- **public**: Open articles faster and slim the public bundle ([#24](https://github.com/ZhuJHua/penria/pull/24))

## [0.4.0] - 2026-12-28

### Bug Fixes

- **ui**: Remove duplicate nested category leaf indentation and tighten compact sidebar row height
- **ui**: Release `morphingPostSlug` when reduced motion or UA swipe-back skips View Transitions

### Refactor

- **core**: Remove Redis and simplify server internals ([#21](https://github.com/ZhuJHua/penria/pull/21))

### Styling

- **ui**: Add public page transitions and refine reading motion ([#22](https://github.com/ZhuJHua/penria/pull/22))
- **ui**: Widen public reading stream and admin workspace containers ([#19](https://github.com/ZhuJHua/penria/pull/19))

### Miscellaneous

- **deps**: Upgrade dependencies and migrate to `@lucide/vue` ([#20](https://github.com/ZhuJHua/penria/pull/20))

### Upgrade Notes

- **Redis removed ([#21](https://github.com/ZhuJHua/penria/pull/21))**: Existing `cache` YAML sections and `PENRIA_CACHE_*` / `PENRIA_REDIS_KEY_PREFIX` env vars are ignored with a one-time startup notice so legacy configs still boot. Sessions stored in Redis are not migrated (sign in again; unexpired database sessions created before Redis was enabled become usable again—revoke them once more if previously revoked while on Redis).
- **Feeds ([#21](https://github.com/ZhuJHua/penria/pull/21))**: RSS and Atom feeds now return the latest 20 posts in chronological order (pinned posts no longer come first; the sitemap still lists all posts).

## [0.3.1] - 2026-12-25

### Performance

- **public**: Optimize public bundle size, prefetching, SSR payload, and seasonal motif rendering ([#17](https://github.com/ZhuJHua/penria/pull/17))
## [0.3.0] - 2026-12-25

### Features

- **public**: Add extensible seasonal motif theme system ([#13](https://github.com/ZhuJHua/penria/pull/13))

### Bug Fixes

- **settings**: Strip retired keys on read and drop unused motif ref ([#15](https://github.com/ZhuJHua/penria/pull/15))
- **ui**: Unify elevation z-index tokens and teleport floating menus ([#14](https://github.com/ZhuJHua/penria/pull/14))
- **routing**: Enforce full-document navigation across auth and security zones ([#12](https://github.com/ZhuJHua/penria/pull/12))

### Refactor

- **state**: Migrate state management to Pinia and simplify site caption ([#11](https://github.com/ZhuJHua/penria/pull/11))
## [0.2.1] - 2026-12-17

### Features

- **admin**: Admin workspace, setup wizard, and Tiptap editor UX polish ([#9](https://github.com/ZhuJHua/penria/pull/9))
- **public**: Mobile drawer, desktop reading rail, sidebar layout, and public UX polish ([#8](https://github.com/ZhuJHua/penria/pull/8))
- **ui**: Design tokens, floating popovers, scrollbars, and UI primitive polish ([#7](https://github.com/ZhuJHua/penria/pull/7))
- **fonts**: Default system font stack, cross-slot reuse, and manual CSS font families ([#6](https://github.com/ZhuJHua/penria/pull/6))

### Bug Fixes

- Runtime stability, CSP-safe Zod, and Docker/Nuxt build fixes ([#5](https://github.com/ZhuJHua/penria/pull/5))

### CI

- Fix release workflow and add PR CI checks ([#4](https://github.com/ZhuJHua/penria/pull/4))
## [0.2.0] - 2026-12-16

### Features

- B1 sidebar layout, code highlight themes, structured analytics, and SSR optimizations

### Documentation

- Keep moodiary header style only and restore Penria README body
- Embed Penria light/dark logo in socialify banners
- Adopt socialify light/dark banners and minimalist bilingual README style
- Redesign English README, add Chinese README.zh.md, and use tag name as Release title
## [0.1.0] - 2026-12-16

### Features

- **ui**: Migrate to Tailwind CSS v4, adaptive diagrams, lightbox, and responsive layouts
- **renderer**: Lazy-load all Shiki bundled languages and expand editor list
- **ui**: Implement Vue 3 Admin Dashboard, Settings, Auth, and Setup Wizard
- **web**: Implement Nuxt 4 public reader UI
- **editor**: Implement Tiptap Vue 3 editor and post/page workspaces
- **nuxt**: Collapse monorepo to single-repo Nuxt 4 + Nitro v3 foundation and server layer
- **editor,web**: Add rich content blocks (audio, video, details, tabs, columns) ([#2](https://github.com/ZhuJHua/penria/pull/2))
- Initial release of Penria

### Bug Fixes

- **web**: Load KaTeX stylesheet via Vite dynamic CSS chunk on math pages
- **ui**: Deduplicate SSR site fetch, preserve moments draft on 401, and polish editor/field UI
- **nuxt**: Resolve SSR context, SPA navigation guards, Nitro error headers, and hydration findings
- **web**: Harden HTTP Cache-Control headers for full-site CDN deployments ([#1](https://github.com/ZhuJHua/penria/pull/1))

### Refactor

- **arch**: Harden infra/runtime, unify shared contracts, decompose monoliths, and add boundary & SSR guards
- **core**: Remove unused API keys and legacy Moodiary sync schema
- **security**: Enforce intrinsic security invariants across access, streaming, SSRF, and schemas ([#3](https://github.com/ZhuJHua/penria/pull/3))

### Documentation

- Update README for single-repo Nuxt 4 + Nitro v3 layout

### Miscellaneous

- **docker**: Prune foreign koffi prebuilds and publish single version tag
- Upgrade TypeScript to 6.0.3
