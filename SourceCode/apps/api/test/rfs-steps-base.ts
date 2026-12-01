import type request from 'supertest';
import { expect } from 'vitest';
import type { SyntheticUser, TestTenant } from './support.js';

/** Expect a status and show the body when it differs. */
export const ok = (expected: number) => (r: { status: number; body: unknown }) =>
  expect(r.status, JSON.stringify(r.body)).toBe(expected);

export interface RfsSteps {
  readonly t: TestTenant & { users: Record<string, SyntheticUser> };
  readonly s: Record<string, string>;
  readonly caseUrl: string;
  readonly api: () => ReturnType<typeof request>;
  readonly as: (u: string) => Promise<{ Authorization: string }>;
  readonly approve: (kind: string) => Promise<{ status: number }>;
  // why: the case view is the API's JSON; the steps read a few fields from it.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly caseView: (who: string) => Promise<any>;
}
