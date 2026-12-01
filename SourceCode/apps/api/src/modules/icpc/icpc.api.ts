import { eventName } from '@ccwis/contracts';

/** Public contract of the `icpc` module (Interstate Compact on the Placement of Children; increment 49). */
export const ICPC_RECORD = 'icpc.request';
export const ICPC_INCOMING_RECORD = 'icpc.incoming';

export const ICPC_EVENTS = {
  /**
   * An outgoing request was approved for transmission to the receiving state. A NEICE adapter
   * (NIEM exchange) subscribes to it; until one is configured, transmission is manual.
   */
  requestSent: eventName('icpc', 'Request', 'Sent'),
  /** The decision on another state's request, to send back to it (increment 50). */
  incomingDecisionSent: eventName('icpc', 'IncomingDecision', 'Sent'),
} as const;
