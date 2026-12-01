import { NotFoundError } from '@ccwis/contracts';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { TenantCalendar } from '../../platform/platform.api.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';

/** A Hearing Details banner (`court.hearing-alerts`) and the hearings it is about. */
export interface HearingAlert {
  readonly message: string;
  readonly tone: string;
  readonly hearingIds: string[];
}

const DAY = 86_400_000;
const dayOf = (at: Date, timeZone: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    at,
  );
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);

/** A table the agency has not loaded gives no guidance (the screen shows none), never an error. */
export async function decideOrNone(
  tx: Tx,
  defs: DefinitionReader,
  key: string,
  facts: Record<string, string | number | boolean>,
): Promise<Record<string, unknown> | undefined> {
  try {
    return (await defs.decide(tx, key, facts)).outputs[0];
  } catch (err) {
    if (err instanceof NotFoundError) return undefined;
    throw err;
  }
}

/**
 * Increment 241 (OOH-12; spec part B §B2): the banners of Hearing Details. For each scheduled
 * hearing not yet past, the days from the agency's today to the hearing day and whether its petition
 * is filed with the court (it has a Court Petition ID) go to `court.hearing-alerts`; one banner per
 * message, naming its hearings.
 */
export async function hearingAlerts(
  tx: Tx,
  deps: { defs: DefinitionReader; calendar: TenantCalendar },
  hearings: readonly { id: string; status: string; scheduledAt: Date; legalActionId: string }[],
  petitions: readonly { id: string; docketNumber: string | null }[],
): Promise<HearingAlert[]> {
  const upcoming = hearings.filter((h) => h.status === 'scheduled');
  if (!upcoming.length) return [];
  const [today, timeZone] = [await deps.calendar.today(tx), await deps.calendar.timeZone(tx)];
  const alerts = new Map<string, HearingAlert>();
  for (const h of upcoming) {
    const daysUntilHearing = daysBetween(today, dayOf(h.scheduledAt, timeZone));
    if (daysUntilHearing < 0) continue;
    const petitionFiled = !!petitions.find((p) => p.id === h.legalActionId)?.docketNumber?.trim();
    const out = await decideOrNone(tx, deps.defs, 'court.hearing-alerts', {
      daysUntilHearing,
      petitionFiled,
    });
    const message = typeof out?.['message'] === 'string' ? out['message'] : '';
    if (!message) continue;
    const alert = alerts.get(message) ?? {
      message,
      tone: String(out?.['tone'] ?? 'warning'),
      hearingIds: [],
    };
    alert.hearingIds.push(h.id);
    alerts.set(message, alert);
  }
  return [...alerts.values()];
}

/** Increment 241 (OOH-11): the Petition Details help text (`court.petition-help`), or null. */
export async function petitionHelp(tx: Tx, defs: DefinitionReader): Promise<string | null> {
  const out = await decideOrNone(tx, defs, 'court.petition-help', { topic: 'petition' });
  return typeof out?.['text'] === 'string' ? out['text'] : null;
}
