# Doop implementation roadmap

[Handoff index](DOOP_FINAL_DESIGN_HANDOFF.md) · [Inventory](DOOP_DESIGN_INVENTORY.md) · [Open issues](DOOP_OPEN_ISSUES.md)

This is a proposed sequence for product-owner review. Continue the existing application incrementally. The [original M0–M10 roadmap](03-IMPLEMENTATION-ROADMAP.md) and [release runbook](WEB-RELEASE.md) are historical delivery and operational references. Each new milestone needs explicit approval before work and a stop for review after verification. This document records no new test results or build execution.

## Engineering baseline

Read-only source audit on `main` at `4a167e0` (metadata v5 repair, after M10 release-readiness commit). The checked-in application is Angular 22.3 with standalone components and lazy Router views, signals/services, runtime EN/AR catalogs, Tailwind/PostCSS and app CSS, and IndexedDB via `idb`. Current app style and keyboard behavior are code evidence. Existing tests are regression starting points, with some cases intentionally asserting superseded MVP rules. A test file's presence establishes coverage intent only.

| Area | Code-confirmed implementation | Phase 3 delta and verification status |
| --- | --- | --- |
| Infrastructure and shell | **Already implemented:** five lazy routes, application shell, responsive CSS, preferences, EN/AR direction and native dialog. [Routes](../src/app/app.routes.ts) · [Shell](../src/app/app.component.ts) · [Shared dialog](../src/app/shared/ui/dialog.component.ts) · [Shell smoke test](../e2e/app.spec.ts) | **Partial:** current 48rem switch and older visual system. Single Emerald, final shell/layout, unified action menu, canonical icon states, compact details, Arabic optical scale and independent accessibility checks remain. |
| Storage | **Already implemented:** validated IndexedDB v5 workspace, transactions, metadata generation and revision, migrations from earlier versions, failure feedback, preference/replacement invalidation and guarded Focus transitions. [Database](../src/app/core/database/workspace-database.ts) · [Repository](../src/app/core/persistence/workspace.repository.ts) · [Integrity spec](../src/app/core/persistence/workspace-integrity.spec.ts) · [Metadata upgrade spec](../src/app/core/persistence/workspace-metadata-upgrade.spec.ts) | **Partial:** full Protected Recovery, conflict review per entity, persistent drafts, operation-specific unknown-outcome reconciliation, backup snapshot proof across all mutations and new schema contracts. Runtime guarantees were not exercised in this handoff. |
| Overview | **Already implemented:** daily snapshot, shared task and habit forms, completion/Undo and introductory goal rendering. [Overview](../src/app/features/overview/overview-page.component.ts) · [Overview tests](../e2e/overview.spec.ts) | **Partial:** current selector caps at five and excludes future due dates. Port all-pending and eligible habit rows, single mobile scroller, updated palette/shell and focused-time goal. |
| Tasks | **Already implemented:** creation/edit dialog, search/list filters, four sort choices, completion/reopen, soft delete and linked counts. [Tasks service](../src/app/features/tasks/application/tasks.service.ts) · [TaskForm](../src/app/features/tasks/ui/task-form.component.ts) · [Task tests](../e2e/tasks.spec.ts) | **Partial:** current editing uses explicit form and record has a single current completion timestamp. **Not implemented in inspected path:** final details drawer/page and autosave, immutable event history, field-level draft recovery/remote conflicts, final action affordances and T6/T7 manual ordering. |
| Habits | **Already implemented:** day/weekday scheduling, versioned schedule ownership, unique binary occurrences, archive/restore/delete, persisted historic metadata. [Habit rules](../src/app/features/habits/domain/habit-rules.ts) · [Habits service](../src/app/features/habits/application/habits.service.ts) · [Habit workflow tests](../src/app/core/persistence/habit-workflow.spec.ts) · [Habit E2E](../e2e/habits.spec.ts) | **Partial:** binary model is reusable. **Not implemented in inspected model:** measurable quantity and flexible weekly targets, arbitrary eligible historical corrections, icon/manual ordering state, final connected calendar and verified history-clear flow. Streak edge acceptance needs OI-09. |
| Focus | **Already implemented:** Pomodoro/Stopwatch, break state machine, active checkpoint and cycle CAS, history and deletion, task selection, local audio and settings. [Timer rules](../src/app/features/focus/domain/focus-timer.ts) · [Timer service](../src/app/features/focus/application/focus-timer.service.ts) · [Timer recovery E2E](../e2e/focus-reliability.spec.ts) · [Focus storage E2E](../e2e/focus-storage.spec.ts) | **Partial:** legacy Partial/outcome, Stopwatch minimum and daily session goal differ from approved rule. Approved paused extensions and total eight-hour cap, independent Focus/Break cues, and soft-delete/Undo need alignment. Final ownership/recovery presentation, verified timing segments, current/queued task reassignment and observed day allocation require alignment. Real device interruption/notification behavior is **unable to verify** from static evidence. |
| Progress | **Already implemented:** period selector and custom validation, task/habit/focus aggregates, chart/list representation and date pagination. [Progress report](../src/app/features/progress/domain/progress-report.ts) · [Progress page](../src/app/features/progress/pages/progress-page.component.html) · [Report unit tests](../src/app/features/progress/domain/progress-report.spec.ts) · [Progress E2E](../e2e/progress.spec.ts) | **Partial:** current rolls week and also provides rolling month, sums commitments, filters focus by completion date and excludes Partial. Final period comparisons, equal habit means, goal history, per-day verified duration and accessible structured equivalent require change. |
| Settings and data | **Already implemented:** appearance/palette and locale maintenance, focus and audio fields, versioned JSON export and validation, atomic Replace/Clear and associated states. [Preferences](../src/app/core/preferences/preferences.service.ts) · [Data UI](../src/app/features/settings/data-management.component.ts) · [Backup codec](../src/app/core/persistence/backup.ts) · [Settings E2E](../e2e/settings-data.spec.ts) | **Partial:** legacy six themes, constrained weekday setting, download initiated and Replace-only. **Not implemented in inspected path:** verified safety-export gate, atomic Merge with review, exact typed DELETE in legacy clear flow, final About and protected workflows, plus the Phase 1 preferences-preserving data clear. Backup portability is the recorded public-launch blocker. |

