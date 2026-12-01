import { ForbiddenError, InvalidTransitionError, ValidationError } from '@ccwis/contracts';
import { assistanceDetermination } from '@ccwis/db';
import { type FormResponse, validateResponse } from '@ccwis/engine-forms';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { ASSISTANCE_FORMS, ASSISTANCE_RECORD, ASSISTANCE_TABLES } from '../eligibility.api.js';
import { IveAssistanceDisplay } from './ive-assistance-display.js';
import { IveAssistanceService } from './ive-assistance.service.js';
import { formOptions, type Signed, signatureProblems } from './ive-settings.js';

export interface SendInput extends Signed {
  readonly program: 'adoption' | 'guardianship';
  readonly caseId: string;
  readonly childPersonId: string;
  readonly aca?: FormResponse | undefined;
}

const iso = (n: number) => {
  const s = String(n);
  return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
};
const RESUBMITTABLE = ['to-be-assigned', 'in-progress', 'returned'];

/**
 * The case worker sends the Applicable Child Assessment (mapping rows 331–378, S3 Adoption r72) or
 * the guardianship assistance request (increment 171; moved here in increment 183). Increment 183
 * (re-walk IVE-AA-10): the ACA is refused without the case worker's signature and date when
 * `ive.settings` signatures are required; sending again while the assessment is not yet with the
 * IV-E supervisor is the "Resubmission of Request" (rows 375–378), signed and dated in its own block.
 */
@Injectable()
export class IveAcaSender {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly service: IveAssistanceService,
    private readonly display: IveAssistanceDisplay,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
  ) {}

  private async assertFamilyWorker(tx: Tx, actor: ActorContext, caseId: string, childPersonId: string) {
    const ctx = await this.cases.context(tx, caseId);
    if (ctx.familyWorkerId !== actor.userId)
      throw new ForbiddenError('Only the case’s family worker sends this to the IV-E supervisor.');
    if (!ctx.members.some((m) => m.personId === childPersonId))
      throw new ValidationError('The child is not on this case.', [
        { field: 'childPersonId', code: 'INVALID', message: 'Not on the case' },
      ]);
  }

  private existing(tx: Tx, input: Pick<SendInput, 'caseId' | 'childPersonId'>) {
    return tx.db
      .select()
      .from(assistanceDetermination)
      .where(
        and(
          eq(assistanceDetermination.caseId, input.caseId),
          eq(assistanceDetermination.childPersonId, input.childPersonId),
          eq(assistanceDetermination.program, 'adoption'),
          eq(assistanceDetermination.kind, 'aca'),
        ),
      )
      .then((r) => r[0] ?? null);
  }

  /**
   * What the send page shows before the case worker completes the assessment: the child's birth
   * date (auto), the age phase-in by federal fiscal year (`ive.applicable-child-age`), the recorded
   * TPR ("Can the child be returned" is No once TPR is granted), the case worker and an earlier send.
   */
  context(actor: ActorContext, caseId: string, childPersonId: string) {
    return this.uow.run(actor, async (tx) => {
      await this.assertFamilyWorker(tx, actor, caseId, childPersonId);
      const [child] = await this.persons.summaries(tx, [childPersonId]);
      const table = await this.defs.rule(tx, ASSISTANCE_TABLES.applicableAge);
      const ageTable = table.rules.flatMap((r) => {
        const between = (r.when[0] as { between?: [number, number] } | undefined)?.between;
        const minAge = Number(r.then['minAge'] ?? -1);
        return between && minAge >= 0 ? [{ from: iso(between[0]), to: iso(between[1]), minAge }] : [];
      });
      const prior = await this.existing(tx, { caseId, childPersonId });
      const names = await this.users.names(tx, [actor.userId]);
      return {
        child: child
          ? {
              name: `${child.givenName} ${child.familyName}`,
              personNumber: child.personNumber,
              birthDate: child.birthDate,
            }
          : null,
        caseworkerName: names[actor.userId] ?? '',
        ageTable,
        tprOn: await this.display.tprOn(tx, childPersonId),
        prior: prior
          ? {
              id: prior.id,
              status: prior.status,
              aca: prior.acaResponseId ? (await this.responses.get(tx, prior.acaResponseId)).answers : null,
              resubmittable: RESUBMITTABLE.includes(prior.status),
            }
          : null,
      };
    });
  }

  send(actor: ActorContext, input: SendInput) {
    return this.uow.run(actor, async (tx) => {
      await this.assertFamilyWorker(tx, actor, input.caseId, input.childPersonId);
      if (input.program !== 'adoption') {
        const row = await this.service.insert(tx, {
          caseId: input.caseId,
          childPersonId: input.childPersonId,
          program: input.program,
          kind: 'initial',
          caseworkerSignature: input.signature ?? null,
          caseworkerSignedOn: input.signedOn ?? null,
        });
        if (!row) throw new InvalidTransitionError('It was already sent to the IV-E supervisor.');
        return row;
      }
      const prior = await this.existing(tx, input);
      if (prior && !RESUBMITTABLE.includes(prior.status))
        throw new InvalidTransitionError(
          prior.status === 'approved'
            ? 'The IV-E supervisor has already approved this assessment; it cannot be resubmitted.'
            : 'The assessment is waiting for the IV-E supervisor; it cannot be resubmitted now.',
        );
      const acaResponseId = await this.saveAca(tx, input);
      if (!prior) {
        const row = await this.service.insert(tx, {
          caseId: input.caseId,
          childPersonId: input.childPersonId,
          program: 'adoption',
          kind: 'aca',
          acaResponseId,
          caseworkerSignature: input.signature ?? null,
          caseworkerSignedOn: input.signedOn ?? null,
        });
        if (!row) throw new InvalidTransitionError('It was already sent to the IV-E supervisor.');
        return row;
      }
      const updated = await this.service.save(tx, prior, {
        acaResponseId,
        resubmittedBy: actor.userId,
        resubmissionSignature: input.signature ?? null,
        resubmissionSignedOn: input.signedOn ?? null,
        outcome: null,
        components: null,
        outcomeBasis: null,
        determinedAt: null,
      });
      await tx.audit({
        action: 'eligibility.assistance-aca-resubmitted',
        entityType: ASSISTANCE_RECORD,
        entityId: prior.id,
        after: { status: prior.status },
      });
      return updated;
    });
  }

  private async saveAca(tx: Tx, input: SendInput): Promise<string> {
    const form = await this.defs.form(tx, ASSISTANCE_FORMS.aca);
    const answers = input.aca ?? {};
    const options = await formOptions(form.definition, (t) => this.codes.keys(tx, t), []);
    const problems = [...validateResponse(form.definition, answers, (t) => options.get(t) ?? [])];
    // S3 Adoption r72: "Can the child be returned…" is No once TPR is granted on the court order.
    const tprOn = await this.display.tprOn(tx, input.childPersonId);
    if (tprOn && answers['canReturn'] === 'yes')
      problems.push({
        field: 'canReturn',
        code: 'INVALID',
        message: `No – TPR Granted on the court order of ${tprOn}: the child cannot be returned home`,
      });
    problems.push(...(await signatureProblems(this.defs, tx, input, 'Caseworker')));
    if (problems.length) throw new ValidationError('Please Enter All Required Fields', problems);
    return this.responses.save(tx, {
      formKey: form.definition.key,
      formVersion: form.version,
      subjectType: ASSISTANCE_RECORD,
      subjectId: input.childPersonId,
      answers,
    });
  }
}
