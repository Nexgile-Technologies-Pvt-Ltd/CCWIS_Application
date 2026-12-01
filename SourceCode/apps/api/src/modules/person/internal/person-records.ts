import { NotFoundError, ValidationError } from '@ccwis/contracts';
import { person, programAssignment, relationship } from '@ccwis/db';
import { RELATED_PERSONS } from '@ccwis/model';
import { type FormResponse, validateResponse } from '@ccwis/engine-forms';
import {
  Body,
  Controller,
  Get,
  Headers,
  Inject,
  Injectable,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import { and, desc, eq, gt, inArray, isNull, or } from 'drizzle-orm';
import { z } from 'zod';
import { assertVersion, parseBody, parseIfMatch } from '../../../common/zod-body.js';
import {
  ageOn,
  assertAge,
  nytdWave,
  nytdWaves,
  REMOVED_RECORD_SUBJECT,
  REPLACED_RECORD_SUBJECT,
} from './person-records-rules.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { RequirePermission } from '../../authz/authz.api.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import { CurrentActor, TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import type { PersonRecord, PersonRecordsReader } from '../person.api.js';

/** Increment 158: exported so a person merge moves these responses too. */
export const PERSON_RECORD_SUBJECT = 'person.record';
const SUBJECT = PERSON_RECORD_SUBJECT;
const KINDS = 'person-records.kinds';
/** Increment 229: the out-of-home rule's table and the record type of a service case. */
const LIVING_ARRANGEMENT_ENTRY = 'casework.living-arrangement-entry';
const SERVICE_CASE_RECORD_TYPE = 'casework.service-case';
/** The CJAMS profile tabs kept as records; each tab shows its kind. */
// Increment 155: the Education tab's Accomplishments and Academic Test Info panels.
const TAB_KINDS = [
  'living-arrangement',
  'employment',
  'military',
  'life-skills',
  'nytd',
  // Increment 159: independent living services, on the NYTD tab (45 CFR 1356.81(a)).
  'nytd-service',
  'education-accomplishment',
  'education-academic-test',
];
const kindKey = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);
const Body_ = z.object({
  answers: z.record(z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(z.string())])),
});
const RemoveBody = z.object({ reason: z.string().trim().min(5).max(500) }).strict();

/**
 * Person profile records (increment 115; CJAMS person tabs Living Arrangement, Employment, Military,
 * Life Skills, NYTD): each kind's form comes from `person-records.kinds`, the answers are checked by
 * the form engine and kept as form responses filed against the person, newest last. An agency adds
 * a kind, or changes a kind's fields, through configuration.
 */
