# Doop H7-C Read-Only Recovery Report

**Go for controlled implementation planning. Production restore, migration and Backup v3 publication remain no-go.** H7-C recovered the over-limit historical sample through an independent staging path, verified a bounded mixed-record round trip and adapted the test-only fallback. The [acceptance matrix](DOOP_H7C_RECOVERY_ACCEPTANCE_MATRIX.md) records the operational limits.

Sources include the [H7-B workspace proposal](DOOP_H7B_PORTABLE_WORKSPACE_CONTRACT.md), [H7-B recovery gates](DOOP_H7B_RECOVERY_AND_ROLLOUT_GATES.md), [H7-A acceptance review](DOOP_H7A_INTEGRATED_ACCEPTANCE_REPORT.md), [MVP roadmap](DOOP_MVP_COMPLETION_ROADMAP.md), [open issues](DOOP_OPEN_ISSUES.md) and [reliability contract](DOOP_RELIABILITY_ACCESSIBILITY.md). Implementation reuses published shape validators, H2's marker checks and existing H4-D measurable and native v2 round-trip probes. It leaves the production import-size check and workspace transaction paths untouched.

## A. Historical backup recovery

The actual `4a167e0` exporter emitted **66,074,636 bytes** from 63 seeded rows and **67,123,436 bytes** after one more row. The published reader accepted the first and returned `too-large` for the second at its **67,108,864-byte** cap. The same oversized file was then fed to the independent recovery surface on a different loopback origin. All 64 exact task IDs and full titles were reread and compared. The verified copy retained the 67,123,436-byte size, kept the recovery-only classification and created no active application DB on that origin.

The recovery reader supports the published v1 and v2 shapes within its separate limits. It uses fatal UTF-8 decoding in 64 KiB slices and frames each JSON object or scalar across boundaries. It parses a bounded value, never the whole large envelope, and rejects duplicate keys, trailing data, truncation, malformed syntax, unexpected keys and unsupported formats. It delegates record values and v1 habit transformation to the published validators. Supported legacy orphans in task association and completion evidence retain their established meaning. Invalid schedule references and overlaps fail closed. Committed stage indexes enforce unique entity keys and occurrences.

The browser stages accepted values in a randomly named native IndexedDB database guarded by a loopback fixture marker. It checks schedule relationships and scans the entire source again, matching each staged frame, ordinal, header and count before publishing a verified marker. A subsequent readonly open checks the actual DB version, store/index shape and the marker. For a verified copy the reader validates the supplied Blob again against the committed stage and returns the bytes of that Blob. Semantic equality plus the copy's source bytes are verified in memory. This does not establish OS file persistence. The returned oversized file is marked **recovery-only** and still cannot be imported by the published reader. Source application data is outside the staging origin. This prototype does not convert, merge or write the file into an active workspace.

The Chromium boundary case also scanned exactly **67,108,864 bytes** and recovered a larger **75,513,836-byte** valid fixture alongside the historical-size sample. It compared each stable task ID and complete 1 MiB title, not just counts. Normal-limit verification remains in the active codec suite. Legacy v1 recovery preserves unknown deletion evidence without assigning a historical day.

## B. Mixed-record round trip

The new mixed fixture is proposal-only. It includes v2 authority plus task description/tags, manual order, completion event and a soft-deleted task, binary and measurable history, schedule/archive records, a progress epoch, fixed-point targets and totals, flexible-weekly rule, icon/order, Focus timing and deletion evidence, cycle and cue settings, duration goals, week start and portable lineage/snapshot provenance. The fixture's history was created specifically for the experiment. Its v2 constituent records do not acquire inferred facts through the legacy reader.

The separate 1 MiB fixture profile validates exact shape and sampled referential invariants before opening the document to a readonly projection. Source and reopened records compare deeply, re-export blobs are identical, and negative tests reject fractional storage units and a misattributed historical target. Native H4-D and v2 tests separately use source/target IndexedDB and compare record equality plus supported Progress or habit-streak outputs. H7-C adds no production storage or validator for the future fields.

Observed mixed projections on all three engines:

