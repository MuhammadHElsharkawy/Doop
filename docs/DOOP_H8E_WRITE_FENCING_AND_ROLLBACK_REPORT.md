# Doop H8-E Write Fencing and Rollback

## A. Write-path inventory

The inventory covers the current Angular call graph and the lower-level workspace repository. Every authoritative application mutation reaches `WorkspaceDatabase.write`. The repository opens the affected stores and metadata in one transaction. It checks generation before calling the mutator and advances the workspace revision in the same transaction. The domain checks below continue to apply.

| Path                                                                                                | Transaction and existing conflict evidence                                                                                                                                                                | Prepared-client disposition                                                                                                             |
| --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Tasks create, list/Overview completion, reopening and Undo                                          | Tasks and metadata. Identity/state and action-specific expected value checks. Creation uses add.                                                                                                          | Fence before mutation.                                                                                                                  |
| Task title, due date, priority and estimate autosave, navigation flush and retries                  | Tasks and metadata. Identity and per-field baseline in the same transaction. Draft settlement participates in the task write transaction.                                                                 | Fence. Existing checkpoint and in-memory input are retained subject to their existing durability.                                       |
| Draft checkpoint, claim, discard and settlement                                                     | Metadata, plus task identity checks for checkpoint and claim. Generation, draft owner, revision and attempt ID are checked where applicable.                                                              | Fence these device-local IndexedDB writes too. Existing unresolved v5 drafts require review before migration.                           |
| Task soft deletion and Undo                                                                         | Tasks, metadata and active Focus on delete. Transaction detaches the task reference. Undo checks source identity and deletion timestamps.                                                                 | Fence.                                                                                                                                  |
| Habit create and binary schedule edits, schedule repository add/replace                             | Habits, schedules and metadata. Validate eligibility and history. Habit editing compares the previously displayed habit and schedule evidence.                                                            | Fence.                                                                                                                                  |
| Habit completion, historical correction and Undo                                                    | Habits, schedules, completions and metadata. Current eligibility, occurrence identity and unique occurrence index.                                                                                        | Fence.                                                                                                                                  |
| Habit archive, restore, soft delete and Undo                                                        | Habits, schedules/completions as required and metadata. Preserve history and compare lifecycle evidence.                                                                                                  | Fence.                                                                                                                                  |
| Focus start, pause, resume, stop, extension, break transitions, task assignment and active recovery | Active session, cycle, history, settings, tasks and metadata. Session timing and cycle revisions and generation. Completed history is inserted exactly once in the active transition.                     | Fence ordinary application calls. During preparation only the existing handoff lane can reconcile approved existing Focus evidence.     |
| Focus History task reassignment and generic record writer operations                                | Applicable stores with metadata. History edit compares the saved association and verifies task availability. Generic writer uses the generation fence and record validator.                               | Fence.                                                                                                                                  |
| Focus settings, session-count goal and week start                                                   | Settings and metadata. Patch current committed values in the transaction.                                                                                                                                 | Fence.                                                                                                                                  |
| Appearance, theme, language and startup preference import                                           | Metadata. Patch current preferences and initialize only when absent. Local-storage preferences are a startup cache.                                                                                       | Fence.                                                                                                                                  |
| Progress, Overview and backup preview/export                                                        | Read-only repository snapshots. Backup validation and export do not authorize writes.                                                                                                                     | Available to read.                                                                                                                      |
| Clear All Data                                                                                      | Replaced stores, metadata, device-local drafts and local Clear receipt. Receipt and generation advance atomically.                                                                                        | Fence. An eligible pre-admission/reset path rebases the isolated ledger in the same transaction.                                        |
| Internal replacement and existing restore adapters                                                  | Replacement stores plus metadata. Existing app restore remains disabled.                                                                                                                                  | Fence repository replacement. The rehearsal exposes this only for negative testing.                                                     |
| Database initialization and v1–v5 repairs                                                           | Browser-exclusive native versionchange, before an application transaction can exist. Includes schema/index creation and legacy metadata/schedule repair.                                                  | Fixture attaches only to an existing v5 database. The isolated v6 upgrade retains the exclusive H8-D proof.                             |
| BroadcastChannel, background callbacks, retry queues and presentation memory                        | Notifications and queues authorize no mutations. Any authoritative callback uses the same repository fence. Session-storage reset intent and local-storage Tasks view are presentation or retry evidence. | Authority comes from the transaction. Task-to-Focus preselection, queued next task and analytics display state are not portable writes. |

