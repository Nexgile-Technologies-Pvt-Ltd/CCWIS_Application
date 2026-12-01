import { describe, expect, it } from 'vitest';
import { LatestOpen } from './latest-open';

describe('LatestOpen (CPS case assessment form loads)', () => {
  it('lets only the latest open finish when two overlap', async () => {
    const opens = new LatestOpen();
    let shown = '';
    const open = async (form: string, delay: number) => {
      const ticket = opens.take();
      await new Promise((r) => setTimeout(r, delay));
      if (opens.current(ticket)) shown = form;
    };
    // The default generic form is slow; the worker's SAFE-C, started later, loads first.
    await Promise.all([open('safety', 30), open('safe-c', 5)]);
    expect(shown).toBe('safe-c');
  });

  it('says when something was already opened, so the default does not replace it', () => {
    const opens = new LatestOpen();
    expect(opens.started).toBe(false);
    opens.take();
    expect(opens.started).toBe(true);
  });
});
