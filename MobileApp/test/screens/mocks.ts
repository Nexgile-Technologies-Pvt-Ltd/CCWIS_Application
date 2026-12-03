/**
 * Native adapters the screen tests replace (import first in each screen test file). The app's
 * session comes from the harness's simulated phone.
 */
jest.mock('@/runtime/app-session', () => ({
  appSession: () => (require('./harness') as typeof import('./harness')).holder.current!.session,
}));
jest.mock('@/runtime/background-sync', () => ({ registerBackgroundSync: jest.fn(async () => undefined), SYNC_TASK: 'test' }));
jest.mock('@/platform/privacy', () => ({ protectScreens: jest.fn(async () => undefined) }));
jest.mock('@/platform/network', () => ({ watchNetwork: () => () => undefined, currentNetwork: async () => ({ connected: true, type: 'wifi' }) }));
jest.mock('@/platform/device', () => ({
  appVersion: () => '1.0.0',
  biometricCapability: async () => ({ available: false, label: 'fingerprint' }),
  registrationInfo: async (deviceId: string) => ({ deviceId, platform: 'android', osVersion: '15', appVersion: '1.0.0', model: 'Test', mdmId: null, pushToken: null }),
}));

afterEach(() => {
  jest.restoreAllMocks();
});

export {};
