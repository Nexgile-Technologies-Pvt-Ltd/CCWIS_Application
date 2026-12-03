import { createDatabase } from '../driver';
import { MIGRATIONS, migrate } from '../schema';
import { createSqlJsDriver } from '../testing/sqljs-driver';
import { caseHasUnsent, registerCaseUnsentCheck } from './outbox';

/** MOB-BRF-05: a case leaves the device only after its work, in the outbox or held by a feature, has gone. */
it('counts a feature’s unsent work for the case, besides the outbox', async () => {
  const db = createDatabase(await createSqlJsDriver());
  await migrate(db, MIGRATIONS);
  const uploading = new Set(['cps:c1']);
  registerCaseUnsentCheck(async (_db, kind, id) => uploading.has(`${kind}:${id}`));
  expect(await caseHasUnsent(db, 'cps', 'c1')).toBe(true);
  expect(await caseHasUnsent(db, 'cps', 'c2')).toBe(false);
  uploading.clear();
  expect(await caseHasUnsent(db, 'cps', 'c1')).toBe(false);
});
