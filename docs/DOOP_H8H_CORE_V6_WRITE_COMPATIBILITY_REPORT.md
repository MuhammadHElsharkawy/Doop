# Doop H8-H Core v6 Write Compatibility

## A. Compatibility audit

The H8-G service verifies the committed candidate IndexedDB v6 workspace and patches a bounded subset of existing records. The main application still uses its production v5 repositories. The [service acceptance matrix](DOOP_H8H_RECOVERY_SERVICE_ACCEPTANCE_MATRIX.md) lists essential and optional operations, the fields they touch, and the remaining blockers.

The candidate layout has portable saved sessions, session timing evidence, history tombstones, Focus cycle and cue settings, and device-local operation receipts. Its pinned readers accept a string at `deviceLocal/draft` and narrowly validated receipts under `receipt:*`. They reject unknown device-local keys. The v5 live engine uses active-session and owner records from a different contract. Connecting that engine to the current candidate layout would leave either the pinned recovery readers unable to admit the workspace or restart without the live evidence required to resume safely. H8-D's reconciled v5 completion receipts establish what can cross the cutover. They provide no new v6 timer ownership or live-write path.

The production engine's `ActiveSession` stores a session ID, running or paused state, start and resume timestamps, accumulated active milliseconds, optional planned duration, task association and timing revision. Its timing checkpoint includes a wall anchor, elapsed-at-anchor, pause timestamp, timezone and UTC offset. For a v6 runtime, Start and Resume would have to acquire and verify owner authority alongside that state. Pause and extension would have to compare the owner and revision before changing the checkpoint or planned duration. Task reassignment and break queuing would need an atomic check against the referenced task and the same owner. Stop and completion would need to bind any saved result and verified timing segments to the same session identity and receipt. The existing v6 cycle fields are `completedFocusSessions` and `pendingBreak`. They are preserved by the supported history edits. None of these saved fields can recover an active timer by itself.

## B. Implemented write contract

The separate 1.1.0 recovery artifact supports four-field task details autosave for the title, due date, priority, and expected Focus sessions. Input is checkpointed in IndexedDB. Valid new input is saved after a short delay or before leaving the editor. Input that needs correction stays in the device-local draft when the committed checkpoint can be confirmed. Reload offers Restore for review or Discard. Restoring a draft populates the editor for explicit save. The comparison shows current and draft values. If the same field changed, the reviewed draft remains available and submission is blocked. Failure to checkpoint and failure to commit have separate retry paths.

The local slot uses a versioned string containing task ID, creation timestamp, generation, a unique draft revision and four-field baseline and input. It allows one persisted draft per workspace, with the four fields reviewed together. Independent per-field recovery and a multi-draft queue remain restricted. A compatible service tab holding a stale token cannot replace or discard a newer draft. An opaque value from another version or a draft for a different task keeps the slot reserved. Manual task editing remains available where the existing patch contract permits it. This uses the existing single-slot representation and adds no store or index. It makes no attempt to reinterpret old draft payloads.

Live Pomodoro, Stopwatch, Start, Pause, Resume, extension, Stop, manual or automatic breaks, Skip Break, live task association and queued tasks remain restricted. Saved History task reassignment uses the existing narrow patch. A complete live-timer qualification needs versioned local active state and ownership with checkpoint provenance and a single atomic commit for timing evidence, saved session, cycle and exact receipt. It must include pinned readers that can safely inspect that runtime state and a way to return to the primary service. The unresolved elapsed-time policy remains wait, review through the existing supported flow, or cancel the cutover. An unavailable owner does not establish verified elapsed time.

## C. Data integrity

A checkpoint verifies v6, the committed cutover authority, incarnation, generation, draft compare-and-swap, and the task creation identity against its native task-index row. It does not advance the authoritative workspace revision. The task save independently checks the committed head and exact prior task row. It binds the command and its four values to the expected draft and consumes that draft in the same transaction as the task patch and operation receipt. A failed commit preserves the checkpoint. A matching committed receipt reconciles a retry without applying it twice. The transaction patches the task record while preserving task extensions, order, historical completion evidence and packing.

Backup v3 reads authoritative records. The single-slot draft stays local during export and is absent on independent recovery. Candidate task details, habit metadata, sessions, intervals, cycle, and historical goals are preserved by the existing verified reader and writer. Generation changes close stale writes. The reboot, reset, and admission cases in these checks run on isolated workspaces.

## D. Same-origin outage and return

