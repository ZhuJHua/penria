FROM node:24.15-alpine3.23 AS builder
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@12.31.0 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/ui/package.json ./packages/ui/
RUN pnpm install --frozen-lockfile --ignore-scripts && pnpm rebuild esbuild sharp
COPY . .
RUN pnpm exec nuxt prepare && pnpm build
RUN set -eu; \
  rm -rf \
    .output/server/node_modules/@shikijs/themes \
    .output/server/node_modules/@shikijs/engine-oniguruma \
    .output/server/node_modules/shiki/dist/langs \
    .output/server/node_modules/shiki/dist/themes \
    .output/server/node_modules/shiki/dist/onig.wasm \
    .output/server/node_modules/sharp/src; \
  find .output/server/node_modules -type f \( -name '*.d.ts' -o -name '*.d.mts' -o -name '*.d.cts' -o -name '*.map' \) -delete; \
  (cd .output/server && node --input-type=module -e "import sharp from 'sharp'; import { createCssVariablesTheme, createHighlighterCore } from 'shiki/core'; import { createJavaScriptRegexEngine } from 'shiki/engine/javascript'; import { bundledLanguages } from 'shiki/langs'; await sharp({ create: { width: 2, height: 2, channels: 3, background: '#fff' } }).webp().toBuffer(); const h = await createHighlighterCore({ themes: [createCssVariablesTheme({ name: 't', variablePrefix: '--shiki-' })], langs: [(await bundledLanguages.ts()).default], engine: createJavaScriptRegexEngine({ forgiving: true }) }); if (!h.codeToHtml('const x = 1;', { lang: 'ts', theme: 't' }).includes('--shiki-')) throw new Error('shiki smoke failed');")

# Keep in step with the builder's Alpine release for libstdc++ ABI parity while omitting npm/yarn/corepack.
FROM alpine:3.23 AS runner
WORKDIR /app
RUN apk add --no-cache libstdc++ \
  && addgroup -g 1000 node \
  && adduser -u 1000 -G node -s /bin/sh -D node \
  && mkdir -p /data \
  && chown node:node /data
COPY --from=builder /usr/local/bin/node /usr/local/bin/node
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 PENRIA_DATA_DIR=/data PENRIA_MIGRATIONS_ROOT=/app/migrations
COPY --from=builder /app/.output ./.output
COPY --from=builder /app/drizzle ./migrations
USER node
VOLUME ["/data"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.NITRO_PORT || process.env.PORT || 3000}/api/health`).then(async r => process.exit(r.ok && (await r.json()).ok ? 0 : 1)).catch(() => process.exit(1))"]
CMD ["node", ".output/server/index.mjs"]
