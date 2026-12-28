# D6 Overview development checkpoint

**Review status.** The product owner approved the Overview layout, Quick Actions, shared overlay and dynamic form motion refinements alongside the [Overview feedback and motion refinements](#overview-feedback-and-motion). D6 as a whole awaits acceptance. D7 is on hold. The integrated development branch is `dev/d6-checkpoint`. Every migration, destructive operation, Merge, deployment and device-qualification gate retains its own approval requirements.

## Owner directions for Overview

These decisions supersede earlier layout examples for Overview. The owner authorized the compact shared forms and the deviations from the original board. Final visual acceptance and verification of the integrated candidate remain open.

- Use Emerald throughout the shared identity, with Light, Dark and System appearance. Respect legacy preference data, deliberately assigned habit colors, priority colors, overdue dates and status semantics. Preserve the greeting, local date, direct mobile Settings access and desktop Quick Actions. The serif greeting targets 72, 60, 48 and 38 CSS pixels across descending viewport widths. Let long names and Arabic text reflow.
- Keep three Daily Summary columns. Show **Tasks**, **Habits** and **Focus**, with descriptive accessible labels, aligned values, and 16px desktop or 14px mobile icons. Show the actual duration and enabled goal together, for example **1h 25m of 2h**. Hide the goal when disabled. Preserve meaningful recorded durations.
- Daily Summary uses the [approved Overview task workload](#daily-summary-task-workload). Habits use actual date completions and eligible habits. Focus uses verified time for the day.
- Top-align the independently sized task and habit panels. Let short lists determine height. Use continuous page scrolling for both panels on desktop and mobile. Preserve 84px clearance after the last mobile habit row. The previous equal-height panel treatment is superseded.
- Separate task completion from Details. Use a 4–6px title-to-metadata gap, independent High, Medium and Low treatment, and overdue styling on the date only. Keep hover, visible focus, touch, reduced motion and Undo behavior. Preserve the panel heading and divider when empty. Desktop uses the centered tinted icon treatment. Mobile uses a compact horizontal icon and message.
- Preserve habit eligibility, actual weekly counts above target, progress rings and Undo. Open measurable logging directly in a dialog or mobile sheet. Quick additions and a custom amount increment the total. Edit Total replaces it for the selected date. Keep the draft on failed writes.
- Quick Actions show **Task**, **Habit**, **Focus** or **مهمة**, **عادة**, **التركيز** with descriptive accessible names. Focus opens the destination without starting or interrupting a session.
- Share the creation forms across entry points. Task creation pairs title and Add, defaults to Medium, places expected sessions beside due date and collapses Tags and Description. Habit creation pairs icon and name, offers Yes/No and Measurable, puts Target beside Unit, and exposes selected weekdays or flexible days per week under Custom. Localize the live goal summary. Collapse Description and Start date, default to local today and reveal invalid fields. Preserve the edit workflows.

## Daily Summary, page scrolling and Quick Actions

**Product-owner-approved Penpot deviations for D6.** Use three equal desktop metric columns, matching type within each locale, and compact visual durations such as **0m of 2h**, **25m of 2h** and **1h 25m of 2h**. Use localized Arabic units and retain the expanded accessible description. Allow long values to wrap. Keep the existing duration and goal calculations.

Both panels follow page scrolling at every width. Top-align them and let each grow to its own content height. Preserve empty states, page scroll restoration and space for fixed navigation and the mobile Quick Actions control.

Use the approved Tasks checkbox, Habits sprout and Focus target from navigation. Focus opens its destination without starting a session. Anchor a subtle fade, scale and translation to the trigger, mirrored in RTL and opening upward on mobile. Rotate the plus 45 degrees. Use 240 ms for entry, 180 ms for exit and immediate state changes with reduced motion. Preserve native popover dismissal, keyboard access and focus return.

### Verification notes

- **Quick Actions after scrolling.** In a short desktop viewport during repeated Arabic habit entry, Chromium moved the page while the fixed, anchor-positioned popover was entering. The viewport moved before the panel caught up. The pointer hit a habit row underneath and native outside-click dismissal closed the menu. Use document positioning for the desktop popover so it follows its scrolling trigger. Keep the mobile popover fixed with the floating button. Retain native keyboard, Escape and outside-click behavior.
- **Existing desktop navigation assertion.** On both the preceding Daily Summary candidate and the refinement build, the four desktop shared-shell cases in [foundation.spec.ts](../e2e/foundation.spec.ts) fail in English and Arabic, Light and Dark. The test checks the active link’s inline-start border for **2px**. The link has **0px**. The visible indicator is a **3px** inline-start border on its `::after` pseudo-element in [app.component.css](../src/app/app.component.css). The shell design and assertion remain as reviewed. Reconcile the old assertion separately.

The product owner approved these refinements. D6 remains pending and D7 stays on hold.

### Shared overlay motion

Use the existing native modal and popover behavior. Centered dialogs, including the nested icon picker, fade and scale from 0.96 over 240 ms and reverse in 180 ms. Bottom sheets use 300 ms up and 220 ms down. Fade the backdrop separately. Keep the dialog modal during exit, block repeated actions and restore focus after dismissal. Hold the editor entrance while Quick Actions exits. Honor reduced motion immediately. The product owner reviews the integrated candidate before D6 acceptance.

### Dynamic creation forms

Use a shared 220 ms height transition and 180 ms fade for measurable targets, custom schedules, weekday and weekly count controls, and Additional details in both creation forms. Rotate the disclosure marker and fade updated goal text. Preserve drafts across switches. Exclude inactive controls from navigation, validation and submission. Reveal invalid fields immediately for focus. Respect reduced motion.

### Verification and outstanding issues

- Chromium covered 1440, 390 and 320 CSS pixels in English and Arabic, Light and Dark. All 12 combinations passed the form checks. The review included rapid reversals, reduced motion, keyboard access and draft retention. The mobile Task and Habit tests wait for sheet placement to settle before asserting its bottom edge.
- The targeted Playwright run passed 28 of 32 cases. Both failures below reproduced on desktop and mobile against the preceding overlay build. They are separate from the four shared-shell assertions above.
  - [Habit creation](../e2e/habits.spec.ts) expects Sunday to receive validation focus. The configured week starts on Saturday and the form focuses the first weekday. Verify the configured ordering when reconciling this assertion.
  - [Unit conversion](../e2e/d6-habits.spec.ts) expects the exact Overview text **1.234 / 1 L**. The approved compact label reads **1.234/1 L today**. The assertion stops the test before the remaining conversion and recovery checks.
- All 208 unit tests passed. Type checking, lint and production build passed. The initial bundle measured **425.48 kB**, **25.48 kB above the 400 kB warning budget**. The warning remains open.

## Daily Summary task workload

**Product-owner-approved deviation from Penpot.** The Tasks fraction now reflects the workload in Overview. Count each non-deleted task whose current status is completed and whose latest completion falls on the current local date. Add the number of pending rows in Today's Tasks to obtain the denominator. This includes overdue, due-today, undated and future-dated rows. Changing a due date alone does not change the count.

Use committed task records. Reopening restores a pending row, and repeating a completion counts the task once. Earlier completions drop out at local midnight. Deletion removes the task from both counts. Preserve completion events for Progress. The existing layout, ordering, Undo, Habits and Focus rules continue to apply.

With seven pending tasks, completing an overdue task and then an undated task changes **0 of 7** to **1 of 7** and **2 of 7**. Creating an eligible task yields **2 of 8**. Undoing the last completion yields **1 of 8**. The [Overview regression](../e2e/overview.spec.ts) covers this sequence with isolated records. D6 review remains pending and D7 stays on hold.

## Overview feedback and motion

**Product-owner decision.** The owner approved these Overview refinements on `dev/d6-checkpoint`. Approval covers this interaction change only. D6 acceptance remains open and D7 stays on hold.

- After a saved completion, show the inline check, “Task completed.” and Undo for four seconds. Hovering the receipt or focusing Undo pauses the countdown. Resume the remaining time when both conditions clear. Keyboard completion focuses Undo. A subsequent completion replaces the receipt and restarts the window.
- On successful Undo, restore the task in its normal sort position and announce the reversal to screen readers. Omit the visible reversal toast. Keep failed Undo errors and retry actions available. If another edit invalidates Undo, preserve the newer record and explain how to check Tasks. Completed tasks remain reopenable there after expiry.
- After a successful save, show “Task created successfully.” or “Habit created successfully.” for about four seconds, including when the item is outside today's list. Keep one localized toast at a time. Preserve focus, failed drafts and recovery actions.
- Show binary changes through the check and status, and measurable changes through the total and ring. Announce changes to assistive technology without adding visible success messages.

Use a 200 ms entrance and 150 ms exit for creation toasts. Fold the receipt over 200 ms and completed tasks over 200 ms. Expand restored and newly eligible rows over 220 ms. Use 180 ms for habit checks and 300 ms for progress. Animate only affected items after persistence. Skip motion for reduced-motion preferences, initial load, reload and unrelated updates. Preserve list identity, scroll position and keyboard access.

### Feedback and motion verification

The approval build passed with an initial bundle of **420.32 kB**, **20.32 kB above the 400 kB warning budget**. Keep the warning open and retain the existing budget. Type checking, source lint excluding generated output, scoped formatting and all 207 unit and integration tests passed.

The focused Chromium regression run had 34 passes and two planned mobile skips for the self-sized layout matrix and pointer hover. Isolated checks covered 48 combinations of 1440px, 390px and 320px, English and Arabic, Light, Dark and both System preferences, with normal and reduced motion. Additional fixtures exercised failed writes, retry, stale Undo, reload and reopening from Tasks.

Technical verification remains open. Repeat the clean-checkout checks below, reconcile the full browser matrix and OI-15 failures, and complete manual screen-reader, zoom, physical-device and migration checks. Keep the existing data-safety and release gates in force.

## Mobile Settings access

**Product-owner-approved Penpot deviation for mobile Overview.** Replace the Account icon and intermediate Local workspace menu with the existing Settings gear in the same 44px header target. A tap, Enter or Space opens the existing Settings sheet directly. Use **Settings** in English and **الإعدادات** in Arabic. The sheet keeps its local-storage explanation. Dismiss Quick Actions on opening and return focus to the gear after closing. Preserve the desktop sidebar, other destinations, storage and appearance controls. This decision supersedes the mobile Overview account-menu board. D6 awaits review and D7 stays on hold.

## Bundled habit icon registry

The owner requested an expanded picker. The exact inventory below is the **candidate for review**. Leaf is the default. The existing six identifiers and outline paths are retained. Circle remains readable for existing habits. The grid supports all categories, bilingual search, keyboard selection, immediate dismissal and focus return. It scrolls independently of the search, category and close controls. Review at 320px and 390px with 44px targets and both reading directions.

| Category | Bundled IDs |
| --- | --- |
| Health & Fitness | `walk`, `stretch`, `run`, `bike`, `weights`, `swim`, `pulse`, `sleep` |
| Learning & Productivity | `book`, `study`, `writing`, `computer`, `language`, `checklist`, `deep-work`, `ideas` |
| Food & Nutrition | `water`, `fruit`, `vegetables`, `meal`, `cooking`, `breakfast`, `coffee`, `milk` |
| Mindfulness & Spirituality | `meditation`, `prayer`, `mosque`, `faith`, `journal`, `breath`, `peace`, `moon` |
| Personal Care | `teeth`, `shower`, `hands`, `medicine`, `skin`, `hair`, `eyes`, `health-check` |
| Lifestyle & Creativity | `leaf`, `music`, `art`, `camera`, `garden`, `cleaning`, `games`, `craft` |
| Social & Relationships | `speech`, `phone`, `family`, `friends`, `gift`, `kindness`, `love`, `letter` |
| General | `star`, `goal`, `flag`, `calendar`, `clock`, `home`, `savings`, `travel` |

The [registry](../src/app/core/domain/habit-icons.ts) holds 64 selectable identifiers. The original six choices appear first in All. The other 58 are selected Tabler Icons v3.31.0 outlines, normalized to the shared stroke treatment. The [local SVG sprite](../src/app/shared/ui/doop-icons.svg) includes the MIT notice and attribution. No external icon service is needed.

### Storage and portability

IndexedDB v6 and Backup v3 keep their version numbers and record shape. Store the language-independent ID, never an external URL, SVG payload, label or filter position. A portable ID starts with an ASCII letter and contains up to 63 additional ASCII letters, digits, underscores or hyphens. Rendering uses the bundled registry. A valid, unrecognized ID uses Circle for display. Preserve its original key through unrelated edits and re-export. Reject malformed values during validation.

An earlier build with a fixed allowlist can reject a workspace or backup that uses newer keys. Keep a verified export before any downgrade. Use a compatible reader to restore it. Preserve the original file if validation fails. Forward-key handling provides no permission to change the storage schema or authorize production migration.

## Evidence and next decision

The scope is the shared creation experience and the Overview refinements. The integrated baseline also contains unfinished work on the other destinations, storage, recovery and qualification harnesses. The development snapshot retains the existing D5 data controls, including the guarded Merge path. Treat the earlier H8 migration and Merge restrictions as explicit release review items. This checkpoint makes no feature-flag, eligibility, deployment or public-release decision.

For a repeat check, use a fresh checkout and the committed lockfile. Run `npm ci`, `npm run typecheck`, `npm test`, `npm run lint`, `npm run format:check` and `npm run build`. Serve the production output on a dedicated loopback origin with application-route fallback. Set the Playwright browser cache path and the test URL to that origin. Run the two Chromium projects with one worker for the Overview spec, the picker spec and the Overview midnight fixture from the Habits spec. Use a new browser context per case.

The earlier isolated Overview picker exercise covered 24 layout combinations and a restore into a fresh workspace with all 64 IDs, legacy Circle and one future ID. Those fixtures and captures stay local. The repository includes the [Overview picker regression](../e2e/habit-icon-picker.spec.ts). Reconcile the current [integrated review](DOOP_D6_FINAL_INTEGRATED_REVIEW.md) and [open issues](DOOP_OPEN_ISSUES.md) before signing off. The owner checklist, hands-on accessibility and unresolved browser findings remain open.

### Checks on the staged development tree

The clean test copy came from the Git index. All 326 entries matched their Git blob hashes. It used a fresh offline lockfile installation with Node 22 and npm 12. The only reused test runtime was the browser binary cache. No local database, prior build, capture or previous dependency tree was copied into the checkout.

| Check | Checkpoint result |
| --- | --- |
| Type checking, lint, formatting | All passed in the isolated source tree. |
| Angular unit and integration suite | 207 passed in 22 files. |
| Production build | Passed. Initial 414.60 kB against the 400 kB warning budget. The earlier 399.54 kB measurement belongs to a previous build. |
| Overview Playwright | 23 passed, 1 intentional duplicate matrix skip on mobile, 0 failed in the completed Chromium desktop and 320px mobile run. The initial attempt failed to launch because its browser path was relative to the checkout. The retry used the installed browser cache with fresh contexts. |

The browser subset covers Overview panels, task-count eligibility, daily totals, focus recovery, popovers, measurable logging, failure recovery, local midnight and picker interaction. The full cross-browser suite, manual screen-reader checks, migration rehearsals and physical devices remain separate evidence. Preserve the historical OI-15 findings. Keep generated reports, storage profiles and raw captures outside Git.
