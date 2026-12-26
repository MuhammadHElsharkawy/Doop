# Doop — H3-E Task Title autosave

## Editing and validation

Task Details keeps the committed title as its task heading. A labelled pencil opens a single-line Title editor and moves keyboard focus into it. The draft remains editable while the heading shows the last committed title. Typing a valid title starts a 350 ms debounce. Enter and normal blur submit the latest valid draft immediately. Composition input stays local until composition ends. Escape drops only the unsubmitted input. Already confirmed work stays in the queue, and a clean cancellation returns focus to the pencil.

The editor and the existing TaskForm share the same trim and nonblank rules. The v5 task validator requires a nonblank string. There is no Task-specific length limit. Empty and whitespace-only drafts remain available with a localized validation error. The input exposes its error through `aria-invalid` and an accessible description. Pending, Saving, Saved, failure, and conflict feedback use the existing Details announcement and recovery conventions. [Task rules](../src/app/features/tasks/domain/task-rules.ts) · [v5 record validation](../src/app/core/persistence/record-validation.ts)

## Persistence and recovery

- Title joins Due Date, Priority, and Expected Focus Sessions as a fourth independently tracked field in the shared queue. Each field holds its own baseline and newest confirmed value. The title controller also holds the current pre-debounce input in memory. A newer confirmed title replaces a queued title. It cannot change the outcome of an already-started transaction.
- The repository enforces the workspace generation and task existence inside the same write transaction that reads the current row. The service checks task creation identity and compares the committed title against the captured title. A change patches the latest row and updates its ordinary timestamp, preserving unrelated edits. A conflicting title, removed task, or stale generation blocks the mutation. The explicit Task Edit dialog also checks the original title, including when timestamps coincide.
- The route guard submits a valid unconfirmed title before waiting for the queue. Invalid or unfinished composition text stays on Details until corrected or explicitly discarded. A write failure exposes Retry and Discard. Retry still uses the captured baseline. Conflicts retain local text for review and require a fresh edit after discard. Close or Back waits for active writes unless the user chooses **Leave without waiting**. That action drops queued and unconfirmed changes. A started transaction may still finish under its original fence. Uncommitted input can be lost across refresh or browser termination.
- The persisted row keeps its existing ID. Tasks and Overview read the committed title through the existing task service, preserving route identity and normal filtering and sorting. Restoring the originating list focuses the same task link even when its accessible name changes. Renaming does not alter linked Focus records or their historical task title snapshots. [Repository](../src/app/core/persistence/workspace.repository.ts) · [Workspace fence](../src/app/core/database/workspace-database.ts)

## Files changed

| File                                                                                                                                                                                                                          | Change                                                                                                                                                           |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Task rules](../src/app/features/tasks/domain/task-rules.ts), [Tasks service](../src/app/features/tasks/application/tasks.service.ts)                                                                                         | Share title normalization and validate and compare the title inside the existing field mutation path.                                                            |
| [Details edits](../src/app/features/tasks/pages/task-details-edits.ts)                                                                                                                                                        | Own the title debounce, composition state, and confirmation before route navigation. Reuse field conflict and queue logic.                                       |
| [Details component](../src/app/features/tasks/pages/task-details.component.ts), [template](../src/app/features/tasks/pages/task-details.component.html), [styles](../src/app/features/tasks/pages/task-details.component.css) | Present the inline editor, keyboard interactions, wrapped heading, localized statuses and errors, and focus restoration.                                         |
| [Title browser tests](../e2e/task-title.spec.ts)                                                                                                                                                                              | Exercise the debounce, composition, Back/Forward, four-field queue, failures, conflicts, lifecycle, shared task views, Focus history, and narrow Arabic layouts. |

## Design and accessibility

