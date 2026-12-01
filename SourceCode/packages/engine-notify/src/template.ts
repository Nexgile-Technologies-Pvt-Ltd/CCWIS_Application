import { ValidationError } from '@ccwis/contracts';

/**
 * Notification templates (engineering-standard §6.12): versioned, centrally managed, with merge
 * fields. Rendering is pure; delivery (email, in-app) is the worker's job.
 */
export type Channel = 'email' | 'in-app';

export interface NotificationTemplate {
  readonly key: string;
  readonly version: number;
  readonly channels: readonly Channel[];
  readonly subject: string;
  readonly body: string;
}

export interface RenderedNotification {
  readonly templateKey: string;
  readonly templateVersion: number;
  readonly channels: readonly Channel[];
  readonly subject: string;
  readonly body: string;
}

const MERGE_FIELD = /\{\{\s*([a-zA-Z][a-zA-Z0-9_.]*)\s*\}\}/g;

export function mergeFields(template: NotificationTemplate): string[] {
  const keys = new Set<string>();
  for (const text of [template.subject, template.body]) {
    for (const match of text.matchAll(MERGE_FIELD)) {
      if (match[1]) keys.add(match[1]);
    }
  }
  return [...keys];
}

function fill(text: string, values: Readonly<Record<string, string>>): string {
  return text.replace(MERGE_FIELD, (_whole, key: string) => values[key] ?? '');
}

/** Renders a template; every merge field must be supplied (no silent blanks in a notice). */
export function render(
  template: NotificationTemplate,
  values: Readonly<Record<string, string>>,
): RenderedNotification {
  const missing = mergeFields(template).filter((k) => !(k in values));
  if (missing.length > 0) {
    throw new ValidationError(
      `Template ${template.key} v${template.version} is missing merge values`,
      missing.map((field) => ({ field, code: 'MERGE_FIELD_MISSING', message: `${field} has no value` })),
    );
  }
  return {
    templateKey: template.key,
    templateVersion: template.version,
    channels: template.channels,
    subject: fill(template.subject, values),
    body: fill(template.body, values),
  };
}
