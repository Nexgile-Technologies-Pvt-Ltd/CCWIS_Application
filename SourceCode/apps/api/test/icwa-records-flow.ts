import type request from 'supertest';
import { expect } from 'vitest';

type Api = () => ReturnType<typeof request>;
type As = (user: string) => Promise<Record<string, string>>;

/**
 * Increment 79 (Q22-1), after a transfer to tribal court was recorded: the records request it opened
 * is approved by the case supervisor and shared by the worker; the tribe's own request for the
 * placement record is due within 14 days (25 CFR 23.141).
 */
export async function shareRecordsWithTribe({
  api,
  as,
  approve,
  childId,
  caseId,
  today,
}: {
  api: Api;
  as: As;
  approve: (who: string, kind: string) => Promise<void>;
  childId: string;
  caseId: string;
  today: string;
}) {
  const list = async () =>
    (
      await api()
        .get(`/api/v1/icwa/children/${childId}/disclosures`)
        .set(await as('caseworker'))
        .expect(200)
    ).body as { id: string; kind: string; status: string; dueOn: string | null; transferId: string | null }[];
  const post = async (path: string, body: object, status = 201) =>
    (
      await api()
        .post(`/api/v1/icwa/${path}`)
        .set(await as('caseworker'))
        .send(body)
        .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(status))
    ).body;

  const [opened] = await list();
  expect(opened).toMatchObject({ kind: 'transfer', status: 'requested', transferId: expect.any(String) });
  await post(`disclosures/${opened!.id}/release`, { method: 'secure-portal', disclosedOn: today }, 422);
  expect(await post(`disclosures/${opened!.id}/submit`, {})).toMatchObject({ status: 'submitted' });
  await approve('supervisor', 'icwa.tribal-disclosure');
  await post(`disclosures/${opened!.id}/release`, { method: 'carrier-pigeon', disclosedOn: today }, 422);
  expect(
    await post(`disclosures/${opened!.id}/release`, { method: 'secure-portal', disclosedOn: today }),
  ).toMatchObject({ status: 'disclosed', method: 'secure-portal' });
  await post(`disclosures/${opened!.id}/release`, { method: 'secure-portal', disclosedOn: today }, 422);

  // The tribe asks for the placement record: due 14 days after the request.
  const request = { caseId, tribe: 'syn-tribe-a', kind: 'placement-record', requestedOn: today };
  await post(`children/${childId}/disclosures`, { ...request, contents: ['not-a-record'] }, 422);
  const placement = await post(`children/${childId}/disclosures`, { ...request, contents: ['placements'] });
  const due = new Date(Date.parse(`${today}T00:00:00Z`) + 14 * 86_400_000).toISOString().slice(0, 10);
  expect(placement).toMatchObject({ status: 'requested', dueOn: due });
}
