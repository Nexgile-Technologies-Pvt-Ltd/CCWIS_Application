import { ForbiddenError, InvalidTransitionError, ValidationError } from '@ccwis/contracts';
import { describe, expect, it } from 'vitest';
import type { WorkflowDefinition } from './definition.js';
import {
  assertCanApprove,
  availableActions,
  planTransition,
  timerDueAt,
  validateDefinition,
} from './engine.js';

// Synthetic conformance fixture; the CPS-IR definition generated from model2.json replaces it in increment 1.
const intake: WorkflowDefinition = {
  key: 'synthetic.intake',
  version: 1,
  initial: 'received',
  states: [
    {
      key: 'received',
      label: 'Report received',
      timers: [{ key: 'screen-by', after: { hours: 24 }, onElapsed: { kind: 'escalate', to: 'casesup' } }],
    },
    { key: 'pending-approval', label: 'Screening decision pending approval' },
    { key: 'screened-in', label: 'Screened in', terminal: true },
    { key: 'screened-out', label: 'Screened out', terminal: true },
  ],
  transitions: [
    {
      action: 'submit-screening',
      from: ['received'],
      to: 'pending-approval',
      roles: ['intake'],
      guards: ['screening-complete'],
    },
    {
      action: 'approve-screen-in',
      from: ['pending-approval'],
      to: 'screened-in',
      approval: { approverRoles: ['casesup'] },
    },
    {
      action: 'approve-screen-out',
      from: ['pending-approval'],
      to: 'screened-out',
      approval: { approverRoles: ['casesup'] },
    },
  ],
};

const intakeWorker = { userId: 'SYN-U-001', roles: ['intake'] };
const supervisor = { userId: 'SYN-U-002', roles: ['casesup'] };

describe('workflow engine v0 conformance', () => {
  it('accepts a structurally valid definition', () => {
    expect(validateDefinition(intake)).toEqual([]);
  });

  it('reports dangling states', () => {
    const broken = { ...intake, transitions: [{ action: 'x', from: ['nowhere'], to: 'missing' }] };
    expect(validateDefinition(broken)).toHaveLength(2);
  });

  it('lists only the actions the role may take from the current status', () => {
    expect(availableActions(intake, 'received', intakeWorker)).toEqual(['submit-screening']);
    expect(availableActions(intake, 'received', supervisor)).toEqual([]);
  });

  it('plans a transition with the target state timers and the bound version', () => {
    const plan = planTransition(intake, 'received', 'submit-screening', intakeWorker);
    expect(plan).toMatchObject({
      from: 'received',
      to: 'pending-approval',
      definitionVersion: 1,
      approvalRequired: false,
    });
  });

  it('rejects an invalid transition, a wrong role and an unmet guard with typed errors', () => {
    expect(() => planTransition(intake, 'screened-in', 'submit-screening', intakeWorker)).toThrow(
      InvalidTransitionError,
    );
    expect(() => planTransition(intake, 'received', 'submit-screening', supervisor)).toThrow(ForbiddenError);
    expect(() => planTransition(intake, 'received', 'submit-screening', intakeWorker, () => false)).toThrow(
      ValidationError,
    );
  });

  it('PR3: the submitter cannot approve their own submission', () => {
    const selfApprover = { userId: 'SYN-U-002', roles: ['casesup'] };
    expect(() => assertCanApprove(intake, 'approve-screen-in', 'SYN-U-002', selfApprover)).toThrow(
      ForbiddenError,
    );
    expect(() => assertCanApprove(intake, 'approve-screen-in', 'SYN-U-001', supervisor)).not.toThrow();
    expect(() => assertCanApprove(intake, 'approve-screen-in', 'SYN-U-003', intakeWorker)).toThrow(
      ForbiddenError,
    );
  });

  it('computes timer due instants from state entry', () => {
    const timer = intake.states[0]?.timers?.[0];
    expect(timer).toBeDefined();
    expect(timerDueAt(timer!, new Date('2026-10-07T10:00:00Z')).toISOString()).toBe(
      '2026-10-08T10:00:00.000Z',
    );
  });
});
