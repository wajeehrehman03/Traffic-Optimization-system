# Demo guide

How to run the Traffic Optimization System demonstration. The demo combines the **real pipeline** on one
intersection with **labelled demo data** everywhere else, so every page has something to show.

| What | Source | Label on the dashboard |
|---|---|---|
| INT-001 Akbar Chowk live traffic, annotated camera view, signals of INT-001..004 (SUMO corridor) | Real inference worker on the laptop (YOLOE + ByteTrack + SUMO) | none (real) |
| Live traffic and signals of the other 19 intersections | `apps/api/scripts/demo-feed.js` through the real ingest API (`workerId: demo-feed`) | "Demo" badge |
| Camera views of the 19 demo intersections | Free stock clips (Mixkit licence) referenced by URL | "Demo video - stock footage, not a live camera feed" |
| Traffic alerts and the ambulance for the corridor demo | `apps/api/scripts/demo-scenario.js` (`workerId: demo-scenario`) | "Demo" badge |
| 2-4 weeks of history (reports, heat map, anomaly history) | `apps/api/scripts/seed-demo-history.js` (`source` / `workerId: demo-history`) | report data |

The demo city has 20 intersections in four Lahore areas (Johar Town, Gulberg, Model Town, DHA),
seeded by `apps/api/scripts/seed-intersections.js`.

## Video sources (free licences)

All demo clips are from [Mixkit](https://mixkit.co) under the Mixkit free licence (use in projects allowed, no
attribution required). They are streamed from Mixkit's CDN; no video files are stored in the repository.

| Clip | Mixkit page |
|---|---|
| 4401 Crowds of people cross a street junction (also the real worker's input) | https://mixkit.co/free-stock-video/crowds-of-people-cross-a-street-junction-4401/ |
| 57 View of an intersection in fast motion | https://mixkit.co/free-stock-video/view-of-an-intersection-in-fast-motion-57/ |
| 1755 City busy traffic intersection, time-lapse | https://mixkit.co/free-stock-video/city-busy-traffic-intersection-time-lapse-1755/ |
| 36261 Many cars speeding through an intersection | https://mixkit.co/free-stock-video/many-cars-speeding-through-an-intersection-36261/ |
| 35807 Roads of a city with many cars going fast | https://mixkit.co/free-stock-video/roads-of-a-city-with-many-cars-going-fast-35807/ |
| 100 One way traffic in the city | https://mixkit.co/free-stock-video/one-way-traffic-in-the-city-100/ |
| 2034 Aerial shot of a busy avenue in the city | https://mixkit.co/free-stock-video/aerial-shot-of-a-busy-avenue-in-the-city-2034/ |

## One-time preparation

```powershell
cd apps/api
$env:GOOGLE_APPLICATION_CREDENTIALS = "<path to the service-account JSON, outside the repo>"
node scripts/seed-intersections.js          # 20 intersections + 20 cameras (~40 writes)
node scripts/seed-demo-history.js           # ~8.8k writes, then builds daily aggregates via the cron route
```

## Before the demo (about 10 minutes before)

1. **Worker (real pipeline) with the SUMO corridor:**
   ```powershell
   .\worker\scripts\run-local.ps1 -Python <venv>\Scripts\python.exe -Source <tos-media>\mixkit-4401-720.mp4 `
     -Model <tos-models>\yoloe-11s-seg_openvino_model -Corridor
   ```
   Status page: http://localhost:7860/
2. **Demo feeder** for the other intersections (signals of INT-002..004 come from the corridor worker):
   ```powershell
   cd apps/api
   node scripts/demo-feed.js --minutes 90 --skip INT-001 --skip-signals INT-002,INT-003,INT-004
   ```
3. Open https://tos-web-chi.vercel.app (the AWS address after migration) and sign in. The map should show all
   20 intersections coloured within one minute.

## Demo script

| Min | Role | Show |
|---|---|---|
| 0-2 | REPORTER | Sign-in, role-based menu, city map with four areas; area filter (e.g. Gulberg) zooms the map |
| 2-5 | OPERATOR | Akbar Chowk detail: live lane densities, vehicle classes, signal countdown; camera view = real annotated YOLOE frames. Then a Gulberg intersection: demo video |
| 5-7 | OPERATOR | Manual override on INT-001 (EW, 60 s): 3 s yellow + 2 s all-red, then held; signal log shows MANUAL with your name; release |
| 7-10 | OPERATOR | Run `node scripts/demo-scenario.js anomalies`: three alerts appear live in the Alerts page; acknowledge and resolve one, a second browser updates instantly |
| 10-13 | OPERATOR | Run `node scripts/demo-scenario.js emergency`: ambulance banner on every page; choose the route INT-001 > INT-002 > INT-003 > INT-004 and confirm; corridor turns ACTIVE as the SUMO ambulance approaches each junction, then RELEASED |
| 13-16 | ADMIN / REPORTER | Reports: hourly chart, heat map (4 weeks), anomaly history + CSV, PDF report export |
| 16-18 | ADMIN | Users page (create user, change role), Cameras (20 cameras), Green limits, Settings |

## Free-tier budget (Firebase Spark: 20,000 writes per day)

| Activity | Writes |
|---|---|
| Demo feeder, 19 intersections | ~7,000 per hour |
| Real worker (INT-001 + corridor signals) | ~600 per hour |
| Demo scenario | < 20 per run |
| History seeding (one-time) | ~9,400 |

**Reads (Spark: 50,000 per day)** - every live update costs one read per open dashboard tab. With the feeder's
60 s heartbeat and ~1 signal change per intersection per minute, one open tab reads roughly 2,500 documents per
hour; a 4-week heat map costs ~30 reads (daily documents), an hourly report 168, a 30-day export 30-720. On
31 Dec 2026 the read quota was exhausted by repeated test runs - run the cross-browser matrix against production at
most once a day and use the emulator for everything else.

Keep rehearsals short (`--minutes 20`) or limit the feeder to one area (`--area Gulberg`).

## Removing demo data

Every demo document is identifiable: `workerId` starting with `demo-` (states, alerts, emergencies, signal events)
or `source: "demo-history"` (hourly aggregates). Delete by these fields in the Firebase console or with a script
before handing the system over.
