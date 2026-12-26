# Doop H3-I — Tasks Workflow Completion and Regression Stabilization

## A. Tasks feature inventory

| Workflow                                     | Audit and disposition                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Create, edit, and drafts                     | Already implemented. The shared TaskForm and all four field-level autosave and draft recovery flows remain in use.                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Complete, reopen, and Undo                   | Tasks and Overview shared completion. Tasks already offered Reopen, and Overview already offered Undo. Tasks now offers Undo after committed completion.                                                                                                                                                                                                                                                                                                                                                                                                |
| Overdue                                      | Already derived when a pending task has a due date earlier than local today. Today's and undated tasks are excluded.                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Soft Delete                                  | The confirmation and tombstone existed. The new immediate Undo is bound to the committed deletion. A current Focus association detaches atomically and the timer continues.                                                                                                                                                                                                                                                                                                                                                                             |
| Search, status groups, filter and sort       | Localized title search and collapsible Pending/Completed groups were missing. They now compose with the existing All/Pending/Completed/Overdue filter and four automatic sorts. The selected sort applies within each group. Clearing search leaves filter/sort intact. Search and group state survive child Details navigation, while filter/sort retain local persistence. The approved list contract uses Overdue for its date filter and Priority for sorting. Separate date-range, priority-filter, and tag controls have no approved v5 contract. |
| Empty, loading, and errors                   | Existing shared loading/error states remain distinct from an empty workspace. Filter-only and search-plus-filter empty results have appropriate messages.                                                                                                                                                                                                                                                                                                                                                                                               |
| Details and origin                           | Existing desktop drawer, mobile page, deep links, Back/Forward, list scroll, and keyboard return remain. Overview now includes future and undated pending tasks in priority then due-date order. Its task titles open Details and restore focus to the originating row or section heading on return.                                                                                                                                                                                                                                                    |
| Task-to-Focus                                | Existing preselection waits for Start. Linked history and cycle definitions continue to apply. Active task deletion detaches that association. Advanced running-session reassignment and break queuing remain deferred.                                                                                                                                                                                                                                                                                                                                 |
| Row actions                                  | Labelled Complete/Reopen, Details, Edit, and Delete remain keyboard-operable. The mobile More presentation remains a visual alignment item.                                                                                                                                                                                                                                                                                                                                                                                                             |
| Manual order, Description, Tags, and history | Deferred. The current v5 task row has no corresponding persistent fields or completion-event stream.                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

## B. Changes implemented

- [Tasks page](../src/app/features/tasks/pages/tasks-page.component.ts) and its template add search, native status-group disclosures, contextual empty states, and completion/deletion recovery feedback. [Task messages](../src/app/core/localization/task-messages.ts) localize the new interactions.
- [Overview](../src/app/features/overview/overview-page.component.ts) and its template, [Task list](../src/app/features/tasks/ui/task-list.component.html), [Task rules](../src/app/features/tasks/domain/task-rules.ts), and [Task Details](../src/app/features/tasks/pages/task-details.component.ts) and its template integrate the pending list and return-to-origin navigation.
- [Tasks service](../src/app/features/tasks/application/tasks.service.ts) and [workspace repository](../src/app/core/persistence/workspace.repository.ts) return the committed tombstone, verify it for Undo, and detach an active association in the deletion transaction.
- [Task rules tests](../src/app/features/tasks/domain/task-rules.spec.ts), [repository tests](../src/app/core/persistence/workspace.repository.spec.ts), [workflow browsers](../e2e/tasks-workflow.spec.ts), [Title browsers](../e2e/task-title.spec.ts), and [Settings browsers](../e2e/foundation.spec.ts) cover the changes and stabilize the regression assertions.

## C. Manual ordering decision

Deferred. The v5 Task model and validators contain no position or rank. Existing list preferences store filter and sort, and local storage cannot atomically check the workspace generation and commit an order with current task state. The metadata store could support a future sidecar without a store-version change, but reuse of device-local draft metadata would omit order from normal backups and has no approved ordering, reset, or conflict contract. OI-14 also leaves the canonical T6/T7 action placement open.

Acceptance requires a generation-fenced order and stale-order check, rules for insertion and group movement, stable behavior under filtering and switching sorts, an approved backup/reset policy, and keyboard and single-pointer Move up/Move down alternatives.

## D. Regression investigation

