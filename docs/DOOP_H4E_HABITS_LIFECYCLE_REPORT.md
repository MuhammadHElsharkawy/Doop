# Doop H4-E Binary Habit Lifecycle and Schedule Management

## A. Feature inventory

| Capability                                  | Starting point                                                                                               | H4-E outcome                                                                                                                                |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Habit name and description                  | Editable through the shared form in Manage and Details.                                                      | Reused. An older editor cannot overwrite a later committed schedule or lifecycle change.                                                    |
| Habit icon                                  | A generic icon is shown. v5 Habit has no icon field.                                                         | Custom icon selection stays deferred. The published strict v2 record shape provides no lossless icon field.                                 |
| Daily and weekday schedules                 | The shared editor applies edits from today or the future tracking start, and stores dated schedule versions. | Reused and strengthened against same-revision races. The historical prefix and raw completion records are preserved.                        |
| Archive and Restore                         | Available in Manage. The repository persists active and inactive civil-date intervals.                       | Available in Details and Manage, with committed feedback and stale revision checks.                                                         |
| Soft delete and Undo                        | Manage already asked for confirmation and retained history. The approved immediate Undo was missing.         | Both surfaces use confirmation and expose immediate Undo after commit. The exact tombstone can be reversed once in the original generation. |
| Historical correction, calendar and streaks | Existing occurrence transaction and H4-B calendar and stats.                                                 | Reused. Archived intervals remain excluded, and eligible pre-archive dates remain correctable.                                              |
| Clear Completion History                    | No safe entry point or history epoch.                                                                        | Blocked. See section C.                                                                                                                     |
| Cross-tab updates                           | Habits broadcasts changes and refreshes on visibility. Progress subscribes to invalidation.                  | Reused. Lifecycle changes and Undo use the same notifications after commit. The database fence and record revisions enforce writes.         |

## B. Changes implemented

Manage and Habit Details share the lifecycle actions component. Both preserve the same archive, restore and delete copy and feedback. Detail links stay addressable for archived habits. A deleted or unavailable habit shows the existing unavailable state. If the user deleted it in Details, Undo remains available on that page. In Manage, the list row stays hidden until Undo commits. Undo preserves the previous active or archived status and all stored schedules and completions. The confirmation focuses Cancel. Closing it restores the initiating control when available, otherwise the page heading or Manage section. Live success and error roles follow the committed outcome.

Implementation touches the Habits page and Details templates and controllers, the shared habit lifecycle component, the existing habit messages, HabitsService, and the habit record mutations in WorkspaceRepository. The behavior is covered by habit-workflow.spec.ts and habit-details.spec.ts.

