# SC-02 / TID14 and SC-04 / TID16: signal update delay and audit completeness (measured 30 Dec 2026)

## Setup

Nothing was mocked. The worker's TraCI signal service drove the SUMO reference junction (`sim/junction`, SUMO
1.29) in real time with a 5 s green (+3 s yellow, +2 s all-red) so that 50 phase changes fit in about 9 minutes. Each change went through the
worker uplink to the real Express API, which wrote `signalEvents` and `currentTrafficState.signal` in the Firestore
emulator. A Firestore listener recorded when each change arrived. Delay = arrival time minus the moment the worker
emitted the change (same machine, same clock).

## Results

| Measure | Value | Target |
|---|---|---|
| Phase changes emitted by the signal service | 50 | 50 (TID14) |
| `signalEvents` documents stored | 50 (100%) | 100% of changes (TID16) |
| Delay, emit to listener: mean / p95 / max | 57 / 82 / 116 ms | <= 1 s for every change (TID14) |
| Changes slower than 1 s | 0 | 0 |

The CI suite repeats the API-to-listener part for 50 changes on every pull request
(`apps/api/test-integration/sc-tid13-tid14-tid16.it.js`).

## Notes

- Measured on one laptop with the emulator. On the deployed system the path also crosses the internet (worker to
  Vercel, Vercel to Firestore, Firestore to the browser), which adds roughly one to a few hundred milliseconds.
- TID16 also needs manual and emergency changes. Those are not produced yet (DM-03 override and EV-01 corridor come
  in Phases 5 and 6); the CI test covers them with synthetic events of those sources (45 records, 30/10/5).
