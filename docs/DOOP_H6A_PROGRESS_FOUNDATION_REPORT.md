# Doop H6-A Progress Foundation Report

## A. Progress feature inventory

| Requirement                                                  | H6-A disposition                                                                                                                                                                                            |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Day, Week, Month and Custom                                  | Implemented with civil-date boundaries. Week replaces the rolling seven days. The rolling 30-day selection was retired in favor of calendar Month.                                                          |
| Focused Time and Completed Pomodoros                         | Retained recorded end-date attribution. The summary counts Pomodoros independently of Stopwatch. Saved Stopwatches under 60 seconds and Interrupted history are excluded from Focused Time.                 |
| Tasks Completed                                              | Limited to the distinct tasks with a latest retained completion in the selection, including retained soft-deleted tasks. V5 clears the completion on reopening. Full event history cannot be reconstructed. |
| Habit Consistency                                            | Equal-weight average of eligible binary habits. Unknown coverage and empty denominators have distinct handling.                                                                                             |
| Daily duration goal, goal achievement and average attainment | Gated. Existing legacy session-count goals remain unchanged.                                                                                                                                                |
| Period comparison                                            | Focus time and habit consistency compare equivalent closed dates when both sides have sufficient evidence. Task event comparisons and duration-goal trends remain gated.                                    |
| Daily chart and Overview                                     | Retained the existing semantic daily table with decorative time bars. Overview still reads today independently.                                                                                             |

Reviewed H5-C history and bundle evidence, H5-B timing limits, H4-E binary schedules and lifecycle, H3-K Tasks scope, and the approved handoff, interaction, accessibility, inventory, design-system, roadmap and open-issues documents.

## B. Metric contracts

Date ranges are inclusive. Day selects one civil date. Week anchors to the saved week start with Saturday as default. Month uses calendar boundaries. The active period ends at today and older periods use their natural end. Previous and Next step whole periods. Current restores the live period and future navigation is disabled. Custom validates a supported civil date pair in order through today. Navigation uses calendar arithmetic independently of elapsed hours and daylight-saving changes.

Focused Time sums eligible saved aggregate seconds on each row’s recorded end date. Completed Pomodoros counts saved Completed Timer records once for their end date. Valid saved Stopwatches contribute time independently of that count. Legacy goal counters still use their existing session-count definition. V5 lacks portable evidence to split time across midnight or classify historical Interrupted provenance. Late refreshes and date-range navigation do not alter the persisted cycle.

Task counts and the daily table derive from the same set of retained completions. Reports label the latest-completion limitation. Completed tasks with retained timestamps can contribute even after soft deletion. Reopening removes the timestamp through the existing Tasks path. Current pending, overdue and completion-rate details retain their explicit current-workspace scope.

Each habit ratio is completed eligible occurrences divided by eligible scheduled occurrences in the range. The overall metric averages those ratios equally. It excludes not-yet-completed occurrences today from the denominator and includes earlier eligible dates, preserving archive intervals, tracking start and date-effective schedules. Missing schedule coverage during a potentially active period and unknown deletion dates exclude affected rates. Raw saved history remains visible. An empty denominator renders unavailable.

Comparisons use the previous natural period for a closed full period. An ongoing period compares an equivalent closed prefix, excluding today. A Custom range uses immediately preceding dates of equal comparable length. Focus comparison shows signed percent change when both windows have eligible saved time. Habit comparison shows signed percentage points when both windows have known denominators and no uncertain habits. An unavailable equivalent window suppresses both comparisons. Each comparison shows both date windows.

## C. Changes implemented

The Progress range and report selectors support date navigation, history-aware habits and separate Pomodoro counts. Settings supplies the committed week start. Progress listens to Tasks, Habits, Focus history and generation invalidation, then rereads its existing multi-store snapshot. It does not persist a Progress cache. The shared Focus time selector applies the Stopwatch minimum consistently in Progress, Focus and Overview. Overview’s calendar remains independent of the Progress range.

## D. Data reliability

The existing `readProgress` repository read validates Tasks, Habits, schedule versions, completions and sessions in one readonly transaction. Latest-request tracking avoids displaying a superseded response. Civil-date arithmetic preserves DST boundaries. Settings, task, habit and Focus writes still use their existing generation and transaction contracts. No schema, Backup v2 format, restore gate or runtime recovery behavior changed. Tests used disposable synthetic data.

## E. Goal tracking

V5 settings contain a current session-count goal. Backup v2 preserves that setting. They provide no effective-dated history of enabled states or duration targets. H6-A did not introduce the 2-hour duration default, 15-minute to 12-hour editing, achievement rate or average attainment, because those metrics need a portable date-effective goal contract.

## F. Verification

