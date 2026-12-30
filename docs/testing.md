# Testing

| Suite | Command | Runs in |
|---|---|---|
| Unit tests (web, API, shared) | `npm test` | Node (no Firebase) |
| Worker tests | `cd worker && python -m pytest` | Python 3.12 |
| Firestore Security Rules | `npm run test:rules` | Firestore emulator |
| Integration tests (TID cases) | `npm run test:integration` | Auth + Firestore emulators, real API and rules |

All suites run in GitHub Actions on every pull request. The emulators need JDK 25 (see `docs/setup.md`).

## Test-case traceability (Version 6.1, Chapter 7)

| TID | Story | Automated in | Status |
|---|---|---|---|
| TID1 | DM-04 | `apps/api/test-integration/dm04-auth.it.js` | Automated |
| TID2 | DM-04 | `apps/api/test-integration/dm04-auth.it.js`, `apps/web/src/pages/LoginPage.test.jsx` | Automated |
| TID3 | VD-01 | `apps/api/test-integration/vd-tid3-tid4-tid7-tid10.it.js`, `apps/api/test/cameras.test.js` | Automated (registration, no credentials stored, worker reports ACTIVE) |
| TID4 | VD-01 | `apps/api/test-integration/vd-tid3-tid4-tid7-tid10.it.js`, `apps/web/src/pages/CamerasPage.test.jsx` | Automated |
| TID5 | DM-04 | `apps/api/test-integration/dm04-auth.it.js`, `apps/web/src/pages/LoginPage.test.jsx` | Automated |
| TID6 | VD-01 | `worker/tos_worker/evaluation.py` (metrics tested in `worker/tests/test_evaluation.py`) | **Pending**: needs the labelled >= 2,000-frame dataset, which does not exist yet |
| TID7 | VD-01 | `apps/api/test-integration/vd-tid3-tid4-tid7-tid10.it.js`, `worker/tests/test_tid7_cadence.py` | Automated (no per-frame documents; state <= 1 per uplink interval and only on change; 1 snapshot per window) |
| TID8 | VD-02 | `worker/tos_worker/evaluation.py` (confusion matrix tested) | **Pending**: same dataset as TID6 |
| TID9 | VD-03 | `python -m tos_worker.benchmark`; results in `docs/results/vd03-performance.md` | Executed manually (hardware-dependent): latency targets met, 4-stream throughput target not met |
| TID10 | VD-04 | `apps/api/test-integration/vd-tid3-tid4-tid7-tid10.it.js`, `apps/web/src/preview/LivePreview.test.jsx`; end-to-end in `docs/results/vd04-preview.md` | Automated + measured (preview age 89 ms mean) |
| TID11 | NFR-06 | `worker/tests/test_tid11_reconnect.py` (20 interruptions of 10-120 s, time scaled 1:100), `worker/tests/test_reconnect.py` | Automated with a simulated camera link (no real RTSP camera available) |
| TID12 | DM-01 | `apps/api/test-integration/dm01-map.it.js`, `apps/web/src/pages/MapPage.test.jsx` | Automated (12 intersections, listener delivery <= 3 s) |
| TID13 | DM-02 | `apps/api/test-integration/sc-tid13-tid14-tid16.it.js`, `apps/web/src/pages/IntersectionPage.test.jsx` | Automated: detail data for 20 intersections through the rules, each < 2 s |
| TID14 | SC-02 | `apps/api/test-integration/sc-tid13-tid14-tid16.it.js`; end-to-end with SUMO in `docs/results/sc02-signal-delay.md` | Automated (50 changes <= 1 s) + measured with SUMO/TraCI |
| TID15 | SC-03 | `python -m tos_worker.evaluate_controllers`; results in `docs/results/sc01-controller-comparison.md`; unit tests in `worker/tests/test_controller.py` | Executed (90 SUMO runs): 0 greens < 10 s; conflicting demand never held past 60 s beyond one 1 s control step |
| TID16 | SC-04 | `apps/api/test-integration/sc-tid13-tid14-tid16.it.js` | Automated: 30 adaptive + 10 manual + 5 emergency changes -> 45 records. Manual/emergency events are synthetic until DM-03 / EV-01 produce them |
| TID17 | SC-01 | same as TID15 | Executed: mean wait 79-82% lower than the existing 90 s plan (target >= 30%), 36-52% lower than Webster |
| TID18 | DM-03 | `worker/tests/test_override.py`, `apps/web/src/signals/OverridePanel.test.jsx`, emulator command lifecycle in `vd01-ingest.it.js` | Automated + SUMO check: release exactly 120.000 s after start |
| TID19 | EV-03 | `apps/api/test-integration/ev03-settings.it.js`, `apps/api/test/settings.test.js` | Automated: applied within 1 s, audited |
| TID20 | HR-01 | `apps/api/test-integration/hr01-hourly.it.js`, `apps/web/src/reports/HourlyChart.test.jsx` | Automated: 7-day hourly totals equal the snapshot sums; PNG export still to be checked in a real browser |

Emulator note: for a wrong password the Auth emulator returns `auth/wrong-password`, while production with email
enumeration protection returns `auth/invalid-credential`. The login page shows "Invalid credentials" for both.
