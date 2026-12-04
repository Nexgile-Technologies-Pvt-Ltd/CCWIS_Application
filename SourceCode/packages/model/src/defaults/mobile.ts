import type { DecisionTable } from '@ccwis/engine-rules';

/**
 * CCWIS Field mobile app (technical documentation §3.2, §5.3, §6.5, §7 and §10 C3, C17).
 *
 * No product role is granted `mobile.app.use` or `mobile.device.manage` (declared by the API's
 * mobile module): access to the app is one permission granted through roles, and rollout gives it
 * to a pilot role (technical documentation §12.4), so an agency grants it by role configuration.
 */

/**
 * `mobile.settings`: the values the app downloads at bootstrap, so the agency changes them through
 * configuration without an app release. Offline window, history depth, file and case limits from
 * §5.3; probe, backoff, foreground interval and clock warning from §3.2; batch limits and request
 * timeout from §6.5. The two lock times and the low-bandwidth threshold are not set by the
 * specification (the agency decides them, MOB-AUTH-03); these are starting values.
 */
export const MOBILE_SETTINGS: DecisionTable = {
  key: 'mobile.settings',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['setting'],
  outputs: ['value'],
  rules: [
    { id: 'offline-window-hours', when: [{ eq: 'offline-window-hours' }], then: { value: 72 } },
    { id: 'history-days', when: [{ eq: 'history-days' }], then: { value: 90 } },
    { id: 'max-files-bytes', when: [{ eq: 'max-files-bytes' }], then: { value: 2147483648 } },
    // C7: the largest single file the app may attach (25 MiB, the web's limit, until the agency sets another).
    { id: 'upload-max-bytes', when: [{ eq: 'upload-max-bytes' }], then: { value: 26214400 } },
    { id: 'case-warn-count', when: [{ eq: 'case-warn-count' }], then: { value: 100 } },
    { id: 'inactivity-lock-seconds', when: [{ eq: 'inactivity-lock-seconds' }], then: { value: 300 } },
    { id: 'background-lock-seconds', when: [{ eq: 'background-lock-seconds' }], then: { value: 60 } },
    { id: 'foreground-sync-seconds', when: [{ eq: 'foreground-sync-seconds' }], then: { value: 120 } },
    { id: 'probe-timeout-seconds', when: [{ eq: 'probe-timeout-seconds' }], then: { value: 5 } },
    { id: 'backoff-min-seconds', when: [{ eq: 'backoff-min-seconds' }], then: { value: 5 } },
    { id: 'backoff-max-seconds', when: [{ eq: 'backoff-max-seconds' }], then: { value: 900 } },
    { id: 'clock-warn-seconds', when: [{ eq: 'clock-warn-seconds' }], then: { value: 120 } },
    { id: 'batch-max-commands', when: [{ eq: 'batch-max-commands' }], then: { value: 25 } },
    { id: 'batch-max-bytes', when: [{ eq: 'batch-max-bytes' }], then: { value: 1048576 } },
    { id: 'request-timeout-seconds', when: [{ eq: 'request-timeout-seconds' }], then: { value: 30 } },
    { id: 'low-bandwidth-kbps', when: [{ eq: 'low-bandwidth-kbps' }], then: { value: 64 } },
    // An app below this version stops sending, keeps its queue and asks for an update (§12.1).
    { id: 'minimum-app-version', when: [{ eq: 'minimum-app-version' }], then: { value: '1.0.0' } },
  ],
};

/**
 * `mobile.conflict-rules` (C17, §7): what happens when a record changed both on the device and in
 * CCWIS, per record type and field (`*` for every field): `server-wins` (CCWIS wins; the device's
 * value is kept in the conflict record and shown to the worker), `worker-chooses` (the default for
 * contact-note fields) or `alert-admin`. Loss of access never follows these rules: it always goes to
 * the exception queue (mobile.sync_exception).
 */
export const MOBILE_CONFLICT_RULES: DecisionTable = {
  key: 'mobile.conflict-rules',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['recordType', 'field'],
  outputs: ['action'],
  rules: [
    { id: 'contact-notes', when: [{ eq: 'contact' }, { any: true }], then: { action: 'worker-chooses' } },
  ],
};

export const MOBILE_RULES = [MOBILE_SETTINGS, MOBILE_CONFLICT_RULES] as const;
