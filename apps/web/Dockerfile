FROM node:22-alpine AS base
RUN corepack enable && corepack prepare pnpm@12.21.0 --activate
WORKDIR /app

ARG NEXT_PUBLIC_API_BASE_URL=http://localhost:4000/api/v1
ENV NEXT_PUBLIC_API_BASE_URL=$NEXT_PUBLIC_API_BASE_URL

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile --filter @openreview/shared --filter @openreview/web

COPY packages/shared packages/shared
COPY apps/web apps/web
RUN pnpm --filter @openreview/shared build && pnpm --filter @openreview/web build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3001
RUN addgroup -S openreview && adduser -S openreview -G openreview

COPY --from=base /app/node_modules ./node_modules
COPY --from=base /app/packages/shared ./packages/shared
COPY --from=base /app/apps/web ./apps/web

USER openreview
EXPOSE 3001
CMD ["./apps/web/node_modules/.bin/next", "start", "apps/web", "-p", "3001"]
