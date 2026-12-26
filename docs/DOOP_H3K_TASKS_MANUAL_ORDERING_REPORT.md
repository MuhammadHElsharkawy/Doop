# Doop H3-K — Tasks Manual Ordering and Conditional Acceptance

## Release decision

**Manual ordering remains gated.** IndexedDB v5 can hold a separately validated ordering record and reject stale moves using Doop's existing transaction wrapper. The supported v1/v2 backup contract cannot preserve that record. Launching Manual would allow a successful backup and restore to lose saved order. The prototype and preview are reachable only from test code. Production Tasks retains the four automatic sorts.

The current writer exports v2 and reads the canonical workspace metadata row for its settings. It excludes arbitrary metadata keys. The strict v2 object validator rejects an added taskOrder field. The decoder identifies an envelope with version 3 as unsupported. Packing ordering into Task timestamps, IDs, other fields, or task array sequence would silently change existing meaning. In particular, the existing replacement rewrites keyed Task records and retains no JSON array positions. The disposable round-trip test uses the current writer, reader and replacement routine to demonstrate the difference. [Backup codec](../src/app/core/persistence/backup.ts) · [Exact-shape validator](../src/app/core/persistence/record-validation.ts) · [Snapshot and replacement](../src/app/core/persistence/workspace.repository.ts)

## Verified prototype

[Storage prototype](../e2e/manual-ordering/prototype.ts) accepts only disposable database names with the H3-K prefix. It uses the production WorkspaceDatabase transaction wrapper, v5 schema, Task validators, and the existing Due Date selector for the first ordering baseline. No production route, service, repository, database version, backup codec, reset or design file was changed.

- One version-1 order row at order:tasks holds the local generation, a monotonic revision and Pending and Completed ID arrays. An absent row yields the deterministic automatic preview. A malformed, duplicate or stale-generation record fails closed.
- A move compares the captured generation with the workspace fence. Inside that transaction it checks the expected order revision, current visible groups, row membership, and adjacent live destination. Both direction endpoints and foreign-group IDs are rejected. An accepted move changes order metadata while preserving task fields.
- The synthetic lifecycle fixture writes the Task and order revision together. After initialization it appends a creation to Pending or appends a status transition to its destination group while retaining other positions. A tombstone hides a task from active ordering and preserves an Undo slot. Ordinary field changes preserve the order revision. Injected quota failure rolls back Task and order together.
- Two compatible writers holding one same-generation baseline cannot both commit. The stale writer receives a conflict and must obtain a fresh baseline. The prototype rejects observable membership drift caused by an older writer. Approved reconciliation and legacy-client exclusion are follow-up work. It does not bind a prior binary that never checks the order revision.
- The disposable browser preview exercises native Move buttons, Manual/Automatic switching, the restriction while a search is active, keyboard focus on the moved row and a localized committed-position announcement. It verifies reload persistence at 320 px Arabic Dark and 390 px English Light. Full production Angular wiring, restrictive status filters, grouped focus and physical-device/assistive-technology acceptance are unverified in this milestone. The production list, Overview ranking, task autosave, edits, Undo and navigation continue to follow their existing paths.

## Required approval before activation

