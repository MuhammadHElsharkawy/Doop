# Doop final design system

[Handoff index](DOOP_FINAL_DESIGN_HANDOFF.md) · [Board inventory](DOOP_DESIGN_INVENTORY.md) · [Accessibility acceptance](DOOP_RELIABILITY_ACCESSIBILITY.md)

## Identity and token provenance

Use **A3 — Editorial Calm**. Warm light canvas, neutral charcoal dark surfaces, quiet separators and restrained Emerald. Light, Dark and System share the same brand identity. Resolve System against the active device preference and allow it to change while selected. Keep status roles separate from brand selection colors. Existing saved legacy palettes are compatibility data whose visual effect is retired. See the [handoff issue for legacy data](DOOP_OPEN_ISSUES.md#open-issues-register).

Keep primitive values, purpose-based semantic roles, and optional component aliases. The dotted names below are the handoff contract. Existing CSS variable names may be mapped during the shell milestone. Use local component aliases for visually justified differences. Phase 3 dark swatches and the component audit confirm the implemented design mapping in Penpot. Light values use the measured or recommended consolidated values recorded in the design-system spec, with later Phase 3 corrections taking precedence. Full browser contrast and native-control combinations remain acceptance work. The Penpot audit found applied paint values and no registered Penpot token sets. The table specifies roles for engineering, with no dependency on automatic token export.

| Token | Light | Dark | Use |
|---|---|---|---|
| `color.surface.canvas` | `#F8FAF6` | `#1C1E21` | Page backdrop. |
| `color.surface.shell` | `#EFF3ED` | `#202326` | Sidebar and mobile navigation. |
| `color.surface.default` | `#FBFCF9` | `#24272A` | Panels and quiet cards. |
| `color.surface.raised` | `#FBFCF9` | `#2B2E31` | Dialogs, action menus, popovers, and sheets. |
| `color.surface.hover` | `#EDF2ED` | `#303437` | Neutral hover fill. |
| `color.surface.pressed` | `#DCE4DA` | `#383D40` | Neutral press fill. |
| `color.surface.selected` | `#DFEBE1` | `#30413B` | Quiet Emerald selection wash, with a mark or explicit state. |
| `color.text.primary` | `#1D352F` | `#EDF1EF` | High-emphasis text and meaningful dark icons. |
| `color.text.secondary` | `#4C6258` | `#BCC6C2` | Labels, helper text, chart ticks, and meaningful muted icons. |
| `color.text.muted` | `#50645B` | `#A8B4AF` | Lower emphasis readable metadata. |
| `color.text.disabled` | `#72817A` | `#87948E` | Truly inactive controls. Keep disallow reasons in normal readable text. |
| `color.border.subtle` | `#CFD9D0` | `#3B4144` | Decorative separators and chart grid. |
| `color.border.control` | `#748C7C` | `#87948E` | Required field or control boundary. |
| `color.accent.primary` | `#174536` | `#8BCBB4` | Primary CTA. |
| `color.accent.primaryHover` | `#215440` | `#A1DAC5` | Primary pointer hover. |
| `color.accent.primaryPressed` | `#12382A` | `#72B49C` | Primary press. |
| `color.accent.onPrimary` | `#FFFFFF` | `#172B23` | Text/icons on the three primary states. |
| `color.accent.text` | `#286957` | `#A5DCC9` | Links and active foregrounds on normal or selected surfaces. |
| `color.accent.progressFill` | `#326E54` | `#245344` | Focused-time progress accent where the approved Overview metric or Focus goal displays a progress mark. |
| `color.focus.ring` | `#146E55` | `#8BCBB4` | Visible outer ring. Use a canvas/inverse separator when focus and fill coincide, then verify contrast. |
| `color.status.success.foreground` / `surface` | `#286957` / `#E7F1EB` | `#B7E0CC` / `#273A32` | Saved or completed. Pair with mark/label. |
| `color.status.warning.foreground` / `surface` | `#775525` / `#FAF1DC` | `#F3CB85` / `#403421` | Actionable warning and medium priority. |
| `color.status.danger.foreground` / `surface` | `#A12E39` / `#F9E7E8` | `#F2A5AE` / `#48292F` | Failure or destructive state, with clear text. |
| `color.status.danger.fill` / `onFill` | `#A12E39` / `#FFFFFF` | `#F2A5AE` / `#331820` | Confirm destructive action only. |
| `color.status.info.foreground` / `surface` | `#365B7C` / `#EDF3F7` | `#B3C9E8` / `#263545` | Informational or read-only callout. |
| `color.chart.series.tasks` / `habits` / `focus` | `#286957` / `#447A64` / `#507865` | `#94CDB7` / `#79B69D` / `#B4D6C3` | Series in separately labelled charts. Use labels and marks where series share a view. |
| `color.chart.marker` | `#65756D` | `#A8B4AF` | Pending/unavailable glyphs where meaningful. Supply a matching text label or legend. |
| `color.overlay.scrim` | `#101C18` at 60% | black at 66% | General modal backdrop. Desktop Settings Dark uses a scoped black 58% override. |

Additional verified composition details:

| Role | Value | Usage |
| --- | --- | --- |
| `component.timer.ring.remaining` | Light `#789382`, Dark `#7E9289` | Segmented countdown remaining track. Maintain visible phase, readable digits, and adjacent non-text contrast. |
| `component.settings.scrim.desktop.dark` | black at 58% | Scoped to desktop Settings in Dark, preserving dialog contrast. General Dark overlays retain the 66% reference. |
| `stroke.rule`, `stroke.icon`, `stroke.focus` | 1px, 1.6px baseline, 2px with 2px offset | Decorative rules, rounded outlines, and visible focus. Separate an Emerald focus outline from a similar fill with an appropriate canvas gap. |
| `shadow.overlay` | Light 0 10px 32px at `#101C18` / 15% measured, Dark 0 10px 32px black / 35% spec recommendation | Dark raised surfaces also use an edge. Base cards are flat. Treat the Dark shadow number as a mapping recommendation where the board does not give a measured value. |

Comparison arrows are diagonal. Up/right and down/right encode direction independent of visual hue. Chart marks for missing or ineligible data use their own text equivalent. Habit done, weekly attained, partial, rest, future, Today and Selected retain their original semantic differences. See [Progress and Habits contracts](DOOP_INTERACTION_CONTRACTS.md).

## Typography

Use **Instrument Serif 400** for English display and **DM Sans** for English interface/body. Use **Alexandria 600** for Arabic display and **IBM Plex Sans Arabic** for Arabic interface/body. The role targets below use the Phase 2 scale, Phase 3 optical hierarchy and measured anchors. Use relative units and unitless leading in the application. Numeric targets remain adjustable for accessibility and font rendering, particularly Arabic line height. Penpot confirmed English 70px Progress page and 43px analytics sections, Overview 37px desktop and 32px mobile section titles, and a 14px/700 Daily Summary label.

| Semantic role | English desktop / mobile | Arabic desktop / mobile | Use |
|---|---|---|---|
| `typography.heading.page` | 72 / 55, 1.12 | 52 / 40, 1.28 | H1; measured EN titles 70–75 and 55–56. |
| `typography.heading.greeting` | 75 / 55, 1.08 | 54 / 41, 1.28 | Overview welcome only. |
| `typography.heading.section` | 37 / 32, 1.1 | 29 / 25, 1.32 | Overview, Tasks, Habits. Use 43 / 39 EN and 32 / 28 AR for major analytics section titles where room permits. |
| `typography.heading.overlay` | 36 / 30, 1.2 | 28 / 24, 1.32 | Sheet/dialog title. Allow wrapping before close position changes. |
| `typography.metric.value` | 44 / 33, 1.1 | 34 / 24, 1.3 | Summary numbers; use 30 EN on compact Progress. |
| `typography.timer.digits` | 78 / 59, 600, 1.2; 48 at narrow | 72 / 56, 600, 1.28; 46 at narrow | Tabular width or fixed numeral slots. Validate hours and semantically meaningful time order. |
| `typography.text.body` | 16 / 15, 400, 1.45 | 16 / 15, 400, 1.55 | Readable content, long notes, empty/recovery text. |
| `typography.text.rowTitle` | 16/600 / 15/700, 1.35 | 16/600 / 15/700, 1.45 | Task and habit title. |
| `typography.text.control` | 14 / 14, 600–700, 1.3 | 14 / 14, 600–700, 1.45 | Buttons and labelled controls, allow natural wrap. |
| `typography.text.meta` | 14 / 12, 500, 1.35 | 14 / 13, 500, 1.45 | Dates, state or trend copy. |
| `typography.text.caption` | 12 / 12, 600, 1.35 | 12 / 12, 600, 1.45 | Nav captions and compact chart labels; selectively allow observed 11 px at 320 where tested. |

Use normal Arabic tracking and allow diacritics and multiline hints. Test font weight availability/fallback, tabular digits or stable timer slots, and actual 200% text and text-spacing overrides. Default Western digits in the approved Arabic renderings. Keep stored date-only keys, counts, durations, and units independent of formatting. Isolate text fields, ratios, timecodes, signed changes and literal tokens inside bidi content. Announce localized durations and full dates. Preserve user-authored text.

## Layout, spacing and iconography

| Role | Handoff |
| --- | --- |
| Spacing | Use the 4px-based spec scale `0/4/8/12/16/20/24/32/40/48/56/64` for shared roles. Small alignments can follow measured controls. Typical 8–12px icon gaps, 12–16px row inset, 16–24px panels, 24px section gap, and 32–48px spacious desktop rhythm. |
| Geometry | Use `radius.xs/sm/md/lg/full` with 2/6/8/16px and circular/pill respectively as a normalized mapping. Preserve existing measured component geometry when optically deliberate. Use quiet 1px dividers and visible essential boundaries. |
| Desktop | 208px expanded rail is measured on Overview. Maintain collapsed icon rail with accessible names. Typical 56–64px work-area inset from spec evidence. Overview panels share height and scroll independently. Desktop Task Details drawer is 512px measured. Settings remains a desktop dialog, with the spec's 620px maximum reference. |
| Tablet | At 768px the English Light reflow specimen has a 68px rail and stacked content. This is one fit specimen. The current code switches the shell at 48rem. Keep that implementation detail distinct from the pending fit rule. Validate both locales immediately around the transition at actual text sizes, and reuse bottom navigation when icons, labels or hit targets cannot fit. |
| Mobile | 390px and 320px references. About 20px at standard and 14–16px narrow horizontal inset. Navigation artboard measures 80px including a specimen 24px inset, giving 56px content height. Use the actual safe area. Floating Create is 54px per the Phase 2 measurement. Leave clearance above dock and scroll padding beneath final rows. |
| Drawers and sheets | Desktop details uses a drawer, native mobile details a page. Settings uses a desktop dialog and mobile sheet. Shared task/habit creation can use the full-height sheet variant. Contain modal focus, put the close label in its control, and size inner scroll against the actual visual viewport. |
| Navigation and status icons | Use rounded outline inactive and filled active versions of the same five glyphs. Desktop selection retains its wash and leading indicator. Mobile retains Emerald label and underline. Preserve habit-specific icons, the muted summary icon before each label, and status marks with meaning beyond color. |
| Motion | Spec recommendations of 120/180/200ms for fast/standard/overlay. Preserve approved intent and the 200ms entry/160ms exit on Filter/Sort where used. Provide reduced motion with stable static text and instant or near-instant opening and state change. |

Use logical inset and alignment with the Arabic sidebar and bottom navigation mirrored. Mirror directional Back/Previous/Next and date strip geometry. Keep glyph identity, timer digits and chart data chronology consistent. Preserve the separator-based two-column mobile Progress summary, its row divider, and icon–label/value/comparison hierarchy. At narrow widths and enlarged text, keep controls operable, allow multiline labels, and use native scrolling instead of clipping the active field.

## Shared component contracts

The token column uses `color.` roles above. Standard interactive states include default, focus-visible, pressed, hover on supported input, and disabled where the operation is unavailable. Selectable and async controls add explicit selected, busy, confirmed and error states. Use the smallest compatible shared primitive.

| Component and purpose | Variants and token families | States, accessibility, fit and RTL | Reference |
| --- | --- | --- | --- |
| Button and icon action | Filled primary, text/outlined secondary, quiet borderless, danger and FAB. Accent, text, control border, focus, danger fill. | Localized visible/icon-only name, predictable loading without repeated mutation, 44px preferred hit target around smaller art. Keep leading label/icon logical under RTL. Desktop controls may be outlined while mobile Filter/Sort and More are borderless. | Overview, Tasks Mobile, Delete All Data |
| Field / numeric / date / select | Text, multiline, date, select/radio, quantity and hours/minutes roles. Surface.default, border.control, text and focus. | Label, optional hint, value, required/invalid, pending and saved. Associate error and announce once. Support localized input with stable stored values. Use native control where it meets interaction contract, allow wrap, and stack forms at narrow widths as needed. | Create Task, Habit Logging, Custom duration |
| Forms and inline validation | Single shared TaskForm and HabitForm. Create uses explicit action. Edit Task Details uses compact property editing and autosave. | Preserve entered values after errors. Focus invalid field/summary when appropriate, guard duplicate submissions and save-before-close. RTL mirrors structure while isolating values. | Tasks detail overlay and 320px validation, Create Habit Mobile |
| Task row and completion | Pending, overdue/priority, completed, hidden-deleted. Text, rule, warning/danger, explicit checked marker. | Separate completion from open details, include title in accessible name, no color-only priority, show pending and committed/undo outcome. Responsive accessible targets remain separate. | Overview, Tasks Mobile |
| Habit row and completion | Binary, measurable, partial, completed, weekly attained, unavailable. Custom icon, text, accent, status. | Numeric logging is an action, binary completion is a check. Preserve units and true above-target counts. Distinguish day completion from weekly attainment. RTL uses matching logical order. | Habits Daily Tracking, Habit Logging |
| Date strip and period | Short weekday, state circle, neutral rest bridge, today, selected, controls. Text, accent and status. | Name date + state, keyboard-selectable eligible dates, safe overflow and correct week start. Present view-only future consistently. No permanent legend. Charts keep chronological meaning and localized date labels. | Habits calendar labels, Progress Supporting states |
| Progress indicators and metrics | Focus goal, trend, value/unit, chart, no eligible data. Muted icons, semantic accent/status/chart roles. | Pair visual values with descriptive accessible text. Respect enabled goal histories and actual count above target. Never use a bar as the only access. Maintain responsive wrap and bidi-safe units/numbers. | Progress desktop/mobile, Progress chart data access |
| Navigation and shell | Expanded/collapsed desktop, bottom dock, local Account, active timer indicator. Shell, selected, active text, focus. | Named landmarks and links, one current page, predictable route/return behavior, no FAB overlap. RTL moves rail/current marker logically. | Overview desktop/mobile, Focus Break/Stopwatch states |
| Menu and overlay | Anchored menu, popover, drawer, full-height sheet, native dialog, compact choices. Raised surface, control edge, focus, scrim. | Use the correct action/selection semantics, labelled close and keyboard dismissal. Modal traps focus and restores it. Bounded panel scroll and logical edge alignment. | Create menu, Task actions, Settings |
| Async and recovery feedback | Loading, inline saving/saved, persistent failure, conflict, Retry, Undo, read-only recovery. Text, status roles and visible boundaries. | Confirmed status follows commit. Keep important errors actionable, make retry operation-safe, and preserve draft and focus. No frequent timer live announcements. Fit long EN/AR messages and actions without masking primary controls. | Phase 3C.1 and recovery announcement specimens |
| Destructive confirmation | Reversible record removal and irreversible history/data loss. Danger with visible consequence, Cancel, disabled pending valid input where required. | Safe initial focus, explicit activation, focus restored to surviving item or heading. Exact `DELETE` is isolated in RTL. Confirm only known outcomes. | Task/Habit delete, Delete All Data, Replace review |

Board references in this table resolve through the [inventory](DOOP_DESIGN_INVENTORY.md). The [design-system proposal](DOOP_DESIGN_SYSTEM_SPEC.md), later Neutral Charcoal board, Phase 3B.3 measurements and Phase 3C.2 specimens document the basis for these values.
