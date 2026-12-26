# Doop H8-G Compatible Service Recovery

## A. Candidate artifact

The separately buildable H8-G artifact is a restricted-service release for the exact IndexedDB v6 layout and `doop-h8b-portable-2` marker. It provides writable recovery for a validated subset of the core workflows. It runs as an independent staging entry point and consumes no primary candidate JavaScript. The esbuild entry checks its inputs for startup, v5 repository, and migration dependencies. Its assets are content-addressed and verified by the stage server, with corresponding subresource integrity in HTML. Same-origin staging is mandatory for access to the original browser profile. The browser refuses implicit database creation and incompatible versions.

Artifact version `1.0.0`, build ID `d413adde855c77d2f63b6d783cf6369c0112f24717ce3a319375b9b7fb11dde2`, manifest SHA-256 `fb66180ba5f5c0b5204b19e2e9582293e7d4e648816f296c87f67e5d5346b277`. HTML, JavaScript and CSS total **55,802 bytes**, with **52,029 bytes** of JavaScript. The second build matched the manifest and asset identities. The production initial bundle remains **382.97 kB** against the 400 kB warning budget. Compatibility code is absent from the production output.

Build independently with `node e2e/compatible-service/build.mjs`. Start the H8-F server with `$env:DOOP_STAGING_COMPATIBLE='1'` and `node --experimental-strip-types e2e/staging-release/server.ts`. The server prints the immutable compatibility URL. Run against a disposable staging profile and open that URL with `?request=<committed-cutover-request>`. The staged primary opens the same request once available. The previously built H8-C fallback and H8-E rollback remain independent pinned artifacts.

## B. Workflows

The service supports Overview summaries, basic Task create/edit/details and eligible completion, reopen, soft-delete and Undo, binary Habit create/log/Undo/archive/restore, saved Focus History reassignment, a date-range Progress table, appearance and week-start settings, and verified Backup v3 export. Task membership changes require no stored manual ordering. Task lifecycle changes require no recorded v6 completion history for that task. Advanced habit rules and cutoff records block editing of the affected habit. Focus reassignment changes the linked task fields only. The report table suppresses metrics requiring unimplemented evidence semantics.

Persistent draft editing, task-linked live timers, Stopwatch, breaks, habit deletion and schedule editing, detailed streak views, advanced writers and reset/restore remain unavailable. Valid device-local drafts and durable Focus receipts remain intact. The recovery UI keeps its own controls and data semantics. It does not claim to replace the full normal Angular product.

## C. Write integrity

Opening uses the existing bounded snapshot reader and lossless portable codec. Before the read becomes write-eligible, a separate transaction checks the opened version, exact head witness and original cutover receipt. A compatible continuation binds the original root revision and request to the latest witness and portable lineage. Every successful mutation preserves incarnation and generation and advances both local and portable content revisions by one. External revision changes require refresh. A generation change blocks stale work.

A strict command builds a validated proposal before the native transaction. The transaction compares the reviewed head and changed records, patches only selected rows and required head fields, and adds the operation and continuation receipts atomically. Packed tasks keep their native key and untouched siblings. The writer checks the ordinary portable byte limit and safe physical task-page size. Lossless export uses the existing bounded recovery reader and does not bypass the independent output validator. A retry with the exact operation identity, original baseline and command reconciles a committed receipt. An unknown or stale receipt fails closed.

Valid v6 future-contract fields remain authoritative and preserved. Unknown critical record shapes fail validation. The restricted service does not invent history or reconstruct new rows from a downgraded v5 export. The service and its probe are staging-only. No regular production history or recovery code starts them.

## D. Outage and return

The end-to-end rehearsal migrates a genuine historical v5 workspace to verified v6, takes the candidate route offline, verifies the independent H8-C export, opens H8-G, saves supported operations, and decodes a new export. The restored H8-F primary verifies the continued witness and can write its explicit staging receipt. It uses the same updated v6 workspace. This demonstrates recovery from candidate outage for the tested restricted operations. A full normal-service application remains a release dependency.

