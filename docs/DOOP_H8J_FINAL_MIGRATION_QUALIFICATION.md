# Doop H8-J final migration qualification

**Phase C recommendation: NO-GO.** The loopback desktop rehearsal qualifies the migration protocol and the supported recovery operations. Phase B closure remains on hold pending authorized release-origin artifacts, physical-device qualification and product-owner sign-off. Production still runs IndexedDB v5 and Backup v2.

## Evidence and decision by gate

| Gate                                          | Result                              | Evidence and remaining condition                                                                                                                                                                                                                                                                                                                                                                                                                                |
| --------------------------------------------- | ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Independently buildable primary               | Pass for the staging candidate      | Two standalone esbuild runs produced byte-identical candidate JavaScript matching the served bytes, manifest SHA-256 and shell SRI. Staging assembles the HTML and serves shared staging CSS at runtime. The primary is a Focus and admission qualification shell. A packaged normal-service release, complete origin-bound asset inventory and approved deployment remain open.                                                                                |
| Independent recovery and return               | Pass for supported desktop recovery | Pinned fallback and read-only rollback open verified v6 and export while candidate HTML and JavaScript return HTTP 503. The 1.2.0 writable recovery artifact supports its approved subset on the same profile. Saved records, canonical exports and Focus evidence survive return to the primary. The shell retains restrictions from H8-H and H8-I. Live runtime is recoverable in the original browser profile. Portable Backup v3 carries committed data.    |
| Asset, cache and worker behavior              | Pass in the tested staging scopes   | Candidate HTML, JavaScript and 503 responses use `no-store`. Fingerprinted fallback, rollback and writable recovery assets use immutable caching. The Chromium candidate-scoped worker outage leaves the independent routes accessible. SRI refuses a mismatched candidate bundle. A previously loaded fallback exports offline. Cold offline startup, a pre-existing root-scoped worker on the intended deployment origin, and deployment routing remain open. |
| Authority, historical client and interruption | Pass on the tested desktop cases    | A live v5 connection blocks the native upgrade. Actual v5 bundles fail to reopen after verified v6 commit. Pending writes must settle before acknowledgement. A crash test observed catalog version 6 while the opened database was still v5. Only the opened connection and durable marker can authorize writers. Unresolved Focus remains blocked; matching receipts reconcile once.                                                                          |
| Data and resource envelope                    | Qualified fixture scope             | Browser checks compare canonical records and independently recovered backups, including timing segments, cycle, settings and supported metrics. The 4,601-task staging and oversized historical recovery cases exercised their existing Chromium limits. Capture actual mobile quota and storage pressure before approving the launch envelope.                                                                                                                 |
| Physical devices                              | Open, migration blocker             | Android Chrome and iOS Safari were unexecuted on physical hardware. No usable Android/iOS device tooling or matching connected device was identified. The fallback's 320 px Arabic Dark run uses a desktop engine with viewport and color emulation.                                                                                                                                                                                                            |
| Authorized deployment and operations          | Open, migration blocker             | The available staging builds explicitly require loopback. The v5 admission adapter remains isolated. Release engineering must qualify a release-built prepared v5 client, primary and recovery artifact set at the authorized nonproduction HTTPS origin, then verify same-origin availability and rollout operations.                                                                                                                                          |
| Product approval                              | Open, migration blocker             | Approve the cohort and support envelope, verified-idle Focus preflight, outage and emergency read-only policy, maximum wait and escalation, and validation evidence required before continuing.                                                                                                                                                                                                                                                                 |

The recovery artifacts satisfy the scoped loopback migration and recovery requirements. Release-ready normal service and a qualified deployment origin are separate conditions. More isolated infrastructure would add little evidence at this gate. The essential compatibility work is to qualify the actual release artifact set and run the physical-device checklist on an approved staging origin. No application source or infrastructure changes were made for H8-J.

### Artifact fingerprints

