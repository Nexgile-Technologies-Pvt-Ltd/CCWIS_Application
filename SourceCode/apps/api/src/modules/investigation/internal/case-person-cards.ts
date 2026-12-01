import { ForbiddenError } from '@ccwis/contracts';
import { Controller, Get, Inject, Injectable, Param, ParseUUIDPipe } from '@nestjs/common';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { INTAKE_READER, type IntakeReader } from '../../intake/intake.api.js';
import {
  PERSON_CARDS,
  type PersonCards,
  QUICK_PERSON_LOG,
  type QuickPersonLog,
} from '../../person/person.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { assertCanSee, canSeeRestricted, loadInvestigation, participants } from './investigation.store.js';

const RECORD_TYPE = 'investigation.case';

/**
 * Increment 213 (C-1.1–C-1.3): the persons section of a CPS case, apart from the case view (which
 * increment 204 owns): each person's card facts and group from the person module, the head of
 * household from the intake, the referral date (for the age at referral), and the quick person
 * history of the intake and of the case. Read under the case's own read rule.
 */
@Injectable()
export class CasePersonCardsService {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(INTAKE_READER) private readonly intake: IntakeReader,
    @Inject(PERSON_CARDS) private readonly cards: PersonCards,
    @Inject(QUICK_PERSON_LOG) private readonly log: QuickPersonLog,
  ) {}

  section(actor: ActorContext, id: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadInvestigation(tx, id);
      assertCanSee(row, actor, caps);
      if ((await this.intake.restricted(tx, [row.reportId])).size && !canSeeRestricted(row, actor, caps))
        throw new ForbiddenError('This case is restricted.');
      const facts = await this.intake.facts(tx, row.reportId);
      const heads = new Set(facts.participants.filter((p) => p.headOfHousehold).map((p) => p.personId));
      const members = (await participants(tx, id)).map((p) => ({
        personId: p.personId,
        roles: p.roles,
        personRole: p.personRole ?? null,
      }));
      const cards = await this.cards.cards(tx, { recordType: RECORD_TYPE, recordId: id, members }, caps);
      return {
        referralAt: facts.receivedAt.toISOString(),
        cards: cards.map((c, i) => ({
          ...c,
          roles: members[i]!.roles,
          personRole: members[i]!.personRole,
          headOfHousehold: heads.has(c.personId),
        })),
        quickPersonLog: await this.log.list(tx, [
          { recordType: 'intake.report', recordId: row.reportId },
          { recordType: RECORD_TYPE, recordId: id },
        ]),
      };
    });
  }
}

@Controller('investigation/cases')
export class CasePersonCardsController {
  constructor(private readonly service: CasePersonCardsService) {}

  @Get(':id/persons-section')
  @RequirePermission('investigation.case.read', 'read')
  section(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.service.section(a, id, capabilitiesOf(p.permissions));
  }
}