- Two decimal totals retain stored thousandths 20,500 and 12,250 against their historical 20,125 and 25,375 targets. The first meets its target. A closed Monday-start flexible week met 2/2 days independently of the archived date and tracking-start exclusions.
- Verified sessions allocate 300,000 ms to March 8 and 1,320,000 ms to March 9, 2026. The latter includes saved Stopwatch and verified Interrupted durations. The aggregate-only uncertain partial and deleted history contribute zero. The crossing counts as one completed Pomodoro. Task attribution and retained completion both survive.
- Three eligible closed goal days include the zero-credit date. One meets its target, and average daily Focus time is 540,000 ms. Unchanged identity, settings, cycle and fixed-point values are checked with exact equality.

Portable lineage and snapshot revision are distinct from local generation. A live Focus session, pending acknowledgements, operation receipts and drafts are local evidence. H2 tests check receipt preservation in upgraded storage and no duplicate completion after reconciliation. Keeping those rows out of a portable copy is intentional. An unverified interval is never promoted to Completion. Full production v3 schema validation, write admission, mixed-record merge, arbitrary historical chronology/coverage and durable staging of all proposed fields remain future contract work.

## C. Fallback and recovery UX

The independent recovery input has an accessible label and live status. An oversized input reports that normal import limits were exceeded before isolated validation. Success reports verified records, readonly recovery and that the original workspace is unchanged. Failure reports an incomplete operation, with distinct internal codes for unsupported version, corruption/invalid links, limits and quota. The following UX contract is for the eventual supported surface:

| State                     | Required message or action                                                                                                                                                                     |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Supported / checking      | Describe the detected supported format and that validation is in progress in an isolated recovery area. Disable conflicting actions until it settles.                                          |
| Above normal limit        | Offer isolated recovery only within the tested recovery policy. Tell the user to retain the source file and that a large recovery copy may still be unsuitable for ordinary import.            |
| Invalid/unsupported       | Distinguish corrupted or truncated input, unsupported format, invalid references and a valid file outside recovery bounds. Preserve the original file.                                         |
| Quota/interruption        | Report insufficient space or incomplete recovery. Keep the stage unreadable. Offer a fresh attempt when safe and a separately approved higher-capacity path when appropriate.                  |
| Successful readonly stage | Show verified record summary, isolated status and original workspace unchanged. Require validation on reopening and repeat readback before delivering any copy.                                |
| Export                    | Identify the format, portability scope and any device-local exclusions. Describe a download request as requested. Claim external verification only after independent native readback succeeds. |

The H2 fallback was extended to derive a published v2 file from the verified readonly v6 image, validate shape and decode the bytes. During the simulated candidate HTTP 503 outage the candidate's portable snapshot and decoded fallback copy were equal. The verified-open snapshot, receipt, settings and workspace metadata were unchanged. The export is explicitly limited to published v2 authority. It does not export local timer/cycle, internal receipts or unsupported future fields. The fixture prohibits fallback on v5 and on v6 without a committed marker, and verifies schema and version on the opened connection. No normal task, habit or Focus mutations run through the fallback.

This is **not a deployable fallback artifact**. It needs an independently pinned same-origin entry and compatible assets, explicit cache/partial-deploy handling, qualified offline behavior, cleanup/retention policy, safe UX, and full approved contract export or an explicit refusal when unsupported. The current mixed v3 fixture export is separate from the H2 v6 fallback.

## D. Historical clients and interrupted upgrade

Browser checks used the real historical v5 binary. They verified an old open handle blocking the transition, historical writes while blocked, a historical Focus start/paused record preventing admission, successful marker-backed v6 commit, and v5 reopening with `VersionError` afterward. A frozen Chromium old tab blocks until resumed/released. Abandoned Focus evidence is never treated as idle by default. The verified-connection check, rather than the catalog, controls rights. Actual Chromium process termination reproduced catalog v6 with opened v5. Durable source data was recoverable and explicit retry could reach verified v6. Separate process termination after a provisional read-only staging write never published an admissible stage. None of these H2/H7-C checks grants production rollout permission.

## E. Resource limits and failure behavior

