# Doop H2-C.2D legacy client cutover verification

11 December 2026 · Production remains on IndexedDB v5.

**Finding.** The experimental same-origin version barrier excludes the actual historical v5 Doop build once the upgrade commits and a new connection verifies the compatibility marker. A blocked upgrade authorizes no destructive work. An old connection can continue writing until it closes, including while the resident app is offline or after a frozen tab resumes. After a forced browser crash, the catalog output and version observed on a real database connection differed.

This experiment follows the final handoff's source precedence and the H2-C.2C proposal. It stays outside production and its restore entry points. [Final handoff](DOOP_FINAL_DESIGN_HANDOFF.md#authority-and-source-coverage) · [H2-C.2C proposal](DOOP_H2C2C_WRITE_FENCING_REPORT.md#f-older-client-cutover-proposal) · [H2-C.2B evidence](DOOP_H2C2B_PRODUCTION_SAFETY_READINESS.md) · [Reliability contract](DOOP_RELIABILITY_ACCESSIBILITY.md#backup-restore-and-destructive-actions)

## A. Historical build evidence

- **Revision** `4a167e0f2e13fd2df0a2deac8aa3ad7dd1626466` (`fix(storage): repair legacy workspace metadata during v5 migration`). This is the committed baseline before the working-tree write fence. Its database connector explicitly requests v5 and closes when its versionchange callback runs. Task add opens a task-only transaction without comparing workspace generation. The test drives the actual historical Angular UI through **Add task** and **Save task**.
- **Build** Git archive extraction in ignored `dist/h2c2d-history/source` preserved the current checkout and index. Matching historical and workspace lockfiles were used with existing dependencies. The build ran with Node **22.22.3**, npm **12.2.0**, Angular **22.3.0**, and idb **8.0.4**. Its production entry is `main-MRF4J46P.js` and its initial bundle was **370.15 kB**. No dependencies were installed or upgraded.
- **Isolation** A fresh loopback origin serves both the original compiled app and the cutover probe. They need the same origin and database name to contend for real connections. The browser tests use fresh contexts. The crash/restart test uses a separately launched Chromium process and a unique test-output profile. The probe checks the loopback origin, test route and origin marker before accessing IndexedDB. The dedicated config selects the cutover checks separately from the ordinary browser suite. [Browser checks](../e2e/legacy-cutover/legacy-cutover.check.ts) · [Production connector](../src/app/core/database/workspace-database.ts)

## B. Versioned cutover design

