# Third-party licences and attributions

This repository contains the project's own source code only. Models, videos and map tiles are used under their
own licences and are **not redistributed** here. No project licence has been chosen yet (see the note at the end).

## Demo traffic footage (Mixkit)

The camera monitoring page plays 12 stock clips from [Mixkit](https://mixkit.co) under the Mixkit Stock Video
Free License (free to use in projects, no attribution required; clips may not be redistributed on their own or
as a stock collection). The clips are stored privately in the project's AWS Amplify Storage bucket and served
only inside the dashboard. They are not committed to the repository.

| Clip | Mixkit page |
|---|---|
| 57 | https://mixkit.co/free-stock-video/ (clip id 57) |
| 100 | clip id 100 |
| 2034 | https://mixkit.co/free-stock-video/aerial-shot-of-a-busy-avenue-in-the-city-2034/ |
| 3323 | https://mixkit.co/free-stock-video/snowing-on-the-streets-of-canada-3323/ |
| 4251 | https://mixkit.co/free-stock-video/busy-avenue-in-las-vegas-4251/ |
| 4331 | https://mixkit.co/free-stock-video/traffic-on-a-rainy-night-4331/ |
| 4332 | https://mixkit.co/free-stock-video/times-square-during-a-rainy-night-4332/ |
| 4401 | https://mixkit.co/free-stock-video/crowds-of-people-cross-a-street-junction-4401/ |
| 4442 | https://mixkit.co/free-stock-video/times-square-during-a-sunny-day-4442/ |
| 6754 | https://mixkit.co/free-stock-video/city-street-traffic-by-night-6754/ |
| 14089 | https://mixkit.co/free-stock-video/ambulance-crossing-the-roads-14089/ |
| 35807 | clip id 35807 |

The footage is not from Lahore; the dashboard labels every such feed "Demo feed" and the junction names are
simulated monitoring locations.

## Detection model (Ultralytics YOLOE)

The worker and the offline precompute use the pretrained **YOLOE-11S/11L-seg** weights published by Ultralytics
under **AGPL-3.0** (Ultralytics also offers an enterprise licence). The weights are downloaded at setup
(`python -m tos_worker.export_model`) and are not stored in this repository. No training or fine-tuning was done.
The detections shown on the dashboard (`demo/detections/*.json`) are outputs of the model, not the model itself.

## Map data

Map tiles: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (ODbL), shown on the map. The
dashboard uses the standard tile servers at demonstration volume, within the OSM tile usage policy.

## Main libraries

| Component | Licence |
|---|---|
| React, React Router, Vite, Tailwind CSS, Express, recharts, pdf-lib, serverless-http | MIT |
| Leaflet / react-leaflet | BSD-2-Clause / Hippocratic-2.1 |
| lucide-react (icons) | ISC |
| AWS Amplify JS, AWS SDK for JavaScript, aws-jwt-verify, aws-cdk-lib | Apache-2.0 |
| Ultralytics (YOLOE), ByteTrack implementation in Ultralytics | AGPL-3.0 |
| OpenVINO, OpenCV | Apache-2.0 |
| SUMO / TraCI | EPL-2.0 |
| Firebase emulators / firebase-admin (local tests only) | Apache-2.0 |

Full licence texts are in each package's distribution (`node_modules/*/LICENSE`, Python site-packages).

## Project licence - decision needed

The repository has no LICENSE file, so by default all rights are reserved by the authors. Because the worker
imports Ultralytics (AGPL-3.0), distributing the worker (or offering it over a network) requires providing its
source under AGPL-compatible terms. If the team publishes the project under an open-source licence, AGPL-3.0
(or GPL-3.0-compatible) keeps the worker compliant; the dashboard and API do not depend on Ultralytics.
