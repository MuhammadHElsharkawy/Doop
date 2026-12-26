# Doop H3-A TaskForm and Task Details foundation

H3-A delivers the shared v5 TaskForm and the addressable `/tasks/:taskId` Details foundation. Creation saves explicitly. Details shows the persisted record and derived Focus count. The existing list Edit action remains the supported explicit-save editor.

## A. Changes implemented

| Location                                                                             | Change                                                                                                                                                                                                                                                                                                |
| ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/app/app.routes.ts`                                                              | Adds a lazy Task Details child route under Tasks. Direct links resolve without creating a new top-level destination.                                                                                                                                                                                  |
| `src/app/features/tasks/pages/tasks-page.component.*` and `ui/task-list.component.*` | Makes management task titles keyboard-operable links. Keeps the same list mounted, remembers the initiating link and scroll position, and preserves the existing filter and sort state.                                                                                                               |
| `src/app/features/tasks/pages/task-details.component.*`                              | Uses a native 512 px inline-end modal drawer at desktop widths and a named full-page section on mobile. Shared Details content covers loading, retry, missing or deleted records, and compact readonly property rows. Browser history, Escape and the explicit Back or Close action follow the route. |
| `src/app/features/tasks/ui/task-form.component.*`                                    | Keeps the same shared creation form for Tasks and Overview. Due date comes before priority and the two fit side by side from 368 px upward, with single-column reflow on narrower viewports.                                                                                                          |
| `src/app/features/focus/pages/focus-page.component.ts`                               | Reads the requested task from the Details link and preselects a still-eligible task in the existing Focus selector. The timer requires explicit Start.                                                                                                                                                |
| `e2e/tasks-foundation.spec.ts`, `e2e/tasks.spec.ts`, `e2e/focus-m7.spec.ts`          | Covers input retention, single-flight creation, Details navigation, accessibility, scroll, preselection, and visual variants. Existing session-target coverage now sets expected sessions in the explicit Edit dialog.                                                                                |

The Details heading receives focus on open. The native desktop modal handles keyboard containment. The list link regains focus after close when present, with the list section as fallback for direct links or disappearing rows. Dates and numbers use the active locale, and task titles use bidirectional isolation. The Details route keeps loading and missing states distinct and uses the Tasks retry path on storage errors. [Interaction contracts](DOOP_INTERACTION_CONTRACTS.md#tasks) · [Reliability and accessibility](DOOP_RELIABILITY_ACCESSIBILITY.md) · [ARIA in HTML element semantics](https://www.w3.org/TR/html-aria/#docconformance)

## B. Design alignment

Compared the running application with the Phase 3 screen inventory, the measured 512 px drawer and mobile inset guidance in the design-system handoff, and the interaction contracts. The live Penpot comparison was blocked. Penpot MCP had no connected session, the authorized working-page URL could not be read through web access, and no desktop browser control host was available. The screenshots and measurements below establish application behavior against the documented specifications. Visual parity with the native Penpot boards remains unverified. Penpot was left untouched. [Authoritative working page](https://design.penpot.app/?screen=workspace&team-id=e7ca6b81-c0d3-8029-8009-0189f1b461d0&file-id=e7ca6b81-c0d3-8029-8009-018aa9a1ca3f&page-id=2017b2fc-47f0-8021-8009-0cfcb6c85ffc) · [Design inventory](DOOP_DESIGN_INVENTORY.md#phase-3-screen-inventory) · [Final design system](DOOP_DESIGN_SYSTEM_FINAL.md)

Visual checks cover the desktop form and drawer, mobile form and page, the 390 px two-column fields and 320 px reflow, English LTR, Arabic RTL, and light and dark appearance. The drawer mirrors to inline end, property rows wrap, and mobile Details keeps the existing shell and navigation. Mobile creation uses the existing full-height sheet. Both surfaces inherit the Emerald/Neutral Charcoal tokens and H1 typography. The read-only Details rows omit pencils, editing feedback and autosave recovery states. The form uses the native date control. Manual screen-reader and physical-device review remain outstanding.

Representative captures from the final build. [Desktop creation](../test-results/h3a-final/tasks-foundation-visual-Tasks-foundation-en-light-1280-chromium-desktop/create-task.png) · [Arabic desktop drawer](../test-results/h3a-final/tasks-foundation-visual-Tasks-foundation-ar-dark-1280-chromium-desktop/task-details.png) · [Arabic 390 px creation](../test-results/h3a-final/tasks-foundation-visual-Tasks-foundation-ar-light-390-chromium-desktop/create-task.png) · [Arabic 320 px Details](../test-results/h3a-final/tasks-foundation-visual-Tasks-foundation-ar-dark-320-chromium-desktop/task-details.png)

## C. Persistence compatibility

Before H3-A, Tasks and Overview already used the same `TaskEditorComponent` and `TaskFormComponent`. `TasksService` already read task rows, kept list preferences, and used generation-fenced v5 create, edit, completion/reopening and soft-delete operations. The v5 task model contains title, priority, due date, expected sessions, status and timestamps. It has no description or tags fields. The task record, validators, repository, backups, preferences and IndexedDB schema are unchanged. [Task model](../src/app/core/domain/workspace-records.ts) · [Task service](../src/app/features/tasks/application/tasks.service.ts) · [v5 connector](../src/app/core/database/workspace-database.ts)

Creation exposes title, optional due date and priority with its existing Medium default. Description and tags are deferred until a compatible model and persistence contract are approved. No input is offered for values the current record cannot preserve. The current H3-A creation list places expected sessions outside creation, while the earlier interaction document includes it as an optional field. This implementation follows H3-A for creation and preserves expected-session editing in the existing Edit dialog, as well as any value already stored. Explicit creation keeps the current single-flight and retry identity fences and emits success only after persistence. Details has no write path or draft lifecycle. No real workspace was opened. Protected Replace and Merge remain disabled, and production continues to open v5. [H2 cutover readiness](DOOP_H2C2I_FOCUS_PARTICIPATION_READINESS.md)

## D. Test evidence

The browser suite exercises required-title validation, preservation of due date and priority across validation, duplicate submission, persistence failure and retry, Overview/Tasks reuse, direct and missing/deleted routes, drawer and mobile semantics, Back/Forward, restored focus and scroll, and idle Focus preselection. Existing tests cover completion/reopening, deletion, Overview Undo, task/Focus attribution, and Habit creation and state transitions. The visual matrix writes app captures to the ignored Playwright results directory.

```powershell
npm.cmd run build -- --configuration production --output-path dist/doop-h3a-final-check
npm.cmd run typecheck
npm.cmd run lint
.\node_modules\.bin\prettier.cmd --check src/app/app.routes.ts src/app/features/tasks/pages/tasks-page.component.ts src/app/features/tasks/pages/tasks-page.component.html src/app/features/tasks/pages/task-details.component.ts src/app/features/tasks/pages/task-details.component.html src/app/features/tasks/pages/task-details.component.css src/app/features/tasks/ui/task-list.component.ts src/app/features/tasks/ui/task-list.component.html src/app/features/tasks/ui/task-form.component.ts src/app/features/tasks/ui/task-form.component.html src/app/features/focus/pages/focus-page.component.ts e2e/tasks-foundation.spec.ts e2e/tasks.spec.ts e2e/focus-m7.spec.ts docs/DOOP_H3A_TASKS_FOUNDATION_REPORT.md
git diff --check
$env:VITEST_MAX_WORKERS='1'
npm.cmd test -- --filter='^(?!.*(?:upgrades a v3 workspace|installs the unique index on upgrade|upgrades v2 databases|rolls back a failed migration)).*$' --exclude='**/workspace-metadata-upgrade.spec.ts'
```

```powershell
$env:PLAYWRIGHT_BROWSERS_PATH=(Resolve-Path .playwright-browsers).Path
# Immutable production builds served on isolated loopback ports.
node dist/h3a-serve.cjs dist/doop-h2c2i/browser 4271
node dist/h3a-serve.cjs dist/doop-h3a-release/browser 4272
node dist/h3a-serve.cjs dist/doop-h3a-final-check/browser 4273
```

```powershell
$env:DOOP_TEST_URL='http://127.0.0.1:4271'
$env:PLAYWRIGHT_JSON_OUTPUT_NAME=Join-Path (Resolve-Path test-results).Path 'h3a-baseline.json'
npm.cmd run e2e -- --project chromium-desktop --project chromium-mobile --workers=1 --output=test-results/h3a-baseline --reporter=list,json foundation.spec.ts focus-m7.spec.ts --grep 'renders only Emerald|ambient playback'
$env:DOOP_TEST_URL='http://127.0.0.1:4272'
$env:PLAYWRIGHT_JSON_OUTPUT_NAME=Join-Path (Resolve-Path test-results).Path 'h3a-release.json'
npm.cmd run e2e -- --project chromium-desktop --project chromium-mobile --workers=2 --output=test-results/h3a-release --reporter=list,json tasks-foundation.spec.ts tasks.spec.ts overview.spec.ts focus-m7.spec.ts habits.spec.ts foundation.spec.ts
$env:DOOP_TEST_URL='http://127.0.0.1:4273'
$env:PLAYWRIGHT_JSON_OUTPUT_NAME=Join-Path (Resolve-Path test-results).Path 'h3a-final.json'
npm.cmd run e2e -- --project chromium-desktop --project chromium-mobile --workers=2 --output=test-results/h3a-final --reporter=list,json tasks-foundation.spec.ts tasks.spec.ts overview.spec.ts focus-m7.spec.ts habits.spec.ts foundation.spec.ts
```

```powershell
$env:DOOP_TEST_URL='http://127.0.0.1:4273'
$env:PLAYWRIGHT_BROWSERS_PATH=(Resolve-Path .playwright-browsers).Path
npm.cmd run e2e -- --project chromium-desktop --project chromium-mobile --workers=1 --output=test-results/h3a-scroll --grep 'scrolled list' tasks-foundation.spec.ts
```

Production build, TypeScript, lint, changed-file formatting and `git diff --check` passed. The initial bundle is **398.75 kB**, below the unchanged 400 kB warning budget and up from 398.42 kB in H2-C.2I. Vitest passed **130 tests across 14 files**. The four filtered cases and nine excluded by file remain **13 outstanding legacy migration cases**.

The final Chromium run reported **51 passed, two baseline failures and five skips**. Desktop had 28 passes and one baseline failure. Mobile had 23 passes and one baseline failure. The five visual cases set their own viewports and ran once in the desktop Chromium context, so the duplicate mobile executions were skipped. The independent scroll follow-up passed in both Chromium projects. An earlier watch-server run had an ambient playback assertion fail in mobile Chromium. The retained H2-C.2I build and both final Chromium runs of that scenario passed, so it was not reproducible on the fixed artifacts.

## E. Remaining Tasks work

- Compact property editing, debounced autosave, write conflict reconciliation, recovery and save-before-close are deferred. The list's existing explicit editor remains available.
- Description, tags, persistent drafts, completion events and manual ordering require approved persistence contracts. Preserve v5 compatibility before broadening the draft or record schema.
- Task-to-Focus starts with idle preselection. Reassigning a running timer, queuing the task through an active break, and Focus-history migrations remain deferred. Current Focus and completion history semantics remain in place.

## F. Known issues

The existing settings/legacy palette test expects workspace revision `4` and reads `5` after the settings commit. The same failure reproduced on desktop and mobile against the retained H2-C.2I production build, so it is tracked as baseline. The test and production persistence behavior were left intact. Physical-device, Firefox/WebKit and live Penpot parity remain outside the verified H3-A browser evidence unless noted in the results. H2 release blockers for v6 and recovery remain outstanding. [Open issues](DOOP_OPEN_ISSUES.md) · [H2 readiness matrix](DOOP_H2C2I_FOCUS_PARTICIPATION_READINESS.md)

## G. H3-B recommendation

After approval, implement a single compact due-date editing interaction on the existing Details route. Reuse the v5 task edit transaction and generation fence, with a field-level comparison against the committed row so unrelated updates cannot be overwritten. Preserve the in-memory edit after failure and distinguish saving, committed and conflicting states. Define how navigation waits for or cancels that pending edit before extending the pattern to other properties. The slice requires no persistent drafts, broader task schema or history migration. H3-B was not started. [Roadmap](DOOP_IMPLEMENTATION_ROADMAP.md#h3--tasks-and-shared-creation)