## B. Admission protection

The existing workspace database supports an optional, constructor-injected admission guard. It runs after validation and generation matching and before repository mutation in the same transaction. Guarded adapters reject generic readwrite calls that lack a generation and revision boundary. The production injector supplies no guard. The isolated participating client wires the H8-D durable ledger to a restricted adapter using the actual v5 repositories. It counts ordinary writes through commit or abort. Native metadata transactions order decisions across tabs. Advisory messages carry no authority.

H8-D's Focus protocol and exclusive upgrade still use designated internal transactions for enrollment, sealing, exact receipt reconciliation and cancellation. Admission considers the existing validated Focus session, cycle and owner evidence. Cancellation and lease expiry preserve records and do not establish Focus elapsed time. Late old-client data is rechecked inside exclusive versionchange. A Clear committed before preparation advances the isolated ledger generation atomically and retains its receipt. An active prepared Focus owner prevents the isolated reset from erasing the owner evidence. The candidate refuses migration with existing task drafts and preserves them in v5 until explicit review.

## C. Compatible rollback

Build with `node e2e/pinned-fallback/build-rollback.mjs`. Its independent release is `1.0.0-readonly` under `dist/doop-rollback`. The manifest records content-derived build identity, asset SHA-256 hashes, exact v6 workspace marker `doop-h8b-portable-2`, schema digest and Backup v3. The artifact installs no worker and imports no candidate application asset at runtime. Its build-time reader and UI are shared with H8-C. The no-write compatibility release has a separate immutable route and manifest. The release exposes session counts and verified portable export. Normal application editing has no supported path in this artifact. A fully writable v6 rollback remains a separate release gate.

## D. Outage rehearsal

The native rehearsal verifies v5 admission, v6 commit and an HTTP 503 candidate outage. It opens the existing pinned H8-C artifact and the separate rollback release on the same origin. Canonical copies are compared to one another and to the reviewed source. Native mixed-workspace regression also covers advanced fields, local receipt and draft preservation, export/re-import, and exact raw source equality. The reader checks opened v6 layout, committed marker and local witness. Future and incomplete workspaces refuse export.

## E. Verification

| Suite                                                             | Passed | Failed | Skipped |
| ----------------------------------------------------------------- | -----: | -----: | ------: |
| Full unit/integration, including 13 active legacy migration cases |    191 |      0 |       0 |
| H8-E admission, outage, and Focus tests within native suite       |      9 |      0 |       0 |
| H8-D plus historical/H2 tests within native suite                 |     78 |      0 |      12 |
| Reviewed pinned fallback and rollback suite                       |     13 |      0 |       2 |
| Production Chromium smoke                                         |      5 |      0 |       0 |

Build, TypeScript and lint passed. The smoke tests covered live Habit date changes, Backup v2 export and preview, failed Clear rollback, Title autosave and the four-field queue. The two fallback skips are the above-cap scenario in Firefox and WebKit. The native run passed 33 cases in Chromium and 27 each in Firefox and WebKit. Its 12 skips are the six Chromium-specific scale, process termination, process restart and suspension cases per Firefox and WebKit. The H8-D subset retained 52 passes and eight skips. The combined reviewed report recorded no flaky results.

The initial focused Chromium run had one pass and two test assertion failures. The tests were corrected to check visible rollback controls by name and compare the persisted cycle collection as an array. The first three-engine rollback run had ten passes, three failures and two skips. The failures used English selectors against the fixture's persisted Arabic preference. The reviewed run explicitly requests English for those selectors and separately compares derived mixed-workspace metrics. No product compatibility or validation was relaxed.

