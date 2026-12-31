# Smoke test

## API smoke test (KAN-89)

`node scripts/smoke-api.mjs` signs in with the three test accounts (credentials read from files outside the
repository, never printed) and checks the deployed API.

**Run 31 Dec 2026, against https://tos-api.vercel.app/api (Vercel production, commit after PR #41): 36/36 passed.**

| Check | Result | Detail |
|---|---|---|
| health is public | PASS | 200 |
| GET /auth/me without token -> 401 | PASS | 401 |
| GET /admin/users without token -> 401 | PASS | 401 |
| GET /reports/hourly without token -> 401 | PASS | 401 |
| GET /reports/heatmap without token -> 401 | PASS | 401 |
| GET /anomalies without token -> 401 | PASS | 401 |
| PATCH /admin/settings without token -> 401 | PASS | 401 |
| POST /signals/INT-001/override without token -> 401 | PASS | 401 |
| POST /emergency/x/route without token -> 401 | PASS | 401 |
| POST /cameras/CAM-001-N/preview without token -> 401 | PASS | 401 |
| PATCH /admin/intersections/INT-001/green-limits without token -> 401 | PASS | 401 |
| GET /reports/export without token -> 401 | PASS | 401 |
| tampered ID token -> 401 | PASS | 401 |
| worker ingest without token -> 401 | PASS | 401 |
| cron without secret -> 401 | PASS | 401 |
| unknown route -> 404 JSON | PASS | 404 |
| ADMIN /auth/me returns its role | PASS | ADMIN |
| OPERATOR /auth/me returns its role | PASS | OPERATOR |
| REPORTER /auth/me returns its role | PASS | REPORTER |
| REPORTER -> admin users 403 | PASS | 403 |
| OPERATOR -> admin users 403 | PASS | 403 |
| REPORTER cannot acknowledge alerts (403) | PASS | 403 |
| REPORTER cannot override signals (403) | PASS | 403 |
| OPERATOR cannot export reports (403) | PASS | 403 |
| OPERATOR cannot change settings (403) | PASS | 403 |
| ADMIN lists users | PASS | 3 users |
| ADMIN cannot disable own account (400) | PASS | 400 |
| hourly report INT-001 (7 days) | PASS | 152 hours, 93264 vehicles |
| heat map INT-007 (28 days) has data | PASS | 336 hours, max 1426 |
| daily report INT-001 | PASS | 6 days |
| anomaly history (31 days) | PASS | 40 alerts |
| REPORTER exports a daily CSV | PASS | 8 rows |
| ADMIN exports a monthly PDF | PASS | valid PDF |
| CORS allows the dashboard origin | PASS |  |
| CORS blocks an unlisted origin | PASS |  |
| security headers (helmet) | PASS |  |

Covered: public health check only; 401 for every protected route without a token, with a tampered token, and for the
worker and cron routes without their secrets; 403 for wrong roles (REPORTER: admin, alert actions, overrides;
OPERATOR: admin, report export, settings); role claims per account; ADMIN self-protection; reports, heat map,
daily report, anomaly history and CSV/PDF exports with the seeded demo history; CORS allow/deny; helmet security
headers.

## Dashboard smoke test

Automated with Playwright (checks C1-C25, KAN-87 / TID29) - see the section added by that task.
