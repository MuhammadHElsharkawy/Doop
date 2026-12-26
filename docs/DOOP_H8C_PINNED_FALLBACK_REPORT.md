# Doop H8-C Pinned Read-Only Fallback

## A. Artifact and release identity

The fallback is a separately bundled HTML, CSS and TypeScript application. It uses a deliberately small static shell and carries only the validators and portable codec it needs. It never loads an Angular application entry, candidate runtime chunk, remote font, repository or background service. Shared persisted preference constants were extracted into a pure module so the same validators can run without the Angular preferences service. Existing application callers retain the same exports and behavior.

Run `node e2e/pinned-fallback/build.mjs` to build version **1.0.0**. The root `dist/doop-fallback/1.0.0/manifest.json` points to the full build ID. The independently servable files are under `dist/doop-fallback/1.0.0/<buildId>/`. Do not use the mutable local manifest pointer as a recovery URL. The version/build-ID path, filename hashes, manifest SHA-256s and Subresource Integrity pins let an operator serve and verify a complete artifact independently. The build refuses unexpected workspace-layout fingerprints and application startup or writer modules in the bundle. A second build was compared byte for byte.

The qualified build ID is `6143874f566395b008ec9adec0a7f6402ac83539edab3e121e7f8500a786183e`. The static entry is **2,388 bytes**, JavaScript **33,071 bytes**, and CSS **2,306 bytes**, totaling **37,765 bytes** before compression and excluding the manifest. Node 22.22.3 and esbuild 0.28.2 produced the bytes. Serve the files from the immutable build directory with their original names and MIME types. The manifest records the hash of each file. [Qualified manifest](../dist/doop-fallback/1.0.0/6143874f566395b008ec9adec0a7f6402ac83539edab3e121e7f8500a786183e/manifest.json)

This version intentionally binds to the **H8-B candidate only**, on loopback for qualification. Its admitted IndexedDB version is **6**, its committed marker is `doop-h8b-portable-2`, and its schema SHA-256 is `c4de065b4bda7feb2f2093484be27048914e3f2a317ede002a5610ef79505e0d`. Older generation-fence prototype markers, v5 and future versions fail closed. The legacy/v5 read-only lane specified in the wider H7-D rollout is still separate. This artifact handles only verified candidate Backup v3 and provides no v2 compatibility export or downgrade.

## B. Read-only verification

The fallback opens an existing database without a requested version. IndexedDB may propose creation when the named database is missing. The handler aborts that versionchange synchronously and no database is committed. All data transactions are explicitly readonly. It closes connections after reads, on versionchange or invalidation, and after export or error. A five-second wait handles blocked opening, and late connections are closed without reading data.

Browser probes compare native store keys and values, version, head, draft and local receipt records before and after actual prepared downloads. Runtime instrumentation rejects write transactions and preference writes and records versionless opens. The UI exposes Check again, Prepare, Cancel, a validated download, and a language link. There is no public writer interface. The artifact does not repair, reset, migrate, acknowledge Focus, update backup metadata or install a service worker. These are application-level guarantees. They do not sandbox other same-origin scripts.

## C. Committed workspace compatibility

The fallback checks the actual opened version, all 17 store descriptors and native indexes including the unique multi-entry task ID index. It validates the exact committed head, UUID incarnation, generation and revision, workspace identity and portable provenance. It verifies physical keys and packed task page membership and runs the shared referential and record-state validators before exposing counts. It requires a single control head and accepts only the recognized device-local draft and correctly bound receipts. The H8-B revision has no mandatory receipt for an idle fixture snapshot. Any existing operation receipt must match its incarnation and generation and cannot refer to a future revision. Unknown Focus/owner state, malformed receipts and incomplete markers fail closed. A future production migration's handoff seal is separate and cannot be inferred from this marker.

## D. Portable export and concurrency

