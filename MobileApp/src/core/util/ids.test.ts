import { randomBytes } from 'node:crypto';
import { uuidv7, UUID_RE, CORRELATION_RE } from './ids';

const rnd = (n: number) => new Uint8Array(randomBytes(n));

describe('device-made ids', () => {
  it('MOB-SYNC-02 makes RFC 9562 UUIDv7 ids', () => {
    const id = uuidv7(rnd, Date.UTC(2026, 11, 1, 15, 42, 10));
    expect(id).toMatch(UUID_RE);
    expect(id[14]).toBe('7');
    expect(['8', '9', 'a', 'b']).toContain(id[19]);
    expect(id).toMatch(CORRELATION_RE);
  });

  it('keeps ids in creation order, even inside one millisecond', () => {
    const t = Date.now();
    const ids = Array.from({ length: 50 }, () => uuidv7(rnd, t));
    expect([...ids].sort()).toEqual(ids);
    expect(new Set(ids).size).toBe(50);
    expect(uuidv7(rnd, t + 1) > ids[49]!).toBe(true);
  });
});
