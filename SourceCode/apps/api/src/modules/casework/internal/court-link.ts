import { Injectable } from '@nestjs/common';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { CaseworkCourtBinding, CaseworkCourtPort } from '../casework.api.js';

/** Holds the court module's port; without it (casework deployed alone) there are no court records. */
@Injectable()
export class CourtLink implements CaseworkCourtBinding, CaseworkCourtPort {
  private port: CaseworkCourtPort | null = null;

  bindCourt(port: CaseworkCourtPort): void {
    this.port = port;
  }

  ordersForChild(tx: Tx, caseId: string, childPersonId: string) {
    return this.port ? this.port.ordersForChild(tx, caseId, childPersonId) : Promise.resolve([]);
  }

  petitionTypesForChild(tx: Tx, caseId: string, childPersonId: string) {
    return this.port ? this.port.petitionTypesForChild(tx, caseId, childPersonId) : Promise.resolve([]);
  }

  parentalRightsForChild(tx: Tx, childPersonId: string) {
    return this.port ? this.port.parentalRightsForChild(tx, childPersonId) : Promise.resolve([]);
  }

  openCustodyOnCase(tx: Tx, caseId: string) {
    return this.port ? this.port.openCustodyOnCase(tx, caseId) : Promise.resolve([]);
  }
}
