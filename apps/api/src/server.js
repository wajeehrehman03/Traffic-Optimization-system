// Local development server (not used on Vercel).
import app from "./index.js";

const port = Number(process.env.PORT) || 5000;
app.listen(port, () => {
  console.log(`TOS API listening on http://localhost:${port}`);
});
