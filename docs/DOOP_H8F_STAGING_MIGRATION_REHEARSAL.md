# Doop H8-F Staging Migration Rehearsal

## Topology and identity

The H8-F server binds a newly allocated IPv4 loopback port by default. Every lane shares that origin and runs against disposable browser profiles. It uses the retained, genuine historical Doop build `4a167e0` as the legacy client. The prepared-v5 shell connects the existing H8-D coordinator and H8-E persistence hook to real application repositories. The v6 candidate shell independently verifies an existing committed v6 workspace and permits the existing fixture receipt probe. There is no complete v6 Angular normal-editing release in the repository.

| Lane               | URL path                | Identity and boundary                                                                                                                                                                                                      |
| ------------------ | ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Historical app     | `/tasks`, `/focus`      | Retained v5 build. Browser exclusion is tested against actual old-client access.                                                                                                                                           |
| Prepared v5        | `/__prepared`           | H8-F staging shell, real v5 repository transactions, durable participation ledger, immutable hashed JavaScript and SRI.                                                                                                    |
| Candidate v6       | `/candidate/h8f.1/`     | Exact v6 layout and marker `doop-h8b-portable-2`, independently opened connection and matching cutover receipt. Candidate HTML and JavaScript bypass cached reuse. Its explicit write probe writes only a fixture receipt. |
| Pinned fallback    | `/fallback/<build-id>/` | H8-C 1.0.0, `6143874f566395b008ec9adec0a7f6402ac83539edab3e121e7f8500a786183e`.                                                                                                                                            |
| Read-only rollback | `/rollback/<build-id>/` | H8-E 1.0.0-readonly, `8639e6d130a60241e28c2efd9ad22228976bcadd061a41ac5a07105e3c0dc3af`.                                                                                                                                   |

The server locks the two qualified manifest hashes in source and compares every listed asset byte length and SHA-256 at startup. Recovery routes serve their own manifest, HTML, and content-hashed JS/CSS with immutable caching and no candidate dependencies. The prepared and candidate bundles have their own generated SRI values and `/stage-manifest.json`. The stage rejects other Host headers and does not host a root-scoped worker. A deliberately failing, candidate-path worker is confined to Chromium test scope and cannot control sibling recovery URLs. The normal recovery strategy requires the browser profile and origin that own the database. Local staging does not qualify CDN, remote cache, or production worker state.

## Executable rehearsal

Run `node --experimental-strip-types e2e/staging-release/server.ts` from the repository root with the retained historical app and both pinned builds present under `dist`. It prints the local origin and paths. Use a fresh disposable browser profile. Open Tasks in the historical app to initialize v5, then open the prepared shell. Use the staging setup control or the Playwright scenario to enroll the disposable cohort before joining tabs. Confirm each participant only after protected operations settle. The candidate URL takes `?request=<migration-request-ID>`. After a verified cutover, its visible marker check and receipt probe are available. Keep both pinned links available independently.

The automated rehearsal writes through real task, habit, history, preference and reset repositories. It queues a protected in-flight write, denies early readiness, waits for the write to commit, rejects delayed ordinary writes after admission, and verifies a read-only Backup v2 snapshot still succeeds. The broader native suite covers draft settlement/discard, same-generation field conflict, habit positive mutations, reset and stale generation, and special Focus transactions. It also verifies cancellation during an active blocked upgrade, lease recovery, late historical writes inside the exclusive upgrade fingerprint check, and real process termination in the Chromium scenarios.

The English staging shell provides keyboard-addressable preparation, tab acknowledgement, Focus review, verified receipt reconciliation, cancellation and retry. Focus review was tested at 390 pixels and the pinned regression covered Arabic RTL and keyboard export. Hands-on screen-reader and native touch qualification remain open. Active/uncertain Focus requires review and remains in v5. Recoverable completion requires a second explicit user action and an exact durable receipt. The previous owner is retired atomically, and the pending long break and one Focus completion survive. Staging never stops or completes a session merely to proceed.

## Outage and authority

The release test opens a genuine historical v5 client, prepares two peers, and confirms native contention before the candidate transaction starts. The database remains v5 while blocked. A successful commit preserves the reviewed source, excludes the old v5 opener with VersionError, and admits only the candidate probe. A missing marker fault rolls back the attempted upgrade. Candidate, fallback and rollback refuse the remaining v5 workspace, which is writable again after cancellation.

The server takes both candidate HTML and JavaScript offline with HTTP 503. A fresh fallback load and a separate read-only rollback load export the same canonical Backup v3 bytes as the admitted candidate and the reviewed records. Backup v3 is independently decoded and Progress is recalculated under the saved-data rules. Source/candidate/fallback comparison covers identity, authoritative values and derived metrics. H8-C and H8-E mixed-fixture regressions test actual extended v6 data and exact no-write snapshots. Restored candidate availability reopens the same verified authority. It demonstrates committed-workspace service recovery and fixture receipt admission, with normal application editing still unavailable.

## Verification and resources

| Suite                                                             | Passed | Failed | Skipped |
| ----------------------------------------------------------------- | -----: | -----: | ------: |
| Full unit/integration, including 13 active legacy migration tests |    191 |      0 |       0 |
| Native staging, final full run                                    |     14 |      0 |       4 |
| Supplemental source-equality run before timing correction         |      2 |      1 |       0 |
| Historical, H8-D/E and Focus regressions                          |     87 |      0 |      12 |
| Pinned fallback, compatible rollback and oversized recovery       |     16 |      0 |       2 |
| Production Chromium smoke                                         |      5 |      0 |       0 |
| Safety-file capability / OPFS harness                             |      3 |      1 |       0 |

