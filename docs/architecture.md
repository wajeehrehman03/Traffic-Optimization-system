# Technical documentation - architecture as built

This describes the implemented system as of 1 Jan 2027, with pointers into the code. Design rationale is in the
Version 6.1 functional specification; test evidence is in `docs/test-report.md`.

## Components and data flow

```
CCTV / clip --> Inference worker (Python, camera site) --HTTPS uplink (worker token)--> API (Express)
                 YOLOE + ByteTrack, lanes, density,                                    validates, writes
                 emergency confirmation, anomaly rules,                                Firestore (Admin SDK)
                 SUMO signal control (TraCI)                                                |
                         ^ signal / corridor commands (in the uplink reply)                 v
                         +-------------------------------------------------- Cloud Firestore <--- listeners --- Dashboard (React)
                                                                                    ^                           |
                                                                                    +---- REST (ID token) ------+
```

| Component | Code | Hosting |
|---|---|---|
| Dashboard | `apps/web` (React 19, Vite, Tailwind, Leaflet, Firebase JS SDK) | Vercel now, AWS Amplify planned |
| API | `apps/api` (Node 24, Express 5, Firebase Admin SDK); `api/index.js` (Vercel), `src/lambda.js` (AWS) | Vercel now, AWS Lambda planned |
| Shared rules | `packages/shared` (roles, density colours, route validation) | - |
| Inference worker | `worker/tos_worker` (Python 3.12, Ultralytics YOLOE, OpenVINO, ByteTrack, SUMO/TraCI) | Camera-site machine (laptop), Colab for demos |
| Simulation | `sim/junction`, `sim/corridor` (SUMO) | With the worker |
| Database and identity | Cloud Firestore, Firebase Authentication (`firebase/`: rules, indexes) | Firebase Spark |

## Algorithms and where they are implemented

| # | Algorithm (V6.1, Section 6.4) | Implementation |
|---|---|---|
| 1 | Pretrained YOLOE inference (no training) | `worker/tos_worker/detector.py`, `export_model.py` (OpenVINO) |
| 2 | Text-prompt classification and per-class thresholds | `prompts.py`, `config.py`, `detector.py` |
| 3 | Emergency vehicle detection with temporal confirmation (N frames) | `emergency.py`; ingest in `apps/api/src/trafficStore.js` |
| 4 | Multi-object tracking (ByteTrack, persist) | `detector.py` (`model.track`) |
| 5 | Lane assignment and density (PCU-weighted) | `lanes.py`, `summary.py`, `config.py` |
| 6 | Weighted priority adaptive signal control (0.40 density / 0.35 queue / 0.25 wait, min/max green, 3 s yellow, 2 s all-red) | `controller.py`, `signals.py` |
| 7 | Emergency pre-emption / green corridor | `corridor_service.py`, `signals.py`; status in `trafficStore.js` |
| 8 | Statistical anomaly detection (robust z with one-vehicle MAD floor, queue growth, low speed, stationary vehicle, data quality) | `anomaly.py` |
| 9 | Historical analytics and daily aggregation | `apps/api/src/aggregates.js`, `routes/cron.js` (`runDailyAggregates`) |
| 10 | PDF and CSV reporting | `apps/api/src/reportFiles.js`, `routes/reports.js` |
| 11 | Camera calibration (homography, pixel to ground) | `calibration.py` |
| 12 | Emergency route confirmation and network matching | `routes/emergency.js`, `packages/shared` route validation, `EmergencyRouteDialog.jsx` |
| 13 | Traffic summary ingestion and Firestore writes (idempotent) | `routes/ingest.js`, `trafficStore.js` |

## Firestore collections

| Collection | Written by | Read by | Retention field |
|---|---|---|---|
| `users/{uid}` | API (admin) | API, own profile (rules) | - |
| `intersections/{id}` | seed script, API (green limits) | dashboard, API, worker | - |
| `cameras/{id}` | API (admin), ingest (status) | dashboard (staff), worker | - |
| `cameraPreviews/{camId}` | ingest (only while someone watches) | dashboard (staff) | `expireAt` 1 day |
| `currentTrafficState/{id}` | ingest (state, signal) | dashboard listeners | - |
| `trafficSnapshots/{id}` | ingest | API only | `expireAt` 30 days |
| `hourlyAggregates/{id}_{yyyyMMddHH}` | ingest (transaction per snapshot) | reports, heat map | `expireAt` 2 years |
| `dailyAggregates/{id}_{yyyyMMdd}` | daily job | reports, heat map | `expireAt` 2 years |
| `signalEvents/{...}` | ingest | signal log | `expireAt` 1 year |
| `signalCommands/{autoId}` | API (override, corridor) | worker (via uplink reply) | `expireAt` 30 days |
| `emergencyEvents/{...}` | ingest, API (route, reject, cancel) | dashboard | `expireAt` 2 years |
| `anomalyAlerts/{...}` | ingest, API (acknowledge, resolve) | dashboard, history | `expireAt` 2 years |
| `reports/{autoId}` | API (export record) | requester / admin | `expireAt` 30 days |
| `auditLogs/{autoId}` | API | nobody (server-side) | `expireAt` 1 year |
| `settings/system` | API (admin) | dashboard, worker | - |

