// Module boundary rules (engineering-standard §1 "Boundaries (MUST)").
// Extended as domain modules land in apps/api/src/modules/<module>/.
/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      severity: 'error',
      comment: 'No circular imports (§3).',
      from: {},
      to: { circular: true },
    },
    {
      name: 'engines-are-pure',
      severity: 'error',
      comment: 'packages/engine-* are pure TypeScript: no NestJS, no database, no Angular (§2).',
      from: { path: '^packages/engine-' },
      to: { path: '(@nestjs|@angular|drizzle-orm|pg)' },
    },
    {
      name: 'packages-do-not-import-apps',
      severity: 'error',
      from: { path: '^packages/' },
      to: { path: '^apps/' },
    },
    {
      name: 'module-imports-only-public-contract',
      severity: 'error',
      comment:
        'A domain module may import another module only through its public contract <module>.api.ts (§1); <module>.module.ts may be imported for dependency-injection wiring only.',
      from: { path: '^apps/api/src/modules/([^/]+)/' },
      to: {
        path: '^apps/api/src/modules/([^/]+)/',
        pathNot: [
          '^apps/api/src/modules/$1/',
          '^apps/api/src/modules/[^/]+/[^/]+\\.api\\.ts$',
          '^apps/api/src/modules/[^/]+/[^/]+\\.module\\.ts$',
        ],
      },
    },
    {
      name: 'web-does-not-import-server',
      severity: 'error',
      from: { path: '^apps/(web|portal)/' },
      to: { path: '^apps/(api|worker|portal-api)/' },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '(dist|node_modules|\\.angular|generated)/' },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.base.json' },
  },
};
