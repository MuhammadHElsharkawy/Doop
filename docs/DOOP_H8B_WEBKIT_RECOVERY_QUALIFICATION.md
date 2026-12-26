# Doop H8-B WebKit Recovery Qualification

## Reproduction and diagnosis

The original 4,600-additional-task test timed out in a fresh WebKit context at its existing 120-second threshold. Instrumentation separated decode, writing native rows, commit acknowledgement, export and reopening. The source decode completed at **3.626 s**, row writing at **75.043 s**, commit acknowledgement at **75.089 s** and export at **79.167 s**. The destination decode completed at **83.422 s**. The second row write was still in progress at timeout. An experiment replacing per-record promise wrappers with batches of raw IndexedDB requests still took **74.217 s** to commit the first image. Closing the source connection therefore addresses lifecycle hygiene, while reducing native write requests addresses the observed bottleneck. No evidence implicated the decoder, a hung renderer, closing the first connection, a quota error, or the final transaction commit. Peak memory and host filesystem internals were not measured.

## Isolated correction

The native fixture adapter packs bulk task inserts into pages of up to 128 records and roughly 2 MiB of serialized task data per page. Smaller workspaces retain individual task records. A large individual record may remain a single row. The 4,604-task benchmark uses 36 task pages while retaining every logical ID. The native unique multi-entry index preserves logical task ID uniqueness, while reopen checks the schema and marker, validates task pages and checks the complete portable contract before returning records. At most 128 native requests are outstanding per batch. All stores, receipt changes and the head still commit in one transaction, with the same generation and revision fences and native transaction durability. No timers, assertions or browser flags were relaxed.

The wire format, portable identities, canonical order, references, settings, and derived projections are unchanged. The physical adaptation is in the disposable candidate only and has its own compatibility marker. A fallback or compatible candidate must target the reviewed physical layout and verify the index as well as the committed marker. Neither an old H8-A fixture marker nor a staged legacy marker grants access to an H8-B workspace. Chromium enumerated 17 native stores, including the unique multi-entry `tasks.taskIds` index on `ids`. The enumerated version-6 schema and `doop-h8b-portable-2` marker have SHA-256 `c4de065b4bda7feb2f2093484be27048914e3f2a317ede002a5610ef79505e0d`. [Observed schema manifest](../dist/h8b-schema.json)

## Results and acceptance threshold

Acceptance keeps the **existing 120-second deadline** for two complete native recoveries of the same 4,600-additional-task data, with the first connection closed and reopened for export. Both restorations and deterministic export must finish successfully. The test keeps all original data and byte comparisons. The focused WebKit rerun passed in **30.7 s**, and the full native suite reproduced the pass in **25.7 s**. WebKit also passed the same-context abort and quota-injection case and successfully recovered with a fresh expected witness afterward.

| Check                                             | Pass | Fail | Skip | Evidence                                                                                                                                                                                             |
| ------------------------------------------------- | ---: | ---: | ---: | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Application unit and integration                  |  191 |    0 |    0 | 19 files, all 13 legacy migration cases active.                                                                                                                                                      |
| Native Chromium                                   |   13 |    0 |    0 | Both oversized conversions, all equality and failure checks, native process termination, near-limit actual-record payload.                                                                           |
| Native WebKit                                     |   11 |    0 |    2 | Both oversized conversions, original large case, two recoveries, close/reopen, failures and byte-limit check. Chromium-specific termination and separate near-limit record-volume benchmark skipped. |
| Native Firefox                                    |   11 |    0 |    2 | Oversized and mixed recovery, native failures, canonical re-export and byte limits.                                                                                                                  |
| Dedicated worker on three engines                 |    3 |    0 |    0 | Worker conversion and native recovery of the captured historical export.                                                                                                                             |
| Existing H7-C read-only and staging regression    |   14 |    0 |    4 | Two Chromium-only cases skipped on WebKit and Firefox.                                                                                                                                               |
| Existing Backup v2 and H4-D native compatibility  |    8 |    0 |    0 | Chromium and WebKit, including supported native v2 round trip.                                                                                                                                       |
| Historical exporter capture and client regression |    5 |    0 |    0 | The one genuine exporter case and four targeted older-client and Focus handoff cases.                                                                                                                |
| Focused WebKit qualification                      |    2 |    0 |    0 | Unchanged large scenario and same-context abort/quota recovery.                                                                                                                                      |

The main native run finished with **35 passes, 0 failures and 4 skips**, compared with H8-A's 25 passes, one failure and four skips. The separate worker run added three passes. Production build, TypeScript, lint and scoped Prettier checks passed. The production initial bundle remained **382.73 kB** against the 400 kB budget.

