# Doop H8-C Fallback Qualification Matrix

| Evidence lane               | Scope and status                                                                                                                                                                          |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Verified prototype behavior | H2/H7 proved a test-only read-only fallback for a distinct generation-fence v6 marker with the published v2 writer. H8-B proved the later shared-candidate codec and exact schema layout. |
| Built artifact behavior     | Version 1.0.0. Verified build identity, SRI failure behavior, read-only workspace admission and lossless Backup v3 export on native browser engines.                                      |
| Isolated staging rehearsal  | Local same-origin HTTP server only. A separately served version/build-ID route remains available when candidate assets return 503/404. A different origin cannot read the same workspace. |
| Remote staging deployment   | Unexecuted. Independently operated routing, availability and cache policy require deployment qualification.                                                                               |
| Production deployment       | Unexecuted. Production migration, publishing Backup v3 and restoration remain gated.                                                                                                      |

| Native browser | Artifact checks | Failed | Skipped in the main run |
| -------------- | --------------: | -----: | ----------------------: |
| Chromium       |              17 |      0 |                       0 |
| WebKit         |              14 |      0 |                       1 |
| Firefox        |              14 |      0 |                       1 |

The main matrix scheduled 45 cases and passed 43. Chromium added two separately selected passes. The above-cap and candidate-startup crash supplements ran only on Chromium and were not scheduled on the other engines.

| Case                                                                                                                          | Chromium                | WebKit             | Firefox            |
| ----------------------------------------------------------------------------------------------------------------------------- | ----------------------- | ------------------ | ------------------ |
| Byte-identical build, manifest hashes, mixed JavaScript refused                                                               | Pass                    | Pass               | Pass               |
| Candidate outage, fresh recovery load, retained page offline                                                                  | Pass                    | Pass               | Pass               |
| Separately routed origin cannot access the same IDB                                                                           | Pass                    | Pass               | Pass               |
| Full canonical download, native re-import, before/after source equality and zero write transactions                           | Pass                    | Pass               | Pass               |
| 4,604 tasks, packed native storage, narrow RTL keyboard export                                                                | Pass                    | Pass               | Pass               |
| Missing database, future version, wrong layout, missing/incorrect marker, corrupt record, unresolved owner, malformed receipt | Pass                    | Pass               | Pass               |
| Storage denial, quota injection, busy open                                                                                    | Pass                    | Pass               | Pass               |
| Competing edit/reset, versionchange, connection close, cancellation                                                           | Pass                    | Pass               | Pass               |
| Actual v5 blocker, quiet fixture commit, old-client VersionError and pinned fallback export                                   | Pass                    | Pass               | Pass               |
| Pending historical Focus remains authoritative and blocks fixture transposition                                               | Pass                    | Pass               | Pass               |
| Browser crash mid-export and exact preserved workspace                                                                        | Pass                    | Chromium-only skip | Chromium-only skip |
| Browser crash during startup and above-cap candidate export                                                                   | Two supplemental passes | Not run            | Not run            |

| Unverified or limited case                                | Qualification boundary                                                                                   |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Cold offline navigation or service-worker recovery        | No managed offline installation path. Already loaded pages can recover while offline.                    |
| Real quota pressure                                       | Test injection exercises safe failure. No measured physical-device disk exhaustion or peak-memory floor. |
| No database access and missing database                   | Distinguishable UI states. Missing open aborts implicit creation.                                        |
| Physical Android, iOS Safari, external native file picker | Not executed. Browser download does not establish external readback or safety-file verification.         |
| Actual browser-process termination                        | Chromium CDP in disposable persistent profiles. Other engines use transactional failure simulation.      |
| WebKit OPFS                                               | Existing limitation remains in the separate Protected Replace harness. H8-C uses native IndexedDB.       |
| V5 read-only export and older v6 prototype markers        | Explicitly outside this candidate artifact's admission profile.                                          |
| Production compatible writable rollback and Focus handoff | Separate Phase B engineering work and release gates.                                                     |

Exact commands and totals are in the [implementation report](DOOP_H8C_PINNED_FALLBACK_REPORT.md).
