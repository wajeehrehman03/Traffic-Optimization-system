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

## Firebase and Vercel

- Firebase project: `tos-fyp` (Spark plan), Firestore in `asia-south1`. Rules and indexes live in `firebase/` and
  are deployed with `npm run rules:deploy`. Day-to-day development uses the emulators so the free quota is kept
  for demonstrations.
- Vercel: `apps/web` (Vite build, SPA fallback) and `apps/api` (Express, region `bom1`) are separate Vercel
  projects. Secrets are set as Vercel environment variables, never committed; see the `.env.example` files.
