import { assistanceDetermination } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import {
  DEFINITION_READER,
  type DefinitionReader,
  TIMERS,
  type Timers,
} from '../../workflow/workflow.api.js';
import { ASSISTANCE_RECORD, ASSISTANCE_TABLES, ASSISTANCE_WORKFLOW } from '../eligibility.api.js';
import { addDays, monthEnd } from './ive-periods.js';

type Row = typeof assistanceDetermination.$inferSelect;

/**
 * The 18–21 redetermination periods of adoption and guardianship assistance (FD 12: "completed
 * during the month after the youth turns 18", then yearly; increment 171). Period n starts on the
 * first of the month after the (17 + n)th birthday and runs a year; periods are listed up to the
 * extension age (`ive.assistance-settings`) once their documentation is due (60 days before).
 */
export function assistancePeriods(birthDate: string, extensionAge: number, until: string) {
  const out: { periodNo: number; start: string; end: string }[] = [];
  for (let n = 1; 17 + n < extensionAge; n++) {
    const birthday = `${Number(birthDate.slice(0, 4)) + 17 + n}${birthDate.slice(4)}`;
    const start = addDays(monthEnd(birthday), 1);
    if (start > until) break;
    out.push({ periodNo: n, start, end: monthEnd(start, 11) });
  }
  return out;
}

@Injectable()
export class IveAssistancePeriods {
  constructor(
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(TIMERS) private readonly timers: Timers,
  ) {}

  private async setting(tx: Tx, key: string, fallback: number) {
    const r = await this.defs.decide(tx, ASSISTANCE_TABLES.settings, { setting: key });
    return Number(r.outputs[0]?.['value'] ?? fallback);
  }

  /** After an approved determination, the redeterminations whose documentation is due are listed. */
  async sync(tx: Tx, row: Row): Promise<number> {
    const [child] = await this.persons.summaries(tx, [row.childPersonId]);
    if (!child?.birthDate || !row.outcome?.startsWith('eligible')) return 0;
    const docDays = await this.setting(tx, 'documentation-days', 60);
    const until = addDays(await this.calendar.today(tx), docDays);
    const periods = assistancePeriods(child.birthDate, await this.setting(tx, 'extension-age', 21), until);
    const { version } = await this.defs.currentWorkflow(tx, ASSISTANCE_WORKFLOW);
    let added = 0;
    for (const p of periods) {
      const [next] = await tx.db
        .insert(assistanceDetermination)
        .values({
          agencyId: tx.actor.agencyId,
          caseId: row.caseId,
          childPersonId: row.childPersonId,
          bioCaseId: row.bioCaseId,
          bioChildPersonId: row.bioChildPersonId,
          program: row.program,
          kind: 'redetermination',
          periodNo: p.periodNo,
          periodStart: p.start,
          periodEnd: p.end,
          status: row.specialistId ? 'in-progress' : 'to-be-assigned',
          workflowVersion: version,
          specialistId: row.specialistId,
          supervisorId: row.supervisorId,
          createdBy: tx.actor.userId,
          updatedBy: tx.actor.userId,
        })
        .onConflictDoNothing()
        .returning();
      if (!next) continue;
      added++;
      await this.timers.start(tx, {
        recordType: ASSISTANCE_RECORD,
        recordId: next.id,
        key: 'ive-assistance-documentation',
        label: `IV-E ${row.program} assistance 18–21 redetermination ${p.periodNo}: documentation · ${child.givenName} ${child.familyName}`,
        dueAt: new Date(Date.parse(`${addDays(p.start, -docDays)}T12:00:00Z`)),
        ...(row.specialistId ? { ownerUserId: row.specialistId } : {}),
      });
      await tx.audit({
        action: 'eligibility.assistance-period-opened',
        entityType: ASSISTANCE_RECORD,
        entityId: next.id,
        after: { periodNo: p.periodNo, periodStart: p.start },
      });
    }
    return added;
  }
}
