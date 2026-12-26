# Doop — H3-C Task Details Priority Autosave

## A. Implementation and design

| File                                                                                                                                                            | Change                                                                                                                                                                                                                                                                                                                    |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Task Details component](../src/app/features/tasks/pages/task-details.component.ts) and [template](../src/app/features/tasks/pages/task-details.component.html) | Add a compact Priority row editor with a labelled pencil, native select, localized labels, and separate live save and recovery feedback for priority and due date. A clean editor can be collapsed with its pencil, which restores focus. Discard returns focus to that pencil or to the heading if the task disappeared. |
| [Task Details edits](../src/app/features/tasks/pages/task-details-edits.ts)                                                                                     | Replaces the H3-B due-date-only controller with field-local state and a shared save queue and navigation guard.                                                                                                                                                                                                           |
| [Tasks service](../src/app/features/tasks/application/tasks.service.ts)                                                                                         | Uses one field-scoped write for due date and priority. Prevents the existing full editor from overwriting a changed priority or due date even if two writes share an `updatedAt` timestamp.                                                                                                                               |
| [Shared icon](../src/app/shared/ui/icon.component.ts)                                                                                                           | Reuses the existing icon component for the edit pencil in both property rows.                                                                                                                                                                                                                                             |
| [Priority browser tests](../e2e/task-priority.spec.ts)                                                                                                          | Exercise the editor, actual v5 transactions, cross-tab editing, failure and navigation, and Arabic narrow screens.                                                                                                                                                                                                        |

