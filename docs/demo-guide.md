# Demo guide

A complete demonstration needs no physical cameras: Demo Mode simulates traffic for all 20 junctions through the
real ingest pipeline, the camera pages play licensed clips with the model's real detections, and 90 days of
labelled history fill the reports. Everything simulated is labelled (header "Demo Mode", "Demo feed" on cameras,
"DEMO" badges on events, data-source lines in exports).

Dashboard: https://main.d2l5uhpki316tz.amplifyapp.com · test accounts: `~/tos-secrets/test-accounts-aws.txt`
(ADMIN, OPERATOR, REPORTER - never shown on screen or committed).

## Before the demo (10 minutes)

1. Sign in as ADMIN, open **Demo Mode**, choose **Peak hour**, duration **120 minutes**, **Start**. The header
   shows "Demo Mode - simulated traffic"; the map colours every junction within a minute.
2. Optional - live detection on INT-001 with the laptop worker: `worker/scripts/run-local.ps1` (see setup).
3. Open a second browser window signed in as OPERATOR (for the emergency and override steps).
4. History is already seeded; check with `node apps/api/scripts/demo-data.js status` (AWS credentials needed).

## Demo script (about 15 minutes)

| # | Step | Where | What to point out |
|---|---|---|---|
| 1 | Sign in (wrong password first, then the right one) | Login | Cognito sign-in, role from the server |
| 2 | Network overview | Overview | KPIs and charts from stored data; estimates labelled; model mAP50 measured (TID6) |
| 3 | Camera feeds | Camera monitoring | Grid of 20 cameras, search, area and status filters |
| 4 | One camera | Camera monitoring > a tile | Video, play/pause, zoom, snapshot, fullscreen |
| 5 | AI overlay | same | Real YOLOE-11L boxes per frame, class colours, track ids, counting line; toggle the overlay |
| 6 | Live counts | same, analytics panel | Counts follow playback; measured inference time (not accuracy) |
| 7 | Model performance | Model performance | Precision / recall / F1 / AP50 / confusion matrix on human-labelled data; mAP50-95 not measured |
| 8 | Congestion map | City map | Four-level colours, area filter, zoom in for cameras and signal phases |
| 9 | Adaptive signals | City map > Liberty Chowk > Open detail view | Animated heads, countdown, recommended vs current green, controller decision, history, SUMO comparison |
| 10 | Manual override | Intersection page (OPERATOR) | Override NS for 1 minute; the engine executes it; history shows a yellow (manual) bar |
| 11 | Emergency detection | Camera monitoring > **CAM-007-N Liberty Chowk** (tag "Emergency vehicle"), Demo Mode running | The fire engine appears about 16 s into playback: a dashed "?" box until the EV-03 rule is met, then a solid red box and "Emergency vehicle in frame" with the model's own class and confidence (real YOLOE output, "fire engine" up to 88 %). Press **Raise emergency alert**: the banner appears on every page |
| 12 | Emergency priority | Banner > Choose route > Liberty Chowk > next linked junctions > Confirm | Corridor goes ACTIVE (blue route on the map, EMERGENCY greens), released after 45 s; Alerts > Emergency history lists the completed event |
| 13 | Anomaly | Demo Mode > Road blockage at Liberty Chowk | Alert appears live; map shows the blockage marker |
| 14 | Incident handling | Alerts > the incident | Detail, description, camera view, acknowledge with a note, resolve; history timeline |
| 15 | History | Reports > Last 90 days | Daily trend, weekday pattern, peak hours, incident counts, demo share |
| 16 | Reports | Reports > Export report (PDF) | PDF states that it includes simulated demo data |
| 17 | System health | System health (ADMIN) | Service status, camera heartbeats, data freshness, activity log of the steps above |
| 18 | Roles | Sign in as REPORTER | No admin pages, no override, no camera feeds; reports still available |
| 19 | Deployment | AWS Amplify console | Branch main, backend + hosting pipeline |
| 20 | Project work | GitHub (PRs by each member) and Jira (KAN board) | Work split by story owner; every PR reviewed |

### Emergency cameras and fallback

| Camera | Clip | What the model does |
|---|---|---|
| CAM-007-N Liberty Chowk | FDNY fire engine, New York (Pexels 3759216) | "fire engine" confirmed on 2 tracks (72-88 %) - main demo camera |
| CAM-012-N Model Town Mor | fire engines towards a fixed camera (Pexels 31806613) | "fire engine" confirmed on 8 tracks (62-79 %), from the first seconds |
| CAM-017-N | ambulance in Manila traffic, filmed from a following car (Pexels 35684315) | detected as an emergency vehicle but labelled "police vehicle" (ambulance class only 9 boxes) |
| CAM-020-N | ambulance with lights at night (Pexels 7143207) | detected as an emergency vehicle but labelled "police vehicle" |

Pexels and Pixabay have no street-level South Asian emergency-vehicle footage, so these four clips are from other
countries (stated on the licence page). If the detection is missed during the demo, use **Demo Mode > Emergency vehicle
at Liberty Chowk**: the scripted event (labelled Demo) runs the same route, corridor and history steps.

Other cameras show one scenario each (tag on the camera tile): heavy traffic (Dhaka rickshaws, India crossroads),
normal traffic (Karachi, Kolkata, India) and night traffic (three Dhaka clips).

## After the demo

- Demo Mode stops by itself at the end time, or press **Stop** (or `demo-data.js reset` to also close open demo
  alerts and emergencies).
- Remove all demo data if ever needed: `node apps/api/scripts/demo-data.js remove --yes` (only labelled records).

## Cost

Demo Mode uses Lambda, AppSync and DynamoDB only while it runs - a few US cents per running hour - and cannot run
longer than 3 hours per start. Everything else stays within the AWS free tier at demonstration volume.
