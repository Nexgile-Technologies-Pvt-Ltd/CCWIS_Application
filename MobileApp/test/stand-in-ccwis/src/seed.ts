import type { CasePerson, PersonSummary } from '../../../src/core/api/types';
import { uuidv7 } from '../../../src/core/util/ids';
import { textToRichNote } from '../../../src/core/domain/contact-note-rules';
import { toZonedIso } from '../../../src/core/util/time';
import { defaultReferenceData } from './codes';
import { emptyState, nextNumber, type StandInCase, type StandInContact, type StandInState, type StandInUser } from './state';

/**
 * Synthetic data only (MOB-SEC-12): invented people, addresses and phone numbers (555 numbers).
 * Deterministic for a given seed, so tests can rely on it.
 */
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export const SEED_USERS = {
  worker: 'worker1',
  worker2: 'worker2',
  supervisor: 'supervisor1',
} as const;

const PERMS_WORKER = {
  'mobile.app.use': 'use',
  'investigation.case.use': 'use',
  'casework.case.use': 'use',
  'documents.document.use': 'use',
};

/** A feature's seed step: adds its own synthetic records, code tables, forms or case fields. */
export type SeedStep = (state: StandInState, now: number, ids: { id: () => string; iso: (ms: number) => string }) => void;
const seedSteps: SeedStep[] = [];

/** Features register seed steps from test/stand-in-ccwis/src/features/<feature>.ts; they run after the core seed. */
export function registerSeed(step: SeedStep): void {
  seedSteps.push(step);
}

