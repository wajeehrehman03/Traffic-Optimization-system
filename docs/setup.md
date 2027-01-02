# Local development setup

## Requirements

| Tool | Version | Used for |
|---|---|---|
| Node.js | 24.x | Web dashboard and API |
| Python | 3.12 | Inference worker |
| Java (JDK) | 25 or newer | Firebase Emulator Suite (required by firebase-tools 16) |
| Firebase CLI | 16.x | Emulators, rules and index deployment |
| SUMO | eclipse-sumo (pip) | Signal-control simulation |

## First run

```bash
npm ci                                   # web, api and shared workspaces
cp apps/web/.env.example apps/web/.env.local
cp apps/api/.env.example apps/api/.env
npm run emulators                        # Firebase Auth (9099) and Firestore (8080), UI on 4000
npm run dev:api                          # http://localhost:5000/api/health
npm run dev:web                          # http://localhost:5173
```

Worker (from `worker/`):

```bash
python -m venv .venv
.venv/Scripts/pip install torch torchvision --index-url https://download.pytorch.org/whl/cpu
.venv/Scripts/pip install -r requirements.txt
.venv/Scripts/python -m pytest -q
```

## Demo data (emulator)

With the emulators running, in another terminal (PowerShell: `$env:FIRESTORE_EMULATOR_HOST="localhost:8080"`):

```bash
export FIRESTORE_EMULATOR_HOST=localhost:8080
npm run seed -w @tos/api        # 6 demonstration intersections in Johar Town
npm run simulate -w @tos/api    # simulated density every 5 s (writes only on change); SIM_HOUR=18 forces rush hour
```

The simulated feed stands in for the inference worker until VD-01 is connected; documents carry `source: "simulated"`.

## Hosting (AWS Amplify)

- Production runs on AWS Amplify Gen 2 in ap-southeast-2: Cognito (sign-in), AppSync + DynamoDB (data), Lambda
  (API and daily job), Amplify Hosting (dashboard). Setup, secrets and checks: [aws-deployment.md](aws-deployment.md).
- Local development still uses the Firebase emulators (`npm run emulators`): the API's Firebase adapters remain
  for the emulator integration and rules tests. The Vercel/Firebase production deployment was retired on 2 Jan 2027.

## Running the inference worker locally against production (S6-5)

The worker runs on a machine at the camera site (for the demonstration: this laptop) and talks to the deployed
API over outgoing HTTPS only. `worker/scripts/run-local.ps1` (Windows) or `run-local.sh` (Linux) starts
`python -m tos_worker.service`: the detection pipeline, restarted automatically after an error, and a status page
on `http://localhost:7860/`.

```powershell
.\worker\scripts\run-local.ps1 -Python <venv>\Scripts\python.exe `
  -Source <clip or RTSP address> -Model <folder>\yoloe-11s-seg_openvino_model -DryRun   # check settings first
```

- The worker token is read from `%USERPROFILE%\tos-secrets\worker_token.txt` (or `WORKER_TOKEN`). It must equal
  the Amplify secret `WORKER_TOKEN` of the `main` branch (Amplify console > Secrets). It is never printed or committed.
- Defaults: API `https://vci5btcqyvw7idvegkqpuk7jza0kcndy.lambda-url.ap-southeast-2.on.aws/api`, camera `worker/config/CAM-001-N.json`, SUMO junction
  `sim/junction`, Intel iGPU (`intel:gpu`; use `-Device cpu` without one), 5 frames/s, uplink every 5 s.
- To start the worker automatically at logon on Windows, create a scheduled task that runs the same command
  (Task Scheduler, "At log on", "Run only when user is logged on").

Measured on 31 Dec 2026: the laptop (Intel Iris Xe, OpenVINO) ran the demo clip and sent an uplink every 2-6 s
to the production API, every request answered 200 OK.
