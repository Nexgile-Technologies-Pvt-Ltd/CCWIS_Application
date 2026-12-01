import { describe, expect, it } from 'vitest';
import { routes } from './app.routes';

describe('portal routes', () => {
  it('send unknown paths to the portal home', () => {
    expect(routes.at(-1)).toMatchObject({ path: '**', redirectTo: '' });
  });
});