“Not implemented” describes the audited paths/model. Browser/device functionality, production deployment, live accessibility and commit behavior were **unable to verify** through this read-only task. The repository already contains Vitest, fake IndexedDB fixtures and Playwright desktop/narrow Chromium projects. A deploy or a migration was not performed.

## Proposed milestone sequence

### H1 · Foundation and baseline

- **Objective and dependencies.** Start here after product-owner review. Freeze the source precedence, preserve the current workspace baseline, and characterize discrepancies in existing tests. Read the project’s coding and architecture instructions.
- **Scope and design** Map semantic tokens and locale font roles to the existing Angular shell, dialog, localization and accessibility primitives. Review the proposed token swatches, shell, and visible-focus specimens. Preserve routes and shared entry points.
- **Data model.** Document IndexedDB v5, backup v2 and preference compatibility. Agree versioned contracts and explicit migration/round-trip fixtures for event history, habit versions, Focus timing, goals and destructive conflicts. Require owner approval of consequential legacy mappings. Keep ported state semantics separate from event storage.
- **Acceptance and tests.** Run and record baseline typecheck, lint, unit, production build and E2E under the project toolchain. Create a parity matrix for both themes and bilingual navigation, verify safe focus, 44px primary geometry, System resolution and current user data remains readable. Surface OI-05 portability immediately. Risk is changing stored meaning as a side effect of shell migration.

### H2 · Data safety and compatibility foundations

- **Dependency.** H1 and approved mappings for affected records. Use the current database/repository transaction boundaries and existing validation.
- **Scope and design.** Establish commit identity, revision/generation checks, verified rollback versus unknown outcome, safe operations in Protected Recovery, and backup round-trip remediation. Reference Phase 3C.1 protected workspace, another-tab and backup boards.
- **Data model.** Confirm history/event records, schedule/goal effective dates and Focus interval evidence. Plan compatibility for existing v2 files and v4/v5 records without fabricating history. Preserve legacy preferences, invalid snapshots and drafts under documented rules.
- **Acceptance and tests.** Exercise seeded legacy/corrupt/large profiles, abort and unknown outcomes, stale tabs and quota. Prove no destructive reset and safe retry/reconcile with persistent localized statuses. Demonstrate the fix for unsafe backup portability or keep release gate closed. Risks include oversized fixtures, ambiguous historical data and version changes racing other tabs.

### H3 · Tasks and shared creation

- **Dependency.** H1 shell primitives and H2 history/write guarantees.
- **Scope and design.** Port unified plus and desktop/390/320 Task screens, desktop details drawer and mobile details page, shared TaskForm, sort/filter and accessible manual ordering, addressable Details, property editing and recovery. Use Phase 3C.1 draft cases and Phase 3C.2 focus/validation specimens.
- **Data model.** Record distinct completion history independently of current status, preserve deleted rows/snapshots and support safe draft merging. Maintain stable IDs and validate associations against authoritative task state.
- **Acceptance and tests.** Explicit creation, confirmed debounced autosave, field validation and save-before-close, re-open and Undo, concurrent edits/deletion, reload and RTL focus restoration. Verify keyboard and touch target geometry. Risk is dropping historical events or binding a stale form to a new workspace.