The first Chromium staging invocation aborted during test discovery because Playwright's CommonJS loader could not load the CLI guard using `import.meta`. The separate CLI guard now uses the resolved entry path and the standalone Node launcher was verified. The first runnable Chromium suite passed all five cases. An intermediate three-engine staging run passed 11 and skipped four. Two later runs failed the WebKit representative case at the assertion that polls for committed state with a five-second window. The broader run had 13 passes, one failure and four skips, with the coordinator still staged. The source-equality run had two passes and one failure, with the coordinator verifying. The final test awaits the native cutover promise, then checks committed state and exact source equality within the existing 90-second case deadline. No suite timeout or resource limit changed. The OPFS failure is the WebKit runner's existing `getDirectory() UnknownError` during byte binding. It remains a failure independent of the three-engine IndexedDB staging results. Scope-limited Chromium scale, worker, suspension and process-termination checks account for the applicable skips.

Build, TypeScript and lint passed. The initial production bundle is unchanged at **382.97 kB** against the **400 kB** warning budget. No H8-F routes or stage controls appeared in the production build output.

The first runnable Chromium measurement migrated 126 tasks with a 290,735-byte canonical export and a 53 ms native exclusive window. Its two 4,601-task comparisons both exported 10,868,787 bytes. Verified admission took 2,117 ms and 1,998 ms, with 1,866 ms and 1,724 ms inside the native exclusive transaction. These are desktop workload observations. The final full staging run passed all six Chromium cases and four each in WebKit and Firefox. The two repeated Chromium upgrades reached verified admission in 1,410 and 1,308 ms. The four skips are the Chromium-only worker and scale cases in WebKit and Firefox.

The 4,601-task migration threshold is 60 seconds through verified admission on qualified Chromium desktop. The 67,123,436-byte historical file uses the existing isolated oversized conversion and pinned export regression. The production reader limit remains 67,108,864 bytes. The current fixture can exercise injected quota failure and rollback. Reliable peak heap, real disk pressure and physical-device performance remain unmeasured.

```powershell
npm.cmd run build
npm.cmd run typecheck
npm.cmd run lint
npx.cmd prettier --check e2e/staging-release e2e/legacy-cutover/focus-handoff-entry.ts 'docs/DOOP_H8F_*.md'
$env:VITEST_MAX_WORKERS='1'
npm.cmd test
git diff --check

$env:PLAYWRIGHT_BROWSERS_PATH=(Resolve-Path .playwright-browsers).Path
$env:PLAYWRIGHT_JSON_OUTPUT_NAME='dist/h8f-stage-final.json'
npm.cmd run e2e -- -c e2e/staging-release/playwright.config.ts --workers=1 --output=test-results/h8f-stage-final --reporter=list,json
$env:PLAYWRIGHT_JSON_OUTPUT_NAME='dist/h8f-source.json'
npm.cmd run e2e -- -c e2e/staging-release/playwright.config.ts --workers=1 --grep 'independent same-origin release' --output=test-results/h8f-source --reporter=list,json
$env:PLAYWRIGHT_JSON_OUTPUT_NAME='dist/h8f-legacy.json'
npm.cmd run e2e -- -c e2e/legacy-cutover/playwright.config.ts --workers=1 --grep 'H8-[DE]|unmodified v5 build|participation ' --output=test-results/h8f-legacy --reporter=list,json
$env:PLAYWRIGHT_JSON_OUTPUT_NAME='dist/h8f-fallback.json'
npm.cmd run e2e -- -c e2e/pinned-fallback/playwright.config.ts --workers=1 --grep 'H8-E|byte-identical|fresh same-origin|pending legacy Focus|above-cap candidate|Arabic keyboard' --output=test-results/h8f-fallback --reporter=list,json
$env:PLAYWRIGHT_JSON_OUTPUT_NAME='dist/h8f-opfs.json'
npm.cmd run e2e -- -c e2e/protected-replace/playwright.config.ts --workers=1 --project=webkit-mobile --project=chromium-desktop --grep 'probes secure-context|binds verified bytes' --output=test-results/h8f-opfs --reporter=list,json
$env:PLAYWRIGHT_JSON_OUTPUT_NAME='dist/h8f-production.json'
npm.cmd run e2e -- --workers=1 --project=chromium-desktop --grep 'downloads a versioned backup|failed Clear receipt|rapid typing debounces|tracks the selected civil date|four-field queue' --output=test-results/h8f-production --reporter=list,json
```

[Final native staging](../e2e/staging-release/dist/h8f-stage-final.json) · [Earlier staging run](../e2e/staging-release/dist/h8f-native-reviewed.json) · [Historical and Focus](../e2e/legacy-cutover/dist/h8f-legacy.json) · [Fallback and rollback](../e2e/pinned-fallback/dist/h8f-fallback.json) · [OPFS](../e2e/protected-replace/dist/h8f-opfs.json)

## Production isolation

H8-F adds only staging and fixture source. The production application still opens IndexedDB v5, exports published Backup v2, and keeps migration, Protected Replace and Merge disabled. The stage accepts only local connections. Candidate and recovery artifacts were served only in disposable local contexts.

[Release gate decisions](DOOP_H8F_PHASE_B_RELEASE_GATES.md) · [H8-E write inventory](DOOP_H8E_WRITE_FENCING_AND_ROLLBACK_REPORT.md)
