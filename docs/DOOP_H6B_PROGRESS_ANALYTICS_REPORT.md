# Doop H6-B Progress Analytics Report

## A. Feature audit

| Capability                         | Evidence before H6-B                                                                                                                                                                                                              | Decision                                                                                                                                             |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Focus time and Completed Pomodoros | Validated saved sessions, recorded local end date, status, type and aggregate duration. H6-A tested DST, Stopwatch eligibility and unsplittable legacy history.                                                                   | Chart both from the same report as the totals.                                                                                                       |
| Tasks Completed                    | Each task exposes the retained latest completion timestamp. Reopening clears it. A completed soft-deleted task can retain it.                                                                                                     | Chart retained completions. Complete historical event counts and comparisons require durable events.                                                 |
| Habit Consistency                  | Binary activity, effective schedules, tracking dates, retained corrections and recorded archive intervals. H6-A excludes unknown historical coverage and unfinished occurrences today.                                            | Show eligible daily ratios alongside the equal-weight period summary. Gate comparisons when either period lacks coverage or an eligible denominator. |
| Period comparison                  | H6-A implements previous natural periods and elapsed closed-day windows. Focus comparisons require saved eligible time on both sides. Habit comparisons require covered denominators.                                             | Expose signed changes and the dates compared, with distinct unavailable reasons.                                                                     |
| Current goal                       | `FocusSettings.dailyGoal` is a positive session count. The existing settings repository saves it with the workspace-generation fence. Backup v2 carries the current settings value. Focus History already reads and refreshes it. | Read-only today indicator with session units. Existing settings editing remains the only write path.                                                 |
| Historical goal metrics            | No effective duration targets, enabled-state history or portable tracking start for duration goals. Backup v2 has no representation for that series.                                                                              | Display unavailable. No duration-goal editing, synthetic defaults or retroactive application.                                                        |

Sources include the H6-A, H5-B, H5-C and H4-E reports, the final handoff, the design inventory and system, the interaction and reliability contracts, the implementation roadmap and the open-issues register. This milestone follows the current Phase 3 product contracts, including the newer duration-goal definition.

## B. Analytics contracts

The plot and disclosed table use the same page of civil-date rows projected from the summary report. Focus seconds and completed Pomodoros use the recorded local completion date. Saved eligible Stopwatches contribute seconds only. Interrupted records without portable timing provenance and removed history do not contribute. A task can contribute one retained completion. Each habit day uses eligible completed occurrences divided by that day's eligible scheduled occurrences. The period rate still averages per-habit rates equally. Averaging daily chart marks would weight habits differently. An unknown or empty daily habit denominator produces an unavailable mark. A zero Focus or task mark indicates no eligible saved activity on that date.

Day compares closed dates only. A closed Week or Month compares the corresponding previous natural period, so months may have different lengths. Ongoing ranges compare matching closed-day prefixes. Today remains visible in the summary and plot but stays out of the comparison. An earlier month that cannot supply the same elapsed prefix yields an unavailable comparison. Custom ranges compare immediately preceding dates of equal comparable length. Focus uses relative percentage change with eligible saved time in each window. A zero baseline or an empty saved window produces no percentage because the records do not establish a complete coverage series. Habit change is expressed in percentage points and can use a verified zero baseline. Insufficient dates, eligible days and historical coverage have distinct messages.

The approved optional duration goal defaults to 2 hours and supports 15-minute steps from 15 minutes through 12 hours. Goal Achievement Rate divides the number of eligible closed days reaching their own targets by the count of those eligible days. Average Daily Focus Time on goal days divides verified duration by the same count and displays hours/minutes. Eligible closed zero-Focus days count in both denominators. Disabled dates, dates before goal tracking and dates without the required target evidence cannot be treated as eligible. The contract defines no retroactive target substitution and the average is a duration. Both historical metrics are gated.

## C. UI and accessibility

Progress provides one localized chart selector for Focus time, Completed Pomodoros, retained Tasks Completed and Habit Consistency. Native CSS bars use a labelled unit scale and chronological civil-date intervals. Solid zero marks and dashed unavailable marks have text equivalents. The keyboard-operable disclosure exposes the same dates and values with row and column headers. The mobile summary keeps the two-column layout and row divider. The chart uses logical alignment, established appearance tokens and static rendering. Loading, storage error and retry remain on the existing report path. Empty activity, an open day, missing habit coverage and unavailable comparison are distinct.

Penpot reported no connected session. Design alignment used the final design system and the Phase 3 Progress and 3C.2 chart-disclosure references. Live visual parity, physical-device testing and hands-on screen-reader sign-off remain open.

## D. Data integrity

No persistence write path or chart cache was added. Progress uses its existing readonly snapshot, refresh invalidation and latest-request protection. Range, settings, comparison and chart changes recompute from that snapshot. Goal presentation uses the existing Focus History settings reader and listens to the same committed preference notifications. Existing history edits, Tasks and Habits changes, and workspace reset retain their previous storage behavior. All verification used disposable synthetic data. Production IndexedDB stays at v5 and published Backup v2 stays unchanged.

## E. Verification

The final production build measured **382,706 bytes (382.71 kB) initial**, 103 bytes under H6-A and 17,294 bytes under the unchanged warning threshold. The lazy Progress chunk rose from 27.59 kB to 34.64 kB with the chart, disclosure and localized analytics copy. Settings remained lazy. No chart dependency was added.

Production build, TypeScript, lint and scoped formatting passed. The unit/integration suite passed 178 with 4 skipped and 0 failed across 18 files, up from H6-A's 177 passes. The four skipped names and nine excluded metadata migration cases remain the **13 outstanding legacy migration cases**.