- Test-only admission is **96 MiB input**, **2 MiB per reconstructed frame** and 4,096 UTF-16 units for indexed source IDs, with depth 16 and the existing 2,000,000 structural-unit budget. The mixed fixture is limited to 1 MiB. The bounded lexer holds one chunk, one record, bounded nesting and one pending IndexedDB row. It checks a 90-second cooperative budget at work boundaries. These caps are lab settings, not support commitments or changes to the normal reader.
- Chromium completed separate stage, verify and re-read loops on the 67,123,436- and 75,513,836-byte fixtures. Timing and storage observations are in the verification section. Synthetic Blob construction, file transport, browser allocation and disk journal overhead sit outside the lexer buffer. Peak process memory, physical-device UI latency and actual quota ceilings were not measured.
- Truncated, invalid UTF-8 and structural corruption, duplicate record, excessive nesting, wrong version, invalid schedule and over-limit input fail closed. Injected quota/abort failures cleaned up their databases. Concurrent creation of an existing stage refused rather than touching the owner's rows. On a process kill, unsealed rows may remain quarantined in the disposable profile and are never admitted. Deployable recovery still needs an owner-aware scavenger, bounded multi-job admission, a background parsing lane and genuine storage-pressure tests.
- All recovery experiments used a fresh Playwright context or unique Chromium crash profile, native browser IndexedDB except where the existing unit suite uses fake IndexedDB, synthetic file inputs and test-only code. Neither normal import limits nor active user workspace records were changed.

## F. Test and browser results

| Verification                                                    | Pass | Fail | Skip | Scope                                                                                                                         |
| --------------------------------------------------------------- | ---: | ---: | ---: | ----------------------------------------------------------------------------------------------------------------------------- |
| Full unit/integration                                           |  191 |    0 |    0 | 19 files, zero exclusions. All previously excluded migration cases executed.                                                  |
| Independent recovery acceptance on Chromium, WebKit and Firefox |   14 |    0 |    4 | Large size and process termination checks are Chromium-only. Small staging, mixed fixture and failure tests ran on all three. |
| Expanded v1/v2 normalization recheck                            |    3 |    0 |    0 | All three engines, including v1 unknown deletion and UTF-8 crossing a chunk boundary.                                         |
| Historical-client cutover                                       |   15 |    0 |    0 | Actual old built application and compatible transaction authority in three engines.                                           |
| Chromium legacy extra checks                                    |    4 |    0 |    0 | Frozen old tab, blocked historical Focus, fallback refusal and genuine exporter limit.                                        |
| Genuine historical file through staging                         |    1 |    0 |    0 | Actual file from the older UI, all 64 task contents verified.                                                                 |     |
| Fallback export and refusal                                     |    6 |    0 |    0 | Three engines, simulated release outage and invalid or obsolete authority.                                                    |
| Chromium H2 termination                                         |    2 |    0 |    0 | Actual browser crashes and independent opened version vs catalog reconciliation.                                              |
| Native v2/H4-D round trips                                      |    8 |    0 |    0 | Chromium and WebKit, actual ledger equality, distinct workspace and derived statistics.                                       |
| Protected Replace baseline                                      |    9 |    1 |    0 | Known WebKit OPFS `getDirectory() UnknownError`; publisher/production restore unchanged.                                      |

Development evidence retained: the initial recovery set had 10 passes and two skips before the new mixed and termination cases. A run against in-progress harness edits had 7 passes, 7 failures and 4 skips after a stale punctuation call and mismatched fixture sources. The next run had 12 passes, two mixed-fixture expectation failures and four skips while the expanded weekly fixture and bundled verifier were being aligned. Both issues were corrected before the final 14-pass acceptance run. The first genuine staged-download comparison expected insertion order, but the historical writer exported in IndexedDB's lexical key order. The reviewed comparison uses exact IDs and corresponding complete titles in the writer's actual order. The OPFS failure was reproduced independently and remains open.

On the recorded final Chromium acceptance run, stage plus verified copy and independent row scan took **11.784 s** for the 67,123,436-byte compatible fixture and **11.406 s** for the 75,513,836-byte fixture. These are lab observations and exclude fixture generation and normal reader allocation. The genuine downloaded-file staging check took 15.7 s including the old UI and independent verification. Its separate loopback origin reported an approximate IndexedDB storage estimate of 0 bytes before and 102,400 bytes afterward. The payload is highly compressible and browser estimates can lag storage activity. This reading is not an estimate of peak disk use, journal size or heap for ordinary data.

Build, TypeScript, lint and changed-file formatting passed. Initial bundle **382,734 bytes (382.73 kB)** against H7-B **382,706 bytes (382.71 kB)** and the unchanged **400 kB** warning. The main JS remains 352,713 bytes with the same filename/hash. The 28-byte increase is the emitted Tailwind `.absolute` CSS rule. Both the pre-implementation H7-C build and reviewed build measured 382.73 kB. No recovery JavaScript shipped in the normal application bundle.

