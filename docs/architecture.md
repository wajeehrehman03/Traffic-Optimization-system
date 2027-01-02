# Technical documentation - architecture as built

This describes the implemented system as of 2 Jan 2027, with pointers into the code. Design rationale is in the
Version 6.1 functional specification; test evidence is in `docs/test-report.md`. Production runs on AWS Amplify Gen 2
(app `tos`, branch `main`, region ap-southeast-2); Vercel and Firebase were the hosts until 2 Jan 2027
(`docs/deployment.md` records the move).

## Components and data flow

```
CCTV / clip --> Inference worker (Python, camera site) --HTTPS uplink (worker token)--> API (Express on Lambda)
                 YOLOE + ByteTrack, lanes, density,                                    validates, writes
                 emergency confirmation, anomaly rules,                                Amplify Data (IAM)
                 SUMO signal control (TraCI)                                                |
                         ^ signal / corridor commands (in the uplink reply)                 v
                         +--------------------------------------- AppSync + DynamoDB <--- subscriptions --- Dashboard (React)
                                                                       ^        ^                               |
                          Demo Mode simulator (Lambda, every minute) --+        +------ REST (Cognito token) ---+
                          Daily aggregates (Lambda, 00:30 PKT) ----------------+
```

| Component | Code | Hosting |
|---|---|---|
| Dashboard | `apps/web` (React 19, Vite, Tailwind, Leaflet, recharts, Amplify JS Auth + Data) | Amplify Hosting (CDN), demo media under `/media` |
| API | `apps/api` (Node 24, Express 5) wrapped by `amplify/functions/api/handler.ts` (serverless-http) | Lambda `tos-api` with a Function URL |
| Daily aggregates | `amplify/functions/daily-aggregates` -> `apps/api/src/aggregates.js` | Lambda on an EventBridge schedule (19:30 UTC) |
| Demo Mode simulator | `amplify/functions/simulator` -> `apps/api/src/sim/engine.js`, `sim/demoTraffic.js` | Lambda every minute (exits at once unless Demo Mode is running) |
| Identity | Amplify Auth (`amplify/auth`, `amplify/backend.ts`): Cognito user pool, groups ADMIN / OPERATOR / REPORTER, admin-only sign-up | Cognito |
| Data | Amplify Data (`amplify/data/resource.ts`): 16 models on AppSync + DynamoDB, live subscriptions | AppSync, DynamoDB |
| Demo media | Amplify Storage `demo/videos`, `demo/detections`; copied into the site at build (`amplify.yml`) | S3 -> Amplify Hosting |
| Shared rules | `packages/shared` (models, roles, four-level traffic scale, signal plan formula, route validation) | - |
| Inference worker | `worker/tos_worker` (Python 3.12, Ultralytics YOLOE, OpenVINO, ByteTrack, SUMO/TraCI); offline `precompute.py` | Camera-site machine (laptop), Colab for benchmarks |
| Simulation | `sim/junction`, `sim/corridor` (SUMO) | With the worker |

The API keeps a storage interface (`store`, `traffic`): `amplifyStore.js` in production, the Firebase adapters only
for the emulator-based integration and rules tests that predate the move.

## Algorithms and where they are implemented

| # | Algorithm (V6.1, Section 6.4) | Implementation |
|---|---|---|
| 1 | Pretrained YOLOE inference (no training) | `worker/tos_worker/detector.py`, `export_model.py` (OpenVINO) |
| 2 | Text-prompt classification and per-class thresholds | `prompts.py`, `config.py`, `detector.py` |
| 3 | Emergency vehicle detection with temporal confirmation (N frames, threshold from Settings) | `emergency.py`; same rule on the dashboard overlay (`apps/web/src/camera/overlay.js`) |
| 4 | Multi-object tracking (ByteTrack, persist) | `detector.py` (`model.track`), `precompute.py` |
| 5 | Lane assignment and density (PCU-weighted) | `lanes.py`, `summary.py`, `config.py` |
| 6 | Weighted priority adaptive signal control (0.40 density / 0.35 queue / 0.25 wait, min/max green, 3 s yellow, 2 s all-red) | `controller.py`, `signals.py`; dashboard recommendation `packages/shared/src/signalPlan.js` |
| 7 | Emergency pre-emption / green corridor | `corridor_service.py`, `signals.py`; Demo Mode executor in `sim/engine.js` |
| 8 | Statistical anomaly detection (robust z with one-vehicle MAD floor, queue growth, low speed, stationary vehicle, data quality) | `anomaly.py`; Demo Mode scenarios raise the same alert types |
| 9 | Historical analytics and daily aggregation | `apps/api/src/aggregates.js` (`runDailyAggregates`), daily-aggregates function |
| 10 | PDF and CSV reporting (with data-source notes) | `apps/api/src/reportFiles.js`, `routes/reports.js`, `apps/web/src/reports/exporters.js` |
| 11 | Camera calibration (homography, pixel to ground) | `calibration.py` |
| 12 | Emergency route confirmation and network matching | `routes/emergency.js`, `packages/shared` route validation, `EmergencyRouteDialog.jsx` |
| 13 | Traffic summary ingestion (idempotent writes) | `routes/ingest.js`, `ingestService.js`, `amplifyStore.js` |

## Data models (Amplify Data)

All writes go through the functions with IAM (`allow.resource(api | dailyAggregates | simulator)`); browsers only
read, by Cognito group.

