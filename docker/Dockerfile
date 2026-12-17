FROM node:24.15-bookworm-slim AS builder
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@12.26.0 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile --ignore-scripts && pnpm rebuild esbuild koffi sharp
COPY . .
RUN pnpm exec nuxt prepare && pnpm build
RUN set -eu; \
  dir=.output/server/node_modules/koffi/build/koffi; \
  target="linux_$(node -p 'process.arch')"; \
  test -f "$dir/$target/koffi.node"; \
  find "$dir" -mindepth 1 -maxdepth 1 ! -name "$target" -exec rm -rf {} +; \
  (cd .output/server && node --input-type=module -e "import { createRequire } from 'node:module'; import { resolveBinPath } from 'cn-font-split/dist/load.mjs'; import { isMusl } from 'cn-font-split/dist/node/isMusl.mjs'; const koffi = createRequire(import.meta.url)('koffi'); koffi.load(resolveBinPath({ isMusl }));")

FROM node:24.15-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 PENRIA_DATA_DIR=/data PENRIA_MIGRATIONS_ROOT=/app/migrations
COPY --from=builder /app/.output ./.output
COPY --from=builder /app/drizzle ./migrations
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.NITRO_PORT || process.env.PORT || 3000}/api/health`).then(async r => process.exit(r.ok && (await r.json()).ok ? 0 : 1)).catch(() => process.exit(1))"]
CMD ["node", ".output/server/index.mjs"]
