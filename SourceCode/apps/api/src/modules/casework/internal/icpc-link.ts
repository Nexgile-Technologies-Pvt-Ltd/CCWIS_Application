import { Injectable } from '@nestjs/common';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { CaseworkIcpcBinding, CaseworkIcpcPort } from '../casework.api.js';

/** The ICPC module's answers, bound at start-up; without it no ICPC approval is known. */
@Injectable()
export class IcpcLink implements CaseworkIcpcBinding, CaseworkIcpcPort {
  private port: CaseworkIcpcPort | null = null;

  bindIcpc(port: CaseworkIcpcPort): void {
    this.port = port;
  }

  approvedAdoptivePlacement(tx: Tx, childPersonId: string) {
    return this.port ? this.port.approvedAdoptivePlacement(tx, childPersonId) : Promise.resolve(null);
  }

  approvedPlacement(tx: Tx, childPersonId: string) {
    return this.port ? this.port.approvedPlacement(tx, childPersonId) : Promise.resolve(null);
  }
}
