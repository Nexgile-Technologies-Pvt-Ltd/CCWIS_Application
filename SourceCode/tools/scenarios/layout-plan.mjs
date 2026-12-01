// LOCAL dev stack only. Fills a service case's plan for layout testing (stays a draft, so every
// form stays editable): one goal, two objectives, three actions, long text and several people.
//   node tools/scenarios/layout-plan.mjs <serviceCaseId>
import { dateAgo, db, get, post } from './dev-stack.mjs';

const caseId = process.argv[2];
const c = await get('syn.caseworker', `/casework/cases/${caseId}`);
const people = (c.members ?? []).map((m) => m.personId);
const plan =
  c.plan && c.plan.status === 'draft'
    ? c.plan
    : await post('syn.caseworker', `/casework/cases/${caseId}/plans`, {
        name: 'SYN SCN Family Service Plan with a deliberately long name to test wrapping in the details row',
        startOn: dateAgo(1),
        endOn: dateAgo(-180),
        beneficiaryPersonIds: people,
      });
const add = async (body) => (await post('syn.caseworker', `/casework/plans/${plan.id}/items`, body)).id;
const LONG =
  'SYN SCN: a deliberately long description that runs over several lines so the layout can be checked ' +
  'with wrapped text in the row, including the status and actions beside it, on desktop and phone widths.';
// Items already there from an earlier run are reused (no duplicates).
const items = (await get('syn.caseworker', `/casework/cases/${caseId}`)).plan?.items ?? [];
const find = (kind, text) => items.find((i) => i.kind === kind && i.text === text)?.id;
const goal =
  find('goal', 'SYN SCN: the child stays safely at home') ??
  (await add({
    kind: 'goal',
    code: 'safely-at-home',
    status: 'in-progress',
    text: 'SYN SCN: the child stays safely at home',
  }));
const o1 =
  find('objective', LONG) ??
  (await add({ kind: 'objective', parentId: goal, status: 'in-progress', text: LONG }));
const o2 =
  find('objective', 'SYN SCN: daily supervision arranged') ??
  (await add({
    kind: 'objective',
    parentId: goal,
    status: 'in-progress',
    text: 'SYN SCN: daily supervision arranged',
  }));
const action = (parentId, text, who) =>
  add({
    kind: 'action',
    parentId,
    status: 'in-progress',
    text,
    responsible: 'Caseworker',
    beneficiaryPersonIds: who,
    responsiblePersonId: people.at(-1),
    startOn: dateAgo(1),
    endOn: dateAgo(-90),
  });
await action(
  o1,
  'SYN SCN: referral to in-home parenting support with weekly sessions and a progress review',
  people,
);
await action(o1, 'SYN SCN: relative caregiver check-in', [people[0]]);
await action(o2, 'SYN SCN: childcare assistance application', people);
console.log('plan', plan.id, 'filled for', c.caseNumber ?? caseId);
await db.end();
