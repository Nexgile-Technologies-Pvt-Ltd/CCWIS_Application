import type { WorkflowDefinition } from '@ccwis/engine-workflow';
import { PERMISSIONS } from '../../authz/authz.api.js';

/**
 * The governance path for configuration (phase 2 §5.1; ADR-0004), expressed as a workflow
 * definition and run by the same engine as every other workflow (PR2).
 *
 * The engine's "roles" here are capabilities: the actor is described by the permission keys it
 * holds at `use` or higher, so the definition names no agency-specific role (PR10).
 */
export const CHANGE_PACKAGE_WORKFLOW: WorkflowDefinition = {
  key: 'config.change-package',
  version: 1,
  initial: 'draft',
  states: [
    { key: 'draft', label: 'Draft' },
    { key: 'submitted', label: 'Submitted for approval' },
    { key: 'returned', label: 'Returned to author' },
    { key: 'approved', label: 'Approved' },
    { key: 'promoted', label: 'Promoted', terminal: true },
  ],
  transitions: [
    {
      action: 'submit',
      from: ['draft', 'returned'],
      to: 'submitted',
      roles: [PERMISSIONS.configPackageAuthor],
      guards: ['has-versions', 'references-resolve'],
    },
    {
      action: 'return',
      from: ['submitted'],
      to: 'returned',
      roles: [PERMISSIONS.configPackageApprove],
    },
    {
      action: 'approve',
      from: ['submitted'],
      to: 'approved',
      approval: { approverRoles: [PERMISSIONS.configPackageApprove] },
    },
    {
      action: 'promote',
      from: ['approved'],
      to: 'promoted',
      roles: [PERMISSIONS.configPackagePromote],
    },
  ],
};