```powershell
npm.cmd run build -- --configuration production --output-path dist/doop-h7c --stats-json
npm.cmd run build -- --configuration production --output-path dist/doop-h7c-reviewed --stats-json
npm.cmd run typecheck
npm.cmd run lint
$env:VITEST_MAX_WORKERS='1'
npm.cmd test
npx.cmd prettier --check 'e2e/read-only-recovery/*.ts' e2e/legacy-cutover/fallback-entry.ts e2e/legacy-cutover/legacy-cutover.check.ts docs/DOOP_H7C_READ_ONLY_RECOVERY_REPORT.md docs/DOOP_H7C_RECOVERY_ACCEPTANCE_MATRIX.md
git diff --check -- e2e/read-only-recovery e2e/legacy-cutover/fallback-entry.ts e2e/legacy-cutover/legacy-cutover.check.ts
```

Playwright used the local installed browser cache in `.playwright-browsers` and fixture-only loopback origins. Each command used `PLAYWRIGHT_JSON_OUTPUT_NAME` set to the matching `dist/h7c-<label>.json` and appended `--reporter=list,json`. The acceptance, earlier development traces and baseline errors are retained under their separate test-output names.

```powershell
npm.cmd run e2e -- --config e2e/read-only-recovery/playwright.config.ts --workers=1 --output=test-results/h7c-recovery-acceptance
npm.cmd run e2e -- --config e2e/read-only-recovery/playwright.config.ts --workers=1 --grep 'stages valid v1 and v2' --output=test-results/h7c-legacy-v1
npm.cmd run e2e -- --config e2e/legacy-cutover/playwright.config.ts --project=chromium --project=webkit --project=firefox --workers=1 --grep 'unmodified v5 build|open blocker leaves|late historical write|separate fallback|one committed receipt' --output=test-results/h7c-cutover
npm.cmd run e2e -- --config e2e/legacy-cutover/playwright.config.ts --project=chromium --workers=1 --grep 'historical download crosses|historical Focus started|fallback refuses v5|frozen Chromium old' --output=test-results/h7c-legacy-extra
npm.cmd run e2e -- --config e2e/legacy-cutover/playwright.config.ts --project=chromium --workers=1 --grep 'historical download crosses' --output=test-results/h7c-historical-recovery-reviewed
npm.cmd run e2e -- --config e2e/legacy-cutover/playwright.config.ts --project=chromium --project=webkit --project=firefox --workers=1 --grep 'separate fallback|fallback refuses v5' --output=test-results/h7c-fallback
npm.cmd run e2e -- --config e2e/legacy-cutover/playwright.config.ts --project=chromium --workers=1 --grep 'browser termination rolls back staged|browser crash aborts a staged' --output=test-results/h7c-termination
npm.cmd run e2e -- --config e2e/measurable-backup/playwright.config.ts --project=chromium --project=webkit --workers=1 --output=test-results/h7c-native-roundtrips
npm.cmd run e2e -- --config e2e/protected-replace/playwright.config.ts --project=chromium-desktop --project=webkit-mobile --workers=1 --output=test-results/h7c-replace
```

## G. Remaining production gates and decision

Physical Android and iOS Safari, native external chooser/write/close/readback, real storage pressure, interrupted deployment, verified rollback assets and field shutdown/restart remain outstanding. Preserve the known WebKit OPFS failure where the separate Protected Replace harness needs that API. The H7-C staging path uses IndexedDB and verified small fixtures in WebKit without OPFS. Keep both observations visible. Product approval is still required for exact shared data/backup semantics, stale and abandoned Focus owners, recovery cap policy, native file support and fallback surface.

**Next milestone after approval: Controlled Shared-Contract Implementation Plan.** Freeze the one versioned compatibility/codec contract, map work into one staged data evolution with explicit read-only fallback and feature gates, and set production rollout/rollback acceptance using the verified recovery boundary. Treat fallback packaging, old-writer exclusion, Focus handoff, physical-device pressure and safety-file behavior as acceptance gates. This milestone ends at the isolated evidence. No live restoration, Merge, v6 upgrade, public Backup v3 or product feature was activated.
