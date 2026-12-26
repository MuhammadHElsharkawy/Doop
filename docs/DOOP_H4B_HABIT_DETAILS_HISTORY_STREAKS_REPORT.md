# Doop H4-B Habit Details, Binary History and Streaks

## A. Implementation inventory

- Added the lazy Habits child route at /habits/:habitId. The Manage list opens Details through a named link separate from edit and its lifecycle menu. The H4-A date strip, tab, list state, and occurrence controls remain available on return.
- The full-page Details view shows the habit name, existing Habits icon, effective schedule, description, verified binary statistics, and a month calendar. It reuses the existing habit editor and existing loading, error, and retry UI.
- Added pure history and calendar calculations, fixtures for known and unknown history, a two-connection stale Undo test, and browser coverage. The Progress DST test seeds the original synthetic records directly in a disposable v5 database and retains its original assertions.
- Implementation files are app.routes.ts, habit-messages.ts, habits.service.ts, habits-page.component.ts and its template, the habit-details component and its local messages, and binary-habit-history.ts. Test files are binary-habit-history.spec.ts, habit-workflow.spec.ts, habit-details.spec.ts, and progress.spec.ts.

## B. Historical data accuracy

The v5 contract stores the local tracking start, weekday arrays in dated schedule versions, half-open archive intervals, and binary completion records keyed uniquely by habit and civil date. A daily schedule is a weekday array covering all seven days. Schedule edits preserve prior versions. Repeated edits effective on the same day can replace its earlier eligibility while the recorded completion remains. The calendar shows a recorded completion that falls on a now-unscheduled day as retained evidence. It contributes to verified statistics only when its applicable schedule makes it eligible.

History with missing effective schedule coverage is shown as unavailable for those dates. A verified miss or archive boundary can establish the start of a current run after a gap. If an open current streak could still reach an unknown interval, its value is unavailable. The longest displayed run for partial history is a verified lower bound. Verified completion rates cover eligible known dates only. Legacy unknown deletion dates stay unknown, and deleted habits are unavailable in Details while existing Progress and Manage history rules keep retained records.

## C. Habit Details experience

The inventory's Full Page and Mobile Full Page boards specify the same route presentation. A deep link goes directly to the habit. A missing or soft-deleted habit provides a return action. Returning to the list restores its selected date, Manage tab and filter, scroll, and initiating link when still present. Direct-link returns have the list heading as their fallback focus. Browser Back and Forward use normal history entries.

The month calendar uses the stored week start and the existing local civil-date tools. Its visual and accessible states distinguish completed, open or missed eligible, unscheduled, future, pre-tracking, archived, unavailable, and retained evidence. Selection exposes the explicit completion or Undo action only for eligible dates. Archive, Restore, and Delete stay in the existing Manage menu. Edit in Details opens the shared form.

## D. Streak contract

| Case                        | Implemented behavior                                                                                                                                                                                                                                                                                                    |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Daily and selected weekdays | Count consecutive eligible completed occurrences. Unscheduled days do not interrupt a run.                                                                                                                                                                                                                              |
| Open current day            | An unfinished scheduled today remains open and is left out of the denominator. A verified completion adds it to the run and denominator immediately.                                                                                                                                                                    |
| Missed closed day           | Breaks the current run on the date of the missed eligible occurrence.                                                                                                                                                                                                                                                   |
| Schedule version change     | Evaluate each date against its effective weekday set. Contiguous known schedule versions preserve a run if each eligible occurrence is completed.                                                                                                                                                                       |
| Archive and restore         | Use each archive interval as an active-period boundary. Archived dates are excluded from the denominator. A resumed run begins in the new active period. Earlier eligible dates remain correctable. The historical maximum remains available. This is the documented OI-09 active-period interpretation for this slice. |
| Missing coverage            | Do not connect streaks through unavailable date ranges. Display a partial-history notice and avoid representing an unknown current streak as zero.                                                                                                                                                                      |
| Full history and rate       | Report from tracking start through today. The denominator comprises verified scheduled, eligible days, with the open-today rule above. A zero denominator yields an unavailable rate.                                                                                                                                   |