Each export reads a fresh snapshot in one native readonly transaction and checks it against the state the user reviewed. The codec serializes, frames, and independently decodes Backup v3. A separate readonly head check then compares incarnation, generation and revision before creating a downloadable Blob. Edits, reset, versionchange, closed handles or cancellation discard the attempted output. The captured copy is an immutable point-in-time snapshot. No action on it affects the source or proves an external safety copy.

The workspace reader paginates native requests, enforces a 96 MiB data budget and caps the number of physical frames. The H8-B recovery codec enforces its existing 96 MiB wire cap, per-frame, depth and structural limits and cancellation checks. The codec reuses bounded parsing. Native IndexedDB may materialize page values before size checks, and desktop results do not establish physical-memory or resource guarantees. Local drafts and control receipts are retained in the source and excluded from the portable file.

The browser compares a real downloaded file against the full canonical seeded snapshot, decodes it independently, restores it into a separate disposable candidate DB, and checks deterministic re-export. The large 4,604-task case verifies packed-record export and narrow Arabic keyboard operation. Existing portable and v2 regression suites qualify adjacent supported paths separately.

## E. Outage and independent staging rehearsal

A loopback server serves only the manifest-listed fallback assets on the immutable version/build-ID path. Requests to the candidate entry and bundles receive 503 or 404. A fresh visit to the fallback verifies a committed workspace, then an already loaded page prepares the snapshot after browser network access is disabled. A different origin cannot see the workspace. A mixed release response fails integrity checks and the recovery page displays the pinned-load message with export unavailable. The tests verify accessible status and error messages, keyboard interaction and EN/AR direction on desktop browsers. Full screen-reader and physical-device qualification remain separate.

Versioned HTTP caching and already-loaded offline use are separate from a guaranteed cold offline launch. No service worker or cache installation was added. Candidate and recovery hosts can be operated separately behind the same origin, but a production host, reverse proxy, cache policy and independently available deployed asset set have yet to be approved and rehearsed. No production or remote staging deployment was performed.

## F. Verification

| Suite                                                         | Passed | Failed | Skipped |
| ------------------------------------------------------------- | -----: | -----: | ------: |
| Unit and integration, including all 13 legacy migration tests |    191 |      0 |       0 |
| Pinned fallback Chromium main matrix                          |     15 |      0 |       0 |
| Pinned fallback WebKit main matrix                            |     14 |      0 |       1 |
| Pinned fallback Firefox main matrix                           |     14 |      0 |       1 |
| Pinned fallback Chromium supplemental cases                   |      2 |      0 |       0 |
| Relevant v2 and H4-D native backup compatibility              |      8 |      0 |       0 |
| Historical cutover and late Focus regressions                 |     12 |      0 |       6 |
| H8-B candidate recovery regressions                           |      4 |      0 |       0 |

The two main skips and six older cutover skips are Chromium-only CDP termination scenarios. The unfiltered main matrix was started before adding the two targeted supplemental cases. The filtered command below reproduces its 45 scheduled cases. The supplemental run tested actual startup process termination during an uncommitted candidate transition and exported the native candidate created from the genuine oversized legacy file. Its **67,123,886-byte** download matched the canonical conversion's SHA-256. No WebKit or Firefox execution is claimed for the supplemental cases.

The first Chromium run recorded 11 passes and two fixture failures. The test inspector tried to open an empty future store list as a transaction, and the test reset left dependent data in the portable graph. The corrected fixtures check the empty native layout directly and clear the graph atomically for the reset race. A discovery invocation returned no tests during the supplemental edits. The reviewed filter selected both cases and both passed. Production build, TypeScript, lint, scoped formatting and `git diff --check` passed.

From the repository root, with the retained historical and H8-B fixtures present in `dist`:

