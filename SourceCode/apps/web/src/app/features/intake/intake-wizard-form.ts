import { localInputValue } from '@ccwis/design/angular';
import type { ReportView } from '../../core/api/ccwis-api';
import { plainAsHtml } from '../../shared/rich-text.component';
import { reporterDraft } from './reporter-fields.component';

/** The draft's editable fields: empty, and from a saved report (split from the wizard, increment 137). */
export function blankForm() {
  return {
    channel: '',
    receivedAt: '',
    restricted: false,
    reporter: reporterDraft({
      anonymous: false,
      reporterMandated: false,
      reporterRelationship: null,
      reporterName: null,
    }),
    incidentDate: '',
    incidentDateApproximate: false,
    incidentLocation: '',
    /** CPS-012: the incident's street address. */
    incidentAddress: '',
    county: '',
    narrative: '',
    /** Increment 148 (CJAMS rich-text NARRATIVE and History Clearance Information). */
    narrativeHtml: '',
    historyClearanceInfo: '',
    immediate: {} as Record<string, boolean>,
    childFatality: false,
    trafficking: false,
    providerInvolved: false,
  };
}

export function formFromReport(r: ReportView) {
  const local = localInputValue(r.receivedAt);
  return {
    channel: r.channel,
    receivedAt: local,
    restricted: r.restricted ?? false,
    reporter: reporterDraft(r),
    incidentDate: r.incidentDate ?? '',
    incidentDateApproximate: r.incidentDateApproximate ?? false,
    incidentLocation: r.incidentLocation ?? '',
    incidentAddress: r.incidentAddress ?? '',
    county: r.county ?? '',
    narrative: r.narrative ?? '',
    narrativeHtml: r.narrativeHtml ?? plainAsHtml(r.narrative),
    historyClearanceInfo: r.historyClearanceInfo ?? '',
    immediate: Object.fromEntries(r.immediateCriteria.map((k) => [k, true])),
    childFatality: r.childFatality,
    trafficking: r.traffickingConcern,
    providerInvolved: r.providerInvolved,
  };
}

/** Increment 148: the narrative's PATCH fields (rich text; the server keeps the plain text too). */
export function narrativePatch(f: ReturnType<typeof blankForm>): Record<string, unknown> {
  return {
    narrativeHtml: f.narrativeHtml || null,
    historyClearanceInfo: f.historyClearanceInfo || null,
  };
}
