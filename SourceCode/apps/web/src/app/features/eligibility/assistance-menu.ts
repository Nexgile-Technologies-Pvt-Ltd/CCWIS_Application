import type { SectionMenuGroup, SectionMenuItem } from '@ccwis/design/angular';
import type { AssistanceView } from '../../core/api/assistance-types';

/** What the page shows besides the view: the two forms it may have loaded. */
export interface AssistanceShown {
  readonly acaForm: boolean;
  readonly worksheet: boolean;
}

/**
 * Increment 259 (look kit): the numbered section menu of an assistance determination. Every section
 * shows on the page, so each item moves to its heading (`mode="links"`); only the sections this
 * determination draws are listed, in page order, with the same names as their headings.
 */
export function assistanceMenu(d: AssistanceView, shown: AssistanceShown): SectionMenuGroup[] {
  const items: SectionMenuItem[] = [
    {
      id: 'id-h',
      label:
        d.program === 'adoption' && d.kind !== 'redetermination'
          ? 'Identifying information'
          : 'Client information',
      icon: 'person',
    },
  ];
  if (d.sectionB4) items.push({ id: 'b4-h', label: 'Section B. 4. AFDC eligible', icon: 'assessment' });
  if (d.sectionC) items.push({ id: 'sc-h', label: 'Section C. Title IV-E eligibility', icon: 'verified' });
  if (d.kind === 'redetermination')
    items.push({ id: 'xd-h', label: 'Disability, education and employment', icon: 'school' });
  if (d.canAssign) items.push({ id: 'as-h', label: 'Assign an IV-E specialist', icon: 'group_add' });
  if (shown.acaForm) items.push({ id: 'aca-h', label: 'Applicable child assessment', icon: 'list' });
  items.push({
    id: 'res-h',
    label: d.kind === 'aca' ? 'Applicability decision' : 'Eligibility details',
    icon: 'check_circle',
  });
  if (shown.worksheet && d.isSpecialist && (d.status === 'in-progress' || d.status === 'returned'))
    items.push({
      id: 'ws-h',
      label: d.kind === 'aca' ? 'Complete the form' : 'Eligibility worksheet',
      icon: 'edit',
    });
  if (d.specialistSignature || d.supervisorSignature)
    items.push({ id: 'sg-h', label: 'Signatures', icon: 'verified_user' });
  return [{ items }];
}
