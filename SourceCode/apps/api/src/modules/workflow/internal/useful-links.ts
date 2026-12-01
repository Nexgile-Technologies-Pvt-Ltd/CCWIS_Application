/**
 * Increment 224 (intake redesign): the configured Useful links (`ui.useful-links`) for the right
 * rails. As for the Help menu, only https links and paths inside the application are kept, so
 * configuration cannot put a script or another scheme on a page. The icon must look like a sprite
 * id (lower case and underscores); anything else becomes the link icon (the browser also checks it
 * against the sprite). At most twelve links.
 */
const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

export interface UsefulLink {
  readonly label: string;
  readonly url: string;
  readonly icon: string;
}

export const usefulLinks = (outputs: readonly Record<string, unknown>[]): UsefulLink[] =>
  outputs
    .map((o) => {
      const icon = text(o['icon']);
      return {
        label: text(o['label']).slice(0, 80),
        url: text(o['url']),
        icon: /^[a-z][a-z0-9_]{0,40}$/.test(icon) ? icon : 'link',
      };
    })
    .filter((l) => l.label && (/^https:\/\/[^\s]+$/i.test(l.url) || /^\/app\/[\w\-/]*$/.test(l.url)))
    .slice(0, 12);
