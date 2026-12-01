import { Injectable } from '@nestjs/common';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { CaseworkIcwaBinding, CaseworkIcwaPort } from '../casework.api.js';

/** Holds the ICWA module's port; without it (casework deployed alone) there is no reason to know. */
@Injectable()
export class IcwaLink implements CaseworkIcwaBinding, CaseworkIcwaPort {
  private port: CaseworkIcwaPort | null = null;

  bindIcwa(port: CaseworkIcwaPort): void {
    this.port = port;
  }

  reasonToKnow(tx: Tx, childPersonId: string): Promise<boolean> {
    return this.port ? this.port.reasonToKnow(tx, childPersonId) : Promise.resolve(false);
  }
}
