import { StandInServer } from '../server';
import { runCommand, type CommandContext } from '../commands';
import type { CommandEnvelope } from '../../../../src/core/api/types';
import { uuidv7 } from '../../../../src/core/util/ids';
import { randomBytes } from 'node:crypto';

const random = (n: number) => new Uint8Array(randomBytes(n));
const HOUR = 3_600_000;

function ctxOf(server: StandInServer, username = 'worker1', now = server.now()): CommandContext {
  return { state: server.state, user: server.user(username), deviceId: null, correlationId: 'test-correlation', now, origin: 'http://stand-in.ccwis.test' };
}

function revise(server: StandInServer, kind: 'cps' | 'service', caseId: string, recordId: string, narrative: string, now?: number) {
  const env: CommandEnvelope = {
    commandId: uuidv7(random),
    type: 'contact.revise',
    deviceSeq: 1,
    caseRef: { kind, id: caseId },
    recordId,
    dependsOn: [],
    baseVersion: null,
    capturedAt: new Date().toISOString(),
    deviceClockOffsetMs: 0,
    payload: { narrative },
  };
  return runCommand(ctxOf(server, 'worker1', now), env);
}

describe('stand-in CCWIS: contact.revise follows each CCWIS service (MOB-VIS-07)', () => {
  it('corrects the narrative inside the window and drops the rich note', () => {
    const server = new StandInServer();
    const svc = server.state.cases.find((c) => c.caseLabel === 'Okafor family')!;
    const row = server.state.contacts.find((x) => x.caseId === svc.id && !x.addendumOf)!;
    Object.assign(row, { createdBy: server.user('worker1').id, editableUntil: new Date(server.now() + HOUR).toISOString() });
    const r = revise(server, 'service', svc.id, row.id, 'Corrected text.');
    expect(r.result).toBe('applied');
    expect(r.record).toMatchObject({ mode: 'edited' });
    expect(row.narrative).toBe('Corrected text.');
    expect(row.notes).toBeNull();
  });

  it('adds an addendum after the window: a service-case addendum keeps the visit time, a CPS one takes the time written', () => {
    const server = new StandInServer();
    const svc = server.state.cases.find((c) => c.caseLabel === 'Okafor family')!;
    const svcNote = server.state.contacts.find((x) => x.caseId === svc.id && !x.addendumOf)!;
    expect(revise(server, 'service', svc.id, svcNote.id, 'Service addendum.').record).toMatchObject({ mode: 'addendum' });
    const svcAdd = server.state.contacts.find((x) => x.addendumOf === svcNote.id)!;
    expect(svcAdd.occurredAt).toBe(svcNote.occurredAt);

    const cps = server.state.cases.find((c) => c.kind === 'cps' && c.caseLabel === 'Calder family')!;
    const cpsNote = server.state.contacts.find((x) => x.caseId === cps.id && !x.addendumOf)!;
    Object.assign(cpsNote, { editableUntil: new Date(server.now() - HOUR).toISOString() });
    expect(revise(server, 'cps', cps.id, cpsNote.id, 'CPS addendum.').record).toMatchObject({ mode: 'addendum' });
    const cpsAdd = server.state.contacts.find((x) => x.addendumOf === cpsNote.id)!;
    expect(Math.abs(Date.parse(cpsAdd.occurredAt) - server.now())).toBeLessThan(2000);
    expect(cpsAdd.occurredAt).not.toBe(cpsNote.occurredAt);
  });

  it('refuses an unknown note with each service’s own answer', () => {
    const server = new StandInServer();
    const svc = server.state.cases.find((c) => c.caseLabel === 'Okafor family')!;
    const cps = server.state.cases.find((c) => c.caseLabel === 'Calder family')!;
    const missing = uuidv7(random);
    const a = revise(server, 'service', svc.id, missing, 'x');
    expect(a.result).toBe('rejected');
    expect(a.error).toMatchObject({ message: 'Contact not found on this case.', details: [{ field: 'contactId', code: 'NOT_FOUND', message: 'Contact not found on this case.' }] });
    const b = revise(server, 'cps', cps.id, missing, 'x');
    expect(b.result).toBe('rejected');
    expect(b.error).toMatchObject({ message: 'Contact not found on this case.', details: [] });
  });

  it('refuses to revise a service-case addendum', () => {
    const server = new StandInServer();
    const svc = server.state.cases.find((c) => c.caseLabel === 'Okafor family')!;
    const note = server.state.contacts.find((x) => x.caseId === svc.id && !x.addendumOf)!;
    revise(server, 'service', svc.id, note.id, 'First addendum.');
    const add = server.state.contacts.find((x) => x.addendumOf === note.id)!;
    const r = revise(server, 'service', svc.id, add.id, 'Second.');
    expect(r.error?.details).toEqual([{ field: 'contactId', code: 'ADDENDUM', message: 'Add to the original contact instead.' }]);
  });
});
