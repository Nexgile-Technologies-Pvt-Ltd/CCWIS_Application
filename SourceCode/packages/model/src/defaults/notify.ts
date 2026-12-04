import type { DecisionTable } from '@ccwis/engine-rules';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * Increment 162: notifications as configuration (phase 2 §4.6; BR-NOTIF-001…008, BR-CASE-020,
 * BR-INTAKE-052). Agencies cannot invent events, but subscribe to any core event; an agency adds a
 * type, a subscription, a template or an escalation level here, through a change package, without
 * code (BR-NOTIF-003).
 *
 * Audiences (subscriptions and escalation levels):
 *
 * - `assignment:<responsibility>` the open case assignments (primary, family, child, supervisor…);
 * - `payload:<field>` a user id the event carries (submittedBy, assignedTo, workerId);
 * - `capability:<permission key>` and `role:<role key>` every holder, optionally `@area`: only those
 *   whose home unit is in the record's area (the county by default; BR-NOTIF-008);
 * - `owner` the timer's owner (escalation only);
 * - `a|b` the first alternative that yields anyone.
 *
 * Every recipient must also pass the record's own read rule (restricted, sealed, scope).
 */

const ANY = { any: true } as const;
const event = (name: string) => ({ eq: name });

/** Event → type, audience, template, priority and where the record is (`recordField`). */
export const NOTIFY_SUBSCRIPTIONS: DecisionTable = {
  key: 'notify.subscriptions',
  version: 1,
  hitPolicy: 'COLLECT',
  inputs: ['event', 'kind'],
  outputs: ['type', 'audience', 'template', 'priority', 'recordType', 'recordField'],
  rules: [
    {
      // The supervisor the worker chose, else the case supervisor (BR-NOTIF-005; BR-PLACE-004).
      id: 'approval-submitted',
      when: [event('workflow.Approval.Submitted.v1'), ANY],
      then: {
        type: 'approval-request',
        audience: 'payload:assignedTo|assignment:supervisor',
        template: 'approval-request',
        priority: 'normal',
        recordType: '',
        recordField: 'recordId',
      },
    },
    {
      // Plan, placement, IV-E and other decisions reach the worker who submitted (BR-NOTIF-005, BR-ADOPT-006).
      id: 'approval-decided',
      when: [event('workflow.Approval.Decided.v1'), ANY],
      then: {
        type: 'approval-decision',
        audience: 'payload:submittedBy',
        template: 'approval-decision',
        priority: 'normal',
        recordType: '',
        recordField: 'recordId',
      },
    },
    {
      // An intake screened in and assigned (BR-NOTIF-005).
      id: 'investigation-opened',
      when: [event('investigation.Investigation.Opened.v1'), ANY],
      then: {
        type: 'assignment',
        audience: 'assignment:primary',
        template: 'case-assigned',
        priority: 'high',
        recordType: 'investigation.case',
        recordField: 'aggregate',
      },
    },
    {
      // Accepting an assignment notifies the assigning supervisor (BR-CASE-020).
      id: 'investigation-accepted',
      when: [event('investigation.Investigation.Accepted.v1'), ANY],
      then: {
        type: 'case-accepted',
        audience: 'assignment:supervisor',
        template: 'case-accepted',
        priority: 'normal',
        recordType: 'investigation.case',
        recordField: 'aggregate',
      },
    },
    {
      id: 'service-case-assigned',
      when: [event('casework.ServiceCase.Assigned.v1'), ANY],
      then: {
        type: 'assignment',
        audience: 'payload:workerId',
        template: 'case-assigned',
        priority: 'high',
        recordType: 'casework.service-case',
        recordField: 'aggregate',
      },
    },
    {
      id: 'document-signed',
      when: [event('esign.Envelope.Executed.v1'), ANY],
      then: {
        type: 'document-signed',
        audience: 'assignment:family',
        template: 'document-signed',
        priority: 'normal',
        recordType: 'casework.service-case',
        recordField: 'caseId',
      },
    },
    {
      // C15 (CCWIS Field mobile app, MOB-NOTE-04): a scheduled hearing's details changed, or it was
      // continued or cancelled; the case's family worker is told.
      id: 'hearing-changed',
      when: [event('court.Hearing.Changed.v1'), ANY],
      then: {
        type: 'hearing-changed',
        audience: 'assignment:family',
        template: 'hearing-changed',
        priority: 'high',
        recordType: 'casework.service-case',
        recordField: '',
      },
    },
    {
      // Increment 205 (A-19): a follow-up assessment is now due on the case (it is also a due item).
      id: 'assessment-follow-up',
      when: [event('workflow.AssessmentFollowUp.Raised.v1'), ANY],
      then: {
        type: 'assessment-follow-up',
        audience: 'assignment:primary|assignment:family|assignment:child',
        template: 'assessment-follow-up',
        priority: 'normal',
        recordType: '',
        recordField: 'recordId',
      },
    },
  ],
};

