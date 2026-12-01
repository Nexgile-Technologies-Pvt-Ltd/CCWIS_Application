import { ValidationError } from '@ccwis/contracts';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { assertCodes, type CodeTableReader } from '../../config/config.api.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';
import { purposeFields } from './report-config.js';

/**
 * Increment 190 (ROH-18; CJAMS Risk of Harm document image10): the supervisor's Decision "Status *"
 * ("Accepted") recorded with the approval. The purpose's `supervisorStatusTable`
 * (intake.purpose-fields) names the list; a purpose without one records no status. A list of one
 * value is that value when none is sent; otherwise the supervisor chooses.
 */
export async function supervisorStatusFor(
  tx: Tx,
  defs: DefinitionReader,
  codes: CodeTableReader,
  purpose: string,
  decision: string,
  status: string | undefined,
): Promise<string | null> {
  if (decision !== 'screen-in') return null;
  const table = (await purposeFields(tx, defs, purpose)).supervisorStatusTable;
  if (!table) return null;
  if (!status) {
    const values = await codes.values(tx, table);
    if (values.length === 1 && values[0]) return values[0].key;
    const message = 'Choose the Status of the decision.';
    throw new ValidationError(message, [{ field: 'supervisorStatus', code: 'REQUIRED', message }]);
  }
  await assertCodes(tx, codes, [{ field: 'supervisorStatus', table, value: status }]);
  return status;
}
