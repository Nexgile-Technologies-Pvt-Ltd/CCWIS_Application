/** A theme is a set of CSS custom properties; components use tokens only, never hard-coded colours (§5a). */
export interface Theme {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly tokens: Readonly<Record<string, string>>;
}

/** Tokens every theme must define; components may rely on these. */
export const REQUIRED_TOKENS = [
  '--primary',
  '--primary-dark',
  '--primary-darker',
  '--primary-light',
  '--accent',
  '--bg',
  '--bg-alt',
  '--text',
  '--muted',
  '--border',
  '--success',
  '--warning',
  '--error',
  '--info',
  '--link',
  '--focus',
  '--header',
  '--header-text',
  '--nav-text',
  // Increment 224 (intake redesign): the page canvas under the cards, and the record accent.
  '--canvas',
  '--highlight',
] as const;
