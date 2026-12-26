# Doop H3-H — Task Property Draft Recovery

## Implementation

Task Details now checkpoints Due Date, Priority, and Expected Focus Sessions using the same device-local recovery and autosave path as Title. A single recovery section presents independently actionable comparisons. Restore claims one draft and stages it in the corresponding editor. Applying the draft, or confirming a new edit using that editor, submits through the existing save queue. Opening, claiming, or leaving a draft in review leaves the task value unchanged.

| Property                | Checkpoint and review                                                                                                                                                                                                                             |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Due Date                | Checkpoints a confirmed local calendar date or a clear. A clear appears as **Not set**. Recovery retains the existing calendar-date representation and shows the committed date until a write commits.                                            |
| Priority                | Checkpoints a selection. The existing v5 contract supports Low, Medium, and High and requires a value.                                                                                                                                            |
| Expected Focus Sessions | Checkpoints input before Apply, including invalid text for correction. A blank is an unset estimate. Zero and invalid or fractional inputs remain unsaved. The edit targets the estimate field and leaves actual Focus records and cycles intact. |
| Title                   | Keeps the original debounce and Title-specific recovery behavior and reads the existing H3-G records without conversion.                                                                                                                          |

### Changed files

| Files                                                                                                                                                                              | Change                                                                                                                                                                                 |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [task-title-draft-key.ts](../src/app/core/persistence/task-title-draft-key.ts), [task-title-drafts.ts](../src/app/core/persistence/task-title-drafts.ts)                           | Shared task-draft namespace, bounded task-specific listing, typed property validation, claim, discard and atomic settlement. Existing filenames preserve earlier milestone references. |
| [workspace.repository.ts](../src/app/core/persistence/workspace.repository.ts), [tasks.service.ts](../src/app/features/tasks/application/tasks.service.ts)                         | Connect the lazy draft repository to the existing database and extend the atomic Clear sweep to both draft key families.                                                               |
| [title-draft-session.ts](../src/app/features/tasks/pages/title-draft-session.ts), [task-details-edits.ts](../src/app/features/tasks/pages/task-details-edits.ts)                   | Generalize the existing per-field checkpoint session and share it across the same four-field autosave queue. Preserve the latest intended value separately from an in-flight commit.   |
| [task-details.component.ts](../src/app/features/tasks/pages/task-details.component.ts), [task-details.component.html](../src/app/features/tasks/pages/task-details.component.html) | Localized comparison, recovery feedback, keyboard focus restoration, and explicit Apply for reviewed drafts.                                                                           |
| [task-title-drafts.spec.ts](../src/app/core/persistence/task-title-drafts.spec.ts), [task-property-drafts.spec.ts](../e2e/task-property-drafts.spec.ts)                            | Disposable storage, failure-injection and browser coverage.                                                                                                                            |

## Persistence and safety

- Both draft record families use the existing v5 metadata store. Existing version-1 Title rows retain their original key and stored shape. New records use the separately identified version-1 property draft family, including field, task ID and creation identity, generation, owner, draft revision, conflict baseline, raw intent, and optional prepared attempt or receipt.
- Checkpoints verify the authoritative generation and task identity. Review compares the field displayed to the authoritative value in the claim transaction and checks the reviewed draft revision. The subsequent autosave compares the same logical field again in the fenced task write, so an intervening same-field edit causes a conflict while an unrelated field survives. This v5 comparison detects unequal current field values. It cannot identify intervening edits that restored the same value.
- Task write and draft settlement share a transaction. A successful commit creates an operation receipt through settlement, and cleanup checks the settled attempt and that no newer input remains. Verification after uncertain acknowledgement consults the durable receipt. Only the committed task mutation drives **Saved** feedback.
- Normal backup bytes exclude all draft records. The v1 and v2 codec contracts are unchanged. Current-client Clear All Data deletes the draft namespace atomically with workspace data and generation advancement. An older v5 clear may leave physical draft bytes, and unfenced historical clients remain outside the generation protocol. The current client ignores old-generation drafts and rejects delayed checkpoints from that generation.
- A refresh, forced close, or renderer failure can recover a checkpoint after its transaction completes. Input interrupted before checkpoint completion may still be lost. If a checkpoint fails, the editor reports that it could not keep the latest edit locally and offers a retry while the editor remains available. Task deletion, identity changes, malformed records, or unsupported draft versions cannot authorize recovery into another task.