export function seedState(now: number = Date.now(), seed = 42): StandInState {
  const rand = prng(seed);
  const bytes = (n: number) => Uint8Array.from({ length: n }, () => Math.floor(rand() * 256));
  let tick = now - 400 * DAY;
  const id = () => uuidv7(bytes, (tick += 1000));
  const s = emptyState();
  const tz = s.timeZone;
  const iso = (ms: number) => toZonedIso(ms, tz);

  const user = (username: string, displayName: string, roles: string[], phone: string, extra: Record<string, string> = {}): StandInUser => ({
    id: id(),
    username,
    displayName,
    unit: 'North Region Unit 2',
    roles,
    permissions: { ...PERMS_WORKER, ...extra },
    phone,
    phoneExtension: null,
  });
  const worker = user(SEED_USERS.worker, 'Jordan Ellis', ['caseworker'], '(555) 010-0101');
  const worker2 = user(SEED_USERS.worker2, 'Riley Moreno', ['caseworker'], '(555) 010-0102');
  const supervisor = user(SEED_USERS.supervisor, 'Casey Whitfield', ['supervisor', 'caseworker'], '(555) 010-0150', {
    'workflow.approval.decide': 'use',
  });
  s.users.push(worker, worker2, supervisor);

  let personNo = 0;
  const person = (givenName: string, familyName: string, birthDate: string | null, sex: string | null): PersonSummary => ({
    id: id(),
    personNumber: `P-${String(100200 + ++personNo)}`,
    givenName,
    familyName,
    birthDate,
    sex,
    county: 'Example County',
  });
  const member = (p: PersonSummary, roles: string[], more: Partial<CasePerson> = {}): CasePerson => ({
    personId: p.id,
    roles,
    person: p,
    addresses: [],
    phones: [],
    photoDocumentId: null,
    alerts: [],
    ...more,
  });

  let caseNo = 0;
  const mkCase = (
    kind: 'cps' | 'service',
    family: string,
    people: CasePerson[],
    opts: Partial<StandInCase> = {},
  ): StandInCase => {
    const c: StandInCase = {
      kind,
      id: id(),
      version: 1,
      caseNumber: kind === 'cps' ? `CPS-2026-${String(4100 + ++caseNo)}` : `SVC-2026-${String(7300 + ++caseNo)}`,
      caseLabel: `${family} family`,
      status: 'open',
      statusLabel: kind === 'cps' ? 'Investigation open' : 'Case open',
      pathway: kind === 'cps' ? 'investigation' : null,
      workerId: worker.id,
      supervisorId: supervisor.id,
      startedAt: iso(now - 20 * DAY),
      restricted: false,
      sealed: false,
      people,
      inCarePersonIds: [],
      reportReceivedAt: null,
      intakeSummary: null,
      relatedReports: [],
      warnings: [],
      timers: [],
      nextDue: null,
      visitAddress: null,
      addedBy: [],
      removedBy: [],
      extra: {},
      ...opts,
    };
    s.cases.push(c);
    return c;
  };

  // C19 (MOB-GEO-02, -03): invented points near the synthetic town; a confidential address has none.
  const PLACES: Record<string, { latitude: number; longitude: number }> = {
    '418 Juniper Lane': { latitude: 39.799, longitude: -89.644 },
    '9 Willow Bend Road': { latitude: 39.763, longitude: -89.687 },
    '22 Birch Avenue': { latitude: 39.812, longitude: -89.615 },
    '640 Cedar Row': { latitude: 39.742, longitude: -89.601 },
  };
  const address = (line: string, confidential = false) => ({
    line,
    city: 'Springfield',
    state: 'IL',
    postalCode: '62704',
    confidential,
    current: true,
    latitude: confidential ? null : (PLACES[line]?.latitude ?? null),
    longitude: confidential ? null : (PLACES[line]?.longitude ?? null),
  });

  // ---- CPS 1: report received 2 days ago, face-to-face due tomorrow ------------------------------
  const p1 = person('Mia', 'Calder', '2017-05-14', 'F');
  const p2 = person('Noah', 'Calder', '2020-11-02', 'M');
  const p3 = person('Dana', 'Calder', '1990-03-09', 'F');
  const p4 = person('Lee', 'Varga', '1987-08-21', 'M');
  const cps1 = mkCase(
    'cps',
    'Calder',
    [
      member(p1, ['alleged-victim', 'child'], { addresses: [address('418 Juniper Lane')] }),
      member(p2, ['child', 'household-member'], { addresses: [address('418 Juniper Lane')] }),
      member(p3, ['parent', 'initial-contact-caregiver'], {
        addresses: [address('418 Juniper Lane')],
        phones: [{ number: '(555) 010-2231', kind: 'mobile' }],
      }),
      member(p4, ['alleged-maltreator'], {
        addresses: [address('77 Orchard Court, Apt 3', true)],
        phones: [{ number: '(555) 010-7781', kind: 'mobile' }],
        alerts: [{ kind: 'safety', label: 'Worker safety', detail: 'Large dog at the residence; call ahead.', personId: null }],
      }),
    ],
    {
      reportReceivedAt: iso(now - 2 * DAY),
      startedAt: iso(now - 2 * DAY + 2 * HOUR),
      intakeSummary: {
        reportNumber: 'R-2026-55012',
        receivedAt: iso(now - 2 * DAY),
        narrative: 'Synthetic report: school staff noticed bruising on the child’s forearm.',
        allegations: [{ victimName: 'Mia Calder', maltreatment: 'Physical abuse', maltreatorName: 'Lee Varga' }],
        responseLabel: '24-hour response',
      },
      relatedReports: [
        { id: id(), reportNumber: 'R-2025-31877', receivedAt: iso(now - 300 * DAY), decision: 'Screened out', caseNumber: null, people: ['Dana Calder'] },
      ],
      warnings: [{ kind: 'safety', label: 'Worker safety', detail: 'Large dog at the residence; call ahead.', personId: p4.id }],
      timers: [{ key: 'face-to-face', label: 'Face-to-face with alleged victim', dueAt: iso(now + 1 * DAY) }],
      nextDue: { label: 'Face-to-face with alleged victim', dueAt: iso(now + 1 * DAY) },
      visitAddress: '418 Juniper Lane, Springfield, IL 62704',
    },
  );

  // ---- CPS 2: face-to-face overdue ----------------------------------------------------------------
  const q1 = person('Eli', 'Brandt', '2015-01-30', 'M');
  const q2 = person('Tessa', 'Brandt', '1985-12-12', 'F');
  const cps2 = mkCase(
    'cps',
    'Brandt',
    [
      member(q1, ['alleged-victim', 'child'], { addresses: [address('9 Willow Bend Road')] }),
      member(q2, ['parent', 'alleged-maltreator'], {
        addresses: [address('9 Willow Bend Road')],
        phones: [{ number: '(555) 010-4410', kind: 'home' }],
      }),
    ],
    {
      reportReceivedAt: iso(now - 6 * DAY),
      startedAt: iso(now - 6 * DAY + 3 * HOUR),
      intakeSummary: {
        reportNumber: 'R-2026-54980',
        receivedAt: iso(now - 6 * DAY),
        narrative: 'Synthetic report: child left unsupervised for long periods.',
        allegations: [{ victimName: 'Eli Brandt', maltreatment: 'Neglect', maltreatorName: 'Tessa Brandt' }],
        responseLabel: '5-day response',
      },
      timers: [{ key: 'face-to-face', label: 'Face-to-face with alleged victim', dueAt: iso(now - 1 * DAY) }],
      nextDue: { label: 'Face-to-face with alleged victim', dueAt: iso(now - 1 * DAY) },
      visitAddress: '9 Willow Bend Road, Springfield, IL 62704',
    },
  );

  // ---- Service 1: child in care, visited last month only -------------------------------------------
  const r1 = person('Ava', 'Okafor', '2013-07-19', 'F');
  const r2 = person('Sam', 'Okafor', '2011-02-03', 'M');
  const r3 = person('Grace', 'Okafor', '1982-10-27', 'F');
  const svc1 = mkCase(
    'service',
    'Okafor',
    [
      member(r1, ['child'], { addresses: [address('1502 Maple Street (placement)', true)] }),
      member(r2, ['child'], { addresses: [address('22 Birch Avenue')] }),
      member(r3, ['parent'], { addresses: [address('22 Birch Avenue')], phones: [{ number: '(555) 010-9902', kind: 'mobile' }] }),
    ],
    {
      startedAt: iso(now - 120 * DAY),
      inCarePersonIds: [r1.id],
      timers: [{ key: 'monthly-visit', label: 'Monthly caseworker visit', dueAt: iso(now + 10 * DAY) }],
      nextDue: { label: 'Monthly caseworker visit', dueAt: iso(now + 10 * DAY) },
      visitAddress: '22 Birch Avenue, Springfield, IL 62704',
    },
  );

  // ---- Service 2 ----------------------------------------------------------------------------------
  const t1 = person('Leo', 'Haddad', '2016-09-09', 'M');
  const t2 = person('Nina', 'Haddad', '1992-04-18', 'F');
  const svc2 = mkCase(
    'service',
    'Haddad',
    [
      member(t1, ['child'], { addresses: [address('640 Cedar Row')] }),
      member(t2, ['parent'], { addresses: [address('640 Cedar Row')], phones: [{ number: '(555) 010-3388', kind: 'mobile' }] }),
    ],
    { startedAt: iso(now - 45 * DAY), inCarePersonIds: [t1.id], visitAddress: '640 Cedar Row, Springfield, IL 62704' },
  );

  // ---- Not eligible: restricted CPS case, closed service case, a case of worker2, sealed ----------
  const u1 = person('Ivy', 'Stone', '2019-06-01', 'F');
  mkCase('cps', 'Stone', [member(u1, ['alleged-victim', 'child'])], { restricted: true, reportReceivedAt: iso(now - 3 * DAY) });
  const w1 = person('Owen', 'Price', '2012-12-24', 'M');
  mkCase('service', 'Price', [member(w1, ['child'])], { status: 'closed', statusLabel: 'Closed' });
  const x1 = person('Zoe', 'Lindqvist', '2014-03-15', 'F');
  const x2 = person('Paul', 'Lindqvist', '1980-01-05', 'M');
  // Worker 2's case; worker 1's supervisor can read it and add it to a briefcase (MOB-BRF-02).
  mkCase('cps', 'Lindqvist', [member(x1, ['alleged-victim', 'child']), member(x2, ['parent'])], {
    workerId: worker2.id,
    reportReceivedAt: iso(now - 4 * DAY),
    timers: [{ key: 'face-to-face', label: 'Face-to-face with alleged victim', dueAt: iso(now + 2 * DAY) }],
  });
  const y1 = person('Ben', 'Achterberg', '2010-10-10', 'M');
  mkCase('service', 'Achterberg', [member(y1, ['child'])], { sealed: true });

  // ---- Contacts already in CCWIS --------------------------------------------------------------------
  const contact = (c: StandInCase, at: number, partial: Partial<StandInContact>, author: StandInUser = worker): StandInContact => {
    const narrative = partial.narrative ?? '';
    const row: StandInContact = {
      id: id(),
      caseKind: c.kind,
      caseId: c.id,
      contactNumber: `CN-${String(nextNumber(s, 'contact')).padStart(6, '0')}`,
      type: 'phone',
      purposes: ['case-management'],
      occurredAt: iso(at),
      endedAt: iso(at + 30 * 60_000),
      location: null,
      locationCode: 'agency-office',
      direction: 'initiated',
      completed: true,
      travelMinutes: null,
      participantPersonIds: [],
      subjectPersonIds: [],
      otherPersons: [],
      childSeenAlone: false,
      inResidence: false,
      narrative,
      notes: textToRichNote(narrative),
      source: c.kind === 'cps' ? 'cps' : 'service-case',
      pinned: false,
      createdAt: iso(at + 35 * 60_000),
      createdBy: author.id,
      updatedAt: iso(at + 35 * 60_000),
      version: 0,
      editableUntil: iso(at + 35 * 60_000 + 24 * HOUR),
      addendumOf: null,
      deleted: false,
      ...partial,
    };
    s.contacts.push(row);
    return row;
  };
  contact(cps1, now - 2 * DAY + 3 * HOUR, {
    type: 'phone',
    purposes: ['cps'],
    participantPersonIds: [p3.id],
    subjectPersonIds: [p1.id],
    narrative: 'Called the mother to arrange a home visit. She agreed to a visit within 24 hours.',
  });
  contact(cps2, now - 5 * DAY, {
    type: 'attempted',
    purposes: ['cps'],
    completed: false,
    locationCode: 'family-home',
    participantPersonIds: [q2.id],
    subjectPersonIds: [q1.id],
    narrative: 'Attempted home visit. No one answered; left a card at the door.',
  });
  const monthAgo = now - 32 * DAY;
  contact(svc1, monthAgo, {
    type: 'home-visit',
    purposes: ['caseworker-visit'],
    locationCode: 'placement',
    participantPersonIds: [r1.id],
    subjectPersonIds: [r1.id],
    childSeenAlone: true,
    inResidence: true,
    travelMinutes: 25,
    narrative: 'Monthly visit at the placement. Ava is doing well in school.\n- Reviewed safety plan\n- Discussed weekend visits',
    pinned: true,
  });
  contact(svc2, now - 3 * DAY, {
    type: 'phone',
    purposes: ['case-management'],
    participantPersonIds: [t2.id],
    subjectPersonIds: [t1.id],
    narrative: 'Phone call with the mother about the upcoming family meeting.',
  });
  // An old one outside the 90-day history window: never sent to a device.
  contact(svc1, now - 200 * DAY, {
    participantPersonIds: [r3.id],
    subjectPersonIds: [r1.id],
    narrative: 'Older contact outside the history window.',
  });

  // ---- Approvals for the supervisor (MOB-APPR-01/02) --------------------------------------------------
  s.approvals.push(
    {
      id: id(),
      version: 3,
      kind: 'safety-assessment',
      title: 'Safety assessment: Calder family',
      summary: 'Initial safety assessment submitted for approval.',
      submittedAt: iso(now - 5 * HOUR),
      dueAt: iso(now + 19 * HOUR),
      ownSubmission: false,
      link: `/investigations/${cps1.id}`,
      submittedByName: worker.displayName,
      within: { hours: 24, reason: 'Safety decision', by: iso(now + 19 * HOUR) },
      subjectType: 'investigation',
      subjectId: cps1.id,
      assigneeId: supervisor.id,
      submittedById: worker.id,
      status: 'pending',
    },
    {
      id: id(),
      version: 1,
      kind: 'case-plan',
      title: 'Case plan: Okafor family',
      summary: 'Updated case plan goals for review.',
      submittedAt: iso(now - 2 * DAY),
      dueAt: null,
      ownSubmission: false,
      link: `/service-cases/${svc1.id}`,
      submittedByName: worker.displayName,
      within: null,
      subjectType: 'service-case',
      subjectId: svc1.id,
      assigneeId: supervisor.id,
      submittedById: worker.id,
      status: 'pending',
    },
  );

  // Notifications carry no case details beyond what the worker's own app shows (MOB-SEC-05 for pushes).
  const note = (userId: string, type: string, typeLabel: string, priority: string, subject: string, body: string, recordType: string | null, recordId: string | null, recordLabel: string | null, link: string, receivedAt: number) => ({
    id: id(),
    type,
    typeLabel,
    source: 'system',
    priority,
    subject,
    body,
    recordType,
    recordId,
    recordLabel,
    link,
    dueAt: null,
    receivedAt: iso(receivedAt),
    read: false,
    readAt: null,
    userId,
  });
  s.notifications.push(
    note(worker.id, 'timer.due', 'Timer due', 'high', 'Face-to-face due tomorrow', 'A response timer is due within 24 hours.', 'investigation', cps1.id, cps1.caseNumber, `/investigations/${cps1.id}`, now - 2 * HOUR),
    note(worker.id, 'timer.overdue', 'Timer overdue', 'urgent', 'Face-to-face overdue', 'A response timer is overdue.', 'investigation', cps2.id, cps2.caseNumber, `/investigations/${cps2.id}`, now - 20 * HOUR),
    note(supervisor.id, 'approval.waiting', 'Approval waiting', 'normal', 'Approvals waiting', 'Two items are waiting for your decision.', null, null, null, '/work/approvals', now - HOUR),
  );

  s.referenceData = defaultReferenceData();
  void svc2;
  for (const step of seedSteps) step(s, now, { id, iso });
  return s;
}