A separate seeded-workspace lane uses synthetic native v6 records containing extended data and a fixture admission receipt. It checks narrowly patched packed tasks and Focus association while preserving portable timing, task metadata and order, advanced habit records, goals, and device-local drafts. This lane supplements the genuine migration lane and does not claim that v5 generated the advanced data.

## E. Backup integrity

H8-G emits only validated Backup v3 using the existing codec and exact witness checking. The mixed-schema test compares authoritative extensions and untouched rows, recovers the result in a separate disposable native database, re-exports canonically and compares derived metrics. Device-local receipts and drafts stay in the original database. Legacy Backup v2 cannot represent the supported v6 model and has no export control in the staging service.

## F. Focus policy

Active Focus ownership, heartbeat, checkpoints and live timing do not have a qualified v6 runtime store in the current contract. Existing H8-D/F cutover safeguards still block unresolved sessions. Across cutover, preserved evidence and cycle state remain authoritative and no elapsed time is inferred. Exact previously committed receipt reconciliation follows the tested H8-E/F rule. The compatibility artifact does not start a timer, complete a session or advance a cycle merely to recover service. Product decisions and required acceptance evidence are in the companion matrix.

## G. Verification

| Suite                                                              | Passed | Failed | Skipped |
| ------------------------------------------------------------------ | -----: | -----: | ------: |
| Full unit/integration, including 13 legacy migration cases         |    191 |      0 |       0 |
| Native compatibility and outage, reviewed full run                 |     16 |      0 |       2 |
| H8-F staging regression, final pinned inputs                       |     14 |      0 |       4 |
| Final Saturday-default fix and settings persistence across engines |      3 |      0 |       0 |
| Historical-client and Focus regressions                            |     87 |      0 |      12 |
| Full pinned/fallback regression after pins restored                |     15 |      1 |       2 |
| Chromium pending-Focus test, isolated retry                        |      1 |      0 |       0 |
| Production Chromium smoke                                          |      5 |      0 |       0 |

The initial shared-reader refactor changed the pinned fallback digest. Digest validation blocked the four initial compatibility cases and 17 of 18 staging cases before setup completed. The service switched to the published reader surface and rebuilt the original pins byte-for-byte. The initial six-case Chromium compatibility rerun had five passes and one crash-test assertion failure. The synthetic baseline itself used Dark appearance, and the assertion expected any previous value except Dark. The earlier three-engine run with that original assertion recorded 15 passes, one failure and two skips. The corrected test captures the pre-crash preference and portable revision, stages the opposite value and checks exact rollback before retry. That focused Chromium retry passed. Retain the original failing evidence separately. The full pinned suite also retained a five-second timeout waiting for Chromium's pending legacy Focus abort status. That isolated retry passed. The expanded historical-correction case subsequently exposed a WebKit date change during button focus transfer. That run recorded 15 passes, 1 failure and 2 skips. The updated UI handles the input event and avoids rebuilding occurrence controls when the date is unchanged, and the test explicitly commits the date selection before exercising completion and Undo. No existing assertion was weakened. The full reviewed run passed six Chromium cases and five each in WebKit and Firefox. The two skips are Chromium-only native process termination. A final production-contract check corrected the unset week-start fallback to Saturday. That specific final-artifact behavior passed in all three engines.

Native faults are qualified within the tested desktop conditions. The process-stop case uses a genuine Chromium CDP browser exit and persistent disposable profile restart. Hardware, real quota pressure, and native file-picker readback remain unexecuted.

