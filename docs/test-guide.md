# Testing the deployed system

Dashboard: **https://main.d2l5uhpki316tz.amplifyapp.com** (Chrome, Edge or Firefox). API health: https://vci5btcqyvw7idvegkqpuk7jza0kcndy.lambda-url.ap-southeast-2.on.aws/api/health

Test accounts exist for each role (ADMIN, OPERATOR, REPORTER). Their passwords are kept outside the repository
and are given to testers directly; never commit or post them.

Live traffic data appears only while an inference worker is running: either the laptop
(`worker/scripts/run-local.ps1`) or the Colab notebook (`worker/colab/tos_worker_colab.ipynb`, see below). Both feed
intersection **INT-001** with the demo clip and drive its simulated SUMO signals. INT-001 also has 28 days of
synthetic history (`seed-history`) for the reports.

## Workflow 1 - Sign-in and roles (DM-04)

| Step | Expected |
|---|---|
| Open the dashboard, sign in as REPORTER | City map opens; menu shows City map, Alerts, Signal log, Reports only |
| Sign out, sign in as OPERATOR | Same menu; intersection pages show the manual override panel |
| Sign out, sign in as ADMIN | Extra menu items: Cameras, Green limits, Settings |
| Sign in with a wrong password | "Invalid credentials", no access |

## Workflow 2 - Live map and intersection (DM-01, DM-02, VD-04) - worker running

| Step | Expected |
|---|---|
| City map | 6 intersections in Johar Town coloured green / amber / red by density; INT-001 updates every few seconds |
| Click INT-001 | Lane densities, vehicle counts by class, current signal phase and remaining time |
| As OPERATOR / ADMIN, open the camera preview | Annotated frames from the demo clip (refresh about every 2 s) |

## Workflow 3 - Signal control and manual override (SC-01..SC-04, DM-03) - worker running

| Step | Expected |
|---|---|
| Signal log | Phase changes of INT-001 with source ADAPTIVE, green time and reason |
| As OPERATOR on INT-001: Override, choose a phase and duration (e.g. EW, 60 s), confirm | Within a few seconds the phase changes after 3 s yellow + 2 s all-red; log entry with source MANUAL and your name |
| Release now (or wait for the timer) | Adaptive control resumes; log shows the release |
| As ADMIN: Green limits | Change min / max green for an intersection, Save; used from the next cycle |

## Workflow 4 - Alerts (EV-01, EV-02, AD-01, AD-02)

| Step | Expected |
|---|---|
| Alerts page | Two sections: Emergency vehicles and Traffic alerts (open alerts, live) |
| When a traffic alert appears (congestion, breakdown, camera/data problem) | As OPERATOR: Acknowledge, then Resolve; a second browser signed in as another user sees the change immediately |
| Emergency vehicles | Appear only when the detector confirms an ambulance / fire engine / police vehicle over 3 frames. The pretrained small model rarely recognises them in the demo clip, so this section may stay empty (documented limitation, TID21) |

## Workflow 5 - Reports (HR-01, HR-02, HR-03, AD-03)

| Step | Expected |
|---|---|
| Reports > Hourly traffic report, INT-001, Last 7 days | Hourly chart, totals per class, busiest hour; Export PNG / CSV download |
| Peak-hour heat map, INT-001, Last 4 weeks | 7 x 24 grid (Mon-Sun x 00-23), busiest hour shown, hover a cell for its value, Table view below |
| As ADMIN or REPORTER: Export report, Daily traffic, INT-001, last 30 days, PDF > Download | PDF with title, range, summary, bar chart and a table of 30 days; repeat with CSV |
| Try Hourly traffic for 60 days | Error "choose at most 31 days for this report" |
| As OPERATOR | The Export report panel is not shown (exports are for ADMIN and REPORTER) |
| Anomaly history: All intersections, last 7 days, Search | Past alerts with status and resolved time; Export CSV contains the same rows |

## Workflow 6 - Administration (VD-01, EV-03)

| Step | Expected |
|---|---|
| As ADMIN: Cameras | CAM-001-N listed with status ACTIVE while the worker runs; Register camera form (RTSP host only, credentials stay on the worker) |
| Settings | Change the emergency confidence threshold (e.g. 0.50 -> 0.60), Save; change is applied and audited |

## Running the worker on Google Colab

1. Open https://colab.research.google.com/github/wajeehrehman03/Traffic-Optimization-system/blob/main/worker/colab/tos_worker_colab.ipynb
2. *Runtime > Change runtime type > T4 GPU*.
3. Key icon (Secrets) > add `WORKER_TOKEN` with the worker token, switch on Notebook access.
4. *Runtime > Run all*. The last cell runs the worker for 30 minutes; the dashboard (INT-001) updates while it runs.
