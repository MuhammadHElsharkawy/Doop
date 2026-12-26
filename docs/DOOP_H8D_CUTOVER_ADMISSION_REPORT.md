# Doop H8-D Cutover Admission

## Implementation boundary

The `/__prepared` loopback harness extends the existing H2 participation and Focus handoff ledger in the v5 metadata store. It uses per-document participant UUIDs and the real transaction-level v5 generation and revision fence. The H8-D route, candidate upgrade, fixture controls and browser server are test-only. Production still opens IndexedDB v5, exports Backup v2, and keeps migration, Protected Replace and Merge disabled.

The prepared client rejects ordinary new writes after the durable request commits. Notifications use BroadcastChannel for awareness. The request, participant identities, acknowledged request, coordinator lease and seal are read and written under the v5 metadata transaction fence. A retained document handle closes after its acknowledgement commits and closes on native versionchange. A queued or active write cannot make its own document ready. Independent tabs serialize requests against the write transaction. A suspended or missing participant cannot supply an acknowledgement. The registry covers opted-in compatible fixture clients and native IndexedDB enforces exclusion of historical connections.

## States and cancellation

| State                 | Authority and transition                                                                                                                                                                                                                                                                                                                                                                                          |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Idle / Preparing      | V5 is authoritative. Registration records a per-document identity. A proposed request waits for protected writes to settle. No tentative request grants admission.                                                                                                                                                                                                                                                |
| Admission closed      | Durable request, workspace generation, coordinator and deadline are committed. Ordinary writes and new timers are fenced for prepared participants. Only existing Focus disposition and reconciliation are eligible under the Focus handoff protocol.                                                                                                                                                             |
| Prepared              | Every non-retired participant acknowledged the exact request. The seal binds the v5 revision after the last acknowledgement and includes authoritative Focus eligibility. Prepared handles close after their committed acknowledgement.                                                                                                                                                                           |
| Waiting / Blocked     | A transient native upgrade request waits for all old connections. Historical clients can still write v5. Both the sealed generation/revision and the complete reviewed source are checked in the exclusive transaction.                                                                                                                                                                                           |
| Migrating / Staged    | One IndexedDB versionchange transaction materializes the candidate schema, records, local receipts and committed head. Staged changes are invisible until the transaction commits.                                                                                                                                                                                                                                |
| Verifying / Committed | The opened v6 connection, pinned layout, marker and complete portable snapshot must pass independent checks. The cutover receipt binds request, incarnation, generation, local revision and portable identity. The disposable writer probe rechecks a matching receipt in its own write transaction. It writes only a fixture receipt.                                                                            |
| Failed / Cancelled    | A pre-commit fault rolls back schema, rows and marker together. An in-flight version request cannot be cancelled through a browser request API. The coordinator latches cancellation, aborts when the native transaction starts or before it commits, and durably clears the proposal once v5 access returns. A committed but unverified transition can be independently verified using the same durable receipt. |

An enrolled unacknowledged participant can decline. A live coordinator can cancel its proposal. After a crashed coordinator's bounded lease expires, a new document can retire the expired proposal and re-enroll under the same fenced ledger. Old ordinary identities are revoked when that expired proposal is cleared. The operation preserves any existing Focus owner, timing evidence, history and pending or unacknowledged result. The admission lease supplies no timing or ownership evidence for Focus.

## Historical clients and integrity

The rehearsal uses the actual historical Doop build `4a167e0` on loopback. The old client can hold a connection and write v5 while native upgrade is blocked, even after prepared clients close admission. Native IndexedDB prevents the exclusive migration from starting until those connections are gone. A late write or Focus change invalidates the reviewed source. The historical app receives VersionError after an actual verified v6 commit.

The transposition reads the known v5 schema, verifies keys and indexes and validates exact reviewed records. It copies tasks, habits, schedule history, completions, Focus history, and settings into the 17-store H8-B candidate. A fresh lineage identifies the legacy adoption. The v5 local generation and revision advance at cutover. A settled cycle keeps its count and pending manual break. Result receipts remain local and preserve their v5 history, generation, owner and cycle witnesses in the adapter receipt. V5 did not record the complete advanced task, measurable-habit, interval or goal history. Those candidate collections remain empty on legacy adoption. Existing H8-C/B mixed-candidate regressions cover these portable fields when present in genuine candidate records.

The H8-C fallback is the same pinned artifact `6143874f566395b008ec9adec0a7f6402ac83539edab3e121e7f8500a786183e`, served directly from the independently built asset directory. The candidate failure test serves HTTP 503 and compares the fallback's native downloaded canonical Backup v3 against the complete reviewed portable image. Derived Progress metrics are compared over the same date window with deterministic tie ordering. Failed or uncommitted candidate attempts leave v5 authoritative and the candidate-only fallback refuses it.

## Recovery messages

A future production interface should announce preparation and let users decline before commit. During a blocked upgrade, identify the other tabs and explain how to close them. For active or uncertain Focus, explain what must be reviewed and leave the timer and history available in v5. Offer Retry once v5 is available. Report success after verifying opened version and committed evidence. If the candidate application fails to load, direct users to the independently served read-only fallback. The rehearsal adds no production migration controls. Hands-on accessibility testing for a migration interface remains outstanding.

## Verification

