# Doop H3-J — Tasks Acceptance Gaps and Manual Ordering Contract

## A. Mobile row actions

The Tasks list keeps the title as the separate Details link and keeps Complete/Reopen directly available. Below the 48 rem layout breakpoint, Edit and Delete move into a quiet, borderless More disclosure. The row uses the same action handlers as desktop. Mobile selection closes More before opening the shared editor or deletion confirmation. Closing a dialog returns to More on mobile and the original action on desktop. The delete confirmation still defaults to Cancel, and completion/deletion Undo continue to use the existing commit feedback.

The More panel flips above the trigger when the lower position would overlap the fixed dock. The panel uses the project's existing browser Popover API pattern with native buttons and a group label. Tab follows the disclosure's button order. Escape closes the disclosure and returns focus to its trigger. Dismissal through pointer interaction or by leaving the group preserves ordinary page navigation. Browsers without Popover support retain direct Edit and Delete controls. The More control and title link have 44 px minimum mobile target height, and the existing task action sizing applies to both primary and disclosed buttons.

Compared against the Task More, task-row completion, destructive confirmation and responsive touch-target requirements in the approved handoff. The Penpot connector had no connected session. Live board comparison and final pixel parity remain open. [Final design system](DOOP_DESIGN_SYSTEM_FINAL.md) · [Phase 3 inventory](DOOP_DESIGN_INVENTORY.md) · [Row template](../src/app/features/tasks/ui/task-list.component.html) · [Layout, positioning and focus](../src/app/features/tasks/ui/task-list.component.ts)

## B. Bundle analysis

The H3-I initial output was 400,584 bytes, 584 above the unchanged 400,000-byte warning threshold. Its esbuild output identified src/app/core/localization/task-messages.ts as an input to the main chunk because the root localization service imported the dictionary for lazy routes. H3-J scopes the same messages to Tasks and Overview consumers. The translation keys, reactive locale state and core shell text remain in their established contracts. The intermediate dictionary-only build measured 395.49 kB initial, without changing any configured budget. The final build totals **395,488 bytes (395.49 kB)**, with 365,689 bytes of initial JavaScript and 29,799 bytes of initial CSS. That removes **5,096 initial bytes** from H3-I and leaves **4,512 bytes** of headroom. The output manifest places task messages in a 5,265-byte lazy chunk and lists no task-message input in main. The repository service, task writes and backup code were left intact.

## C. Proposed manual ordering contract

### Storage and authority

The existing Task record has no order field. The creation, update and completion timestamps and IDs already carry audit, sort and relationship semantics. Preserve them. Local storage remains suitable for a view-mode preference and cannot provide atomic comparison against an IndexedDB generation or task membership.

**v5 can store order without a database-version or object-store upgrade.** Subject to approval, give the existing key-path metadata store a separately validated row keyed by `order:tasks` with record kind `task-order`, record version 1, the local workspace generation, an independent monotonic order revision, and ordered Task ID arrays for Pending and Completed. Include tombstones in their last status group's order to preserve positions for Undo without creating task fields or events. Validate exact shape, both arrays, bounded resource use, uniqueness, a single group per ID, live or tombstoned Task identity and status, and the current generation. Use the existing transaction and sidecar validation pattern, with a distinct key and lifecycle from device-only drafts.

Reading may construct a deterministic preview when the sidecar is absent. Until the first explicit move, use the approved existing Due Date order with priority and stable ties within each group. On that move, initialize both arrays from current task rows in the write transaction. Treat an invalid sidecar as an integrity error, preserve it for recovery, and block manual writes and portable export until a safe decision or validated repair. Keep automatic viewing usable where task integrity is known.

### Group membership and interaction