1. **Backup compatibility.** Approve and implement a versioned format with explicit Pending and Completed ordering arrays or explicit absence. Preserve v1/v2 decoding and the existing structural and byte limits. Read tasks and their order in one snapshot, validate unique IDs and status references, and restore the order and local generation atomically. Old readers must reject the new format. Old writers can still export a legacy file that omits order, so rollout policy must explicitly cover that limitation.
2. **Reset and atomic lifecycle integration.** Current Clear All Data advances the generation and removes Task draft metadata. It does not physically remove the experimental order key. The test demonstrates that a cached move from before Clear is rejected and the old order row cannot be loaded. Before activation, clear or restore the order key in the same approved reset transaction and wire creation, completion, reopening, deletion and Undo through the same authoritative Task/order settlement. Keep Protected Replace and Merge gated.
3. **Production UI and evidence.** Wire Manual, the full-group rule, disabled positions, localized refresh/review on conflict, accessible announcements, and focus restoration into the actual Tasks component after approval of the ordering entry point. Keep reorder disabled under search and restrictive filters such as Overdue. All and a complete Pending or Completed group leave its canonical neighbors visible. Do not let an automatic sort change committed manual order or let a manual move change Overview ranking. Confirm live design and manual accessibility against the authoritative handoff. [H3-J ordering contract](DOOP_H3J_TASKS_ACCEPTANCE_GAPS_REPORT.md#c-proposed-manual-ordering-contract) · [Open issues](DOOP_OPEN_ISSUES.md)

## Verification

Production artifacts used disposable loopback origins and fresh browser contexts. The test-only preview supplies a separate intercepted HTML fixture and its own prefixed IndexedDB databases. Unit tests use fake-indexeddb. The production bundle has no prototype entry or user-accessible switch.

```powershell
npm.cmd run build -- --configuration production --output-path dist/doop-h3k --stats-json
npm.cmd run typecheck
npm.cmd run lint
npx.cmd prettier --check docs/DOOP_H3K_TASKS_MANUAL_ORDERING_REPORT.md e2e/manual-ordering/prototype.ts e2e/manual-ordering.spec.ts e2e/tasks-workflow.spec.ts src/app/core/persistence/manual-ordering.prototype.spec.ts
$env:VITEST_MAX_WORKERS='1'
npm.cmd test -- --filter='^(?!.*(?:upgrades a v3 workspace|installs the unique index on upgrade|upgrades v2 databases|rolls back a failed migration)).*$' --exclude='**/workspace-metadata-upgrade.spec.ts'
git diff --check
```

Browser commands used DOOP_TEST_URL=http://127.0.0.1:4340, the installed .playwright-browsers and DOOP_RELEASE_BROWSERS=1.

```powershell
node dist/h3a-serve.cjs dist/doop-h3k/browser 4340
npm.cmd run e2e -- --project chromium-mobile --project webkit-mobile --workers=2 --timeout=60000 --output=test-results/h3k-preview --reporter=list,json manual-ordering.spec.ts
npm.cmd run e2e -- --project chromium-desktop --project chromium-mobile --workers=4 --output=test-results/h3k-regression --reporter=list,json tasks-workflow.spec.ts task-property-drafts.spec.ts task-title-drafts.spec.ts task-title.spec.ts task-expected-sessions.spec.ts task-priority.spec.ts task-due-date.spec.ts tasks-foundation.spec.ts tasks.spec.ts overview.spec.ts focus-m7.spec.ts habits.spec.ts foundation.spec.ts
npm.cmd run e2e -- --project chromium-mobile --workers=1 --output=test-results/h3k-release-gate --reporter=list,json tasks-workflow.spec.ts settings-data.spec.ts --grep 'manual order stays unavailable|failed Clear receipt'

node dist/h3a-serve.cjs dist/doop-h3k/browser 4341
npm.cmd run e2e -- --project chromium-mobile --project webkit-mobile --workers=2 --timeout=60000 --output=test-results/h3k-preview-reviewed --reporter=list,json manual-ordering.spec.ts

node dist/h3a-serve.cjs dist/doop-h3k/browser 4342
npm.cmd run e2e -- --project chromium-desktop --project chromium-mobile --workers=2 --repeat-each=3 --output=test-results/h3k-navigation-reviewed --reporter=list,json tasks-workflow.spec.ts --grep 'search composes'
```

| Check                             | Result                                                                                                                                                                                                                                                                        |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Production build                  | Passed. The prototype is absent from the production artifact.                                                                                                                                                                                                                 |
| Vitest                            | 148 passed in 16 files. Six new cases cover group behavior, competing writers, atomic rollback, corrupt/drifted data, the real v2 backup round trip, and Clear generation fencing. The established 13 legacy migration cases remain excluded, four by title and nine by file. |
| Isolated browser preview          | Six passed, three per engine. Both Chromium and WebKit verified the two keyboard/reload layouts and the real two-tab conflict.                                                                                                                                                |
| Broader Chromium                  | 177 passed, one failed, 12 skipped. The desktop search/group test attempted Back immediately after clicking the Details link and failed to find the originating link. The production build is unchanged.                                                                      |
| Focused production gate and Clear | Two passed. The Manual option is absent and Clear failure rollback and confirmation pass.                                                                                                                                                                                     |
| Navigation rerun                  | Six passed, three each on desktop and mobile. The test now checks that Details is visible before using Back. It retains the original focus, search, group and Undo assertions.                                                                                                |

[Chromium regression results](../test-results/h3k-regression.json) · [Browser prototype results](../test-results/h3k-preview-reviewed.json) · [Production gate results](../test-results/h3k-release-gate.json) · [Navigation rerun](../test-results/h3k-navigation-reviewed.json)

The 400 kB warning budget is unchanged. The production initial bundle is **395,488 bytes (395.49 kB)**. Both the initial JavaScript and CSS have the same hashes as the H3-J acceptance build.

## Conditional acceptance and H4 readiness

The existing v5 Tasks workflows remain eligible for conditional acceptance. Full acceptance awaits portable manual ordering, outstanding Description, Tags and task-history work, authoritative design verification and manual accessibility checks. These gaps need product approval to defer, and manual ordering has no technical dependency with starting independent Habits work. H4 remains pending owner approval.
