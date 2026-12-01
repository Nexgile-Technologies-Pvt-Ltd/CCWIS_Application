import { eventName } from '@ccwis/contracts';

/** Public contract of the `esign` module (increment 69). */
export const ESIGN_EVENTS = {
  envelopeSent: eventName('esign', 'Envelope', 'Sent'),
  envelopeExecuted: eventName('esign', 'Envelope', 'Executed'),
} as const;

export const ESIGN_RECORD = 'esign.envelope';
