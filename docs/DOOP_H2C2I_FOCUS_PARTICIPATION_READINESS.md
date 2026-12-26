# Doop H2-C.2I Focus participation and v6 readiness

**Decision · No-go for production v6 integration.** An isolated compatible cohort can establish idle, fence a former owner and recover the outcome of a committed Focus operation. The deployment still lacks evidence that a real v5 profile contains only participating clients. Recovery with unresolved timing also needs a product-approved path. Production remains on v5, with Protected Replace and Merge disabled.

## Participation and final gate

The `/__focus-participation` route shares the disposable H2-C.2H bundle and explicitly requires the loopback test origin, path and token. It uses the existing v5 metadata store. Before a compatible document can issue Focus commands, it registers a per-document identity with the exact `focus-handoff/1` protocol. Its membership and workspace generation live in the handoff record. This is a registry of compatible participants. It cannot enumerate browser tabs or IndexedDB connections, detect silent legacy clients or prove a closed population. Independent cohort evidence is injected only in controlled tests. [Prototype](../e2e/legacy-cutover/focus-handoff-entry.ts) · [H2-C.2H handoff](DOOP_H2C2H_FOCUS_HANDOFF_REPORT.md)

1. The coordinator writes one handoff request. It freezes ordinary registration and new Focus starts. A participant explicitly acknowledges that exact request in a fenced transaction. An acknowledged client loses its Focus write authority. An idle peer may acknowledge while another tab still owns the session.
2. The compatible owner resolves the active state and acknowledges idle only after pending input, missing completion acknowledgement and pending breaks are resolved. A missing acknowledgement keeps the gate closed. The registry uses no heartbeat expiration and does not depend on a notification channel.
3. The seal binds the request to the committed workspace revision and generation. It requires all nonretired roster members to acknowledge, no unresolved owner, and an idle persisted active/cycle snapshot.
4. Preflight checks the seal on the opened v5 handle. Native v6 upgrade waits for existing connections to close. After the exclusive upgrade transaction starts, the verifier rechecks the request, roster, revision, generation and persisted Focus state immediately before the marker write.
5. Compatible writes proceed only after the actual opened v6 connection and committed marker verify. The catalog version supplies diagnosis alone. A blocked connection, changed proof, read error, missing marker or inconsistent authority leaves write admission closed. [v6 verifier](DOOP_H2C2F_V6_MIGRATION_PROTOTYPE_REPORT.md) · [Rollout plan](DOOP_H2C2E_V6_MIGRATION_ROLLOUT_PLAN.md)

Real historical build `4a167e0f2e13fd2df0a2deac8aa3ad7dd1626466` cannot participate in this protocol. The H2-C.2H regressions exercise an untrusted historical cohort and a real old writer starting and pausing Focus during a blocked native upgrade. Late persisted Focus aborts the upgrade and survives in v5. After a verified v6 commit on the disposable origin, the pinned v5 build receives `VersionError`. Native exclusion proves that old connections can no longer write to that upgraded database. It cannot establish the outcome of an unsaved in-memory result from a historical tab that disappeared before the upgrade. [Legacy cutover](DOOP_H2C2G_ROLLOUT_REHEARSAL_REPORT.md)

## Abandoned owner recovery

The prototype exposes one explicit operator action for committed outcomes. It requires the exact request, old owner ID and stable session ID. In one v5 transaction it verifies the source owner, generation, unconfirmed receipt, history, exact cycle and absence of active runtime or another pending operation. It retires the old compatible identity and admits the recovery document with narrowly scoped owner authority. A previously unregistered recovery document can enter only through this verified transaction. The receipt, history, timing, settings, generation and cycle stay intact. A competing or repeated recovery loses the transactional check. Read-only reconciliation remains available. A stale owner that resumes cannot write, confirm or acknowledge.

Recovery clears only the outstanding completion acknowledgement. If a break is pending, the recovery document must resolve it through the existing Focus workflow before acknowledging idle. The tests use an explicit short-break Skip and assert one original cycle increment. The migration never completes, skips or ends Focus itself.

| Reason owner is unavailable                              | Evidence and action                                                                                                                                                                                                                            |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Receipt, history and cycle agree                         | Inspect the committed result and explicitly request transfer. Preserve existing history and cycle. Resolve any pending break using existing controls and run fresh preflight.                                                                  |
| Persisted pending input but no receipt                   | Preserve input and active state. A surviving owner can retry using the existing transaction semantics. An abandoned pending operation remains blocked until a separately approved recovery can prove whether the result can be applied safely. |
| Running, paused or break runtime                         | Keep the stored session intact. Return the user to Focus for approved controls and review. The prototype does not transfer unresolved active ownership or infer progress.                                                                      |
| Uncertain timing, invalid owner or inconsistent evidence | Keep v5 and all evidence. Use the approved Focus/recovery review for any verified duration. If review cannot establish idle, postpone cutover. Timeout, wall time, absent response and unprotected reset do not authorize recovery.            |
| Unacknowledged idle participant                          | Keep cutover blocked and prompt the user to return to the participating tab. Permanent loss of a registered idle document still needs an approved revocation/re-enrollment policy and evidence that no buffered command can bypass its fence.  |

