import * as brief from '@/core/db/repos/briefcase';
import type { StoredCase } from '@/core/db/repos/briefcase';
import { routes } from '@/features/routes';
import type { ServiceContext } from '@/services/context';
import { inboxCounts } from './approvals/service';
import { listCaseAssessments } from './assessments/service';
import { listEnvelopes } from './signatures/service';
import type { CaseAction, MenuLink, MyDayTask } from '../types';
import type { FormsCaseFields } from './types';

/** The forms feature on the case summary, the More tab and My Day (MOB-CASE-01). */

export function formsCaseActions(c: StoredCase): CaseAction[] {
  const out: CaseAction[] = [{ key: 'forms.assessments', label: 'Assessments', icon: 'clipboard-text-outline', href: routes.assessments(c.kind, c.id), order: 30 }];
  const fields = c.data as typeof c.data & FormsCaseFields;
  if (c.kind === 'service' && (fields.envelopes?.length ?? 0) > 0)
    out.push({ key: 'forms.signatures', label: 'Signatures', icon: 'draw-pen', href: routes.signatures(c.id), order: 40 });
  return out;
}

export const FORMS_MENU: readonly MenuLink[] = [
  {
    key: 'forms.approvals',
    label: 'Approvals',
    icon: 'clipboard-check-outline',
    href: routes.approvals(),
    order: 10,
    async badge(ctx) {
      return (await inboxCounts(ctx)).total;
    },
  },
];

/** Assessments in progress or returned, assessments CCWIS did not accept, and signatures to collect. */
export async function formsTasks(ctx: ServiceContext): Promise<MyDayTask[]> {
  const out: MyDayTask[] = [];
  for (const c of await brief.listCases(ctx.db)) {
    for (const a of await listCaseAssessments(ctx, c.kind, c.id)) {
      if (a.status !== 'draft' && a.status !== 'returned' && a.status !== 'attention') continue;
      out.push({
        key: `forms.assessment.${a.id}`,
        label: a.status === 'attention' ? `${a.label} needs attention` : a.status === 'returned' ? `${a.label} was returned` : `${a.label} in progress`,
        detail: `${c.data.caseNumber} · ${c.data.caseLabel}`,
        href: routes.assessment(c.kind, c.id, a.id),
        urgent: a.status === 'attention',
      });
    }
    if (c.kind !== 'service') continue;
    for (const e of await listEnvelopes(ctx, 'service', c.id)) {
      const waiting = e.signers.filter((s) => s.status === 'next' || s.status === 'attention');
      if (!waiting.length || e.envelopeStatus === 'signed') continue;
      out.push({
        key: `forms.envelope.${e.id}`,
        label: `Signatures to collect: ${e.title}`,
        detail: `${c.data.caseNumber} · ${waiting.map((s) => s.name).join(', ')}`,
        href: routes.signatures(c.id),
        urgent: waiting.some((s) => s.status === 'attention'),
      });
    }
  }
  return out;
}