| Command                                                                                                                                                                                               | Result                                                                                                                                                                                                           |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm.cmd run build -- --configuration production --output-path dist/doop-h6a-reviewed --stats-json`                                                                                                   | Passed. Initial bundle 382,809 bytes (382.81 kB), up 850 bytes from H5-C, leaving 17,191 bytes under the unchanged 400 kB warning. The Progress route remained lazy at 27.59 kB, and Settings remained deferred. |
| `npm.cmd run typecheck` and `npm.cmd run lint`                                                                                                                                                        | Passed.                                                                                                                                                                                                          |
| `npx.cmd prettier --check 'src/app/core/domain/focus-metrics*.ts' 'src/app/features/progress/**/*.{ts,html}' e2e/progress.spec.ts docs/DOOP_H6A_PROGRESS_FOUNDATION_REPORT.md` and `git diff --check` | Passed on the scoped files.                                                                                                                                                                                      |
| `$env:VITEST_MAX_WORKERS='1'; npm.cmd test -- --filter='^(?!._(?:upgrades a v3 workspace\|installs the unique index on upgrade\|upgrades v2 databases\|rolls back a failed migration))._              |

## G. Accessibility and design

Progress uses labeled controls, a current-range status, disabled future navigation, localized date and percentage formatting, and the existing data table with row and column headers. Chart decoration is hidden from assistive technology and has adjacent numeric values. Full screen-reader and physical-device sign-off remain open. Penpot returned no connected session. Alignment used the approved design documentation and the Progress boards listed in the inventory.

## H. Next recommendation

Review the supported v5 Progress experience. Approve portable timing intervals, task completion events and effective-dated duration goals before extending comparisons and historical metrics. Those dependencies also govern any fuller chart presentation. H6-B has not started.
--exclude='**/workspace-metadata-upgrade.spec.ts'`| 177 passed, 4 skipped, 0 failed in 18 files. H5-C reported 175 passed and 4 skipped. Four name-filtered cases and nine excluded metadata migration cases remain the 13 outstanding legacy cases. |
|`npm.cmd run e2e -- e2e/progress.spec.ts --project=chromium-desktop --project=chromium-mobile --workers=2 --output=test-results/h6a-chromium-final --reporter=list,json`| 10 passed, 0 failed, 0 skipped. |
|`npm.cmd run e2e -- e2e/progress.spec.ts --project=webkit-mobile --workers=1 --output=test-results/h6a-webkit-final --reporter=list,json`| 4 passed, 0 failed, 1 skipped. The live timezone override requires Chromium CDP. |
|`npm.cmd run e2e -- e2e/foundation.spec.ts e2e/habit-details.spec.ts e2e/overview.spec.ts e2e/tasks-foundation.spec.ts e2e/tasks-workflow.spec.ts --project=chromium-desktop --project=chromium-mobile --workers=2 --output=test-results/h6a-regression --reporter=list,json`| 55 passed, 0 failed, 7 skipped on the earlier H6-A build. Skips are existing desktop/mobile exclusions. |
|`npm.cmd run e2e -- e2e/settings-data.spec.ts e2e/task-title.spec.ts --grep 'linked history\|failed Clear receipt\|checks a committed Clear receipt\|downloads a versioned backup\|exports the committed preference' --project=chromium-mobile --workers=1 --output=test-results/h6a-data-regression --reporter=list,json` | 5 passed, 0 failed, 0 skipped. |

The reviewed build also passed 44 with 2 skipped and 0 failures using the broader command above without `e2e/tasks-foundation.spec.ts` and with `--output=test-results/h6a-regression-final`.

Browser runs set `DOOP_TEST_URL` to a disposable loopback origin, `DOOP_RELEASE_BROWSERS=1`, and `PLAYWRIGHT_BROWSERS_PATH` to the local browser cache. The focused suites and targeted data regressions served the reviewed production output. Earlier focused runs exposed the old rolling-window expectation and the CDP-only fixture. The final tests verify Saturday/week versus Month, DST and timezone attribution, live changes to week start, and peer-tab Task completion, reopening and retained deletion without reloading Progress. Regression runs also exercised Overview, Habits, Tasks, settings data, backup validation and Clear All Data. A browser scenario for every individual peer mutation while Progress is open remains outstanding. H5-C's unrelated ambient-audio issues were outside these focused runs.

## G. Accessibility and design

Progress uses labeled controls, a current-range status, disabled future navigation, localized date and percentage formatting, and the existing data table with row and column headers. Chart decoration is hidden from assistive technology and has adjacent numeric values. Full screen-reader and physical-device sign-off remain open. Penpot returned no connected session. Alignment used the approved design documentation and the Progress boards listed in the inventory.

## H. Next recommendation

Review the supported v5 Progress experience. Approve portable timing intervals, task completion events and effective-dated duration goals before extending comparisons and historical metrics. Those dependencies also govern any fuller chart presentation. H6-B has not started.