```powershell
node e2e/compatible-service/build.mjs
npm.cmd run build
npm.cmd run typecheck
npm.cmd run lint
npx.cmd prettier --check e2e/compatible-service e2e/legacy-cutover/prepared-cutover.ts e2e/staging-release/server.ts 'docs/DOOP_H8G_*.md'
$env:VITEST_MAX_WORKERS='1'
npm.cmd test
git diff --check

$env:PLAYWRIGHT_BROWSERS_PATH=(Resolve-Path .playwright-browsers).Path
$env:PLAYWRIGHT_JSON_OUTPUT_NAME='dist/h8g-qualified.json'
npm.cmd run e2e -- -c e2e/compatible-service/playwright.config.ts --workers=1 --output=test-results/h8g-qualified --reporter=list,json
$env:PLAYWRIGHT_JSON_OUTPUT_NAME='dist/h8g-week-default.json'
npm.cmd run e2e -- -c e2e/compatible-service/playwright.config.ts --workers=1 --grep 'persisted null week start' --output=test-results/h8g-week-default --reporter=list,json
$env:PLAYWRIGHT_JSON_OUTPUT_NAME='dist/h8g-staging-reviewed.json'
npm.cmd run e2e -- -c e2e/staging-release/playwright.config.ts --workers=1 --output=test-results/h8g-staging-reviewed --reporter=list,json
$env:PLAYWRIGHT_JSON_OUTPUT_NAME='dist/h8g-legacy.json'
npm.cmd run e2e -- -c e2e/legacy-cutover/playwright.config.ts --workers=1 --grep 'H8-[DE]|unmodified v5 build|participation ' --output=test-results/h8g-legacy --reporter=list,json
$env:PLAYWRIGHT_JSON_OUTPUT_NAME='dist/h8g-fallback-reviewed.json'
npm.cmd run e2e -- -c e2e/pinned-fallback/playwright.config.ts --workers=1 --grep 'H8-E|byte-identical|fresh same-origin|pending legacy Focus|above-cap candidate|Arabic keyboard' --output=test-results/h8g-fallback-reviewed --reporter=list,json
$env:PLAYWRIGHT_JSON_OUTPUT_NAME='dist/h8g-fallback-focus-retry.json'
npm.cmd run e2e -- -c e2e/pinned-fallback/playwright.config.ts --workers=1 --project=chromium --grep 'pending legacy Focus' --output=test-results/h8g-fallback-focus-retry --reporter=list,json
$env:PLAYWRIGHT_JSON_OUTPUT_NAME='dist/h8g-production.json'
npm.cmd run e2e -- --workers=1 --project=chromium-desktop --grep 'downloads a versioned backup|failed Clear receipt|rapid typing debounces|tracks the selected civil date|four-field queue' --output=test-results/h8g-production --reporter=list,json
```

[Native compatibility](../e2e/compatible-service/dist/h8g-native-reviewed.json) · [Staging regressions](../e2e/staging-release/dist/h8g-staging-reviewed.json) · [Historical and Focus regressions](../e2e/legacy-cutover/dist/h8g-legacy.json) · [Pinned fallback regression](../e2e/pinned-fallback/dist/h8g-fallback-reviewed.json)

## H. Remaining gates

- Compatible live Focus requires an approved active-session and ownership contract, durable completion receipts, mixed-client takeover/crash safety, correct cycle and break transitions, and a lossless policy for export.
- Full application recovery additionally requires persistent draft integration, all legacy habit lifecycle and details workflows, normal Progress visualization, allowed settings, and regression proof on a separately staged writable full product build.
- Production activation still needs independent same-origin artifact availability, approved Focus disposition and rollback policy, real devices and real storage-pressure evidence. External verified safety-file readback remains separate. WebKit's known OPFS `UnknownError` was reproduced in H8-F. It supplies no external-file qualification.
- Production remains on v5 and published Backup v2. Protected Replace, Merge and advanced v6 writers stay disabled. This work only touches test/staging sources and documentation.

## I. Recommendation

Use the restricted service as evidence of continued access and exact narrow writes following outage. Hold Phase B exit and production cutover. The smallest next implementation dependency is the approved v6 live Focus authority and receipt contract, with a native owner interruption rehearsal. Final product acceptance also needs the full normal-app workflow and device matrix.

[Service recovery matrix](DOOP_H8G_SERVICE_RECOVERY_MATRIX.md) · [H8-F staging baseline](DOOP_H8F_STAGING_MIGRATION_REHEARSAL.md) · [Phase B gates](DOOP_H8F_PHASE_B_RELEASE_GATES.md)
