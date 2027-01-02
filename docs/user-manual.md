# User manual - Traffic Optimization System

The dashboard is at https://main.d2l5uhpki316tz.amplifyapp.com. It is tested in Chrome on desktop (1366x768 or
larger). Ask an administrator for an account. Installation and deployment: `docs/setup.md` (local development) and
`docs/aws-deployment.md` (production on AWS).

## Roles

| Role | Can do |
|---|---|
| REPORTER | Overview, city map, intersections, alerts, signal log, reports and model performance; export reports |
| OPERATOR | Everything a reporter sees except exports, plus camera monitoring, manual signal override, emergency route confirmation, acknowledging and resolving alerts, and Demo Mode |
| ADMIN | Everything, plus cameras, green limits, users, system health and settings |

The sidebar only shows the pages your role can open.

## Signing in

1. Open the dashboard, enter your email and password, then click **Sign in**.
2. **Forgot password?** sends a password reset email.
3. Click **Sign out** (top right; an icon on phones) when you finish. Sessions survive a page reload.

**Notifications:** the bell in the header shows how many alerts and emergency events you have not seen yet. Click
it for the latest 30 (newest first, with severity and junction). Opening one takes you to the Alerts page and marks
it read; **Mark all as read** clears the count. Read state is remembered per user in this browser.

If the page shows *"Still connecting to the sign-in service"*, check the network and click **Retry**.

## Simulated data

When Demo Mode is running, the header shows **Demo Mode - simulated traffic**. Simulated items are always labelled:
**Demo feed** on cameras, **Demo** badges on alerts, emergencies and signal changes, and a data-source line in
exported reports. The 90-day history in the reports is also simulated (labelled demo history).

## Overview (home page)

- **Key indicators:** active cameras and intersections, vehicles in the last 24 h, traffic volume, average waiting
  time and congestion, active emergencies, open incidents, share of adaptive signal control, the detection model's
  measured mAP50, data availability and resolved anomalies. Values marked as estimates are derived, not measured.
- Charts: traffic volume per hour (last 24 h), current congestion at the 12 busiest junctions, emergency response
  and alerts of the last 7 days. Hover for values.
- Operators and admins also see three live camera previews with the AI overlay.

## City map

- Every intersection is a circle coloured by congestion: **green** normal (< 40 % density), **yellow** moderate,
  **orange** heavy, **red** severe (>= 85 %), **grey** no recent data (nothing received for 90 s).
- **Area** filters the list and zooms the map to Johar Town, Gulberg, Model Town or DHA. Zoom in to see cameras and
  the signal phase (NS / EW) of each junction.
- The layer control switches cameras, signal phases, incidents (including road blockages) and emergency routes
  (shown in blue while a corridor runs).
- Click an intersection for vehicles by type, lane densities and (staff) a camera preview, then **Open detail view**.

## Camera monitoring (operator, admin)

- The grid shows 1, 4 or 9 cameras per page. Search by camera or junction name and filter by area and status.
- Click a camera for the single view:
  - **Play / pause**, **zoom**, **snapshot** (saves the image with the overlay as PNG) and **fullscreen**.
  - The eye button turns the AI overlay on or off. Boxes show class, confidence and track number; colours: car blue,
    motorcycle yellow, bus purple, truck orange, emergency red, other green. The dashed line is the counting line.
  - An emergency-class box is only highlighted (solid red, "Emergency vehicle in frame") once the emergency rule from
    Settings is met; before that it is drawn dashed with a "?".
- A camera that reports a failure shows **Offline** and "No signal" instead of its video, until it reconnects (in
  Demo Mode the camera failure scenario lasts 5 minutes, and stopping or resetting Demo Mode brings cameras back). A
  clip that cannot be loaded shows "Video unavailable" with **Retry**.
- Demo feeds play licensed clips of South Asian junctions at 0.6x speed with the detector's real output for each
  frame, computed offline. They are not live video from the junction they are assigned to.
- The analytics panel follows playback: vehicles in frame, unique vehicles so far by class, counting-line
  crossings, mean confidence and the inference time measured when the clip was processed. Confidence is the model's
  score, not accuracy (see Model performance).

## Intersection detail

- **Signals:** animated signal heads for NS and EW, the remaining seconds, the current mode (adaptive, manual,
  emergency) and the controller's recommended green compared with the current green (Algorithm 6).
- **Optimisation history:** recent green times coloured by source, and the measured SUMO comparison with fixed-time
  control.
- **Live data:** lane densities, queues and vehicle classes, updated live; the camera view for staff.
- **Manual override** (operator, admin):
  1. Choose the phase and a duration, and enter a reason.
  2. Click **Override**, then **Confirm** (or **Cancel** to send nothing).

  The junction first ends the current green with a 3 s yellow and 2 s all-red, then holds your phase. **Release
  now** hands control back to the adaptive controller early. Every change is written to the signal log with your
  name.

