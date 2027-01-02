# AWS deployment (AWS Amplify Gen 2)

The whole system runs in one AWS account (epic KAN-171), replacing Vercel (web + API + cron) and Firebase
(Auth + Firestore). Region **ap-southeast-2 (Sydney)**: the account is on the AWS free plan, which only allows
that region.

| Part | AWS service | Defined in |
|---|---|---|
| Sign-in, roles | Amplify Auth = Cognito user pool, groups ADMIN / OPERATOR / REPORTER, admin-only sign-up | `amplify/auth/resource.ts`, `amplify/backend.ts` |
| Database, live updates | Amplify Data = AppSync + DynamoDB (15 models), real-time subscriptions | `amplify/data/resource.ts` |
| REST API (dashboard + worker uplink) | Amplify Function `tos-api` (Express via serverless-http) behind a Lambda Function URL | `amplify/functions/api/` |
| Daily aggregates (HR-02) | Amplify Function `daily-aggregates`, EventBridge schedule 19:30 UTC (00:30 PKT) | `amplify/functions/daily-aggregates/` |
| Dashboard | Amplify Hosting (builds `apps/web` with the generated `amplify_outputs.json`) | `amplify.yml` |

Writes go only through the API function (IAM); the dashboard reads with the user's Cognito token and receives
changes through AppSync subscriptions. Camera preview frames are polled (AppSync messages are limited to 240 KB).

## Current environment

- App `tos` (id `d2l5uhpki316tz`), production branch `main` (own backend: user pool `ap-southeast-2_j9VDiJ6uT`).
- Dashboard: https://main.d2l5uhpki316tz.amplifyapp.com
- API: `https://vci5btcqyvw7idvegkqpuk7jza0kcndy.lambda-url.ap-southeast-2.on.aws/api` (also in `amplify_outputs.json` → `custom.apiUrl`)
- Test accounts: `~/tos-secrets/test-accounts-aws.txt` (never committed).

## How it was set up (account owner steps marked *)

1. *Amplify console → Create app → GitHub → repository `Traffic-Optimization-system`, branch → app name `tos`,
   new service role. Amplify detects Gen 2 and uses `amplify.yml` (backend `ampx pipeline-deploy`, then the
   dashboard build). The first build also bootstraps CDK in the region.
2. *Hosting → Secrets: `WORKER_TOKEN` (value from `~/tos-secrets/worker_token.txt`, never committed).
3. Hosting → Environment variables: `TOS_CORS_ORIGINS` = dashboard URL(s), comma-separated.
4. *Local CLI for scripts: `aws configure set region ap-southeast-2`, then `aws login`.
5. Data and users: `node apps/api/scripts/migrate-to-aws.js` (dry run) then `--yes` (needs
   `GOOGLE_APPLICATION_CREDENTIALS` for Firestore). Users get new passwords, written only to
   `~/tos-secrets/test-accounts-aws.txt`.

Every push to the connected branch redeploys backend and dashboard (about 4-5 minutes).

## Checks

```bash
# API smoke test (36 checks): sign-in per role through Cognito SRP, as the dashboard does
node scripts/smoke-api.mjs --api <API>/api --origin <dashboard URL> \
  --user-pool <user pool id> --cognito-client <app client id> --accounts test-accounts-aws.txt

# Browser suite (C1-C25, TID20, CSP) - run the demo feeder first so C9 sees live data
node apps/api/scripts/demo-feed.js --api <API>/api --minutes 60
cd e2e && BASE_URL=<dashboard URL> API_BASE_URL=<API>/api TOS_ACCOUNTS=test-accounts-aws.txt npx playwright test
```

Results on 2 Jan 2027: smoke test 36/36; Chrome 1366 all checks pass after three fixes found by the suite
(subscription payloads, countdown time format, resolved alerts leaving the live list).

## Worker

The laptop/Colab worker uses the AWS API by default (`worker/scripts/run-local.*`); the worker token is the
`WORKER_TOKEN` Amplify secret.

## Switch-over (after the checks pass)

1. Merge PRs #54 → #55 → #56 → #57 → #58 → #59 (stacked) and connect the `main` branch in Amplify; set
   `TOS_CORS_ORIGINS` for the `main` URL.
2. Change the worker default `API_BASE_URL`, README and docs links to the AWS URLs.
3. Retire Vercel (web, API, cron) and the Firebase project (keep the last Firestore backup outside the repo).

`infra/template.yaml` (SAM) and `apps/api/src/lambda.js` were the first AWS plan; they are superseded by the
Amplify Functions above and can be removed at switch-over.

## Free-tier notes

Lambda, DynamoDB (on-demand), AppSync, Cognito and Amplify Hosting all stay within free-tier volumes for the
demo; the migration's ~10k writes cost about one cent. TTL (`expireAt`) is stored but DynamoDB TTL is not
switched on yet (needs team approval, as with Firestore TTL).
