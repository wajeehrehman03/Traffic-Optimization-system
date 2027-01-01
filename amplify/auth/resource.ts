import { defineAuth } from "@aws-amplify/backend";
import { api } from "../functions/api/resource.js";

// Amplify Auth (Cognito user pool) - replaces Firebase Authentication (DM-04, KAN-172).
// Email + password sign-in; roles are Cognito groups (they arrive in the ID token as cognito:groups).
// Only administrators create accounts (self sign-up is disabled in backend.ts).
export const auth = defineAuth({
  loginWith: { email: true },
  groups: ["ADMIN", "OPERATOR", "REPORTER"],
  // The API manages accounts for the admin Users page (DM-04); sign-out everywhere is granted in backend.ts.
  access: (allow) => [allow.resource(api).to(["createUser", "setUserPassword", "addUserToGroup", "removeUserFromGroup",
    "listGroupsForUser", "disableUser", "getUser"])],
});
