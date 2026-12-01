import { bootstrapApplication } from '@angular/platform-browser';
import { environment } from './environments/environment';

/**
 * A deployed build reads its identity provider and API base from `config.json`, written when the
 * container starts, so one image serves every environment (docs/plans/aws-deployment-plan.md,
 * phase 1). The dev server and the e2e build have no such file and keep their built-in values. The
 * app is imported only afterwards: its providers read `environment` when they are created.
 */
async function start(): Promise<void> {
  try {
    const res = await fetch('config.json', { cache: 'no-store' });
    if (res.ok && res.headers.get('content-type')?.includes('json'))
      Object.assign(environment, (await res.json()) as Partial<typeof environment>);
  } catch {
    // No runtime configuration: keep the build's values.
  }
  const [{ AppComponent }, { appConfig }] = await Promise.all([
    import('./app/app.component'),
    import('./app/app.config'),
  ]);
  await bootstrapApplication(AppComponent, appConfig);
}

start().catch((err: unknown) => {
  // why: bootstrap failure happens before the logging service exists.
  // eslint-disable-next-line no-console
  console.error(err);
});
