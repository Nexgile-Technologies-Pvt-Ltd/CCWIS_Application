import type { guardianship } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import { PROVIDER_DIRECTORY, type ProviderDirectory } from '../../provider/provider.api.js';
import {
  APPROVAL_QUEUE,
  type ApprovalQueue,
  DEFINITION_READER,
  type DefinitionReader,
} from '../../workflow/workflow.api.js';
import { guardianPlacement } from './guardianship-placement.js';

type Row = typeof guardianship.$inferSelect;
const DISCLOSURE_FORM = 'casework.gap-disclosure';
const DISCLOSURE_KIND = 'casework.gap-disclosure';
const APPLICATION_FORM = 'casework.gap-application';
/** The application's relationship answers of the primary and secondary guardians. */
const RELATIONSHIP = { primary: 'primaryRelationship', secondary: 'secondaryRelationship' } as const;

/**
 * Increment 189 (GAP-14; FD 06 ¶73-75, img2/img12/img1, S-GAP r85-87): what the CJAMS Disclosure
 * Checklist fills in around its items: the guardian's provider ID, the primary and secondary
 * guardians' names and dates of birth (the provider's first and second caregivers), who entered the
 * checklist, and the history grid (each save, each request to the supervisor and its decision).
 */
@Injectable()
export class GuardianshipDisclosureInfo {
  constructor(
    @Inject(PROVIDER_DIRECTORY) private readonly providers: ProviderDirectory,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
  ) {}

  /**
   * Increment 270 (GAP2-8): each guardian's relationship to the child, as the application gives it
   * (labelled from the code table of the application's field).
   */
  private async relationships(tx: Tx, row: Row): Promise<Record<'primary' | 'secondary', string | null>> {
    const none = { primary: null, secondary: null };
    if (!row.applicationResponseId) return none;
    const answers = (await this.responses.get(tx, row.applicationResponseId)).answers;
    const fields = (await this.defs.form(tx, APPLICATION_FORM)).definition.sections.flatMap((x) => x.fields);
    const label = async (key: string) => {
      const value = answers[key];
      const table = fields.find((f) => f.key === key)?.codeTable;
      if (typeof value !== 'string' || !value) return null;
      return table ? ((await this.codes.labelOf(tx, table, value)) ?? value) : value;
    };
    return { primary: await label(RELATIONSHIP.primary), secondary: await label(RELATIONSHIP.secondary) };
  }

  async info(tx: Tx, row: Row) {
    // Increment 270: the guardian's home, else the child's placement provider (the video's guardians).
    const providerId = row.guardianProviderId ?? (await guardianPlacement(tx, row))?.providerRefId ?? null;
    const provider = providerId ? await this.providers.get(tx, providerId) : null;
    const relationship = await this.relationships(tx, row);
    const [household] = provider ? await this.providers.households(tx, [provider.id]) : [];
    const guardians = (household?.members ?? [])
      .filter((m) => m.caregiverPosition !== null && !m.toOn)
      .map((m) => {
        const position = m.caregiverPosition === 1 ? ('primary' as const) : ('secondary' as const);
        return {
          position,
          name: [m.givenName, m.familyName].filter(Boolean).join(' ') || null,
          birthDate: m.birthDate,
          relationship: relationship[position],
        };
      });
    const saves = (await this.responses.list(tx, 'casework.guardianship', row.id)).filter(
      (r) => r.formKey === DISCLOSURE_FORM,
    );
    const requests = (await this.approvals.historyFor(tx, [row.caseId])).filter(
      (h) => h.kind === DISCLOSURE_KIND && h.subjectId === row.id,
    );
    const pending = requests.find((r) => r.status === 'pending');
    const ids = [
      ...saves.map((s) => s.completedBy),
      ...requests.flatMap((r) => [r.submittedBy, ...(r.decidedBy ? [r.decidedBy] : [])]),
    ];
    const names = await this.users.names(tx, [...new Set(ids)]);
    const who = (id: string | null) => (id ? (names[id] ?? 'Unknown user') : null);
    const history = [
      ...saves.map((s) => ({ at: s.completedAt, by: who(s.completedBy), event: 'Saved', note: null })),
      ...requests.flatMap((r) => [
        { at: r.submittedAt, by: who(r.submittedBy), event: 'Sent for approval', note: null },
        ...(r.decidedAt
          ? [
              {
                at: r.decidedAt,
                by: who(r.decidedBy),
                // Increment 270 (GAP2-14): the supervisor approves or denies.
                event: r.status === 'approved' ? 'Approved' : 'Denied',
                note: r.note,
              },
            ]
          : []),
      ]),
    ].sort((a, b) => b.at.localeCompare(a.at));
    return {
      providerId: provider?.externalId ?? null,
      providerName: provider?.name ?? null,
      guardians,
      enteredBy: saves.length ? who(saves[saves.length - 1]!.completedBy) : null,
      /**
       * The checklist waiting for the supervisor, so the step page can decide it like the
       * application, agreement and rate (found by the live walk); the decision itself goes through
       * the approval inbox's decide, which checks who may decide.
       */
      pending: pending
        ? { id: pending.id, version: pending.version ?? 0, submittedBy: pending.submittedBy }
        : null,
      history,
    };
  }
}