## Design and accessibility

The shared inline review follows the compact property rows and Phase 3C.1 recovery and Phase 3C.2 focus and validation contracts. It uses existing theme and focus styles, labelled comparison regions, bidirectional isolation for values, status announcements, and field-focused Restore and Discard actions. Browser inspection covered English desktop/mobile and Arabic mobile at 390 px Light and 320 px Dark. The Arabic captures showed both actions in the viewport and no horizontal page overflow. Automated checks covered keyboard focus, labels, live-region markup and reflow. Manual screen-reader output and physical-device behavior remain unverified. The Penpot connector reported no connected session, so live design comparison remains outstanding.

## Remaining Tasks work

Description and Tags editing, durable completion/reopen history, manual ordering, and advanced Focus-history reassignment remain separate. A generation-safe current client still depends on the deferred legacy-client exclusion work for any future destructive restore. The 13 legacy migration cases remain outstanding.

**Next recommended Tasks slice.** Define the smallest backward-compatible Task Description record contract and its backup validation before adding a Description editor. The current v5 Task record has no description field. This slice should specify validation, legacy defaults, and backup round trips, with Tags and completion history deferred.

## Verification

Browser runs used the repository's installed Playwright engines, fresh contexts, loopback URLs, and synthetic records. The renderer crash case called Chromium CDP Page.crash and waited for Playwright's crash event. It exercised renderer termination. Browser-process and operating-system failure remain outside that result. The draft repository tests used random disposable fake-indexeddb names.

```powershell
npm.cmd run build -- --configuration production --output-path dist/doop-h3h-final --stats-json
npm.cmd run typecheck
npm.cmd run lint
$env:VITEST_MAX_WORKERS='1'
npm.cmd test -- --filter='^(?!.*(?:upgrades a v3 workspace|installs the unique index on upgrade|upgrades v2 databases|rolls back a failed migration)).*$' --exclude='**/workspace-metadata-upgrade.spec.ts'
git diff --check
```

Prettier ran with `npx.cmd prettier --check` against the report and all ten changed source and test files listed above.

```powershell
# Each DOOP_TEST_URL pointed to the indicated disposable server.
node dist/h3a-serve.cjs dist/doop-h3h-release/browser 4303
npm.cmd run e2e -- --project chromium-desktop --project chromium-mobile --workers=2 --output=test-results/h3h-regression --reporter=list,json task-title-drafts.spec.ts task-title.spec.ts task-expected-sessions.spec.ts task-priority.spec.ts task-due-date.spec.ts tasks-foundation.spec.ts tasks.spec.ts overview.spec.ts focus-m7.spec.ts habits.spec.ts foundation.spec.ts
node dist/h3a-serve.cjs dist/doop-h3h-final/browser 4306
npm.cmd run e2e -- --project chromium-desktop --project chromium-mobile --workers=2 --output=test-results/h3h-final --reporter=list,json task-property-drafts.spec.ts task-title-drafts.spec.ts
npm.cmd run e2e -- --project chromium-desktop --project chromium-mobile --workers=1 --output=test-results/h3h-clear --grep 'failed Clear receipt' settings-data.spec.ts
$env:DOOP_RELEASE_BROWSERS='1'
node dist/h3a-serve.cjs dist/doop-h3h-release/browser 4304
npm.cmd run e2e -- --project webkit-mobile --workers=1 --timeout=15000 --output=test-results/h3h-webkit --reporter=list task-property-drafts.spec.ts --grep 'Due date|Arabic recovery'
node dist/h3a-serve.cjs dist/doop-h3g-release/browser 4307
npm.cmd run e2e -- --project webkit-mobile --workers=1 --timeout=17000 --output=test-results/h3h-webkit-baseline --reporter=list task-title-drafts.spec.ts --grep 'refresh recovers'
```