The existing desktop drawer and mobile details page retain the primary committed task heading and compact pencil pattern. The stored heading wraps long, unbroken titles in bidirectional isolation. The input selects its own text direction, and layout and focus use the existing theme tokens. The Penpot connector reported no connected session. Visual verification used application captures and the approved Phase 3 design inventory and contracts. Browser checks cover keyboard behavior, semantic names, validation and status roles, and Arabic layouts at 390 px Light and 320 px Dark. Physical-device keyboard behavior and manual assistive-technology output remain unverified. [Design inventory](DOOP_DESIGN_INVENTORY.md) · [Interaction contracts](DOOP_INTERACTION_CONTRACTS.md#tasks) · [Design system](DOOP_DESIGN_SYSTEM_FINAL.md)

The narrow captures show a long mixed-direction heading wrapping with the pencil available, a visible focus ring, and Saved feedback within the viewport. The single-line editor scrolls horizontally within its own bounds for long drafts. [390 px Light](../test-results/h3e-focused/task-title-Arabic-title-pe-18b22--clipping-at-390px-in-light-chromium-mobile/title.png) · [320 px Dark](../test-results/h3e-focused/task-title-Arabic-title-pe-221e1-t-clipping-at-320px-in-dark-chromium-mobile/title.png)

## Verification

```powershell
npm.cmd run build -- --configuration production --output-path dist/doop-h3e --stats-json
npm.cmd run typecheck
npm.cmd run lint
git diff --check
node_modules/.bin/prettier.cmd --check src/app/features/tasks/domain/task-rules.ts src/app/features/tasks/application/tasks.service.ts src/app/features/tasks/pages/task-details-edits.ts src/app/features/tasks/pages/task-details.component.ts src/app/features/tasks/pages/task-details.component.html src/app/features/tasks/pages/task-details.component.css e2e/task-title.spec.ts docs/DOOP_H3E_TASK_TITLE_AUTOSAVE_REPORT.md
$env:VITEST_MAX_WORKERS='1'
npm.cmd test -- --filter='^(?!.*(?:upgrades a v3 workspace|installs the unique index on upgrade|upgrades v2 databases|rolls back a failed migration)).*$' --exclude='**/workspace-metadata-upgrade.spec.ts'
```

The Chromium runs served the production artifact through the local static server, using `node dist/h3a-serve.cjs dist/doop-h3e/browser 4294` for title-only coverage and port `4296` for the final regression suite. Each spec used fresh disposable browser contexts. The initial regression run used port `4295` and exposed a test race. The URL could update before the navigation guard finished and the test sampled a partial write trace. The revised test waits for focus on the renamed task, checks all four committed values in IndexedDB, and retains the exact write-order assertion.

```powershell
$env:PLAYWRIGHT_BROWSERS_PATH=(Resolve-Path .playwright-browsers).Path
$env:DOOP_TEST_URL='http://127.0.0.1:4294'
$env:PLAYWRIGHT_JSON_OUTPUT_NAME=Join-Path (Resolve-Path test-results).Path 'h3e-focused.json'
npm.cmd run e2e -- --project chromium-desktop --project chromium-mobile --workers=2 --output=test-results/h3e-focused --reporter=list,json task-title.spec.ts
$env:DOOP_TEST_URL='http://127.0.0.1:4296'
$env:PLAYWRIGHT_JSON_OUTPUT_NAME=Join-Path (Resolve-Path test-results).Path 'h3e-final.json'
npm.cmd run e2e -- --project chromium-desktop --project chromium-mobile --workers=2 --output=test-results/h3e-final --reporter=list,json task-title.spec.ts task-expected-sessions.spec.ts task-priority.spec.ts task-due-date.spec.ts tasks-foundation.spec.ts tasks.spec.ts overview.spec.ts focus-m7.spec.ts habits.spec.ts foundation.spec.ts
npm.cmd run e2e -- --project chromium-desktop --project chromium-mobile --workers=1 --repeat-each=3 --output=test-results/h3e-queue-repeat --grep 'four-field queue' task-title.spec.ts
```

The production build passed at **399.14 kB initial**, up from 398.92 kB in H3-D and below the unchanged 400 kB budget. The lazy Task Details chunk was 35.74 kB raw. TypeScript, lint, changed-file formatting, and `git diff --check` passed. The focused title suite passed **25 cases**, with the mobile duplicate of the desktop CDP freeze/resume test skipped. The desktop lifecycle test ran and passed. The corrected four-field queue test passed **six repeat cases** across both projects.

The filtered Vitest run passed **130 tests in 14 files**, matching H3-D. Four legacy cases filtered by test name and nine cases in the excluded metadata-upgrade file remain **13 outstanding legacy migration cases**. Firefox and WebKit were outside this Chromium rerun.

The final Chromium run had **134 passes, 2 failures, and 10 skips**. All **25 title**, **20 estimate**, **19 priority**, and **19 due-date** cases that ran passed. The two failures reproduce the H3-D Settings assertion on desktop and mobile, with expected workspace revision `4` and observed revision `5`. Nine skips carry over from H3-D. The tenth is the new mobile duplicate of the desktop-only CDP title test. [Final Playwright results](../test-results/h3e-final.json) · [Settings assertion](../e2e/foundation.spec.ts#L118) · [H3-D baseline](DOOP_H3D_EXPECTED_FOCUS_AUTOSAVE_REPORT.md#verification)

## Compatibility and next milestone

Production remains on IndexedDB v5 with the same task schema, record and backup formats, and workspace fence. No production migration, real-workspace test, Penpot edit, or restore activation took place. Existing working-tree changes were preserved. Current value-based checks cannot distinguish a field changed away and then restored to its original value. Legacy unfenced clients retain the limitation documented in H2-C.2C. [Write fencing report](DOOP_H2C2C_WRITE_FENCING_REPORT.md)

The next Tasks slice should define the persistent draft and recovery contract for approval before adding storage. It should specify task and workspace identity, draft expiry and privacy, overlap and tombstone handling, and recovery after a known abort or an uncertain outcome. Description, tags, task history, and manual ordering remain deferred.
