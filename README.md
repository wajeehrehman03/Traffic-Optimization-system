# Traffic Optimization System (TOS)

Final Year Project, Department of Software Engineering, University of Management and Technology (UMT), Lahore.
Supervisor: Shehla Afzal.

TOS detects and counts vehicles in CCTV video with a pretrained open-vocabulary detector, adapts signal timings
with a rule-based controller in a SUMO simulation, prioritises operator-confirmed emergency corridors, flags
traffic anomalies with statistical rules, and shows everything on a real-time web dashboard.

## Architecture

| Part | Technology | Hosting |
|---|---|---|
| Web dashboard | React 19, Vite, Tailwind CSS, Leaflet, Amplify JS (Auth + Data) | AWS Amplify Hosting |
| Backend API | Node.js 24, Express 5 (serverless-http) | AWS Lambda (Amplify Function, Function URL) |
| Identity and data | Amplify Auth (Cognito), Amplify Data (AppSync + DynamoDB) | AWS, ap-southeast-2 |
| Inference worker | Python 3.12, pretrained YOLOE (OpenVINO), OpenCV, ByteTrack | Local machine |
| Simulation | SUMO with TraCI | Local machine |

No model is trained or fine-tuned: YOLOE runs from its published pretrained weights with text prompts.

## Documentation

[Architecture](docs/architecture.md), [user manual](docs/user-manual.md), [setup](docs/setup.md),
[deployment](docs/deployment.md), [AWS deployment](docs/aws-deployment.md), [demo guide](docs/demo-guide.md),
[testing](docs/testing.md), [test report](docs/test-report.md), [smoke test](docs/smoke-test.md).

## Repository layout

```
apps/web/        React dashboard
apps/api/        Express API (Amplify Function)
worker/          Python inference, emergency, anomaly and signal-control services
sim/             SUMO corridor network and configuration
firebase/        Firestore rules, indexes, emulator configuration
docs/            Architecture notes, test reports, original HTML prototype
```

## Team

| Member | GitHub |
|---|---|
| Wajeeh Ur Rehman | @wajeehrehman03 |
| Tehreem Afshan | @Tehreeem2004 |
| Aliza Javed | @AlizaJaved2301 |
| Musa Imran | @14-musaimran |

## Contributing

Work is tracked in Jira (project KAN). Branches are named `feature/KAN-<n>-<story>` or `chore/KAN-<n>-<task>`, commit
messages start with the Jira key, and every change reaches `main` through a reviewed pull request.

Development is AI-assisted: commits that include code drafted with Claude carry a `Co-Authored-By: Claude` trailer,
and each member reviews and tests the changes committed from their account.