[390 px Arabic Light](../test-results/h3h-focused-2/task-property-drafts-Arabi-193d7-board-focus-to-the-property-chromium-desktop/property-review.png) · [320 px Arabic Dark](../test-results/h3h-focused-2/task-property-drafts-Arabi-193d7-board-focus-to-the-property-chromium-mobile/property-review.png)

### Results

| Check                                                                            | Outcome                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Production build, TypeScript, lint, changed-file Prettier, diff whitespace check | Passed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Filtered Vitest                                                                  | 141 passed in 15 files, up from 137 in H3-G. Four legacy cases were filtered by name and nine by file. An earlier concurrent check timed out at the existing 20-second ceiling in the maximum-task backup fixture. The complete filtered rerun passed with the original timeout and no test changes.                                                                                                                                                                                                 |
| Chromium recovery on the final build                                             | 28 passed, 2 skips for desktop-only renderer termination. The 13 executed property cases and 15 Title recovery cases passed. The property tests exercised failed-save recovery for each property, explicit Apply, combined tab-close recovery, narrow RTL, an actual estimate renderer crash, and peer changes to date and priority.                                                                                                                                                                 |
| Chromium Clear rollback and confirmation on the final build                      | 2 passed. The repository tests additionally checked all-family deletion, atomic rollback, and backup exclusion.                                                                                                                                                                                                                                                                                                                                                                                      |
| Broader H3-G Chromium regression selection                                       | 148 passed, 3 failed, 11 skipped. This run used the preceding H3-H build before the recovery-error copy adjustment. The two known Settings cases reproduced the assertion expecting revision 4 and receiving 5. The additional mobile four-field Escape case failed once under concurrent load and passed on the final build in isolation. The trace shows the fill-to-Escape commands spanning the title debounce window. This case remains timing-sensitive and the original assertions were kept. |
| WebKit mobile                                                                    | Both H3-H cases timed out during TaskForm setup, one awaiting completed task creation and one filling the Arabic date input. Neither reached property recovery. The H3-G comparison also timed out, at a later Title recovery step. This establishes uneven WebKit coverage, with the exact causes of the two H3-H setup failures unresolved.                                                                                                                                                        |
| Firefox                                                                          | Outside this Chromium and WebKit verification.                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

The isolated Chromium rerun used:

```powershell
npm.cmd run e2e -- --project chromium-mobile --workers=1 --output=test-results/h3h-queue-retry --grep 'four-field queue' task-title.spec.ts
```

[Focused Chromium results](../test-results/h3h-final.json) · [Broader Chromium results](../test-results/h3h-regression.json) · [Known Settings assertion](../e2e/foundation.spec.ts#L118)

### Bundle

The H3-G comparison build contained 369,673 bytes of initial JavaScript, 29,799 bytes of initial CSS, and 52,196 bytes in the lazy Task Details chunk. The H3-H production build contains 369,694 bytes of initial JavaScript and 29,799 bytes of initial CSS, for **399,493 bytes (399.49 kB)**. That leaves **507 bytes** below the unchanged 400 kB warning threshold. The lazy Task Details chunk is 56,318 bytes. The shared recovery code, validators, and localized property feedback load with Task Details. The initial bundle carries only the small shared repository connector and namespace hook.

Production IndexedDB remains v5. Verification used disposable storage and localhost test origins. No real user storage was accessed, and no production migration, Protected Replace, Merge, dependency change, deployment, or Penpot edit occurred.
