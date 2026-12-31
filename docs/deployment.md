# Production deployment (S6-6)

| Part | Where | Notes |
|---|---|---|
| Web dashboard | Vercel project `tos-web` (root `apps/web`, Vite) | https://tos-web-chi.vercel.app |
| API | Vercel project `tos-api` (root `apps/api`, Express as one Vercel Function) | https://tos-api.vercel.app/api/health |
| Daily aggregates | Vercel Cron in `apps/api/vercel.json`, `30 19 * * *` UTC = 00:30 PKT | `/api/cron/daily-aggregates`, `CRON_SECRET` only |
| Database and sign-in | Firebase project `tos-fyp` (Spark), Firestore `asia-south1`, Email/Password auth | rules and indexes in `firebase/` |
| Inference worker | Camera-site machine (demo: the laptop, `worker/scripts/run-local.ps1`) or Google Colab (`worker/colab/tos_worker_colab.ipynb`, demonstrations only) | outgoing HTTPS only |

## Environment variables

Set in the Vercel project settings, never committed. Mark secrets as Sensitive.

| Project | Variable | Secret | Purpose |
|---|---|---|---|
| tos-api | `FIREBASE_PROJECT_ID` | no | `tos-fyp` |
| tos-api | `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` | yes | Admin SDK service account |
| tos-api | `WORKER_TOKEN` | yes | Shared secret of the inference worker uplink |
| tos-api | `CRON_SECRET` | yes | Sent by Vercel Cron, no leading or trailing whitespace |
| tos-api | `CORS_ORIGINS` | no | `https://tos-web-chi.vercel.app` |
| tos-web | `VITE_API_BASE_URL` | no | `https://tos-api.vercel.app/api` |
| tos-web | `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID` | no | Firebase web config (public by design) |
| tos-web | `VITE_USE_EMULATORS` | no | `false` |

## Deployment checklist

| # | Step | Command / place | Status (31 Dec 2026) |
|---|---|---|---|
| 1 | CI green on `main` | GitHub Actions (4 required checks) | Done |
| 2 | Firestore rules and indexes | `npm run rules:deploy` | Done (15 composite indexes) |
| 3 | API environment incl. `CRON_SECRET` | Vercel > tos-api > Settings > Environment Variables | Done |
| 4 | Deploy API | `vercel deploy --prod` (repo root, linked to tos-api) | Done, health OK |
| 5 | Deploy web | `vercel deploy --prod` with `VERCEL_PROJECT_ID` of tos-web | Done |
| 6 | Smoke test | `/api/health` 200; `/api/cron/daily-aggregates` and `/api/anomalies` 401 without credentials | Done |
| 7 | Daily job | call the cron route once with `CRON_SECRET` and check `dailyAggregates` | Done after the count() index fix (PR #35) |
| 8 | Accounts | `apps/api/scripts/create-admin.js` for the first ADMIN; test accounts kept outside the repo | Done (ADMIN, OPERATOR, REPORTER test accounts) |
| 9 | Worker | `worker/scripts/run-local.ps1` (laptop) or the Colab notebook | Laptop run verified (all uplinks 200) |
| 10 | TTL policies on `expireAt` (2 years aggregates / events, 1 year audit and signal events, 30 days commands / reports, 1 day previews) | Firebase console > Firestore > Time-to-live, or `fieldOverrides` with `"ttl": true` | **Pending team approval**: TTL permanently deletes expired production documents |
| 11 | Vercel Git integration (automatic deploys from `main`) | install the Vercel GitHub App, then `vercel git connect` in both projects | Pending (account owner) |

## Demo data

`apps/api/scripts/seed-history.js INT-001 28` wrote 28 days of **synthetic** 10-minute snapshots for INT-001 through the
real ingest path, so the hourly report, heat map and report exports have data to show. These documents have
`workerId: "seed-history"`. They are demonstration data, not measurements.

## Backup and restore (FB-9)

The Spark plan has no managed backups or exports. `apps/api/scripts/backup-firestore.js` exports every collection to
a dated JSON file outside the repository (`~/tos-backups`), keeping Timestamps, and restores from it:

```bash
cd apps/api
node scripts/backup-firestore.js backup                                   # ~1 read per document
node scripts/backup-firestore.js restore <file> --only intersections,users,settings        # dry run
node scripts/backup-firestore.js restore <file> --only intersections,users,settings --yes  # write
```

Take a backup before demos and before deleting demo data. A full backup costs one read per document (about 11,000 on
31 Dec 2026), so run it early in the day to stay inside the 50,000-read quota. The round trip (backup, delete,
restore, compare values and Timestamps) was checked on the emulator.
