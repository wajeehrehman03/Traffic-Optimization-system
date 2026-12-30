# AD-01 / S5-8: anomaly threshold calibration (measured 30 Dec 2026)

## Setup

The SUMO reference corridor (4 signalised junctions, 16 approach lanes, adaptive controller) was run without incidents
at demand 0.5, 0.65 and 0.8 with seeds 1-5: 15 runs of 1 hour after a 10-minute warm-up, 240 lane-hours in total.
Every second each lane's density in the 60 m detection zone (capacity 8 vehicles) and whether it had green were
recorded, then replayed through `AnomalyDetector` for every combination of threshold z, MAD floor and baseline mode.
Because no incident was injected, every `robust_z` CONGESTION alert counts as a false alarm.

    python -m tos_worker.anomaly_sim calibrate --demands 0.5 0.65 0.8 --seeds 1-5 --out calibration.json

Raw results: `ad01-calibration.json`.

## False CONGESTION alerts per lane-hour

Single baseline per lane:

| MAD floor | z 2.5 | z 3.0 | z 3.5 | z 4.0 | z 4.5 | z 5.0 |
|---|---|---|---|---|---|---|
| 0.02 | 2.200 | 2.629 | 2.737 | 2.767 | 2.562 | 2.450 |
| 0.0625 (half a vehicle) | 2.642 | 2.538 | 2.054 | 1.692 | 1.304 | 0.946 |
| 0.125 (one vehicle) | 1.296 | 0.821 | 0.425 | **0.188** | 0.029 | 0.000 |

Phase-aware (separate baselines for mostly-green and mostly-red windows):

| MAD floor | z 2.5 | z 3.0 | z 3.5 | z 4.0 | z 4.5 | z 5.0 |
|---|---|---|---|---|---|---|
| 0.02 | 2.625 | 3.079 | 3.250 | 3.271 | 3.029 | 2.925 |
| 0.0625 | 2.717 | 2.671 | 2.112 | 1.683 | 1.288 | 0.933 |
| 0.125 | 1.342 | 0.825 | 0.433 | 0.196 | 0.037 | 0.000 |

The other rules (breakdown, queue growth, low speed) raised 0 alerts in the same 240 lane-hours.

## Detection of injected surges

One 2-hour corridor run with six surges on different approaches (extra vehicles, about one every 2 s), one-vehicle
floor:

| z | Surges detected | Latency per surge (s) | Other alerts |
|---|---|---|---|
| 3.5 | 6/6 | 60, 50, 50, 60, 70, 60 | 12 |
| **4.0** | 6/6 | 60, 60, 50, 60, 70, 60 | 7 |
| 4.5 | 6/6 | 60, 110, 100, 60, 70, 60 | 1 |
| 5.0 | 6/6 | 60, 110, 100, 60, 130, 110 | 0 |

With the half-vehicle floor all surges were found 10-20 s sooner (40-60 s) but with 40-74 other alerts.

## Decision

- **MAD floor = one vehicle in the zone (1 / lane capacity), set per lane.** This matters more than anything else: below
  it, one car more or less than usual already counts as several MADs.
- **Z_T = 4.0** (design value 3.5). It gives 0.19 false alerts per lane-hour, about 3 per hour across the 16-lane
  corridor, and still detects every surge within 70 s. z 4.5 is almost silent but needed up to 110 s.
- **Phase-aware baselines off by default.** They did not lower the false-alarm rate. The option stays available.

## Limitations

- Table 68's 30 s target holds for a sudden jump (CI test: 20 s), but these gradual surges took 50-70 s.
- With the floor at one vehicle, z > 4.0 needs density at least 4.0 x 0.125 / 0.6745 = 0.74 above the lane median
  (about 6 vehicles). A lane whose normal median is above 0.26 can therefore never trigger `robust_z`. On such busy
  lanes congestion is caught by the queue-growth and low-speed rules.
- Simulated traffic only. Camera densities are noisier (missed and double detections), so the threshold should be
  checked again on footage once real cameras are connected.
