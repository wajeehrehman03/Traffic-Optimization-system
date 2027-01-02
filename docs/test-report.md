# Test summary report - Traffic Optimization System

Status of all 31 designed test cases (Version 6.1, Chapter 7) as executed between 29 Dec 2026 and 1 Jan 2027.
Automated suites run in GitHub Actions on every pull request (web/API/shared unit tests, worker tests, Firestore
rules on the emulator, API integration tests on the Auth + Firestore emulators). Per-test details and file paths
are in `docs/testing.md`; measurements are in `docs/results/`.

## Summary

| Result | Count | Test cases |
|---|---|---|
| Pass | 22 | TID1-5, TID7, TID10, TID12-19, TID22, TID24-28, TID30 |
| Pass with deviation | 1 | TID11 (simulated camera link) |
| Executed - target not met | 3 | TID6, TID8 (detection accuracy), TID9 (per-frame latency under 4-camera load) |
| Partly executed | 1 | TID21 (no labelled emergency clips) |
| Fail | 1 | TID23 (congestion latency 60 s vs 30 s target, precision 0.38) |
| Pending (run on 1 Jan 2027) | 2 | TID20 (PNG export in a browser), TID29 (cross-browser matrix) |
| Not executed - replaced | 1 | TID31 (72-h soak replaced by smoke testing) |