- **Mobile Escape.** The H3-H broad trace showed roughly 374 ms between the start of filling the throwaway title and the start of the Escape command. The title debounce is 350 ms. The H3-H mobile subset passed the existing case with two workers. The H3-I fixture holds the debounce for that explicitly unconfirmed edit and retains the original keyboard action, queue, and persistence assertions. A separate controlled test still exercises the actual debounce boundary. Both isolated and broader runs passed the revised case.
- **Settings.** The old assertion expected revision 4 after a committed Settings write. The authoritative write transaction advances metadata revision by one. The revised test asserts an initial revision of 4, an exact increment, and preservation of generation, preferences, unrelated settings and database version. Production Settings code was unchanged.
- **WebKit.** H3-H traces timed out in TaskForm creation or native date filling before draft recovery. Two original cases passed on the unchanged H3-H build in a separate single-worker run and again on both H3-I builds. A minimal priority fixture seeds a synthetic task to separate recovery from native date entry. It passed on both H3-I builds through checkpoint, reload, review and rehydration. The original due-date case also verified applying and consuming the draft. The original setup timeouts did not reproduce in these runs. Physical Safari/iOS remains unverified.

## E. Persistence and data safety

IndexedDB and backup contracts remain v5. The task tombstone and matching active Focus association are updated within a single generation-fenced transaction. Timing, active identity, cycle state, and saved session history are preserved. The rollback test injects failure during the Focus write and verifies that neither part commits. Undo checks the task creation identity, exact deletion timestamp, updated timestamp and workspace generation, then changes only the tombstone and update time. Restoring a task does not reattach Focus or fabricate completion history. A later deletion cannot be undone with an earlier operation.

Tests used synthetic records in disposable fake-indexeddb databases and fresh loopback browser profiles. No real user database was accessed. No schema upgrade, dependency change, Penpot edit, or deployment was performed. Protected Replace and Merge remain disabled.

## F. Verification

| Run                                | Outcome                                                                                                                                                                          |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Production build and static checks | Build passed with a bundle warning. TypeScript, lint, changed-file Prettier and diff whitespace passed.                                                                          |
| Unit and integration               | 142 passed in 15 files, up from 141 in H3-H. Four legacy cases were filtered by name and nine by file. All 13 remain outstanding.                                                |
| H3-H Chromium baseline subset      | 25 passed, 1 known Settings failure, 7 skips. The intermittent Escape case passed in this run.                                                                                   |
| H3-H WebKit baseline               | 2 passed on the original build.                                                                                                                                                  |
| H3-I first Chromium candidate      | 170 passed, 2 failed, 12 skipped. Both failures were caused by copy for the filter-only empty state, restored in the reviewed build. The original test was retained.             |
| H3-I focused Chromium              | 12 passed, including Settings and Escape in both projects. The additional active Focus deletion and Undo run passed both cases.                                                  |
| Reviewed Chromium regression       | 176 passed, 12 project-specific skips, zero failures. All 28 executed H3-H recovery cases passed. The separate reviewed Clear All Data rollback/confirmation run passed 2 cases. |
| Reviewed WebKit                    | 3 passed. The earlier H3-I WebKit run also passed all 3.                                                                                                                         |
| Narrow RTL                         | 2 passed. The keyboard and reflow checks covered 390 px Light and 320 px Dark.                                                                                                   |

The workspace used installed Playwright engines and a disposable loopback origin per browser run. The server command is shown for each build. Set DOOP_TEST_URL to its port, use the existing .playwright-browsers directory for PLAYWRIGHT_BROWSERS_PATH, and set DOOP_RELEASE_BROWSERS=1 for WebKit.

```powershell
npm.cmd run build -- --configuration production --output-path dist/doop-h3i-final --stats-json
npm.cmd run build -- --configuration production --output-path dist/doop-h3i-reviewed --stats-json
npm.cmd run typecheck
npm.cmd run lint
$env:VITEST_MAX_WORKERS='1'
npm.cmd test -- --filter='^(?!.*(?:upgrades a v3 workspace|installs the unique index on upgrade|upgrades v2 databases|rolls back a failed migration)).*$' --exclude='**/workspace-metadata-upgrade.spec.ts'
git diff --check
```

Ran npx.cmd prettier --check for all 16 changed source/test files in B and this report.

