/**
 * A form after its record reloaded: a field the user changed since the last load keeps the user's
 * value; every other field takes the reloaded one. A reload started by an earlier save can arrive
 * while the user types on the next step; rebuilding the form from it dropped that typing (found by
 * the I&R live walk under load). Fields are compared by value, nested objects included.
 */
export function keepEdits<T extends object>(current: T, loaded: T, fresh: T): T {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const out = { ...fresh };
  for (const key of Object.keys(fresh) as (keyof T)[])
    if (!same(current[key], loaded[key])) out[key] = current[key];
  return out;
}