```powershell
node e2e/pinned-fallback/build.mjs
npm.cmd run build
npm.cmd run typecheck
npm.cmd run lint
npx.cmd prettier --check 'e2e/pinned-fallback/*' e2e/portable-v3/candidate-layout.ts e2e/portable-v3/native-workspace.ts src/app/core/preferences/preferences.contract.ts src/app/core/preferences/preferences.service.ts src/app/core/persistence/record-validation.ts src/app/core/persistence/backup.ts 'docs/DOOP_H8C_*.md'
$env:VITEST_MAX_WORKERS='1'
npm.cmd test
git diff --check
$env:PLAYWRIGHT_BROWSERS_PATH=(Resolve-Path .playwright-browsers).Path

$env:PLAYWRIGHT_JSON_OUTPUT_NAME=Join-Path (Get-Location) 'dist/h8c-native.json'
npm.cmd run e2e -- -c e2e/pinned-fallback/playwright.config.ts --grep-invert 'startup crash|above-cap candidate' --output=test-results/h8c-native --reporter=list,json
$env:PLAYWRIGHT_JSON_OUTPUT_NAME=Join-Path (Get-Location) 'dist/h8c-supplement-reviewed.json'
npm.cmd run e2e -- -c e2e/pinned-fallback/playwright.config.ts --project=chromium --grep 'startup crash|above-cap candidate' --output=test-results/h8c-supplement-reviewed --reporter=list,json
$env:PLAYWRIGHT_JSON_OUTPUT_NAME=Join-Path (Get-Location) 'dist/h8c-backup.json'
npm.cmd run e2e -- -c e2e/measurable-backup/playwright.config.ts --output=test-results/h8c-backup --reporter=list,json
$env:PLAYWRIGHT_JSON_OUTPUT_NAME=Join-Path (Get-Location) 'dist/h8c-cutover.json'
npm.cmd run e2e -- -c e2e/legacy-cutover/playwright.config.ts --workers=1 -g 'rehearsal blocks on the real old tab|late persisted start|browser crash aborts a staged cutover|crash at committed-unverified|crash at blocked|unmodified v5 build closes' --output=test-results/h8c-cutover --reporter=list,json
$env:PLAYWRIGHT_JSON_OUTPUT_NAME=Join-Path (Get-Location) 'dist/h8c-portable.json'
npm.cmd run e2e -- -c e2e/portable-v3/playwright.config.ts --project=chromium -g 'native mixed records|dedicated worker stages|same-generation task|large native workspace' --output=test-results/h8c-portable --reporter=list,json
```

## G. Production isolation

No fallback route, bundle or activation flag was added to the Angular build. The production connector remains IndexedDB v5. The published Backup v2 and import cap are unchanged. Protected Replace, Merge, production v6 and new feature writers remain disabled. The production initial bundle measured **382.72 kB**, compared with H8-B's 382.73 kB and the unchanged 400 kB warning budget. The historical transpose in the qualification fixture operates only on disposable, known quiet v5 workspaces and preserves supported records. It blocks pending Focus, never acknowledges a session, and is outside the artifact.

## H. Remaining Phase B gates

- Complete the prepared v5 client, production-compatible client exclusion and Focus handoff. The pending and uncertain cases preserve evidence and refuse action. The older H2 migration harness and test-only legacy transpose do not provide production orchestration.
- Qualify an independently hosted same-origin path, pin a deployable release, and independently verify cache and outage behavior. Qualify cold offline recovery and the wider v5 recovery lane if those are in the approved deployment strategy.
- Verify physical Android, iOS Safari and desktop device floors. Real storage pressure, external native file picker write/close/readback, OS restart, compatible writable rollback and production external safety-file evidence remain unverified. WebKit's separate OPFS limitation is unaffected because this artifact uses IndexedDB.

## I. Decision and next bounded task

**H8-C meets the acceptance criteria for the pinned candidate fallback in isolated staging.** Production deployment, production migration and restore remain no-go. The first bounded follow-up is to implement the prepared v5 client and its persisted cutover-admission check. Rehearse one atomic candidate commit requiring the approved Focus idle or receipt disposition and exact authority markers, with the pinned artifact available when admission or recovery fails. Keep production activation and the writable rollback release separately gated.

[Fallback qualification matrix](DOOP_H8C_FALLBACK_QUALIFICATION_MATRIX.md) · [H7-D rollout plan](DOOP_H7D_SHARED_CONTRACT_IMPLEMENTATION_PLAN.md)
