import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto';
import {
  ConcurrencyConflictError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from '@ccwis/contracts';
import { vendor } from '@ccwis/db';
import { type Actor, assertCanApprove, planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, asc, eq, ne } from 'drizzle-orm';
import { APP_CONFIG, type AppConfig } from '../../../infrastructure/app-config.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { PROVIDER_DIRECTORY, type ProviderDirectory } from '../../provider/provider.api.js';
import {
  addHours,
  APPROVAL_QUEUE,
  APPROVAL_REGISTRY,
  type ApprovalDecision,
  type ApprovalQueue,
  type ApprovalRegistry,
  DEFINITION_READER,
  type DefinitionReader,
  type PendingApproval,
} from '../../workflow/workflow.api.js';
import { FINANCE_EVENTS } from '../finance.api.js';
import { assertPayableCategories, cleanCategories } from './vendor-categories.js';

const WORKFLOW = 'finance.vendor';
const KIND = 'finance.vendor';
export const VENDOR_RECORD = 'finance.vendors';

export interface VendorInput {
  readonly legalName: string;
  readonly tinType: string;
  readonly tin: string;
  readonly address: string;
  readonly remittance?: string | undefined;
  readonly providerRefId?: string | undefined;
  /** Why a vendor with the same name is not a duplicate (FR7.89). */
  readonly duplicateReason?: string | undefined;
  /** Increment 186 (FIN-VEN-9): the payee's 1099 defaults. */
  readonly reportable1099?: boolean | undefined;
  readonly type1099?: string | undefined;
  /** Increment 187 (FIN-VEN-7): code table `provider-category`, several allowed. */
  readonly categories?: readonly string[] | undefined;
}

type Row = typeof vendor.$inferSelect;

/** Lower case, no punctuation, no company suffix: "SYN Learning Center, LLC" → "syn learning center". */
export function normalizeVendorName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\b(llc|inc|incorporated|co|corp|corporation|ltd|company|the)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * The vendor register (Minnesota RFP flow `mn-wf-vendor-registration`; FR7.89 duplicate control,
 * FR7.92, FR8.21 no payment to an incomplete identity; increment 71; D-4 separate from placement
 * providers but linkable, D-5 held here and synced to SWIFT later, D-6 tax ids encrypted and masked
 * with an audited reveal). Tax ids are stored AES-256-GCM encrypted with \`VENDOR_TIN_KEY\`; an HMAC
 * finds duplicates without decrypting.
 */
@Injectable()
export class Vendors implements OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(PROVIDER_DIRECTORY) private readonly providers: ProviderDirectory,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(APPROVAL_REGISTRY) private readonly registry: ApprovalRegistry,
  ) {}

  onModuleInit(): void {
    this.registry.register({ kinds: [KIND], decide: (tx, r, d, n, a) => this.decide(tx, r, d, n, a) });
  }

  private key(): Buffer {
    const secret = this.config.VENDOR_TIN_KEY;
    if (!secret)
      throw new InvalidTransitionError('The vendor tax id key is not configured (VENDOR_TIN_KEY).');
    return createHash('sha256').update(secret).digest();
  }

  private encrypt(tin: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key(), iv);
    const data = Buffer.concat([cipher.update(tin, 'utf8'), cipher.final()]);
    return [iv, cipher.getAuthTag(), data].map((b) => b.toString('base64')).join(':');
  }

  private decrypt(stored: string): string {
    const [iv, tag, data] = stored.split(':').map((p) => Buffer.from(p, 'base64'));
    const decipher = createDecipheriv('aes-256-gcm', this.key(), iv!);
    decipher.setAuthTag(tag!);
    return Buffer.concat([decipher.update(data!), decipher.final()]).toString('utf8');
  }

  private hash(tin: string): string {
    return createHmac('sha256', this.key()).update(tin).digest('hex');
  }

  /** Increment 186 (S1 r106 FEIN/Tax ID search): the hash a search matches, never the tax id. */
  tinHashOf(digits: string): string {
    return this.hash(digits);
  }

  /** Never the tax id: its last four digits only. */
  private view(r: Row) {
    const { tinEncrypted: _e, tinHash: _h, ...rest } = r;
    return { ...rest, tinMasked: `•••-••-${r.tinLast4}` };
  }

  list(actor: ActorContext) {
    return this.uow.run(actor, async (tx) => {
      const providers = new Map((await this.providers.list(tx)).map((p) => [p.id, p.name]));
      return (await tx.db.select().from(vendor).orderBy(asc(vendor.legalName)).limit(500)).map((r) => ({
        ...this.view(r),
        providerName: r.providerRefId ? (providers.get(r.providerRefId) ?? null) : null,
      }));
    });
  }

  /** Placement providers a vendor can be linked to (increment 77, D-4). */
  providerChoices(actor: ActorContext) {
    return this.uow.run(actor, async (tx) =>
      (await this.providers.list(tx)).map((p) => ({ id: p.id, name: p.name })),
    );
  }

  /**
   * Increment 168 (FD 14 image 1: Provider Name, Provider ID, Payee Address): the active vendors a
   * purchase can name, with the number and the payee address only (never the tax id).
   */
  async activeChoices(tx: Tx) {
    const rows = await tx.db
      .select({
        id: vendor.id,
        legalName: vendor.legalName,
        vendorNumber: vendor.vendorNumber,
        address: vendor.address,
        // Demo validation of video 15 (OOH-42): the linked placement provider (D-4), so a purchase
        // authorization opened from a vendor service in the service log finds its vendor.
        providerRefId: vendor.providerRefId,
      })
      .from(vendor)
      .where(eq(vendor.status, 'active'))
      .orderBy(asc(vendor.legalName))
      .limit(500);
    return rows.filter((r) => r.vendorNumber);
  }

  /** Active vendors, for choosing one to pay (increment 72). */
  async active(tx: Tx, id: string): Promise<Row> {
    const row = await this.load(tx, id);
    if (row.status !== 'active' || !row.vendorNumber)
      throw new InvalidTransitionError(
        `${row.legalName} is not an active vendor with a statewide vendor number.`,
      );
    await assertPayableCategories(tx, this.defs, row);
    return row;
  }

  create(actor: ActorContext, input: VendorInput) {
    return this.uow.run(actor, async (tx) => {
      await assertCodes(tx, this.codes, [
        { field: 'tinType', table: 'vendor-tin-type', value: input.tinType },
      ]);
      const form1099 = await this.form1099(tx, input);
      const categories = await cleanCategories(tx, this.codes, input.categories);
      const tin = input.tin.replace(/\D/g, '');
      if (tin.length !== 9) throw this.bad('tin', 'A tax id has nine digits.');
      const tinHash = this.hash(tin);
      const [sameTin] = await tx.db
        .select({ name: vendor.legalName })
        .from(vendor)
        .where(eq(vendor.tinHash, tinHash));
      if (sameTin) throw this.bad('tin', `This tax id is already registered to ${sameTin.name}.`);
      const normalizedName = normalizeVendorName(input.legalName);
      const [sameName] = await tx.db
        .select({ name: vendor.legalName })
        .from(vendor)
        .where(eq(vendor.normalizedName, normalizedName));
      if (sameName && !input.duplicateReason?.trim())
        throw new ConcurrencyConflictError('A vendor with this name may already exist.', [
          { field: 'duplicateReason', code: 'POSSIBLE_DUPLICATE', message: `${sameName.name} is registered` },
        ]);
      if (input.providerRefId) await this.providers.get(tx, input.providerRefId);
      const { definition, version } = await this.defs.currentWorkflow(tx, WORKFLOW);
      const [row] = await tx.db
        .insert(vendor)
        .values({
          agencyId: actor.agencyId,
          legalName: input.legalName.trim(),
          normalizedName,
          tinEncrypted: this.encrypt(tin),
          tinHash,
          tinLast4: tin.slice(-4),
          tinType: input.tinType,
          address: input.address.trim(),
          remittance: input.remittance?.trim() || null,
          providerRefId: input.providerRefId ?? null,
          ...form1099,
          categories,
          status: definition.initial,
          workflowVersion: version,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      await tx.audit({
        action: 'finance.vendor-registered',
        entityType: VENDOR_RECORD,
        entityId: row!.id,
        after: {
          legalName: row!.legalName,
          tinLast4: row!.tinLast4,
          duplicateReason: input.duplicateReason ?? null,
        },
      });
      return this.view(row!);
    });
  }

  submit(actor: ActorContext, id: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.load(tx, id);
      const next = await this.plan(tx, row, 'submit', { userId: actor.userId, roles: caps });
      await this.save(tx, row, { status: next });
      await this.approvals.submit(tx, {
        subjectType: KIND,
        subjectId: id,
        recordType: VENDOR_RECORD,
        recordId: id,
        kind: KIND,
        title: `Vendor registration · ${row.legalName}`.slice(0, 120),
        summary: `Tax id •••-••-${row.tinLast4} · ${row.address}`.slice(0, 120),
        dueAt: addHours(tx.now, 72),
      });
      return this.view(await this.load(tx, id));
    });
  }

  recordNumber(actor: ActorContext, id: string, vendorNumber: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.load(tx, id);
      const next = await this.plan(tx, row, 'record-number', { userId: actor.userId, roles: caps });
      const [taken] = await tx.db
        .select({ name: vendor.legalName })
        .from(vendor)
        .where(and(eq(vendor.vendorNumber, vendorNumber), ne(vendor.id, id)));
      if (taken) throw this.bad('vendorNumber', `Vendor number ${vendorNumber} belongs to ${taken.name}.`);
      await this.save(tx, row, { status: next, vendorNumber });
      await tx.audit({
        action: 'finance.vendor-activated',
        entityType: VENDOR_RECORD,
        entityId: id,
        after: { vendorNumber },
      });
      return this.view(await this.load(tx, id));
    });
  }

  setActive(
    actor: ActorContext,
    id: string,
    active: boolean,
    reason: string | undefined,
    caps: readonly string[],
  ) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.load(tx, id);
      const next = await this.plan(tx, row, active ? 'reactivate' : 'deactivate', {
        userId: actor.userId,
        roles: caps,
      });
      if (!active && !reason?.trim())
        throw this.bad('reason', 'Give the reason for deactivating the vendor.');
      await this.save(tx, row, { status: next, inactiveReason: active ? null : reason!.trim() });
      await tx.audit({
        action: `finance.vendor-${active ? 'reactivated' : 'deactivated'}`,
        entityType: VENDOR_RECORD,
        entityId: id,
        after: { reason },
      });
      return this.view(await this.load(tx, id));
    });
  }

  /** Increment 186 (FIN-VEN-9; M2 finance-payee-setup): the payee's 1099 Reportable and 1099 Type. */
  set1099(actor: ActorContext, id: string, input: Pick<VendorInput, 'reportable1099' | 'type1099'>) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.load(tx, id);
      const form1099 = await this.form1099(tx, input);
      await this.save(tx, row, form1099);
      await tx.audit({
        action: 'finance.vendor-1099-set',
        entityType: VENDOR_RECORD,
        entityId: id,
        before: { reportable1099: row.reportable1099, type1099: row.type1099 },
        after: form1099,
      });
      return this.view(await this.load(tx, id));
    });
  }

  /** A reportable payee names its 1099 type; one not reportable is "Not Applicable". */
  private async form1099(tx: Tx, input: Pick<VendorInput, 'reportable1099' | 'type1099'>) {
    const reportable1099 = Boolean(input.reportable1099);
    const type1099 = reportable1099 ? (input.type1099 ?? '') : 'not-applicable';
    await assertCodes(tx, this.codes, [{ field: 'type1099', table: 'form-1099-type', value: type1099 }]);
    if (reportable1099 && type1099 === 'not-applicable')
      throw this.bad('type1099', 'Choose the 1099 type of a reportable payee.');
    return { reportable1099, type1099 };
  }

  /** The full tax id, for staff with the reveal permission; every reveal is audited (D-6). */
  reveal(actor: ActorContext, id: string) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.load(tx, id);
      await tx.audit({
        action: 'finance.vendor-tin-revealed',
        entityType: VENDOR_RECORD,
        entityId: id,
        after: {},
      });
      return { id, tin: this.decrypt(row.tinEncrypted) };
    });
  }

  private async decide(
    tx: Tx,
    request: PendingApproval,
    decision: ApprovalDecision,
    note: string | undefined,
    actor: Actor,
  ) {
    const row = await this.load(tx, request.subjectId);
    const definition = await this.defs.workflowAt(tx, WORKFLOW, row.workflowVersion);
    if (decision === 'approve') {
      assertCanApprove(definition, 'approve', request.submittedBy, actor);
      await this.save(tx, row, { status: planTransition(definition, row.status, 'approve', actor).to });
      // D-5: the statewide number comes from SWIFT; the interface consumes this event later.
      await tx.publish({
        name: FINANCE_EVENTS.vendorNumberRequested,
        aggregateId: row.id,
        payload: { legalName: row.legalName },
      });
    } else {
      if (!note?.trim()) throw new ValidationError('Give the reason for returning the registration.', []);
      await this.save(tx, row, { status: planTransition(definition, row.status, 'return', actor).to });
    }
    await tx.audit({
      action: `finance.vendor-${decision === 'approve' ? 'approved' : 'returned'}`,
      entityType: VENDOR_RECORD,
      entityId: row.id,
      after: { note },
    });
  }

  private bad(field: string, message: string) {
    return new ValidationError(message, [{ field, code: 'INVALID', message }]);
  }

  private async plan(tx: Tx, row: Row, action: string, actor: Actor) {
    const definition = await this.defs.workflowAt(tx, WORKFLOW, row.workflowVersion);
    return planTransition(definition, row.status, action, actor).to;
  }

  private async load(tx: Tx, id: string): Promise<Row> {
    const [row] = await tx.db.select().from(vendor).where(eq(vendor.id, id));
    if (!row) throw new NotFoundError('Vendor not found');
    return row;
  }

  private async save(tx: Tx, row: Row, changes: Partial<Row>) {
    await tx.db
      .update(vendor)
      .set({ ...changes, version: row.version + 1, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(eq(vendor.id, row.id));
  }
}
