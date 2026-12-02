# Production-oriented API image. Does not claim a live deployment by itself.
FROM node:22-bookworm-slim AS deps
RUN apt-get update -y && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
# devDependencies (prisma CLI, @nestjs/cli) required for image build only
ENV NODE_ENV=development
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci

FROM deps AS build
COPY . .
RUN npm run prisma:generate && npm run build \
  && test -f dist/main.js \
  && test ! -e dist/src/main.js

FROM node:22-bookworm-slim AS runner
RUN apt-get update -y && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/assets ./assets
COPY --from=build /app/scripts/seed-super-admin.cjs ./scripts/seed-super-admin.cjs
COPY package.json package-lock.json ./
EXPOSE 3000
CMD ["node", "dist/main.js"]
