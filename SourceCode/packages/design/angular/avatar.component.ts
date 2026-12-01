import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/**
 * Background and initials tokens, in pairs (the same three backgrounds as before, chosen by the
 * same hash). Increment 261: `--nav-text` on `--primary-darker`, because in the dark theme that
 * background is a mid navy and `--bg` initials on it failed AA contrast. Checked in all 7 themes.
 */
const PALETTE: readonly { readonly bg: string; readonly fg: string }[] = [
  { bg: '--primary', fg: '--bg' },
  { bg: '--primary-dark', fg: '--bg' },
  { bg: '--primary-darker', fg: '--nav-text' },
];

/** Initials avatar for people and households (prototype caseload and household lists). Decorative. */
@Component({
  selector: 'ds-avatar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span
    class="avatar"
    [class.small]="small()"
    aria-hidden="true"
    [style.background]="'var(' + colour().bg + ')'"
    [style.color]="'var(' + colour().fg + ')'"
    >{{ initials() }}</span
  >`,
  styles: `
    .avatar {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 2.4rem;
      height: 2.4rem;
      border-radius: 50%;
      color: var(--bg);
      font-weight: 700;
      font-size: 0.85rem;
      flex: none;
    }
    .avatar.small {
      width: 2rem;
      height: 2rem;
      font-size: 0.75rem;
    }
  `,
})
export class AvatarComponent {
  readonly name = input.required<string>();
  /** Increment 195: the 2rem size for the compact header. */
  readonly small = input(false);
  protected readonly initials = computed(() =>
    this.name()
      .replace(/^SYN\s+/i, '')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? '')
      .join(''),
  );
  protected readonly colour = computed(() => {
    let h = 0;
    for (const c of this.name()) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return PALETTE[h % PALETTE.length] ?? { bg: '--primary', fg: '--bg' };
  });
}