The property row shows the committed value. Choosing Low, Medium, or High saves immediately with no permanent save button. The browser provides the native keyboard and touch selector. Medium is the existing creation default. The v5 record type requires a priority, so this editor exposes no clear or unset option. It uses the existing drawer and mobile page and inherits the shared theme, typography, and form styling. The Penpot connector reported no connected session. Design alignment used the Phase 3 inventory and written contracts, with browser checks of the implemented UI. Native selector popup appearance varies by browser and OS. [Phase 3 priority board](https://design.penpot.app/?screen=workspace&team-id=e7ca6b81-c0d3-8029-8009-0189f1b461d0&file-id=e7ca6b81-c0d3-8029-8009-018aa9a1ca3f&page-id=2017b2fc-47f0-8021-8009-0cfcb6c85ffc&board-id=2017b2fc-47f0-8021-8009-0e2d03c6285a) · [Design inventory](DOOP_DESIGN_INVENTORY.md) · [Interaction contracts](DOOP_INTERACTION_CONTRACTS.md#tasks)

## B. Persistence and concurrent edits

- The service validates the requested field value and uses the editor's captured workspace generation. The existing transaction fence checks that generation in the transaction that reads the task and applies the write.
- The repository rejects missing or soft-deleted tasks. The service compares task creation identity and the committed value of the edited field. If the committed field already equals the intended value, no task record is rewritten. A different prior value requires review. A successful change patches the latest transactional record, preserving unrelated fields, and the UI reports success after commit.
- Each editor keeps its own baseline and latest intended selection. One drain serializes edits to the open task. A successful due-date edit leaves priority intent intact and vice versa. A failed field can wait for explicit Retry while the other commits. When both fields are queued, the drain processes the date first. The fields commit separately.
- Cross-tab notifications accelerate refresh. They are advisory. An unannounced generation change or a stale field from a resumed tab still reaches the transaction fence or field comparison. Changes that go away and return to the editor's original value are indistinguishable under the v5 value-based check. Fencing also has the existing legacy-client limitation from H2-C.2C. [Task repository](../src/app/core/persistence/workspace.repository.ts) · [Workspace database](../src/app/core/database/workspace-database.ts) · [Write-fencing report](DOOP_H2C2C_WRITE_FENCING_REPORT.md)

## C. Navigation and recovery

Close and Back wait for active and queued saves. Leaving after successful saves restores the originating list and focus through the existing route behavior. A failed save retains the newest local selection and offers Retry and Discard. A same-field conflict requires reviewing the current value and discarding the stale selection before opening a fresh editor. A deleted task or generation change blocks retry of the stale intent.

While a write is running, **Leave without waiting** explicitly permits navigation. The started transaction may still commit under its original generation and field checks, and the remaining edits are abandoned. Subsequent navigation cannot dispatch an abandoned queued edit. Refresh and forced termination can lose in-memory edits. The browser may offer an unload warning, but uncommitted work has no persistent draft recovery in H3-C.

## D. Verification

```powershell
npm.cmd run build -- --configuration production --output-path dist/doop-h3c-release --stats-json
npm.cmd run typecheck
npm.cmd run lint
git diff --check
node_modules/.bin/prettier.cmd --check e2e/task-priority.spec.ts src/app/shared/ui/icon.component.ts src/app/features/tasks/application/tasks.service.ts src/app/features/tasks/pages/task-details-edits.ts src/app/features/tasks/pages/task-details.component.ts src/app/features/tasks/pages/task-details.component.html docs/DOOP_H3C_TASK_PRIORITY_AUTOSAVE_REPORT.md
$env:VITEST_MAX_WORKERS='1'
npm.cmd test -- --filter='^(?!.*(?:upgrades a v3 workspace|installs the unique index on upgrade|upgrades v2 databases|rolls back a failed migration)).*$' --exclude='**/workspace-metadata-upgrade.spec.ts'
```

The local server used `node dist/h3a-serve.cjs dist/doop-h3c-release/browser 4289` with fresh Playwright browser contexts.

```powershell
$env:DOOP_TEST_URL='http://127.0.0.1:4289'
$env:PLAYWRIGHT_BROWSERS_PATH=(Resolve-Path .playwright-browsers).Path
$env:PLAYWRIGHT_JSON_OUTPUT_NAME=Join-Path (Resolve-Path test-results).Path 'h3c-release.json'
npm.cmd run e2e -- --project chromium-desktop --project chromium-mobile --workers=2 --output=test-results/h3c-release --reporter=list,json task-priority.spec.ts task-due-date.spec.ts tasks-foundation.spec.ts tasks.spec.ts overview.spec.ts focus-m7.spec.ts habits.spec.ts foundation.spec.ts
```

The filtered Vitest run passed **130 tests in 14 files**. Four filtered cases and nine cases from the excluded metadata-upgrade file remain **13 outstanding legacy migration cases**. Firefox and WebKit were outside this focused rerun.

The final Chromium run reported **89 passed, two failed, and nine skipped**. All **19 priority cases** and **19 due-date cases** that ran passed. Eight skips match H3-B's duplicate visual and desktop-only lifecycle cases. The ninth is the new desktop-only priority CDP freeze/resume case, which passed on desktop. The two failures match H3-B on desktop and mobile. The existing Settings test expects workspace revision `4` and observes `5` at the same assertion. No existing test was weakened or removed. [Playwright JSON](../test-results/h3c-release.json) · [Settings assertion](../e2e/foundation.spec.ts#L118) · [H3-B baseline](DOOP_H3B_TASK_DUE_DATE_AUTOSAVE_REPORT.md#d-tests)

The final production build passed at **398.92 kB initial**, the same rounded size as H3-B and below the unchanged 400 kB warning budget. The first implementation reached 400.90 kB. Build statistics identified Angular common-module code introduced by sharing an inline icon through `NgTemplateOutlet`. Reusing the existing icon component removed that contribution. TypeScript, lint, changed-file Prettier checks, and `git diff --check` passed.

The Arabic captures show the labelled selector, visible focus, localized committed feedback, and no horizontal overflow in Light at 390 px and Dark at 320 px. [390 px Light](../test-results/h3c-release/task-priority-Arabic-prior-541b3-ns-usable-at-390px-in-light-chromium-desktop/priority.png) · [320 px Dark](../test-results/h3c-release/task-priority-Arabic-prior-5a0f2-ins-usable-at-320px-in-dark-chromium-desktop/priority.png)

## E. Compatibility and deferred work

Work started on the existing dirty `main` working tree. No commit, dependency change, migration, Penpot edit, or real-data test was performed. IndexedDB stays at v5, with the same task record and backup formats. The production v6, Protected Replace, and Merge gates are unchanged.

Description, tags, autosave for other properties, persistent drafts, task-history events, manual ordering, and advanced Focus attribution remain deferred.

## F. Recommended next slice

After approval, implement **expected Focus sessions** in Task Details using the existing nullable positive safe-integer `expectedSessions` field and the same field-scoped save path. Include a compact edit control with explicit confirmation of typed input, validation and clearing, conflict isolation from priority and due date, and the existing navigation and failure recovery behaviors. No schema change is required. [Task model](../src/app/core/domain/workspace-records.ts) · [Task validation](../src/app/features/tasks/domain/task-rules.ts)
