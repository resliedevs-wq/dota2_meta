FROM node:24-slim
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/db/package.json packages/db/
COPY packages/infographic/package.json packages/infographic/
COPY apps/worker/package.json apps/worker/
RUN pnpm install --frozen-lockfile --filter "@dm/worker..."
COPY packages packages
COPY apps/worker apps/worker
USER node
# Apply DB migrations, then start the scheduler.
# (No pnpm at runtime: corepack would try to download it as the unprivileged user.)
CMD ["sh", "-c", "cd /app/packages/db && ./node_modules/.bin/tsx src/migrate.ts && cd /app/apps/worker && exec ./node_modules/.bin/tsx src/index.ts"]