| Situation               | Proposed behavior for approval                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Create                  | Append to Pending after existing entries once manual order exists. The initial no-order preview uses the ordinary default comparator.                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Complete / reopen       | Remove the ID from its old group and append it to the destination group. Keep both updates atomic with the task status change. Undo completion follows the same transition rule.                                                                                                                                                                                                                                                                                                                                                                                                        |
| Soft Delete / Undo      | Hide the row and retain its slot. Deletion Undo reveals the same ID in the same slot. In a group with only hidden neighbors, placement is relative to the surviving visible members. Full workspace clearing removes the sidecar.                                                                                                                                                                                                                                                                                                                                                       |
| Move                    | A move stays within one status group. Move ahead of or after an adjacent visible live member. Remove the source ID and insert it immediately beside the target ID in the canonical array. Preserve the relative order of all other IDs, including tombstones. No write for an identical position.                                                                                                                                                                                                                                                                                       |
| Filters                 | All and the full Pending or Completed group allow moves for the complete visible group. Overdue and nonempty title search show the canonical relative order of matching rows and disable moving, with a localized explanation. Clear filters in a separate explicit action.                                                                                                                                                                                                                                                                                                             |
| Switching sorts         | The Manual option is a local view preference. Any automatic sort remains computed from task fields and leaves the manual order untouched. Returning to Manual uses the last committed order. Group collapse affects visibility only.                                                                                                                                                                                                                                                                                                                                                    |
| Refresh                 | Load and validate the matching-generation sidecar. Show the committed order and expose a storage error distinctly from a workspace that has never had a manual move.                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Keyboard, touch and RTL | Move up and Move down are named buttons with the task in the accessible name. Support keyboard and single-pointer activation independently of any optional drag interaction. Retain focus on the moved row's control or its title if the move reaches an edge. Announce the committed position and size of the live group. Use visual block order in both languages and logical inline placement for controls. Expose disabled endpoints, keep actions at least 44 px on narrow screens, and test 320/390 px with long mixed text. Canonical entry location still needs OI-14 approval. |

### Concurrent writes, recovery and older clients

Open one generation-fenced read/write transaction over tasks and metadata. Check the generation, expected order revision, the source task's current identity and status, target neighbor, and complete member set for the moved group before comparing the resulting order. Advance the order revision and save it with the mutation. Use the same atomic path and advance the order revision for creation, status moves, soft deletion, and deletion Undo once a sidecar exists, since each changes membership or visibility. Ordinary title, priority, due-date and estimate writes leave the manual order revision intact. A status move from Overview uses that same path.

After commit, refresh or broadcast an invalidation. Notifications are a convenience and cannot grant write authority. Report a stale attempt as a conflict, refresh and have the user issue a fresh move. On abort retain the committed order. On missing acknowledgement, reread the authoritative revision and order before offering retry. Do not retry a relative move automatically. Test a same-revision race with two compatible tabs and a membership change that occurs before a move begins.

Earlier v5 clients can still mutate Task rows without touching the sidecar. Before every compatible move, compare actual persisted membership and status to the sidecar in the same transaction. On drift, offer a distinct validated reconciliation that preserves the relative positions of surviving same-group IDs, uses deterministic created-time and ID ordering to append newly observed IDs or changed statuses, and requires a fresh move afterward. This works with the current view of stored membership and cannot reconstruct legacy transitions that left no evidence. Earlier writers are not fenced by this order protocol. A rollout that promises older clients can neither mutate membership outside it nor emit order-losing backups needs independently verified client exclusion or a coordinated compatibility plan, not a BroadcastChannel signal.

### Backup, replace, clear and limits

The current exact v1/v2 backup validators and snapshot include Task rows and workspace settings. They do not include arbitrary metadata records. Do not encode order in settings, task timestamps or array order. A separately approved **backup format v3** can carry an explicit taskOrder payload in the same consistent read snapshot as tasks. Store only the ordered IDs, not local generations or revisions. Require each exported ID to identify a matching-status live row or tombstone and every task to occur exactly once when an order exists. An absent order is explicit. Preserve the current byte/structure/depth protections, count order IDs against the same resource ceiling and verify codec round trips at scale. Older v2-only readers must reject the new format explicitly. New readers still accept legacy v1/v2 and clearly initialize default order if a legacy backup is restored.

Restore, when separately approved, writes the validated order with the replacement data and binds it to the new local generation in one transaction. Replacing with a supported legacy backup or clearing all data removes the previous order atomically. Any surviving old-generation sidecar is ineligible. Merge order policy needs separate product approval. Do not enable any restore behavior in H3-J.

### Acceptance tests before implementation approval