@Injectable()
export class PersonRecordsService implements PersonRecordsReader {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
  ) {}

  list(actor: ActorContext, personId: string) {
    return this.uow.run(actor, async (tx) => {
      const { birthDate } = await this.assertPerson(tx, personId);
      const today = await this.calendar.today(tx);
      // The profile tabs' kinds with their forms and labels, so the page needs no hard-coded mapping.
      // Video 10 (C-2.9): with the kind's age limit and whether this person may have it recorded.
      const kinds: { kind: string; form: string; label: string; minAge: number; allowed: boolean }[] = [];
      for (const kind of TAB_KINDS) {
        const k = await this.kind(tx, kind).catch(() => null);
        if (k)
          kinds.push({ kind, ...k, allowed: k.minAge <= 0 || (ageOn(birthDate, today) ?? -1) >= k.minAge });
      }
      const waves = await nytdWaves(tx, this.defs);
      const items = (await this.responses.list(tx, SUBJECT, personId)).map((r) => {
        const kind = kinds.find((k) => k.form === r.formKey)?.kind ?? r.formKey;
        return {
          id: r.id,
          kind,
          formKey: r.formKey,
          answers: r.answers,
          completedAt: r.completedAt,
          version: r.version ?? 0,
          // Video 10 (C-2.12): the NYTD survey wave (17, 19, 21) from the youth's age on the survey date.
          ...(kind === 'nytd' ? { wave: nytdWave(waves, birthDate, r.answers) } : {}),
        };
      });
      return {
        kinds,
        items,
        relatedPersons: await this.related(tx, personId),
        // Increment 229 (the out-of-home rule): where this child's living arrangements are recorded.
        livingArrangementCase: await this.placementTabCase(tx, personId),
      };
    });
  }

  /**
   * Increment 229 (spec part A, OOH-26): the service case whose placement tab records this child's
   * living arrangements, when one of the child's open program areas says so
   * (`casework.living-arrangement-entry`: Out of Home by default); null keeps the profile tab.
   */
  private async placementTabCase(tx: Tx, personId: string): Promise<string | null> {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: await this.calendar.timeZone(tx) }).format(
      tx.now,
    );
    const open = await tx.db
      .select({
        programArea: programAssignment.programArea,
        recordType: programAssignment.recordType,
        recordId: programAssignment.recordId,
      })
      .from(programAssignment)
      .where(
        and(
          eq(programAssignment.personId, personId),
          isNull(programAssignment.deletedAt),
          or(isNull(programAssignment.endOn), gt(programAssignment.endOn, today)),
        ),
      )
      .orderBy(desc(programAssignment.startOn));
    for (const r of open) {
      if (r.recordType !== SERVICE_CASE_RECORD_TYPE) continue;
      const out = (
        await this.defs
          .decide(tx, LIVING_ARRANGEMENT_ENTRY, { programArea: r.programArea })
          .catch(() => ({ outputs: [] as Record<string, unknown>[] }))
      ).outputs[0];
      if (out?.['entry'] === 'placement-tab') return r.recordId;
    }
    return null;
  }

  add(actor: ActorContext, personId: string, kind: string, body: unknown) {
    const { answers } = parseBody(Body_, body);
    return this.uow.run(actor, async (tx) => {
      const { label } = await this.checkWrite(tx, personId, kind);
      const id = await this.store(tx, personId, kind, answers);
      await tx.audit({
        action: 'person.record-added',
        entityType: 'person',
        entityId: personId,
        after: { id, kind, label },
      });
      return { id };
    });
  }

  /**
   * Video 10 (C-2.3 "view, edit and delete"): an edit files the new answers as a new response and
   * the old one as replaced (kept, never deleted), with the version the worker read (If-Match).
   */
  update(
    actor: ActorContext,
    personId: string,
    kind: string,
    recordId: string,
    version: number,
    body: unknown,
  ) {
    const { answers } = parseBody(Body_, body);
    return this.uow.run(actor, async (tx) => {
      const { label } = await this.checkWrite(tx, personId, kind);
      await this.ownRecord(tx, personId, kind, recordId);
      const id = await this.store(tx, personId, kind, answers);
      if (!(await this.responses.refile(tx, recordId, REPLACED_RECORD_SUBJECT, version)))
        assertVersion(-1, version, 'record');
      await tx.audit({
        action: 'person.record-updated',
        entityType: 'person',
        entityId: personId,
        after: { id, replacedId: recordId, kind, label },
      });
      return { id };
    });
  }

  /** Video 10 (C-2.3): "Entered in error" files the record as removed, with the reason (audited). */
  remove(actor: ActorContext, personId: string, kind: string, recordId: string, body: unknown) {
    const { reason } = parseBody(RemoveBody, body);
    return this.uow.run(actor, async (tx) => {
      await this.assertPerson(tx, personId);
      const { label } = await this.kind(tx, kind);
      const current = await this.ownRecord(tx, personId, kind, recordId);
      if (!(await this.responses.refile(tx, recordId, REMOVED_RECORD_SUBJECT, current.version)))
        assertVersion(-1, current.version, 'record');
      await tx.audit({
        action: 'person.record-removed',
        entityType: 'person',
        entityId: personId,
        after: { id: recordId, kind, label, reason },
      });
      return { id: recordId };
    });
  }

  /** The person may have this kind recorded now: the out-of-home rule and the kind's age limit. */
  private async checkWrite(tx: Tx, personId: string, kind: string) {
    const { birthDate } = await this.assertPerson(tx, personId);
    // Increment 229 (the out-of-home rule): a child in out-of-home care gets living arrangements
    // on the case's placement tab, where the supervisor approves them.
    if (kind === 'living-arrangement' && (await this.placementTabCase(tx, personId)))
      throw new ValidationError(
        'This child has an Out of Home program: record the living arrangement on the Placement tab of the service case.',
        [
          {
            field: 'kind',
            code: 'USE_PLACEMENT_TAB',
            message: 'Record the living arrangement on the Placement tab of the service case.',
          },
        ],
      );
    const k = await this.kind(tx, kind);
    assertAge(k.label, k.minAge, birthDate, await this.calendar.today(tx));
    return k;
  }

  /** The answers checked against the kind's form and filed against the person. */
  private async store(tx: Tx, personId: string, kind: string, answers: FormResponse): Promise<string> {
    const { form } = await this.kind(tx, kind);
    const { definition, version } = await this.defs.form(tx, form);
    const options = new Map<string, string[]>();
    for (const f of definition.sections.flatMap((s) => s.fields))
      if (f.codeTable && !options.has(f.codeTable))
        options.set(
          f.codeTable,
          f.codeTable === RELATED_PERSONS
            ? (await this.related(tx, personId)).map((p) => p.key)
            : await this.codes.keys(tx, f.codeTable),
        );
    const problems = validateResponse(definition, answers, (t) => options.get(t) ?? []);
    if (problems.length) throw new ValidationError('Check the highlighted answers.', problems);
    return this.responses.save(tx, {
      formKey: definition.key,
      formVersion: version,
      subjectType: SUBJECT,
      subjectId: personId,
      answers,
    });
  }

  /** A current record of this kind about this person (not replaced or removed). */
  private async ownRecord(tx: Tx, personId: string, kind: string, recordId: string) {
    const row = await this.responses.versionOf(tx, recordId);
    if (!row || row.subjectType !== SUBJECT || row.subjectId !== personId)
      throw new NotFoundError('The record was not found.');
    const stored = await this.responses.get(tx, recordId);
    if (stored.formKey !== (await this.kind(tx, kind)).form)
      throw new NotFoundError('The record was not found.');
    return row;
  }

  /** Increment 159 (NYTD): the records of the kinds, every person, oldest first. */
  async recordsOfKinds(tx: Tx, kinds: readonly string[]): Promise<PersonRecord[]> {
    const forms = new Map<string, string>();
    for (const kind of kinds) {
      const k = await this.kind(tx, kind).catch(() => null);
      if (k) forms.set(k.form, kind);
    }
    return (await this.responses.listByForms(tx, SUBJECT, [...forms.keys()])).map((r) => ({
      personId: r.subjectId,
      kind: forms.get(r.formKey)!,
      answers: r.answers,
      completedAt: r.completedAt,
    }));
  }

  /**
   * Increment 149 (CJAMS Primary / Secondary Caregiver): the people related to this person, the
   * options of a field whose list is `@related-persons`.
   */
  private async related(tx: Tx, personId: string): Promise<{ key: string; label: string }[]> {
    const rels = await tx.db
      .select({ a: relationship.personAId, b: relationship.personBId })
      .from(relationship)
      .where(
        and(
          isNull(relationship.deletedAt),
          or(eq(relationship.personAId, personId), eq(relationship.personBId, personId)),
        ),
      );
    const ids = [...new Set(rels.map((r) => (r.a === personId ? r.b : r.a)))];
    if (!ids.length) return [];
    const rows = await tx.db
      .select({ id: person.id, givenName: person.givenName, familyName: person.familyName })
      .from(person)
      .where(and(inArray(person.id, ids), isNull(person.deletedAt), isNull(person.sealedAt)));
    return rows.map((r) => ({ key: r.id, label: `${r.givenName} ${r.familyName}` }));
  }

  private async kind(tx: Tx, kind: string) {
    const out = (await this.defs.decide(tx, KINDS, { kind })).outputs[0];
    if (!out) throw new ValidationError(`No person record kind ${kind} is configured.`);
    const minAge = typeof out['minAge'] === 'number' ? out['minAge'] : 0;
    return { form: String(out['form']), label: String(out['label'] ?? kind), minAge };
  }

  private async assertPerson(tx: Tx, personId: string) {
    const [row] = await tx.db
      .select({ id: person.id, birthDate: person.birthDate })
      .from(person)
      .where(and(eq(person.id, personId), isNull(person.deletedAt)));
    if (!row) throw new NotFoundError('The person was not found.');
    return row;
  }
}

