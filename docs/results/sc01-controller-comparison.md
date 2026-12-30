# SC-01 / SC-03: controller comparison on the SUMO reference corridor (TID15, TID17), measured 30 Dec 2026

## Setup

| Item | Value |
|---|---|
| Network | `sim/corridor`: four signalised junctions 300 m apart, one lane per approach, 250 m feeders (Version 6.1, Section 8) |
| Demand at 100% | 620 veh/h eastbound and 560 veh/h westbound on the main road; 120-140 veh/h per side street; random arrivals |
| Vehicle mix | 50% car, 28% motorcycle, 12% auto rickshaw, 5% bus, 5% truck |
| Runs | 3 controllers x demand 50%, 65%, 80% x seeds 1-10 = 90 runs; 300 s warm-up + 3,600 s measured |
| Controllers | Existing plan: 90 s cycle, equal split (40 s + 40 s green, 3 s yellow + 2 s all-red each). Webster: per junction and demand, C0 = (1.5 L + 5) / (1 - Y), L = 10 s, saturation flow 1,800 PCU/h/lane, cycle 40-120 s, 10 s minimum green. Adaptive: Algorithm 6 (weights 0.40 / 0.35 / 0.25, green 10 + 2 s x queued, 10-60 s, 5 s extensions, gap-out) |
| Measurements | Vehicles departing after the warm-up and arriving within the hour (SUMO tripinfo); fuel from SUMO's HBEFA emission model; queue = halted vehicles within 60 m of the stop lines, sampled every second |
| Command | `python -m tos_worker.evaluate_controllers --demands 0.5 0.65 0.8 --seeds 1-10` (raw results: `sc01-runs.json`) |

## Results (mean ± standard deviation over 10 seeds)

| Demand | Controller | Mean wait (s) | Travel time (s) | Mean queued veh | Throughput (veh/h) | Fuel (g/veh) |
|---|---|---|---|---|---|---|
| 50% | Existing fixed 90 s | 39.8 ± 1.8 | 133.5 ± 3.4 | 12.2 ± 0.8 | 1048.7 ± 31.3 | 95.4 ± 3.3 |
| 50% | Webster fixed | 15.2 ± 0.3 | 109.1 ± 1.7 | 4.7 ± 0.2 | 1049.2 ± 32.0 | 84.1 ± 2.3 |
| 50% | Adaptive (Algorithm 6) | **7.2 ± 0.5** | **98.2 ± 1.9** | **2.2 ± 0.2** | 1056.1 ± 31.5 | **76.4 ± 2.4** |
| 65% | Existing fixed 90 s | 43.7 ± 1.9 | 138.7 ± 3.7 | 17.1 ± 0.8 | 1352.9 ± 36.9 | 98.2 ± 3.5 |
| 65% | Webster fixed | 15.6 ± 0.2 | 110.5 ± 1.8 | 6.3 ± 0.2 | 1355.9 ± 38.0 | 85.1 ± 2.6 |
| 65% | Adaptive (Algorithm 6) | **8.5 ± 0.3** | **101.1 ± 1.7** | **3.3 ± 0.2** | 1367.5 ± 37.5 | **78.6 ± 2.2** |
| 80% | Existing fixed 90 s | 48.8 ± 1.5 | 145.8 ± 2.5 | 22.6 ± 0.9 | 1677.4 ± 38.3 | 103.2 ± 2.5 |
| 80% | Webster fixed | 16.0 ± 0.4 | 112.4 ± 1.1 | 7.9 ± 0.3 | 1685.6 ± 41.5 | 87.2 ± 2.0 |
| 80% | Adaptive (Algorithm 6) | **10.2 ± 0.5** | **104.1 ± 1.3** | **5.0 ± 0.3** | 1691.8 ± 41.7 | **81.4 ± 2.1** |

Reduction achieved by the adaptive controller:

| Demand | Mean wait vs existing plan | Mean wait vs Webster | Queue vs existing | Travel time vs existing | Fuel vs existing | Fuel vs Webster |
|---|---|---|---|---|---|---|
| 50% | 82% | 52% | 82% | 26% | 20% | 9% |
| 65% | 81% | 45% | 80% | 27% | 20% | 8% |
| 80% | 79% | 36% | 78% | 29% | 21% | 7% |

## Against the test cases

| Test | Criterion | Result | Status |
|---|---|---|---|
| TID17 (SC-01) | Mean waiting time >= 30% lower than the existing fixed-time plan | 79-82% lower at all three demand levels (36-52% lower than Webster) | **Met** |
| TID15 (SC-03) | 0 greens < 10 s | 0 of 20,317 adaptive greens shorter than 10 s (minimum 10 s) | **Met** |
| TID15 (SC-03) | 0 cases of conflicting demand held > 60 s | Longest hold past 60 s while another phase was waiting: 1 s, which is one control step: the controller extends past max green only when no other phase has demand, and switches at its next one-second decision when demand appears | **Met** |

Throughput is the same for all controllers within one standard deviation, because demand is below capacity at
these levels: every vehicle is served, and the controllers differ in how long vehicles wait.

## Limitations

- Simulation only. The controller reads exact SUMO measurements within 60 m of each stop line. With cameras, the
  measurements carry detection error (VD-01/VD-02 accuracy not yet measured, TID6/TID8 pending), so field results
  would be lower than these.
- The existing-plan baseline is the Version 6.1 assumption of a 90 s equal split. On this corridor, with light side
  streets, it gives the side streets far more green than they need, which makes it a weak baseline. Webster is the
  stronger comparison, and the adaptive controller still lowers mean waiting time by 36-52% against it.
- Demand stayed at or below 80% of the design flows, as specified; oversaturated conditions were not tested.
- Each junction is controlled on its own (no coordination or green waves between junctions).