- Verify initial default order, persistence, new tasks, Complete/Reopen from both destinations, hidden tombstones, delete/Undo, and unchanged unrelated fields, Focus history and drafts.
- Verify all automatic sort switches, search/filter-preserving review, endpoint behavior, keyboard position announcements, RTL at both narrow widths, and no mutation for disallowed or identical moves.
- Test two same-generation competing moves, stale workspace generation, membership drift caused by an older-writer fixture, abort during a task/status transition, unknown commit response, reload, and metadata corruption.
- Test old backup compatibility, old reader rejections, portable v3 round trips, malformed and duplicate IDs, incorrect statuses, large valid input, export consistency during a move, reset, and rollback after transaction failure.

## D. Accessibility and visual evidence

Mobile keyboard and browser-accessible role/name tests cover discoverable Details and More, separate Complete, Edit and Delete invocation, dialog initial focus, Escape return, restoration after Details, completion announcement and Undo. Existing tests exercise label and error associations, validation, grouped search, drawer context, and draft recovery. The mobile matrix measures 44 px trigger geometry, horizontal panel fit, dock clearance, and at least 4.5:1 for Edit and Delete labels against their displayed panel background. It also checks outside dismissal, keyboard Escape, and touch emulation. Manual screenshot review covers 320/390 px Light and Dark in both languages, including long mixed and unbroken titles, wrap, mirrored placement, and visible focus. Real-device touch, screen-reader announcements and full WCAG conformance remain unverified.

[320 px Light English](../test-results/h3j-mobile-reviewed/task-mobile-actions-mobile-More-actions-320-light-en-chromium-mobile/mobile-task-actions.png) · [320 px Dark Arabic](../test-results/h3j-mobile-reviewed/task-mobile-actions-mobile-More-actions-320-dark-ar-chromium-mobile/mobile-task-actions.png) · [390 px Light Arabic](../test-results/h3j-mobile-reviewed/task-mobile-actions-mobile-More-actions-390-light-ar-chromium-mobile/mobile-task-actions.png) · [390 px Dark English](../test-results/h3j-mobile-reviewed/task-mobile-actions-mobile-More-actions-390-dark-en-chromium-mobile/mobile-task-actions.png)

## E. Regression results

All runs used synthetic tasks and disposable browser contexts on local loopback. The established Vitest filter leaves **13 legacy migration cases excluded**: four filtered by case name and nine by file. No persistent ordering, schema, restore or backup format code was implemented. IndexedDB remains v5.

```powershell
npm.cmd run build -- --configuration production --output-path dist/doop-h3j-lazy --stats-json
npm.cmd run build -- --configuration production --output-path dist/doop-h3j-final --stats-json
npm.cmd run build -- --configuration production --output-path dist/doop-h3j-acceptance --stats-json
npm.cmd run typecheck
npm.cmd run lint
$env:VITEST_MAX_WORKERS='1'
npm.cmd test -- --filter='^(?!.*(?:upgrades a v3 workspace|installs the unique index on upgrade|upgrades v2 databases|rolls back a failed migration)).*$' --exclude='**/workspace-metadata-upgrade.spec.ts'
git diff --check
```

Prettier checked all changed source, browser fixture and report files. Each browser run served the indicated production output, set DOOP_TEST_URL to that port, and set PLAYWRIGHT_BROWSERS_PATH to the installed .playwright-browsers directory. WebKit used DOOP_RELEASE_BROWSERS=1.

```powershell
node dist/h3a-serve.cjs dist/doop-h3j-final/browser 4325
npm.cmd run e2e -- --project chromium-desktop --project chromium-mobile --workers=4 --output=test-results/h3j-final-broad --reporter=list,json tasks-workflow.spec.ts task-property-drafts.spec.ts task-title-drafts.spec.ts task-title.spec.ts task-expected-sessions.spec.ts task-priority.spec.ts task-due-date.spec.ts tasks-foundation.spec.ts tasks.spec.ts overview.spec.ts focus-m7.spec.ts habits.spec.ts foundation.spec.ts
npm.cmd run e2e -- --project chromium-desktop --project chromium-mobile --workers=1 --output=test-results/h3j-final-clear --reporter=list,json --grep 'failed Clear receipt' settings-data.spec.ts

node dist/h3a-serve.cjs dist/doop-h3j-final/browser 4326
npm.cmd run e2e -- --project chromium-mobile --workers=1 --output=test-results/h3j-mobile-reviewed --reporter=list,json task-mobile-actions.spec.ts tasks.spec.ts

node dist/h3a-serve.cjs dist/doop-h3j-final/browser 4327
npm.cmd run e2e -- --project webkit-mobile --workers=1 --timeout=60000 --output=test-results/h3j-webkit-reviewed --reporter=list,json task-mobile-actions.spec.ts task-property-drafts.spec.ts --grep 'mobile More actions|Due date|Arabic recovery'

node dist/h3a-serve.cjs dist/doop-h3j-acceptance/browser 4328
npm.cmd run e2e -- --project chromium-mobile --project webkit-mobile --workers=1 --timeout=60000 --output=test-results/h3j-acceptance --reporter=list,json task-mobile-actions.spec.ts --grep 'short task title'

node dist/h3a-serve.cjs dist/doop-h3j-acceptance/browser 4332
npm.cmd run e2e -- --project chromium-mobile --project webkit-mobile --workers=2 --timeout=60000 --output=test-results/h3j-acceptance-mobile --reporter=list,json task-mobile-actions.spec.ts
```

