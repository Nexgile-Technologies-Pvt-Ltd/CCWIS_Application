import { InvalidTransitionError } from '@ccwis/contracts';
import { caseAssessment } from '@ccwis/db';
import type { FormResponse } from '@ccwis/engine-forms';
import { and, eq, inArray } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { UserDirectory } from '../../authz/authz.api.js';
import type { PersonDirectory, PersonEligibilityReader } from '../../person/person.api.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';
import { members, type ServiceCaseRow } from './casework.store.js';

/**
 * Increment 174 (CJAMS SEN document "Plan of Safe Care"; regression suite "Risk of Harm" r42-71):
 * when a plan can start, and what the plan's read-only fields are filled with (the server's, never
 * the browser's), from `casework.safe-care-settings`.
 */
async function setting(tx: Tx, defs: DefinitionReader, key: string): Promise<unknown> {
  return (await defs.decide(tx, 'casework.safe-care-settings', { setting: key }).catch(() => null))
    ?.outputs[0]?.['value'];
}

/** "A POSC can only be initiated after a SEN child has been added to the case and a PADS assessment has been completed." */
export async function assertCanStartPlan(
  tx: Tx,
  deps: { defs: DefinitionReader; persons: PersonDirectory },
  caseId: string,
  childPersonId: string,
): Promise<void> {
  if ((await setting(tx, deps.defs, 'require-sen-child')) !== false) {
    const sen = await deps.persons.senStatus(tx, [childPersonId]);
    if (!sen.has(childPersonId))
      throw new InvalidTransitionError(
        'A Plan of Safe Care is for a substance-exposed newborn: flag the child in the person profile first.',
      );
  }
  const template = String((await setting(tx, deps.defs, 'pads-template')) ?? '');
  if (!template) return;
  const statuses = String((await setting(tx, deps.defs, 'pads-statuses')) ?? 'approved')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const [pads] = await tx.db
    .select({ id: caseAssessment.id })
    .from(caseAssessment)
    .where(
      and(
        eq(caseAssessment.caseId, caseId),
        eq(caseAssessment.template, template),
        inArray(caseAssessment.status, statuses),
      ),
    )
    .limit(1);
  if (!pads)
    throw new InvalidTransitionError(
      'Complete the Caregiver Substance Use Screening on the Assessments tab (approved by the supervisor) before the Plan of Safe Care.',
    );
}

/**
 * The plan's prefilled values and rows: today, the family worker, unit and (increment 183, SEN-30)
 * e-mail from the user directory, each SEN newborn with (increment 183) the current address on the
 * person record. The directory holds no phone number, so the phone stays for the worker to type.
 */
export async function planContext(
  tx: Tx,
  deps: { persons: PersonDirectory; users: UserDirectory; addresses: PersonEligibilityReader },
  row: Pick<ServiceCaseRow, 'id' | 'familyWorkerId'>,
  today: string,
) {
  const worker = row.familyWorkerId
    ? (await deps.users.profiles(tx, [row.familyWorkerId]))[row.familyWorkerId]
    : null;
  const children = (await members(tx, row.id)).filter((m) => m.roles.includes('child'));
  const sen = await deps.persons.senStatus(
    tx,
    children.map((c) => c.personId),
  );
  const people = await deps.persons.summaries(
    tx,
    children.filter((c) => sen.has(c.personId)).map((c) => c.personId),
  );
  const addresses = new Map(
    (
      await deps.addresses.eligibilityFacts(
        tx,
        people.map((p) => p.id),
      )
    ).map((f) => [f.id, f.address ?? '']),
  );
  return {
    values: {
      today,
      'posc.workerName': worker?.name ?? '',
      'posc.workerUnit': worker?.unit ?? '',
      'posc.workerEmail': worker?.email ?? '',
    },
    rows: {
      'posc.newborns': people.map((p) => ({
        name: [p.givenName, p.familyName].filter(Boolean).join(' '),
        birthDate: p.birthDate,
        address: addresses.get(p.id) ?? '',
      })),
    },
    caseMembers: (await members(tx, row.id)).map((m) => m.personId),
  };
}

/** The answers with the read-only Section I values set from the case (today, the worker, the unit). */
export function withPlanValues(
  answers: FormResponse,
  values: Readonly<Record<string, string>>,
): FormResponse {
  return {
    ...answers,
    planDate: values['today'] ?? null,
    workerName: values['posc.workerName'] || null,
    workerUnit: values['posc.workerUnit'] || null,
  };
}
