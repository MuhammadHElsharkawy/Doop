# Doop — H3-D Expected Focus Sessions autosave

## Field contract and editing behavior

The v5 task record stores `expectedSessions` as `number | null`. Persistence accepts positive safe integers, from 1 through `Number.MAX_SAFE_INTEGER` (9,007,199,254,740,991), and `null` for an unset estimate. The existing Task Edit dialog exposes the field through the shared TaskForm. The existing Create view omits it. The form accepts Western, Arabic-Indic, and Eastern Arabic-Indic digits, trims surrounding whitespace, and maps blank input to `null`. Its existing rules reject zero, negative numbers, fractions, exponent notation, and unsafe integers. [Task record](../src/app/core/domain/workspace-records.ts) · [Record validation](../src/app/core/persistence/record-validation.ts) · [TaskForm](../src/app/features/tasks/ui/task-form.component.html)

Task Details shows the stored estimate in its compact property row, with **Not set** for `null`. The pencil opens a labelled numeric-keyboard input and moves focus to it. **Apply estimate** or Enter confirms the draft. Confirming blank input clears the estimate. Typing and blurring keep the draft in memory. Invalid confirmation leaves the text in place and reports the error through an alert and the input’s accessible description. The committed row stays unchanged until the transaction completes. The editor returns focus to the input on confirmation and to the pencil on dismissal or discard, with the heading as fallback when a peer deleted the task.

The estimate supplies the planned denominator in the Tasks list. The linked actual count comes from eligible stored Focus history. The autosave writes no Focus record, cycle or active timer state, and creates no task completion event. The regression fixture completes a linked Pomodoro, verifies the completed cycle count and Details count, edits the estimate, and compares the session, cycle and active-session stores before and after. [Task list](../src/app/features/tasks/ui/task-list.component.ts) · [Actual session counting](../src/app/features/tasks/domain/task-rules.ts) · [Browser tests](../e2e/task-expected-sessions.spec.ts)

## Files changed

| File                                                                                                                                                                                                                          | Change                                                                                                                                 |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| [Task rules](../src/app/features/tasks/domain/task-rules.ts)                                                                                                                                                                  | Extract the existing estimate parser and value validation for shared use by the explicit TaskForm and Details.                         |
| [Tasks service](../src/app/features/tasks/application/tasks.service.ts)                                                                                                                                                       | Admit `expectedSessions` to the existing transactional field-update path and compare it in the full editor’s stale-record guard.       |
| [Details edits](../src/app/features/tasks/pages/task-details-edits.ts)                                                                                                                                                        | Add an estimate editor to the shared drain. Track raw, unconfirmed input separately from confirmed intent.                             |
| [Details component](../src/app/features/tasks/pages/task-details.component.ts), [template](../src/app/features/tasks/pages/task-details.component.html), [styles](../src/app/features/tasks/pages/task-details.component.css) | Add the compact editor, translated instructions, keyboard confirmation, focus management, and shared status and recovery presentation. |
| [Estimate browser tests](../e2e/task-expected-sessions.spec.ts)                                                                                                                                                               | Verify the editor, joint queue, conflicts, recovery, Focus integrity, and Arabic narrow layouts in disposable v5 workspaces.           |

## Transaction and navigation guarantees

- The existing IndexedDB transaction checks the captured workspace generation, reads and validates the live task, rejects missing or deleted rows, and compares task identity and the relevant field with the editor’s baseline. The service patches the transaction’s latest row. A different value in an unrelated field is preserved. If the committed field already equals the confirmed value, the task row needs no rewrite. Saved feedback follows a committed result.
- Due date, priority and estimate each retain a separate baseline and latest confirmed value. One shared queue serializes transactions. When another save is in flight, newer confirmed values for a field replace its queued intent. Holding the initial estimate write lets the browser test queue a date, a priority and two successive estimates and inspect the exact write order and committed record.
- Close and browser Back wait for active and queued writes. If an estimate remains unconfirmed or a save fails, Details stays open with the next action available. Retry uses the original comparison baseline. A field conflict, deleted task or stale workspace requires Discard and a fresh read before another edit. Cross-tab notifications prompt refresh, and the atomic checks still apply when a notification is missed. A field changed away from and then back to its original value is indistinguishable under v5 value comparison.
- **Leave without waiting** can leave while a transaction is outstanding. It drops the queued work. The already-started transaction may commit subject to its original generation and field checks. Reload or forced closure can lose uncommitted input. Browser unload prompts are best effort and drafts are held in memory.

## Design and accessibility