The rehearsal starts from the genuine historical client, uses the prepared client and committed v6 cutover, returns HTTP 503 for the primary candidate, and opens the independently served pinned fallback. The recovery artifact uses its own versioned assets. The test creates a task, checkpoints an invalid title, exports the unchanged authoritative task, reloads, opens the draft with the keyboard, and saves the corrected four fields. It exercises task lifecycle, binary habit actions and correction, saved Focus association, Settings and the accessible Progress table. It validates Backup v3, compares the prior records and saved Focus evidence, and returns to the primary candidate, which commits a continuation receipt. The recovery artifact can reopen the workspace and export equivalent authoritative data. Live timer operations and a crash during a newly started v6 session are outside the proven flow because that write contract is unavailable.

## E. Verification

Production build measured **383.24 kB** initial against the historical H8-G measurement of 382.97 kB and the 400 kB warning threshold. The workspace already contained local production edits at the start of H8-H, so the historical difference is not an isolated feature delta. A search of emitted production JavaScript found no H8-H draft envelope. The independent 1.1.0 artifact is 61,893 bytes across HTML, JavaScript and CSS. JavaScript is 58,120 bytes. The reproducible build ID is `4a3878d6ba779afe7c97d54ecba3d5e4e7c9e16221b3d717b01f2e76989fd669`. The manifest SHA-256 is `d39863b215e88b06230485e2fef84aa1fbbf8f3cda59a8ab4a52149933267ad2`. Two builds agreed. The staging server verifies each asset against the manifest before serving it.

| Lane                                                 | Passed | Failed | Skipped | Notes                                                                                                            |
| ---------------------------------------------------- | -----: | -----: | ------: | ---------------------------------------------------------------------------------------------------------------- |
| Unit and integration                                 |    191 |      0 |       0 | 19 files, with the 13 legacy migration cases active.                                                             |
| First service run                                    |     19 |      0 |       2 | Before the final draft race test and the final artifact build.                                                   |
| Expanded service run before fixes                    |     20 |      2 |       2 | WebKit draft announcement and navigation failed.                                                                 |
| Interim service rerun after announcement fix         |     22 |      0 |       2 | The artifact was rebuilt during this run. The final run below uses a fixed build for all projects.               |
| Final service artifact                               |     22 |      0 |       2 | Chromium 8, WebKit 7, Firefox 7. Genuine termination skips outside Chromium.                                     |
| Pinned fallback and oversized/termination regression |     11 |      0 |       4 | Chromium 5, WebKit 3, Firefox 3. Non-Chromium skips cover the Chromium-only oversized and termination scenarios. |
| Historical client and Focus handoff                  |     14 |      0 |       4 | Chromium 6, WebKit 4, Firefox 4. Restart-receipt and process-termination scenarios are Chromium-only.            |
| Same-origin staging                                  |     14 |      0 |       4 | Chromium 6, WebKit 4, Firefox 4. Large-workspace and worker interception tests are Chromium-only.                |
| Production Chromium smoke                            |      5 |      0 |       0 | Backup download and validation, reset rollback, title debounce, four-field editor queue and selected civil date. |

The expanded service run found two WebKit issues. An invalid input could replace the durable draft announcement before it was observed. The editor now states that the draft is stored and the fields still need review, after checking that the checkpoint succeeded. Back could also be ignored if autosave was settling at the time of the click. Navigation now awaits the active save and proceeds after settlement. Both original results and their error traces are retained. These issues are separate from the historical pinned-fallback transposition timeout.

Genuine Chromium termination covered an in-flight supported workspace write, pinned export and a staged upgrade. Quota failures were injected through native IndexedDB calls. Live v6 Focus termination, mobile resource pressure and real external readback were unexecuted.

Commands were run in PowerShell from the repository root. Browser binaries came from the repository's disposable test infrastructure.

