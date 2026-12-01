/** Increment 237 (OOH-41, B13): what the service log API returns and sends, and the form draft. */
export interface LogRow {
  id: string;
  version: number;
  kind: 'vendor' | 'agency';
  service: string;
  serviceType: string | null;
  serviceTypeLabel: string | null;
  providerId: string | null;
  providerExternalId: string | null;
  providerName: string | null;
  personIds: string[];
  programAssignmentId: string | null;
  programName: string | null;
  referredOn: string | null;
  frequency: string | null;
  duration: string | null;
  estimatedStart: string | null;
  estimatedEnd: string | null;
  plannedStart: string;
  plannedEnd: string | null;
  actualStart: string | null;
  actualEnd: string | null;
  endReason: string | null;
  endReasonLabel: string | null;
  notes: string | null;
}
export interface ProgramChoice {
  id: string;
  personId: string;
  label: string;
  startOn: string;
}
export interface ServiceLogView {
  logs: LogRow[];
  programs: ProgramChoice[];
}
export interface ProviderRow {
  id: string;
  externalId: string;
  name: string;
  type: string;
  address: string | null;
  phone: string | null;
  county: string | null;
}

export interface LogDraft {
  service: string;
  serviceType: string;
  programAssignmentId: string;
  frequency: string;
  duration: string;
  estimatedStartDate: string;
  estimatedStartTime: string;
  estimatedEndDate: string;
  estimatedEndTime: string;
  actualStart: string;
  actualEnd: string;
  endReason: string;
}

export const emptyDraft = (): LogDraft => ({
  service: '',
  serviceType: '',
  programAssignmentId: '',
  frequency: '',
  duration: '',
  estimatedStartDate: '',
  estimatedStartTime: '09:00',
  estimatedEndDate: '',
  estimatedEndTime: '17:00',
  actualStart: '',
  actualEnd: '',
  endReason: '',
});

const pad = (n: number) => String(n).padStart(2, '0');
/** An instant as the browser's local date and time inputs. */
export function localParts(iso: string | null): { date: string; time: string } {
  if (!iso) return { date: '', time: '' };
  const d = new Date(iso);
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
  };
}
/** Local date and time inputs as an instant (null when the date is empty). */
export function toInstant(date: string, time: string): string | null {
  return date ? new Date(`${date}T${time || '00:00'}`).toISOString() : null;
}

export function fromLog(l: LogRow): LogDraft {
  const s = localParts(l.estimatedStart);
  const e = localParts(l.estimatedEnd);
  return {
    service: l.service,
    serviceType: l.serviceType ?? '',
    programAssignmentId: l.programAssignmentId ?? '',
    frequency: l.frequency ?? '',
    duration: l.duration ?? '',
    estimatedStartDate: s.date,
    estimatedStartTime: s.time,
    estimatedEndDate: e.date,
    estimatedEndTime: e.time,
    actualStart: l.actualStart ?? '',
    actualEnd: l.actualEnd ?? '',
    endReason: l.endReason ?? '',
  };
}

/**
 * The request body. A new service sends its kind, client and provider; an update sends only what
 * Update changes (frequency, duration, the estimated, actual and end reason).
 */
export function toBody(
  d: LogDraft,
  o: { kind: 'vendor' | 'agency'; providerId: string | null; client: string; editing: boolean },
): Record<string, unknown> {
  const opt = (v: string) => (v.trim() ? v.trim() : null);
  const common = {
    frequency: opt(d.frequency),
    duration: opt(d.duration),
    estimatedStart: toInstant(d.estimatedStartDate, d.estimatedStartTime),
    estimatedEnd: toInstant(d.estimatedEndDate, d.estimatedEndTime),
    actualStart: d.actualStart || null,
    actualEnd: d.actualEnd || null,
    endReason: d.endReason || null,
  };
  if (o.editing) return common;
  return {
    kind: o.kind,
    ...common,
    ...(o.client ? { personIds: [o.client] } : {}),
    ...(d.programAssignmentId ? { programAssignmentId: d.programAssignmentId } : {}),
    ...(d.serviceType ? { serviceType: d.serviceType } : {}),
    ...(o.kind === 'vendor' && o.providerId ? { providerId: o.providerId } : {}),
    ...(o.kind === 'agency' && d.service.trim() ? { service: d.service.trim() } : {}),
  };
}
