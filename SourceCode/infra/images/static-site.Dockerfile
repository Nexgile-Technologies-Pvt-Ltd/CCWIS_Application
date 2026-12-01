# syntax=docker/dockerfile:1.7
# The Angular front ends (web, portal) served by unprivileged nginx (GovCloud has no CloudFront;
# docs/plans/aws-deployment-plan.md §3). SITE picks which. Built from the repository root:
# docker build -f infra/images/static-site.Dockerfile --build-arg SITE=web -t ccwis/web .
# config.json (the identity provider and API base) is written from the environment when the
# container starts, so the same image serves every environment.

ARG NODE_IMAGE=node:22.22-bookworm-slim

FROM ${NODE_IMAGE} AS build
ARG SITE
ENV CI=true PNPM_HOME=/pnpm PATH=/pnpm:$PATH
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate
WORKDIR /src
COPY . .
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --store-dir /pnpm/store
RUN pnpm --filter "@ccwis/${SITE}..." run build \
 && mkdir -p /out && cp -r "apps/${SITE}/dist/browser/." /out/

FROM nginxinc/nginx-unprivileged:1.29-alpine
COPY infra/images/nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY infra/images/nginx/15-ccwis-config.envsh /docker-entrypoint.d/15-ccwis-config.envsh
COPY --from=build /out /usr/share/nginx/html
USER root
# Security fixes released since the base image was built (high and critical block the pipeline).
RUN apk upgrade --no-cache && chmod 0755 /docker-entrypoint.d/15-ccwis-config.envsh
USER 101
EXPOSE 8080