Baseline failure, raw-request experiment, and detailed phase trace are retained as separate runs. Chromium process termination uses a disposable persistent profile and CDP. WebKit and Firefox failure evidence uses native transaction abort and injected storage errors. Those tests do not measure real storage exhaustion, OS power loss, or abrupt closure on those engines.

## Reproduction commands

Run from the repository root. The `DOOP_CAPTURE_H8B` option writes the synthetic historical download to `dist/h8b-fixtures/genuine-v2.json`. The legacy build is the pre-fence `4a167e0` artifact at `dist/h2c2d-history/compiled/browser`. Browser JSON, the schema manifest and the fixture stay in the ignored `dist` directory.

```powershell
npm.cmd run build
npm.cmd run typecheck
npm.cmd run lint
npx.cmd prettier --check 'e2e/portable-v3/*.ts' e2e/legacy-cutover/legacy-cutover.check.ts e2e/read-only-recovery/legacy-reader.ts e2e/read-only-recovery/stage.ts 'docs/DOOP_H8B_*.md'
$env:VITEST_MAX_WORKERS='1'
npm.cmd test
$env:PLAYWRIGHT_BROWSERS_PATH=(Resolve-Path .playwright-browsers).Path

$env:DOOP_CAPTURE_H8B='1'
$env:PLAYWRIGHT_JSON_OUTPUT_NAME=Join-Path (Get-Location) 'dist/h8b-historical.json'
npm.cmd run e2e -- -c e2e/legacy-cutover/playwright.config.ts --project=chromium -g 'historical download crosses' --output=test-results/h8b-historical --reporter=list,json
Remove-Item Env:DOOP_CAPTURE_H8B

$env:PLAYWRIGHT_JSON_OUTPUT_NAME=Join-Path (Get-Location) 'dist/h8b-native.json'
npm.cmd run e2e -- -c e2e/portable-v3/playwright.config.ts portable-v3.check --output=test-results/h8b-native --reporter=list,json
$env:PLAYWRIGHT_JSON_OUTPUT_NAME=Join-Path (Get-Location) 'dist/h8b-worker.json'
npm.cmd run e2e -- -c e2e/portable-v3/playwright.config.ts worker-stage --output=test-results/h8b-worker --reporter=list,json
$env:PLAYWRIGHT_JSON_OUTPUT_NAME=Join-Path (Get-Location) 'dist/h8b-webkit-packed.json'
npm.cmd run e2e -- -c e2e/portable-v3/playwright.config.ts --project=webkit -g 'large native workspace round-trip|fences stale' --output=test-results/h8b-webkit-packed --reporter=list,json

$env:PLAYWRIGHT_JSON_OUTPUT_NAME=Join-Path (Get-Location) 'dist/h8b-backup-compat.json'
npm.cmd run e2e -- -c e2e/measurable-backup/playwright.config.ts --output=test-results/h8b-backup-compat --reporter=list,json
$env:PLAYWRIGHT_JSON_OUTPUT_NAME=Join-Path (Get-Location) 'dist/h8b-h7c.json'
npm.cmd run e2e -- -c e2e/read-only-recovery/playwright.config.ts --workers=1 --output=test-results/h8b-h7c --reporter=list,json
$env:PLAYWRIGHT_JSON_OUTPUT_NAME=Join-Path (Get-Location) 'dist/h8b-cutover-regression.json'
npm.cmd run e2e -- -c e2e/legacy-cutover/playwright.config.ts --project=chromium --workers=1 -g 'the unmodified v5 build closes|an open blocker leaves|rehearsal blocks on the real old tab|handoff completion abort' --output=test-results/h8b-cutover-regression --reporter=list,json
node dist/h8b-schema.cjs
```

The main run was started before the worker spec was added. The explicit filename filter above reproduces the same main-suite scope separately from the worker case. The three WebKit diagnostics used the same native config and `--project=webkit -g 'large native workspace round-trip'` against, in order, the H8-A adapter, the bounded native-request experiment, and the instrumented adapter before task packing. Raw diagnostic results are `dist/h8b-webkit-baseline.json`, `dist/h8b-webkit-batch.json` and `dist/h8b-density.json`.

## Release boundary

Physical Android and iOS Safari, real storage pressure and platform-specific peak memory, externally verified safety files, compatible rollback deployment, production client exclusion and Focus handoff remain separate rollout gates. The prior WebKit OPFS limitation belongs to the Protected Replace harness. This qualification uses native IndexedDB.