The approved Completed and Interrupted semantics remain unchanged. The prototype demonstrates receipt recovery only for a verified Completed Pomodoro. The existing repository records and reporting semantics for other outcomes remain untouched. [Focus rules](DOOP_INTERACTION_CONTRACTS.md#focus) · [Recovery requirements](DOOP_RELIABILITY_ACCESSIBILITY.md)

## Tests and data integrity

- Multiple enrolled documents require individual acknowledgements. A tardy tab and a queued compatible start cannot bypass a pending request. One stale identity cannot write after retirement. Generic compatible v6 writes fail before proof and succeed after proof.
- The combined run includes H2-C.2H cases for concurrent owners and coordinators, lost responses, known abort, stale generation, injected read error, suspended owner, process restart and historical late writes. No transaction relies on cross-tab notifications.
- Abandoned running, paused, pending, break and invalid-timing fixtures remain unchanged when recovery lacks qualifying proof. The matching receipt case preserves the one 1,500-second Completed record, its task association and March 8 UTC reporting date after a March 7 start. Duplicate recovery does not change the workspace revision or history. The cycle receives no duplicate credit.
- Chromium terminates a separately owned disposable profile during a staged completion and again after a committed response loss. These are real process termination tests. The staged branch verifies rollback to the existing pending latch and an absent receipt. The committed branch verifies the same receipt after restart, then an explicit transfer and verified cutover. The H2-C.2H injected quota/read failures and acknowledgement loss remain simulation cases.
- Normal and recovered cutovers compare disposable v5/v6 store snapshots with only the compatibility marker excluded. Receipt transfer preserves workspace generation and preferences. Existing v5 schema, app source and dependency versions are unchanged. The experimental records and routes are absent from the production build. Tests use synthetic records, loopback origins and fresh or disposable persistent browser profiles. No real backup, real workspace, deployment or Penpot change was involved. [Browser tests](../e2e/legacy-cutover/legacy-cutover.check.ts) · [Production connector](../src/app/core/database/workspace-database.ts)

### Commands and outcomes

```powershell
npm.cmd run build -- --configuration production --output-path dist/doop-h2c2i
npm.cmd run typecheck
npm.cmd run lint
.\node_modules\.bin\prettier.cmd --check 'e2e/legacy-cutover/*.ts' docs/DOOP_H2C2I_FOCUS_PARTICIPATION_READINESS.md
git diff --check
$env:VITEST_MAX_WORKERS='1'
npm.cmd test -- --filter='^(?!.*(?:upgrades a v3 workspace|installs the unique index on upgrade|upgrades v2 databases|rolls back a failed migration)).*$' --exclude='**/workspace-metadata-upgrade.spec.ts'
```

```powershell
$env:PLAYWRIGHT_BROWSERS_PATH=(Resolve-Path .playwright-browsers).Path
$env:PLAYWRIGHT_JSON_OUTPUT_NAME=Join-Path (Resolve-Path test-results).Path 'h2c2i-chromium.json'
npm.cmd run e2e -- --config e2e/legacy-cutover/playwright.config.ts --project chromium --workers=1 --output=test-results/h2c2i-chromium --reporter=list,json --grep 'participation|handoff '
$env:PLAYWRIGHT_JSON_OUTPUT_NAME=Join-Path (Resolve-Path test-results).Path 'h2c2i-engines.json'
npm.cmd run e2e -- --config e2e/legacy-cutover/playwright.config.ts --project firefox --project webkit --workers=1 --output=test-results/h2c2i-engines --reporter=list,json --grep participation
$env:PLAYWRIGHT_JSON_OUTPUT_NAME=Join-Path (Resolve-Path test-results).Path 'h2c2i-staged.json'
npm.cmd run e2e -- --config e2e/legacy-cutover/playwright.config.ts --project chromium --workers=1 --output=test-results/h2c2i-staged --reporter=list,json --grep 'browser termination rolls back staged completion'
$env:PLAYWRIGHT_JSON_OUTPUT_NAME=Join-Path (Resolve-Path test-results).Path 'h2c2i-resume.json'
npm.cmd run e2e -- --config e2e/legacy-cutover/playwright.config.ts --project chromium --workers=1 --output=test-results/h2c2i-resume --reporter=list,json --grep 'participation recovers one committed receipt'
```

- **Chromium:** 17 passed in the combined run (eight participation scenarios and nine H2-C.2H regressions). The staged-crash follow-up added one distinct pass. The receipt transfer passed again with a real CDP freeze and resume of the retired owner. That owner was refused by transaction checks after resuming.
- **WebKit:** Seven portable participation cases passed. The committed-crash case was skipped because it uses Chromium CDP. The staged-crash follow-up is also Chromium-specific.
- **Firefox:** Seven cases failed before app assertions at `browserContext.newPage: Target crashed`. One CDP case skipped. This matches the H2-C.2G/H Windows runner failure. Physical devices were outside the available environment.
- **Static and unit checks:** Production build, TypeScript, lint, formatting and `git diff --check` passed. Initial production bundle 398.42 kB under the unchanged 400 kB warning budget. Vitest passed 130 in 14 files. Four older cases filtered by title plus nine excluded by file remain 13 outstanding legacy migration tests.

## Consolidated readiness matrix

| Area                              | Classification                     | Evidence and outstanding gate                                                                                                                                                                                                                                                |
| --------------------------------- | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Current-client write fencing      | Verified and ready                 | Current v5 transaction and generation checks are reusable. Future production Focus mutations must all join the participation fence, including delayed, background and generic repository paths. [H2-C.2C](DOOP_H2C2C_WRITE_FENCING_REPORT.md)                                |
| Older-client exclusion            | Implemented but not fully verified | Native version barrier is proven with the historical build in disposable Chromium and WebKit. Real cohort eligibility, cached deployment artifacts and support-platform lifecycle remain open.                                                                               |
| Committed v6 marker verification  | Implemented but not fully verified | Actual v6 handle, atomic marker and catalog-disagreement recovery are proven in isolation. Production packaging, fresh-install and staged older migration routing remain pending.                                                                                            |
| Blocked upgrade recovery          | Implemented but not fully verified | Native wait/abort and prototype notice exist. Production lifecycle UX, cache/device scenarios and support workflow are open.                                                                                                                                                 |
| Focus handoff                     | Requires implementation            | The isolated ledger and seal are verified. Production has no validated preparatory cohort enrollment or full Focus participation integration.                                                                                                                                |
| Abandoned owner recovery          | Requires product approval          | Committed-only recovery is proven. Authorize the user-facing transfer flow, participant retirement constraints and a safe path for unresolved input without fabricating elapsed time.                                                                                        |
| Durable receipts                  | Implemented but not fully verified | v5 Clear receipts are preserved. Focus receipt reconciliation is proven in the fixture including a real restart. Production Focus receipt lifecycle, retention and backward compatibility are unresolved.                                                                    |
| Compatible rollback release       | Release blocker                    | Isolated read-only v6 fallback booted after a simulated candidate outage. A deployable same-origin dual-version fallback with usable recovery and staged asset rehearsal remains mandatory for rollout. [H2-C.2G](DOOP_H2C2G_ROLLOUT_REHEARSAL_REPORT.md#c-fallback-results) |
| Physical-device testing           | Release blocker                    | Real Android Chrome and Safari/iOS lifecycle, memory pressure and storage interruption remain unverified. Firefox still needs a healthy environment. Blocks any cohort whose supported configurations lack evidence.                                                         |
| External safety-file verification | Release blocker                    | External user-selected destination write, close and byte-for-byte readback remain unverified. This blocks live Protected Replace, independently of a marker-only migration. [H2-C.2B](DOOP_H2C2B_PRODUCTION_SAFETY_READINESS.md)                                             |
| Legacy oversized backup recovery  | Release blocker                    | OI-05 remains open for public launch and any restore relying on an unsupported safety backup. The bounded codec and cutover do not close it. [Open issues](DOOP_OPEN_ISSUES.md)                                                                                              |
| Remaining migration-test gaps     | Release blocker                    | The 13 excluded legacy migration cases remain outstanding. Validate direct legacy entry paths, fresh installs and realistic larger/low-memory workspaces for the approved production support envelope.                                                                       |

## Product decisions and recommendation

Approve who can attest a preparatory cohort, how an unresponsive compatible document can be revoked, and the explicit UI for inspecting and transferring a committed result. Decide separately how to handle an abandoned pending operation or unverifiable elapsed time through the approved Focus review. A missing legacy acknowledgement remains disqualifying. Any future v6 rollout also requires the staged fallback and platform acceptance gates above.

**Recommended next product milestone · H3 Tasks and shared creation**, if the product owner chooses to resume feature work. Begin with a v5-compatible slice for the shared TaskForm and addressable Task Details shell, using the existing write fence. Defer completion-history persistence, draft-model changes and other schema-dependent H3 work until their H2 evidence and approvals are satisfied. Keep all release blockers visible. No new migration subphase or product implementation was started. [Product roadmap](DOOP_IMPLEMENTATION_ROADMAP.md#h3--tasks-and-shared-creation)
