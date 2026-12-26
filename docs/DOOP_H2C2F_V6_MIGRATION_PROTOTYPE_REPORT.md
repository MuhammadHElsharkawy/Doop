# Doop · H2-C.2F isolated v6 migration prototype

**11 December 2026.** Production remains on IndexedDB v5. The prototype demonstrates the reserved-marker compatibility barrier in disposable storage. Release readiness still depends on browser coverage, migration sizing, Focus admission and a verified v6-compatible fallback release.

## A. Implementation

| File                                               | Change                                                                                                                                                                               |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `e2e/legacy-cutover/v6-compatibility.ts`           | Encodes and verifies the compatibility marker and authority, validates the exact store/index layout, and provides the reusable verifier for an already-open v6 connection.           |
| `e2e/legacy-cutover/browser-entry.ts`              | Adds v5 preflight, atomic marker creation, verified v6 admission, a fixture adapter over the existing repository fence, a read-only fallback probe and explicit fault injection.     |
| `e2e/legacy-cutover/legacy-cutover.check.ts`       | Exercises the historical bundle, all-store preservation, rollback, blocked and concurrent upgrades, fenced writes, invalid evidence and recovery after Chromium process termination. |
| `docs/DOOP_H2C2F_V6_MIGRATION_PROTOTYPE_REPORT.md` | Records the implementation and verification evidence.                                                                                                                                |

Names and fields follow the approved rollout design. All seven fields are required. The reserved primary key is independent of the `workspace` singleton and of the `receipt:clear:` keys.

| Marker field                           | Value or meaning                                                                                              |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `id`                                   | `compatibility:v6` in the existing `metadata` store                                                           |
| `targetVersion`                        | `6`                                                                                                           |
| `protocol`                             | `doop-generation-fence-v1`                                                                                    |
| `sourceMode`                           | `v5-upgrade` for this prototype                                                                               |
| `incarnationId`                        | New, opaque UUID v4                                                                                           |
| `cutoverGeneration`, `cutoverRevision` | Safe nonnegative counters captured inside the exclusive upgrade transaction, without advancing either counter |

`prepare()` inspects an existing handle without requesting a version and rejects attempted creation. On v5, it checks the layout and fixture records. `begin()` requires that preflight and explicitly requests v6. The upgrade waits for old handles, then validates the latest v5 rows again inside the native `versionchange` transaction. Only `metadata.add(marker)` mutates storage on the normal path. An unexpected marker key, late invalid record or write failure aborts the transition. The prototype uses bounded `getAll` calls for synthetic data, with 4,096 records per store plus one admitted marker in `metadata`. Production requires a separately benchmarked strategy for larger workspaces. Fresh-v6 bootstrap and direct upgrades from v1–v4 are outside this path. [Rollout design](DOOP_H2C2E_V6_MIGRATION_ROLLOUT_PLAN.md) · [Fixture entry](../e2e/legacy-cutover/browser-entry.ts)

## B. Migration verification

`verifyV6()` requires `db.version === 6` on the actual connection. In one readonly transaction covering all nine stores it checks layout, marker key and shape, protocol, UUID, anchored counters, workspace metadata and fixture-record invariants. It waits for transaction completion before returning authority. Current generation cannot precede the cutover generation, and revision advancement must cover generation advancement. Later legitimate generations are accepted on a fresh admission. Within a write, the fixture adapter checks the same admitted marker and incarnation in the transaction used by `WorkspaceDatabase.write()` for generation validation and the mutation.

The catalog is diagnostic evidence. A pending open, blocked request, missing or malformed marker, unknown protocol, contradictory anchor, incompatible index, read abort or actual v5 handle keeps the gate closed. Recovery repeats a version-neutral inspection of the committed state. A verified v5 can be explicitly prepared for retry. A contradictory v6 remains blocked without automatically creating or repairing its marker. A schema transition never authorizes a restore. [Verifier](../e2e/legacy-cutover/v6-compatibility.ts) · [Production v5 write fence](../src/app/core/database/workspace-database.ts)

## C. Data preservation

The tests compare synthetic before/after snapshots across `tasks`, `habits`, `schedules`, `completions`, `sessions`, `activeSession`, `cycle`, `settings` and `metadata`, excluding only the intended marker. They check inline `id` key paths, auto-increment flags and all index names, key paths, uniqueness and multi-entry flags. `completions.byOccurrence` stays unique over `[habitId, scheduledDate]` and `schedules.byHabit` remains nonunique over `habitId`.

The representative fixture exercises relationship and history rows, soft-deletion data, paused Focus and cycle state, Arabic settings with the legacy Indigo preference, workspace counters and a persisted Clear receipt. The test checks current receipt reconciliation and equality of decoded H2-B backups before and after cutover. The backup intentionally excludes internal authority and active runtime, which are compared directly in the database snapshot. Empty and 4,096-task fixtures also match before and after. The paused fixture proves preservation. Dedicated Focus admission and rollout UX remain release gates. [Browser assertions](../e2e/legacy-cutover/legacy-cutover.check.ts) · [Backup codec contract](DOOP_H2B_BACKUP_CODEC_REPORT.md)