The calculation operates on effective interval boundaries and occurrence dates, using whole-week arithmetic for gaps. It does not enumerate the full calendar history.

## E. Persistence and backup compatibility

Production still opens IndexedDB v5. The feature introduces no stores, indexes, persisted fields, schema upgrades, codec changes, or new restore entry points. Details passes the displayed record, date, historical schedule, and occurrence identity to the existing Habits service. Its repository uses the generation fence and rereads the authoritative habit and schedule within the mutation transaction. Undo compares the persisted completion ID. A second connection cannot undo a replacement completion with an older ID. Successful commits use the existing Habits invalidation path, which rereads Overview and Progress state.

Binary completion still has the v5 idempotent missing/present contract. v5 has no per-date revision for an intervening Complete then Undo that returns the row to absence. This limits what can be detected from a stale Complete request when no occurrence record survives. Historical clients remain outside the generation-fence guarantees as documented in H2.

Browser fixture writes used fresh Playwright contexts on a loopback origin. The Progress fixture refuses non-loopback direct writes, requires an already initialized v5 database, and atomically inserts synthetic rows. Restoring production backups and real-workspace verification were outside this run.

## F. Verification results

| Check                                         | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Production build                              | Passed. Initial output is **397,414 bytes (397.41 kB)**, up 1,239 bytes from H4-A. The initial warning budget stays at 400 kB, leaving 2,586 bytes. Keeping Details-specific translations in its lazy chunk reduced initial output from the first 399.29 kB build.                                                                                                                                                                                                                                    |
| TypeScript, lint, formatting, diff whitespace | Passed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Unit and integration                          | **155 passed across 17 files**, up from 149 in H4-A. Four filtered cases appear as skipped. The excluded metadata-upgrade file contains nine more, leaving **13 legacy migration cases** outstanding.                                                                                                                                                                                                                                                                                                 |
| Focused Chromium                              | **32 passed, four skipped, zero failed**. The skips are mobile-only layouts on the desktop project. Includes both Progress DST and timezone cases on each Chromium project.                                                                                                                                                                                                                                                                                                                           |
| Focused WebKit                                | **17 passed, one runner failure, zero skipped**. All six Habit Details cases, H4-A Habits cases and the repaired DST fixture passed. The separate existing live-timezone-switch test stopped before app assertions because it requests a Chromium-only CDP session from WebKit. Its assertions passed in both Chromium projects.                                                                                                                                                                      |
| Broader Chromium                              | **167 passed, 12 skipped, one timed out**. The existing Tasks estimate checkpoint case persisted its draft, then timed out waiting for a Playwright renderer crash before recovery assertions. The H4-B isolated rerun passed once and timed out once at that event. The first H4-A control run passed. Four further H4-A attempts produced three passes and the same renderer-event timeout. This reproduces the intermittent runner failure on the baseline before application recovery assertions. |

The first Chromium run recorded six passes, two skips and six failures in newly added tests. Four came from date selectors matching the hidden list and the Details calendar. Two came from setting appearance/language after persisted workspace hydration. The tests now scope calendar selectors and seed preferences before opening the fresh workspace. The earlier Progress failure reproduced on the H4-A and H3-K restore gates documented in H4-A. The original DST assertions pass with the new fixture.

Commands used from the workspace:

```powershell
npm.cmd run build -- --configuration production --output-path dist/doop-h4b-release --stats-json
npm.cmd run typecheck
npm.cmd run lint
npx.cmd prettier --check src/app/app.routes.ts src/app/core/localization/habit-messages.ts src/app/features/habits/application/habits.service.ts 'src/app/features/habits/pages/habits-page.component.*' 'src/app/features/habits/pages/habit-details.component.*' src/app/features/habits/pages/habit-details-messages.ts 'src/app/features/habits/domain/binary-habit-history*.ts' src/app/core/persistence/habit-workflow.spec.ts e2e/progress.spec.ts e2e/habit-details.spec.ts
npx.cmd prettier --check docs/DOOP_H4B_HABIT_DETAILS_HISTORY_STREAKS_REPORT.md
git diff --check
$env:VITEST_MAX_WORKERS='1'
npm.cmd test -- --filter='^(?!.*(?:upgrades a v3 workspace|installs the unique index on upgrade|upgrades v2 databases|rolls back a failed migration)).*$' --exclude='**/workspace-metadata-upgrade.spec.ts'
```