| Artifact                  | Identity                          | Verified SHA-256                                                   |
| ------------------------- | --------------------------------- | ------------------------------------------------------------------ |
| Primary staging candidate | `h8f.1`, 429,512 JavaScript bytes | `a0ffd6d4ce8a2d63e9082a766e07757aca8ced3bd59cdc2de95c8ee5cfca086b` |
| Fallback                  | `1.1.0`, manifest                 | `9ef5dd06d1e5df937e1b3597cadf0152162237809780f93510a60f95bba4123a` |
| Read-only rollback        | `1.1.0-readonly`, manifest        | `2419c8fcd0cbca7db6ff6413e72899786c7fe2cdafdff5740290b76c273caa54` |
| Writable recovery         | `1.2.0`, manifest                 | `2f6f7cb02f9eda6cfa566c3c24bc723a9e8eca69f9e8a1bcab35060e6f71c62e` |

The recovery manifests matched before and after rebuilding, and their asset hashes matched actual responses before and during the outage. The primary's staging bundle is separate from the production initial bundle. A release build of the primary still needs its own package and budget check. The HTTP probe initially expected immutable caching for the primary script. Inspection showed the stage deliberately sends `no-store`, and the corrected probe passed without a server change. The Node staging import emitted a module-type warning and completed successfully. The Android host command was checked on the desktop, including listener shutdown. [HTTP evidence](../dist/h8j-artifact-http.json)

## Final policy and approvals

**Recommended Focus policy:** Block native migration until the authoritative workspace can safely enter the idle handoff state. Preserve saved activity, exact receipts, verified time and pending cycle state. If an owner is unavailable, wait or cancel. A qualified current client may reconcile exact committed evidence once or perform an explicitly approved disposition through the existing review flow. An elapsed deadline, silent owner or blocked tab supplies no time evidence.

Product-owner approval is required for the supported cohort and release origin, the unavoidable wait or cancellation policy for unresolved Focus and drafts, the read-only emergency window and normal-service recovery target, and the conditions under which operations halt or restart the rollout. The recommended default is to keep a workspace on v5 when readiness, compatibility, or recovery availability cannot be demonstrated.

### Separate gates

- **Protected Replace stays NO-GO.** It needs a user-selected external destination, write completion and close, independent readback, byte and semantic equality at a matching generation/revision, explicit Focus preflight, atomic replacement and durable interruption receipts. H8-F's WebKit OPFS `UnknownError` and unexecuted native external-file checks remain relevant. This is a restoration gate independent of migration. A verified supported export is required for the migration preflight in the runbook. It does not grant authority to Replace. [H8-F external safety evidence](DOOP_H8F_PHASE_B_RELEASE_GATES.md#external-safety-file)
- **Merge stays NO-GO.** It requires independent product approval of identity, collision and conflict policy, deduplication, atomicity and retries. A validated backup or successful cutover grants no Merge permission.
- Richer recovery UI, audio and broader product features follow their existing acceptance tracks. The rollout may not rely on any of those workflows until the owner approves the scope and its available service path.

## Verification

| Lane                                                       | Passed | Failed | Skipped | Scope                                                                                                           |
| ---------------------------------------------------------- | -----: | -----: | ------: | --------------------------------------------------------------------------------------------------------------- |
| Unit and integration                                       |    191 |      0 |       0 | 19 files with all 13 legacy migration cases active.                                                             |
| Writable recovery and return to primary                    |     32 |      0 |       4 | Chromium 12, WebKit 10, Firefox 10. Two Chromium-only termination scenarios skip in each other engine.          |
| Same-origin migration and cache rehearsal                  |     14 |      0 |       4 | Chromium 6, WebKit 4, Firefox 4. Large migration and worker/SRI scenarios are Chromium-only.                    |
| Historical client and active Focus handoff                 |     14 |      0 |       4 | Chromium 6, WebKit 4, Firefox 4. Participation restart and process-termination cases are Chromium-only.         |
| Pinned fallback, oversized conversion and 320 px emulation |     14 |      0 |       4 | Chromium 6, WebKit 4, Firefox 4. The oversized and process-termination cases are Chromium-only.                 |
| Production Chromium smoke                                  |      5 |      0 |       0 | Backup download and validation, failed reset rollback, task autosave and queue, historical habit date behavior. |

