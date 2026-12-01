import type { Household } from './deemed-income.js';

type Stamped = { enteredOn?: string | null; enteredBy?: string | null };
const key = (s: Stamped) => `${s.enteredOn ?? ''}|${s.enteredBy ?? ''}`;

/**
 * Increment 183 (FD 11 img4, img5 "Entry Date", "Entered By"): the server stamps each income and
 * asset row. A stamp the client sends is kept only when the stored household already holds the same
 * stamp (the row was saved before); any other row — new, or with a stamp the server did not make —
 * gets today and the signed-in user's name (PR1: never trust an actor named in the body). An income
 * without a data source is `ccwis` (entered on the worksheet).
 */
export function stampHousehold(
  incoming: Household,
  stored: Household | null,
  today: string,
  actorName: string,
): Household {
  const known = new Set<string>();
  for (const m of stored?.members ?? [])
    for (const row of [...m.incomes, ...(m.assets ?? [])] as Stamped[])
      if (row.enteredOn) known.add(key(row));
  const stamp = <T extends Stamped>(row: T): T =>
    row.enteredOn && known.has(key(row)) ? row : { ...row, enteredOn: today, enteredBy: actorName || null };
  return {
    ...incoming,
    members: incoming.members.map((m) => ({
      ...m,
      incomes: m.incomes.map((i) => stamp({ ...i, dataSource: i.dataSource ?? 'ccwis' })),
      ...(m.assets ? { assets: m.assets.map(stamp) } : {}),
    })),
  };
}
