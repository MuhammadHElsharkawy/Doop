# Doop H5-A Focus Foundation Report

## A. Feature inventory

| Capability                    | Starting point                                                                                                                                              | H5-A disposition                                                                                                                                                                                                    |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Duration and presets          | The Focus page already offered 25, 45 and 60 minute presets and a custom duration of 5 to 480 minutes in 5-minute steps.                                    | Reused the picker and validation. Added a clear eight-hour limit for extensions and enabled an exact five-minute extension while paused or running.                                                                 |
| Start, Pause, Resume and Stop | The timer and Stopwatch already shared a persisted active-session slot and stop review.                                                                     | Reused those controls and made phase and committed-outcome feedback explicit.                                                                                                                                       |
| Completion and interruption   | The repository already wrote completion and cycle state atomically. Early stop was presented as Partial and excluded from current reporting.                | The UI presents Interrupted and retains the existing v5 and Backup v2 encoding. Verified Interrupted time credit still needs the history and reporting contract described below.                                    |
| Short/long breaks and cycle   | Configurable durations, automatic or manual transitions, and Skip already existed. Fresh settings defaulted to automatic, and pending breaks stored a kind. | Fresh settings default to manual. The live long-break interval determines an unstarted break's kind. An active break keeps its committed kind and duration. Short Skip preserves the cycle and long Skip resets it. |
| Stopwatch                     | Start, pause, resume, save and discard already existed. The previous minimum was one second.                                                                | New saves require one minute of accumulated focused time. The existing reader still accepts historical values. Stopwatch uses the existing focused-time metrics and never advances the cycle.                       |
| Task association              | Task Details could preselect a task. Existing deletion logic detached active associations.                                                                  | Focus can now reassign or clear an active or paused session association. Pending and active breaks offer a next-task selection. See section D for route and queue behavior.                                         |
| Recovery and ownership        | Live timing reused monotonic samples, persisted checkpoints, and peer evidence. Workspace generation and active/cycle revisions guarded mutations.          | Reused the existing engine and fences. Cold recovery and durable acknowledgement limits remain open.                                                                                                                |
| History and sound             | Focus already displayed dated history and supported soft deletion. Existing settings stored ambient sound and volume.                                       | Reused these features and translated the Interrupted status. Session history redesign and separate Focus/break completion cues remain deferred.                                                                     |
| Layout and accessibility      | Responsive Focus layout and shared controls existed.                                                                                                        | Added a timer ring, named task controls, a committed cycle count, and phase/save announcements. The timer digits update outside the live region.                                                                    |

Reviewed the Phase 3 handoff, design inventory and tokens, interaction/reliability contracts, roadmap and open issues, H4-E baseline, and the H2-C.2H/I Focus handoff and participation evidence. The H2 implementations remain isolated from this production feature.

## B. Implementation

- `features/focus/domain/focus-timer.ts` owns extension eligibility, the Stopwatch minimum, the effective pending-break kind, and the task-assignment transition. An active session at its deadline takes the existing completion path before an assignment can alter attribution.
- `features/focus/domain/focus-settings.ts` changes the fallback for fresh settings. A saved automatic preference continues to apply. Completing a Focus session uses the authoritative settings from the same transaction as the cycle and history writes.
- `core/persistence/workspace.repository.ts` resolves the requested task in the existing Focus transaction and rejects unavailable references. It still verifies workspace generation, active revision and cycle revision.
- `features/focus/application/focus-timer.service.ts` exposes effective pending-break and cycle state, holds a document-local next-task selection, and publishes a saved outcome only after the repository confirms commit.
- `features/focus/pages/focus-page.component.*`, `focus-messages.ts` and `focus-extras-messages.ts` implement the responsive timer and bilingual status/control copy. Existing dialogs and form validation are reused. The extension control preserves focus at the limit and is disabled to assistive technology.

## C. Timer reliability

Live elapsed time uses the established monotonic anchor. Pause stores the verified active interval and Resume establishes a new anchor without crediting paused time. A paused extension preserves elapsed time and the pause timestamp. Reassignment keeps the existing session identity, timing context and elapsed time. Competing commands compare generation, session and cycle revisions inside IndexedDB. BroadcastChannel and visible-document polling refresh peer state. The fenced transaction is the enforcement boundary.

The existing completion transaction couples history, cycle and active state. Failure injection covers rollback, and competing completion attempts can commit at most one matching result. Reopening reads authoritative state, but the live v5 path lacks a dedicated durable completion receipt that can prove the outcome of every lost response. H2 participation and abandoned-owner recovery are still separate gates. Historical unfenced builds retain their documented v5 access.

Warm re-anchoring and peer reconciliation do not prove elapsed time when every authoritative document is gone. The retained cold-start flow can derive elapsed time from the persisted wall anchor and can classify a timer as complete at its stored deadline. A positive wall-clock jump with no live witness is an unresolved verification gap for Pomodoro, Stopwatch and breaks. H5-A adds no new wall-clock recovery path. Graceful browser restart with a paused Stopwatch, tab closure, Chromium lifecycle freeze and simulated clock movement are separate tests with different guarantees. Actual browser-process crashes during a commit and receipt-based reconciliation in the live application remain unverified.

