# Doop H8-I v6 Focus compatibility

## Scope

The isolated writable recovery service 1.2.0 and the primary staging candidate use the same Focus controls, transition adapter and native transaction path. The transition adapter reuses Doop's existing Focus domain rules and record validators. The production Angular application uses IndexedDB v5 and Backup v2. New runtime behavior is reachable only through the loopback candidate and recovery entry points. The fallback and read-only rollback 1.1.0 recognize the runtime without running it.

[H8-H implementation](DOOP_H8H_CORE_V6_WRITE_COMPATIBILITY_REPORT.md) · [H8-H acceptance matrix](DOOP_H8H_RECOVERY_SERVICE_ACCEPTANCE_MATRIX.md) · [Approved interaction contracts](DOOP_INTERACTION_CONTRACTS.md) · [Reliability requirements](DOOP_RELIABILITY_ACCESSIBILITY.md)

## Runtime and transaction

The candidate v6 key `deviceLocal/focus-runtime:1` records a format version, workspace incarnation and generation, runtime revision, per-document owner, active session, verified segments, next task and uncertainty. Its validator bounds the segment count, checks timestamps and local dates, reconciles segment duration with the active record, and refuses unsupported shapes. The native transaction checks the actual v6 database, migration admission, workspace incarnation and generation, owner and exact runtime revision. The first runtime write moves the committed workspace revision forward, closing already-loaded older v6 authoritative writes based on that prior snapshot. Older recovery builds refuse the runtime key on subsequent inspection. The staging server serves the newly pinned read-only artifacts alongside the new writer.

The running owner samples wall and monotonic time, checks for disagreement and bounds each observation gap to one minute. Normal checkpoint cadence is five seconds. Verified intervals exclude pauses, split at local-day and UTC-offset boundaries, and retain measured time separately from playback or UI ticks. Cold recovery offers explicit review and transfers owner atomically at the saved checkpoint. A running timer becomes paused and uncertain on that path. A paused timer remains paused. Resume requires a clock compatible with the last verified pause. Loss of the old owner, tab suspension and a clock jump supply zero inferred time.

Natural Pomodoro completion writes a unique session, verified evidence, cycle, native operation receipt and compatibility continuation in a single transaction. Retry reads the same receipt and checks that the operation and workspace match. An unconfirmed write keeps the exact operation in the current document for Retry. Restart relies on committed checkpoints and receipts. A failed transaction followed by a process crash can lose the still-uncommitted portion. The original checkpoint remains available for review. Pending manual breaks and running or paused break state are preserved. A short skip keeps the cycle count and a long skip resets it. Timer task validation happens inside the native transaction, and eligible task deletion detaches the active or queued task alongside the task write.

## User-visible contract

- Pomodoro supports approved 25, 45 and 60 minute presets, custom five-minute increments, Pause, Resume and Add 5 minutes through the 480-minute cap.
- Stopwatch uses the same owner and checkpoint rules. Saving requires at least one verified minute. Interrupted Pomodoros with at least one verified second save as partial records. The review can discard explicitly. Stopwatch time and verified interrupted time leave the Pomodoro cycle unchanged.
- Manual and automatic short and long breaks follow persisted Settings. A pending or active break can carry a next-session task. An active Focus or Stopwatch task can be reassigned without changing the elapsed interval.
- The Progress table credits verified interval dates, applies end-date attribution to eligible legacy records and excludes tombstones. Completed Pomodoros still count by the completion date. Historical legacy partial duration without portable evidence remains uncredited.
- Backup v3 preserves committed sessions, verified segments, cycle, tasks, habits and settings. Unfinished runtime and local receipts stay in the original profile. Download and independent reconstruction validate saved history, while the primary candidate reopens the same-origin profile to review the live state. Active timers cannot travel to another profile in a Backup v3 file.
- Recovery and candidate controls use keyboard-operable native inputs, named buttons, and concise live status. The time readout is quiet. The isolated timer labels are English. The read-only fallback retains English and Arabic status. Physical devices and hands-on assistive technology remain unqualified.

## Verification

| Lane                                        |  Passed | Failed | Skipped | Notes                                                                                                                                                |
| ------------------------------------------- | ------: | -----: | ------: | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Production unit and integration             |     191 |      0 |       0 | 19 files, including the 13 active legacy migration cases.                                                                                            |
| Final compatible service                    |      32 |      0 |       4 | Chromium 12, WebKit 10, Firefox 10. Two process-termination tests skip outside Chromium.                                                             |
| Staged release rehearsal                    |      14 |      0 |       4 | Chromium 6, WebKit 4, Firefox 4. Large-workspace and service-worker probes are Chromium-only.                                                        |
| Historical-client and Focus cutover         |      14 |      0 |       4 | Chromium 6, WebKit 4, Firefox 4. Process termination and one participation restart are Chromium-only.                                                |
| Pinned fallback and oversized recovery      |      11 |      0 |       4 | Chromium 5, WebKit 3, Firefox 3. Oversized and termination cases are Chromium-only.                                                                  |
| First Chromium Focus run                    |       0 |      2 |       0 | Wrong named Habit action and stale-owner state refresh.                                                                                              |
| Second Chromium Focus run                   |       1 |      3 |       0 | Task picker access name, takeover race with a running owner, and queued picker lookup.                                                               |
| Next Chromium Focus run                     |       2 |      2 |       0 | Crash and outage passed. Lost-acknowledgement injection hit the subsequent shell reload and a non-unique fixture title made task deletion ambiguous. |
| Interim Chromium Focus run                  |       3 |      1 |       0 | Recovery and retry, automatic break, and genuine crash passed. Backup click could be ignored while the shell reloaded.                               |
| Earlier mixed-service regressions, two runs | 27 / 28 |  5 / 4 |   4 / 4 | Build and test checkpoints during iteration. Retained separately from the final artifact result.                                                     |

