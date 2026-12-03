import * as brief from '@/core/db/repos/briefcase';
import type { CaseKind } from '@/core/api/types';
import { uiEvent } from '@/services/audit';
import type { ServiceContext } from '@/services/context';
import type { DevicePlatform, Launcher } from './ports';

/**
 * MOB-GEO-01 (MA9, BA1047): open the visit address in the device's navigation app for turn-by-turn
 * directions. The app hands off the address only (architecture §2: "Navigation app, EXTERNAL";
 * "the app hands off the visit address"); no name or case detail goes with it.
 *
 * Which navigation app the State approves is decision D22. Until then the hand-off goes to the
 * platform's own maps: Apple Maps through its unified directions URL (iOS 18.4 and later, Apple
 * "Adopting unified Maps URLs"), and on Android a `geo:` address query, which Android offers to the
 * installed maps apps (Android "Google Maps Intents": without a package "the system determines which
 * apps can handle the Intent"). Changing the approved app changes only directionsUrl.
 */

export function directionsUrl(address: string, platform: DevicePlatform): string {
  const q = encodeURIComponent(address.trim().replace(/\s+/g, ' '));
  return platform === 'ios' ? `https://maps.apple.com/directions?destination=${q}&mode=driving` : `geo:0,0?q=${q}`;
}

export type DirectionsResult = { ok: true; url: string } | { ok: false; reason: 'no-address' | 'not-opened' };

/** The case's visit address (BriefcaseCase.visitAddress), or null. */
export async function visitAddress(ctx: Pick<ServiceContext, 'db'>, kind: CaseKind, caseId: string): Promise<string | null> {
  const c = await brief.getCase(ctx.db, kind, caseId);
  const a = c?.data.visitAddress?.trim();
  return a ? a : null;
}

/**
 * Opens directions to an address: the case's visit address, or one the worker typed (MA11 b: "type
 * the address" is the fallback). The hand-off is logged as an interface action (TA652, C11).
 */
export async function openDirections(
  ctx: ServiceContext,
  deps: { launcher: Launcher; platform: DevicePlatform },
  target: { caseKind: CaseKind; caseId: string; address?: string | null },
): Promise<DirectionsResult> {
  const address = target.address?.trim() || (await visitAddress(ctx, target.caseKind, target.caseId));
  if (!address) return { ok: false, reason: 'no-address' };
  const url = directionsUrl(address, deps.platform);
  const opened = await deps.launcher.open(url).catch(() => false);
  if (!opened) return { ok: false, reason: 'not-opened' };
  await uiEvent(ctx, 'navigation-opened', 'case', target.caseId, { kind: target.caseKind, id: target.caseId });
  return { ok: true, url };
}
