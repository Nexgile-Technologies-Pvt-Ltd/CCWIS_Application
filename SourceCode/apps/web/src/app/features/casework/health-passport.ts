import type { LivingArrangementView } from '../../core/api/ccwis-api';

/** What the passport and living-arrangement helpers read from a service case. */
export interface ArrangementCase {
  readonly livingArrangements?: readonly LivingArrangementView[];
  readonly removals: readonly {
    readonly id: string;
    readonly childPersonId: string;
    readonly placements: readonly {
      readonly id: string;
      readonly status: string;
      readonly name?: string | null;
      readonly provider: { readonly name: string } | null;
      readonly endAt: string | null;
    }[];
    readonly livingArrangements: readonly LivingArrangementView[];
  }[];
}

/** One choice of "Select Child's placement/living arrangement" (value `<subjectType>:<id>`). */
export interface PassportOption {
  readonly value: string;
  readonly childPersonId: string;
  readonly label: string;
}

/** Every living arrangement of the case, from the case list (176) or the removals (before 176). */
export function caseArrangements(c: ArrangementCase): readonly LivingArrangementView[] {
  return c.livingArrangements ?? c.removals.flatMap((r) => r.livingArrangements);
}

/** The child of an arrangement: its own child, else its removal's child. */
export function arrangementChild(c: ArrangementCase, a: LivingArrangementView): string | null {
  return (
    a.childPersonId ??
    c.removals.find((r) => r.id === a.removalId || r.livingArrangements.some((x) => x.id === a.id))
      ?.childPersonId ??
    null
  );
}

/**
 * Increment 229 (spec part B, B7): the passport's choices for each child: "Placement Name / LA
 * Type, Provider/Caregiver Name, End Date & Time". Declined, voided and returned records are left out.
 */
export function passportOptions(
  c: ArrangementCase,
  label: (table: string, key: string) => string,
  when: (iso: string) => string,
): PassportOption[] {
  const end = (at: string | null) => (at ? `ended ${when(at)}` : 'ongoing');
  const placements = c.removals.flatMap((r) =>
    r.placements
      .filter((p) => !['declined', 'voided', 'returned'].includes(p.status))
      .map((p) => ({
        value: `casework.placement:${p.id}`,
        childPersonId: r.childPersonId,
        label: ['Placement', p.name ?? p.provider?.name ?? 'Provider not named', end(p.endAt)].join(' · '),
      })),
  );
  const arrangements = caseArrangements(c)
    .filter((a) => a.status !== 'returned')
    .flatMap((a) => {
      const child = arrangementChild(c, a);
      return child
        ? [
            {
              value: `casework.living-arrangement:${a.id}`,
              childPersonId: child,
              label: [
                label('living-arrangement-type', a.type),
                a.name ?? 'Caregiver not named',
                end(a.endAt),
              ].join(' · '),
            },
          ]
        : [];
    });
  return [...placements, ...arrangements];
}