TTL policies on `expireAt` are prepared but not enabled yet: enabling them permanently deletes expired production
data, so it waits for team approval. Composite indexes are in `firebase/firestore.indexes.json`. There are 15;
count() aggregations need the ascending variants.

## API endpoints

| Route | Auth | Purpose |
|---|---|---|
| `GET /api/health` | public | Liveness |
| `GET /api/auth/me` | ID token | Verified profile and role |
| `/api/admin/users` (GET, POST, `/:uid/role`, `/:uid/disable`, `/:uid/revoke`) | ADMIN, revocation check | User management |
| `/api/admin/cameras` (POST, DELETE), `POST /api/cameras/:id/preview` | ADMIN / staff | Cameras, on-demand preview |
| `PATCH /api/admin/intersections/:id/green-limits`, `PATCH /api/admin/settings` | ADMIN | Configuration |
| `POST /api/signals/:id/override`, `/release` | ADMIN, OPERATOR | Manual override (DM-03) |
| `POST /api/emergency/:id/route`, `/reject`, `/cancel` | ADMIN, OPERATOR, revocation check | Emergency corridor (EV-01) |
| `GET /api/anomalies`, `/export.csv`; `POST /api/anomalies/:id/acknowledge`, `/resolve` | any role / staff | Alert history and actions |
| `GET /api/reports/hourly`, `/hourly.csv`, `/heatmap`, `/daily` | any role | Charts from aggregates |
| `GET /api/reports/export` | ADMIN, REPORTER (20/hour) | PDF / CSV report files |
| `POST /api/traffic/ingest` | worker token | Worker uplink (state, snapshots, signals, emergencies, anomalies, previews, camera status, command results) |
| `GET /api/cron/daily-aggregates` | CRON_SECRET | Daily job (Vercel); EventBridge invokes the Lambda handler directly on AWS |

## Security model

- Every API route except health needs a Firebase ID token or the worker token. Roles come from custom claims,
  which the API verifies, never from the browser. Sensitive routes also check token revocation.
- Firestore Security Rules: clients can only read, by role. All client writes are denied; writes go through the
  API with the Admin SDK.
- Secrets (service account, worker token, cron secret) are only stored in hosting environment variables and the
  local secret folder. RTSP credentials stay on the camera-site machine.
- Headers: helmet on the API; CSP, X-Frame-Options, nosniff, Referrer-Policy and Permissions-Policy on the
  dashboard (`apps/web/vercel.json`, `amplify.yml`).
- Checks: `scripts/smoke-api.mjs`, `scripts/secret-scan.mjs`, the ZAP baseline workflow and the rules tests
  (TID28).

## Quotas and operations (Firebase Spark)

| Limit | Value | Main consumers |
|---|---|---|
| Writes | 20,000 / day | worker and demo-feed state, signals and snapshots; history seeding |
| Reads | 50,000 / day | one read per live update per open dashboard tab; reports (heat map about 30, hourly report 168); daily job |

- Daily job: 00:30 PKT, builds yesterday and back-fills missing days of the last 7.
- Backup: `apps/api/scripts/backup-firestore.js` (one read per document).
- Demo operation: `docs/demo-guide.md`.
- Deployment: `docs/deployment.md` (Vercel) and `docs/aws-deployment.md` (AWS).

## Testing

| Suite | Command |
|---|---|
| Web, API, shared unit tests | `npm test` |
| Worker tests | `cd worker && python -m pytest` |
| Firestore rules (emulator) | `npm run test:rules` |
| API integration tests, TID cases (emulators) | `npm run test:integration` |
| Cross-browser checks C1-C25 | `npm run test:e2e` |
| API smoke test against a deployment | `node scripts/smoke-api.mjs` |
| Secret scan | `node scripts/secret-scan.mjs` |
| Load test (emulator) | `apps/api/scripts/load-test.js` |

All but the last four run in GitHub Actions on every pull request. The main branch requires a pull request, one
approval and all four CI checks.