[Writable recovery JSON](../e2e/compatible-service/dist/h8j-service.json) · [Staging JSON](../e2e/staging-release/dist/h8j-staging.json) · [Historical-client JSON](../e2e/legacy-cutover/dist/h8j-historical.json) · [Fallback JSON](../e2e/pinned-fallback/dist/h8j-fallback.json) · [Production smoke JSON](../dist/h8j-production-smoke.json)

The repeated 4,601-task Chromium fixture took 1038 ms and 1078 ms for admission against its 60-second threshold. Both canonical exports were 10868787 bytes. The prepared harness uses an 8,192-row per-store read guard. The measured fixture and that guard do not establish a supported production resource ceiling.

Production build, TypeScript, lint, and scoped formatting were checked. Production initial bundle **383.24 kB**, below the **400 kB** warning threshold. The isolated Focus runtime marker was absent from compiled production JavaScript. All tests used disposable workspaces. Process termination in the browser suites is Chromium-only unless stated otherwise.

Browser commands from the repository root in PowerShell. The report filenames are relative to each Playwright config, except the root production smoke report.

```powershell
node e2e/compatible-service/build.mjs
node e2e/pinned-fallback/build.mjs
node e2e/pinned-fallback/build-rollback.mjs
npm.cmd run build
npm.cmd run typecheck
npm.cmd run lint
$env:VITEST_MAX_WORKERS='1'
npm.cmd test
npx.cmd prettier --check docs/DOOP_H8J_FINAL_MIGRATION_QUALIFICATION.md docs/DOOP_H8J_PHYSICAL_DEVICE_CHECKLIST.md docs/DOOP_H8J_PRODUCTION_CUTOVER_RUNBOOK.md

$env:PLAYWRIGHT_BROWSERS_PATH=(Resolve-Path .playwright-browsers).Path
$env:PLAYWRIGHT_JSON_OUTPUT_NAME='dist/h8j-service.json'
npm.cmd run e2e -- -c e2e/compatible-service/playwright.config.ts --workers=1 --output=test-results/h8j-service --reporter=list,json
$env:PLAYWRIGHT_JSON_OUTPUT_NAME='dist/h8j-staging.json'
npm.cmd run e2e -- -c e2e/staging-release/playwright.config.ts --workers=1 --output=test-results/h8j-staging --reporter=list,json
$env:PLAYWRIGHT_JSON_OUTPUT_NAME='dist/h8j-historical.json'
npm.cmd run e2e -- -c e2e/legacy-cutover/playwright.config.ts --workers=1 --grep 'unmodified v5 build|participation restart|handoff completion abort|handoff competing owners|rehearsal historical Focus|isolated Chromium browser crash' --output=test-results/h8j-historical --reporter=list,json
$env:PLAYWRIGHT_JSON_OUTPUT_NAME='dist/h8j-fallback.json'
npm.cmd run e2e -- -c e2e/pinned-fallback/playwright.config.ts --workers=1 --grep 'byte-identical|fresh same-origin|pending legacy Focus|above-cap candidate|termination during export|Arabic keyboard' --output=test-results/h8j-fallback --reporter=list,json
$env:PLAYWRIGHT_JSON_OUTPUT_NAME='dist/h8j-production-smoke.json'
npm.cmd run e2e -- --workers=1 --project=chromium-desktop --grep 'downloads a versioned backup|failed Clear receipt|rapid typing debounces|tracks the selected civil date|four-field queue' --output=test-results/h8j-production-smoke --reporter=list,json
```

[Physical-device checklist](DOOP_H8J_PHYSICAL_DEVICE_CHECKLIST.md) · [Production cutover runbook](DOOP_H8J_PRODUCTION_CUTOVER_RUNBOOK.md) · [H8-I compatibility](DOOP_H8I_V6_FOCUS_COMPATIBILITY_REPORT.md) · [H8-I readiness](DOOP_H8I_PHASE_B_FINAL_READINESS_ASSESSMENT.md) · [H8-F release gates](DOOP_H8F_PHASE_B_RELEASE_GATES.md)
