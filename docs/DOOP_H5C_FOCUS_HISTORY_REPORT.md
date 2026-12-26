# Doop H5-C Focus History Report

## A. Feature audit

| Capability                                             | H5-C disposition                                                                                                                                                                                          |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pomodoro, Stopwatch, Completed and Interrupted history | Existing typed records and newest-first history were reused. Rows expose the task snapshot, start, recorded end, planned duration where applicable, and recorded duration.                                |
| Task association                                       | Existing active-session association remains in the timer. Saved-session reassignment and clearing are now available after verification of the v5 and Backup v2 contract.                                  |
| Unavailable tasks                                      | The recorded title remains visible after task deletion. The row identifies the unavailable reference when the task list has loaded. The editor allows selecting a current task or clearing the reference. |
| Date filtering and navigation                          | Existing Focus route, date picker and All dates action remain. Row ordering and filtering continue to use the saved dated record.                                                                         |
| History deletion                                       | The existing confirmed permanent removal remains available and is described as permanent. It now rejects a stale record. Reversible deletion and Undo remain gated.                                       |
| Progress synchronization                               | Existing history invalidation updates Focus, Overview, Progress and task-linked counts after commit. Attribution changes do not change measured time, the reporting date or cycle state.                  |

The H5-A audit called the existing action soft deletion. The repository uses an IndexedDB `delete` and physically removes the session. The v5 session validator accepts the existing association fields and has no deletion timestamp or tombstone. Backup v2 rejects an extra session deletion field. A metadata-only tombstone would be absent from the published backup, and restore could silently show a previously hidden row again. H5-C retains the legacy permanent removal as a separate confirmed action. Conditional acceptance requires explicit agreement on that limitation or a portable tombstone contract.

## B. User experience

Change session task opens the shared accessible dialog. The current association is retained until a successful commit. Cancel restores focus to the initiating row action. When the row disappears, the dialog uses the date filter as the fallback focus target. A storage failure preserves the choice for Retry. A changed or removed session requires closing the stale dialog and reviewing the current record. The history notice announces after commit. No duration controls are provided.

The history list now labels duration as recorded and explains its evidence limits and the report's end-date grouping. The start display explicitly uses the current viewing zone, because the portable row does not record the start zone. The end display uses the recorded completion offset.

## C. Data and backup integrity

The history editor reads session rows and workspace metadata in one readonly transaction. A write uses the observed generation and checks the expected current record within the write transaction. It validates the selected task from the same transaction. Missing and deleted targets cannot be linked. Only task ID and title snapshot are updated by reassignment. Clearing sets both to null. Existing immutable record fields are retained, including duration, status, identity, timestamps and end offset. Value comparison rejects differing committed records. V5 does not record a per-session revision that would distinguish an intervening change followed by restoration of all identical values.

Permanent removal uses the same observed-record check and touches the history store only. It does not undo or replay the Pomodoro cycle. The editor does not activate live Replace or Merge. Isolated Backup v2 verification uses synthetic history and disposable source and destination databases.

## D. Timing limitations

H5-B cold-start evidence, matching live-peer recovery, generation fencing and duplicate-completion reconciliation are retained. V5 has an end date and offset, a start and end instant, and an aggregate duration. It has no portable interval or provenance data to reconstruct pause placement, precise daily splits, or which older Interrupted aggregates were verified. Existing reports retain the end-date policy and current eligibility. Cross-midnight redistribution and new Interrupted time credit require the separately approved portable timing model.

## E. Bundle optimization

H5-B's initial output was **401,652 bytes**. The application shell imported and rendered Settings eagerly, including workspace controls and data management. H5-C defers the standalone Settings content until the first explicit opening of either Settings entry point. The app shell continues to start the timer service, and preference initialization remains independent of the dialog. The dialog retains its existing focus and close behavior, and the deferred block reports loading or a chunk failure. Clear receipt reconciliation in the panel runs when the panel is first opened. [Angular deferred loading](https://angular.dev/guide/templates/defer)

H5-C's initial output is **381,959 bytes (381.96 kB)**, comprising 351,966 bytes of JavaScript and 29,993 bytes of CSS. It dropped 19,693 bytes and has 18,041 bytes of headroom under the unchanged 400 kB warning threshold. The esbuild reports attribute 34,442 bytes of H5-B's main file to Settings sources and zero Settings source bytes to H5-C's main file. The deferred Settings component chunk is 28,275 bytes. The timer service remains in the initial chunk and the history presentation remains in the lazy Focus component.

## F. Browser verification

H5-B recorded 173 unit/integration passes, 62 Chromium Focus passes with two skips, and 77 broader Chromium passes with nine skips. The repository keeps **13 legacy migration cases outstanding**. The test command filters four and excludes the metadata-upgrade file containing nine.

