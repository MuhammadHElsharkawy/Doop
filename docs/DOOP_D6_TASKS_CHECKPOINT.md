# D6 Tasks header and toolbar

The product owner approved the Tasks header, responsive layout and simplified controls on `dev/d6-checkpoint`. This decision supersedes the earlier visible counter strip, additional filters and Recently updated sort. D6 remains open and D7 stays on hold.

## Approved behavior

- Show the title and desktop Add task button or mobile floating plus. Keep counts available to screen readers. On mobile, open Settings through Overview. Desktop Settings remains in the sidebar.
- Keep search, Filter and Sort together. Use the desktop and mobile Penpot SVG paths. Mobile Filter and Sort have 44px targets and localized accessible names that include the selection. The desktop list has a border. Mobile sections follow the page scroll.
- Filter offers All, Pending, Completed and Overdue. Sort offers Due date, Priority, Recently created and Manual. Search combines with the selected status. Manual reordering requires an empty search and All, Pending or Completed.
- Both floating panels measure 204 × 208px at the standard text size, with 8px padding, four 48px rows and a 10px radius. Allow wrapping and scrolling when space is limited. Preserve keyboard selection, Escape, outside dismissal, RTL placement and reduced motion.

## Existing workspaces

On reading `doop.tasks.view`, discard saved due-date, priority and tag constraints and map `updated` to `dueDate`. Keep supported filter and sort choices, search text and group expansion. If writing the normalized preference fails, use the cleaned view in memory and surface the existing storage warning. Task metadata, timestamps, manual order, IndexedDB v6 and Backup v3 retain their existing contracts.

## Verification and open work

Type checking, lint, scoped formatting, 208 unit and integration tests and 32 targeted Chromium desktop and mobile regressions passed. The [compatibility tests](../e2e/d1-tasks.spec.ts) exercise legacy preferences and a portable round trip. Separate isolated checks covered 1440px, 390px and 320px in English and Arabic, Light and Dark, including search, persistence, keyboard navigation, rapid switching and reduced motion.

The production build passed with a **425.88 kB** initial bundle, **25.88 kB above the 400 kB warning budget**. The budget remains in force.

Before D6 sign-off, repeat clean-checkout verification, reconcile the [OI-15 browser matrix](DOOP_D6_FINAL_INTEGRATED_REVIEW.md) and the [four desktop navigation assertions](DOOP_D6_OVERVIEW_CHECKPOINT.md#verification-notes), and complete the remaining design comparison, screen-reader, zoom, device and migration checks. The navigation assertions expect a 2px link border while the approved indicator uses a 3px pseudo-element. Complete the [owner checklist](DOOP_D6_PRODUCT_OWNER_REVIEW_CHECKLIST.md) before opening D7.
