import { defineBackend } from "@aws-amplify/backend";
import { auth } from "./auth/resource.js";
import { data } from "./data/resource.js";

// AWS Amplify Gen 2 backend of the Traffic Optimization System (epic KAN-171), region ap-south-1.
const backend = defineBackend({ auth, data });

// No public sign-up: accounts are created by an ADMIN (Users page) through the API.
const { cfnUserPool } = backend.auth.resources.cfnResources;
cfnUserPool.adminCreateUserConfig = { allowAdminCreateUserOnly: true };
cfnUserPool.policies = { passwordPolicy: { minimumLength: 8, requireLowercase: true, requireNumbers: true, requireSymbols: false, requireUppercase: false } };
