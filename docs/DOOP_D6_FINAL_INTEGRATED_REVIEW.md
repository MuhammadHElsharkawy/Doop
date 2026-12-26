# Doop D6 — Final integrated review

**Historical evidence.** The [D6 Overview checkpoint](DOOP_D6_OVERVIEW_CHECKPOINT.md) records the current candidate and its verification. Earlier build sizes, local captures and test counts below refer to their respective runs. Local evidence paths require separately retained, sanitized artifacts.

The main IndexedDB v6 development app includes both approved Habits decisions. The D6 product-owner gate remains open. The running application is available on the local review port, and the screenshots and destination checklist are ready. Live Penpot comparison, hands-on assistive-technology review and the final regression disposition still affect readiness for D7. [Owner checklist](DOOP_D6_PRODUCT_OWNER_REVIEW_CHECKLIST.md) · [Design and accessibility audit](DOOP_D6_DESIGN_ACCESSIBILITY_AUDIT.md)

## Habits decisions

**Measurable units.** Supported exact metric conversions carry today’s amount at the existing three-decimal precision. Incompatible or unrepresentable conversions require explicit confirmation. Today’s amount then restarts at zero, and today’s completion and active weekly progress recalculate from that value. Habit Details shows previous amounts in their original units. Earlier dates retain their original effective configuration and remain correctable. Backup v3 preserves the earlier same-day quantities in an optional field on the occurrence. The current v3 reader accepts older files. Earlier exact-allowlist readers may reject a D6 file containing the new field.

**Weekly targets.** The active week updates immediately. A covered closed week uses its last effective flexible-weekly target, inclusive of the day it closes. Every eligible successful date contributes once. Consistency credits the ratio up to 100%, while visible progress retains the actual count. The weekly result is available across dates in the covered week and contributes once to the aggregate. Existing incomplete-week eligibility stays in place. Changing week start recomputes the week boundaries and selects the final applicable historical target for each new window. Later edits do not replace earlier effective targets.

## Integrated requirements review

| Destination                   | Evidence and acceptance boundary                                                                                                                                                                                                                                                                                                                |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Overview                      | Local-date summary, all pending tasks, eligible habits, shared quick actions and immediate updates have D4 and D6 browser coverage. The owner still needs to check desktop panel scrolling and the mobile arrangement against the live design.                                                                                                  |
| Tasks                         | Native tests exercise creation, Details, task attribution to Focus, completion events and Progress, ordering, deletion and Undo, and draft replay. OI-08 remains for the wording and eligibility of the Task Details session counter.                                                                                                           |
| Habits                        | D2 coverage for daily, weekday and flexible-weekly modes, exact measurable amounts, corrections, cutoffs and deletion carries forward. D6 adds exact conversion, non-equivalent reset, historical weekly targeting and original-unit recovery.                                                                                                  |
| Focus                         | D3 coverage includes timing evidence, interrupted saves, paused-time exclusion, recovery and committed cues. The integrated journey links a task and a completed Focus session to Progress. The Bell, Chime and Soft tone options and the independent settings have browser coverage. Audible output and real background delivery stay with D7. |
| Progress                      | D4 dimensions carry forward. Integration exercises task completion events, eligible Focus time, the accessible data table and cross-tab habit corrections. D6 adds finalized mixed-target weekly consistency and preserves incomplete weeks.                                                                                                    |
| Settings, backup and recovery | The D5 safety gates remain in place. Native tests use disposable workspaces to check Replace, Merge, rollback, receipts and old files. A real OS safety picker, unresponsive-tab override approval and public qualification remain separate gates.                                                                                              |

This review used disposable data on loopback. The live comparison and deployment gates remain open.

## The seven D4 and D5 fixture failures

The six older Focus tests assumed the main route would open or mutate the legacy database, or injected a fault into a legacy physical store. The v6 tests now explicitly select the read-only adoption profile, assert the original v3 or v4 source stays unchanged, and inject the temporary Focus fault at the v6 runtime record. Invalid legacy settings block adoption until the source is repaired. The seventh test seeded a v5 task store before opening main v6 Details. It now creates the task in the live workspace, injects the v6 write failure, and checks that the local priority draft survives refresh. These corrections preserve the application’s generation and data safety checks.

