#!/usr/bin/env node
// Builds verification scenarios on the LOCAL dev stack for rows that need data a fresh seed does not
// have (other-workflows re-verification of 2026-11-02: APX-21, APX-22, APX-23, IVE-FC-79,
// IVE-AA-24, IVE-FC-33). Synthetic data only; every name carries "SYN SCN".
//
// Records are made through the running local API (http://localhost:3000) as the synthetic users of
// tools/seed-dev.mjs, so they are real, validated and audited. Direct SQL is used only for what the
// API cannot set: the retention dates of CPS allegations (they are computed at completion as report
// received + 2/5/25 years), moved to yesterday so the retention review lists them. Removal, placement,
// court and visit dates in past months are sent through the API, which accepts past dates.
// The IV-E chains (tools/scenarios/ive-chain.mjs) record a SAFE-C safety assessment with the
// outcome Unsafe for the child before asking for Case Connect: the caseworker sends it, the
// supervisor accepts it from the Approvals list. An agency whose
// `investigation.case-connect-prerequisites` blocks (check unsafe-safe-c, as this dev tenant does)
// refuses the service-connection request without it (422 INVALID_TRANSITION); where the rule does
// not block, the assessment is simply part of the record.
// Agency settings change through change packages (syn.admin1 drafts and promotes, syn.admin2
// approves), as an agency administrator would.
//
// Idempotent: a scenario whose marker person exists is reported, not rebuilt. SCN_SUFFIX=<letters>
// builds a fresh set under other names. Local only: refuses a non-localhost database, API or
// Keycloak. Reads .env (DATABASE_URL, TENANT_AGENCY_ID, DEV_USER_PASSWORD); never prints secrets.
// Needs `node tools/seed-dev.mjs` first (users, including the dev-only syn.expunge).
//
//   node tools/seed-scenarios-dev.mjs            # every scenario
//   node tools/seed-scenarios-dev.mjs apx ive-fc-79   # some: apx, ive-fc-79, ive-fc-33, ive-aa-24
//   node tools/seed-scenarios-dev.mjs reporting esign # AFCARS, NYTD, QA cycle; e-signature envelope
//   node tools/seed-scenarios-dev.mjs ui-tour         # one record per stage of the changed pages (UI review)
//
// The helpers and scenarios live in tools/scenarios/.
import { apx } from './scenarios/apx.mjs';
import { db } from './scenarios/dev-stack.mjs';
import { adoptionWalk, gapWalk } from './scenarios/gap-walks.mjs';
import { iveAa24 } from './scenarios/ive-adoption.mjs';
import { iveFc33, iveFc79 } from './scenarios/ive-foster-care.mjs';
import { esign, reporting } from './scenarios/reporting-esign.mjs';
import { uiTour } from './scenarios/ui-tour.mjs';

const SCENARIOS = {
  apx,
  'ive-fc-79': iveFc79,
  'ive-fc-33': iveFc33,
  'ive-aa-24': iveAa24,
  reporting,
  esign,
  // Increments 286 and 287: the starting records of the live walks (SCN_SUFFIX per run).
  'gap-walk': gapWalk,
  'adoption-walk': adoptionWalk,
  // UI review (2026-11-17): one record at each stage of the recently changed pages; asked for by name.
  'ui-tour': uiTour,
};
// The walks' records are built only when asked for (each walk run asks for its own).
const chosen = process.argv.slice(2).length
  ? process.argv.slice(2)
  : Object.keys(SCENARIOS).filter((k) => !k.endsWith('-walk') && k !== 'ui-tour');
let failed = false;
try {
  for (const name of chosen) {
    const run = SCENARIOS[name];
    if (!run) throw new Error(`Unknown scenario ${name}; use ${Object.keys(SCENARIOS).join(', ')}`);
    try {
      const result = await run();
      console.log(`\n== ${name} ==\n${JSON.stringify(result, null, 2)}`);
    } catch (err) {
      failed = true;
      console.error(`\n== ${name} FAILED ==\n${err.message}`);
    }
  }
} finally {
  await db.end();
}
if (failed) process.exitCode = 1;