1. Validate the existing v5 workspace before an upgrade request. The probe reads the nine object stores and checks record shapes and schedule references. Its full fixture reads are for verification. A production migration needs a bounded validator for its supported workspace range.
2. Request v6 explicitly on the same database and origin. An open or blocked request leaves the compatibility gate closed. The browser must first wait for old connections to close. Sending versionchange does not itself close a connection.
3. Revalidate v5 inside the versionchange transaction after older connections are gone. An old writer may legally change v5 after preflight. The probe creates one experimental compatibility store and marker in that transaction. It does not change the existing records, generations, timer, indexes or receipts.
4. Open the experimental gate only after the open request succeeds, the returned connection reports v6, and the committed marker is read. A blocked or aborted request, unexpected version, missing marker or unreadable data leaves it closed. The probe contains no live restore action.
5. On restart or an unknown outcome, inspect the database without requesting a version and abort attempted creation. Verify the version on the returned connection and its marker. A start request, staged marker or `indexedDB.databases()` listing is insufficient. The unversioned open is limited to recovery inspection in the proposed design. [IndexedDB connection queues](https://w3c.github.io/IndexedDB/#opening) · [Blocked event](https://developer.mozilla.org/en-US/docs/Web/API/IDBOpenDBRequest/blocked_event) · [Probe](../e2e/legacy-cutover/browser-entry.ts)

**Crash discovery.** Chromium was terminated while an experimental versionchange transaction was deliberately held open after staging the marker. After restart the catalog listed **6** and the connection opened without a requested version reported **5**. The initial probe trusted the listing and its recovery path requested v6 without staging a marker, so readiness failed. The revised probe read the actual version without requesting an upgrade, verified intact v5 data, and retried explicitly. This observed mismatch is evidence from the tested environment. Production should use the authoritative open plus marker on recovery.

## C. Test matrix

| Scenario                               | Evidence asserted                                                                                                                                                                                                                                                                                                                                             |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A · Cooperative old client open        | Real historical UI creates a task. The historical connection receives versionchange and calls close. All nine stores and both indexes compare equal after cutover. The original bundle and current production v5 connector fail to open v5 after commit.                                                                                                      |
| A · Ignored versionchange              | The test intercepts the old client's versionchange callback registration so it leaves the connection open. The old app still writes through its real UI with networking disabled. Candidate reads and writes reject while blocked. Closing the old tab releases the upgrade and both tasks survive.                                                           |
| B · Frozen old tab                     | Chromium CDP freezes the actual historical page with its versionchange callback intentionally suppressed. The candidate remains blocked. After resume the old UI writes while v5 remains authoritative. The upgrade starts after the tab closes and retains that write.                                                                                       |
| C and E · Reopen, rollback and offline | The historic app's v5 request returns `VersionError`, displays storage retry and leaves task creation disabled. Retry fails and the v6 data remains intact. The barrier survives a normal Chromium process restart. A fresh cold offline navigation cannot load the fixture's no-cache assets. Resident offline behavior was tested separately in scenario A. |
| D · Concurrent compatible clients      | Two candidates queue behind a v5 blocker. After release only one upgrade callback executes. Both verify the marker. The current repository, using an isolated v6 connection adapter, rejects a delayed write with an old workspace generation and permits fresh work after reload. A synthetic generation increment leaves product records intact.            |
| Failure · Late invalid data            | An invalid synthetic row written after preflight causes in-transaction validation to abort. Preflight rejects the same malformed source on retry. The actual opened version remains 5.                                                                                                                                                                        |
| Failure · Storage abort and retry      | Injected quota failure after staging the compatibility record aborts the upgrade. Existing records, settings, indexes and receipt rows compare equal. An explicit retry succeeds. This uses an injected failure rather than real disk exhaustion.                                                                                                             |
| Failure · Browser process crash        | CDP kills only the separately launched Chromium process after staging the marker. Test-only IndexedDB requests keep the upgrade open until crash. After restart durable v5 records compare equal. Explicit retry succeeds, and a second normal restart verifies post-cutover persistence and old-bundle refusal. No OS power-loss simulation.                 |

| Check                                                            | Result                                                                                                                                                                                                                                                                                                                           |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Historical production build                                      | Passed. **370.15 kB** initial. Served the exact original Angular build to the browser tests.                                                                                                                                                                                                                                     |
| Current production build                                         | Passed. **398.42 kB** initial, within the existing 400 kB warning budget and equal to H2-C.2C. No compatibility probe marker or route appeared in the production JS.                                                                                                                                                             |
| Filtered Vitest                                                  | **130 passed** in 14 files, consistent with H2-C.2C. Four title exclusions and nine file exclusions remain.                                                                                                                                                                                                                      |
| Chromium                                                         | **7 passed**, including real historical writes, both success and failed upgrade, a browser-process crash and post-cutover restart.                                                                                                                                                                                               |
| Other engines                                                    | Windows Playwright WebKit passed all five portable cases. Firefox crashed at browserContext.newPage before application assertions in all five portable cases, consistent with H2-C.2B. The two Chromium CDP cases per engine were inapplicable, for four skips overall. WebKit headless results do not certify macOS/iOS Safari. |
| TypeScript, ESLint, changed-file Prettier and `git diff --check` | Passed. The default Playwright discovery list excludes the isolated cutover checks.                                                                                                                                                                                                                                              |

The first browser attempt exposed the catalog/recovery bug described above. A follow-up fixture exposed its own stale-generation check when seeding preferences after incrementing generation. The final seed writes the fixture generation and preferences together. Neither exploratory failure was classified as a production regression.

```powershell
$rev='4a167e0f2e13fd2df0a2deac8aa3ad7dd1626466'
$base=Join-Path (Get-Location) 'dist/h2c2d-history'
if (Test-Path -LiteralPath $base) { throw 'Historical build directory already exists' }
New-Item -ItemType Directory -Path $base | Out-Null
$archive=Join-Path $base 'historical.zip'
$source=Join-Path $base 'source'
git archive --format=zip "--output=$archive" $rev
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Expand-Archive -LiteralPath $archive -DestinationPath $source
if ((Get-FileHash (Join-Path $source 'package-lock.json')).Hash -ne (Get-FileHash package-lock.json).Hash) { throw 'Historical lockfile differs' }
node --version
npm.cmd --version
$cli=(Resolve-Path .\node_modules\.bin\ng.cmd).Path
Push-Location -LiteralPath $source
try { & $cli build --configuration production --output-path ../compiled } finally { Pop-Location }

npm.cmd run build -- --configuration production --output-path dist/doop-h2c2d
npm.cmd run typecheck
npm.cmd run lint
$env:VITEST_MAX_WORKERS='1'
npm.cmd test -- --filter='^(?!.*(?:upgrades a v3 workspace|installs the unique index on upgrade|upgrades v2 databases|rolls back a failed migration)).*$' --exclude='**/workspace-metadata-upgrade.spec.ts'

$env:PLAYWRIGHT_BROWSERS_PATH=(Resolve-Path .playwright-browsers).Path
$env:PLAYWRIGHT_JSON_OUTPUT_NAME=Join-Path (Resolve-Path test-results).Path 'h2c2d-cutover-chromium.json'
npm.cmd run e2e -- --config e2e/legacy-cutover/playwright.config.ts --project chromium --workers=1 --output=test-results/h2c2d-cutover-chromium --reporter=list,json
$env:PLAYWRIGHT_JSON_OUTPUT_NAME=Join-Path (Resolve-Path test-results).Path 'h2c2d-cutover-engines.json'
npm.cmd run e2e -- --config e2e/legacy-cutover/playwright.config.ts --project firefox --project webkit --workers=1 --output=test-results/h2c2d-cutover-engines --reporter=list,json
npm.cmd run e2e -- --list

.\node_modules\.bin\prettier.cmd --check e2e/legacy-cutover/*.ts docs/DOOP_H2C2D_LEGACY_CLIENT_CUTOVER_REPORT.md
git diff --check
```

Builds, browser traces, result JSON and the disposable persistent Chromium profile are in ignored `dist` and `test-results` directories.

The **13 legacy migration cases** remain outstanding. Four title-filtered cases cover v3 upgrade, v1 indexing, v2 upgrade and v2 rollback. Nine cases are in the metadata upgrade file, including its parameterized v4 malformed inputs. The version-barrier experiment opens and upgrades only disposable v5 fixtures. It avoids the older browser upgrade cases identified by H2-A. [Test isolation audit](DOOP_H2A_DATA_COMPATIBILITY_PLAN.md#what-the-h1-exclusions-actually-cover)

## D. Data safety

Historical assets were built from an exact Git archive. Production source, the v5 version constant, dependencies and designs stayed unchanged. No prototype code entered the production bundle. The loopback server serves only the archive build and test probe. The actual database name is used solely within the fresh loopback origin and Playwright profile. The marker and browser crash are scoped to disposable storage. No destructive restore, live database upgrade, real data access, deployment, Penpot change or commit occurred. Earlier working-tree changes were preserved.

## E. Residual risks

- **Before commit** An old live connection may block indefinitely, including while suspended. The deployment needs clear instructions to resume or close the blocking app. The test's CDP page freeze covers one Chromium execution model. OS and device suspension are separate acceptance cases.
- **After commit** The barrier excludes builds that explicitly open v5. Same-origin code opening the database without a version or a future v6 client that omits fencing is outside that guarantee. Origin and script integrity still matter.
- **Offline and update** No production service worker or supported offline-install flow was found. The historical application reported zero registrations on the tested origin. Explicitly serving stale assets after restart and operating an already-loaded offline app exercise different cases. Unmanaged browser caches, a future PWA and Capacitor packaging are outside this evidence. Existing tabs can outlive deployment.
- **Rollback** Serving a v5-only bundle again cannot reopen committed v6 storage. Do not delete or recreate the workspace. An uncommitted upgrade can abort to v5. After commit, recovery requires a maintenance-forward v6-capable build. If v6 opens with a missing or invalid marker, keep the gate closed and use an approved forward repair.
- **Restore conditions** Old-client exclusion does not establish safety-file write/readback, verified-idle Focus, exclusive live restore coordination or a verified Replace outcome. Those remain separate gates. OI-05 oversized backup portability remains open. [Open decisions](DOOP_OPEN_ISSUES.md) · [H2-C.1 restore plan](DOOP_H2C1_RESTORE_SAFETY_PLAN.md)

## F. Production rollout proposal

1. Approve the explicit v5→v6 transition separately. Define a durable committed marker, bounded migration validation, verified index and row preservation, blocked-user guidance and maintenance-forward recovery. Preserve product records, settings, receipts, generation and backup compatibility.
2. Reproduce the exact legacy/build and browser matrix against the intended deployed assets. Exercise old queued writes, blocked upgrade, lost response, restart, aborted retry and old application rollback. Require a real version-plus-marker check on startup and recovery. Add tests for target native delivery only if approved.
3. Stage a v6-capable build with restore disabled. Keep the gate closed while an old connection can write. Guide users to resume or close old tabs and load a compatible build. Prove the v6-capable rollback artifact before wider rollout.
4. Treat committed and verified v6 as a prerequisite to restore. Take a fresh safety snapshot afterward. The file evidence must bind to the exact current generation/content revision and durable Focus-idle state. Acquire exclusive coordination, recheck the fence inside atomic Replace, and commit generation and its receipt together. Resolve ambiguous restore outcomes from durable state. An attempted or blocked versionchange cannot authorize any of those steps.

## G. Remaining approval gates

- Product-owner approval of the exact schema change and supported browser/device matrix before any production database upgrade.
- Release sign-off on bounded validation, blocked-state UX, actual old-build exclusion, crash reconciliation, and a tested maintenance-forward rollback. Firefox and target Safari still require evidence where supported.
- Separate verification and approval of external safety-file evidence, unsupported-platform and verified-empty policy, durable verified-idle Focus, and the later replace workflow.

## H. Next recommended step

Prepare a reviewable production migration design with restore disabled. The real old bundle is excluded by the tested committed barrier. Complete the target-browser matrix and recovery UX before approving integration or rollout. Keep Protected Replace and Merge disabled until their independent gates are proven. [H2 roadmap](DOOP_IMPLEMENTATION_ROADMAP.md#h2--data-safety-and-compatibility-foundations)
