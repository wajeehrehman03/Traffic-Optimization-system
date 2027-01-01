import { defineAuth } from "@aws-amplify/backend";

// Amplify Auth (Cognito user pool) - replaces Firebase Authentication (DM-04, KAN-172).
// Email + password sign-in; roles are Cognito groups (they arrive in the ID token as cognito:groups).
// Only administrators create accounts (self sign-up is disabled in backend.ts).
export const auth = defineAuth({
  loginWith: { email: true },
  groups: ["ADMIN", "OPERATOR", "REPORTER"],
});
