# Doop H3-B due-date editing and safe autosave

Task Details now edits the existing v5 due-date field. The compact row continues to show the committed date while the open editor holds the intended value. A confirmed change or Clear action autosaves immediately. No permanent Save button, new task field, migration or persistent draft was added.

## A. Implementation

| Area                                                    | Change                                                                                                                                                                                                                                                                                                                             |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/app/features/tasks/pages/task-details.component.*` | Adds a keyboard-operable, labelled due-date pencil. Its disclosure focuses the native date input, which provides the platform calendar and keyboard date entry. Provides Clear, inline validation, queued/saving/saved announcements, and persistent error recovery. The same content works in the desktop drawer and mobile page. |
| `src/app/features/tasks/pages/task-due-date-edit.ts`    | Owns the in-memory selection and single-flight autosave for the current Details route. The drawer and page presentations share the same edit state across viewport changes. A newer confirmed value supersedes any value that has not started writing.                                                                             |
| `src/app/features/tasks/application/tasks.service.ts`   | Adds the date-only compare-and-update operation. Successful task operations notify peer tabs to reread committed tasks. Busy tabs defer refresh. Visibility and page restoration refresh the normal task cache.                                                                                                                    |
| `src/app/app.routes.ts`, `src/app/app.config.ts`        | Adds a Details deactivation guard and preserves the browser history index when rejecting Back or Forward.                                                                                                                                                                                                                          |
| `e2e/task-due-date.spec.ts`                             | Exercises real disposable v5 persistence, route guards, failure injection, competing tabs, a frozen Chromium tab and responsive localization.                                                                                                                                                                                      |

The compact property row, labelled pencil, date-only control and confirmed autosave follow the documented Phase 3 Details treatment. The Penpot MCP had no live connected session, so the visual reference was the authoritative board inventory and written design system. Native calendar appearance follows the browser. Penpot was not modified. [Due-date board](https://design.penpot.app/?screen=workspace&team-id=e7ca6b81-c0d3-8029-8009-0189f1b461d0&file-id=e7ca6b81-c0d3-8029-8009-018aa9a1ca3f&page-id=2017b2fc-47f0-8021-8009-0cfcb6c85ffc&board-id=2017b2fc-47f0-8021-8009-0e2ccba3083f) · [Interaction contracts](DOOP_INTERACTION_CONTRACTS.md#tasks) · [Final design system](DOOP_DESIGN_SYSTEM_FINAL.md)

## B. Persistence guarantees

- The editor captures the task and its loaded workspace generation when it opens. The service validates `LocalDate | null` and uses the existing task repository update inside the read-write transaction over tasks and metadata. The generation check is atomic with lookup and mutation. A physically absent or soft-deleted task cannot be recreated through this path.
- The update checks record identity and compares the transaction's current due date with the editor baseline. A different due date produces a conflict without overwriting it. If the stored date already equals the selection, the transaction can confirm that value without rewriting the task row. An independently changed title, priority, completion status or linked value comes from the transaction's current row and is preserved. Only due date and the ordinary `updatedAt` change in a successful edit. The existing full editor also checks its original due date, so an equal timestamp cannot let it overwrite a newer date.
- The service publishes the committed row only after the repository transaction settles successfully. The editor announces Saved when its latest confirmed selection is durable. While a write is outstanding, another selection replaces the queued value. The editor advances its comparison baseline only from the committed result of its own preceding write. It stops on failure or conflict and does not retry automatically.
- Cross-tab notifications are advisory. A missed or suspended notification cannot bypass the transaction checks. v5 field comparison detects a different committed due date, not every intervening edit if the value later returns to the same date. No versioned task field history or new revision field was introduced. [Task service](../src/app/features/tasks/application/tasks.service.ts) · [Existing generation fence](../src/app/core/database/workspace-database.ts) · [Task repository](../src/app/core/persistence/workspace.repository.ts)

## C. Navigation and recovery

Closing the drawer, using the mobile Back action, following another app route or using browser Back/Forward waits for an active save. A clean success resumes that navigation. A failed or conflicting save keeps Details open and retains the latest in-memory selection. Retry revalidates using the existing captured baseline and generation. Discard drops the local selection and refocuses the date row or the Details heading. On overlap, deletion or a changed workspace, review the committed state before beginning another edit. The stale choice stays visible, and the editor offers Discard rather than silently rebasing it onto newer data.

If storage never settles, the explicit **Leave without waiting** action ends the navigation wait. It drops a change that has not entered a write. An already-started native transaction can still commit. Closing after a known failure with Discard keeps the last committed value. Refresh or forced tab closure can lose uncommitted in-memory work. A dirty editor asks for a browser unload warning where supported. Browsers may suppress that warning, and there is no persistent draft or durable receipt for an interrupted browser process in this slice. [Recovery requirements](DOOP_RELIABILITY_ACCESSIBILITY.md) · [Angular navigation guard](https://angular.dev/api/router/CanDeactivateFn) · [Browser history cancellation](https://angular.dev/guide/routing/customizing-route-behavior#handle-canceled-navigations)

## D. Verification

The added browser scenarios verify the initial local date, repeated changes, clearing, unchanged selection, confirmed feedback, quota failure, Retry, Discard, canceled Back and resumed Back/Forward, serialized rapid changes, explicit exit while saving, independent peer edits, overlapping peer dates, soft deletion and stale workspace generation. A real Chromium CDP freeze/resume with task broadcasts suppressed exercises a stale editor independently of refresh hints. The responsive matrix covers 390 px Arabic Light and 320 px Arabic Dark, including keyboard focus and no horizontal overflow. The existing H3-A suite covers the English desktop/mobile navigation and scroll path, shared TaskForm and Habit creation, task actions, and Focus association. All storage tests use disposable browser contexts.

Final application captures. [Arabic Light at 390 px](../test-results/h3b-narrow/task-due-date-Arabic-due-d-e36e4-ard-accessible-at-390-light-chromium-desktop/due-date.png) · [Arabic Dark at 320 px](../test-results/h3b-narrow/task-due-date-Arabic-due-d-312ac-oard-accessible-at-320-dark-chromium-desktop/due-date.png)

```powershell
npm.cmd run build -- --configuration production --output-path dist/doop-h3b-complete --stats-json
npm.cmd run typecheck
npm.cmd run lint
git diff --check
$env:VITEST_MAX_WORKERS='1'
npm.cmd test -- --filter='^(?!.*(?:upgrades a v3 workspace|installs the unique index on upgrade|upgrades v2 databases|rolls back a failed migration)).*$' --exclude='**/workspace-metadata-upgrade.spec.ts'
```

```powershell
.\node_modules\.bin\prettier.cmd --check src/app/app.config.ts src/app/app.routes.ts src/app/features/tasks/application/tasks.service.ts src/app/features/tasks/pages/task-details.component.ts src/app/features/tasks/pages/task-details.component.html src/app/features/tasks/pages/task-details.component.css src/app/features/tasks/pages/task-due-date-edit.ts e2e/task-due-date.spec.ts docs/DOOP_H3B_TASK_DUE_DATE_AUTOSAVE_REPORT.md
```

```powershell
node dist/h3a-serve.cjs dist/doop-h3b-complete/browser 4286
```

```powershell
$env:DOOP_TEST_URL='http://127.0.0.1:4286'
$env:PLAYWRIGHT_BROWSERS_PATH=(Resolve-Path .playwright-browsers).Path
$env:PLAYWRIGHT_JSON_OUTPUT_NAME=Join-Path (Resolve-Path test-results).Path 'h3b-complete.json'
npm.cmd run e2e -- --project chromium-desktop --project chromium-mobile --workers=2 --output=test-results/h3b-complete --reporter=list,json task-due-date.spec.ts tasks-foundation.spec.ts tasks.spec.ts overview.spec.ts focus-m7.spec.ts habits.spec.ts foundation.spec.ts
```

```powershell
$env:DOOP_TEST_URL='http://127.0.0.1:4286'
$env:PLAYWRIGHT_BROWSERS_PATH=(Resolve-Path .playwright-browsers).Path
npm.cmd run e2e -- --project chromium-desktop --workers=1 --output=test-results/h3b-narrow --grep 'Arabic due date' task-due-date.spec.ts
```

Production build, TypeScript, lint, changed-file formatting and `git diff --check` passed. The filtered Vitest suite passed **130 tests in 14 files**. The four cases filtered by title and nine cases in the excluded metadata file remain **13 outstanding legacy migration cases**.

The final Chromium suite reported **70 passed, two baseline failures and eight skips**. All 19 executed due-date cases passed. The five H3-A visual duplicates, two new responsive visual duplicates and one desktop CDP case were skipped in the mobile project. The isolated Arabic follow-up passed both 390 px and 320 px cases. The only final failures reproduced the H3-A baseline settings assertion on both Chromium projects, which expected workspace revision `4` and received `5`. No existing assertion was changed or excluded to obtain this result.

The first production build reached 400.88 kB. Bundle statistics attributed the largest change to Angular component-provider machinery in the initial chunk. Keeping the editor owned by the lazy route instance brought the initial bundle to 398.92 kB with the guard in place. The 400 kB warning budget was left unchanged.

## E. Compatibility

Production remains on IndexedDB **v5**. No object stores, indexes, metadata contracts, task fields or backup formats changed. Existing task rows and preferences needed no conversion. Protected Replace and Merge remain disabled. No real user databases or backups were accessed. The existing explicit TaskForm and other Task actions remain in place. [H3-A baseline](DOOP_H3A_TASKS_FOUNDATION_REPORT.md) · [H2 readiness gates](DOOP_H2C2I_FOCUS_PARTICIPATION_READINESS.md)

## F. Remaining Tasks work

- Compact autosave for the other already-supported Task fields and their field-specific conflict handling.
- Description, tags, persistent draft recovery, immutable completion history and manual ordering after their approved data contracts.
- Advanced Focus reassignment, queueing during breaks and history reconciliation. The idle Focus selection from H3-A remains available.
- Live Penpot comparison and physical-device/native date-picker and assistive-technology review.

## G. Next recommended slice

After product-owner review, apply the same v5 field-level compare-and-update and navigation recovery to **priority only**. It is an existing bounded field and another discrete selection. Verify overlap and independent-field merges before extending to editable text, where debounce and draft restoration have additional requirements. H3-C was not started.
