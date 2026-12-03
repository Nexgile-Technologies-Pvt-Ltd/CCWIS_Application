import type { CheckPhase, SendState } from '@/features/safety';
import { Badge, type Tone } from '@/ui';

/** Display pieces for the visit safety screens (MOB-SAFE-01..03). */

/** "45 min", "1 h 20 min". */
export function durationText(minutes: number): string {
  const m = Math.abs(Math.round(minutes));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest ? `${h} h ${rest} min` : `${h} h`;
}

export function minutesLeftText(minutesLeft: number | null): string | null {
  if (minutesLeft === null) return null;
  if (minutesLeft < 0) return `Check-out overdue by ${durationText(minutesLeft)}`;
  if (minutesLeft === 0) return 'Expected to end now';
  return `${durationText(minutesLeft)} left`;
}

const phases: Record<CheckPhase, { label: string; tone: Tone }> = {
  'in-progress': { label: 'In progress', tone: 'info' },
  'due-soon': { label: 'Ends soon', tone: 'warning' },
  overdue: { label: 'Overdue', tone: 'error' },
  'checked-out': { label: 'Checked out', tone: 'success' },
};

export function PhaseBadge({ phase }: { phase: CheckPhase }) {
  const p = phases[phase];
  return <Badge label={p.label} tone={p.tone} icon={phase === 'overdue' ? 'alert-circle-outline' : undefined} />;
}

export function sendText(state: SendState | null): string {
  if (state === 'sent') return 'Sent to CCWIS';
  if (state === 'needs-attention') return 'Needs attention (see Sync)';
  if (state === 'waiting') return 'Waiting to send';
  return 'Not queued';
}

export function SendBadge({ label, state }: { label: string; state: SendState | null }) {
  const tone: Tone = state === 'sent' ? 'success' : state === 'needs-attention' ? 'error' : 'neutral';
  return <Badge label={`${label}: ${sendText(state)}`} tone={tone} icon={state === 'sent' ? 'check' : state === 'needs-attention' ? 'alert-circle-outline' : 'clock-outline'} />;
}
