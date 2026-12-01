import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * The session gives the UI the agency's time zone, so date defaults match the server's "not in the
 * future" checks for a user whose own clock is ahead of the agency (found on localhost, increment 21).
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

describe.skipIf(!url)('Session', () => {
  let t: TestTenant & { users: Record<string, SyntheticUser> };

  beforeAll(async () => {
    t = await startTenant({ intake: ROLE_GRANTS['intake']! }, { intakeWorker: ['intake'] });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('includes the agency time zone', async () => {
    const res = await request(t.app.getHttpServer())
      .get('/api/v1/platform/session')
      .set('Authorization', `Bearer ${await t.token(t.users['intakeWorker']!)}`)
      .expect(200);
    expect(res.body.timeZone).toMatch(/^[A-Za-z_]+\/[A-Za-z_]+/);
    // Increment 112: the user menu shows the role names, team and email.
    // Increment 222: and the work phone (none recorded for this synthetic user).
    expect(res.body.profile).toMatchObject({ roleNames: ['intake'], team: null, phone: null });
    expect(res.body.profile.email).toContain('@');
  });
});
