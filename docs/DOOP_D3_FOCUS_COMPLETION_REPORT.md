# Doop D3 — Focus completion

## Development scope

D3 uses the main IndexedDB v6 development application and Backup v3. It builds on the Phase 1 decisions recorded in the Phase 3 handoff, the interaction contracts, the H5 reports, the H8-I compatibility contract, and the D2 baseline. The v6 runtime, cycle, receipt and portable record formats remain the persistence boundary. All browser mutations in verification use disposable data.

## Timing and reporting

- Stop saves a Pomodoro as Interrupted in one transaction using the active session ID and verified milliseconds. Stopwatch still opens a confirmation and requires at least 60 seconds before saving. A completed Pomodoro advances the cycle once. Interrupted Pomodoros, saved Stopwatches and history corrections leave it alone.
- Verified evidence records active spans only. The local calendar split uses the time zone captured for the running interval, splits at midnight and UTC-offset changes, and preserves the recorded local dates when the workspace is viewed elsewhere. Timing review can save the verified checkpoint after a cold restart. An unknown gap contributes zero time.
- The shared `focusTotals` API accepts visible sessions, their evidence, and an inclusive local-date range. It returns focused seconds, verified milliseconds, the legacy aggregate contribution, and completed Pomodoros. The history service supplies consistent visible sessions and evidence from one read. The Focus summary uses the new totals. D4 owns duration goals and integration throughout Overview and Progress.
- Eligible legacy aggregate duration stays on its recorded completion date, with a visible coverage note in history. Legacy Interrupted records without intervals earn no time credit. D3 preserves the existing task session counter pending the OI-08 decision.

## History and recovery

- Task reassignment and unlinking change the historical association in place. The editor verifies the observed record and target task inside the transaction. Renamed or deleted tasks retain their saved historical titles.
- Deleting a session writes a revisioned Backup v3 tombstone. The original duration, task association, timing evidence and session remain available to backup. The committed tombstone removes the session from history and analytics. The immediate Undo checks the tombstone revision and workspace generation before restoring it.
- A task handoff selects without starting. Active Focus assignments preserve elapsed time and use the final task for the saved result. The next-task queue uses the existing device-local runtime and clears when consumed or when the queued task is deleted.
- Timer transitions compare the current active and cycle revisions transactionally. Retry after an interrupted write keeps the original stop instant. Retry after a lost completion acknowledgement reconciles the committed receipt without replaying the completion, cycle change or alert. An unconfirmed result blocks timer actions in its document.
- Automatic break reconstruction uses a verified live deadline. The next Focus session starts manually. Cold restart without a live witness enters timing review. A transaction that never committed before process termination can lose time since the last successful checkpoint. The existing checkpoint remains available for review.

## Alerts and accessibility

Focus and Break notifications and sounds have independent settings, and timer sounds share a volume control. Permission is requested from the Focus Settings dialog on an explicit action. Alerts are issued only from the tab that confirms the transition. Browser capabilities can limit delivery. Backup v3's qualified sound vocabulary supports Bell and Off. Additional choices require a portable vocabulary decision. Ambient playback retains its separate track and volume controls. [Browser notification permissions and mobile restrictions](https://developer.mozilla.org/en-US/docs/Web/API/Notifications_API/Using_the_Notifications_API) · [Web Audio playback restrictions](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Best_practices)

The Focus route keeps the existing layout, dialogs, English and Arabic strings, and semantic timer and status regions. D6 owns live Penpot comparison and hands-on assistive-technology checks. D7 owns physical-device verification of browser audio, notifications, background execution and termination.

## Implementation references

- Timing, recovery, cue dispatch and ownership. [Timer domain](../src/app/features/focus/domain/focus-timer.ts) · [Timer service](../src/app/features/focus/application/focus-timer.service.ts) · [Cue service](../src/app/features/focus/application/focus-cues.service.ts)
- Timing evidence, durable queue and history persistence. [v6 timing contract](../src/app/core/workspace-v6/focus-contract.ts) · [Development adapter](../src/app/core/workspace-v6/development-workspace.ts) · [Repository](../src/app/core/persistence/workspace.repository.ts)
- D4 integration interfaces. [Focus totals](../src/app/core/domain/focus-metrics.ts) · [Focus history service](../src/app/core/persistence/focus-history.service.ts)
- Main-app browser coverage. [D3 native suite](../e2e/d3-focus.spec.ts) · [Timer and break tests](../e2e/focus-m6.spec.ts) · [History and audio tests](../e2e/focus-m7.spec.ts)