/**
 * Templates per key: in-app subject and body; e-mail subject and body. E-mail carries no names
 * (BR-NOTIF-004, PR12): its subject may use only recordLabel, typeLabel, dueDate and count, and its
 * body points the user to CCWIS. Merge fields: title, recordLabel, typeLabel, actorName, status,
 * dueDate, ownerName, count.
 */
const EMAIL_SUBJECT = 'CCWIS: {{typeLabel}} {{recordLabel}}';
const EMAIL_BODY =
  'You have a new notification in CCWIS ({{typeLabel}} {{recordLabel}}). Sign in to CCWIS to read it.';
const template = (id: string, subject: string, body: string) => ({
  id,
  when: [{ eq: id }],
  then: { subject, body, emailSubject: EMAIL_SUBJECT, emailBody: EMAIL_BODY },
});

export const NOTIFY_TEMPLATES: DecisionTable = {
  key: 'notify.templates',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['template'],
  outputs: ['subject', 'body', 'emailSubject', 'emailBody'],
  rules: [
    template(
      'approval-request',
      'Waiting for your approval: {{title}}',
      '{{actorName}} sent {{title}} for your decision.',
    ),
    template('approval-decision', '{{title}}: {{status}}', '{{actorName}} {{status}} {{title}}.'),
    template(
      'case-assigned',
      'Assigned to you: {{recordLabel}}',
      '{{actorName}} assigned {{recordLabel}} to you.',
    ),
    template(
      'case-accepted',
      'Case accepted: {{recordLabel}}',
      '{{actorName}} accepted the assignment of {{recordLabel}}.',
    ),
    template(
      'document-signed',
      'Signed document executed: {{recordLabel}}',
      '{{actorName}} executed a signed document on {{recordLabel}}.',
    ),
    template(
      'assessment-follow-up',
      'Follow-up assessment due: {{recordLabel}}',
      'A follow-up assessment is now due on {{recordLabel}}. It is listed under What is due.',
    ),
    template('timer-due-soon', 'Due soon: {{title}}', '{{title}} is due {{dueDate}}.'),
    template('timer-overdue', 'Overdue: {{title}}', '{{title}} was due {{dueDate}} and is still open.'),
    template(
      'timer-escalation',
      'Overdue in your area: {{title}}',
      '{{title}} was due {{dueDate}} and is still open. Assigned to {{ownerName}}.',
    ),
    // CCWIS Field mobile app, worker safety (C14; MOB-SAFE-01, MOB-SAFE-02): {{title}} is the worker,
    // {{time}} the visit's expected end or when the emergency was raised, in the agency's time zone.
    template(
      'hearing-changed',
      'Hearing changed: {{recordLabel}}',
      'The {{title}} hearing on {{recordLabel}} was {{status}}. Open the case for the details.',
    ),
    template(
      'safety-overdue',
      'Overdue visit check-out: {{title}}',
      '{{title}} has not checked out of a visit on {{recordLabel}} that was due to end at {{time}}.',
    ),
    template(
      'sync-conflict',
      'Sync conflict to review: {{title}}',
      'A change {{worker}} made to a {{title}} in CCWIS Field conflicted with a newer copy in CCWIS. Your agency asks an administrator to review it; it waits in the mobile exception queue.',
    ),
    template(
      'safety-emergency',
      'Emergency: {{title}}',
      '{{title}} used the emergency control in CCWIS Field at {{time}}{{called}}.',
    ),
    {
      id: 'digest',
      when: [{ eq: 'digest' }],
      then: {
        subject: '{{count}} new notifications',
        body: 'You have {{count}} new notifications in CCWIS.',
        emailSubject: 'CCWIS: {{count}} new notifications',
        emailBody: 'You have {{count}} new notifications in CCWIS. Sign in to CCWIS to read them.',
      },
    },
  ],
};

