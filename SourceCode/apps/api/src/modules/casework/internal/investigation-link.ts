import { Injectable } from '@nestjs/common';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { CaseworkInvestigationBinding, CaseworkInvestigationPort } from '../casework.api.js';

/** Holds the investigation module's port; without it (casework deployed alone) both answers are empty. */
@Injectable()
export class InvestigationLink implements CaseworkInvestigationBinding, CaseworkInvestigationPort {
  private port: CaseworkInvestigationPort | null = null;

  bindInvestigation(port: CaseworkInvestigationPort): void {
    this.port = port;
  }

  /** Increment 178: empty when the investigation module does not give them. */
  cpsRecords(tx: Tx, reportIds: readonly string[]) {
    return this.port?.cpsRecords && reportIds.length
      ? this.port.cpsRecords(tx, reportIds)
      : Promise.resolve({ contacts: [], assessments: [] });
  }

  unsafeChildren(tx: Tx, reportId: string): Promise<string[]> {
    return this.port ? this.port.unsafeChildren(tx, reportId) : Promise.resolve([]);
  }

  openInvestigationWorkers(tx: Tx, reportId: string): Promise<string[]> {
    return this.port ? this.port.openInvestigationWorkers(tx, reportId) : Promise.resolve([]);
  }
}
