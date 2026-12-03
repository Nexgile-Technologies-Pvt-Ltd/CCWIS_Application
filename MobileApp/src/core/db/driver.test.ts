import { createDatabase } from './driver';
import { createSqlJsDriver } from './testing/sqljs-driver';

describe('change notices', () => {
  afterEach(() => jest.useRealTimers());

  it('sends one notice for the touches of one turn', async () => {
    const db = createDatabase(await createSqlJsDriver());
    const seen: string[][] = [];
    db.onChange((t) => seen.push([...t].sort()));
    db.touch('a');
    db.touch('b', 'a');
    await Promise.resolve();
    expect(seen).toEqual([['a', 'b']]);
    db.touch('c');
    await Promise.resolve();
    expect(seen).toEqual([['a', 'b'], ['c']]);
  });

  it('still sends notices when the timer clock is replaced (screen tests install fake timers per render)', async () => {
    const db = createDatabase(await createSqlJsDriver());
    const seen: string[][] = [];
    db.onChange((t) => seen.push([...t]));
    jest.useFakeTimers();
    db.touch('case');
    jest.useFakeTimers();
    await Promise.resolve();
    db.touch('contact');
    await Promise.resolve();
    expect(seen).toEqual([['case'], ['contact']]);
  });
});