@Controller('persons')
export class PersonRecordsController {
  constructor(private readonly records: PersonRecordsService) {}

  @Get(':id/records')
  @RequirePermission('person.person.read', 'read')
  list(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() a: ActorContext) {
    return this.records.list(a, id);
  }

  @Post(':id/records/:kind')
  @RequirePermission('person.person.use', 'use')
  add(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('kind') kind: string,
    @Body() body: unknown,
    @CurrentActor() a: ActorContext,
  ) {
    return this.records.add(a, id, parseBody(kindKey, kind), body);
  }

  // Video 10 validation (C-2.3): edit and "Entered in error" of a record.
  @Put(':id/records/:kind/:recordId')
  @RequirePermission('person.person.use', 'use')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('kind') kind: string,
    @Param('recordId', ParseUUIDPipe) recordId: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() body: unknown,
    @CurrentActor() a: ActorContext,
  ) {
    return this.records.update(a, id, parseBody(kindKey, kind), recordId, parseIfMatch(ifMatch), body);
  }

  @Post(':id/records/:kind/:recordId/remove')
  @RequirePermission('person.person.use', 'use')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('kind') kind: string,
    @Param('recordId', ParseUUIDPipe) recordId: string,
    @Body() body: unknown,
    @CurrentActor() a: ActorContext,
  ) {
    return this.records.remove(a, id, parseBody(kindKey, kind), recordId, body);
  }
}
