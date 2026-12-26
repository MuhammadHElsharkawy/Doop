# Doop D4 — Overview and Progress completion

## Scope

D4 integrates D1 task events, D2 habit activity and D3 timing evidence in the main IndexedDB v6 development application. It reuses the shared editors, task details, timer, period controls, charts and accessible tables. Live Penpot comparison and hands-on assistive technology remain D6 work.

## Overview

- The summary shows Tasks Done for tasks due today, Habits Done for scheduled or eligible habits, and Focus Time by local date. Habit completion uses the same daily target check as Progress. Today's enabled duration goal appears within Focus Time. The separate goal panel is removed.
- The desktop panels share a height and scroll independently with visually hidden scrollbars. Each panel can receive keyboard focus. Narrow layouts use page scrolling. All pending tasks remain in Priority → Due Date order. All eligible habits and the shared binary and measurable controls remain available.
- The plus actions open the existing task and habit forms. Start Focus opens the timer without starting it. Task completion and Undo remain available. Returning from Task Details restores the originating row or heading and the panel scroll position.

## Progress formulas

| Result                   | Calculation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tasks completed          | Count each task with a committed completion event once per selected range, using the event’s recorded civil date. Chart days deduplicate separately. Reopening or soft-deleting a task preserves its completion events. Legacy last-completion markers cannot supply missing events.                                                                                                                                                                                                         |
| Habit consistency        | Each eligible daily or weekday occurrence contributes one observation. Binary credit is 0 or 1. Measurable credit is the logged amount divided by its effective target, capped at 1. An unfinished open day is excluded. A fully contained, covered and closed flexible week contributes distinct completed dates divided by its target, capped at 1, once on the closing date. Each habit averages its eligible observations, then each eligible habit has equal weight in the period mean. |
| Focused time             | Sum verified active milliseconds by recorded civil date, including Interrupted Pomodoros and valid Stopwatches. Completed Pomodoros count separately at completion. The repository excludes deleted sessions. Eligible legacy aggregates stay on their recorded end date.                                                                                                                                                                                                                    |
| Goal achievement rate    | Divide eligible closed days that reached their own target by all enabled closed days with goal coverage. Zero-Focus days with goal coverage remain eligible.                                                                                                                                                                                                                                                                                                                                 |
| Average Daily Focus Time | Divide verified duration on those same days by their count and display hours and minutes. P5.1 explicitly defines uncapped duration. The live bar caps at full while its text can exceed the target.                                                                                                                                                                                                                                                                                         |

Duration goals use the existing Backup v3 records and are edited on Focus. The default is two hours on the first day of goal tracking, with no target imputed for earlier days. Settings accept 15 minutes to 12 hours in 15-minute steps. Changes preserve prior effective versions and apply to the current local date. The enabled state also has effective dates. Today's live value is separate from closed-day metrics. The legacy session-count field remains in the compatible backup payload.

Day, Week, Month and Custom Range retain validation and navigation. Calendar-aligned prior periods and elapsed portions are compared on closed dates. Custom comparisons use the immediately preceding equal-length span. Missing or unsuitable baselines suppress affected changes. Flexible boundary and ongoing progress is separate from finalized consistency. Archived and deleted habits can contribute when eligible. Include Deleted Habits changes breakdown visibility only. Clear Completion History cuts off earlier eligibility for that habit.

## Decisions and historical limits

- OI-03 stays open for a historical week recomputed across conflicting weekly target versions. The affected week remains unavailable. Approval needs an explicit target-selection rule and a before/after week-start fixture.
- OI-04 stays open for non-equivalent unit changes on a date with logged progress. Approve how to present the original quantity before enabling that edit. The existing guard preserves the recorded amount and unit.
- A legacy Focus record without timing evidence cannot supply a historical date split or verified duration for goal attainment. Legacy Interrupted records without evidence do not contribute focused time. A legacy task marker cannot substitute for its missing event history.
- Additional portable Focus sounds remain tracked before final MVP acceptance. Final visual and assistive-technology comparison remains D6 work. Physical-device and browser capability verification remains D7 work.

## Verification

- The unfiltered unit and integration suite passed **203 tests in 21 files**, including all 13 legacy migration cases. The added fixtures cover repeated task events across all reporting periods, verified cross-midnight Interrupted time, enabled and disabled goal history with an uncapped average, and historical habit weights, targets, deletion, clearing, and unresolved mixed weeks.
- The production build passed at **398.99 kB** initial against the unchanged **400 kB** warning threshold. D3 measured 399.12 kB. Type checking and lint passed.
- The three native D4 cases passed in Chromium desktop, Firefox desktop and WebKit mobile emulation. These cases exercise task event refresh, persisted goal changes, Focus delete and Undo, exact measurable progress, deleted-habit visibility and a byte-identical Backup v3 export after independent native recovery. Firefox used the same outside-sandbox browser launch needed in D3.
- The Chromium accessibility and workflow checks passed at 320 px and 390 px in Arabic Dark, including keyboard date navigation and the accessible chart table. The Overview keyboard return to the originating Task row also passed.
- The first D4 Chromium run passed two of three cases. The goal checkbox and progressbar had shared an accessible name. The progressbar now has a distinct name, and the next run passed all three. The first broad Chromium regression run passed 16 of 18 cases. Both failures came from old expectations for the retired session-count goal and the binary-only Progress notice. Both targeted reruns passed, checking zero duration progress after deletion and 87.5% historical consistency after an exact measurable correction.
- The final build passed all six Chromium D4 and Overview cases. The final Overview cases cover legacy end-date attribution, local midnight rollover and keyboard recovery from an unreadable Focus record. Scoped Prettier and whitespace checks passed. The first lint run rejected a loose goal-value comparison. The strict comparison passed lint without changing the unavailable state.

All browser runs used disposable workspaces and loopback builds. The independent native backup round trip opened a disposable recovery database. Protected Replace, Merge, Penpot and public deployment remain outside the completed work.

## Approval gate

D4 is ready for review. D5 — Settings, Protected Restore, Merge, and Data Management — can begin after approval. The two D2 policy decisions and additional Focus sound choices remain tracked in the roadmap.
