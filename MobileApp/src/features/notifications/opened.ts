import type { UnlockedSession } from '@/runtime/session';
import { routes } from '../routes';
import { listAlerts } from './alerts';
import { needsSync, pushTarget } from './push';

/**
 * Where an opened notification leads (MOB-NOTE-02, -03; MOB-SAFE-01). A local visit reminder opens
 * visit safety. A CCWIS push carries no data (MOB-SEC-05), so the app syncs first, then opens the
 * newest unread alert, which for a new assignment shows its response time, call number and location
 * (MA6); with nothing new it opens the alert list. Without an open store it goes nowhere: the
 * worker signs in first and sees the alert at the next sync.
 */
export async function openedNotificationHref(session: Pick<UnlockedSession, 'db' | 'engine'> | null, data: Record<string, unknown> | null | undefined): Promise<string | null> {
  const target = pushTarget(data);
  if (!session) return null;
  if (target.screen === 'safety') return routes.safety();
  if (needsSync(target)) await session.engine.syncNow('foreground').catch(() => undefined);
  const newest = (await listAlerts(session.db)).find((a) => !a.read);
  return newest ? routes.alert(newest.id) : routes.alerts();
}
