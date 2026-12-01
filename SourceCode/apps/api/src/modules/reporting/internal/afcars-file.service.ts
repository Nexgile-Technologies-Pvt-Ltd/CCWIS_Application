import { NotFoundError, ValidationError } from '@ccwis/contracts';
import { afcarsRecord, afcarsRun } from '@ccwis/db';
import { evaluate } from '@ccwis/engine-rules';
import { Inject, Injectable } from '@nestjs/common';
import { asc, eq } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { AFCARS_RUN_RECORD } from '../reporting.api.js';
import { buildAfcarsXml } from './afcars-xml.js';

const MAPPING = 'reporting.afcars-mapping';
const AGENCY = 'reporting.afcars-agency';

/**
 * The AFCARS file in the Children's Bureau XML format (QA-1; increment 57) and the agency's way
 * back from an encrypted record number to the child (Technical Bulletin 21: "the agency should be
 * able to reverse the process"), for authorised staff only and audited.
 */
@Injectable()
export class AfcarsFileService {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
  ) {}

  xml(actor: ActorContext, runId: string) {
    return this.uow.run(actor, async (tx) => {
      const file = await this.build(tx, runId);
      await tx.audit({
        action: 'reporting.afcars-file-exported',
        entityType: AFCARS_RUN_RECORD,
        entityId: runId,
        after: { records: file.records, problems: file.problems.length },
      });
      return { fileName: file.fileName, xml: file.xml, problems: file.problems };
    });
  }

  /**
   * The run's file, built in the caller's transaction. Increment 166: also used at approval, to
   * freeze the approved file for the AFCARS file adapter (the same output, not a second builder).
   */
  async build(tx: Tx, runId: string) {
    const [run] = await tx.db.select().from(afcarsRun).where(eq(afcarsRun.id, runId));
    if (!run) throw new NotFoundError('AFCARS run not found');
    const setting = async (key: string) =>
      String((await this.defs.decide(tx, AGENCY, { setting: key })).outputs[0]?.['value'] ?? '').trim();
    const agencyCode = await setting('agency-code');
    const localAgency = await setting('local-agency');
    if (!/^.{2,3}$/.test(agencyCode) || !/^\d{5}$/.test(localAgency)) {
      const message =
        "Set the agency's AFCARS codes first: the title IV-E agency code (2-digit state FIPS or 3-digit tribal code) and the 5-digit local agency code, in reporting.afcars-agency.";
      throw new ValidationError(message, [{ field: 'agency', code: 'INVALID', message }]);
    }
    const mapping = await this.defs.rule(tx, MAPPING);
    const records = await tx.db
      .select({ recordNumber: afcarsRecord.recordNumber, elements: afcarsRecord.elements })
      .from(afcarsRecord)
      .where(eq(afcarsRecord.runId, runId))
      .orderBy(asc(afcarsRecord.recordNumber));
    const reportMonth = run.periodEnd.slice(0, 7);
    const { xml, problems } = buildAfcarsXml({
      agencyCode,
      localAgency,
      reportMonth,
      tribeCode: (tribe) => {
        const out = evaluate(mapping, { element: 'b.4.tribe', code: tribe }).outputs[0];
        return out ? String(out['value']) : null;
      },
      records: records.map((r) => ({
        recordNumber: r.recordNumber,
        elements: r.elements as Record<string, unknown>,
      })),
    });
    const fileName = `AFCARS_OOH_${agencyCode}_${reportMonth.replace('-', '')}.xml`;
    return { fileName, xml, problems, records: records.length };
  }

  /** The child behind an encrypted record number (authorised staff only; audited). */
  reveal(actor: ActorContext, recordNumber: string) {
    return this.uow.run(actor, async (tx) => {
      const [row] = await tx.db
        .select({ childPersonId: afcarsRecord.childPersonId })
        .from(afcarsRecord)
        .where(eq(afcarsRecord.recordNumber, recordNumber))
        .limit(1);
      if (!row) throw new NotFoundError('No AFCARS record has this number.');
      const [person] = await this.persons.summaries(tx, [row.childPersonId]);
      await tx.audit({
        action: 'reporting.afcars-record-revealed',
        entityType: 'person',
        entityId: row.childPersonId,
        after: { recordNumber },
      });
      return {
        personId: row.childPersonId,
        personNumber: person?.personNumber ?? null,
        name: person ? `${person.givenName} ${person.familyName}` : null,
      };
    });
  }
}
