# Doop final design and engineering handoff

**Current review.** See the [D6 Overview checkpoint](DOOP_D6_OVERVIEW_CHECKPOINT.md) for the latest Overview decisions and departures from earlier examples. D6 is pending. D7 remains on hold.

**Phase 3C.3 · 7 December 2026 · Prepared for product-owner review**

[Authoritative Phase 3 working page](https://design.penpot.app/?screen=workspace&team-id=e7ca6b81-c0d3-8029-8009-0189f1b461d0&file-id=e7ca6b81-c0d3-8029-8009-018aa9a1ca3f&page-id=2017b2fc-47f0-8021-8009-0cfcb6c85ffc)

Doop is a local-first student productivity workspace for desktop and mobile web. It brings together Overview, Tasks, Habits, Focus and Progress. Finalized Phase 3 design preserves Editorial Calm, a single Emerald identity, Light/Dark/System appearance, and English LTR and Arabic RTL. Settings uses an overlay. The MVP uses browser-local data and portable backup.

## Start here

| Document | Use |
| --- | --- |
| [Design inventory](DOOP_DESIGN_INVENTORY.md) | Exact board names and IDs, canonical desktop/mobile and English/Arabic appearance families, and targeted supporting specimens. |
| [Final design system](DOOP_DESIGN_SYSTEM_FINAL.md) | Semantic tokens, typography, measured sizing, deliberate responsive variants, component states and iconography. |
| [Interaction contracts](DOOP_INTERACTION_CONTRACTS.md) | Destination behavior, calculation definitions, persistence expectations, edge cases and acceptance. |
| [Reliability and accessibility](DOOP_RELIABILITY_ACCESSIBILITY.md) | Protected recovery, verified persistence and backup, shared feedback, WCAG 2.2 AA design evidence and engineering tests. |
| [Implementation roadmap](DOOP_IMPLEMENTATION_ROADMAP.md) | Current Angular/IndexedDB status, source/test anchors and incremental milestone gates. |
| [Open issues](DOOP_OPEN_ISSUES.md) | Blocking issues, unresolved decisions, compatibility risks and reconciled historical conflicts. |

## Authority and source coverage

Apply explicit and current product-owner decisions first, then approved requirements and decision records, then the current Phase 3 Penpot page, then approved design-system material. Historical implementation documents and visual concepts establish provenance and runtime baseline. A different visual state in Penpot does not resolve a disputed formula or data rule. Preserve material contradictions and unresolved decisions in the register.

| Source | Inspected evidence and use |
| --- | --- |
| Penpot Phase 3 | Queried the current working-page board inventory and representative native layer attributes for Overview, Tasks, Habits, Focus, Progress and Settings. The 3B dark swatch roles, 3C.1 backup and 3C.2 table specimens were read directly. The protected Final Design page was used for verification only. [Working page](https://design.penpot.app/?screen=workspace&team-id=e7ca6b81-c0d3-8029-8009-0189f1b461d0&file-id=e7ca6b81-c0d3-8029-8009-018aa9a1ca3f&page-id=2017b2fc-47f0-8021-8009-0cfcb6c85ffc) |
| Core repository docs | Read product, architecture, coding and delivery sources in the entry-point order, then the existing design, UX, persistence, Focus transition, ambient audio, mobile feasibility, and release documents. The PRD is v1.3 Draft/MVP Definition and several values describe the older runtime. [PRD](PRD.md) · [Architecture](01-TECHNICAL-ARCHITECTURE.md) · [Standards](02-CODING-STANDARDS.md) · [Historical roadmap](03-IMPLEMENTATION-ROADMAP.md) · [Persistence](PERSISTENCE.md) · [UX contract](UX-CONTRACT.md) · [Focus transitions](FOCUS-TRANSITIONS.md) · [Release runbook](WEB-RELEASE.md) |
| Corrected design docs and Phase 1 | Read the audit, specification and Phase 3 change inventory. The specification records approved decision IDs and behavior. No standalone Phase 1 decision file was found in the repository. Read original owner approvals in the project chat through the signed-in browser. These include Tasks T2–T7, Habits history and streaks, Focus F2/F3/F5/F6/F11/F12, Progress P4–P9, and Shared S2 and S4 decisions. Remaining edge cases stay in the register. [Phase 1 decision chat](https://chatgpt.com/g/g-p-6b078e0353a4819182e1b02daecdc1f4-doop/c/6b0e03cf-2950-83ea-8633-b1e26db0328b) · [Audit](DOOP_DESIGN_SYSTEM_AUDIT.md) · [Spec](DOOP_DESIGN_SYSTEM_SPEC.md) · [Change inventory](DOOP_PHASE3_CHANGE_INVENTORY.md) |
| Phase 3A and Phase 3B records | Read the available 3A product, shared nav and Tasks board inventories, 3B.1 Neutral Charcoal review, 3B.2 Arabic handoff and final RTL corrections, and 3B.3 shared-components audit. Prior exported handoff notes are workspace artifacts outside the repository. Current approved pattern and exact board links appear in the inventory. [Design inventory](DOOP_DESIGN_INVENTORY.md) |
| Phase 3C.1 and 3C.2 records | Read `Doop-3C1-Reliability-Handoff.md` and `Doop-3C2-Accessibility-Handoff.md` from the previous phase artifacts. Inspected their supporting boards and incorporated the stricter Focus classification and observable safety-export rule. [Recovery and accessibility board links](DOOP_DESIGN_INVENTORY.md#reliability-and-accessibility-specimens) |
| Repository and tests | Inspected `main` at `4a167e0` and representative Angular, domain, state, storage and unit/browser files. Tests and fixtures establish existing coverage intent; no application tests, build or migration executed in this documentation phase. [Engineering baseline](DOOP_IMPLEMENTATION_ROADMAP.md#engineering-baseline) |

## Design ready for engineering review

- **Shell and Overview.** Five routes with matched filled/outline icons and active indicators. Desktop and mobile share the unified plus actions. Overview shows all pending tasks and eligible habits with independently sized, top-aligned desktop panels with long-list scrolling and one mobile page scroller.
- **Tasks and Habits.** Keep one TaskForm and one HabitForm. Task Details uses a desktop drawer and mobile page, compact edits and confirmed autosave. Habits exposes measured and weekly progress, versioned eligibility, a connected calendar with neutral rest, and accessible reorder.
- **Focus and Progress.** One authoritative timer with verified Completed/Interrupted semantics. Duration-based optional goals are historical. Progress reports Day, Week, Month and Custom Range with current week default, chronological chart data and accessible alternatives.
- **Settings and reliability.** Single-brand mode/locale preferences, Saturday-default week start, protected workspace, validated import, safety export, explicit atomic Replace/Merge, conflict review and typed destructive confirmation. Two approved Phase 1 reset scopes require design reconciliation because the current boards only show the all-data path.
- **Responsive and accessible behavior.** The package specifies 1440px, tablet fit around 768px, 390px and 320px references, and enlarged-text/reflow specimens. English Light, English Dark, Arabic Light and Arabic Dark exist for all major primary surfaces. Support variants are representative. Real browser, keyboard, assistive technology, platform storage, and zoom verification remain milestone acceptance.

## Implementation readiness and blockers

The repository already provides the Angular shell, shared create forms, a validated IndexedDB layer, binary habit tracking, a recoverable timer, baseline charts and versioned backup with Replace. The open implementation spans visual alignment, richer habit and task histories, duration/goal and exact reporting rules, final accessibility, and durable recovery and Merge. Current code reflects several superseded product decisions. Preserve it as the measured starting point and upgrade incrementally with data compatibility evidence.

After owner approval, begin **H1 · Foundation and baseline**, then H2 data safety, H3 Tasks, H4 Habits, H5 Focus/Overview, H6 Progress, and H7 Settings operations/web acceptance. The most consequential dependency is preserving records and a lossless backup/restore round trip before data-changing feature acceptance.

**Release gate.** The current release runbook documents a public-launch blocker where export can exceed the restore parser's limits. Retain that blocker. The open-issues register also covers unconfirmable safety exports, restore preflight with active or unsaved Focus, the missing preferences-preserving reset specimen, historical habit edges and legacy compatibility. Independent foundation work can proceed after handoff approval. [Open issues](DOOP_OPEN_ISSUES.md#open-issues-register)

## Verification and scope

Verified the 203-board working-page inventory and matched 112 protected Final Design root fingerprints and the library fingerprint to baseline. Validated repository/document links and Penpot board IDs. The package covers all five destinations, appearance and locale variants, Phase 3A/B visual direction, Phase 3C.1 reliability and Phase 3C.2 accessibility. Separate sampled design evidence from implementation acceptance. Existing product documents, Penpot pages, shared libraries, protected Final Design, source code, dependencies, schema and application architecture were left untouched. Phase 3C.3 ends with this documentation package.
