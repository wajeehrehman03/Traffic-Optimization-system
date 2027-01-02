import { defineStorage } from "@aws-amplify/backend";

// Demo media (KAN-180): licensed traffic clips and their precomputed detections, served to signed-in users through
// short-lived signed URLs instead of hotlinking the stock-footage site. Uploads come from scripts/upload-demo-media.mjs
// (AWS credentials of the account owner) or an ADMIN.
export const storage = defineStorage({
  name: "tosMedia",
  access: (allow) => ({
    "demo/*": [allow.authenticated.to(["read"]), allow.groups(["ADMIN"]).to(["read", "write", "delete"])],
  }),
});
