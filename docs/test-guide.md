# Testing the deployed system

Dashboard: **https://main.d2l5uhpki316tz.amplifyapp.com** (Chrome). API health:
https://vci5btcqyvw7idvegkqpuk7jza0kcndy.lambda-url.ap-southeast-2.on.aws/api/health

Test accounts exist for each role (ADMIN, OPERATOR, REPORTER). Their passwords are kept outside the repository
(`~/tos-secrets/test-accounts-aws.txt`) and given to testers directly; never commit or post them.

Live data for all 20 junctions comes from **Demo Mode** (simulated, labelled) or from an inference worker on
INT-001 (`worker/scripts/run-local.ps1`, or the Colab notebook below). The reports have 90 days of labelled demo
history. Automated equivalents: `npm run test:e2e` (C1-C25, CSP) and `node scripts/smoke-api.mjs`.

## Workflow 0 - Start Demo Mode (ADMIN)

| Step | Expected |
|---|---|
| Demo Mode > Peak hour, 60 minutes > Start | Status RUNNING with the end time; header shows "Demo Mode - simulated traffic"; within a minute every junction on the map is coloured |

## Workflow 1 - Sign-in and roles (DM-04)

| Step | Expected |
|---|---|
| Sign in with a wrong password | "Invalid credentials", no access |
| Sign in as REPORTER | Overview opens; sidebar: Overview, City map, Alerts, Signal log, Reports, Model performance (no Camera monitoring, no Demo Mode, no administration) |
| Sign in as OPERATOR | Adds Camera monitoring and Demo Mode; intersection pages show the manual override panel |
| Sign in as ADMIN | Adds Cameras, Green limits, Users, System health, Settings |
| Reload the page, then Sign out | Still signed in after reload; Sign out returns to the login page |

## Workflow 2 - Overview and city map (DM-01, DM-02)

| Step | Expected |
|---|---|
| Overview | 12 key indicators and charts fill in; hover shows values; staff see three camera previews with overlays |
| City map, Area = Gulberg | Map zooms to Gulberg; camera icons and NS / EW signal chips appear |
| Click Liberty Chowk | Side panel: signals, vehicles by type, lane densities, camera preview (staff) |
| Layer control | Cameras, signal phases, incidents and emergency routes switch on and off |

## Workflow 3 - Camera monitoring and AI overlay (VD-01..VD-04)

| Step | Expected |
|---|---|
| Camera monitoring (OPERATOR) | Grid of demo feeds (South Asian junction clips, "Demo feed"); layouts 1 / 4 / 9; search "Kalma"; area and status filters |
| Open a camera | Clip plays at 0.6x; boxes with class, confidence and track id follow the vehicles; dashed counting line |
| Pause, zoom, snapshot, fullscreen, eye button | Each works; snapshot downloads a PNG with the overlay; eye hides / shows the overlay |
| Analytics panel | Vehicles in frame, unique vehicles by class and crossings change with playback; inference time labelled as measured offline |
| Dhaka rickshaw feed | A CNG auto-rickshaw is reported as "police vehicle": dashed "?" box until it meets the Settings rule, then "Emergency vehicle in frame" (documented model false positive) |

## Workflow 4 - Signals and manual override (SC-01..SC-04, DM-03)

| Step | Expected |
|---|---|
| City map > Liberty Chowk > Open detail view | Animated signal heads, countdown, mode, recommended vs current green, optimisation history, SUMO comparison |
| As OPERATOR: Override NS, 1 minute, reason > Override > Cancel | Nothing is sent |
| Override again > Confirm | Within about 10 s NS turns green (after 3 s yellow + 2 s all-red), mode "Manual override"; yellow bar in the history; signal log entry with source MANUAL and your name |
| Release now (or wait) | Adaptive control resumes; the release is logged |
| As ADMIN: Green limits | Change min / max green, Save; used from the next cycle |

## Workflow 5 - Emergency priority (EV-01..EV-03)

| Step | Expected |
|---|---|
| Demo Mode > Akbar Chowk > Emergency vehicle | Red ambulance banner on every page |
| Choose route > INT-001, INT-002, INT-003 > Confirm route and start corridor | Corridor ACTIVE: blue route on the map, junctions on "Emergency corridor" green |
| Wait about 45 s | Corridor RELEASED; junctions return to adaptive control |
| Trigger another emergency > Reject (false detection) | Banner disappears; the event is recorded as rejected |

## Workflow 6 - Incidents (AD-01, AD-02)

| Step | Expected |
|---|---|
| Demo Mode > Liberty Chowk > Road blockage (also accident, wrong-way, camera failure) | Incident appears live on Alerts; blockage marker on the map |
| Click the incident | Detail, description, camera view, evidence, history |
| Add a note > Acknowledge > Resolve | Leaves the open list; a second browser sees the change at once; history shows who and when |
| Camera failure | The camera goes offline and the junction turns grey for 5 minutes, with a data-quality alert |

## Workflow 7 - Reports (HR-01, HR-02, HR-03, AD-03)

| Step | Expected |
|---|---|
| Reports > Last 7 days | Hourly chart with tooltips; Export PNG and Export CSV download |
| Last 90 days | Daily trend, weekday pattern, peak hours, incident counts, share of demo data |
| Yesterday, Custom range | Ranges apply |
| Heat map | 7 x 24 grid with tooltips; Table view |
| As REPORTER: Export report > Daily, PDF > Download | PDF with summary, chart, table and a line stating that it includes simulated demo data; repeat with CSV |
| Export report > Hourly traffic for 60 days | Error "choose at most 31 days for this report" |
| As OPERATOR | No Export report panel |
| Anomaly history > Search > Export CSV | CSV contains the same rows |

## Workflow 8 - Model performance and administration

| Step | Expected |
|---|---|
| Model performance, switch 11S / 11L | Per-class precision / recall / F1 / AP50, confusion matrix, speed table; mAP50-95 "Not measured" |
| Users (ADMIN) | Create a user (form validation), change a role, disable; own account cannot be disabled |
| Settings | Invalid threshold rejected; a valid one saves and is logged |
| System health | Services green, camera heartbeats, data freshness; activity log lists the override, route and incident actions from the workflows above |
| Demo Mode > Stop | Status STOPPED; junctions turn grey after 90 s |

## Running the worker on Google Colab

1. Open https://colab.research.google.com/github/wajeehrehman03/Traffic-Optimization-system/blob/main/worker/colab/tos_worker_colab.ipynb
2. *Runtime > Change runtime type > T4 GPU*.
3. Key icon (Secrets) > add `WORKER_TOKEN` with the worker token, switch on Notebook access.
4. *Runtime > Run all*. The last cell runs the worker for 30 minutes; the dashboard (INT-001) updates while it runs.
