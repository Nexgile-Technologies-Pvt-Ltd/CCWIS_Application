import type { Tone } from '@/ui';
import type { DisplayStatus } from '../assessments/service';
import type { SignerStatus } from '../signatures/service';

/** How an assessment's state reads on the screens. The text always says the state (colour is never the only signal). */
export function assessmentBadge(status: DisplayStatus, deviceOnly: boolean): { label: string; tone: Tone } {
  switch (status) {
    case 'draft':
      return { label: deviceOnly ? 'Draft on this device' : 'Draft', tone: 'neutral' };
    case 'sending':
      return { label: 'Waiting to send', tone: 'info' };
    case 'attention':
      return { label: 'Needs attention', tone: 'error' };
    case 'submitted':
      return { label: 'With the supervisor', tone: 'info' };
    case 'returned':
      return { label: 'Returned', tone: 'warning' };
    case 'approved':
      return { label: 'Approved', tone: 'success' };
    case 'completed':
      return { label: 'Completed', tone: 'success' };
  }
}

export function signerBadge(status: SignerStatus): { label: string; tone: Tone } {
  switch (status) {
    case 'signed':
      return { label: 'Signed', tone: 'success' };
    case 'sending':
      return { label: 'Signed, waiting to send', tone: 'info' };
    case 'attention':
      return { label: 'Needs attention', tone: 'error' };
    case 'next':
      return { label: 'Signs next', tone: 'warning' };
    case 'waiting':
      return { label: 'Waiting', tone: 'neutral' };
    case 'elsewhere':
      return { label: 'Signs through the portal or by email', tone: 'neutral' };
  }
}
