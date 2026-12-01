import { describe, expect, it, vi } from 'vitest';
import { fallbackSearch } from './search-fallback';

/** Increment 191 (APX-23): the basic search passes "Show expunged cases" only for holders. */
const setup = (grants: readonly string[]) => {
  const cases = vi.fn(async () => [
    {
      id: 'SYN-c1',
      caseNumber: 'CPS-26-SYN01',
      caseLabel: 'Investigation',
      focus: 'SYN Ava R.',
      headOfHousehold: null,
      status: 'expunged',
    },
  ]);
  const api = {
    searchPersons: vi.fn(async () => []),
    reports: vi.fn(async () => []),
    cases,
    serviceCases: vi.fn(async () => []),
  };
  const session = { can: (key: string) => grants.includes(key) };
  return { api: api as never, session: session as never, cases };
};

describe('fallbackSearch', () => {
  it('asks the case list for expunged cases when the holder ticks the box', async () => {
    const s = setup(['investigation.case.read', 'investigation.expunged.read']);
    const rows = await fallbackSearch(s.api, s.session, 'CPS-26-SYN01', true);
    expect(s.cases).toHaveBeenCalledWith('team', true);
    expect(rows.map((r) => r.title)).toEqual(['CPS-26-SYN01']);
  });

  it('never asks for expunged cases without the expunged read', async () => {
    const s = setup(['investigation.case.read']);
    await fallbackSearch(s.api, s.session, 'CPS-26-SYN01', true);
    expect(s.cases).toHaveBeenCalledWith('team', false);
  });

  it('leaves expunged cases out when the box is not ticked', async () => {
    const s = setup(['investigation.case.read', 'investigation.expunged.read']);
    await fallbackSearch(s.api, s.session, 'CPS-26-SYN01');
    expect(s.cases).toHaveBeenCalledWith('team', false);
  });
});
