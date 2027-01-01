import { defineBackend } from "@aws-amplify/backend";
import { FunctionUrlAuthType } from "aws-cdk-lib/aws-lambda";
import { PolicyStatement } from "aws-cdk-lib/aws-iam";
import { auth } from "./auth/resource.js";
import { data } from "./data/resource.js";
import { api } from "./functions/api/resource.js";
import { dailyAggregates } from "./functions/daily-aggregates/resource.js";

// AWS Amplify Gen 2 backend of the Traffic Optimization System (epic KAN-171), region ap-south-1.
const backend = defineBackend({ auth, data, api, dailyAggregates });

// No public sign-up: accounts are created by an ADMIN (Users page) through the API.
const { cfnUserPool } = backend.auth.resources.cfnResources;
cfnUserPool.adminCreateUserConfig = { allowAdminCreateUserOnly: true };
cfnUserPool.policies = { passwordPolicy: { minimumLength: 8, requireLowercase: true, requireNumbers: true, requireSymbols: false, requireUppercase: false } };

// API function: public HTTPS endpoint (the app authenticates every request itself), Cognito client id for token
// verification, and global sign-out (not covered by the auth access list).
const apiLambda = backend.api.resources.lambda;
const apiUrl = apiLambda.addFunctionUrl({ authType: FunctionUrlAuthType.NONE });
backend.api.addEnvironment("TOS_USER_POOL_CLIENT_ID", backend.auth.resources.userPoolClient.userPoolClientId);
apiLambda.addToRolePolicy(new PolicyStatement({ actions: ["cognito-idp:AdminUserGlobalSignOut"], resources: [backend.auth.resources.userPool.userPoolArn] }));

backend.addOutput({ custom: { apiUrl: apiUrl.url, region: backend.stack.region } });