```powershell
npm.cmd run build
$env:VITEST_MAX_WORKERS='1'
npm.cmd test
npm.cmd run typecheck
npm.cmd run lint
npx.cmd prettier --check e2e/compatible-service e2e/staging-release/server.ts e2e/pinned-fallback/fixture-entry.ts e2e/pinned-fallback/fallback.check.ts docs/DOOP_H8H_CORE_V6_WRITE_COMPATIBILITY_REPORT.md docs/DOOP_H8H_RECOVERY_SERVICE_ACCEPTANCE_MATRIX.md
node e2e/compatible-service/build.mjs
rg -l -F 'doop:h8h-task-draft:1:' dist/doop/browser -g '*.js'

$env:PLAYWRIGHT_BROWSERS_PATH=(Resolve-Path .playwright-browsers).Path
$env:PLAYWRIGHT_JSON_OUTPUT_NAME='dist/h8h-service-qualified.json'
npm.cmd run e2e -- -c e2e/compatible-service/playwright.config.ts --workers=1 --output=test-results/h8h-service-qualified --reporter=list,json
$env:PLAYWRIGHT_JSON_OUTPUT_NAME='dist/h8h-fallback.json'
npm.cmd run e2e -- -c e2e/pinned-fallback/playwright.config.ts --workers=1 --grep 'byte-identical|fresh same-origin|pending legacy Focus|above-cap candidate|termination during export' --output=test-results/h8h-fallback --reporter=list,json
$env:PLAYWRIGHT_JSON_OUTPUT_NAME='dist/h8h-history.json'
npm.cmd run e2e -- -c e2e/legacy-cutover/playwright.config.ts --workers=1 --grep 'unmodified v5 build|participation restart|handoff completion abort|handoff competing owners|rehearsal historical Focus|isolated Chromium browser crash' --output=test-results/h8h-historical --reporter=list,json
$env:PLAYWRIGHT_JSON_OUTPUT_NAME='dist/h8h-staging.json'
npm.cmd run e2e -- -c e2e/staging-release/playwright.config.ts --workers=1 --output=test-results/h8h-staging --reporter=list,json
$env:PLAYWRIGHT_JSON_OUTPUT_NAME='dist/h8h-production.json'
npm.cmd run e2e -- --workers=1 --project=chromium-desktop --grep 'downloads a versioned backup|failed Clear receipt|rapid typing debounces|tracks the selected civil date|four-field queue' --output=test-results/h8h-production --reporter=list,json
```

The pre-correction service runs used the same suite configuration at different checkpoints with `--output=test-results/h8h-service` and `--output=test-results/h8h-service-final`, and JSON filenames `h8h-service.json` and `h8h-service-final.json`. The announcement-only rerun used `--output=test-results/h8h-service-corrected` and `dist/h8h-service-corrected.json`. Their results are retained separately. [Final service JSON](../e2e/compatible-service/dist/h8h-service-qualified.json) · [Original failure JSON](../e2e/compatible-service/dist/h8h-service-final.json) · [Pinned fallback JSON](../e2e/pinned-fallback/dist/h8h-fallback.json) · [Historical client JSON](../e2e/legacy-cutover/dist/h8h-history.json) · [Staging JSON](../e2e/staging-release/dist/h8h-staging.json) · [Production smoke JSON](../dist/h8h-production.json)

The H8-G fallback failure came from the Chromium pending-legacy-Focus test. The trace showed the historical Pause control, the native snapshot and old-page closure, followed by a five-second failure waiting for the transposition abort marker. The fallback page and export had yet to start. The prior fixture exposed only blocked, aborted and committed outcomes. It could not distinguish an outstanding open request from an upgrade handler that had begun. H8-H records the native open request, versionchange entry, source-read result and terminal event in the test fixture. The original assertions and five-second deadline are preserved. All three H8-H engines reported open-requested, versionchange, active-focus-found and aborted, and passed the fallback refusal and unchanged-record checks. The original timeout cause remains unresolved.

## F. Production isolation

Implementation lives in the isolated recovery artifact, local staging server and Playwright fixtures. It uses the existing candidate v6 marker `doop-h8b-portable-2` and Backup v3. The production build imports none of the H8-H entries. The production database version and Backup v2 export entry point stay as configured in the repository. Restore, Merge, and advanced writer gates are untouched. H8-H performed no real-data migration or deployment.

## G. Remaining release gates

- Approve and qualify the candidate live Focus authority contract, then verify pause/resume races, ownership loss, durable completion acknowledgement, genuine process termination, cycle and pending-break preservation, and uncertain recovery. If product policy authorizes an explicit disposition beyond waiting or cancelling, verify that separately.
- Verify physical Android Chrome and iOS Safari. Include signed disposable Capacitor apps where supported. Lab evidence must cover Focus suspension, process termination, native storage pressure, offline startup, portable export and backup equivalence.
- Pin and rehearse artifacts on an authorized same-origin staging deployment with outage monitoring and a compatible normal-service return. This milestone uses a loopback staging server.
- Keep Protected Replace separately gated on an authorized external destination, completed write and close, independent readback, byte and semantic equality at a matching workspace revision, and native device evidence. H8-F records WebKit OPFS `UnknownError`. An in-browser download or OPFS staging entry gives no evidence of external readback. Merge retains its independent gate.
- The staging task-draft UI was exercised with native controls, a keyboard Restore action and focus return to the title. The recovery shell uses English strings. Production Arabic RTL and Light/Dark paths were outside this change. Hands-on screen-reader and physical-device verification remain open.

## H. Phase B recommendation

Restricted service only. Draft support closes one essential gap. Live Focus and Stopwatch still block full core service and H8-H acceptance criteria 2 and 7. Production cutover, Backup v3 publication and live restore remain no-go. The next bounded implementation should qualify a versioned active Focus runtime and ownership contract, including pinned-reader compatibility and an atomic completed-session/evidence/cycle/receipt transaction, before exposing timer controls.
