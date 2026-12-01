import { NotFoundError } from '@ccwis/contracts';
import { configurationObject, configurationVersion } from '@ccwis/db';
import type { FormDefinition } from '@ccwis/engine-forms';
import { type DecisionResult, type DecisionTable, evaluate, type Scalar } from '@ccwis/engine-rules';
import type { WorkflowDefinition } from '@ccwis/engine-workflow';
import { Injectable } from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { BoundDefinition, DefinitionReader } from '../workflow.api.js';

type ObjectType = 'workflow' | 'rule' | 'form';

/**
 * Reads effective configuration (ADR-0004). Bound versions are immutable, so they are cached per
 * tenant; "current" lookups always hit the database so a promotion is visible immediately.
 */
@Injectable()
export class ConfigDefinitionReader implements DefinitionReader {
  private readonly bound = new Map<string, WorkflowDefinition>();

  async currentWorkflow(tx: Tx, key: string): Promise<BoundDefinition> {
    const { payload, versionNo } = await this.effective(tx, 'workflow', key);
    return { definition: payload as WorkflowDefinition, version: versionNo };
  }

  async workflowAt(tx: Tx, key: string, version: number): Promise<WorkflowDefinition> {
    const cacheKey = `${tx.actor.agencyId}:${key}:${version}`;
    const cached = this.bound.get(cacheKey);
    if (cached) return cached;
    const definition = (await this.at(tx, 'workflow', key, version)) as WorkflowDefinition;
    this.bound.set(cacheKey, definition);
    return definition;
  }

  /** Increment 163: a bound form version (not cached: forms are read less often than workflows). */
  async formAt(tx: Tx, key: string, version: number): Promise<FormDefinition> {
    return (await this.at(tx, 'form', key, version)) as FormDefinition;
  }

  private async at(tx: Tx, type: ObjectType, key: string, version: number): Promise<unknown> {
    const [row] = await tx.db
      .select({ payload: configurationVersion.payload })
      .from(configurationVersion)
      .innerJoin(configurationObject, eq(configurationObject.id, configurationVersion.objectId))
      .where(
        and(
          eq(configurationObject.type, type),
          eq(configurationObject.key, key),
          eq(configurationVersion.versionNo, version),
        ),
      );
    const what = type === 'workflow' ? 'Workflow' : 'Form';
    if (!row) throw new NotFoundError(`${what} ${key} version ${version} is not configured`);
    return row.payload;
  }

  async rule(tx: Tx, key: string): Promise<DecisionTable> {
    return (await this.effective(tx, 'rule', key)).payload as DecisionTable;
  }

  async decide(tx: Tx, key: string, facts: Readonly<Record<string, Scalar>>): Promise<DecisionResult> {
    return evaluate(await this.rule(tx, key), facts);
  }

  async form(tx: Tx, key: string): Promise<{ definition: FormDefinition; version: number }> {
    const { payload, versionNo } = await this.effective(tx, 'form', key);
    return { definition: payload as FormDefinition, version: versionNo };
  }

  private async effective(
    tx: Tx,
    type: ObjectType,
    key: string,
  ): Promise<{ payload: unknown; versionNo: number }> {
    const [row] = await tx.db
      .select({ payload: configurationVersion.payload, versionNo: configurationVersion.versionNo })
      .from(configurationVersion)
      .innerJoin(configurationObject, eq(configurationObject.id, configurationVersion.objectId))
      .where(
        and(
          eq(configurationObject.type, type),
          eq(configurationObject.key, key),
          eq(configurationVersion.status, 'effective'),
        ),
      )
      .orderBy(desc(configurationVersion.versionNo))
      .limit(1);
    if (!row)
      throw new NotFoundError(
        `No effective ${type} "${key}". Load the product defaults (tools/seed-dev.mjs).`,
      );
    return row;
  }
}
