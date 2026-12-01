import { ForbiddenError } from '@ccwis/contracts';
import { Inject, Injectable } from '@nestjs/common';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import { loadCase, members, saveCase, type ServiceCaseRow } from './casework.store.js';
import { childrenCounty } from './case-list-batch.js';

const SETTING = 'casework.case-county';

/**
 * A case's county (increment 75, Q63-1), for QA samples and reports. By default
 * (`casework.case-county` source `children`) it is the county most of the case's children live in.
 * With source `case` the supervisor records the case's own county, and the children's county is used
 * until they do.
 */
@Injectable()
export class CaseCounty {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
  ) {}

  async source(tx: Tx): Promise<'children' | 'case'> {
    const r = await this.defs.decide(tx, SETTING, { setting: 'source' });
    return r.outputs[0]?.['value'] === 'case' ? 'case' : 'children';
  }

  async of(tx: Tx, row: ServiceCaseRow): Promise<string | null> {
    if (row.county && (await this.source(tx)) === 'case') return row.county;
    const children = (await members(tx, row.id))
      .filter((m) => m.roles.includes('child'))
      .map((m) => m.personId);
    return childrenCounty(await this.persons.summaries(tx, children));
  }

  /** Supervisors (who assign cases) record its county; the route needs casework.case.assign. */
  set(actor: ActorContext, id: string, county: string, caps: readonly string[], expectedVersion?: number) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadCase(tx, id);
      if (!caps.includes('casework.case.assign'))
        throw new ForbiddenError('Only a supervisor records the county of a case.');
      assertVersion(row.version, expectedVersion, 'case'); // Increment 132 (F4 phase 1).
      const updated = await saveCase(tx, row, { county: county.trim() });
      await tx.audit({
        action: 'casework.case-county-recorded',
        entityType: SERVICE_CASE_RECORD,
        entityId: id,
        before: { county: row.county },
        after: { county: updated.county },
      });
      return { id, county: updated.county };
    });
  }
}