## D. Legacy client and compatible-client tests

The harness served the unmodified historical Doop bundle from Git revision `4a167e0f2e13fd2df0a2deac8aa3ad7dd1626466`. It opens v5 and predates the transaction fence. The retained `dist/h2c2d-history/compiled/browser/main-MRF4J46P.js` had SHA-256 `AF037C8A2E915EE61DE1B7FFACAEA22FDAF36449F4041BD7C2D263023DE1DA6E`. Real old UI actions wrote data before and during a blocked upgrade, including while offline. A retained connection that ignores `versionchange` demonstrates why opening v6 must wait. A Chromium frozen legacy tab held the barrier until it resumed and released the connection. The exclusive migration admitted the latest committed v5 data after release.

After committed verification, the historical explicit v5 open returned `VersionError`, including after Chromium restart. The existing production v5 connector also rejected this disposable v6 database. Two compatible requests observed one schema transition. The v6 fixture accepted authorized repository writes, rejected a resumed/stale generation, and rejected an altered incarnation even at the same generation. Duplicate migration and reload retained the original marker. The read-only rollback probe opened verified v6 and returned the preserved snapshot without requesting a new version. A complete Angular rollback release and offline fallback deployment remain to be rehearsed. [Historical build provenance](DOOP_H2C2D_LEGACY_CLIENT_CUTOVER_REPORT.md) · [Compatibility tests](../e2e/legacy-cutover/legacy-cutover.check.ts)

## E. Crash recovery and injected failures

| Boundary or fault                                                                    | Evidence and safe outcome                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Browser process terminated while the old connection blocked the upgrade              | Chromium restarted with the original v5 rows. A subsequent explicit retry was required.                                                                                                                    |
| Browser process terminated after adding the marker in the uncommitted upgrade        | Chromium reproduced catalog version `6` with an opened connection at `5`. The verifier rejected the actual v5 handle. The original rows survived and explicit retry committed valid v6.                    |
| Browser process terminated after native commit and before proof was read             | A restarted, version-neutral open verified the committed marker and preserved rows without running a second migration. No pre-crash `ready` state was emitted.                                             |
| Quota failure while staging the marker                                               | Deterministic injected `QuotaExceededError` caused transaction abort. v5 remained authoritative, its snapshot matched, and a later retry succeeded. Physical quota exhaustion was outside this experiment. |
| Late invalid v5 record                                                               | The exclusive read caught the invalid record even though preflight had succeeded. The legacy database remained v5 and the next preflight rejected the same record.                                         |
| Missing marker, malformed marker, wrong protocol, bad anchor or wrong index contract | Each disposable corrupted v6 fixture rejected opening for writes and rejected again after reload.                                                                                                          |
| Read transaction aborted after v6 commit                                             | Application write admission stayed closed. Reopen verified committed data and marker without reapplying the upgrade.                                                                                       |

The three process failures used Chromium CDP `Browser.crash` with separately owned persistent test profiles and checked browser-context closure before restart. The quota, invalid evidence and verification-read faults used deterministic harness injection. [Crash and recovery tests](../e2e/legacy-cutover/legacy-cutover.check.ts)

## F. Verification

