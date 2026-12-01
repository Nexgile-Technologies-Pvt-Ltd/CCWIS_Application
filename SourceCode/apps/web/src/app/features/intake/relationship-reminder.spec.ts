import { describe, expect, it } from 'vitest';
import { relationshipMissing } from './relationship-reminder';
import { relationshipsDone } from './intake-steps';

describe('relationshipMissing (video 1 A1.127, CJAMS relationships reminder)', () => {
  const child = { personId: 'syn-p-child', roles: ['alleged-victim', 'child'] };
  const mother = { personId: 'syn-p-mother', roles: ['alleged-maltreator', 'parent'] };
  it('asks while a victim and a maltreator have no relationship', () => {
    expect(relationshipMissing({ participants: [child, mother] })).toBe(true);
  });
  it('is satisfied by a relationship either way round', () => {
    const rel = [{ personAId: mother.personId, personBId: child.personId }];
    expect(relationshipMissing({ participants: [child, mother], relationships: rel })).toBe(false);
  });
  it('says nothing until both an alleged victim and an alleged maltreator are added', () => {
    expect(relationshipMissing({ participants: [child] })).toBe(false);
  });
});

describe('relationshipsDone (CPS-006, the Relationships tick)', () => {
  const child = { personId: 'syn-p-child', roles: ['alleged-victim', 'child'] };
  const mother = { personId: 'syn-p-mother', roles: ['alleged-maltreator', 'parent'] };
  it('is not done without a recorded relationship', () => {
    expect(relationshipsDone({ participants: [child, mother] })).toBe(false);
  });
  it('is done once the victim and the maltreator are related', () => {
    const rel = [{ personAId: mother.personId, personBId: child.personId }];
    expect(relationshipsDone({ participants: [child, mother], relationships: rel })).toBe(true);
  });
  it('ignores relationships with people who are not on the report', () => {
    const rel = [{ personAId: mother.personId, personBId: 'syn-p-other' }];
    expect(relationshipsDone({ participants: [child, mother], relationships: rel })).toBe(false);
  });
});
