import { NotFoundError } from '@ccwis/contracts';
import { placementValidation } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { inArray } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { listableCases, SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { PROVIDER_DIRECTORY, type ProviderDirectory } from '../../provider/provider.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { type HistoryRow, type HistorySubject, type PaymentKind, PaymentHistory } from './payment-history.js';
import { payeeVendors } from './vendor-lookup.js';

export interface HistoryFilter {
  readonly paymentType?: PaymentKind | undefined;
  /** Payment Dates From / To (inclusive), YYYY-MM-DD. */
  readonly from?: string | undefined;
  readonly to?: string | undefined;
}

const READ = ['finance.payment.read'];
const ALLOCATION = 'finance.funding-allocation';

/**
 * Increment 187 (FD 14 images 12, 18 and 2): the Client Payment History (FIN-PAY-18), the Funding
 * Source Allocation History (FIN-PAY-19) and the Provider Payment History (FIN-PAY-21). Payments of
 * cases outside the reader's `finance.payment.read` scope, sealed or restricted, are left out and
 * counted (increment 141's quiet note); the reader sees only what the payment lists show.
 */
@Injectable()
export class PaymentHistories {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly history: PaymentHistory,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(PROVIDER_DIRECTORY) private readonly providers: ProviderDirectory,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
  ) {}

  /** FD 14 image 12: client header, case workers and the payment history with its filters. */
  client(actor: ActorContext, personId: string, filter: HistoryFilter, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const client = await this.person(tx, personId);
      const own = await this.cases.casesOfPerson(tx, personId);
      const shown = await listableCases(this.cases, tx, caps, READ, own);
      const contexts = [];
      for (const id of shown.keys()) contexts.push(await this.cases.context(tx, id));
      const names = await this.users.names(
        tx,
        contexts.flatMap((c) => c.familyWorkerId ?? []),
      );
      const caseWorkers = [];
      for (const c of contexts)
        caseWorkers.push({
          caseId: c.id,
          caseNumber: c.caseNumber,
          caseStatus: c.status,
          caseWorkerId: c.familyWorkerId,
          caseWorker: c.familyWorkerId ? (names[c.familyWorkerId] ?? null) : null,
          // The user directory holds no phone number (open question Q187-3).
          phone: null,
          localDepartment: await this.cases.county(tx, c.id),
        });
      const { rows, hidden } = await this.visible(tx, caps, { personId });
      return { client, caseWorkers, hidden, payments: applyFilter(rows, filter).map(publicRow) };
    });
  }

  /** FD 14 image 18: the IV-E funding of each maintenance line, with the federal and state shares. */
  allocations(actor: ActorContext, personId: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const client = await this.person(tx, personId);
      const { rows, hidden } = await this.visible(tx, caps, { personId });
      const lines = rows.filter((r) => r.fundingSource);
      const percent = Number(
        (await this.defs.decide(tx, ALLOCATION, { parameter: 'ive-federal-percent' })).outputs[0]?.[
          'value'
        ] ?? 0,
      );
      const validations = lines.flatMap((r) => r.placementValidationId ?? []);
      const placements = validations.length
        ? await tx.db.select().from(placementValidation).where(inArray(placementValidation.id, validations))
        : [];
      const settings = new Map<string, string>();
      for (const v of placements)
        settings.set(v.id, (await this.cases.placement(tx, v.placementId)).setting ?? '');
      return {
        client,
        hidden,
        federalPercent: percent,
        allocations: lines.map((r) => {
          const federalCents =
            r.fundingSource === 'title-iv-e' ? Math.round((r.totalCents * percent) / 100) : 0;
          return {
            key: r.key,
            // The product stamps a payment's funding when its run is approved (CJAMS Stamping Date).
            stampingDate: r.paymentDate,
            paymentDetailId: r.detailNumber,
            paymentDate: r.paymentDate,
            paymentType: r.paymentType,
            structure: r.placementValidationId ? (settings.get(r.placementValidationId) ?? null) : null,
            serviceFrom: r.serviceFrom,
            serviceTo: r.serviceTo,
            fundingSource: r.fundingSource,
            netCents: r.totalCents,
            federalCents,
            stateCents: r.totalCents - federalCents,
          };
        }),
      };
    });
  }

  /** FD 14 image 2 PROVIDER PAYMENT HISTORY: the payee's payments, summed per Payment ID. */
  provider(actor: ActorContext, providerRefId: string, filter: HistoryFilter, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const p = await this.providers.get(tx, providerRefId);
      const payee = (await payeeVendors(tx, [p.id])).get(p.id) ?? null;
      const { rows, hidden } = await this.visible(tx, caps, { providerRefId });
      const detail = applyFilter(rows, filter);
      const summary = new Map<
        string,
        {
          paymentNumber: string;
          paymentType: string;
          paymentDate: string | null;
          count: number;
          totalCents: number;
        }
      >();
      for (const r of detail.filter((x) => x.paymentNumber)) {
        const s = summary.get(r.paymentNumber!) ?? {
          paymentNumber: r.paymentNumber!,
          paymentType: r.paymentType,
          paymentDate: r.paymentDate,
          count: 0,
          totalCents: 0,
        };
        s.count += 1;
        s.totalCents += r.totalCents;
        summary.set(r.paymentNumber!, s);
      }
      return {
        provider: { id: p.id, externalId: p.externalId, name: p.name, payee },
        hidden,
        summary: [...summary.values()],
        payments: detail.map(publicRow),
      };
    });
  }

  private async person(tx: Tx, personId: string) {
    const [c] = await this.persons.summaries(tx, [personId]);
    if (!c) throw new NotFoundError('Client not found');
    // FD 14 image 12 shows the SSN; the product does not show it here (Q187-4).
    return {
      id: c.id,
      clientId: c.personNumber,
      name: `${c.givenName} ${c.familyName}`,
      birthDate: c.birthDate,
    };
  }

  private async visible(tx: Tx, caps: readonly string[], subject: HistorySubject) {
    const all = await this.history.rows(tx, subject);
    const shown = await listableCases(
      this.cases,
      tx,
      caps,
      READ,
      all.map((r) => r.caseId),
    );
    const rows = all.filter((r) => shown.has(r.caseId));
    return { rows, hidden: all.length - rows.length };
  }
}

function applyFilter(rows: readonly HistoryRow[], f: HistoryFilter): HistoryRow[] {
  return rows.filter(
    (r) =>
      (!f.paymentType || r.paymentType === f.paymentType) &&
      (!f.from || (r.paymentDate ?? '') >= f.from) &&
      (!f.to || (r.paymentDate ?? '9999') <= f.to),
  );
}

/** The row without the ids the screens do not need (the case id stays, for the case links). */
function publicRow(r: HistoryRow) {
  const { placementValidationId: _v, ...rest } = r;
  return rest;
}