## D. Task integration

Selecting a task before Start remains a selection. During an active or paused Focus or Stopwatch, the Current task control applies a fenced association change without changing the timer identity. The committed final task and title snapshot are used when history is inserted. Deletion in another tab detaches through the existing Tasks integration. Undo offers the task again for selection without reattaching it.

The Next Focus task selector applies while the break is pending, running or paused. The selection survives navigation in the same document and clears at a workspace-generation change. It is in memory. Closing or reloading the document can lose it. The existing `?task=` route preselects or queues a task and does not automatically reassign an already running session on reload. Use Current task to explicitly reassign a running or paused timer.

## E. History and persistence boundaries

Production opens IndexedDB v5. Existing stores, indexes and session data shapes are unchanged. The stored `partial` status remains compatible with the Backup v2 reader. Existing shorter Stopwatch records remain readable. Browser checks used disposable profiles/contexts and loopback origins. Unit tests used synthetic data and disposable fake IndexedDB. Production v6, Protected Replace and Merge remain gated. No production migration or real workspace was used.

Focus history already presents a date and recorded task snapshot. Existing deletion and Progress behavior are retained. Deferred work includes accurate interval allocation across midnight, credit for verified Interrupted time, independent completion-cue preferences, history reassignment, and an approved history deletion/Undo workflow. Existing duration totals and time-zone context do not reconstruct all active intervals or distinguish every uncertain or verified historical segment. Preserve the distinction between date of natural completion and local dates on which active time occurred. OI-08 also keeps the task-specific Interrupted count open separately from total Focused Time.

## F. Verification

The H4-E baseline reports 167 unit/integration passes, 85 broader Chromium passes with nine skips, and 17 Habits-focused WebKit passes. The browser runs cover different selections of specifications.

| Check                                | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Production build                     | Passed at **399,626 bytes (399.63 kB)** initial size, **1,188 bytes** above H4-E and **374 bytes** below the unchanged warning threshold. Main JavaScript was 369,633 bytes and CSS was 29,993 bytes. An intermediate build reached 400.16 kB. Keeping display logic in the lazy Focus route brought the initial bundle below budget.                                                                                                                                                                                            |
| Unit and integration                 | **171 passed, four skipped across 18 files.** Nine cases in the excluded metadata-upgrade file and the four filtered cases leave **13 legacy migration cases outstanding**. The added and updated specs exercise the Stopwatch threshold, paused extension, reassignment invariants, dynamic pending-break kind, linked session persistence and automatic-break rollback.                                                                                                                                                        |
| Chromium Focus suite                 | **52 passed, one failed, one skipped**. The desktop browser restart hit the 30-second timeout under the broader run and passed in the targeted run with a separate persistent profile. The mobile restart case was intentionally skipped.                                                                                                                                                                                                                                                                                        |
| Chromium broader regression          | **76 passed, one failed, nine skipped**. The mobile Overview stored-day case timed out under suite load and passed on rerun. Both Chromium projects verified task deletion detaches the active timer and Undo leaves it detached. Habits history, Progress DST, and Tasks draft recovery also passed.                                                                                                                                                                                                                            |
| Chromium linked history and Settings | **Nine passed, one failed**. The desktop backup download case timed out under suite load and passed on rerun. The focused Overview and backup rerun was **four passed** across desktop and mobile. Clear All Data receipt and rollback, preference export, and original Task title attribution passed.                                                                                                                                                                                                                           |
| New Focus cases across browsers      | **Seven passed, two skipped** in the targeted Chromium desktop/mobile and WebKit mobile run. Both new interaction cases passed in all three projects. The two non-desktop restart instances were intentionally skipped. The desktop test closed and relaunched Chromium on a disposable persistent profile. Its stored 65 seconds and intervening wall-time gap were simulated.                                                                                                                                                  |
| WebKit Focus suite                   | **Eight passed, six failed, one skipped** in the broader run. The two new interactions passed in the targeted run after the test waited for enabled controls and workspace startup. The peer-settings test passed on rerun when the timed page was explicitly foregrounded for the automatic transition. Both ambient-audio failures reproduced against the H4-E build at the same assertions. The H4-E mixed-session test was inconclusive because it reached the updated Interrupted label assertion on the older application. |

The final Chromium Focus rerun recorded **53 passed, zero failed, one skipped**, including the desktop restart. In WebKit the mixed-session history case initially failed at the date filter. Playwright fill populated the input, while the component awaited a committed change event. The targeted rerun explicitly sent that event and recorded **one pass** without changing the filter assertions or application code. The native date-picker interaction on a physical Safari device remains unverified. The two ambient-audio cases remain open.

Production build, TypeScript, lint, changed-file formatting and Git whitespace checks passed. The test changes are in `focus-cycle.spec.ts`, `focus-timer.spec.ts`, `workspace.repository.spec.ts`, and the Playwright specs `focus-h5`, `focus-m6`, `focus-m7`, `focus`, `task-title` and `tasks-workflow`. Fixtures that formerly saved a few seconds of Stopwatch time now accrue a minute without weakening the attribution checks. The deletion test asserts the selected task, so a visible option after Undo cannot be mistaken for reattachment.

