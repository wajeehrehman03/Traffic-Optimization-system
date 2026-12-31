# AWS deployment (planned replacement for Vercel)

The team decided on 31 Dec 2026 to move hosting from Vercel to AWS. This is a deviation from Version 6.1, which
named Vercel. Firebase (Auth + Firestore) and the inference worker do not change. The code and templates are
ready (KAN-166); the deployment itself (KAN-167) happens once the project is bug-free and the AWS account exists.

| Part | Vercel (current) | AWS (target) |
|---|---|---|
| Dashboard | Vercel project tos-web | AWS Amplify Hosting, build from `amplify.yml` (monorepo app root `apps/web`) |
| API | Vercel Function (`apps/api/api/index.js`) | Lambda `TosApiFunction` with a Function URL (`apps/api/src/lambda.js` `handler`, serverless-http) |
| Daily aggregates | Vercel Cron + `CRON_SECRET` | EventBridge Scheduler -> Lambda `DailyAggregatesFunction` (`dailyAggregatesHandler`), `cron(30 19 * * ? *)` UTC |
| Security headers | `apps/web/vercel.json` | `customHeaders` in `amplify.yml` |
| Region | bom1 | ap-south-1 (Mumbai), close to Firestore asia-south1 |

Both paths share the same code: `runDailyAggregates()` in `apps/api/src/routes/cron.js` backs the Vercel route and
the scheduled Lambda.

## One-time setup (account owner)

1. Create an AWS account (Free Tier) and an IAM Identity Center user, or use `aws login`. Never put access keys in
   the repository or in chat.
2. Install the AWS CLI v2 and the AWS SAM CLI, then sign in yourself in the terminal:
   `aws configure sso` (or `aws login`) with region `ap-south-1`.

## Deploy the API (SAM)

```bash
sam build -t infra/template.yaml
sam deploy --guided --stack-name tos-api --region ap-south-1 --capabilities CAPABILITY_IAM \
  --parameter-overrides FirebaseProjectId=tos-fyp CorsOrigins=https://<amplify-domain>
```

`sam deploy --guided` prompts for the secret parameters (`FirebaseClientEmail`, `FirebasePrivateKey`,
`WorkerToken`). They are NoEcho parameters. Take the values from the local secret folder and never commit them.
The stack output `ApiUrl` is the new API base, `<ApiUrl>api`.

## Deploy the dashboard (Amplify Hosting)

1. Amplify console > New app > host from GitHub `wajeehrehman03/Traffic-Optimization-system`, branch `main`.
   Amplify detects `amplify.yml`. Set the environment variable `AMPLIFY_MONOREPO_APP_ROOT=apps/web`.
2. Environment variables: `VITE_API_BASE_URL=<ApiUrl>api`, `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`,
   `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID`, `VITE_USE_EMULATORS=false`.
3. Rewrites and redirects: source `</^[^.]+$|\.(?!(css|gif|ico|jpg|js|png|txt|svg|woff|woff2|ttf|map|json|mp4)$)([^.]+$)/>`,
   target `/index.html`, type `200 (Rewrite)` (single-page app).
4. Add the Amplify domain to Firebase Authentication > Settings > Authorized domains.

## Switch over

1. Update the stack parameter `CorsOrigins` to the Amplify domain (`sam deploy` again).
2. Point the worker at the new API: `run-local.ps1 -ApiBaseUrl <ApiUrl>api` (or `API_BASE_URL`).
3. Run the smoke tests against AWS:
   `node scripts/smoke-api.mjs --api <ApiUrl>api --origin https://<amplify-domain>` and
   `BASE_URL=https://<amplify-domain> API_BASE_URL=<ApiUrl>api npx playwright test -c e2e/playwright.config.js`.
4. When everything passes, retire the Vercel projects (tos-web, tos-api) and remove the Vercel cron.

## Free-tier notes

The Lambda free tier covers 1M requests and 400,000 GB-seconds a month. EventBridge Scheduler covers 14M
invocations. Amplify Hosting is free for 12 months up to 1,000 build minutes, 5 GB stored and 15 GB served per
month. The demo feeder sends about 100 requests a minute while it runs, which fits comfortably.
