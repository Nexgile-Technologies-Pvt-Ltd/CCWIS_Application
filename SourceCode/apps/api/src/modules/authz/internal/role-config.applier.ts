import { role, rolePermission } from '@ccwis/db';
import { Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { RoleConfig, RoleConfigApplier } from '../authz.api.js';

/** Upserts a role and replaces its grants; runs inside the promoting transaction. */
@Injectable()
export class DbRoleConfigApplier implements RoleConfigApplier {
  async apply(tx: Tx, config: RoleConfig): Promise<void> {
    const { db, actor } = tx;
    const [existing] = await db
      .select()
      .from(role)
      .where(and(eq(role.agencyId, actor.agencyId), eq(role.key, config.key)));
    const roleId = existing?.id ?? (await this.insertRole(tx, config));
    if (existing) {
      await db
        .update(role)
        .set({
          name: config.name,
          portal: config.portal,
          updatedBy: actor.userId,
          updatedAt: tx.now,
          version: existing.version + 1,
        })
        .where(eq(role.id, existing.id));
    }
    const before = await db.select().from(rolePermission).where(eq(rolePermission.roleId, roleId));
    // Grants are replaced as a set; rows are revoked by level 'none' rather than deleted (DM8).
    await db
      .update(rolePermission)
      .set({ level: 'none', updatedBy: actor.userId, updatedAt: tx.now })
      .where(eq(rolePermission.roleId, roleId));
    for (const p of config.permissions) {
      await db
        .insert(rolePermission)
        .values({
          agencyId: actor.agencyId,
          roleId,
          permissionKey: p.key,
          level: p.level,
          scope: p.scope,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .onConflictDoUpdate({
          target: [rolePermission.roleId, rolePermission.permissionKey],
          set: { level: p.level, scope: p.scope, updatedBy: actor.userId, updatedAt: tx.now },
        });
    }
    await tx.audit({
      action: 'role.applied',
      entityType: 'authz.role',
      entityId: roleId,
      before,
      after: config,
    });
  }

  private async insertRole(tx: Tx, config: RoleConfig): Promise<string> {
    const [created] = await tx.db
      .insert(role)
      .values({
        agencyId: tx.actor.agencyId,
        key: config.key,
        name: config.name,
        portal: config.portal,
        createdBy: tx.actor.userId,
        updatedBy: tx.actor.userId,
      })
      .returning({ id: role.id });
    if (!created) throw new Error('Role insert returned nothing');
    return created.id;
  }
}