For browser runs, node dist/h3a-serve.cjs served the appropriate browser output directory on the listed port. DOOP_TEST_URL pointed to that loopback origin, PLAYWRIGHT_BROWSERS_PATH to .playwright-browsers, and DOOP_RELEASE_BROWSERS was 1.

```powershell
# 4360, dist/doop-h4b/browser, first fixture and locator pass
npm.cmd run e2e -- --project chromium-desktop --project chromium-mobile --workers=2 habit-details.spec.ts progress.spec.ts --output=test-results/h4b-first --reporter=list,json
# 4361, dist/doop-h4b-release/browser
npm.cmd run e2e -- --project chromium-desktop --project chromium-mobile --workers=2 habit-details.spec.ts progress.spec.ts habits-calendar.spec.ts habits.spec.ts --output=test-results/h4b-focused --reporter=list,json
# 4362, dist/doop-h4b-release/browser
npm.cmd run e2e -- --project webkit-mobile --workers=1 --timeout=90000 habit-details.spec.ts progress.spec.ts habits-calendar.spec.ts habits.spec.ts --output=test-results/h4b-webkit --reporter=list,json
# 4363, dist/doop-h4b-release/browser
npm.cmd run e2e -- --project chromium-desktop --project chromium-mobile --workers=4 tasks-workflow.spec.ts task-property-drafts.spec.ts task-title-drafts.spec.ts task-title.spec.ts task-expected-sessions.spec.ts task-priority.spec.ts task-due-date.spec.ts tasks-foundation.spec.ts tasks.spec.ts overview.spec.ts focus-m7.spec.ts foundation.spec.ts --output=test-results/h4b-broad --reporter=list,json
# 4364, dist/doop-h4b-release/browser
npm.cmd run e2e -- --project chromium-desktop --workers=1 --repeat-each=2 task-property-drafts.spec.ts --grep 'unfinished estimate checkpoint' --output=test-results/h4b-checkpoint-rerun --reporter=list,json
# 4365, dist/doop-h4a-reviewed/browser
npm.cmd run e2e -- --project chromium-desktop --workers=1 task-property-drafts.spec.ts --grep 'unfinished estimate checkpoint' --output=test-results/h4b-checkpoint-baseline --reporter=list,json
# 4366, dist/doop-h4a-reviewed/browser
npm.cmd run e2e -- --project chromium-desktop --workers=1 --repeat-each=4 task-property-drafts.spec.ts --grep 'unfinished estimate checkpoint' --output=test-results/h4b-checkpoint-comparison --reporter=list,json
```

## G. Accessibility and design

The calendar uses native buttons in a named group with a single tab stop for the selected day. Left and right move in the visual direction, up and down by week, Home and End to week boundaries, and Page Up and Page Down by month. Shift with Page Up or Page Down moves by year. The selected date and its status are announced, and completion feedback follows transaction confirmation. Calendar text and named metrics provide equivalents for color and check marks. The desktop and mobile views use the existing shell and tokens.

The 320 px Arabic Dark and 390 px English Light Chromium screenshots were inspected. The automated cases verify RTL key direction, focus, day-button target dimensions, and document overflow. The Penpot connector returned no active session. The written Phase 3 inventory and final contracts informed the implementation. Live comparison, physical-device behavior, live assistive-technology testing, and full WCAG certification remain outstanding.

## H. Remaining Habits requirements

Custom persisted icons, manual Manage ordering, richer archive lifecycle controls and Clear Completion History remain deferred. Measurable quantities and units, effective targets, flexible-weekly outcomes, and schedule-history cases beyond stored v5 evidence need their own approved data and backup contract. The 13 legacy migration cases remain outstanding for release.

## I. Next recommendation

Take a coherent, product-facing advanced Habit creation and logging slice after accepting its bounded persistence and backup contract. Define one versioned model for measurable daily and selected-weekday habits, including amount and unit history, correction behavior, and progress reporting. Keep flexible-weekly attainment separate until verified target history and partial-week rules can be supported.
