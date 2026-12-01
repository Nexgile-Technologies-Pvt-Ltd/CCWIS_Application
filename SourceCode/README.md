# CCWIS platform

A configurable Comprehensive Child Welfare Information System product for state, county and tribal
agencies. This repository holds the code only.

## Build

Prerequisites: Node 22.12+ (see `.nvmrc`), pnpm 9 (`corepack enable`), Docker.

```bash
pnpm install
pnpm build && pnpm lint && pnpm typecheck && pnpm test
cp .env.example .env        # then set local passwords in .env
pnpm dev:stack              # PostgreSQL, Keycloak, OpenSearch, S3 store, Redpanda
pnpm db:migrate
pnpm test:integration       # with DATABASE_URL from .env exported
```

Generated sources (`**/generated/**`, theme tokens, the Keycloak realm) are committed; they are
regenerated in the source repository. All data in every non-production environment is synthetic.