```powershell
node dist/h3a-serve.cjs dist/doop-h3h-final/browser 4310
npm.cmd run e2e -- --project chromium-mobile --workers=2 --output=test-results/h3i-baseline-chromium task-title.spec.ts task-property-drafts.spec.ts foundation.spec.ts
npm.cmd run e2e -- --project webkit-mobile --workers=1 --output=test-results/h3i-baseline-webkit --timeout=20000 task-property-drafts.spec.ts --grep 'Due date|Arabic recovery'

node dist/h3a-serve.cjs dist/doop-h3i-final/browser 4311
npm.cmd run e2e -- --project chromium-desktop --project chromium-mobile --workers=2 --output=test-results/h3i-broad --reporter=list,json tasks-workflow.spec.ts task-property-drafts.spec.ts task-title-drafts.spec.ts task-title.spec.ts task-expected-sessions.spec.ts task-priority.spec.ts task-due-date.spec.ts tasks-foundation.spec.ts tasks.spec.ts overview.spec.ts focus-m7.spec.ts habits.spec.ts foundation.spec.ts
node dist/h3a-serve.cjs dist/doop-h3i-final/browser 4312
npm.cmd run e2e -- --project webkit-mobile --workers=1 --output=test-results/h3i-webkit --timeout=25000 task-property-drafts.spec.ts tasks-workflow.spec.ts --grep 'Due date|Arabic recovery|minimal property'
node dist/h3a-serve.cjs dist/doop-h3i-final/browser 4313
npm.cmd run e2e -- --project chromium-desktop --project chromium-mobile --workers=2 --output=test-results/h3i-focused --reporter=list,json tasks-workflow.spec.ts task-title.spec.ts foundation.spec.ts --grep 'search composes|confirmed deletion|minimal property|Overview opens|four-field queue|writes week start'
node dist/h3a-serve.cjs dist/doop-h3i-final/browser 4314
npm.cmd run e2e -- --project chromium-desktop --project chromium-mobile --workers=2 --output=test-results/h3i-active-focus tasks-workflow.spec.ts --grep 'running Focus'

node dist/h3a-serve.cjs dist/doop-h3i-reviewed/browser 4315
npm.cmd run e2e -- --project chromium-desktop --project chromium-mobile --workers=4 --output=test-results/h3i-reviewed --reporter=list,json tasks-workflow.spec.ts task-property-drafts.spec.ts task-title-drafts.spec.ts task-title.spec.ts task-expected-sessions.spec.ts task-priority.spec.ts task-due-date.spec.ts tasks-foundation.spec.ts tasks.spec.ts overview.spec.ts focus-m7.spec.ts habits.spec.ts foundation.spec.ts
npm.cmd run e2e -- --project chromium-desktop --project chromium-mobile --workers=1 --output=test-results/h3i-clear --grep 'failed Clear receipt' settings-data.spec.ts
node dist/h3a-serve.cjs dist/doop-h3i-reviewed/browser 4316
npm.cmd run e2e -- --project chromium-desktop --project chromium-mobile --workers=2 --output=test-results/h3i-rtl tasks-workflow.spec.ts --grep 'Arabic Tasks'
node dist/h3a-serve.cjs dist/doop-h3i-reviewed/browser 4317
npm.cmd run e2e -- --project webkit-mobile --workers=1 --output=test-results/h3i-webkit-reviewed task-property-drafts.spec.ts tasks-workflow.spec.ts --grep 'Due date|Arabic recovery|minimal property'
```

[Reviewed Chromium results](../test-results/h3i-reviewed.json) · [Focused Chromium results](../test-results/h3i-focused.json)

### Initial bundle

H3-H shipped 399,493 initial bytes. H3-I builds at **400,584 bytes (400.58 kB)**, an increase of 1,091 bytes and **584 bytes above** the unchanged 400,000-byte threshold. Initial CSS remains 29,799 bytes. Tasks, Details, and Overview remain route chunks. Shared repository/service writes and localization contribute to initial JavaScript. A targeted follow-up can keep the shared generation-fenced transaction primitive while moving Tasks-only deletion/Undo orchestration and list-specific copy behind the already lazy Tasks route.

## G. Design alignment

Compared the application with the approved interaction and accessibility contracts and Phase 3 desktop, mobile and 320 px inventory. Inspected both Arabic screenshots for visible focus, status group labels, readable mixed-direction content and reachable actions. The Penpot connector had no connected session. Live board comparison, physical devices, and manual assistive-technology output remain open.

[Arabic Tasks at 390 px Light](../test-results/h3i-rtl/tasks-workflow-Arabic-Task-5f3cb-ups-fit-the-narrow-viewport-chromium-desktop/workflow-rtl.png) · [Arabic Tasks at 320 px Dark](../test-results/h3i-rtl/tasks-workflow-Arabic-Task-5f3cb-ups-fit-the-narrow-viewport-chromium-mobile/workflow-rtl.png)

## H. Remaining Tasks work

Description, Tags, immutable completion/reopen history, manual ordering, and advanced Focus reassignment remain deferred. Dedicated mobile More treatment and the warning-budget overage remain visual and engineering follow-ups. The current-client fence does not remove the pre-existing older-client limitation.

## I. Next product milestone

The bounded workflows are ready for product review. Full Tasks acceptance still depends on the deferred requirements and design/accessibility verification. The smallest remaining v5-compatible slice is to review and implement the Phase 3 mobile row-action presentation with keyboard and focus fixtures when the canonical More specimen is available.
