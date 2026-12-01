import { Inject, Injectable } from '@nestjs/common';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import {
  CASEWORK_AFCARS_SOURCE,
  type CaseworkAfcarsSource,
  SERVICE_CASES,
  type ServiceCases,
} from '../../casework/casework.api.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';

/**
 * Removals still on a retired removal reason (increment 66, Q55-1), for the AFCARS data lead: for
 * example the combined "prenatal exposure" retired in increment 55 for prenatal alcohol and drug
 * exposure. A retired value is one the `removal-reason` code table no longer offers, so the list
 * follows whatever an agency retires next. The family worker corrects the removal.
 */
@Injectable()
export class AfcarsRetiredCodes {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(CASEWORK_AFCARS_SOURCE) private readonly source: CaseworkAfcarsSource,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
  ) {}

  removals(actor: ActorContext) {
    return this.uow.run(actor, async (tx) => {
      const current = await this.codes.keys(tx, 'removal-reason');
      const rows = await this.source.removalsWithReasonsOutside(tx, current);
      const children = new Map(
        (await this.persons.summaries(tx, [...new Set(rows.map((r) => r.childPersonId))])).map((p) => [
          p.id,
          `${p.givenName} ${p.familyName}`,
        ]),
      );
      const numbers = new Map<string, string>();
      const out = [];
      for (const r of rows) {
        if (!numbers.has(r.caseId))
          numbers.set(r.caseId, (await this.cases.context(tx, r.caseId)).caseNumber);
        out.push({
          removalId: r.removalId,
          caseNumber: numbers.get(r.caseId) ?? '',
          childName: children.get(r.childPersonId) ?? 'Unknown person',
          removedAt: r.removedAt.toISOString(),
          status: r.status,
          retired: r.reasons.filter((x) => !current.includes(x)),
        });
      }
      return out;
    });
  }
}