## Alerts

**Emergency vehicles** (a red banner on every page):
1. When an ambulance, fire engine or police vehicle is confirmed, the banner shows the vehicle, location and status.
   If no route is chosen within 20 s, a reminder appears.
2. Operators click **Choose route**, then pick a predefined corridor or build the route junction by junction. Only
   linked junctions can be added; **Undo** removes the last one.
3. **Confirm route and start corridor:** the junctions on the route turn green one after another and are released
   after the vehicle passes (in Demo Mode after 45 s).
4. **Reject (false detection)** dismisses a wrong detection. **Cancel corridor** stops an active corridor.
5. **Emergency history** lists the latest closed events: completed corridors, rejected detections (with the reason)
   and cancelled corridors, with the time to the route decision and how long the corridor ran.

**Incidents** (congestion, accident, breakdown, stationary vehicle, road blockage, wrong-way driving, sudden drop,
camera or data problem):
- The list updates live. Search and filter by type, severity and status.
- Click an incident for the details, the camera view, the evidence and the history.
- Operators add a note and click **Acknowledge** to show they are handling it, then **Resolve** when it is cleared.
  Who did what, and when, is stored.

## Signal log

All phase changes with time, intersection, old and new phase, green time, source (adaptive, manual, emergency,
fixed fallback) and reason. Filter by intersection and source.

## Reports

- **Range:** Today, Yesterday, Last 7 / 30 / 90 days or a custom range. Ranges up to 7 days show hourly data;
  longer ranges switch to daily analytics (daily trend, weekday pattern, peak hours, incident counts and the share of
  simulated data).
- **Hourly traffic report:** hover over a bar for its value. **Export PNG** saves the chart; **Export CSV** saves
  the numbers.
- **Peak-hour heat map:** mean vehicles per hour for each weekday (rows Mon-Sun, columns 00-23). Hover over a cell
  for the value; **Table view** shows the same numbers as a table.
- **Export report** (reporter, admin):
  1. Choose the report type (hourly, daily, weekly, monthly, anomaly or emergency).
  2. Choose the intersection, the dates and PDF or CSV, then click **Download**.

  Each type has a maximum range, and each user can make 20 exports per hour. Files that include simulated data say
  so.
- **Anomaly history:** filter by junction, any of the eight incident types and dates, **Search**, **Load more** for older alerts, **Export CSV** for exactly the rows found.

## Model performance

Measured validation of the detector on 2,050 human-labelled COCO images (TID6 / TID8): precision, recall, F1 and
AP50 per class, the confusion matrix and the speed table, for the deployed YOLOE-11S and the larger YOLOE-11L. These
are the only accuracy figures in the system; mAP50-95 was not measured and is shown as such.

## Demo Mode (operator, admin)

1. Choose a traffic profile (**Normal**, **Peak hour**, **Heavy congestion**) and a duration (15-180 minutes), then
   **Start**. Every junction receives simulated traffic through the same processing path as a camera worker, and
   signals run under the adaptive controller.
2. Scenario buttons trigger, at the chosen junction: emergency vehicle, accident, camera failure, congestion surge,
   stationary vehicle, road blockage, wrong-way driving or sudden traffic drop (most last 5 minutes).
3. **Stop** ends Demo Mode; it also stops by itself at the end time. Reporters see the status but cannot control it.

## Administration (admin)

- **Cameras:** register a camera with its intersection, approach and RTSP address. User name and password in the
  address are removed and stay on the camera-site computer. Status shows PENDING until the worker reports the
  camera as ACTIVE.
- **Green limits:** minimum and maximum green time per intersection, used by the adaptive controller.
- **Users:** create a user with a temporary password and a role; change roles (the user must sign in again);
  **Sign out everywhere** ends all sessions; **Disable** blocks the account. You cannot change or disable your own
  account.
- **System health:** status of the API, data service and scheduled jobs, camera heartbeats, data freshness per
  junction and the activity log (who did what: overrides, routes, alerts, settings, users).
- **Settings:** the confidence threshold and the number of consecutive frames needed to confirm an emergency
  vehicle (used by the worker and by the camera overlay).

## Troubleshooting

| Symptom | Meaning / action |
|---|---|
| Intersections grey ("No recent data") | No data for 90 s: no camera worker is running and Demo Mode is off |
| "Still connecting to the sign-in service" | Network problem reaching the sign-in service; click Retry |
| "You do not have access to this page" | Your role does not include this page |
| "choose at most N days for this report" | Shorten the date range for that report type |
| "limit of 20 reports per hour reached" | Wait and try again later |
| A camera tile stays black | The clip is still loading or the camera has no demo video; check Cameras (admin) |