| Browser run                                                          | Result                                                                                                                                                                                                                                 |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Focused Chromium desktop and mobile, final build                     | 10 passed, 0 failed, 0 skipped.                                                                                                                                                                                                        |
| Focused WebKit mobile, final build                                   | 4 passed, 0 failed, 1 skipped. Live timezone override requires Chromium CDP.                                                                                                                                                           |
| Broader Chromium, first H6-B build                                   | 71 passed, 1 failed, 8 skipped. The existing real-process Focus crash test timed out on the uncertain-session prompt. Isolated reruns each passed on the H6-A and final H6-B builds. The suite-level intermittent result remains open. |
| Chromium mobile Settings and linked-history checks, first H6-B build | 5 passed, 0 failed, 0 skipped, including Backup v2 validation, peer preference export and Clear All Data rollback and receipt recovery.                                                                                                |

The focused tests exercise Day, Week, Month and Custom charts, DST, timezone updates in Chromium, chart and disclosed data agreement, zero and missing marks, a closed-prefix comparison, an absent comparison baseline, historical goal unavailability, a committed current-goal change, peer task mutations, Clear All Data and Arabic Dark chart disclosure with keyboard input at 320px and 390px. Broader results include English Light/Dark, Arabic Light/Dark, Overview, Habits lifecycle and history, Focus History and recovery, and Tasks draft and routing behavior. A dedicated Progress-open browser case for each Focus and Habits mutation was outside this run. Browser results establish semantic roles and keyboard behavior. Live screen-reader output and physical device testing remain unverified.

Initial focused runs on the first H6-B build found that the disclosure closed when switching to Custom. The final build preserves the user's open state. The first WebKit run also reached its 30-second test limit opening Settings in the expanded multi-tab scenario. The final WebKit command uses a 60-second scenario limit with the same assertions and action timeouts.

```powershell
npm.cmd run build -- --configuration production --output-path dist/doop-h6b-final --stats-json
npm.cmd run typecheck
npm.cmd run lint
npx.cmd prettier --check 'src/app/features/progress/**/*.{ts,html,css}' e2e/progress.spec.ts docs/DOOP_H6B_PROGRESS_ANALYTICS_REPORT.md
git diff --check -- src/app/features/progress e2e/progress.spec.ts
$env:VITEST_MAX_WORKERS='1'
npm.cmd test -- --filter='^(?!.*(?:upgrades a v3 workspace|installs the unique index on upgrade|upgrades v2 databases|rolls back a failed migration)).*

## F. Outstanding requirements

Portable effective-dated goal targets and enabled states, exact cross-midnight intervals with interruption provenance, and complete task completion history remain gated. Measurable and flexible-weekly habit analytics retain their existing blockers. Final design comparison and assistive-technology acceptance depend on live design access and a dedicated review.

## G. Progress acceptance readiness

The supported v5 analytics are candidates for conditional acceptance with the evidence limits above. Full Phase 3 acceptance requires review of the unavailable historical features and the outstanding accessibility and design coverage.

## H. Recommended next step

Run one integrated five-destination product review. Confirm whether the current-day session goal and explicitly limited history metrics meet the interim acceptance criteria. Treat future portable history and goal contracts as separate product decisions.
 --exclude='**/workspace-metadata-upgrade.spec.ts'
```

Browser commands used `DOOP_TEST_URL` on a fresh disposable loopback origin, `DOOP_RELEASE_BROWSERS=1` and the workspace `.playwright-browsers` cache. The focused final runs used ports 4464 and 4465, the broader and targeted Settings runs used 4462 and 4463, and the isolated H6-A and H6-B crash checks used 4466 and 4467.

```powershell
npm.cmd run e2e -- e2e/progress.spec.ts --project=chromium-desktop --project=chromium-mobile --workers=2 --output=test-results/h6b-final-chromium --reporter=list,json
npm.cmd run e2e -- e2e/progress.spec.ts --project=webkit-mobile --workers=1 --timeout=60000 --output=test-results/h6b-final-webkit --reporter=list,json
npm.cmd run e2e -- e2e/overview.spec.ts e2e/tasks-workflow.spec.ts e2e/tasks-foundation.spec.ts e2e/habit-details.spec.ts e2e/foundation.spec.ts e2e/focus-h5c.spec.ts e2e/focus-h5b.spec.ts --project=chromium-desktop --project=chromium-mobile --workers=2 --output=test-results/h6b-regression --reporter=list,json
npm.cmd run e2e -- e2e/settings-data.spec.ts e2e/task-title.spec.ts --grep 'linked history|failed Clear receipt|checks a committed Clear receipt|downloads a versioned backup|exports the committed preference' --project=chromium-mobile --workers=1 --output=test-results/h6b-settings --reporter=list,json
npm.cmd run e2e -- e2e/focus-h5b.spec.ts --grep 'a real Chromium browser crash' --project=chromium-desktop --workers=1 --output=test-results/h6b-baseline-crash --reporter=list,json
npm.cmd run e2e -- e2e/focus-h5b.spec.ts --grep 'a real Chromium browser crash' --project=chromium-desktop --workers=1 --output=test-results/h6b-final-crash --reporter=list,json
```

## F. Outstanding requirements

Portable effective-dated goal targets and enabled states, exact cross-midnight intervals with interruption provenance, and complete task completion history remain gated. Measurable and flexible-weekly habit analytics retain their existing blockers. Final design comparison and assistive-technology acceptance depend on live design access and a dedicated review.

## G. Progress acceptance readiness

The supported v5 analytics are candidates for conditional acceptance with the evidence limits above. Full Phase 3 acceptance requires review of the unavailable historical features and the outstanding accessibility and design coverage.

## H. Recommended next step

Run one integrated five-destination product review. Confirm whether the current-day session goal and explicitly limited history metrics meet the interim acceptance criteria. Treat future portable history and goal contracts as separate product decisions.
