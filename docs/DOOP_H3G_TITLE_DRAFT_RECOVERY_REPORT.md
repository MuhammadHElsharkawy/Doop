# Doop — H3-G Persistent Task Title Draft Recovery

## Implementation

Task Details checkpoints unsaved title input in the existing v5 IndexedDB `metadata` store. The committed title remains the heading. The page offers Restore or Discard on reopen. If the committed title changed, the page displays both titles and offers **Restore for review**. The review action compares the displayed committed title again before claiming the draft. It loads the text into the editor, where **Apply title** or Enter is required to commit it. Leaving the field by blur and waiting for a debounce alone do not apply a restored draft. A new edit resumes the ordinary 350 ms autosave behavior.

| Files                                                                                                                                                      | Change                                                                                                                                                                                                 |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [Draft repository](../src/app/core/persistence/task-title-drafts.ts), [key range](../src/app/core/persistence/task-title-draft-key.ts)                     | Versioned metadata envelope, scoped recovery, ownership claims, settlement, status checks and verified deletion.                                                                                       |
| [Workspace repository](../src/app/core/persistence/workspace.repository.ts), [Tasks service](../src/app/features/tasks/application/tasks.service.ts)       | Add an optional settlement step to the existing Task Details write and remove draft records atomically during an authorized workspace clear.                                                           |
| [Title draft session](../src/app/features/tasks/pages/title-draft-session.ts), [Details edit queue](../src/app/features/tasks/pages/task-details-edits.ts) | Serialize and coalesce title checkpoints, preserve intended values during pending writes, and keep Restore separate from the save queue.                                                               |
| [Details component](../src/app/features/tasks/pages/task-details.component.ts), [template](../src/app/features/tasks/pages/task-details.component.html)    | Show the saved title, draft, conflict, unavailable, failure, and confirmed discard states in English and Arabic. Restore focuses the editor, and Discard returns focus to the edit control or heading. |
| [Repository tests](../src/app/core/persistence/task-title-drafts.spec.ts), [Chromium tests](../e2e/task-title-drafts.spec.ts)                              | Use disposable v5 storage and isolated browser contexts for recovery, failure, cleanup, backup and compatibility coverage.                                                                             |

## Record and write ordering

The `draft:task:title:` key contains an encoded task ID and an opaque draft ID. Version 1 binds the record to the same database, the captured workspace generation, the task ID and creation time, and a per-editor owner token. It records a draft revision, the original committed title while a draft is live, the latest raw text and intent ID, and an optional prepared attempt or receipt. It stores no whole task snapshot. Two tabs can retain separate drafts. Claiming one changes its owner and revision in a transaction, so delayed writes from the former owner cannot update or consume it.

1. Input schedules a coalesced checkpoint separately from title autosave. The checkpoint waits for IndexedDB completion, validates the live task and preserves the captured generation. The UI reports **Title draft kept on this device** only for the latest verified checkpoint. If storage fails, it keeps local input available and offers Retry keeping draft. A task write waits for durable preparation.
2. A confirmed title enters the existing shared queue. The task transaction checks generation, task identity, the expected title, the draft owner and the prepared attempt. It writes the task and settles the exact intent atomically. An unrelated task change remains intact. An already-current title is recorded as a converged outcome.
3. Matching saved draft text is consumed in the same transaction. A newer checkpoint survives and uses the newly committed title as its base. If newer text arrives while the stores are locked, it stays in memory until its checkpoint can complete. Saved refers to a verified task outcome. Cleanup of an acknowledged receipt is best effort and has no authority to remove newer input. A terminal receipt with no remaining draft contains no title text.
4. A known abort retains its prepared intent. Unconfirmed write outcomes are checked against the exact attempt before allowing retry. On reopen, an interrupted draft still requires review. Restoring a draft claims it using the presented revision and authoritative title and invalidates the prior prepared attempt. No open or reload automatically repeats a task mutation.

## Clear, recovery eligibility, and backups

Current-client Clear All Data deletes the exact draft key range in the existing transaction that clears records, advances workspace generation and creates its durable clear receipt. A failure during cleanup rolls back the task, draft and receipt changes together. Delayed writes carry the previous generation and cannot recreate a title draft after that reset. Older v5 clients can leave physically stored old-generation drafts, which a compatible client excludes from recovery. Current Clear can erase those records too.

Missing, deleted, recreated or generation-mismatched tasks cannot receive a draft. Malformed and unsupported envelopes never enter the title editor. No automatic draft expiry was added. Backup export continues to serialize committed records only. Draft input and receipts are outside the v1/v2 backup contract, and codec validation and limits are unchanged. Isolated repository replacement tests exercise purge and committed data preservation without enabling production restore. [Approved plan](DOOP_H3F_TASK_DRAFT_RECOVERY_PLAN.md) · [Existing v5 write fencing](DOOP_H2C2C_WRITE_FENCING_REPORT.md)

