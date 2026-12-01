import { ValidationError } from '@ccwis/contracts';
import { Inject, Injectable } from '@nestjs/common';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';

/** Who approves finance requests a finance worker sends (receivables, write-offs, reversals, adjustments). */
export const FINANCE_APPROVER = 'finance.payment.approve';
const ROUTING = 'finance.approval-routing';

/**
 * Increment 168 (S1 r116, r134, r150, r183, CJAMS "Route ... Approval": the worker picks the Finance
 * Supervisor and clicks Assign). The finance supervisors a request can be sent to, and the check of
 * the one chosen. `finance.approval-routing` `pick-approver` says whether naming one is required (the
 * CJAMS behaviour and the product default) or optional (the shared queue).
 */
@Injectable()
export class FinanceApprovers {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
  ) {}

  /** The finance supervisors the actor can send a request to (never the actor). */
  choices(actor: ActorContext) {
    return this.uow.run(actor, async (tx) => ({
      required: await this.required(tx),
      approvers: await this.list(tx, actor.userId),
    }));
  }

  /**
   * The approver to assign the request to (null: the shared queue). Refuses a missing choice when
   * the agency requires one, and anyone who is not a finance supervisor or is the submitter.
   */
  async route(tx: Tx, approverId: string | undefined): Promise<string | null> {
    const bad = (message: string) =>
      new ValidationError(message, [{ field: 'approverId', code: 'INVALID', message }]);
    if (!approverId) {
      if (await this.required(tx)) throw bad('Choose the finance supervisor to send this to.');
      return null;
    }
    const allowed = await this.list(tx, tx.actor.userId);
    if (!allowed.some((u) => u.id === approverId))
      throw bad('Send it to a finance supervisor other than yourself.');
    return approverId;
  }

  private async required(tx: Tx): Promise<boolean> {
    const r = await this.defs.decide(tx, ROUTING, { parameter: 'pick-approver' });
    return String(r.outputs[0]?.['value'] ?? 'optional') === 'required';
  }

  private async list(tx: Tx, self: string) {
    const all = await this.users.withCapability(tx, FINANCE_APPROVER);
    return all
      .filter((u) => u.id !== self)
      .map((u) => ({ id: u.id, name: u.displayName, unit: u.unit ?? null }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }
}