### H4 · Habits and localized calendar

- **Dependency.** H2 history/eligibility contracts and H3 shared overlay/form primitives. Resolve OI-03/OI-04 edges before their acceptance.
- **Scope and design.** Add measurable/flexible behaviors and Phase 3 daily tracking/management/Details, connected calendar and accessible non-drag ordering. One shared form and one logging contract across entry points.
- **Data model.** Version effective schedules, target/type/unit, creation, archival and history-start bounds. Preserve one eligible date record and atomic quantity updates. Store chosen icon/order without weakening history.
- **Acceptance and tests.** Eligible date correction, archive boundaries, rest bridge versus failed date, actual 5/3 progress above target, type reset, history-clear safety, keyboard reorder and Arabic strip. Risk is silently reclassifying past results when schedules, week starts or units change.

### H5 · Focus authority, duration goals and Overview integration

- **Dependency.** H2 durable timing and recovery, H3 task events/association and H4 habit reads for complete Overview integration.
- **Scope and design.** Adapt existing timer state machine, approved ring/action states, halfway/paused/running/break recovery, assignments, history, duration goals, sounds and safe Overview lists. Use Focus settings/history and Phase 3C.1/3C.2 timer refs.
- **Data model.** Store verified intervals/date evidence and historical goals, preserve snapshots and commit outcome/cycle atomically. Adopt Interrupted and one-minute Stopwatch safely. Verify eight-hour extension cap and paused extension, independent Focus/Break notification controls, and soft-deleted history/Undo. Define current vs queued task and effective settings.
- **Acceptance and tests.** Reliable and uncertain recovery, natural completion exactly once, explicit Stop and interruption, two-tab race, long-break skip, task reassignment, midnight/clock/zone/DST, enabled/disabled goals and non-live-ticking AT. Test all pending tasks reachable and correct Daily Summary. Risks include overcredit, duplicate sessions and interrupted background execution.

### H6 · Progress and accessible reporting

- **Dependency.** H3 task events, H4 effective habit history, H5 verified time/goal records, H2 legacy evidence policy and approved week-start logic.
- **Scope and design.** Port four range choices, headline metric/chart hierarchy, period comparison, 1440/390/320 and AR directions, plus chart data disclosure. Use Progress primary/support boards and Phase 3C.2 chart specimen.
- **Data model.** Derived reports from authoritative records, date/eligibility rules and valid denominators. Keep unverified historical fields explicit. No second mutable source of truth for analytics.
- **Acceptance and tests.** Unit fixtures for cross-midnight, eligibility, zero vs missing, equal habit and weekly weighting, date boundaries and reopen/delete. Browser comparisons at matching elapsed cutoffs, stable labels/cells and a keyboard-/AT-readable table. Risk is mismatch between aggregate cards, bars and alternate view.

### H7 · Settings operations and web acceptance

- **Dependency.** H1–H6, verified backup portability and resolution of affected OI-01/OI-02/OI-14 cases. Build data operations on H2. Independent Settings presentation work can be verified earlier.
- **Scope and design.** Settings light/dark/locale/week-start, verified guide/About, Replace/Merge with safety gate, conflict review and both approved reset scopes with safe confirmations. Reconcile the preferences-preserving flow with current Penpot coverage. Perform Phase 3C.2 acceptance and existing web release checks.
- **Data model.** Round-trip all final persistent records and supported versions, validated references, atomic destructive writes, explicit stale-generation handling and evidence when a safety file was written. Gate unconfirmable paths.
- **Acceptance and tests.** Complete backup restore in a separate browser profile, confirmed failure and unknown outcome transitions, concurrent tab invalidation and conflict proof. Validate actual zoom/AT, mobile landscape/keyboard/safe areas, browser/OS platform behavior, release size budgets and deployment candidate. Public launch requires demonstrated backup portability and human sign-off. Risks are browser-dependent safety export, timer conflicts and release ergonomics.

## Gates across milestones

1. Trace relevant Penpot references and acceptance rows to actual tests and feature evidence.
2. Run existing project checks applicable to the milestone, with command and results. Exercise affected destinations in both languages/appearances. Use real manual checks for interaction/AT and data safety.
3. Keep blocked behavior behind its approved safe state, document decisions and unresolved failures, and stop for owner review before starting the next milestone.
