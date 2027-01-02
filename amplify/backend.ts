import { defineBackend } from "@aws-amplify/backend";
import { FunctionUrlAuthType } from "aws-cdk-lib/aws-lambda";
import { PolicyStatement } from "aws-cdk-lib/aws-iam";
import { auth } from "./auth/resource.js";
import { data } from "./data/resource.js";
import { storage } from "./storage/resource.js";
import { api } from "./functions/api/resource.js";
import { dailyAggregates } from "./functions/daily-aggregates/resource.js";
import { simulator } from "./functions/simulator/resource.js";

// AWS Amplify Gen 2 backend of the Traffic Optimization System (epic KAN-171), region ap-south-1.
const backend = defineBackend({ auth, data, storage, api, dailyAggregates, simulator });

// No public sign-up: accounts are created by an ADMIN (Users page) through the API.
const { cfnUserPool } = backend.auth.resources.cfnResources;
cfnUserPool.adminCreateUserConfig = { allowAdminCreateUserOnly: true };
cfnUserPool.policies = { passwordPolicy: { minimumLength: 8, requireLowercase: true, requireNumbers: true, requireSymbols: false, requireUppercase: false } };

// API function: public HTTPS endpoint (the app authenticates every request itself), user pool ids for token
// verification, and the Cognito admin actions of the Users page. Only the data stack (functions) depends on auth.
const apiLambda = backend.api.resources.lambda;
const apiUrl = apiLambda.addFunctionUrl({ authType: FunctionUrlAuthType.NONE });
const { userPool, userPoolClient } = backend.auth.resources;
backend.api.addEnvironment("AMPLIFY_AUTH_USERPOOL_ID", userPool.userPoolId);
backend.api.addEnvironment("TOS_USER_POOL_CLIENT_ID", userPoolClient.userPoolClientId);
apiLambda.addToRolePolicy(new PolicyStatement({
  actions: ["AdminCreateUser", "AdminSetUserPassword", "AdminAddUserToGroup", "AdminRemoveUserFromGroup",
    "AdminListGroupsForUser", "AdminDisableUser", "AdminGetUser", "AdminUserGlobalSignOut"].map((a) => `cognito-idp:${a}`),
  resources: [userPool.userPoolArn],
}));

// Demo Mode engine: no automatic retries of a failed run (KAN-208). A retried run overlaps the next scheduled one,
// and two runs saving the engine state at once lose each other's updates (a corridor was left ACTIVE that way).
backend.simulator.resources.lambda.configureAsyncInvoke({ retryAttempts: 0 });

backend.addOutput({ custom: { apiUrl: apiUrl.url, region: backend.stack.region } });