The main production bundle is **382.97 kB**, up 0.25 kB from H8-D and below the unchanged **400 kB** warning budget. The independently built rollback HTML, JavaScript and CSS total **37,788 bytes**. Two builds produced build ID `8639e6d130a60241e28c2efd9ad22228976bcadd061a41ac5a07105e3c0dc3af` and manifest SHA-256 `84bb42c22ee82d690e020d8a1ff6d91ec3aff23c776fa67ce3af5dbc601e4b50`. H8-C retains its existing build ID and asset hashes.

Run from the repository root in PowerShell with the actual retained historical build and local Playwright browser cache.

```powershell
node e2e/pinned-fallback/build-rollback.mjs
npm.cmd run build
npm.cmd run typecheck
npm.cmd run lint
npx.cmd prettier --check src/app/core/database/workspace-database.ts e2e/legacy-cutover/focus-handoff-entry.ts e2e/legacy-cutover/prepared-cutover.ts e2e/legacy-cutover/prepared-scenarios.ts e2e/legacy-cutover/legacy-cutover.check.ts e2e/pinned-fallback/build.mjs e2e/pinned-fallback/build-rollback.mjs e2e/pinned-fallback/fallback.check.ts 'docs/DOOP_H8E_*.md'
$env:VITEST_MAX_WORKERS='1'
npm.cmd test
git diff --check

$env:PLAYWRIGHT_BROWSERS_PATH=(Resolve-Path .playwright-browsers).Path
$env:PLAYWRIGHT_JSON_OUTPUT_NAME=Join-Path (Get-Location) 'dist/h8e-native.json'
npm.cmd run e2e -- -c e2e/legacy-cutover/playwright.config.ts --workers=1 --grep 'H8-[DE]|unmodified v5 build|participation ' --output=test-results/h8e-native --reporter=list,json
$env:PLAYWRIGHT_JSON_OUTPUT_NAME=Join-Path (Get-Location) 'dist/h8e-rollback-reviewed.json'
npm.cmd run e2e -- -c e2e/pinned-fallback/playwright.config.ts --workers=1 --grep 'H8-E|byte-identical|fresh same-origin|pending legacy Focus|above-cap candidate' --output=test-results/h8e-rollback-reviewed --reporter=list,json
$env:PLAYWRIGHT_JSON_OUTPUT_NAME=Join-Path (Get-Location) 'dist/h8e-production.json'
npm.cmd run e2e -- --workers=1 --project=chromium-desktop --grep 'downloads a versioned backup|failed Clear receipt|rapid typing debounces|tracks the selected civil date|four-field queue' --output=test-results/h8e-production --reporter=list,json
```

[Native admission evidence](../dist/h8e-native.json) · [Rollback and fallback evidence](../dist/h8e-rollback-reviewed.json) · [Production v5 smoke evidence](../dist/h8e-production.json) · [Focus and device gates](DOOP_H8E_FOCUS_OWNER_AND_DEVICE_GATES.md)

## F. Production isolation

The production connector still opens v5. Published v2 backup entry points and restore flags are unchanged. Only the optional database hook compiles into the Angular bundle. The ledger adapter, portable codec, test controls, rollback and candidate writer checks stay in the isolated e2e build graph. No runtime flag, migration route, restore action or deployment was added to the app.

## G. Remaining gates

- Release engineering must qualify independent same-origin artifact availability and retain the exact manifest and assets for each approved cohort. Writable rollback requires a subsequent compatible writer contract or an explicit approval of the read-only recovery release policy.
- QA needs real-device storage-pressure, suspension, interruption and large-workspace qualification. Keep external file verification separate from IndexedDB rehearsal.
- Product must approve a disposition for unresolved abandoned Focus sessions before retirement can prove idle. Current portable-safe behavior blocks and preserves.
- Activation requires production enrollment and operational rollout criteria. The central hook remains opt-in for the isolated build.

**Decision: H8-E passes the isolated engineering acceptance scope with a read-only compatible rollback candidate. Phase B exit and production cutover remain gated.**

[H8-D admission contract](DOOP_H8D_CUTOVER_ADMISSION_REPORT.md) · [H7-D rollout plan](DOOP_H7D_SHARED_CONTRACT_IMPLEMENTATION_PLAN.md) · [Pinned fallback qualification](DOOP_H8C_FALLBACK_QUALIFICATION_MATRIX.md)
