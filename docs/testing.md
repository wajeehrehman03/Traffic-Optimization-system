# Testing

| Suite | Command | Runs in |
|---|---|---|
| Unit tests (web, API, shared) | `npm test` | Node (no Firebase) |
| Worker tests | `cd worker && python -m pytest` | Python 3.12 |
| Firestore Security Rules | `npm run test:rules` | Firestore emulator |
| Integration tests (TID cases) | `npm run test:integration` | Auth + Firestore emulators, real API and rules |

All suites run in GitHub Actions on every pull request. The emulators need JDK 25 (see `docs/setup.md`).

Summary of all 31 test cases with results and deviations: `docs/test-report.md`.

## Test-case traceability (Version 6.1, Chapter 7)

| TID | Story | Automated in | Status |
|---|---|---|---|
| TID1 | DM-04 | `apps/api/test-integration/dm04-auth.it.js` | Automated |
| TID2 | DM-04 | `apps/api/test-integration/dm04-auth.it.js`, `apps/web/src/pages/LoginPage.test.jsx` | Automated |
| TID3 | VD-01 | `apps/api/test-integration/vd-tid3-tid4-tid7-tid10.it.js`, `apps/api/test/cameras.test.js` | Automated (registration, no credentials stored, worker reports ACTIVE) |
| TID4 | VD-01 | `apps/api/test-integration/vd-tid3-tid4-tid7-tid10.it.js`, `apps/web/src/pages/CamerasPage.test.jsx` | Automated |
| TID5 | DM-04 | `apps/api/test-integration/dm04-auth.it.js`, `apps/web/src/pages/LoginPage.test.jsx` | Automated |
| TID6 | VD-01 | `python -m tos_worker.coco_eval_set` + `tos_worker.evaluation`; results in `docs/results/vd01-vd02-accuracy.md` | Executed on 2,050 COCO images with human labels (4 classes): targets not met (mAP50 0.539 deployed / 0.624 V6.1 model; 0.713 for large objects). Auto rickshaw not evaluated (no labelled data) |
| TID7 | VD-01 | `apps/api/test-integration/vd-tid3-tid4-tid7-tid10.it.js`, `worker/tests/test_tid7_cadence.py` | Automated (no per-frame documents; state <= 1 per uplink interval and only on change; 1 snapshot per window) |
| TID8 | VD-02 | same as TID6 (confusion matrix, prompt variants) | Executed for 4 classes: weak class truck (truck -> car), prompt variants +0.03 truck AP50 |
| TID9 | VD-03 | `python -m tos_worker.benchmark` (incl. `--parallel`, `--capacity`); results in `docs/results/vd03-performance.md` | Executed: laptop 56 FPS with 4 cameras (384 px, sub-stream), end-to-end 71 ms; Colab T4: 11l 32.8 ms per frame, 92 frames/s capacity. Per-frame latency under 4-camera load on the laptop not met |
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
| TID21 | EV-01 | `python -m tos_worker.ev01_eval`; route -> command in `vd01-ingest.it.js`; results in `docs/results/tid21-tid24-emergency-anomaly.md` | Partly executed: first green 1.4 s mean / 4 s max, trip 15.6% shorter, full clearance after fixing D-01 (yellow was 2 s on pre-emption). Detection P/R not measured (no labelled emergency clips) |
| TID22 | EV-02 | `apps/api/test-integration/ev02-tid22.it.js`, `apps/web/src/emergency/EmergencyList.test.jsx` | Automated: 30 dashboard updates, max 730 ms (<= 1 s) |
| TID23 | AD-01 | `python -m tos_worker.anomaly_sim evaluate`; results in `docs/results/tid21-tid24-emergency-anomaly.md` | Executed, Fail: 50/50 incidents detected; breakdown 17 s, dropout 20 s, congestion 60 s median (target 30 s); precision 0.38 |
| TID24 | AD-02 | `apps/api/test-integration/ad02-tid24.it.js`, `apps/api/test/anomalies.test.js` | Automated: 10/10 transitions persisted with who/when, listener <= 147 ms |
| TID25 | AD-03 | `apps/api/test-integration/ad03-tid25.it.js`, `apps/api/test/anomalies.test.js`, `apps/web/src/reports/AnomalyHistory.test.jsx` | Automated: date range / intersection / type search over 60 alerts, paging returns each match once, CSV equals the query result |
| TID26 | HR-02 | `apps/api/test-integration/hr02-tid26.it.js`, `apps/api/test/aggregates.test.js`, `apps/api/test/cron.test.js`, `apps/web/src/reports/HeatMap.test.jsx` | Automated: 4 weeks x 2 intersections, all 168 cells equal the hourly-aggregate means, filter works; daily cron idempotent |
| TID27 | HR-03 | `apps/api/test-integration/hr03-tid27.it.js`, `apps/api/test/reportFiles.test.js`, `apps/web/src/reports/ReportExport.test.jsx` | Automated: 60 days of data; PDF and CSV for 30 / 60 days in <= 343 ms (limit 300 s); rows cover exactly the range; totals equal the aggregate sums. Deviation: files are downloaded directly (no Cloud Storage on the Spark plan) |
| TID28 | NFR-04 | `scripts/smoke-api.mjs`, `apps/api/test-integration/tid28-security.it.js`, `firebase/tests/rules.test.js`, `scripts/secret-scan.mjs`, `.github/workflows/zap-baseline.yml` | Pass: 36/36 smoke checks on production (401/403), revoked session and disabled account rejected, secret scan 0 findings, ZAP baseline 0 High |
| TID29 | NFR-05 | `e2e/` (Playwright C1-C25, `npm run test:e2e`) | Chrome 1366: 26/28 (2 network stalls -> KAN-168); full Chrome/Edge/Firefox x 2 sizes pending (1 Jan 2027) |
| TID30 | NFR-02 | `apps/api/scripts/load-test.js`; results in `docs/results/tid30-load.md` | Pass (emulator): 50 intersections x 4 cameras, API p95 161 ms, 0 errors, listener p95 127 ms |
| TID31 | NFR-03 | - | Not executed: 72-h soak replaced by smoke testing (team decision) |

Emulator note: for a wrong password the Auth emulator returns `auth/wrong-password`, while production with email
enumeration protection returns `auth/invalid-credential`. The login page shows "Invalid credentials" for both.