Another retry reproduced a Chromium workspace lock surviving a peer tab’s close. The operation stayed blocked, so the unsaved draft remained protected before closing. D6 releases that document’s lock when it receives a permanent-unload event and keeps it for a back-forward-cached document. The final Chromium and WebKit tests passed both the live-peer refusal and the successful retry after lock release. Browser lifecycle events vary, so the native coordination gate remains authoritative. [MDN pagehide](https://developer.mozilla.org/en-US/docs/Web/API/Window/pagehide_event)

The cue restore test found that storage and export preserved Chime and Soft tone while the freshly rendered Settings selectors showed Off. D6 binds the stored choice to the options themselves so they reflect the committed value after rendering and restore. The restore assertion passed in Chromium desktop and mobile, Firefox, and WebKit.

## Verification

- All **207 unit and integration cases** passed in 22 files. All 13 legacy migration cases ran. TypeScript and lint passed.
- The four qualified Chromium portable-harness checks passed, covering mixed workspaces, v1/v2 adoption, the 64 MiB boundary, stale writers and transactional rollback.
- The focused final-candidate runs passed all 15 selected cases each in Chromium desktop, Chromium mobile and Firefox desktop. The combined Chromium and WebKit run finished with 41 passes and four WebKit failures. All four WebKit cases passed on focused retries. These verified v3 adoption, historical habit correction, the full unit-change and restore flow, and v4 adoption with the timer owner pausing and the peer observing on foreground.
- The D6 production build reports **399.55 kB** initial raw size against the unchanged **400 kB** warning budget. The D5 baseline was 398.26 kB.
- The layout audit produced representative desktop and mobile screenshots and measured reflow, landmarks, accessible labels and sample target sizes. The browser-based contrast test passed for the sampled text, focus and control border pairs in Light and Dark.
- The native Habits test passed exact conversion, confirmed restart, peer updates, correction of an earlier date, Backup v3 export and restoration into a verified empty workspace.
- Scoped formatting and whitespace checks passed. Repository-wide formatting still reports nine pre-existing handoff and design documents outside the D6 changes.

### Full browser matrix

The full suite ran on the initial D6 build and was supplemented by focused retries against the later build. Firefox ran outside the restricted browser sandbox against loopback disposable data.

| Browser profile  | Expected | Unexpected | Skipped |
| ---------------- | -------: | ---------: | ------: |
| Chromium desktop |      137 |         64 |       4 |
| Chromium mobile  |      135 |         56 |      14 |
| Firefox desktop  |      130 |         67 |       8 |
| WebKit mobile    |      119 |         69 |      17 |
| **Total**        |  **521** |    **256** |  **43** |

The largest clusters include older Task field and Focus reliability fixtures, with additional application and test timeouts. The review confirmed obsolete database assumptions in the seven carried fixtures, outdated metric and privacy assertions, and the permanent-unload lock defect. Focused retries also passed the D4 measurable and duration-goal journeys that had failed in the full run. The remaining unexpected outcomes require disposition before the matrix can serve as a release gate. [Chromium and WebKit results](../test-results/d6-matrix.json) · [Firefox results](../test-results/d6-firefox.json)

The earliest build rejected an ES2023 array method under the repo’s ES2022 target. The compatible loop passed typecheck and build. Browser retries corrected obsolete metric and restore labels, a calendar locator, and assumptions about peer visibility. Chromium tests also reproduced and verified the permanent-unload lock fix. A short-lived retry command had an unsupported timeout switch. The same WebKit cases ran with explicit settings in a temporary Playwright configuration.

## Readiness

D6 remains at the product-owner gate. The live reference is connected and the comparison is partial. The remaining visual states, hands-on accessibility, browser results and owner review still affect sign-off. D7 owns physical-device qualification and native safety-file durability.

## Final corrections and acceptance evidence

- The original 256 outcomes remain in the two original reports above. The linked triage maps every outcome to its project, fixture, error signature and diagnosis. Repeated obsolete v5 physical-store reads, fault injections, generation fixtures, goal text and cross-engine CDP assumptions account for the confirmed fixture clusters. Remaining timeouts and unmatched assertions stay open until independently explained. [Original outcome index](../output/playwright/d6-accept/original-regression-triage.json)
- Independent Chromium samples reproduced the Task and Focus v5-store failures. The corrected fixtures now check v6 records, temporary write failures, revision conflicts, stale selection fencing and legacy-source preservation. A mobile action case passed in isolation and remains tracked where its original failure lacks an explanation.
- The first Task rerun passed 42 of 44 cases. The two outstanding cases expected the retired session-count goal. The subsequent affected Chromium run passed 81 of 85 cases. Its remaining failures covered Task estimate editing, an Arabic recovery locator that matched two alerts, invalid legacy-copy feedback and keyboard focus after an uncertain timer state. The two domain failures led to explicit invalid-copy feedback and focus on the timing-review action. The original logs and traces were preserved. [Task first rerun](../test-results/d6-accept-task-first.json) · [Affected Chromium run](../test-results/d6-accept-affected.json)
- The live Overview board confirmed the summary framing, metric typography, quick-action shape and relative panel widths. The desktop application was aligned to that reference. The narrow Progress reporting cards also reproduced horizontal overflow with doubled text. They now allow long labels and values to wrap inside the available width. [Design and accessibility evidence](DOOP_D6_DESIGN_ACCESSIBILITY_AUDIT.md)
- The full four-profile rerun started before the narrow Progress, legacy-copy feedback and Focus keyboard fixes. Results for that build and any focused checks for the final build must be read separately.

| Original failure signature                        | Outcomes | Disposition                                                                                                          |
| ------------------------------------------------- | -------: | -------------------------------------------------------------------------------------------------------------------- |
| Legacy IndexedDB store and physical fault targets |      105 | Independently reproduced in Task and Focus. Current fixtures now use the native v6 storage contract where corrected. |
| Legacy Focus profile and physical fault targets   |       11 | Explicitly select and verify the legacy copy profile where applicable.                                               |
| Retired labels or session-count goal              |       17 | Use the committed activity and current duration-goal UI in corrected cases.                                          |
| Chromium-only fixture on another engine           |        4 | Gate CDP by capability. Run portable assertions on the other engines.                                                |
| Browser launch or resource failure                |        2 | Track as environment evidence.                                                                                       |
| Native storage API failure                        |        1 | Keep open pending reproduction. Safety-file verification stays required.                                             |
| Timeout or navigation                             |       50 | Keep open until reproduced or explained.                                                                             |
| Other assertion or state mismatch                 |       66 | Keep open unless supported by the associated source, trace and retry.                                                |

The final build passed all **207 unit and integration tests**, including all 13 migration cases, TypeScript and lint. It measures **399.55 kB** initial raw against **400 kB**. The final-candidate browser audit recorded 30 layout samples with one visible main landmark each. The populated Progress 320px sample with doubled root text now fits. The targeted Chromium run verified legacy-copy feedback, timer recovery focus, Task estimate validation and sampled contrast. One Arabic recovery assertion still used the retired daily-summary label after the page had recovered and focus had returned to main. That assertion now uses the current translated heading. [Targeted retry](../test-results/d6-accept-final-targeted.json) · [Layout before fix](../output/playwright/d6-accept/application-audit-before-reflow-fix.json) · [Layout after fix](../output/playwright/d6-accept/application-audit.json)

The focused Firefox run passed nine cases, including keyboard recovery, legacy adoption and five mobile Task checks. The Task fixtures retain a nominal 44 CSS pixel minimum with a 0.001px allowance for engine measurement precision. Arabic storage recovery initially bypassed the injected failure on WebKit. A scoped IndexedDB prototype gate now makes the fault persist until the test explicitly enables storage. The keyboard recovery passed on Chromium desktop and WebKit afterward. [Firefox retry](../test-results/d6-accept-firefox-targeted.json) · [Initial Arabic retry](../test-results/d6-accept-arabic-retry.json) · [Scoped fault retry](../test-results/d6-accept-storage-gate.json)

The Habits fixtures now use the shared navigation, inline duration goal, v6 rule insert and actual desktop scrolling panel. The affected retry passed in both Chromium profiles. The seven-habit Arabic WebKit journey timed out under the default 30 seconds and passed in 90 seconds with a larger isolated diagnostic limit. Keep the default-matrix timeout open. [Fixture retry](../test-results/d6-accept-fixture-second.json) · [WebKit diagnostic](../test-results/d6-accept-webkit-rtl-observation.json)

### Full correction rerun

| Browser          | Expected | Unexpected | Skipped | Did not run |
| ---------------- | -------: | ---------: | ------: | ----------: |
| Chromium desktop |      189 |         14 |       4 |           0 |
| Chromium mobile  |      182 |         11 |      14 |           0 |
| Firefox desktop  |      166 |         27 |      10 |           4 |
| WebKit mobile    |      116 |         72 |      19 |           0 |
| **Total**        |  **653** |    **124** |  **47** |       **4** |

Chromium and WebKit also recorded two worker teardown errors outside the per-test counts. WebKit reported 51 timeouts and 21 other unexpected outcomes. Its unexpected count increased from 69 to 72. The full correction run preceded several targeted fixes, including the Task measurement tolerance, the Arabic recovery fixture and the final application patches. The targeted results supplement the full run. OI-15 remains open, with the original matrix, full retry and trace evidence retained. [Chromium and WebKit correction run](../test-results/d6-accept-matrix.json) · [Firefox correction run](../test-results/d6-accept-firefox.json) · [Original and retry comparison](../output/playwright/d6-accept/matrix-comparison.json)

The final targeted runs verified the shared Overview Task editor, keyboard focus, soft deletion and the v6 tombstone on Chromium desktop and mobile and Firefox. The failed-preference fixture now injects the write fault into the v6 control record. Both Chromium profiles showed the intended warning. The Progress scenario verified retained and deduplicated task completion activity, the live duration-goal change, and zero totals after a committed protected reset. It reproduced the safety refusal while the other workspace tab remained open. [Task journey](../test-results/d6-accept-task-tombstone.json) · [Firefox Task journey](../test-results/d6-accept-task-tombstone-firefox.json) · [Preference retry](../test-results/d6-accept-core-fixtures-final.json) · [Progress and reset evidence](../test-results/d6-accept-current-retry.json)

An independent event trace reproduced the WebKit inline-date cluster. Windows WebKit rendered the native date control as a text field. Filling it emitted input, then blur emitted a trusted change and saved the date. The fixtures now blur this text fallback before asserting persistence, while the native date input continues to commit on selection. Seven WebKit cases passed with the standard timeouts, covering save and clear, failed-write recovery, queued values, revision conflicts and draft review. The wider WebKit timeout cluster remains open. [Event reproduction](../output/playwright/d6-accept/date-event-reproduction.json) · [WebKit date regression retry](../test-results/d6-accept-webkit-date-contract.json)

## Live Penpot alignment follow-up

The connected Phase 3 working page supplied the navigation and summary vectors and the primary layout references. The application now follows the reference more closely across desktop and mobile navigation, Overview, Tasks and Habits rows, the Focus timer, Progress summary and Settings. Shared editor sheets use the reference heading and action treatment on mobile. The owner can review the remaining visual differences and the approved features that use existing components. [Design and accessibility audit](DOOP_D6_DESIGN_ACCESSIBILITY_AUDIT.md) · [Owner checklist](DOOP_D6_PRODUCT_OWNER_REVIEW_CHECKLIST.md)

- The first targeted Chromium run recorded 49 passes, five failures and two desktop-only skips for mobile calendar cases. Four failures came from assertions tied to the previous icon markup and selected-date placement. The remaining desktop Focus pause case passed on the full targeted retry. Its first failure stays recorded.
- The final Chromium targeted run passed 54 with two skips. Firefox passed four and WebKit passed six. These runs cover loaded navigation shapes and active states, platform settings, keyboard and contrast checks, 320px and 390px calendar interaction, Focus recovery and integrated reporting. The original full-matrix findings remain tracked. [Initial Chromium run](../test-results/d6-penpot-chromium.json) · [Chromium retry](../test-results/d6-penpot-retry.json) · [Firefox](../test-results/d6-penpot-firefox.json) · [WebKit](../test-results/d6-penpot-webkit.json)
- All 207 unit and integration tests passed, including the 13 migration cases. TypeScript and lint passed. An intermediate initial build measured 400.39 kB. Moving the shared record-action and editor-sheet styles into the feature routes brought the final build to 399.54 kB.
- Screenshot review found a square outer mask on the segmented Focus ring. The corrected ring and approved Focus Settings icon were captured again. Six focused Chromium checks passed on that revision. [Focus and navigation checks](../test-results/d6-penpot-focus-final.json)
