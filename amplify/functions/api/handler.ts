import serverless from "serverless-http";
import { Amplify } from "aws-amplify";
import { generateClient } from "aws-amplify/data";
import { getAmplifyDataClientConfig } from "@aws-amplify/backend/function/runtime";
import { env } from "$amplify/env/tos-api";
// @ts-ignore - plain JavaScript modules of the API workspace
import { createApp } from "../../../apps/api/src/app.js";
// @ts-ignore
import { amplifyData } from "../../../apps/api/src/amplifyData.js";
// @ts-ignore
import { amplifyStore, amplifyTrafficStore } from "../../../apps/api/src/amplifyStore.js";
// @ts-ignore
import { cognitoAuth } from "../../../apps/api/src/cognitoAuth.js";

// Amplify Data client with the function's IAM role; AppSync errors are returned (not thrown) to the store layer.
const { resourceConfig, libraryOptions } = await getAmplifyDataClientConfig(env);
Amplify.configure(resourceConfig, libraryOptions);
const client = generateClient({ authMode: "iam" });
const graphql = async (query: string, variables: Record<string, unknown>) => {
  try {
    return await client.graphql({ query, variables });
  } catch (err: any) {
    if (err?.errors) return { data: err.data, errors: err.errors };
    throw err;
  }
};

const db = amplifyData(graphql);
const store = amplifyStore(db);
const traffic = amplifyTrafficStore(db);
const auth = cognitoAuth({ userPoolId: process.env.AMPLIFY_AUTH_USERPOOL_ID, clientId: process.env.TOS_USER_POOL_CLIENT_ID,
  getProfile: (uid: string) => store.getUser(uid) });

export const handler = serverless((createApp as any)({ corsOrigins: env.CORS_ORIGINS, deps: { auth, store, traffic, workerToken: env.WORKER_TOKEN } }));
