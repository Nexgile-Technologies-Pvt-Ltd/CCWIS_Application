import type request from 'supertest';
import { expect } from 'vitest';

type Api = () => ReturnType<typeof request>;
type As = (user: string) => Promise<Record<string, string>>;

/**
 * Increment 80 (Q22-3): MIFPA notice to the tribe within 24 hours of an assessment, by telephone and
 * by email or fax; it is sent once both are recorded, and not late when both are within the 24 hours.
 */
export async function mifpaEarlyNotice({
  api,
  as,
  childId,
  caseId,
}: {
  api: Api;
  as: As;
  childId: string;
  caseId: string;
}) {
  const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
  const open = async (body: object, status = 201) =>
    (
      await api()
        .post(`/api/v1/icwa/children/${childId}/early-notices`)
        .set(await as('caseworker'))
        .send({ caseId, ...body })
        .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(status))
    ).body;
  await open({ event: 'not-an-event', eventAt: ago(120) }, 422);
  await open({ event: 'assessment', eventAt: new Date(Date.now() + 3_600_000).toISOString() }, 422);
  const eventAt = ago(120);
  const [notice] = await open({ event: 'assessment', eventAt });
  expect(notice).toMatchObject({ event: 'assessment', status: 'due', tribe: expect.any(String) });
  expect(Date.parse(notice.dueAt) - Date.parse(eventAt)).toBe(24 * 3_600_000);

  // Each save returns the notice with its new version; the next save sends it as If-Match.
  let version = notice.version as number;
  const record = async (body: object, status = 200) => {
    const saved = (
      await api()
        .put(`/api/v1/icwa/early-notices/${notice.id}`)
        .set({ ...(await as('caseworker')), 'If-Match': String(version) })
        .send(body)
        .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(status))
    ).body;
    if (status === 200) version = saved.version;
    return saved;
  };
  expect(await record({ phoneAt: ago(60), phoneContact: 'SYN tribal ICWA designee' })).toMatchObject({
    status: 'due',
  });
  await record({ writtenAt: ago(30) }, 422);
  // Increment 132 (F4 phase 1): a stale If-Match is refused (the record above made it version 1).
  await api()
    .put(`/api/v1/icwa/early-notices/${notice.id}`)
    .set({ ...(await as('caseworker')), 'If-Match': '0' })
    .send({ writtenAt: ago(30), writtenMethod: 'email' })
    .expect(409);
  await record({ writtenAt: ago(180), writtenMethod: 'email' }, 422);
  expect(await record({ writtenAt: ago(30), writtenMethod: 'email' })).toMatchObject({
    status: 'sent',
    late: false,
  });
  await record({ phoneAt: ago(10) }, 422);
}
