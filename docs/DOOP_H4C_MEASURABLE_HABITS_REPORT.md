# Doop H4-C Measurable Habits Contract and Compatibility Gate

**The gate is blocked.** Verified v5 binary records and v2 backups remain supported. The current record validators reject measurable extensions and the v2 codec has no portable representation for a daily amount, unit, or effective target. A versioned storage and backup contract and a compatible-client rollout need separate approval before enabling measurable behavior.

## A. Data contract decision

| Requirement                                   | Current contract and consequence                                                                                                                                                                                                                                                                                                       |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Habit identity and tracking kind              | The habit row stores identity, name, optional description, civil tracking start, archive intervals and deletion evidence. Its exact shape has no tracking kind. The supported behavior is binary.                                                                                                                                      |
| Effective schedule and target                 | Schedule rows reference the habit and store weekdays and half-open effective civil dates. Seven weekdays support daily tracking. They have no unit, target or type. Existing edits preserve prior dated versions as described in H4-B.                                                                                                 |
| Log and Edit Total                            | A completion row stores ID, habit ID, name snapshot, civil date and completion instant. The unique byOccurrence index admits one row per habit/date. A partial total has no meaning in this shape. Creating a completion to stand in for partial progress would be counted as completed by existing readers.                           |
| Overshoot, historical changes and eligibility | Amount, unit, and target-in-effect cannot be recovered from existing binary data. Existing start dates, schedule windows, archive intervals and completion identity retain their current meaning.                                                                                                                                      |
| Transaction and reset                         | The existing occurrence transaction verifies the generation, live habit, displayed effective schedule and persisted completion identity for Undo. Workspace reset clears the defined stores and task-draft metadata range and advances generation atomically. A new arbitrary metadata namespace is absent from that cleanup contract. |