```powershell
npm.cmd run build -- --configuration production --output-path dist/doop-h5a-final --stats-json
npm.cmd run typecheck
npm.cmd run lint
npx.cmd prettier --check src/app/core/persistence/workspace.repository.ts src/app/core/persistence/workspace.repository.spec.ts 'src/app/features/focus/domain/focus-*.ts' 'src/app/features/focus/application/focus-timer.service.ts' 'src/app/features/focus/pages/focus-page.component.*' 'src/app/features/focus/pages/focus*messages.ts' e2e/focus-h5.spec.ts e2e/focus-m6.spec.ts e2e/focus-m7.spec.ts e2e/focus.spec.ts e2e/task-title.spec.ts e2e/tasks-workflow.spec.ts docs/DOOP_H5A_FOCUS_FOUNDATION_REPORT.md
git diff --check
$env:VITEST_MAX_WORKERS='1'
npm.cmd test -- --filter='^(?!.*(?:upgrades a v3 workspace|installs the unique index on upgrade|upgrades v2 databases|rolls back a failed migration)).*$' --exclude='**/workspace-metadata-upgrade.spec.ts'
```

Each browser run served its build with `node dist/h3a-serve.cjs <build>/browser <port>`. `DOOP_TEST_URL` was the matching loopback origin, `DOOP_RELEASE_BROWSERS=1`, and `PLAYWRIGHT_BROWSERS_PATH` pointed to `.playwright-browsers`. Each command used `--output=test-results/h5a-<label> --reporter=list,json` and wrote its JSON report under `dist/h5a-<label>.json`.

```powershell
# 4410, focus-final
npm.cmd run e2e -- --project chromium-desktop --project chromium-mobile --workers=3 focus-h5.spec.ts focus-m6.spec.ts focus-m7.spec.ts focus-reliability.spec.ts focus.spec.ts
# 4411, webkit-final
npm.cmd run e2e -- --project webkit-mobile --workers=1 --timeout=90000 focus-h5.spec.ts focus-m6.spec.ts focus-m7.spec.ts
# 4412, regression-final
npm.cmd run e2e -- --project chromium-desktop --project chromium-mobile --workers=3 habits.spec.ts habits-calendar.spec.ts habit-details.spec.ts progress.spec.ts tasks-workflow.spec.ts overview.spec.ts foundation.spec.ts
# 4413, linked-final
npm.cmd run e2e -- --project chromium-desktop --project chromium-mobile --workers=1 task-title.spec.ts settings-data.spec.ts --grep 'linked history|failed Clear receipt|checks a committed Clear receipt|downloads a versioned backup|exports the committed preference'
# 4414, webkit-h4e-control, serving dist/doop-h4e/browser
npm.cmd run e2e -- --project webkit-mobile --workers=1 --timeout=90000 focus-m7.spec.ts --grep 'links both modes|ambient playback|sound preferences'
# 4415, new-final
npm.cmd run e2e -- --project chromium-desktop --project chromium-mobile --project webkit-mobile --workers=1 --timeout=90000 focus-h5.spec.ts
# 4416, timeouts-repeat
npm.cmd run e2e -- --project chromium-desktop --project chromium-mobile --workers=1 overview.spec.ts settings-data.spec.ts --grep 'counts eligible focus records|downloads a versioned backup'
# 4417, peer-webkit-repeat
npm.cmd run e2e -- --project webkit-mobile --workers=1 --timeout=90000 focus-m6.spec.ts focus-m7.spec.ts --grep 'settings changed in another tab|links both modes'
# 4418, focus-confirmed
npm.cmd run e2e -- --project chromium-desktop --project chromium-mobile --workers=2 --timeout=90000 focus-h5.spec.ts focus-m6.spec.ts focus-m7.spec.ts focus-reliability.spec.ts focus.spec.ts
# 4419, webkit-history
npm.cmd run e2e -- --project webkit-mobile --workers=1 --timeout=90000 focus-m7.spec.ts --grep 'links both modes'
```

## G. Accessibility and design

The implementation uses the existing tokens and localized task, control and outcome labels. The timer uses stable numeric ordering in both document directions. Its visible phase and committed-outcome status are live announcements. Second-by-second values are manually inspectable without live announcements on each tick. The progress ring is decorative, uses no transition, and has a forced-colors boundary. Automated and keyboard evidence covers the exercised controls, narrow layouts and Arabic Dark. Live Penpot was disconnected. This work used approved handoff documentation for design comparison. Physical-device, screen-reader output, contrast audit and final visual parity remain outstanding.

## H. Next recommendation

Review the approved recovery decision for cold timing and agree on the minimum portable evidence for verified focus intervals, including interrupted time and midnight boundaries. The next coherent Focus slice can then align History presentation, attribution and reporting with the evidence it can safely show. Keep the migration and restore gates separate. Stop H5-A for product review before starting that implementation.
