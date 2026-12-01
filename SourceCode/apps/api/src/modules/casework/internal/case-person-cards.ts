import { placement, removalEpisode, serviceCase } from '@ccwis/db';
import { Controller, Get, Inject, Injectable, Param, ParseUUIDPipe } from '@nestjs/common';
import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { INTAKE_READER, type IntakeReader } from '../../intake/intake.api.js';
import {
  PERSON_CARDS,
  type PersonCards,
  QUICK_PERSON_LOG,
  type QuickPersonLog,
} from '../../person/person.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { PROVIDER_DIRECTORY, type ProviderDirectory } from '../../provider/provider.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import { assertCanRead, loadCase, members, type ServiceCaseRow } from './casework.store.js';
import { cardRoles } from './card-roles.js';

/**
 * Increment 213 (C-1.1–C-1.3): the persons section of a service case, apart from the case view
 * (increment 204 owns it): each member's card facts and group from the person module, the head of
 * household and referral date from the intake that opened the case (else the case's opening), and
 * the quick person history of the intake and the case. Also a person's removal and placement
 * history for the card's pop-ups, limited to the cases the viewer may read.
 */
@Injectable()
export class CaseworkPersonCardsService {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(INTAKE_READER) private readonly intake: IntakeReader,
    @Inject(PERSON_CARDS) private readonly cards: PersonCards,
    @Inject(QUICK_PERSON_LOG) private readonly log: QuickPersonLog,
    @Inject(PROVIDER_DIRECTORY) private readonly providers: ProviderDirectory,
  ) {}

  section(actor: ActorContext, id: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadCase(tx, id);
      await assertCanRead(tx, row, actor, caps);
      const facts = row.reportId ? await this.intake.facts(tx, row.reportId) : null;
      const heads = new Set(
        (facts?.participants ?? []).filter((p) => p.headOfHousehold).map((p) => p.personId),
      );
      // Video 10 validation (C-1.3): a case opened before the role carried over still shows the
      // report's initial-contact-caregiver role on the card.
      const fromReport = new Map((facts?.participants ?? []).map((p) => [p.personId, p.roles]));
      const list = (await members(tx, id)).map((m) => ({
        personId: m.personId,
        roles: cardRoles(m.roles, fromReport.get(m.personId)),
        personRole: m.personRole ?? null,
      }));
      const cards = await this.cards.cards(
        tx,
        { recordType: SERVICE_CASE_RECORD, recordId: id, members: list },
        caps,
      );
      return {
        referralAt: (facts?.receivedAt ?? row.openedAt).toISOString(),
        cards: cards.map((c, i) => ({
          ...c,
          roles: list[i]!.roles,
          personRole: list[i]!.personRole,
          headOfHousehold: heads.has(c.personId),
        })),
        quickPersonLog: await this.log.list(tx, [
          ...(row.reportId ? [{ recordType: 'intake.report', recordId: row.reportId }] : []),
          { recordType: SERVICE_CASE_RECORD, recordId: id },
        ]),
      };
    });
  }

  /** The person's removals and placements on the service cases the viewer may read, newest first. */
  outOfHome(actor: ActorContext, personId: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const episodes = await tx.db
        .select()
        .from(removalEpisode)
        .where(eq(removalEpisode.childPersonId, personId))
        .orderBy(desc(removalEpisode.removedAt));
      const readable = await this.readableCases(tx, actor, caps, [...new Set(episodes.map((e) => e.caseId))]);
      const shown = episodes.filter((e) => readable.has(e.caseId));
      const stays = shown.length
        ? await tx.db
            .select()
            .from(placement)
            .where(
              inArray(
                placement.episodeId,
                shown.map((e) => e.id),
              ),
            )
            .orderBy(desc(placement.startAt))
        : [];
      const names = new Map<string, string | null>();
      for (const id of new Set(stays.map((p) => p.providerRefId)))
        names.set(
          id,
          await this.providers.get(tx, id).then(
            (v) => v.name,
            () => null,
          ),
        );
      const caseNumber = (caseId: string) => readable.get(caseId)!.caseNumber;
      return {
        removals: shown.map((e) => ({
          id: e.id,
          caseId: e.caseId,
          caseNumber: caseNumber(e.caseId),
          episodeNo: e.episodeNo,
          status: e.status,
          manner: e.manner,
          reasons: e.reasons,
          removedAt: e.removedAt.toISOString(),
          exitAt: e.exitAt?.toISOString() ?? null,
          exitReason: e.exitReason,
        })),
        placements: stays.map((p) => {
          const episode = shown.find((e) => e.id === p.episodeId)!;
          return {
            id: p.id,
            caseId: episode.caseId,
            caseNumber: caseNumber(episode.caseId),
            setting: p.setting,
            providerName: names.get(p.providerRefId) ?? null,
            status: p.status,
            startAt: p.startAt.toISOString(),
            endAt: (p.exitAt ?? p.endAt)?.toISOString() ?? null,
            endReason: p.exitReason ?? p.endReason,
          };
        }),
      };
    });
  }

  /** The cases the viewer may read (the service case read rule, case by case). */
  private async readableCases(tx: Tx, actor: ActorContext, caps: readonly string[], ids: string[]) {
    const out = new Map<string, ServiceCaseRow>();
    if (!ids.length) return out;
    const rows = await tx.db
      .select()
      .from(serviceCase)
      .where(and(inArray(serviceCase.id, ids), isNull(serviceCase.deletedAt)));
    for (const row of rows)
      if (
        await assertCanRead(tx, row, actor, caps).then(
          () => true,
          () => false,
        )
      )
        out.set(row.id, row);
    return out;
  }
}

@Controller('casework')
export class CaseworkPersonCardsController {
  constructor(private readonly service: CaseworkPersonCardsService) {}

  @Get('cases/:id/persons-section')
  @RequirePermission('casework.case.read', 'read')
  section(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.service.section(a, id, capabilitiesOf(p.permissions));
  }

  /** Increment 213 (C-1.3): the card's removal history and placement history pop-ups. */
  @Get('persons/:personId/out-of-home-history')
  @RequirePermission('person.person.read', 'read')
  outOfHome(
    @Param('personId', ParseUUIDPipe) personId: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.service.outOfHome(a, personId, capabilitiesOf(p.permissions));
  }
}
