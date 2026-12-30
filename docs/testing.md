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
| TID12 | DM-01 | `apps/api/test-integration/dm01-map.it.js`, `apps/web/src/pages/MapPage.test.jsx` | Automated (12 intersections, listener delivery <= 3 s) |

Emulator note: for a wrong password the Auth emulator returns `auth/wrong-password`, while production with email
enumeration protection returns `auth/invalid-credential`. The login page shows "Invalid credentials" for both.
