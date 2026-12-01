import { icpcRequest } from '@ccwis/db';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { CASEWORK_ICPC_BINDING, type CaseworkIcpcBinding } from '../../casework/casework.api.js';

/** Answers casework's question about the ICPC approval of an adoptive placement (FR8.94; increment 53). */
@Injectable()
export class IcpcCaseworkLink implements OnModuleInit {
  constructor(@Inject(CASEWORK_ICPC_BINDING) private readonly binding: CaseworkIcpcBinding) {}

  onModuleInit(): void {
    this.binding.bindIcpc({
      approvedAdoptivePlacement: (tx, id) => this.approved(tx, id, 'adoptive'),
      approvedPlacement: (tx, id) => this.approved(tx, id, null),
    });
  }

  private async approved(tx: Tx, childPersonId: string, placementType: string | null) {
    const [row] = await tx.db
      .select({
        requestNumber: icpcRequest.requestNumber,
        receivingState: icpcRequest.receivingState,
        decisionOn: icpcRequest.decisionOn,
      })
      .from(icpcRequest)
      .where(
        and(
          eq(icpcRequest.childPersonId, childPersonId),
          placementType ? eq(icpcRequest.placementType, placementType) : undefined,
          eq(icpcRequest.status, 'approved'),
        ),
      )
      .orderBy(desc(icpcRequest.decisionOn))
      .limit(1);
    return row ?? null;
  }
}
