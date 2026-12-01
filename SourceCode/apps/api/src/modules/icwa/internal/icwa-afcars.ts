import { icwaDetermination, icwaInquiry, icwaNotice, tribalAffiliation } from '@ccwis/db';
import { Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { IcwaAfcarsFacts, IcwaAfcarsSource } from '../icwa.api.js';

/** The ICWA side of the AFCARS out-of-home care file (increment 35). */
@Injectable()
export class IcwaAfcars implements IcwaAfcarsSource {
  async facts(tx: Tx, childPersonIds: readonly string[]): Promise<IcwaAfcarsFacts[]> {
    if (childPersonIds.length === 0) return [];
    const ids = [...childPersonIds];
    const inquiries = await tx.db
      .select({
        child: icwaInquiry.childPersonId,
        response: icwaInquiry.response,
        tribes: icwaInquiry.tribesNamed,
      })
      .from(icwaInquiry)
      .where(inArray(icwaInquiry.childPersonId, ids));
    const affiliations = await tx.db
      .select({
        child: tribalAffiliation.childPersonId,
        tribe: tribalAffiliation.tribe,
        status: tribalAffiliation.status,
      })
      .from(tribalAffiliation)
      .where(and(inArray(tribalAffiliation.childPersonId, ids), isNull(tribalAffiliation.endedOn)));
    const determinations = await tx.db
      .select({
        child: icwaDetermination.childPersonId,
        applies: icwaDetermination.applies,
        determinedOn: icwaDetermination.determinedOn,
      })
      .from(icwaDetermination)
      .where(and(inArray(icwaDetermination.childPersonId, ids), eq(icwaDetermination.status, 'confirmed')))
      .orderBy(desc(icwaDetermination.determinedOn));
    const notices = await tx.db
      .select({ child: icwaNotice.childPersonId })
      .from(icwaNotice)
      .where(and(inArray(icwaNotice.childPersonId, ids), eq(icwaNotice.status, 'sent')));
    return ids.map((childPersonId) => {
      const asked = inquiries.filter((i) => i.child === childPersonId);
      const d = determinations.find((x) => x.child === childPersonId);
      return {
        childPersonId,
        inquired: asked.length > 0,
        reasonToKnow: asked.some((i) => i.response === 'reason-to-know'),
        affiliations: affiliations
          .filter((a) => a.child === childPersonId)
          .map((a) => ({ tribe: a.tribe, status: a.status })),
        tribesNamed: [...new Set(asked.flatMap((i) => i.tribes))],
        determination: d ? { applies: d.applies, determinedOn: d.determinedOn } : null,
        noticeSent: notices.some((n) => n.child === childPersonId),
      };
    });
  }
}
