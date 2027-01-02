# Traffic Optimization System (TOS)

Final Year Project, Department of Software Engineering, University of Management and Technology (UMT), Lahore.
Supervisor: Shehla Afzal.

TOS detects and counts vehicles in CCTV video with a pretrained open-vocabulary detector, adapts signal timings
with a rule-based controller (validated in SUMO), prioritises operator-confirmed emergency corridors, flags traffic
anomalies with statistical rules, and shows everything on a real-time control-room dashboard.

**Live dashboard:** https://main.d2l5uhpki316tz.amplifyapp.com (AWS Amplify, ap-southeast-2) - sign-in required.

## Features

| Area | What the dashboard does |
|---|---|
| Overview | Network KPIs (cameras, junctions, volume, congestion, incidents, emergencies, adaptive control share, model mAP50) and charts from stored data |
| City map | 20 junctions in four Lahore areas on a four-level congestion scale; camera, signal-phase, incident and emergency-route layers |
| Camera monitoring | CCTV-style grid and single view with AI overlays (real YOLOE detections precomputed per frame), zoom, snapshot, fullscreen, live analytics |
| Signals | Animated signal heads, countdown, current vs recommended green (Algorithm 6), manual override, optimisation history, measured SUMO comparison |
| Emergencies | Detection alert, operator-confirmed route, green corridor along the route, release |
| Incidents | Alert centre with search and filters, incident detail, evidence view, resolution history, acknowledge / resolve with notes |
| Reports | Presets today to 90 days, hourly and daily analytics, heat map, CSV / PDF exports that label simulated data |
| Model performance | Measured validation results (precision, recall, F1, AP50, confusion matrix) separated from live and demo figures |
| Demo Mode | Server-side traffic simulation for every junction through the real ingest pipeline, with scenarios (emergency, accident, camera failure, blockage, wrong-way, ...) |
| Administration | Users and roles, cameras, green limits, settings, system health and activity log |

## Architecture

| Part | Technology | Hosting |
|---|---|---|
| Web dashboard | React 19, Vite, Tailwind CSS, Leaflet, recharts, Amplify JS (Auth + Data) | AWS Amplify Hosting |
| Backend API | Node.js 24, Express 5 (serverless-http) | AWS Lambda (Amplify Function, Function URL) |
| Identity and data | Amplify Auth (Cognito groups ADMIN / OPERATOR / REPORTER), Amplify Data (AppSync + DynamoDB, live subscriptions) | AWS |
| Scheduled jobs | Daily aggregates (EventBridge, 00:30 PKT), Demo Mode simulator (every minute while running) | AWS Lambda |
| Demo media | Licensed clips and precomputed detections in Amplify Storage, served from the site | AWS |
| Inference worker | Python 3.12, pretrained YOLOE (OpenVINO), OpenCV, ByteTrack | Camera-site machine |
| Simulation | SUMO with TraCI | Local machine |

No model is trained or fine-tuned: YOLOE runs from its published pretrained weights with text prompts.

## Getting started (local development)

```bash
npm ci                                  # Node 24
npm test                                # web, API and shared unit tests
npm run dev -w apps/web                 # dashboard on http://localhost:5173 (needs amplify_outputs.json)
```

- AWS backend for development: `npx ampx sandbox` (personal sandbox) or `npx ampx generate outputs --app-id <id> --branch main`.
- Integration and rules tests run against the Firebase emulators (`npm run test:integration -w @tos/api`, JDK required).
- Worker: `cd worker && python -m venv .venv && pip install -e .[dev]`, then `python -m tos_worker` (see [setup](docs/setup.md)).

## Demo Mode

Sign in as ADMIN or OPERATOR, open **Demo Mode**, choose a profile (normal / peak / heavy) and a duration, and
start. Every junction then receives simulated traffic through the same ingest path a camera worker uses, labelled
`demo-sim`; the header shows "Demo Mode". Scenario buttons trigger an emergency vehicle, accident, camera failure,
congestion, stationary vehicle, road blockage, wrong-way driving or a sudden traffic drop. Demo Mode switches
itself off at the end time. History for the reports: `node apps/api/scripts/demo-data.js seed --days 90`
(`status`, `reset`, `remove` and `relabel` are also available; genuine records are never touched). Full script:
[demo guide](docs/demo-guide.md).

## Documentation

[Architecture](docs/architecture.md) · [User manual](docs/user-manual.md) · [Setup](docs/setup.md) ·
[AWS deployment](docs/aws-deployment.md) · [Demo guide](docs/demo-guide.md) · [Video processing and AI overlays](docs/video-processing.md) ·
[Testing](docs/testing.md) · [Test report](docs/test-report.md) · [Third-party licences](docs/third-party-licences.md)

## Repository layout

```
apps/web/        React dashboard
apps/api/        Express API (Amplify Function), simulation engine, scripts (demo data, migration)
amplify/         Amplify Gen 2 backend: auth, data schema, storage, functions
packages/shared/ Models, traffic scale and signal controller formula shared by API and dashboard
worker/          Python inference, emergency, anomaly and signal-control services; offline precompute
sim/             SUMO corridor network and configuration
e2e/             Playwright browser checks (C1-C25)
docs/            Architecture, guides, test reports, results
```

## Team

| Member | GitHub | Stories |
|---|---|---|
| Wajeeh Ur Rehman | @wajeehrehman03 | DM-04, VD-01, VD-03, SC-01 |
| Tehreem Afshan | @Tehreeem2004 | VD-02, SC-04, AD-01, AD-03, HR-01, HR-03 |
| Aliza Javed | @AlizaJaved2301 | VD-04, SC-03, EV-02, EV-03, AD-02, HR-02 |
| Musa Imran | @14-musaimran | DM-01, DM-02, DM-03, SC-02, EV-01 |

## Contributing

Work is tracked in Jira (project KAN). Branches are named `feature/KAN-<n>-<story>` or `chore/KAN-<n>-<task>`, commit
messages start with the Jira key, and every change reaches `main` through a reviewed pull request with green CI.

Development is AI-assisted: commits that include code drafted with Claude carry a `Co-Authored-By: Claude` trailer,
and each member reviews and tests the changes committed from their account.

## Licences

Third-party models, footage and libraries are used under their own licences and are not redistributed here; see
[third-party licences](docs/third-party-licences.md). A project licence has not been chosen yet.
