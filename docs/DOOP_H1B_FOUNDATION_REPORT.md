# Doop H1-B shared foundation

8 December 2026 · Implemented on `main` from `4a167e0f2e13fd2df0a2deac8aa3ad7dd1626466`.

## Implementation and compatibility

The approved Phase 3 single-Emerald direction now drives all three appearance modes. The old selector and its localized labels are gone. Light, Dark and System still use the same persisted appearance field. The CSS switches System live with the device preference. Neutral Charcoal, shared semantic colors and focus/interaction states are defined in one stylesheet. Four locally bundled font families implement the English and Arabic display and UI roles. The production build ships the original SIL Open Font License notices and loads the needed subsets without a third-party request. [Design tokens and typography](DOOP_DESIGN_SYSTEM_FINAL.md) · [Google Fonts sources](https://github.com/google/fonts/tree/main/ofl)

The five lazy routes use the same links in a 208px desktop rail, a 68px rail at the tablet fit threshold when automatic collapse is active, and a mobile dock with a 56px base height plus the device safe area. Active icons are filled and have a desktop leading mark or a mobile underline, and their links retain `aria-current`. Arabic mirrors the rail and dock order. Desktop Settings opens from the rail. Mobile uses an Account disclosure on the shared header so Settings remains reachable from every route. Overview's 44px desktop and 54px mobile plus controls use one action list and the existing Task and Habit editors. Start Focus navigates without starting the timer. [Primary boards and responsive references](DOOP_DESIGN_INVENTORY.md) · [Shell interaction contracts](DOOP_INTERACTION_CONTRACTS.md#shell-and-overview)

Settings keeps the native dialog and its focus return, with a 620px desktop overlay and a bounded, full-width mobile sheet. Appearance, week start and language render first. The shortcut guide, existing data controls, Focus and audio preferences remain available below. Week start offers Saturday, Sunday and Monday using the existing validated field. A stored null displays Saturday and remains null until the user selects a value. Existing exact week-start values survive. The preference is persisted for use by a future calendar/reporting implementation. [Settings and reliability](DOOP_RELIABILITY_ACCESSIBILITY.md#accessibility-acceptance-matrix)

Legacy palette values are retained in v5 metadata, the local appearance cache and backup v2 for compatibility. They have no rendering hook. Existing language and appearance are read independently, and preference writes preserve unrelated fields. Week-start edits use the existing settings transaction and patch only that property. Tests exercised all six old palette values and verified that an existing v5 workspace retained its metadata, appearance, language and unrelated settings after a week-start change. No database schema, repository model, backup format or migration logic changed. No real profile was opened, cleared, reset or migrated.

## Changed files

| Area                           | Files                                                                                                                                                 |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shared CSS and bundled type    | `src/styles.css`, `src/fonts.css`, 19 WOFF2 subsets and four OFL notices in `src/fonts/`, `angular.json` for shipping the notices                     |
| Shell and shared overlays      | `src/app/app.component.{ts,html,css}`, `src/app/shared/ui/dialog.component.{ts,css}`, `src/app/shared/ui/icon.component.ts`                           |
| Localization and compatibility | `src/app/core/localization/localization.service.ts`, `src/app/core/preferences/preferences.service.ts`                                                |
| Overview shared action entry   | `src/app/features/overview/overview-page.component.{ts,html}`                                                                                         |
| Settings                       | `src/app/features/settings/settings.component.{ts,html,css}`, `settings-messages.ts`, `workspace-settings.component.{ts,html}` in the same feature    |
| Tests                          | `e2e/foundation.spec.ts`, `e2e/shell-actions.ts`, and `e2e/{app,focus-m7,focus-storage,habits,overview,progress,release,settings-data,tasks}.spec.ts` |

The initial worktree had no tracked edits and had eleven pre-existing untracked handoff/baseline files. The checkpoint captured HEAD, exact Git status, staged/unstaged binary diffs and 149 SHA-256 hashes under the existing ignored path `.angular/h1b-checkpoint/`. The tracked baseline is recoverable from its existing commit. No branch, index or commit changes were required. The pre-existing documents were preserved.

## Visual verification

Loaded the authoritative Phase 3 working page through the read-only Penpot connector. Compared the live Penpot layer names, geometry and colors and the handoff inventory against running Chromium captures. The reference set covered Overview, its Arabic Dark mobile state, 320px Account, the Dark swatches, desktop Settings, mobile Settings and the 768px compact-rail specimen. Direct Penpot raster export stopped responding and the fallback browser host was unavailable. Comparison used the retrieved native layer data and the running app captures. [Phase 3 source and board variants](DOOP_DESIGN_INVENTORY.md)

| Running app coverage                                  | Findings                                                                                                                                                                                                                             |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1440 desktop Overview, EN/AR Light/Dark               | Matched rail width and canvas/shell color roles, logical rail edges, filled current icons, leading marker and the desktop plus target. The 768px browser checks exercised the compact rail in both languages.                        |
| 390 and 320 mobile Overview, EN/AR Light/Dark         | The five dock items stayed usable with no horizontal overflow. Confirmed the Arabic order, underline, Account access, FAB and dismissible menu. The browser test reported a zero safe-area inset. The Penpot specimen includes 24px. |
| Desktop Settings and 390/320 sheets, EN/AR Light/Dark | Checked all four font families loaded, presentation mirrored, the panel stayed in bounds, keyboard focus started on Close and returned to the opener after Escape. Recorded 24 screenshots under `test-results/h1b-shell/`.          |

Intentional differences include the retained Overview heading and contents, native selector controls, icon paths adapted within the existing code icon set, and legacy shortcut/data/Focus and sound content in Settings. Existing functionality remains available through H1-B. Actual system zoom, screen reader, physical handset safe areas and final visual parity remain unverified.

## Verification results

PowerShell commands used the installed Node `22.22.3` and npm `12.2.0`. The browser server bound only to loopback. Playwright used temporary browser contexts and synthetic data. The four unit and three metadata-upgrade cases excluded in H1-A and the four browser cases across each project remained excluded here. The filter avoids executing legacy database migrations per this milestone's data boundary.

```powershell
npm.cmd run build -- --configuration production --output-path dist/doop-h1b
npm.cmd run typecheck
npm.cmd run lint

$files = @(git diff --name-only --diff-filter=ACM)
$files += @('src/fonts.css','e2e/shell-actions.ts','e2e/foundation.spec.ts','docs/DOOP_H1B_FOUNDATION_REPORT.md')
node node_modules/prettier/bin/prettier.cjs --check @files

$env:VITEST_MAX_WORKERS = '1'
npm.cmd test -- --filter='^(?!.*(?:upgrades a v3 workspace|installs the unique index on upgrade|upgrades v2 databases|rolls back a failed migration)).*$' --exclude='**/workspace-metadata-upgrade.spec.ts'

npm.cmd run dev -- --configuration production --host 127.0.0.1 --port 4203
```

In a separate PowerShell process:

```powershell
$env:DOOP_TEST_URL = 'http://127.0.0.1:4203'
$env:PLAYWRIGHT_BROWSERS_PATH = (Resolve-Path .playwright-browsers).Path
$env:DOOP_CAPTURE_SHELL = '1'
npm.cmd run e2e -- e2e/app.spec.ts e2e/foundation.spec.ts e2e/release.spec.ts --workers=2 --output=test-results/h1b-shell
```

For the full selected browser matrix, a fresh run set the same URL and browsers path, enabled `$env:DOOP_RELEASE_BROWSERS = '1'` and used:

```powershell
npm.cmd run e2e -- --workers=3 --output=test-results/h1b-full --grep-invert='blocked migration|legacy upgrade fails|after a v3 upgrade|repairs existing v4 metadata'
```

| Check                         | Result                                                                                                                                                                                                                    |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Production build              | Passed. Initial raw bundle **392.83 kB**, below the 400 kB warning budget and 450 kB failure budget. Estimated initial transfer **101.03 kB**. Separate WOFF2 assets total 411,164 bytes across all families and subsets. |
| Typecheck and lint            | Passed. Includes Angular template checks and E2E TypeScript.                                                                                                                                                              |
| Changed text-file formatting  | Passed. The scope excludes the eleven pre-existing documents from H1-A.                                                                                                                                                   |
| Vitest/repository integration | **64 passed across 11 files**, matching H1-A. Four cases filtered from those files and three metadata-upgrade cases excluded.                                                                                             |
| Focused Chromium              | **28 passed** across the desktop and mobile projects.                                                                                                                                                                     |
| Full browser matrix           | **186 passed, 70 failed** across 256 selected cases. Playwright exited 1.                                                                                                                                                 |

| Project          | H1-A                | H1-B                | Classification                                                                                                                                                                                                                             |
| ---------------- | ------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Chromium desktop | 59 passed           | 64 passed           | All baseline and five foundation cases passed.                                                                                                                                                                                             |
| Chromium mobile  | 59 passed           | 64 passed           | All baseline and five foundation cases passed.                                                                                                                                                                                             |
| Firefox desktop  | 59 failed           | 64 failed           | Same startup failure in every case, `browserContext.newPage: Target crashed`. The five added cases were also blocked before app assertions.                                                                                                |
| WebKit mobile    | 52 passed, 7 failed | 58 passed, 6 failed | All five added cases passed. Six baseline failures reproduced: three Chromium-only CDP fixtures, one Focus history empty-state assertion and two audio assertions. The previously intermittent Stopwatch recovery case passed in this run. |

The only changed test expectations account for the approved appearance policy and the new Account and Overview entry points. Existing workflow and rollback assertions were retained. Failure traces are under `test-results/h1b-full/`. The application server, build outputs, browser traces and Chromium screenshots used ignored/test paths. `git diff --check` passed, and the dependency manifests, lockfile, database layer and pre-existing docs were unchanged.

## Remaining gates

- This boundary covers shared foundation. Task Details, manual order, expanded habit tracking, Focus evidence and duration goals, reporting calculations and destructive Settings work remain milestone-owned.
- Week-start reporting needs the historical eligibility and week rules from H4/H6. Doop still preserves older palette data on backup v2. Any future format mapping belongs to the data safety milestone.
- OI-05 still blocks public release. Export can generate a backup past the restore budget. H2 requires portable round-trip evidence, operation reconciliation and owner-approved legacy mappings before changing data semantics.
- Firefox startup and existing WebKit baseline failures are release verification gaps. H1-B stops for product-owner review.