| Verification                                | Result                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Production build                            | Passed at 381.96 kB initial, inside the unchanged budget.                                                                                                                                                                                                                                                                                                                                  |
| TypeScript, lint, formatting and whitespace | Passed.                                                                                                                                                                                                                                                                                                                                                                                    |
| Unit and integration                        | **175 passed, four skipped, zero failed across 18 files**. The reassignment and unlink round trip compares exact records, the retained cycle on the source, Focus and Progress totals, and eligible linked task counts. A separate test verifies that Backup v2 rejects a deletion field on a session.                                                                                     |
| Confirmed Chromium Focus                    | **70 passed, zero failed, two skipped** across desktop and mobile. The skipped mobile instances require a desktop Chromium process. The earlier attempts were **64 passed, six failed, two skipped** with invalid synthetic priorities and **68 passed, two failed, two skipped** before the Arabic accessible-name assertion matched the approved copy.                                   |
| Broader Chromium regressions                | **77 passed, zero failed, nine skipped**. Includes Tasks, Habits, Overview, Progress DST and end-date reporting, both Settings entry points in the existing browser fixtures, and legacy history deletion invalidation.                                                                                                                                                                    |
| Targeted Chromium Settings                  | **Five passed**. Covers Backup v2 validation, peer preference export, Clear All Data rollback and committed receipt recovery after a reload, and linked history after Task title autosave.                                                                                                                                                                                                 |
| WebKit broader runs                         | The first run was **10 passed, six failed**. The final app run was **12 passed, four failed** before the localized assertion and duration test synchronization were corrected. The Arabic locator rerun was **three passed** across Chromium desktop/mobile and WebKit mobile. The two unchanged playback tests failed where the test runner lacked the APIs needed for playback.          |
| WebKit history and duration reruns          | **Four history tests passed** together after fixture and locator corrections. The isolated duration check initially failed on H5-C and passed on H5-B. The test had reloaded immediately after Apply, without waiting for the commit acknowledgement. Waiting for the dialog to close and the new duration to display before reload retained the persistence assertion and passed on H5-C. |
| WebKit peer settings                        | The final broader run passed. The isolated run failed with a committed pending short break and no active break. The same isolated test failed the same way on H5-B. Automatic start requires a locally observed completion. The recorded traces establish the pending state, while the specific browser scheduling or competing-tab sequence remains unresolved.                           |

The first browser attempts at reassignment used synthetic tasks with a null priority, outside the actual v5 validator. The task list rejected the fixture, leaving the editor without valid options. The fixture now uses a supported priority, with all original assertions retained. The first backup report comparison also exposed that the input fixture and restored data used different task order at tied timestamps. The comparison now uses the source's stored pre-edit order.

```powershell
npm.cmd run build -- --configuration production --output-path dist/doop-h5c --stats-json
npm.cmd run build -- --configuration production --output-path dist/doop-h5c-final --stats-json
npm.cmd run typecheck
npm.cmd run lint
npx.cmd prettier --check src/app/app.component.ts src/app/app.component.html src/app/core/localization/localization.service.ts src/app/core/persistence/workspace.repository.ts src/app/core/persistence/focus-history.service.ts src/app/core/persistence/backup-portability.spec.ts src/app/features/focus/application/ambient-player.service.ts 'src/app/features/focus/pages/ambient-sound.component.*' 'src/app/features/focus/pages/focus-history.component.*' src/app/features/focus/pages/focus-extras-messages.ts e2e/focus-h5c.spec.ts e2e/focus-m6.spec.ts docs/DOOP_H5C_FOCUS_HISTORY_REPORT.md
git diff --check
$env:VITEST_MAX_WORKERS='1'
npm.cmd test -- --filter='^(?!.*(?:upgrades a v3 workspace|installs the unique index on upgrade|upgrades v2 databases|rolls back a failed migration)).*$' --exclude='**/workspace-metadata-upgrade.spec.ts'
```

Browser runs used disposable Playwright contexts and `node dist/h3a-serve.cjs <build>/browser <port>`. Ports 4430–4433 used `dist/doop-h5c`, ports 4440–4441 used `dist/doop-h5b-final`, and the remaining ports used `dist/doop-h5c-final`. Each used that port's loopback `DOOP_TEST_URL`, `DOOP_RELEASE_BROWSERS=1`, and `PLAYWRIGHT_BROWSERS_PATH` pointing at `.playwright-browsers`. Each appended `--output=test-results/h5c-<label> --reporter=list,json` and wrote `dist/h5c-<label>.json`.

