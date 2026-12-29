# Testing

| Suite | Command | Runs in |
|---|---|---|
| Unit tests (web, API, shared) | `npm test` | Node (no Firebase) |
| Worker tests | `cd worker && python -m pytest` | Python 3.12 |
| Firestore Security Rules | `npm run test:rules` | Firestore emulator |
| Integration tests (TID cases) | `npm run test:integration` | Auth + Firestore emulators, real API and rules |

All suites run in GitHub Actions on every pull request. The emulators need JDK 25 (see `docs/setup.md`).

## Test-case traceability (Version 6.1, Chapter 7)

| TID | Story | Automated in | Status |
|---|---|---|---|
| TID1 | DM-04 | `apps/api/test-integration/dm04-auth.it.js` | Automated |
| TID2 | DM-04 | `apps/api/test-integration/dm04-auth.it.js`, `apps/web/src/pages/LoginPage.test.jsx` | Automated |
| TID3 | VD-01 | `apps/api/test-integration/dm01-map.it.js` (todo) | Pending: camera registration arrives with VD-01 |
| TID4 | VD-01 | `apps/api/test-integration/dm01-map.it.js` (todo) | Pending: camera registration arrives with VD-01 |
| TID5 | DM-04 | `apps/api/test-integration/dm04-auth.it.js`, `apps/web/src/pages/LoginPage.test.jsx` | Automated |
| TID12 | DM-01 | `apps/api/test-integration/dm01-map.it.js`, `apps/web/src/pages/MapPage.test.jsx` | Automated (12 intersections, listener delivery ≤ 3 s) |

Emulator note: for a wrong password the Auth emulator returns `auth/wrong-password`, while production with email
enumeration protection returns `auth/invalid-credential`. The login page shows "Invalid credentials" for both.
