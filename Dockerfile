# Devlogia as a container. See "Docker" in docs/DEPLOYMENT.md.
#
#   docker build --tag devlogia .                         the site
#   docker build --tag devlogia-migrate --target migrate . migrations and the first account
#
# Neither needs a database while building. Pages are rendered on the first visit.

# Alpine brings the OpenSSL libraries that Prisma needs. Another registry or a digest can go here.
ARG NODE_IMAGE=node:24-alpine

FROM ${NODE_IMAGE} AS dependencies
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 SENTRYCLI_SKIP_DOWNLOAD=1
RUN npm install --global pnpm@9.15.9
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc prisma.config.ts ./
COPY packages/sdk/package.json packages/sdk/
COPY prisma/schema.prisma prisma/
RUN --mount=type=cache,id=devlogia-pnpm,target=/pnpm-store pnpm install --frozen-lockfile --store-dir /pnpm-store

FROM dependencies AS migrate
ENV NODE_ENV=production
COPY prisma prisma
COPY scripts/database scripts/database
USER node
CMD ["node_modules/.bin/prisma", "migrate", "deploy"]

FROM dependencies AS build
# These become part of the scripts and of the image optimizer, so they are fixed here.
ARG NEXT_PUBLIC_GIT_SHA=unknown
ARG NEXT_PUBLIC_SENTRY_DSN
ARG NEXT_PUBLIC_SUPABASE_BUCKET
ARG SUPABASE_URL
ARG S3_PUBLIC_URL
ARG S3_ENDPOINT
ARG IMAGE_HOSTS
COPY . .
RUN BUILD_STANDALONE=1 pnpm build
# Next.js also copies sources that sit next to files it cannot trace. The server does not read them.
RUN cd .next/standalone && rm -rf src scripts prisma packages types pnpm-lock.yaml pnpm-workspace.yaml

FROM ${NODE_IMAGE} AS app
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3001 LOCAL_UPLOAD_DIR=/data/uploads
RUN mkdir -p /data/uploads && chown node:node /data/uploads
# The server keeps smaller versions of pictures next to its code, so it owns that folder.
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static .next/static
COPY --from=build --chown=node:node /app/public public
COPY --chown=node:node scripts/utils/run-job.mjs scripts/utils/
USER node
VOLUME /data/uploads
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --start-interval=2s \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT}/api/health`).then(({ ok }) => process.exit(ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "server.js"]
