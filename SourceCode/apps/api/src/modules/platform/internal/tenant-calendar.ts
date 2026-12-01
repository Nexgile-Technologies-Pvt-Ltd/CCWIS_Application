import { calendarDateIn } from '@ccwis/contracts';
import { agency } from '@ccwis/db';
import { Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { TenantCalendar } from '../platform.api.js';

/** Today's date in the agency's time zone (DM9; engineering-standard §6.11). */
@Injectable()
export class DbTenantCalendar implements TenantCalendar {
  async today(tx: Tx): Promise<string> {
    return calendarDateIn(tx.now, await this.timeZone(tx));
  }

  async timeZone(tx: Tx): Promise<string> {
    const [row] = await tx.db
      .select({ timeZone: agency.timeZone })
      .from(agency)
      .where(eq(agency.id, tx.actor.agencyId));
    if (!row) throw new Error('Tenant agency is not provisioned');
    return row.timeZone;
  }
}
