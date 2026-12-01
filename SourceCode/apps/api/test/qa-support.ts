import request, { type Response } from 'supertest';
import { expect } from 'vitest';

/**
 * QA review test helpers (increment 163): answers for the CFSR-structured product instrument on a
 * case with no child in care (items 4–11 do not apply), and a review taken from assignment to
 * approval. Synthetic text only.
 */
export const CFSR_ANSWERS: Record<string, string> = {
  'item-1': 'strength',
  'item-2': 'strength',
  'item-3': 'needs-improvement',
  'item-3-rationale': 'SYN: the safety plan was not updated after the second report.',
  'item-12': 'strength',
  'item-13': 'strength',
  'item-14': 'strength',
  'item-15': 'strength',
  'item-16': 'not-applicable',
  'item-17': 'strength',
  'item-18': 'strength',
  findings: 'SYN: practice is mostly strong; risk reassessment lagged.',
};

export type QaCall = (
  method: 'get' | 'post' | 'put',
  path: string,
  user: string,
  options?: { body?: object; version?: number | string },
) => Promise<Response>;

/** A caller of `/api/v1/reporting/qa/<path>` as a named test user. */
export function qaCaller(
  server: () => Parameters<typeof request>[0],
  token: (user: string) => Promise<string>,
): QaCall {
  return async (method, path, user, options = {}) => {
    let r = request(server())
      [method](`/api/v1/reporting/qa/${path}`)
      .set('Authorization', `Bearer ${await token(user)}`);
    if (options.version !== undefined) r = r.set('If-Match', String(options.version));
    return options.body ? r.send(options.body) : r;
  };
}

export function expectStatus(r: { status: number; body: unknown }, expected: number): void {
  expect(r.status, JSON.stringify(r.body)).toBe(expected);
}

/** The review's current version. */
export async function reviewVersion(call: QaCall, id: string, user: string): Promise<number> {
  const r = await call('get', `reviews/${id}`, user);
  expectStatus(r, 200);
  return r.body.version as number;
}

/** Assigns, submits and approves a review: the lead assigns the reviewer, `approver` approves. */
export async function completeReview(
  call: QaCall,
  id: string,
  users: { lead: string; reviewer: string; reviewerId: string; approver: string },
  outcome = 'meets',
): Promise<void> {
  const step = async (user: string, path: string, body: object) =>
    expectStatus(
      await call('post', `reviews/${id}${path}`, user, {
        body,
        version: await reviewVersion(call, id, user),
      }),
      201,
    );
  await step(users.lead, '/assign', { reviewerId: users.reviewerId });
  await step(users.reviewer, '/submit', { answers: CFSR_ANSWERS, outcome });
  await step(users.approver, '/decision', { decision: 'approve' });
}
