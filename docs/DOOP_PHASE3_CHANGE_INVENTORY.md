# Doop Phase 3 Penpot change inventory

**Proposed backlog · 5 December 2026 · No changes applied**

[Audit and evidence](DOOP_DESIGN_SYSTEM_AUDIT.md) · [Corrected design system specification](DOOP_DESIGN_SYSTEM_SPEC.md#product-interaction-invariants) · [Penpot Final Design](https://design.penpot.app/?screen=workspace&team-id=e7ca6b81-c0d3-8029-8009-0189f1b461d0&file-id=e7ca6b81-c0d3-8029-8009-018aa9a1ca3f&page-id=a128a9bc-7c9f-804c-8009-02b806978e94)

P1 items correct contradictions or safety and accessibility gaps. P2 items support coverage and consistent handoff. Fit-related polish is conditional on evidence.

## Keep

| ID | Pattern and screens | Rationale and preservation check |
|---|---|---|
| K-01 | Editorial Calm Light, Instrument Serif and DM Sans; Overview, Tasks, Habits, Focus, Progress and Settings | Preserve the measured palette hierarchy, prominent headings, and fine decorative rules. Keep responsive heading presence and readable secondary text. |
| K-02 | Desktop rail, five-item mobile navigation, Account workspace menu and shared Create; Overview, core shell, Create behavior board | Preserve route placement and local-workspace meaning. One TaskForm and one HabitForm across their entry points. Keep mobile FAB and desktop anchored Create distinct. |
| K-03 | Circular completion and status feedback; Tasks, Habits, Overview | Reuse Pending/Completed circles. Preserve binary actions and the separate measurable habit logging flow. Keep Undo and correct focus return. |
| K-04 | Focus mode switch, timer capsules, segmented countdown, Stopwatch and active indicator; Focus states | Preserve the visual controls, duration selection and discretion of the distraction-free layout. Use Phase 1 task association and stop outcomes below. Check the 320 px specimen after token changes. |
| K-05 | Progress period-selector treatment, summary, comparison arrows and rounded chart endpoints | Keep the visual structure, distinct metric meanings, empty/loading/error and localized date controls. Correct ranges and metrics in RF-07. |
| K-06 | Drawer, routed details, sheet, and local backup confirmations; Tasks, Habits and Settings | Keep modality matched to job and viewport. Preserve validation, backup preview, confirmation, cancellation, and errors with safe focus management. |

## Remove

| Priority / ID | Scope | Proposed acceptance |
|---|---|---|
| P1 / RM-01 | Remove Color theme selector, swatches, open menu, theme-specific examples and theme-change annotations from current **Settings — Desktop**, **Settings — Mobile**, **Settings — Mobile 320px validation**, **Settings — Supporting states**, and related current copy. DS-01. | Current handoff presents Appearance and Language only as the two visual-preference controls. Light/Dark/System remains. Preserve historical exploration pages as archived evidence. |
| P2 / RM-02 | Replace stale Add Task/Add Habit controls drawn into **Settings — Desktop** backdrop with a current Overview shell instance. DS-05. | Backdrop is consistent with one desktop Create control. Existing shared forms, data actions and modal geometry retain their intent. |
| P1 / RM-03 | Remove legacy session-count goal, fixed active-task association, “Save as Partial,” and standalone Year range copy from the current handoff examples. DS-10. | Replace with RF-06/07. Preserve the original audit references, with year examples labelled historical. |

## Refine

| Priority / ID | Scope | Proposed acceptance |
|---|---|---|
| P1 / RF-01 | Neutral Charcoal mode in Settings, app shell, Overview/Tasks/Habits/Focus/Progress and representative overlays. Replace the current Slate specimen and green-cast dark surfaces. DS-01/02. | One charcoal surface hierarchy with restrained Emerald active states. Match proposed pairings against real text/icon/overlay backgrounds in both modes. |
| P1 / RF-02 | Essential form/selector outline and Progress marker contrast in **Settings — Supporting states**, core fields and **Progress — Mobile 320px validation**. DS-03. | Separators still read as quiet ornament. Required controls and meaningful chart marks meet non-text contrast. Status remains intelligible without color. |
| P1 / RF-03 | Sync current Arabic specimens in **Overview Mobile · Feedback States**, **Settings — Supporting states** and affected components with Alexandria display / IBM Plex Sans Arabic interface. DS-02. | Verify shaping, labels, numbers, time, dates, mixed text, and directional icons in Light/Dark and at 390/320. Keep the Arabic exploration as reference. |
| P2 / RF-04 | Standardize reused tokens and component variants for nav, form, buttons, completion, modal, menus and feedback at the points listed in the spec. DS-05/07. | Semantic roles resolve consistently. Intentional contextual variations stay. Annotate control sizes, interactive states, expected focus destination and read-only boundaries. |
| P2 / RF-05 | Conditional polish for task truncation, small labels and localized nav in narrow Focus, Progress, Overview, Tasks and Habits. DS-06/08. | Correct verified defects only. Full name and value remain available at reference sizes or enlarged text. Keep display hierarchy. |
| P1 / RF-06 | Update **Overview**, **Overview Mobile · Feedback States**, **Focus · Focus Settings**, Focus stop/history/task examples, and Task-to-Focus annotations. DS-10. | Show optional duration goals with 2-hour default, 15-minute to 12-hour range and 15-minute steps. Separate the long-break cycle. Show saved Interrupted time and the one-minute Stopwatch minimum, active or paused task reassignment, deletion detachment and break queueing. |
| P1 / RF-07 | Align **Progress** board controls, summary and supporting examples, and the week-start preference in Settings. DS-10. | Day, Week, Month, Custom Range and Current Week default. Week-start preference defaults to Saturday. Use equivalent comparisons. Show Focused Time, Completed Pomodoros, Tasks Completed and equally averaged Habit Consistency. Goal statistics apply the effective historical goal and exclude disabled dates. Show open/boundary flexible weeks as live or contextual information separately from eligible closed-week consistency. |

## Add

| Priority / ID | Scope | Proposed acceptance |
|---|---|---|
| P1 / AD-01 | Add shared stale-command / multi-tab conflict and Protected Recovery Mode examples in Focus and the shell/Settings handoff. DS-04. | Follow approved S5/S6 rules. Show safe refresh, explicit conflict review, preserved drafts, and blocked unsafe writes and new Focus sessions. Show Retry, Copy and verified recovery. Resume only after validation and keep Reset separate. |
| P2 / AD-02 | Add an accessible data-view state on **Progress — Supporting states**. DS-09. | Shows same selected period/series data, units and status distinctions. Provide a keyboard entry and return path. Existing tooltips and charts remain. |
| P2 / AD-03 | Add focused-field, keyboard-open and short viewport validation samples at 390/320. Use Create form, task details and existing toast/menu composition. DS-06/07. | Test narrow Arabic, sticky navigation, safe insets, toast/FAB collision, Escape/Back, and focus after a row is removed. Prefer one shared validation board with grouped specimens. |
| P2 / AD-04 | Annotate approved habit historical correction and Focus recovery on the existing schedule, log/edit-total and Focus support examples. DS-04/09. | Show changes taking effect today and in the active flexible week where applicable, corrections using the selected date’s rules, no carryover, and tracking-type changes preserving prior records while restarting today. Show verified Focus recovery and safe review of uncertain timing. Leave the exact week-boundary and same-day unit cases flagged in the spec. |

## Sequence and review gates

1. **Decisions and evidence.** Use approved historical goal analytics and recovery policy. Review the Neutral Charcoal contrast pairs. Resolve only the two precise historical-week and same-day unit questions [recorded in the spec](DOOP_DESIGN_SYSTEM_SPEC.md#i-coverage-and-open-decisions) where needed for numerical examples.
2. **P1 visual changes.** Remove legacy color-theme UI and correct superseded Focus and Progress states. Add the recovery/conflict presentation. Verify key surfaces and states for both appearance modes and Arabic RTL.
3. **P2 consistency and handoff.** Consolidate shared instances and document responsive/focus states. Add table access for charts and targeted validation. Apply spacing/typography fixes only where needed.
4. **Handoff acceptance.** Compare against the current canonical boards, ensure the core layouts and product rules survive, reconcile superseded repository notes through a separately authorized change, then validate runtime accessibility during implementation. No changes to global styles, existing pages or artifacts are authorized by this inventory itself.
