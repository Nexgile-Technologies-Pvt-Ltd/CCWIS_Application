import type { FormDefinition } from '@ccwis/engine-forms';
import type { CcwisApi } from '../core/api/ccwis-api';

/** Increment 154: the options name of a form field that attaches one of the case's documents. */
export const CASE_DOCUMENTS = 'case.documents';

/**
 * The case's documents as options for a form that attaches one (the CJAMS template placeholder
 * forms); empty when the form has no such field or the documents cannot be read.
 */
export async function caseDocumentOptions(
  api: CcwisApi,
  definition: FormDefinition,
  subjectType: string,
  subjectId: string,
): Promise<{ key: string; label: string }[]> {
  const uses = definition.sections.some((s) => s.fields.some((f) => f.optionsFrom === CASE_DOCUMENTS));
  if (!uses) return [];
  const rows = await api
    .documentsGet<{ id: string; title: string }[]>(`?subjectType=${subjectType}&subjectId=${subjectId}`)
    .catch(() => []);
  return rows.map((d) => ({ key: d.id, label: d.title }));
}