## Verification

| Lane                                         | Result                                                                                                                                                                                                                                                                                                                |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit and integration, unfiltered `npm test`  | 200 passed in 21 files, including all 13 legacy migration cases. D2 recorded 196 passes. The new deterministic checks cover multi-date and paused allocation, both DST transitions, legacy eligibility and a canonical zero UTC offset. Existing transactional tests cover concurrent completion and long-break skip. |
| Production build and static checks           | Production build passed at **399.12 kB** initial against the unchanged **400 kB** warning budget. D2 recorded 393.10 kB. Type checking and lint passed.                                                                                                                                                               |
| Chromium Focus browser suite                 | 28 passed across D3, H5, H5-B, H5-C, M6 and M7 after automatic progression was fenced to the persisted owner. It included an actual Chromium restart and a process crash, retry of a lost acknowledgement, native audio playback, keyboard history operations and narrow Arabic Dark layouts.                         |
| Tasks, Habits and v6 development regressions | 9 Chromium passes covering D1 Tasks, D2 Habits, two native v6 development cases, the read-only v5 copy and canonical Backup v3.                                                                                                                                                                                       |

The midnight browser fixture saves an exact 50-minute Interrupted result. The first date receives 1,200,000 ms and the second 1,800,000 ms. A ten-minute pause receives zero. The result leaves the Pomodoro cycle empty. The test exports the retained session, timing evidence and deletion timestamp and requires a byte-identical canonical re-export from an independent native recovery database. Undo restores the original metric and history row after reload. The cold Stopwatch fixture credits 119 seconds on one date and 61 on the next, with no credit for the closed gap.

The browser suites used `DOOP_TEST_URL` pointed at the production build served over loopback. The Chromium Focus run selected `e2e/d3-focus.spec.ts`, `focus-h5.spec.ts`, `focus-h5b.spec.ts`, `focus-h5c.spec.ts`, `focus-m6.spec.ts`, and `focus-m7.spec.ts` with `--project=chromium-desktop --workers=1`. The regression run selected `d1-tasks.spec.ts`, `d2-habits.spec.ts`, and `v6-development.spec.ts` in the same project. WebKit and Firefox used the release browser projects. Static verification used `npm run typecheck`, `npm run lint`, scoped Prettier, and `git diff --check`.

Early attempts hit compilation and Windows path permissions. The build succeeded using an isolated output directory. A browser invocation used the default browser cache before the repo's browser path was set. The first fake-clock fixture froze workspace startup; the adjusted fixture controls instant and monotonic time with normal browser scheduling. The first UTC export exposed a signed-zero offset that the qualified serializer rejects. The application now stores canonical zero and exports the record without changing Backup v3 validation. Early browser runs also exposed a non-owner checkpoint race, corrected with owner checks at the timer service and transaction. Automatic approval review rejected dropping the owner check on timing witnesses, citing the risk of unverified peer influence. The final implementation keeps the check, with explicit review after a cold owner restart.

Three additional Chromium checks passed for the task handoff and cross-tab controls. A queued next task survives reload, and peer task deletion detaches it from a live timer. Undo and paused reload preserve the detached result. Cross-tab start, pause and resume remain synchronized. The Focus action consumes its task deep link so reopening the page cannot reapply a previous selection.

All four D3 Firefox cases passed outside the command sandbox after page-launch crashes inside it. The broader WebKit run recorded nine passes, two capability skips and two failures. The midnight test passed after waiting for the checkpoint to finish before keyboard Stop. The other failure exposed a race between persisting the selected task and pressing Start. The committed task selection is now visible before timer controls are re-enabled. Two targeted WebKit cases then passed, covering the failed association and reload of the queued task. Six final Chromium checks passed on the final build, covering the four D3 cases, queued task recovery and live task detachment.

The WebKit runner lacks the Web Audio APIs required by the two native ambient playback cases. Both passed in Chromium and skipped in WebKit based on runtime capability probes. The settings persistence and unavailable-audio path passed in both engines. Notification dispatch was instrumented with a test permission and notification API. Physical OS notification and audio output are D7 evidence.

## Approval gate

D4 can consume the verified daily and range totals after D3 approval. OI-03 and OI-04 remain in the roadmap. Open Focus items are extra portable cue choices, unattended uncertain-session policy, final live design and assistive-technology checks in D6, and physical delivery and device testing in D7. Work stops at D3 for review.
