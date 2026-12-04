import { Appearance } from 'react-native';
import { applySavedAppearancePreference, chooseAppearancePreference } from '../../src/platform/appearance-preference';
import { appearancePreference, applyAppearancePreference } from '../../src/ui/appearance';

// The Keychain or Keystore: a map, or a store that cannot be read.
const mockKept = new Map<string, string>();
let mockUnreadable = false;
jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0,
  getItem: jest.fn((key: string) => {
    if (mockUnreadable) throw new Error('Keychain not available');
    return mockKept.get(key) ?? null;
  }),
  setItemAsync: jest.fn(async (key: string, value: string) => void mockKept.set(key, value)),
}));

let override: jest.SpyInstance;
beforeEach(() => {
  mockKept.clear();
  mockUnreadable = false;
  override = jest.spyOn(Appearance, 'setColorScheme').mockImplementation(() => undefined);
});
afterEach(() => {
  applyAppearancePreference('system');
  override.mockRestore();
});

describe('the Theme choice is kept on the phone', () => {
  it('starts with the phone setting when nothing was chosen', () => {
    expect(applySavedAppearancePreference()).toBe('system');
    expect(override).toHaveBeenLastCalledWith('unspecified');
  });

  it('applies a choice at once and uses it again at the next start', async () => {
    await chooseAppearancePreference('dark');
    expect(appearancePreference()).toBe('dark');
    expect(override).toHaveBeenLastCalledWith('dark');
    applyAppearancePreference('system'); // the app closed
    expect(applySavedAppearancePreference()).toBe('dark');
    expect(override).toHaveBeenLastCalledWith('dark');
  });

  it('falls back to the phone setting when the saved value is unreadable or unknown', () => {
    mockKept.set('ccwis.appearance', 'sepia');
    expect(applySavedAppearancePreference()).toBe('system');
    mockUnreadable = true;
    expect(applySavedAppearancePreference()).toBe('system');
  });
});
