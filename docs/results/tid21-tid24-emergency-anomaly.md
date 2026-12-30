# TID21-TID24: emergency corridor, emergency alerts, anomaly detection, alert centre (measured 30 Dec 2026)

| TID | Story | Result | Verdict |
|---|---|---|---|
| TID21 | EV-01 | Corridor in SUMO: first green 1.4 s mean / 4 s max after the command, emergency trip 15.6% shorter, 0 time-outs, full clearance everywhere (after fixing defect D-01). Detection precision / recall not measured | Partly executed |
| TID22 | EV-02 | 30 dashboard updates (10 events x detection, route confirmation, activation): mean 92-160 ms, max 730 ms | Pass (<= 1 s) |
| TID23 | AD-01 | 50 incidents in 10 x 2 h: all detected (recall 1.00); breakdown 17 s, dropout 20 s, surge 60 s median / 90 s max; precision 0.38 | Fail (congestion latency, precision) |
| TID24 | AD-02 | 10/10 transitions persisted with acknowledgedBy / resolvedBy and audit; other operator's listener max 147 ms; reload shows the 5 acknowledged alerts | Pass |

## TID21 (EV-01) - confirmed route -> corridor -> green, trip times

Steps 2-4 (route confirmation creates exactly one CORRIDOR command, delivered to the worker once; no command without a
confirmed route) are automated in `apps/api/test-integration/vd01-ingest.it.js` and `apps/api/test/emergency.test.js`.
Step 5 ran on the SUMO reference corridor with `python -m tos_worker.ev01_eval --trials 10`: one emergency vehicle along
all four junctions, alternating W->E and E->W, starting every 240 s; each trial run twice (with the corridor, and as an
ordinary vehicle under adaptive control). Raw data: `tid21-ev01-corridor.json`.

| Trial start (s) | Direction | Trip with corridor (s) | Trip without (s) | First green after command (s) |
|---|---|---|---|---|
| 300 | W->E | 134 | 160 | 1 |
| 540 | E->W | 135 | 149 | 1 |
| 780 | W->E | 137 | 153 | 1 |
| 1020 | E->W | 107 | 154 | 1 |
| 1260 | W->E | 115 | 147 | 4 |
| 1500 | E->W | 118 | 137 | 1 |
| 1740 | W->E | 134 | 157 | 1 |
| 1980 | E->W | 140 | 150 | 2 |
| 2220 | W->E | 111 | 128 | 1 |
| 2460 | E->W | 111 | 136 | 1 |
| **Mean** | | **124.2** | **147.1** | **1.4** |

Later junctions turn green as the vehicle comes within 450 m (9-13 s, 30-47 s and 52-71 s after the command).
No junction reached the 90 s hold limit.

**Defect D-01 (found and fixed):** the first run showed only 2 s of yellow when a corridor ended a conflicting green.
`JunctionClock.start_hold` switched to yellow before that second's `tick()`, which then counted the second
immediately. Manual overrides (DM-03) had the same problem. Fix: `start_hold` only records the hold, and `tick()`
starts the yellow, so it lasts the full 3 s followed by 2 s all-red. Regression tests are in `test_signals.py` and
`test_override.py`. After the fix, the per-second stage history of all four junctions in all 10 trials kept the full
clearance.

**Not executed:** detection precision and recall on >= 200 labelled emergency-vehicle instances. No labelled
emergency clips are available, and labelling our own footage as ground truth would not be independent. The deployed
yoloe-11s model never detected "ambulance" in the aerial demo clips (see EV-01 PR #26).

## TID22 (EV-02) - emergency alerts on the dashboard

`apps/api/test-integration/ev02-tid22.it.js` (Firebase emulators, real API and rules). A REPORTER dashboard runs the
PID2/PID5 listener (open events, newest first). For 10 events the time was measured from the API call to the listener
showing the change:

| Change | Mean | Max |
|---|---|---|
| Worker reports a confirmed emergency (PENDING_ROUTE) | 124 ms | 730 ms (first, cold) |
| Operator confirms the route (ROUTE_CONFIRMED with route) | 160 ms | 355 ms |
| Worker reports the corridor ACTIVE | 92 ms | 110 ms |

Location, label, route and activation time are present in every update. Measured on one laptop. Production adds the
internet path.

## TID23 (AD-01) - anomaly detection and latency per rule

`python -m tos_worker.anomaly_sim evaluate --demands 0.5 0.8 --seeds 1-5 --duration 7200` ran 10 runs of 2 hours
(after a 10-minute warm-up) on the 16-lane corridor with the calibrated detector (z 4.0, one-vehicle MAD floor).
Each run had 5 incidents at different junctions: 2 breakdowns (240 s), 2 surges (300 s) and 1 camera dropout (60 s),
50 in total. An alert matches an incident if it has the same junction, the same lane (except dropouts) and an expected
type, and falls between onset and 130 s after the end. Every other alert counts as false. Raw data:
`tid23-anomaly-evaluation.json`.

| Incident | Injected | Detected | Primary rule | Primary latency median / max | Primary <= 30 s |
|---|---|---|---|---|---|
| Breakdown | 20 | 20 | stationary_vehicle | 17 / 18 s | 20/20 |
| Surge (congestion) | 20 | 20 | robust_z | 60 / 90 s | **0/20** |
| Camera dropout | 10 | 10 | no_frames | 20 / 20 s | 10/10 |

Secondary corroboration: 9 of the 20 breakdowns also raised `robust_z` congestion on that lane, after 320 s median
(as the queue behind the stopped vehicle grew).

| Measure | Value |
|---|---|
| Recall (incidents detected) | 50/50 = 1.00 |
| Precision (matched alerts / all alerts) | 59 / 157 = 0.38 |
| F1 | 0.55 |
| False alerts per lane-hour (FPR proxy) | 98 / 320 = 0.31 (97 robust_z, 1 queue_growth) |
| Dropouts reported as congestion | 0 |

Of the 98 unmatched alerts, 54 came while no incident was running: 0.23 per lane-hour, close to the 0.19 found in
calibration. The other 44 came during an incident, on other lanes of the same junction (15) or at other junctions
(29). These are probably knock-on effects, such as queues spilling back and surge traffic reaching the next
junction. They are still counted as false.

**Verdict - Fail.** The 30 s target is met for breakdown and data quality but not for congestion. The z-score rule
needs two windows above a threshold that calibration had to raise to keep false alarms down, so gradual surges are
found after 40-90 s. Precision is low. Options for Phase 8: corroborate with queue length before raising, add a
faster rule on queue growth rate, or accept a 90 s congestion target and record it as a deviation.

## TID24 (AD-02) - acknowledge and resolve

`apps/api/test-integration/ad02-tid24.it.js`: the worker ingest creates 10 ACTIVE alerts. Operator A acknowledges 5
and resolves 5 (with a note) through the API, while operator B's alert-centre listener records each change.

- 10/10 transitions stored, with `acknowledgedBy` / `acknowledgedAt` or `resolvedBy` / `resolvedAt` = operator A. The
  resolve note was stored too. There are 10 audit entries (5 ANOMALY_ACKNOWLEDGED, 5 ANOMALY_RESOLVED).
- Operator B's listener saw every change: mean 94 ms, max 147 ms.
- Reload (a fresh query as REPORTER) shows exactly the 5 acknowledged alerts. Acknowledging again returns 409, and a
  REPORTER resolve returns 403.
