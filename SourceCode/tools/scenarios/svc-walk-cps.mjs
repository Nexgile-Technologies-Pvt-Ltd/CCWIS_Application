// LOCAL dev stack only. The CPS case completion steps of svc-walk.mjs (`cps <investigationId> do`):
// relationship, face-to-face contact, risk assessment, persons confirmed, findings, then the
// completion request and the supervisor's approval. Each step reports a refusal and carries on.
import { approve, get, inv, noteFields, post, userId } from './dev-stack.mjs';

async function step(name, work) {
  try {
    await work();
    console.log(`  ok   ${name}`);
  } catch (err) {
    console.log(`  FAIL ${name}: ${String(err.message).slice(0, 400)}`);
  }
}

export async function completeCps(id, report) {
  const c = await get('syn.caseworker', inv(id));
  const people = c.participants ?? [];
  const victim = people.find((p) => p.roles?.includes('alleged-victim'));
  const maltreator = people.find((p) => p.roles?.includes('alleged-maltreator'));
  console.log('\nsteps:');
  await step('relationship (maltreator is the parent of the victim)', () =>
    post('syn.caseworker', `${inv(id)}/relationships`, {
      personAId: maltreator.personId,
      personBId: victim.personId,
      type: 'parent',
    }),
  );
  await step('face-to-face contact (home visit) with everyone', () =>
    post('syn.caseworker', `${inv(id)}/contacts`, {
      type: 'home-visit',
      participantPersonIds: people.map((p) => p.personId),
      purposes: ['cps'],
      ...noteFields(new Date().toISOString(), [victim.personId]),
      narrative: 'SYN SCN home visit; everyone seen.',
    }),
  );
  await step('risk assessment sent', async () => {
    const r = await post('syn.caseworker', `${inv(id)}/assessments`, {
      type: 'risk',
      answers: { priorReports: 0, youngestChildAge: 8, riskLevel: 'low' },
    });
    if (r.status === 'submitted')
      await approve(['syn.supervisor', 'syn.director'], 'investigation.assessment', [r.id]);
  });
  for (const p of people)
    if (!p.confirmedAt)
      await step(`confirm ${p.person?.givenName ?? p.personId}`, () =>
        post('syn.caseworker', `${inv(id)}/participants/${p.personId}/confirm`),
      );
  for (const a of c.allegations ?? [])
    await step(`finding for allegation ${a.type}`, () =>
      post('syn.caseworker', `${inv(id)}/findings`, {
        allegationId: a.id,
        finding: 'indicated',
        rationale: 'SYN SCN: the child was left alone for two days.',
      }),
    );
  await report(id);
  await step('request completion', async () =>
    post('syn.caseworker', `${inv(id)}/transitions/request-completion`, {
      status: 'completed',
      recommendation: 'recommend-for-closure',
      supervisorId: await userId('syn.supervisor'),
    }),
  );
  await step('supervisor approves the completion', () =>
    approve(['syn.supervisor', 'syn.director'], 'investigation.completion', [id]),
  );
  await report(id);
}