| Model | Written by | Read by (groups) | `expireAt` |
|---|---|---|---|
| `UserProfile` | API (admin) | ADMIN | - |
| `Intersection` | seed script, API (green limits) | all roles | - |
| `Camera` | API (admin), ingest (status), media script (`demoVideo`) | ADMIN, OPERATOR | - |
| `CameraPreview` | ingest (only while someone watches) | ADMIN, OPERATOR | 1 day |
| `TrafficState` | ingest (state, signal) | all roles (live) | - |
| `TrafficSnapshot` | ingest | ADMIN | 30 days |
| `HourlyAggregate` (`source`: worker / demo-live / demo-history) | ingest | all roles | 2 years |
| `DailyAggregate` (`demoHours`) | daily job | all roles | 2 years |
| `SignalEvent` | ingest, Demo Mode | all roles | 1 year |
| `SignalCommand` | API (override, corridor) | ADMIN (worker and simulator get commands through the API) | 30 days |
| `EmergencyEvent` | ingest, API (route, reject, cancel) | all roles | 2 years |
| `AnomalyAlert` | ingest, API (acknowledge, resolve) | all roles | 2 years |
| `Report` | API (export record) | ADMIN | 30 days |
| `AuditLog` | API | ADMIN (activity log on System health) | 1 year |
| `Setting` (`system`) | API (admin) | all roles, worker | - |
| `Simulation` (`demo`) | API (start / stop / scenario), simulator | all roles | - |

`expireAt` holds epoch seconds for DynamoDB TTL. TTL is not enabled: it permanently deletes expired production
data, so it waits for team approval. Demo records are marked by `workerId` (`demo-sim`, `demo-history`) and handled
by `apps/api/scripts/demo-data.js` (status / seed / reset / remove / relabel), which never touches other records.

## API endpoints

| Route | Auth | Purpose |
|---|---|---|
| `GET /api/health` | public | Liveness |
| `GET /api/auth/me` | Cognito token | Verified profile and role |
| `GET /api/overview` | any role | Network KPIs for the Overview page |
| `/api/admin/users` (GET, POST, `/:uid/role`, `/:uid/disable`, `/:uid/revoke`) | ADMIN, revocation check | User management |
| `/api/admin/cameras` (POST, DELETE), `POST /api/cameras/:id/preview` | ADMIN / staff | Cameras, on-demand preview |
| `PATCH /api/admin/intersections/:id/green-limits`, `PATCH /api/admin/settings` | ADMIN | Configuration |
| `POST /api/signals/:id/override`, `/release` | ADMIN, OPERATOR | Manual override (DM-03) |
| `POST /api/emergency/:id/route`, `/reject`, `/cancel` | ADMIN, OPERATOR, revocation check | Emergency corridor (EV-01) |
| `GET /api/anomalies`, `/export.csv`; `POST /api/anomalies/:id/acknowledge`, `/resolve` | any role / staff | Alert history and actions |
| `GET /api/reports/hourly`, `/hourly.csv`, `/heatmap`, `/daily` (up to 92 days) | any role | Charts from aggregates |
| `GET /api/reports/export` | ADMIN, REPORTER (20/hour) | PDF / CSV report files |
| `GET /api/simulation`; `POST /api/simulation` (start / stop), `/scenario` | any role / ADMIN, OPERATOR | Demo Mode |
| `POST /api/traffic/ingest` | worker token | Worker uplink (state, snapshots, signals, emergencies, anomalies, previews, camera status, command results) |
| `GET /api/cron/daily-aggregates` | cron secret | Manual trigger of the daily job (the schedule invokes the function directly) |

## Security model

- Every API route except health needs a Cognito ID token (verified with `aws-jwt-verify`, `cognitoAuth.js`) or the
  worker token. Roles come from Cognito groups, never from the browser. Sensitive routes also check revocation.
- Amplify Data authorization: read-only access by group; no client writes. Sign-up is disabled (accounts are
  created by an ADMIN); password policy set in `amplify/backend.ts`.
- Secrets: the worker token is an Amplify secret; local copies live only in the team's secret folder. RTSP
  credentials stay on the camera-site machine.
- Headers: helmet on the API; enforced CSP, X-Frame-Options, nosniff, Referrer-Policy and Permissions-Policy on
  the dashboard (`amplify.yml`).
- Checks: `scripts/smoke-api.mjs`, `scripts/secret-scan.mjs`, the ZAP baseline workflow, the CSP browser check
  and the rules tests (TID28).

## Operations and cost

- Free-tier scale: Lambda, AppSync, DynamoDB (on demand) and Amplify Hosting stay within the AWS free tier at
  demonstration volume. Demo Mode adds a few US cents per running hour and stops itself after at most 3 hours.
- Daily job: 00:30 PKT, builds yesterday and back-fills missing days of the last 7.
- Deploys: every merge to `main` runs `npx ampx pipeline-deploy` (backend) and the web build in Amplify.
- Demo operation: `docs/demo-guide.md`; demo media: `docs/video-processing.md`.
- Deployment and setup: `docs/aws-deployment.md`, `docs/setup.md`.

## Testing

| Suite | Command |
|---|---|
| Web, API, shared unit tests | `npm test` |
| Worker tests | `cd worker && python -m pytest` |
| Rules tests (emulator, legacy Firestore rules) | `npm run test:rules` |
| API integration tests, TID cases (emulators) | `npm run test:integration` |
| Browser checks C1-C25, CSP check | `npm run test:e2e` (set `BASE_URL`) |
| API smoke test against a deployment | `node scripts/smoke-api.mjs` |
| Secret scan | `node scripts/secret-scan.mjs` |
| Load test (emulator) | `apps/api/scripts/load-test.js` |

The first four run in GitHub Actions on every pull request. The main branch requires a pull request, one approval
and all four CI checks.
