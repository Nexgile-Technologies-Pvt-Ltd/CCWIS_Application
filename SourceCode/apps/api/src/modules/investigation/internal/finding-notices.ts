import { ForbiddenError, InvalidTransitionError, NotFoundError, ValidationError } from '@ccwis/contracts';
import { findingNotice } from '@ccwis/db';
import { Body, Controller, Inject, Injectable, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { INTAKE_READER, type IntakeReader } from '../../intake/intake.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import {
  CurrentActor,
  CurrentPrincipal,
  type Principal,
  TENANT_CALENDAR,
  type TenantCalendar,
} from '../../platform/platform.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { INVESTIGATION_RECORD } from '../investigation.api.js';
import { assertCanSee, findings, type InvestigationRow, loadInvestigation } from './investigation.store.js';

/** The case's notices, in the order they were prepared. */
export function noticesOf(tx: Tx, investigationId: string) {
  return tx.db
    .select()
    .from(findingNotice)
    .where(eq(findingNotice.investigationId, investigationId))
    .orderBy(asc(findingNotice.preparedAt), asc(findingNotice.recipientName));
}

const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{\{(\w+)\}\}/g, (m, k: string) => values[k] ?? m);

/**
 * Finding notices (increment 101): once a CPS investigation is completed, the worker prepares the
 * letters configuration calls for (`investigation.finding-notices`) — each maltreator on an indicated
 * or unsubstantiated finding, with the appeal deadline (`investigation.notice-settings`), and a
 * mandated reporter — from the agency's templates (`investigation.notice-templates`), prints them
 * and records when and how each was sent. Preparing again adds only missing letters. Audited.
 */