Evidence: [record types](../src/app/core/domain/workspace-records.ts) · [exact shape and record validators](../src/app/core/persistence/record-validation.ts#L15) · [occurrence mutation](../src/app/core/persistence/workspace.repository.ts#L591) · [reset and replacement stores](../src/app/core/persistence/workspace.repository.ts#L1209) · [v5 schema](../src/app/core/database/workspace-database.ts#L38).

IndexedDB accepts additional structured-clone values physically. Existing Doop repositories, validators, backup writer and analytics constrain their meaning. The isolated probe verified that a raw schedule row extended with a target and unit could be stored by IndexedDB and was then rejected by the production exporter. A typed union in the same IndexedDB stores would still change the record contract, break the old strict reader, and expose shared records to older v5 writers. A versioned additive layout offers cleaner isolation of the binary rows, at the cost of an explicitly approved database-version change. No version number for that change is assigned here.

### Proposed storage contract for approval

Preserve the v5 binary rows. Prefer two new typed stores in a separately approved storage version. Add the first measurable configuration and its schedule atomically with habit creation. Enforce one logical occurrence per habit and date across both kinds. Creation fixes the kind in this slice. Keep future binary/measurable switching and flexible-weekly tracking gated.

| Proposed record               | Keys and authoritative fields                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Habit tracking version        | Stable ID. Indexed by habit and effective local date, with a deterministic per-habit revision for multiple versions on the same effective day. Store the kind, exact positive target and stable unit identity for a measurable version. Keep prior versions immutable. For date D, use the latest applicable effective date at or before D and the last committed revision of that date. Known old records without a new version keep their existing binary meaning.    |
| Measurable occurrence         | Stable ID and unique habit ID plus civil date. Store exact total, stable unit identity, last observed configuration and schedule references, name snapshot, timestamps and monotonic write revision. Store an explicit zero when zero was committed so stale changes remain identifiable. Preserve original values and references when a later same-day schedule edit makes the occurrence ineligible. An ineligible retained record stays outside eligible statistics. |
| Pending attempts and receipts | Use a separately typed workspace-local receipt namespace or store with transactionally recorded operation identity and outcome. A receipt includes generation and a fingerprint of operation kind, habit/date and submitted value. Additive retries use the same ID. An ID reused for different intent is rejected. A receipt may stay local when replacement invalidates the pending operation generation. All habit amounts, unit and version evidence are portable.  |

Use bounded exact quantities. The recommended representation is a canonical decimal coefficient at an approved scale for each supported unit, encoded without binary floating-point rounding. Target and Add Progress must be positive. Edit Total can explicitly set zero and can exceed the target. Validate before arithmetic and on the final result, rejecting overflow without saving. The owner still needs to approve supported units or custom-unit labeling, decimal precision, range, and localized input grammar. No production rule is inferred for those choices.

## B. Backup contract decision

The writer emits a fixed v2 envelope, validates each row, reads the five exported collections and settings from one transaction, and runs the matching reader on the output. Only workspace preferences are drawn from metadata. The reader checks exact field sets, supported version, resource limits, uniqueness and its existing reference checks. The limits remain 64 MiB, nesting depth 16 and 2,000,000 structural tokens. The Settings import success path validates the file and reports that restore is unavailable. [Writer](../src/app/core/persistence/workspace.repository.ts#L1081) · [Decoder](../src/app/core/persistence/backup.ts#L16) · [Settings gate](../src/app/features/settings/data-management.component.ts#L151) · [H2-B contract](DOOP_H2B_BACKUP_CODEC_REPORT.md).

### Gate probe

The probe used the production codec and repository with two uniquely named fake IndexedDB v5 connections. It seeded one synthetic weekday habit, its effective schedule, one completion and settings.

| Experiment                                                                                                           | Observed result                                                                                                                                                                                                                   |
| -------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Add a kind to a habit, target/unit to a schedule, total to a completion, or an additional progress collection to v2  | Each serialized v2 candidate returned invalid-data. The three extended records also failed their corresponding store validators.                                                                                                  |
| Label extended content as v3                                                                                         | The existing reader returned unsupported-version.                                                                                                                                                                                 |
| Read the legacy v1 equivalent                                                                                        | The decoder produced the expected binary v2 form. It added no measurable history.                                                                                                                                                 |
| Write a standalone measurable metadata record with total 12, target 20 and unit pages directly to disposable storage | The record was readable in the source. Export and validation succeeded for the binary workspace, and isolated restore reproduced the supported binary records. The sidecar was absent from both the export and restored database. |
| Add target/unit directly to a raw schedule record and run the production exporter                                    | IndexedDB accepted the raw value. The exporter rejected it with Invalid schedules record.                                                                                                                                         |

### Proposed portable format for approval

Define a new explicitly versioned, bounded backup contract. The proposed next format is doop-backup v3, with the v2 content plus required tracking-version and measurable-occurrence collections. Keep v1/v2 reading with binary interpretation and existing legacy deletion-date handling. An older reader rejects v3 as unsupported. Offer v2 output only when the selected workspace can be proven losslessly representable in v2, including retained historical facts. A workspace containing measurable data requires v3 or a clear export failure.

Extend writer, validator and isolated restore together. Verify canonical representation and exact totals, stable unit semantics, unique logical dates, references to the matching habit, version, schedule and unit where known, effective ranges, lifecycle boundaries and supported retained evidence. Reject unsupported versions, missing required version references, duplicates, structural or byte overflow and malformed quantities before restore. Keep legacy decoding checks and its classification of unresolved historical evidence. Include all new durable history in the same snapshot transaction. Compare record semantics in isolated restore, including partial, explicit zero, overshoot, archived, deleted, and revised target cases. Preserve reset and generation behavior. Bounded legacy recovery, Protected Replace and Merge retain their separate release gates.

## C. Implementation

The gate stopped product implementation. This milestone adds the contract report and creates ignored build, audit and test artifacts. Application source, v5 schema, published backup formats and live user-data flows remain as in H4-B. No dependency installation, production migration or live restore was performed. The Penpot connector returned no active session. The written Phase 3 creation and quantity-log specimens and interaction contracts informed the proposal. [Design inventory](DOOP_DESIGN_INVENTORY.md) · [Interaction contracts](DOOP_INTERACTION_CONTRACTS.md#habits).

## D. Historical accuracy

Totals belong to individual local civil dates. The date boundary begins a new occurrence without deleting previous dates. Logging uses the date's verified tracking start, schedule, active interval and effective target/unit. No future logging. Past target and unit history stays addressable by the original version. A same-unit target edit applies from today and recalculates today's attainment against the existing exact total. Prior dates use their previous versions. Keep quantities when a same-day schedule edit changes eligibility and exclude them when currently ineligible for that date.

A measurable date contributes a completed occurrence to the schedule-aware streak and relevant Progress metrics only when its eligible verified total reaches the target effective for that day. The sum may exceed the target. Historical statistics stay unavailable or partial where eligibility or applicable target evidence is missing. An open incomplete today keeps the binary H4-B streak treatment. Archive remains an active-period boundary. No synthetic amounts, inferred statuses from later dates, or invented completion timestamps.

OI-04 remains open for a same-day non-equivalent unit change with existing progress. Keep that edit unavailable until the owner decides how to preserve and present the original quantity and unit. A future tracking-type switch must restart today's progress, retain prior evidence without conversion, and add an explicit transition contract before activation. [Open issues](DOOP_OPEN_ISSUES.md#open-issues-register) · [H4-B streak contract](DOOP_H4B_HABIT_DETAILS_HISTORY_STREAKS_REPORT.md#d-streak-contract).

## E. Concurrency and recovery

One transaction includes authoritative habit, schedule, tracking versions, occurrence, generation and operation receipt. Reject stale generation, deleted habit, ineligible date or changed effective configuration. Background and resumed tabs use the same transaction recheck. Advisory cross-tab invalidation triggers a reread after commit.

- **Add Progress** reads the latest committed total and adds the requested delta exactly. Two compatible adds serialize against the same logical occurrence and both apply once. The request carries the displayed configuration and unit so a target or unit change requires review.
- **Edit Total** compares the displayed occurrence ID and revision, then replaces the total. A competing Add or Edit rejects an old revision. After reread the user sees the saved and proposed values and can confirm again.
- A known abort keeps prior data intact and retains the user's attempted input where possible. An unknown result is resolved with the durable receipt before repeating an additive write. Reset clears the new durable data and eligible pending-operation state atomically and advances generation. A retry from an earlier generation cannot reapply.
- Old v5 code cannot be fenced by new-client checks alone. Activation requires verified exclusion of old writers and a compatible rollback path as established by H2. No production v6 activation is authorized by this report. [Write-fencing evidence](DOOP_H2C2C_WRITE_FENCING_REPORT.md) · [Consolidated readiness](DOOP_H2C2I_FOCUS_PARTICIPATION_READINESS.md).

## F. Verification

| Check                                                   | Observed result                                                                                                                                                                                                                              |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Gate probe                                              | Passed the rejection and loss checks in section B. Only the existing binary v2 round trip succeeded. Measurable portability has no supported contract to test.                                                                               |
| Production build                                        | Passed with **397,414 bytes (397.41 kB)** initial output against the 400 kB warning budget. Initial JS and CSS SHA-256 hashes match the H4-B release artifacts.                                                                              |
| TypeScript, lint, report formatting and diff whitespace | Passed.                                                                                                                                                                                                                                      |
| Unit and integration                                    | **155 passed across 17 files**, with four filtered cases reported as skipped. The excluded metadata-upgrade file has nine further cases. All 13 remain outstanding.                                                                          |
| Chromium desktop and mobile                             | **83 passed, nine skipped, zero failed** in the Habits, Progress, Tasks, Overview, Focus and foundation selection. Includes the existing DST test in both projects. Skips are existing project or visual-case conditions.                    |
| WebKit mobile                                           | **Seven passed, one failed, zero skipped**. All Habit Details cases and the DST fixture passed. The existing live-timezone-switch test again failed at newCDPSession before application assertions because that runner API is Chromium-only. |
| Chromium renderer checkpoint                            | **Three isolated passes, zero failures.** The H4-B timeout waiting for the crash event reproduced on H4-A before recovery assertions. No test was weakened or reclassified as a pass.                                                        |
| Settings safety                                         | **Four Chromium mobile passes.** Checked backup export and validation, committed preference export, Clear All Data rollback, and durable Clear receipt reconciliation.                                                                       |

The measurable feature scenarios are pending the authorization gate. All database probes used fake IndexedDB or fresh Playwright contexts on disposable loopback origins.

```powershell
node_modules/.bin/esbuild.cmd dist/h4c-audit/gate.ts --bundle --platform=node --packages=external --format=esm --outfile=dist/h4c-audit/gate.mjs
node dist/h4c-audit/gate.mjs
npm.cmd run build -- --configuration production --output-path dist/doop-h4c-gate --stats-json
npm.cmd run typecheck
npm.cmd run lint
npx.cmd prettier --check docs/DOOP_H4C_MEASURABLE_HABITS_REPORT.md
git diff --check
$env:VITEST_MAX_WORKERS='1'
npm.cmd test -- --filter='^(?!.*(?:upgrades a v3 workspace|installs the unique index on upgrade|upgrades v2 databases|rolls back a failed migration)).*$' --exclude='**/workspace-metadata-upgrade.spec.ts'
```

Each browser run used node dist/h3a-serve.cjs with dist/doop-h4c-gate/browser and the port shown. DOOP_TEST_URL pointed at that loopback origin. PLAYWRIGHT_BROWSERS_PATH pointed at .playwright-browsers. DOOP_RELEASE_BROWSERS was 1. JSON results are in ignored dist/h4c-audit, and traces are in test-results/h4c-*.

```powershell
# 4370
npm.cmd run e2e -- --project chromium-desktop --project chromium-mobile --workers=3 habit-details.spec.ts habits-calendar.spec.ts habits.spec.ts progress.spec.ts tasks-workflow.spec.ts overview.spec.ts focus-m7.spec.ts foundation.spec.ts --output=test-results/h4c-chromium --reporter=list,json
# 4371
npm.cmd run e2e -- --project webkit-mobile --workers=1 --timeout=90000 habit-details.spec.ts progress.spec.ts --output=test-results/h4c-webkit --reporter=list,json
# 4372
npm.cmd run e2e -- --project chromium-desktop --workers=1 --repeat-each=3 task-property-drafts.spec.ts --grep 'unfinished estimate checkpoint' --output=test-results/h4c-renderer --reporter=list,json
# 4373
npm.cmd run e2e -- --project chromium-mobile --workers=1 settings-data.spec.ts --grep 'failed Clear receipt|checks a committed Clear receipt|downloads a versioned backup|exports the committed preference' --output=test-results/h4c-settings --reporter=list,json
```

## G. Remaining Habits work

Measurable creation, Add Progress, Edit Total, history, and shared Habit Details, Overview and Progress presentation remain blocked on storage, backup and rollout approval. OI-04 blocks the affected unit edit. Flexible-weekly tracking and historic targets require separate rules, including OI-03 mixed-version weeks. Custom icons, Manage ordering, lifecycle controls, Clear Completion History, live Penpot acceptance and physical-device accessibility remain outstanding. The isolated binary and gate checks do not close the OI-05 legacy recovery or 13 outstanding legacy migration cases.

## H. Next recommendation

Approve or revise the typed storage and explicit v3 backup proposal, quantity grammar and unit scope, and old-client compatibility criteria. Then implement one isolated vertical slice for measurable daily and weekday creation and logging, with an independently verified round trip before any production exposure. Cover exact increments, overachievement, target changes, dated correction and streak behavior, concurrent Add and Edit, concurrent unrelated Task writes, duplicate and ambiguous retry, reset, quota, stale generation, compatibility, and the shared UI in both languages and themes. Keep flexible weekly and disputed unit transitions outside that slice.
