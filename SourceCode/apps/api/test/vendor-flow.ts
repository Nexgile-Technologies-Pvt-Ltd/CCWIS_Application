import type request from 'supertest';
import { expect } from 'vitest';

type Api = () => ReturnType<typeof request>;
type As = (user: string) => Promise<{ Authorization: string }>;

/**
 * Increment 72: an active vendor with a statewide number, registered by the finance worker
 * (`finance`) and approved by the fiscal supervisor (`fiscal`). Synthetic tax id.
 */
export async function activeVendor(
  api: Api,
  as: As,
  legalName: string,
  tin: string,
  providerRefId?: string,
): Promise<string> {
  const v = (
    await api()
      .post('/api/v1/finance/vendors')
      .set(await as('finance'))
      .send({
        legalName,
        tinType: 'ein',
        tin,
        address: 'SYN 1 Main St, Demo County',
        ...(providerRefId ? { providerRefId } : {}),
      })
      .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(201))
  ).body;
  await api()
    .post(`/api/v1/finance/vendors/${v.id}/transitions/submit`)
    .set(await as('finance'))
    .expect(201);
  const [item] = (
    await api()
      .get('/api/v1/work/approvals')
      .set(await as('fiscal'))
      .expect(200)
  ).body.filter((a: { kind: string }) => a.kind === 'finance.vendor');
  await api()
    .post(`/api/v1/work/approvals/${item.id}/decide`)
    .set(await as('fiscal'))
    .set('If-Match', String(item.version))
    .send({ decision: 'approve' })
    .expect(201);
  await api()
    .post(`/api/v1/finance/vendors/${v.id}/vendor-number`)
    .set(await as('finance'))
    .send({ vendorNumber: `SYN-${tin.slice(-4)}` })
    .expect(201);
  return v.id as string;
}
