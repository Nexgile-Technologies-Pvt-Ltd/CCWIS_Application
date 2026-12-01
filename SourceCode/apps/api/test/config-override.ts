import type request from 'supertest';
import { expect } from 'vitest';

type Api = () => ReturnType<typeof request>;
type As = (user: string) => Promise<Record<string, string>>;

/** Grants an administrator needs to change configuration through a change package. */
export const ADMIN_GRANTS: [string, 'read' | 'use'][] = [
  ['platform.session.read', 'read'],
  ['config.change-package.read', 'use'],
  ['config.change-package.author', 'use'],
  ['config.change-package.approve', 'use'],
  ['config.change-package.promote', 'use'],
  ['config.code-table.read', 'read'],
  // Q38-1 (increment 56): provider households, until the provider interface sends them.
  ['provider.household.use', 'use'],
];

/**
 * An agency's own version of a product-default decision table, made the way an administrator does
 * it: a change package drafted by one administrator, approved by another, then promoted.
 */
export async function overrideRule(
  api: Api,
  as: As,
  admins: readonly [string, string],
  table: { key: string; payload: object },
): Promise<void> {
  const [author, approver] = admins;
  const pkg = (
    await api()
      .post('/api/v1/config/change-packages')
      .set(await as(author))
      .send({ title: `SYN override ${table.key}` })
      .expect(201)
  ).body.id as string;
  let version = (
    await api()
      .post(`/api/v1/config/change-packages/${pkg}/versions`)
      .set(await as(author))
      .send({ type: 'rule', key: table.key, payload: table.payload })
      .expect(201)
  ).body.version as number;
  for (const [who, action] of [
    [author, 'submit'],
    [approver, 'approve'],
    [author, 'promote'],
  ] as const) {
    const res = await api()
      .post(`/api/v1/config/change-packages/${pkg}/transitions/${action}`)
      .set(await as(who))
      .set('If-Match', String(version))
      .send(action === 'approve' ? { note: 'SYN test override' } : {})
      .expect(201);
    version = res.body.version;
  }
  const done = await api()
    .get(`/api/v1/config/change-packages/${pkg}`)
    .set(await as(author))
    .expect(200);
  expect(done.body.status).toBe('promoted');
}