The export race was reproduced after committed Focus state became available while the shell was still loading the new authoritative snapshot. Prepare Backup now stays disabled during that read and becomes available after it settles. The export test waits for the named download link and still exercises the native download and independent recovery. The lost-acknowledgement fixture now injects failure before completion readback. Both the original failure and the native committed state are independently observable. The latest service run specifically requires duplicated completion attempts to preserve one saved session. The staged release suite also passed twice.

Commands from the repository root in PowerShell:

```powershell
npm.cmd run build
$env:VITEST_MAX_WORKERS='1'
npm.cmd test
npm.cmd run typecheck
npm.cmd run lint
node e2e/compatible-service/build.mjs
node e2e/pinned-fallback/build.mjs
node e2e/pinned-fallback/build-rollback.mjs
rg -l -F 'focus-runtime:1' dist/doop/browser -g '*.js'
git diff --check

$env:PLAYWRIGHT_BROWSERS_PATH=(Resolve-Path .playwright-browsers).Path
$env:PLAYWRIGHT_JSON_OUTPUT_NAME='dist/h8i-final-service.json'
npm.cmd run e2e -- -c e2e/compatible-service/playwright.config.ts --workers=1 --output=test-results/h8i-final-service --reporter=list,json
$env:PLAYWRIGHT_JSON_OUTPUT_NAME='dist/h8i-staging-qualified.json'
npm.cmd run e2e -- -c e2e/staging-release/playwright.config.ts --workers=1 --output=test-results/h8i-staging-qualified --reporter=list,json
$env:PLAYWRIGHT_JSON_OUTPUT_NAME='dist/h8i-historical.json'
npm.cmd run e2e -- -c e2e/legacy-cutover/playwright.config.ts --workers=1 --grep 'unmodified v5 build|participation restart|handoff completion abort|handoff competing owners|rehearsal historical Focus|isolated Chromium browser crash' --output=test-results/h8i-historical --reporter=list,json
$env:PLAYWRIGHT_JSON_OUTPUT_NAME='dist/h8i-fallback.json'
npm.cmd run e2e -- -c e2e/pinned-fallback/playwright.config.ts --workers=1 --grep 'byte-identical|fresh same-origin|pending legacy Focus|above-cap candidate|termination during export' --output=test-results/h8i-fallback --reporter=list,json
npx.cmd prettier --check e2e/compatible-service e2e/staging-release e2e/pinned-fallback/read-only.ts e2e/pinned-fallback/entry.ts e2e/pinned-fallback/build.mjs e2e/pinned-fallback/build-rollback.mjs e2e/pinned-fallback/fallback.check.ts docs/DOOP_H8I_V6_FOCUS_COMPATIBILITY_REPORT.md docs/DOOP_H8I_PHASE_B_FINAL_READINESS_ASSESSMENT.md
```

Earlier focused runs used the same compatibility configuration with `--project=chromium --workers=1 --grep H8-I --reporter=list,json` and result names `h8i-focus-first`, `h8i-focus-rerun`, `h8i-chromium-focus` and `h8i-chromium-verified`. The two earlier full runs used result names `h8i-service` and `h8i-service-qualified`. The initial staging run used `h8i-staging`. All runs used disposable browser data.

[Final service JSON](../e2e/compatible-service/dist/h8i-final-service.json) · [Earlier service JSON](../e2e/compatible-service/dist/h8i-service-qualified.json) · [Staging JSON](../e2e/staging-release/dist/h8i-staging-qualified.json) · [Historical JSON](../e2e/legacy-cutover/dist/h8i-historical.json) · [Fallback JSON](../e2e/pinned-fallback/dist/h8i-fallback.json)

The writable artifact is 83,676 bytes across HTML, JavaScript and CSS, including 79,775 bytes of JavaScript. Its build ID is `0d3a8aeb3f247466955120c38870175ffc83b52d8ad32d97ee89b3aa92e4c0df` and manifest SHA-256 is `2f6f7cb02f9eda6cfa566c3c24bc723a9e8eca69f9e8a1bcab35060e6f71c62e`. The pinned fallback and rollback manifests were `9ef5dd06d1e5df937e1b3597cadf0152162237809780f93510a60f95bba4123a` and `2419c8fcd0cbca7db6ff6413e72899786c7fe2cdafdff5740290b76c273caa54`. Staging verifies the asset bytes before serving them. The H8-I runtime marker was absent from emitted production JavaScript.

The separate Chromium scale case repeated migration and independent export for 4,601 tasks. Both canonical files were 10,868,787 bytes. Admission measured 1,581 ms and 1,506 ms, with native exclusive work approximately 1,284 ms and 1,306 ms. The existing desktop threshold was 60 seconds. This did not measure mobile storage pressure or concurrent live Focus in a large workspace.

The first Chromium Focus run exposed a wrong habit action name in the new test and a stale-owner retry loop in the application. The test now targets the specific newly created habit. Conflict handling refreshes native runtime authority so the former owner can see the new state. Newer tests retain the native assertions for both failures. Original traces are preserved under `test-results/h8i-focus-first`.

## Boundaries

Scope covers the isolated Focus capability and representative current-service operations. Existing recovery-shell restrictions on advanced Task and Habit mutations, full Habit Details and other production screens remain documented in the H8-H matrix. No production deployment, migration, Backup v3 publication, Protected Replace or Merge was performed. The initial production bundle measured **383.24 kB** against **400 kB**, and all 13 legacy migration unit cases remain active.

[Phase B final readiness assessment](DOOP_H8I_PHASE_B_FINAL_READINESS_ASSESSMENT.md)
