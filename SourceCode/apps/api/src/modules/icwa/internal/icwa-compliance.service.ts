import { icwaEarlyNotice, icwaInquiry, icwaNotice, jurisdictionTransfer, tribalDisclosure } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { IcwaActiveEfforts } from './icwa-active-efforts.service.js';
import { IcwaEmergency } from './icwa-emergency.service.js';
import { IcwaPreferences } from './icwa-preferences.service.js';
import { IcwaTransferReviews } from './icwa-transfer-reviews.service.js';
import { IcwaWitnessConsent } from './icwa-witness-consent.service.js';
import { determinations, reasonToKnow } from './icwa.store.js';

export type TimelineStatus = 'met' | 'pending' | 'due' | 'overdue';
export interface TimelineItem {
  readonly key: string;
  readonly label: string;
  readonly dueOn: string | null;
  readonly status: TimelineStatus;
  readonly ruleRef: string;
}

/**
 * The ICWA / MIFPA compliance summary of a child (increment 179; ICWA-22; M2
 * `mn-icwa-compliance-summary`): one view of the inquiry and determination, notices, early notices,
 * active efforts, placement preferences, expert witnesses, emergency proceedings, the transfer and
 * its reviews, consents and records requests, with a timeline of what is due or overdue. Read only:
 * every item comes from the child's own ICWA records; nothing is stored.
 */
@Injectable()
export class IcwaCompliance {
  constructor(
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    private readonly efforts: IcwaActiveEfforts,
    private readonly preferences: IcwaPreferences,
    private readonly court: IcwaWitnessConsent,
    private readonly emergency: IcwaEmergency,
    private readonly reviews: IcwaTransferReviews,
  ) {}