/** Per type: mandatory in-app (the user cannot turn it off) and the default e-mail choice. */
const typeRow = (id: string, mandatory: boolean, email: 'off' | 'immediate' | 'daily') => ({
  id,
  when: [{ eq: id }],
  then: { mandatory, email },
});
export const NOTIFY_TYPE_SETTINGS: DecisionTable = {
  key: 'notify.type-settings',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['type'],
  outputs: ['mandatory', 'email'],
  rules: [
    typeRow('approval-request', true, 'off'),
    typeRow('timer-overdue', true, 'immediate'),
    typeRow('timer-escalation', true, 'immediate'),
    typeRow('hearing-changed', false, 'immediate'),
    typeRow('safety-overdue', true, 'immediate'),
    typeRow('safety-emergency', true, 'immediate'),
    typeRow('sync-conflict', false, 'immediate'),
    { id: 'other', when: [ANY], then: { mandatory: false, email: 'off' } },
  ],
};

/**
 * The agency's notification settings. email-enabled: the e-mail channel at all; digest-allowed:
 * users may choose a daily digest; quiet-hours-allowed: users may set quiet hours (e-mail only);
 * digest-hour: the local hour the digest goes out; notify-actor: whether the user who acted is
 * told about their own action (no by default).
 */
export const NOTIFY_SETTINGS: DecisionTable = {
  key: 'notify.settings',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['setting'],
  outputs: ['value'],
  rules: [
    { id: 'email-enabled', when: [{ eq: 'email-enabled' }], then: { value: true } },
    { id: 'digest-allowed', when: [{ eq: 'digest-allowed' }], then: { value: true } },
    { id: 'quiet-hours-allowed', when: [{ eq: 'quiet-hours-allowed' }], then: { value: true } },
    { id: 'digest-hour', when: [{ eq: 'digest-hour' }], then: { value: 7 } },
    { id: 'notify-actor', when: [{ eq: 'notify-actor' }], then: { value: false } },
  ],
};

/** Reminder before a timer is due (hours; 0 = none), by timer key (the part before any ':'). */
export const NOTIFY_TIMER_REMINDERS: DecisionTable = {
  key: 'notify.timer-reminders',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['timer'],
  outputs: ['dueSoonHours'],
  rules: [{ id: 'default', when: [ANY], then: { dueSoonHours: 24 } }],
};

/**
 * Escalation of an overdue timer (P2 §4.6 "notify next level after n hours, up to m levels";
 * BR-INTAKE-052): level 1 when due, to the owner and the case supervisor. An agency adds level 2
 * (for example `role:director@area` after 48 hours) here.
 */
export const NOTIFY_ESCALATION: DecisionTable = {
  key: 'notify.escalation',
  version: 1,
  hitPolicy: 'COLLECT',
  inputs: ['timer'],
  outputs: ['level', 'afterHours', 'audience', 'type', 'template', 'priority'],
  rules: [
    {
      id: 'owner',
      when: [ANY],
      then: {
        level: 1,
        afterHours: 0,
        audience: 'owner',
        type: 'timer-overdue',
        template: 'timer-overdue',
        priority: 'high',
      },
    },
    {
      id: 'supervisor',
      when: [ANY],
      then: {
        level: 1,
        afterHours: 0,
        audience: 'assignment:supervisor',
        type: 'timer-escalation',
        template: 'timer-escalation',
        priority: 'high',
      },
    },
  ],
};

export const NOTIFY_RULES = [
  NOTIFY_SUBSCRIPTIONS,
  NOTIFY_TEMPLATES,
  NOTIFY_TYPE_SETTINGS,
  NOTIFY_SETTINGS,
  NOTIFY_TIMER_REMINDERS,
  NOTIFY_ESCALATION,
] as const;

export const NOTIFY_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    key: 'notification-type',
    label: 'Notification type',
    values: [
      { key: 'approval-request', label: 'Waiting for approval' },
      { key: 'approval-decision', label: 'Approval decision' },
      { key: 'assignment', label: 'Assignment' },
      { key: 'case-accepted', label: 'Case accepted' },
      { key: 'document-signed', label: 'Signed document' },
      { key: 'assessment-follow-up', label: 'Follow-up assessment due' },
      { key: 'timer-due-soon', label: 'Due soon' },
      { key: 'timer-overdue', label: 'Overdue' },
      { key: 'timer-escalation', label: 'Overdue in your area' },
      { key: 'hearing-changed', label: 'Court hearing changed' },
      { key: 'safety-overdue', label: 'Overdue visit check-out' },
      { key: 'safety-emergency', label: 'Emergency' },
      { key: 'sync-conflict', label: 'Sync conflict to review' },
    ],
  },
  {
    key: 'notification-priority',
    label: 'Notification priority',
    values: [
      { key: 'low', label: 'Low' },
      { key: 'normal', label: 'Normal' },
      { key: 'high', label: 'High' },
      { key: 'urgent', label: 'Urgent' },
    ],
  },
];