## Verification

```powershell
npm.cmd run build -- --configuration production --output-path dist/doop-h3g-release --stats-json
npm.cmd run typecheck
npm.cmd run lint
git diff --check
node_modules/.bin/prettier.cmd --check src/app/core/persistence/task-title-draft-key.ts src/app/core/persistence/task-title-drafts.ts src/app/core/persistence/task-title-drafts.spec.ts src/app/core/persistence/workspace.repository.ts src/app/features/tasks/application/tasks.service.ts src/app/features/tasks/pages/title-draft-session.ts src/app/features/tasks/pages/task-details-edits.ts src/app/features/tasks/pages/task-details.component.ts src/app/features/tasks/pages/task-details.component.html e2e/task-title-drafts.spec.ts docs/DOOP_H3G_TITLE_DRAFT_RECOVERY_REPORT.md
$env:VITEST_MAX_WORKERS='1'
npm.cmd test -- --filter='^(?!.*(?:upgrades a v3 workspace|installs the unique index on upgrade|upgrades v2 databases|rolls back a failed migration)).*$' --exclude='**/workspace-metadata-upgrade.spec.ts'
```

The final browser run used `node dist/h3a-serve.cjs dist/doop-h3g-release/browser 4299`.

```powershell
$env:DOOP_TEST_URL='http://127.0.0.1:4299'
$env:PLAYWRIGHT_BROWSERS_PATH=(Resolve-Path .playwright-browsers).Path
$env:PLAYWRIGHT_JSON_OUTPUT_NAME=Join-Path (Resolve-Path test-results).Path 'h3g-release.json'
npm.cmd run e2e -- --project chromium-desktop --project chromium-mobile --workers=2 --output=test-results/h3g-release --reporter=list,json task-title-drafts.spec.ts task-title.spec.ts task-expected-sessions.spec.ts task-priority.spec.ts task-due-date.spec.ts tasks-foundation.spec.ts tasks.spec.ts overview.spec.ts focus-m7.spec.ts habits.spec.ts foundation.spec.ts
npm.cmd run e2e -- --project chromium-desktop --project chromium-mobile --workers=1 --output=test-results/h3g-clear --grep 'failed Clear receipt' settings-data.spec.ts
```

The production build passed at **399.47 kB initial** against the unchanged 400 kB warning budget. The lazy Task Details chunk was 52.20 kB raw. TypeScript, lint, formatting, and `git diff --check` passed. The filtered Vitest suite passed **137 tests in 15 files**, including seven new draft repository tests. Four legacy cases were filtered by name and nine by file, leaving **13 outstanding legacy migration cases**. The separate Chromium Settings run passed both confirmation and Clear receipt rollback cases.

The final Chromium regression run had **149 passes, 2 failures, and 11 skips**. All 15 executed draft cases passed, with one desktop-only renderer crash case skipped in the mobile project. All 25 executed title, 20 estimate, 19 priority, and 19 due-date cases passed. The two Settings failures reproduced H3-E on both projects. The assertion expects workspace revision `4` and receives `5`. The other ten skips match H3-E. Firefox and WebKit were outside this focused rerun. [Final Playwright results](../test-results/h3g-release.json) · [Settings assertion](../e2e/foundation.spec.ts#L118) · [H3-E baseline](DOOP_H3E_TASK_TITLE_AUTOSAVE_REPORT.md#verification)

## Limits and next slice

The renderer crash test terminates a Chromium renderer and opens a new page in the same disposable browser context. It passed in the initial focused run and the release run. One intermediate combined run timed out waiting for Chromium's crash event before it could assert recovery. Whole-browser process termination, OS or disk failure, browser eviction, and mobile physical-device behavior were outside that test. Text whose checkpoint has not completed can still be lost.

Browser tests checked accessible names, focus, announcements, and Arabic reflow without horizontal overflow. In both narrow captures a long mixed-direction draft wraps inside the review card and both actions remain reachable. Manual screen-reader output remains unverified. The first build reached 400.67 kB. Constructing the draft repository from the lazy Task Details route and keeping only shared transaction hooks in eager code brought it under budget. [390 px Light](../test-results/h3g-release/task-title-drafts-Arabic-t-899c2--review-fits-390px-in-light-chromium-desktop/recovery.png) · [320 px Dark](../test-results/h3g-release/task-title-drafts-Arabic-t-2bb2b-t-review-fits-320px-in-dark-chromium-desktop/recovery.png)

IndexedDB remains at v5. No migration, new schema, backup wire-format change, dependency upgrade, real-workspace access, Penpot edit, or production restore activation was made. The next bounded Tasks slice, after approval, is draft recovery for due date alone. Reuse the validated title recovery boundaries while testing nullable clears, local-date fidelity, and overlapping edits with a live title draft.