Defects found by testing and fixed: D-01 (2 s yellow on pre-emption, TID21), KAN-161 (no admin user page, C23),
KAN-162 (simulator erased signal state), KAN-168 (endless "Loading..." on a stalled session lookup), KAN-169
(missing dashboard security headers, ZAP), KAN-170 (read quota exhausted on Spark), plus the production index bug
found during deployment (count() queries, PR #35).

## All test cases

| TID | Story / NFR | Result | Measured | Evidence |
|---|---|---|---|---|
| TID1 | DM-04 | Pass | Valid sign-in, role claim, profile | `apps/api/test-integration/dm04-auth.it.js` |
| TID2 | DM-04 | Pass | Invalid credentials refused, message shown | `dm04-auth.it.js`, `LoginPage.test.jsx` |
| TID3 | VD-01 | Pass | Camera registration, RTSP credentials never stored, worker reports ACTIVE | `vd-tid3-tid4-tid7-tid10.it.js`, `cameras.test.js` |
| TID4 | VD-01 | Pass | Camera list and status | `vd-tid3-tid4-tid7-tid10.it.js`, `CamerasPage.test.jsx` |
| TID5 | DM-04 | Pass | Role-based access per route | `dm04-auth.it.js`, `LoginPage.test.jsx` |
| TID6 | VD-01 | Target not met | mAP50 0.539 (deployed yoloe-11s), 0.624 (11l), 0.713 for large objects; auto rickshaw not evaluated | `docs/results/vd01-vd02-accuracy.md` |
| TID7 | VD-01 | Pass | No per-frame documents; state <= 1 per uplink interval; 1 snapshot per window | `test_tid7_cadence.py`, integration test |
| TID8 | VD-02 | Target not met | Weak class truck (truck -> car); prompt variants +0.03 truck AP50 | `docs/results/vd01-vd02-accuracy.md` |
| TID9 | VD-03 / NFR-01 | Partly met | Laptop 56 FPS for 4 cameras (384 px), end-to-end 71 ms; T4 92 frames/s; per-frame latency under 4-camera load on the laptop not met | `docs/results/vd03-performance.md` |
| TID10 | VD-04 | Pass | Preview age 89 ms mean (<= 4 s) | `docs/results/vd04-preview.md` |
| TID11 | NFR-06 | Pass (deviation) | 20 interruptions 10-120 s, reconnect within 30 s; simulated camera link | `test_tid11_reconnect.py` |
| TID12 | DM-01 | Pass | 12 intersections, listener delivery <= 3 s | `dm01-map.it.js` |
| TID13 | DM-02 | Pass | Detail data for 20 intersections, each < 2 s | `sc-tid13-tid14-tid16.it.js` |
| TID14 | SC-02 | Pass | 50 phase changes <= 1 s; SUMO end-to-end 57 ms mean | `docs/results/sc02-signal-delay.md` |
| TID15 | SC-03 | Pass | 90 SUMO runs: 0 greens < 10 s, no conflicting demand held past 60 s | `docs/results/sc01-controller-comparison.md` |
| TID16 | SC-04 | Pass | 45 adaptive/manual/emergency changes -> 45 records | `sc-tid13-tid14-tid16.it.js` |
| TID17 | SC-01 | Pass | Mean wait 79-82% lower than the 90 s fixed plan (target >= 30%), 36-52% lower than Webster | `docs/results/sc01-controller-comparison.md` |
| TID18 | DM-03 | Pass | Override held and released exactly 120.000 s after start | `test_override.py`, `OverridePanel.test.jsx` |
| TID19 | EV-03 | Pass | Threshold change applied within 1 s, audited | `ev03-settings.it.js` |
| TID20 | HR-01 | Pending | 7-day hourly totals equal the snapshot sums (automated); PNG export browser check scheduled with the 1 Jan run | `hr01-hourly.it.js`, `e2e/checks.spec.js` |
| TID21 | EV-01 | Partly executed | First green 1.4 s mean / 4 s max after command; trip 15.6% shorter; 0 time-outs; detection P/R not measured | `docs/results/tid21-tid24-emergency-anomaly.md` |
| TID22 | EV-02 | Pass | 30 dashboard updates, max 730 ms (<= 1 s) | `ev02-tid22.it.js` |
| TID23 | AD-01 | Fail | 50/50 incidents detected; breakdown 17 s, dropout 20 s (<= 30 s); congestion 60 s median; precision 0.38 | `docs/results/tid21-tid24-emergency-anomaly.md` |
| TID24 | AD-02 | Pass | 10/10 transitions persisted with who/when; other session within 147 ms | `ad02-tid24.it.js` |
| TID25 | AD-03 | Pass | CSV equals the query result; paging returns each match once | `ad03-tid25.it.js` |
| TID26 | HR-02 | Pass | All 168 heat-map cells equal the hourly means; filter works; daily cron idempotent | `hr02-tid26.it.js` |
| TID27 | HR-03 | Pass | PDF/CSV for 30/60 days in <= 343 ms (limit 300 s); totals equal aggregate sums | `hr03-tid27.it.js` |
| TID28 | NFR-04 | Pass | 401/403 on all protected routes and roles (36/36 smoke checks on production); revoked session and disabled account rejected; rules deny all client writes; secret scan 0 findings; CORS deny; ZAP baseline 0 High | `scripts/smoke-api.mjs`, `tid28-security.it.js`, `scripts/secret-scan.mjs`, ZAP workflow |
| TID29 | NFR-05 | Pending | C1-C25 suite: Chrome 1366 26/28 (2 network stalls, fixed by KAN-168); full Chrome/Edge/Firefox x 2 sizes run on 1 Jan 2027 | `e2e/`, `docs/smoke-test.md` |
| TID30 | NFR-02 | Pass | 50 intersections x 4 cameras: API p95 161 ms (< 500 ms), 0 errors, listener p95 127 ms; GPU workers 28 (T4) / 45 (laptop) | `docs/results/tid30-load.md` |
| TID31 | NFR-03 | Not executed - replaced | 72-h soak replaced by smoke testing (team decision 31 Dec 2026) | `docs/smoke-test.md` |

## Deviations from the test plan

- **Hosting:** tests ran against Vercel (frontend and API). The team decided to move to AWS Amplify + Lambda;
  `docs/aws-deployment.md` describes the switch, after which the smoke suites are re-run against AWS.
- **Cloud Storage for reports (TID27):** files are downloaded directly because the Spark plan has no Cloud
  Storage. Signed URLs are not used.
- **Load test (TID30):** ran on the Firestore emulator with 60-second stages, because the Spark quota cannot absorb
  50 intersections.
- **Soak test (TID31):** not executed. It was replaced by smoke testing.
- **Detection ground truth (TID6, TID8, TID21):** human-labelled COCO images were used instead of self-labelled
  local footage. No labelled emergency-vehicle clips were available.
- **Demo data:** the production demonstration uses labelled synthetic data (`workerId` starting `demo-`,
  `source: demo-history`). Measured results above never use demo data, except the smoke tests, which only check
  that pages and APIs work.

## Regression and production QA after the AWS move and the demo brief (2 January 2027, KAN-198)

Target: production on AWS Amplify (`main`, https://main.d2l5uhpki316tz.amplifyapp.com), Demo Mode running
(peak profile), Chrome 1366x768. Edge and Firefox runs were dropped by team decision on 2 Jan (Chrome only).

| Suite | Result |
|---|---|
| API smoke test (`scripts/smoke-api.mjs`, Cognito sign-in per role) | 36/36 |
| Browser checks C1-C25 + TID20 PNG export (`e2e/checks.spec.js`) | all pass (C10, C11 updated for the new signal view and camera player) |
| CSP check over 14 pages incl. camera monitoring with overlays (`e2e/csp.spec.js`) | 0 violations. Re-run 2 Jan 2027 (KAN-200): the production site was found to send no security headers (Amplify ignores `customHeaders` in `amplify.yml`), so the earlier 0 only meant "no policy". After the fix the policy was enforced on a local build with the live backend (0 violations) and the test now also checks the headers |
| Unit tests | API 197, web 111, shared and worker suites green in CI |
| Emergency flow end to end (Demo Mode) | detection -> route confirmed -> EMERGENCY greens on the route -> ACTIVE -> RELEASED after 45 s |

Defects found and fixed during this work (each with a test):

| Defect | Fix |
|---|---|
| Live updates reached the dashboard empty (mutations selected only `id`) | full selection set on writes (6d480ff) |
| Countdown ignored ISO times from Amplify Data | ISO parsing (18887e3) |
| Resolved alerts stayed in the live list (filtered subscriptions) | browser-side filtering (62526c2) |
| Intersection page always showed "No recent data" on AWS | ISO `updatedAt` read as fresh (KAN-195) |
| Signals showed "waiting for update" up to 30 s in Demo Mode | exact next-green timing, full-minute simulator ticks (KAN-196) |
| A backend model missing from the client config blanked the app | `watch` degrades gracefully (KAN-176) |
| Simulator deploy rejected (timeout >= schedule) | timeout below the schedule (#68) |
| Demo media blocked (bucket DNS on the demo laptop, build role without S3 read) | media served from the site; read-only policy for the build role |
| Security headers (CSP, X-Frame-Options, ...) never sent by Amplify Hosting | headers moved to `customHttp.yml`; `e2e/csp.spec.js` asserts them (KAN-200) |
| Demo traffic indistinguishable from camera data in aggregates | hourly `source`, daily `demoHours`, export data-source line (KAN-187/188) |
| Map and cards used different congestion thresholds | one shared four-level scale (KAN-195) |

### Audit round 3 (2 January 2027)

Baseline before changes: API smoke 36/36 on production; Chrome e2e 27/28 locally (the new header test cannot pass
on a server without the headers). After changes: Chrome e2e 28/28 on merged main with the production CSP enforced by
`vite preview` (C9 needs Demo Mode running; C13 passed on retry), unit tests web 118, API 197, worker 123.

| Finding | Severity | Fix | Verified |
|---|---|---|---|
| Camera failure invisible on Camera monitoring ("Demo feed" label won); broken clip = black box; camera left OFFLINE when Demo Mode stopped mid-failure | Medium | "No signal" + Offline, "Video unavailable" + Retry, camera recovery on stop/reset/expiry (KAN-201, #85) | Chrome: camera_failure on INT-003 -> tile and single view show No signal |
| No notification history or read/unread state | Medium | header bell with unread count, history, mark read (KAN-202, #88) | Chrome: 30 unread -> Mark all as read -> 0 |
| Header overflowed 85 px at 390 px with Demo Mode on (found after #88) | Low | compact phone header (KAN-202, #90) | 0 px overflow at 360/390/768 px on 5 pages |
| Anomaly history filter offered 4 of 8 types; no wrong-way rule in the worker | Medium | shared type list; WRONG_WAY rule (25% of lane length away from the stop line in 6 s) (KAN-203, #86) | unit tests; filter options checked in Chrome |
| No list of past emergency events | Low | Emergency history table (KAN-204, #87) | Chrome: 24 closed events listed |
| Local preview served no security headers | Low | `vite preview` reads `customHttp.yml` (KAN-206, #89) | curl: six headers present |

Not executed: production browser checks after round 3 (the signed-in Chrome session on the production site had
expired; passwords are not typed on the production host by automation), and new emergency/night footage (KAN-205,
downloads awaiting approval).