| Run                           | Result                                                                                                                                                                                                                                                               |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Production build              | Passed at 395,488 initial bytes on the acceptance build. The final 44 px minimum width for short title links added no initial bytes.                                                                                                                                 |
| Vitest                        | 142 passed in 15 files, matching H3-I. Four legacy cases were filtered by title and nine by file.                                                                                                                                                                    |
| Broader Chromium              | 176 passed, 12 existing project-specific skips, and zero failures. Matches H3-I. Includes both Settings cases, the mobile Escape queue, Overview, grouping and search, deletion during Focus, all four autosave and draft recovery paths, and renderer-crash checks. |
| Chromium Clear All Data       | Both rollback and confirmation cases passed.                                                                                                                                                                                                                         |
| Focused Chromium mobile       | 7 passed, including the four narrow theme and locale combinations plus the existing Tasks workflow cases.                                                                                                                                                            |
| Focused WebKit mobile         | 6 passed, including the four mobile combinations and the due-date and Arabic recovery regressions.                                                                                                                                                                   |
| Final mobile acceptance build | 10 passed, with five each in Chromium and WebKit. Includes all four mobile combinations and the one-character Details link measuring at least 44 × 44 px. The separate short-title run also passed both cases.                                                       |

Earlier attempts surfaced tests that still tried to access the old inline mobile Edit and Delete controls. Updated the fixture helpers to wait for the task row and open the appropriate actions. Existing functional assertions remained. The earlier Chromium run recorded 169 passes, 7 timeouts and 12 skips, including a renderer crash timeout. All seven passed in the reviewed broader run. Two earlier WebKit runs each passed five of six and timed out at different steps. The final single-worker run allowed 60 seconds per scenario, retained the existing assertion timeouts, and passed all six.

[Broader Chromium results](../test-results/h3j-final-broad.json) · [Chromium mobile results](../test-results/h3j-mobile-reviewed.json) · [WebKit results](../test-results/h3j-webkit-reviewed.json) · [Final mobile acceptance results](../test-results/h3j-acceptance-mobile.json)

## F. Tasks acceptance matrix

| Requirement                                                                                           | Classification                                            |
| ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Mobile row actions and keyboard operation                                                             | Complete and verified in Chromium and WebKit              |
| Title and task actions at 320/390 px in Light/Dark and LTR/RTL                                        | Complete and verified in the browser matrix               |
| Completion, Undo, search, groups, navigation, drafts, Focus preservation, Settings and Clear All Data | Complete and verified in regression scope                 |
| Live Penpot parity, physical mobile and manual screen-reader verification                             | Implemented but awaiting verification                     |
| Order sidecar and compatible-client transactional workflow                                            | Ready for implementation after contract approval          |
| Portable ordering and reset/restore semantics                                                         | Blocked by backup-format and approved transaction changes |
| Ordering entry/action placement, lifecycle policy and mixed-version rollout                           | Requires product approval                                 |
| Description, Tags, and distinct completion history                                                    | Blocked by persistence dependencies                       |

## G. Recommendation

Proceed with **conditional Tasks acceptance** for the v5 workflows after owner review of the functional evidence. Manual ordering is technically feasible on v5 for participating clients but needs the above storage and compatibility contract approved before implementation. A universal older-client guarantee requires the separate rollout gate. These outstanding Tasks items do not technically block independent Habits development if the owner approves deferral. Habits work has not started.
