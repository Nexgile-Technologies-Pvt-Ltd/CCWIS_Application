import { eventName } from '@ccwis/contracts';
import type { FieldCommit, FieldEnvelopeSigner, FieldRecord } from '../../common/field-work.js';
import type { ActorContext } from '../../infrastructure/unit-of-work.js';

/** Public contract of the `esign` module (increment 69). */
export const ESIGN_EVENTS = {
  envelopeSent: eventName('esign', 'Envelope', 'Sent'),
  envelopeExecuted: eventName('esign', 'Envelope', 'Executed'),
} as const;

export const ESIGN_RECORD = 'esign.envelope';

/**
 * In-person signatures from the CCWIS Field mobile app (MOB-SIG-01, MOB-SIG-02; API contract §6,
 * §8.2 `esign.sign`): the envelopes a family worker collects signatures for on the device, and a
 * signature captured there, run through the e-signature service with its checks.
 */
export interface FieldSignatures {
  /**
   * The case's envelopes out for signature or signed, one row per signer in signing order, for the
   * family worker who may capture signatures (`esign.envelope.use`, case not sealed); otherwise none.
   */
  envelopes(actor: ActorContext, caseId: string, caps: readonly string[]): Promise<FieldEnvelopeSigner[]>;
  /** A signature captured on the device: `signerId` names the signature row; the payload is SignBody. */
  sign(
    actor: ActorContext,
    caseId: string,
    signerId: string,
    payload: unknown,
    caps: readonly string[],
    commit: FieldCommit,
  ): Promise<FieldRecord>;
}
export const ESIGN_FIELD = Symbol('ESIGN_FIELD');
