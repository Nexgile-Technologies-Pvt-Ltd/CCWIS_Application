import * as brief from '@/core/db/repos/briefcase';
import type { ServiceContext } from '@/services/context';
import { routes } from '../routes';
import type { MyDayTask } from '../types';
import { bodyDiagramAccess } from './access';

/**
 * Pending body diagram work on My Day (MOB-CASE-01): a diagram CCWIS refused, a correction not yet
 * sent, and a diagram left behind when its note was sent without it. Only ids and the case number
 * are shown, never the child or the injuries (MOB-BODY-10, MOB-SEC-05).
 */
export async function bodyDiagramTasks(ctx: ServiceContext): Promise<MyDayTask[]> {
  if (!(await bodyDiagramAccess(ctx.db)).read) return [];
  const rows = await ctx.db.all<{ id: string; case_kind: 'cps' | 'service'; case_id: string; state: string; previous_id: string | null; note_state: string | null }>(
    `SELECT d.id, d.case_kind, d.case_id, d.state, d.previous_id, c.state AS note_state
       FROM body_diagram d LEFT JOIN contact c ON c.id = d.contact_id
      WHERE d.state = 'attention'
         OR (d.state = 'draft' AND d.previous_id IS NOT NULL)
         OR (d.state = 'draft' AND d.previous_id IS NULL AND c.state IS NOT NULL AND c.state NOT IN ('draft', 'attention'))
      ORDER BY d.updated_at`,
  );
  const out: MyDayTask[] = [];
  for (const r of rows) {
    const c = await brief.getCase(ctx.db, r.case_kind, r.case_id);
    const detail = c ? `Case ${c.data.caseNumber}` : 'Case not on this device';
    const label =
      r.state === 'attention' ? 'Body diagram needs attention' : r.previous_id ? 'Body diagram correction not sent' : 'Body diagram not sent with its note';
    out.push({ key: `body-diagram:${r.id}`, label, detail, href: routes.bodyDiagramEdit(r.id), urgent: r.state === 'attention' });
  }
  return out;
}