@Injectable()
export class FindingNoticesService {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(INTAKE_READER) private readonly intake: IntakeReader,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
  ) {}

  prepare(actor: ActorContext, id: string, caps: readonly string[]) {
    return this.work(actor, id, caps, async (tx, row) => {
      const facts = await this.intake.facts(tx, row.reportId);
      const found = new Map((await findings(tx, id)).map((f) => [f.allegationId, f.finding]));
      const findingLabels = new Map((await this.codes.values(tx, 'finding')).map((v) => [v.key, v.label]));
      const typeLabels = new Map(
        (await this.codes.values(tx, 'maltreatment-type')).map((v) => [v.key, v.label]),
      );
      const completedOn = (row.completedAt ?? tx.now).toISOString().slice(0, 10);
      const appealDays = Number(
        (await this.defs.decide(tx, 'investigation.notice-settings', { setting: 'appeal-days' }))
          .outputs[0]?.['value'] ?? 60,
      );
      const appealBy = addDays(await this.calendar.today(tx), appealDays);
      const base = { caseNumber: row.caseNumber, reportNumber: facts.reportNumber, completedOn };
      const wanted: {
        recipientType: string;
        personId: string | null;
        name: string;
        template: string;
        values: Record<string, string>;
      }[] = [];

      // Each maltreator, with the findings that name them.
      const byPerson = new Map<string, { finding: string; text: string }[]>();
      for (const a of facts.allegations) {
        const finding = found.get(a.id);
        const personId = facts.participants.find((p) => p.id === a.maltreatorParticipantId)?.personId;
        if (!finding || !personId) continue;
        const list = byPerson.get(personId) ?? [];
        list.push({
          finding,
          text: `${typeLabels.get(a.type) ?? a.type}: ${findingLabels.get(finding) ?? finding}`,
        });
        byPerson.set(personId, list);
      }
      const names = new Map(
        (await this.persons.summaries(tx, [...byPerson.keys()])).map((p) => [
          p.id,
          `${p.givenName} ${p.familyName}`,
        ]),
      );
      for (const [personId, list] of byPerson)
        for (const template of await this.templatesFor(
          tx,
          'maltreator',
          list.map((l) => l.finding),
        )) {
          const name = names.get(personId) ?? 'Unknown person';
          wanted.push({
            recipientType: 'maltreator',
            personId,
            name,
            template,
            values: { ...base, name, findings: list.map((l) => l.text).join('; '), appealBy },
          });
        }
      // A mandated reporter who gave their name.
      const r = facts.reporter;
      if (r?.mandated && !r.anonymous && !r.unknown && r.name)
        for (const template of await this.templatesFor(tx, 'mandated-reporter', ['any']))
          wanted.push({
            recipientType: 'mandated-reporter',
            personId: null,
            name: r.name,
            template,
            values: { ...base, name: r.name },
          });

      const existing = await noticesOf(tx, id);
      let added = 0;
      for (const w of wanted) {
        if (
          existing.some(
            (e) =>
              e.recipientType === w.recipientType && e.recipientName === w.name && e.template === w.template,
          )
        )
          continue;
        const text = (await this.defs.decide(tx, 'investigation.notice-templates', { template: w.template }))
          .outputs[0];
        if (!text) throw new ValidationError(`No notice template ${w.template} is configured.`);
        await tx.db.insert(findingNotice).values({
          agencyId: actor.agencyId,
          investigationId: id,
          recipientType: w.recipientType,
          personId: w.personId,
          recipientName: w.name,
          template: w.template,
          title: fill(String(text['title'] ?? ''), w.values),
          body: fill(String(text['body'] ?? ''), w.values),
          appealBy: w.recipientType === 'maltreator' ? appealBy : null,
          preparedAt: tx.now,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        });
        added++;
      }
      await tx.audit({
        action: 'investigation.notices-prepared',
        entityType: INVESTIGATION_RECORD,
        entityId: id,
        after: { added },
      });
    });
  }

  markSent(actor: ActorContext, id: string, noticeId: string, input: SentInput, caps: readonly string[]) {
    return this.work(actor, id, caps, async (tx) => {
      await assertCodes(tx, this.codes, [
        { field: 'method', table: 'finding-notice-method', value: input.method },
      ]);
      if (input.sentOn > (await this.calendar.today(tx))) {
        const message = 'The date sent cannot be in the future.';
        throw new ValidationError(message, [{ field: 'sentOn', code: 'FUTURE', message }]);
      }
      const [notice] = await tx.db
        .select()
        .from(findingNotice)
        .where(and(eq(findingNotice.id, noticeId), eq(findingNotice.investigationId, id)));
      if (!notice) throw new NotFoundError('Notice not found');
      await tx.db
        .update(findingNotice)
        .set({
          sentOn: input.sentOn,
          method: input.method,
          version: notice.version + 1,
          updatedBy: actor.userId,
          updatedAt: tx.now,
        })
        .where(eq(findingNotice.id, noticeId));
      await tx.audit({
        action: 'investigation.notice-sent',
        entityType: INVESTIGATION_RECORD,
        entityId: id,
        after: { noticeId, template: notice.template, recipientType: notice.recipientType, ...input },
      });
    });
  }

  private async templatesFor(tx: Tx, recipient: string, findingsOf: readonly string[]) {
    const out = new Set<string>();
    for (const finding of findingsOf)
      for (const o of (await this.defs.decide(tx, 'investigation.finding-notices', { recipient, finding }))
        .outputs)
        if (o['template']) out.add(String(o['template']));
    return [...out];
  }

  /** Notices belong to a completed case; its worker or a supervisor prepares and sends them. */
  private work(
    actor: ActorContext,
    id: string,
    caps: readonly string[],
    fn: (tx: Tx, row: InvestigationRow) => Promise<void>,
  ) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadInvestigation(tx, id);
      assertCanSee(row, actor, caps);
      if (!caps.includes('investigation.case.use'))
        throw new ForbiddenError('You can view this case but not work on it.');
      if (row.status !== 'completed')
        throw new InvalidTransitionError('Notices are prepared once the case is completed.');
      await fn(tx, row);
      return { id };
    });
  }
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const SentBody = z.object({
  sentOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  method: z.string().trim().min(1).max(64),
});
type SentInput = z.infer<typeof SentBody>;

/** Finding notices (increment 101). */
@Controller('investigation/cases')
export class FindingNoticesController {
  constructor(private readonly notices: FindingNoticesService) {}

  @Post(':id/notices/prepare')
  @RequirePermission('investigation.case.use', 'use')
  prepare(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.notices.prepare(a, id, capabilitiesOf(p.permissions));
  }

  @Post(':id/notices/:noticeId/sent')
  @RequirePermission('investigation.case.use', 'use')
  sent(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('noticeId', ParseUUIDPipe) noticeId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.notices.markSent(a, id, noticeId, parseBody(SentBody, b), capabilitiesOf(p.permissions));
  }
}