The approved Phase 3 inventory and shared design rules specify compact edits and commit feedback. The Penpot connector reported no connected session, so a live comparison was unavailable. The row retains the existing desktop drawer and mobile page, existing text and outline styling, and English and Arabic localization. The input has a numeric keyboard hint without number-field coercion, preserving invalid entries for correction and accepting localized digits. Keyboard focus, labels, accessible descriptions, and alert/status roles are checked in Chromium. Physical software keyboards and manual assistive-technology output were outside the test run. [Phase 3 estimate board](https://design.penpot.app/?screen=workspace&team-id=e7ca6b81-c0d3-8029-8009-0189f1b461d0&file-id=e7ca6b81-c0d3-8029-8009-018aa9a1ca3f&page-id=2017b2fc-47f0-8021-8009-0cfcb6c85ffc&board-id=2017b2fc-47f0-8021-8009-0e2d065cbaa2) · [Design inventory](DOOP_DESIGN_INVENTORY.md) · [Interaction contracts](DOOP_INTERACTION_CONTRACTS.md#tasks)

## Verification

```powershell
npm.cmd run build -- --configuration production --output-path dist/doop-h3d-final --stats-json
npm.cmd run typecheck
npm.cmd run lint
git diff --check
node_modules/.bin/prettier.cmd --check src/app/features/tasks/domain/task-rules.ts src/app/features/tasks/application/tasks.service.ts src/app/features/tasks/pages/task-details-edits.ts src/app/features/tasks/pages/task-details.component.ts src/app/features/tasks/pages/task-details.component.html src/app/features/tasks/pages/task-details.component.css e2e/task-expected-sessions.spec.ts docs/DOOP_H3D_EXPECTED_FOCUS_AUTOSAVE_REPORT.md
$env:VITEST_MAX_WORKERS='1'
npm.cmd test -- --filter='^(?!.*(?:upgrades a v3 workspace|installs the unique index on upgrade|upgrades v2 databases|rolls back a failed migration)).*$' --exclude='**/workspace-metadata-upgrade.spec.ts'
```

The browser suite used a local production artifact served by `node dist/h3a-serve.cjs dist/doop-h3d-final/browser 4293` and disposable Playwright contexts.

```powershell
$env:DOOP_TEST_URL='http://127.0.0.1:4293'
$env:PLAYWRIGHT_BROWSERS_PATH=(Resolve-Path .playwright-browsers).Path
$env:PLAYWRIGHT_JSON_OUTPUT_NAME=Join-Path (Resolve-Path test-results).Path 'h3d-final.json'
npm.cmd run e2e -- --project chromium-desktop --project chromium-mobile --workers=2 --output=test-results/h3d-final --reporter=list,json task-expected-sessions.spec.ts task-priority.spec.ts task-due-date.spec.ts tasks-foundation.spec.ts tasks.spec.ts overview.spec.ts focus-m7.spec.ts habits.spec.ts foundation.spec.ts
```

The production build passed at **398.92 kB initial**, below the unchanged 400 kB warning budget and the same rounded initial size as H3-C. The lazy Task Details chunk is 29.98 kB raw, compared with 24.37 kB in H3-C. TypeScript, lint, changed-file formatting, and `git diff --check` passed. The filtered Vitest baseline is **130 passed in 14 files**. Four filtered migration cases plus nine cases in the excluded metadata-upgrade file remain **13 outstanding legacy migration cases**.

The final Chromium run had **109 passes, 2 failures, and 9 skips**. All **20 estimate**, **19 due-date**, and **19 priority** cases that ran passed. The two failures reproduce the H3-C Settings assertion on desktop and mobile, with workspace revision `4` expected and `5` observed. The nine skips match H3-C, and all new estimate cases ran. This focused verification used Chromium only. [Playwright results](../test-results/h3d-final.json) · [Settings assertion](../e2e/foundation.spec.ts#L118) · [H3-C baseline](DOOP_H3C_TASK_PRIORITY_AUTOSAVE_REPORT.md#d-verification)

The narrow layout checks use 390 px Light and 320 px Dark. They verify that localized digits persist as a numeric estimate, keyboard or Apply confirmation returns focus to the input, and the Saved announcement appears beside the estimate within the viewport. [390 px Light](../test-results/h3d-final/task-expected-sessions-Ara-20ceb-ed-digits-at-390px-in-light-chromium-desktop/estimate.png) · [320 px Dark](../test-results/h3d-final/task-expected-sessions-Ara-3dbc9-zed-digits-at-320px-in-dark-chromium-desktop/estimate.png)

## Compatibility and next slice

Production remains on IndexedDB v5. Task field definitions, object stores, indexes, and record formats are unchanged. The work did not access a real workspace, change dependencies, edit Penpot, or activate production v6, Protected Replace, or Merge. Existing working-tree changes were preserved.

Title autosave is the next small v5 slice, subject to approval. Reuse the field-level conflict checks and existing trimmed-title validation. Verify text confirmation or debounce, keyboard and IME input, no blank persisted title, and safe navigation while text is still pending. Description, tags, persistent drafts, completion history, manual ordering, and changes to Focus calculations remain deferred.