| Check                                                             | Passed | Failed | Skipped |
| ----------------------------------------------------------------- | -----: | -----: | ------: |
| Full unit/integration, including 13 active legacy migration cases |    191 |      0 |       0 |
| H8-D native candidate tests                                       |     52 |      0 |       8 |
| Historical/H2 regression subset                                   |     52 |      0 |       8 |
| H8-C pinned fallback regression subset                            |      7 |      0 |       2 |

The reviewed browser reports show zero flaky outcomes. Build, TypeScript, lint, scoped formatting and whitespace checks passed. The main bundle was 382.72 kB against the unchanged 400 kB warning budget. No H8-D entry point or admission receipt identifier appeared in production sources or emitted production JavaScript.

The first Chromium development run produced 9 passes and 7 failures. The test server initially escaped the pinned asset filename expression incorrectly. The historical-write fixture also changed the historical UI language while the test still used English labels. A stale-generation comparison initially asked the authority reader to accept a stale ledger instead of comparing raw v5 records. The following three-engine run passed 48 cases, skipped six and failed the expiry case on all three engines. An enrolled participant had used its permitted early decline, so the test never reached the expired-lease revocation path. The reviewed run uses an unenrolled resolver to exercise real expiry. These development results are separate from the reviewed matrix.

Chromium migrated 4,601 tasks and verified a canonical 10,868,787-byte fallback export. The exclusive transaction took 1.560 seconds and verified admission took 2.434 seconds from upgrade request, under the test's 60-second acceptance threshold. This is one desktop workload measurement. Near-cap migration, peak memory and physical-device performance remain unmeasured. The test injects a quota exception to verify atomic rollback. Real device storage exhaustion remains a separate gate.

Use PowerShell from the repository root. The runs used the retained actual historical build at `dist/h2c2d-history/compiled/browser`, the existing browser cache, and the H8-C pinned artifact. The artifact was already present before the outage test.

```powershell
npm.cmd run build
npm.cmd run typecheck
npm.cmd run lint
npx.cmd prettier --check e2e/legacy-cutover/browser-entry.ts e2e/legacy-cutover/focus-handoff-entry.ts e2e/legacy-cutover/legacy-cutover.check.ts e2e/legacy-cutover/prepared-cutover.ts e2e/legacy-cutover/prepared-scenarios.ts 'docs/DOOP_H8D_*.md'
$env:VITEST_MAX_WORKERS='1'
npm.cmd test
git diff --check

$env:PLAYWRIGHT_BROWSERS_PATH=(Resolve-Path .playwright-browsers).Path
$env:PLAYWRIGHT_JSON_OUTPUT_NAME=Join-Path (Get-Location) 'dist/h8d-native-reviewed.json'
npm.cmd run e2e -- -c e2e/legacy-cutover/playwright.config.ts --workers=1 --grep 'H8-D' --output=test-results/h8d-native-reviewed --reporter=list,json
$env:PLAYWRIGHT_JSON_OUTPUT_NAME=Join-Path (Get-Location) 'dist/h8d-h2-regression.json'
npm.cmd run e2e -- -c e2e/legacy-cutover/playwright.config.ts --workers=1 --grep 'participation |handoff |frozen Chromium|unmodified v5 build' --grep-invert 'H8-D' --output=test-results/h8d-h2-regression --reporter=list,json
$env:PLAYWRIGHT_JSON_OUTPUT_NAME=Join-Path (Get-Location) 'dist/h8d-fallback-regression.json'
npm.cmd run e2e -- -c e2e/pinned-fallback/playwright.config.ts --workers=1 --grep 'fresh same-origin|pending legacy Focus|above-cap candidate' --output=test-results/h8d-fallback-regression --reporter=list,json
```

[Reviewed browser evidence](../dist/h8d-native-reviewed.json) · [Historical and Focus regressions](../dist/h8d-h2-regression.json) · [Pinned fallback regressions](../dist/h8d-fallback-regression.json)

## Remaining gates

- This is a fixture admission implementation. Production-wide prepared-client enrollment, fencing all real writes, deployed cohort availability and coordinated cutover still require approval and verification.
- Running/paused Focus and Stopwatch, active breaks, unresolved timing, unknown owners and lost results without a matching receipt keep admission blocked. Absent or ambiguous historical in-memory evidence cannot be inferred. The product-approved disposition for an abandoned uncertain owner remains a release gate.
- The candidate-only fallback is qualified at an independently served loopback route. A deployed, compatible rollback writer, production same-origin serving, and independently reliable asset availability remain separate gates.
- Physical Android and iOS, real device disk and memory pressure, external safety-file write/close/readback, and staged rollout observation remain unverified. No physical-device, broad production-readiness or native external-file claim follows from browser downloads.
- The isolated source reader uses a fixture record count and the approved ordinary codec budget. Native staging may materialize the source in memory. The Chromium scale qualification is specific to the recorded workload.

**Decision: isolated H8-D rehearsal passes within the tested matrix. Production activation remains no-go.** The next bounded recommendation is to qualify a prepared production-compatible v5 build with every real write entry point fenced and a compatible rollback release available on the same origin. Include product-approved disposition for an abandoned Focus owner before requesting cutover approval.

[Focus handoff and browser matrix](DOOP_H8D_FOCUS_HANDOFF_MATRIX.md)