```powershell
# 4430, chromium
npm.cmd run e2e -- --project chromium-desktop --project chromium-mobile --workers=2 --timeout=90000 focus-h5c.spec.ts focus-h5b.spec.ts focus-h5.spec.ts focus-m6.spec.ts focus-m7.spec.ts focus-reliability.spec.ts focus.spec.ts
# 4431, webkit
npm.cmd run e2e -- --project webkit-mobile --workers=1 --timeout=90000 focus-h5c.spec.ts focus-m6.spec.ts focus-m7.spec.ts
# 4432, regression
npm.cmd run e2e -- --project chromium-desktop --project chromium-mobile --workers=2 --timeout=90000 habits.spec.ts habits-calendar.spec.ts habit-details.spec.ts progress.spec.ts tasks-workflow.spec.ts overview.spec.ts foundation.spec.ts
# 4433, settings
npm.cmd run e2e -- --project chromium-mobile --workers=1 --timeout=90000 settings-data.spec.ts task-title.spec.ts --grep 'linked history|failed Clear receipt|checks a committed Clear receipt|downloads a versioned backup|exports the committed preference'
# 4434, chromium-final
npm.cmd run e2e -- --project chromium-desktop --project chromium-mobile --workers=2 --timeout=90000 focus-h5c.spec.ts focus-h5b.spec.ts focus-h5.spec.ts focus-m6.spec.ts focus-m7.spec.ts focus-reliability.spec.ts focus.spec.ts
# 4435, webkit-final
npm.cmd run e2e -- --project webkit-mobile --workers=1 --timeout=90000 focus-h5c.spec.ts focus-m6.spec.ts focus-m7.spec.ts
# 4436, webkit-peer
npm.cmd run e2e -- --project webkit-mobile --workers=1 --timeout=90000 focus-m6.spec.ts --grep 'settings changed in another tab'
# 4437, arabic
npm.cmd run e2e -- --project chromium-desktop --project chromium-mobile --project webkit-mobile --workers=1 --timeout=45000 focus-h5c.spec.ts --grep '320 px in Arabic Dark'
# 4438, chromium-confirmed
npm.cmd run e2e -- --project chromium-desktop --project chromium-mobile --workers=2 --timeout=90000 focus-h5c.spec.ts focus-h5b.spec.ts focus-h5.spec.ts focus-m6.spec.ts focus-m7.spec.ts focus-reliability.spec.ts focus.spec.ts
# 4439, webkit-duration
npm.cmd run e2e -- --project webkit-mobile --workers=1 --timeout=90000 focus-m6.spec.ts --grep 'validates durations, persists selections'
# 4440, webkit-baseline-peer
npm.cmd run e2e -- --project webkit-mobile --workers=1 --timeout=90000 focus-m6.spec.ts --grep 'settings changed in another tab'
# 4441, webkit-baseline-duration
npm.cmd run e2e -- --project webkit-mobile --workers=1 --timeout=90000 focus-m6.spec.ts --grep 'validates durations, persists selections'
# 4442, webkit-history-ok
npm.cmd run e2e -- --project webkit-mobile --workers=1 --timeout=90000 focus-h5c.spec.ts
# 4443, webkit-duration-confirmed
npm.cmd run e2e -- --project webkit-mobile --workers=1 --timeout=90000 focus-m6.spec.ts --grep 'validates durations, persists selections'
```

## G. Acceptance gaps

Keyboard focus, Arabic RTL, narrow layouts and stored history evidence are covered by the automated checks below. Physical-device testing and live screen-reader output remain outside that evidence. The Penpot connector reported no connected session. The implementation used the approved history and reliability descriptions and references in the design inventory. Final visual parity remains unverified.

The installed Windows WebKit runner lacks `AudioContext`, `AudioBufferSourceNode` and `webkitAudioContext`. A fresh Playwright probe evaluated `typeof` for those three globals in new pages and returned three `undefined` values on WebKit and `function`, `function`, `undefined` on Chromium. Ambient playback now advertises an unavailable state on a browser without an audio context and retains editable settings. Focus and the timer continue to operate independently. Existing API-dependent audio test coverage is kept separate from fallback verification.

The Chromium process-crash regression reused the disposable CDP `Browser.crash` profile test. The history write failure and the separate lost Focus-completion acknowledgement were injected failures. They exercised known failure recovery and commit reconciliation respectively.

## H. Next recommendation

Recommend conditional acceptance for the verified v5 history interactions and the bundle improvement. Keep final Focus acceptance open for portable soft delete and Undo, timing evidence, and device/assistive-technology verification. The next bounded browser verification should capture which tab commits a peer-settings transition and whether that tab observed completion, then verify audio on a physical Safari device. Keep IndexedDB v5, Backup v2 and the existing production restore gates. No production migration, real workspace data, Penpot changes, or subsequent milestone was part of this batch.
