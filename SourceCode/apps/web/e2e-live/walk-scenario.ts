import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/**
 * Increments 286 and 287: the records the guardianship and adoption videos take as given (a child
 * removed and placed months ago) are built by tools/seed-scenarios-dev.mjs through the running API
 * (`gap-walk`, `adoption-walk`), under the run's own letters so each run has fresh synthetic people
 * and homes. LIVE_API_URL is the API the scenario calls (default http://localhost:3000).
 */
const ROOT = fileURLToPath(new URL('../../../', import.meta.url));

export function walkScenario<T>(name: 'gap-walk' | 'adoption-walk', suffix: string): T {
  const out = execFileSync(process.execPath, ['tools/seed-scenarios-dev.mjs', name], {
    cwd: ROOT,
    encoding: 'utf8',
    env: {
      ...process.env,
      SCN_SUFFIX: suffix,
      SCN_API_URL: process.env['LIVE_API_URL'] ?? 'http://localhost:3000',
      MSYS_NO_PATHCONV: '1',
    },
    timeout: 300_000,
  });
  const marker = `== ${name} ==`;
  return JSON.parse(out.slice(out.indexOf(marker) + marker.length)) as T;
}

export interface WalkHome {
  readonly id: string;
  readonly name: string;
  readonly externalId: string;
  readonly caregivers: readonly [string, string];
}

export interface WalkChild {
  readonly suffix: string;
  readonly caseId: string;
  readonly caseNumber: string;
  readonly child: string;
  readonly childName: string;
  readonly birthDate: string;
  readonly parent: string;
  readonly parentName: string;
  readonly removal: string;
  readonly removedOn: string;
}
