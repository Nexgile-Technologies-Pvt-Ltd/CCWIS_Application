# syntax=docker/dockerfile:1.7
# One image per Node service (api, worker, portal-api); APP picks which. Built from the repository
# root: docker build -f infra/images/node-service.Dockerfile --build-arg APP=api -t ccwis/api .
# docs/plans/aws-deployment-plan.md, phase 1. No secrets are baked in: configuration comes from the
# environment at run time (Kubernetes secrets fed from AWS Secrets Manager).

ARG NODE_IMAGE=node:22.22-bookworm-slim

FROM ${NODE_IMAGE} AS build
ARG APP
ENV CI=true PNPM_HOME=/pnpm PATH=/pnpm:$PATH
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate
WORKDIR /src
COPY . .
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --store-dir /pnpm/store
# Build the service and the workspace packages it depends on, then copy it out with production
# dependencies only (workspace packages included as built files).
RUN pnpm --filter "@ccwis/${APP}..." run build \
 && pnpm --filter "@ccwis/${APP}" deploy --prod /out

# Debian 13: its OpenSSL carries fixes the Debian 12 image does not yet (Trivy, 2026-10-23).
FROM gcr.io/distroless/nodejs22-debian13:nonroot
WORKDIR /app
COPY --from=build --chown=nonroot:nonroot /out ./
ENV NODE_ENV=production
USER nonroot
EXPOSE 3000
# The distroless entrypoint is node: run the service's compiled entry point.
CMD ["dist/main.js"]