| Exact command or command block below                                                                                  | Outcome                                                                                                                                           |
| --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm.cmd run build -- --configuration production --output-path dist/doop-h2c2f`                                       | Passed. Initial bundle 398.42 kB under the unchanged 400 kB warning budget.                                                                       |
| `npm.cmd run typecheck`                                                                                               | Passed.                                                                                                                                           |
| `npm.cmd run lint`                                                                                                    | Passed.                                                                                                                                           |
| `.\node_modules\.bin\prettier.cmd --check 'e2e/legacy-cutover/*.ts' docs/DOOP_H2C2F_V6_MIGRATION_PROTOTYPE_REPORT.md` | Passed.                                                                                                                                           |
| `git diff --check`                                                                                                    | Passed.                                                                                                                                           |
| Vitest block                                                                                                          | 130 passed in 14 files. Four older cases filtered by title and nine from the excluded upgrade fixture file remain outstanding.                    |
| Chromium block                                                                                                        | 18 passed, including all three browser-process termination cases.                                                                                 |
| Firefox and WebKit block                                                                                              | Firefox had 14 page-creation crashes. WebKit passed 12 initially and both remaining cases passed on recheck. Four Chromium-only skips per engine. |

```powershell
$env:VITEST_MAX_WORKERS='1'
npm.cmd test -- --filter='^(?!.*(?:upgrades a v3 workspace|installs the unique index on upgrade|upgrades v2 databases|rolls back a failed migration)).*$' --exclude='**/workspace-metadata-upgrade.spec.ts'
```

```powershell
$env:PLAYWRIGHT_BROWSERS_PATH=(Resolve-Path .playwright-browsers).Path
$env:PLAYWRIGHT_JSON_OUTPUT_NAME=Join-Path (Resolve-Path test-results).Path 'h2c2f-chromium.json'
npm.cmd run e2e -- --config e2e/legacy-cutover/playwright.config.ts --project chromium --workers=1 --output=test-results/h2c2f-chromium --reporter=list,json
$env:PLAYWRIGHT_JSON_OUTPUT_NAME=Join-Path (Resolve-Path test-results).Path 'h2c2f-engines.json'
npm.cmd run e2e -- --config e2e/legacy-cutover/playwright.config.ts --project firefox --project webkit --workers=1 --output=test-results/h2c2f-engines --reporter=list,json
```

```powershell
$env:PLAYWRIGHT_BROWSERS_PATH=(Resolve-Path .playwright-browsers).Path
$env:PLAYWRIGHT_JSON_OUTPUT_NAME=Join-Path (Resolve-Path test-results).Path 'h2c2f-webkit-recheck.json'
npm.cmd run e2e -- --config e2e/legacy-cutover/playwright.config.ts --project webkit --workers=1 --output=test-results/h2c2f-webkit-recheck --reporter=list,json --grep 'unmodified v5 build'
$env:PLAYWRIGHT_JSON_OUTPUT_NAME=Join-Path (Resolve-Path test-results).Path 'h2c2f-chromium-recheck.json'
npm.cmd run e2e -- --config e2e/legacy-cutover/playwright.config.ts --project chromium --workers=1 --output=test-results/h2c2f-chromium-recheck --reporter=list,json --grep 'unmodified v5 build|isolated Chromium browser crash|isolated Chromium process crash'
$env:PLAYWRIGHT_JSON_OUTPUT_NAME=Join-Path (Resolve-Path test-results).Path 'h2c2f-webkit-boundary.json'
npm.cmd run e2e -- --config e2e/legacy-cutover/playwright.config.ts --project webkit --workers=1 --output=test-results/h2c2f-webkit-boundary --reporter=list,json --grep '4096 tasks' --timeout=120000
```

Firefox reproduced the H2-C.2D limitation. All 14 attempted cases failed with `browserContext.newPage: Target crashed` before app assertions. Four CDP cases are Chromium-only on each of the other engines. WebKit passed 12 cases in the combined run. The historical bundle case initially reached `VersionError` and then failed an English-only locator in the seeded Arabic workspace. It passed after the harness served the script as UTF-8 and matched the accessible control in either language. The 4,096-task case initially timed out during fixture seeding at 60 seconds. The isolated retry completed in about 72 seconds under a 120-second diagnostic timeout with the original fixture size and assertions. Thus all 14 portable WebKit cases passed across the runs. The focused Chromium recheck passed four cases after the harness fix. Real Safari coverage remains outstanding. [Prior browser evidence](DOOP_H2C2D_LEGACY_CLIENT_CUTOVER_REPORT.md)

## G. Safety boundaries

The harness required the ephemeral `127.0.0.1` origin, matching test-origin token and `/__cutover` path. Playwright used new contexts, with dedicated persistent profiles under `test-results/h2c2f-chromium` for real restart tests. Using `doop-workspace` on those origins isolates the data while preserving the historical bundle's real open behavior. Every migration touched synthetic records only. Build and browser artifacts went to ignored paths. Application source and dependencies were untouched. No real IndexedDB records or backup files were accessed or changed. Production still opens v5 and neither Protected Replace nor Merge was enabled. [Production connector](../src/app/core/database/workspace-database.ts) · [Harness configuration](../e2e/legacy-cutover/playwright.config.ts)

## H. Remaining approval gates

- Establish real release-browser coverage, including Firefox in a working environment and real Safari and Chromium Android. Validate packaged runtimes if they are approved for rollout. Rehearse offline startup and crash recovery on the release matrix.
- Specify and test Focus admission, lifecycle and blocked-tab UX. Preserve active or unresolved evidence, keep Protected Replace gated on verified idle, and review the migration policy for a workspace with unresolved Focus.
- Benchmark bounded migration scans against large valid v5 databases. Verify pre-v5 and fresh install routes separately before considering a rollout. Approve rollout cohorts, stop criteria and a fallback build that can open v6 without downgrading IndexedDB.
- Keep external safety-file write, close and byte-for-byte readback evidence, snapshot binding, and OI-05 oversized legacy recovery as independent Protected Replace and public-launch gates. [File verification gaps](DOOP_H2C2B_PRODUCTION_SAFETY_READINESS.md) · [Open issues](DOOP_OPEN_ISSUES.md)

## I. Recommended next step

After approval, prepare an isolated rollout rehearsal using a v6-compatible fallback bundle, production-scale fixtures and the missing browser/device coverage. Verify candidate and fallback startup against the same committed marker, including blocked and interrupted upgrades, Focus handoff and failure communication. Keep the production connector on v5 until those release gates pass and the owner separately approves the cutover.
