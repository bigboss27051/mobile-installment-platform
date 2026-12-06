# Build from repository root:
#   docker build -f apps/merchant-web/Dockerfile -t mip-merchant-web .
# CI may place apps/merchant-web/public/dpc/app.apk before build (*.apk is gitignored).
# syntax=docker/dockerfile:1

FROM node:20-bookworm-slim AS build
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
# Workspace package.json files required for frozen lockfile resolution
COPY backend/package.json backend/
COPY packages/shared-types/package.json packages/shared-types/
COPY apps/merchant-web/package.json apps/merchant-web/
RUN pnpm install --filter @mip/merchant-web... --frozen-lockfile
COPY apps/merchant-web apps/merchant-web
ARG VITE_API_ORIGIN=https://api-dev.mb-pay.net
ENV VITE_API_ORIGIN=$VITE_API_ORIGIN
RUN pnpm --filter @mip/merchant-web build

FROM nginx:1.27-alpine AS runner
COPY apps/merchant-web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/merchant-web/dist /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