  async summary(tx: Tx, childId: string) {
    const today = await this.calendar.today(tx);
    const zone = await this.calendar.timeZone(tx);
    const dayOf = (at: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(at);
    const due = (on: string): TimelineStatus => (on < today ? 'overdue' : 'due');
    const timeline: TimelineItem[] = [];
    const add = (key: string, label: string, dueOn: string | null, status: TimelineStatus, ruleRef: string) =>
      timeline.push({ key, label, dueOn, status, ruleRef });

    const inquiries = await tx.db
      .select({ id: icwaInquiry.id })
      .from(icwaInquiry)
      .where(and(eq(icwaInquiry.childPersonId, childId), isNull(icwaInquiry.deletedAt)));
    const [determination] = await determinations(tx, childId);
    const rtk = await reasonToKnow(tx, childId);
    add('inquiry', 'Inquiry of the participants', null, inquiries.length ? 'met' : 'due', '25 CFR 23.107');
    if (rtk || determination)
      add(
        'determination',
        'Determination confirmed by the supervisor',
        null,
        determination?.status === 'confirmed' ? 'met' : 'pending',
        '25 CFR 23.107(b)',
      );

    const notices = await tx.db.select().from(icwaNotice).where(eq(icwaNotice.childPersonId, childId));
    for (const n of notices)
      add(
        `notice:${n.id}`,
        `Notice of the hearing on ${n.hearingOn}`,
        n.hearingOn,
        n.status === 'sent' ? 'met' : due(n.hearingOn),
        '25 U.S.C. 1912(a)',
      );
    const early = await tx.db
      .select()
      .from(icwaEarlyNotice)
      .where(eq(icwaEarlyNotice.childPersonId, childId));
    for (const n of early)
      if (n.status !== 'sent')
        add(
          `early:${n.id}`,
          `MIFPA notice to the tribe (${n.event})`,
          dayOf(n.dueAt),
          n.dueAt < tx.now ? 'overdue' : 'due',
          'Minn. Stat. 260.761',
        );

    const ae = await this.efforts.view(tx, childId);
    const current =
      ae.periods.find((p) => p.periodFrom <= today && today <= p.periodTo) ?? ae.periods[0] ?? null;
    for (const p of ae.periods)
      if (p.status === 'open' && p.periodTo < today)
        add(
          `efforts:${p.id}`,
          `Active efforts period ${p.periodFrom} to ${p.periodTo} to complete`,
          p.periodTo,
          'overdue',
          'Minn. Stat. 260.762',
        );
    if (rtk && !ae.periods.length)
      add('efforts', 'Active efforts reporting period', null, 'due', 'Minn. Stat. 260.762');

    const prefs = await this.preferences.list(tx, childId);
    for (const p of prefs)
      if (p.deviation && !p.courtFindingOn)
        add(
          `preference:${p.id}`,
          `Court finding of good cause for the placement of ${p.placedOn}`,
          null,
          'pending',
          'Minn. Stat. 260.773 subd. 13',
        );

    const witnesses = await this.court.witnesses(tx, childId);
    for (const w of witnesses)
      if (!w.exceptionReason && !w.testimonyOn)
        add(
          `witness:${w.id}`,
          `Expert testimony (${w.proceeding}) from ${w.fullName}`,
          null,
          'pending',
          'Minn. Stat. 260.771 subd. 6',
        );

    const emergencies = await this.emergency.list(tx, childId);
    for (const e of emergencies.filter((r) => r.status === 'active')) {
      if (!e.hearingHeldOn)
        add(
          `emergency-hearing:${e.id}`,
          'Emergency hearing (72 hours)',
          dayOf(e.hearingDueAt),
          e.hearingDueAt < tx.now ? 'overdue' : 'due',
          'Minn. Stat. 260.758 subd. 4',
        );
      add(
        `emergency-end:${e.id}`,
        'Emergency removal ends',
        e.endsBy,
        due(e.endsBy),
        'Minn. Stat. 260.758 subd. 5',
      );
    }

    const transfers = await tx.db
      .select()
      .from(jurisdictionTransfer)
      .where(eq(jurisdictionTransfer.childPersonId, childId));
    const reviews = await this.reviews.list(tx, childId);
    for (const r of reviews.filter((x) => x.status === 'due'))
      add(
        `transfer-review:${r.id}`,
        'Review while the transfer is pending',
        r.dueOn,
        due(r.dueOn),
        'Minn. R. Juv. Prot. P. 31.01 subd. 7',
      );

    const disclosures = await tx.db
      .select()
      .from(tribalDisclosure)
      .where(eq(tribalDisclosure.childPersonId, childId));
    for (const d of disclosures)
      if (d.status !== 'disclosed' && d.dueOn)
        add(
          `records:${d.id}`,
          `Records for the tribe (${d.kind})`,
          d.dueOn,
          due(d.dueOn),
          'Minn. Stat. 260.771 subd. 2d',
        );

    const consents = await this.court.consents(tx, childId);
    const order: Record<TimelineStatus, number> = { overdue: 0, due: 1, pending: 2, met: 3 };
    timeline.sort(
      (a, b) => order[a.status] - order[b.status] || (a.dueOn ?? '9').localeCompare(b.dueOn ?? '9'),
    );
    return {
      childPersonId: childId,
      icwaStatus:
        determination?.status === 'confirmed'
          ? determination.applies
            ? 'applies'
            : 'does-not-apply'
          : rtk
            ? 'reason-to-know'
            : 'unknown',
      timeline,
      overdue: timeline.filter((t) => t.status === 'overdue').length,
      inquiry: { count: inquiries.length, determination: determination?.status ?? null },
      notices: {
        sent: notices.filter((n) => n.status === 'sent').length,
        total: notices.length,
        earlyDue: early.filter((n) => n.status !== 'sent').length,
      },
      activeEfforts: current
        ? {
            periodFrom: current.periodFrom,
            periodTo: current.periodTo,
            status: current.status,
            efforts: current.efforts.length,
            missingElements: current.missingElements,
            adequacy: current.adequacy,
          }
        : null,
      placement: {
        current: prefs[0]
          ? { category: prefs[0].category, proceeding: prefs[0].proceeding, rank: prefs[0].rank }
          : null,
        deviations: prefs.filter((p) => p.deviation).length,
      },
      court: {
        witnesses: witnesses.length,
        testimony: witnesses.filter((w) => w.testimonyOn).length,
        transfer: transfers.find((t) => t.status !== 'decided')?.status ?? transfers[0]?.outcome ?? null,
        emergencyActive: emergencies.some((e) => e.status === 'active'),
      },
      consents: {
        executed: consents.filter((c) => c.status === 'executed').length,
        withdrawn: consents.filter((c) => c.status === 'withdrawn').length,
      },
    };
  }
}
