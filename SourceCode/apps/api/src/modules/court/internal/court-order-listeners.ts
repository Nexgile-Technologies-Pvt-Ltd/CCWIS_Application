import { Injectable } from '@nestjs/common';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { CourtOrderListener, CourtOrderListeners, RecordedOrderFact } from '../court.api.js';

/** Increment 274: the modules told when a court order is recorded (finance: defect D3). */
@Injectable()
export class CourtOrderListenerRegistry implements CourtOrderListeners {
  private readonly listeners: CourtOrderListener[] = [];

  addOrderListener(listener: CourtOrderListener): void {
    this.listeners.push(listener);
  }

  async orderRecorded(tx: Tx, order: RecordedOrderFact): Promise<void> {
    for (const l of this.listeners) await l.orderRecorded(tx, order);
  }
}
