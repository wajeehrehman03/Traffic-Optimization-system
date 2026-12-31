# User manual - Traffic Optimization System

The dashboard runs in Chrome, Edge or Firefox (desktop, 1366x768 or larger). Ask an administrator for an account.
Installation and deployment are covered in `docs/setup.md` (local development), `docs/deployment.md` (current
production) and `docs/aws-deployment.md` (AWS).

## Roles

| Role | Can do |
|---|---|
| REPORTER | View the map, intersections, alerts, signal log and reports; export reports |
| OPERATOR | Everything a reporter sees except exports, plus camera views, manual signal override, emergency route confirmation, acknowledging and resolving alerts |
| ADMIN | Everything, plus users, cameras, green-time limits and system settings |

## Signing in

1. Open the dashboard and enter your email and password, then click **Sign in**.
2. **Forgot password?** sends a reset email.
3. Click **Sign out** (top right) when you finish. Sessions survive a page reload.

If the page shows *"Still connecting to the sign-in service"*, the network to Google's sign-in service is slow.
Check the connection and click **Retry**.

## City map (home page)

- Every intersection appears as a circle on the map and in the list on the right, coloured by congestion:
  **green** free flow (< 40% density), **amber** moderate, **red** congested (> 70%), **grey** no recent data
  (nothing received for 90 s).
- **Area** filters the list and zooms the map to Johar Town, Gulberg, Model Town or DHA.
- Click an intersection to see vehicles by type and per-lane density, then **Open detail view**.
- Items marked **Demo** come from the demonstration data feed, not from a camera.

## Intersection detail

- **Live feed:** lane densities, queues and vehicle classes, updated live.
- **Signal state:** the current green phase (NS or EW), how it was chosen (adaptive, manual or emergency) and the
  remaining seconds.
- **Camera view** (operator, admin): click **Live view** to see the annotated camera image, with boxes and labels
  drawn by the detector. Demonstration cameras have a **Camera view** button that plays a **Demo video**, a stock
  clip and not a live feed.
- **Manual override** (operator, admin):
  1. Choose the phase.
  2. Choose a duration.
  3. Enter a reason.
  4. Click **Override**, then **Confirm**.

  The junction first ends the current green with a 3 s yellow and 2 s all-red, then holds your phase. **Release
  now** hands control back to the adaptive controller early. Every change is written to the signal log with your
  name.

## Alerts

**Emergency vehicles** (a red banner on every page):
1. When an ambulance, fire engine or police vehicle is confirmed, the banner shows the vehicle, location and status.
   If no route is chosen within 20 s, a reminder appears.
2. Operators click **Choose route**. Then either pick a predefined corridor or build the route junction by junction.
   Only linked junctions can be added; **Undo** removes the last one.
3. **Confirm route and start corridor**: the junctions turn green one after another as the vehicle approaches, and
   are released after it passes, or after 90 s at the latest.
4. **Reject (false detection)** dismisses a wrong detection. **Cancel corridor** stops an active corridor.

**Traffic alerts** (congestion, breakdown, suspected accident, camera/data problem):
- The list updates live for everyone. Operators click **Acknowledge** to show they are handling an alert, then
  **Resolve** when it is cleared. Who did what, and when, is stored.

## Signal log

All phase changes with time, intersection, old and new phase, green time, source (adaptive, manual, emergency,
fixed fallback) and reason. Filter by intersection and source; the latest 50 changes are shown (records are kept
for one year).

## Reports

- **Hourly traffic report:** choose the intersection and a range (24 h, 7 or 30 days). Hover over a bar for its
  value. **Export PNG** saves the chart; **Export CSV** saves the numbers.
- **Peak-hour heat map:** mean vehicles per hour for each weekday (rows Mon-Sun, columns 00-23). Hover over a cell
  for the value. **Table view** shows the same numbers as a table.
- **Export report** (reporter, admin):
  1. Choose the report type (hourly, daily, weekly, monthly, anomaly or emergency).
  2. Choose the intersection, the From/To dates and PDF or CSV.
  3. Click **Download**.

  Each type has a maximum range (shown in the list), and each user can make 20 exports per hour.
- **Anomaly history:**
  1. Filter by intersection, type and dates, then click **Search**.
  2. Click **Load more** for older alerts.
  3. **Export CSV** saves exactly the rows found.

## Administration (admin)

- **Users:**
  - Create a user with a temporary password (at least 8 characters) and a role.
  - Change roles: the user must sign in again.
  - **Sign out everywhere** ends all of a user's sessions. **Disable** blocks the account.
  - You cannot change or disable your own account.
- **Cameras:** register a camera with its intersection, approach and RTSP address. User name and password in the
  address are removed and stay on the camera-site computer. Status shows PENDING until the worker reports the
  camera as ACTIVE.
- **Green limits:** minimum and maximum green time per intersection, used by the adaptive controller.
- **Settings:** the confidence threshold and the number of consecutive frames needed to confirm an emergency vehicle.

## Troubleshooting

| Symptom | Meaning / action |
|---|---|
| Intersections grey ("No recent data") | No data for 90 s: the camera worker or demo feed is not running |
| "Still connecting to the sign-in service" | Network problem reaching Google sign-in; click Retry |
| "You do not have access to this page" | Your role does not include this page |
| "choose at most N days for this report" | Shorten the date range for that report type |
| "limit of 20 reports per hour reached" | Wait and try again later |
| Data stops loading for everyone, error in console | The free Firebase quota for the day may be used up. It resets at 13:00 PKT. See `docs/demo-guide.md` |
