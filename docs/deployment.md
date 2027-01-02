# Production deployment (S6-6)

Production moved from Vercel + Firebase to **AWS Amplify** on 2 January 2027 (epic KAN-171). See
[aws-deployment.md](aws-deployment.md) for the services, secrets, setup and checks.

| Part | Where |
|---|---|
| Web dashboard | Amplify Hosting, branch `main` - https://main.d2l5uhpki316tz.amplifyapp.com |
| API | Amplify Function `tos-api` (Lambda Function URL) - https://vci5btcqyvw7idvegkqpuk7jza0kcndy.lambda-url.ap-southeast-2.on.aws/api/health |
| Daily aggregates | Amplify Function `daily-aggregates`, EventBridge `30 19 * * ? *` UTC = 00:30 PKT |
| Sign-in and data | Cognito user pool (groups ADMIN / OPERATOR / REPORTER), AppSync + DynamoDB |
| Inference worker | Camera-site machine (`worker/scripts/run-local.ps1`) or Colab, `API_BASE_URL` = the API above |

Previous hosting (until 2 Jan 2027): Vercel projects `tos-web` / `tos-api` with Vercel Cron, Firebase project
`tos-fyp` (Auth + Firestore, Spark plan). Test results recorded before that date refer to those URLs.
