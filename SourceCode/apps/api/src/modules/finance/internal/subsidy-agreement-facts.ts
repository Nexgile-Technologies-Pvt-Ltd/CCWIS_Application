import type { ErrorDetail } from '@ccwis/contracts';
import { NotFoundError } from '@ccwis/contracts';
import { subsidyAgreement } from '@ccwis/db';
import { codeTables, type FormDefinition, type FormResponse, validateResponse } from '@ccwis/engine-forms';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf } from '../../authz/authz.api.js';
import {
  assertCanReadCase,
  canReadCase,
  SERVICE_CASES,
  type ServiceCases,
} from '../../casework/casework.api.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { COURT_READER, type CourtReader } from '../../court/court.api.js';
import {
  DOCUMENT_SUBJECTS,
  type Permissions,
  SUBJECT_ACCESS_REGISTRY,
  type SubjectAccessRegistry,
} from '../../documents/documents.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { adoptionAgreementProblems } from './adoption-subsidy-rules.js';
import { agreementProblems, type GuardProblem } from './subsidy-agreement-rules.js';
import { SUBSIDY_TABLES } from './subsidy-parameters.js';

type Row = typeof subsidyAgreement.$inferSelect;
const CHECKLIST_FORM = 'finance.gap-finalization-checklist';
const CG_ORDER = 'guardianship-granted';
/** Who reads agreements beyond the case's own read rule (the finance agreement oversight grant). */
export const AGREEMENT_OVERSIGHT = ['finance.agreement.approve'];

/**
 * Increment 274: what the guardianship agreement's guards, its page and its documents read — the
 * order of custody and guardianship (D3), the finalization checklist's problems, the guard problems,
 * the program's agreement types and the read rule of the agreement (the case's).
 */
@Injectable()
export class SubsidyAgreementFacts implements OnModuleInit {
  constructor(
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(COURT_READER) private readonly court: CourtReader,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(SUBJECT_ACCESS_REGISTRY) private readonly subjects: SubjectAccessRegistry,
  ) {}

  onModuleInit(): void {
    // GAP1-33, GAP1-36: the signed agreement's documents follow the agreement's (the case's) read rule.
    this.subjects.register({
      subjectTypes: [DOCUMENT_SUBJECTS.subsidyAgreement],
      assertCanRead: async (tx, id, permissions) => {
        if (!(await this.canRead(tx, id, permissions))) throw new NotFoundError('Agreement not found');
      },
    });
  }

  /** D3: the date of the child's order of custody and guardianship on the case, if recorded. */
  async orderOn(tx: Tx, caseId: string, childPersonId: string): Promise<string | null> {
    const orders = await this.court.ordersForChild(tx, caseId, childPersonId);
    return orders.find((o) => o.type === CG_ORDER)?.orderedOn ?? null;
  }

  /** Whether the session user may read the agreement (the service case's read rule). */
  async canRead(tx: Tx, id: string, permissions: Permissions): Promise<boolean> {
    const [row] = await tx.db
      .select({ caseId: subsidyAgreement.caseId })
      .from(subsidyAgreement)
      .where(eq(subsidyAgreement.id, id));
    if (!row) return false;
    const caps = capabilitiesOf(permissions);
    const ctx = await this.cases.context(tx, row.caseId);
    return canReadCase(ctx, tx.actor, caps, {
      oversight: AGREEMENT_OVERSIGHT,
      granted: await this.cases.hasReadGrant(tx, row.caseId, caps),
    });
  }

  async assertCanReadCase(tx: Tx, caseId: string, caps: readonly string[]) {
    const ctx = await this.cases.context(tx, caseId);
    assertCanReadCase(ctx, tx.actor, caps, {
      oversight: AGREEMENT_OVERSIGHT,
      granted: await this.cases.hasReadGrant(tx, caseId, caps),
    });
    return ctx;
  }

  checklistForm(tx: Tx): Promise<{ definition: FormDefinition; version: number }> {
    return this.defs.form(tx, CHECKLIST_FORM);
  }

  /** Every problem of the finalization checklist answers (missing answers included). */
  async checklistProblems(tx: Tx, answers: FormResponse): Promise<ErrorDetail[]> {
    const { definition } = await this.checklistForm(tx);
    const options = new Map<string, string[]>();
    for (const t of codeTables(definition)) options.set(t, await this.codes.keys(tx, t));
    return validateResponse(definition, answers, (t) => options.get(t) ?? []);
  }

  /** The program's agreement types (`finance.subsidy-agreement-type`, rules are data). */
  async typesOf(tx: Tx, program: string): Promise<string[]> {
    const table = await this.defs.rule(tx, SUBSIDY_TABLES.agreementType);
    return table.rules.flatMap((r) => {
      const eq = (r.when[0] as { eq?: unknown } | undefined)?.eq;
      return r.then['program'] === program && typeof eq === 'string' ? [eq] : [];
    });
  }

  /** The guard problems of the agreement as it is saved. */
  async problems(tx: Tx, row: Row): Promise<GuardProblem[]> {
    const types = await this.typesOf(tx, row.program);
    // Increment 282: the adoption agreement has its own required fields (no finalization checklist).
    if (row.program === 'adoption')
      return adoptionAgreementProblems(row, Boolean(row.agreementType && types.includes(row.agreementType)));
    const checklist = await this.checklistProblems(tx, row.checklistAnswers as FormResponse);
    return agreementProblems(row, Boolean(row.agreementType && types.includes(row.agreementType)), checklist);
  }

  /** The case's agreements of the program, newest first. */
  list(tx: Tx, caseId: string, program: string) {
    return tx.db
      .select()
      .from(subsidyAgreement)
      .where(and(eq(subsidyAgreement.caseId, caseId), eq(subsidyAgreement.program, program)))
      .orderBy(desc(subsidyAgreement.createdAt));
  }
}
