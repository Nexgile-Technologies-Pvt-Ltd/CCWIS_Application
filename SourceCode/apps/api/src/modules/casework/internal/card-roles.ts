/** Report participant roles the service-case card shows as they are (case-member-role values). */
export const CARRIED_ROLES: ReadonlySet<string> = new Set(['initial-contact-caregiver']);

/**
 * Video 10 validation (C-1.3): a service-case member's roles on the person card: the case roles,
 * plus the report roles the card shows as they are (the initial contact caregiver), so a case opened
 * before the role carried over still shows the mark. Duplicates are dropped.
 */
export function cardRoles(memberRoles: readonly string[], reportRoles: readonly string[] = []): string[] {
  return [...new Set([...memberRoles, ...reportRoles.filter((r) => CARRIED_ROLES.has(r))])];
}
