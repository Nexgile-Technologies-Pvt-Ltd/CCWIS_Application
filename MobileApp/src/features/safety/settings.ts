/**
 * Values the safety feature needs that the specifications do not set. Each one is a placeholder for
 * the agency (State and Children's Division, decision D22) and is listed as such in
 * Documents/Mobile App/REQUIREMENTS_TRACEABILITY.md. Nothing else in the feature hard-codes them.
 */
export const SAFETY_PLACEHOLDERS = {
  /** MOB-SAFE-01 asks for "a local reminder near the end" without a value. */
  reminderLeadMinutes: 10,
  /** Longest expected visit a worker may enter; the same 0–1,440 range CCWIS allows for travelMinutes (contact-note.ts). */
  maxExpectedMinutes: 1440,
  /** MOB-SAFE-03: tracked points are queued for CCWIS at least this often while a visit is in progress. */
  locationQueueMinutes: 5,
  /** MOB-SAFE-03: at most this many points per location.track command. */
  locationPointsPerCommand: 50,
  /** MOB-SAFE-03: how often the OS reports a new position during a visit (Android; iOS uses the distance). */
  locationTimeIntervalMs: 60_000,
  /** MOB-SAFE-03: minimum movement between reported positions, metres. */
  locationDistanceMeters: 50,
  /** MOB-SAFE-02: how long the emergency control waits for a fresh position after the call starts. */
  emergencyFixTimeoutMs: 15_000,
} as const;

/** MOB-SAFE-02: the emergency number the requirement names. */
export const EMERGENCY_NUMBER = '911';