The shared form still handles existing daily or selected-weekday schedules and receives a durable revision from the habit record. Existing title, description and schedule semantics remain in place. The implementation uses the documented Phase 3 lifecycle and detail contracts. The Penpot connector returned no session, so live visual parity remains open. [Interaction contracts](DOOP_INTERACTION_CONTRACTS.md#habits) · [Reliability and accessibility](DOOP_RELIABILITY_ACCESSIBILITY.md) · [Design inventory](DOOP_DESIGN_INVENTORY.md).

## C. Historical integrity

An edit closes the effective earlier schedule at today and preserves its previous dates. Repeated edits effective today can supersede today's version. Completed records retain their original civil date, ID and name snapshot. A same-day edit can make a recorded occurrence ineligible while preserving it as retained evidence. Current calculations use the schedule effective for each date and never fill an unknown interval from today's schedule. Archive opens a recorded inactive interval and Restore closes it. Inactive dates are excluded from misses and form an active-period streak boundary. Delete retains its timestamp and local-date boundary for existing Progress calculations. Undo removes the tombstone fields without re-creating a habit or copying progress.

**Clear Completion History remains gated.** A correct action would atomically remove the habit's completion rows, set a new tracking-start boundary, reconcile its effective schedules and archive intervals, and notify all tracking and reporting views after commit. It must require explicit irreversible confirmation. v5 can store a new start date and an empty set of completions, but it cannot identify a durable per-habit clear operation or distinguish a deliberately cleared historical occurrence from an older valid occurrence after a replay. An in-flight write for the same local date can outlive a physical removal where the effective schedule remains the same. A full-workspace generation bump could invalidate current clients at broad scope, but it would neither fence older writers nor encode the per-habit cutoff in backups. A safe feature needs an approved, portable history epoch or clear marker, and all affected writer and recovery paths must enforce it. No destructive control was added.

## D. Backup compatibility

Unit coverage uses the production v2 exporter and decoder, then restores into a separately named fake IndexedDB workspace. For each committed versioned schedule edit, archive, restore, soft delete and Undo, the test compares the restored snapshot to the source snapshot and compares the original completion records. It also checks the schedule boundaries and archive interval in restored data. No schema, store, field, codec version, application restore gate or export limit was changed. The transient Undo token is an in-memory interaction. The stored tombstone and history are independently portable.

## E. Concurrency and recovery

Each supported write runs inside the existing v5 generation fence. Schedule edits and lifecycle actions check the observed record revision. Existing updatedAt timestamps now advance monotonically for these mutations, including equal clock readings. Delete checks the exact observed live record and returns the committed tombstone. Undo compares identity, revision, both deletion markers and the originating generation before restoring. A stale or repeated Undo cannot clear a later tombstone. Completion writes recheck the authoritative habit and effective schedule and stale Undo still compares the completion ID. Archive and completion transactions serialize on the habits store. Commit results precede broadcast invalidation. The confirmation remains open with an error after a rejected delete.

The current-client fence has the documented v5 older-client limitation. Historical unfenced builds and unverified old-data recovery remain governed by H2. Production still opens v5. No real user workspace, migration or backup was used.

## F. Verification

| Check                                                 | Recorded result                                                                                                                                                                                                                                                                          |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Production build                                      | Passed. Initial output **398,438 bytes (398.44 kB)**, up 1,024 bytes from H4-D and 1,562 bytes below the 400 kB warning budget. The lifecycle component is loaded with Habits routes. The service, repository and reused localization account for the small initial change.              |
| TypeScript, lint, changed-file formatting, whitespace | Passed.                                                                                                                                                                                                                                                                                  |
| Unit and integration                                  | **167 passed across 18 files**. Four filtered cases were reported skipped. Nine further cases are in the excluded metadata-upgrade file, for **13** outstanding legacy migration cases.                                                                                                  |
| Broader Chromium                                      | **85 passed, nine skipped, zero failed** on desktop and mobile. Includes Habits, Overview, Progress DST, Tasks and draft recovery, Focus and foundation regressions.                                                                                                                     |
| WebKit scenario suite                                 | **17 passed, zero failed** across Habit Details, calendar and existing binary Habits.                                                                                                                                                                                                    |
| Focused lifecycle and layouts                         | **13 passed, two skipped, zero failed** on Chromium desktop/mobile and WebKit mobile. Includes the injected one-shot quota failure and retry. The skips are desktop instances of mobile layout cases.                                                                                    |
| Repeat of former navigation failure                   | **Three mobile Chromium reruns passed.** The prior failed trace captured /habits before Angular completed the Details navigation, then reopened that list URL after deletion. The test now verifies the Details URL before capture and retains the original unavailable-habit assertion. |
| Settings data safety                                  | **Four mobile Chromium passes** covering export/validation, peer preference export, Clear All Data rollback, and Clear receipt reconciliation.                                                                                                                                           |

The keyboard and layout cases cover desktop, Arabic Dark at 320 px, and English Light at 390 px. The tests verify visible and usable action controls, calendar direction, cancellation and focus, and successful retry after an injected write failure. Live screen-reader output and physical-device interaction remain outside these checks. All browser writes used fresh Playwright contexts on dedicated loopback ports. The v2 round trips and workspace generation tests used fake IndexedDB and synthetic, separately named databases.

Exact commands:

```powershell
npm.cmd run build -- --configuration production --output-path dist/doop-h4e --stats-json
npm.cmd run typecheck
npm.cmd run lint
npx.cmd prettier --check 'src/app/features/habits/ui/habit-lifecycle.component.*' src/app/features/habits/application/habits.service.ts 'src/app/features/habits/pages/habits-page.component.*' 'src/app/features/habits/pages/habit-details.component.*' src/app/core/persistence/workspace.repository.ts src/app/core/persistence/habit-workflow.spec.ts src/app/core/localization/habit-messages.ts e2e/habit-details.spec.ts docs/DOOP_H4E_HABITS_LIFECYCLE_REPORT.md
git diff --check
$env:VITEST_MAX_WORKERS='1'
npm.cmd test -- --filter='^(?!.*(?:upgrades a v3 workspace|installs the unique index on upgrade|upgrades v2 databases|rolls back a failed migration)).*$' --exclude='**/workspace-metadata-upgrade.spec.ts'
```

For browser runs, node dist/h3a-serve.cjs served dist/doop-h4e/browser at the port listed. DOOP_TEST_URL pointed to its loopback origin. PLAYWRIGHT_BROWSERS_PATH pointed to .playwright-browsers, and DOOP_RELEASE_BROWSERS was 1.

```powershell
# 4390
npm.cmd run e2e -- --project chromium-desktop --project chromium-mobile --workers=3 habit-details.spec.ts habits-calendar.spec.ts habits.spec.ts progress.spec.ts tasks-workflow.spec.ts overview.spec.ts focus-m7.spec.ts foundation.spec.ts --output=test-results/h4e-chromium --reporter=list,json
# 4391
npm.cmd run e2e -- --project webkit-mobile --workers=1 --timeout=90000 habit-details.spec.ts habits.spec.ts habits-calendar.spec.ts --output=test-results/h4e-webkit --reporter=list,json
# 4392
npm.cmd run e2e -- --project chromium-desktop --project chromium-mobile --project webkit-mobile --workers=2 --timeout=90000 habit-details.spec.ts --grep 'Details lifecycle|failed delete|Habit Details fits|closes Details' --output=test-results/h4e-lifecycle --reporter=list,json
# 4393
npm.cmd run e2e -- --project chromium-mobile --workers=1 settings-data.spec.ts --grep 'failed Clear receipt|checks a committed Clear receipt|downloads a versioned backup|exports the committed preference' --output=test-results/h4e-data-safety --reporter=list,json
# 4394
npm.cmd run e2e -- --project chromium-mobile --workers=1 --repeat-each=3 habit-details.spec.ts --grep 'closes Details for a deleted habit' --output=test-results/h4e-navigation --reporter=list,json
```

## G. Remaining Habits work

Clear Completion History, durable custom icons, and Manage ordering require portable representation and approval. Measurable and flexible-weekly habits are still blocked by their own persistence, backup and old-client cutover requirements. Live Phase 3 matching, real-device testing and full assistive technology verification remain outstanding.

## H. Next recommendation

Binary Habits is a candidate for conditional acceptance once this evidence and the retained limitations are reviewed. The approved next major product milestone may begin after product-owner acceptance, subject to its own Focus, reporting and persistence dependencies. Keep the blocked Habits features and H2 release gates on the roadmap.
